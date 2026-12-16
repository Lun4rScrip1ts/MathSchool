import { randomBytes, randomInt, scrypt as scryptCallback, timingSafeEqual, randomUUID } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import express from "express";
import { promises as fs } from "node:fs";
import fetch from "node-fetch";
import { mkdir, rename } from "node:fs/promises";

const scrypt = promisify(scryptCallback);
const router = express.Router();

const DATA_DIR = process.env.LUNAR_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(process.cwd(), "data");
const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const DATA_FILE = path.join(DATA_DIR, "community.json");
const SESSION_DAYS = 365;
const PASSWORD_RESET_TTL_MS = 10 * 60 * 1000;
const PASSWORD_RESET_CODE_ATTEMPTS = 5;
const PASSWORD_RESET_REQUEST_COOLDOWN_MS = 60 * 1000;
const passwordResetCooldowns = new Map();
const MAX_MESSAGES = 500;
const MAX_MESSAGE_LENGTH = 500;
const MAX_USERS = 10000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_PROFILE_GIF_BYTES = 25 * 1024 * 1024;
const MAX_PROFILE_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_STICKERS = 100;
const MAX_PROFILE_ROLES = 12;
const PROFILE_ROLE_MAX = 32;
const ROLE_MANAGERS = new Set(["lunar", "lunarstudios"]);
const CATALOG_TYPES = new Set(["games", "apps"]);
const MAX_CATALOG_ITEMS = 1000;

function roleKey(role) {
  return String(role || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isSiteOwner(user) {
  return Boolean(user && String(user.username || "").toLowerCase() === "lunar");
}

function isSiteManager(user) {
  if (!user) return false;
  if (ROLE_MANAGERS.has(String(user.username || "").toLowerCase())) return true;
  return normalizeProfileRoles(user).some(role => roleKey(role) === "coowner");
}

function isPrivilegedRole(role) {
  return ["owner", "coowner"].includes(roleKey(role));
}
const USERNAME_MAX = 20;
const DISPLAY_NAME_MAX = 20;
const guestSessions = new Map();
const MAX_REACTION_TEXT = 8;

let state = {
  users: {},
  sessions: {},
  messages: [],
  friendRequests: [],
  friendships: [],
  dmThreads: {},
  dmMessages: [],
  reports: [],
  passwordResets: {},
  aiChats: {},
  sounds: [],
  soundFavorites: {},
  projects: [],
  catalogItems: [],
  catalogEdits: [],
};
let writeQueue = Promise.resolve();

async function loadState() {
  await mkdir(UPLOAD_DIR, { recursive: true });
  try {
    const raw = await fs.readFile(DATA_FILE, "utf8");
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") {
      state = {
        users: parsed.users && typeof parsed.users === "object" ? parsed.users : {},
        sessions: parsed.sessions && typeof parsed.sessions === "object" ? parsed.sessions : {},
        messages: Array.isArray(parsed.messages) ? parsed.messages.slice(-MAX_MESSAGES) : [],
        friendRequests: Array.isArray(parsed.friendRequests) ? parsed.friendRequests : [],
        friendships: Array.isArray(parsed.friendships) ? parsed.friendships : [],
        dmThreads: parsed.dmThreads && typeof parsed.dmThreads === "object" ? parsed.dmThreads : {},
        dmMessages: Array.isArray(parsed.dmMessages) ? parsed.dmMessages.slice(-5000) : [],
        reports: Array.isArray(parsed.reports) ? parsed.reports : [],
        passwordResets: parsed.passwordResets && typeof parsed.passwordResets === "object" ? parsed.passwordResets : {},
        aiChats: parsed.aiChats && typeof parsed.aiChats === "object" ? parsed.aiChats : {},
        sounds: Array.isArray(parsed.sounds) ? parsed.sounds.slice(-2000) : [],
        soundFavorites: parsed.soundFavorites && typeof parsed.soundFavorites === "object" ? parsed.soundFavorites : {},
        projects: Array.isArray(parsed.projects) ? parsed.projects.slice(0, 500) : [],
        catalogItems: Array.isArray(parsed.catalogItems) ? parsed.catalogItems.slice(0, MAX_CATALOG_ITEMS) : [],
        catalogEdits: Array.isArray(parsed.catalogEdits) ? parsed.catalogEdits.slice(0, MAX_CATALOG_ITEMS * 3) : [],
      };
      state.friendships = normalizeFriendshipEntries(state.friendships, state.friendRequests);
      for (const user of Object.values(state.users)) {
        user.username = String(user.username || "").slice(0, USERNAME_MAX);
        user.displayName = String(user.displayName || user.username || "").slice(0, DISPLAY_NAME_MAX);
        user.email = String(user.email || "").toLowerCase();
        user.bannerUrl = String(user.bannerUrl || "");
        user.backgroundUrl = String(user.backgroundUrl || "");
        user.stickers = Array.isArray(user.stickers) ? user.stickers.slice(0, MAX_STICKERS) : [];
        user.gifFavorites = Array.isArray(user.gifFavorites) ? user.gifFavorites.slice(0, 200) : [];
        user.roles = Array.isArray(user.roles) ? user.roles.map(role => cleanText(role, PROFILE_ROLE_MAX)).filter(Boolean).slice(0, MAX_PROFILE_ROLES) : (user.username.toLowerCase() === "lunar" ? ["Owner"] : user.username.toLowerCase() === "lunarstudios" ? ["Co-Owner"] : []);
        user.blockedUsers = Array.isArray(user.blockedUsers) ? user.blockedUsers.slice(0, 500) : [];
        user.dmReadAt = user.dmReadAt && typeof user.dmReadAt === "object" ? user.dmReadAt : {};
        user.settings = user.settings && typeof user.settings === "object" ? user.settings : {};
      }
      for (const message of state.messages) {
        message.reactions = Array.isArray(message.reactions) ? message.reactions : [];
        if (state.users[message.userId]) message.roles = normalizeProfileRoles(state.users[message.userId]);
        message.attachments = Array.isArray(message.attachments) ? message.attachments : [];
        message.replyTo = message.replyTo && typeof message.replyTo === "object" ? message.replyTo : null;
      }
    }
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("[Lunar Community] Could not read database:", error.message);
    await persist();
  }
}

async function persist() {
  // Compact JSON keeps repeated DM/message writes much lighter as the community grows.
  const snapshot = JSON.stringify(state);
  writeQueue = writeQueue.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    const temp = DATA_FILE + ".tmp";
    await fs.writeFile(temp, snapshot, "utf8");
    await rename(temp, DATA_FILE);
  }).catch(error => console.error("[Lunar Community] Save failed:", error.message));
  return writeQueue;
}

function normalizeFriendshipEntries(entries, requests = []) {
  const normalized = new Set();
  for (const entry of Array.isArray(entries) ? entries : []) {
    let ids = null;
    if (typeof entry === "string") {
      ids = entry.split(":");
    } else if (entry && typeof entry === "object") {
      ids = Array.isArray(entry.userIds) ? entry.userIds
        : Array.isArray(entry.users) ? entry.users
        : [entry.userId1 || entry.userA || entry.fromUserId, entry.userId2 || entry.userB || entry.toUserId];
    }
    if (Array.isArray(ids) && ids.length >= 2 && ids[0] && ids[1] && ids[0] !== ids[1]) {
      const a = String(ids[0]);
      const b = String(ids[1]);
      if (state.users[a] && state.users[b]) normalized.add(friendshipKey(a, b));
    }
  }
  // Always merge accepted requests into the canonical friendship set.
  // Older database versions may contain a mixture of friendship records and
  // accepted requests; only backfilling when the set is empty hides valid friends.
  for (const request of Array.isArray(requests) ? requests : []) {
    if (request?.status !== "accepted") continue;
    const a = request.fromUserId;
    const b = request.toUserId;
    if (a && b && a !== b && state.users[a] && state.users[b]) normalized.add(friendshipKey(a, b));
  }
  return [...normalized];
}

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function normalizeUsername(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, USERNAME_MAX);
}

function validUsername(username) {
  return /^[a-z0-9_]{3,20}$/.test(username);
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(email) && email.length <= 254;
}

function validPassword(password) {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

function normalizeProfileRoles(user) {
  if (!Array.isArray(user.roles)) user.roles = user.username.toLowerCase() === "lunar" ? ["Owner"] : user.username.toLowerCase() === "lunarstudios" ? ["Co-Owner"] : [];
  user.roles = [...new Set(user.roles.map(role => cleanText(role, PROFILE_ROLE_MAX)).filter(Boolean))].slice(0, MAX_PROFILE_ROLES);
  return user.roles;
}

function canManageProfileRoles(user) {
  return isSiteManager(user);
}

function publicUser(user, includeEmail = true) {
  const result = {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl || "",
    bannerUrl: user.bannerUrl || "",
    backgroundUrl: user.backgroundUrl || "",
    bio: user.bio || "",
    status: user.status || "",
    isOnline: isUserOnline(user.id),
    createdAt: user.createdAt,
    stickers: Array.isArray(user.stickers) ? user.stickers : [],
    isOwner: user.username.toLowerCase() === "lunar",
    isSiteManager: isSiteManager(user),
    roles: normalizeProfileRoles(user),
  };
  if (includeEmail) result.email = user.email || "";
  return result;
}

function getSessionUser(req) {
  const now = Date.now();
  const token = req.cookies?.lunar_session;
  let session = token ? state.sessions[token] : null;

  // Recover the active login from the browser's remembered-account cookie.
  // This prevents a missing/stale active cookie from sending a signed-in user
  // into a repeated login loop after navigating between Lunar pages.
  if (!session || session.kind !== "active" || now > session.expiresAt) {
    if (token && session && now > session.expiresAt) delete state.sessions[token];
    session = null;
    for (const [name, rememberedToken] of Object.entries(req.cookies || {})) {
      if (!name.startsWith("lunar_account_")) continue;
      const userId = name.slice("lunar_account_".length);
      const remembered = state.sessions[rememberedToken];
      const rememberedUser = state.users[userId];
      if (!remembered || remembered.kind !== "remembered" || remembered.userId !== userId ||
          !rememberedUser || rememberedUser.kickedAt || now > remembered.expiresAt) continue;

      const activeToken = randomBytes(32).toString("hex");
      session = { userId, expiresAt: remembered.expiresAt, kind: "active", lastSeen: now };
      state.sessions[activeToken] = session;
      resyncSessionCookie(req, activeToken, session.expiresAt);
      break;
    }
  }

  if (!session) return null;
  const user = state.users[session.userId] || null;
  if (!user || user.kickedAt) {
    if (token) delete state.sessions[token];
    return null;
  }
  session.lastSeen = now;
  return user;
}

function resyncSessionCookie(req, token, expiresAt) {
  const maxAge = Math.max(0, expiresAt - Date.now());
  req.res?.cookie("lunar_session", token, {
    httpOnly: true,
    sameSite: "lax",
    secure: req.secure || req.headers["x-forwarded-proto"] === "https",
    maxAge,
    path: "/",
  });
}

function getOnlineMemberCount() {
  const cutoff = Date.now() - 2 * 60 * 1000;
  const online = new Set();
  for (const session of Object.values(state.sessions)) {
    if (session?.kind === "active" && session.lastSeen && session.lastSeen > cutoff && state.users[session.userId]) {
      online.add(session.userId);
    }
  }
  return online.size;
}

function getGuestSession(req) {
  const token = req.cookies?.lunar_guest;
  const session = token ? guestSessions.get(token) : null;
  if (!session || Date.now() > session.expiresAt) {
    if (token) guestSessions.delete(token);
    return null;
  }
  session.lastSeen = Date.now();
  return session;
}

function shouldUseSecureCookie(req) {
  const forwardedProto = String(req?.headers?.["x-forwarded-proto"] || "").split(",")[0].trim().toLowerCase();
  return Boolean(req?.secure || forwardedProto === "https");
}

function setGuestSession(req, res) {
  const previous = req.cookies?.lunar_guest;
  if (previous) guestSessions.delete(previous);
  const memberToken = req.cookies?.lunar_session;
  if (memberToken) delete state.sessions[memberToken];
  const token = randomBytes(32).toString("hex");
  guestSessions.set(token, { kind: "guest", expiresAt: Date.now() + 12 * 60 * 60 * 1000, lastSeen: Date.now() });
  res.clearCookie("lunar_session", { httpOnly: true, sameSite: "lax", secure: shouldUseSecureCookie(req), path: "/" });
  res.cookie("lunar_guest", token, { httpOnly: true, sameSite: "lax", secure: shouldUseSecureCookie(req), maxAge: 12 * 60 * 60 * 1000, path: "/" });
}

function requireUser(req, res, next) {
  const user = getSessionUser(req);
  if (!user) return res.status(401).json({ error: "You need to log in first." });
  req.user = user;
  next();
}

export function requireCommunityPageUser(req, res, next) {
  const user = getSessionUser(req);
  res.set("Cache-Control", "private, no-store");
  if (!user) {
    const feature = req.communityAccessFeature === "friends" ? "friends" : "chat";
    return res.redirect(302, "/community-access?feature=" + feature);
  }
  req.user = user;
  next();
}

function setSession(res, userId) {
  const guestToken = res.req?.cookies?.lunar_guest;
  if (guestToken) guestSessions.delete(guestToken);
  res.clearCookie("lunar_guest", { httpOnly: true, sameSite: "lax", secure: shouldUseSecureCookie(res.req), path: "/" });
  const token = randomBytes(32).toString("hex");
  const rememberedToken = randomBytes(32).toString("hex");
  const expiresAt = Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000;
  state.sessions[token] = { userId, expiresAt, kind: "active", lastSeen: Date.now() };
  state.sessions[rememberedToken] = { userId, expiresAt, kind: "remembered" };
  const cookieOptions = {
    httpOnly: true,
    sameSite: "lax",
    secure: shouldUseSecureCookie(res.req),
    maxAge: SESSION_DAYS * 24 * 60 * 60 * 1000,
    path: "/",
  };
  res.cookie("lunar_session", token, cookieOptions);
  res.cookie("lunar_account_" + userId, rememberedToken, cookieOptions);
}
function getRememberedAccounts(req) {
  const result = [];
  for (const [name, token] of Object.entries(req.cookies || {})) {
    if (!name.startsWith("lunar_account_")) continue;
    const userId = name.slice("lunar_account_".length);
    const session = state.sessions[token];
    const user = state.users[userId];
    if (!session || session.kind !== "remembered" || !user || user.kickedAt || session.userId !== userId || Date.now() > session.expiresAt) continue;
    result.push({ id: user.id, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl || "" });
  }
  return result;
}

function imageDataToFile(value, maxBytes = MAX_IMAGE_BYTES) {
  if (typeof value !== "string" || !value.startsWith("data:image/")) return null;
  const match = value.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error("Only PNG, JPG, WEBP, or GIF images are supported.");
  const extension = match[1].toLowerCase() === "jpeg" || match[1].toLowerCase() === "jpg" ? "jpg" : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error(maxBytes === MAX_PROFILE_GIF_BYTES ? "Animated GIFs must be 25 MB or smaller." : "Images must be smaller than 8 MB.");
  }
  return { extension, buffer };
}

function videoDataToFile(value) {
  if (typeof value !== "string") return null;
  const match = value.match(/^data:(video\/(?:mp4|webm|ogg));base64,([A-Za-z0-9+/]+={0,2})$/i);
  if (!match) throw new Error("Background videos must be MP4, WebM, or OGG/OGV.");
  const mimeType = match[1].toLowerCase();
  const extension = mimeType === "video/mp4" ? "mp4" : mimeType === "video/webm" ? "webm" : "ogv";
  const buffer = Buffer.from(match[2], "base64");
  if (!buffer.length || buffer.length > MAX_PROFILE_VIDEO_BYTES) throw new Error("Videos must be 50 MB or smaller.");
  return { extension, buffer };
}

async function saveImage(dataUrl, userId, kind) {
  if (!dataUrl) return "";
  const image = imageDataToFile(dataUrl);
  if (!image) throw new Error("Invalid image upload.");
  const filename = userId + "-" + kind + "-" + randomUUID() + "." + image.extension;
  await mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, filename), image.buffer, { mode: 0o644 });
  return "/uploads/" + filename;
}

async function saveProfileBackground(dataUrl, userId) {
  if (!dataUrl) return "";
  const media = String(dataUrl).startsWith("data:video/")
    ? videoDataToFile(dataUrl)
    : String(dataUrl).startsWith("data:image/gif;")
      ? imageDataToFile(dataUrl, MAX_PROFILE_GIF_BYTES)
      : imageDataToFile(dataUrl);
  if (!media) throw new Error("Invalid profile background upload.");
  const filename = userId + "-background-" + randomUUID() + "." + media.extension;
  await mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, filename), media.buffer, { mode: 0o644 });
  return "/uploads/" + filename;
}

async function saveProfileBackgroundBuffer(buffer, mimeType, userId) {
  const formats = {
    "image/gif": { extension: "gif", maxBytes: MAX_PROFILE_GIF_BYTES },
    "video/mp4": { extension: "mp4", maxBytes: MAX_PROFILE_VIDEO_BYTES },
    "video/webm": { extension: "webm", maxBytes: MAX_PROFILE_VIDEO_BYTES },
    "video/ogg": { extension: "ogv", maxBytes: MAX_PROFILE_VIDEO_BYTES },
  };
  const format = formats[String(mimeType || "").toLowerCase()];
  if (!format) throw new Error("Use an animated GIF, MP4, WebM, or OGG/OGV video.");
  if (!Buffer.isBuffer(buffer) || !buffer.length) throw new Error("The uploaded file was empty.");
  if (buffer.length > format.maxBytes) {
    throw new Error(format.extension === "gif" ? "Animated GIFs must be 25 MB or smaller." : "Videos must be 50 MB or smaller.");
  }

  // Check the file signature so the MIME header cannot disguise a different file type.
  const validSignature =
    format.extension === "gif"
      ? buffer.length >= 6 && ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))
      : format.extension === "mp4"
        ? buffer.length >= 12 && buffer.toString("ascii", 4, 8) === "ftyp"
        : format.extension === "webm"
          ? buffer.length >= 4 && buffer.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
          : buffer.length >= 4 && buffer.toString("ascii", 0, 4) === "OggS";
  if (!validSignature) throw new Error("The file contents do not match the selected media format.");

  const filename = userId + "-background-" + randomUUID() + "." + format.extension;
  await mkdir(UPLOAD_DIR, { recursive: true });
  await fs.writeFile(path.join(UPLOAD_DIR, filename), buffer, { mode: 0o644 });
  return "/uploads/" + filename;
}

function uniqueUsername(username, exceptId = "") {
  const key = username.toLowerCase();
  return !Object.values(state.users).some(user => user.id !== exceptId && user.username.toLowerCase() === key);
}

function uniqueEmail(email, exceptId = "") {
  const key = email.toLowerCase();
  return !Object.values(state.users).some(user => user.id !== exceptId && user.email && user.email.toLowerCase() === key);
}

function updateMessagesForUser(user) {
  for (const message of state.messages) {
    if (message.userId === user.id) {
      message.username = user.username;
      message.displayName = user.displayName;
      message.avatarUrl = user.avatarUrl || "";
      message.roles = normalizeProfileRoles(user);
    }
    for (const reaction of message.reactions || []) {
      for (const reactor of reaction.users || []) {
        if (reactor.userId === user.id) reactor.username = user.username;
      }
    }
    if (message.replyTo?.userId === user.id) {
      message.replyTo.username = user.username;
      message.replyTo.displayName = user.displayName;
    }
  }
  for (const message of state.dmMessages) {
    if (message.senderId === user.id) message.sender = publicFriendUser(user);
  }
}

function findMessage(id) {
  return state.messages.find(message => message.id === id);
}

async function hashPassword(password) {
  const salt = randomBytes(16).toString("hex");
  const derived = await scrypt(password, salt, 64);
  return { salt, hash: Buffer.from(derived).toString("hex") };
}

async function verifyPassword(password, record) {
  try {
    const derived = await scrypt(password, record.salt, 64);
    const expected = Buffer.from(record.hash, "hex");
    const actual = Buffer.from(derived);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}


const MAX_SOUND_BYTES = 12 * 1024 * 1024;
const AUDIO_TYPES = {
  "audio/mpeg": "mp3", "audio/mp3": "mp3", "audio/wav": "wav", "audio/x-wav": "wav",
  "audio/ogg": "ogg", "audio/webm": "webm", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
  "audio/aac": "aac", "audio/flac": "flac", "audio/mp4a-latm": "m4a",
};
function publicSound(sound) {
  return { id: sound.id, title: sound.title, author: sound.username, duration: sound.duration, audioUrl: sound.audioUrl, uploadedAt: sound.uploadedAt, ownerId: sound.ownerId };
}
router.get("/sounds", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ sounds: state.sounds.slice().reverse().map(publicSound) });
});

// MyInstants catalog proxy. Keep the upstream MP3 links external instead of copying
// third-party audio into Lunar's upload storage.
const MYINSTANTS_API_BASE = process.env.MYINSTANTS_API_BASE || "https://myinstants-api.page.gd";
const MYINSTANTS_ENDPOINTS = new Set(["trending", "search", "recent", "best"]);
router.get("/sounds/browse", async (req, res) => {
  const endpoint = String(req.query.type || "trending").toLowerCase();
  if (endpoint === "detail") {
    const id = cleanText(String(req.query.id || ""), 140);
    if (!id) return res.status(400).json({ error: "A sound ID is required." });
    try {
      const url = new URL("/detail", MYINSTANTS_API_BASE);
      url.searchParams.set("id", id);
      const response = await fetch(url.toString(), { timeout: 12000, headers: { "Accept": "application/json", "User-Agent": "LunarSoundboard/1.0" } });
      if (!response.ok) return res.status(502).json({ error: "Could not retrieve that saved sound." });
      const payload = await response.json();
      const item = payload.data && !Array.isArray(payload.data) ? payload.data : null;
      if (!item || !item.id || !item.mp3) return res.status(404).json({ error: "Saved sound was not found." });
      return res.json({ sound: { id: String(item.id), title: String(item.title || "Untitled sound"), audioUrl: String(item.mp3), sourceUrl: String(item.url || ""), duration: Number(item.duration) || 0 } });
    } catch { return res.status(502).json({ error: "Could not retrieve that saved sound." }); }
  }
  if (!MYINSTANTS_ENDPOINTS.has(endpoint)) return res.status(400).json({ error: "Choose trending, search, recent, or best." });
  const query = cleanText(String(req.query.q || ""), 80);
  if (endpoint === "search" && !query) return res.status(400).json({ error: "Enter a search term." });
  const page = Math.max(1, Math.min(500, Number.parseInt(req.query.page || "1", 10) || 1));
  try {
    const url = new URL("/" + endpoint, MYINSTANTS_API_BASE);
    if (query) url.searchParams.set("q", query);
    url.searchParams.set("page", String(page));
    const response = await fetch(url.toString(), { timeout: 15000, headers: { "Accept": "application/json", "User-Agent": "LunarSoundboard/1.0" } });
    if (!response.ok) return res.status(502).json({ error: "The MyInstants catalog returned HTTP " + response.status + "." });
    const payload = await response.json();
    const entries = Array.isArray(payload.data) ? payload.data : Array.isArray(payload.sounds) ? payload.sounds : [];
    const catalog = entries.map(item => ({
      id: cleanText(String(item.id || ""), 140),
      title: cleanText(String(item.title || "Untitled sound"), 120),
      sourceUrl: typeof item.url === "string" && item.url.startsWith("https://www.myinstants.com/") ? item.url : "",
      audioUrl: typeof item.mp3 === "string" && item.mp3.startsWith("https://www.myinstants.com/media/sounds/") ? item.mp3 : "",
      duration: Number.isFinite(Number(item.duration)) ? Number(item.duration) : 0,
      source: "MyInstants",
    })).filter(item => item.id && item.audioUrl);
    res.set("Cache-Control", "public, max-age=300");
    res.json({ sounds: catalog, page, totalPages: Number(payload.total_pages || payload.totalPages) || null, hasNext: Boolean(payload.has_next ?? payload.hasNext), source: "MyInstants", attribution: "MyInstants API by abdipr · MyInstants.com" });
  } catch (error) {
    console.warn("[Lunar Soundboard] MyInstants browse failed:", error.message);
    res.status(502).json({ error: "Could not connect to the MyInstants catalog. Check the API host and try again." });
  }
});
router.get("/sounds/favorites", requireUser, (req, res) => {
  const ids = Array.isArray(state.soundFavorites[req.user.id]) ? state.soundFavorites[req.user.id] : [];
  res.set("Cache-Control", "no-store");
  res.json({ favorites: ids });
});
router.post("/sounds/favorites/:id", requireUser, async (req, res) => {
  const id = cleanText(req.params.id, 160);
  if (!id) return res.status(400).json({ error: "Invalid sound ID." });
  const favorites = new Set(Array.isArray(state.soundFavorites[req.user.id]) ? state.soundFavorites[req.user.id] : []);
  if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
  state.soundFavorites[req.user.id] = [...favorites].slice(-1000);
  await persist();
  res.json({ favorited: favorites.has(id), favorites: state.soundFavorites[req.user.id] });
});
router.post("/sounds/upload", requireUser, express.raw({ type: req => /^audio\//i.test(String(req.headers["content-type"] || "")), limit: MAX_SOUND_BYTES }), async (req, res) => {
  const contentType = String(req.headers["content-type"] || "").split(";")[0].toLowerCase();
  const extension = AUDIO_TYPES[contentType];
  const buffer = Buffer.isBuffer(req.body) ? req.body : null;
  const title = cleanText(req.headers["x-sound-title"], 80);
  const duration = Number(req.headers["x-sound-duration"]);
  if (!extension) return res.status(415).json({ error: "Use audio MP3, WAV, OGG, WebM, M4A, AAC, or FLAC. MP4 uploads must be audio/mp4, not video/mp4." });
  if (!buffer?.length) return res.status(400).json({ error: "Choose an audio file first." });
  if (buffer.length > MAX_SOUND_BYTES) return res.status(413).json({ error: "Audio files must be 12 MB or smaller." });
  if (!title) return res.status(400).json({ error: "Give the sound a title." });
  if (!Number.isFinite(duration) || duration <= 0 || duration > 60) return res.status(400).json({ error: "Sounds must be longer than 0 and no longer than 60 seconds." });
  const signatureOk =
    (extension === "mp3" && (buffer.subarray(0,3).toString() === "ID3" || (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0))) ||
    (extension === "wav" && buffer.subarray(0,4).toString() === "RIFF" && buffer.subarray(8,12).toString() === "WAVE") ||
    (extension === "ogg" && buffer.subarray(0,4).toString() === "OggS") ||
    (extension === "webm" && buffer.subarray(0,4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]))) ||
    (["m4a","aac"].includes(extension) && (buffer.includes(Buffer.from("ftyp")) || buffer[0] === 0xff)) ||
    (extension === "flac" && buffer.subarray(0,4).toString() === "fLaC");
  if (!signatureOk) return res.status(415).json({ error: "The file does not appear to contain audio in the selected format." });
  try {
    const id = randomUUID();
    const filename = "sound-" + id + "." + extension;
    await fs.writeFile(path.join(UPLOAD_DIR, filename), buffer, { flag: "wx", mode: 0o644 });
    const sound = { id, ownerId: req.user.id, username: req.user.username, title, duration: Math.round(duration * 10) / 10, audioUrl: "/uploads/" + filename, uploadedAt: new Date().toISOString(), size: buffer.length, contentType };
    state.sounds.push(sound);
    if (state.sounds.length > 2000) state.sounds.splice(0, state.sounds.length - 2000);
    await persist();
    res.status(201).json({ sound: publicSound(sound) });
  } catch (error) {
    console.error("[Lunar Soundboard] Upload failed:", error.message);
    res.status(500).json({ error: "The sound could not be saved." });
  }
});
router.delete("/sounds/:id", requireUser, async (req, res) => {
  const sound = state.sounds.find(item => item.id === req.params.id);
  if (!sound) return res.status(404).json({ error: "Sound not found." });
  if (sound.ownerId !== req.user.id && !isSiteManager(req.user)) return res.status(403).json({ error: "You can only delete your own sounds." });
  state.sounds = state.sounds.filter(item => item.id !== sound.id);
  try { await fs.unlink(path.join(UPLOAD_DIR, path.basename(sound.audioUrl))); } catch {}
  await persist();
  res.json({ ok: true });
});

function canViewReports(user) {
  return isSiteManager(user);
}

function publicReport(report) {
  const reporter = state.users[report.reporterId];
  return {
    id: report.id,
    type: report.type,
    subject: report.subject || "",
    message: report.message || "",
    gameApp: report.gameApp || "",
    gameLink: report.gameLink || "",
    page: report.page || "",
    viewport: report.viewport || "",
    createdAt: report.createdAt,
    status: report.status || "new",
    reporter: reporter ? publicUser(reporter, false) : {
      id: report.reporterId,
      username: report.reporterUsername || "Unknown",
      displayName: report.reporterDisplayName || report.reporterUsername || "Unknown",
      avatarUrl: report.reporterAvatarUrl || "",
      isOnline: false,
      roles: []
    }
  };
}


function publicCatalogItem(item) {
  return { id: item.id, name: item.name, link: item.link, image: item.image, catalogItemId: item.id, createdAt: item.createdAt };
}

function validCatalogType(value) {
  const type = String(value || "").toLowerCase();
  return CATALOG_TYPES.has(type) ? type : "";
}

router.get("/catalog/:type", (req, res) => {
  const type = validCatalogType(req.params.type);
  if (!type) return res.status(404).json({ error: "Catalogue not found." });
  const items = state.catalogItems.filter(item => item.type === type).slice().reverse().map(publicCatalogItem);
  const edits = state.catalogEdits.filter(item => item.type === type).map(item => ({
    sourceLink: item.sourceLink, name: item.name, link: item.link, image: item.image,
  }));
  res.set("Cache-Control", "no-store");
  res.json({ items, edits });
});

router.post("/catalog/:type", requireUser, async (req, res) => {
  if (!isSiteManager(req.user)) return res.status(403).json({ error: "Only Lunar managers can publish games and apps." });
  const type = validCatalogType(req.params.type);
  if (!type) return res.status(404).json({ error: "Catalogue not found." });
  if (state.catalogItems.length >= MAX_CATALOG_ITEMS) return res.status(503).json({ error: "The shared catalogue is full." });

  const name = cleanText(req.body?.name, 70);
  const rawLink = cleanText(req.body?.link, 1200);
  if (!name) return res.status(400).json({ error: "Enter a title." });
  let link;
  try {
    const parsed = new URL(rawLink);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) throw new Error("invalid");
    link = parsed.toString();
  } catch {
    return res.status(400).json({ error: "Enter a valid http or https link." });
  }

  let image;
  try {
    image = await saveImage(req.body?.imageData, req.user.id, "catalog-" + type);
  } catch (error) {
    return res.status(400).json({ error: error.message || "Choose a valid image." });
  }
  if (!image) return res.status(400).json({ error: "Choose a picture for this item." });

  const item = { id: randomUUID(), type, name, link, image, createdBy: req.user.id, createdAt: new Date().toISOString() };
  state.catalogItems.push(item);
  await persist();
  res.status(201).json({ item: publicCatalogItem(item) });
});


router.patch("/catalog/:type/edit", requireUser, async (req, res) => {
  if (!isSiteManager(req.user)) return res.status(403).json({ error: "Only Lunar owners and Co owners can edit games and apps." });
  const type = validCatalogType(req.params.type);
  if (!type) return res.status(404).json({ error: "Catalogue not found." });

  const name = cleanText(req.body?.name, 70);
  const rawLink = cleanText(req.body?.link, 1200);
  if (!name) return res.status(400).json({ error: "Enter a title." });
  let link;
  try {
    const parsed = new URL(rawLink);
    if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) throw new Error("invalid");
    link = parsed.toString();
  } catch {
    return res.status(400).json({ error: "Enter a valid http or https link." });
  }

  let image = "";
  try {
    if (req.body?.imageData) {
      image = await saveImage(req.body.imageData, req.user.id, "catalog-edit-" + type);
    } else {
      image = cleanText(req.body?.image, 1200);
      if (!image || !/^(https?:\/\/|\/)/i.test(image)) {
        return res.status(400).json({ error: "Keep the current picture or upload a new one." });
      }
    }
  } catch (error) {
    return res.status(400).json({ error: error.message || "The picture could not be saved." });
  }

  const itemId = cleanText(req.body?.itemId, 80);
  if (itemId) {
    const item = state.catalogItems.find(entry => entry.id === itemId && entry.type === type);
    if (!item) return res.status(404).json({ error: "Shared game or app was not found." });
    const previousImage = item.image;
    item.name = name;
    item.link = link;
    item.image = image;
    if (previousImage !== image && String(previousImage || "").startsWith("/uploads/")) {
      try { await fs.unlink(path.join(UPLOAD_DIR, path.basename(previousImage))); } catch {}
    }
    await persist();
    return res.json({ item: publicCatalogItem(item) });
  }

  const sourceLink = cleanText(req.body?.sourceLink, 1200);
  if (!sourceLink || !/^https?:\/\//i.test(sourceLink)) {
    return res.status(400).json({ error: "The original game or app link is missing." });
  }
  const existing = state.catalogEdits.find(entry => entry.type === type && entry.sourceLink === sourceLink);
  if (existing) {
    const previousImage = existing.image;
    existing.name = name;
    existing.link = link;
    existing.image = image;
    existing.updatedAt = new Date().toISOString();
    existing.updatedBy = req.user.id;
    if (previousImage !== image && String(previousImage || "").startsWith("/uploads/")) {
      try { await fs.unlink(path.join(UPLOAD_DIR, path.basename(previousImage))); } catch {}
    }
  } else {
    if (state.catalogEdits.length >= MAX_CATALOG_ITEMS * 3) return res.status(503).json({ error: "The shared edits limit has been reached." });
    state.catalogEdits.push({
      id: randomUUID(), type, sourceLink, name, link, image,
      updatedAt: new Date().toISOString(), updatedBy: req.user.id,
    });
  }
  await persist();
  res.json({ item: { sourceLink, name, link, image } });
});

router.delete("/catalog/:type/:id", requireUser, async (req, res) => {
  if (!isSiteManager(req.user)) return res.status(403).json({ error: "Only Lunar managers can remove games and apps." });
  const type = validCatalogType(req.params.type);
  if (!type) return res.status(404).json({ error: "Catalogue not found." });
  const item = state.catalogItems.find(entry => entry.id === req.params.id && entry.type === type);
  if (!item) return res.status(404).json({ error: "Catalogue item not found." });
  state.catalogItems = state.catalogItems.filter(entry => entry.id !== item.id);
  const filename = path.basename(String(item.image || ""));
  if (String(item.image || "").startsWith("/uploads/") && filename) {
    try { await fs.unlink(path.join(UPLOAD_DIR, filename)); } catch {}
  }
  await persist();
  res.json({ ok: true });
});

router.post("/reports", requireUser, async (req, res) => {
  const type = ["bug", "game", "feature"].includes(req.body?.type) ? req.body.type : "bug";
  const message = cleanText(req.body?.message, 3000);
  const gameApp = cleanText(req.body?.gameApp, 120);
  const gameLinkInput = cleanText(req.body?.gameLink, 1200);
  const page = cleanText(req.body?.page, 300);
  const viewport = cleanText(req.body?.viewport, 40);
  if (!message && type !== "game") return res.status(400).json({ error: "Please describe the report or recommendation." });
  if (type === "game" && !gameApp) return res.status(400).json({ error: "Enter the game or app name." });
  let gameLink = "";
  if (type === "game" && gameLinkInput) {
    try {
      const parsed = new URL(gameLinkInput);
      if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) throw new Error("invalid");
      gameLink = parsed.toString();
    } catch {
      return res.status(400).json({ error: "The game or app link must be a valid http or https URL." });
    }
  }

  const report = {
    id: randomUUID(),
    reporterId: req.user.id,
    reporterUsername: req.user.username,
    reporterDisplayName: req.user.displayName,
    reporterAvatarUrl: req.user.avatarUrl || "",
    type,
    subject: type === "bug" ? "Bug Report" : type === "game" ? "Game/App Report" : "Feature Recommendation",
    message,
    gameApp,
    gameLink,
    page,
    viewport,
    createdAt: new Date().toISOString(),
    status: "new",
  };
  state.reports.push(report);
  if (state.reports.length > 2000) state.reports = state.reports.slice(-2000);
  await persist();
  res.status(201).json({ report: publicReport(report) });
});

router.get("/reports", requireUser, (req, res) => {
  if (!canViewReports(req.user)) return res.status(403).json({ error: "Reports are restricted to Lunar managers." });
  const reports = state.reports.slice().reverse().map(publicReport);
  const unread = reports.filter(report => report.status === "new").length;
  const byType = reports.reduce((counts, report) => {
    counts[report.type] = (counts[report.type] || 0) + 1;
    return counts;
  }, {});
  res.set("Cache-Control", "no-store");
  res.json({ reports, stats: { total: reports.length, unread, byType } });
});

router.patch("/reports/:id", requireUser, async (req, res) => {
  if (!canViewReports(req.user)) return res.status(403).json({ error: "Reports are restricted to Lunar managers." });
  const report = state.reports.find(item => item.id === req.params.id);
  if (!report) return res.status(404).json({ error: "Report not found." });
  const status = ["new", "read", "resolved"].includes(req.body?.status) ? req.body.status : report.status || "new";
  report.status = status;
  await persist();
  res.json({ report: publicReport(report) });
});


const discordTypingUsers = new Map();
const discordMemberPresence = new Map();
let discordGatewaySocket = null;
let discordGatewayHeartbeat = null;
let discordGatewayReconnectTimer = null;
let discordGatewaySequence = null;
let discordGatewaySessionId = "";
let discordGatewayResumeUrl = "";
let discordGatewayReady = false;
let discordGatewayLastError = "";
let discordGatewayReconnectAttempts = 0;
let discordGatewayShouldResume = false;
let discordGatewayStopped = false;
let discordGatewayHeartbeatAcked = true;

function clearDiscordGatewayHeartbeat() {
  if (discordGatewayHeartbeat) clearInterval(discordGatewayHeartbeat);
  discordGatewayHeartbeat = null;
}

function scheduleDiscordGatewayReconnect() {
  if (discordGatewayStopped || discordGatewayReconnectTimer) return;
  const delay = Math.min(60000, 2000 * (2 ** Math.min(discordGatewayReconnectAttempts, 5))) + Math.floor(Math.random() * 1500);
  discordGatewayReconnectAttempts += 1;
  discordGatewayReconnectTimer = setTimeout(() => {
    discordGatewayReconnectTimer = null;
    connectDiscordTypingGateway();
  }, delay);
  console.warn("[Lunar Console] Discord Gateway reconnect scheduled in", Math.round(delay / 1000), "seconds.");
}

function connectDiscordTypingGateway() {
  const token = process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.DISCORD_CHANNEL_ID;
  if (!token || !/^\\d{17,20}$/.test(channelId || "") || typeof WebSocket === "undefined" || discordGatewayStopped) return;
  if (discordGatewaySocket && (discordGatewaySocket.readyState === WebSocket.OPEN || discordGatewaySocket.readyState === WebSocket.CONNECTING)) return;
  clearDiscordGatewayHeartbeat();
  discordGatewayHeartbeatAcked = true;
  const gatewayUrl = discordGatewayShouldResume && discordGatewayResumeUrl
    ? discordGatewayResumeUrl
    : "wss://gateway.discord.gg/?v=10&encoding=json";
  let socket;
  try {
    socket = new WebSocket(gatewayUrl);
    discordGatewaySocket = socket;
    socket.addEventListener("message", event => {
      if (socket !== discordGatewaySocket) return;
      let packet;
      try { packet = JSON.parse(String(event.data)); } catch { return; }
      if (packet.s !== null && packet.s !== undefined) discordGatewaySequence = packet.s;

      if (packet.op === 10) {
        clearDiscordGatewayHeartbeat();
        const interval = Number(packet.d?.heartbeat_interval);
        if (!Number.isFinite(interval) || interval < 1000) {
          discordGatewayLastError = "Discord sent an invalid heartbeat interval.";
          try { socket.close(4000, "Invalid heartbeat interval"); } catch {}
          return;
        }
        const sendHeartbeat = () => {
          if (socket !== discordGatewaySocket || socket.readyState !== WebSocket.OPEN) return;
          if (!discordGatewayHeartbeatAcked) {
            discordGatewayLastError = "Discord heartbeat acknowledgement timed out.";
            try { socket.close(4000, "Heartbeat acknowledgement timeout"); } catch {}
            return;
          }
          discordGatewayHeartbeatAcked = false;
          socket.send(JSON.stringify({ op: 1, d: discordGatewaySequence }));
        };
        setTimeout(() => {
          if (socket === discordGatewaySocket && socket.readyState === WebSocket.OPEN) {
            sendHeartbeat();
            discordGatewayHeartbeat = setInterval(sendHeartbeat, interval);
          }
        }, Math.floor(Math.random() * interval));

        if (discordGatewayShouldResume && discordGatewaySessionId && discordGatewaySequence !== null) {
          socket.send(JSON.stringify({
            op: 6,
            d: { token, session_id: discordGatewaySessionId, seq: discordGatewaySequence }
          }));
        } else {
          discordGatewayShouldResume = false;
          socket.send(JSON.stringify({
            op: 2,
            d: {
              token,
              intents: (1 << 0) | (1 << 1) | (1 << 8) | (1 << 9) | (1 << 11) | (1 << 15),
              properties: { os: process.platform, browser: "Lunar Console", device: "Lunar Console" }
            }
          }));
        }
      }

      if (packet.op === 11) discordGatewayHeartbeatAcked = true;

      if (packet.op === 1) {
        if (socket.readyState === WebSocket.OPEN) {
          discordGatewayHeartbeatAcked = false;
          socket.send(JSON.stringify({ op: 1, d: discordGatewaySequence }));
        }
      }

      if (packet.op === 7) {
        discordGatewayReady = false;
        discordGatewayShouldResume = Boolean(discordGatewaySessionId && discordGatewayResumeUrl);
        discordGatewayLastError = "Discord requested a Gateway reconnect.";
        try { socket.close(4000, "Discord requested reconnect"); } catch {}
      }

      if (packet.op === 9) {
        discordGatewayReady = false;
        discordGatewayShouldResume = Boolean(packet.d && discordGatewaySessionId && discordGatewayResumeUrl);
        if (!packet.d) {
          discordGatewaySessionId = "";
          discordGatewayResumeUrl = "";
          discordGatewaySequence = null;
        }
        discordGatewayLastError = "Discord invalidated the Gateway session.";
        try { socket.close(4000, "Invalid Gateway session"); } catch {}
      }

      if (packet.op === 0 && packet.t === "READY") {
        discordGatewaySessionId = String(packet.d?.session_id || "");
        discordGatewayResumeUrl = String(packet.d?.resume_gateway_url || "");
        discordGatewayShouldResume = false;
        discordGatewayReady = true;
        discordGatewayReconnectAttempts = 0;
        discordGatewayLastError = "";
        console.log("[Lunar Console] Discord Gateway connected.");
      }

      if (packet.op === 0 && packet.t === "RESUMED") {
        discordGatewayShouldResume = true;
        discordGatewayReady = true;
        discordGatewayReconnectAttempts = 0;
        discordGatewayLastError = "";
        console.log("[Lunar Console] Discord Gateway session resumed.");
      }

      if (packet.t === "GUILD_CREATE" && Array.isArray(packet.d?.presences)) {
        for (const presence of packet.d.presences) {
          const id = String(presence.user?.id || "");
          if (id) discordMemberPresence.set(id, { status: presence.status || "offline", activities: Array.isArray(presence.activities) ? presence.activities.slice(0, 3).map(activity => String(activity.name || "").slice(0, 80)) : [] });
        }
        console.log("[Lunar Console] Initial Discord presences received:", packet.d.presences.length);
      }
      if (packet.t === "PRESENCE_UPDATE" && packet.d?.user?.id) {
        discordMemberPresence.set(String(packet.d.user.id), { status: packet.d.status || "offline", activities: Array.isArray(packet.d.activities) ? packet.d.activities.slice(0, 3).map(activity => String(activity.name || "").slice(0, 80)) : [] });
      }
      if (packet.t === "GUILD_MEMBER_UPDATE" && packet.d?.user?.id && !discordMemberPresence.has(String(packet.d.user.id))) {
        discordMemberPresence.set(String(packet.d.user.id), { status: "offline", activities: [] });
      }
      if (packet.t === "TYPING_START" && packet.d?.channel_id === channelId) {
        const userId = String(packet.d.user_id || "");
        if (userId) discordTypingUsers.set(userId, { userId, username: packet.d.member?.user?.global_name || packet.d.member?.user?.username || "", timestamp: Date.now() });
      }
      if (packet.t === "GUILD_CREATE" && Array.isArray(packet.d?.members)) {
        for (const member of packet.d.members) {
          const id = member.user?.id;
          if (id && discordTypingUsers.has(id)) discordTypingUsers.set(id, { ...discordTypingUsers.get(id), username: member.user.global_name || member.user.username });
        }
      }
    });

    socket.addEventListener("close", event => {
      if (socket !== discordGatewaySocket) return;
      clearDiscordGatewayHeartbeat();
      discordGatewaySocket = null;
      discordGatewayReady = false;
      const code = Number(event.code || 0);
      if ([4004, 4010, 4011, 4012, 4013, 4014].includes(code)) {
        discordGatewayStopped = true;
        discordGatewayLastError = code === 4004
          ? "Discord rejected the bot token. Update DISCORD_BOT_TOKEN in Railway."
          : "Discord Gateway closed with non-reconnectable code " + code + ". Check the Gateway configuration and intents.";
        console.error("[Lunar Console]", discordGatewayLastError);
        return;
      }
      if ([4007, 4009].includes(code)) {
        discordGatewayShouldResume = false;
        discordGatewaySessionId = "";
        discordGatewayResumeUrl = "";
        discordGatewaySequence = null;
      } else if (discordGatewaySessionId && discordGatewayResumeUrl) {
        discordGatewayShouldResume = true;
      }
      if (code === 4008) discordGatewayLastError = "Discord rate-limited the Gateway connection.";
      discordGatewayStopped = true;
      discordGatewayLastError = discordGatewayLastError || "Discord Gateway disconnected. Automatic reconnect is disabled to prevent repeated connections. Restart the service manually after checking the cause.";
      console.error("[Lunar Console] Gateway disconnected; automatic reconnect disabled. Close code:", code, discordGatewayLastError);
    });

    socket.addEventListener("error", () => {
      if (socket !== discordGatewaySocket) return;
      discordGatewayLastError = "Discord Gateway socket error.";
      try { socket.close(); } catch {}
    });
  } catch (error) {
    discordGatewayLastError = "Could not open the Discord Gateway connection.";
    discordGatewayStopped = true;
    console.error("[Lunar Console] Gateway connection failed; automatic reconnect disabled:", error.message);
  }
}

connectDiscordTypingGateway();
setInterval(() => {
  for (const [id, user] of discordTypingUsers) {
    if (Date.now() - user.timestamp > 10000) discordTypingUsers.delete(id);
  }
}, 2000);

router.get("/lunar-console/discord-typing", requireUser, async (req, res) => {
  if (!isSiteOwner(req.user)) return res.status(403).json({ error: "This Discord console is only available to @lunar." });
  const channelId = process.env.DISCORD_CHANNEL_ID;
  if (!channelId) return res.status(503).json({ error: "Discord channel is not configured." });
  const users = [...discordTypingUsers.values()].filter(user => Date.now() - user.timestamp < 10000);
  res.set("Cache-Control", "no-store");
  res.json({ users });
});


router.get("/lunar-console/discord-members", requireUser, async (req, res) => {
  if (!isSiteOwner(req.user)) return res.status(403).json({ error: "This Discord console is only available to @lunar." });
  const botToken = process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.DISCORD_CHANNEL_ID;
  if (!botToken || !/^\d{17,20}$/.test(channelId || "")) return res.status(503).json({ error: "Discord bot and channel are not configured." });
  const headers = { Authorization: "Bot " + botToken };
  try {
    const channelResponse = await fetch("https://discord.com/api/v10/channels/" + channelId, { headers });
    if (!channelResponse.ok) return res.status(502).json({ error: "Could not find the Discord channel. Check the channel ID and bot permissions." });
    const channel = await channelResponse.json();
    if (!channel.guild_id) return res.status(400).json({ error: "The configured Discord channel must belong to a server." });
    const members = [];
    let after = "0";
    for (let page = 0; page < 20; page++) {
      const response = await fetch("https://discord.com/api/v10/guilds/" + channel.guild_id + "/members?limit=1000&after=" + after, { headers });
      if (!response.ok) return res.status(response.status === 403 ? 502 : 503).json({ error: "Could not load server members. Enable Server Members Intent and check bot permissions." });
      const batch = await response.json();
      if (!Array.isArray(batch) || !batch.length) break;
      members.push(...batch);
      after = String(batch[batch.length - 1]?.user?.id || "");
      if (batch.length < 1000 || !after) break;
    }
    const result = members.map(member => {
      const user = member.user || {};
      const id = String(user.id || "");
      const avatar = user.avatar
        ? "https://cdn.discordapp.com/avatars/" + id + "/" + user.avatar + ".png?size=96"
        : "https://cdn.discordapp.com/embed/avatars/" + (id ? Number((BigInt(id) >> 22n) % 6n) : 0) + ".png";
      const presence = discordMemberPresence.get(id) || { status: "offline", activities: [] };
      return {
        id,
        username: String(user.username || "unknown"),
        displayName: String(member.nick || user.global_name || user.username || "Unknown"),
        avatarUrl: avatar,
        status: ["online", "idle", "dnd"].includes(presence.status) ? presence.status : "offline",
        activities: presence.activities || [],
        bot: Boolean(user.bot)
      };
    });
    const rank = { online: 0, idle: 1, dnd: 2, offline: 3 };
    result.sort((a, b) => rank[a.status] - rank[b.status] || a.displayName.localeCompare(b.displayName));
    res.set("Cache-Control", "no-store");
    res.json({ members: result, total: result.length, gatewayReady: discordGatewayReady, presenceCount: discordMemberPresence.size, gatewayError: discordGatewayLastError });
  } catch (error) {
    console.error("[Lunar Console] Discord members fetch failed:", error.message);
    res.status(502).json({ error: "Could not reach Discord to load server members." });
  }
});

router.get("/lunar-console/discord-messages", requireUser, async (req, res) => {
  if (!isSiteOwner(req.user)) {
    return res.status(403).json({ error: "This Discord console is only available to @lunar." });
  }

  const botToken = process.env.DISCORD_BOT_TOKEN;
  const channelId = process.env.DISCORD_CHANNEL_ID;
  if (!botToken || !channelId) {
    return res.status(503).json({ error: "Discord chat reading is not configured. Add DISCORD_BOT_TOKEN and DISCORD_CHANNEL_ID." });
  }

  if (!/^\d{17,20}$/.test(channelId)) {
    return res.status(503).json({ error: "DISCORD_CHANNEL_ID must be the numeric ID of your Discord channel." });
  }

  try {
    const response = await fetch("https://discord.com/api/v10/channels/" + channelId + "/messages?limit=50", {
      headers: { Authorization: "Bot " + botToken }
    });
    if (!response.ok) {
      console.error("[Lunar Console] Discord message fetch failed:", response.status);
      return res.status(response.status === 401 || response.status === 403 ? 502 : 503).json({
        error: response.status === 401 ? "Discord rejected the bot token." : response.status === 403 ? "The bot cannot read this channel. Check its channel permissions." : "Could not load Discord messages."
      });
    }
    const messages = await response.json();
    res.set("Cache-Control", "no-store");
    res.json({
      messages: messages.map(message => {
        const author = message.author || {};
        const userId = /^\d{17,20}$/.test(String(author.id || "")) ? String(author.id) : "";
        const avatarUrl = userId
          ? author.avatar
            ? "https://cdn.discordapp.com/avatars/" + userId + "/" + author.avatar + ".png?size=96"
            : "https://cdn.discordapp.com/embed/avatars/" + (Number((BigInt(userId) >> 22n) % 6n)) + ".png"
          : "";
        return {
          id: message.id,
          userId,
          username: String(author.username || "unknown"),
          displayName: String(author.global_name || author.username || "Unknown"),
          avatarUrl,
          content: String(message.content || "").slice(0, 2000),
          attachments: Array.isArray(message.attachments) ? message.attachments.slice(0, 10).map(attachment => ({
            filename: String(attachment.filename || "Attachment").slice(0, 150),
            url: /^https:\/\//i.test(String(attachment.url || "")) ? attachment.url : "",
            contentType: String(attachment.content_type || "")
          })) : [],
          embeds: Array.isArray(message.embeds) ? message.embeds.slice(0, 10).map(embed => ({
            title: String(embed.title || "").slice(0, 150),
            url: /^https:\/\//i.test(String(embed.url || "")) ? embed.url : "",
            imageUrl: /^https:\/\//i.test(String(embed.image?.url || "")) ? embed.image.url : "",
            videoUrl: /^https:\/\//i.test(String(embed.video?.url || "")) ? embed.video.url : "",
            thumbnailUrl: /^https:\/\//i.test(String(embed.thumbnail?.url || "")) ? embed.thumbnail.url : ""
          })) : [],
          timestamp: message.timestamp,
          isBot: Boolean(author.bot || message.webhook_id)
        };
      }).reverse()
    });
  } catch (error) {
    console.error("[Lunar Console] Discord message fetch error:", error.message);
    res.status(502).json({ error: "Could not reach Discord to load messages." });
  }
});

router.post("/lunar-console/discord-message", requireUser, async (req, res) => {
  if (!isSiteOwner(req.user)) {
    return res.status(403).json({ error: "This Discord console is only available to @lunar." });
  }

  const webhookUrl = process.env.DISCORD_WEBHOOK_URL;
  if (!webhookUrl) {
    return res.status(503).json({ error: "Discord webhook is not configured on the server." });
  }

  const message = req.body?.message;
  if (typeof message !== "string" || !message.trim() || message.length > 1500) {
    return res.status(400).json({ error: "Enter a message up to 1500 characters." });
  }

  let url;
  try {
    url = new URL(webhookUrl);
  } catch {
    return res.status(503).json({ error: "Discord webhook configuration is invalid." });
  }
  if (url.protocol !== "https:" || !["discord.com", "discordapp.com"].includes(url.hostname) || !url.pathname.startsWith("/api/webhooks/")) {
    return res.status(503).json({ error: "Discord webhook configuration is invalid." });
  }

  try {
    const response = await fetch(webhookUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: message.trim(), allowed_mentions: { parse: [] } }),
    });
    if (!response.ok) {
      console.warn("[Lunar Console] Discord webhook returned", response.status);
      return res.status(502).json({ error: "Discord could not accept the message." });
    }
    res.json({ ok: true });
  } catch (error) {
    console.warn("[Lunar Console] Discord message failed:", error.message);
    res.status(502).json({ error: "Could not reach Discord. Please try again." });
  }
});

const PROJECT_UPLOADERS = new Set(["lunar", "lunarstudios"]);
const MAX_PROJECT_FILE_BYTES = 10 * 1024 * 1024;
function canUploadProjects(user) {
  return Boolean(user && PROJECT_UPLOADERS.has(String(user.username || "").toLowerCase()));
}
function publicProject(project) {
  return {
    id: project.id, name: project.name, description: project.description,
    files: (Array.isArray(project.files) ? project.files : []).map(file => ({
      name: file.name, size: file.size, url: file.url, uploadedAt: file.uploadedAt
    })),
    uploader: project.uploader, createdAt: project.createdAt
  };
}
router.get("/projects", (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ projects: (Array.isArray(state.projects) ? state.projects : []).map(publicProject) });
});
router.post("/projects", requireUser, async (req, res) => {
  if (!canUploadProjects(req.user)) return res.status(403).json({ error: "Only @lunar and @lunarstudios can upload projects." });
  const name = cleanText(req.body?.name, 80);
  const description = cleanText(req.body?.description, 2000);
  const uploads = Array.isArray(req.body?.files) ? req.body.files.slice(0, 10) : [];
  if (!name) return res.status(400).json({ error: "Enter a project name." });
  if (!uploads.length) return res.status(400).json({ error: "Choose at least one project file." });
  const files = [];
  try {
    for (const item of uploads) {
      const originalName = cleanText(item?.name, 180).replace(/[\\/]/g, "_") || "download";
      const match = typeof item?.data === "string" ? item.data.match(/^data:([\w.+-]+\/[\w.+-]+|application\/octet-stream);base64,([A-Za-z0-9+/=]+)$/) : null;
      if (!match) throw new Error("One of the selected files could not be read.");
      const buffer = Buffer.from(match[2], "base64");
      if (!buffer.length || buffer.length > MAX_PROJECT_FILE_BYTES) throw new Error("Each project file must be 10 MB or smaller.");
      const ext = path.extname(originalName).slice(0, 16);
      const filename = "project-" + randomUUID() + ext;
      await mkdir(UPLOAD_DIR, { recursive: true });
      await fs.writeFile(path.join(UPLOAD_DIR, filename), buffer, { mode: 0o644, flag: "wx" });
      files.push({ name: originalName, size: buffer.length, url: "/uploads/" + filename, uploadedAt: new Date().toISOString() });
    }
  } catch (error) {
    for (const file of files) {
      try { await fs.unlink(path.join(UPLOAD_DIR, path.basename(file.url))); } catch {}
    }
    return res.status(400).json({ error: error.message || "Project upload failed." });
  }
  const project = {
    id: randomUUID(), name, description, files,
    uploader: req.user.username, createdAt: new Date().toISOString()
  };
  if (!Array.isArray(state.projects)) state.projects = [];
  state.projects.unshift(project);
  await persist();
  res.status(201).json({ project: publicProject(project) });
});

router.patch("/projects/:id", requireUser, async (req, res) => {
  const project = (Array.isArray(state.projects) ? state.projects : []).find(item => item.id === req.params.id);
  if (!project) return res.status(404).json({ error: "Project not found." });
  if (String(project.uploader || "").toLowerCase() !== String(req.user.username || "").toLowerCase()) {
    return res.status(403).json({ error: "You can only edit projects you uploaded." });
  }

  const name = cleanText(req.body?.name, 80);
  const description = cleanText(req.body?.description, 2000);
  if (!name) return res.status(400).json({ error: "Enter a project name." });

  let replacementFiles = null;
  if (Object.prototype.hasOwnProperty.call(req.body || {}, "files")) {
    const uploads = Array.isArray(req.body.files) ? req.body.files.slice(0, 10) : [];
    if (!uploads.length) return res.status(400).json({ error: "Choose at least one replacement file, or leave the file picker empty to keep the current files." });
    const saved = [];
    try {
      for (const item of uploads) {
        const originalName = cleanText(item?.name, 180).replace(/[\\/]/g, "_") || "download";
        const match = typeof item?.data === "string" ? item.data.match(/^data:([\w.+-]+\/[\w.+-]+|application\/octet-stream);base64,([A-Za-z0-9+/=]+)$/) : null;
        if (!match) throw new Error("One of the selected files could not be read.");
        const buffer = Buffer.from(match[2], "base64");
        if (!buffer.length || buffer.length > MAX_PROJECT_FILE_BYTES) throw new Error("Each project file must be 10 MB or smaller.");
        const ext = path.extname(originalName).slice(0, 16);
        const filename = "project-" + randomUUID() + ext;
        await mkdir(UPLOAD_DIR, { recursive: true });
        await fs.writeFile(path.join(UPLOAD_DIR, filename), buffer, { mode: 0o644, flag: "wx" });
        saved.push({ name: originalName, size: buffer.length, url: "/uploads/" + filename, uploadedAt: new Date().toISOString() });
      }
      replacementFiles = saved;
    } catch (error) {
      for (const file of saved) {
        try { await fs.unlink(path.join(UPLOAD_DIR, path.basename(file.url))); } catch {}
      }
      return res.status(400).json({ error: error.message || "Project file update failed." });
    }
  }

  const oldFiles = Array.isArray(project.files) ? project.files : [];
  project.name = name;
  project.description = description;
  if (replacementFiles) project.files = replacementFiles;
  await persist();
  if (replacementFiles) {
    for (const file of oldFiles) {
      const filename = path.basename(String(file?.url || ""));
      if (filename.startsWith("project-")) {
        try { await fs.unlink(path.join(UPLOAD_DIR, filename)); } catch {}
      }
    }
  }
  res.json({ project: publicProject(project) });
});

router.delete("/projects/:id", requireUser, async (req, res) => {
  const index = (Array.isArray(state.projects) ? state.projects : []).findIndex(item => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: "Project not found." });
  const project = state.projects[index];
  if (String(project.uploader || "").toLowerCase() !== String(req.user.username || "").toLowerCase()) {
    return res.status(403).json({ error: "You can only delete projects you uploaded." });
  }
  state.projects.splice(index, 1);
  await persist();
  for (const file of Array.isArray(project.files) ? project.files : []) {
    const filename = path.basename(String(file?.url || ""));
    if (filename.startsWith("project-")) {
      try { await fs.unlink(path.join(UPLOAD_DIR, filename)); } catch {}
    }
  }
  res.json({ ok: true });
});

router.get("/auth/me", (req, res) => {
  const user = getSessionUser(req);
  const guest = !user && Boolean(getGuestSession(req));
  res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.json({ user: user ? publicUser(user, true) : null, guest });
});

router.post("/auth/guest", async (req, res) => {
  setGuestSession(req, res);
  await persist();
  res.set("Cache-Control", "no-store");
  res.json({ guest: true });
});

router.get("/members/online", (req, res) => {
  // A homepage heartbeat also keeps the current logged-in session online.
  getSessionUser(req);
  res.set("Cache-Control", "no-store");
  res.json({
    online: getOnlineMemberCount(),
    members: Object.keys(state.users).length,
  });
});

router.post("/auth/register", async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const password = req.body?.password;
  const displayName = cleanText(req.body?.displayName, DISPLAY_NAME_MAX) || username;

  if (!validUsername(username)) return res.status(400).json({ error: "Username must be 3–20 characters using letters, numbers, or underscores." });
  if (email && !validEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (!validPassword(password)) return res.status(400).json({ error: "Password must be 8–128 characters." });
  if (!uniqueUsername(username)) return res.status(409).json({ error: "That username is already taken." });
  if (email && !uniqueEmail(email)) return res.status(409).json({ error: "That email is already registered." });
  if (Object.keys(state.users).length >= MAX_USERS) return res.status(503).json({ error: "Registration is temporarily full." });

  const credentials = await hashPassword(password);
  const user = {
    id: randomUUID(), username, email, displayName,
    avatarUrl: "", bannerUrl: "", backgroundUrl: "", bio: "", status: "",
    stickers: [], gifFavorites: [], blockedUsers: [], dmReadAt: {}, salt: credentials.salt, hash: credentials.hash, createdAt: new Date().toISOString(),
  };

  state.users[user.id] = user;

  // Every new account is automatically friends with @lunar.
  // This is a direct accepted friendship, so the new user does not need
  // to send or accept a friend request.
  const lunarUser = Object.values(state.users).find(item =>
    item.id !== user.id && String(item.username || "").toLowerCase() === "lunar"
  );
  if (lunarUser) {
    state.friendships = normalizeFriendshipEntries(
      [...state.friendships, friendshipKey(user.id, lunarUser.id)],
      state.friendRequests
    );
    state.friendRequests = state.friendRequests.filter(request =>
      !(
        (request.fromUserId === user.id && request.toUserId === lunarUser.id) ||
        (request.fromUserId === lunarUser.id && request.toUserId === user.id)
      )
    );
  }

  setSession(res, user.id);
  await persist();
  res.status(201).json({ user: publicUser(user, true) });
});

function findUserByEmail(email) {
  const key = String(email || "").trim().toLowerCase();
  return Object.values(state.users).find(user => user.email && user.email.toLowerCase() === key) || null;
}

function resetCodeHtml(code) {
  return `<!doctype html>
<html>
  <body style="margin:0;background:#0b0d12;color:#f4f5f8;font-family:Arial,sans-serif">
    <div style="max-width:520px;margin:0 auto;padding:40px 20px">
      <div style="padding:28px;border:1px solid #252a35;border-radius:18px;background:#11151c">
        <div style="font-size:12px;font-weight:800;letter-spacing:.18em;color:#a995ff">LUNAR ACCOUNT</div>
        <h1 style="margin:12px 0 8px;font-size:28px">Password reset code</h1>
        <p style="color:#aab1bf;line-height:1.6">Use this code to confirm that you own this Lunar account. It expires in 10 minutes.</p>
        <div style="margin:24px 0;padding:18px;text-align:center;border-radius:14px;background:#191e29;border:1px solid #303747;font-size:34px;font-weight:900;letter-spacing:.28em;color:#fff">${code}</div>
        <p style="color:#727b8c;font-size:12px;line-height:1.6">If you did not request a password reset, you can ignore this email.</p>
      </div>
    </div>
  </body>
</html>`;
}

async function sendPasswordResetEmail(email, code) {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) throw new Error("Password reset email service is not configured.");
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + apiKey,
    },
    body: JSON.stringify({
      from,
      to: [email],
      subject: "Your Lunar password reset code",
      html: resetCodeHtml(code),
    }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || "The password reset email could not be sent.");
}

router.post("/auth/password-reset/request", async (req, res) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });

  const now = Date.now();
  const cooldownKey = email + "|" + String(req.ip || "");
  const lastRequested = passwordResetCooldowns.get(cooldownKey) || 0;
  if (now - lastRequested < PASSWORD_RESET_REQUEST_COOLDOWN_MS) {
    return res.status(429).json({ error: "Please wait a minute before requesting another code." });
  }
  passwordResetCooldowns.set(cooldownKey, now);

  const user = findUserByEmail(email);
  if (!user) return res.json({ ok: true, message: "If an account uses that email, a verification code has been sent." });

  const code = String(randomInt(100000, 1000000));
  const credentials = await hashPassword(code);
  state.passwordResets[user.id] = {
    userId: user.id,
    codeSalt: credentials.salt,
    codeHash: credentials.hash,
    attempts: 0,
    expiresAt: now + PASSWORD_RESET_TTL_MS,
    verifiedTokenHash: "",
    verifiedTokenSalt: "",
    verifiedExpiresAt: 0,
  };

  try {
    await sendPasswordResetEmail(user.email, code);
    await persist();
    res.json({ ok: true, message: "If an account uses that email, a verification code has been sent." });
  } catch (error) {
    delete state.passwordResets[user.id];
    await persist();
    res.status(503).json({ error: "Password reset email service is unavailable right now." });
  }
});

router.post("/auth/password-reset/verify", async (req, res) => {
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const code = cleanText(req.body?.code, 6);
  if (!validEmail(email) || !/^\d{6}$/.test(code)) return res.status(400).json({ error: "Enter the 6-digit verification code." });

  const user = findUserByEmail(email);
  const reset = user ? state.passwordResets[user.id] : null;
  if (!user || !reset || Date.now() > reset.expiresAt) return res.status(400).json({ error: "That verification code is invalid or expired." });
  if (reset.attempts >= PASSWORD_RESET_CODE_ATTEMPTS) return res.status(429).json({ error: "Too many incorrect attempts. Request a new code." });

  reset.attempts += 1;
  if (!(await verifyPassword(code, { salt: reset.codeSalt, hash: reset.codeHash }))) {
    await persist();
    return res.status(400).json({ error: "That verification code is invalid or expired." });
  }

  const resetToken = randomBytes(32).toString("hex");
  const tokenCredentials = await hashPassword(resetToken);
  reset.verifiedTokenSalt = tokenCredentials.salt;
  reset.verifiedTokenHash = tokenCredentials.hash;
  reset.verifiedExpiresAt = Date.now() + PASSWORD_RESET_TTL_MS;
  reset.codeHash = "";
  reset.codeSalt = "";
  await persist();
  res.json({ ok: true, resetToken });
});

router.post("/auth/password-reset/complete", async (req, res) => {
  const resetToken = cleanText(req.body?.resetToken, 128);
  const password = req.body?.password;
  if (!resetToken) return res.status(400).json({ error: "Verify the code first." });
  if (!validPassword(password)) return res.status(400).json({ error: "Password must be 8–128 characters." });

  let matched = null;
  for (const reset of Object.values(state.passwordResets)) {
    if (!reset.verifiedTokenHash || Date.now() > reset.verifiedExpiresAt) continue;
    if (await verifyPassword(resetToken, { salt: reset.verifiedTokenSalt, hash: reset.verifiedTokenHash })) {
      matched = reset;
      break;
    }
  }
  if (!matched) return res.status(400).json({ error: "Your reset session is invalid or expired. Start again." });

  const user = state.users[matched.userId];
  if (!user) return res.status(400).json({ error: "That account could not be found." });

  const credentials = await hashPassword(password);
  user.salt = credentials.salt;
  user.hash = credentials.hash;

  for (const [token, session] of Object.entries(state.sessions)) {
    if (session?.userId === user.id) delete state.sessions[token];
  }
  delete state.passwordResets[user.id];
  await persist();
  res.json({ ok: true });
});

router.post("/auth/login", async (req, res) => {
  const identifier = cleanText(req.body?.identifier || req.body?.username, 254);
  const password = req.body?.password;
  const key = identifier.toLowerCase();
  const user = Object.values(state.users).find(item =>
    item.username.toLowerCase() === key || (item.email && item.email.toLowerCase() === key)
  );

  if (!user || !(await verifyPassword(password, user))) {
    return res.status(401).json({ error: "Incorrect username or password." });
  }
  if (user.kickedAt) {
    return res.status(403).json({ error: "This account has been kicked from LunarProxys." });
  }

  if (!Array.isArray(user.stickers)) user.stickers = [];
  if (!Array.isArray(user.gifFavorites)) user.gifFavorites = [];
  if (!Array.isArray(user.blockedUsers)) user.blockedUsers = [];
  setSession(res, user.id);
  await persist();
  res.json({ user: publicUser(user, true) });
});

router.post("/auth/logout", async (req, res) => {
  const guestToken = req.cookies?.lunar_guest;
  if (guestToken) guestSessions.delete(guestToken);
  res.clearCookie("lunar_guest", { httpOnly: true, sameSite: "lax", secure: shouldUseSecureCookie(req), path: "/" });
  const token = req.cookies?.lunar_session;
  if (token) delete state.sessions[token];
  res.clearCookie("lunar_session", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/" });
  await persist();
  res.json({ ok: true });
});

router.get("/auth/saved-accounts", (req, res) => {
  res.json({ accounts: getRememberedAccounts(req) });
});

router.post("/auth/switch", (req, res) => {
  const userId = cleanText(req.body?.userId, 80);
  if (!userId) return res.status(400).json({ error: "Choose an account." });
  const token = req.cookies?.["lunar_account_" + userId];
  const session = state.sessions[token];
  const user = state.users[userId];
  if (!token || !session || !user || user.kickedAt || session.userId !== userId || Date.now() > session.expiresAt) {
    return res.status(401).json({ error: "That saved account needs you to log in again." });
  }
  setSession(res, userId);
  res.json({ user: publicUser(user, true) });
});

router.get("/profile/settings", requireUser, (req, res) => {
  res.json({ settings: req.user.settings || {} });
});

router.patch("/profile/settings", requireUser, async (req, res) => {
  const incoming = req.body?.settings;
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    return res.status(400).json({ error: "Invalid settings." });
  }
  const safe = {};
  const removals = [];
  for (const [key, value] of Object.entries(incoming).slice(0, 200)) {
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(key)) continue;
    if (value === null) {
      removals.push(key);
      continue;
    }
    if (typeof value === "string") safe[key] = value.slice(0, 20000);
  }
  const current = { ...(req.user.settings || {}) };
  for (const key of removals) delete current[key];
  req.user.settings = { ...current, ...safe };
  await persist();
  res.json({ settings: req.user.settings });
});

router.patch("/profile", requireUser, async (req, res) => {
  const username = normalizeUsername(req.body?.username);
  const email = cleanText(req.body?.email, 254).toLowerCase();
  const displayName = cleanText(req.body?.displayName, DISPLAY_NAME_MAX) || username;
  const bio = cleanText(req.body?.bio, 160);
  const status = cleanText(req.body?.status, 80);

  if (!validUsername(username)) return res.status(400).json({ error: "Username must be 3–20 characters using letters, numbers, or underscores." });
  if (email && !validEmail(email)) return res.status(400).json({ error: "Enter a valid email address." });
  if (!uniqueUsername(username, req.user.id)) return res.status(409).json({ error: "That username is already taken." });
  if (email && !uniqueEmail(email, req.user.id)) return res.status(409).json({ error: "That email is already registered." });

  req.user.username = username;
  if (email) req.user.email = email;
  req.user.displayName = displayName;
  req.user.bio = bio;
  req.user.status = status;
  if (!Array.isArray(req.user.stickers)) req.user.stickers = [];

  try {
    for (const kind of ["avatar", "banner", "background"]) {
      const field = kind + "Data";
      if (req.body?.[field]) req.user[kind + "Url"] = kind === "background"
        ? await saveProfileBackground(req.body[field], req.user.id)
        : await saveImage(req.body[field], req.user.id, kind);
    }
  } catch (error) {
    return res.status(400).json({ error: error.message });
  }

  updateMessagesForUser(req.user);
  await persist();
  res.json({ user: publicUser(req.user, true) });
});

router.post("/profile/password", requireUser, async (req, res) => {
  const currentPassword = req.body?.currentPassword;
  const newPassword = req.body?.newPassword;
  if (!validPassword(currentPassword) || !validPassword(newPassword)) {
    return res.status(400).json({ error: "Passwords must be 8–128 characters." });
  }
  if (!(await verifyPassword(currentPassword, req.user))) {
    return res.status(401).json({ error: "Current password is incorrect." });
  }
  if (currentPassword === newPassword) {
    return res.status(400).json({ error: "Choose a different new password." });
  }

  const credentials = await hashPassword(newPassword);
  req.user.salt = credentials.salt;
  req.user.hash = credentials.hash;
  await persist();
  res.json({ ok: true });
});


router.patch("/users/:username/roles", requireUser, async (req, res) => {
  if (!canManageProfileRoles(req.user)) {
    return res.status(403).json({ error: "Only Lunar managers can manage profile roles." });
  }

  const username = cleanText(req.params.username, USERNAME_MAX).toLowerCase();
  const target = Object.values(state.users).find(item => item.username.toLowerCase() === username);
  if (!target) return res.status(404).json({ error: "Profile not found." });

  if (!Array.isArray(req.body?.roles)) {
    return res.status(400).json({ error: "Roles must be an array." });
  }

  const roles = [...new Set(
    req.body.roles.filter(role => typeof role === "string")
      .map(role => cleanText(role, PROFILE_ROLE_MAX)).filter(Boolean)
  )].slice(0, MAX_PROFILE_ROLES);

  const privilegedBefore = normalizeProfileRoles(target).filter(isPrivilegedRole).map(roleKey).sort();
  const privilegedAfter = roles.filter(isPrivilegedRole).map(roleKey).sort();
  if (roles.some(role => roleKey(role) === "owner") && !isSiteOwner(target)) {
    return res.status(400).json({ error: "The Owner role is reserved for @lunar." });
  }
  if (isSiteOwner(target) && !roles.some(role => roleKey(role) === "owner")) {
    return res.status(400).json({ error: "The Owner role cannot be removed from @lunar." });
  }
  if (!isSiteOwner(req.user) && (isSiteOwner(target) ||
      JSON.stringify(privilegedBefore) !== JSON.stringify(privilegedAfter))) {
    return res.status(403).json({ error: "Only @lunar can grant or remove Owner or Co owner access." });
  }

  target.roles = roles;
  await persist();
  res.json({ user: publicUser(target, false) });
});

router.post("/users/:username/kick", requireUser, async (req, res) => {
  if (!isSiteManager(req.user)) {
    return res.status(403).json({ error: "Only Lunar managers can kick members." });
  }

  const username = cleanText(req.params.username, USERNAME_MAX).toLowerCase();
  const target = Object.values(state.users).find(item => String(item.username || "").toLowerCase() === username);
  if (!target) return res.status(404).json({ error: "Profile not found." });
  if (target.id === req.user.id) return res.status(400).json({ error: "You cannot kick yourself." });
  if (isSiteManager(target)) {
    return res.status(403).json({ error: "You cannot kick another Lunar manager." });
  }

  target.kickedAt = new Date().toISOString();
  target.kickedBy = req.user.username;

  for (const [token, session] of Object.entries(state.sessions)) {
    if (session?.userId === target.id) delete state.sessions[token];
  }

  state.friendships = state.friendships.filter(key => !key.split(":").includes(target.id));
  state.friendRequests = state.friendRequests.filter(request =>
    request.fromUserId !== target.id && request.toUserId !== target.id
  );
  for (const user of Object.values(state.users)) {
    if (Array.isArray(user.blockedUsers)) {
      user.blockedUsers = user.blockedUsers.filter(id => id !== target.id);
    }
  }

  await persist();
  res.json({ ok: true, username: target.username });
});

router.get("/users/:username", (req, res) => {
  const username = cleanText(req.params.username, USERNAME_MAX).toLowerCase();
  const user = Object.values(state.users).find(item => item.username.toLowerCase() === username);
  if (!user) return res.status(404).json({ error: "Profile not found." });
  const viewer = getSessionUser(req);
  const profile = publicUser(user, false);
  if (viewer) {
    profile.mutualFriends = getMutualFriends(viewer.id, user.id);
    profile.isSelf = viewer.id === user.id;
    profile.isFriend = viewer.id !== user.id && areFriends(viewer.id, user.id);
    profile.isBlocked = viewer.id !== user.id && isBlocked(viewer.id, user.id);
    profile.friendRequestPending = viewer.id !== user.id && state.friendRequests.some(item =>
      (item.fromUserId === viewer.id && item.toUserId === user.id) ||
      (item.fromUserId === user.id && item.toUserId === viewer.id)
    );
  }
  res.json({ user: profile });
});

// Lightweight, temporary Global Chat. Messages intentionally stay in memory only.
const liveGlobalMessages = [];
const liveGlobalLastSent = new Map();
const LIVE_GLOBAL_MAX = 100;

router.get("/chat/live/messages", requireUser, (req, res) => {
  const user = req.user;
  res.set("Cache-Control", "no-store, no-cache, must-revalidate");
  res.json({
    messages: liveGlobalMessages.slice(-LIVE_GLOBAL_MAX),
    viewer: {
      id: user.id,
      username: user.username,
      displayName: user.displayName || user.username,
      avatarUrl: user.avatarUrl || "",
    },
  });
});

router.post("/chat/live/messages", requireUser, (req, res) => {
  const text = cleanText(req.body?.message, MAX_MESSAGE_LENGTH);
  if (!text) return res.status(400).json({ error: "Write a message first." });
  const now = Date.now();
  const address = String(req.ip || req.socket?.remoteAddress || "unknown");
  const lastSent = liveGlobalLastSent.get(address) || 0;
  if (now - lastSent < 900) return res.status(429).json({ error: "Please wait a moment before sending another message." });

  const user = req.user;
  const message = {
    id: randomUUID(),
    userId: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    avatarUrl: user.avatarUrl || "",
    message: text,
    createdAt: new Date(now).toISOString(),
  };
  liveGlobalLastSent.set(address, now);
  liveGlobalMessages.push(message);
  if (liveGlobalMessages.length > LIVE_GLOBAL_MAX) liveGlobalMessages.splice(0, liveGlobalMessages.length - LIVE_GLOBAL_MAX);
  res.status(201).json({ message });
});

router.get("/chat/messages", requireUser, (req, res) => {
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 100);
  const messages = state.messages.slice(-limit).map(message => {
    const user = state.users[message.userId];
    if (!user) return message;
    const hydrated = { ...message, username: user.username, displayName: user.displayName, avatarUrl: user.avatarUrl || "", roles: normalizeProfileRoles(user) };
    if (hydrated.replyTo?.userId && state.users[hydrated.replyTo.userId]) {
      const replyUser = state.users[hydrated.replyTo.userId];
      hydrated.replyTo = { ...hydrated.replyTo, username: replyUser.username, displayName: replyUser.displayName };
    }
    return hydrated;
  });
  res.set("Cache-Control", "no-store");
  res.json({ messages });
});

router.post("/backgrounds/upload", requireUser, express.raw({
  type: "application/octet-stream",
  limit: MAX_PROFILE_VIDEO_BYTES,
}), async (req, res) => {
  try {
    const url = await saveProfileBackgroundBuffer(
      req.body,
      req.get("x-background-mime"),
      req.user.id,
    );
    res.status(201).json({ url, kind: "background" });
  } catch (error) {
    res.status(400).json({ error: error.message || "Background upload failed." });
  }
});

router.post("/chat/uploads", requireUser, async (req, res) => {
  const kind = ["image","gif","sticker","background"].includes(req.body?.kind) ? req.body.kind : "image";
  try {
    const url = kind === "background"
      ? await saveProfileBackground(req.body?.data, req.user.id)
      : await saveImage(req.body?.data, req.user.id, "chat-" + kind);
    if (!url) return res.status(400).json({ error: "Choose a file first." });
    res.status(201).json({ url, kind });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

router.post("/chat/messages", requireUser, async (req, res) => {
  const text = cleanText(req.body?.message, MAX_MESSAGE_LENGTH);
  const attachment = req.body?.attachment && typeof req.body.attachment === "object" ? req.body.attachment : null;
  const replyId = cleanText(req.body?.replyTo, 80);
  if (!text && !attachment) return res.status(400).json({ error: "Message cannot be empty." });
  if (attachment) {
    const url = typeof attachment.url === "string" ? attachment.url : "";
    const validLocalAttachment = url.startsWith("/uploads/") && ["image","sticker"].includes(attachment.kind);
    let validGif = false;
    if (attachment.kind === "gif" && /^https:\/\//i.test(url)) {
      try {
        const host = new URL(url).hostname.toLowerCase();
        validGif = host === "giphy.com" || host.endsWith(".giphy.com");
      } catch {}
    }
    if (!validLocalAttachment && !validGif) {
      return res.status(400).json({ error: "Invalid attachment." });
    }
  }

  const now = Date.now();
  const last = state.messages.slice().reverse().find(message => message.userId === req.user.id);
  if (last && now - Date.parse(last.createdAt) < 1000) return res.status(429).json({ error: "Slow down a little." });

  const replied = replyId ? findMessage(replyId) : null;
  const message = {
    id: randomUUID(),
    userId: req.user.id,
    username: req.user.username,
    displayName: req.user.displayName,
    avatarUrl: req.user.avatarUrl || "",
    roles: normalizeProfileRoles(req.user),
    message: text,
    attachments: attachment ? [{ url: attachment.url, kind: attachment.kind, name: cleanText(attachment.name, 80) }] : [],
    replyTo: replied ? {
      id: replied.id, userId: replied.userId, username: replied.username,
      displayName: replied.displayName, message: replied.message || "[attachment]",
    } : null,
    reactions: [],
    deletedAt: "",
    deletedBy: "",
    createdAt: new Date(now).toISOString(),
    editedAt: "",
  };

  state.messages.push(message);
  if (state.messages.length > MAX_MESSAGES) state.messages = state.messages.slice(-MAX_MESSAGES);
  await persist();
  const hydratedMessage = {
    ...message,
    username: req.user.username,
    displayName: req.user.displayName,
    avatarUrl: req.user.avatarUrl || "",
    roles: normalizeProfileRoles(req.user),
  };
  res.status(201).json({ message: hydratedMessage });
});

router.patch("/chat/messages/:id", requireUser, async (req, res) => {
  const message = findMessage(req.params.id);
  if (!message) return res.status(404).json({ error: "Message not found." });
  if (message.userId !== req.user.id) return res.status(403).json({ error: "You can only edit your own messages." });
  if (message.deletedAt) return res.status(400).json({ error: "Deleted messages cannot be edited." });
  const text = cleanText(req.body?.message, MAX_MESSAGE_LENGTH);
  if (!text && !(message.attachments || []).length) return res.status(400).json({ error: "Message cannot be empty." });
  message.message = text;
  message.editedAt = new Date().toISOString();
  await persist();
  res.json({ message });
});

router.delete("/chat/messages/:id", requireUser, async (req, res) => {
  const message = findMessage(req.params.id);
  const index = state.messages.findIndex(item => item.id === req.params.id);
  if (index < 0 || state.messages[index].userId !== req.user.id) return res.status(404).json({ error: "Message not found." });
  const deletedId = state.messages[index].id;
  state.messages.splice(index, 1);
  for (const item of state.messages) if (item.replyTo?.id === deletedId) item.replyTo = null;
  await persist();
  res.json({ ok: true, deleted: true });
});

router.patch("/chat/messages/:id/reactions", requireUser, async (req, res) => {
  const message = findMessage(req.params.id);
  if (!message) return res.status(404).json({ error: "Message not found." });
  if (message.deletedAt) return res.status(400).json({ error: "Deleted messages cannot receive reactions." });

  const kind = req.body?.kind === "sticker" ? "sticker" : "emoji";
  const emoji = cleanText(req.body?.emoji, 8);
  const stickerUrl = cleanText(req.body?.stickerUrl, 1000);
  const stickerName = cleanText(req.body?.stickerName, 80) || "Sticker";

  if (kind === "emoji" && (!emoji || emoji.length > MAX_REACTION_TEXT)) {
    return res.status(400).json({ error: "Reaction is not available." });
  }
  if (kind === "sticker" && !stickerUrl.startsWith("/uploads/")) {
    return res.status(400).json({ error: "Invalid sticker reaction." });
  }

  if (!Array.isArray(message.reactions)) message.reactions = [];
  let reaction = message.reactions.find(item => {
    const itemKind = item.kind === "sticker" ? "sticker" : "emoji";
    return itemKind === kind && (kind === "sticker" ? item.stickerUrl === stickerUrl : item.emoji === emoji);
  });

  if (!reaction) {
    reaction = kind === "sticker"
      ? { kind, stickerUrl, stickerName, users: [] }
      : { kind, emoji, users: [] };
    message.reactions.push(reaction);
  }

  const index = reaction.users.findIndex(user => user.userId === req.user.id);
  if (index >= 0) reaction.users.splice(index, 1);
  else reaction.users.push({ userId: req.user.id, username: req.user.username });

  if (!reaction.users.length) {
    message.reactions = message.reactions.filter(item => {
      const itemKind = item.kind === "sticker" ? "sticker" : "emoji";
      return itemKind !== kind || (kind === "sticker" ? item.stickerUrl !== stickerUrl : item.emoji !== emoji);
    });
  }

  await persist();
  res.json({ reactions: message.reactions });
});

router.post("/chat/messages/:id/forward", requireUser, async (req, res) => {
  const source = findMessage(req.params.id);
  if (!source) return res.status(404).json({ error: "Message not found." });
  if (source.deletedAt) return res.status(400).json({ error: "Deleted messages cannot be forwarded." });

  const targetType = cleanText(req.body?.targetType, 20) || "friend";
  if (targetType === "global") {
    return res.status(400).json({ error: "You cannot forward a Global Chat message to Global Chat." });
  }

  const target = findUser(cleanText(req.body?.recipientId, 80));
  if (!target || target.id === req.user.id) return res.status(400).json({ error: "Choose a friend to forward this message to." });
  if (!areFriends(req.user.id, target.id) || isBlocked(req.user.id, target.id)) {
    return res.status(403).json({ error: "You can only forward messages to a friend." });
  }

  const message = {
    id: randomUUID(),
    threadId: getDmThread(req.user.id, target.id, true).id,
    senderId: req.user.id,
    recipientId: target.id,
    sender: publicFriendUser(req.user),
    message: source.message || "",
    attachment: source.attachments?.[0] ? {...source.attachments[0]} : null,
    replyTo: null,
    reactions: [],
    deletedFor: [],
    forwarded: true,
    createdAt: new Date().toISOString(),
    editedAt: "",
  };
  state.dmMessages.push(message);
  if (state.dmMessages.length > 5000) state.dmMessages = state.dmMessages.slice(-5000);
  await persist();
  res.status(201).json({ message: publicDmMessage(message, req.user.id) });
});

router.post("/stickers/save", requireUser, async (req, res) => {
  const sourceId = cleanText(req.body?.sourceId, 80);
  const url = cleanText(req.body?.url, 1000);
  const name = cleanText(req.body?.name, 50) || "Sticker";
  const emoji = cleanText(req.body?.emoji, 8);
  const category = cleanText(req.body?.category, 24) || "Custom";
  const creatorUsername = cleanText(req.body?.creatorUsername, USERNAME_MAX);
  if (!sourceId || !/^\/uploads\/[A-Za-z0-9._-]+\.(png|jpe?g|webp|gif)$/i.test(url)) return res.status(400).json({ error: "Invalid sticker." });
  if (!Array.isArray(req.user.stickers)) req.user.stickers = [];
  const existing = req.user.stickers.find(item => item.sourceUrl === url || item.sourceId === sourceId);
  if (!existing) {
    req.user.stickers.unshift({ id: randomUUID(), sourceId, sourceUrl: url, url, name, emoji, category, savedFromUsername: creatorUsername, createdAt: new Date().toISOString() });
    req.user.stickers = req.user.stickers.slice(0, MAX_STICKERS);
    await persist();
  }
  res.json({ stickers: req.user.stickers });
});
router.delete("/stickers/saved/:id", requireUser, async (req, res) => {
  if (!Array.isArray(req.user.stickers)) req.user.stickers = [];
  const before = req.user.stickers.length;
  req.user.stickers = req.user.stickers.filter(item => item.id !== req.params.id || !item.sourceUrl);
  if (req.user.stickers.length === before) return res.status(404).json({ error: "Saved sticker not found." });
  await persist();
  res.json({ stickers: req.user.stickers });
});

router.post("/stickers/create", requireUser, async (req, res) => {
  try {
    const name = cleanText(req.body?.name, 50) || "My Sticker";
    const emoji = cleanText(req.body?.emoji, 8);
    const category = cleanText(req.body?.category, 24) || "Custom";
    const data = req.body?.data;
    const url = await saveImage(data, req.user.id, "sticker");
    if (!url) return res.status(400).json({ error: "Upload a sticker image first." });
    if (!Array.isArray(req.user.stickers)) req.user.stickers = [];
    const existing = req.user.stickers.find(sticker => sticker.url === url);
    if (!existing) {
      req.user.stickers.unshift({
        id: randomUUID(),
        url,
        name,
        emoji,
        category,
        createdAt: new Date().toISOString()
      });
      req.user.stickers = req.user.stickers.slice(0, MAX_STICKERS);
      await persist();
    }
    res.status(201).json({ sticker: req.user.stickers[0], stickers: req.user.stickers });
  } catch (error) {
    res.status(400).json({ error: error.message || "Unable to create sticker." });
  }
});




// Friends / direct-message helpers
function findUser(id) {
  return state.users[id] || null;
}

function isUserOnline(userId) {
  const cutoff = Date.now() - 2 * 60 * 1000;
  return Object.values(state.sessions).some(session =>
    session?.kind === "active" &&
    session.userId === userId &&
    session.lastSeen &&
    session.lastSeen > cutoff
  );
}

function publicFriendUser(user) {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarUrl: user.avatarUrl || "",
    status: user.status || "",
    isOnline: isUserOnline(user.id),
    isOwner: String(user.username || "").toLowerCase() === "lunar",
    isSiteManager: isSiteManager(user),
    roles: normalizeProfileRoles(user),
  };
}

function getMutualFriends(viewerId, targetId) {
  if (!viewerId || !targetId || viewerId === targetId) return [];
  const viewerFriends = new Set();
  const targetFriends = new Set();
  for (const key of state.friendships) {
    const ids = key.split(":");
    if (ids.includes(viewerId)) viewerFriends.add(ids.find(id => id !== viewerId));
    if (ids.includes(targetId)) targetFriends.add(ids.find(id => id !== targetId));
  }
  return [...viewerFriends]
    .filter(id => targetFriends.has(id))
    .map(findUser)
    .filter(Boolean)
    .filter(user => !state.users[viewerId]?.blockedUsers?.includes(user.id))
    .slice(0, 12)
    .map(publicFriendUser);
}

function publicFriendUserForViewer(user, viewerId) {
  const result = publicFriendUser(user);
  result.mutualFriends = getMutualFriends(viewerId, user.id);
  result.isFriend = areFriends(viewerId, user.id);
  result.isBlocked = isBlocked(viewerId, user.id);
  return result;
}

function friendshipKey(a, b) {
  return [a, b].sort().join(":");
}

function areFriends(a, b) {
  return state.friendships.includes(friendshipKey(a, b));
}

function isBlocked(a, b) {
  const one = findUser(a);
  const two = findUser(b);
  return Boolean(one?.blockedUsers?.includes(b) || two?.blockedUsers?.includes(a));
}

function getDmThread(a, b, create = true) {
  const key = friendshipKey(a, b);
  if (!state.dmThreads[key] && create) {
    state.dmThreads[key] = { id: key, userIds: [a, b] };
  }
  return state.dmThreads[key] || null;
}

function publicDmMessage(message, viewerId) {
  const currentSender = state.users[message.senderId];
  const currentRecipient = state.users[message.recipientId];
  const base = {
    ...message,
    sender: currentSender ? publicFriendUser(currentSender) : message.sender,
    recipient: currentRecipient ? publicFriendUser(currentRecipient) : message.recipient,
    reactions: (message.reactions || []).map(reaction => ({
      kind: reaction.kind === "sticker" ? "sticker" : "emoji",
      emoji: reaction.emoji || "",
      stickerUrl: reaction.stickerUrl || "",
      stickerName: reaction.stickerName || "",
      users: (reaction.users || []).map(user => ({ userId: user.userId, username: user.username })),
    })),
  };
  if (message.deletedAt) {
    return {
      id: message.id,
      threadId: message.threadId,
      senderId: message.senderId,
      recipientId: message.recipientId,
      sender: message.sender,
      message: "",
      attachment: null,
      replyTo: null,
      reactions: [],
      deletedAt: message.deletedAt,
      deletedBy: message.deletedBy || "",
      forwarded: Boolean(message.forwarded),
      createdAt: message.createdAt,
      editedAt: "",
    };
  }
  return base;
}
function publicGifFavorite(gif) {
  return {
    id: cleanText(gif.id, 100),
    title: cleanText(gif.title, 120),
    url: cleanText(gif.url, 1000),
    preview: cleanText(gif.url || gif.preview, 1000),
  };
}

router.get("/friends/bootstrap", requireUser, (req, res) => {
  const me = req.user;
  if (!me.dmReadAt || typeof me.dmReadAt !== "object") me.dmReadAt = {};

  const ids = new Set();
  for (const key of state.friendships) {
    const pair = key.split(":");
    if (pair.includes(me.id)) {
      const id = pair.find(value => value !== me.id);
      if (id) ids.add(id);
    }
  }
  // Include accepted requests as a compatibility fallback, even if a
  // partially populated friendships array exists in an older data file.
  for (const request of state.friendRequests) {
    if (request?.status !== "accepted") continue;
    const otherId = request.fromUserId === me.id ? request.toUserId
      : request.toUserId === me.id ? request.fromUserId : null;
    if (otherId && otherId !== me.id && state.users[otherId]) ids.add(otherId);
  }
  for (const thread of Object.values(state.dmThreads)) {
    if (thread?.userIds?.includes(me.id)) {
      const id = thread.userIds.find(value => value !== me.id);
      if (id) ids.add(id);
    }
  }

  const conversationUsers = [...ids]
    .map(findUser)
    .filter(Boolean)
    .filter(user => user.id !== me.id)
    .filter(user => !me.blockedUsers?.includes(user.id));

  const friends = conversationUsers.map(user => publicFriendUserForViewer(user, me.id));

  const incoming = state.friendRequests
    .filter(item => item.toUserId === me.id && item.status === "pending")
    .map(item => ({ ...item, from: publicFriendUser(findUser(item.fromUserId)) }))
    .filter(item => item.from);

  const outgoing = state.friendRequests
    .filter(item => item.fromUserId === me.id && item.status === "pending")
    .map(item => ({ ...item, to: publicFriendUser(findUser(item.toUserId)) }))
    .filter(item => item.to);

  const threads = conversationUsers.map(friend => {
    const thread = getDmThread(me.id, friend.id, false);
    const last = thread ? state.dmMessages.slice().reverse().find(message =>
      thread.userIds.includes(message.senderId) &&
      thread.userIds.includes(message.recipientId) &&
      !(message.deletedFor || []).includes(me.id)
    ) : null;
    const unreadSince = Number(me.dmReadAt?.[thread?.id] || 0);
    const unreadCount = thread
      ? state.dmMessages.filter(message =>
          message.threadId === thread.id &&
          message.recipientId === me.id &&
          !message.deletedAt &&
          Date.parse(message.createdAt) > unreadSince &&
          !me.blockedUsers?.includes(message.senderId)
        ).length
      : 0;
    return {
      friend,
      lastMessage: last ? publicDmMessage(last, me.id) : null,
      unreadCount,
    };
  });

  const unread = state.dmMessages
    .filter(message =>
      message.recipientId === me.id &&
      !message.deletedAt &&
      !me.blockedUsers?.includes(message.senderId) &&
      Date.parse(message.createdAt) > Number(me.dmReadAt?.[message.threadId] || 0)
    )
    .slice(-50)
    .map(message => ({
      id: message.id,
      threadId: message.threadId,
      sender: publicFriendUser(findUser(message.senderId)),
      message: message.message || (message.attachment?.kind === "gif" ? "Sent a GIF" : "Sent a sticker"),
      createdAt: message.createdAt,
    }))
    .filter(item => item.sender);

  const blocked = (me.blockedUsers || []).map(findUser).filter(Boolean).map(publicFriendUser);
  const unreadCount = incoming.length + unread.length;

  res.json({
    user: publicUser(me, true),
    friends,
    incoming,
    outgoing,
    threads,
    blocked,
    unread,
    unreadCount,
    gifFavorites: (me.gifFavorites || []).map(publicGifFavorite),
  });
});

router.get("/friends/dms/notifications", requireUser, (req, res) => {
  // This feed intentionally ignores dmReadAt so an open conversation still gets a toast.
  const after = Number(req.query.after);
  const since = Number.isFinite(after) && after > 0 ? after : Date.now();
  const blocked = new Set(req.user.blockedUsers || []);
  const messages = state.dmMessages
    .filter(message => message.recipientId === req.user.id && !message.deletedAt && !blocked.has(message.senderId) && Date.parse(message.createdAt) > since)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(0, 50)
    .map(message => ({
      id: message.id,
      threadId: message.threadId,
      sender: publicFriendUser(findUser(message.senderId)),
      message: message.message || (message.attachment?.kind === "gif" ? "Sent a GIF" : message.attachment?.kind === "image" ? "Sent an image" : "Sent a sticker"),
      createdAt: message.createdAt,
    }))
    .filter(item => item.sender);
  res.set("Cache-Control", "no-store");
  res.json({ messages });
});
router.get("/friends/users", requireUser, (req, res) => {
  const q = cleanText(req.query.q, 40).toLowerCase();
  if (q.length < 2) return res.json({ users: [] });
  const users = Object.values(state.users)
    .filter(user => user.id !== req.user.id)
    .filter(user => !req.user.blockedUsers?.includes(user.id))
    .filter(user => user.username.toLowerCase().includes(q) || user.displayName.toLowerCase().includes(q))
    .slice(0, 20)
    .map(publicFriendUser);
  res.json({ users });
});

router.post("/friends/requests", requireUser, async (req, res) => {
  const username = cleanText(req.body?.username, USERNAME_MAX).toLowerCase();
  const target = Object.values(state.users).find(user => user.username.toLowerCase() === username);
  if (!target) return res.status(404).json({ error: "User not found." });
  if (target.id === req.user.id) return res.status(400).json({ error: "You cannot add yourself." });
  if (isBlocked(req.user.id, target.id)) return res.status(403).json({ error: "This user is blocked." });
  if (areFriends(req.user.id, target.id)) return res.status(409).json({ error: "You are already friends." });

  const existing = state.friendRequests.find(item =>
    item.status === "pending" &&
    ((item.fromUserId === req.user.id && item.toUserId === target.id) ||
     (item.fromUserId === target.id && item.toUserId === req.user.id))
  );
  if (existing) return res.status(409).json({ error: "A friend request is already pending." });

  const request = {
    id: randomUUID(),
    fromUserId: req.user.id,
    toUserId: target.id,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  state.friendRequests.push(request);
  await persist();
  res.status(201).json({ request });
});

router.patch("/friends/requests/:id", requireUser, async (req, res) => {
  const request = state.friendRequests.find(item => item.id === req.params.id && item.toUserId === req.user.id);
  if (!request || request.status !== "pending") return res.status(404).json({ error: "Friend request not found." });
  const action = cleanText(req.body?.action, 10);
  if (!["accept","decline"].includes(action)) return res.status(400).json({ error: "Invalid request action." });

  request.status = action === "accept" ? "accepted" : "declined";
  request.respondedAt = new Date().toISOString();
  if (action === "accept") {
    const key = friendshipKey(request.fromUserId, request.toUserId);
    if (!state.friendships.includes(key)) state.friendships.push(key);
  }
  await persist();
  res.json({ ok: true, status: request.status });
});

router.delete("/friends/:userId", requireUser, async (req, res) => {
  const userId = req.params.userId;
  state.friendships = state.friendships.filter(key => key !== friendshipKey(req.user.id, userId));
  await persist();
  res.json({ ok: true });
});

router.get("/friends/blocked", requireUser, (req, res) => {
  const blocked = (req.user.blockedUsers || []).map(findUser).filter(Boolean).map(publicFriendUser);
  res.json({ users: blocked });
});

router.delete("/friends/blocked/:userId", requireUser, async (req, res) => {
  req.user.blockedUsers = (req.user.blockedUsers || []).filter(id => id !== req.params.userId);
  await persist();
  res.json({ ok: true });
});

router.post("/friends/block/:userId", requireUser, async (req, res) => {
  const target = findUser(req.params.userId);
  if (!target || target.id === req.user.id) return res.status(404).json({ error: "User not found." });
  if (!Array.isArray(req.user.blockedUsers)) req.user.blockedUsers = [];
  if (!req.user.blockedUsers.includes(target.id)) req.user.blockedUsers.push(target.id);
  state.friendships = state.friendships.filter(key => key !== friendshipKey(req.user.id, target.id));
  await persist();
  res.json({ ok: true });
});

router.post("/friends/report/:userId", requireUser, async (req, res) => {
  const target = findUser(req.params.userId);
  if (!target || target.id === req.user.id) return res.status(404).json({ error: "User not found." });
  state.reports.push({
    id: randomUUID(),
    reporterId: req.user.id,
    reportedUserId: target.id,
    reason: cleanText(req.body?.reason, 300) || "Reported as spam",
    createdAt: new Date().toISOString(),
  });
  await persist();
  res.json({ ok: true });
});

router.get("/friends/dms/:friendId/messages", requireUser, (req, res) => {
  const friend = findUser(req.params.friendId);
  if (!friend || friend.id === req.user.id) return res.status(404).json({ error: "User not found." });
  if (isBlocked(req.user.id, friend.id)) return res.status(403).json({ error: "Messaging is blocked." });
  const thread = getDmThread(req.user.id, friend.id, false);
  const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 100, 1), 100);
  const messages = thread
    ? state.dmMessages.filter(message => thread.userIds.includes(message.senderId) && thread.userIds.includes(message.recipientId))
        .slice(-limit).map(message => publicDmMessage(message, req.user.id)).filter(Boolean)
    : [];
  res.json({ messages });
});

router.post("/friends/dms/:friendId/messages", requireUser, async (req, res) => {
  const friend = findUser(req.params.friendId);
  if (!friend || friend.id === req.user.id) return res.status(404).json({ error: "User not found." });
  if (isBlocked(req.user.id, friend.id)) return res.status(403).json({ error: "Messaging is blocked." });

  const text = cleanText(req.body?.message, MAX_MESSAGE_LENGTH);
  const attachment = req.body?.attachment && typeof req.body.attachment === "object" ? req.body.attachment : null;
  if (!text && !attachment) return res.status(400).json({ error: "Message cannot be empty." });
  if (attachment) {
    const validGif = attachment.kind === "gif" && typeof attachment.url === "string" && /^https:\/\//i.test(attachment.url);
    const validImage = attachment.kind === "image" && typeof attachment.url === "string" && attachment.url.startsWith("/uploads/");
    const validSticker = attachment.kind === "sticker" && typeof attachment.url === "string" && attachment.url.startsWith("/uploads/");
    if (!validGif && !validImage && !validSticker) return res.status(400).json({ error: "Invalid attachment." });
  }

  const thread = getDmThread(req.user.id, friend.id, true);
  const replyId = cleanText(req.body?.replyTo, 80);
  const replied = replyId ? state.dmMessages.find(message => message.id === replyId && thread.userIds.includes(message.senderId) && thread.userIds.includes(message.recipientId)) : null;
  const message = {
    id: randomUUID(),
    threadId: thread.id,
    senderId: req.user.id,
    recipientId: friend.id,
    sender: publicFriendUser(req.user),
    message: text,
    attachment: attachment ? {
      kind: attachment.kind === "sticker" ? "sticker" : (attachment.kind === "image" ? "image" : "gif"),
      url: cleanText(attachment.url, 1000),
      title: cleanText(attachment.title, 120),
      name: cleanText(attachment.name, 80)
    } : null,
    replyTo: replied ? { id: replied.id, sender: publicFriendUser(findUser(replied.senderId)), message: replied.message || "[GIF]" } : null,
    reactions: [],
    deletedFor: [],
    deletedAt: "",
    deletedBy: "",
    createdAt: new Date().toISOString(),
    editedAt: "",
  };
  state.dmMessages.push(message);
  if (state.dmMessages.length > 5000) state.dmMessages = state.dmMessages.slice(-5000);
  await persist();
  res.status(201).json({ message: publicDmMessage(message, req.user.id) });
});

router.post("/friends/dms/:friendId/read", requireUser, async (req, res) => {
  const friend = findUser(req.params.friendId);
  if (!friend || friend.id === req.user.id) return res.status(404).json({ error: "User not found." });
  if (isBlocked(req.user.id, friend.id)) return res.status(403).json({ error: "Messaging is blocked." });
  const thread = getDmThread(req.user.id, friend.id, false);
  if (!thread) return res.json({ ok: true });
  if (!req.user.dmReadAt || typeof req.user.dmReadAt !== "object") req.user.dmReadAt = {};
  req.user.dmReadAt[thread.id] = Date.now();
  await persist();
  res.json({ ok: true });
});

router.patch("/friends/dms/messages/:id", requireUser, async (req, res) => {
  const message = state.dmMessages.find(item => item.id === req.params.id);
  if (!message || message.senderId !== req.user.id) return res.status(404).json({ error: "Message not found." });
  if (message.deletedAt) return res.status(400).json({ error: "Deleted messages cannot be edited." });
  const text = cleanText(req.body?.message, MAX_MESSAGE_LENGTH);
  if (!text && !message.attachment) return res.status(400).json({ error: "Message cannot be empty." });
  message.message = text;
  message.editedAt = new Date().toISOString();
  await persist();
  res.json({ message: publicDmMessage(message, req.user.id) });
});

router.delete("/friends/dms/messages/:id", requireUser, async (req, res) => {
  const index = state.dmMessages.findIndex(item => item.id === req.params.id);
  if (index < 0 || state.dmMessages[index].senderId !== req.user.id) return res.status(404).json({ error: "Message not found." });
  const deletedId = state.dmMessages[index].id;
  state.dmMessages.splice(index, 1);
  for (const item of state.dmMessages) if (item.replyTo?.id === deletedId) item.replyTo = null;
  await persist();
  res.json({ ok: true, deleted: true });
});

router.patch("/friends/dms/messages/:id/reactions", requireUser, async (req, res) => {
  const message = state.dmMessages.find(item => item.id === req.params.id);
  if (!message || ![message.senderId, message.recipientId].includes(req.user.id)) return res.status(404).json({ error: "Message not found." });
  if (message.deletedAt) return res.status(400).json({ error: "Deleted messages cannot receive reactions." });

  const kind = req.body?.kind === "sticker" ? "sticker" : "emoji";
  const emoji = cleanText(req.body?.emoji, 8);
  const stickerUrl = cleanText(req.body?.stickerUrl, 1000);
  const stickerName = cleanText(req.body?.stickerName, 80) || "Sticker";

  if (kind === "emoji" && (!emoji || Array.from(emoji).length > MAX_REACTION_TEXT)) {
    return res.status(400).json({ error: "Reaction is not available." });
  }
  if (kind === "sticker" && !stickerUrl.startsWith("/uploads/")) {
    return res.status(400).json({ error: "Invalid sticker reaction." });
  }

  if (!Array.isArray(message.reactions)) message.reactions = [];
  let reaction = message.reactions.find(item => {
    const itemKind = item.kind === "sticker" ? "sticker" : "emoji";
    return itemKind === kind && (kind === "sticker" ? item.stickerUrl === stickerUrl : item.emoji === emoji);
  });

  if (!reaction) {
    reaction = kind === "sticker"
      ? { kind, stickerUrl, stickerName, users: [] }
      : { kind, emoji, users: [] };
    message.reactions.push(reaction);
  }

  const index = reaction.users.findIndex(user => user.userId === req.user.id);
  if (index >= 0) reaction.users.splice(index, 1);
  else reaction.users.push({ userId: req.user.id, username: req.user.username });

  if (!reaction.users.length) {
    message.reactions = message.reactions.filter(item => {
      const itemKind = item.kind === "sticker" ? "sticker" : "emoji";
      return itemKind !== kind || (kind === "sticker" ? item.stickerUrl !== stickerUrl : item.emoji !== emoji);
    });
  }

  await persist();
  res.json({ reactions: message.reactions });
});

router.post("/friends/dms/messages/:id/forward", requireUser, async (req, res) => {
  const source = state.dmMessages.find(item => item.id === req.params.id);
  if (!source) return res.status(404).json({ error: "Message not found." });
  if (![source.senderId, source.recipientId].includes(req.user.id)) return res.status(403).json({ error: "You cannot forward this message." });

  const targetType = cleanText(req.body?.targetType, 20) || "friend";
  if (targetType === "global") {
    const message = {
      id: randomUUID(),
      userId: req.user.id,
      username: req.user.username,
      displayName: req.user.displayName,
      avatarUrl: req.user.avatarUrl || "",
      message: source.message || "",
      attachments: source.attachment ? [{...source.attachment}] : [],
      replyTo: null,
      reactions: [],
      forwarded: true,
      createdAt: new Date().toISOString(),
      editedAt: "",
    };
    state.messages.push(message);
    if (state.messages.length > MAX_MESSAGES) state.messages = state.messages.slice(-MAX_MESSAGES);
    await persist();
    return res.status(201).json({ message });
  }

  const target = findUser(cleanText(req.body?.recipientId, 80));
  if (!target || target.id === req.user.id || target.id === source.senderId || target.id === source.recipientId) {
    return res.status(400).json({ error: "You cannot forward a message to the same conversation." });
  }
  if (!areFriends(req.user.id, target.id) || isBlocked(req.user.id, target.id)) {
    return res.status(403).json({ error: "You can only forward to a friend." });
  }

  const thread = getDmThread(req.user.id, target.id, true);
  const message = {
    id: randomUUID(), threadId: thread.id, senderId: req.user.id, recipientId: target.id,
    sender: publicFriendUser(req.user), message: source.message, attachment: source.attachment ? {...source.attachment} : null,
    replyTo: null, reactions: [], deletedFor: [], forwarded: true, createdAt: new Date().toISOString(), editedAt: "",
  };
  state.dmMessages.push(message);
  await persist();
  res.status(201).json({ message: publicDmMessage(message, req.user.id) });
});

router.post("/friends/gifs/favorites", requireUser, async (req, res) => {
  const favorite = publicGifFavorite(req.body?.gif || {});
  if (!favorite.id || !favorite.url) return res.status(400).json({ error: "Invalid GIF." });
  if (!Array.isArray(req.user.gifFavorites)) req.user.gifFavorites = [];
  if (!req.user.gifFavorites.some(item => item.id === favorite.id)) req.user.gifFavorites.unshift(favorite);
  req.user.gifFavorites = req.user.gifFavorites.slice(0, 200);
  await persist();
  res.json({ favorites: req.user.gifFavorites.map(publicGifFavorite) });
});

router.delete("/friends/gifs/favorites/:id", requireUser, async (req, res) => {
  if (!Array.isArray(req.user.gifFavorites)) req.user.gifFavorites = [];
  req.user.gifFavorites = req.user.gifFavorites.filter(item => item.id !== req.params.id);
  await persist();
  res.json({ favorites: req.user.gifFavorites.map(publicGifFavorite) });
});

router.get("/friends/gifs/config", requireUser, (_req, res) => {
  if (!process.env.GIPHY_API_KEY) return res.status(503).json({ error: "GIF search is not configured. Add GIPHY_API_KEY to Railway variables." });
  res.json({ apiKey: process.env.GIPHY_API_KEY });
});


const MAX_AI_CHATS_PER_USER = 50;
const MAX_AI_MESSAGES_PER_CHAT = 100;
const MAX_AI_TEXT_LENGTH = 20000;

function publicAiChat(chat, includeMessages = false) {
  const result = {
    id: chat.id,
    title: chat.title,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    messageCount: Array.isArray(chat.messages) ? chat.messages.length : 0,
  };
  if (includeMessages) result.messages = Array.isArray(chat.messages) ? chat.messages : [];
  return result;
}

function getUserAiChats(userId) {
  if (!Array.isArray(state.aiChats[userId])) state.aiChats[userId] = [];
  return state.aiChats[userId];
}

router.get("/ai/chats", requireUser, (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ chats: getUserAiChats(req.user.id).slice().sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).map(chat => publicAiChat(chat)) });
});

router.post("/ai/chats", requireUser, async (req, res) => {
  const chats = getUserAiChats(req.user.id);
  if (chats.length >= MAX_AI_CHATS_PER_USER) return res.status(400).json({ error: "You have reached the 50-chat limit. Delete an older chat to create another." });
  const now = new Date().toISOString();
  const chat = { id: randomUUID(), title: "New chat", createdAt: now, updatedAt: now, messages: [] };
  chats.unshift(chat);
  await persist();
  res.status(201).json({ chat: publicAiChat(chat, true) });
});

router.get("/ai/chats/:id", requireUser, (req, res) => {
  const chat = getUserAiChats(req.user.id).find(item => item.id === req.params.id);
  if (!chat) return res.status(404).json({ error: "Chat not found." });
  res.set("Cache-Control", "no-store");
  res.json({ chat: publicAiChat(chat, true) });
});

router.delete("/ai/chats/:id", requireUser, async (req, res) => {
  const chats = getUserAiChats(req.user.id);
  const index = chats.findIndex(item => item.id === req.params.id);
  if (index < 0) return res.status(404).json({ error: "Chat not found." });
  chats.splice(index, 1);
  await persist();
  res.json({ ok: true });
});

router.post("/ai/chats/:id/messages", requireUser, async (req, res) => {
  const apiKey = process.env.NOTRACK_API_KEY || process.env.NOTRACK_KEY;
  if (!apiKey) return res.status(503).json({ error: "AI is not configured yet. Add NOTRACK_API_KEY to your server environment variables." });

  const chat = getUserAiChats(req.user.id).find(item => item.id === req.params.id);
  if (!chat) return res.status(404).json({ error: "Chat not found." });
  if (!Array.isArray(chat.messages)) chat.messages = [];
  if (chat.messages.length >= MAX_AI_MESSAGES_PER_CHAT - 2) return res.status(400).json({ error: "This chat has reached its message limit. Start a new chat to continue." });

  const message = cleanText(req.body?.message, MAX_AI_TEXT_LENGTH);
  const attachments = Array.isArray(req.body?.attachments) ? req.body.attachments.slice(0, 3) : [];
  const attachmentLabels = [];
  const documentTexts = [];

  for (const attachment of attachments) {
    const name = cleanText(attachment?.name, 160) || "attachment";
    const type = String(attachment?.type || "").toLowerCase();
    attachmentLabels.push(name);

    if (type === "text/plain" || name.toLowerCase().endsWith(".txt")) {
      const text = typeof attachment?.text === "string" ? attachment.text.slice(0, 12000) : "";
      if (text) documentTexts.push("Contents of " + name + ":\n" + text);
      continue;
    }

    if (type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(name)) {
      return res.status(400).json({ error: "NoTrack currently accepts text only. .txt documents work, but image uploads cannot be analyzed by this AI provider yet." });
    }

    return res.status(400).json({ error: "Only .txt files are supported by the configured AI provider." });
  }

  if (!message && !attachments.length) return res.status(400).json({ error: "Write a message or attach a file first." });

  const userText = [message, ...documentTexts].filter(Boolean).join("\n\n").slice(0, MAX_AI_TEXT_LENGTH);
  const savedUserText = [message, ...documentTexts, ...attachmentLabels.map(name => "[Attachment: " + name + "]")].filter(Boolean).join("\n\n").slice(0, MAX_AI_TEXT_LENGTH);
  const history = chat.messages.slice(-12).map(item => ({
    role: item.role === "assistant" ? "assistant" : "user",
    content: String(item.content || "").slice(0, MAX_AI_TEXT_LENGTH),
  }));
  const messages = [
    {
      role: "system",
      content: "You are Lunar AI, a capable, patient, school-appropriate general learning and coding assistant. Help with programming and debugging across languages and tools; mathematics from arithmetic through algebra, geometry, statistics, and calculus; reading comprehension, writing, grammar, literature, science, history, geography, civics, and social studies; and everyday questions. Adapt explanations to the user's level and request. For coding, explain the cause of errors, provide correct runnable examples, identify the language and environment assumptions, and avoid inventing APIs. For math, show clear step-by-step working, define variables, keep equations readable, and verify the result. Use standard mathematical Unicode symbols where appropriate, such as +, −, ×, ÷, =, ≠, ≈, <, >, ≤, ≥, ±, √, ∛, π, θ, ∠, °, ∞, ∑, ∫, →, ⇔, and fractions; use conventional notation rather than decorative symbol strings, emoji, or random punctuation. Never output malformed symbol sequences such as (:*&:) or substitute random characters for equations. If a symbol may be unfamiliar, explain it. Prefer clean Unicode math notation that displays reliably; use simple text equations when a symbol is unavailable. Structure longer answers with headings, numbered steps, bullets, and fenced code blocks with language labels. For reading and social studies, distinguish evidence from interpretation and do not invent quotations or sources. Be accurate, state uncertainty, and ask one concise clarifying question only when necessary.",
    },
    ...history,
    { role: "user", content: userText || "Please analyze the attached text document and help me understand it." },
  ];

  let providerTimeout;
  try {
    const providerController = new AbortController();
    providerTimeout = setTimeout(() => providerController.abort(), 45000);
    const response = await fetch("https://api.notrack.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "authorization": "Bearer " + apiKey,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "notrack-uncensored",
        messages,
        temperature: 0.7,
        max_tokens: 1200,
      }),
      signal: providerController.signal,
    });
    clearTimeout(providerTimeout);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const providerMessage = cleanText(data?.error?.message || data?.message, 300);
      console.warn("[Lunar AI] NoTrack request failed:", response.status, providerMessage);
      if (response.status === 401) {
        return res.status(502).json({ error: "NoTrack rejected the API key. Check the NOTRACK_API_KEY server variable." });
      }
      if (response.status === 402) {
        return res.status(502).json({ error: "The NoTrack API account has run out of available credit." });
      }
      if (response.status === 429) {
        return res.status(502).json({ error: "NoTrack is busy or the API rate limit was reached. Please try again shortly." });
      }
      return res.status(502).json({ error: "NoTrack could not answer right now. Please try again in a moment." });
    }

    const answer = (typeof data?.choices?.[0]?.message?.content === "string"
      ? data.choices[0].message.content
      : "").trim();
    if (!answer) return res.status(502).json({ error: "The AI returned an empty response. Please try again." });

    const now = new Date().toISOString();
    const userEntry = { id: randomUUID(), role: "user", content: savedUserText || "Please analyze the attached text document.", attachments: attachmentLabels, createdAt: now };
    const assistantEntry = { id: randomUUID(), role: "assistant", content: answer, attachments: [], createdAt: new Date().toISOString() };
    chat.messages.push(userEntry, assistantEntry);
    if (chat.messages.length > MAX_AI_MESSAGES_PER_CHAT) chat.messages.splice(0, chat.messages.length - MAX_AI_MESSAGES_PER_CHAT);
    if (chat.title === "New chat") chat.title = cleanText(message || attachmentLabels[0] || "New chat", 60) || "New chat";
    chat.updatedAt = assistantEntry.createdAt;
    await persist();
    res.json({ chat: publicAiChat(chat, true), answer });
  } catch (error) {
    if (providerTimeout) clearTimeout(providerTimeout);
    console.warn("[Lunar AI] NoTrack request failed:", error.message);
    res.status(502).json({ error: "Could not reach the AI provider. Please try again in a moment." });
  }
});
await loadState();

export default router;

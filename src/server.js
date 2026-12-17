import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { server as wisp } from "@mercuryworkshop/wisp-js/server";
import chalk from "chalk";
import cookieParser from "cookie-parser";
import express from "express";
import basicAuth from "express-basic-auth";
import rateLimit from "express-rate-limit";
import config from "../config.js";
import { mountAnalytics } from "./analytics.js";
import { mountGhGames } from "./games.js";
import { injectVersionInfo, resolveVersionInfo } from "./version.js";
import communityRouter, { requireCommunityPageUser } from "./community.js";
import memberCounterRouter from "./member-counter.js";

console.log(chalk.yellow("🚀 Starting server..."));

const require = createRequire(import.meta.url);
const __dirname = process.cwd();

const DIST_DIR = path.join(__dirname, "dist");
const STATIC_DIR = path.join(__dirname, "static");

const VENDOR_MAP_PATH = path.join(DIST_DIR, ".runtime", "vendor-map.cjs");
const vendorMap = existsSync(VENDOR_MAP_PATH) ? require(VENDOR_MAP_PATH) : null;
const SERVE_DIR = vendorMap ? DIST_DIR : STATIC_DIR;
console.log(chalk.blue(`Serving from ${path.relative(__dirname, SERVE_DIR)}/`));
if (vendorMap) {
  console.log(chalk.blue(`Build ${vendorMap.build}, proxy scope ${vendorMap.scopes.uv}, scramjet ${vendorMap.scopes.scramjet}`));
} else if (existsSync(DIST_DIR)) {
  console.log(chalk.yellow("dist/ exists but has no .runtime/vendor-map.cjs, run `pnpm build`. Falling back to static/."));
}

const server = http.createServer();
const app = express();
app.set("trust proxy", 1);
const PORT = Number(process.env.PORT) || 16723;

wisp.options.allow_loopback_ips = false;
wisp.options.allow_private_ips = false;

const generalLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1200,
  standardHeaders: true,
  legacyHeaders: false,
  message: "Too many requests, please try again later.",
});

const aiLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 8,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many AI requests. Please wait a minute and try again." },
});

if (config.challenge !== false) {
  console.log(chalk.green("🔒 Password protection is enabled."));
  app.use(basicAuth({ users: config.users, challenge: true }));
}

mountGhGames(app);

app.use(cookieParser());
app.use(express.json({ limit: "72mb" }));
app.use(express.urlencoded({ extended: true }));

app.use("/api", generalLimiter);
app.use("/api/ai/chats/:id/messages", aiLimiter);
app.use("/api", memberCounterRouter);
app.use("/api", communityRouter);

// Expose only a non-secret deployment identifier so connected clients can detect a new deploy.
// Railway provides these variables automatically for its deployments.
app.get("/api/version", (_req, res) => {
  const deployment = process.env.RAILWAY_DEPLOYMENT_ID || "";
  const commit = process.env.RAILWAY_GIT_COMMIT_SHA || "";
  const version = deployment || commit || "local";
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Expires", "0");
  res.json({ version });
});

const communityDataDir = process.env.LUNAR_DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(process.cwd(), "data");
app.use("/uploads", express.static(path.join(communityDataDir, "uploads"), { maxAge: "7d", index: false }));

const jsStaticOptions = {
  setHeaders: (res, filePath) => {
    const ext = path.extname(filePath);
    if (ext === ".js" || ext === ".mjs") {
      res.type("text/javascript");
      res.setHeader("Service-Worker-Allowed", "/");
    } else if (ext === ".wasm") {
      res.type("application/wasm");
    }
  },
};

app.use("/.runtime", (_req, res) => {
  res.sendStatus(404);
});

if (!vendorMap) {
  try {
    const info = await resolveVersionInfo();
    const settingsHtml = injectVersionInfo(readFileSync(path.join(SERVE_DIR, "settings.html"), "utf8"), info).html;
    const sendSettings = (_req, res) => res.type("html").send(settingsHtml);
    app.get("/settings", generalLimiter, sendSettings);
    app.get("/settings.html", generalLimiter, sendSettings);
  } catch (err) {
    console.warn(chalk.yellow(`Settings version injection skipped, serving placeholders: ${err.message}`));
  }
}

app.use((req, res, next) => {
  let requestedPath = req.path || "/";
  try {
    requestedPath = decodeURIComponent(requestedPath);
  } catch {
    return res.status(400).end();
  }
  requestedPath = path.posix.normalize(requestedPath).toLowerCase().replace(/\/+$/, "") || "/";

  let feature = "";
  if (requestedPath === "/friends" || requestedPath === "/friends.html" || requestedPath.startsWith("/friends/")) {
    feature = "friends";
  } else if (requestedPath === "/chat" || requestedPath === "/chat.html" || requestedPath.startsWith("/chat/")) {
    feature = "chat";
  }
  if (!feature) return next();

  req.communityAccessFeature = feature;
  return requireCommunityPageUser(req, res, next);
});

// Keep the seasonal theme studio private to the real @lunar account. This check
// runs before express.static so the .html filename cannot bypass the clean route.
function requireLunarSeasonalThemeOwner(req, res, next) {
  if (String(req.user?.username || "").toLowerCase() !== "lunar") return res.sendStatus(404);
  res.set("Cache-Control", "private, no-store");
  next();
}
app.get(
  ["/seasonal-themes", "/seasonal-themes.html"],
  generalLimiter,
  requireCommunityPageUser,
  requireLunarSeasonalThemeOwner,
  (_req, res) => res.sendFile(path.join(SERVE_DIR, "seasonal-themes.html"))
);

app.use(express.static(SERVE_DIR, { ...jsStaticOptions, dotfiles: "ignore" }));

if (!vendorMap) {
  const { epoxyPath } = require("@mercuryworkshop/epoxy-transport");
  const { baremuxPath } = require("@mercuryworkshop/bare-mux/node");
  const { libcurlPath } = require("@mercuryworkshop/libcurl-transport");
  const { uvPath } = require("@titaniumnetwork-dev/ultraviolet");
  const { scramjetPath } = require("@mercuryworkshop/scramjet/path");

  app.use("/epoxy/", express.static(epoxyPath));
  app.use("/libcurl/", express.static(libcurlPath));
  app.use("/baremux/", express.static(baremuxPath));
  app.use("/assets/ultraviolet/", express.static(uvPath, jsStaticOptions));
  app.use("/assets/scramjet/", express.static(scramjetPath, jsStaticOptions));
}

app.get("/profile/:username", generalLimiter, (_req, res) => {
  res.sendFile(path.join(SERVE_DIR, "profile.html"));
});

const routes = [
  { path: "/apps", file: "apps.html" },
  { path: "/games", file: "games.html" },
  { path: "/soundboard", file: "soundboard.html" },
  { path: "/play.html", file: "games.html" },
  { path: "/settings", file: "settings.html" },
  { path: "/lunar-console", file: "lunar-console.html" },
  { path: "/chat", file: "chat.html" },
  { path: "/projects", file: "projects.html" },
  { path: "/friends", file: "friends.html" },
  { path: "/account", file: "account.html" },
  { path: "/community-access", file: "community-access.html" },
  { path: "/donate", file: "donate.html" },
  { path: "/tabs", file: "tabs.html" },
  { path: "/", file: "index.html" },
];

routes.forEach(route => {
  const servePath = vendorMap?.routes?.[route.path] || route.path;
  app.get(servePath, generalLimiter, (_req, res) => {
    res.sendFile(path.join(SERVE_DIR, route.file));
  });
});

app.use(generalLimiter, (_req, res) => {
  res.status(404).sendFile(path.join(SERVE_DIR, "404.html"));
});

app.use((err, _req, res, _next) => {
  console.error("[Lunar Server] Request failed:", err?.stack || err);
  if (res.headersSent) return;
  const code = Number(err?.status || err?.statusCode);
  const status = code >= 400 && code < 600 ? code : 500;
  res.status(status).json({ error: status === 413 ? "Request body is too large." : status === 400 ? "Invalid request body." : "Internal server error." });
});

server.on("request", (req, res) => {
  app(req, res);
});

server.on("upgrade", (req, socket, head) => {
  wisp.routeRequest(req, socket, head);
});

server.on("listening", () => {
  console.log(chalk.green(`🌍 Server is running on http://localhost:${PORT}`));
});

server.listen({ port: PORT, host: "0.0.0.0" });

const backupVariables = ["BACKUP_S3_ENDPOINT", "BACKUP_S3_BUCKET", "BACKUP_S3_ACCESS_KEY_ID", "BACKUP_S3_SECRET_ACCESS_KEY"];
const automaticBackupsEnabled = backupVariables.every(name => Boolean(process.env[name]));
if (automaticBackupsEnabled) {
  const runAutomaticBackup = () => {
    const child = spawn(process.execPath, [path.join(__dirname, "scripts", "backup-data.js")], {
      cwd: __dirname,
      env: process.env,
      stdio: ["ignore", "inherit", "inherit"]
    });
    child.on("error", error => console.error("[Lunar Backup] Could not start backup:", error.message));
    child.on("exit", code => {
      if (code === 0) console.log("[Lunar Backup] Scheduled backup finished.");
      else console.error("[Lunar Backup] Scheduled backup failed with exit code", code);
    });
  };
  setTimeout(runAutomaticBackup, 30000);
  setInterval(runAutomaticBackup, 24 * 60 * 60 * 1000);
  console.log("[Lunar Backup] Automatic external backups enabled.");
} else {
  console.warn("[Lunar Backup] External backups are not configured. Set BACKUP_S3_ENDPOINT, BACKUP_S3_BUCKET, BACKUP_S3_ACCESS_KEY_ID, and BACKUP_S3_SECRET_ACCESS_KEY to enable them.");
}

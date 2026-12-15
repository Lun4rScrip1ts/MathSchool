(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const state = {
    user:null, friends:[], incoming:[], outgoing:[], blocked:[], threads:[], unread:[],
    active:null, messages:[], tab:"all", sending:false, pollBusy:false
  };
  let replyTo = null;
  let picker = null;
  let pickerContext = { type:"compose", messageId:"" };
  let lastMessageSignature = "";
  const QUICK_EMOJIS = ["😀","❤️","😂","😮","😢","👍"];
  const EMOJIS = ["😀","😃","😄","😁","😆","😅","😂","🤣","🥹","😊","😍","🥰","😘","😎","🤔","🙃","😭","😢","😡","😴","🤯","😱","😮","🥳","🤩","🙏","👏","🙌","🤝","💀","👀","❤️","🧡","💛","💚","💙","💜","🖤","🤍","💯","🔥","✨","🎉","⭐","☀️","🌙","🍀","🐱","🐾","🫶","👍","👎"];

  const esc = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[char]));
  const escAttr = value => esc(value).replace(/"/g, "&quot;");
  const initials = user => (String(user?.displayName || user?.username || "?").trim().slice(0,2) || "?").toUpperCase();

  async function api(url, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (options.body && !(options.body instanceof FormData) && !headers["Content-Type"]) {
      headers["Content-Type"] = "application/json";
    }
    const response = await fetch(url, {
      credentials:"same-origin",
      cache:"no-store",
      ...options,
      headers
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; }
    catch { throw new Error("The server returned an invalid response. Check that the latest server version is deployed."); }
    if (!response.ok) throw new Error(data.error || ("Request failed (" + response.status + ")."));
    return data;
  }

  function toast(message) {
    const el = $("friends-toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("show");
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => el.classList.remove("show"), 2800);
  }

  function avatar(user, extraClass = "") {
    const name = initials(user);
    return '<span class="avatar ' + extraClass + '">' +
      (user?.avatarUrl
        ? '<img src="' + escAttr(user.avatarUrl) + '" alt="" loading="lazy" onerror="this.remove()">'
        : esc(name)) +
      '</span>';
  }

  function roleBadges(roles) {
    return (Array.isArray(roles) ? roles : []).map(role =>
      '<span class="dm-role-tag">' + esc(role) + '</span>'
    ).join("");
  }

  function threadFor(id) { return state.threads.find(thread => thread.friend?.id === id); }
  function userFor(id) { return state.friends.find(user => user.id === id) || state.unread.find(item => item.sender?.id === id)?.sender || null; }
  function canManageRoles() {
    return Boolean(state.user?.isSiteManager ||
      ["lunar","lunarstudios"].includes(String(state.user?.username || "").toLowerCase()) ||
      (state.user?.roles || []).some(role => String(role).toLowerCase().replace(/[^a-z0-9]/g,"") === "coowner"));
  }

  function previewText(message) {
    if (!message) return "Start a conversation";
    if (message.message) return message.message;
    const kind = message.attachment?.kind;
    return kind === "image" ? "Sent an image" : kind === "gif" ? "Sent a GIF" : kind === "sticker" ? "Sent a sticker" : "Message";
  }

  function renderList() {
    const list = $("friends-list");
    const empty = $("friends-list-empty");
    if (!list || !empty) return;
    const query = $("friends-filter").value.trim().toLowerCase();
    let rows = [];
    if (state.tab === "inbox") {
      rows = state.incoming.map(request => ({kind:"request", id:request.id, user:request.from, request}))
        .concat(state.unread.map(item => ({kind:"unread", id:item.id, user:item.sender, message:item.message})));
    } else if (state.tab === "blocked") {
      rows = state.blocked.map(user => ({kind:"blocked", id:user.id, user}));
    } else {
      rows = state.friends
        .filter(user => state.tab !== "online" || user.isOnline)
        .map(user => ({kind:"friend", id:user.id, user}));
    }
    rows = rows.filter(row => {
      const user = row.user || {};
      return ((user.displayName || "") + " " + (user.username || "")).toLowerCase().includes(query);
    });

    list.innerHTML = rows.map(row => {
      const user = row.user || {};
      const name = esc(user.displayName || user.username || "Unknown");
      if (row.kind === "request") {
        return '<div class="friend-entry friend-request-entry">' + avatar(user) +
          '<span class="meta"><strong>' + name + '</strong><small>@' + esc(user.username) + ' · Request</small></span>' +
          '<span class="request-actions"><button data-accept="' + escAttr(row.id) + '">Accept</button><button data-decline="' + escAttr(row.id) + '">Ignore</button></span></div>';
      }
      if (row.kind === "blocked") {
        return '<div class="friend-entry">' + avatar(user) +
          '<span class="meta"><strong>' + name + '</strong><small>Blocked</small></span>' +
          '<button data-unblock="' + escAttr(user.id) + '">Unblock</button></div>';
      }
      const active = state.active?.id === user.id;
      const thread = threadFor(user.id);
      const preview = row.kind === "unread" ? (row.message || "New message") : previewText(thread?.lastMessage);
      return '<button class="friend-entry ' + (active ? "active" : "") + '" data-open="' + escAttr(user.id) + '">' +
        avatar(user) + '<span class="meta"><span class="friend-name-line"><strong>' + name + '</strong>' + roleBadges(user.roles) + '</span>' +
        '<small>@' + esc(user.username) + (user.isOnline ? ' · Online' : '') + '</small>' +
        '<span class="preview">' + esc(preview) + '</span></span></button>';
    }).join("");

    empty.hidden = rows.length > 0;
    empty.textContent = query ? "No matches found." :
      state.tab === "inbox" ? "Your inbox is clear." :
      state.tab === "blocked" ? "No blocked users." : "No friends yet. Use Add Friend to connect.";
  }

  function renderDmHeader() {
    const user = state.active;
    if (!user) return;
    $("friends-dm-name").textContent = user.displayName || user.username;
    $("friends-dm-handle").textContent = "@" + user.username + (user.isOnline ? " · Online" : "");
    $("friends-dm-roles").innerHTML = roleBadges(user.roles);
    $("friends-dm-avatar").innerHTML = user.avatarUrl
      ? '<img src="' + escAttr(user.avatarUrl) + '" alt="" onerror="this.remove()">'
      : esc(initials(user));
    $("friends-manage-tags").hidden = !canManageRoles();
    $("friends-manage-tags").title = "Manage tags for @" + user.username;
  }

  function formatTime(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString([], {
      month:"short", day:"numeric", year:"numeric", hour:"numeric", minute:"2-digit"
    });
  }

  function attachmentHtml(message) {
    const attachment = message.attachment;
    if (!attachment?.url) return "";
    const url = escAttr(attachment.url);
    const alt = escAttr(attachment.name || attachment.kind || "Attachment");
    const kind = attachment.kind === "sticker" ? "sticker" : attachment.kind === "gif" ? "gif" : "image";
    return '<a class="dm-attachment dm-attachment-' + kind + '" href="' + url + '" target="_blank" rel="noopener noreferrer">' +
      '<img src="' + url + '" alt="' + alt + '" loading="lazy"></a>';
  }

  function reactionHtml(message) {
    return (message.reactions || []).map(reaction => {
      const kind = reaction.kind === "sticker" ? "sticker" : "emoji";
      const mine = (reaction.users || []).some(user => user.userId === state.user?.id);
      const visual = kind === "sticker"
        ? '<img src="' + escAttr(reaction.stickerUrl) + '" alt="' + escAttr(reaction.stickerName || "Sticker") + '">'
        : '<span>' + esc(reaction.emoji || "") + '</span>';
      const label = (reaction.users || []).map(user => "@" + user.username).join(", ");
      return '<button type="button" class="dm-reaction ' + (mine ? "mine" : "") + '" data-dm-reaction="' + escAttr(message.id) +
        '" data-kind="' + kind + '" data-emoji="' + escAttr(reaction.emoji || "") +
        '" data-sticker-url="' + escAttr(reaction.stickerUrl || "") + '" title="' + escAttr(label || "React") + '">' +
        visual + '<b>' + ((reaction.users || []).length) + '</b></button>';
    }).join("");
  }

  function renderMessages() {
    const box = $("friends-messages");
    if (!box) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
    const messages = state.messages || [];
    if (!messages.length) {
      box.innerHTML = '<div class="dm-empty"><i class="fa-regular fa-comments"></i><strong>This is the beginning of your conversation.</strong><span>Send a message to get things started.</span></div>';
      lastMessageSignature = "";
      return;
    }
    const signature = JSON.stringify(messages.map(message => [
      message.id, message.message, message.editedAt, message.createdAt, message.attachment?.url,
      message.reactions, message.sender?.roles, message.pending
    ]));
    if (signature === lastMessageSignature) return;
    lastMessageSignature = signature;

    let previousSender = "";
    let previousTime = 0;
    box.innerHTML = messages.map(message => {
      const sender = message.sender || (message.senderId === state.user?.id ? state.user : {});
      const mine = message.senderId === state.user?.id;
      const timeValue = Date.parse(message.createdAt) || 0;
      const grouped = previousSender === message.senderId && timeValue - previousTime < 5 * 60 * 1000 && !message.replyTo;
      previousSender = message.senderId;
      previousTime = timeValue;
      const name = sender.displayName || sender.username || "Unknown";
      const profileUrl = "/profile/" + encodeURIComponent(sender.username || "");
      const meta = grouped ? "" :
        '<div class="dm-message-meta"><a class="dm-message-name" href="' + escAttr(profileUrl) + '">' + esc(name) + '</a>' +
        roleBadges(sender.roles) + '<span class="dm-message-username">@' + esc(sender.username || "") + '</span>' +
        '<time datetime="' + escAttr(message.createdAt) + '">' + esc(formatTime(message.createdAt)) + '</time>' +
        (message.editedAt ? '<span class="dm-edited">Edited</span>' : '') + '</div>';
      const reply = message.replyTo
        ? '<div class="dm-reply-preview"><i class="fa-solid fa-reply"></i><span>Replying to <b>@' +
          esc(message.replyTo.sender?.username || message.replyTo.sender?.displayName || "member") + '</b>: ' +
          esc((message.replyTo.message || "Attachment").slice(0,90)) + '</span></div>' : "";
      const content = (message.deletedAt
        ? '<span class="dm-deleted">Message deleted</span>'
        : (message.message ? '<div class="dm-message-text">' + esc(message.message) + '</div>' : '') +
          attachmentHtml(message) + (message.forwarded ? '<span class="dm-forwarded">Forwarded</span>' : ''));
      const toolbar = '<div class="dm-message-toolbar" aria-label="Message actions">' +
        '<div class="dm-quick-reactions">' + QUICK_EMOJIS.map(emoji =>
          '<button type="button" data-dm-quick="' + escAttr(emoji) + '" title="React with ' + escAttr(emoji) + '">' + emoji + '</button>'
        ).join("") + '</div>' +
        '<button type="button" data-dm-action="react" title="More reactions"><i class="fa-regular fa-face-smile"></i></button>' +
        '<button type="button" data-dm-action="reply" title="Reply"><i class="fa-solid fa-reply"></i></button>' +
        '<button type="button" data-dm-action="copy" title="Copy"><i class="fa-regular fa-copy"></i></button>' +
        (mine ? '<button type="button" data-dm-action="delete" title="Delete message"><i class="fa-regular fa-trash-can"></i></button>' : '') +
        '</div>';
      return '<article class="dm-message-row ' + (mine ? "mine " : "") + (grouped ? "is-grouped " : "") + (message.pending ? "is-pending" : "") +
        '" data-message-id="' + escAttr(message.id) + '">' +
        '<div class="dm-message-avatar">' + (grouped ? "" : '<a class="dm-author-avatar" href="' + escAttr(profileUrl) + '">' + avatar(sender) + '</a>') + '</div>' +
        '<div class="dm-message-main">' + meta + reply + '<div class="dm-message-content">' + content + '</div>' +
        '<div class="dm-message-reactions">' + reactionHtml(message) + '</div>' +
        (message.pending ? '<span class="dm-pending-label">Sending…</span>' : '') + '</div>' + toolbar + '</article>';
    }).join("");
    if (nearBottom) box.scrollTop = box.scrollHeight;
  }

  function updateThreadPreview(message) {
    if (!state.active) return;
    let thread = threadFor(state.active.id);
    if (!thread) {
      thread = { friend:state.active, unreadCount:0, lastMessage:null };
      state.threads.unshift(thread);
    }
    thread.lastMessage = message;
    state.friends = state.friends.map(user => user.id === state.active.id ? state.active : user);
    renderList();
  }

  async function bootstrap() {
    try {
      const data = await api("/api/friends/bootstrap");
      state.user = data.user || null;
      state.friends = Array.isArray(data.friends) ? data.friends : [];
      state.incoming = Array.isArray(data.incoming) ? data.incoming : [];
      state.outgoing = Array.isArray(data.outgoing) ? data.outgoing : [];
      state.blocked = Array.isArray(data.blocked) ? data.blocked : [];
      state.threads = Array.isArray(data.threads) ? data.threads : [];
      state.unread = Array.isArray(data.unread) ? data.unread : [];
      $("friends-inbox-count").textContent = String(data.unreadCount || 0);
      $("friends-inbox-count").hidden = !(data.unreadCount || 0);
      if (state.active) {
        state.active = state.friends.find(user => user.id === state.active.id) || state.active;
        renderDmHeader();
      }
      renderList();
    } catch (error) {
      toast(error.message);
      $("friends-list-empty").hidden = false;
      $("friends-list-empty").textContent = error.message;
    }
  }

  async function openDm(id, silent = false) {
    const user = userFor(id);
    if (!user) {
      if (!silent) toast("That conversation is not available.");
      return;
    }
    state.active = user;
    state.messages = [];
    lastMessageSignature = "";
    $("friends-welcome").hidden = true;
    $("friends-dm").hidden = false;
    renderDmHeader();
    $("friends-reply-preview").hidden = true;
    replyTo = null;
    renderMessages();
    renderList();
    try {
      const data = await api("/api/friends/dms/" + encodeURIComponent(id) + "/messages?limit=100");
      if (state.active?.id !== id) return;
      state.messages = Array.isArray(data.messages) ? data.messages : [];
      renderMessages();
      // Mark read without holding the message view open on a disk write.
      api("/api/friends/dms/" + encodeURIComponent(id) + "/read", {method:"POST", body:"{}"}).catch(() => {});
      state.unread = state.unread.filter(item => item.sender?.id !== id);
      renderList();
    } catch (error) {
      toast(error.message);
    }
  }

  async function pollActiveDm() {
    if (!state.active || state.pollBusy || document.hidden) return;
    state.pollBusy = true;
    const id = state.active.id;
    try {
      const data = await api("/api/friends/dms/" + encodeURIComponent(id) + "/messages?limit=100");
      if (state.active?.id !== id) return;
      const messages = Array.isArray(data.messages) ? data.messages : [];
      const signature = JSON.stringify(messages.map(message => [message.id,message.message,message.editedAt,message.reactions,message.sender?.roles]));
      const current = JSON.stringify(state.messages.map(message => [message.id,message.message,message.editedAt,message.reactions,message.sender?.roles]));
      if (signature !== current) {
        state.messages = messages;
        renderMessages();
      }
    } catch {
      // A failed poll should not interrupt composing or sending.
    } finally {
      state.pollBusy = false;
    }
  }

  function showReply(message) {
    replyTo = message;
    const sender = message.sender?.username || state.active?.username || "member";
    const label = message.message || (message.attachment?.kind === "image" ? "Image" : "Attachment");
    const el = $("friends-reply-preview");
    el.innerHTML = '<span><i class="fa-solid fa-reply"></i> Replying to <b>@' + esc(sender) + '</b>: ' + esc(label.slice(0,90)) + '</span><button type="button" id="friends-reply-cancel" aria-label="Cancel reply"><i class="fa-solid fa-xmark"></i></button>';
    el.hidden = false;
    $("friends-message").focus();
  }

  function closePicker() {
    if (picker) picker.hidden = true;
  }

  function ensurePicker() {
    if (picker) return picker;
    picker = document.createElement("section");
    picker.className = "friends-picker";
    picker.hidden = true;
    picker.innerHTML =
      '<header><strong>Quick reactions</strong><div><button type="button" data-picker-tab="emoji" class="active">Emoji</button><button type="button" data-picker-tab="stickers">Stickers</button><button type="button" data-picker-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></div></header>' +
      '<div class="friends-picker-emoji" data-picker-pane="emoji"></div>' +
      '<div class="friends-picker-stickers" data-picker-pane="stickers" hidden></div>' +
      '<footer><button type="button" data-create-sticker><i class="fa-solid fa-plus"></i> Create sticker</button></footer>';
    document.body.appendChild(picker);
    const grid = picker.querySelector(".friends-picker-emoji");
    grid.innerHTML = EMOJIS.map(emoji => '<button type="button" data-picker-emoji="' + escAttr(emoji) + '">' + emoji + '</button>').join("");
    picker.addEventListener("click", async event => {
      const tab = event.target.closest("[data-picker-tab]");
      if (tab) {
        picker.querySelectorAll("[data-picker-tab]").forEach(item => item.classList.toggle("active", item === tab));
        picker.querySelector('[data-picker-pane="emoji"]').hidden = tab.dataset.pickerTab !== "emoji";
        picker.querySelector('[data-picker-pane="stickers"]').hidden = tab.dataset.pickerTab !== "stickers";
        if (tab.dataset.pickerTab === "stickers") renderPickerStickers();
        return;
      }
      if (event.target.closest("[data-picker-close]")) { closePicker(); return; }
      const emoji = event.target.closest("[data-picker-emoji]");
      if (emoji) {
        if (pickerContext.type === "reaction") await reactToMessage(pickerContext.messageId, {kind:"emoji", emoji:emoji.dataset.pickerEmoji});
        else insertEmoji(emoji.dataset.pickerEmoji);
        closePicker();
        return;
      }
      const sticker = event.target.closest("[data-picker-sticker]");
      if (sticker) {
        const data = {kind:"sticker",url:sticker.dataset.pickerSticker,name:sticker.dataset.stickerName || "Sticker"};
        if (pickerContext.type === "reaction") await reactToMessage(pickerContext.messageId, data);
        else await sendMessage("", data);
        closePicker();
        return;
      }
      if (event.target.closest("[data-create-sticker]")) {
        closePicker();
        createStickerFromFile();
      }
    });
    return picker;
  }

  function renderPickerStickers() {
    const host = ensurePicker().querySelector(".friends-picker-stickers");
    const stickers = state.user?.stickers || [];
    host.innerHTML = stickers.map(sticker =>
      '<button type="button" data-picker-sticker="' + escAttr(sticker.url) + '" data-sticker-name="' + escAttr(sticker.name || "Sticker") + '">' +
      '<img src="' + escAttr(sticker.url) + '" alt="' + escAttr(sticker.name || "Sticker") + '" loading="lazy"><span>' + esc(sticker.name || "Sticker") + '</span></button>'
    ).join("") || '<p class="friends-picker-empty">No saved stickers yet. Create one to add it to your collection.</p>';
  }

  function openPicker(anchor, type = "compose", messageId = "") {
    const panel = ensurePicker();
    pickerContext = {type,messageId};
    panel.querySelectorAll("[data-picker-tab]").forEach(button => button.classList.toggle("active", button.dataset.pickerTab === "emoji"));
    panel.querySelector('[data-picker-pane="emoji"]').hidden = false;
    panel.querySelector('[data-picker-pane="stickers"]').hidden = true;
    const rect = anchor?.getBoundingClientRect();
    const width = Math.min(340, innerWidth - 16);
    const height = Math.min(440, innerHeight - 16);
    let left = rect ? rect.left + rect.width / 2 - width / 2 : (innerWidth-width)/2;
    let top = rect ? rect.top - height - 8 : (innerHeight-height)/2;
    if (top < 8) top = rect ? rect.bottom + 8 : 8;
    panel.style.left = Math.max(8,Math.min(innerWidth-width-8,left)) + "px";
    panel.style.top = Math.max(8,Math.min(innerHeight-height-8,top)) + "px";
    panel.hidden = false;
  }

  function insertEmoji(emoji) {
    const input = $("friends-message");
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    input.setRangeText(emoji,start,end,"end");
    input.focus();
  }

  async function reactToMessage(messageId, reaction) {
    try {
      const body = reaction.kind === "sticker"
        ? {kind:"sticker",stickerUrl:reaction.url,stickerName:reaction.name || "Sticker"}
        : {kind:"emoji",emoji:reaction.emoji};
      const data = await api("/api/friends/dms/messages/" + encodeURIComponent(messageId) + "/reactions", {
        method:"PATCH", body:JSON.stringify(body)
      });
      const message = state.messages.find(item => item.id === messageId);
      if (message) message.reactions = data.reactions || [];
      lastMessageSignature = "";
      renderMessages();
    } catch (error) { toast(error.message); }
  }

  function createStickerFromFile() {
    let fileInput = $("friends-sticker-file");
    if (!fileInput) {
      fileInput = document.createElement("input");
      fileInput.type = "file";
      fileInput.id = "friends-sticker-file";
      fileInput.accept = "image/png,image/jpeg,image/webp,image/gif";
      fileInput.hidden = true;
      document.body.appendChild(fileInput);
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        fileInput.value = "";
        if (!file) return;
        if (file.size > 8 * 1024 * 1024) { toast("Images must be smaller than 8 MB."); return; }
        const name = prompt("Name this sticker:", file.name.replace(/\.[^.]+$/,"").slice(0,50) || "My Sticker");
        if (name === null) return;
        try {
          const dataUrl = await fileToDataUrl(file);
          const result = await api("/api/stickers/create", {
            method:"POST", body:JSON.stringify({name:name.trim().slice(0,50) || "My Sticker",category:"Custom",data:dataUrl})
          });
          state.user.stickers = result.stickers || state.user.stickers || [];
          toast("Sticker added to your collection.");
          renderPickerStickers();
        } catch (error) { toast(error.message); }
      });
    }
    fileInput.click();
  }

  function fileToDataUrl(file) {
    return new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Could not read the image."));
      reader.readAsDataURL(file);
    });
  }

  async function sendMessage(text, attachment = null) {
    if (!state.active || state.sending) return;
    const recipientId = state.active.id;
    const input = $("friends-message");
    const reply = replyTo;
    const pendingId = "pending-" + Date.now() + "-" + Math.random().toString(36).slice(2,7);
    const optimistic = {
      id:pendingId, senderId:state.user.id, recipientId,
      sender:state.user, message:text, attachment, replyTo:reply ? {
        id:reply.id, sender:reply.sender, message:reply.message || "Attachment"
      } : null,
      reactions:[], createdAt:new Date().toISOString(), editedAt:"", pending:true
    };
    state.sending = true;
    state.messages.push(optimistic);
    if (input) input.value = "";
    replyTo = null;
    $("friends-reply-preview").hidden = true;
    renderMessages();
    updateThreadPreview(optimistic);
    $("friends-send-form").classList.add("is-sending");
    const payload = {message:text, attachment};
    if (reply) payload.replyTo = reply.id;
    try {
      const result = await api("/api/friends/dms/" + encodeURIComponent(recipientId) + "/messages", {
        method:"POST", body:JSON.stringify(payload)
      });
      const index = state.messages.findIndex(message => message.id === pendingId);
      if (index >= 0) state.messages[index] = result.message;
      lastMessageSignature = "";
      renderMessages();
      updateThreadPreview(result.message);
      input?.focus();
      return result.message;
    } catch (error) {
      state.messages = state.messages.filter(message => message.id !== pendingId);
      if (text && input && !input.value) input.value = text;
      lastMessageSignature = "";
      renderMessages();
      updateThreadPreview(state.messages[state.messages.length-1] || null);
      toast(error.message);
      return null;
    } finally {
      state.sending = false;
      $("friends-send-form").classList.remove("is-sending");
    }
  }

  async function sendImage(file) {
    if (!file || !state.active) return;
    if (!["image/png","image/jpeg","image/webp","image/gif"].includes(file.type)) {
      toast("Use a PNG, JPG, WEBP, or GIF image.");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      toast("Images must be smaller than 8 MB.");
      return;
    }
    try {
      toast("Uploading image…");
      const data = await fileToDataUrl(file);
      const uploaded = await api("/api/chat/uploads", {
        method:"POST", body:JSON.stringify({kind:"image",data})
      });
      await sendMessage("", {kind:"image",url:uploaded.url,name:file.name});
    } catch (error) { toast(error.message); }
  }

  async function manageTags() {
    if (!canManageRoles() || !state.active) return;
    const user = state.active;
    let modal = $("friends-tag-modal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "friends-tag-modal";
      modal.className = "friends-tag-modal";
      modal.hidden = true;
      modal.innerHTML = '<section><header><div><strong>Member tags</strong><span class="friends-tag-subtitle"></span></div><button type="button" data-tag-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></header><div class="friends-tag-list"></div><form class="friends-tag-add"><input maxlength="32" placeholder="Add a tag, e.g. Moderator"><button type="submit"><i class="fa-solid fa-plus"></i> Add tag</button></form><p>Tags appear next to this member’s display name in messages.</p></section>';
      document.body.appendChild(modal);
      modal.addEventListener("click",event=>{
        if (event.target === modal || event.target.closest("[data-tag-close]")) modal.hidden = true;
      });
    }
    modal.querySelector(".friends-tag-subtitle").textContent = (user.displayName || user.username) + " · @" + user.username;
    const list = modal.querySelector(".friends-tag-list");
    const draw = () => {
      list.innerHTML = (user.roles || []).map(role =>
        '<span class="friends-tag-chip">' + esc(role) + '<button type="button" data-remove-tag="' + escAttr(role) + '" aria-label="Remove ' + escAttr(role) + '"><i class="fa-solid fa-xmark"></i></button></span>'
      ).join("") || '<span class="friends-tag-none">No tags assigned.</span>';
    };
    const save = async roles => {
      try {
        const result = await api("/api/users/" + encodeURIComponent(user.username) + "/roles", {
          method:"PATCH", body:JSON.stringify({roles})
        });
        user.roles = result.user.roles || [];
        state.friends = state.friends.map(friend => friend.id === user.id ? {...friend,roles:user.roles} : friend);
        state.messages.forEach(message => {
          if (message.senderId === user.id && message.sender) message.sender.roles = user.roles;
        });
        draw();
        renderDmHeader();
        lastMessageSignature = "";
        renderMessages();
        renderList();
        toast("Member tags updated.");
      } catch (error) { toast(error.message); }
    };
    modal.querySelector(".friends-tag-add").onsubmit = async event => {
      event.preventDefault();
      const input = modal.querySelector(".friends-tag-add input");
      const role = input.value.trim().slice(0,32);
      if (!role) return;
      if ((user.roles || []).some(item => item.toLowerCase() === role.toLowerCase())) {
        toast("That tag is already assigned.");
        return;
      }
      if ((user.roles || []).length >= 12) { toast("This member already has the maximum number of tags."); return; }
      await save([...(user.roles || []),role]);
      input.value = "";
    };
    modal.querySelectorAll("[data-remove-tag]").forEach(button => button.remove());
    draw();
    list.onclick = event => {
      const button = event.target.closest("[data-remove-tag]");
      if (button) save((user.roles || []).filter(role => role !== button.dataset.removeTag));
    };
    modal.hidden = false;
    modal.querySelector(".friends-tag-add input").focus();
  }

  function openModal() { $("friends-modal").hidden = false; $("friends-user-search").focus(); }
  $("friends-add").onclick = openModal;
  $("friends-empty-add").onclick = openModal;
  $("friends-modal-close").onclick = () => $("friends-modal").hidden = true;
  $("friends-refresh").onclick = bootstrap;
  $("friends-manage-tags").addEventListener("click",manageTags);
  $("friends-back").onclick = () => {
    $("friends-dm").hidden = true;
    $("friends-welcome").hidden = false;
    state.active = null;
    state.messages = [];
    replyTo = null;
    closePicker();
    renderList();
  };
  $("friends-filter").addEventListener("input",renderList);
  $("friends-clear").onclick = () => { $("friends-filter").value = ""; renderList(); };
  document.querySelectorAll(".friends-filters button").forEach(button => button.addEventListener("click",() => {
    document.querySelectorAll(".friends-filters button").forEach(item => item.classList.toggle("active",item === button));
    state.tab = button.dataset.tab;
    renderList();
  }));

  $("friends-list").addEventListener("click",async event => {
    const button = event.target.closest("button");
    if (!button) return;
    try {
      if (button.dataset.open) { await openDm(button.dataset.open); return; }
      if (button.dataset.accept || button.dataset.decline) {
        const id = button.dataset.accept || button.dataset.decline;
        await api("/api/friends/requests/" + encodeURIComponent(id), {
          method:"PATCH", body:JSON.stringify({action:button.dataset.accept ? "accept" : "decline"})
        });
        await bootstrap();
        toast(button.dataset.accept ? "Friend request accepted." : "Request ignored.");
        return;
      }
      if (button.dataset.unblock) {
        await api("/api/friends/blocked/" + encodeURIComponent(button.dataset.unblock),{method:"DELETE"});
        await bootstrap();
        toast("User unblocked.");
      }
    } catch (error) { toast(error.message); }
  });

  let searchTimer;
  $("friends-user-search").addEventListener("input",() => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(searchUsers,250);
  });
  async function searchUsers() {
    const query = $("friends-user-search").value.trim();
    const box = $("friends-user-results");
    if (query.length < 2) { box.innerHTML = ""; return; }
    try {
      const data = await api("/api/friends/users?q=" + encodeURIComponent(query));
      box.innerHTML = (data.users || []).map(user =>
        '<div class="user-result">' + avatar(user) + '<span>' + esc(user.displayName || user.username) +
        ' <small>@' + esc(user.username) + '</small></span><button data-add-user="' + escAttr(user.username) + '">Add</button></div>'
      ).join("") || "No users found.";
    } catch (error) { toast(error.message); }
  }
  $("friends-user-results").addEventListener("click",async event => {
    const button = event.target.closest("[data-add-user]");
    if (!button) return;
    button.disabled = true;
    try {
      await api("/api/friends/requests",{method:"POST",body:JSON.stringify({username:button.dataset.addUser})});
      toast("Friend request sent.");
      $("friends-modal").hidden = true;
      $("friends-user-search").value = "";
      $("friends-user-results").innerHTML = "";
      await bootstrap();
    } catch (error) { toast(error.message); button.disabled = false; }
  });

  $("friends-send-form").addEventListener("submit",event => {
    event.preventDefault();
    const text = $("friends-message").value.trim();
    if (!text || !state.active || state.sending) return;
    sendMessage(text);
  });

  $("friends-reply-preview").addEventListener("click",event => {
    if (event.target.closest("#friends-reply-cancel")) {
      replyTo = null;
      $("friends-reply-preview").hidden = true;
    }
  });

  $("friends-emoji-open").addEventListener("click",event => openPicker(event.currentTarget,"compose"));
  $("friends-sticker-open").addEventListener("click",event => {
    openPicker(event.currentTarget,"compose");
    const panel = ensurePicker();
    panel.querySelector('[data-picker-tab="stickers"]').click();
  });
  $("friends-image-open").addEventListener("click",() => $("friends-image-file").click());
  $("friends-image-file").addEventListener("change",event => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) sendImage(file);
  });

  $("friends-messages").addEventListener("click",async event => {
    const reactionButton = event.target.closest("[data-dm-reaction]");
    if (reactionButton) {
      await reactToMessage(reactionButton.dataset.dmReaction, {
        kind:reactionButton.dataset.kind,
        emoji:reactionButton.dataset.emoji,
        url:reactionButton.dataset.stickerUrl
      });
      return;
    }
    const quick = event.target.closest("[data-dm-quick]");
    if (quick) {
      const message = quick.closest("[data-message-id]");
      if (message) await reactToMessage(message.dataset.messageId,{kind:"emoji",emoji:quick.dataset.dmQuick});
      return;
    }
    const action = event.target.closest("[data-dm-action]");
    if (action) {
      const article = action.closest("[data-message-id]");
      const message = state.messages.find(item => item.id === article?.dataset.messageId);
      if (!message) return;
      if (action.dataset.dmAction === "react") openPicker(action,"reaction",message.id);
      if (action.dataset.dmAction === "reply") showReply(message);
      if (action.dataset.dmAction === "copy") {
        try { await navigator.clipboard.writeText(message.message || message.attachment?.url || ""); toast("Copied."); }
        catch { toast("Could not copy this message."); }
      }
      if (action.dataset.dmAction === "delete" && message.senderId === state.user?.id) {
        if (!confirm("Delete this message?")) return;
        try {
          await api("/api/friends/dms/messages/" + encodeURIComponent(message.id),{method:"DELETE"});
          state.messages = state.messages.filter(item => item.id !== message.id);
          lastMessageSignature = "";
          renderMessages();
          toast("Message deleted.");
        } catch (error) { toast(error.message); }
      }
      return;
    }
  });

  document.addEventListener("click",event => {
    if (picker && !picker.hidden && !picker.contains(event.target) &&
        !event.target.closest("#friends-emoji-open") && !event.target.closest("#friends-sticker-open") &&
        !event.target.closest("[data-dm-action='react']")) closePicker();
  });
  document.addEventListener("keydown",event => {
    if (event.key === "Escape") {
      closePicker();
      const roleModal = $("friends-tag-modal");
      if (roleModal) roleModal.hidden = true;
    }
  });

  bootstrap();
  setInterval(pollActiveDm,2500);
})();
(() => {
  const path = () => (location.pathname.replace(/\/$/, "") || "/");
  let me = null;
  let initializedChatRead = false;
  // Notify only about messages received after this page session starts.
  let dmNotificationCursor = Date.now();
  let pollTimer = null;
  const seenIds = new Set();
  const NOTIFICATION_MS = 6500;

  const esc = value => {
    const d = document.createElement("div");
    d.textContent = value ?? "";
    return d.innerHTML;
  };

  function isNewUI() {
    return document.body?.classList.contains("lunar-site-new-ui") || Boolean(document.querySelector(".lunar-sidebar"));
  }
  function findLinks() { return [...document.querySelectorAll(".navbar-link")]; }
  function addNotificationUi() {
    const nav = document.querySelector(".nav-bar");
    if (!nav) return;
    const links = findLinks();
    const friends = links.find(link => /\/friends\/?$/.test(link.getAttribute("href") || ""));
    const chat = links.find(link => /\/chat\/?$/.test(link.getAttribute("href") || ""));
    if (!friends || !chat) return;
    let friendNotify = nav.querySelector(".lunar-friend-notification");
    if (!friendNotify) {
      friendNotify = document.createElement("a");
      friendNotify.className = "lunar-friend-notification";
      friendNotify.href = "/friends";
      friendNotify.setAttribute("aria-label", "Friends notifications");
      friendNotify.innerHTML = '<i class="fa-regular fa-bell"></i><span class="lunar-notification-dot"></span>';
    }
    if (isNewUI()) {
      friendNotify.classList.add("is-new-ui");
      friendNotify.classList.remove("is-old-ui");
      if (friends.nextElementSibling !== friendNotify) friends.after(friendNotify);
    } else {
      friendNotify.classList.add("is-old-ui");
      friendNotify.classList.remove("is-new-ui");
      if (friends.previousElementSibling !== friendNotify) friends.before(friendNotify);
    }
    let chatDot = chat.querySelector(".lunar-chat-notification-dot");
    if (!chatDot) {
      chatDot = document.createElement("span");
      chatDot.className = "lunar-chat-notification-dot";
      chatDot.setAttribute("aria-hidden", "true");
      chat.appendChild(chatDot);
    }
  }
  function setFriendUnread(value) {
    const button = document.querySelector(".lunar-friend-notification");
    if (!button) return;
    button.classList.toggle("has-unread", Boolean(value));
    button.setAttribute("aria-label", value ? "New friend message or request" : "Friends notifications");
  }
  function setChatUnread(value) {
    document.querySelectorAll(".lunar-chat-notification-dot").forEach(dot => dot.classList.toggle("has-unread", Boolean(value)));
    document.querySelectorAll(".lunar-nav-chat").forEach(link => link.classList.toggle("has-unread", Boolean(value)));
  }
  function readChatState() {
    try { return localStorage.getItem("lunar-chat-last-read") || ""; } catch { return ""; }
  }
  function writeChatState(value) {
    try { localStorage.setItem("lunar-chat-last-read", value || ""); } catch {}
  }
  function addStyles() {
    if (document.getElementById("lunar-dm-toast-styles")) return;
    const style = document.createElement("style");
    style.id = "lunar-dm-toast-styles";
    style.textContent = `
      #lunar-dm-notification-stack{position:fixed!important;top:18px!important;right:18px!important;left:auto!important;bottom:auto!important;z-index:2147483647!important;width:min(370px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;display:flex!important;flex-direction:column!important;gap:10px!important;pointer-events:none!important;transform:none!important;margin:0!important}
      .lunar-dm-toast{position:relative;display:flex;align-items:flex-start;gap:11px;padding:13px 42px 17px 13px;min-height:82px;border:1px solid rgba(180,165,255,.25);border-radius:14px;background:rgba(20,22,31,.97);box-shadow:0 14px 42px rgba(0,0,0,.38);color:#f5f5fa;cursor:pointer;overflow:hidden;pointer-events:auto;transform:translateX(calc(100% + 30px));opacity:0;animation:lunarDmToastIn .34s cubic-bezier(.2,.8,.2,1) forwards;backdrop-filter:blur(18px)}
      .lunar-dm-toast.is-leaving{animation:lunarDmToastOut .32s ease forwards}
      .lunar-dm-toast-avatar{width:42px;height:42px;flex:0 0 42px;border-radius:50%;overflow:hidden;display:grid;place-items:center;background:#6655bd;color:white;font-weight:700;font-size:13px}
      .lunar-dm-toast-avatar img{width:100%;height:100%;object-fit:cover;display:block}
      .lunar-dm-toast-body{min-width:0;flex:1}
      .lunar-dm-toast-top{display:flex;align-items:center;gap:7px;min-width:0}
      .lunar-dm-toast-display{font-size:13px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .lunar-dm-toast-username{font-size:11px;color:#a9aabd;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .lunar-dm-toast-time{margin-left:auto;flex:0 0 auto;font-size:10px;color:#9b9eae}
      .lunar-dm-toast-preview{margin-top:5px;color:#d2d3dc;font-size:12px;line-height:1.35;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .lunar-dm-toast-close{position:absolute;right:9px;top:8px;width:25px;height:25px;border:0;border-radius:7px;background:transparent;color:#b7b8c4;font-size:17px;cursor:pointer}
      .lunar-dm-toast-close:hover{background:rgba(255,255,255,.1);color:#fff}
      .lunar-dm-toast-progress{position:absolute;left:0;bottom:0;width:100%;height:3px;background:rgba(255,255,255,.10)}
      .lunar-dm-toast-progress:after{content:"";display:block;width:100%;height:100%;background:linear-gradient(90deg,#9b83ff,#c5aaff);transform-origin:left;animation:lunarDmToastTimer ${NOTIFICATION_MS}ms linear forwards}
      @keyframes lunarDmToastIn{to{transform:translateX(0);opacity:1}}
      @keyframes lunarDmToastOut{to{transform:translateX(calc(100% + 30px));opacity:0}}
      @keyframes lunarDmToastTimer{to{transform:scaleX(0)}}
      @media(max-width:520px){#lunar-dm-notification-stack{top:10px!important;right:10px!important;width:calc(100vw - 20px)!important}}
    `;
    document.head.appendChild(style);
  }
  function stack() {
    let node = document.getElementById("lunar-dm-notification-stack");
    if (!node) {
      node = document.createElement("div");
      node.id = "lunar-dm-notification-stack";
      node.setAttribute("aria-live", "polite");
      node.setAttribute("aria-label", "Direct message notifications");
    }
    // Keep the fixed notification layer outside the page body so transforms,
    // filters, and layout containers on individual pages cannot reposition it.
    if (node.parentElement !== document.documentElement) {
      document.documentElement.appendChild(node);
    }
    node.style.setProperty("position", "fixed", "important");
    node.style.setProperty("top", "18px", "important");
    node.style.setProperty("right", "18px", "important");
    node.style.setProperty("left", "auto", "important");
    node.style.setProperty("bottom", "auto", "important");
    node.style.setProperty("z-index", "2147483647", "important");
    node.style.setProperty("width", "min(370px, calc(100vw - 24px))", "important");
    node.style.setProperty("pointer-events", "none", "important");
    return node;
  }
  function dismissToast(card) {
    if (!card || card.dataset.leaving === "true") return;
    card.dataset.leaving = "true";
    card.classList.add("is-leaving");
    setTimeout(() => card.remove(), 340);
  }
  function showDmNotification(message) {
    if (!message?.id || !message.sender) return;
    addStyles();
    const host = stack();
    const sender = message.sender;
    const display = sender.displayName || sender.username || "Someone";
    const username = sender.username ? "@" + sender.username : "";
    const preview = message.message || "Sent an attachment";
    const time = message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}) : "";
    const card = document.createElement("div");
    card.className = "lunar-dm-toast";
    card.setAttribute("role", "button");
    card.tabIndex = 0;
    const avatar = document.createElement("div");
    avatar.className = "lunar-dm-toast-avatar";
    if (sender.avatarUrl) {
      const img = document.createElement("img");
      img.src = sender.avatarUrl;
      img.alt = "";
      img.referrerPolicy = "no-referrer";
      img.onerror = () => { avatar.textContent = (display.slice(0,2) || "?").toUpperCase(); };
      avatar.appendChild(img);
    } else avatar.textContent = (display.slice(0,2) || "?").toUpperCase();
    const body = document.createElement("div");
    body.className = "lunar-dm-toast-body";
    const top = document.createElement("div");
    top.className = "lunar-dm-toast-top";
    const name = document.createElement("span");
    name.className = "lunar-dm-toast-display";
    name.textContent = display;
    const handle = document.createElement("span");
    handle.className = "lunar-dm-toast-username";
    handle.textContent = username;
    const stamp = document.createElement("time");
    stamp.className = "lunar-dm-toast-time";
    stamp.textContent = time;
    const snippet = document.createElement("div");
    snippet.className = "lunar-dm-toast-preview";
    snippet.textContent = preview;
    top.append(name, handle, stamp);
    body.append(top, snippet);
    const close = document.createElement("button");
    close.className = "lunar-dm-toast-close";
    close.type = "button";
    close.setAttribute("aria-label", "Dismiss notification");
    close.textContent = "×";
    close.addEventListener("click", event => { event.stopPropagation(); dismissToast(card); });
    const progress = document.createElement("div");
    progress.className = "lunar-dm-toast-progress";
    card.append(avatar, body, close, progress);
    const openChat = () => {
      if (!sender.username) return;
      location.href = "/friends?dm=" + encodeURIComponent(sender.username) + "&message=" + encodeURIComponent(message.id);
    };
    card.addEventListener("click", openChat);
    card.addEventListener("keydown", event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); openChat(); } });
    host.appendChild(card);
    while (host.children.length > 4) dismissToast(host.firstElementChild);
    setTimeout(() => dismissToast(card), NOTIFICATION_MS);
  }
  function readSeen() {
    try {
      const values = JSON.parse(localStorage.getItem("lunar-dm-notifications-seen") || "[]");
      (Array.isArray(values) ? values : []).forEach(id => seenIds.add(String(id)));
    } catch {}
  }
  function rememberSeen(id) {
    seenIds.add(String(id));
    try {
      const values = [...seenIds].slice(-250);
      localStorage.setItem("lunar-dm-notifications-seen", JSON.stringify(values));
    } catch {}
  }
  async function poll() {
    addNotificationUi();
    try {
      const auth = await fetch("/api/auth/me", {credentials:"same-origin",cache:"no-store"});
      const authData = auth.ok ? await auth.json() : null;
      me = authData?.user || null;
      if (!me) { setFriendUnread(false); setChatUnread(false); return; }
      const [friendsResponse, chatResponse, dmNotificationResponse] = await Promise.all([
        fetch("/api/friends/bootstrap", {credentials:"same-origin",cache:"no-store"}),
        fetch("/api/chat/messages?limit=1", {credentials:"same-origin",cache:"no-store"}),
        fetch("/api/friends/dms/notifications?after=" + encodeURIComponent(String(dmNotificationCursor)), {credentials:"same-origin",cache:"no-store"})
      ]);
      const friendsData = friendsResponse.ok ? await friendsResponse.json() : null;
      const chatData = chatResponse.ok ? await chatResponse.json() : null;
      const notificationData = dmNotificationResponse.ok ? await dmNotificationResponse.json() : null;
      setFriendUnread(Number(friendsData?.unreadCount || 0) > 0);
      const incoming = Array.isArray(notificationData?.messages) ? notificationData.messages : [];
      incoming.forEach(message => {
        const id = String(message.id || "");
        if (!id || seenIds.has(id)) return;
        rememberSeen(id);
        showDmNotification(message);
        const timestamp = Date.parse(message.createdAt || "");
        if (Number.isFinite(timestamp)) dmNotificationCursor = Math.max(dmNotificationCursor, timestamp);
      });
      const latest = Array.isArray(chatData?.messages) ? chatData.messages[chatData.messages.length - 1] : null;
      if (latest?.id) {
        const lastRead = readChatState();
        if (!initializedChatRead) {
          initializedChatRead = true;
          if (!lastRead && path() === "/chat") writeChatState(latest.createdAt || latest.id);
        }
        const latestIsOwn = latest.userId === me.id;
        const latestKey = latest.createdAt || latest.id;
        const unread = Boolean(lastRead && latestKey > lastRead && !latestIsOwn);
        setChatUnread(unread);
        if (path() === "/chat") { writeChatState(latestKey); setChatUnread(false); }
      }
    } catch {}
  }
  function start() {
    addNotificationUi();
    readSeen();
    poll();
    clearInterval(pollTimer);
    pollTimer = setInterval(poll, 2600);
    const observer = new MutationObserver(() => addNotificationUi());
    observer.observe(document.querySelector(".nav-bar") || document.body, {childList:true,subtree:true});
    setTimeout(() => observer.disconnect(), 10000);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once:true});
  else start();
})();

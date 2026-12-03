(() => {
  "use strict";
  const list = document.getElementById("live-chat-messages");
  const form = document.getElementById("live-chat-form");
  const input = document.getElementById("live-chat-input");
  const status = document.getElementById("live-chat-status");
  const send = document.getElementById("live-chat-send");
  if (!list || !form || !input || !status || !send) return;

  let lastIds = "";
  let busy = false;
  let sending = false;
  let viewer = null;
  let timer = null;

  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));

  const initials = value => (String(value || "Guest").trim().slice(0, 1) || "G").toUpperCase();
  const timeLabel = value => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  };

  function render(items) {
    const safeItems = Array.isArray(items) ? items.filter(item => item && typeof item === "object") : [];
    const signature = safeItems.map(item => item.id || "").join("|");
    if (signature === lastIds) return;
    const wasNearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 100;
    list.innerHTML = safeItems.map(item => {
      const name = item.displayName || item.username || "Guest";
      const avatar = typeof item.avatarUrl === "string" ? item.avatarUrl : "";
      const mine = Boolean(viewer?.id && item.userId && viewer.id === item.userId);
      const picture = avatar
        ? '<img class="live-chat-avatar-image" src="' + escapeHtml(avatar) + '" alt="" loading="lazy" onerror="this.remove()">'
        : '<span class="live-chat-avatar-fallback">' + escapeHtml(initials(name)) + '</span>';
      return '<article class="live-chat-message' + (mine ? ' mine' : '') + '">' +
        '<div class="live-chat-avatar">' + picture + '</div>' +
        '<div class="live-chat-message-main"><div class="live-chat-message-meta"><strong>' + escapeHtml(name) +
        '</strong><span>@' + escapeHtml(item.username || "guest") + '</span><time>' + escapeHtml(timeLabel(item.createdAt)) +
        '</time></div><p>' + escapeHtml(item.message || "") + '</p></div></article>';
    }).join("");
    if (!safeItems.length) {
      list.innerHTML = '<div class="live-chat-empty"><span>☾</span><strong>It’s quiet in here.</strong><p>Start the conversation.</p></div>';
    }
    lastIds = signature;
    if (wasNearBottom || safeItems.length <= 1) list.scrollTop = list.scrollHeight;
  }

  async function request(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(options.headers || {}) },
      ...options
    });
    const raw = await response.text();
    let data = {};
    try { data = raw ? JSON.parse(raw) : {}; } catch { data = {}; }
    if (!response.ok) throw new Error(data.error || "Chat is temporarily unavailable.");
    return data;
  }

  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    try {
      const data = await request("/api/chat/live/messages");
      viewer = data.viewer || null;
      render(data.messages);
      status.textContent = viewer ? "Connected as @" + viewer.username : "Connected · Guest";
      status.dataset.state = "online";
    } catch (error) {
      status.textContent = "Reconnecting…";
      status.dataset.state = "offline";
    } finally {
      busy = false;
    }
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || sending) return;
    sending = true;
    send.disabled = true;
    try {
      await request("/api/chat/live/messages", {
        method: "POST",
        body: JSON.stringify({ message })
      });
      input.value = "";
      await refresh();
      input.focus();
    } catch (error) {
      status.textContent = error.message;
      status.dataset.state = "offline";
    } finally {
      sending = false;
      send.disabled = false;
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) refresh();
  });
  window.addEventListener("online", refresh);
  window.addEventListener("beforeunload", () => clearInterval(timer));
  refresh();
  timer = setInterval(refresh, 5000);
})();
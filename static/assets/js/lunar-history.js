(() => {
  "use strict";
  if (window.__lunarHistoryReady) return;
  window.__lunarHistoryReady = true;

  const DATA_KEY = "lunarBrowsingHistoryV1";
  const ENABLED_KEY = "lunarHistoryEnabledV1";
  const EXIT_KEY = "lunarHistoryClearOnExitV1";
  const INTERNAL_NAV_KEY = "lunarHistoryInternalNavigationV1";
  const MAX_ITEMS = 400;
  const SENSITIVE_PARAMS = /^(access_token|refresh_token|id_token|token|auth|authorization|password|passwd|secret|client_secret|api_key|apikey|session|sessionid|sid|jwt|code|otp)$/i;
  let overlay = null;
  let listNode = null;
  let countNode = null;
  let saveToggle = null;
  let exitToggle = null;

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }
  function enabled() {
    return storageGet(ENABLED_KEY) === "1";
  }
  function clearOnExit() {
    return storageGet(EXIT_KEY) === "1";
  }
  function markInternalNavigation() {
    try { sessionStorage.setItem(INTERNAL_NAV_KEY, "1"); } catch {}
  }

  function safeUrl(raw) {
    try {
      const url = new URL(String(raw || ""), location.href);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      url.username = "";
      url.password = "";
      Array.from(url.searchParams.keys()).forEach(key => {
        if (SENSITIVE_PARAMS.test(key)) url.searchParams.delete(key);
      });
      if (url.origin === location.origin) return url.pathname + url.search + url.hash;
      return url.href;
    } catch {
      return "";
    }
  }

  function decodeProxyUrl(raw) {
    try {
      const url = new URL(String(raw || ""), location.href);
      if (url.origin !== location.origin) return url.href;
      if (url.pathname.startsWith("/uv/scramjet/")) {
        const decoded = window.__urls && typeof window.__urls.decodeUrl === "function"
          ? window.__urls.decodeUrl(url.href)
          : "";
        return typeof decoded === "string" && /^https?:\/\//i.test(decoded) ? decoded : "";
      }
      if (url.pathname.startsWith("/uv/")) {
        const encoded = url.pathname.slice(4) + url.search + url.hash;
        let decoded = "";
        try {
          const uvConfig = window["__uv$config"];
          if (uvConfig && typeof uvConfig.decodeUrl === "function") decoded = uvConfig.decodeUrl(encoded);
        } catch {}
        if (!decoded) {
          try { decoded = window.decode && typeof window.decode.xor === "function" ? window.decode.xor(encoded) : ""; } catch {}
        }
        return typeof decoded === "string" && /^https?:\/\//i.test(decoded) ? decoded : "";
      }
      return "";
    } catch {
      return "";
    }
  }

  function readEntries() {
    try {
      const raw = JSON.parse(storageGet(DATA_KEY) || "[]");
      if (!Array.isArray(raw)) return [];
      return raw.slice(0, MAX_ITEMS).filter(item => item && typeof item === "object").map(item => {
        const url = safeUrl(item.url);
        const time = Number(item.time);
        if (!url || !Number.isFinite(time)) return null;
        return {
          id: String(item.id || time + "-" + Math.random().toString(36).slice(2, 7)),
          url,
          title: String(item.title || "").slice(0, 160),
          kind: String(item.kind || "website").slice(0, 24),
          direct: item.direct === true,
          time
        };
      }).filter(Boolean);
    } catch {
      return [];
    }
  }

  let entries = readEntries();

  function persist() {
    entries = entries.slice(0, MAX_ITEMS);
    storageSet(DATA_KEY, JSON.stringify(entries));
    renderList();
  }

  function record(rawUrl, kind = "website", title = "", options = {}) {
    if (!enabled()) return false;
    const url = safeUrl(rawUrl);
    if (!url) return false;
    const now = Date.now();
    const nextKind = String(kind || "website").slice(0, 24);
    const nextTitle = String(title || "").trim().slice(0, 160);
    const existingIndex = entries.findIndex(item => item.url === url);
    if (existingIndex >= 0 && now - entries[existingIndex].time < 30000) {
      const existing = entries.splice(existingIndex, 1)[0];
      existing.time = now;
      const preserveCategory = nextKind === "website" &&
        ["game", "app", "search", "game-search", "app-search"].includes(existing.kind);
      if (!preserveCategory) existing.kind = nextKind;
      if (nextTitle && !preserveCategory) existing.title = nextTitle;
      if (options.direct === true) existing.direct = true;
      else if (nextKind === "game" || nextKind === "app") existing.direct = false;
      entries.unshift(existing);
    } else {
      entries.unshift({
        id: now.toString(36) + "-" + Math.random().toString(36).slice(2, 8),
        url,
        title: nextTitle || url,
        kind: nextKind,
        direct: options.direct === true,
        time: now
      });
    }
    persist();
    return true;
  }

  function recordCatalogSearch(query, section) {
    const text = String(query || "").trim().slice(0, 180);
    if (!text || !enabled()) return false;
    const isGames = section === "game";
    const path = isGames ? "/games" : "/apps";
    const url = new URL(path, location.origin);
    url.searchParams.set("historySearch", text);
    return record(url.href, isGames ? "game-search" : "app-search", (isGames ? "Games" : "Apps") + " search: " + text);
  }

  function formatTime(timestamp) {
    try {
      return new Intl.DateTimeFormat(undefined, {
        month: "short", day: "numeric", hour: "numeric", minute: "2-digit"
      }).format(new Date(timestamp));
    } catch {
      return new Date(timestamp).toLocaleString();
    }
  }

  function kindLabel(kind) {
    const labels = {
      search: "Search",
      website: "Website",
      game: "Game",
      app: "App",
      "game-search": "Games search",
      "app-search": "Apps search"
    };
    return labels[kind] || "Website";
  }

  function openEntry(entry) {
    if (!entry || !entry.url) return;
    const target = safeUrl(entry.url);
    if (!target) return;
    if (entry.direct && !target.startsWith("/")) {
      const opened = window.open(target, "_blank");
      if (opened) { try { opened.opener = null; } catch {} }
      else location.assign(target);
      return;
    }
    if (target.startsWith("/")) {
      markInternalNavigation();
      location.assign(target);
      return;
    }
    if (typeof window.lunarOpenHistoryUrl === "function") {
      try {
        const result = window.lunarOpenHistoryUrl(target);
        if (result && typeof result.catch === "function") result.catch(() => {
          if (typeof window.navigate === "function") window.navigate(target, "/tabs");
          else location.assign(target);
        });
        return;
      } catch {}
    }
    if (typeof window.navigate === "function") {
      markInternalNavigation();
      Promise.resolve(window.navigate(target, "/tabs")).catch(() => location.assign(target));
    } else {
      try { sessionStorage.setItem("lunarPendingGlobalSearch", target); } catch {}
      markInternalNavigation();
      location.assign("/");
    }
  }

  function makeEntry(item) {
    const row = document.createElement("article");
    row.className = "lunar-history-entry";

    const open = document.createElement("button");
    open.type = "button";
    open.className = "lunar-history-entry-open";
    open.title = "Open this page";

    const icon = document.createElement("span");
    icon.className = "lunar-history-entry-icon";
    const iconClass = item.kind === "game" ? "fa-solid fa-gamepad"
      : item.kind === "app" ? "fa-solid fa-grid-2"
      : item.kind.includes("search") ? "fa-solid fa-magnifying-glass"
      : "fa-solid fa-globe";
    const iconElement = document.createElement("i");
    iconElement.className = iconClass;
    iconElement.setAttribute("aria-hidden", "true");
    icon.appendChild(iconElement);

    const details = document.createElement("span");
    details.className = "lunar-history-entry-details";
    const title = document.createElement("strong");
    title.className = "lunar-history-entry-title";
    title.textContent = item.title || item.url;
    const url = document.createElement("span");
    url.className = "lunar-history-entry-url";
    url.textContent = item.url;
    const meta = document.createElement("span");
    meta.className = "lunar-history-entry-meta";
    meta.textContent = kindLabel(item.kind) + " · " + formatTime(item.time);
    details.append(title, url, meta);
    open.append(icon, details);
    open.addEventListener("click", () => openEntry(item));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "lunar-history-entry-remove";
    remove.title = "Delete this history item";
    remove.setAttribute("aria-label", "Delete " + (item.title || item.url) + " from history");
    remove.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    remove.addEventListener("click", () => {
      entries = entries.filter(entry => entry.id !== item.id);
      persist();
    });

    row.append(open, remove);
    return row;
  }

  function renderList() {
    if (!listNode) return;
    listNode.replaceChildren();
    if (countNode) countNode.textContent = String(entries.length);
    if (!entries.length) {
      const empty = document.createElement("div");
      empty.className = "lunar-history-empty";
      empty.textContent = enabled()
        ? "No history yet. Pages you visit through the proxy and games/apps you open will appear here."
        : "History saving is off. Turn it on to start saving searches, proxy visits, and games/apps.";
      listNode.appendChild(empty);
      return;
    }
    entries.forEach(item => listNode.appendChild(makeEntry(item)));
  }

  function buildPanel() {
    if (overlay) return;
    overlay = document.createElement("div");
    overlay.className = "lunar-history-overlay";
    overlay.id = "lunar-history-overlay";
    overlay.hidden = true;
    overlay.innerHTML =
      '<section class="lunar-history-dialog" role="dialog" aria-modal="true" aria-labelledby="lunar-history-title">' +
        '<header class="lunar-history-header">' +
          '<div><span class="lunar-history-kicker">LUNAR BROWSING</span><h2 id="lunar-history-title">History</h2><p>Saved on this browser only.</p></div>' +
          '<button type="button" class="lunar-history-close" aria-label="Close history"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>' +
        '</header>' +
        '<div class="lunar-history-settings">' +
          '<label class="lunar-history-setting"><span><strong>Save browsing history</strong><small>Save searches, proxy pages, and games/apps you open.</small></span><input id="lunar-history-enabled" type="checkbox"></label>' +
          '<label class="lunar-history-setting"><span><strong>Clear history when I leave MathLearn</strong><small>Delete saved history when this tab leaves the site or closes.</small></span><input id="lunar-history-clear-exit" type="checkbox"></label>' +
        '</div>' +
        '<div class="lunar-history-list-head"><div><strong>Recent activity</strong><span id="lunar-history-count">0</span></div><button type="button" class="lunar-history-clear-all">Clear all</button></div>' +
        '<div class="lunar-history-list" aria-live="polite"></div>' +
        '<footer class="lunar-history-footer"><span>Passwords and token-like URL parameters are removed before saving.</span></footer>' +
      '</section>';
    document.body.appendChild(overlay);

    listNode = overlay.querySelector(".lunar-history-list");
    countNode = overlay.querySelector("#lunar-history-count");
    saveToggle = overlay.querySelector("#lunar-history-enabled");
    exitToggle = overlay.querySelector("#lunar-history-clear-exit");

    const close = () => {
      overlay.hidden = true;
      document.body.classList.remove("lunar-history-open");
    };
    overlay.querySelector(".lunar-history-close").addEventListener("click", close);
    overlay.addEventListener("click", event => {
      if (event.target === overlay) close();
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !overlay.hidden) close();
    });
    saveToggle.addEventListener("change", () => {
      storageSet(ENABLED_KEY, saveToggle.checked ? "1" : "0");
      renderList();
    });
    exitToggle.addEventListener("change", () => {
      storageSet(EXIT_KEY, exitToggle.checked ? "1" : "0");
    });
    overlay.querySelector(".lunar-history-clear-all").addEventListener("click", () => {
      if (!entries.length) return;
      if (!window.confirm("Delete all saved browsing history? This cannot be undone.")) return;
      entries = [];
      persist();
    });
    renderList();
  }

  function openPanel() {
    buildPanel();
    saveToggle.checked = enabled();
    exitToggle.checked = clearOnExit();
    renderList();
    overlay.hidden = false;
    document.body.classList.add("lunar-history-open");
    overlay.querySelector(".lunar-history-close").focus();
  }

  function mountButton() {
    const actions = document.querySelector("#lunar-global-chrome .lunar-global-profile-actions");
    if (!actions || actions.querySelector(".lunar-history-trigger")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "lunar-global-action lunar-history-trigger";
    button.title = "Browsing history";
    button.setAttribute("aria-label", "Open browsing history");
    button.innerHTML = '<i class="fa-solid fa-clock-rotate-left" aria-hidden="true"></i>';
    button.addEventListener("click", openPanel);
    const tabsButton = actions.querySelector(".lunar-global-tabs");
    if (tabsButton && tabsButton.nextSibling) actions.insertBefore(button, tabsButton.nextSibling);
    else actions.insertBefore(button, actions.firstChild);
  }

  function restoreCatalogSearch() {
    const search = document.getElementById("search");
    if (!search) return;
    const params = new URLSearchParams(location.search);
    const query = params.get("historySearch");
    if (!query) return;
    search.value = query;
    window.setTimeout(() => {
      if (typeof window.bar === "function") window.bar();
      else search.dispatchEvent(new Event("input", { bubbles: true }));
    }, 80);
  }

  window.lunarHistory = {
    record,
    recordCatalogSearch,
    decodeProxyUrl,
    markInternalNavigation,
    isEnabled: enabled
  };

  // Track local navigation separately so the exit-wipe setting doesn't erase
  // history during ordinary navigation between MathLearn pages.
  try { sessionStorage.removeItem(INTERNAL_NAV_KEY); } catch {}
  document.addEventListener("click", event => {
    const link = event.target.closest && event.target.closest("a[href]");
    if (!link || link.target === "_blank" || event.ctrlKey || event.metaKey || event.shiftKey || event.button === 1) return;
    try {
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin) markInternalNavigation();
    } catch {}
  }, true);
  document.addEventListener("submit", event => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement)) return;
    try {
      const url = new URL(form.action || location.href, location.href);
      if (url.origin === location.origin) markInternalNavigation();
    } catch {}
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key === "F5" || (event.key.toLowerCase() === "r" && (event.ctrlKey || event.metaKey))) {
      markInternalNavigation();
    }
  }, true);
  window.addEventListener("beforeunload", () => {
    if (!clearOnExit()) return;
    let internal = false;
    try { internal = sessionStorage.getItem(INTERNAL_NAV_KEY) === "1"; } catch {}
    if (!internal) {
      try { localStorage.removeItem(DATA_KEY); } catch {}
    }
  });

  document.addEventListener("DOMContentLoaded", () => {
    buildPanel();
    restoreCatalogSearch();
    mountButton();
    const observer = new MutationObserver(mountButton);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("storage", event => {
      if (event.key === DATA_KEY) {
        entries = readEntries();
        renderList();
      }
      if (event.key === ENABLED_KEY && saveToggle) {
        saveToggle.checked = enabled();
        renderList();
      }
      if (event.key === EXIT_KEY && exitToggle) exitToggle.checked = clearOnExit();
    });
  }, { once: true });
  if (document.readyState !== "loading") {
    buildPanel();
    restoreCatalogSearch();
    mountButton();
    const observer = new MutationObserver(mountButton);
    observer.observe(document.body, { childList: true, subtree: true });
  }
})();

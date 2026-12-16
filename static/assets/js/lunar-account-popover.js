(() => {
  "use strict";
  if (window.__lunarAccountPopoverReady) return;
  window.__lunarAccountPopoverReady = true;

  const triggerSelector = ".lunar-global-account-avatar, #proxy-profile-button";
  let panel = null;
  let activeTrigger = null;
  let accountRequest = 0;

  const safeMediaUrl = value => {
    const raw = String(value || "").trim();
    if (!raw) return "";
    if (raw.startsWith("/uploads/") || raw.startsWith("/assets/")) return raw;
    try {
      const url = new URL(raw, location.origin);
      return url.protocol === "https:" ? url.href : "";
    } catch { return ""; }
  };

  const addText = (parent, tag, className, value) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    node.textContent = String(value ?? "");
    parent.appendChild(node);
    return node;
  };

  function buildPanel() {
    if (panel) return panel;
    panel = document.createElement("aside");
    panel.id = "lunar-account-popover";
    panel.className = "lunar-account-popover";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Your Lunar account");
    panel.setAttribute("aria-modal", "false");

    const banner = document.createElement("div");
    banner.className = "lunar-account-popover-banner";
    const cover = document.createElement("img");
    cover.className = "lunar-account-popover-cover";
    cover.alt = "";
    cover.hidden = true;
    banner.appendChild(cover);
    const close = document.createElement("button");
    close.type = "button";
    close.className = "lunar-account-popover-close";
    close.setAttribute("aria-label", "Close account panel");
    close.title = "Close";
    close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    banner.appendChild(close);

    const content = document.createElement("div");
    content.className = "lunar-account-popover-content";
    panel.append(banner, content);
    document.body.appendChild(panel);
    close.addEventListener("click", closePanel);
    panel.addEventListener("click", event => event.stopPropagation());
    return panel;
  }

  function setTriggerState(trigger, expanded) {
    if (!trigger) return;
    trigger.setAttribute("aria-expanded", String(expanded));
    trigger.classList.toggle("is-account-open", expanded);
  }

  function closePanel() {
    if (!panel || panel.hidden) return;
    accountRequest++;
    panel.hidden = true;
    panel.classList.remove("is-open");
    setTriggerState(activeTrigger, false);
    activeTrigger = null;
  }

  function placePanel() {
    if (!panel || panel.hidden || !activeTrigger?.isConnected) return;
    const rect = activeTrigger.getBoundingClientRect();
    const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
    const viewportHeight = window.innerHeight;
    const panelWidth = Math.min(390, Math.max(260, viewportWidth - 24));
    panel.style.width = panelWidth + "px";
    const left = Math.min(
      Math.max(12, rect.right - panelWidth),
      Math.max(12, viewportWidth - panelWidth - 12)
    );
    let top = rect.bottom + 10;
    const availableBelow = viewportHeight - top - 12;
    if (availableBelow < 220) {
      const measuredHeight = Math.min(panel.scrollHeight || 500, 560);
      const above = rect.top - measuredHeight - 10;
      if (above >= 12) top = above;
    }
    panel.style.left = Math.round(left) + "px";
    panel.style.top = Math.max(12, Math.round(top)) + "px";
    panel.style.maxHeight = Math.min(620, Math.max(190, viewportHeight - Math.max(12, top) - 12)) + "px";
  }

  function renderLoading() {
    const content = panel.querySelector(".lunar-account-popover-content");
    content.replaceChildren();
    const loading = document.createElement("div");
    loading.className = "lunar-account-popover-loading";
    const spinner = document.createElement("span");
    spinner.className = "lunar-account-popover-spinner";
    loading.append(spinner, document.createTextNode("Loading account…"));
    content.appendChild(loading);
  }

  function renderGuest() {
    const content = panel.querySelector(".lunar-account-popover-content");
    content.replaceChildren();
    addText(content, "h3", "lunar-account-popover-title", "Welcome to Lunar");
    addText(content, "p", "lunar-account-popover-muted", "Sign in to view your profile, stickers, and account settings.");
    const actions = addText(content, "div", "lunar-account-popover-actions", "");
    const signIn = addText(actions, "a", "lunar-account-popover-primary", "Log in or register");
    signIn.href = "/account";
  }

  function renderAccount(user) {
    const content = panel.querySelector(".lunar-account-popover-content");
    content.replaceChildren();

    const identity = document.createElement("div");
    identity.className = "lunar-account-popover-identity";
    const avatar = document.createElement("div");
    avatar.className = "lunar-account-popover-avatar";
    const avatarUrl = safeMediaUrl(user.avatarUrl);
    if (avatarUrl) {
      const img = document.createElement("img");
      img.src = avatarUrl;
      img.alt = "";
      img.loading = "lazy";
      avatar.appendChild(img);
    } else {
      avatar.textContent = String(user.displayName || user.username || "?").trim().slice(0, 1).toUpperCase();
    }

    const details = document.createElement("div");
    details.className = "lunar-account-popover-identity-copy";
    const nameLine = document.createElement("div");
    nameLine.className = "lunar-account-popover-name-line";
    addText(nameLine, "strong", "", user.displayName || user.username || "Lunar member");
    if (user.isOwner) addText(nameLine, "span", "lunar-account-popover-owner", "OWNER");
    addText(details, "div", "lunar-account-popover-username", "@" + String(user.username || ""));
    const statusText = user.status || (user.isOnline ? "Online" : "Offline");
    const status = addText(details, "div", "lunar-account-popover-status", statusText);
    status.dataset.online = String(Boolean(user.isOnline));
    details.prepend(nameLine);
    identity.append(avatar, details);
    content.appendChild(identity);

    if (user.bio) addText(content, "p", "lunar-account-popover-bio", user.bio);

    const roles = Array.isArray(user.roles) ? user.roles.filter(Boolean).slice(0, 8) : [];
    if (roles.length) {
      const roleList = addText(content, "div", "lunar-account-popover-roles", "");
      roles.forEach(role => addText(roleList, "span", "lunar-account-popover-role", role));
    }

    const stickers = Array.isArray(user.stickers) ? user.stickers : [];
    const stickerSection = document.createElement("section");
    stickerSection.className = "lunar-account-popover-stickers";
    const stickerTitle = document.createElement("div");
    stickerTitle.className = "lunar-account-popover-section-title";
    addText(stickerTitle, "strong", "", "Sticker Catalog");
    addText(stickerTitle, "span", "", String(stickers.length));
    stickerSection.appendChild(stickerTitle);
    if (stickers.length) {
      const grid = addText(stickerSection, "div", "lunar-account-popover-sticker-grid", "");
      stickers.slice(0, 8).forEach(sticker => {
        const url = safeMediaUrl(sticker?.url);
        if (!url) return;
        const tile = document.createElement("div");
        tile.className = "lunar-account-popover-sticker";
        tile.title = String(sticker.name || "Sticker");
        const img = document.createElement("img");
        img.src = url;
        img.alt = String(sticker.name || "Sticker");
        img.loading = "lazy";
        tile.appendChild(img);
        grid.appendChild(tile);
      });
    } else {
      addText(stickerSection, "p", "lunar-account-popover-muted", "No saved stickers yet.");
    }
    content.appendChild(stickerSection);

    if (user.createdAt) {
      const joined = new Date(user.createdAt);
      if (!Number.isNaN(joined.getTime())) {
        addText(content, "div", "lunar-account-popover-joined",
          "Member since " + joined.toLocaleDateString([], { month: "long", year: "numeric" }));
      }
    }

    const actions = addText(content, "div", "lunar-account-popover-actions", "");
    const customize = addText(actions, "a", "lunar-account-popover-primary", "");
    customize.href = "/account";
    const customizeIcon = document.createElement("i");
    customizeIcon.className = "fa-solid fa-pen-to-square";
    customizeIcon.setAttribute("aria-hidden", "true");
    const customizeLabel = addText(customize, "span", "", "Customize Account");
    customize.prepend(customizeIcon);

    const settings = addText(actions, "a", "lunar-account-popover-secondary", "");
    settings.href = "/settings";
    const settingsIcon = document.createElement("i");
    settingsIcon.className = "fa-solid fa-gear";
    settingsIcon.setAttribute("aria-hidden", "true");
    settings.append(settingsIcon, document.createTextNode("Settings"));
  }

  async function openPanel(trigger) {
    const currentPanel = buildPanel();
    if (!currentPanel.hidden && activeTrigger === trigger) {
      closePanel();
      return;
    }
    setTriggerState(activeTrigger, false);
    activeTrigger = trigger;
    setTriggerState(activeTrigger, true);
    currentPanel.hidden = false;
    currentPanel.classList.add("is-open");
    renderLoading();
    placePanel();

    const requestId = ++accountRequest;
    try {
      const response = await fetch("/api/auth/me", {
        credentials: "same-origin",
        cache: "no-store"
      });
      if (!response.ok) throw new Error("Unable to load your account.");
      const data = await response.json();
      if (requestId !== accountRequest || currentPanel.hidden) return;
      const user = data.user || null;
      const cover = currentPanel.querySelector(".lunar-account-popover-cover");
      const banner = safeMediaUrl(user?.bannerUrl);
      if (banner) {
        cover.src = banner;
        cover.hidden = false;
      } else {
        cover.removeAttribute("src");
        cover.hidden = true;
      }
      if (user) renderAccount(user);
      else renderGuest();
      placePanel();
      requestAnimationFrame(placePanel);
    } catch (error) {
      if (requestId !== accountRequest || currentPanel.hidden) return;
      const content = currentPanel.querySelector(".lunar-account-popover-content");
      content.replaceChildren();
      addText(content, "p", "lunar-account-popover-error", error.message || "Unable to load your account.");
      const retry = addText(content, "button", "lunar-account-popover-secondary", "Try again");
      retry.type = "button";
      retry.addEventListener("click", () => openPanel(trigger));
      placePanel();
    }
  }

  document.addEventListener("click", event => {
    const trigger = event.target.closest?.(triggerSelector);
    if (trigger) {
      event.preventDefault();
      event.stopPropagation();
      openPanel(trigger);
      return;
    }
    if (panel && !panel.hidden && !panel.contains(event.target)) closePanel();
  }, true);

  document.addEventListener("keydown", event => {
    if (event.key === "Escape") closePanel();
  });
  window.addEventListener("resize", placePanel, { passive: true });
  window.addEventListener("scroll", placePanel, true);
})();

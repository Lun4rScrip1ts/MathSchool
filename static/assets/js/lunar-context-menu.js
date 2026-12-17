(() => {
  "use strict";
  if (window.__lunarContextMenuInstalled) return;
  window.__lunarContextMenuInstalled = true;
  const isTabsPage = () => location.pathname === "/tabs" || location.pathname === "/tabs/";
  const menu = document.createElement("div");
  menu.id = "lunar-context-menu";
  menu.className = "lunar-context-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "Lunar page actions");
  menu.setAttribute("aria-hidden", "true");
  menu.innerHTML =
    '<div class="lunar-context-head"><span class="lunar-context-mark">L</span><div><strong>Lunar</strong><small>Quick actions</small></div></div>' +
    '<div class="lunar-context-actions">' +
      '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="back"><i class="fa-solid fa-arrow-left" aria-hidden="true"></i><span>Back</span></button>' +
      '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="forward"><i class="fa-solid fa-arrow-right" aria-hidden="true"></i><span>Forward</span></button>' +
      '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="refresh"><i class="fa-solid fa-rotate-right" aria-hidden="true"></i><span>Refresh</span></button>' +
      '<button type="button" class="lunar-context-item lunar-context-close" role="menuitem" data-context-action="close"><i class="fa-solid fa-xmark" aria-hidden="true"></i><span>Close site</span></button>' +
    '</div>';
  document.body.appendChild(menu);
  let context = { frame: null };
  const closeMenu = () => { menu.classList.remove("is-open"); menu.setAttribute("aria-hidden", "true"); };
  const openMenu = (x, y, details = {}) => {
    context = { frame: details.frame || null };
    menu.style.left = "0px"; menu.style.top = "0px";
    menu.classList.add("is-open"); menu.setAttribute("aria-hidden", "false");
    const rect = menu.getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(x + 8, window.innerWidth - rect.width - 8)) + "px";
    menu.style.top = Math.max(8, Math.min(y + 8, window.innerHeight - rect.height - 8)) + "px";
  };
  window.lunarOpenContextMenu = openMenu;
  const attachFrame = frame => {
    if (!frame || frame.dataset.lunarStandaloneMenuHooked === "true") return;
    frame.dataset.lunarStandaloneMenuHooked = "true";
    const attachDocument = () => {
      try {
        const doc = frame.contentDocument;
        if (!doc || doc.__lunarStandaloneMenuHooked) return;
        doc.__lunarStandaloneMenuHooked = true;
        if (doc.head && !doc.getElementById("lunar-selection-style")) {
          const style = doc.createElement("style");
          style.id = "lunar-selection-style";
          style.textContent = "::selection{background:rgba(255,184,213,.44)!important;color:inherit!important}::-moz-selection{background:rgba(255,184,213,.44)!important;color:inherit!important}";
          doc.head.appendChild(style);
        }
        doc.addEventListener("contextmenu", event => {
          event.preventDefault(); event.stopImmediatePropagation();
          const rect = frame.getBoundingClientRect();
          openMenu(rect.left + event.clientX, rect.top + event.clientY, { frame });
        }, true);
      } catch {}
    };
    frame.addEventListener("load", attachDocument); attachDocument();
  };
  const scanFrames = () => document.querySelectorAll("#frame-container iframe").forEach(attachFrame);
  scanFrames();
  const frameContainer = document.getElementById("frame-container");
  if (frameContainer) new MutationObserver(scanFrames).observe(frameContainer, { childList: true, subtree: true });
  document.addEventListener("contextmenu", event => {
    event.preventDefault(); event.stopImmediatePropagation(); openMenu(event.clientX, event.clientY);
  }, true);
  document.addEventListener("click", event => { if (!menu.contains(event.target)) closeMenu(); });
  document.addEventListener("keydown", event => { if (event.key === "Escape") closeMenu(); });
  const navigate = direction => {
    if (context.frame) { try { context.frame.contentWindow.history[direction](); return; } catch {} }
    if (isTabsPage()) {
      const fn = direction === "back" ? window.goBack : window.goForward;
      if (typeof fn === "function") { fn(); return; }
    }
    if (typeof window.lunarContextNavigate === "function") window.lunarContextNavigate(direction);
    else history[direction]();
  };
  const refresh = () => {
    if (context.frame) { try { context.frame.contentWindow.location.reload(); return; } catch {} }
    if (isTabsPage() && typeof window.reload === "function") window.reload();
    else location.reload();
  };
  const closeSite = () => {
    if (isTabsPage()) {
      const active = document.querySelector("#tab-list li.active");
      const closeButton = active && active.querySelector(".close-tab");
      const total = document.querySelectorAll("#tab-list li").length;
      if (closeButton && total > 1) closeButton.click(); else location.assign("/");
      return;
    }
    window.close();
    window.setTimeout(() => {
      if (!window.closed && !document.hidden) window.dispatchEvent(new CustomEvent("lunar:toast", { detail: "Your browser blocked closing this tab. Use Ctrl + W to close it." }));
    }, 150);
  };
  menu.addEventListener("click", event => {
    const button = event.target.closest("[data-context-action]");
    if (!button) return;
    const action = button.dataset.contextAction; closeMenu();
    if (action === "back") navigate("back");
    else if (action === "forward") navigate("forward");
    else if (action === "refresh") refresh();
    else if (action === "close") closeSite();
  });
})();
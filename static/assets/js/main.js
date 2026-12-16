// Theme is applied immediately, to prevent flashing on page load
(() => {
  const themeid = store.get("theme");
  const themes = {
    catppuccinMocha: "/assets/css/themes/catppuccin/mocha.css",
    catppuccinMacchiato: "/assets/css/themes/catppuccin/macchiato.css",
    catppuccinFrappe: "/assets/css/themes/catppuccin/frappe.css",
    catppuccinLatte: "/assets/css/themes/catppuccin/latte.css",
    Inverted: "/assets/css/themes/colors/light.css",
    sky: "/assets/css/themes/colors/sky.css",
    tokyoNight: "/assets/css/themes/colors/tokyo-night.css",
    nord: "/assets/css/themes/colors/nord.css",
    rosePine: "/assets/css/themes/colors/rose-pine.css",
    oled: "/assets/css/themes/colors/oled.css",
    light: "/assets/css/themes/colors/light.css",
    gruvbox: "/assets/css/themes/colors/gruvbox.css",
    gruvboxLight: "/assets/css/themes/colors/gruvbox-light.css",
    everforest: "/assets/css/themes/colors/everforest.css",
    monokai: "/assets/css/themes/colors/monokai.css",
    oneDark: "/assets/css/themes/colors/one-dark.css",
    synthwave: "/assets/css/themes/colors/synthwave.css",
    solarized: "/assets/css/themes/colors/solarized.css",
    solarizedLight: "/assets/css/themes/colors/solarized-light.css",
  };

  const resolvedTheme = themeid || "d";
  document.documentElement.setAttribute("data-lunar-theme", resolvedTheme);
  if (themes[themeid]) {
    const themeLink = document.createElement("link");
    themeLink.rel = "stylesheet";
    themeLink.href = themes[themeid];
    document.head.appendChild(themeLink);
  } else if (themeid) {
    const customThemeCss = store.getRaw(`t${themeid}`);
    if (customThemeCss) {
      const customThemeStyle = document.createElement("style");
      customThemeStyle.textContent = customThemeCss;
      document.head.appendChild(customThemeStyle);
    }
  }
  const lunarThemeV2 = document.createElement("link");
  lunarThemeV2.rel = "stylesheet";
  lunarThemeV2.href = "/assets/css/lunar-theme-v2.css?v=lunar1";
  document.head.appendChild(lunarThemeV2);

  const PROXY_KEY = "proxy";
  const ALLOWED = ["uv", "sj"];
  const DEFAULT = "sj";

  function initProxy() {
    const current = store.get(PROXY_KEY);
    if (current === null) {
      store.set(PROXY_KEY, DEFAULT);
      return DEFAULT;
    }
    if (ALLOWED.includes(current)) {
      return current;
    }
    store.set(PROXY_KEY, DEFAULT);
    return DEFAULT;
  }

  window.resolveProxyChoice = initProxy;
  window.resolveProxyChoice();
})();

let isInTabMode;

try {
  isInTabMode = window.top.location.pathname === "/tabs";
} catch {
  try {
    isInTabMode = window.parent.location.pathname === "/tabs";
  } catch {
    isInTabMode = false;
  }
}

function reconstructSafeUrl(raw) {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw);
    const allowed = ["https:", "http:", "data:"];
    if (!allowed.includes(parsed.protocol)) return null;
    return parsed.href;
  } catch {
    if (typeof raw === "string" && !raw.includes(":")) return raw;
    return null;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  // Load custom cursors on every Lunar page, not only Settings.
  // Settings has its own script tag, so this guard prevents duplicates.
  if (!window.LunarCustomCursors && !document.querySelector('script[src*="custom-cursors.js"],script[data-lunar-custom-cursors]')) {
    const cursorScript = document.createElement("script");
    cursorScript.src = "/assets/js/custom-cursors.js?v=24";
    cursorScript.dataset.lunarCustomCursors = "true";
    document.body.appendChild(cursorScript);
  }
  // Shared presence/deployment services run on every page, including proxy/search/game contexts.
  if (!document.querySelector('script[data-lunar-global-presence]')) {
    const presence=document.createElement("script");
    presence.src="/assets/js/lunar-presence-heartbeat.js?v=presence5";
    presence.dataset.lunarGlobalPresence="true";
    presence.defer=false;
    document.body.appendChild(presence);
  }
  if (!document.querySelector('script[data-lunar-deployment-watch]')) {
    const deploy=document.createElement("script");
    deploy.src="/assets/js/lunar-deployment-watch.js?v=deploy2";
    deploy.dataset.lunarDeploymentWatch="true";
    deploy.defer=false;
    document.body.appendChild(deploy);
  }
  if (!document.querySelector('script[data-lunar-notifications]')) {
    const notifications=document.createElement("script");
    notifications.src="/assets/js/lunar-notifications.js?v=notify5";
    notifications.dataset.lunarNotifications="true";
    notifications.defer=false;
    document.body.appendChild(notifications);
  }

  if (window.location.hostname === "gointerstellar.app" && !document.getElementById("frame-container")) {
    const ads = document.createElement("script");
    ads.async = true;
    ads.crossOrigin = "anonymous";
    ads.src = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6840529569014734";
    document.head.appendChild(ads);
  }

  // The single New UI sidebar is built by lunar-redesign.js. No legacy navbar is constructed here.

  const lunarCurrentPath = window.location.pathname.replace(/\/+$/, "") || "/";
  const isLunarGlobalChat = lunarCurrentPath === "/chat" || lunarCurrentPath === "/chat.html";
  const isLunarProjectsPage = lunarCurrentPath === "/projects" || lunarCurrentPath === "/projects.html";
  if (lunarCurrentPath !== "/account" && lunarCurrentPath !== "/account.html" && !isLunarGlobalChat && !isLunarProjectsPage) {
    fetch("/api/auth/me", {credentials:"same-origin", cache:"no-store"}).then(response => response.ok ? response.json() : {user:null}).then(data => {
      if (data?.user || document.getElementById("lunar-auth-gate")) return;
      if (data?.guest) {
        document.documentElement.dataset.lunarGuest = "true";
        document.body.classList.add("lunar-guest-mode");
        const guestStyle=document.createElement("style");
        guestStyle.textContent='html[data-lunar-guest="true"] [href*="settings"],html[data-lunar-guest="true"] .friend-action,html[data-lunar-guest="true"] .message-action,html[data-lunar-guest="true"] [data-friend-request],html[data-lunar-guest="true"] [data-dm-action],html[data-lunar-guest="true"] .chat-form,html[data-lunar-guest="true"] #reply-bar,html[data-lunar-guest="true"] #edit-bar,html[data-lunar-guest="true"] .chat-compose-tools,html[data-lunar-guest="true"] .chat-message-actions,html[data-lunar-guest="true"] .chat-message-menu-trigger,html[data-lunar-guest="true"] .chat-reaction,html[data-lunar-guest="true"] .sticker-save-badge,html[data-lunar-guest="true"] #lunar-ai-launcher,html[data-lunar-guest="true"] #lunar-ai-modal{display:none!important}';
        document.head.appendChild(guestStyle);
        document.querySelectorAll('a[href*="settings"]').forEach(el=>el.hidden=true);
        const guestPath=window.location.pathname;
        const settingsRestricted=guestPath === "/settings" || guestPath === "/settings.html";
        if (settingsRestricted) {
          const restriction=document.createElement("div");restriction.id="lunar-guest-restriction";restriction.style.cssText="position:fixed;inset:0;z-index:2147483646;display:grid;place-items:center;padding:24px;background:rgba(5,7,12,.94);color:#f5f6fa;text-align:center";
          restriction.innerHTML='<section style="max-width:440px"><h2>Settings are for members</h2><p>Guest browsing is read-only. Create an account or log in to customize Lunar.</p><a href="/account?mode=register" style="display:inline-block;margin-top:12px">Create an account</a></section>';
          document.body.appendChild(restriction);
        }
        return;
      }
      const gate=document.createElement("div");
      gate.id="lunar-auth-gate";
      gate.innerHTML='<div class="lunar-auth-backdrop"></div><section class="lunar-auth-panel" role="dialog" aria-modal="true" aria-labelledby="lunar-auth-title"><div class="lunar-auth-orb"><i class="fa-solid fa-moon"></i></div><span class="lunar-auth-kicker">LUNAR MEMBERS</span><h2 id="lunar-auth-title">Create your Lunar account</h2><p>Register to unlock the proxy, chats, games, apps, settings, and the rest of Lunar.</p><div class="lunar-auth-actions"><a class="lunar-auth-primary" href="/account?mode=register&returnTo='+encodeURIComponent(location.pathname+location.search)+'">Register</a><a class="lunar-auth-secondary" href="/account?returnTo='+encodeURIComponent(location.pathname+location.search)+'">Log In</a><a class="lunar-auth-secondary" href="/account?guest=1&returnTo='+encodeURIComponent(location.pathname+location.search)+'">Browse as Guest</a></div><div class="lunar-auth-security"><i class="fa-solid fa-shield-halved"></i><span><strong>Your privacy matters</strong><br>Account credentials are protected and are not exposed to other users or displayed on the Lunar interface.</span></div><small>Your account keeps your profile, chat features, and preferences connected across Lunar.</small></section>';
      document.body.appendChild(gate);
      gate.style.setProperty("position","fixed","important");
      gate.style.setProperty("z-index","2147483647","important");
      gate.style.setProperty("inset","0","important");
      gate.style.setProperty("pointer-events","auto","important");
      document.body.classList.add("lunar-auth-locked");
    }).catch(()=>{});
  }

  const applyLunarBackground = () => {
    const mode = store.get("backgroundMode") || "default";
    const saved = store.get("backgroundImage");
    document.body.style.backgroundImage = "";
    document.getElementById("lunar-background-image")?.remove();
    if (mode === "none") {
      document.body.style.backgroundImage = "none";
      return;
    }
    const defaultBliss = "https://cdn.discordapp.com/attachments/1552677976980590602/1554634440548950047/1536061.jpg?backend=b2&ex=6abd99a6&is=6abc4826&hm=9d440db406ac0f9344d92d072419f6b7a&";
    const image = mode === "default" ? defaultBliss : (mode === "original" ? "/assets/media/background/full-main.png" : (mode === "custom" ? saved : ""));
    if (!image || image === "none") return;
    const imageLayer = document.createElement("div");
    imageLayer.id = "lunar-background-image";
    imageLayer.style.opacity = String(Number(store.get("backgroundImageOpacity") || 100) / 100);
    imageLayer.style.filter = "blur(" + Number(store.get("backgroundImageBlur") || 0) + "px)";
    imageLayer.style.position = "fixed";
    imageLayer.style.inset = "0";
    imageLayer.style.zIndex = "0";
    imageLayer.style.pointerEvents = "none";
    const cleanBackgroundPath = String(image).split(/[?#]/)[0].toLowerCase();
    const videoBackground = /^data:video\/(mp4|webm|ogg);/i.test(String(image)) ||
      [".mp4",".webm",".ogv",".ogg"].some(extension => cleanBackgroundPath.endsWith(extension));
    if (videoBackground) {
      const video = document.createElement("video");
      video.src = image;
      video.autoplay = true;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = "metadata";
      video.setAttribute("aria-hidden", "true");
      video.style.position = "absolute";
      video.style.inset = "0";
      video.style.width = "100%";
      video.style.height = "100%";
      video.style.objectFit = "cover";
      video.style.objectPosition = "center";
      imageLayer.appendChild(video);
      video.play().catch(() => {});
    } else {
      imageLayer.style.backgroundImage = 'url("' + String(image).replace(/"/g, '\\"') + '")';
      imageLayer.style.backgroundPosition = "center";
      imageLayer.style.backgroundRepeat = "no-repeat";
      imageLayer.style.backgroundSize = "cover";
      imageLayer.style.backgroundAttachment = "fixed";
    }
    document.body.insertBefore(imageLayer, document.body.firstChild);
  };

  // Apply saved interface preferences on every route, not only inside Settings.
  const applyLunarInterfaceAppearance = () => {
    if (!document.body || !window.store) return;
    const storedStrength = store.get("interfaceGlassStrength");
    const parsedStrength = storedStrength == null ? 65 : Number(storedStrength);
    const strength = Number.isFinite(parsedStrength) ? Math.max(0, Math.min(100, parsedStrength)) : 65;
    const alpha = 0.18 + strength / 180;
    document.body.classList.toggle("interface-glass", store.get("interfaceGlass") === "on");
    document.documentElement.style.setProperty("--interface-glass-alpha", String(alpha));
    document.documentElement.style.setProperty("--interface-glass-percent", Math.round(alpha * 100) + "%");
    document.documentElement.style.setProperty("--interface-glass-blur", Math.round(4 + strength / 5) + "px");
    const animationMode = store.get("interfaceAnimations") || "on";
    document.body.classList.toggle("reduce-interface-motion", animationMode !== "on");
    document.documentElement.style.setProperty("--interface-motion-scale", animationMode === "off" ? "0" : animationMode === "reduced" ? "0.45" : "1");
  };
  window.applyLunarInterfaceAppearance = applyLunarInterfaceAppearance;
  applyLunarInterfaceAppearance();

  if (typeof store.loadAccountSettings === "function") {
    window.__lunarAccountSettingsPromise = store.loadAccountSettings().then(() => {
      applyLunarInterfaceAppearance();
      applyLunarBackground();
      if (typeof window.applyLunarSettings === "function") window.applyLunarSettings();
      if (typeof window.applyLunarCursorSelection === "function") window.applyLunarCursorSelection();
    }).catch(() => false);
  }

  const icon = document.getElementById("tab-favicon");
  const title = document.getElementById("t");
  const cloakName = store.get("CustomName") || store.get("name");
  const cloakIcon = store.get("CustomIcon") || store.get("icon");
  if (cloakName && title) title.textContent = cloakName;
  if (cloakIcon && icon) {
    const safeIcon = reconstructSafeUrl(cloakIcon);
    if (safeIcon) icon.setAttribute("href", safeIcon);
  }

  const rawEventKey = store.get("eventKey");
  let eventKey = ["`"];
  try {
    const parsedEventKey = rawEventKey ? JSON.parse(rawEventKey) : null;
    if (Array.isArray(parsedEventKey) && parsedEventKey.length) eventKey = parsedEventKey;
  } catch {}
  const rawPLink = store.get("pLink") || "https://classroom.google.com/";
  const safePLink = reconstructSafeUrl(rawPLink) ?? "https://classroom.google.com/";

  const panicAnchor = document.createElement("a");
  panicAnchor.href = safePLink;
  panicAnchor.style.display = "none";
  document.body.appendChild(panicAnchor);

  let pressedKeys = [];
  document.addEventListener("keydown", event => {
    pressedKeys.push(event.key);
    const recentKeys = pressedKeys.slice(-eventKey.length);
    if (recentKeys.length === eventKey.length && eventKey.every((key, i) => key === recentKeys[i])) {
      panicAnchor.click();
      pressedKeys = [];
    }
  });

  applyLunarBackground();

  const backgroundEffect = store.get("particles") || "off";
  const effectLayer = document.getElementById("lunar-background-effect");
  if (effectLayer) effectLayer.remove();

  if (backgroundEffect !== "off") {
    const layer = document.createElement("div");
    layer.id = "lunar-background-effect";
    layer.className = `lunar-bg-effect lunar-bg-${backgroundEffect === "true" ? "stars" : backgroundEffect}`;
    document.body.insertBefore(layer, document.body.firstChild);

    if (backgroundEffect === "stars" || backgroundEffect === "true") {
      ["stars", "stars2", "stars3"].forEach(id => {
        if (!document.getElementById(id)) {
          const el = document.createElement("div");
          el.id = id;
          layer.appendChild(el);
        }
      });
    }

    if (backgroundEffect === "reactive") {
      let rafPending = false;
      let lastX = 50;
      let lastY = 50;
      const updateGlow = () => {
        rafPending = false;
        layer.style.setProperty("--lunar-mx", lastX + "%");
        layer.style.setProperty("--lunar-my", lastY + "%");
      };
      const trackPointer = event => {
        lastX = Math.max(0, Math.min(100, (event.clientX / window.innerWidth) * 100));
        lastY = Math.max(0, Math.min(100, (event.clientY / window.innerHeight) * 100));
        if (!rafPending) {
          rafPending = true;
          requestAnimationFrame(updateGlow);
        }
      };
      window.addEventListener("pointermove", trackPointer, { passive: true });
      layer.style.setProperty("--lunar-mx", "50%");
      layer.style.setProperty("--lunar-my", "50%");
    }
  }

  const interactiveSurfaceSelector = ".settings-card,.column,.support-card,.cash-card,.donate-action,.navbar-link";
  let surfaceRaf = false;
  let surfaceEvent = null;
  document.addEventListener("pointermove", event => {
    surfaceEvent = event;
    if (surfaceRaf) return;
    surfaceRaf = true;
    requestAnimationFrame(() => {
      surfaceRaf = false;
      const target = surfaceEvent && surfaceEvent.target;
      const surface = target && target.closest ? target.closest(interactiveSurfaceSelector) : null;
      if (!surface) return;
      const rect = surface.getBoundingClientRect();
      const x = ((surfaceEvent.clientX - rect.left) / rect.width) * 100;
      const y = ((surfaceEvent.clientY - rect.top) / rect.height) * 100;
      surface.style.setProperty("--lunar-card-x", Math.max(0, Math.min(100, x)) + "%");
      surface.style.setProperty("--lunar-card-y", Math.max(0, Math.min(100, y)) + "%");
    });
  }, { passive: true });

  const CURSOR_EFFECTS = [
    "rainbow-stars", "white-orbs", "rainbow-trail", "blue-orbs", "red-circle",
    "the-sims", "curly-cursor", "comet-cursor", "spark-cursor", "crosshair-cursor",
    "soft-glow-cursor", "pixel-cursor", "ring-cursor"
  ];
  const STATIC_CURSORS = ["normal-lunar","normal-graphite","normal-minimal","normal-outline","normal-cross"];
  const applyStaticCursor = () => {
    if (!document.body) return;
    document.body.classList.remove("lunar-static-cursor", "lunar-default-cursor");
    STATIC_CURSORS.forEach(name => document.body.classList.remove("lunar-" + name));
    const selected = store.get("pointer") || "triangular-pointer";
    if (STATIC_CURSORS.includes(selected)) {
      document.body.classList.add("lunar-static-cursor", "lunar-" + selected);
    }
  };
  // Temporarily disable Lunar's built-in default pointer so the browser's native cursor is used.
  if (!document.getElementById("lunar-disable-default-cursor-style")) {
    const nativeCursorStyle = document.createElement("style");
    nativeCursorStyle.id = "lunar-disable-default-cursor-style";
    nativeCursorStyle.textContent = "body.lunar-default-cursor,body.lunar-default-cursor *{cursor:auto!important}body.lunar-default-cursor input,body.lunar-default-cursor textarea,body.lunar-default-cursor [contenteditable=true]{cursor:text!important}body.lunar-default-cursor button,body.lunar-default-cursor a,body.lunar-default-cursor select,body.lunar-default-cursor [role=button]{cursor:pointer!important}";
    document.head.appendChild(nativeCursorStyle);
  }
  window.applyLunarCursorSelection = applyStaticCursor;
  applyStaticCursor();
  let activePointer = store.get("pointer") || "triangular-pointer";
  const allowedPointers = new Set([...CURSOR_EFFECTS, ...STATIC_CURSORS, "triangular-pointer", "default"]);
  if (!allowedPointers.has(activePointer)) {
    store.remove("pointer");
    activePointer = "default";
    applyStaticCursor();
  }
  if (activePointer === "triangular-pointer") {
    const triangularCursorScript = document.createElement("script");
    triangularCursorScript.src = "/assets/js/triangular-cursor.js?v=4";
    triangularCursorScript.onerror = () => document.documentElement.classList.remove("lunar-triangular-cursor-active");
    document.head.appendChild(triangularCursorScript);
  }

  const effectsLevel = store.get("interfaceEffects") || "full";
  const motionLevel = store.get("interfaceAnimations") || "on";

  if (CURSOR_EFFECTS.includes(activePointer) && effectsLevel !== "off" && motionLevel !== "off") {
    const cursorScript = document.createElement("script");
    cursorScript.src = "/assets/js/cursor.js?v=lunar13";
    cursorScript.onload = () => initCursorEffect();
    document.head.appendChild(cursorScript);
  }
});

(() => {
  const KEY = "lunar-context-navigation";
  const read = () => {
    try {
      const value = JSON.parse(sessionStorage.getItem(KEY) || "{}");
      return Array.isArray(value.entries) && Number.isInteger(value.index) ? value : {entries:[],index:-1};
    } catch { return {entries:[],index:-1}; }
  };
  const write = state => { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch {} };
  const current = () => location.href;
  const state = read();
  const here = current();
  if (!state.entries.length) { state.entries=[here]; state.index=0; write(state); }
  else if (state.entries[state.index] !== here) {
    const existing = state.entries.indexOf(here);
    if (existing >= 0) state.index=existing;
    else { state.entries=state.entries.slice(0,state.index+1); state.entries.push(here); state.index++; }
    write(state);
  }
  window.lunarContextNavigate = direction => {
    const next = read();
    const targetIndex = next.index + (direction === "forward" ? 1 : -1);
    if (targetIndex < 0 || targetIndex >= next.entries.length) {
      if (direction === "back" && history.length > 1) history.back();
      else if (direction === "forward") history.forward();
      return;
    }
    next.index=targetIndex;
    const target=next.entries[targetIndex];
    write(next);
    if (target && target !== current()) location.href=target;
  };
  document.addEventListener("click", event => {
    const link=event.target.closest?.("a[href]");
    if (!link || event.defaultPrevented || link.target==="_blank" || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    let url;
    try { url=new URL(link.href,location.href); } catch { return; }
    if (url.origin !== location.origin || url.protocol !== location.protocol) return;
    const state=read();
    const next=url.href;
    if (state.entries[state.index] === next) return;
    state.entries=state.entries.slice(0,state.index+1); state.entries.push(next); state.index++; write(state);
  }, true);
})();

(() => {
  const boot = () => {
    if (document.getElementById("lunar-context-menu")) return;
    const menu=document.createElement("div");
    menu.id="lunar-context-menu";
    menu.className="lunar-context-menu";
    menu.setAttribute("role","menu");
    menu.setAttribute("aria-label","Lunar page actions");
    menu.innerHTML=
      '<div class="lunar-context-head"><span class="lunar-context-mark">L</span><div><strong>Lunar</strong><small>Page actions</small></div></div>'+
      '<div class="lunar-context-actions">'+
        '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="back"><i class="fa-solid fa-arrow-left"></i><span>Back</span><kbd>Alt ←</kbd></button>'+
        '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="reload"><i class="fa-solid fa-rotate-right"></i><span>Reload</span><kbd>Ctrl R</kbd></button>'+
        '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="leave"><i class="fa-solid fa-xmark"></i><span>Leave Tab</span><kbd>Esc</kbd></button>'+
        '<button type="button" class="lunar-context-item" role="menuitem" data-context-action="devtools"><i class="fa-solid fa-code"></i><span>Dev Tools</span><kbd>F12</kbd></button>'+
        '<div class="lunar-context-separator"></div>'+
        '<button type="button" class="lunar-context-item lunar-context-bookmark" role="menuitem" data-context-action="bookmark"><i class="fa-solid fa-bookmark"></i><span>Bookmark</span><kbd>＋</kbd></button>'+
      '</div>';
    document.body.appendChild(menu);

    let context={x:0,y:0,frame:null,url:"",title:""};
    const isTabsPage=()=>location.pathname.replace(/\/+$/,"")==="/tabs";
    const cleanAddress=value=>String(value||"").replace(/[\u200B-\u200F\uFEFF]/g,"").trim();

    function pageInfo(frame) {
      const activeFrame=frame || document.querySelector("#frame-container iframe.active");
      if(activeFrame) {
        let url=activeFrame.dataset.tabUrl || "";
        const address=document.querySelector("#browser-bar #input, .browser-bar #input, #input");
        if(!url && address && address.value) url=cleanAddress(address.value);
        if(!url) { try { url=activeFrame.contentWindow.location.href; } catch { url=activeFrame.src || ""; } }
        let title="Current tab";
        try { title=activeFrame.contentDocument?.title || title; } catch {}
        return {frame:activeFrame,url,title};
      }
      return {frame:null,url:location.href,title:document.title || "Lunar Proxy"};
    }

    function closeMenu() {
      menu.classList.remove("is-open");
      menu.setAttribute("aria-hidden","true");
    }

    function openMenu(x,y,details) {
      context=details && typeof details==="object" ? {...pageInfo(details.frame),...details,x,y} : {...pageInfo(),x,y};
      menu.style.left="0px";
      menu.style.top="0px";
      menu.classList.add("is-open");
      menu.setAttribute("aria-hidden","false");
      const rect=menu.getBoundingClientRect();
      const left=Math.max(10,Math.min(x+10,window.innerWidth-rect.width-10));
      const top=Math.max(10,Math.min(y+10,window.innerHeight-rect.height-10));
      menu.style.left=left+"px";
      menu.style.top=top+"px";
    }

    window.lunarOpenContextMenu=openMenu;
    document.addEventListener("contextmenu",event=>{
      event.preventDefault();
      event.stopPropagation();
      openMenu(event.clientX,event.clientY,pageInfo());
    },true);

    // Proxied pages are rendered inside same-origin shell iframes. Hook their
    // documents too, while safely skipping any frame the browser keeps isolated.
    const hookFrame=frame=>{
      if(!frame || frame.dataset.lunarContextMenuHooked==="true") return;
      frame.dataset.lunarContextMenuHooked="true";
      const attach=()=>{
        try {
          const doc=frame.contentDocument;
          if(!doc || doc.__lunarContextMenuHooked) return;
          doc.__lunarContextMenuHooked=true;
          doc.addEventListener("contextmenu",event=>{
            event.preventDefault();
            event.stopPropagation();
            let url=frame.dataset.tabUrl || "";
            const address=document.querySelector(".browser-bar #input");
            if(!url && address) url=cleanAddress(address.value);
            if(!url) { try { url=frame.contentWindow.location.href; } catch { url=frame.src || ""; } }
            const rect=frame.getBoundingClientRect();
            window.lunarOpenContextMenu(rect.left+event.clientX,rect.top+event.clientY,{frame,url,title:doc.title || "Current tab"});
          },true);
        } catch {}
      };
      frame.addEventListener("load",attach);
      attach();
    };
    const hookExistingFrames=()=>document.querySelectorAll("#frame-container iframe").forEach(hookFrame);
    hookExistingFrames();
    const frameRoot=document.getElementById("frame-container");
    if(frameRoot) new MutationObserver(hookExistingFrames).observe(frameRoot,{childList:true,subtree:true});

    document.addEventListener("click",event=>{
      if(!menu.contains(event.target)) closeMenu();
    });
    document.addEventListener("keydown",event=>{
      if(event.key==="Escape") closeMenu();
    });

    menu.addEventListener("click",event=>{
      const button=event.target.closest("[data-context-action]");
      if(!button) return;
      const action=button.dataset.contextAction;
      const current=pageInfo(context.frame);
      if(action==="back") {
        if(isTabsPage() && typeof window.goBack==="function") window.goBack();
        else if(typeof window.lunarContextNavigate==="function") window.lunarContextNavigate("back");
        else history.back();
      } else if(action==="reload") {
        if(isTabsPage() && typeof window.reload==="function") window.reload();
        else if(context.frame) {
          try { context.frame.contentWindow.location.reload(); } catch { location.reload(); }
        } else location.reload();
      } else if(action==="leave") {
        if(isTabsPage()) {
          const active=document.querySelector("#tab-list li.active");
          const close=active?.querySelector(".close-tab");
          const total=document.querySelectorAll("#tab-list li").length;
          if(total>1 && close) close.click();
          else location.assign("/");
        } else if(history.length>1) history.back();
        else location.assign("/");
      } else if(action==="devtools") {
        if(typeof window.toggleDevTools==="function") {
          window.toggleDevTools();
        } else if(window.lunarDevTools && typeof window.lunarDevTools.open==="function") {
          window.lunarDevTools.open();
        } else {
          window.dispatchEvent(new CustomEvent("lunar:toast",{detail:"Browser DevTools are controlled by your browser. Press F12 or Ctrl + Shift + I to open them."}));
        }
      } else if(action==="bookmark") {
        const detail={url:current.url || context.url || location.href,title:current.title || context.title || document.title};
        if(window.lunarBookmarks && typeof window.lunarBookmarks.openAddModal==="function") {
          window.lunarBookmarks.openAddModal(detail);
        } else {
          setTimeout(()=>window.dispatchEvent(new CustomEvent("lunar:bookmark-page",{detail})),250);
        }
      }
      closeMenu();
    });
  };
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",boot,{once:true});
  else boot();
})();
;

(function initLunarCursorCompositor(){
  const effectPointers = new Set([
    "rainbow-stars","white-orbs","rainbow-trail","blue-orbs","red-circle",
    "the-sims","curly-cursor","comet-cursor","spark-cursor","crosshair-cursor",
    "soft-glow-cursor","pixel-cursor","ring-cursor"
  ]);
  const staticPointers = new Set(["normal-lunar","normal-graphite","normal-minimal","normal-outline","normal-cross"]);
  function sync(){
    if (!document.body || typeof store === "undefined") return;
    const pointer = store.get("pointer") || "triangular-pointer";
    document.documentElement.classList.toggle("lunar-pointer-active", effectPointers.has(pointer));
    document.body.classList.toggle("lunar-custom-cursor-active", effectPointers.has(pointer));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", sync, {once:true}); else sync();
  let last = null;
  setInterval(() => {
    if (typeof store === "undefined") return;
    const current = store.get("pointer") || "default";
    if (current !== last) { last = current; sync(); }
  }, 300);
})();

const lunarAuthGateStyle=document.createElement("style");lunarAuthGateStyle.textContent=`
.lunar-auth-locked{overflow:hidden!important}#lunar-auth-gate{position:fixed!important;inset:0;z-index:2147483647!important;display:grid;place-items:center;padding:22px;isolation:isolate}#lunar-auth-gate .lunar-auth-backdrop{position:absolute;inset:0;background:rgba(4,7,13,.56);backdrop-filter:blur(15px) saturate(120%);-webkit-backdrop-filter:blur(15px) saturate(120%)}#lunar-auth-gate .lunar-auth-panel{position:relative;width:min(430px,100%);padding:34px 30px 28px;text-align:center;border:1px solid rgba(255,255,255,.15);border-radius:28px;background:linear-gradient(145deg,rgba(25,29,42,.88),rgba(9,12,19,.8));box-shadow:0 30px 100px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.1);color:var(--text);animation:lunarAuthIn .45s cubic-bezier(.16,1,.3,1)}#lunar-auth-gate .lunar-auth-orb{width:62px;height:62px;margin:0 auto 13px;display:grid;place-items:center;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff,rgba(180,190,255,.72) 20%,rgba(110,115,255,.18) 58%,transparent 72%);box-shadow:0 0 45px rgba(130,130,255,.28);color:#fff;font-size:22px}#lunar-auth-gate .lunar-auth-kicker{font-size:9px;font-weight:900;letter-spacing:.18em;color:#aaa1ff}#lunar-auth-gate h2{margin:7px 0 8px;font-size:27px;letter-spacing:-.7px}#lunar-auth-gate p{margin:0 auto;color:var(--text-faint);font-size:12px;line-height:1.65;max-width:340px}#lunar-auth-gate .lunar-auth-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:22px 0 14px}#lunar-auth-gate .lunar-auth-actions a{display:flex;align-items:center;justify-content:center;min-height:46px;border-radius:13px;text-decoration:none;font-weight:800;font-size:12px;transition:transform .18s ease,box-shadow .18s ease,background .18s ease}.lunar-auth-primary{background:linear-gradient(135deg,#8f86ff,#655cff);color:#fff;box-shadow:0 12px 28px rgba(100,90,255,.28)}.lunar-auth-primary:hover{transform:translateY(-2px)}.lunar-auth-secondary{border:1px solid var(--border-strong);background:var(--surface);color:var(--text)}.lunar-auth-secondary:hover{transform:translateY(-2px);background:var(--surface-hover)}#lunar-auth-gate .lunar-auth-security{display:flex;align-items:flex-start;gap:10px;margin:0 0 13px;padding:11px 12px;text-align:left;border:1px solid rgba(145,130,255,.18);border-radius:13px;background:rgba(130,115,255,.055);color:var(--text-faint);font-size:10px;line-height:1.5}
#lunar-auth-gate .lunar-auth-security i{flex:0 0 auto;margin-top:2px;color:#aaa1ff;font-size:13px}
#lunar-auth-gate .lunar-auth-security strong{color:var(--text);font-size:10px}
#lunar-auth-gate small{display:block;color:var(--text-faint);font-size:9px;line-height:1.5}@keyframes lunarAuthIn{from{opacity:0;transform:translateY(16px) scale(.97)}to{opacity:1;transform:none}}@media(max-width:560px){#lunar-auth-gate{padding:14px}#lunar-auth-gate .lunar-auth-panel{padding:28px 20px 23px;border-radius:22px}#lunar-auth-gate .lunar-auth-actions{grid-template-columns:1fr}}`;
document.head.appendChild(lunarAuthGateStyle);

/* Load the shared motion layer after all theme styles so it remains consistent on every page. */
const lunarMotionLink = document.createElement("link");
lunarMotionLink.rel = "stylesheet";
lunarMotionLink.href = "/assets/css/lunar-motion.css?v=lunar1";
document.head.appendChild(lunarMotionLink);

/* Smooth same-origin page exits. External links, downloads, new tabs and form controls are untouched. */
document.addEventListener("click", event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const link = event.target.closest?.("a[href]");
  if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
  let url;
  try { url = new URL(link.href, location.href); } catch { return; }
  if (url.origin !== location.origin || url.protocol !== location.protocol) return;
  if (url.href === location.href || link.dataset.noPageTransition === "true") return;
  if (event.target.closest(".lunar-select-menu,.lunar-context-menu")) return;
  event.preventDefault();
  document.body.classList.add("lunar-page-leaving");
  window.setTimeout(() => { location.href = url.href; }, 170);
});


/* Global custom-cursor bootstrap: runs on both legacy and refreshed Lunar pages. */
(function loadLunarUserCursorEverywhere(){
  if (window.__lunarUserCursorLoaderStarted) return;
  window.__lunarUserCursorLoaderStarted = true;
  const existing = document.querySelector('script[data-lunar-user-cursor-loader]');
  if (existing) return;
  const script = document.createElement("script");
  script.src = "/assets/js/custom-cursors.js?v=24";
  script.dataset.lunarUserCursorLoader = "true";
  script.async = true;
  document.head.appendChild(script);
})();


/* Shared Lunar chrome, themes, and the single supported New UI. */
(() => {
  const load = () => {
    const addStyle = (id, href) => {
      if (document.getElementById(id)) return;
      const link=document.createElement("link");
      link.id=id;link.rel="stylesheet";link.href=href;document.head.appendChild(link);
    };
    const addScript = (selector, src, marker) => {
      if (document.querySelector(selector)) return;
      const script=document.createElement("script");
      script.src=src;script.dataset[marker]="true";script.async=true;document.head.appendChild(script);
    };
    addStyle("lunar-global-search-bookmarks-css","/assets/css/lunar-global-search-bookmarks.css?v=18");
    addStyle("lunar-context-menu-css","/assets/css/lunar-context-menu.css?v=1");
    addStyle("lunar-theme-studio-css","/assets/css/lunar-theme-studio.css?v=4");
    addScript('script[data-lunar-search-bookmarks]',"/assets/js/lunar-global-search-bookmarks.js?v=16","lunarSearchBookmarks");
    addScript('script[data-lunar-theme-studio]',"/assets/js/lunar-theme-studio.js?v=4","lunarThemeStudio");
    // Pages added later still receive the same single New UI sidebar.
    if(location.pathname.replace(/\/+$/,"")!=="/tabs") addScript('script[src*="/assets/js/lunar-redesign.js"]',"/assets/js/lunar-redesign.js?v=figma24","lunarRedesignLoader");
  };
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",load,{once:true});
  else load();
})();

/* Keep original GIF sources animated across avatars, stickers, profiles and chat. */
(() => {
  if (window.__lunarNativeGifPlaybackReady) return;
  window.__lunarNativeGifPlaybackReady = true;
  const isGif = value => {
    const url = String(value || "").trim();
    return /^data:image\/gif[;,]/i.test(url) ||
      /\.gif(?:[?#]|$)/i.test(url) ||
      /[?&](?:format|fm)=gif(?:&|$)/i.test(url);
  };
  const prepare = image => {
    if (!(image instanceof HTMLImageElement)) return;
    const candidates = [image.getAttribute("src"), image.currentSrc, image.getAttribute("srcset")];
    if (!candidates.some(isGif)) return;
    image.loading = "eager";
    image.decoding = "async";
    image.dataset.lunarNativeGif = "true";
  };
  const scan = root => {
    if (!root) return;
    if (root instanceof HTMLImageElement) prepare(root);
    root.querySelectorAll?.("img").forEach(prepare);
  };
  const start = () => {
    scan(document);
    const observer = new MutationObserver(records => {
      records.forEach(record => {
        if (record.type === "attributes") prepare(record.target);
        else record.addedNodes.forEach(node => scan(node));
      });
    });
    observer.observe(document.documentElement, {
      subtree: true, childList: true, attributes: true, attributeFilter: ["src", "srcset"]
    });
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, {once:true});
  else start();
})();


/* Load final page spacing after all CSS injected by the individual pages. */
(() => {
  const applyPageLayoutFixes = () => {
    const path = window.location.pathname.replace(/\/+$/, "") || "/";
    const isHomePage = path === "/" || path === "/index.html" || document.body?.classList.contains("lunar-home");
    const isWebProxyPage = path === "/tabs" || document.body?.id === "no";
    if (isHomePage || isWebProxyPage || document.querySelector('link[data-lunar-page-layout]')) return;

    const pageLayout = document.createElement("link");
    pageLayout.rel = "stylesheet";
    pageLayout.href = "/assets/css/lunar-page-layout-fixes.css?v=2";
    pageLayout.dataset.lunarPageLayout = "true";
    document.head.appendChild(pageLayout);
  };

  if (document.readyState === "complete") applyPageLayoutFixes();
  else window.addEventListener("load", applyPageLayoutFixes, { once: true });
})();

(() => {
  "use strict";

  const path = (window.location.pathname || "/").toLowerCase().replace(/\/+$/, "") || "/";
  if (
    path === "/tabs" || path === "/tabs.html" ||
    path.startsWith("/service/") || path.startsWith("/uv/") ||
    path.startsWith("/scramjet/") || path.startsWith("/bare/")
  ) return;
  if (window.__lunarSeasonalThemeBooted) return;
  window.__lunarSeasonalThemeBooted = true;

  const THEME_KEY = "lunarSeasonalTheme";
  const SNOW_KEY = "lunarChristmasSnow";
  const MOUSE_KEY = "lunarChristmasMouse";
  const STYLE_ID = "lunar-seasonal-theme-style";
  let activeTheme = "original";
  let snowEnabled = true;
  let mouseEnabled = true;
  let canvas = null;
  let context = null;
  let flakes = [];
  let frameId = 0;
  let lastFrame = 0;
  let pointer = null;
  let resizeHandler = null;
  let pointerHandler = null;

  const isOn = value => value !== "off" && value !== "false";
  const storeValue = key => window.store?.get(key);

  function ensureStyles() {
    const alreadyLoaded = Array.from(document.querySelectorAll('link[rel="stylesheet"]'))
      .some(link => String(link.href || "").includes("/assets/css/seasonal-theme.css"));
    if (alreadyLoaded || document.getElementById(STYLE_ID)) return;
    const link = document.createElement("link");
    link.id = STYLE_ID;
    link.rel = "stylesheet";
    link.href = "/assets/css/seasonal-theme.css?v=1";
    document.head.appendChild(link);
  }

  function addSeasonalNavigation() {
    const nav = document.querySelector(".nav-bar");
    if (!nav) return;

    const insertLink = () => {
      const rail = nav.querySelector(".lunar-sidebar-items");
      let link = nav.querySelector('[data-lunar-seasonal-link="true"]');

      if (!link) {
        link = document.createElement("a");
        link.href = "/seasonal-themes";
        link.dataset.lunarSeasonalLink = "true";
        link.dataset.dockId = "seasonal-themes";
        link.dataset.label = "Seasonal";
        link.title = "Seasonal themes";
        link.setAttribute("aria-label", "Seasonal themes");
        link.innerHTML = '<i class="fa-solid fa-tree" aria-hidden="true"></i><span>Seasonal</span>';
      }

      if (rail) {
        link.className = "lunar-side-link navbar-link lunar-seasonal-nav";
        if (link.parentElement !== rail) rail.appendChild(link);
        const current = path === "/seasonal-themes" || path === "/seasonal-themes.html";
        link.classList.toggle("is-active", current);
        if (current) link.setAttribute("aria-current", "page");
        else link.removeAttribute("aria-current");
      } else if (!link.isConnected) {
        link.className = "lunar-seasonal-fallback-link";
        nav.appendChild(link);
      }
    };

    insertLink();
    // The redesign creates its sidebar asynchronously. Observe the nav so
    // our owner-only link is moved into the final dock instead of being lost
    // when the classic navigation is replaced.
    if (!nav.querySelector(".lunar-sidebar-items")) {
      const observer = new MutationObserver(() => {
        insertLink();
        if (nav.querySelector(".lunar-sidebar-items")) observer.disconnect();
      });
      observer.observe(nav, { childList: true, subtree: true });
      window.setTimeout(() => observer.disconnect(), 8000);
    }
  }
  function removeDecorations() {
    document.getElementById("lunar-seasonal-garland")?.remove();
    document.getElementById("lunar-seasonal-countdown")?.remove();
    document.getElementById("lunar-seasonal-ambience")?.remove();
  }

  function addDecorations() {
    if (!document.getElementById("lunar-seasonal-garland")) {
      const garland = document.createElement("div");
      garland.id = "lunar-seasonal-garland";
      garland.setAttribute("aria-hidden", "true");
      for (let i = 0; i < 28; i += 1) {
        const bulb = document.createElement("span");
        bulb.className = "lunar-seasonal-bulb";
        bulb.style.left = ((i / 27) * 100).toFixed(2) + "%";
        bulb.style.setProperty("--bulb-delay", ((i % 7) * -0.23) + "s");
        bulb.dataset.color = ["red", "gold", "green", "ice"][i % 4];
        garland.appendChild(bulb);
      }
      document.body.appendChild(garland);
    }

    if (!document.getElementById("lunar-seasonal-ambience")) {
      const ambience = document.createElement("div");
      ambience.id = "lunar-seasonal-ambience";
      ambience.setAttribute("aria-hidden", "true");
      document.body.appendChild(ambience);
    }

    if (!document.getElementById("lunar-seasonal-countdown")) {
      const chip = document.createElement("div");
      chip.id = "lunar-seasonal-countdown";
      chip.setAttribute("aria-label", "Countdown to Christmas");
      chip.innerHTML = '<span class="lunar-seasonal-countdown-icon" aria-hidden="true">🎄</span><span class="lunar-seasonal-countdown-copy"><strong>Christmas</strong><small data-seasonal-countdown-label>Loading countdown…</small></span>';
      document.body.appendChild(chip);
    }
  }

  function christmasTarget(now) {
    const start = new Date(now.getFullYear(), 11, 25, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), 11, 26, 0, 0, 0, 0);
    if (now >= start && now < end) return { merry: true, date: start };
    return { merry: false, date: now < start ? start : new Date(now.getFullYear() + 1, 11, 25, 0, 0, 0, 0) };
  }

  function updateCountdown() {
    const now = new Date();
    const target = christmasTarget(now);
    const labelNodes = document.querySelectorAll("[data-seasonal-countdown-label]");
    const fullNodes = document.querySelectorAll("[data-seasonal-full-countdown]");
    if (target.merry) {
      labelNodes.forEach(node => { node.textContent = "Merry Christmas!"; });
      fullNodes.forEach(node => { node.textContent = "Merry Christmas! 🎄"; });
      return;
    }

    const remaining = Math.max(0, target.date.getTime() - now.getTime());
    const seconds = Math.floor(remaining / 1000);
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor((seconds % 86400) / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    const compact = days + "d " + String(hours).padStart(2, "0") + "h " + String(minutes).padStart(2, "0") + "m";
    const full = days + " days · " + hours + " hours · " + minutes + " minutes · " + secs + " seconds";
    labelNodes.forEach(node => { node.textContent = compact + " to go"; });
    fullNodes.forEach(node => { node.textContent = full; });
  }

  function resizeCanvas() {
    if (!canvas || !context) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    canvas.width = Math.round(window.innerWidth * ratio);
    canvas.height = Math.round(window.innerHeight * ratio);
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    context.setTransform(ratio, 0, 0, ratio, 0, 0);

    const count = Math.min(150, Math.max(55, Math.floor(window.innerWidth / 9)));
    flakes = Array.from({ length: count }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      radius: 0.7 + Math.random() * 2.2,
      speed: 0.35 + Math.random() * 1.15,
      drift: (Math.random() - 0.5) * 0.55,
      opacity: 0.24 + Math.random() * 0.58,
      vx: 0,
      vy: 0,
      phase: Math.random() * Math.PI * 2
    }));
  }

  function stopSnow() {
    if (frameId) cancelAnimationFrame(frameId);
    frameId = 0;
    if (resizeHandler) window.removeEventListener("resize", resizeHandler);
    if (pointerHandler) window.removeEventListener("pointermove", pointerHandler);
    resizeHandler = null;
    pointerHandler = null;
    canvas?.remove();
    canvas = null;
    context = null;
    flakes = [];
    pointer = null;
  }

  function startSnow() {
    if (canvas || !snowEnabled || activeTheme !== "christmas") return;
    canvas = document.createElement("canvas");
    canvas.id = "lunar-seasonal-snow";
    canvas.setAttribute("aria-hidden", "true");
    document.body.appendChild(canvas);
    context = canvas.getContext("2d", { alpha: true });
    if (!context) {
      canvas.remove();
      canvas = null;
      return;
    }

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ||
      storeValue("interfaceAnimations") === "reduced" ||
      storeValue("interfaceAnimations") === "off";
    resizeCanvas();
    resizeHandler = resizeCanvas;
    window.addEventListener("resize", resizeHandler, { passive: true });

    pointerHandler = event => {
      pointer = { x: event.clientX, y: event.clientY, time: performance.now() };
    };
    if (!reducedMotion) window.addEventListener("pointermove", pointerHandler, { passive: true });

    const draw = now => {
      if (!canvas || !context || activeTheme !== "christmas" || !snowEnabled) return;
      frameId = requestAnimationFrame(draw);
      if (now - lastFrame < (reducedMotion ? 80 : 34)) return;
      lastFrame = now;
      const width = window.innerWidth;
      const height = window.innerHeight;
      context.clearRect(0, 0, width, height);

      for (const flake of flakes) {
        if (!reducedMotion && mouseEnabled && pointer && now - pointer.time < 1100) {
          const dx = flake.x - pointer.x;
          const dy = flake.y - pointer.y;
          const distance = Math.sqrt(dx * dx + dy * dy);
          if (distance > 0.1 && distance < 118) {
            const force = (118 - distance) / 118;
            flake.vx += (dx / distance) * force * 0.18;
            flake.vy += (dy / distance) * force * 0.09;
          }
        }

        flake.vx *= 0.985;
        flake.vy *= 0.985;
        flake.phase += 0.012;
        flake.x += flake.drift + Math.sin(flake.phase) * 0.24 + flake.vx;
        flake.y += flake.speed + flake.vy;
        if (flake.y > height + 8) {
          flake.y = -8;
          flake.x = Math.random() * width;
        }
        if (flake.x < -12) flake.x = width + 8;
        if (flake.x > width + 12) flake.x = -8;

        context.beginPath();
        context.fillStyle = "rgba(239, 248, 255, " + flake.opacity + ")";
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
    };
    frameId = requestAnimationFrame(draw);
  }

  function applyTheme() {
    const enabled = activeTheme === "christmas";
    document.documentElement.classList.toggle("lunar-christmas-theme", enabled);
    document.body.classList.toggle("lunar-christmas-theme", enabled);

    if (!enabled) {
      stopSnow();
      removeDecorations();
      return;
    }

    ensureStyles();
    addDecorations();
    if (snowEnabled) startSnow();
    else stopSnow();
    updateCountdown();
  }

  function setStudioStatus(message) {
    const status = document.getElementById("seasonal-theme-status");
    if (status) status.textContent = message;
  }

  function renderStudio() {
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      const active = button.dataset.themeChoice === activeTheme;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", String(active));
    });

    document.querySelectorAll("[data-seasonal-toggle]").forEach(button => {
      const enabled = button.dataset.seasonalToggle === "snow" ? snowEnabled : mouseEnabled;
      button.setAttribute("aria-checked", String(enabled));
      button.classList.toggle("is-enabled", enabled);
      const state = button.querySelector("[data-toggle-state]");
      if (state) state.textContent = enabled ? "On" : "Off";
    });

    const current = document.getElementById("seasonal-current-theme");
    if (current) current.textContent = activeTheme === "christmas" ? "Christmas is active" : "Original theme is active";
  }

  async function saveSettings() {
    try {
      if (typeof window.store?.flushAccountSettings === "function") {
        const saved = await window.store.flushAccountSettings();
        return saved !== false;
      }
    } catch {}
    return false;
  }

  async function chooseTheme(theme) {
    if (theme !== "christmas" && theme !== "original") return;
    activeTheme = theme;
    window.store?.set(THEME_KEY, theme);
    applyTheme();
    renderStudio();
    const saved = await saveSettings();
    setStudioStatus(saved ? (theme === "christmas" ? "Christmas theme saved to your Lunar account." : "Original theme restored and saved.") : "Theme changed on this device. Account sync will retry when available.");
  }

  async function toggleSetting(type) {
    if (type === "snow") {
      snowEnabled = !snowEnabled;
      window.store?.set(SNOW_KEY, snowEnabled ? "on" : "off");
      if (activeTheme === "christmas") {
        if (snowEnabled) startSnow();
        else stopSnow();
      }
    } else if (type === "mouse") {
      mouseEnabled = !mouseEnabled;
      window.store?.set(MOUSE_KEY, mouseEnabled ? "on" : "off");
    }
    renderStudio();
    const saved = await saveSettings();
    setStudioStatus(saved ? "Your Christmas effects settings are saved." : "Settings changed on this device. Account sync will retry when available.");
  }

  function bindStudioControls() {
    document.querySelectorAll("[data-theme-choice]").forEach(button => {
      button.addEventListener("click", () => chooseTheme(button.dataset.themeChoice));
    });
    document.querySelectorAll("[data-seasonal-toggle]").forEach(button => {
      button.addEventListener("click", () => toggleSetting(button.dataset.seasonalToggle));
    });
  }

  async function initialize() {
    if (!window.store) return;
    let userData;
    try {
      const response = await fetch("/api/auth/me", { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) return;
      userData = await response.json();
    } catch {
      return;
    }

    if (String(userData?.user?.username || "").toLowerCase() !== "lunar") return;

    // Always hydrate the signed-in account's saved preferences before reading
    // the seasonal choice. The Original selection must survive page-load races
    // with the site's existing redesign bootstrap.
    if (typeof window.store.loadAccountSettings === "function") {
      try { await window.store.loadAccountSettings({ adoptLocalIfEmpty: true }); } catch {}
    }

    addSeasonalNavigation();
    activeTheme = storeValue(THEME_KEY) || "christmas";
    snowEnabled = isOn(storeValue(SNOW_KEY));
    mouseEnabled = isOn(storeValue(MOUSE_KEY));

    if (!storeValue(THEME_KEY)) window.store.set(THEME_KEY, "christmas");
    if (storeValue(SNOW_KEY) == null) window.store.set(SNOW_KEY, "on");
    if (storeValue(MOUSE_KEY) == null) window.store.set(MOUSE_KEY, "on");

    applyTheme();
    bindStudioControls();
    renderStudio();
    updateCountdown();
    window.setInterval(updateCountdown, 1000);
    if (!storeValue(THEME_KEY) || storeValue(SNOW_KEY) == null || storeValue(MOUSE_KEY) == null) {
      await saveSettings();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initialize, { once: true });
  } else {
    initialize();
  }
})();
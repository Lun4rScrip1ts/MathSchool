const launcherPath = window.location.pathname.replace(/\/+$/, "");
const isGamesPage = launcherPath === "/games" || launcherPath === "/games.html";
const isAppsPage = launcherPath === "/apps" || launcherPath === "/apps.html";

function getStorageKey(baseKey) {
  if (isGamesPage) return `G${baseKey}`;
  if (isAppsPage) return `A${baseKey}`;
  return baseKey;
}

// Kept out of the settings blob: these grow with whatever the user adds and are only read on
// the page that owns them.
function getFromStorage(baseKey) {
  return store.getRaw(getStorageKey(baseKey));
}

function setInStorage(baseKey, value) {
  store.setRaw(getStorageKey(baseKey), value);
}

function createSpanElements(text) {
  return text.split("").map(char => {
    const span = document.createElement("span");
    span.textContent = char;
    return span;
  });
}

function saveUrlToSession(url) {
  sessionStorage.setItem("GoUrl", url);
}

function handleAppClick(app) {
  if (app.say) {
    alert(app.say);
  }

  let selectedUrl = app.link || (Array.isArray(app.links) ? app.links[0]?.url : "");
  if (app.links && app.links.length > 1) {
    selectedUrl = promptUserForLink(app.links);
    if (!selectedUrl) return false;
  }

  const proxy = app.proxy;
  if (selectedUrl) {
    window.lunarHistory?.record(selectedUrl, isGamesPage ? "game" : "app", app.name || "", { direct: Boolean(app.direct) });
  }

  // Some Unity/WebGL games cannot be transported through UV/Scramjet. Open these
  // explicitly so their Unity loader can talk directly to the game's host.
  if (app.direct) {
    const directWindow = window.open(selectedUrl, "_blank", "noopener,noreferrer");
    if (!directWindow) {
      window.location.href = selectedUrl;
    }
    return false;
  }

  // isInTabMode is declared in main.js
  if (app.local) {
    saveUrlToSession(selectedUrl);
    window.location.href = isInTabMode ? selectedUrl : "tabs";
  } else if (app.local2) {
    saveUrlToSession(selectedUrl);
    window.location.href = selectedUrl;
  } else if (app.blank) {
    blank(selectedUrl, proxy);
  } else if (app.now) {
    blank(selectedUrl, proxy);
    if (isInTabMode) window.location.href = selectedUrl;
  } else if (app.custom) {
    createCustomApp();
  } else {
    go(selectedUrl, proxy);
    if (isInTabMode) blank(selectedUrl, proxy);
  }

  return false;
}

function promptUserForLink(links) {
  const options = links.map((link, index) => `${index + 1}: ${link.name}`).join("\n");

  const choice = prompt(`Select a link by entering the corresponding number:\n${options}`);
  const selectedIndex = parseInt(choice, 10) - 1;

  if (Number.isNaN(selectedIndex) || selectedIndex < 0 || selectedIndex >= links.length) {
    alert("Invalid selection. Please try again.");
    return null;
  }

  return links[selectedIndex].url;
}

function saveCustomApp(customApp) {
  let apps = getFromStorage("custom");

  if (!apps) {
    apps = {};
  } else {
    apps = JSON.parse(apps);
  }

  const key = `custom${Object.keys(apps).length + 1}`;
  apps[key] = customApp;

  setInStorage("custom", JSON.stringify(apps));
}

function promptRequired(message) {
  while (true) {
    const value = prompt(message);
    if (value === null) return null;
    if (value.trim() !== "") return value.trim();
    alert("This field is required. Please enter a value.");
  }
}

function createCustomApp() {
  const title = promptRequired("Enter title for the app:");
  if (!title) return;

  const link = promptRequired("Enter link for the app:");
  if (!link) return;
  const customApp = {
    name: `[Custom] ${title}`,
    link: link,
    image: "/assets/media/icons/custom.webp",
    custom: false,
  };

  saveCustomApp(customApp);

  const card = renderAppCard(customApp, 0, true);
  const pinnedContainer = document.querySelector(".pinned");
  pinnedContainer.appendChild(card);
}

function getAppStorageId(app, appIndex) {
  if (app?.link) return `url:${app.link}`;
  return `name:${String(app?.name || "app").toLowerCase()}`;
}

function getPinnedApps() {
  const raw = store.get(getStorageKey("pinned")) || "";
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return raw.split(",").map(Number).filter(Number.isFinite);
  }
}

function savePinnedApps(pins) {
  store.set(getStorageKey("pinned"), JSON.stringify([...new Set(pins)]));
}

function migrateLegacyPins(appsList) {
  const raw = store.get(getStorageKey("pinned")) || getFromStorage("pinned") || "";
  if (!raw || raw.trim().startsWith("[")) return;
  const oldIndexes = raw.split(",").map(Number).filter(Number.isFinite);
  const migrated = oldIndexes
    .filter(index => index >= 2)
    .map(index => appsList[index - 1])
    .filter(Boolean)
    .map((app, index) => getAppStorageId(app, index));
  savePinnedApps(migrated);
}

function togglePin(app, appIndex) {
  const pins = getPinnedApps();
  const appId = getAppStorageId(app, appIndex);
  const pinIndex = pins.indexOf(appId);
  const isCurrentlyPinned = pinIndex !== -1;

  if (isCurrentlyPinned) {
    pins.splice(pinIndex, 1);
  } else {
    pins.push(appId);
  }

  savePinnedApps(pins);

  const card = document.querySelector(`.column[data-app-id="${CSS.escape(appId)}"]`);
  if (card) {
    const pinButton = card.querySelector("button");
    if (pinButton) {
      pinButton.classList.toggle("is-pinned", !isCurrentlyPinned);
      pinButton.setAttribute("aria-pressed", String(!isCurrentlyPinned));
      pinButton.title = isCurrentlyPinned ? "Pin" : "Unpin";
      pinButton.setAttribute("aria-label", `${isCurrentlyPinned ? "Pin" : "Unpin"} ${String(app.name || "item")}`);
    }
    const pinnedContainer = document.querySelector(".pinned");
    const nonPinnedContainer = document.querySelector(".apps");
    if (isCurrentlyPinned) {
      const unpinnedCards = Array.from(nonPinnedContainer.getElementsByClassName("column"));
      const cardName = card.getElementsByTagName("p")[0].textContent.toLowerCase();
      const insertBefore = unpinnedCards.find(c => c.getElementsByTagName("p")[0].textContent.toLowerCase() > cardName);
      nonPinnedContainer.insertBefore(card, insertBefore ?? null);
    } else {
      pinnedContainer.appendChild(card);
    }
  }
}

function isAppPinned(app, appIndex, pinnedList) {
  return pinnedList.includes(getAppStorageId(app, appIndex));
}

function createPinButton(app, appIndex) {
  const pinIcon = document.createElement("i");
  pinIcon.classList.add("fa", "fa-map-pin");
  pinIcon.ariaHidden = true;

  const button = document.createElement("button");
  button.appendChild(pinIcon);
  const initiallyPinned = getPinnedApps().includes(getAppStorageId(app, appIndex));
  button.style.cssText = `
    position:absolute;
    top:8px;
    right:8px;
    width:34px;
    height:34px;
    padding:0;
    margin:0;
    display:grid;
    place-items:center;
    cursor:pointer;
    background:rgba(8,10,15,.72);
    border:1px solid rgba(255,255,255,.10);
    border-radius:10px;
    color:white;
    z-index:4;
  `;
  button.classList.toggle("is-pinned", initiallyPinned);
  button.setAttribute("aria-pressed", String(initiallyPinned));
  button.title = initiallyPinned ? "Unpin" : "Pin";
  button.setAttribute("aria-label", `${initiallyPinned ? "Unpin" : "Pin"} ${String(app.name || "item")}`);
  button.onclick = event => {
    event.preventDefault();
    event.stopPropagation();
    togglePin(app, appIndex);
  };

  return button;
}

function createGameThumbnail(app) {
  const category = app.hubCategory || (app.categories || []).find(value => value !== "all" && value !== "open-source") || "arcade";
  const palettes = {
    puzzle: ["#7c3aed", "#312e81", "🧩"],
    arcade: ["#ec4899", "#831843", "🕹️"],
    shooter: ["#ef4444", "#7f1d1d", "🎯"],
    racing: ["#f59e0b", "#78350f", "🏎️"],
    sports: ["#10b981", "#064e3b", "⚽"],
    platformer: ["#06b6d4", "#164e63", "🏃"],
    casual: ["#f472b6", "#831843", "🎈"],
    board: ["#64748b", "#1e293b", "♟️"],
    "word-quiz": ["#3b82f6", "#1e3a8a", "📝"],
    "3d": ["#8b5cf6", "#4c1d95", "🌐"],
    "open-source": ["#5865f2", "#20264f", "🎮"]
  };
  const palette = palettes[category] || palettes["open-source"];
  const title = String(app.name || "Game").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&apos;"
  })[character]);
  const shortTitle = title.length > 22 ? title.slice(0, 20) + "…" : title;
  const description = String(app.hubDescription || "Open-source browser game").replace(/[&<>"']/g, character => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&apos;"
  })[character]).slice(0, 54);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="290" height="290" viewBox="0 0 290 290">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${palette[0]}"/><stop offset="1" stop-color="${palette[1]}"/></linearGradient>
      <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#fff" stroke-opacity=".08"/></pattern>
    </defs>
    <rect width="290" height="290" rx="24" fill="url(#bg)"/>
    <rect width="290" height="290" rx="24" fill="url(#grid)"/>
    <circle cx="230" cy="55" r="66" fill="#fff" fill-opacity=".08"/>
    <circle cx="44" cy="252" r="78" fill="#fff" fill-opacity=".06"/>
    <rect x="22" y="22" width="246" height="246" rx="18" fill="#080b18" fill-opacity=".18" stroke="#fff" stroke-opacity=".18"/>
    <text x="145" y="115" text-anchor="middle" font-size="66" font-family="Segoe UI Emoji, Apple Color Emoji, sans-serif">${palette[2]}</text>
    <text x="145" y="169" text-anchor="middle" font-size="${shortTitle.length > 15 ? 18 : 23}" font-weight="700" fill="#fff" font-family="Arial, sans-serif">${shortTitle}</text>
    <text x="145" y="197" text-anchor="middle" font-size="11" fill="#fff" fill-opacity=".8" font-family="Arial, sans-serif">${description}</text>
    <rect x="82" y="225" width="126" height="24" rx="12" fill="#fff" fill-opacity=".16"/>
    <text x="145" y="241" text-anchor="middle" font-size="10" letter-spacing="1.4" fill="#fff" font-family="Arial, sans-serif">OPEN SOURCE</text>
  </svg>`;
  return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
}

let launcherCardSequence = 0;

function renderAppCard(app, appIndex, isCustom = false) {
  const columnDiv = document.createElement("div");
  columnDiv.classList.add("column");

  const categories = isCustom ? "all" : (app.categories || []).join(" ");
  columnDiv.setAttribute("data-category", categories);
  const appId = getAppStorageId(app, appIndex);
  columnDiv.setAttribute("data-app-index", appIndex);
  columnDiv.setAttribute("data-app-id", appId);
  if (app.catalogItemId) columnDiv.dataset.catalogItemId = String(app.catalogItemId);
  if (app.catalogSourceLink || app.link) columnDiv.dataset.catalogSourceLink = String(app.catalogSourceLink || app.link);
  columnDiv.dataset.personalCustom = isCustom ? "true" : "false";
  columnDiv.dataset.searchOrder = String(launcherCardSequence++);
  columnDiv._catalogueEntry = app;

  const navigationTarget = app.link || (Array.isArray(app.links) ? app.links[0]?.url : "");
  const hasNavigationTarget = typeof navigationTarget === "string" && /^https?:\/\//i.test(navigationTarget);
  const link = document.createElement(hasNavigationTarget ? "a" : "button");
  link.classList.add("launcher-card-link");
  if (hasNavigationTarget) {
    link.href = navigationTarget;
  } else {
    link.type = "button";
  }
  link.setAttribute("aria-label", `Open ${String(app.name || "item")}`);
  link.onclick = event => {
    event.preventDefault();
    handleAppClick(app);
  };

  const image = document.createElement("img");
  image.width = 145;
  image.height = 145;
  image.loading = "lazy";

  if (app.image) {
    image.src = app.image;
  } else {
    image.src = createGameThumbnail(app);
  }

  const paragraph = document.createElement("p");
  for (const span of createSpanElements(app.name)) {
    paragraph.appendChild(span);
  }

  if (app.error) {
    paragraph.classList.add("launcher-status-error");
    paragraph.style.setProperty("color", "red", "important");
    app.say = app.say || "This app is currently not working.";
  } else if (app.load) {
    paragraph.classList.add("launcher-status-warning");
    paragraph.style.setProperty("color", "yellow", "important");
    app.say = app.say || "This app may experience excessive loading times.";
  } else if (app.partial) {
    paragraph.classList.add("launcher-status-warning");
    paragraph.style.setProperty("color", "yellow", "important");
    app.say = app.say || "This app is currently experiencing some issues, it may not work for you.";
  }

  link.appendChild(image);
  link.appendChild(paragraph);
  columnDiv.appendChild(link);

  if (!isCustom && appIndex !== 0) {
    columnDiv.appendChild(createPinButton(app, appIndex));
  }

  if (typeof app.link === "string" && /^https?:\/\//i.test(app.link) && !app.catalogUploadAction) {
    const reportButton = document.createElement("button");
    reportButton.type = "button";
    reportButton.className = "catalog-report-button";
    reportButton.innerHTML = '<i class="fa-regular fa-flag"></i><span>Report</span>';
    reportButton.setAttribute("aria-label", "Report " + String(app.name || "this game or app"));
    reportButton.title = "Report a blocked or unavailable game/app";
    reportButton.addEventListener("click", event => {
      event.preventDefault();
      event.stopPropagation();
      if (typeof window.openLunarGameReport === "function") window.openLunarGameReport(app);
    });
    columnDiv.appendChild(reportButton);
  }

  return columnDiv;
}

function getJsonPath() {
  if (isGamesPage) return "/assets/json/games.min.json?v=lunar10";
  if (isAppsPage) return "/assets/json/apps.min.json?v=lunar9";
  return "/assets/json/apps.min.json";
}

function applyAppFlags(app) {
  if (app.categories?.includes("local")) {
    app.local = true;
  }

  if (app.link && (app.link.includes("now.gg") || app.link.includes("nowgg.me"))) {
    if (app.partial === null || app.partial === undefined) {
      app.partial = true;
      app.say = "Now.gg is currently not working for some users.";
    }
  }

  if (app.link?.includes("nowgg.nl")) {
    if (app.error === null || app.error === undefined) {
      app.error = true;
      app.say = "NowGG.nl is currently down.";
    }
  }
}

// Replaced at build time with the per-build key. [0] is identity, so dev serves the plain
// dataset and the production payload arrives as an encoded string instead of an array.
const CATALOGUE_KEY = [0];

function decodeCatalogue(payload) {
  const binary = atob(payload.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index) ^ CATALOGUE_KEY[index % CATALOGUE_KEY.length];
  return JSON.parse(new TextDecoder().decode(bytes));
}

function loadAppsFromJson() {
  const jsonPath = getJsonPath();

  fetch(jsonPath)
    .then(response => {
      if (!response.ok) throw new Error("Could not load the catalogue.");
      return response.json();
    })
    .then(data => (typeof data === "string" ? decodeCatalogue(data) : data))
    .then(async appsList => {
      try {
        const type = isGamesPage ? "games" : "apps";
        const response = await fetch("/api/catalog/" + type, { credentials: "same-origin", cache: "no-store" });
        if (response.ok) {
          const shared = await response.json();
          const edits = Array.isArray(shared.edits) ? shared.edits : [];
          appsList = (Array.isArray(appsList) ? appsList : []).map(item => {
            if (!item?.link) return item;
            const sourceLink = String(item.catalogSourceLink || item.link);
            const edit = edits.find(entry => entry.sourceLink === sourceLink);
            if (!edit) return { ...item, catalogSourceLink: sourceLink };
            return {
              ...item,
              name: edit.name || item.name,
              link: edit.link || item.link,
              image: edit.image || item.image,
              catalogSourceLink: sourceLink
            };
          });
          const existingLinks = new Set(appsList.map(item => String(item.link || "")));
          const additions = (Array.isArray(shared.items) ? shared.items : [])
            .filter(item => item && item.name && item.link && item.image && !existingLinks.has(String(item.link)));
          appsList = [...appsList, ...additions];
        }
      } catch (error) {
        console.warn("Could not load the shared Lunar catalogue:", error);
      }
      const nonPinnedContainer = document.querySelector(".apps");
      const pinnedContainer = document.querySelector(".pinned");
      const pinnedList = getPinnedApps();

      const appsContainer = document.getElementById("apps-container");
      if (appsContainer) {
        appsContainer.appendChild(pinnedContainer);
        appsContainer.appendChild(nonPinnedContainer);
      }

      const customCards = appsList.filter(app => app.custom === "true" || app.custom === true);
      const catalogCards = appsList.filter(app => !(app.custom === "true" || app.custom === true));

      catalogCards.sort((a, b) => a.name.localeCompare(b.name));
      appsList = [...customCards, ...catalogCards];

      migrateLegacyPins(appsList);
      const migratedPinnedList = getPinnedApps();

      let appIndex = 0;

      appsList.forEach(app => {
        applyAppFlags(app);

        const card = renderAppCard(app, appIndex);

        if (appIndex === 0 && (app.custom === "true" || app.custom === true)) {
          pinnedContainer.appendChild(card);
        } else if (migratedPinnedList != null && isAppPinned(app, appIndex, migratedPinnedList)) {
          pinnedContainer.appendChild(card);
        } else {
          nonPinnedContainer.appendChild(card);
        }

        appIndex++;
      });

      loadCustomAppsInline();
      const historySearch = new URLSearchParams(location.search).get("historySearch");
      if (historySearch) {
        const searchInput = document.getElementById("search");
        if (searchInput) {
          searchInput.value = historySearch;
          filterBySearchTerm();
        }
      }
    })
    .catch(error => {
      console.error("Error fetching app data:", error);
    });
}

function loadCustomAppsInline() {
  const storedApps = getFromStorage("custom");

  if (storedApps) {
    const apps = JSON.parse(storedApps);

    const pinnedContainer = document.querySelector(".pinned");
    Object.values(apps).forEach(app => {
      const card = renderAppCard(app, 0, true);
      pinnedContainer.appendChild(card);
    });
  }
}

function normalizeLauncherSearch(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function launcherEditDistance(left, right, limit) {
  if (Math.abs(left.length - right.length) > limit) return limit + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, i) => i);
  for (let i = 1; i <= left.length; i++) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= right.length; j++) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      const value = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + cost
      );
      current[j] = value;
      rowMin = Math.min(rowMin, value);
    }
    if (rowMin > limit) return limit + 1;
    previous = current;
  }
  return previous[right.length];
}

function launcherTextScore(query, rawText) {
  const text = normalizeLauncherSearch(rawText);
  if (!text) return Infinity;
  if (text === query) return 0;
  if (text.startsWith(query)) return 0.5;
  const words = text.split(/\s+/).filter(Boolean);
  if (words.some(word => word.startsWith(query))) return 1;
  if (text.includes(query)) return 2;
  const typoLimit = query.length >= 6 ? 1 : 0;
  let typo = Infinity;
  for (const word of words) {
    if (Math.abs(word.length - query.length) > typoLimit) continue;
    typo = Math.min(typo, launcherEditDistance(query, word, typoLimit));
  }
  const typoScore = Number.isFinite(typo) && typo <= typoLimit ? 5 + typo : Infinity;
  return typoScore;
}

function launcherCardScore(card, queryWords) {
  const app = card._catalogueEntry || {};
  const name = card.querySelector("p")?.textContent || app.name || "";
  const metadata = [
    app.hubDescription, app.hubCategory, app.hubTech, app.hubSlug,
    app.sourceRepo, app.link,
    ...(Array.isArray(app.categories) ? app.categories : [])
  ].filter(Boolean).join(" ");
  let total = 0;
  for (const word of queryWords) {
    const nameScore = launcherTextScore(word, name);
    const metadataScore = launcherTextScore(word, metadata);
    const best = Math.min(nameScore, Number.isFinite(metadataScore) ? metadataScore + 3 : Infinity);
    if (!Number.isFinite(best)) return Infinity;
    total += best;
  }
  return total;
}

function applyFilters() {
  const rawSearch = document.getElementById("search")?.value ?? "";
  const query = normalizeLauncherSearch(rawSearch);
  const queryWords = query.split(/\s+/).filter(Boolean);
  const cards = Array.from(document.querySelectorAll("#apps-container .column"));

  cards.forEach((card, index) => {
    if (card.dataset.searchOrder == null) card.dataset.searchOrder = String(index);
    const score = queryWords.length ? launcherCardScore(card, queryWords) : 0;
    card.dataset.searchScore = Number.isFinite(score) ? String(score) : "";
    card.style.display = Number.isFinite(score) ? "block" : "none";
  });

  [document.querySelector("#apps-container .pinned"), document.querySelector("#apps-container .apps")]
    .filter(Boolean)
    .forEach(container => {
      const orderedCards = Array.from(container.querySelectorAll(":scope > .column"));
      orderedCards.sort((a, b) => {
        if (!queryWords.length) {
          return Number(a.dataset.searchOrder || 0) - Number(b.dataset.searchOrder || 0);
        }
        const scoreA = a.dataset.searchScore === "" ? Infinity : Number(a.dataset.searchScore);
        const scoreB = b.dataset.searchScore === "" ? Infinity : Number(b.dataset.searchScore);
        return scoreA - scoreB || Number(a.dataset.searchOrder || 0) - Number(b.dataset.searchOrder || 0);
      });
      orderedCards.forEach(card => container.appendChild(card));
    });
}

function filterBySearchTerm() {
  applyFilters();
}

window.bar = filterBySearchTerm;

document.addEventListener("DOMContentLoaded", () => {
  const searchInput = document.getElementById("search");
  if (searchInput) {
    searchInput.addEventListener("input", filterBySearchTerm);
    searchInput.addEventListener("search", filterBySearchTerm);
    searchInput.addEventListener("keydown", event => {
      if (event.key !== "Enter" || !searchInput.value.trim()) return;
      window.lunarHistory?.recordCatalogSearch(searchInput.value.trim(), isGamesPage ? "game" : "app");
    });
  }
});

document.addEventListener("DOMContentLoaded", async () => {
  try { await store.loadAccountSettings?.(); } catch {}
  const accountKey = getStorageKey("pinned");
  if (!store.get(accountKey)) {
    const legacy = getFromStorage("pinned");
    if (legacy) { try { store.set(accountKey, JSON.stringify(JSON.parse(legacy))); store.removeRaw("pinned"); } catch {} }
  }
  loadAppsFromJson();
});


/* Website-only shared catalogue Upload tile for Lunar Owner / Co owners. */
(() => {
  if (window.__lunarCatalogUploadReady) return;
  window.__lunarCatalogUploadReady = true;
  const gamesPage = location.pathname.replace(/\/+$/, "") === "/games";
  const type = gamesPage ? "games" : "apps";
  const itemName = gamesPage ? "game" : "app";

  const style = document.createElement("style");
  style.textContent = [
    ".catalog-admin-modal[hidden]{display:none!important}",
    ".catalog-admin-modal{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;min-height:100vh!important;margin:0!important;padding:18px!important;box-sizing:border-box!important;z-index:2147483000!important;display:grid!important;place-items:center!important;align-content:center!important;background:rgba(3,5,12,.76)!important;backdrop-filter:blur(10px)!important}",
    ".catalog-admin-dialog{position:relative!important;grid-area:1/1!important;margin:auto!important;align-self:center!important;justify-self:center!important;transform:none!important}",
    ".catalog-admin-dialog{width:min(480px,100%);max-height:90vh;overflow:auto;padding:22px;border:1px solid rgba(160,150,255,.24);border-radius:20px;background:#151827;color:#e8eaf4;box-shadow:0 25px 90px rgba(0,0,0,.5);box-sizing:border-box}",
    ".catalog-admin-dialog header{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:18px}",
    ".catalog-admin-dialog header span{font-size:9px;font-weight:800;letter-spacing:.16em;color:#aaa1ff}",
    ".catalog-admin-dialog h2{margin:5px 0 0;font-size:21px}",
    ".catalog-admin-dialog button{cursor:pointer}",
    ".catalog-admin-form{display:grid;gap:13px}",
    ".catalog-admin-form label{display:grid;gap:6px;color:#c9cddd;font-size:12px;font-weight:700}",
    ".catalog-admin-form input{width:100%;box-sizing:border-box;padding:11px 12px;border:1px solid rgba(255,255,255,.14);border-radius:10px;background:rgba(0,0,0,.2);color:inherit;font:inherit;font-size:13px}",
    ".catalog-admin-preview{display:grid;min-height:120px;place-items:center;overflow:hidden;border:1px dashed rgba(255,255,255,.18);border-radius:12px;background:rgba(0,0,0,.15);color:#8d93a7;font-size:11px}",
    ".catalog-admin-preview img{max-width:100%;max-height:180px;object-fit:contain}",
    ".catalog-admin-status{min-height:16px;margin:0;color:#aaa1ff;font-size:12px}",
    ".catalog-admin-status.error{color:#f87171}",
    ".catalog-admin-form footer{display:flex;justify-content:flex-end;gap:9px}",
    ".catalog-admin-form footer button{padding:9px 13px;border:1px solid rgba(255,255,255,.15);border-radius:9px;background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:12px}",
    ".catalog-admin-form footer .publish{border-color:rgba(151,139,255,.35);background:rgba(123,110,255,.22)}",
    ".catalog-admin-form button:disabled{opacity:.55;cursor:wait}",
    ".column[data-catalog-item-id]{position:relative}",
    ".catalog-admin-remove{position:absolute;top:7px;right:7px;z-index:5;padding:5px 8px;border:1px solid rgba(255,255,255,.2);border-radius:8px;background:rgba(20,22,34,.92);color:#fca5a5;font-size:10px;font-weight:700;cursor:pointer}",
    ".catalog-admin-remove:hover{background:rgba(127,29,29,.9);color:#fff}",
    ".catalog-admin-edit{position:absolute;top:7px;left:7px;z-index:6;padding:5px 8px;border:1px solid rgba(255,255,255,.2);border-radius:8px;background:rgba(20,22,34,.92);color:#c4b5fd;font-size:10px;font-weight:700;cursor:pointer}",
    ".catalog-admin-edit:hover{background:rgba(76,55,150,.95);color:#fff}",
    ".catalog-report-button{position:absolute;right:8px;bottom:8px;z-index:8;display:inline-flex;align-items:center;gap:5px;padding:5px 8px;border:1px solid rgba(255,255,255,.18);border-radius:8px;background:rgba(12,15,29,.88);color:rgba(226,222,255,.9);font-size:10px;font-weight:700;line-height:1;cursor:pointer;backdrop-filter:blur(6px)}",
    ".catalog-report-button:hover{border-color:rgba(165,150,255,.6);background:rgba(75,61,145,.94);color:#fff}",
    ".catalog-report-modal[hidden]{display:none!important}",
    ".catalog-report-modal{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;z-index:2147483001!important;display:grid!important;place-items:center!important;align-content:center!important;box-sizing:border-box!important;padding:18px!important;margin:0!important;background:rgba(3,5,12,.78)!important;backdrop-filter:blur(11px)!important}",
    ".catalog-report-dialog{position:relative!important;width:min(470px,100%)!important;max-height:90vh!important;overflow:auto!important;margin:auto!important;padding:24px!important;border:1px solid rgba(160,150,255,.25)!important;border-radius:20px!important;background:#151827!important;color:#e8eaf4!important;box-shadow:0 25px 90px rgba(0,0,0,.52)!important;box-sizing:border-box!important}",
    ".catalog-report-dialog header{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;margin-bottom:18px}",
    ".catalog-report-dialog header span{font-size:9px;font-weight:800;letter-spacing:.16em;color:#aaa1ff}",
    ".catalog-report-dialog h2{margin:5px 0 0;font-size:21px}",
    ".catalog-report-dialog button{cursor:pointer}",
    ".catalog-report-context{display:grid;gap:6px;margin-bottom:16px;padding:12px;border:1px solid rgba(255,255,255,.1);border-radius:12px;background:rgba(255,255,255,.035)}",
    ".catalog-report-context small{color:#9298ad;font-size:10px}",
    ".catalog-report-context strong{font-size:13px;overflow-wrap:anywhere}",
    ".catalog-report-context a{color:#b5aaff;font-size:11px;overflow-wrap:anywhere}",
    ".catalog-report-dialog label{display:grid;gap:7px;color:#c9cddd;font-size:12px;font-weight:700}",
    ".catalog-report-dialog textarea{width:100%;min-height:105px;box-sizing:border-box;padding:11px 12px;border:1px solid rgba(255,255,255,.14);border-radius:10px;background:rgba(0,0,0,.2);color:inherit;font:inherit;font-size:13px;resize:vertical}",
    ".catalog-report-dialog textarea:focus{outline:none;border-color:#9b8aff;box-shadow:0 0 0 3px rgba(139,128,255,.12)}",
    ".catalog-report-dialog footer{display:flex;justify-content:flex-end;gap:9px;margin-top:14px}",
    ".catalog-report-dialog footer button{padding:9px 13px;border:1px solid rgba(255,255,255,.15);border-radius:9px;background:rgba(255,255,255,.06);color:inherit;font:inherit;font-size:12px}",
    ".catalog-report-dialog footer .send-report{border-color:rgba(151,139,255,.35);background:rgba(123,110,255,.22)}",
    ".catalog-report-dialog button:disabled{opacity:.55;cursor:wait}",
    ".catalog-report-status{min-height:16px;margin:9px 0 0;color:#aaa1ff;font-size:12px}",
    ".catalog-report-status.error{color:#f87171}",
    "@media(max-width:600px){.catalog-admin-dialog{padding:18px}}"
  ].join("");
  document.head.appendChild(style);

  async function api(url, options = {}) {
    const response = await fetch(url, {
      credentials: "same-origin", cache: "no-store", ...options,
      headers: { ...(options.headers || {}), ...(options.body ? { "Content-Type": "application/json" } : {}) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Request failed.");
    return data;
  }

  function imageToDataUrl(file) {
    return new Promise((resolve, reject) => {
      if (!file || !/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
        reject(new Error("Choose a PNG, JPG, WEBP, or GIF picture."));
        return;
      }
      if (file.size > 8 * 1024 * 1024) {
        reject(new Error("Pictures must be smaller than 8 MB."));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("The picture could not be read."));
      reader.readAsDataURL(file);
    });
  }

  let editingCard = null;

  function openModal(card = null) {
    const modal = document.querySelector(".catalog-admin-modal");
    if (!modal) return;
    editingCard = card;
    const form = modal.querySelector("form");
    const title = modal.querySelector("#catalog-admin-title");
    const submit = form.querySelector(".publish");
    const imageInput = form.elements.image;
    const preview = modal.querySelector(".catalog-admin-preview");
    const previewImage = preview.querySelector("img");
    const previewLabel = preview.querySelector("span");
    const app = card?._catalogueEntry;
    form.reset();
    modal.querySelector(".catalog-admin-status").textContent = "";
    modal.querySelector(".catalog-admin-status").classList.remove("error");
    if (app) {
      title.textContent = "Edit " + itemName;
      submit.textContent = "Save changes";
      form.elements.name.value = app.name || "";
      form.elements.link.value = app.link || "";
      imageInput.required = false;
      previewImage.src = app.image || "";
      previewImage.hidden = !app.image;
      previewLabel.hidden = Boolean(app.image);
    } else {
      title.textContent = "Upload a " + itemName;
      submit.textContent = "Publish " + (gamesPage ? "Game" : "App");
      imageInput.required = true;
      previewImage.hidden = true;
      previewLabel.hidden = false;
    }
    modal.hidden = false;
    modal.style.position = "fixed";
    modal.style.inset = "0";
    modal.style.width = "100vw";
    modal.style.height = "100vh";
    modal.style.zIndex = "2147483000";
    modal.style.display = "grid";
    modal.style.placeItems = "center";
    form.elements.name.focus();
  }

  function addUploadTile() {
    const pinned = document.querySelector(".pinned");
    if (!pinned || pinned.querySelector(".catalog-upload-card")) return;
    const createTile = [...pinned.querySelectorAll(".column")].find(card =>
      /^create custom\b/i.test(card.querySelector("p")?.textContent?.trim() || "")
    );
    if (!createTile) return;

    const app = { name: "Upload", image: "/assets/media/icons/custom.webp", link: "#", catalogUploadAction: true };
    const card = renderAppCard(app, -1, true);
    card.classList.add("catalog-upload-card");
    const uploadAction = card.querySelector(".launcher-card-link");
    if (uploadAction) {
      uploadAction.setAttribute("aria-label", "Upload a shared " + itemName);
      uploadAction.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        openModal();
      };
    }
    createTile.after(card);
  }

  function buildModal() {
    const modal = document.createElement("div");
    modal.className = "catalog-admin-modal";
    modal.hidden = true;
    modal.innerHTML =
      '<section class="catalog-admin-dialog" role="dialog" aria-modal="true" aria-labelledby="catalog-admin-title">' +
        '<header><div><span>SHARED CATALOGUE</span><h2 id="catalog-admin-title">Upload a ' + itemName + '</h2></div>' +
          '<button type="button" class="close" aria-label="Close">&times;</button></header>' +
        '<form class="catalog-admin-form">' +
          '<label>Title<input name="name" maxlength="70" required placeholder="Enter a title"></label>' +
          '<label>Game/App link<input name="link" type="url" maxlength="1200" required placeholder="https://example.com"></label>' +
          '<label>Picture<input name="image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" required></label>' +
          '<div class="catalog-admin-preview"><img alt="Picture preview" hidden><span>Picture preview</span></div>' +
          '<p class="catalog-admin-status" role="status"></p>' +
          '<footer><button type="button" class="cancel">Cancel</button><button type="submit" class="publish">Publish ' + (gamesPage ? "Game" : "App") + '</button></footer>' +
        '</form></section>';
    document.body.appendChild(modal);

    const form = modal.querySelector("form");
    const status = modal.querySelector(".catalog-admin-status");
    const imageInput = form.elements.image;
    const preview = modal.querySelector(".catalog-admin-preview");
    const previewImage = preview.querySelector("img");
    const close = () => {
      modal.hidden = true;
      modal.style.display = "none";
      editingCard = null;
      form.reset();
      imageInput.required = true;
      status.textContent = "";
      status.classList.remove("error");
      previewImage.hidden = true;
      preview.querySelector("span").hidden = false;
    };
    modal.querySelectorAll(".close,.cancel").forEach(button => button.addEventListener("click", close));
    modal.addEventListener("click", event => { if (event.target === modal) close(); });
    document.addEventListener("keydown", event => { if (event.key === "Escape" && !modal.hidden) close(); });

    imageInput.addEventListener("change", async () => {
      try {
        const data = await imageToDataUrl(imageInput.files?.[0]);
        previewImage.src = data;
        previewImage.hidden = false;
        preview.querySelector("span").hidden = true;
        status.textContent = "";
        status.classList.remove("error");
      } catch (error) {
        imageInput.value = "";
        status.textContent = error.message;
        status.classList.add("error");
      }
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      const submit = form.querySelector(".publish");
      submit.disabled = true;
      status.textContent = editingCard ? "Saving changes…" : "Publishing…";
      status.classList.remove("error");
      try {
        const file = imageInput.files?.[0];
        const imageData = file ? await imageToDataUrl(file) : "";
        if (editingCard) {
          const app = editingCard._catalogueEntry || {};
          const body = {
            name: form.elements.name.value.trim(),
            link: form.elements.link.value.trim(),
            image: app.image || ""
          };
          if (imageData) body.imageData = imageData;
          if (app.catalogItemId) body.itemId = app.catalogItemId;
          else body.sourceLink = app.catalogSourceLink || app.link || editingCard.dataset.catalogSourceLink || "";
          await api("/api/catalog/" + type + "/edit", { method: "PATCH", body: JSON.stringify(body) });
          status.textContent = "Changes saved. Reloading the catalogue…";
        } else {
          const imageDataRequired = await imageToDataUrl(file);
          await api("/api/catalog/" + type, {
            method: "POST",
            body: JSON.stringify({
              name: form.elements.name.value.trim(),
              link: form.elements.link.value.trim(),
              imageData: imageDataRequired
            })
          });
          status.textContent = "Published. Reloading the catalogue…";
        }
        location.reload();
      } catch (error) {
        status.textContent = error.message;
        status.classList.add("error");
        submit.disabled = false;
      }
    });
  }

  function decorateSharedCards() {
    document.querySelectorAll(".column").forEach(card => {
      const app = card._catalogueEntry || {};
      if (app.link && !app.catalogUploadAction && card.dataset.personalCustom !== "true" && !card.querySelector(".catalog-admin-edit")) {
        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "catalog-admin-edit";
        edit.textContent = "Edit";
        edit.title = "Edit this game/app link for everyone";
        edit.addEventListener("click", event => {
          event.preventDefault();
          event.stopPropagation();
          openModal(card);
        });
        card.appendChild(edit);
      }

      if (card.dataset.catalogItemId && !card.querySelector(".catalog-admin-remove")) {
        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "catalog-admin-remove";
        remove.textContent = "Remove";
        remove.title = "Remove this shared catalogue item";
        remove.addEventListener("click", async event => {
          event.preventDefault();
          event.stopPropagation();
          if (!confirm("Remove this " + itemName + " from the catalogue for everyone?")) return;
          remove.disabled = true;
          try {
            await api("/api/catalog/" + type + "/" + encodeURIComponent(card.dataset.catalogItemId), { method: "DELETE" });
            card.remove();
          } catch (error) {
            alert(error.message);
            remove.disabled = false;
          }
        });
        card.appendChild(remove);
      }
    });
  }

  document.addEventListener("DOMContentLoaded", async () => {
    try {
      const auth = await api("/api/auth/me");
      const user = auth.user;
      const manager = Boolean(user?.isSiteManager ||
        String(user?.username || "").toLowerCase() === "lunar" ||
        (user?.roles || []).some(role => String(role).toLowerCase().replace(/[^a-z0-9]/g, "") === "coowner"));
      if (!manager) return;

      buildModal();
      addUploadTile();
      const pinned = document.querySelector(".pinned");
      const root = document.getElementById("apps-container");
      if (pinned) new MutationObserver(addUploadTile).observe(pinned, { childList: true });
      if (root) new MutationObserver(decorateSharedCards).observe(root, { childList: true, subtree: true });
      decorateSharedCards();
    } catch (error) {
      console.warn("Lunar upload tools could not verify manager permissions:", error);
    }
  }, { once: true });
})();
/* Report a specific Games / Apps catalogue link to Lunar Moderation. */
(() => {
  if (window.__lunarGameReportReady) return;
  window.__lunarGameReportReady = true;
  let selectedItem = null;
  let modal = null;
  function createModal() {
    if (modal) return modal;
    modal = document.createElement("div");
    modal.className = "catalog-report-modal";
    modal.hidden = true;
    modal.innerHTML = '<section class="catalog-report-dialog" role="dialog" aria-modal="true" aria-labelledby="catalog-report-title"><header><div><span>LUNAR SUPPORT</span><h2 id="catalog-report-title">Report this game/app</h2></div><button type="button" class="close" aria-label="Close">&times;</button></header><div class="catalog-report-context"><small>GAME / APP</small><strong class="catalog-report-name"></strong><small>LINK</small><a class="catalog-report-link" target="_blank" rel="noopener noreferrer"></a></div><form><label>What is wrong? (optional)<textarea name="message" maxlength="3000" placeholder="For example: this game is blocked, unavailable, or will not load."></textarea></label><p class="catalog-report-status" role="status"></p><footer><button type="button" class="cancel">Cancel</button><button type="submit" class="send-report"><i class="fa-regular fa-flag"></i> Send Report</button></footer></form></section>';
    document.body.appendChild(modal);

    const form = modal.querySelector("form");
    const status = modal.querySelector(".catalog-report-status");
    const submit = modal.querySelector(".send-report");
    const close = () => {
      modal.hidden = true;
      modal.style.display = "none";
      selectedItem = null;
      form.reset();
      status.textContent = "";
      status.classList.remove("error");
      submit.disabled = false;
      submit.innerHTML = '<i class="fa-regular fa-flag"></i> Send Report';
    };
    modal.querySelector(".close").addEventListener("click", close);
    modal.querySelector(".cancel").addEventListener("click", close);
    modal.addEventListener("click", event => { if (event.target === modal) close(); });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && modal && !modal.hidden) close();
    });

    form.addEventListener("submit", async event => {
      event.preventDefault();
      if (!selectedItem) return;
      submit.disabled = true;
      status.textContent = "Sending report…";
      status.classList.remove("error");
      try {
        const response = await fetch("/api/reports", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            type: "game",
            gameApp: selectedItem.name,
            gameLink: selectedItem.link,
            message: form.elements.message.value.trim(),
            page: location.pathname,
            viewport: window.innerWidth + "x" + window.innerHeight
          })
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
          if (response.status === 401) throw new Error("Please sign in to submit a game/app report.");
          throw new Error(result.error || "Could not send the report.");
        }
        status.textContent = "Report sent to Lunar Moderation. Thank you.";
        submit.innerHTML = '<i class="fa-solid fa-check"></i> Sent';
        window.setTimeout(close, 900);
      } catch (error) {
        status.textContent = error.message || "Could not send the report.";
        status.classList.add("error");
        submit.disabled = false;
      }
    });
    return modal;
  }

  window.openLunarGameReport = app => {
    if (!app || typeof app.link !== "string" || !/^https?:\/\//i.test(app.link)) return;
    selectedItem = {
      name: String(app.name || "Untitled game/app").slice(0, 120),
      link: String(app.link).slice(0, 1200)
    };
    const panel = createModal();
    panel.querySelector(".catalog-report-name").textContent = selectedItem.name;
    const link = panel.querySelector(".catalog-report-link");
    link.href = selectedItem.link;
    link.textContent = selectedItem.link;
    const submit = panel.querySelector(".send-report");
    submit.disabled = false;
    submit.innerHTML = '<i class="fa-regular fa-flag"></i> Send Report';
    panel.querySelector(".catalog-report-status").textContent = "";
    panel.querySelector(".catalog-report-status").classList.remove("error");
    panel.hidden = false;
    panel.style.display = "grid";
    panel.style.position = "fixed";
    panel.style.inset = "0";
    panel.style.width = "100vw";
    panel.style.height = "100vh";
    panel.style.zIndex = "2147483001";
    panel.querySelector("textarea").focus();
  };
})();

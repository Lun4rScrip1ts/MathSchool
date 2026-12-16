(() => {
  "use strict";
  // The cloak window is an about:blank page containing the real Lunar page in
  // a same-origin iframe. Allow the global chrome inside that iframe, but keep
  // it disabled in ordinary embedded frames (proxy content, widgets, etc.).
  let isCloakFrame = false;
  if (window.self !== window.top) {
    try {
      isCloakFrame = window.parent.location.href === "about:blank";
    } catch {
      isCloakFrame = false;
    }
    if (!isCloakFrame) return;
  }
  if (window.__lunarSearchBookmarksReady) return;
  window.__lunarSearchBookmarksReady = true;
  const tabsPage = location.pathname.replace(/\/+$/, "") === "/tabs";
  const key = "lunarBookmarks";
  const max = 24;
  const presets = [
    ["Games","/games","fa-solid fa-gamepad"],["Apps","/apps","fa-solid fa-table-cells"],
    ["Friends","/friends","fa-solid fa-user-group"],["Chat","/chat","fa-solid fa-comments"],
    ["Soundboard","/soundboard","fa-solid fa-volume-high"],["Projects","/projects","fa-solid fa-cube"],
    ["Settings","/settings","fa-solid fa-gear"],["Profile","/account","fa-solid fa-user"]
  ];
  const icons = [
    ["fa-solid fa-link","Link"],["fa-solid fa-star","Star"],["fa-solid fa-globe","Website"],
    ["fa-solid fa-bookmark","Bookmark"],["fa-solid fa-music","Music"],["fa-solid fa-code","Code"],
    ["fa-solid fa-heart","Heart"],["fa-solid fa-user","Profile"]
  ];
  const allowedIcons = new Set(presets.map(x=>x[2]).concat(icons.map(x=>x[0])));
  let items = [];
  let list;
  let homeGrid = null;
  let modal;
  let customPanel;
  let presetPanel;

  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2,7);

  function safeHref(raw) {
    const value = String(raw || "").trim();
    if (!value) return "";
    if (value.startsWith("/") && !value.startsWith("//")) return value;
    let candidate = value;
    if (!/^[a-z][a-z0-9+.-]*:/i.test(candidate)) candidate = "https://" + candidate;
    try {
      const url = new URL(candidate, location.origin);
      return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
    } catch { return ""; }
  }

  function read() {
    try {
      const raw = window.store && store.get(key);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed.slice(0,max).map(x => {
        if (!x || typeof x !== "object") return null;
        const href = safeHref(x.href);
        const name = String(x.name || "").trim().slice(0,32);
        if (!href || !name) return null;
        return { id:String(x.id || id()), name, href, icon:allowedIcons.has(x.icon) ? x.icon : "fa-solid fa-link" };
      }).filter(Boolean);
    } catch { return []; }
  }

  function toast(message) {
    window.dispatchEvent(new CustomEvent("lunar:toast",{detail:message}));
  }

  function save() {
    try { if (window.store) store.set(key,JSON.stringify(items)); } catch {}
    render();
  }

  function openTarget(href) {
    const target = safeHref(href);
    if (!target) return;
    if (navigateFrontendTarget(target)) return;
    if (target.startsWith("/")) { location.assign(target); return; }
    if (typeof window.navigate === "function") {
      Promise.resolve(window.navigate(target,tabsPage ? "" : "/tabs")).catch(()=>handoff(target));
    } else handoff(target);
  }

  function handoff(query) {
    try { sessionStorage.setItem("lunarPendingGlobalSearch",query); } catch {}
    location.assign("/");
  }

  function add(item) {
    const href = safeHref(item && item.href);
    const name = String(item && item.name || "").trim().slice(0,32);
    const icon = allowedIcons.has(item && item.icon) ? item.icon : "fa-solid fa-link";
    if (!href || !name) return false;
    const index = items.findIndex(x=>x.href===href);
    if (index >= 0) items[index] = {...items[index],name,icon};
    else {
      if (items.length >= max) { toast("You can save up to "+max+" shortcuts."); return false; }
      items.push({id:id(),name,href,icon});
    }
    save();
    closeModal();
    toast(name+" added to bookmarks");
    return true;
  }

  function remove(bookmarkId) {
    items = items.filter(x=>x.id!==bookmarkId);
    save();
    toast("Bookmark removed");
  }

  function renderHomeShortcutGrid() {
    if (!homeGrid) return;
    homeGrid.replaceChildren();

    items.forEach(item => {
      const tile = el("div", "lunar-home-shortcut-tile");
      const open = el("button", "lunar-home-shortcut-open");
      open.type = "button";
      open.title = "Open " + item.name;
      open.setAttribute("aria-label", "Open " + item.name);
      const iconWrap = el("span", "lunar-home-shortcut-icon");
      const icon = el("i", item.icon);
      icon.setAttribute("aria-hidden", "true");
      iconWrap.appendChild(icon);
      const label = el("span", "lunar-home-shortcut-name", item.name);
      open.append(iconWrap, label);
      open.addEventListener("click", () => openTarget(item.href));

      const removeButton = el("button", "lunar-home-shortcut-remove");
      removeButton.type = "button";
      removeButton.title = "Remove " + item.name;
      removeButton.setAttribute("aria-label", "Remove " + item.name);
      removeButton.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
      removeButton.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        remove(item.id);
      });
      tile.append(open, removeButton);
      homeGrid.appendChild(tile);
    });

    if (items.length < max) {
      const addTile = el("button", "lunar-home-shortcut-tile lunar-home-shortcut-add");
      addTile.type = "button";
      addTile.title = "Add shortcut";
      addTile.setAttribute("aria-label", "Add shortcut");
      addTile.innerHTML =
        '<span class="lunar-home-shortcut-icon"><i class="fa-solid fa-plus" aria-hidden="true"></i></span>' +
        '<span class="lunar-home-shortcut-name">Add shortcut</span>';
      addTile.addEventListener("click", () => openModal(null));
      homeGrid.appendChild(addTile);
    }
  }

  function render() {
    if (list) {
      list.replaceChildren();
      items.forEach(item=>{
        const chip=el("div","lunar-bookmark-chip");
        const open=el("button","lunar-bookmark-open");
        open.type="button"; open.title="Open "+item.name;
        const icon=el("i",item.icon); icon.setAttribute("aria-hidden","true");
        open.append(icon,el("span","",item.name));
        open.addEventListener("click",()=>openTarget(item.href));
        const removeButton=el("button","lunar-bookmark-remove");
        removeButton.type="button"; removeButton.title="Remove bookmark";
        removeButton.setAttribute("aria-label","Remove "+item.name+" bookmark");
        removeButton.innerHTML='<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
        removeButton.addEventListener("click",()=>remove(item.id));
        chip.append(open,removeButton); list.appendChild(chip);
      });
      const bar=list.closest(".lunar-bookmarks-bar");
      if(bar) bar.classList.toggle("is-empty",items.length===0);
      const addButton=bar && bar.querySelector(".lunar-bookmark-add");
      if(addButton) addButton.classList.toggle("is-centered",items.length===0);
    }
    renderHomeShortcutGrid();
  }

  function closeModal() {
    if(!modal) return;
    modal.classList.remove("is-open");
    modal.setAttribute("aria-hidden","true");
    modal.hidden=true;
    modal.style.removeProperty("display");
    document.body.classList.remove("lunar-bookmark-modal-open");
  }

  function openModal(prefill) {
    if(!modal) return;
    const hasPrefill=!!(prefill && (prefill.url || prefill.title));
    modal.querySelector("#lunar-bookmark-title").textContent=hasPrefill ? "Save this page" : "Add shortcut";
    presetPanel.hidden=hasPrefill;
    customPanel.hidden=!hasPrefill;
    modal.querySelector("#lunar-bookmark-custom-title").textContent=hasPrefill ? "Save this page" : "Add a custom page";
    modal.querySelector("#lunar-bookmark-name").value=String(prefill && prefill.title || "").slice(0,32);
    modal.querySelector("#lunar-bookmark-url").value=safeHref(prefill && prefill.url);
    modal.querySelector("#lunar-bookmark-icon").value=allowedIcons.has(prefill && prefill.icon) ? prefill.icon : "fa-solid fa-link";
    modal.hidden=false;
    modal.removeAttribute("hidden");
    modal.setAttribute("aria-hidden","false");
    modal.style.display="grid";
    document.body.classList.add("lunar-bookmark-modal-open");
    requestAnimationFrame(()=>{
      modal.classList.add("is-open");
      if(hasPrefill) modal.querySelector("#lunar-bookmark-name").focus();
    });
  }

  function buildModal() {
    modal=el("div","lunar-bookmark-modal"); modal.id="lunar-bookmark-modal"; modal.hidden=true;
    modal.innerHTML=
      '<div class="lunar-bookmark-backdrop" data-bookmark-close></div>'+
      '<section class="lunar-bookmark-dialog" role="dialog" aria-modal="true" aria-labelledby="lunar-bookmark-title">'+
        '<header class="lunar-bookmark-dialog-head"><div><span class="lunar-bookmark-kicker">LUNAR SHORTCUTS</span><h2 id="lunar-bookmark-title">Add shortcut</h2><p>Choose a Lunar page or save a custom website.</p></div><button type="button" class="lunar-bookmark-close" data-bookmark-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></header>'+
        '<div class="lunar-bookmark-presets"></div>'+
        '<section class="lunar-bookmark-custom" hidden><h3 id="lunar-bookmark-custom-title">Add a custom page</h3><form id="lunar-bookmark-form">'+
          '<label>Shortcut name<input id="lunar-bookmark-name" maxlength="32" required placeholder="My favorite page"></label>'+
          '<label>Page address<input id="lunar-bookmark-url" maxlength="2048" required placeholder="https://example.com"></label>'+
          '<label>Icon<select id="lunar-bookmark-icon"></select></label>'+
          '<div class="lunar-bookmark-form-actions"><button type="button" class="lunar-bookmark-cancel" data-bookmark-back>Back</button><button type="submit" class="lunar-bookmark-save"><i class="fa-solid fa-bookmark"></i> Save shortcut</button></div>'+
        '</form></section></section>';
    modal.setAttribute("aria-hidden","true");
    document.body.appendChild(modal);
    presetPanel=modal.querySelector(".lunar-bookmark-presets");
    customPanel=modal.querySelector(".lunar-bookmark-custom");
    const grid=presetPanel;
    presets.forEach(p=>{
      const button=el("button","lunar-bookmark-preset"); button.type="button";
      button.append(el("i",p[2]),el("span","",p[0]));
      button.addEventListener("click",()=>add({name:p[0],href:p[1],icon:p[2]}));
      grid.appendChild(button);
    });
    const custom=el("button","lunar-bookmark-preset lunar-bookmark-preset-custom"); custom.type="button";
    custom.append(el("i","fa-solid fa-link"),el("span","","Custom page"));
    custom.addEventListener("click",()=>{customPanel.hidden=false;grid.hidden=true;modal.querySelector("#lunar-bookmark-name").focus();});
    grid.appendChild(custom);
    const iconSelect=modal.querySelector("#lunar-bookmark-icon");
    icons.forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;iconSelect.appendChild(option);});
    modal.querySelector("[data-bookmark-back]").addEventListener("click",()=>{customPanel.hidden=true;grid.hidden=false;});
    modal.querySelectorAll("[data-bookmark-close]").forEach(node=>node.addEventListener("click",closeModal));
    modal.querySelector("#lunar-bookmark-form").addEventListener("submit",event=>{
      event.preventDefault();
      const urlInput=modal.querySelector("#lunar-bookmark-url");
      if(!safeHref(urlInput.value)){urlInput.setCustomValidity("Enter a valid website or Lunar page address.");urlInput.reportValidity();return;}
      urlInput.setCustomValidity("");
      add({name:modal.querySelector("#lunar-bookmark-name").value,href:urlInput.value,icon:iconSelect.value});
    });
    document.addEventListener("keydown",event=>{if(event.key==="Escape" && !modal.hidden) closeModal();});
  }

  let frontendHost=null, frontendTabList=null, frontendFrameHost=null, frontendTabs=[], frontendActiveId="", frontendWorkspaceOpen=false;
  function frontendPageTitle(path){const name=String(path||"/").split("?")[0].split("/").filter(Boolean).pop()||"Home";return name.replace(/[-_]/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
  function activateFrontendTab(tabId){const tab=frontendTabs.find(item=>item.id===tabId);if(!tab)return;frontendActiveId=tabId;frontendTabs.forEach(item=>{const active=item.id===tabId;item.button.classList.toggle("active",active);item.frame.classList.toggle("active",active);item.frame.hidden=!active;item.button.setAttribute("aria-selected",String(active));});}
  function closeFrontendTab(tabId){const index=frontendTabs.findIndex(item=>item.id===tabId);if(index<0)return;const [tab]=frontendTabs.splice(index,1);tab.frame.remove();tab.button.remove();if(frontendActiveId===tabId){frontendActiveId="";if(frontendTabs.length)activateFrontendTab(frontendTabs[Math.min(index,frontendTabs.length-1)].id);else createFrontendTab("/");}}
  function normalizeFrontendPath(path){
    try{const url=new URL(String(path||"/"),location.href);if(url.origin!==location.origin)return "";return url.pathname+url.search+url.hash;}catch{return "";}
  }
  function createFrontendTab(path="/",allowDuplicate=false){
    const normalized=normalizeFrontendPath(path);
    if(!normalized)return "";
    const existing=allowDuplicate?null:frontendTabs.find(item=>normalizeFrontendPath(item.path)===normalized);
    if(existing){activateFrontendTab(existing.id);return existing.id;}
    const id="ft-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,6);
    const button=el("div","lunar-frontend-tab");button.setAttribute("role","tab");button.setAttribute("aria-selected","false");
    const label=el("button","lunar-frontend-tab-label",frontendPageTitle(normalized));label.type="button";label.addEventListener("click",()=>activateFrontendTab(id));
    const close=el("button","lunar-frontend-tab-close");close.type="button";close.title="Close tab";close.setAttribute("aria-label","Close tab");close.innerHTML='<i class="fa-solid fa-xmark"></i>';
    close.addEventListener("click",event=>{event.stopPropagation();closeFrontendTab(id);});
    button.append(label,close);frontendTabList.appendChild(button);
    const frame=document.createElement("iframe");frame.className="lunar-frontend-frame";frame.dataset.frontendTab=id;
    frame.setAttribute("title",frontendPageTitle(normalized));frame.setAttribute("loading","eager");
    frame.setAttribute("allow","fullscreen; autoplay; clipboard-read; clipboard-write; gamepad; picture-in-picture");
    frame.addEventListener("load",()=>{try{
      const doc=frame.contentDocument;
      const title=doc?.title;
      if(title)label.textContent=title.replace(/\s*[|—-]\s*Lunar.*$/i,"").slice(0,32);
      const liveTab=frontendTabs.find(item=>item.id===id);
      if(liveTab&&doc?.location)liveTab.path=doc.location.pathname+doc.location.search+doc.location.hash;
      if(doc&&!doc.documentElement.dataset.frontendTabLinks){
        doc.documentElement.dataset.frontendTabLinks="1";
        doc.addEventListener("click",event=>{
          const link=event.target.closest?.("a[href]");if(!link)return;
          if(link.target==="_blank"||event.ctrlKey||event.metaKey||event.button===1){
            const url=new URL(link.href,doc.baseURI);
            if(url.origin===location.origin){event.preventDefault();event.stopPropagation();createFrontendTab(url.pathname+url.search+url.hash);}
          }
        },true);
      }
    }catch{}});
    frontendFrameHost.appendChild(frame);frontendTabs.push({id,button,label,frame,path:normalized});
    frame.src=normalized;activateFrontendTab(id);return id;
  }
  function toggleFrontendWorkspace(){
    if(!frontendHost)return;
    if(!frontendWorkspaceOpen&&!frontendTabs.length)createFrontendTab(location.pathname+location.search+location.hash);
    frontendWorkspaceOpen=!frontendWorkspaceOpen;
    document.body.classList.toggle("lunar-frontend-tabs-active",frontendWorkspaceOpen);
    frontendHost.hidden=!frontendWorkspaceOpen;
    const trigger=document.querySelector("#lunar-global-chrome .lunar-global-tabs");
    trigger?.classList.toggle("is-active",frontendWorkspaceOpen);
    trigger?.setAttribute("aria-pressed",String(frontendWorkspaceOpen));
    if(frontendWorkspaceOpen)frontendTabs.find(item=>item.id===frontendActiveId)?.frame.contentWindow?.focus?.();
  }
  function navigateFrontendTarget(target){
    const raw=String(target||"").trim();
    if(!raw.startsWith("/"))return false;
    const path=normalizeFrontendPath(raw);
    if(!path)return false;
    const tab=frontendTabs.find(item=>item.id===frontendActiveId);
    if(!frontendWorkspaceOpen||!tab)return false;
    if(normalizeFrontendPath(tab.path)===path)return true;
    tab.path=path;
    tab.frame.src=path;
    tab.label.textContent=frontendPageTitle(path);
    tab.frame.title=frontendPageTitle(path);
    return true;
  }
  function buildFrontendWorkspace(root){frontendHost=el("section","lunar-frontend-tabs-host");frontendHost.id="lunar-frontend-tabs-host";frontendHost.hidden=true;const bar=el("nav","lunar-frontend-tabbar");bar.setAttribute("aria-label","Lunar page tabs");frontendTabList=el("div","lunar-frontend-tablist");frontendTabList.setAttribute("role","tablist");const add=el("button","lunar-frontend-tab-add");add.type="button";add.title="Open a new Lunar tab";add.setAttribute("aria-label","Open a new Lunar tab");add.innerHTML='<i class="fa-solid fa-plus"></i>';add.addEventListener("click",()=>createFrontendTab("/",true));bar.append(frontendTabList,add);frontendFrameHost=el("div","lunar-frontend-frame-host");frontendHost.append(bar,frontendFrameHost);document.body.appendChild(frontendHost);}

  function buildChrome() {
    const root=el("div","lunar-global-chrome"); root.id="lunar-global-chrome";
    const profileActions='<div class="lunar-global-profile-actions">'+
      '<button type="button" class="lunar-global-action lunar-global-tabs" title="Open tabs" aria-label="Open tabs"><i class="fa-solid fa-layer-group" aria-hidden="true"></i></button>'+
      '<button type="button" class="lunar-global-action lunar-global-fullscreen" title="Enter fullscreen" aria-label="Enter fullscreen" aria-pressed="false"><i class="fa-solid fa-expand" aria-hidden="true"></i></button>'+
      '<a class="lunar-global-account lunar-global-account-avatar" href="/account" aria-label="View profile" title="View profile"><span>A</span></a>'+
      '<a class="lunar-global-account lunar-global-account-edit" href="/account" aria-label="Edit profile" title="Edit profile"><i class="fa-solid fa-pen" aria-hidden="true"></i></a></div>';
    if(tabsPage) {
      root.classList.add("lunar-global-chrome-tabs");
      root.innerHTML='<nav class="lunar-bookmarks-bar" aria-label="Bookmarks"><div class="lunar-bookmark-list"></div><button type="button" class="lunar-bookmark-add"><i class="fa-solid fa-plus"></i><span>Add shortcut</span></button>'+profileActions+'</nav>';
    } else {
      root.innerHTML=
        '<header class="lunar-global-searchbar"><a class="lunar-global-mark" href="/" aria-label="Home" title="Home"><i class="fa-solid fa-house" aria-hidden="true"></i></a>'+
        '<form class="lunar-global-search-form" role="search"><i class="fa-solid fa-magnifying-glass lunar-global-search-icon"></i><input class="lunar-global-search-input" type="search" placeholder="Search or enter a URL" autocomplete="off" spellcheck="false" aria-label="Search or enter a URL"><button class="lunar-global-search-submit" type="submit">Search</button></form>'+
        profileActions+'</header>'+
        '<nav class="lunar-bookmarks-bar" aria-label="Bookmarks"><div class="lunar-bookmark-list"></div><button type="button" class="lunar-bookmark-add"><i class="fa-solid fa-plus"></i><span>Add shortcut</span></button></nav>';
    }
    document.body.insertBefore(root,document.body.firstChild);
    buildFrontendWorkspace(root);
    list=root.querySelector(".lunar-bookmark-list");
    root.querySelector(".lunar-bookmark-add").addEventListener("click",()=>openModal(null));
    const tabsButton=root.querySelector(".lunar-global-tabs");
    tabsButton?.addEventListener("click",toggleFrontendWorkspace);
    tabsButton?.setAttribute("aria-pressed","false");
    const fullscreenButton=root.querySelector(".lunar-global-fullscreen");
    const syncFullscreen=()=>{
      const active=!!document.fullscreenElement;
      if(!fullscreenButton) return;
      const icon=fullscreenButton.querySelector("i");
      icon?.classList.toggle("fa-expand",!active);
      icon?.classList.toggle("fa-compress",active);
      fullscreenButton.title=active?"Exit fullscreen":"Enter fullscreen";
      fullscreenButton.setAttribute("aria-label",fullscreenButton.title);
      fullscreenButton.setAttribute("aria-pressed",String(active));
    };
    fullscreenButton?.addEventListener("click",async()=>{
      try {
        if(document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch(error) {
        toast("Fullscreen is unavailable in this browser.");
      }
      syncFullscreen();
    });
    document.addEventListener("fullscreenchange",syncFullscreen);
    syncFullscreen();
    if(!tabsPage) {
      root.querySelector(".lunar-global-search-form").addEventListener("submit",event=>{
        event.preventDefault();
        const query=root.querySelector(".lunar-global-search-input").value.trim();
        if(!query) return;
        if(navigateFrontendTarget(query)) return;
        if(typeof window.navigate==="function") Promise.resolve(window.navigate(query,"/tabs")).catch(()=>handoff(query));
        else handoff(query);
      });
    }
    fetch("/api/auth/me",{credentials:"same-origin",cache:"no-store"}).then(r=>r.ok?r.json():null).then(data=>{
      if(!data || !data.user) return;
      const account=root.querySelector(".lunar-global-account-avatar");
      const displayName=String(data.user.displayName||data.user.username||"Account");
      if(data.user.avatarUrl){const img=document.createElement("img");img.src=data.user.avatarUrl;img.alt="";account.replaceChildren(img);}
      else account.querySelector("span").textContent=displayName.slice(0,1).toUpperCase();
      account.href="/profile/"+encodeURIComponent(String(data.user.username||""));
      account.title=displayName;
      root.querySelector(".lunar-global-account-edit").title="Edit profile for "+displayName;
    }).catch(()=>{});
  }

  async function init() {
    if(window.__lunarAccountSettingsPromise) { try { await window.__lunarAccountSettingsPromise; } catch {} }
    else if(window.store && typeof store.loadAccountSettings==="function") { try { await store.loadAccountSettings(); } catch {} }
    document.body.classList.add("lunar-global-ui-new");
    buildChrome(); buildModal(); items=read(); render();
    if(!tabsPage && document.body.classList.contains("lunar-home")) {
      const title=document.querySelector(".lunar-home .title"); if(title) title.textContent="Lunar Proxy";
      const splash=document.querySelector(".lunar-home #splash"); if(splash) splash.hidden=true;
      const oldSearch=document.querySelector(".lunar-home .search-container"); if(oldSearch) oldSearch.hidden=true;
      const quick=document.querySelector(".lunar-home .lunar-quick"); if(quick) quick.hidden=true;
      if(title) {
        homeGrid = document.querySelector(".lunar-home-shortcut-grid");
        if(!homeGrid) {
          homeGrid = el("div", "lunar-home-shortcut-grid");
          homeGrid.setAttribute("role", "list");
          homeGrid.setAttribute("aria-label", "Homepage shortcuts");
          title.insertAdjacentElement("afterend", homeGrid);
        }
        renderHomeShortcutGrid();

        const feedbackButton = document.querySelector("#lunar-report-button");
        if (feedbackButton && feedbackButton.parentElement !== homeGrid) {
          homeGrid.insertAdjacentElement("afterend", feedbackButton);
          const oldActions = feedbackButton.closest(".lunar-home-actions");
          if (oldActions && !oldActions.querySelector("#lunar-report-button")) oldActions.remove();
        }
      }
    }
    window.lunarBookmarks={
      getAll:()=>items.map(x=>({...x})),
      add:item=>add(item||{}),
      remove:remove,
      openAddModal:options=>openModal(options||null)
    };
    window.addEventListener("lunar:bookmark-page",event=>openModal(event.detail||null));
    window.addEventListener("storage",event=>{
      if(event.key==="cfg" && window.store){store.reload();items=read();render();}
    });
    let pending="";
    try{pending=sessionStorage.getItem("lunarPendingGlobalSearch")||"";if(pending)sessionStorage.removeItem("lunarPendingGlobalSearch");}catch{}
    if(pending && typeof window.navigate==="function") Promise.resolve(window.navigate(pending,"/tabs")).catch(()=>{});
  }

  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",init,{once:true});
  else init();
})();
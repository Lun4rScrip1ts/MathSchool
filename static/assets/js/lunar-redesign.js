(() => {
  // Load the owner-only seasonal layer after this page's HTML is ready.
  if (!document.querySelector('script[data-lunar-seasonal-theme="true"]')) {
    const seasonalScript = document.createElement("script");
    seasonalScript.src = "/assets/js/seasonal-theme.js?v=1";
    seasonalScript.dataset.lunarSeasonalTheme = "true";
    document.head.appendChild(seasonalScript);
  }
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const start = () => {
    document.body?.classList.add("lunar-site-new-ui");

    const style = document.createElement('link');
    style.rel = 'stylesheet';
    style.href = '/assets/css/lunar-redesign.css?v=figma8';
    document.head.appendChild(style);

    const fixesStyle = document.createElement('link');
    fixesStyle.rel = 'stylesheet';
    fixesStyle.href = '/assets/css/lunar-redesign-fixes.css?v=fix20';
    document.head.appendChild(fixesStyle);
    

    


  const loadChatFixes = () => {
    if (path !== '/chat' && path !== '/chat.html' && path !== '/friends' && path !== '/friends.html') return;
    const script = document.createElement('script');
    script.src = '/assets/js/lunar-chat-fixes.js?v=fix2';
    script.defer = false;
    document.body.appendChild(script);
  };

  function readDockOrder() {
    try {
      const raw = window.store?.get("lunarDockOrder");
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter(value => typeof value === "string") : [];
    } catch { return []; }
  }

  function applyDockOrder(rail) {
    if (!rail) return;
    const order = readDockOrder();
    const items = Array.from(rail.querySelectorAll(":scope > [data-dock-id]"));
    items.sort((a, b) => {
      const ai = order.indexOf(a.dataset.dockId);
      const bi = order.indexOf(b.dataset.dockId);
      return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
    });
    items.forEach(item => rail.appendChild(item));
  }

  function enableDockReordering(rail) {
    if (!rail || rail.dataset.dragReady === "true") return;
    rail.dataset.dragReady = "true";
    let holdTimer = null;
    let dragItem = null;
    let dragGhost = null;
    let startX = 0;
    let startY = 0;
    let suppressClickUntil = 0;

    const saveOrder = () => {
      const order = Array.from(rail.querySelectorAll(":scope > [data-dock-id]"))
        .map(item => item.dataset.dockId);
      try { window.store?.set("lunarDockOrder", JSON.stringify(order)); } catch {}
    };

    const moveGhost = (x, y) => {
      if (!dragGhost) return;
      dragGhost.style.left = Math.round(x - dragGhost.offsetWidth / 2) + "px";
      dragGhost.style.top = Math.round(y - dragGhost.offsetHeight / 2) + "px";
    };

    const clearHold = () => {
      if (holdTimer) window.clearTimeout(holdTimer);
      holdTimer = null;
    };

    rail.addEventListener("pointerdown", event => {
      const item = event.target.closest(".lunar-side-link[data-dock-id]");
      if (!item || (event.pointerType === "mouse" && event.button !== 0)) return;
      startX = event.clientX;
      startY = event.clientY;
      clearHold();
      holdTimer = window.setTimeout(() => {
        dragItem = item;
        dragItem.classList.add("is-dragging");
        dragItem.setAttribute("aria-grabbed", "true");
        dragGhost = item.cloneNode(true);
        dragGhost.classList.add("lunar-dock-drag-ghost");
        dragGhost.removeAttribute("href");
        document.body.appendChild(dragGhost);
        moveGhost(event.clientX, event.clientY);
      }, 280);
    });

    window.addEventListener("pointermove", event => {
      if (!dragItem) {
        if (holdTimer && Math.hypot(event.clientX - startX, event.clientY - startY) > 10) clearHold();
        return;
      }
      event.preventDefault();
      moveGhost(event.clientX, event.clientY);
      const target = document.elementFromPoint(event.clientX, event.clientY)
        ?.closest?.(".lunar-side-link[data-dock-id]");
      if (!target || target === dragItem || target.parentElement !== rail) return;
      const rect = target.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const before = Math.abs(event.clientX - centerX) > rect.width * 0.3
        ? event.clientX < centerX
        : event.clientY < centerY;
      rail.insertBefore(dragItem, before ? target : target.nextSibling);
    }, { passive: false });

    const finishDrag = () => {
      clearHold();
      if (!dragItem) return;
      dragItem.classList.remove("is-dragging");
      dragItem.removeAttribute("aria-grabbed");
      dragGhost?.remove();
      dragGhost = null;
      dragItem = null;
      suppressClickUntil = Date.now() + 380;
      saveOrder();
    };
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    rail.addEventListener("click", event => {
      if (Date.now() >= suppressClickUntil) return;
      const item = event.target.closest(".lunar-side-link[data-dock-id]");
      if (!item) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    applyDockOrder(rail);
  }

  const buildNav = () => {
    const nav = document.querySelector('.nav-bar');
    if (!nav) return;
    const normalize = p => p.replace(/\/$/, '') || '/';
    const current = normalize(window.location.pathname);
    const links = [
      ['home','/','fa-house','Home'],
      ['friends','/friends','fa-user-group','Friends'],
      ['chat','/chat','fa-comments','Chat'],
      ['projects','/projects','fa-cube','Projects'],
      ['donate','/donate','fa-heart','Donate'],
      ['apps','/apps','fa-table-cells','Apps'],
      ['games','/games','fa-gamepad','Games'],
      ['soundboard','/soundboard','fa-volume-high','Soundboard'],
      ['settings','/settings','fa-gear','Settings']
    ];
    const order = readDockOrder();
    const orderedLinks = [...links].sort((a, b) => {
      const ai = order.indexOf(a[0]);
      const bi = order.indexOf(b[0]);
      return (ai < 0 ? Number.MAX_SAFE_INTEGER : ai) - (bi < 0 ? Number.MAX_SAFE_INTEGER : bi);
    });
    nav.innerHTML = `
      <nav class="lunar-sidebar" aria-label="Primary navigation">
        <div class="lunar-sidebar-items">
          ${orderedLinks.map(([id,href,icon,label]) => `<a data-dock-id="${id}" data-label="${label}" title="${label}" aria-label="${label}" class="lunar-side-link navbar-link lunar-nav-${label.toLowerCase()}" href="${href}"><i class="fa-solid ${icon}" aria-hidden="true"></i><span>${label}</span></a>`).join('')}
        </div>
      </nav>
`;
    const sidebarToggle = document.createElement("button");
    sidebarToggle.type = "button";
    sidebarToggle.className = "lunar-sidebar-toggle";
    sidebarToggle.innerHTML = '<i class="fa-solid fa-chevron-right" aria-hidden="true"></i>';
    const savedSidebarMode = window.store?.get("lunarSidebarExpanded") === "on";
    const applySidebarMode = (expanded, persist = false) => {
      document.body.classList.toggle("lunar-sidebar-expanded", expanded);
      const icon = sidebarToggle.querySelector("i");
      icon?.classList.toggle("fa-chevron-right", !expanded);
      icon?.classList.toggle("fa-chevron-left", expanded);
      sidebarToggle.title = expanded ? "Collapse sidebar" : "Expand sidebar";
      sidebarToggle.setAttribute("aria-label", sidebarToggle.title);
      sidebarToggle.setAttribute("aria-expanded", String(expanded));
      if (persist) {
        try { window.store?.set("lunarSidebarExpanded", expanded ? "on" : "off"); } catch {}
      }
    };
    applySidebarMode(savedSidebarMode);
    sidebarToggle.addEventListener("click", () => {
      applySidebarMode(!document.body.classList.contains("lunar-sidebar-expanded"), true);
    });
    nav.appendChild(sidebarToggle);

    const rail = nav.querySelector(".lunar-sidebar-items");
    enableDockReordering(rail);

    nav.querySelectorAll('.navbar-link').forEach(link => {
      const href = normalize(new URL(link.href, window.location.origin).pathname);
      const active = href === current || (current === '/play.html' && href === '/games') || (current.startsWith('/profile') && href === '/account');
      link.classList.toggle('is-active', active);
      if (active) link.setAttribute('aria-current', 'page');
    });

    fetch('/api/auth/me', { credentials: 'same-origin', cache: 'no-store' })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (!data?.user) return;
        if (String(data.user.username || "").toLowerCase() === "lunar" && !nav.querySelector(".lunar-console-nav")) {
          const consoleLink = document.createElement("a");
          consoleLink.dataset.dockId = "lunar-console";
          consoleLink.dataset.label = "Lunar Console";
          consoleLink.title = "Lunar Console";
          consoleLink.setAttribute("aria-label", "Lunar Console");
          consoleLink.className = "lunar-side-link navbar-link lunar-console-nav";
          consoleLink.href = "/lunar-console";
          consoleLink.innerHTML = '<i class="fa-solid fa-moon" aria-hidden="true"></i><span>Lunar Console</span>';
          rail.appendChild(consoleLink);
          applyDockOrder(rail);
          if (normalize(window.location.pathname) === "/lunar-console") {
            consoleLink.classList.add("is-active");
            consoleLink.setAttribute("aria-current", "page");
          }
        }
      }).catch(() => {});
  };

    const setupReportNotifications = (nav, user) => {
      const username = String(user?.username || "").toLowerCase();
      const hasCoOwnerRole = (Array.isArray(user?.roles) ? user.roles : [])
        .some(role => String(role).toLowerCase().replace(/[^a-z0-9]/g, "") === "coowner");
      if (!nav || !user || !(user.isSiteManager || hasCoOwnerRole || ["lunar","lunarstudios"].includes(username))) return;
      const bell=document.createElement("button");
      bell.type="button";
      bell.className="lunar-side-link lunar-report-notifications";
      bell.dataset.dockId="reports";
      bell.dataset.label="Reports";
      bell.title="Reports";
      bell.setAttribute("aria-label","Lunar reports");
      bell.innerHTML='<i class="fa-solid fa-bell"></i><span>Reports</span><b class="lunar-report-count" hidden>0</b>';
      const rail=nav.querySelector(".lunar-sidebar-items");
      if (rail) {
        rail.appendChild(bell);
        applyDockOrder(rail);
      }

      const panel=document.createElement("div");
      panel.className="lunar-report-center";
      panel.hidden=true;
      panel.innerHTML='<div class="lunar-report-center-backdrop" data-report-center-close></div><section class="lunar-report-center-panel" role="dialog" aria-modal="true" aria-labelledby="lunar-report-center-title"><header><div><span>LUNAR MODERATION</span><h2 id="lunar-report-center-title">Reports</h2><p id="lunar-report-stats">Loading reports…</p></div><button type="button" data-report-center-close aria-label="Close"><i class="fa-solid fa-xmark"></i></button></header><div class="lunar-report-center-list" id="lunar-report-center-list"></div><div class="lunar-mini-profile" id="lunar-mini-profile" hidden></div></section>';
      document.body.appendChild(panel);
      if (!document.getElementById("lunar-report-game-link-style")) {
        const style=document.createElement("style");
        style.id="lunar-report-game-link-style";
        style.textContent=".lunar-report-game-link{display:block;max-width:100%;margin:7px 0 5px;color:#b7aaff!important;font-size:10px;line-height:1.5;overflow-wrap:anywhere;text-decoration:none}.lunar-report-game-link:hover{text-decoration:underline}";
        document.head.appendChild(style);
      }
      const list=panel.querySelector("#lunar-report-center-list");
      const stats=panel.querySelector("#lunar-report-stats");
      const count=bell.querySelector(".lunar-report-count");
      const profile=panel.querySelector("#lunar-mini-profile");

      const escapeHtml=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
      const avatar=userData=>userData?.avatarUrl?'<img src="'+escapeHtml(userData.avatarUrl)+'" alt="">':'<span>'+escapeHtml((userData?.displayName||userData?.username||"?").slice(0,1).toUpperCase())+'</span>';

      const openMiniProfile=async(username)=>{
        try{
          const response=await fetch("/api/users/"+encodeURIComponent(username),{credentials:"same-origin",cache:"no-store"});
          const data=await response.json();
          if(!response.ok||!data.user)throw new Error("Profile unavailable.");
          const u=data.user;
          profile.hidden=false;
          profile.innerHTML='<button class="lunar-mini-profile-close" type="button" aria-label="Close"><i class="fa-solid fa-xmark"></i></button><div class="lunar-mini-profile-avatar">'+avatar(u)+'</div><strong>'+escapeHtml(u.displayName||u.username)+'</strong><span class="lunar-mini-profile-username">@'+escapeHtml(u.username)+'</span><span class="lunar-mini-profile-status">'+(u.isOnline?"Online":escapeHtml(u.status||"Offline"))+'</span><p>'+escapeHtml(u.bio||"No bio yet.")+'</p><small>'+(u.createdAt?"Member since "+new Date(u.createdAt).toLocaleDateString([],{month:"short",year:"numeric"}):"")+'</small><div class="lunar-mini-profile-roles">'+(u.roles||[]).map(role=>"<span>"+escapeHtml(role)+"</span>").join("")+'</div>';
          profile.querySelector(".lunar-mini-profile-close").onclick=()=>{profile.hidden=true};
        }catch(error){profile.hidden=true}
      };

      const loadReports=async()=>{
        try{
          const response=await fetch("/api/reports",{credentials:"same-origin",cache:"no-store"});
          const data=await response.json();
          if(!response.ok)throw new Error(data.error||"Unable to load reports.");
          const reports=Array.isArray(data.reports)?data.reports:[];
          const unread=Number(data.stats?.unread||0);
          count.textContent=String(unread);
          count.hidden=unread===0;
          bell.classList.toggle("has-unread",unread>0);
          stats.textContent=(data.stats?.total||reports.length)+" total · "+unread+" new · "+(data.stats?.byType?.bug||0)+" bugs · "+(data.stats?.byType?.game||0)+" game/app · "+(data.stats?.byType?.feature||0)+" features";
          list.innerHTML=reports.length?reports.map(report=>{
            const r=report.reporter||{};
            const date=report.createdAt?new Date(report.createdAt):null;
            return '<article class="lunar-report-item '+escapeHtml(report.status||"new")+'" data-report-id="'+escapeHtml(report.id)+'"><div class="lunar-report-item-head"><button type="button" class="lunar-report-person" data-lunar-profile="'+escapeHtml(r.username||"")+'"><span class="lunar-report-avatar">'+avatar(r)+'</span><span><strong>'+escapeHtml(r.displayName||r.username||"Unknown")+'</strong><small>@'+escapeHtml(r.username||"unknown")+'</small></span></button><time>'+escapeHtml(date?date.toLocaleString([],{month:"short",day:"numeric",hour:"numeric",minute:"2-digit"}):"")+'</time></div><div class="lunar-report-type"><i class="fa-solid '+(report.type==="bug"?"fa-bug":report.type==="game"?"fa-gamepad":"fa-lightbulb")+'"></i><strong>'+escapeHtml(report.subject)+'</strong>'+(report.gameApp?'<span> · '+escapeHtml(report.gameApp)+'</span>':"")+'</div>'+(report.gameLink?'<a class="lunar-report-game-link" href="'+escapeHtml(report.gameLink)+'" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-arrow-up-right-from-square"></i> '+escapeHtml(report.gameLink)+'</a>':"")+'<p>'+escapeHtml(report.message||(report.type==="game"?"No additional details provided.":""))+'</p><div class="lunar-report-meta"><span>'+escapeHtml(report.page||"Unknown page")+'</span><span>'+escapeHtml(report.viewport||"")+'</span><button type="button" data-report-status="'+escapeHtml(report.id)+'" data-status="'+(report.status==="resolved"?"new":"resolved")+'">'+(report.status==="resolved"?"Reopen":"Resolve")+'</button></div></article>';
          }).join(""):'<div class="lunar-report-empty"><i class="fa-regular fa-flag"></i><strong>No reports yet</strong><span>New reports will appear here.</span></div>';
          list.querySelectorAll("[data-lunar-profile]").forEach(el=>el.addEventListener("click",async e=>{e.stopPropagation();await openMiniProfile(el.dataset.lunarProfile);}));
        }catch(error){
          stats.textContent=error.message;
          list.innerHTML='<div class="lunar-report-empty">Unable to load reports.</div>';
        }
      };
      const openReportCenter = async () => {
        panel.hidden = false;
        panel.removeAttribute("hidden");
        panel.setAttribute("aria-hidden", "false");
        panel.style.display = "grid";
        document.body.classList.add("lunar-report-center-open");
        await loadReports();
      };
      const closeReportCenter = () => {
        panel.hidden = true;
        panel.setAttribute("aria-hidden", "true");
        panel.style.display = "none";
        profile.hidden = true;
        document.body.classList.remove("lunar-report-center-open");
      };
      bell.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        openReportCenter();
      });
      panel.querySelectorAll("[data-report-center-close]").forEach(el => el.addEventListener("click", event => {
        event.preventDefault();
        event.stopPropagation();
        closeReportCenter();
      }));
      document.addEventListener("click", event => {
        const reportButton = event.target.closest?.(".lunar-report-notifications");
        if (!reportButton || !document.body.contains(reportButton)) return;
        event.preventDefault();
        event.stopPropagation();
        openReportCenter();
      }, true);
      list.addEventListener("click",async e=>{
        const statusButton=e.target.closest("[data-report-status]");
        if(!statusButton)return;
        await fetch("/api/reports/"+encodeURIComponent(statusButton.dataset.reportStatus),{method:"PATCH",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({status:statusButton.dataset.status})});
        await loadReports();
      });
      loadReports();
      window.setInterval(loadReports,15000);
    };

    buildNav();
    const currentUserPromise = fetch('/api/auth/me', { credentials:'same-origin', cache:'no-store' }).then(r=>r.ok?r.json():null).catch(()=>null);
    currentUserPromise.then(data=>setupReportNotifications(document.querySelector('.nav-bar'), data?.user));
    loadChatFixes();
  };

  const boot = async () => {
    // Account settings are authoritative, so the Old/New mode remains
    // consistent after switching accounts or opening the site elsewhere.
    if (typeof store.loadAccountSettings === "function") {
      try { await store.loadAccountSettings(); } catch {}
    }
    start();
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();

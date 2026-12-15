(() => {
  "use strict";
  if (window.__lunarThemeStudioReady) return;
  window.__lunarThemeStudioReady = true;
  const ACTIVE="lunarStudioTheme", SAVED="lunarCustomThemes";
  const keys=["background","surface","card","tile","text","muted","faint","accent","accentHover","button","buttonHover","border","nav"];
  const raw=[
    ["lunar-glass","Lunar Glass","Glass","glass","Deep navy with a soft violet glow.",["#080c16","#111827","#151e2d","#1a2638","#f4f6ff","#aab4c7","#758198","#9485ff","#b7adff","#222e43","#30415c","#344157","#0b1120"]],
    ["midnight","Midnight","Solid","solid","Restrained graphite for focused browsing.",["#090b10","#11141b","#151922","#1b202b","#f1f3f8","#a1a8b6","#697181","#8597ff","#aab6ff","#232936","#30394b","#333b4b","#0d1119"]],
    ["ultraviolet","Ultraviolet","Neon","neon","Electric violet accents and deep indigo.",["#0a0718","#15102a","#1d1635","#281d45","#f8f3ff","#c0b4da","#82749e","#b47aff","#d0a5ff","#38245a","#4b3075","#594078","#100b20"]],
    ["ocean-glass","Ocean Glass","Glass","glass","Cool teal over a deep ocean base.",["#06171d","#0b242d","#10303a","#153b48","#eaffff","#a7c9d0","#6e969f","#55d6df","#8beaf0","#1a4652","#235b68","#2e6570","#081d25"]],
    ["cherry-noir","Cherry Noir","Pastel","glass","Muted rose over dark plum surfaces.",["#180a14","#25121e","#2e1928","#3a2031","#fff1f6","#d0afbc","#987786","#ed83ad","#ffb0ca","#4b263d","#60314d","#704057","#1d0d19"]],
    ["evergreen","Evergreen","Minimal","solid","Quiet forest greens and warm neutrals.",["#0b1511","#14211a","#192a21","#20362a","#eff8f0","#b3c7b6","#7d9882","#9acb8f","#c0e2b7","#294333","#365640","#405e49","#101b15"]],
    ["soft-lavender","Soft Lavender","Pastel","glass","Soft lilac surfaces and gentle contrast.",["#171522","#211e30","#29263a","#343047","#f7f2ff","#c5bad8","#8e829f","#c5a9f5","#dfcaff","#403751","#504362","#625375","#1d1a2a"]],
    ["slate-minimal","Slate Minimal","Minimal","solid","Graphite tones with cool blue accents.",["#141923","#1c2430","#222c39","#2a3645","#f2f5fa","#b1bdcc","#7d8999","#89a9d8","#b0c7eb","#344357","#42546b","#4c5b6e","#19212b"]],
    ["high-contrast","High Contrast","Contrast","solid","Crisp black surfaces and bright controls.",["#000000","#080808","#111111","#181818","#ffffff","#e2e2e2","#b5b5b5","#ffffff","#d8d8d8","#252525","#353535","#737373","#050505"]],
    ["cloud-light","Cloud Light","Minimal","minimal","Bright neutral surfaces and indigo controls.",["#f1f4f9","#ffffff","#ffffff","#e7ecf4","#192333","#526174","#7b8799","#6259d8","#4c43bc","#dce3ed","#cbd5e3","#c7d0de","#ffffff"]],
    ["cat-mocha","Cat Mocha","Glass","glass","Warm cocoa with peach-lavender highlights.",["#17131d","#211b28","#2a2332","#352c3d","#f5edf5","#c4b5c6","#8c7b8f","#d6a5bd","#edc2d4","#45374b","#59445f","#69546c","#1d1724"]],
    ["amber-terminal","Amber Terminal","Neon","neon","Warm amber on deep charcoal.",["#12100a","#1c1910","#252014","#31291a","#fff8e6","#d0c19d","#8f805e","#e8b85f","#ffd487","#4a391d","#634a23","#745b2d","#17130c"]]
  ];
  const presets=raw.map(([id,name,category,style,desc,values])=>({id,name,category,style,desc,v:Object.fromEntries(keys.map((k,i)=>[k,values[i]]))}));
  const categories=["All","Glass","Solid","Neon","Minimal","Pastel","Contrast"];
  let current=null,custom=[],section,grid,filter="All",inputs={};
  const clone=x=>JSON.parse(JSON.stringify(x));
  const parse=(v,f)=>{try{return JSON.parse(v||"")||f}catch{return f}};
  const getPreset=id=>presets.find(x=>x.id===id)||custom.find(x=>x.id===id);
  const announce=m=>window.dispatchEvent(new CustomEvent("lunar:toast",{detail:m}));
  function vars(v){
    return {
      "--background":v.background,"--surface":v.surface,"--surface-card":v.card,"--surface-tile":v.tile,
      "--surface-raised":v.tile,"--surface-overlay":v.surface,"--surface-input":v.surface,
      "--surface-button":v.button,"--surface-button-hover":v.buttonHover,"--surface-hover":v.buttonHover,
      "--surface-active":v.buttonHover,"--surface-nav":v.nav,"--surface-nav-active":v.button,
      "--border":v.border,"--border-subtle":v.border,"--border-strong":v.accent,
      "--text":v.text,"--text-muted":v.muted,"--text-faint":v.faint,
      "--accent":v.accent,"--accent-hover":v.accentHover,"--accent-text":contrastText(v.accent),
      "--toggle-on":v.accent,"--toggle-off":v.button,"--toggle-knob":"#ffffff",
      "--tab":v.surface,"--tab-active":v.button,"--tab-hover":v.buttonHover,"--tab-border":v.border
    };
  }
  function contrastText(hex){
    const value=String(hex||"#ffffff").replace("#","");
    if(!/^[0-9a-f]{6}$/i.test(value))return "#ffffff";
    const parts=[0,2,4].map(i=>parseInt(value.slice(i,i+2),16)/255).map(c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4));
    const luminance=.2126*parts[0]+.7152*parts[1]+.0722*parts[2];
    return luminance>.42?"#11131a":"#ffffff";
  }
  function apply(theme,persist){
    if(!theme?.v)return;
    current=clone(theme);
    const root=document.documentElement;
    root.dataset.lunarThemeStyle=theme.style||"solid";
    root.dataset.lunarThemeStudio=theme.id||"custom";
    Object.entries(vars(theme.v)).forEach(([k,v])=>root.style.setProperty(k,v));
    root.style.setProperty("--lg-bg",theme.v.background);
    root.style.setProperty("--lg-bg-2",theme.v.background);
    root.style.setProperty("--lg-text",theme.v.text);
    root.style.setProperty("--lg-muted",theme.v.muted);
    root.style.setProperty("--lg-faint",theme.v.faint);
    root.style.setProperty("--lg-surface-3",theme.v.surface);
    root.style.setProperty("--lg-surface",theme.v.card);
    root.style.setProperty("--lg-surface-2",theme.v.tile);
    root.style.setProperty("--lg-border",theme.v.border);
    root.style.setProperty("--lg-border-strong",theme.v.accent);
    root.style.setProperty("--lg-accent",theme.v.accent);
    root.style.setProperty("--lg-accent-2",theme.v.accentHover);
    root.style.setProperty("--lg-glow",theme.v.accent+"55");
    root.style.setProperty("background",theme.v.background,"important");
    if(document.body)document.body.style.setProperty("color",theme.v.text,"important");
    refreshPreview();refreshSelected();syncColorInputs();
    if(persist&&window.store){store.set(ACTIVE,JSON.stringify(theme));}
  }
  function refreshPreview(){
    if(!section||!current)return;
    const p=section.querySelector(".lunar-theme-preview");if(!p)return;
    p.style.background=current.v.background;p.style.color=current.v.text;
    p.querySelector(".lunar-preview-window").style.background=current.v.surface;
    p.querySelector(".lunar-preview-panel").style.cssText="background:"+current.v.card+";border-color:"+current.v.border;
    p.querySelector(".lunar-preview-accent").style.background=current.v.accent;
    p.querySelector(".lunar-preview-copy strong").style.color=current.v.text;
    p.querySelector(".lunar-preview-copy span").style.color=current.v.muted;
    p.querySelector(".lunar-preview-button").style.background=current.v.button;
  }
  function refreshSelected(){
    if(!section)return;
    section.querySelectorAll("[data-theme-id]").forEach(n=>{
      const active=n.dataset.themeId===current?.id;
      n.classList.toggle("is-selected",active);n.setAttribute("aria-pressed",String(active));
    });
  }
  function syncColorInputs(){Object.entries(inputs).forEach(([k,n])=>{if(current?.v?.[k]&&/^#[0-9a-f]{6}$/i.test(current.v[k]))n.value=current.v[k];});}
  function renderCategories(){
    const host=section.querySelector(".lunar-theme-categories");host.replaceChildren();
    categories.forEach(category=>{
      const b=document.createElement("button");b.type="button";b.textContent=category;b.className=category===filter?"is-active":"";
      b.addEventListener("click",()=>{filter=category;renderCategories();renderPresets();});host.appendChild(b);
    });
  }
  function renderPresets(){
    grid.replaceChildren();
    presets.filter(t=>filter==="All"||t.category===filter).forEach(t=>{
      const b=document.createElement("button");b.type="button";b.className="lunar-theme-preset";b.dataset.themeId=t.id;
      b.innerHTML='<span class="lunar-theme-swatches"><i></i><i></i><i></i><i></i></span><strong></strong><small></small>';
      [t.v.background,t.v.surface,t.v.accent,t.v.text].forEach((c,i)=>b.querySelectorAll("i")[i].style.background=c);
      b.querySelector("strong").textContent=t.name;b.querySelector("small").textContent=t.desc;
      b.addEventListener("click",()=>{apply(t,true);announce(t.name+" theme applied");});
      grid.appendChild(b);
    });refreshSelected();
  }
  function renderSaved(){
    const host=section.querySelector(".lunar-theme-saved");host.replaceChildren();
    if(!custom.length){const p=document.createElement("p");p.className="lunar-theme-empty";p.textContent="Your saved custom themes will appear here.";host.appendChild(p);return;}
    custom.forEach(t=>{
      const row=document.createElement("div");row.className="lunar-theme-saved-item";
      const a=document.createElement("button");a.type="button";a.className="lunar-theme-saved-apply";
      const sw=document.createElement("i");sw.style.background=t.v.accent;const name=document.createElement("strong");name.textContent=t.name;a.append(sw,name);a.addEventListener("click",()=>apply(t,true));
      const del=document.createElement("button");del.type="button";del.className="lunar-theme-saved-delete";del.setAttribute("aria-label","Delete "+t.name);del.innerHTML='<i class="fa-solid fa-trash"></i>';
      del.addEventListener("click",()=>{custom=custom.filter(x=>x.id!==t.id);store.set(SAVED,JSON.stringify(custom));renderSaved();});
      row.append(a,del);host.appendChild(row);
    });
  }
  function buildSection(){
    const container=document.querySelector(".settings-container");if(!container||container.querySelector("#lunar-theme-studio"))return;
    section=document.createElement("section");section.id="lunar-theme-studio";section.className="settings-card lunar-theme-studio";
    section.innerHTML=
      '<div class="lunar-theme-heading"><div><span class="lunar-theme-kicker">LUNAR APPEARANCE</span><h2>Themes</h2><p>Choose a preset or tune the colors to make Lunar feel like yours.</p></div></div>'+
      '<div class="lunar-theme-categories"></div><div class="lunar-theme-grid"></div>'+
      '<div class="lunar-theme-lower"><div class="lunar-theme-preview-wrap"><h3>Preview</h3><div class="lunar-theme-preview"><div class="lunar-preview-window"><div class="lunar-preview-dots"><i></i><i></i><i></i></div><div class="lunar-preview-panel"><div class="lunar-preview-copy"><strong>Lunar Proxy</strong><span>Search or enter a URL</span></div><div class="lunar-preview-accent"></div><div class="lunar-preview-button">Explore</div></div></div></div></div>'+
      '<div class="lunar-theme-custom"><h3>Custom colors</h3><p>Changes preview immediately. Save them as a reusable theme.</p><div class="lunar-theme-color-grid"></div><div class="lunar-theme-save-row"><input type="text" maxlength="32" class="lunar-theme-name" placeholder="Name your custom theme"><button type="button" class="lunar-theme-save"><i class="fa-solid fa-bookmark"></i> Save custom theme</button></div></div></div>'+
      '<div class="lunar-theme-saved-wrap"><h3>Saved custom themes</h3><div class="lunar-theme-saved"></div></div>';
    const legacy=document.getElementById("legacy-theme-selector")?.closest(".settings-card");
    container.insertBefore(section,legacy||container.firstChild);
    grid=section.querySelector(".lunar-theme-grid");
    const labels={background:"Background",surface:"Surfaces",card:"Cards",tile:"Raised",text:"Text",muted:"Muted text",faint:"Faint text",accent:"Accent",accentHover:"Accent hover",button:"Buttons",buttonHover:"Button hover",border:"Borders",nav:"Navigation"};
    const host=section.querySelector(".lunar-theme-color-grid");
    Object.entries(labels).forEach(([key,label])=>{
      const wrap=document.createElement("label");wrap.className="lunar-theme-color";const span=document.createElement("span");span.textContent=label;
      const input=document.createElement("input");input.type="color";input.value=current.v[key];inputs[key]=input;
      input.addEventListener("input",()=>{const draft=clone(current);draft.id="custom-preview";draft.name="Custom preview";draft.style="glass";Object.entries(inputs).forEach(([k,n])=>draft.v[k]=n.value);current=draft;apply(draft,false);});
      wrap.append(span,input);host.appendChild(wrap);
    });
    section.querySelector(".lunar-theme-save").addEventListener("click",()=>{
      const name=section.querySelector(".lunar-theme-name").value.trim().slice(0,32);
      if(!name){section.querySelector(".lunar-theme-name").focus();announce("Name your custom theme first.");return;}
      const theme=clone(current);theme.id="custom-"+Date.now().toString(36);theme.name=name;theme.category="Custom";theme.style="glass";
      custom=[theme,...custom].slice(0,12);store.set(SAVED,JSON.stringify(custom));apply(theme,true);renderSaved();announce(name+" saved");
    });
    renderCategories();renderPresets();renderSaved();
  }
  async function init(){
    if(window.__lunarAccountSettingsPromise){try{await window.__lunarAccountSettingsPromise;}catch{}}
    else if(window.store&&typeof store.loadAccountSettings==="function"){try{await store.loadAccountSettings();}catch{}}
    const savedCustom=parse(store?.get(SAVED),[]);custom=Array.isArray(savedCustom)?savedCustom.filter(t=>t&&t.id&&t.v).slice(0,12):[];
    const saved=parse(store?.get(ACTIVE),null);apply(saved?.v?saved:presets[0],false);
    if(location.pathname.replace(/\/+$/,"")==="/settings")buildSection();
  }
  window.lunarThemeStudio={presets:presets.map(({id,name,category,style,desc})=>({id,name,category,style,desc})),getCurrent:()=>current?clone(current):null,applyPreset:id=>{const t=getPreset(id);if(t)apply(t,true);}};
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})();
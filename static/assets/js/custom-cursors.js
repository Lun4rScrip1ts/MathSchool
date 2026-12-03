(function(){
"use strict";
if(window.__lunarCustomCursorsInitialized)return;
window.__lunarCustomCursorsInitialized=true;
const DB="lunar-custom-cursors",TABLE="presets",TYPES=["pointer","hover","text"],LIMIT=180*1024,CLOUD_KEY="lunarCustomCursorPresets",CLOUD_LIMIT=19000;
let dbPromise;
function db(){if(dbPromise)return dbPromise;dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(TABLE))r.result.createObjectStore(TABLE,{keyPath:"name"});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return dbPromise;}
function req(mode,fn){return db().then(d=>new Promise((resolve,reject)=>{const r=fn(d.transaction(TABLE,mode).objectStore(TABLE));r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}));}
const all=()=>req("readonly",s=>s.getAll()),get=n=>req("readonly",s=>s.get(n)),put=v=>req("readwrite",s=>s.put(v)),del=n=>req("readwrite",s=>s.delete(n));
function read(file){return new Promise((resolve,reject)=>{const ext=(file.name.split(".").pop()||"").toLowerCase();if(file.size>LIMIT)return reject(Error("Each cursor file must be 180 KB or smaller."));if(!["png","jpg","jpeg","gif","webp","svg"].includes(ext))return reject(Error("Chrome custom cursors need PNG, JPG, GIF, WEBP, or SVG. CUR/ANI files can be saved, but Chrome cannot reliably apply them through CSS."));const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement("canvas");canvas.width=32;canvas.height=32;const ctx=canvas.getContext("2d");const scale=Math.min(32/img.naturalWidth,32/img.naturalHeight);const w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale));ctx.clearRect(0,0,32,32);ctx.drawImage(img,0,0,w,h);resolve({data:canvas.toDataURL("image/png"),name:file.name});};img.onerror=()=>reject(Error("Chrome could not decode that cursor image."));img.src=reader.result;};reader.onerror=()=>reject(Error("Could not read this file."));reader.readAsDataURL(file);});}
function deactivateLegacy(){try{document.getElementById("pointer-canvas")?.remove();["lunar-comet-cursor","lunar-spark-cursor","lunar-crosshair-cursor","lunar-soft-glow-cursor","lunar-ring-cursor","rainbow-trail-cursor","blue-orbs-glow","blue-orbs-core","lunar-triangular-cursor"].forEach(id=>document.getElementById(id)?.remove());document.body.className=document.body.className.split(/\s+/).filter(name=>!(name.startsWith("lunar-")&&name.includes("cursor"))).join(" ");document.documentElement.classList.remove("lunar-pointer-active","lunar-triangular-cursor-active");}catch{}}
function deactivateCustom(){const style=document.getElementById("lunar-custom-cursor-style");if(style)style.remove();document.body?.classList.remove("lunar-user-cursor-active");all().then(items=>items.forEach(item=>{if(item.active){item.active=false;put(item);}})).catch(()=>{});}
function apply(c){deactivateLegacy();document.body?.classList.add("lunar-user-cursor-active");let style=document.getElementById("lunar-custom-cursor-style");if(!style){style=document.createElement("style");style.id="lunar-custom-cursor-style";document.head.appendChild(style);}const rule=(v,f,h)=>v&&v.data?"url("+JSON.stringify(v.data)+") "+h+", "+f:f;const hx=Math.max(0,Math.min(31,Number(c.hotspotX)||0)),hy=Math.max(0,Math.min(31,Number(c.hotspotY)||0));const p=rule(c.pointer,"auto",hx+" "+hy),h=rule(c.hover,"pointer","0 0"),t=rule(c.text,"text","0 0");style.textContent="html body.lunar-user-cursor-active,html body.lunar-user-cursor-active *{cursor:"+p+"!important}html body.lunar-user-cursor-active a,html body.lunar-user-cursor-active button,html body.lunar-user-cursor-active [role=button],html body.lunar-user-cursor-active summary,html body.lunar-user-cursor-active label[for],html body.lunar-user-cursor-active input[type=button],html body.lunar-user-cursor-active input[type=submit],html body.lunar-user-cursor-active select,html body.lunar-user-cursor-active .key-button,html body.lunar-user-cursor-active .navbar-link{cursor:"+h+"!important}html body.lunar-user-cursor-active input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=file]),html body.lunar-user-cursor-active textarea,html body.lunar-user-cursor-active [contenteditable=true],html body.lunar-user-cursor-active [contenteditable=\"\"]{cursor:"+t+"!important}";}
async function persistCloudPresets(){
  if(!window.store)return false;
  const items=await all();
  const payload=JSON.stringify(items);
  if(payload.length>CLOUD_LIMIT)throw Error("These cursor presets are too large to sync. Use smaller cursor images.");
  window.store.set(CLOUD_KEY,payload);
  if(typeof window.store.flushAccountSettings==="function"){
    const saved=await window.store.flushAccountSettings();
    if(!saved)throw Error("Could not sync cursor presets to your Lunar account. Check your connection and try again.");
  }
  return true;
}
async function hydrateCloudPresets(){
  try{
    if(window.__lunarAccountSettingsPromise)await window.__lunarAccountSettingsPromise;
    const raw=window.store?.get(CLOUD_KEY);
    if(raw){
      const cloud=JSON.parse(raw);
      if(!Array.isArray(cloud))throw Error("Saved cursor data is invalid.");
      const clean=cloud.filter(x=>x&&typeof x.name==="string").slice(0,40);
      const local=await all();
      for(const item of local)await del(item.name);
      for(const item of clean)await put(item);
    }else{
      const local=await all();
      if(local.length)await persistCloudPresets();
    }
  }catch(error){console.warn("[Lunar cursors] Account sync unavailable:",error);}
}
function boot(){all().then(items=>{const a=items.find(x=>x.active);if(a)apply(a);}).catch(()=>{});}
async function init(){const root=document.getElementById("custom-cursor-manager");if(!root||root.dataset.ready)return;root.dataset.ready="1";const $=id=>document.getElementById(id),status=$("cursor-studio-status"),select=$("cursor-preset-select");let draft={pointer:null,hover:null,text:null,hotspotX:0,hotspotY:0};const say=m=>status.textContent=m;const inputs={},labels={};
TYPES.forEach(type=>{inputs[type]=root.querySelector('[data-cursor-file="'+type+'"]');labels[type]=root.querySelector('[data-cursor-file-name="'+type+'"]');inputs[type].addEventListener("change",async()=>{const f=inputs[type].files&&inputs[type].files[0];if(!f)return;try{draft[type]=await read(f);labels[type].textContent=f.name;apply(draft);say(type+" cursor previewed. Save it in a preset to keep it.");}catch(e){say(e.message);inputs[type].value="";}});});
const refresh=async()=>{const items=await all();select.innerHTML="";if(!items.length){select.add(new Option("No saved presets",""));return;}items.sort((a,b)=>a.name.localeCompare(b.name)).forEach(x=>select.add(new Option(x.name,x.name)));const active=items.find(x=>x.active);if(active)select.value=active.name;};
$("cursor-hotspot-x").addEventListener("input",e=>{draft.hotspotX=e.target.value;apply(draft);});$("cursor-hotspot-y").addEventListener("input",e=>{draft.hotspotY=e.target.value;apply(draft);});
$("cursor-preset-save").addEventListener("click",async()=>{const name=$("cursor-preset-name").value.trim();if(!name)return say("Enter a preset name first.");try{const items=await all();for(const x of items)if(x.active){x.active=false;await put(x);}await put({name,pointer:draft.pointer,hover:draft.hover,text:draft.text,hotspotX:draft.hotspotX,hotspotY:draft.hotspotY,active:true,updatedAt:Date.now()});await refresh();select.value=name;await persistCloudPresets();say('Saved "'+name+'" and synced it to your Lunar account.');}catch(e){say("Could not save preset: "+e.message);}});
$("cursor-preset-load").addEventListener("click",async()=>{if(!select.value)return say("Choose a preset first.");const x=await get(select.value);if(!x)return say("Preset not found.");draft={pointer:x.pointer||null,hover:x.hover||null,text:x.text||null,hotspotX:x.hotspotX||0,hotspotY:x.hotspotY||0};$("cursor-hotspot-x").value=draft.hotspotX;$("cursor-hotspot-y").value=draft.hotspotY;TYPES.forEach(t=>labels[t].textContent=draft[t]?draft[t].name:"No custom file selected");apply(draft);const items=await all();for(const item of items){item.active=item.name===x.name;await put(item);}await persistCloudPresets();say('Opened "'+x.name+'". It is active on your Lunar account.');});
$("cursor-preset-delete").addEventListener("click",async()=>{if(!select.value)return say("Choose a preset first.");await del(select.value);await refresh();await persistCloudPresets();say("Preset deleted from your account.");});
$("cursor-preset-clear").addEventListener("click",async()=>{draft={pointer:null,hover:null,text:null,hotspotX:0,hotspotY:0};apply(draft);TYPES.forEach(t=>{labels[t].textContent="No custom file selected";inputs[t].value="";});const items=await all();for(const x of items){x.active=false;await put(x);}await persistCloudPresets();say("Custom cursors cleared. Saved presets remain available on your account.");});
refresh().then(async()=>{const items=await all(),a=items.find(x=>x.active);if(a){draft={pointer:a.pointer||null,hover:a.hover||null,text:a.text||null,hotspotX:a.hotspotX||0,hotspotY:a.hotspotY||0};select.value=a.name;$("cursor-hotspot-x").value=draft.hotspotX;$("cursor-hotspot-y").value=draft.hotspotY;TYPES.forEach(t=>labels[t].textContent=draft[t]?draft[t].name:"No custom file selected");}}).catch(e=>say(e.message));}
window.LunarCustomCursors={apply:apply,init:init,deactivate:deactivateCustom,applySaved:boot};
window.addEventListener("pageshow",()=>{if(window.__lunarCloudCursorReady)boot();});
async function startCursorSystem(){
  try{
    if(window.__lunarAccountSettingsPromise)await window.__lunarAccountSettingsPromise;
    await hydrateCloudPresets();
    window.__lunarCloudCursorReady=true;
  }catch(error){console.warn("[Lunar cursors] Could not load account presets:",error);}
  boot();
  init();
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",startCursorSystem,{once:true});else startCursorSystem();
})();
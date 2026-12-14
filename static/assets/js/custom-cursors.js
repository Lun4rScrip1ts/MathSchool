(function(){
"use strict";
if(window.__lunarCustomCursorsInitialized)return;
window.__lunarCustomCursorsInitialized=true;
const DB="lunar-custom-cursors",TABLE="presets",TYPES=["pointer","hover","text"],LIMIT=180*1024,CLOUD_KEY="lunarCustomCursorPresets",CLOUD_LIMIT=19000;
let dbPromise;
function db(){if(dbPromise)return dbPromise;dbPromise=new Promise((resolve,reject)=>{const r=indexedDB.open(DB,1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(TABLE))r.result.createObjectStore(TABLE,{keyPath:"name"});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});return dbPromise;}
function req(mode,fn){return db().then(d=>new Promise((resolve,reject)=>{const r=fn(d.transaction(TABLE,mode).objectStore(TABLE));r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}));}
const all=()=>req("readonly",s=>s.getAll()),get=n=>req("readonly",s=>s.get(n)),put=v=>req("readwrite",s=>s.put(v)),del=n=>req("readwrite",s=>s.delete(n));
function chunkList(view,start,end){const out=[];let p=start;while(p+8<=end){const id=String.fromCharCode(...new Uint8Array(view.buffer,view.byteOffset+p,4));const size=view.getUint32(p+4,true);const data=p+8;if(data+size>end)throw Error("This cursor file is damaged.");out.push({id,data,size});p=data+size+(size&1);}return out;}
async function extractAniFrames(buffer){const view=new DataView(buffer);if(view.byteLength<12||String.fromCharCode(...new Uint8Array(buffer,0,4))!=="RIFF"||String.fromCharCode(...new Uint8Array(buffer,8,4))!=="ACON")throw Error("This is not a valid Windows animated cursor (ANI) file.");const chunks=chunkList(view,12,Math.min(view.byteLength,view.getUint32(4,true)+8));let frameChunks=[],rates=[],sequence=[],header=null;for(const c of chunks){if(c.id==="anih"&&c.size>=36){header={frames:view.getUint32(c.data+4,true),steps:view.getUint32(c.data+8,true),defaultRate:view.getUint32(c.data+28,true)};}else if(c.id==="rate"&&c.size>=4){for(let p=c.data;p+4<=c.data+c.size;p+=4)rates.push(view.getUint32(p,true));}else if(c.id==="seq "&&c.size>=4){for(let p=c.data;p+4<=c.data+c.size;p+=4)sequence.push(view.getUint32(p,true));}else if(c.id==="LIST"&&c.size>=4&&String.fromCharCode(...new Uint8Array(buffer,c.data,4))==="fram"){frameChunks=chunkList(view,c.data+4,c.data+c.size).filter(x=>x.id==="icon");}}if(!frameChunks.length)throw Error("No animation frames were found in this ANI file.");const decoded=await Promise.all(frameChunks.slice(0,20).map((c,i)=>decodeCurToPng(buffer.slice(c.data,c.data+c.size),"frame-"+i+".cur")));const order=(sequence.length?sequence:decoded.map((_,i)=>i)).filter(i=>i<decoded.length);const frames=order.map(i=>decoded[i]);if(!frames.length)throw Error("The ANI file did not contain any usable cursor frames.");const defaultRate=header?.defaultRate||6;const durations=order.map((_,i)=>Math.max(40,Math.min(1000,((rates[i]||defaultRate)||6)*1000/60)));return{frames,durations};}
async function decodeCurToPng(curBuffer,fileName){const v=new DataView(curBuffer);if(v.byteLength<22||v.getUint16(0,true)!==0||![1,2].includes(v.getUint16(2,true))||v.getUint16(4,true)<1)throw Error("This cursor frame is not valid.");const isCur=v.getUint16(2,true)===2,hotspotX=isCur?v.getUint16(10,true):0,hotspotY=isCur?v.getUint16(12,true):0,bytes=v.getUint32(14,true),offset=v.getUint32(18,true);if(offset>v.byteLength||bytes>v.byteLength-offset)throw Error("The cursor image data is incomplete.");const pngSignature=[137,80,78,71,13,10,26,10],isPng=offset+8<=v.byteLength&&pngSignature.every((n,i)=>v.getUint8(offset+i)===n);let sourceCanvas;if(isPng){const blob=new Blob([curBuffer.slice(offset,offset+bytes)],{type:"image/png"});let bitmap;try{bitmap=await createImageBitmap(blob);}catch{throw Error("Chrome could not decode a PNG frame inside this ANI cursor.");}sourceCanvas=document.createElement("canvas");sourceCanvas.width=bitmap.width;sourceCanvas.height=bitmap.height;sourceCanvas.getContext("2d").drawImage(bitmap,0,0);bitmap.close?.();}else{if(offset+40>v.byteLength)throw Error("This cursor frame is incomplete.");const dibHeader=v.getUint32(offset,true),width=v.getInt32(offset+4,true),rawHeight=v.getInt32(offset+8,true),planes=v.getUint16(offset+12,true),bpp=v.getUint16(offset+14,true),compression=v.getUint32(offset+16,true),used=v.getUint32(offset+32,true);const height=Math.floor(Math.abs(rawHeight)/(isCur?2:1));if(dibHeader<40||width<1||height<1||width>256||height>256||planes!==1||compression!==0||![8,24,32].includes(bpp))throw Error("This ANI uses a compressed cursor frame that Lunar cannot decode yet. Try exporting the cursor as a standard .ani or .cur file.");const paletteCount=bpp===8?(used||256):0,paletteStart=offset+dibHeader,pixelStart=paletteStart+paletteCount*4,stride=Math.floor((width*bpp+31)/32)*4,maskStride=Math.floor((width+31)/32)*4,maskStart=pixelStart+stride*height;if(maskStart+maskStride*height>offset+bytes)throw Error("The cursor frame is incomplete.");sourceCanvas=document.createElement("canvas");sourceCanvas.width=width;sourceCanvas.height=height;const ctx=sourceCanvas.getContext("2d",{willReadFrequently:true}),image=ctx.createImageData(width,height);for(let y=0;y<height;y++){const sy=rawHeight>0?height-1-y:y;for(let x=0;x<width;x++){const i=(y*width+x)*4,src=pixelStart+sy*stride+x*(bpp/8);let rr,gg,bb,aa=255;if(bpp===8){const pi=v.getUint8(src),po=paletteStart+pi*4;if(po+4>pixelStart)throw Error("Cursor palette is invalid.");bb=v.getUint8(po);gg=v.getUint8(po+1);rr=v.getUint8(po+2);const pa=v.getUint8(po+3);if(pa)aa=pa;}else{bb=v.getUint8(src);gg=v.getUint8(src+1);rr=v.getUint8(src+2);if(bpp===32){const pa=v.getUint8(src+3);if(pa)aa=pa;}}const maskByte=v.getUint8(maskStart+sy*maskStride+(x>>3));if(maskByte&(0x80>>(x&7)))aa=0;image.data[i]=rr;image.data[i+1]=gg;image.data[i+2]=bb;image.data[i+3]=aa;}}ctx.putImageData(image,0,0);}const out=document.createElement("canvas");out.width=32;out.height=32;const octx=out.getContext("2d"),scale=Math.min(32/sourceCanvas.width,32/sourceCanvas.height),w=Math.max(1,Math.round(sourceCanvas.width*scale)),h=Math.max(1,Math.round(sourceCanvas.height*scale));octx.clearRect(0,0,32,32);octx.drawImage(sourceCanvas,0,0,w,h);return{data:out.toDataURL("image/png"),name:fileName,hotspotX:Math.min(31,hotspotX),hotspotY:Math.min(31,hotspotY)};}
async function read(file){const ext=(file.name.split(".").pop()||"").toLowerCase();if(file.size>LIMIT)return Promise.reject(Error("Each cursor file must be 180 KB or smaller."));if(ext==="ani"){const ani=await extractAniFrames(await file.arrayBuffer());const first=ani.frames[0];return{...first,name:file.name,frames:ani.frames,durations:ani.durations,format:"animated",note:"Animated ANI cursor loaded. Animation is rendered inside Lunar Proxy only."};}if(ext==="cur"){const result=await decodeCurToPng(await file.arrayBuffer(),file.name);return{...result,format:"static"};}if(!["png","jpg","jpeg","gif","webp","svg"].includes(ext))throw Error("Use ANI, CUR, PNG, JPG, GIF, WEBP, or SVG cursor files.");return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>{const img=new Image();img.onload=()=>{const canvas=document.createElement("canvas");canvas.width=32;canvas.height=32;const ctx=canvas.getContext("2d");const scale=Math.min(32/img.naturalWidth,32/img.naturalHeight);const w=Math.max(1,Math.round(img.naturalWidth*scale)),h=Math.max(1,Math.round(img.naturalHeight*scale));ctx.clearRect(0,0,32,32);ctx.drawImage(img,0,0,w,h);resolve({data:canvas.toDataURL("image/png"),name:file.name});};img.onerror=()=>reject(Error("Chrome could not decode that cursor image."));img.src=reader.result;};reader.onerror=()=>reject(Error("Could not read this file."));reader.readAsDataURL(file);});}
function deactivateLegacy(){try{document.getElementById("pointer-canvas")?.remove();["lunar-comet-cursor","lunar-spark-cursor","lunar-crosshair-cursor","lunar-soft-glow-cursor","lunar-ring-cursor","rainbow-trail-cursor","blue-orbs-glow","blue-orbs-core","lunar-triangular-cursor"].forEach(id=>document.getElementById(id)?.remove());document.body.className=document.body.className.split(/\s+/).filter(name=>!(name.startsWith("lunar-")&&name.includes("cursor"))).join(" ");document.documentElement.classList.remove("lunar-pointer-active","lunar-triangular-cursor-active");}catch{}}
function deactivateCustom(){const style=document.getElementById("lunar-custom-cursor-style");if(style)style.remove();if(overlay)overlay.remove();overlay=null;overlayState.cursors=null;document.body?.classList.remove("lunar-user-cursor-active");all().then(items=>items.forEach(item=>{if(item.active){item.active=false;put(item);}})).catch(()=>{});}
let overlay=null,overlayStyle=null,overlayState={cursors:null,role:"pointer",x:-100,y:-100,frame:0,frameAt:0,lastRole:"pointer"};
function cursorRole(target){if(!target)return"pointer";if(target.closest("input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=file]),textarea,[contenteditable=true],[contenteditable=\\"\\"]"))return"text";if(target.closest("a,button,[role=button],summary,label[for],select,input[type=button],input[type=submit],.key-button,.navbar-link"))return"hover";return"pointer";}
function animatedCursorFrame(cursor,now){if(!cursor)return null;const frames=cursor.frames;if(!Array.isArray(frames)||!frames.length)return cursor;let total=0;const durations=cursor.durations||[];for(let i=0;i<frames.length;i++)total+=durations[i]||100;let t=now%Math.max(1,total);for(let i=0;i<frames.length;i++){const d=durations[i]||100;if(t<d)return frames[i];t-=d;}return frames[0];}
function ensureCursorOverlay(){if(overlay)return;overlay=document.createElement("img");overlay.id="lunar-animated-cursor-overlay";overlay.alt="";overlay.setAttribute("aria-hidden","true");overlay.style.cssText="position:fixed;left:0;top:0;width:32px;height:32px;pointer-events:none;z-index:2147483647;display:none;object-fit:contain;transform:translate3d(-100px,-100px,0);";document.documentElement.appendChild(overlay);document.addEventListener("pointermove",e=>{overlayState.x=e.clientX;overlayState.y=e.clientY;overlayState.role=cursorRole(e.target);},{capture:true,passive:true});document.addEventListener("pointerover",e=>{overlayState.role=cursorRole(e.target);},{capture:true,passive:true});document.addEventListener("pointerout",e=>{if(!e.relatedTarget)overlayState.role="pointer";},{capture:true,passive:true});const tick=now=>{if(overlay&&overlayState.cursors){const role=overlayState.role,c=overlayState.cursors[role]||overlayState.cursors.pointer;const frame=animatedCursorFrame(c,now);if(frame?.data){const src=frame.data;if(overlay.dataset.src!==src){overlay.src=src;overlay.dataset.src=src;}const hx=role==="pointer"?(c.hotspotX??overlayState.cursors.hotspotX??0):0,hy=role==="pointer"?(c.hotspotY??overlayState.cursors.hotspotY??0):0;overlay.style.transform="translate3d("+(overlayState.x-hx)+"px,"+(overlayState.y-hy)+"px,0)";overlay.style.display=overlayState.x<0?"none":"block";}else overlay.style.display="none";}requestAnimationFrame(tick);};requestAnimationFrame(tick);}
function apply(c){deactivateLegacy();const hasAnimation=[c.pointer,c.hover,c.text].some(x=>x&&Array.isArray(x.frames)&&x.frames.length>1);let style=document.getElementById("lunar-custom-cursor-style");if(!style){style=document.createElement("style");style.id="lunar-custom-cursor-style";document.head.appendChild(style);}if(hasAnimation){ensureCursorOverlay();overlayState.cursors={pointer:c.pointer,hover:c.hover,text:c.text,hotspotX:c.hotspotX,hotspotY:c.hotspotY};overlayState.frameAt=0;style.textContent="html body,html body *{cursor:none!important}";return;}if(overlay)overlay.style.display="none";overlayState.cursors=null;document.body?.classList.add("lunar-user-cursor-active");const rule=(v,f,h)=>v&&v.data?"url("+JSON.stringify(v.data)+") "+h+", "+f:f;const hx=Math.max(0,Math.min(31,Number(c.hotspotX)||0)),hy=Math.max(0,Math.min(31,Number(c.hotspotY)||0));const p=rule(c.pointer,"auto",hx+" "+hy),h=c.hover?rule(c.hover,"pointer","0 0"):p,t=c.text?rule(c.text,"text","0 0"):p;style.textContent="html body.lunar-user-cursor-active,html body.lunar-user-cursor-active *{cursor:"+p+"!important}html body.lunar-user-cursor-active a,html body.lunar-user-cursor-active button,html body.lunar-user-cursor-active [role=button],html body.lunar-user-cursor-active summary,html body.lunar-user-cursor-active label[for],html body.lunar-user-cursor-active input[type=button],html body.lunar-user-cursor-active input[type=submit],html body.lunar-user-cursor-active select,html body.lunar-user-cursor-active .key-button,html body.lunar-user-cursor-active .navbar-link{cursor:"+h+"!important}html body.lunar-user-cursor-active input:not([type=button]):not([type=submit]):not([type=checkbox]):not([type=radio]):not([type=file]),html body.lunar-user-cursor-active textarea,html body.lunar-user-cursor-active [contenteditable=true],html body.lunar-user-cursor-active [contenteditable=\\"\\"]{cursor:"+t+"!important}";}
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
async function acceptCursorFile(type,file){if(!file)return;try{draft[type]=await read(file);labels[type].textContent=file.name;labels[type].title=file.name;if(type==="pointer"&&draft[type].hotspotX!==undefined){draft.hotspotX=draft[type].hotspotX;draft.hotspotY=draft[type].hotspotY;$("cursor-hotspot-x").value=draft.hotspotX;$("cursor-hotspot-y").value=draft.hotspotY;}apply(draft);say(draft[type].note||type+" cursor previewed. Save it in a preset to keep it.");}catch(e){say(e.message);inputs[type].value="";}}
TYPES.forEach(type=>{
  inputs[type]=root.querySelector('[data-cursor-file="'+type+'"]');
  labels[type]=root.querySelector('[data-cursor-file-name="'+type+'"]');
  const zone=root.querySelector('[data-cursor-drop="'+type+'"]');
  const browse=zone.querySelector(".cursor-browse-button");
  inputs[type].hidden=true;
  inputs[type].style.display="none";
  inputs[type].addEventListener("change",()=>acceptCursorFile(type,inputs[type].files&&inputs[type].files[0]));
  browse.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();inputs[type].click();});
  zone.addEventListener("click",e=>{if(e.target.closest(".cursor-browse-button"))return;if(e.target===inputs[type])return;inputs[type].click();});
  zone.addEventListener("keydown",e=>{if((e.key==="Enter"||e.key===" ")&&e.target===zone){e.preventDefault();inputs[type].click();}});
  ["dragenter","dragover","dragleave","drop"].forEach(name=>zone.addEventListener(name,e=>{
    e.preventDefault();
    e.stopPropagation();
    if(name==="dragenter"||name==="dragover"){
      zone.classList.add("is-dragging");
      if(e.dataTransfer)e.dataTransfer.dropEffect="copy";
    }else if(name==="dragleave"){
      if(!zone.contains(e.relatedTarget))zone.classList.remove("is-dragging");
    }else{
      zone.classList.remove("is-dragging");
      const files=Array.from(e.dataTransfer&&e.dataTransfer.files||[]);
      const file=files.find(f=>["ani","cur","png","jpg","jpeg","gif","webp","svg"].includes((f.name.split(".").pop()||"").toLowerCase()));
      if(file)acceptCursorFile(type,file);
      else say(files.length?"That file type is not supported. Use ANI, CUR, PNG, JPG, GIF, WEBP, or SVG.":"The browser did not provide a file. Try dragging the file directly from your Files app.");
    }
  }));
});
function preventOutsideFileNavigation(e){
  if(!e.dataTransfer)return;
  const isFile=Array.from(e.dataTransfer.types||[]).includes("Files")||Array.from(e.dataTransfer.items||[]).some(item=>item.kind==="file");
  if(isFile&&!e.target.closest?.("[data-cursor-drop]"))e.preventDefault();
}
["dragover","drop"].forEach(name=>document.addEventListener(name,preventOutsideFileNavigation));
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
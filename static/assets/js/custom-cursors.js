(function(){
"use strict";
if(window.__lunarCustomCursorsInitialized)return;
window.__lunarCustomCursorsInitialized=true;

const DB="lunar-custom-cursors",TABLE="presets",TYPES=["pointer","hover","text"];
const FILE_LIMIT=2*1024*1024,CLOUD_KEY="lunarCustomCursorPresets",CLOUD_LIMIT=19000;
function openDatabase(){
  return new Promise((resolve,reject)=>{
    let request;
    try{request=indexedDB.open(DB,1);}catch(error){reject(error);return;}
    request.onupgradeneeded=()=>{
      const database=request.result;
      if(!database.objectStoreNames.contains(TABLE))database.createObjectStore(TABLE,{keyPath:"name"});
    };
    request.onsuccess=()=>{
      const database=request.result;
      database.onversionchange=()=>{try{database.close();}catch{}};
      resolve(database);
    };
    request.onerror=()=>reject(request.error||new Error("Could not open cursor storage."));
    request.onblocked=()=>reject(new Error("Cursor storage is busy in another tab. Close the other Lunar tab and retry."));
  });
}
function storeRequest(mode,callback,attempt){
  const retryCount=attempt||0;
  return openDatabase().then(database=>new Promise((resolve,reject)=>{
    let transaction,request,result,settled=false;
    const finish=(error,value)=>{
      if(settled)return;
      settled=true;
      try{database.close();}catch{}
      if(error){
        const retryable=error.name==="InvalidStateError"||/closing|closed|connection/i.test(error.message||"");
        if(retryable&&retryCount<2)storeRequest(mode,callback,retryCount+1).then(resolve,reject);
        else reject(error);
      }else resolve(value);
    };
    try{
      transaction=database.transaction(TABLE,mode);
      request=callback(transaction.objectStore(TABLE));
    }catch(error){
      finish(error);
      return;
    }
    request.onsuccess=()=>{result=request.result;};
    request.onerror=()=>{};
    transaction.oncomplete=()=>finish(null,result);
    transaction.onerror=()=>finish(transaction.error||request.error||new Error("Cursor storage transaction failed."));
    transaction.onabort=()=>finish(transaction.error||request.error||new Error("Cursor storage transaction was aborted."));
  })).catch(error=>{
    const retryable=error.name==="InvalidStateError"||/closing|closed|connection/i.test(error.message||"");
    if(retryable&&retryCount<2)return storeRequest(mode,callback,retryCount+1);
    throw error;
  });
}
const all=()=>storeRequest("readonly",store=>store.getAll());
const get=name=>storeRequest("readonly",store=>store.get(name));
const put=value=>storeRequest("readwrite",store=>store.put(value));
const del=name=>storeRequest("readwrite",store=>store.delete(name));
function fourCC(view,offset){
  return String.fromCharCode(view.getUint8(offset),view.getUint8(offset+1),view.getUint8(offset+2),view.getUint8(offset+3));
}
function chunks(view,start,end){
  const result=[];
  let offset=start;
  while(offset+8<=end){
    const id=fourCC(view,offset),size=view.getUint32(offset+4,true),data=offset+8;
    if(size>end-data)throw new Error("The ANI file contains an invalid data chunk.");
    result.push({id,data,size});
    offset=data+size+(size&1);
  }
  return result;
}
function toCursor(canvas,name,hotX,hotY){
  const output=document.createElement("canvas");
  output.width=32;output.height=32;
  const context=output.getContext("2d");
  const scale=Math.min(32/canvas.width,32/canvas.height);
  const width=Math.max(1,Math.round(canvas.width*scale));
  const height=Math.max(1,Math.round(canvas.height*scale));
  context.clearRect(0,0,32,32);
  context.drawImage(canvas,0,0,width,height);
  return {data:output.toDataURL("image/png"),name,hotspotX:Math.max(0,Math.min(31,Number(hotX)||0)),hotspotY:Math.max(0,Math.min(31,Number(hotY)||0))};
}

async function decodeIcon(buffer,name){
  const view=new DataView(buffer);
  if(view.byteLength<22||view.getUint16(0,true)!==0)throw new Error("This is not a valid CUR or ICO file.");
  const type=view.getUint16(2,true),count=view.getUint16(4,true);
  if((type!==1&&type!==2)||count<1)throw new Error("Unsupported cursor image header.");
  let chosen=null;
  for(let i=0;i<count;i++){
    const entry=6+i*16;
    if(entry+16>view.byteLength)break;
    const width=view.getUint8(entry)||256,height=view.getUint8(entry+1)||256;
    const bytes=view.getUint32(entry+8,true),offset=view.getUint32(entry+12,true);
    if(!bytes||offset>view.byteLength||bytes>view.byteLength-offset)continue;
    if(!chosen||width*height>chosen.width*chosen.height){
      chosen={width,height,bytes,offset,hotX:type===2?view.getUint16(entry+4,true):0,hotY:type===2?view.getUint16(entry+6,true):0};
    }
  }
  if(!chosen)throw new Error("No readable image was found inside the cursor file.");
  const png=[137,80,78,71,13,10,26,10];
  const isPng=chosen.offset+8<=view.byteLength&&png.every((byte,i)=>view.getUint8(chosen.offset+i)===byte);
  let source;

  if(isPng){
    const blob=new Blob([buffer.slice(chosen.offset,chosen.offset+chosen.bytes)],{type:"image/png"});
    let bitmap;
    try{bitmap=await createImageBitmap(blob);}catch{throw new Error("Chrome could not decode the PNG frame inside this cursor.");}
    source=document.createElement("canvas");
    source.width=bitmap.width;source.height=bitmap.height;
    source.getContext("2d").drawImage(bitmap,0,0);
    if(bitmap.close)bitmap.close();
  }else{
    const base=chosen.offset;
    if(base+40>view.byteLength)throw new Error("The cursor bitmap header is incomplete.");
    const header=view.getUint32(base,true),width=view.getInt32(base+4,true),rawHeight=view.getInt32(base+8,true);
    const planes=view.getUint16(base+12,true),bpp=view.getUint16(base+14,true);
    const compression=view.getUint32(base+16,true),colorsUsed=view.getUint32(base+32,true);
    const height=Math.floor(Math.abs(rawHeight)/2);
    if(header<40||width<1||height<1||width>256||height>256||planes!==1||compression!==0||![1,4,8,24,32].includes(bpp)){
      throw new Error("This cursor uses a compressed bitmap format that Lunar cannot decode.");
    }
    const paletteCount=bpp<=8?(colorsUsed||(1<<bpp)):0;
    const palette=base+header,pixels=palette+paletteCount*4;
    const stride=Math.floor((width*bpp+31)/32)*4,maskStride=Math.floor((width+31)/32)*4;
    const pixelEnd=pixels+stride*height,limit=chosen.offset+chosen.bytes;
    const hasMask=pixelEnd+maskStride*height<=limit;
    if(pixelEnd>limit)throw new Error("The cursor bitmap pixels are incomplete.");
    source=document.createElement("canvas");source.width=width;source.height=height;
    const context=source.getContext("2d",{willReadFrequently:true}),image=context.createImageData(width,height);
    let alphaChannelHasValues=false;
    for(let y=0;y<height;y++){
      const sourceY=rawHeight>0?height-1-y:y;
      for(let x=0;x<width;x++){
        const index=(y*width+x)*4,row=pixels+sourceY*stride;
        let red=0,green=0,blue=0,alpha=255;
        if(bpp<=8){
          let colorIndex=0;
          if(bpp===8)colorIndex=view.getUint8(row+x);
          else if(bpp===4){const packed=view.getUint8(row+Math.floor(x/2));colorIndex=x%2===0?packed>>4:packed&15;}
          else{const packed=view.getUint8(row+Math.floor(x/8));colorIndex=(packed>>(7-x%8))&1;}
          const color=palette+colorIndex*4;
          if(color+4>pixels)throw new Error("The cursor color palette is invalid.");
          blue=view.getUint8(color);green=view.getUint8(color+1);red=view.getUint8(color+2);
          const paletteAlpha=view.getUint8(color+3);if(paletteAlpha)alpha=paletteAlpha;
        }else{
          const sourcePixel=row+x*(bpp/8);
          blue=view.getUint8(sourcePixel);green=view.getUint8(sourcePixel+1);red=view.getUint8(sourcePixel+2);
          if(bpp===32){alpha=view.getUint8(sourcePixel+3);if(alpha)alphaChannelHasValues=true;}
        }
        if(hasMask){
          const mask=view.getUint8(pixelEnd+sourceY*maskStride+Math.floor(x/8));
          if(mask&(0x80>>(x%8)))alpha=0;
        }
        image.data[index]=red;image.data[index+1]=green;image.data[index+2]=blue;image.data[index+3]=alpha;
      }
    }
    if(bpp===32&&!alphaChannelHasValues){
      for(let i=3;i<image.data.length;i+=4)if(!hasMask||image.data[i]!==0)image.data[i]=255;
    }
    context.putImageData(image,0,0);
  }
  return toCursor(source,name,chosen.hotX,chosen.hotY);
}

async function decodeAni(buffer,name){
  const view=new DataView(buffer);
  if(view.byteLength<12||fourCC(view,0)!=="RIFF"||fourCC(view,8)!=="ACON")throw new Error("This is not a valid Windows ANI file.");
  const top=chunks(view,12,Math.min(view.byteLength,view.getUint32(4,true)+8));
  let frameChunks=[],rates=[],sequence=[],header={steps:0,defaultRate:6};
  for(const item of top){
    if(item.id==="anih"&&item.size>=36){
      header={steps:view.getUint32(item.data+8,true),defaultRate:view.getUint32(item.data+28,true)||6};
    }else if(item.id==="rate"){
      for(let p=item.data;p+4<=item.data+item.size;p+=4)rates.push(view.getUint32(p,true));
    }else if(item.id==="seq "){
      for(let p=item.data;p+4<=item.data+item.size;p+=4)sequence.push(view.getUint32(p,true));
    }else if(item.id==="LIST"&&item.size>=4&&fourCC(view,item.data)==="fram"){
      frameChunks=chunks(view,item.data+4,item.data+item.size).filter(part=>part.id==="icon");
    }
  }
  if(!frameChunks.length)throw new Error("No animation frames were found inside this ANI file.");
  const decoded=await Promise.all(frameChunks.slice(0,64).map((part,index)=>decodeIcon(buffer.slice(part.data,part.data+part.size),name+" frame "+(index+1))));
  const order=sequence.length?sequence:Array.from({length:Math.max(1,header.steps||decoded.length)},(_,i)=>i%decoded.length);
  const steps=order.filter(index=>index>=0&&index<decoded.length);
  if(!steps.length)throw new Error("The ANI animation sequence refers to missing frames.");
  return{
    frames:steps.map(index=>decoded[index]),
    durations:steps.map((_,index)=>Math.max(40,Math.min(1000,Math.round((rates[index]||header.defaultRate||6)*1000/60))))
  };
}

async function read(file){
  const extension=(file.name.split(".").pop()||"").toLowerCase();
  if(file.size>FILE_LIMIT)throw new Error("Cursor files must be 2 MB or smaller.");
  if(extension==="ani"){
    const animation=await decodeAni(await file.arrayBuffer(),file.name);
    return {...animation.frames[0],name:file.name,frames:animation.frames,durations:animation.durations,format:"animated",note:"Animated ANI loaded: "+animation.frames.length+" frames. It is playing as your Lunar cursor."};
  }
  if(extension==="cur"||extension==="ico")return {...await decodeIcon(await file.arrayBuffer(),file.name),format:"static"};
  if(!["png","jpg","jpeg","gif","webp","svg"].includes(extension))throw new Error("Use ANI, CUR, ICO, PNG, JPG, GIF, WEBP, or SVG.");
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onerror=()=>reject(new Error("Could not read this cursor file."));
    reader.onload=()=>{
      const image=new Image();
      image.onerror=()=>reject(new Error("Chrome could not decode this image."));
      image.onload=()=>{
        const canvas=document.createElement("canvas");canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
        canvas.getContext("2d").drawImage(image,0,0);
        resolve({...toCursor(canvas,file.name,0,0),format:"static"});
      };
      image.src=reader.result;
    };
    reader.readAsDataURL(file);
  });
}

let overlay=null,activeCursorSet=null,proxyFrameObserver=null;
const proxyFrameBindings=new Map();
const FRAME_STYLE_ID="lunar-custom-cursor-frame-style";
const HIDE_CURSOR_CSS=
  "html:not(#lunar-cursor-never) body:not(#lunar-cursor-never),"+
  "html:not(#lunar-cursor-never) body:not(#lunar-cursor-never) *,"+
  "html:not(#lunar-cursor-never) body:not(#lunar-cursor-never) *::before,"+
  "html:not(#lunar-cursor-never) body:not(#lunar-cursor-never) *::after{cursor:none!important}";
const overlayState={cursors:null,role:"pointer",x:-100,y:-100,currentX:-100,currentY:-100,lastTime:0,lastData:"",smoothingMs:0,sizePx:32};
function cursorRole(target){
  if(!target)return "pointer";
  const element=target.nodeType===1?target:target.parentElement;
  if(!element||!element.closest)return "pointer";
  if(element.closest('input:not([type="button"]):not([type="submit"]):not([type="checkbox"]):not([type="radio"]):not([type="file"]),textarea,[contenteditable="true"],[role="textbox"]'))return "text";
  if(element.closest('a,button,[role="button"],summary,label[for],select,input[type="button"],input[type="submit"],.key-button,.navbar-link'))return "hover";
  return "pointer";
}
function frameFor(cursor,time){
  if(!cursor||!Array.isArray(cursor.frames)||!cursor.frames.length)return cursor;
  const durations=cursor.durations||[];
  const total=cursor.frames.reduce((sum,frame,index)=>sum+(durations[index]||100),0);
  let position=time%Math.max(1,total);
  for(let i=0;i<cursor.frames.length;i++){
    const duration=durations[i]||100;
    if(position<duration)return cursor.frames[i];
    position-=duration;
  }
  return cursor.frames[0];
}
function cleanupProxyFrame(frame){
  const binding=proxyFrameBindings.get(frame);
  if(!binding)return;
  try{binding.win.removeEventListener("pointermove",binding.track,true);}catch{}
  try{binding.doc?.getElementById(FRAME_STYLE_ID)?.remove();}catch{}
  try{
    if(binding.originalCursor.value)frame.style.setProperty("cursor",binding.originalCursor.value,binding.originalCursor.priority);
    else frame.style.removeProperty("cursor");
  }catch{}
  proxyFrameBindings.delete(frame);
}
function bridgeProxyFrame(frame){
  if(!overlayState.cursors||!frame||!frame.isConnected)return;
  let doc=null,win=null;
  try{win=frame.contentWindow;doc=frame.contentDocument;}catch{}
  if(!win)return;
  const current=proxyFrameBindings.get(frame);
  if(current&&current.doc===doc&&current.win===win)return;
  cleanupProxyFrame(frame);
  // Lunar-owned pages render their own cursor inside the frame.
  try{if(win.LunarCustomCursors)return;}catch{}
  const originalCursor={value:frame.style.getPropertyValue("cursor"),priority:frame.style.getPropertyPriority("cursor")};
  try{frame.style.setProperty("cursor","none","important");}catch{}
  try{
    if(doc&&doc.documentElement){
      let frameStyle=doc.getElementById(FRAME_STYLE_ID);
      if(!frameStyle){
        frameStyle=doc.createElement("style");
        frameStyle.id=FRAME_STYLE_ID;
        (doc.head||doc.documentElement).appendChild(frameStyle);
      }
      frameStyle.textContent=HIDE_CURSOR_CSS;
    }
  }catch{}
  const track=event=>{
    if(!overlayState.cursors||event.pointerType==="touch")return;
    try{
      const rect=frame.getBoundingClientRect();
      const scaleX=rect.width/(frame.offsetWidth||rect.width||1);
      const scaleY=rect.height/(frame.offsetHeight||rect.height||1);
      overlayState.x=rect.left+event.clientX*scaleX;
      overlayState.y=rect.top+event.clientY*scaleY;
      overlayState.role=cursorRole(event.target);
      if(overlayState.currentX<0||overlayState.currentY<0){
        overlayState.currentX=overlayState.x;
        overlayState.currentY=overlayState.y;
      }
    }catch{}
  };
  try{win.addEventListener("pointermove",track,true);}catch{}
  proxyFrameBindings.set(frame,{doc,win,track,originalCursor});
}
function setupProxyFrameTracking(){
  const container=document.getElementById("frame-container");
  if(!container||!overlayState.cursors)return;
  const register=frame=>{
    if(!frame||frame.tagName!=="IFRAME")return;
    if(frame.dataset.lunarCursorBridgeBound!=="1"){
      frame.dataset.lunarCursorBridgeBound="1";
      frame.addEventListener("load",()=>bridgeProxyFrame(frame));
    }
    bridgeProxyFrame(frame);
  };
  container.querySelectorAll("iframe").forEach(register);
  if(!proxyFrameObserver){
    proxyFrameObserver=new MutationObserver(records=>{
      for(const record of records)for(const node of record.addedNodes){
        if(node.nodeType!==1)continue;
        if(node.tagName==="IFRAME")register(node);
        node.querySelectorAll?.("iframe").forEach(register);
      }
    });
    proxyFrameObserver.observe(container,{childList:true,subtree:true});
  }
}
function restoreProxyFrameTracking(){
  if(proxyFrameObserver){proxyFrameObserver.disconnect();proxyFrameObserver=null;}
  for(const frame of Array.from(proxyFrameBindings.keys()))cleanupProxyFrame(frame);
}
function ensureOverlay(){
  if(overlay)return;
  overlay=document.createElement("img");overlay.id="lunar-animated-cursor-overlay";overlay.alt="";
  overlay.setAttribute("aria-hidden","true");
  overlay.style.cssText="position:fixed;left:0;top:0;width:32px;height:32px;pointer-events:none;z-index:2147483647;display:none;object-fit:contain;transform:translate3d(-100px,-100px,0);";
  document.documentElement.appendChild(overlay);
  document.addEventListener("pointermove",event=>{
    overlayState.x=event.clientX;overlayState.y=event.clientY;overlayState.role=cursorRole(event.target);
    if(overlayState.currentX<0||overlayState.currentY<0){overlayState.currentX=event.clientX;overlayState.currentY=event.clientY;}
  },{capture:true,passive:true});
  document.addEventListener("pointerover",event=>{overlayState.role=cursorRole(event.target);},{capture:true,passive:true});
  document.addEventListener("pointerout",event=>{if(!event.relatedTarget)overlayState.role="pointer";},{capture:true,passive:true});
  const tick=time=>{
    if(overlay&&overlayState.cursors){
      const role=overlayState.role,cursor=overlayState.cursors[role]||overlayState.cursors.pointer||overlayState.cursors.hover||overlayState.cursors.text,frame=frameFor(cursor,time);
      if(frame&&frame.data){
        if(overlayState.lastData!==frame.data){overlay.src=frame.data;overlayState.lastData=frame.data;}
        const size=Math.max(16,Math.min(128,Number(overlayState.sizePx)||32));
        if(overlay.style.width!==size+"px")overlay.style.width=size+"px";
        if(overlay.style.height!==size+"px")overlay.style.height=size+"px";
        const scale=size/32;
        const hotX=role==="pointer"?(cursor.hotspotX??overlayState.cursors.hotspotX??0)*scale:0;
        const hotY=role==="pointer"?(cursor.hotspotY??overlayState.cursors.hotspotY??0)*scale:0;
        const dt=overlayState.lastTime?Math.min(64,Math.max(0,time-overlayState.lastTime)):16;
        const smoothing=Math.max(0,Math.min(1000,Number(overlayState.smoothingMs)||0));
        const blend=smoothing===0?1:1-Math.exp(-dt/Math.max(1,smoothing));
        overlayState.currentX+=(overlayState.x-overlayState.currentX)*blend;
        overlayState.currentY+=(overlayState.y-overlayState.currentY)*blend;
        overlay.style.transform="translate3d("+(overlayState.currentX-hotX)+"px,"+(overlayState.currentY-hotY)+"px,0)";
        overlayState.lastTime=time;
        overlay.style.display=overlayState.x<0||overlayState.y<0?"none":"block";
      }else overlay.style.display="none";
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
function deactivateLegacy(){
  ["pointer-canvas","lunar-comet-cursor","lunar-spark-cursor","lunar-crosshair-cursor","lunar-soft-glow-cursor","lunar-ring-cursor","rainbow-trail-cursor","blue-orbs-glow","blue-orbs-core","lunar-triangular-cursor"].forEach(id=>document.getElementById(id)?.remove());
  document.body.classList.remove("lunar-user-cursor-active");
  document.documentElement.classList.remove("lunar-pointer-active","lunar-triangular-cursor-active");
}
function apply(cursors){
  if(!cursors)return;
  activeCursorSet=cursors;
  deactivateLegacy();
  const hasCustomCursor=TYPES.some(type=>cursors[type]&&(cursors[type].data||(Array.isArray(cursors[type].frames)&&cursors[type].frames.length)));
  let style=document.getElementById("lunar-custom-cursor-style");
  if(!style){style=document.createElement("style");style.id="lunar-custom-cursor-style";document.head.appendChild(style);}
  if(hasCustomCursor){
    ensureOverlay();
    overlayState.cursors={pointer:cursors.pointer,hover:cursors.hover,text:cursors.text,hotspotX:cursors.hotspotX,hotspotY:cursors.hotspotY};
    style.textContent=HIDE_CURSOR_CSS;
    setupProxyFrameTracking();
    return;
  }
  overlayState.cursors=null;
  restoreProxyFrameTracking();
  if(overlay)overlay.style.display="none";
  style.remove();
}

async function syncPresets(){
  if(!window.store)return {synced:false,reason:"Account storage is unavailable."};
  const items=await all(),payload=JSON.stringify(items);
  if(payload.length>CLOUD_LIMIT)return {synced:false,reason:"The preset is saved on this device, but the animated cursor is too large for account sync."};
  try{
    window.store.set(CLOUD_KEY,payload);
    if(typeof window.store.flushAccountSettings==="function"){
      const result=await window.store.flushAccountSettings();
      if(!result)return {synced:false,reason:"The preset is saved on this device, but account sync could not finish."};
    }
    return {synced:true};
  }catch(error){return {synced:false,reason:"The preset is saved on this device, but account sync failed: "+error.message};}
}
async function hydratePresets(){
  try{
    if(window.__lunarAccountSettingsPromise)await window.__lunarAccountSettingsPromise;
    const raw=window.store&&window.store.get(CLOUD_KEY);
    if(raw){
      const remote=JSON.parse(raw);
      if(!Array.isArray(remote))throw new Error("Saved cursor data is invalid.");
      const local=await all();
      for(const item of local)await del(item.name);
      for(const item of remote.filter(item=>item&&typeof item.name==="string").slice(0,40))await put(item);
    }else{
      const local=await all();
      if(local.length)await syncPresets();
    }
  }catch(error){console.warn("[Lunar cursors] Account sync unavailable:",error);}
}
function applySaved(){
  all().then(items=>{
    const active=items.find(item=>item.active);
    if(active){
      if(active.smoothingMs!==undefined)overlayState.smoothingMs=Math.max(0,Math.min(1000,Number(active.smoothingMs)||0));
      if(active.sizePx!==undefined)overlayState.sizePx=Math.max(16,Math.min(128,Number(active.sizePx)||32));
      apply(active);
    }
  }).catch(error=>console.warn("[Lunar cursors] Could not apply saved cursor:",error));
}

async function init(){
  const root=document.getElementById("custom-cursor-manager");
  if(!root||root.dataset.ready==="1")return;
  root.dataset.ready="1";
  const byId=id=>document.getElementById(id),status=byId("cursor-studio-status"),select=byId("cursor-preset-select");
  const smoothingRange=byId("cursor-smoothing-range"),smoothingValue=byId("cursor-smoothing-value");
  const sizeRange=byId("cursor-size-range"),sizeValue=byId("cursor-size-value");
  const draft={pointer:null,hover:null,text:null,hotspotX:0,hotspotY:0};
  const say=message=>{status.textContent=message;};
  if(smoothingRange){
    smoothingRange.value=String(overlayState.smoothingMs);
    const updateSmoothingLabel=()=>{smoothingValue.textContent=overlayState.smoothingMs===0?"0 ms · Instant":overlayState.smoothingMs+" ms";};
    updateSmoothingLabel();
    smoothingRange.addEventListener("input",()=>{
      overlayState.smoothingMs=Math.max(0,Math.min(1000,Number(smoothingRange.value)||0));
      updateSmoothingLabel();
      apply(activeCursorSet||draft);
    });
    smoothingRange.addEventListener("change",async()=>{
      try{
        if(window.store){
          window.store.set("customCursorSmoothing",String(overlayState.smoothingMs));
          if(typeof window.store.flushAccountSettings==="function")await window.store.flushAccountSettings();
        }
        say("Cursor smoothing saved to your Lunar account.");
      }catch(error){say("Smoothing changed on this device, but account sync failed: "+error.message);}
    });
  if(sizeRange){
    sizeRange.value=String(overlayState.sizePx);
    const updateSizeLabel=()=>{sizeValue.textContent=overlayState.sizePx+" px";};
    updateSizeLabel();
    sizeRange.addEventListener("input",()=>{
      overlayState.sizePx=Math.max(16,Math.min(128,Number(sizeRange.value)||32));
      updateSizeLabel();
      if(overlay){
        overlay.style.width=overlayState.sizePx+"px";
        overlay.style.height=overlayState.sizePx+"px";
      }
    });
    sizeRange.addEventListener("change",async()=>{
      try{
        if(window.store){
          window.store.set("customCursorSize",String(overlayState.sizePx));
          if(typeof window.store.flushAccountSettings==="function")await window.store.flushAccountSettings();
        }
        say("Cursor size saved to your Lunar account.");
      }catch(error){say("Cursor size changed on this device, but account sync failed: "+error.message);}
    });
  }
  }
  const inputs={},labels={},previews={},zones={};
  function show(type,cursor,name){
    labels[type].textContent=name||"Drop a cursor file here";
    labels[type].title=name||"";
    previews[type].src=cursor&&cursor.data?cursor.data:"";
    previews[type].hidden=!(cursor&&cursor.data);
    zones[type].classList.toggle("has-file",!!cursor);
  }
  async function acceptFile(type,file){
    if(!file)return;
    say("Loading "+file.name+"...");
    try{
      const cursor=await read(file);
      draft[type]=cursor;
      show(type,cursor,file.name);
      if(type==="pointer"&&cursor.hotspotX!==undefined){
        draft.hotspotX=cursor.hotspotX;draft.hotspotY=cursor.hotspotY;
        byId("cursor-hotspot-x").value=draft.hotspotX;byId("cursor-hotspot-y").value=draft.hotspotY;
      }
      apply(draft);
      say(cursor.note||file.name+" loaded and activated. Save a preset to keep it.");
    }catch(error){say("Could not load "+file.name+": "+error.message);}
    finally{inputs[type].value="";}
  }
  function droppedFiles(event){
    let files=Array.from(event.dataTransfer&&event.dataTransfer.files||[]);
    if(!files.length&&event.dataTransfer){
      files=Array.from(event.dataTransfer.items||[]).filter(item=>item.kind==="file").map(item=>item.getAsFile()).filter(Boolean);
    }
    return files;
  }

  TYPES.forEach(type=>{
    inputs[type]=root.querySelector('[data-cursor-file="'+type+'"]');
    labels[type]=root.querySelector('[data-cursor-file-name="'+type+'"]');
    previews[type]=root.querySelector('[data-cursor-preview="'+type+'"]');
    zones[type]=root.querySelector('[data-cursor-drop="'+type+'"]');
    const input=inputs[type],zone=zones[type],browse=zone.querySelector(".cursor-browse-button");
    input.addEventListener("click",event=>event.stopPropagation());
    input.addEventListener("change",()=>acceptFile(type,input.files&&input.files[0]));
    browse.addEventListener("click",event=>{event.preventDefault();event.stopPropagation();input.click();});
    zone.addEventListener("click",event=>{if(event.target.closest(".cursor-browse-button"))return;input.click();});
    zone.addEventListener("keydown",event=>{if((event.key==="Enter"||event.key===" ")&&event.target===zone){event.preventDefault();input.click();}});
    let depth=0;
    zone.addEventListener("dragenter",event=>{event.preventDefault();event.stopPropagation();depth++;zone.classList.add("is-dragging");});
    zone.addEventListener("dragover",event=>{event.preventDefault();event.stopPropagation();if(event.dataTransfer)event.dataTransfer.dropEffect="copy";zone.classList.add("is-dragging");});
    zone.addEventListener("dragleave",event=>{event.preventDefault();event.stopPropagation();depth=Math.max(0,depth-1);if(!depth)zone.classList.remove("is-dragging");});
    zone.addEventListener("drop",event=>{
      event.preventDefault();event.stopPropagation();depth=0;zone.classList.remove("is-dragging");
      const files=droppedFiles(event);
      const supported=files.find(file=>["ani","cur","ico","png","jpg","jpeg","gif","webp","svg"].includes((file.name.split(".").pop()||"").toLowerCase()));
      if(supported)acceptFile(type,supported);
      else say(files.length?"Unsupported file. Use ANI, CUR, ICO, PNG, JPG, GIF, WEBP or SVG.":"No file was provided by the browser. Drag the actual file from your Files app.");
    });
  });

  // Stop the browser navigating to a dropped file, without blocking the drop-zone handler.
  function preventFileNavigation(event){
    if(!event.dataTransfer)return;
    const isFile=Array.from(event.dataTransfer.types||[]).includes("Files")||Array.from(event.dataTransfer.items||[]).some(item=>item.kind==="file");
    if(isFile&&(event.type==="dragover"||event.type==="drop"))event.preventDefault();
  }
  window.addEventListener("dragover",preventFileNavigation,true);
  window.addEventListener("drop",preventFileNavigation,true);

  async function refresh(){
    const items=await all();select.innerHTML="";
    if(!items.length){select.add(new Option("No saved presets",""));return;}
    items.sort((a,b)=>a.name.localeCompare(b.name)).forEach(item=>select.add(new Option(item.name,item.name)));
    const active=items.find(item=>item.active);
    if(active){select.value=active.name;byId("cursor-preset-name").value=active.name;}
  }
  byId("cursor-hotspot-x").addEventListener("input",event=>{draft.hotspotX=event.target.value;apply(draft);});
  byId("cursor-hotspot-y").addEventListener("input",event=>{draft.hotspotY=event.target.value;apply(draft);});

  byId("cursor-preset-save").addEventListener("click",async()=>{
    const typedName=byId("cursor-preset-name").value.trim();
    try{
      const items=await all();
      const current=items.find(item=>item.active);
      const name=typedName||(current&&current.name)||"";
      if(!name){say("Enter a preset name first.");return;}
      const existing=items.find(item=>item.name===name);
      for(const item of items){
        if(item.active){item.active=false;await put(item);}
      }
      const saved={
        ...(existing||{}),
        name,
        pointer:draft.pointer,
        hover:draft.hover,
        text:draft.text,
        hotspotX:draft.hotspotX,
        hotspotY:draft.hotspotY,
        smoothingMs:overlayState.smoothingMs,
        sizePx:overlayState.sizePx,
        active:true,
        updatedAt:Date.now()
      };
      await put(saved);
      activeCursorSet=saved;
      apply(saved);
      if(window.store){
        window.store.set("customCursorSmoothing",String(overlayState.smoothingMs));
        window.store.set("customCursorSize",String(overlayState.sizePx));
        if(typeof window.store.flushAccountSettings==="function"){
          const flushed=await window.store.flushAccountSettings();
          if(!flushed)throw new Error("Preset saved locally, but account settings could not sync.");
        }
      }
      await refresh();
      select.value=name;
      byId("cursor-preset-name").value=name;
      const result=await syncPresets();
      say(result.synced
        ?'Updated "'+name+'" with the current cursor, smoothing, and size. It will apply across Lunar pages.'
        :'Updated "'+name+'" on this device. '+result.reason);
    }catch(error){say("Could not save preset: "+error.message);}
  });
  byId("cursor-preset-load").addEventListener("click",async()=>{
    if(!select.value){say("Choose a saved cursor preset first.");return;}
    try{
      const item=await get(select.value);if(!item)throw new Error("Preset not found.");
      Object.assign(draft,{pointer:item.pointer||null,hover:item.hover||null,text:item.text||null,hotspotX:item.hotspotX||0,hotspotY:item.hotspotY||0});
      overlayState.smoothingMs=Math.max(0,Math.min(1000,Number(item.smoothingMs??(window.store&&window.store.get("customCursorSmoothing")))||0));
      overlayState.sizePx=Math.max(16,Math.min(128,Number(item.sizePx??(window.store&&window.store.get("customCursorSize")))||32));
      if(smoothingRange)smoothingRange.value=String(overlayState.smoothingMs);
      if(sizeRange)sizeRange.value=String(overlayState.sizePx);
      if(smoothingValue)smoothingValue.textContent=overlayState.smoothingMs===0?"0 ms · Instant":overlayState.smoothingMs+" ms";
      if(sizeValue)sizeValue.textContent=overlayState.sizePx+" px";
      byId("cursor-hotspot-x").value=draft.hotspotX;byId("cursor-hotspot-y").value=draft.hotspotY;
      TYPES.forEach(type=>show(type,draft[type],draft[type]?draft[type].name:"Drop a cursor file here"));
      apply(item);
      const items=await all();for(const preset of items){preset.active=preset.name===item.name;await put(preset);}
      if(window.store){
        window.store.set("customCursorSmoothing",String(overlayState.smoothingMs));
        window.store.set("customCursorSize",String(overlayState.sizePx));
        if(typeof window.store.flushAccountSettings==="function")await window.store.flushAccountSettings();
      }
      const result=await syncPresets();
      await refresh();select.value=item.name;byId("cursor-preset-name").value=item.name;
      say(result.synced?'Opened "'+item.name+'" with its saved smoothing and size settings. It is active across Lunar.':'Opened "'+item.name+'" on this device. '+result.reason);
    }catch(error){say("Could not open preset: "+error.message);}
  });
  byId("cursor-preset-delete").addEventListener("click",async()=>{
    if(!select.value){say("Choose a saved preset first.");return;}
    try{await del(select.value);await refresh();const result=await syncPresets();say(result.synced?"Preset deleted.":"Preset deleted on this device. "+result.reason);}
    catch(error){say("Could not delete preset: "+error.message);}
  });
  byId("cursor-preset-clear").addEventListener("click",async()=>{
    Object.assign(draft,{pointer:null,hover:null,text:null,hotspotX:0,hotspotY:0});apply(draft);
    TYPES.forEach(type=>{show(type,null,"Drop a cursor file here");inputs[type].value="";});
    try{
      const items=await all();for(const item of items){item.active=false;await put(item);}
      const result=await syncPresets();say(result.synced?"Custom cursors cleared. Saved presets remain available.":"Custom cursors cleared on this device. "+result.reason);
    }catch(error){say("Could not clear custom cursors: "+error.message);}
  });

  await refresh();
  const items=await all(),active=items.find(item=>item.active);
  if(active){
    Object.assign(draft,{pointer:active.pointer||null,hover:active.hover||null,text:active.text||null,hotspotX:active.hotspotX||0,hotspotY:active.hotspotY||0});
    if(active.smoothingMs!==undefined)overlayState.smoothingMs=Math.max(0,Math.min(1000,Number(active.smoothingMs)||0));
    if(active.sizePx!==undefined)overlayState.sizePx=Math.max(16,Math.min(128,Number(active.sizePx)||32));
    if(smoothingRange)smoothingRange.value=String(overlayState.smoothingMs);
    if(smoothingValue)smoothingValue.textContent=overlayState.smoothingMs===0?"0 ms · Instant":overlayState.smoothingMs+" ms";
    if(sizeRange)sizeRange.value=String(overlayState.sizePx);
    if(sizeValue)sizeValue.textContent=overlayState.sizePx+" px";
    byId("cursor-hotspot-x").value=draft.hotspotX;byId("cursor-hotspot-y").value=draft.hotspotY;
    TYPES.forEach(type=>show(type,draft[type],draft[type]?draft[type].name:"Drop a cursor file here"));
    apply(active);
  }
}

window.LunarCustomCursors={apply,init,deactivate:()=>{const style=document.getElementById("lunar-custom-cursor-style");if(style)style.remove();if(overlay)overlay.style.display="none";overlayState.cursors=null;activeCursorSet=null;restoreProxyFrameTracking();},applySaved};
window.addEventListener("pageshow",()=>{if(window.__lunarCloudCursorReady)applySaved();});
async function start(){
  try{if(window.__lunarAccountSettingsPromise)await window.__lunarAccountSettingsPromise;overlayState.smoothingMs=Math.max(0,Math.min(1000,Number(window.store&&window.store.get("customCursorSmoothing"))||0));overlayState.sizePx=Math.max(16,Math.min(128,Number(window.store&&window.store.get("customCursorSize"))||32));await hydratePresets();window.__lunarCloudCursorReady=true;}
  catch(error){console.warn("[Lunar cursors] Account sync unavailable:",error);}
  applySaved();
  init().catch(error=>console.error("[Lunar cursors] Studio initialization failed:",error));
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();
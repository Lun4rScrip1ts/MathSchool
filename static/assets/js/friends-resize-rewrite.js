(()=>{"use strict";
const app=document.querySelector(".friends-shell");
if(!app||app.dataset.resizeReady==="v5")return;
app.dataset.resizeReady="v5";
const key="lunar-friends-workspace-size-v5";
let saved={};
try{saved=JSON.parse(localStorage.getItem(key)||"{}")}catch{}
const small=()=>innerWidth<=760;
function apply(){
 if(small()){
  app.style.setProperty("inset","8px 8px 8px 48px","important");
  app.style.setProperty("width","auto","important");
  app.style.setProperty("height","auto","important");
  return;
 }
 const top=Math.max(62,Math.round(innerHeight*.07)),right=18;
 const maxW=innerWidth-116,maxH=innerHeight-top-14;
 const w=Math.min(maxW,Math.max(680,Number(saved.width)||Math.min(1080,Math.round(innerWidth*.76))));
 const h=Math.min(maxH,Math.max(460,Number(saved.height)||Math.round(innerHeight*.80)));
 app.style.setProperty("inset",top+"px "+right+"px auto auto","important");
 app.style.setProperty("width",w+"px","important");
 app.style.setProperty("height",h+"px","important");
}
apply();
const grip=document.createElement("button");
grip.type="button";grip.className="friends-resize-grip";
grip.title="Hold and drag to resize";grip.setAttribute("aria-label","Hold and drag to resize Friends panel");
grip.innerHTML='<span class="friends-grip-dots" aria-hidden="true">⠿</span>';
app.appendChild(grip);
let start=null;
grip.addEventListener("pointerdown",e=>{
 if(small())return;
 e.preventDefault();e.stopPropagation();
 const r=app.getBoundingClientRect();
 start={x:e.clientX,y:e.clientY,w:r.width,h:r.height};
 app.classList.add("is-resizing");grip.setPointerCapture(e.pointerId);
});
grip.addEventListener("pointermove",e=>{
 if(!start)return;
 const r=app.getBoundingClientRect();
 app.style.setProperty("width",Math.max(680,Math.min(innerWidth-r.left-12,start.w+e.clientX-start.x))+"px","important");
 app.style.setProperty("height",Math.max(460,Math.min(innerHeight-r.top-12,start.h+e.clientY-start.y))+"px","important");
});
function end(){
 if(!start)return;
 const r=app.getBoundingClientRect();
 saved={width:Math.round(r.width),height:Math.round(r.height)};
 try{localStorage.setItem(key,JSON.stringify(saved))}catch{}
 start=null;app.classList.remove("is-resizing");
}
grip.addEventListener("pointerup",end);grip.addEventListener("pointercancel",end);
window.addEventListener("resize",()=>{if(start)end();apply()});
})();
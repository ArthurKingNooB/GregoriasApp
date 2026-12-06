let viewer;
let frame;
let photo;
let closer;
let scale=1;
let drag;
let resize;
let trigger;

function zoomTo(next) {
  const oldWidth=frame.scrollWidth;
  const oldHeight=frame.scrollHeight;
  const x=(frame.scrollLeft+frame.clientWidth/2)/Math.max(1,oldWidth);
  const y=(frame.scrollTop+frame.clientHeight/2)/Math.max(1,oldHeight);
  scale=Math.max(1,Math.min(3,next));
  const aspect=photo.naturalWidth/Math.max(1,photo.naturalHeight);
  if (aspect) {
    const fitted=Math.min(frame.clientWidth,frame.clientHeight*aspect,photo.naturalWidth);
    photo.style.width=Math.max(1,fitted*scale) + "px";
  }
  frame.dataset.zoomed=String(scale>1);
  frame.scrollLeft=x*frame.scrollWidth-frame.clientWidth/2;
  frame.scrollTop=y*frame.scrollHeight-frame.clientHeight/2;
  viewer.querySelector("[data-zoom-level]").textContent=Math.round(scale*100) + "%";
  viewer.querySelector('[data-zoom="out"]').disabled=scale<=1;
  viewer.querySelector('[data-zoom="in"]').disabled=scale>=3;
}

function changeZoom(action) {
  if (action==="close") {viewer.close();return;}
  zoomTo(action==="reset" ? 1 : scale+(action==="in" ? .5 : -.5));
}

function createViewer() {
  viewer=document.createElement("dialog");
  viewer.className="photo-viewer";
  viewer.setAttribute("aria-labelledby","photo-viewer-title");
  viewer.innerHTML='<div class="photo-viewer-head"><h2 id="photo-viewer-title">Foto de producto</h2>' +
    '<div class="zoom-controls" aria-label="Zoom de la foto">' +
    '<button type="button" data-zoom="out" aria-label="Alejar">−</button>' +
    '<button type="button" data-zoom="reset" data-zoom-level aria-label="Restablecer zoom">100%</button>' +
    '<button type="button" data-zoom="in" aria-label="Acercar">+</button></div>' +
    '<button type="button" data-zoom="close" class="close-button" aria-label="Cerrar foto">×</button></div>' +
    '<div class="photo-viewer-frame" tabindex="0" aria-label="Foto ampliada"><div class="photo-viewer-stage"><img alt="" draggable="false"></div></div>';
  document.body.append(viewer);
  frame=viewer.querySelector(".photo-viewer-frame");
  photo=viewer.querySelector("img");
  closer=viewer.querySelector('[data-zoom="close"]');

  viewer.addEventListener("click",(event)=>{
    const control=event.target.closest("[data-zoom]");
    if (control) changeZoom(control.dataset.zoom);
  });
  viewer.addEventListener("keydown",(event)=>{
    const action={"+":"in","=":"in","-":"out","0":"reset"}[event.key];
    if (action) {
      event.preventDefault();
      changeZoom(action);
    }
  });
  photo.addEventListener("load",()=>{if (viewer.open) zoomTo(scale);});
  viewer.addEventListener("close",()=>{
    resize.disconnect();
    drag=undefined;
    frame.classList.remove("dragging");
    trigger?.focus({preventScroll:true});
  });
  frame.addEventListener("pointerdown",(event)=>{
    if (event.pointerType!=="mouse" || event.button!==0 || scale<=1) return;
    event.preventDefault();
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,left:frame.scrollLeft,top:frame.scrollTop};
    frame.setPointerCapture(event.pointerId);
    frame.classList.add("dragging");
  });
  frame.addEventListener("pointermove",(event)=>{
    if (drag?.id!==event.pointerId) return;
    frame.scrollLeft=drag.left+drag.x-event.clientX;
    frame.scrollTop=drag.top+drag.y-event.clientY;
  });
  frame.addEventListener("lostpointercapture",()=>{
    drag=undefined;
    frame.classList.remove("dragging");
  });
  resize=new ResizeObserver(()=>{if (viewer.open) zoomTo(scale);});
}

export function openPhotoZoom(pic,name,control) {
  if (!pic?.url) return;
  if (!viewer) createViewer();
  trigger=control;
  scale=1;
  photo.style.removeProperty("width");
  photo.alt=pic.alt || name;
  photo.src=pic.url;
  viewer.querySelector("h2").textContent=name;
  viewer.showModal();
  resize.observe(frame);
  zoomTo(1);
  closer.focus({preventScroll:true});
}

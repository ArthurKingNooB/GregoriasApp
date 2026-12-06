const clamp = (value)=>Math.max(0,Math.min(100,value));

export function mountPhotoZoom(frame) {
  if (!frame) return;
  let hovered = false;
  let held = false;
  let pointerType = "";
  let x = 50;
  let y = 50;

  function moveTo(nextX,nextY) {
    x=clamp(nextX);
    y=clamp(nextY);
    frame.style.setProperty("--zoom-origin",x + "% " + y + "%");
  }

  function pointAt(event) {
    const box=frame.getBoundingClientRect();
    moveTo((event.clientX-box.left)*100/box.width,(event.clientY-box.top)*100/box.height);
  }

  function render() {
    frame.toggleAttribute("data-zoomed",hovered || held);
    frame.setAttribute("aria-pressed",String(held));
  }

  frame.addEventListener("pointerenter",(event)=>{
    if (event.pointerType!=="mouse") return;
    hovered=true;
    pointAt(event);
    render();
  });
  frame.addEventListener("pointermove",(event)=>{
    if (hovered && event.pointerType==="mouse") pointAt(event);
  });
  frame.addEventListener("pointerleave",(event)=>{
    if (event.pointerType!=="mouse") return;
    hovered=false;
    render();
  });
  frame.addEventListener("pointerdown",(event)=>{pointerType=event.pointerType;});
  frame.addEventListener("click",(event)=>{
    if (event.detail && (event.pointerType || pointerType)==="mouse") return;
    held=!held;
    if (held && event.detail) pointAt(event);
    else if (held) moveTo(50,50);
    render();
  });
  frame.addEventListener("keydown",(event)=>{
    if (event.key==="Escape") {
      hovered=false;
      held=false;
      render();
    }
    const move={ArrowLeft:[-12,0],ArrowRight:[12,0],ArrowUp:[0,-12],ArrowDown:[0,12]}[event.key];
    if (held && move) {
      event.preventDefault();
      moveTo(x+move[0],y+move[1]);
    }
  });
}

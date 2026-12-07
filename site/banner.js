const campaign = {
  photo:{url:"/assets/campaign.jpg",alt:"Bikini a lunares sobre lino, con lentes de sol"},
  href:"#coleccion",
  label:"Ver colección",
};
const slideInterval = 4600;

export function bannerSlides(products) {
  const withPhoto = products.filter((product)=>product.images?.[0]?.url);
  const ownProducts = withPhoto.filter((product)=>!product.demo);
  const candidates = ownProducts.length ? ownProducts : withPhoto;
  const featured = candidates.filter((product)=>product.featured);
  const picks = featured.length ? featured : candidates;
  return [campaign,...picks.slice(0,5).map((product)=>({
    photo:product.images[0],
    href:"/producto/" + encodeURIComponent(product.slug),
    label:"Ver " + product.name,
    name:product.name,
  }))];
}

export function bannerMarkup() {
  return '<figure class="hero-image" data-banner aria-label="Modelos de la colección" aria-roledescription="carrusel">' +
    '<a class="banner-link" href="#coleccion" aria-label="Ver colección">' +
    '<span class="banner-stage"><img data-campaign data-active alt="' + campaign.photo.alt + '" src="' +
    campaign.photo.url + '" fetchpriority="high" width="1536" height="1024"></span>' +
    '<span class="banner-caption" aria-hidden="true" hidden></span></a><div class="banner-controls" role="group" aria-label="Imágenes del banner" hidden>' +
    '<button type="button" data-banner-step="-1" aria-label="Imagen anterior"><span class="banner-chevron" aria-hidden="true"></span></button>' +
    '<button type="button" data-banner-toggle aria-label="Pausar el banner"><span class="banner-motion" aria-hidden="true"></span></button>' +
    '<button type="button" data-banner-step="1" aria-label="Imagen siguiente"><span class="banner-chevron" aria-hidden="true"></span></button>' +
    '</div><span class="sr-only" data-banner-announcement aria-live="polite"></span></figure>';
}

export function mountBanner(root, products) {
  if (!root) return ()=>{};

  const slides = bannerSlides(products);
  const link = root.querySelector(".banner-link");
  const stage = root.querySelector(".banner-stage");
  const cover = stage.querySelector("[data-campaign]");
  stage.replaceChildren(cover);
  const images = [cover,...slides.slice(1).map((slide)=>{
    const image=document.createElement("img");
    image.alt=slide.photo.alt || slide.name;
    image.decoding="async";
    image.fetchPriority="low";
    image.setAttribute("aria-hidden","true");
    image.src=slide.photo.url;
    stage.append(image);
    return image;
  })];
  const caption = root.querySelector(".banner-caption");
  const controls = root.querySelector(".banner-controls");
  const toggle = root.querySelector("[data-banner-toggle]");
  const announcement = root.querySelector("[data-banner-announcement]");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const canHover = matchMedia("(hover: hover)");
  const controller = new AbortController();
  const options = {signal:controller.signal};
  let index=0;
  let autoplay=!motion.matches;
  let visible=true;
  let timer;

  function show(step,announce=false) {
    index=(index+step+slides.length)%slides.length;
    const slide=slides[index];
    for (const [position,image] of images.entries()) {
      image.toggleAttribute("data-active",position===index);
      image.setAttribute("aria-hidden",String(position!==index));
    }
    link.href=slide.href;
    link.setAttribute("aria-label",slide.label);
    caption.textContent=slide.label;
    caption.hidden=slide===campaign;
    if (announce) announcement.textContent=slide.label + ", imagen " + (index+1) + " de " + slides.length + ".";
  }

  function schedule() {
    clearTimeout(timer);
    toggle.dataset.paused=String(!autoplay);
    toggle.setAttribute("aria-label",autoplay ? "Pausar el banner" : "Reproducir el banner");
    if (!autoplay || !visible || document.hidden || root.querySelector(":focus-visible") ||
      (canHover.matches && root.matches(":hover"))) return;
    timer=setTimeout(()=>{
      show(1);
      schedule();
    },slideInterval);
  }

  show(0);
  controls.hidden=slides.length<2;
  if (controls.hidden) return ()=>{};
  controls.addEventListener("click",(event)=>{
    const button=event.target.closest("button");
    if (!button) return;
    if (button===toggle) autoplay=!autoplay;
    else show(Number(button.dataset.bannerStep),true);
    schedule();
  },options);
  root.addEventListener("pointerenter",schedule,options);
  root.addEventListener("pointerleave",schedule,options);
  root.addEventListener("focusin",schedule,options);
  root.addEventListener("focusout",()=>queueMicrotask(()=>{if (!controller.signal.aborted) schedule();}),options);
  document.addEventListener("visibilitychange",schedule,options);
  motion.addEventListener("change",()=>{autoplay=!motion.matches;schedule();},options);
  const observer = new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;schedule();});
  observer.observe(root);
  schedule();

  return ()=>{
    clearTimeout(timer);
    controller.abort();
    observer.disconnect();
  };
}

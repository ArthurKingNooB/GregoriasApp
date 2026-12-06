import {api,write,e,price,image,sizes,labelPayment,labelDelivery} from "/shared.js";
import {bannerMarkup,mountBanner} from "/banner.js";
import {mountPhotoZoom} from "/photo-zoom.js";
import {whatsappLink,whatsappOrder} from "/ordering.js";
import {photoViews,shippingPolicyMarkup,sizeGuideMarkup} from "/product-info.js";

const root = document.querySelector("main");
const bag = document.getElementById("bag");
const info = document.getElementById("info");
const profileMenu = document.getElementById("profile-menu");
const profileToggle = profileMenu.querySelector("summary");
const profileContact = document.getElementById("profile-contact");
const cartKey = "gregorias:bolsa:v1";
const missingSize = {
  top:"Te falta elegir el talle del top",
  bottom:"Te falta elegir el talle de la bombacha",
  set:"Te falta elegir el talle del conjunto",
};
let shop;
let cart = restoreCart();
let section = location.pathname.replace(/\/$/,"") || "/";
let filter = "";
let search = "";
let stopBanner = ()=>{};
let current;
let selected = {};
let mediaIndex = 0;
let drawerStep = "bag";
let chosenDelivery = "";
let lastPurchase;
let timer;
let checkoutId;
let submitting = false;
let lastProfileTap = -Infinity;

function restoreCart() {
  try {
    const rows = JSON.parse(localStorage.getItem(cartKey) || "[]");
    return Array.isArray(rows) ? rows.filter((r)=>r && typeof r.id === "string" &&
      Number.isInteger(r.quantity) && r.quantity > 0 && r.quantity <= 10).slice(0,20) : [];
  } catch { return []; }
}

function storeCart() {
  try { localStorage.setItem(cartKey,JSON.stringify(cart)); } catch {}
  document.getElementById("bag-count").textContent = cart.reduce((total,r)=>total+r.quantity,0);
}

function notify(message) {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(()=>{toast.hidden=true;},3500);
}

function statusMarkup(message,cls="") {
  return '<div class="state ' + e(cls) + '"><p>' + e(message) + '</p></div>';
}

function shopError(error) {
  root.innerHTML = '<div class="shell compact-page"><h1>Gregorias</h1><p>' + e(error.message) +
    '</p><button class="btn" type="button" data-action="retry">Volver a intentar</button></div>';
}

async function load() {
  shop = await api("/api/shop");
  const contact = whatsappLink(shop.whatsapp);
  if (contact) profileContact.href = contact;
  const notice = document.getElementById("notice");
  notice.hidden = !shop.products.length || shop.products.some((p)=>!p.demo);
  notice.textContent = "Catálogo de muestra";
  if (section === "/") {
    stopBanner();
    stopBanner=mountBanner(root.querySelector("[data-banner]"),shop.products);
    showGrid();
  }
}

function home() {
  document.title = "Gregorias · Bikinis";
  stopBanner();
  root.innerHTML = '<section class="hero shell" aria-labelledby="hero-title">' +
    '<div class="hero-copy"><p class="eyebrow">Colección de verano</p><h1 id="hero-title">El arte de<br><em>sentirte libre.</em></h1>' +
    '<a class="btn" href="#coleccion">Ver bikinis</a><p class="hero-order-note">Armá tu carrito y coordiná el pedido por WhatsApp.</p></div>' +
    bannerMarkup() + '</section>' +
    '<section class="shell collection" id="coleccion" aria-labelledby="collection-title"><div class="collection-head">' +
    '<h2 id="collection-title">La colección</h2><div class="collection-actions"><label class="sr-only" for="filter-search">Buscar bikinis</label>' +
    '<input id="filter-search" type="search" value="' + e(search) + '" placeholder="Buscar modelo o color" maxlength="80">' +
    '<label for="filter-size">Talle</label>' +
    '<select id="filter-size"><option value="">Todos</option>' +
    sizes.map((size)=>'<option value="' + size + '"' + (size===filter?" selected":"") + '>' + size + '</option>').join("") +
    '</select></div></div><div id="grid">' + statusMarkup("Cargando bikinis…") + '</div></section>';
  if (shop) showGrid();
}

function isAvailable(product) {
  return product.kind==="mix"
    ? ["top","bottom"].every((piece)=>sizes.some((size)=>product.variants[piece+":"+size]))
    : sizes.some((size)=>product.variants["set:"+size]);
}

function searchText(text) {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
}

function productCard(product,withSampleLabel) {
  const available=isAvailable(product);
  const name=e(product.name);
  return '<article class="product-card"><a href="/producto/' + e(product.slug) +
    '" class="product-link" aria-label="' + (available ? 'Elegir talle de ' : 'Ver ficha de ') + name + '">' +
    '<div class="product-photo">' + image(product.images[0],product.name) +
    (!available ? '<span class="stock-label">Agotado</span>' : withSampleLabel && product.demo ? '<span class="stock-label">De muestra</span>' : "") +
    '</div><div class="card-line"><h3>' + name + '</h3><span>' + e(price(product.price)) + '</span></div>' +
    (product.color ? '<p>' + e(product.color) + '</p>' : "") +
    '<span class="card-cta">' + (available ? 'Elegir talle' : 'Ver ficha') + '</span></a></article>';
}

function showGrid() {
  const grid = document.getElementById("grid");
  if (!grid || !shop) return;
  const query=searchText(search.trim());
  const products = shop.products.filter((p)=>
    (!query || searchText([p.name,p.color].join(" ")).includes(query)) && (!filter ||
    (p.kind==="mix" ? isAvailable(p) && (p.variants["top:"+filter] || p.variants["bottom:"+filter]) : p.variants["set:"+filter])));
  if (!products.length) {
    const active=Boolean(filter || query);
    grid.innerHTML = statusMarkup(active ? "No encontramos modelos con esos filtros." : "La colección se está preparando.") +
      (active ? '<button type="button" class="text-button" data-action="clear-filters">Limpiar filtros</button>' : "");
    return;
  }
  const mixed=shop.products.some((p)=>!p.demo);
  grid.innerHTML = '<div class="product-grid">' + products.map((p)=>productCard(p,mixed)).join("") + '</div>';
}

function photoName(product,photo) {
  const view = photo && photoViews[photo.view];
  return view ? product.name + " · " + view : product.name;
}

function galleryMarkup(product) {
  const photo = product.images[mediaIndex] || product.images[0];
  const zoom = photo ? '<button type="button" class="detail-zoom" aria-pressed="false" aria-label="Ampliar foto de ' +
    e(photoName(product,photo)) + '">' + image(photo,photoName(product,photo)) +
    '<span class="zoom-hint" aria-hidden="true"><span class="zoom-icon"></span><span class="zoom-touch">Tocá para acercar</span></span></button>' : "";
  const thumbs = product.images.length > 1 ? '<div class="thumbs" aria-label="Fotos de ' + e(product.name) + '">' + product.images.map((pic,i)=>{
    const label = photoViews[pic.view] || (i===0 ? "Portada" : "Foto " + (i+1));
    return '<button type="button" data-action="photo" data-index="' + i + '" aria-pressed="' + (i===mediaIndex) +
      '" aria-label="Ver ' + label.toLowerCase() + '"><span class="thumb-picture">' +
      image(pic,photoName(product,pic)) + '</span><span class="thumb-caption">' + label + '</span></button>';
  }).join("") + '</div>' : "";
  return zoom ? '<div class="detail-photo">' + zoom + '</div>' + thumbs : "";
}

function renderGallery(gallery,product) {
  gallery.innerHTML=galleryMarkup(product);
  mountPhotoZoom(gallery.querySelector(".detail-zoom"));
}

function detail(slug) {
  current = shop.products.find((p)=>p.slug===slug);
  if (!current) {
    root.innerHTML = '<div class="shell compact-page"><h1>Este modelo ya no está disponible</h1><a class="btn" href="/#coleccion">Ver colección</a></div>';
    return;
  }
  const p=current;
  const available=isAvailable(p);
  document.title = p.name + " · Gregorias";
  const fields = (p.kind==="mix" ? [["top","Talle del top"],["bottom","Talle de la bombacha"]] : [["set","Talle"]]).map(([piece,title])=>{
    const offered = sizes.filter((size)=>Object.hasOwn(p.variants,piece+":"+size));
    return '<fieldset class="size-group" data-size-group="' + piece + '"><legend>' + title + '</legend><div class="sizes">' + offered.map((size)=>
      '<button type="button" class="size" data-action="size" data-piece="' + piece + '" data-size="' + size +
      '" aria-pressed="' + (selected[piece]===size) + '"' + (!p.variants[piece+":"+size]?' disabled aria-label="' + size + ' agotado"':"") +
      '>' + size + '</button>').join("") + '</div><p class="size-error form-error" id="size-error-' + piece + '" role="alert"></p></fieldset>';
  }).join("");
  const facts = [["Color",p.color],["Material",p.fabric],["Cuidados",p.care]].filter(([,value])=>value);
  const related=shop.products.filter((model)=>model.id!==p.id && isAvailable(model)).slice(0,3);
  root.innerHTML = '<div class="shell detail-wrap"><nav class="breadcrumb" aria-label="Ruta"><a href="/#coleccion">Colección</a><span aria-hidden="true">/</span><span>' +
    e(p.name) + '</span></nav><div class="detail"><div class="gallery" data-product-photos></div>' +
    '<section class="detail-copy"><h1>' + e(p.name) + '</h1><p class="detail-price">' +
    e(price(p.price)) + ' <span>UYU</span></p>' +
    (p.demo ? '<p class="small muted">Modelo y precio de muestra</p>' : "") +
    (available ? '<a class="mobile-size-link btn secondary" href="#talles" data-action="choose-size">Elegir talle</a>' : "") +
    '<p class="description">' + e(p.description) + '</p><p class="piece-note">Incluye top y bombacha</p>' +
    '<div id="talles" class="talle-picker">' + fields + '</div><button type="button" data-action="guide" class="text-button">Consultar guía de talles</button>' +
    '<button type="button" class="btn add-btn" data-action="add"' + (available?' aria-describedby="order-note"':" disabled") + '>' +
    (available?"Agregar al carrito":"Agotado") + '</button>' +
    (available ? '<p class="small muted order-note" id="order-note">Armá tu pedido y confirmá disponibilidad por WhatsApp</p>' : "") +
    (facts.length ? '<dl class="facts">' + facts.map(([term,definition])=>'<div><dt>' + term + '</dt><dd>' + e(definition) + '</dd></div>').join("") + '</dl>' : "") +
    '<button type="button" class="text-button" data-action="policy">Envíos y cambios</button></section></div>' +
    (related.length ? '<section class="related" aria-labelledby="related-title"><h2 id="related-title">Más de la colección</h2><div class="product-grid">' +
    related.map((model)=>productCard(model,!p.demo)).join("") + '</div></section>' : "") + '</div>';
  renderGallery(root.querySelector("[data-product-photos]"),p);
}

function setSize(button) {
  const group = button.closest("fieldset");
  selected[button.dataset.piece]=button.dataset.size;
  for (const option of group.querySelectorAll(".size")) option.setAttribute("aria-pressed",String(option===button));
  showSizeError(group,"");
}

function showSizeError(group,message) {
  const error = group.querySelector(".size-error");
  error.textContent = message;
  for (const control of [group,...group.querySelectorAll(".size:not(:disabled)")]) {
    if (message) control.setAttribute("aria-describedby",error.id);
    else control.removeAttribute("aria-describedby");
  }
  if (message) group.setAttribute("aria-invalid","true");
  else group.removeAttribute("aria-invalid");
}

function validateSizes() {
  let firstMissing;
  for (const group of root.querySelectorAll("[data-size-group]")) {
    const piece = group.dataset.sizeGroup;
    const valid = current.variants[piece+":"+selected[piece]];
    showSizeError(group,valid ? "" : missingSize[piece]);
    if (!valid) firstMissing ||= group;
  }
  if (!firstMissing) return true;
  firstMissing.querySelector(".size:not(:disabled)")?.focus({preventScroll:true});
  firstMissing.scrollIntoView({block:"nearest"});
  return false;
}

function cartKeyFor(row) {
  return [row.id,row.size||"",row.top||"",row.bottom||""].join("|");
}

function addItem() {
  if (!validateSizes()) return;
  const item = current.kind==="mix" ? {top:selected.top,bottom:selected.bottom} : {size:selected.set};
  item.id = current.id;
  item.quantity = 1;
  const existing = cart.find((r)=>cartKeyFor(r)===cartKeyFor(item));
  if (existing) {
    if (existing.quantity >= 10) {notify("Podés agregar hasta 10 unidades por combinación.");return;}
    existing.quantity++;
  } else {
    if (cart.length===20) {notify("El carrito está lleno.");return;}
    cart.push(item);
  }
  checkoutId=undefined;
  storeCart();
  drawerStep="bag";
  showBag();
}

function cartLines() {
  return cart.map((item)=>{
    const p = shop?.products.find((product)=>product.id===item.id);
    const description = item.size ? "Talle " + item.size : "Top " + item.top + " · Bombacha " + item.bottom;
    return {item,p,description,available:Boolean(p && (p.kind==="mix"
      ? p.variants["top:"+item.top] && p.variants["bottom:"+item.bottom] : p.variants["set:"+item.size]))};
  });
}

function orderItems(rows) {
  return rows.map(({p,item,description,available},i)=>'<div class="bag-item">' + (p ? image(p.images[0],p.name) : '<span class="image-placeholder"></span>') +
    '<div><strong>' + e(p?.name || "Modelo no disponible") + '</strong><p>' + e(description) + '</p>' +
    (!available ? '<p class="form-error">Esta combinación ya no está disponible.</p>' : "") +
    '<div class="quantity"><button type="button" data-action="qty" data-i="' + i + '" data-change="-1" aria-label="Quitar una unidad">−</button><span>' + item.quantity +
    '</span><button type="button" data-action="qty" data-i="' + i + '" data-change="1" aria-label="Agregar una unidad"' + (item.quantity>=10?" disabled":"") + '>+</button></div></div>' +
    '<div class="line-end">' + (p ? e(price(p.price*item.quantity)) : "") + '<button type="button" data-action="remove" data-i="' + i + '" class="text-button">Quitar</button></div></div>').join("");
}

function showBag(message="") {
  const rows=cartLines();
  const subtotal=rows.reduce((sum,r)=>sum+(r.p?.price||0)*r.item.quantity,0);
  const unavailable=rows.some((r)=>!r.available);
  const canCheckout = Boolean(shop && shop.checkoutEnabled!==false);
  const whatsapp = whatsappOrder(shop?.whatsapp,rows,subtotal);
  const checkoutLink = whatsapp ? '<a class="btn whatsapp-order" href="' + e(whatsapp) +
    '" target="_blank" rel="noopener noreferrer">Pedir por WhatsApp</a><p class="small muted">Vas a ver el mensaje listo para enviar. Gregorias confirma el pago y la entrega.</p>' :
    (unavailable ? '<p class="small muted">Quitá los talles agotados para continuar.</p>' : "");
  const onlinePayment = canCheckout && (!whatsapp || !shop.demo)
    ? '<button type="button" data-action="checkout" class="btn secondary"' + (unavailable?" disabled":"") + '>' +
      (shop.demo ? 'Probar pedido' : 'Pagar online') + '</button>' : "";
  const next = drawerStep==="checkout" && canCheckout && rows.length && !unavailable;
  bag.innerHTML = '<div class="drawer-head"><h2 id="drawer-title">' + (next ? "Tu pedido" : "Tu carrito") + '</h2>' +
    '<button type="button" class="close-button" data-action="close" aria-label="Cerrar carrito">×</button></div>' +
    (next ? checkoutForm(rows,subtotal,message) : '<div class="drawer-content">' +
      (message ? '<p class="form-error" role="alert">' + e(message) + '</p>' : "") +
      (rows.length ? orderItems(rows) : '<p class="muted">Tu carrito está vacío.</p><a class="btn" href="/#coleccion">Ver bikinis</a>') +
      '</div>' + (rows.length ? '<div class="drawer-foot"><div class="total"><span>Subtotal</span><strong>' + e(price(subtotal)) +
      '</strong></div><p class="small muted">Precios en pesos uruguayos.</p>' +
      checkoutLink + onlinePayment + '</div>' : ""));
  if (!bag.open) bag.showModal();
}

function checkoutForm(rows,subtotal,message) {
  if (!shop.delivery.length) return '<div class="drawer-content"><p>La tienda aún está configurando sus entregas.</p><button type="button" data-action="back-bag" class="text-button">Volver al carrito</button></div>';
  chosenDelivery = shop.delivery.some((d)=>d.id===chosenDelivery) ? chosenDelivery : shop.delivery[0].id;
  const delivery = shop.delivery.find((d)=>d.id===chosenDelivery);
  return '<form id="checkout-form" class="checkout-form"><div class="drawer-content">' +
    '<button type="button" data-action="back-bag" class="text-button">Volver al carrito</button>' +
    '<ul class="review-items">' + rows.map((r)=>'<li><span>' + e(r.p.name) + ' × ' + r.item.quantity +
    '<small>' + e(r.description) + '</small></span><span>' + e(price(r.p.price*r.item.quantity)) + '</span></li>').join("") + '</ul>' +
    '<fieldset class="delivery-options"><legend>Entrega</legend>' + shop.delivery.map((m)=>
      '<label><input type="radio" name="delivery" value="' + e(m.id) + '"' + (m.id===chosenDelivery?" checked":"") + '><span><strong>' + e(m.name) +
      '</strong><small>' + e(m.info) + '</small></span><span>' + (m.price ? e(price(m.price)) : "Sin costo") + '</span></label>').join("") + '</fieldset>' +
    (shop.demo
      ? '<p class="muted">Esta compra es de prueba y no genera un cobro.</p><label class="field">Resultado del pago<select name="outcome"><option value="paid">Aprobado</option><option value="canceled">Rechazado</option><option value="pending">Pendiente</option></select></label>'
      : '<div class="customer"><label class="field">Nombre completo<input name="name" autocomplete="name" maxlength="95" required></label>' +
      '<label class="field">Correo<input type="email" name="email" autocomplete="email" maxlength="160" required></label>' +
      '<label class="field">Teléfono<input type="tel" name="phone" autocomplete="tel" maxlength="30" required></label>' +
      '<label id="address-field" class="field"' + (delivery.address?"":" hidden") + '>Dirección, localidad y departamento<input name="address" autocomplete="street-address" maxlength="350"' +
      (delivery.address?" required":" disabled") + '></label></div>') +
    '<p class="form-error" id="checkout-error" role="alert">' + e(message) + '</p></div><div class="drawer-foot">' +
    '<div class="total"><span>Total con entrega</span><strong id="checkout-total">' + e(price(subtotal+delivery.price)) +
    '</strong></div><button class="btn" type="submit">' + (shop.demo?"Simular compra":"Pagar con Mercado Pago") + '</button></div></form>';
}

function updateDelivery(form) {
  chosenDelivery = form.elements.delivery.value;
  checkoutId=undefined;
  const delivery = shop.delivery.find((d)=>d.id===chosenDelivery);
  const total=cartLines().reduce((sum,r)=>sum+(r.p?.price||0)*r.item.quantity,delivery.price);
  document.getElementById("checkout-total").textContent=price(total);
  const address=document.getElementById("address-field");
  if (address) {
    address.hidden=!delivery.address;
    address.lastElementChild.required=delivery.address;
    address.lastElementChild.disabled=!delivery.address;
  }
}

async function submitCheckout(form) {
  if (submitting) return;
  submitting = true;
  const data = new FormData(form);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  const actionText=button.textContent;
  button.textContent = "Preparando el pedido…";
  checkoutId ||= crypto.randomUUID();
  try {
    const value = await write("/api/checkout",{
      requestId:checkoutId,delivery:chosenDelivery,outcome:data.get("outcome"),
      seenTotal:cartLines().reduce((sum,r)=>sum+(r.p?.price||0)*r.item.quantity,shop.delivery.find((d)=>d.id===chosenDelivery).price),
      items:cartLines().map(({item,p})=>({...item,price:p?.price})),
      customer:{name:data.get("name"),email:data.get("email"),phone:data.get("phone"),address:data.get("address")},
    });
    lastPurchase = value.receipt;
    checkoutId=undefined;
    if (value.payUrl) {
      try { sessionStorage.setItem("gregorias:purchase",value.receipt); } catch {}
      location.assign(value.payUrl);
      return;
    }
    bag.close();
    history.pushState(null,"","/pedido/" + value.receipt);
    await navigate();
  } catch (error) {
    if (error.status === 409) {
      checkoutId=undefined;
      await load().catch(()=>{});
      drawerStep="bag";
      showBag(error.message);
    } else {
      const message=document.getElementById("checkout-error");
      if (message) message.textContent = error.message;
    }
  } finally {
    submitting=false;
    button.disabled=false;
    button.textContent=actionText;
  }
}

async function receipt(token) {
  document.title="Tu pedido · Gregorias";
  root.innerHTML='<div class="shell compact-page">' + statusMarkup("Buscando tu pedido…") + '</div>';
  const order=await api("/api/receipts/" + token);
  let previous=lastPurchase;
  try { previous ||= sessionStorage.getItem("gregorias:purchase"); } catch {}
  if (previous===token && order.payment==="paid") {
    cart=[];storeCart();checkoutId=undefined;lastPurchase=undefined;
    try {sessionStorage.removeItem("gregorias:purchase");} catch {}
  }
  const message = {
    paid:"Tu pedido quedó registrado.",
    canceled:"Podés volver al carrito para intentarlo de nuevo.",
    pending:"Actualizá esta página para consultar el estado.",
    review:"Gregorias tiene que revisar este pago.",
    refunded:"El cobro de este pedido se devolvió.",
  }[order.payment];
  root.innerHTML = '<section class="shell compact-page receipt"><p class="eyebrow">' + (order.mode==="demo"?"Pedido de prueba":"Confirmación") +
    '</p><h1>' + e(labelPayment(order.payment)) + '</h1><p>' + e(message) + '</p><div class="receipt-box"><p><strong>Pedido ' +
    e(order.receipt.slice(0,8).toUpperCase()) + '</strong></p><ul class="review-items">' + order.items.map((item)=>
      '<li><span>' + e(item.name) + ' × ' + item.quantity + '<small>' + e(item.size) + '</small></span><span>' + e(price(item.price*item.quantity)) + '</span></li>').join("") +
    '</ul><p class="muted">' + e(order.delivery.name) + (order.payment==="paid"?" · "+e(labelDelivery(order.fulfillment)):"") + '</p><div class="total"><span>Total</span><strong>' +
    e(price(order.total)) + '</strong></div></div><a class="btn" href="/#coleccion">Volver a la colección</a>' +
    (order.payment==="pending"?'<button type="button" class="text-button" data-action="retry">Actualizar estado</button>':"") +
    (order.payment==="canceled" && cart.length?'<button type="button" class="text-button" data-action="bag">Volver al carrito</button>':"") + '</section>';
}

function information(kind) {
  const data=shop||{};
  const whatsapp = whatsappLink(data.whatsapp);
  const [title,body]={
    guide:()=>["Guía de talles",sizeGuideMarkup(current,data.sizeGuide)],
    policy:()=>["Envíos y cambios",shippingPolicyMarkup(data)],
    withdrawal:()=>["Botón de arrepentimiento","<p>Si necesitás dejar sin efecto una compra a distancia, comunicate con Gregorias indicando el número de pedido y el correo de la compra.</p>"],
  }[kind]();
  info.innerHTML='<div class="drawer-head"><h2 id="info-title">' + title + '</h2><button type="button" class="close-button" data-action="close" aria-label="Cerrar">×</button></div>' +
    '<div class="info-body">' + body + '<div class="info-contact">' +
    (data.contact ? '<p>Contacto ' + e(data.contact) + '</p>' : "") +
    '<a href="' + e(whatsapp || "https://www.instagram.com/thegregorias_/") + '" target="_blank" rel="noopener noreferrer" class="text-button">' +
    (whatsapp ? "Consultar por WhatsApp" : "Gregorias en Instagram") + '</a>' +
    '</div></div>';
  info.showModal();
}

async function navigate() {
  section=location.pathname.replace(/\/$/,"") || "/";
  current=undefined;
  document.body.classList.toggle("admin-view",section==="/admin");
  if (section === "/admin") {
    document.title="Panel · Gregorias";
    root.innerHTML='<div class="shell compact-page"><p>Cargando el panel…</p></div>';
    const {mountAdmin}=await import("/admin.js");
    await mountAdmin(root,notify);
    return;
  }
  if (section === "/") {
    home();
    await load();
    if (location.hash==="#coleccion") document.getElementById("coleccion")?.scrollIntoView();
    return;
  }
  if (section.startsWith("/producto/")) {
    root.innerHTML='<div class="shell compact-page"><p>Cargando bikini…</p></div>';
    await load();
    detail(section.split("/")[2]);
    if (location.hash==="#talles") document.getElementById("talles")?.scrollIntoView();
    return;
  }
  if (section.startsWith("/pedido/")) {
    void load().catch(()=>{});
    await receipt(section.split("/")[2]);
  }
}

profileToggle.addEventListener("click",(event)=>{
  if (profileMenu.open && event.timeStamp - lastProfileTap <= 850) {
    event.preventDefault();
    location.assign("/admin");
    return;
  }
  lastProfileTap = event.timeStamp;
});

profileMenu.addEventListener("keydown",(event)=>{
  if (event.key === "Escape" && profileMenu.open) {
    profileMenu.open = false;
    profileToggle.focus();
  }
  if (event.target === profileToggle && event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
});

document.addEventListener("click",(event)=>{
  if (profileMenu.open && (!profileMenu.contains(event.target) || profileContact.contains(event.target))) profileMenu.open = false;
  if (event.target===bag || event.target===info) {event.target.close();return;}
  const button=event.target.closest("[data-action]");
  if (!button) return;
  const action=button.dataset.action;
  if (action==="close") button.closest("dialog")?.close();
  if (["guide","policy","withdrawal"].includes(action)) information(action);
  if (action==="retry") void navigate().catch(shopError);
  if (action==="choose-size") {
    event.preventDefault();
    const picker=document.getElementById("talles");
    picker.querySelector(".size:not(:disabled)")?.focus({preventScroll:true});
    picker.scrollIntoView({block:"start"});
  }
  if (action==="size") setSize(button);
  if (action==="clear-filters") {
    search="";
    filter="";
    document.getElementById("filter-search").value="";
    document.getElementById("filter-size").value="";
    showGrid();
    document.getElementById("filter-search").focus({preventScroll:true});
  }
  if (action==="photo" && current) {
    mediaIndex=Number(button.dataset.index);
    const gallery=button.closest("[data-product-photos]");
    renderGallery(gallery,current);
    gallery.querySelector('[data-action="photo"][data-index="' + mediaIndex + '"]')?.focus({preventScroll:true});
  }
  if (action==="add") addItem();
  if (action==="bag") {
    drawerStep="bag";
    if (!shop) {void load().then(()=>showBag()).catch((error)=>notify(error.message));return;}
    showBag();
  }
  if (action==="qty" || action==="remove") {
    const index=Number(button.dataset.i);
    const line=cart[index];
    if (!line) return;
    const change=Number(button.dataset.change||0);
    if (action==="remove" || line.quantity+change===0) cart.splice(index,1);
    else line.quantity=Math.min(10,line.quantity+change);
    checkoutId=undefined;storeCart();showBag();
    bag.querySelector('[data-action="' + action + '"][data-i="' + index + '"]')?.focus();
  }
  if (action==="checkout" || action==="back-bag") {
    drawerStep=action==="checkout" ? "checkout" : "bag";
    showBag();
  }
});

document.addEventListener("change",(event)=>{
  if (event.target.id==="filter-size") {filter=event.target.value;showGrid();}
  if (event.target.name==="delivery" && event.target.closest("#checkout-form")) updateDelivery(event.target.form);
  if (event.target.name==="outcome") checkoutId=undefined;
});
document.addEventListener("input",(event)=>{
  if (event.target.id==="filter-search") {search=event.target.value;showGrid();}
});
document.addEventListener("submit",(event)=>{
  if (event.target.id!=="checkout-form") return;
  event.preventDefault();
  void submitCheckout(event.target);
});
window.addEventListener("popstate",()=>{
  if ((location.pathname.replace(/\/$/,"") || "/") !== section) location.reload();
});
storeCart();
void navigate().catch(shopError);

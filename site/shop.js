import {api,write,e,price,image,sizes,labelPayment,labelDelivery} from "/shared.js";
import {bannerMarkup,mountBanner} from "/banner.js";
import {mountPhotoZoom} from "/photo-zoom.js";
import {whatsappLink,whatsappOrder} from "/ordering.js";
import {photoViews,shippingPolicyMarkup,sizeGuideMarkup} from "/product-info.js";
import {cartLineLimit,lineQuantityLimit,lineKey,stockKey,stockFor,summarizeCart,variantLabel} from "/inventory.js";

const root = document.querySelector("main");
const bag = document.getElementById("bag");
const info = document.getElementById("info");
const profileMenu = document.getElementById("profile-menu");
const profileToggle = profileMenu.querySelector("summary");
const profileContact = document.getElementById("profile-contact");
const cartKey = "gregorias:bolsa:v1";
const collectionKey = "gregorias:coleccion:v1";
const whatsappKey = "gregorias:pedido-wa:v1";
const filterLabels = {top:"Top",bottom:"Bombacha",set:"Conjunto"};
const missingSize = {
  top:"Te falta elegir el talle del top",
  bottom:"Te falta elegir el talle de la bombacha",
  set:"Te falta elegir el talle del conjunto",
};
let shop;
let cart = restoreCart();
let section = location.pathname.replace(/\/$/,"") || "/";
const initialQuery = new URLSearchParams(location.search);
let filters = Object.fromEntries(Object.keys(filterLabels).map((key)=>[key,sizes.includes(initialQuery.get(key)) ? initialQuery.get(key) : ""]));
if (filters.set) filters.top=filters.bottom="";
let search = (initialQuery.get("q") || "").slice(0,80);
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
let preparingWhatsApp = false;
let editLine = null;
let rememberedQuote = savedQuote();
let lastProfileTap = -Infinity;
let headerOnScreen = true;
const bagShortcut = document.createElement("button");
bagShortcut.type = "button";
bagShortcut.className = "bag-shortcut plain";
bagShortcut.dataset.action = "bag";
bagShortcut.hidden = true;
bagShortcut.innerHTML = '<span class="bag-symbol" aria-hidden="true"></span><span class="bag-count"></span>';
document.body.append(bagShortcut);
new IntersectionObserver(([entry])=>{
  headerOnScreen=entry.isIntersecting;
  updateBagShortcut();
}).observe(document.querySelector(".header"));

function restoreCart() {
  try {
    const rows = JSON.parse(localStorage.getItem(cartKey) || "[]");
    return Array.isArray(rows) ? rows.filter((r)=>r && typeof r.id === "string" &&
      Number.isInteger(r.quantity) && r.quantity > 0 && r.quantity <= lineQuantityLimit).slice(0,cartLineLimit) : [];
  } catch { return []; }
}

function storeCart() {
  try { localStorage.setItem(cartKey,JSON.stringify(cart)); } catch {}
  document.getElementById("bag-count").textContent = cart.reduce((total,r)=>total+r.quantity,0);
  updateBagShortcut();
}

function updateBagShortcut() {
  const count = cart.reduce((total,row)=>total+row.quantity,0);
  bagShortcut.hidden = !count || headerOnScreen || section==="/admin";
  bagShortcut.lastElementChild.textContent = count;
  bagShortcut.setAttribute("aria-label","Abrir carrito con " + count + (count===1 ? " artículo" : " artículos"));
}

function collectionMemory() {
  try {
    const state=JSON.parse(sessionStorage.getItem(collectionKey));
    return state && (state.query==="" || state.query?.startsWith("?")) && Number.isFinite(state.y) ? state : null;
  } catch { return null; }
}

function collectionHref() {
  return "/" + (collectionMemory()?.query || "") + "#coleccion";
}

function saveCollectionQuery() {
  const query = new URLSearchParams();
  if (search.trim()) query.set("q",search.trim());
  for (const [key,value] of Object.entries(filters)) if (value) query.set(key,value);
  const params = query.size ? "?" + query.toString() : "";
  history.replaceState(history.state,"","/" + params + location.hash);
}

function rememberCollection() {
  const state = {query:location.search,y:scrollY};
  try { sessionStorage.setItem(collectionKey,JSON.stringify(state)); } catch {}
  history.replaceState({...history.state,collection:state},"",location.href);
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
  let initializedPrices = false;
  for (const item of cart) {
    const product = shop.products.find(({id})=>id===item.id);
    if (product && !Number.isSafeInteger(item.price)) {
      item.price=product.price;
      initializedPrices=true;
    }
  }
  if (initializedPrices) storeCart();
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
    '<a class="btn hero-cta" href="#coleccion">Ver bikinis<span aria-hidden="true">↓</span></a>' +
    '<p class="hero-order-note">Armá tu carrito y coordiná el pedido por WhatsApp.</p></div>' +
    bannerMarkup() + '</section>' +
    '<section class="shell collection" id="coleccion" aria-labelledby="collection-title"><div class="collection-head">' +
    '<h2 id="collection-title">La colección</h2><div class="collection-actions"><label class="sr-only" for="filter-search">Buscar bikinis</label>' +
    '<input id="filter-search" type="search" value="' + e(search) + '" placeholder="Buscar modelo o color" maxlength="80">' +
    '<div class="collection-sizes">' + Object.entries(filterLabels).map(([key,label])=>
      '<label>' + label + '<select data-filter-piece="' + key + '"><option value="">Todos</option>' +
      sizes.map((size)=>'<option value="' + size + '"' + (size===filters[key]?" selected":"") + '>' + size + '</option>').join("") +
      '</select></label>'
    ).join("") + '</div></div></div><div id="grid">' + statusMarkup("Cargando bikinis…") + '</div></section>';
  if (shop) showGrid();
}

function isAvailable(product) {
  return product.kind==="mix"
    ? ["top","bottom"].every((piece)=>sizes.some((size)=>product.variants[piece+":"+size]))
    : sizes.some((size)=>product.variants["set:"+size]);
}

function matchesSizes(product) {
  if (filters.set) return product.kind==="set" && stockFor(product,"set:"+filters.set)>0;
  if (!filters.top && !filters.bottom) return true;
  return product.kind==="mix" && isAvailable(product) &&
    (!filters.top || stockFor(product,"top:"+filters.top)>0) &&
    (!filters.bottom || stockFor(product,"bottom:"+filters.bottom)>0);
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
    (!query || searchText([p.name,p.color].join(" ")).includes(query)) && matchesSizes(p));
  if (!products.length) {
    const active=Boolean(query || Object.values(filters).some(Boolean));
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
    root.innerHTML = '<div class="shell compact-page"><h1>Este modelo ya no está disponible</h1><a class="btn" href="' + e(collectionHref()) + '">Ver colección</a></div>';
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
  root.innerHTML = '<div class="shell detail-wrap"><nav class="breadcrumb" aria-label="Ruta"><a href="' + e(collectionHref()) + '">Colección</a><span aria-hidden="true">/</span><span>' +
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

function addItem() {
  if (!validateSizes()) return;
  const item = current.kind==="mix" ? {top:selected.top,bottom:selected.bottom} : {size:selected.set};
  const message = replaceCartLine({...item,id:current.id,quantity:1,price:current.price});
  if (message) {
    notify(message);
    return;
  }
  drawerStep="bag";
  showBag();
}

function shortageMessage(row) {
  if (!row.p) return "Este modelo ya no está disponible.";
  return row.shortages.map(({variant,stock})=>variantLabel(variant) +
    (stock ? " · quedan " + stock + " en stock." : " · agotado.")).join(" ");
}

function cartChanged(next) {
  cart=next;
  checkoutId=undefined;
  editLine=null;
  storeCart();
}

function replaceCartLine(item, index = -1) {
  const next = cart.filter((_,i)=>i!==index);
  let target = next.findIndex((row)=>lineKey(row)===lineKey(item));
  if (target >= 0) {
    const same = next[target];
    next[target] = {...same,quantity:same.quantity+item.quantity};
    const product = shop.products.find(({id})=>id===item.id);
    if (Number.isSafeInteger(item.price) && same.price===product?.price) next[target].price=item.price;
  } else {
    if (next.length===cartLineLimit) return "El carrito está lleno.";
    target = index<0 ? next.length : index;
    next.splice(target,0,item);
  }
  if (next[target].quantity>lineQuantityLimit) return "Podés agregar hasta 10 unidades por combinación.";
  const row = summarizeCart(next,shop.products).lines[target];
  if (!row.available) return shortageMessage(row);
  cartChanged(next);
  return "";
}

function cartLines() {
  return summarizeCart(cart,shop?.products || []).lines;
}

function changedPrice({p,item}) {
  return Boolean(p && Number.isSafeInteger(item.price) && p.price!==item.price);
}

function editTalles({p,item}, index) {
  const {demand} = summarizeCart(cart.filter((_,i)=>i!==index),shop.products);
  const fields = p.kind==="mix" ? [["top","top","Top"],["bottom","bottom","Bombacha"]] : [["set","size","Conjunto"]];
  let allOffered = true;
  const controls = fields.map(([piece,key,label])=>{
    const offered=sizes.filter((size)=>{
      const variant=piece+":"+size;
      return stockFor(p,variant)-(demand.get(stockKey(p.id,variant))?.quantity || 0)>=item.quantity;
    });
    allOffered &&= offered.length>0;
    const options = offered.map((size)=>'<option value="' + size + '"' + (editLine.values[key]===size ? ' selected' : '') + '>' + size + '</option>');
    return '<label class="field">Talle de ' + label.toLowerCase() + '<select name="' + key + '" required>' +
      '<option value="">Elegí talle</option>' + options.join("") + '</select></label>';
  }).join("");
  return '<form id="bag-size-form" class="bag-size-form"><div class="bag-size-fields">' + controls + '</div>' +
    (allOffered ? "" : '<p class="small">Bajá la cantidad para ver más opciones.</p>') +
    '<p class="form-error" role="alert"></p><div class="bag-size-actions"><button class="btn secondary" type="submit"' +
    (allOffered ? '' : ' disabled') + '>Guardar talles</button><button class="text-button" type="button" data-action="cancel-size">Cancelar</button></div></form>';
}

function orderItems(rows,demand) {
  return rows.map((row,i)=>{
    const {p,item,description,available,keys} = row;
    const canAdd = available && item.quantity<lineQuantityLimit && keys.every((key)=>demand.get(key).quantity<demand.get(key).stock);
    const editing = p && editLine?.index===i;
    return '<div class="bag-item">' + (p ? image(p.images[0],p.name) : '<span class="image-placeholder"></span>') +
      '<div><strong>' + e(p?.name || "Modelo no disponible") + '</strong><p>' + e(description) + '</p>' +
      (!available ? '<p class="form-error">' + e(shortageMessage(row)) + '</p>' : "") +
      (changedPrice(row) ? '<p class="form-error">Antes ' + e(price(item.price)) + ' · Ahora ' + e(price(p.price)) + '</p>' : "") +
      '<div class="quantity"><button type="button" data-action="qty" data-i="' + i + '" data-change="-1" aria-label="Quitar una unidad">−</button><span>' + item.quantity +
      '</span><button type="button" data-action="qty" data-i="' + i + '" data-change="1" aria-label="Agregar una unidad"' +
      (canAdd ? "" : " disabled") + '>+</button></div>' +
      (p ? '<button class="text-button bag-edit-size" type="button" data-action="edit-size" data-i="' + i + '" aria-expanded="' +
        Boolean(editing) + '">Cambiar talle</button>' : "") + '</div>' +
      '<div class="line-end">' + (p ? e(price(p.price*item.quantity)) : "") + '<button type="button" data-action="remove" data-i="' + i +
      '" class="text-button">Quitar</button></div>' + (editing ? editTalles(row,i) : "") + '</div>';
  }).join("");
}

function showBag(message="") {
  const {lines:rows,demand,subtotal} = summarizeCart(cart,shop?.products || []);
  const unavailable=rows.some((r)=>!r.available);
  const repriced=rows.some(changedPrice);
  const canCheckout = Boolean(shop && shop.checkoutEnabled!==false);
  const whatsapp = whatsappOrder(shop?.whatsapp,rows,subtotal);
  const checkoutLink = repriced
    ? '<button class="btn" type="button" data-action="accept-prices">Aceptar nuevos precios</button>'
    : unavailable ? '<p class="small muted">Corregí las líneas marcadas para continuar.</p>'
    : whatsapp ? (shop.whatsappOrdersEnabled
      ? '<button class="btn whatsapp-order" type="button" data-action="whatsapp"' + (preparingWhatsApp ? ' disabled' : '') +
        '>' + (preparingWhatsApp ? 'Preparando el pedido…' : 'Pedir por WhatsApp') + '</button>'
      : '<a class="btn whatsapp-order" href="' + e(whatsapp) + '" target="_blank" rel="noopener noreferrer">Pedir por WhatsApp</a>') +
      '<p class="small muted">Gregorias confirma la disponibilidad, el pago y la entrega.</p>' : "";
  const onlinePayment = canCheckout && (!whatsapp || !shop.demo)
    ? '<button type="button" data-action="checkout" class="btn secondary"' + (unavailable||repriced||preparingWhatsApp?" disabled":"") + '>' +
      (shop.demo ? 'Probar pedido' : 'Pagar online') + '</button>' : "";
  const next = drawerStep==="checkout" && canCheckout && rows.length && !unavailable && !repriced;
  const scroll = bag.open ? bag.querySelector(".drawer-content")?.scrollTop || 0 : 0;
  bag.innerHTML = '<div class="drawer-head"><h2 id="drawer-title">' + (next ? "Tu pedido" : "Tu carrito") + '</h2>' +
    '<button type="button" class="close-button" data-action="close" aria-label="Cerrar carrito">×</button></div>' +
    (next ? checkoutForm(rows,subtotal,message) : '<div class="drawer-content">' +
      (message ? '<p class="form-error" role="alert">' + e(message) + '</p>' : "") +
      (rows.length ? orderItems(rows,demand) : '<p class="muted">Tu carrito está vacío.</p><a class="btn" href="' + e(collectionHref()) + '">Ver bikinis</a>') +
      '</div>' + (rows.length ? '<div class="drawer-foot"><div class="total"><span>Subtotal</span><strong>' + e(price(subtotal)) +
      '</strong></div><p class="small muted">Precios en pesos uruguayos.</p>' +
      checkoutLink + onlinePayment + '</div>' : ""));
  if (!bag.open) bag.showModal();
  if (scroll) bag.querySelector(".drawer-content").scrollTop=scroll;
}

function savedQuote() {
  try { return JSON.parse(localStorage.getItem(whatsappKey)); } catch { return null; }
}

function rememberQuote(value) {
  rememberedQuote=value;
  try {
    if (value) localStorage.setItem(whatsappKey,JSON.stringify(value));
    else localStorage.removeItem(whatsappKey);
  } catch {}
}

function quoteSignature(items) {
  return JSON.stringify(items.map((item)=>[lineKey(item),item.quantity,item.price]).sort((a,b)=>a[0].localeCompare(b[0])));
}

async function prepareWhatsApp() {
  if (preparingWhatsApp) return;
  const rows=cartLines();
  if (!rows.length || rows.some((row)=>!row.available || changedPrice(row))) return;
  const items=rows.map(({item})=>item);
  const signature=quoteSignature(items);
  const saved=savedQuote() || rememberedQuote;
  const requestId=saved?.signature===signature ? saved.requestId : crypto.randomUUID();
  rememberQuote({signature,requestId});
  preparingWhatsApp=true;
  showBag();
  let message="";
  try {
    const order=await write("/api/whatsapp-orders",{requestId,items});
    const snapshot=order.items.map((item)=>({p:item,item,description:item.size,available:true}));
    const url=whatsappOrder(order.whatsapp,snapshot,order.total,order.reference);
    if (url && quoteSignature(cart)===signature && bag.open) {
      location.assign(url);
      return;
    }
    message="Revisá el carrito y volvé a abrir el pedido por WhatsApp.";
  } catch (error) {
    if (error.code==="order_closed") rememberQuote(null);
    if (error.status===409) await load().catch(()=>{});
    message=error.message;
  } finally {
    preparingWhatsApp=false;
    if (bag.open) showBag(message);
  }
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
  updateBagShortcut();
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
    const saved=history.state?.collection || (location.hash==="#coleccion" ? collectionMemory() : null);
    if (saved?.query===location.search) window.scrollTo({top:saved.y,behavior:"instant"});
    else if (location.hash==="#coleccion") document.getElementById("coleccion")?.scrollIntoView();
    return;
  }
  if (section.startsWith("/producto/")) {
    document.querySelector('.nav-links a').href=collectionHref();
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
  if (section==="/" && event.target.closest("#grid .product-link")) rememberCollection();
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
    document.getElementById("filter-search").value="";
    for (const select of document.querySelectorAll("[data-filter-piece]")) {
      filters[select.dataset.filterPiece]=select.value="";
    }
    saveCollectionQuery();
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
    if (action==="remove" || line.quantity+change===0) cartChanged(cart.filter((_,i)=>i!==index));
    else if (change<0) cartChanged(cart.map((item,i)=>i===index ? {...item,quantity:item.quantity+change} : item));
    else {
      const message=replaceCartLine({...line,quantity:line.quantity+change},index);
      if (message) {showBag(message);return;}
    }
    showBag();
    bag.querySelector('[data-action="' + action + '"][data-i="' + index + '"]' +
      (action==="qty" ? '[data-change="' + change + '"]:not(:disabled)' : ""))?.focus();
  }
  if (action==="edit-size") {
    const index=Number(button.dataset.i);
    editLine={index,values:{...cart[index]}};
    showBag();
    bag.querySelector("#bag-size-form select")?.focus();
  }
  if (action==="cancel-size") {
    const index=editLine?.index;
    editLine=null;
    showBag();
    bag.querySelector('[data-action="edit-size"][data-i="' + index + '"]')?.focus();
  }
  if (action==="accept-prices") {
    cartChanged(cartLines().map(({p,item})=>p ? {...item,price:p.price} : item));
    showBag();
  }
  if (action==="whatsapp") void prepareWhatsApp();
  if (action==="checkout" || action==="back-bag") {
    drawerStep=action==="checkout" ? "checkout" : "bag";
    showBag();
  }
});

document.addEventListener("change",(event)=>{
  const {filterPiece}=event.target.dataset;
  if (filterPiece) {
    filters[filterPiece]=event.target.value;
    if (event.target.value) {
      for (const input of document.querySelectorAll("[data-filter-piece]")) {
        const piece=input.dataset.filterPiece;
        if ((piece==="set") !== (filterPiece==="set")) filters[piece]=input.value="";
      }
    }
    saveCollectionQuery();
    showGrid();
  }
  if (editLine && event.target.form?.id==="bag-size-form") editLine.values[event.target.name]=event.target.value;
  if (event.target.name==="delivery" && event.target.closest("#checkout-form")) updateDelivery(event.target.form);
  if (event.target.name==="outcome") checkoutId=undefined;
});
document.addEventListener("input",(event)=>{
  if (event.target.id==="filter-search") {
    search=event.target.value;
    saveCollectionQuery();
    showGrid();
  }
});
document.addEventListener("submit",(event)=>{
  const form=event.target;
  if (form.id==="bag-size-form" && editLine) {
    event.preventDefault();
    const {index}=editLine;
    const {id,quantity,price:seenPrice}=cart[index];
    const talles=Object.fromEntries(new FormData(form));
    const message=replaceCartLine({id,quantity,price:seenPrice,...talles},index);
    if (message) form.querySelector(".form-error").textContent=message;
    else {
      showBag();
      bag.querySelector('[data-action="edit-size"][data-i="' + Math.min(index,cart.length-1) + '"]')?.focus();
    }
    return;
  }
  if (event.target.id!=="checkout-form") return;
  event.preventDefault();
  void submitCheckout(event.target);
});
bag.addEventListener("close",()=>{editLine=null;});
window.addEventListener("popstate",()=>{
  if ((location.pathname.replace(/\/$/,"") || "/") !== section) location.reload();
});
storeCart();
void navigate().catch(shopError);

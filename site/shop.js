import {api,write,e,price,image,sizes,labelPayment,labelDelivery} from "/shared.js";

const root = document.querySelector("main");
const bag = document.getElementById("bag");
const info = document.getElementById("info");
const cartKey = "gregorias:bolsa:v1";
let shop;
let cart = restoreCart();
let section = location.pathname.replace(/\/$/,"") || "/";
let filter = "";
let current;
let selected = {};
let mediaIndex = 0;
let drawerStep = "bag";
let chosenDelivery = "";
let lastPurchase;
let timer;
let checkoutId;
let submitting = false;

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
  const notice = document.getElementById("notice");
  notice.hidden = !shop.demo;
  if (shop.checkoutEnabled===false) notice.textContent = "Vista previa · Catálogo de muestra";
  if (section === "/") showGrid();
}

function home() {
  document.title = "Gregorias · Bikinis";
  root.innerHTML = '<section class="hero shell" aria-labelledby="hero-title">' +
    '<div class="hero-copy"><p class="eyebrow">Colección de verano</p><h1 id="hero-title">El arte de<br><em>sentirte libre.</em></h1>' +
    '<a class="btn" href="#coleccion">Ver bikinis</a></div>' +
    '<figure class="hero-image"><img alt="Bikini a lunares sobre lino, con lentes de sol" src="/assets/campaign.jpg" fetchpriority="high" width="1536" height="1024"></figure></section>' +
    '<section class="shell collection" id="coleccion" aria-labelledby="collection-title"><div class="collection-head">' +
    '<h2 id="collection-title">La colección</h2><div class="collection-actions"><label for="filter-size">Talle</label>' +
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

function showGrid() {
  const grid = document.getElementById("grid");
  if (!grid || !shop) return;
  const products = shop.products.filter((p)=>!filter ||
    (p.kind==="mix" ? p.variants["top:"+filter] && p.variants["bottom:"+filter] : p.variants["set:"+filter]));
  if (!products.length) {
    grid.innerHTML = statusMarkup(filter ? "No hay bikinis disponibles en ese talle." : "La colección se está preparando.");
    return;
  }
  grid.innerHTML = '<div class="product-grid">' + products.map((p)=>{
    const name=e(p.name), href="/producto/" + e(p.slug);
    return '<article class="product-card"><a href="' + href + '" class="product-link" aria-label="' +
      (isAvailable(p) ? 'Elegir talle de ' : 'Ver ficha de ') + name + '">' +
      '<div class="product-photo">' + image(p.images[0],p.name) +
      (!isAvailable(p)?'<span class="stock-label">Agotado</span>':"") + '</div><div class="card-line">' +
      '<h3>' + name + '</h3><span>' + e(price(p.price)) + '</span></div>' +
      (p.color ? '<p>' + e(p.color) + '</p>' : "") +
      '<span class="card-cta">' + (isAvailable(p) ? 'Elegir talle' : 'Ver ficha') + '</span></a></article>';
  }).join("") + '</div>';
}

function detail(slug) {
  current = shop.products.find((p)=>p.slug===slug);
  if (!current) {
    root.innerHTML = '<div class="shell compact-page"><h1>Este modelo ya no está disponible</h1><a class="btn" href="/#coleccion">Ver colección</a></div>';
    return;
  }
  const p=current;
  document.title = p.name + " · Gregorias";
  const photo = p.images[mediaIndex] || p.images[0];
  const thumbs = p.images.length > 1 ? '<div class="thumbs" aria-label="Fotos de ' + e(p.name) + '">' + p.images.map((pic,i)=>
    '<button type="button" data-action="photo" data-index="' + i + '" aria-pressed="' + (i===mediaIndex) +
    '" aria-label="Ver foto ' + (i+1) + '">' + image(pic,p.name) + '</button>').join("") + '</div>' : "";
  const fields = (p.kind==="mix" ? [["top","Talle del top"],["bottom","Talle de la bombacha"]] : [["set","Talle"]]).map(([piece,title])=>{
    const offered = sizes.filter((size)=>Object.hasOwn(p.variants,piece+":"+size));
    return '<fieldset class="size-group"><legend>' + title + '</legend><div class="sizes">' + offered.map((size)=>
      '<button type="button" class="size" data-action="size" data-piece="' + piece + '" data-size="' + size +
      '" aria-pressed="' + (selected[piece]===size) + '"' + (!p.variants[piece+":"+size]?' disabled aria-label="' + size + ' agotado"':"") +
      '>' + size + '</button>').join("") + '</div></fieldset>';
  }).join("");
  const facts = [["Color",p.color],["Material",p.fabric],["Cuidados",p.care]].filter(([,value])=>value);
  root.innerHTML = '<div class="shell detail-wrap"><nav class="breadcrumb" aria-label="Ruta"><a href="/#coleccion">Colección</a><span aria-hidden="true">/</span><span>' +
    e(p.name) + '</span></nav><div class="detail"><div class="gallery"><div class="detail-photo">' +
    image(photo,p.name) + '</div>' + thumbs +
    (isAvailable(p) ? '<a class="mobile-size-link btn secondary" href="#talles">Elegir talle de ' + e(p.name) + '</a>' : '') +
    '</div><section class="detail-copy"><h1>' + e(p.name) + '</h1><p class="detail-price">' +
    e(price(p.price)) + ' <span>UYU</span></p>' +
    (p.demo ? '<p class="small muted">Modelo y precio de muestra</p>' : "") +
    '<p class="description">' + e(p.description) + '</p><p class="piece-note">Incluye top y bombacha</p>' +
    '<div id="talles" class="talle-picker">' + fields + '</div><button type="button" data-action="guide" class="text-button">Consultar guía de talles</button>' +
    '<button type="button" class="btn add-btn" data-action="add"' + (!isAvailable(p)?" disabled":"") + '>' +
    (isAvailable(p)?"Agregar al carrito":"Agotado") + '</button><p id="size-error" class="form-error" role="alert"></p>' +
    (facts.length ? '<dl class="facts">' + facts.map(([term,definition])=>'<div><dt>' + term + '</dt><dd>' + e(definition) + '</dd></div>').join("") + '</dl>' : "") +
    '<button type="button" class="text-button" data-action="policy">Envíos y cambios</button></section></div></div>';
}

function setSize(button) {
  selected[button.dataset.piece]=button.dataset.size;
  for (const option of button.closest("fieldset").querySelectorAll(".size")) option.setAttribute("aria-pressed",String(option===button));
  document.getElementById("size-error").textContent="";
}

function cartKeyFor(row) {
  return [row.id,row.size||"",row.top||"",row.bottom||""].join("|");
}

function addItem() {
  const item = current.kind==="mix" ? {top:selected.top,bottom:selected.bottom} : {size:selected.set};
  if (Object.values(item).some((size)=>!size)) {
    document.getElementById("size-error").textContent = current.kind==="mix" ?
      "Elegí un talle de top y otro de bombacha para continuar." : "Elegí el talle del conjunto para continuar.";
    return;
  }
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
  const canCheckout = shop?.checkoutEnabled!==false;
  const next = drawerStep==="checkout" && canCheckout && rows.length && !unavailable;
  bag.innerHTML = '<div class="drawer-head"><h2 id="drawer-title">' + (next ? "Tu pedido" : "Tu carrito") + '</h2>' +
    '<button type="button" class="close-button" data-action="close" aria-label="Cerrar carrito">×</button></div>' +
    (next ? checkoutForm(rows,subtotal,message) : '<div class="drawer-content">' +
      (message ? '<p class="form-error" role="alert">' + e(message) + '</p>' : "") +
      (rows.length ? orderItems(rows) : '<p class="muted">Tu carrito está vacío.</p><a class="btn" href="/#coleccion">Ver bikinis</a>') +
      '</div>' + (rows.length ? '<div class="drawer-foot"><div class="total"><span>Subtotal</span><strong>' + e(price(subtotal)) +
      '</strong></div><p class="small muted">Precios en UYU. La entrega se calcula al continuar.</p>' +
      (canCheckout ? '<button type="button" data-action="checkout" class="btn"' + (unavailable?" disabled":"") + '>Continuar al pedido</button>' :
        '<p class="small muted">Los pedidos se habilitan al terminar de configurar la tienda.</p>') + '</div>' : ""));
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
  const content={
    guide:["Guía de talles",current?.sizeGuide || data.sizeGuide || "Consultá a Gregorias con tus medidas de busto y cadera para elegir el talle."],
    policy:["Envíos y cambios",data.policy || "Las condiciones definitivas de entrega y cambio se publicarán antes de habilitar las ventas."],
    withdrawal:["Botón de arrepentimiento","Si necesitás dejar sin efecto una compra a distancia, comunicate con Gregorias indicando el número de pedido y el correo de la compra."],
  }[kind];
  info.innerHTML='<div class="drawer-head"><h2 id="info-title">' + e(content[0]) + '</h2><button type="button" class="close-button" data-action="close" aria-label="Cerrar">×</button></div>' +
    '<div class="info-body"><p class="preserve-lines">' + e(content[1]) + '</p>' +
    (data.contact ? '<p>Contacto: ' + e(data.contact) + '</p>' : '<a href="https://www.instagram.com/thegregorias_/" target="_blank" rel="noopener noreferrer" class="text-button">Gregorias en Instagram</a>') +
    '</div>';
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

document.addEventListener("click",(event)=>{
  if (event.target===bag || event.target===info) {event.target.close();return;}
  const button=event.target.closest("[data-action]");
  if (!button) return;
  const action=button.dataset.action;
  if (action==="close") button.closest("dialog")?.close();
  if (["guide","policy","withdrawal"].includes(action)) information(action);
  if (action==="retry") void navigate().catch(shopError);
  if (action==="size") setSize(button);
  if (action==="photo" && current) {
    mediaIndex=Number(button.dataset.index);
    detail(current.slug);
    root.querySelector('[data-action="photo"][data-index="' + mediaIndex + '"]')?.focus({preventScroll:true});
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

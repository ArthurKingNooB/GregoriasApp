import {api,write,e,price,priceInput,parsePrice,sizes,image,labelPayment,labelDelivery} from "/shared.js";
import {fitPieces,fitSizes,photoViews,shippingTopics} from "/product-info.js";
import {inventoryMarkup,whatsappOrdersMarkup} from "/admin-operations.js";

const productStatus = {draft:"Borrador",published:"Publicado",archived:"Archivado"};
const productName = {set:"Conjunto cerrado",mix:"Talles combinables"};
const defaultStock = {"set:S":0,"set:M":0,"set:L":0,"top:S":0,"top:M":0,"top:L":0,"bottom:S":0,"bottom:M":0,"bottom:L":0};
const defaultProduct = {name:"",description:"",color:"",fabric:"",care:"",sizeGuide:"",price:0,
  kind:"set",status:"draft",demo:false,featured:false,images:[],variants:defaultStock};
const productDraftKey = "gregorias:edicion-productos:v1";
const stockDraftKey = "gregorias:edicion-stock:v1";

function loadDrafts(key) {
  try { return Object.assign(Object.create(null),JSON.parse(sessionStorage.getItem(key))); }
  catch { return Object.create(null); }
}

function saveDrafts(key,drafts) {
  try { sessionStorage.setItem(key,JSON.stringify(drafts)); } catch {}
}

function input(name,label,value,options="") {
  return '<label class="field">' + label + '<input name="' + name + '" value="' + e(value) + '" ' + options + '></label>';
}

function textarea(name,label,value,options="") {
  return '<label class="field">' + label + '<textarea name="' + name + '" ' + options + '>' + e(value) + '</textarea></label>';
}

function tag(label,tone="") {
  return '<span class="tag ' + e(tone) + '">' + e(label) + '</span>';
}

function productRows(products,filtered=false) {
  return products.length ? '<div class="admin-list">' + products.map((p)=>{
    const entries = Object.entries(p.variants);
    const stockText=entries.map(([variant,stock])=>{
      const [piece,size] = variant.split(":");
      return (piece==="top"?"Top ":piece==="bottom"?"Bombacha ":"") + size + " · " + stock;
    }).join(" / ");
    return '<article class="admin-product">' + image(p.images[0],p.name) + '<div class="admin-product-text"><h2>' + e(p.name) +
      '</h2><p>' + e(price(p.price)) + ' UYU · ' + e(productName[p.kind]) + '</p><p class="small muted">' +
      e(stockText || "Sin talles") + '</p><div class="tags">' + tag(productStatus[p.status],p.status==="published"?"active":"") +
      (p.demo ? tag("De muestra") : "") + (p.featured && p.status==="published" ? tag("Banner") : "") +
      '</div></div><div class="admin-product-actions">' +
      '<button type="button" class="btn secondary" data-admin="edit" data-id="' + e(p.id) + '">Editar</button>' +
      (p.status==="published"?'<a href="/producto/' + e(p.slug) + '" class="text-button" target="_blank" rel="noopener">Ver ficha</a>':"") + '</div></article>';
  }).join("") + '</div>' : '<div class="empty-state"><p>' +
    (filtered ? "No hay publicaciones con ese estado." : "Todavía no cargaste productos.") +
    '</p><button type="button" class="btn" data-admin="new">Crear producto</button></div>';
}

function stockEditor(kind,variants) {
  return (kind==="mix" ? [["top","Top"],["bottom","Bombacha"]] : [["set","Conjunto"]]).map(([piece,label])=>
    '<fieldset class="inventory-field"><legend>' + label + '</legend><div class="inventory-sizes">' + sizes.map((size)=>{
      const variant=piece+":"+size;
      const enabled=Object.hasOwn(variants,variant);
      return '<div class="inventory-size"><label><input type="checkbox" data-stock-enabled="' + variant + '"' +
        (enabled?" checked":"") + '> ' + size + '</label><input aria-label="Stock ' + label + ' ' + size + '" type="number" inputmode="numeric" min="0" max="100000" step="1" data-stock="' + variant +
        '" value="' + e(variants[variant] ?? 0) + '"' + (enabled?"":" disabled") + '></div>';
    }).join("") + '</div></fieldset>'
  ).join("");
}

function measurementEditor(product) {
  return '<div id="measurement-editor"' + (product.kind==="mix" ? "" : " hidden") + '>' +
    '<h3>Medidas en centímetros</h3><p class="small muted">Cargá los contornos confirmados para este modelo como un valor o un rango con guion.</p>' +
    fitPieces.map(({key,title,measure})=>'<fieldset class="inventory-field"><legend>' + title + ' · ' + measure + '</legend>' +
      '<div class="measurement-fields">' + fitSizes.map((size)=>
        input("measurement-"+key+"-"+size,measure + " " + size,product.sizeMeasurements?.[key]?.[size],'maxlength="24"')
      ).join("") + '</div></fieldset>').join("") + '</div>';
}

function photoEditor(images) {
  if (!images.length) return '<p class="muted">Subí al menos una foto para que la bikini pueda publicarse.</p>';
  return '<div class="editor-photos">' + images.map((pic,i)=>
    '<div class="editor-photo">' + image(pic,"Foto de producto") +
    '<div class="photo-fields">' + '<label class="field">' + (i===0?"Descripción de la portada":"Descripción de la foto "+(i+1)) +
    '<input value="' + e(pic.alt) + '" maxlength="130" placeholder="Descripción para accesibilidad" data-alt="' + i + '"></label>' +
    '<label class="field">Vista de la foto ' + (i+1) + '<select data-photo-view="' + i + '"><option value="">General</option>' +
    Object.entries(photoViews).map(([value,label])=>'<option value="' + value + '"' + (pic.view===value?" selected":"") + '>' + label + '</option>').join("") +
    '</select></label>' +
    '<div class="photo-buttons">' +
    (i ? '<button class="text-button" type="button" data-admin="cover" data-index="' + i + '">Usar de portada</button>' : "") +
    '<button class="text-button" type="button" data-admin="remove-photo" data-index="' + i + '">Quitar foto</button>' +
    '</div></div></div>').join("") + '</div>';
}

function editMarkup(editor) {
  const p=editor.product;
  const kind=editor.fields?.kind || p.kind;
  return '<div class="admin-editor"><button class="text-button" type="button" data-admin="products">Volver a productos</button>' +
    '<div class="admin-head"><h1>' + (p.id ? e(p.name) : "Nuevo producto") + '</h1>' + tag(productStatus[p.status]) + '</div>' +
    (editor.fields ? '<p class="admin-note">' +
      (editor.version!==p.version ? 'El producto cambió en la tienda. Revisá los cambios pendientes antes de volver a cargarlo.' : 'Recuperaste tus cambios pendientes.') +
      ' <button class="text-button" type="button" data-admin="reset-product-draft">Descartar cambios</button></p>' : '') +
    '<form id="product-form"><div class="admin-editor-columns"><div class="form-stack">' +
    '<section class="admin-panel"><h2>Información y precio</h2>' +
    input("name","Nombre de la bikini",p.name,'required maxlength="75" placeholder="Ej. Mimosa"') +
    textarea("description","Descripción",p.description,'rows="4" maxlength="2400"') +
    '<div class="two-fields">' + input("price","Precio en UYU",p.price ? priceInput(p.price) : "",'inputmode="decimal" placeholder="Ej. 1890"') +
    input("color","Color o estampa",p.color,'maxlength="100"') + '</div>' +
    input("fabric","Material",p.fabric,'maxlength="160"') +
    textarea("care","Cuidados",p.care,'rows="2" maxlength="650"') + '</section>' +
    '<section class="admin-panel"><h2>Talles y stock</h2><label class="field">Modalidad<select name="kind">' +
    '<option value="set"' + (kind==="set"?" selected":"") + '>Conjunto cerrado</option>' +
    '<option value="mix"' + (kind==="mix"?" selected":"") + '>Elegir talle de top y bombacha por separado</option>' +
    '</select></label><p class="small muted">Marcá los talles que ofrecés y cargá las unidades disponibles para cada uno.</p>' +
    '<div id="stock-editor">' + stockEditor(kind,editor.variantDraft) + '</div>' +
    measurementEditor({...p,kind}) +
    textarea("sizeGuide","Notas de la guía de talles",p.sizeGuide,'rows="3" maxlength="900"') + '</section></div>' +
    '<aside class="form-stack"><section class="admin-panel"><h2>Fotos de producto</h2><label class="upload-box">' +
    '<span>Subir fotos</span><small>Hasta 8 imágenes JPG, PNG o WebP</small><input id="photo-upload" aria-label="Subir fotos" type="file" multiple accept="image/*"></label>' +
    '<p id="upload-status" class="small" role="status"></p><div id="photo-editor">' + photoEditor(editor.photos) + '</div></section>' +
    '<section class="admin-panel"><h2>Visibilidad</h2><label class="check"><input type="checkbox" name="featured"' +
    (p.featured?" checked":"") + '> Destacar en el banner y la colección</label>' +
    (p.demo ? '<label class="check"><input type="checkbox" name="demo" checked> Mantener como producto de muestra</label><p class="small muted">Para usarlo en ventas reales, cargá tus propias fotos y desmarcá esta opción.</p>' : "") +
    '</section></aside></div><div class="editor-bar"><p id="edit-error" class="form-error" role="alert"></p><div class="editor-actions">' +
    '<button type="button" class="btn secondary" data-admin="preview">Vista previa</button>' +
    '<button type="submit" class="btn secondary" name="save" value="draft">Guardar borrador</button>' +
    (p.id && p.status!=="archived"?'<button type="submit" class="btn secondary" name="save" value="archived">Archivar</button>':"") +
    '<button type="submit" class="btn" name="save" value="published">' + (p.status==="published"?"Guardar y actualizar":"Publicar producto") +
    '</button></div></div></form><dialog class="info-dialog" id="product-preview" aria-labelledby="preview-title"></dialog></div>';
}

function orderRows(orders) {
  if (!orders.length) return '<p class="admin-note">Todavía no hay pedidos con pago online.</p>';
  return '<div class="orders">' + orders.map((order)=>{
    const time=new Intl.DateTimeFormat("es-UY",{timeZone:"America/Montevideo",dateStyle:"short",timeStyle:"short"}).format(order.created_at);
    return '<details class="order"><summary><span><strong>' + e(order.customer.name) + '</strong><small>' +
      e(order.number + " · " + time + " · " + labelDelivery(order.fulfillment)) + '</small></span><span class="order-status">' +
      tag(labelPayment(order.payment),order.payment==="paid"?"active":"") + (order.mode==="demo"?tag("Prueba"):"") +
      '</span><strong>' + e(price(order.total)) + '</strong></summary><div class="order-body">' +
      '<ul class="review-items">' + order.items.map((item)=>'<li><span>' + e(item.name) + ' × ' + item.quantity +
        '<small>' + e(item.size) + '</small></span><span>' + e(price(item.price*item.quantity)) + '</span></li>').join("") + '</ul>' +
      '<p><strong>' + e(order.delivery.name) + '</strong> · ' + (order.delivery.price?e(price(order.delivery.price)):"Sin costo") + '</p>' +
      (order.customer.email?'<p>' + e(order.customer.email) + ' · ' + e(order.customer.phone) + '</p>':"") +
      (order.customer.address?'<p>' + e(order.customer.address) + '</p>':"") +
      (order.payment==="paid" ? '<form class="order-update" data-order="' + e(order.id) + '"><label class="field">Estado de entrega<select name="fulfillment">' +
        ["new","prepared","sent","delivered"].map((status)=>'<option value="' + status + '"' + (status===order.fulfillment?" selected":"") + (status==="new"?" disabled":"") +
        '>' + labelDelivery(status) + '</option>').join("") + '</select></label><button class="btn secondary" type="submit">Guardar estado</button></form>' : "") +
      (order.mode==="live"?'<button class="text-button" type="button" data-admin="refresh-order" data-id="' + e(order.id) + '">Consultar estado en Mercado Pago</button>':"") +
      '</div></details>';
  }).join("") + '</div>';
}

function settingsMarkup(data,activeWhatsApp) {
  return '<form id="settings-form" class="form-stack settings-form"><section class="admin-panel"><h2>Pedidos por WhatsApp</h2>' +
    input("whatsapp","Número con código de país",data.whatsapp,'type="tel" autocomplete="off" maxlength="32" placeholder="' + e(activeWhatsApp ? "+" + activeWhatsApp : "+598") + '"') +
    '<p class="small muted">Número activo ' + e("+" + activeWhatsApp) + '. Si dejás el campo vacío se usa el número predeterminado.</p></section>' +
    '<section class="admin-panel"><h2>Entrega de pedidos</h2>' +
    '<label class="check"><input type="checkbox" name="pickup"' + (data.pickup.enabled?" checked":"") + '> Ofrecer retiro en Maldonado</label>' +
    input("pickupInfo","Detalles del retiro",data.pickup.info,'maxlength="220" placeholder="Zona, horarios y cómo coordinar"') +
    '<label class="check"><input type="checkbox" name="shipping"' + (data.shipping.enabled?" checked":"") + '> Ofrecer envío</label>' +
    input("shippingInfo","Cobertura y plazo de entrega",data.shipping.info,'maxlength="220"') +
    input("shippingPrice","Costo fijo de envío en UYU",priceInput(data.shipping.price),'inputmode="decimal"') + '</section>' +
    '<section class="admin-panel"><h2>Envíos y cambios en la tienda</h2><p class="small muted">Cargá las condiciones confirmadas para que aparezcan en las fichas.</p>' +
    shippingTopics.map(({key,title})=>textarea("policy-"+key,title,data.shippingPolicy?.[key],'rows="2" maxlength="900"')).join("") + '</section>' +
    '<section class="admin-panel"><h2>Información para clientes</h2>' +
    input("contact","Correo o teléfono de contacto",data.contact,'maxlength="160"') +
    textarea("policy","Otras condiciones para clientes",data.policy,'rows="5" maxlength="3000"') +
    textarea("sizeGuide","Guía general de talles",data.sizeGuide,'rows="4" maxlength="1800"') +
    '<label class="check"><input type="checkbox" name="showSampleProducts"' + (data.showSampleProducts!==false ? " checked" : "") +
    '> Mostrar productos de muestra en la tienda</label>' +
    '</section><p id="settings-error" class="form-error" role="alert"></p><button class="btn" type="submit">Guardar configuración</button></form>';
}

async function uploadable(file) {
  if (!file.type.startsWith("image/") || file.size>30*1024*1024) throw new Error("Elegí una imagen de hasta 30 MB.");
  const bitmap = await createImageBitmap(file).catch(()=>{throw new Error("No se pudo abrir la imagen. Probá con JPG, PNG o WebP.");});
  const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
  const canvas=document.createElement("canvas");
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext("2d",{alpha:false});
  context.fillStyle="#ffffff";context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  bitmap.close();
  const blob=await new Promise((resolve)=>canvas.toBlob(resolve,"image/jpeg",0.88));
  if (!blob) throw new Error("No se pudo preparar la imagen.");
  return blob;
}

export async function mountAdmin(root,notify) {
  let data;
  let tab="products";
  let productFilter="";
  let listScroll=0;
  let onlyEmpty=false;
  let whatsappRef="";
  let whatsappOrders=null;
  let whatsappLoad=0;
  const drafts=loadDrafts(productDraftKey);
  const stockDrafts=loadDrafts(stockDraftKey);
  const savingStock=new Set();
  const updatingOrders=new Set();
  let editor;
  let uploading=false;
  let saving=false;

  async function refresh() {
    data=await api("/api/admin");
  }

  try {await refresh();} catch (error) {
    if (error.status===503) {
      const setup = {
        storage:['Conectar Turso en Vercel','https://vercel.com/marketplace/tursocloud/database'],
        key:['Abrir configuración de Vercel','https://vercel.com/dashboard'],
      }[error.setup];
      root.innerHTML='<div class="shell compact-page login"><p class="eyebrow">Gregorias</p><h1>Panel de administración</h1><p>' +
        e(error.message) + '</p>' + (setup ?
          '<a class="btn" href="' + setup[1] + '" target="_blank" rel="noopener noreferrer">' + setup[0] + '</a>' +
          '<button class="text-button setup-retry" type="button" data-action="retry">Volver a verificar</button>' :
          '<a class="btn" href="/">Volver a la tienda</a>') + '</div>';
      return;
    }
    if (error.status!==401) throw error;
    const login = error.auth==="key"
      ? '<form id="admin-login" class="admin-login"><label class="field">Clave de administración' +
        '<input id="admin-password" name="key" type="password" autocomplete="current-password" autocapitalize="none" spellcheck="false" maxlength="128" required></label>' +
        '<p class="form-error" role="alert"></p><button class="btn" type="submit">Ingresar al panel</button> ' +
        '<button class="text-button small" type="button" aria-controls="admin-password">Mostrar contraseña</button></form>'
      : '<p>Ingresá con la cuenta habilitada para administrar la tienda.</p><a class="btn" target="_top" href="/signin-with-chatgpt?return_to=%2Fadmin">Ingresar al panel</a>';
    root.innerHTML='<div class="shell compact-page login"><p class="eyebrow">Gregorias</p><h1>Panel de administración</h1>' + login + '</div>';
    const form = root.querySelector("#admin-login");
    if (form) {
      const input=form.elements.key;
      const toggle=form.querySelector('[aria-controls="admin-password"]');
      const submit=form.querySelector('button[type="submit"]');
      const errorBox=form.querySelector(".form-error");
      toggle.addEventListener("click",()=>{
        const show=input.type==="password";
        input.type=show ? "text" : "password";
        toggle.textContent=show ? "Ocultar contraseña" : "Mostrar contraseña";
      });
      form.onsubmit=async(event)=>{
        event.preventDefault();
        errorBox.textContent="";
        submit.disabled=true;
        try {
          await write("/api/session/login",{key:input.value.trim()});
          location.reload();
        } catch (loginError) {
          errorBox.textContent=loginError.message;
          submit.disabled=false;
        }
      };
    }
    return;
  }

  function listedProducts() {
    return data.products.filter((p)=>!productFilter || p.status===productFilter);
  }

  function render(scroll=false) {
    if (editor) {
      root.innerHTML='<div class="shell admin-shell">' + editMarkup(editor) + '</div>';
      if (editor.fields) {
        for (const field of root.querySelector("#product-form").elements) {
          if (!field.name || field.name==="save") continue;
          if (field.type==="checkbox") field.checked=Object.hasOwn(editor.fields,field.name);
          else if (Object.hasOwn(editor.fields,field.name)) field.value=editor.fields[field.name];
        }
      }
    }
    else {
      const heading = {products:"Productos",stock:"Stock",orders:"Pedidos",settings:"Configuración"}[tab];
      root.innerHTML='<div class="shell admin-shell"><p class="eyebrow">Administración</p><div class="admin-head"><h1>' + heading + '</h1>' +
        (tab==="products"?'<button class="btn" type="button" data-admin="new">Nuevo producto</button>':"") +
        '</div><nav class="admin-nav" aria-label="Panel">' + [["products","Productos"],["stock","Stock"],["orders","Pedidos"],["settings","Configuración"]].map(([key,name])=>
          '<button type="button" data-admin="' + key + '" class="plain" aria-current="' + (tab===key?"page":"false") + '">' + name + '</button>'
        ).join("") + (data.auth==="key" ?
          '<button type="button" class="plain admin-logout" data-admin="logout">Cerrar sesión</button>' :
          '<a href="/signout-with-chatgpt?return_to=%2F" target="_top">Cerrar sesión</a>') + '</nav>' +
        ({products:()=>'<p class="admin-note">Cargá fotos, precio y stock. Las publicaciones aparecen en la tienda al publicarlas.</p>' +
          '<label class="field admin-filter">Estado<select id="product-status"><option value="">Todas las publicaciones</option>' +
          Object.entries(productStatus).map(([value,label])=>'<option value="' + value + '"' + (productFilter===value ? " selected" : "") + '>' + label + '</option>').join("") +
          '</select></label><div id="admin-products">' + productRows(listedProducts(),Boolean(productFilter)) + '</div>',
          stock:()=>inventoryMarkup(data.products,stockDrafts,onlyEmpty),
          orders:()=>'<section class="order-section"><h2>WhatsApp</h2><form id="whatsapp-search" class="whatsapp-search">' +
            '<label class="field">Referencia<input type="search" name="ref" placeholder="GS-…" maxlength="16" value="' + e(whatsappRef) +
            '"></label><button class="btn secondary" type="submit">Buscar</button><button class="text-button" type="button" data-admin="reset-whatsapp">Ver todos</button></form>' +
            '<div id="whatsapp-results" aria-live="polite">' + (whatsappOrders===null ? '<p class="admin-note">Cargando pedidos…</p>' : whatsappOrdersMarkup(whatsappOrders)) +
            '</div></section><section class="order-section"><h2>Pago online</h2>' + orderRows(data.orders) + '</section>',
          settings:()=>settingsMarkup(data.settings,data.whatsapp)}[tab]()) + '</div>';
    }
    if (scroll) window.scrollTo({top:0});
  }

  function readStock() {
    for (const checkbox of root.querySelectorAll("[data-stock-enabled]")) {
      const key=checkbox.dataset.stockEnabled;
      const field=root.querySelector('[data-stock="' + key + '"]');
      if (checkbox.checked) editor.variantDraft[key]=field.value;
      else delete editor.variantDraft[key];
    }
  }

  function saveEditorDraft() {
    if (!editor) return;
    const form=root.querySelector("#product-form");
    if (!form) return;
    readStock();
    drafts[editor.product.id || "new"]={
      fields:Object.fromEntries(new FormData(form)),version:editor.version,
      photos:editor.photos,variants:{...editor.variantDraft},
    };
    saveDrafts(productDraftKey,drafts);
  }

  function openEditor(product) {
    const draft=drafts[product.id || "new"];
    editor={
      product,fields:draft?.fields,version:draft ? draft.version : product.version,
      photos:(draft?.photos || product.images).map((photo)=>({...photo})),
      variantDraft:{...(draft?.variants || product.variants)},
    };
    render(true);
    root.querySelector('input[name="name"]')?.focus({preventScroll:true});
  }

  function returnToProducts() {
    editor=undefined;
    tab="products";
    render();
    window.scrollTo({top:listScroll,behavior:"instant"});
  }

  async function loadWhatsApp(openId) {
    const tick=++whatsappLoad;
    try {
      const query = whatsappRef ? "?ref=" + encodeURIComponent(whatsappRef) : "";
      const {orders}=await api("/api/admin/whatsapp-orders" + query);
      if (tick!==whatsappLoad) return;
      whatsappOrders=orders;
      const results=root.querySelector("#whatsapp-results");
      if (results) {
        results.innerHTML=whatsappOrdersMarkup(orders);
        const details=results.querySelector('[data-wa-order="' + (openId || '') + '"]');
        if (details) details.open=true;
      }
    } catch (error) {
      if (tick!==whatsappLoad) return;
      const results=root.querySelector("#whatsapp-results");
      if (results) results.textContent=error.message;
    }
  }

  async function setWhatsAppStatus(details,action) {
    const id=details.dataset.waOrder;
    if (updatingOrders.has(id)) return;
    updatingOrders.add(id);
    const buttons=[...details.querySelectorAll("button")];
    const errorBox=details.querySelector(".form-error");
    errorBox.textContent="";
    buttons.forEach((button)=>{button.disabled=true;});
    try {
      await write("/api/admin/whatsapp-orders/" + id,{action},"PUT");
      await Promise.all([refresh(),loadWhatsApp(id)]);
      notify(action==="confirm" ? "Pedido confirmado. Stock actualizado." : "Pedido cancelado.");
    } catch (error) {
      errorBox.textContent=error.message;
    } finally {
      updatingOrders.delete(id);
      buttons.forEach((button)=>{button.disabled=false;});
    }
  }

  function editQuickStock(form) {
    const id=form.dataset.stockProduct;
    const product=data.products.find((p)=>p.id===id);
    const fields=[...form.querySelectorAll('input[type="number"]')];
    const changes=Object.fromEntries(fields.filter((field)=>field.value!==String(product.variants[field.name]))
      .map((field)=>[field.name,field.value]));
    if (Object.keys(changes).length) stockDrafts[id]={version:stockDrafts[id]?.version ?? product.version,changes};
    else delete stockDrafts[id];
    saveDrafts(stockDraftKey,stockDrafts);
    form.querySelector('[type="submit"]').disabled=!stockDrafts[id] || savingStock.has(id);
    form.querySelector('[data-admin="reset-stock"]').hidden=!stockDrafts[id];
    for (const field of fields) field.toggleAttribute("data-empty",field.value==="0");
  }

  async function submitQuickStock(form) {
    const id=form.dataset.stockProduct;
    const draft=stockDrafts[id];
    if (!draft || savingStock.has(id)) return;
    savingStock.add(id);
    const button=form.querySelector('[type="submit"]');
    const fields=[...form.querySelectorAll('input')];
    const errorBox=form.querySelector(".form-error");
    errorBox.textContent="";
    button.disabled=true;
    fields.forEach((field)=>{field.disabled=true;});
    try {
      const updated=await write("/api/admin/products/" + id + "/stock",{
        version:draft.version,changes:Object.fromEntries(Object.entries(draft.changes).map(([key,value])=>[key,Number(value)])),
      },"PUT");
      data.products=data.products.map((product)=>product.id===id ? updated : product);
      delete stockDrafts[id];
      saveDrafts(stockDraftKey,stockDrafts);
      if (tab==="stock") render();
      notify("Stock actualizado.");
    } catch (error) {
      errorBox.textContent=error.message;
    } finally {
      savingStock.delete(id);
      button.disabled=false;
      fields.forEach((field)=>{field.disabled=false;});
    }
  }

  function formPayload(form,status) {
    readStock();
    const fields=new FormData(form);
    const kind=fields.get("kind");
    const variants=Object.fromEntries(Object.entries(editor.variantDraft)
      .filter(([variant])=>kind==="set" ? variant.startsWith("set:") : !variant.startsWith("set:"))
      .map(([variant,count])=>[variant,Number(count)]));
    const sizeMeasurements=Object.fromEntries(fitPieces.map(({key})=>[
      key,Object.fromEntries(fitSizes.map((size)=>[size,fields.get("measurement-"+key+"-"+size)])),
    ]));
    return {
      name:fields.get("name"),description:fields.get("description"),color:fields.get("color"),
      fabric:fields.get("fabric"),care:fields.get("care"),sizeGuide:fields.get("sizeGuide"),
      price:fields.get("price")?.trim() ? parsePrice(fields.get("price")) : 0,
      kind,variants,sizeMeasurements,images:editor.photos,status,version:editor.version,
      featured:fields.has("featured"),demo:fields.has("demo"),
    };
  }

  function preview() {
    const form=root.querySelector("#product-form");
    const error=root.querySelector("#edit-error");
    error.textContent="";
    try {
      const product=formPayload(form,editor.product.status);
      const dialog=root.querySelector("#product-preview");
      dialog.innerHTML='<div class="drawer-head"><h2 id="preview-title">Vista previa</h2><button class="close-button" data-admin="close-preview" aria-label="Cerrar" type="button">×</button></div>' +
        '<div class="info-body preview-card">' + image(product.images[0],product.name||"Foto de producto") + '<h3>' + e(product.name || "Nombre de la bikini") +
        '</h3><strong>' + e(price(product.price)) + ' UYU</strong><p>' + e(product.description) + '</p>' +
        (Object.keys(product.variants).length?'<p>' + Object.entries(product.variants).map(([key,stock])=>{
          const [piece,size]=key.split(":");
          return e((piece==="top"?"Top ":piece==="bottom"?"Bombacha ":"")+size+(stock?"":" (agotado)"));
        }).join(" · ") + '</p>':"") + '</div>';
      dialog.showModal();
    } catch (err) {error.textContent=err.message;}
  }

  async function uploadImages(input) {
    if (uploading) return;
    const activeEditor=editor;
    const target=root.querySelector("#upload-status");
    const form=input.form;
    const selected=Array.from(input.files);
    const remaining=8-editor.photos.length;
    if (!selected.length) return;
    if (selected.length>remaining) {target.textContent="Podés agregar hasta 8 fotos por producto.";input.value="";return;}
    uploading=true;
    input.disabled=true;
    const controls=Array.from(form.querySelectorAll('button[type="submit"]'));
    controls.forEach((btn)=>{btn.disabled=true;});
    let uploaded=0;
    try {
      for (const file of selected) {
        target.textContent="Subiendo foto " + (uploaded+1) + " de " + selected.length + "…";
        const blob=await uploadable(file);
        if (editor!==activeEditor) return;
        const result=await api("/api/admin/media",{method:"POST",headers:{"Content-Type":blob.type},body:blob});
        if (editor!==activeEditor) return;
        editor.photos.push({url:result.url,alt:""});
        uploaded++;
        saveEditorDraft();
        root.querySelector("#photo-editor").innerHTML=photoEditor(editor.photos);
      }
      target.textContent=uploaded===1 ? "Foto cargada." : uploaded + " fotos cargadas.";
    } catch (error) {
      target.textContent=error.message;
    } finally {
      input.value="";
      input.disabled=false;
      uploading=false;
      controls.forEach((btn)=>{btn.disabled=false;});
    }
  }

  root.onclick=(event)=>{
    const control=event.target.closest("[data-admin]");
    if (!control) return;
    const action=control.dataset.admin;
    if (action==="logout") {
      control.disabled=true;
      void write("/api/session/logout",{}).then(()=>location.assign("/")).catch((error)=>{
        notify(error.message);
        control.disabled=false;
      });
    }
    if (action==="products" && editor) {
      if (!saving) returnToProducts();
      return;
    }
    if (["products","stock","orders","settings"].includes(action)) {
      tab=action;editor=undefined;render(true);
      if (tab==="orders") void loadWhatsApp();
      if (tab==="stock") void refresh().then(()=>{
        if (tab==="stock" && !root.querySelector(".quick-stock:focus-within")) render();
      }).catch((error)=>notify(error.message));
    }
    if (action==="new" || action==="edit") {
      const product=action==="new" ? defaultProduct : data.products.find((p)=>p.id===control.dataset.id);
      listScroll=window.scrollY;
      openEditor(product);
    }
    if (action==="reset-product-draft" && editor && !saving) {
      const id=editor.product.id;
      control.disabled=true;
      void refresh().then(()=>{
        if (editor?.product.id!==id || !editor) return;
        delete drafts[id || "new"];
        saveDrafts(productDraftKey,drafts);
        openEditor(id ? data.products.find((p)=>p.id===id) : defaultProduct);
      }).catch((error)=>notify(error.message)).finally(()=>{control.disabled=false;});
    }
    if (action==="reset-stock") {
      const id=control.form.dataset.stockProduct;
      if (savingStock.has(id)) return;
      control.disabled=true;
      void refresh().then(()=>{
        delete stockDrafts[id];
        saveDrafts(stockDraftKey,stockDrafts);
        if (tab==="stock") render();
      }).catch((error)=>notify(error.message)).finally(()=>{control.disabled=false;});
    }
    if (action==="reset-whatsapp") {
      whatsappRef="";
      root.querySelector("#whatsapp-search").elements.ref.value="";
      void loadWhatsApp();
    }
    if (action==="confirm-whatsapp" || action==="cancel-whatsapp") {
      void setWhatsAppStatus(control.closest("[data-wa-order]"),action==="confirm-whatsapp" ? "confirm" : "cancel");
    }
    if ((action==="cover" || action==="remove-photo") && editor) {
      const [photo]=editor.photos.splice(Number(control.dataset.index),1);
      if (action==="cover") editor.photos.unshift(photo);
      saveEditorDraft();
      root.querySelector("#photo-editor").innerHTML=photoEditor(editor.photos);
    }
    if (action==="preview") preview();
    if (action==="close-preview") control.closest("dialog")?.close();
    if (action==="refresh-order") {
      control.disabled=true;
      void write("/api/admin/orders/" + control.dataset.id,{action:"refresh"},"PUT")
        .then(refresh).then(()=>{render();notify("Estado del pago actualizado.");})
        .catch((error)=>notify(error.message)).finally(()=>{control.disabled=false;});
    }
  };

  root.oninput=(event)=>{
    const field=event.target;
    const index=field.dataset.alt;
    if (editor && index!==undefined) editor.photos[Number(index)].alt=field.value;
    if (editor && field.form?.id==="product-form" && field.id!=="photo-upload") saveEditorDraft();
    if (field.form?.dataset.stockProduct) editQuickStock(field.form);
  };

  root.onchange=(event)=>{
    const field=event.target;
    if (editor && field.dataset.photoView!==undefined) editor.photos[Number(field.dataset.photoView)].view=field.value;
    if (field.id==="product-status") {
      productFilter=field.value;
      root.querySelector("#admin-products").innerHTML=productRows(listedProducts(),Boolean(productFilter));
    }
    if (field.id==="stock-empty-filter") {
      onlyEmpty=field.checked;
      render();
      root.querySelector("#stock-empty-filter").focus();
    }
    if (field.id==="photo-upload") void uploadImages(field);
    if (editor && field.name==="kind") {
      readStock();
      const piece=field.value==="mix"?"top":"set";
      if (!editor.product.id && !Object.keys(editor.variantDraft).some((key)=>key.startsWith(piece+":"))) {
        for (const [key,stock] of Object.entries(defaultStock)) {
          if (!Object.hasOwn(editor.variantDraft,key)) editor.variantDraft[key]=stock;
        }
      }
      root.querySelector("#stock-editor").innerHTML=stockEditor(field.value,editor.variantDraft);
      root.querySelector("#measurement-editor").hidden=field.value!=="mix";
    }
    if (field.dataset.stockEnabled) {
      field.closest(".inventory-size").querySelector('[type="number"]').disabled=!field.checked;
    }
    if (editor && field.form?.id==="product-form" && field.id!=="photo-upload") saveEditorDraft();
  };

  root.onsubmit=(event)=>{
    const form=event.target;
    event.preventDefault();
    if (form.id==="whatsapp-search") {
      whatsappRef=form.elements.ref.value.trim().toUpperCase();
      void loadWhatsApp();
      return;
    }
    if (form.dataset.stockProduct) {
      void submitQuickStock(form);
      return;
    }
    if (form.id==="product-form") {
      if (uploading || saving) return;
      saving=true;
      const errorBox=root.querySelector("#edit-error");
      const status=event.submitter?.value || editor.product.status;
      const btn=event.submitter;
      if (btn) btn.disabled=true;
      errorBox.textContent="";
      void (async ()=>{
        try {
          const p=formPayload(form,status);
          const id=editor.product.id;
          const saved=await write("/api/admin/products"+(id?"/"+id:""),p,id?"PUT":"POST");
          data.products=id ? data.products.map((product)=>product.id===id ? saved : product) : [saved,...data.products];
          delete drafts[id || "new"];
          saveDrafts(productDraftKey,drafts);
          returnToProducts();
          notify({published:"Producto publicado.",draft:"Borrador guardado.",archived:"Producto archivado."}[status]);
        } catch (error) {errorBox.textContent=error.message;}
        finally {saving=false;if (btn) btn.disabled=false;}
      })();
    }
    if (form.id==="settings-form") {
      const fields=new FormData(form);
      const errorBox=root.querySelector("#settings-error");
      errorBox.textContent="";
      const button=event.submitter;
      if (button) button.disabled=true;
      void (async ()=>{
        try {
          await write("/api/admin/settings",{
            contact:fields.get("contact"),policy:fields.get("policy"),sizeGuide:fields.get("sizeGuide"),
            shippingPolicy:Object.fromEntries(shippingTopics.map(({key})=>[key,fields.get("policy-"+key)])),
            whatsapp:fields.get("whatsapp"),showSampleProducts:fields.has("showSampleProducts"),
            pickup:{enabled:fields.has("pickup"),info:fields.get("pickupInfo")},
            shipping:{enabled:fields.has("shipping"),info:fields.get("shippingInfo"),price:parsePrice(fields.get("shippingPrice")||"0")},
          },"PUT");
          await refresh();
          render();
          notify("Configuración guardada.");
        } catch (error) {errorBox.textContent=error.message;}
        finally {if (button) button.disabled=false;}
      })();
    }
    if (form.dataset.order) {
      const fields=new FormData(form);
      const button=event.submitter;
      if (button) button.disabled=true;
      void write("/api/admin/orders/"+form.dataset.order,{fulfillment:fields.get("fulfillment")},"PUT")
        .then(refresh).then(()=>{render();notify("Estado del pedido guardado.");})
        .catch((error)=>notify(error.message)).finally(()=>{if (button) button.disabled=false;});
    }
  };

  render();
}

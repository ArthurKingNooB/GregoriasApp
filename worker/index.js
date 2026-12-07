import {cartLineLimit,lineQuantityLimit,lineKey,summarizeCart,variantLabel} from "../site/inventory.js";

const SIZES = ["XS", "S", "M", "L", "XL", "XXL"];
const FIT_SIZES = ["S", "M", "L"];
const MEASUREMENT = /^([0-9]{1,3}(?:[.,][0-9]{1,2})?)(?:\s*[-–—]\s*([0-9]{1,3}(?:[.,][0-9]{1,2})?))?$/;
const PRODUCT_STATUS = ["draft", "published", "archived"];
const IMAGE = /^\/(?:assets\/[a-z0-9-]+\.(?:jpg|png)|media\/[a-f0-9-]{36})$/;
const UUID = /^[a-f0-9-]{36}$/;
const RECEIPT = /^[a-f0-9]{32}$/;
const WHATSAPP_REFERENCE = /^GS-[2-9A-HJ-NP-Z]{7}$/;
const WHATSAPP_LIFETIME = 24 * 60 * 60 * 1000;
const MAX_PRICE = 999999900;
const DEFAULT_WHATSAPP = "59892420997";
const SHIPPING_TOPICS = {
  zones:"las zonas de entrega",cost:"el costo de envío",timing:"los plazos estimados",changes:"las condiciones de cambio",
};
const DEMO_METHODS = [
  { id:"pickup", name:"Retiro de prueba", info:"Maldonado · a coordinar", price:0, address:false },
  { id:"shipping", name:"Envío de prueba", info:"Entrega simulada", price:24000, address:true },
];
const EMPTY_SETTINGS = {
  contact:"", whatsapp:"", policy:"", sizeGuide:"", showSampleProducts:true, shippingPolicy:{},
  pickup:{ enabled:false, info:"" },
  shipping:{ enabled:false, info:"", price:0 },
};
const BLACK_SAMPLE_ID = "demo-negra";
const BLACK_SAMPLE_SLUG = "negra";
const DEMO_PRODUCTS = [
  ["demo-mimosa", "mimosa", "Mimosa", "Amarillo manteca y chocolate", "Lunares chocolate sobre amarillo pastel, con lazos ajustables.", 189000, [["mimosa.jpg"]], "mix"],
  ["demo-safira", "safira", "Safira", "Leopardo y bronce", "Animal print con brillo de lentejuelas y terminaciones chocolate.", 219000, [["safira.jpg"]], "set"],
  [BLACK_SAMPLE_ID, BLACK_SAMPLE_SLUG, "Negra", "Negro", "Dos estilos de referencia en negro, uno con tiras cruzadas y otro con lazos.", 189000,
    [["negra-cruzada.png","Bikini negro con tiras cruzadas"],["negra-lazos.png","Bikini negro de triángulo con lazos"]], "set"],
  ["demo-verde", "verde-lima", "Verde Lima", "Verde y lima", "Verde profundo, vivo lima y un top triángulo ajustable.", 179000, [["verde.jpg"]], "set"],
  ["demo-rayas", "rayas", "Rayas", "Rojo y celeste", "Rayas en rojo y celeste con borde rojo y lazos laterales.", 189000, [["rayas.jpg"]], "set"],
];

function demoProducts() {
  return DEMO_PRODUCTS.map(([id,slug,name,color,description,price,photos,kind],index)=>{
    const variants = {};
    for (const piece of kind==="mix" ? ["top","bottom"] : ["set"]) {
      for (const [size,stock] of [["S",2],["M",4],["L",index===1 ? 0 : 2]]) {
        variants[piece + ":" + size] = stock;
      }
    }
    const details = {description,color,fabric:"",care:"",sizeGuide:"",
      images:photos.map(([file,alt])=>({url:"/assets/" + file,alt:alt || "Bikini de muestra " + name}))};
    return {id,slug,name,price,kind,variants,status:"published",demo:true,featured:index<2,version:1,details};
  });
}

function whatsappNumber(value) {
  if (typeof value !== "string" || !/^[+\d().\s-]+$/.test(value)) return "";
  const digits = value.replace(/\D/g,"").replace(/^00/,"");
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : "";
}

function storeWhatsApp(value, fallback) {
  return whatsappNumber(value) || whatsappNumber(fallback) || DEFAULT_WHATSAPP;
}

export function sampleCatalog(hostedWhatsApp) {
  const products = demoProducts().map(({details,variants,...product})=>({
    ...product,...details,stock:variants,variants:Object.fromEntries(Object.entries(variants).map(([key,stock])=>[key,stock>0])),
  }));
  return {
    products,demo:true,checkoutEnabled:false,whatsappOrdersEnabled:false,admin:false,sizes:SIZES,delivery:[],sizeGuide:"",contact:"",policy:"",shippingPolicy:{},
    whatsapp:storeWhatsApp("",hostedWhatsApp),
  };
}

class ShopError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function json(data, status = 200) {
  return Response.json(data, {status, headers:{"Cache-Control":"no-store","X-Content-Type-Options":"nosniff"}});
}

function string(value, max, label, required = false) {
  if ((value == null || value === "") && !required) return "";
  if (typeof value !== "string" || value.trim().length > max || (required && !value.trim())) {
    throw new ShopError("Revisá " + label + ".");
  }
  return value.trim();
}

function integer(value, min, max, label) {
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new ShopError("Revisá " + label + ".");
  return value;
}

function money(value, min, label) {
  return integer(value, min, MAX_PRICE, label);
}

function list(value, max, label) {
  if (!Array.isArray(value) || value.length > max) throw new ShopError("Revisá " + label + ".");
  return value;
}

async function body(req) {
  if (!req.headers.get("content-type")?.startsWith("application/json")) throw new ShopError("Formato inválido.", 415);
  try {
    const raw = await req.text();
    if (raw.length > 24000) throw new Error();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new ShopError("Los datos del formulario son inválidos.");
  }
}

async function isAdmin(req, env) {
  if (env.AUTH) return env.AUTH.authorized(req);
  const email = req.headers.get("oai-authenticated-user-email");
  return Boolean(req.headers.get("oai-authenticated-user-id") && email &&
    env.GREGORIAS_ADMIN_EMAIL && email.toLowerCase() === env.GREGORIAS_ADMIN_EMAIL.toLowerCase());
}

function live(env) {
  const hasAdmin = env.AUTH ? env.AUTH.configured : Boolean(env.GREGORIAS_ADMIN_EMAIL);
  return env.LIVE_CHECKOUT === "1" && Boolean(hasAdmin && env.MERCADO_PAGO_ACCESS_TOKEN &&
    env.MERCADO_PAGO_WEBHOOK_SECRET && /^https:\/\/[a-z0-9.-]+$/i.test(env.STORE_ORIGIN || ""));
}

async function initialize(db) {
  const {configured,blackSample} = await db.prepare(
    "SELECT EXISTS(SELECT 1 FROM store_settings WHERE id=1) AS configured, " +
    "EXISTS(SELECT 1 FROM products WHERE id=? OR slug=?) AS blackSample"
  ).bind(BLACK_SAMPLE_ID,BLACK_SAMPLE_SLUG).first();
  if (configured && blackSample) return;
  const now = Date.now();
  const mutations = [];
  if (!configured) mutations.push(db.prepare("INSERT OR IGNORE INTO store_settings VALUES (1, ?)").bind(JSON.stringify(EMPTY_SETTINGS)));
  for (const [index, product] of demoProducts().entries()) {
    if (configured && product.id!==BLACK_SAMPLE_ID) continue;
    const {id,slug,name,kind,price,featured,variants,details} = product;
    mutations.push(db.prepare(
      "INSERT OR IGNORE INTO products (id,slug,name,details,kind,price,status,demo,featured,created_at) VALUES (?,?,?,?,?,?,'published',1,?,?)"
    ).bind(id, slug, name, JSON.stringify(details), kind, price, Number(featured), now - index));
    for (const [variant,stock] of Object.entries(variants)) {
      mutations.push(db.prepare("INSERT OR IGNORE INTO inventory (product_id,variant,available) " +
        "SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM products WHERE id=?)").bind(id, variant, stock, id));
    }
  }
  await db.batch(mutations);
}

async function settings(db) {
  const row = await db.prepare("SELECT config FROM store_settings WHERE id = 1").first();
  return JSON.parse(row.config);
}

function methodsFor(conf, real) {
  if (!real) return DEMO_METHODS;
  return [
    conf.pickup.enabled && {id:"pickup",name:"Retiro en Maldonado",info:conf.pickup.info,price:0,address:false},
    conf.shipping.enabled && {id:"shipping",name:"Envío",info:conf.shipping.info,price:conf.shipping.price,address:true},
  ].filter(Boolean);
}

async function catalog(db, {admin = false, hideSamples = false, slug = ""} = {}) {
  const [products, variants] = await db.batch([
    db.prepare(
      "SELECT * FROM products WHERE (? = 1 OR (status = 'published' AND (? = 0 OR demo = 0))) " +
      "AND (? = '' OR slug = ?) ORDER BY featured DESC, created_at DESC"
    ).bind(Number(admin), Number(hideSamples), slug, slug),
    db.prepare(
      "SELECT i.* FROM inventory i JOIN products p ON p.id = i.product_id " +
      "WHERE i.enabled = 1 AND (? = 1 OR (p.status = 'published' AND (? = 0 OR p.demo = 0))) AND (? = '' OR p.slug = ?)"
    ).bind(Number(admin), Number(hideSamples), slug, slug),
  ]);
  const variantsByProduct = new Map();
  for (const row of variants.results) {
    if (!variantsByProduct.has(row.product_id)) variantsByProduct.set(row.product_id, {});
    variantsByProduct.get(row.product_id)[row.variant] = row.available;
  }
  return products.results.map((row) => {
    const v = variantsByProduct.get(row.id) || {};
    const variants = Object.fromEntries(Object.entries(v).map(([key,count])=>[key,admin ? count : count > 0]));
    return {
      id:row.id, slug:row.slug, name:row.name, price:row.price, kind:row.kind, status:row.status,
      demo:Boolean(row.demo), featured:Boolean(row.featured), version:row.version, variants,
      ...(!admin && {stock:v}),
      ...JSON.parse(row.details),
    };
  });
}

function sizeMeasurements(input) {
  const result = {};
  for (const [piece,measure] of [["top","busto"],["bottom","cadera"]]) {
    const ranges = {};
    for (const size of FIT_SIZES) {
      const label = "el contorno de " + measure + " para el talle " + size;
      const range = string(input?.[piece]?.[size],24,label);
      if (!range) continue;
      const match = MEASUREMENT.exec(range);
      if (!match) throw new ShopError("Ingresá " + label + " en centímetros, como un valor o un rango con guion.");
      const [,start,end] = match;
      const min = Number(start.replace(",","."));
      const max = end ? Number(end.replace(",",".")) : min;
      if (min<=0 || max<min) throw new ShopError("Revisá " + label + ". Cargá primero la medida menor.");
      const from = String(min).replace(".",",");
      const to = String(max).replace(".",",");
      ranges[size] = min===max ? from : from + "–" + to;
    }
    if (Object.keys(ranges).length) result[piece] = ranges;
  }
  return result;
}

function editProduct(input, old) {
  const name = string(input.name, 75, "el nombre", true);
  const price = money(input.price, 0, "el precio en pesos uruguayos");
  const status = PRODUCT_STATUS.includes(input.status) ? input.status : "draft";
  const kind = input.kind === "mix" ? "mix" : "set";
  const pieces = kind === "mix" ? ["top","bottom"] : ["set"];
  const previousDetails = old ? JSON.parse(old.details) : {};
  const images = list(input.images, 8, "las fotos").map((image) => {
    const url = string(image?.url, 100, "la foto", true);
    if (!IMAGE.test(url)) throw new ShopError("Subí las fotos desde el panel.");
    const alt = string(image.alt, 130, "el texto alternativo");
    const view = image.view ?? previousDetails.images?.find((photo)=>photo.url===url)?.view;
    return view==="back" || view==="fit" ? {url,alt,view} : {url,alt};
  });
  const details = {
    description:string(input.description, 2400, "la descripción"),
    color:string(input.color, 100, "el color"),
    fabric:string(input.fabric, 160, "el material"),
    care:string(input.care, 650, "los cuidados"),
    sizeGuide:string(input.sizeGuide, 900, "la guía del modelo"),
    sizeMeasurements:sizeMeasurements(input.sizeMeasurements ?? previousDetails.sizeMeasurements),
    images,
  };
  if (!input.variants || typeof input.variants !== "object" || Array.isArray(input.variants)) throw new ShopError("Revisá los talles.");
  const variants = Object.entries(input.variants);
  const allowed = pieces.flatMap((piece) => SIZES.map((size) => piece + ":" + size));
  if (variants.length > allowed.length || variants.some(([variant]) => !allowed.includes(variant))) throw new ShopError("Revisá los talles.");
  for (const [,stock] of variants) integer(stock,0,100000,"el stock");
  if (status === "published" && (!price || !images.length ||
    pieces.some((piece) => !variants.some(([key]) => key.startsWith(piece + ":"))))) {
    throw new ShopError("Para publicar, agregá una foto, un precio mayor a cero y al menos un talle por pieza.");
  }
  if (old?.demo && input.demo === false && images.some((image) => image.url.startsWith("/assets/"))) {
    throw new ShopError("Reemplazá las fotos de ejemplo para convertirlo en un producto real.");
  }
  return {name,price,status,kind,details,variants,demo:old?.demo && input.demo !== false ? 1 : 0,featured:input.featured === true ? 1 : 0};
}

async function saveProduct(db, input, id) {
  const old = id && await db.prepare("SELECT * FROM products WHERE id = ?").bind(id).first();
  if (id && !old) throw new ShopError("Ese producto no existe.",404);
  const product = editProduct(input, old);
  const productId = old?.id || crypto.randomUUID();
  const slugBase = product.name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,58) || "bikini";
  const slug = old?.slug || slugBase + "-" + productId.slice(0,8);
  const details = JSON.stringify(product.details);
  const statements = [];
  if (old) {
    if (old.version !== input.version) throw new ShopError("Este producto cambió. Volvé a abrirlo para ver el precio y el stock actuales.",409);
    statements.push(db.prepare(
      "UPDATE products SET name=?,details=?,kind=?,price=?,status=?,demo=?,featured=?,version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=?"
    ).bind(product.name,details,product.kind,product.price,product.status,product.demo,product.featured,input.version,productId));
    statements.push(db.prepare("UPDATE inventory SET enabled = 0 WHERE product_id = ?").bind(productId));
  } else {
    statements.push(db.prepare(
      "INSERT INTO products (id,slug,name,details,kind,price,status,demo,featured,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
    ).bind(productId,slug,product.name,details,product.kind,product.price,product.status,product.demo,product.featured,Date.now()));
  }
  for (const [key,stock] of product.variants) {
    statements.push(db.prepare(
      "INSERT INTO inventory (product_id,variant,available,enabled) VALUES (?,?,?,1) " +
      "ON CONFLICT(product_id,variant) DO UPDATE SET available=excluded.available,enabled=1"
    ).bind(productId,key,stock));
  }
  try {
    await db.batch(statements);
  } catch (error) {
    if (String(error).includes("version > 0")) throw new ShopError("El stock cambió mientras editabas. Volvé a abrir el producto.",409);
    throw error;
  }
  return (await catalog(db,{admin:true,slug}))[0];
}

async function saveStock(db, input, id) {
  const old = await db.prepare("SELECT slug,version FROM products WHERE id=?").bind(id).first();
  if (!old) throw new ShopError("Ese producto no existe.",404);
  if (old.version !== input.version) throw new ShopError("El stock cambió. Cargá los saldos actuales antes de guardar.",409);
  if (!input.changes || typeof input.changes !== "object" || Array.isArray(input.changes)) {
    throw new ShopError("Revisá las cantidades.");
  }
  const {results} = await db.prepare("SELECT variant FROM inventory WHERE product_id=? AND enabled=1").bind(id).all();
  const offered = new Set(results.map(({variant})=>variant));
  const changes = Object.entries(input.changes);
  if (!changes.length || changes.some(([variant])=>!offered.has(variant))) throw new ShopError("Revisá los talles ofrecidos.");
  const statements = [db.prepare(
    "UPDATE products SET version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=?"
  ).bind(input.version,id)];
  for (const [variant,count] of changes) {
    statements.push(db.prepare("UPDATE inventory SET available=? WHERE product_id=? AND variant=? AND enabled=1")
      .bind(integer(count,0,100000,"el stock"),id,variant));
  }
  try {
    await db.batch(statements);
  } catch (error) {
    if (String(error).includes("version > 0")) throw new ShopError("El stock cambió. Cargá los saldos actuales antes de guardar.",409);
    throw error;
  }
  return (await catalog(db,{admin:true,slug:old.slug}))[0];
}

async function upload(req, env) {
  const type = req.headers.get("content-type")?.split(";")[0];
  if (!["image/jpeg","image/png","image/webp"].includes(type)) throw new ShopError("Elegí una foto JPG, PNG o WebP.");
  const max = 4 * 1024 * 1024;
  if (Number(req.headers.get("content-length")) > max) throw new ShopError("La foto supera los 4 MB.",413);
  const reader = req.body?.getReader();
  if (!reader) throw new ShopError("No llegó la foto.");
  const chunks = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.byteLength;
    if (length > max) {
      await reader.cancel();
      throw new ShopError("La foto supera los 4 MB.",413);
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const magic = (at, signature) => signature.every((n, i) => bytes[at + i] === n);
  const valid = {
    "image/jpeg":magic(0,[255,216,255]),
    "image/png":magic(0,[137,80,78,71,13,10,26,10]),
    "image/webp":magic(0,[82,73,70,70]) && magic(8,[87,69,66,80]),
  };
  if (!valid[type]) throw new ShopError("La foto no tiene un formato válido.");
  const key = crypto.randomUUID();
  await env.MEDIA.put(key,bytes,{httpMetadata:{contentType:type}});
  return json({url:"/media/" + key},201);
}

async function media(req, env, key) {
  if (!UUID.test(key)) return new Response(null,{status:404});
  if (!await isAdmin(req,env)) {
    const published = await env.DB.prepare(
      "SELECT 1 FROM products p JOIN json_each(p.details,'$.images') AS i " +
      "WHERE p.status='published' AND (p.demo=0 OR (?=0 AND COALESCE(" +
      "(SELECT json_extract(config,'$.showSampleProducts') FROM store_settings WHERE id=1),1)=1)) " +
      "AND json_extract(i.value,'$.url')=? LIMIT 1"
    ).bind(Number(live(env)),"/media/" + key).first();
    if (!published) return new Response(null,{status:404});
  }
  const object = await env.MEDIA.get(key);
  if (!object) return new Response(null,{status:404});
  return new Response(object.body,{headers:{
    "Content-Type":object.httpMetadata?.contentType || "application/octet-stream",
    "Cache-Control":"private, no-cache","X-Content-Type-Options":"nosniff",
  }});
}

async function expireDemos(db) {
  await db.prepare("UPDATE orders SET payment='canceled' WHERE mode='demo' AND payment='pending' AND expires_at <= ?").bind(Date.now()).run();
}

function customerFor(input, delivery, real) {
  if (!real) return { name:"Compra de prueba", email:"", phone:"", address:"" };
  const name = string(input?.name,95,"el nombre",true);
  const email = string(input?.email,160,"el correo",true);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ShopError("Revisá el correo.");
  const phone = string(input?.phone,30,"el teléfono",true);
  const address = string(input?.address,350,"la dirección y localidad",delivery.address);
  return {name,email,phone,address};
}

function requestLines(input) {
  const selections = list(input,cartLineLimit,"tu carrito");
  if (!selections.length) throw new ShopError("Tu carrito está vacío.");
  return selections.map((item)=>{
    const row = {
      id:string(item?.id,80,"el modelo",true),
      quantity:integer(item?.quantity,1,lineQuantityLimit,"la cantidad"),
      price:money(item?.price,0,"el precio"),
    };
    for (const piece of ["size","top","bottom"]) {
      if (item[piece] === undefined) continue;
      if (!SIZES.includes(item[piece])) throw new ShopError("Revisá los talles.");
      row[piece] = item[piece];
    }
    return row;
  });
}

function checkedCart(selections, products, checkPrice = true) {
  const summary = summarizeCart(selections,products);
  const missing = summary.lines.find(({p})=>!p);
  if (missing) throw new ShopError("Hay un modelo que ya no está disponible.",409);
  const short = summary.lines.find(({available})=>!available);
  if (short) {
    const {variant,stock} = short.shortages[0];
    throw new ShopError(short.p.name + " · " + variantLabel(variant) + ": quedan " + stock + " unidades. Revisá las cantidades.",409);
  }
  const repriced = checkPrice && summary.lines.find(({p,item})=>p.price!==item.price);
  if (repriced) throw new ShopError("Cambió el precio de " + repriced.p.name + ". Revisá el carrito.",409);
  return {
    subtotal:summary.subtotal,
    items:summary.lines.map(({p,item,description})=>({
      id:p.id,slug:p.slug,name:p.name,price:p.price,photo:p.images[0]?.url || "",
      size:description,quantity:item.quantity,demo:!!p.demo,
    })),
    stock:[...summary.demand.values()].map(({id,variant,quantity})=>({id,variant,quantity})),
  };
}

async function checkout(req, env, conf) {
  const input = await body(req);
  const db = env.DB;
  const real = live(env);
  const mode = real ? "live" : "demo";
  const id = input.requestId;
  if (typeof id !== "string" || !UUID.test(id)) throw new ShopError("Volvé a iniciar el pedido.");
  const existing = await db.prepare("SELECT receipt,mode FROM orders WHERE id=?").bind(id).first();
  if (existing) return json({receipt:existing.receipt});
  if (real && (!conf.contact || !conf.policy)) throw new ShopError("El pago está en preparación.",503);

  const delivery = methodsFor(conf,real).find((method) => method.id === input.delivery);
  if (!delivery) throw new ShopError("Elegí cómo querés recibir el pedido.");
  const customer = customerFor(input.customer,delivery,real);
  const products = await catalog(db,{hideSamples:real || conf.showSampleProducts===false});
  const {items,subtotal,stock} = checkedCart(requestLines(input.items),products);
  const receipt = crypto.randomUUID().replaceAll("-","");
  const expires = Date.now() + (real ? 30 : 10) * 60000;
  const order = {id,receipt,mode,items,customer,total:subtotal+delivery.price,delivery};
  if (input.seenTotal !== undefined && input.seenTotal !== order.total) throw new ShopError("Cambió el costo de entrega. Revisá el total antes de continuar.",409);
  const payment = real || input.outcome === "pending" || input.outcome === "canceled" ? "pending" : "paid";
  const batch = [db.prepare(
    "INSERT INTO orders (id,receipt,created_at,expires_at,mode,payment,total,customer,delivery,items) VALUES (?,?,?,?,?,?,?,?,?,?)"
  ).bind(id,receipt,Date.now(),expires,mode,payment,order.total,JSON.stringify(customer),JSON.stringify(delivery),JSON.stringify(items))];
  for (const {id:productId,variant,quantity} of stock) {
    batch.push(db.prepare("INSERT INTO order_inventory VALUES (?,?,?,?)").bind(id,productId,variant,quantity));
  }
  if (!real && input.outcome === "canceled") batch.push(db.prepare("UPDATE orders SET payment='canceled' WHERE id=?").bind(id));
  try {
    await db.batch(batch);
  } catch (error) {
    const retry = await db.prepare("SELECT receipt FROM orders WHERE id = ?").bind(id).first();
    if (retry) return json({receipt:retry.receipt});
    if (/constraint|catalog_changed/i.test(String(error))) throw new ShopError("Cambió el stock o el precio. Revisá el carrito para continuar.",409);
    throw error;
  }
  if (!real) return json({receipt},201);
  try {
    const payUrl = await preference(env,order,expires);
    return json({receipt,payUrl},201);
  } catch (error) {
    if (error instanceof ShopError && error.status === 422) {
      await db.prepare("UPDATE orders SET payment='canceled' WHERE id=? AND payment='pending'").bind(id).run();
    }
    return json({receipt},201);
  }
}

function orderReference() {
  const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
  return "GS-" + Array.from(crypto.getRandomValues(new Uint8Array(7)),(byte)=>alphabet[byte & 31]).join("");
}

function whatsappOrderView({id,reference,status,created_at,expires_at,confirmed_at,total,items}) {
  return {
    id,reference,created_at,expires_at,confirmed_at,total,items:JSON.parse(items),
    status:status==="pending" && expires_at<=Date.now() ? "expired" : status,
  };
}

async function prepareWhatsApp(req, env, conf) {
  const {requestId,items} = await body(req);
  if (typeof requestId !== "string" || !UUID.test(requestId)) throw new ShopError("Volvé a preparar el pedido.");
  const selections = requestLines(items);
  const request = JSON.stringify([...selections].sort((a,b)=>lineKey(a).localeCompare(lineKey(b)) || a.quantity-b.quantity || a.price-b.price));
  const db = env.DB;
  const getOrder = ()=>db.prepare("SELECT * FROM whatsapp_orders WHERE id=?").bind(requestId).first();
  const result = (row,status)=>json({...whatsappOrderView(row),whatsapp:storeWhatsApp(conf.whatsapp,env.GREGORIAS_WHATSAPP)},status);
  const getProducts = ()=>catalog(db,{hideSamples:live(env) || conf.showSampleProducts===false});
  const reuse = async (row)=>{
    if (row.request_items!==request) throw new ShopError("Cambió el carrito. Volvé a preparar el pedido.",409,"order_closed");
    if (row.status!=="pending" || row.expires_at<=Date.now()) {
      throw new ShopError("Ese pedido ya se cerró o venció. Podés preparar uno nuevo.",409,"order_closed");
    }
    checkedCart(selections,await getProducts(),false);
    return result(row,200);
  };
  const existing = await getOrder();
  if (existing) return reuse(existing);
  const cart = checkedCart(selections,await getProducts());
  const createdAt = Date.now();
  for (let attempt=0; attempt<3; attempt++) {
    try {
      await db.prepare(
        "INSERT INTO whatsapp_orders (id,reference,created_at,expires_at,total,request_items,items,stock) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(requestId,orderReference(),createdAt,createdAt+WHATSAPP_LIFETIME,cart.subtotal,request,
        JSON.stringify(cart.items),JSON.stringify(cart.stock)).run();
      return result(await getOrder(),201);
    } catch (error) {
      const retry = await getOrder();
      if (retry) return reuse(retry);
      if (String(error).includes("whatsapp_quote_changed")) throw new ShopError("Cambió el stock o el precio. Revisá el carrito.",409);
      if (!String(error).includes("whatsapp_orders.reference")) throw error;
    }
  }
  throw new ShopError("No se pudo generar la referencia. Probá de nuevo.",503);
}

async function listWhatsApp(db, reference) {
  const ref = (reference || "").trim().toUpperCase();
  if (ref && !WHATSAPP_REFERENCE.test(ref)) return [];
  const {results} = ref
    ? await db.prepare("SELECT * FROM whatsapp_orders WHERE reference=?").bind(ref).all()
    : await db.prepare("SELECT * FROM whatsapp_orders ORDER BY created_at DESC LIMIT 100").all();
  return results.map(whatsappOrderView);
}

async function updateWhatsApp(req, env, id) {
  const {action} = await body(req);
  if (action!=="confirm" && action!=="cancel") throw new ShopError("Elegí qué hacer con el pedido.");
  const db = env.DB;
  const getOrder = ()=>db.prepare("SELECT * FROM whatsapp_orders WHERE id=?").bind(id).first();
  const row = await getOrder();
  if (!row) throw new ShopError("Ese pedido no existe.",404);
  const status = action==="confirm" ? "confirmed" : "canceled";
  if (row.status===status) return json(whatsappOrderView(row));
  if (whatsappOrderView(row).status!=="pending") throw new ShopError("Ese pedido ya se cerró o venció.",409);
  if (action==="confirm") {
    const conf = await settings(db);
    try {
      checkedCart(JSON.parse(row.request_items),await catalog(db,{hideSamples:live(env) || conf.showSampleProducts===false}),false);
    } catch (error) {
      const concurrent = await getOrder();
      if (concurrent.status===status) return json(whatsappOrderView(concurrent));
      throw error;
    }
  }
  const at = Date.now();
  try {
    await db.prepare(
      "UPDATE whatsapp_orders SET status=?,confirmed_at=? WHERE id=? AND status='pending' AND expires_at>?"
    ).bind(status,action==="confirm" ? at : null,id,at).run();
  } catch (error) {
    if (String(error).includes("whatsapp_stock_changed")) throw new ShopError("El stock cambió. Revisá las cantidades antes de confirmar.",409);
    throw error;
  }
  const updated = await getOrder();
  if (updated.status!==status) throw new ShopError("Ese pedido ya se cerró o venció.",409);
  return json(whatsappOrderView(updated));
}

async function provider(env,path,options={}) {
  const response = await fetch("https://api.mercadopago.com" + path,{
    ...options,
    headers:{
      ...options.headers,
      "Authorization":"Bearer " + env.MERCADO_PAGO_ACCESS_TOKEN,
      "Content-Type":"application/json",
    },
  });
  if (!response.ok) throw new ShopError("Mercado Pago no respondió.",response.status < 500 ? 422 : 502);
  return response.json();
}

async function preference(env,order,expires) {
  const url = env.STORE_ORIGIN + "/pedido/" + order.receipt;
  const items = order.items.map((item)=>({id:item.id,title:item.name + " · " + item.size,quantity:item.quantity,currency_id:"UYU",unit_price:item.price/100}));
  if (order.delivery.price) items.push({id:"delivery",title:order.delivery.name,quantity:1,currency_id:"UYU",unit_price:order.delivery.price/100});
  const result = await provider(env,"/checkout/preferences",{
    method:"POST",
    body:JSON.stringify({
      items, payer:{email:order.customer.email}, external_reference:order.id,
      back_urls:{success:url,pending:url,failure:url}, auto_return:"approved",
      expires:true, expiration_date_from:new Date().toISOString(), expiration_date_to:new Date(expires).toISOString(),
      notification_url:env.STORE_ORIGIN + "/api/payments/mercado-pago?source_news=webhooks",
      payment_methods:{excluded_payment_types:[{id:"ticket"},{id:"atm"},{id:"bank_transfer"}]},
    }),
  });
  if (!result.init_point) throw new ShopError("Mercado Pago no creó un enlace.",502);
  const point = new URL(result.init_point);
  if (point.protocol !== "https:" || !/(^|\.)mercadopago\.com(\.uy)?$/.test(point.hostname)) throw new ShopError("El enlace de pago no es válido.",502);
  return point.href;
}

function signatureBytes(hex) {
  if (!/^[a-fA-F0-9]{64}$/.test(hex || "")) return null;
  return Uint8Array.from(hex.match(/../g), (pair) => Number.parseInt(pair,16));
}

async function webhook(req,env,url) {
  if (!env.MERCADO_PAGO_ACCESS_TOKEN || !env.MERCADO_PAGO_WEBHOOK_SECRET) return json({error:"Cobro inactivo."},404);
  const paymentId = url.searchParams.get("data.id");
  const requestId = req.headers.get("x-request-id") || "";
  const signature = new URLSearchParams((req.headers.get("x-signature") || "").replace(/,\s*/g,"&"));
  const rawTimestamp = signature.get("ts") || "";
  const signedAt = Number(rawTimestamp);
  const millis = signedAt < 1e12 ? signedAt*1000 : signedAt;
  const hash = signatureBytes(signature.get("v1"));
  if (!/^\d{1,28}$/.test(paymentId || "") || !requestId || !hash ||
    !/^\d{10,13}$/.test(rawTimestamp) || Math.abs(Date.now() - millis) > 10 * 60000) return json({error:"Firma inválida."},401);
  const manifest = "id:" + paymentId + ";request-id:" + requestId + ";ts:" + rawTimestamp + ";";
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw",encoder.encode(env.MERCADO_PAGO_WEBHOOK_SECRET),{name:"HMAC",hash:"SHA-256"},false,["verify"]);
  if (!await crypto.subtle.verify("HMAC",key,hash,encoder.encode(manifest))) return json({error:"Firma inválida."},401);
  const payment = await provider(env,"/v1/payments/" + paymentId);
  await settle(env.DB,payment);
  return json({ok:true});
}

async function settle(db,payment) {
  if (!UUID.test(payment.external_reference || "") || payment.currency_id !== "UYU") return;
  const order = await db.prepare("SELECT total,payment FROM orders WHERE id=? AND mode='live'").bind(payment.external_reference).first();
  if (!order || Math.round(Number(payment.transaction_amount)*100) !== order.total) return;
  const id = String(payment.id);
  if (payment.status === "approved") {
    await db.prepare(
      "UPDATE orders SET provider_id=?,payment=CASE WHEN payment='pending' THEN 'paid' ELSE 'review' END " +
      "WHERE id=? AND payment IN ('pending','canceled') AND provider_id IS NULL"
    ).bind(id,payment.external_reference).run();
  } else if (["refunded","charged_back"].includes(payment.status)) {
    await db.prepare("UPDATE orders SET payment='refunded' WHERE id=? AND provider_id=? AND payment IN ('paid','review')")
      .bind(payment.external_reference,id).run();
  }
}

async function readOrder(db,receipt) {
  if (!RECEIPT.test(receipt)) throw new ShopError("Pedido no encontrado.",404);
  const row = await db.prepare(
    "SELECT receipt,created_at,mode,payment,fulfillment,total,delivery,items FROM orders WHERE receipt=?"
  ).bind(receipt).first();
  if (!row) throw new ShopError("Pedido no encontrado.",404);
  return {...row,items:JSON.parse(row.items),delivery:JSON.parse(row.delivery)};
}

async function adminOrder(req,env,id) {
  const data = await body(req);
  const row = await env.DB.prepare("SELECT * FROM orders WHERE id=?").bind(id).first();
  if (!row) throw new ShopError("Pedido no encontrado.",404);
  if (data.action === "refresh" && row.mode === "live" && env.MERCADO_PAGO_ACCESS_TOKEN) {
    const found = await provider(env,"/v1/payments/search?limit=50&external_reference=" + encodeURIComponent(id));
    const payments = Array.isArray(found.results) ? found.results : [];
    for (const payment of payments) await settle(env.DB,payment);
    if (payments.length < 50 && payments.every((p)=>["rejected","cancelled","canceled"].includes(p.status)) &&
      row.expires_at + 30 * 60000 < Date.now()) {
      await env.DB.prepare("UPDATE orders SET payment='canceled' WHERE id=? AND payment='pending'").bind(id).run();
    }
    return json({ok:true});
  }
  if (!["prepared","sent","delivered"].includes(data.fulfillment)) throw new ShopError("Elegí un estado de entrega.");
  const updated = await env.DB.prepare("UPDATE orders SET fulfillment=? WHERE id=? AND payment='paid'").bind(data.fulfillment,id).run();
  if (!updated.meta.changes) throw new ShopError("Primero tiene que confirmarse el pago.",409);
  return json({ok:true});
}

async function adminSettings(req, db) {
  const data = await body(req);
  const current = await settings(db);
  const whatsapp = string(data.whatsapp ?? current.whatsapp,32,"el WhatsApp");
  if (whatsapp && !whatsappNumber(whatsapp)) {
    throw new ShopError("Ingresá el WhatsApp completo con código de país, por ejemplo +598 seguido del número sin el cero inicial.");
  }
  const config = {
    contact:string(data.contact,160,"el contacto"),
    whatsapp:whatsappNumber(whatsapp),
    showSampleProducts:data.showSampleProducts === undefined ? current.showSampleProducts !== false : data.showSampleProducts === true,
    policy:string(data.policy,3000,"las condiciones de la tienda"),
    shippingPolicy:Object.fromEntries(Object.entries(SHIPPING_TOPICS).map(([key,label])=>[
      key,string(data.shippingPolicy?.[key] ?? current.shippingPolicy?.[key],900,label),
    ])),
    sizeGuide:string(data.sizeGuide,1800,"la guía general de talles"),
    pickup:{enabled:data.pickup?.enabled === true,info:string(data.pickup?.info,220,"las condiciones de retiro",data.pickup?.enabled === true)},
    shipping:{enabled:data.shipping?.enabled === true,info:string(data.shipping?.info,220,"las zonas y plazos de envío",data.shipping?.enabled === true),
      price:money(data.shipping?.price || 0,0,"el costo del envío")},
  };
  await db.prepare("UPDATE store_settings SET config=? WHERE id=1").bind(JSON.stringify(config)).run();
  return json({ok:true});
}

async function api(req,env,url) {
  const path = url.pathname;
  const method = req.method;
  const db = env.DB;
  if (path === "/api/payments/mercado-pago" && method === "POST") return webhook(req,env,url);
  if (!["GET","POST","PUT"].includes(method)) throw new ShopError("Método inválido.",405);
  const origin = req.headers.get("origin");
  if (method !== "GET" && ((origin && origin !== url.origin) || req.headers.get("sec-fetch-site") === "cross-site")) {
    throw new ShopError("La solicitud debe originarse en la tienda.",403);
  }
  if (method==="POST" && env.AUTH && path==="/api/session/login") return env.AUTH.respond("login",await body(req));
  if (method==="POST" && env.AUTH && path==="/api/session/logout") return env.AUTH.respond("logout");
  if (path.startsWith("/api/admin") && env.AUTH?.configured===false) {
    return json({error:"Revisá GREGORIAS_ADMIN_KEY y, si la usás, GREGORIAS_ADMIN_PASSWORD en Vercel. Después volvé a desplegar.",setup:"key"},503);
  }
  if (path.startsWith("/api/admin") && !await isAdmin(req,env)) {
    return json({error:"Ingresá al panel de administración.",auth:env.AUTH ? "key" : "account"},401);
  }
  await initialize(db);
  const real = live(env);
  if (path === "/api/shop" && method === "GET") {
    await expireDemos(db);
    const conf = await settings(db);
    return json({
      products:await catalog(db,{hideSamples:real || conf.showSampleProducts===false}), demo:!real, admin:await isAdmin(req,env), sizes:SIZES,
      delivery:methodsFor(conf,real), sizeGuide:conf.sizeGuide, contact:conf.contact, policy:conf.policy, shippingPolicy:conf.shippingPolicy || {},
      whatsapp:storeWhatsApp(conf.whatsapp,env.GREGORIAS_WHATSAPP),whatsappOrdersEnabled:true,
    });
  }
  if (path === "/api/checkout" && method === "POST") {
    await expireDemos(db);
    return checkout(req,env,await settings(db));
  }
  if (path === "/api/whatsapp-orders" && method === "POST") {
    await expireDemos(db);
    return prepareWhatsApp(req,env,await settings(db));
  }
  const receipt = path.match(/^\/api\/receipts\/([^/]+)$/)?.[1];
  if (method === "GET" && receipt) {
    await expireDemos(db);
    return json(await readOrder(db,receipt));
  }
  if (path === "/api/admin" && method === "GET") {
    await expireDemos(db);
    const history = await db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 100").all();
    const orders = history.results.map((o)=>({...o,number:o.receipt.slice(0,8).toUpperCase(),receipt:undefined,customer:JSON.parse(o.customer),delivery:JSON.parse(o.delivery),items:JSON.parse(o.items)}));
    const conf = await settings(db);
    return json({
      products:await catalog(db,{admin:true}),orders,settings:conf,demo:!real,auth:env.AUTH ? "key" : "account",
      whatsapp:storeWhatsApp(conf.whatsapp,env.GREGORIAS_WHATSAPP),
    });
  }
  if (path === "/api/admin/media" && method === "POST") return upload(req,env);
  if (path === "/api/admin/whatsapp-orders" && method === "GET") return json({orders:await listWhatsApp(db,url.searchParams.get("ref"))});
  const whatsappId = path.match(/^\/api\/admin\/whatsapp-orders\/([a-f0-9-]+)$/)?.[1];
  if (whatsappId && method === "PUT") {
    await expireDemos(db);
    return updateWhatsApp(req,env,whatsappId);
  }
  if (path === "/api/admin/products" && method === "POST") return json(await saveProduct(db,await body(req),null),201);
  const stockProduct = path.match(/^\/api\/admin\/products\/([a-z0-9-]+)\/stock$/)?.[1];
  if (stockProduct && method === "PUT") return json(await saveStock(db,await body(req),stockProduct));
  const product = path.match(/^\/api\/admin\/products\/([a-z0-9-]+)$/)?.[1];
  if (product && method === "PUT") return json(await saveProduct(db,await body(req),product));
  const order = path.match(/^\/api\/admin\/orders\/([a-z0-9-]+)$/)?.[1];
  if (order && method === "PUT") return adminOrder(req,env,order);
  if (path === "/api/admin/settings" && method === "PUT") return adminSettings(req,db);
  throw new ShopError("No encontramos esta página.",404);
}

function serveAsset(path) {
  const entry = SITE_ASSETS[path];
  if (!entry) return null;
  const [contentType,encoding,content] = entry;
  const data = encoding === "base64" ? Uint8Array.from(atob(content),(char)=>char.charCodeAt(0)) : content;
  return new Response(data,{headers:{
    "Content-Type":contentType,
    "X-Content-Type-Options":"nosniff",
    "Cache-Control":path.startsWith("/assets/") ? "public, max-age=3600" : "no-cache",
  }});
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    try {
      if (url.pathname.startsWith("/api/")) return await api(req,env,url);
      if (url.pathname.startsWith("/media/")) return await media(req,env,url.pathname.slice(7));
      if (!["GET","HEAD"].includes(req.method)) return new Response(null,{status:405});
      const asset = serveAsset(url.pathname);
      if (asset) return asset;
      if (/^\/(admin\/?|producto\/[a-z0-9-]+\/?|pedido\/[a-f0-9]+\/?)?$/.test(url.pathname)) return serveAsset("/index.html");
      return new Response("Página no encontrada.",{status:404});
    } catch (error) {
      if (error instanceof ShopError) return json({error:error.message,code:error.code},error.status);
      console.error("Gregorias",url.pathname,error instanceof Error ? error.name : "Error");
      return json({error:"Hubo un problema al cargar la tienda. Probá de nuevo."},500);
    }
  },
};

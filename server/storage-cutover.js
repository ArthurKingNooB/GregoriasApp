import {isDeepStrictEqual} from "node:util";
import {ShopError} from "../worker/sql-store.js";

const markerPath="store/migration";
const pauseSeconds=120;
const unavailable="Estamos actualizando la tienda. Volvé a probar en unos minutos.";
const readRows=async(db,sql)=>(await db.prepare(sql).all()).results;
const inBatches=async(db,documents)=>{
  for (let offset=0;offset<documents.length;offset+=30) {
    const group=documents.slice(offset,offset+30).map(([path,data])=>[db.doc(path),data]);
    const batch=db.batch();
    for (const [ref,data] of group) batch.set(ref,data);
    await batch.commit();
    const actual=await db.getAll(...group.map(([ref])=>ref));
    for (const [index,doc] of actual.entries()) {
      if (!isDeepStrictEqual(doc.data(),group[index][1])) throw new Error("Error al verificar la copia de Firestore");
    }
  }
};

export function storageState(db) {
  return db.prepare("SELECT status, status='copying' AND expires_at>unixepoch() AS paused FROM shop_backend WHERE id=1").first();
}

async function copy(db,firestore,lease) {
  const result=await db.batch([
    "SELECT config FROM store_settings WHERE id=1", "SELECT * FROM products", "SELECT * FROM inventory",
    "SELECT * FROM orders", "SELECT * FROM order_inventory", "SELECT * FROM whatsapp_orders",
    "SELECT DISTINCT id FROM hosted_photo_chunks",
  ].map((query)=>db.prepare(query)));
  const [[settings],products,inventory,orders,allocations,whatsapp,photos]=result.map(({results})=>results);
  if (!settings) throw new ShopError("Abrí la tienda antes de importar los datos.",409);
  const byProduct=new Map(products.map(({id})=>[id,{}]));
  for (const {product_id,variant,available,enabled} of inventory) {
    byProduct.get(product_id)[variant]={available,enabled};
  }
  const byOrder=new Map(orders.map(({id})=>[id,[]]));
  for (const {order_id,product_id,variant,quantity} of allocations) {
    byOrder.get(order_id).push({id:product_id,variant,quantity});
  }
  const documents=[["store/settings",{config:JSON.parse(settings.config)}]];
  for (const product of products) {
    documents.push(["products/"+product.id,{...product,inventory:byProduct.get(product.id),
      media:JSON.parse(product.details).images.map(({url})=>url)}]);
  }
  for (const order of orders) {
    documents.push(["orders/"+order.id,{...order,stock:byOrder.get(order.id),
      pendingDemo:order.mode==="demo" && order.payment==="pending"}]);
    if (order.provider_id) documents.push(["provider_payments/"+order.provider_id,{id:order.id}]);
  }
  for (const order of whatsapp) {
    documents.push(["whatsapp_orders/"+order.id,{...order}],
      ["whatsapp_references/"+order.reference,{id:order.id}]);
  }
  await inBatches(firestore,documents);
  for (const {id} of photos) {
    const {results:chunks}=await db.prepare("SELECT position,content_type,bytes FROM hosted_photo_chunks WHERE id=? ORDER BY position").bind(id).all();
    const path="photos/"+id;
    await inBatches(firestore,[[path,{contentType:chunks[0].content_type,count:chunks.length}],
      ...chunks.map(({position,bytes})=>[path+"/chunks/"+position,{index:position,data:Buffer.from(bytes)}])]);
  }
  const counts={products:products.length,inventory:inventory.length,orders:orders.length,whatsapp:whatsapp.length,photos:photos.length};
  await inBatches(firestore,[[markerPath,{status:"ready",source:"gregorias-turso",lease,counts}]]);
  return counts;
}

export async function activateFirestore(db,firestore) {
  const lock=crypto.randomUUID();
  const claimed=await db.prepare(
    "UPDATE shop_backend SET status='copying',lease=?,expires_at=unixepoch()+? " +
    "WHERE id=1 AND (status='turso' OR (status='copying' AND expires_at<=unixepoch()))"
  ).bind(lock,pauseSeconds).run();
  if (!claimed.meta.changes) throw new ShopError("La importación está en marcha o ya se completó.",409);
  try {
    const marker=(await firestore.doc(markerPath).get()).data();
    if (marker && marker.source!=="gregorias-turso") throw new Error("Firestore ya contiene otra importación");
    const counts=await copy(db,firestore,lock);
    const switched=await db.prepare(
      "UPDATE shop_backend SET status='firestore',expires_at=0 WHERE id=1 AND status='copying' AND lease=? AND expires_at>unixepoch()"
    ).bind(lock).run();
    if (!switched.meta.changes) throw new Error("Venció el plazo para activar Firestore");
    return counts;
  } catch (error) {
    await db.prepare("UPDATE shop_backend SET status='turso',lease='',expires_at=0 WHERE id=1 AND status='copying' AND lease=?")
      .bind(lock).run();
    throw error;
  }
}

export {unavailable as storagePause};

function cutoverPage(message, status, {counts,canImport=false}={}) {
  const summary=counts ? `<ul><li>Modelos: ${Number(counts.products)}</li><li>Saldos por talle: ${Number(counts.inventory)}</li><li>Pedidos: ${Number(counts.orders)}</li><li>Pedidos por WhatsApp: ${Number(counts.whatsapp)}</li><li>Fotos subidas: ${Number(counts.photos)}</li></ul>` : "";
  const form=canImport ? `<form method="post" action="/api/admin/firestore"><button type="submit">Importar y activar Firestore</button></form>` : "";
  return new Response(`<!doctype html><html lang="es"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Base de datos · Gregorias</title><main><h1>Base de datos de Gregorias</h1><p>${message}</p>${summary}${form}<p><a href="/admin">Volver al panel</a></p></main></html>`,{
    status,headers:{"Content-Type":"text/html; charset=utf-8","Cache-Control":"no-store","X-Content-Type-Options":"nosniff",
      "Content-Security-Policy":"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"},
  });
}

export async function cutoverRoute(req,auth,db,state,firestore) {
  if (!await auth.authorized(req)) return cutoverPage("Ingresá al panel para verificar la conexión.",401);
  if (!firestore) return cutoverPage("Configurá Firestore en Vercel.",503);
  if (req.method==="GET") {
    const marker=(await firestore.doc(markerPath).get()).data();
    if (state.status==="firestore") {
      if (marker?.status!=="ready") return cutoverPage("No se encontró la copia verificada de la tienda.",503);
      return cutoverPage("Firestore está en uso.",200,{counts:marker.counts});
    }
    if (state.paused) return cutoverPage("La importación está en marcha.",409);
    const result=await db.batch([
      "SELECT COUNT(*) AS count FROM products","SELECT COUNT(*) AS count FROM inventory","SELECT COUNT(*) AS count FROM orders",
      "SELECT COUNT(*) AS count FROM whatsapp_orders","SELECT COUNT(DISTINCT id) AS count FROM hosted_photo_chunks",
    ].map((query)=>db.prepare(query)));
    const [products,inventory,orders,whatsapp,photos]=result.map(({results})=>results[0].count);
    return cutoverPage("Conexión verificada. Durante la copia se pausan los cambios y los pedidos.",200,
      {counts:{products,inventory,orders,whatsapp,photos},canImport:true});
  }
  if (req.method!=="POST") return cutoverPage("Método inválido.",405);
  if (req.headers.get("origin")!==new URL(req.url).origin || req.headers.get("sec-fetch-site")==="cross-site") {
    return cutoverPage("Abrí esta página desde el panel.",403);
  }
  if (state.status==="firestore") return cutoverPage("Firestore ya está en uso.",409);
  try {
    const counts=await activateFirestore(db,firestore);
    return cutoverPage("Firestore está en uso.",200,{counts});
  } catch (error) {
    if (error instanceof ShopError) return cutoverPage(error.message,error.status);
    console.error("No se pudo activar Firestore",error?.code || error?.name || "Error");
    return cutoverPage("No se pudo completar la copia. Volvé a verificar la conexión.",503);
  }
}

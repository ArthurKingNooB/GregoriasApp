import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {deserialize,serialize} from "node:v8";
import {createClient} from "@libsql/client";
import {createHandler} from "../api/dispatch.js";
import {storageFromClient} from "../server/turso.js";
import {bannerSlides} from "../site/banner.js";
import {whatsappOrder} from "../site/ordering.js";

const site = "https://gregorias.example";

function request(handler,path,options) {
  return handler.fetch(new Request(site + "/api/dispatch?__route=" + encodeURIComponent(path),options));
}

function json(data, options={}) {
  return {
    method:options.method || "POST",
    headers:{"Content-Type":"application/json",Origin:options.origin || site,...options.headers},
    body:JSON.stringify(data),
  };
}

function firestoreFixture() {
  const records=new Map();
  const clone=(value)=>deserialize(serialize(value));
  function doc(path) {
    const ref={path,id:path.split("/").at(-1),collection:(name)=>collection(path+"/"+name),async get() {
      return {id:ref.id,exists:records.has(path),data:()=>clone(records.get(path))};
    }};
    return ref;
  }
  function collection(path, filters=[], sort, limit=Infinity) {
    return {
      doc:(id)=>doc(path+"/"+id),
      where:(field,operator,value)=>collection(path,[...filters,(row)=>operator==="array-contains" ? row[field].includes(value) : row[field]===value],sort,limit),
      orderBy:(field,order)=>collection(path,filters,(a,b)=>(a[1][field]-b[1][field])*(order==="desc" ? -1 : 1),limit),
      limit:(n)=>collection(path,filters,sort,n),
      async get() {
        const matches=[...records].filter(([key,row])=>key.slice(0,key.lastIndexOf("/"))===path && filters.every((match)=>match(row)));
        if (sort) matches.sort(sort);
        return {docs:await Promise.all(matches.slice(0,limit).map(([key])=>doc(key).get()))};
      },
    };
  }
  const firestore={doc,collection,getAll:(...refs)=>Promise.all(refs.map((ref)=>ref.get())),
    batch() {
      const writes=[];
      const set=(ref,row)=>writes.push(()=>records.set(ref.path,clone(row)));
      return {set,create:set,update:(ref,row)=>writes.push(()=>records.set(ref.path,{...records.get(ref.path),...clone(row)})),async commit() {
        if (firestore.beforeCommit) await firestore.beforeCommit();
        for (const write of writes) write();
      }};
    },
    async runTransaction(apply) {
      const batch=firestore.batch();
      const result=await apply({...batch,get:(ref)=>ref.get(),getAll:firestore.getAll});
      await batch.commit();
      return result;
    },
  };
  return firestore;
}

test("Vercel sirve el catálogo y permite armar un pedido por WhatsApp sin base de datos",async()=>{
  const handler = createHandler({});
  const response = await request(handler,"/api/shop");
  assert.equal(response.status,200);
  const catalog = await response.json();
  assert.equal(catalog.products[0].name,"Mimosa");
  const blackSample = catalog.products.find((product)=>product.slug==="negra");
  assert.equal(blackSample.demo,true);
  assert.deepEqual(blackSample.images.map((photo)=>photo.url),["/assets/negra-cruzada.png","/assets/negra-lazos.png"]);
  assert.equal(catalog.checkoutEnabled,false);
  assert.equal(catalog.whatsapp,"59892420997");
  const p = catalog.products[0];
  const line = {p,item:{quantity:2},description:"Top S · Bombacha M",available:true};
  const link = new URL(whatsappOrder(catalog.whatsapp,[line],2*p.price));
  assert.equal(link.origin,"https://wa.me");
  assert.equal(link.pathname,"/59892420997");
  const message = link.searchParams.get("text");
  assert.match(message,/catálogo de muestra/);
  assert.match(message,/2 × Mimosa \(Top S · Bombacha M\)/);
  assert.match(message,/Subtotal.*3\.780 UYU/);
  assert.equal(whatsappOrder(catalog.whatsapp,[{...line,available:false}],2*p.price),"");
  assert.equal((await request(handler,"/api/admin")).status,503);
  assert.equal((await request(handler,"/api/checkout",json({}))).status,503);
});

test("el banner toma las fotos de los modelos propios destacados y conserva la foto de campaña",()=>{
  const picks=bannerSlides([
    {name:"Mimosa",slug:"mimosa",featured:true,demo:true,images:[{url:"/assets/mimosa.jpg"}]},
    {name:"Litoral",slug:"litoral",featured:false,demo:false,images:[{url:"/media/litoral"}]},
    {name:"Arena",slug:"arena",featured:true,demo:false,images:[{url:"/media/arena"}]},
  ]);
  assert.deepEqual(picks.map((pick)=>pick.href),["#coleccion","/producto/arena"]);
  assert.equal(picks[1].photo.url,"/media/arena");
});

test("un catálogo existente recibe la ficha Negra sin modificar sus publicaciones",async(t)=>{
  const client = createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const storage = await storageFromClient(client);
  await client.execute({
    sql:"INSERT INTO store_settings VALUES (1,?)",
    args:[JSON.stringify({showSampleProducts:true,whatsapp:"59899123456"})],
  });
  await client.execute({
    sql:"INSERT INTO products (id,slug,name,details,kind,price,status,created_at) VALUES (?,?,?,?,?,?,?,?)",
    args:["bikini-propia","bikini-propia","Bikini propia",JSON.stringify({images:[{url:"/assets/verde.jpg"}]}),
      "set",250000,"published",Date.now()],
  });

  const config = {TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured"};
  const handler = createHandler(config,async()=>storage);
  const response = await request(handler,"/api/shop");
  assert.equal(response.status,200);
  const shop = await response.json();
  assert.equal(shop.whatsapp,"59899123456");
  const own = shop.products.find((product)=>product.id==="bikini-propia");
  assert.equal(own.price,250000);
  assert.equal(own.demo,false);
  const blackSample = shop.products.find((product)=>product.slug==="negra");
  assert.equal(blackSample.demo,true);
  assert.equal(blackSample.images.length,2);
  assert.deepEqual(blackSample.variants,{"set:S":true,"set:M":true,"set:L":true});

  const reread = await (await request(handler,"/api/shop")).json();
  assert.equal(reread.products.filter((product)=>product.slug==="negra").length,1);
});

test("la función de Vercel guarda una publicación con foto y procesa un pedido de prueba",async(t)=>{
  const client = createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const persistence = await storageFromClient(client);
  const key = randomBytes(32).toString("base64url");
  const config = {TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured",GREGORIAS_ADMIN_KEY:key};
  const handler = createHandler(config,async()=>persistence);

  const anonymous = await request(handler,"/api/admin");
  assert.equal(anonymous.status,401);
  assert.equal((await anonymous.json()).auth,"key");
  assert.equal((await request(handler,"/api/session/login",json({key},{origin:"https://otra.example"}))).status,403);
  assert.equal((await request(handler,"/api/session/login",json({key:"x".repeat(43)}))).status,401);
  const login = await request(handler,"/api/session/login",json({key}));
  assert.equal(login.status,200);
  assert.match(login.headers.get("set-cookie"),/HttpOnly; Secure/);
  const headers = {Cookie:login.headers.get("set-cookie").split(";")[0]};

  const bytes = await readFile(new URL("../site/assets/safira.jpg",import.meta.url));
  assert.ok(bytes.length>384*1024);
  const photo = await request(handler,"/api/admin/media",{
    method:"POST",headers:{...headers,"Content-Type":"image/jpeg",Origin:site},body:bytes,
  });
  assert.equal(photo.status,201);
  const {url} = await photo.json();
  assert.equal((await request(handler,url)).status,404);

  const settings = await request(handler,"/api/admin/settings",json({
    whatsapp:"+598 99 123 456",showSampleProducts:false,contact:"",
  },{headers,method:"PUT"}));
  assert.equal(settings.status,200);
  const published = await request(handler,"/api/admin/products",json({
    name:"Prueba Vercel",description:"Foto y stock en la base",price:175000,kind:"set",
    status:"published",featured:true,images:[{url,alt:"Bikini de prueba"}],variants:{"set:M":1},
  },{headers}));
  assert.equal(published.status,201);
  const item = await published.json();

  const shop = await (await request(handler,"/api/shop")).json();
  assert.equal(shop.whatsapp,"59899123456");
  assert.deepEqual(shop.products.map((product)=>product.name),["Prueba Vercel"]);
  assert.equal(bannerSlides(shop.products)[1].href,"/producto/" + item.slug);

  const media = await request(handler,url);
  assert.equal(media.status,200);
  assert.equal(media.headers.get("content-type"),"image/jpeg");
  assert.deepEqual(Buffer.from(await media.arrayBuffer()),bytes);

  const checkout = await request(handler,"/api/checkout",json({
    requestId:crypto.randomUUID(),delivery:"pickup",items:[{id:item.id,price:item.price,size:"M",quantity:1}],
  }));
  assert.equal(checkout.status,201);
  const {receipt} = await checkout.json();

  const restarted = createHandler(config,async()=>persistence);
  const result = await request(restarted,"/api/receipts/" + receipt);
  assert.equal((await result.json()).payment,"paid");
  const dashboard = await request(restarted,"/api/admin",{headers});
  const data = await dashboard.json();
  assert.equal(data.products.find((product)=>product.id===item.id).variants["set:M"],0);
  assert.equal(data.orders[0].total,item.price);
});

test("una contraseña de administración reemplaza el ingreso con la clave de firma y renueva la sesión",async(t)=>{
  const client = createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const storage = await storageFromClient(client);
  const key = randomBytes(32).toString("base64url");
  const options = {TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured",GREGORIAS_ADMIN_KEY:key};
  const handlerWith = (password)=>createHandler({...options,GREGORIAS_ADMIN_PASSWORD:password},async()=>storage);

  const original = await request(handlerWith(),"/api/session/login",json({key}));
  assert.equal(original.status,200);
  const originalCookie = original.headers.get("set-cookie").split(";")[0];

  const password = "Marea faro coco";
  const secured = handlerWith(password);
  assert.equal((await request(secured,"/api/admin",{headers:{Cookie:originalCookie}})).status,401);
  assert.equal((await request(secured,"/api/session/login",json({key}))).status,401);
  assert.equal((await request(secured,"/api/session/login",json({key:"Contraseña incorrecta"}))).status,401);

  const login = await request(secured,"/api/session/login",json({key:password}));
  assert.equal(login.status,200);
  const headers = {Cookie:login.headers.get("set-cookie").split(";")[0]};
  assert.equal((await request(secured,"/api/admin",{headers})).status,200);
  assert.equal((await request(handlerWith("Sombra agua luna"),"/api/admin",{headers})).status,401);
  assert.equal((await request(handlerWith("12345678"),"/api/admin")).status,503);
});

test("WhatsApp valida stock compartido, prepara una referencia y descuenta recién al confirmar",async(t)=>{
  const client=createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const storage=await storageFromClient(client);
  const key=randomBytes(32).toString("base64url");
  const handler=createHandler({TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured",GREGORIAS_ADMIN_KEY:key},async()=>storage);
  const shop=await (await request(handler,"/api/shop")).json();
  const mimosa=shop.products.find((product)=>product.slug==="mimosa");
  assert.equal(mimosa.stock["bottom:L"],2);
  assert.equal(mimosa.variants["bottom:L"],true);
  assert.equal(shop.whatsappOrdersEnabled,true);

  const login=await request(handler,"/api/session/login",json({key}));
  const headers={Cookie:login.headers.get("set-cookie").split(";")[0]};
  const admin=async()=>(await request(handler,"/api/admin",{headers})).json();
  const model=async()=>(await admin()).products.find(({id})=>id===mimosa.id);
  const line=(top,quantity)=>({id:mimosa.id,price:mimosa.price,top,bottom:"L",quantity});
  const prepare=(items,requestId=crypto.randomUUID())=>request(handler,"/api/whatsapp-orders",json({requestId,items}));
  const update=(order,action="confirm")=>request(handler,"/api/admin/whatsapp-orders/"+order.id,json({action},{method:"PUT",headers}));
  const impossible=await prepare([line("M",2),line("S",1)]);
  assert.equal(impossible.status,409);
  assert.match((await impossible.json()).error,/Bombacha L/);
  assert.equal((await prepare([{...line("M",1),price:mimosa.price-100}])).status,409);

  const requestId=crypto.randomUUID();
  const quotes=await Promise.all([prepare([line("M",2)],requestId),prepare([line("M",2)],requestId)]);
  assert.deepEqual(quotes.map(({status})=>status).sort(),[200,201]);
  const [first,reopened]=await Promise.all(quotes.map((response)=>response.json()));
  assert.equal(first.reference,reopened.reference);
  assert.match(first.reference,/^GS-[A-Z2-9]{7}$/);
  assert.equal(first.status,"pending");
  assert.equal(first.items[0].size,"Top M · Bombacha L");
  assert.equal(first.total,mimosa.price*2);
  assert.equal((await model()).variants["bottom:L"],2);
  assert.equal((await prepare([line("M",1)],requestId)).status,409);
  const competing=await (await prepare([line("S",2)])).json();
  const abandoned=await (await prepare([line("S",1)])).json();

  const listUrl=site+"/api/dispatch?__route=/api/admin/whatsapp-orders&ref="+first.reference.toLowerCase();
  assert.equal((await request(handler,"/api/admin/whatsapp-orders")).status,401);
  let listed=await (await handler.fetch(new Request(listUrl,{headers}))).json();
  assert.deepEqual(listed.orders.map(({reference})=>reference),[first.reference]);
  const rows=first.items.map((item)=>({p:item,item,description:item.size,available:true}));
  assert.match(new URL(whatsappOrder(shop.whatsapp,rows,first.total,first.reference)).searchParams.get("text"),new RegExp(first.reference));

  const confirmations=await Promise.all([update(first),update(first)]);
  assert.deepEqual(confirmations.map(({status})=>status),[200,200]);
  assert.equal((await model()).variants["bottom:L"],0);
  assert.equal((await model()).variants["top:M"],2);
  assert.equal((await update(competing)).status,409);
  assert.equal((await prepare([line("M",2)],requestId)).status,409);
  listed=await (await handler.fetch(new Request(listUrl,{headers}))).json();
  assert.equal(listed.orders[0].status,"confirmed");
  assert.equal(listed.orders[0].items[0].price,mimosa.price);

  await client.execute({sql:"UPDATE whatsapp_orders SET expires_at=? WHERE id=?",args:[Date.now()-1,abandoned.id]});
  const expiredList=await (await request(handler,"/api/admin/whatsapp-orders",{headers})).json();
  assert.equal(expiredList.orders.find(({id})=>id===abandoned.id).status,"expired");
  assert.equal((await update(abandoned)).status,409);
  assert.equal((await model()).variants["bottom:L"],0);
});

test("la edición rápida de stock cambia solo el talle solicitado y preserva la versión del producto",async(t)=>{
  const client=createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const storage=await storageFromClient(client);
  const key=randomBytes(32).toString("base64url");
  const handler=createHandler({TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured",GREGORIAS_ADMIN_KEY:key},async()=>storage);
  const login=await request(handler,"/api/session/login",json({key}));
  const headers={Cookie:login.headers.get("set-cookie").split(";")[0]};
  const before=(await (await request(handler,"/api/admin",{headers})).json()).products.find((product)=>product.slug==="mimosa");
  const path="/api/admin/products/"+before.id+"/stock";
  const update=(changes,version=before.version)=>request(handler,path,json({version,changes},{method:"PUT",headers}));
  assert.equal((await update({"bottom:XL":1})).status,400);
  const response=await update({"bottom:L":1});
  assert.equal(response.status,200);
  const after=await response.json();
  assert.deepEqual(after.variants,{...before.variants,"bottom:L":1});
  assert.equal(after.version,before.version+1);
  assert.deepEqual(after.images,before.images);
  assert.equal(after.price,before.price);
  assert.equal((await update({"bottom:L":3})).status,409);
  assert.equal((await update({"bottom:L":-1},after.version)).status,400);
});

test("la migración mantiene Turso disponible ante un fallo y comparte stock, pedidos y fotos entre sesiones al activarse",async(t)=>{
  const client=createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const source=await storageFromClient(client);
  const cloud=firestoreFixture();
  const key=randomBytes(32).toString("base64url");
  const target={projectId:"demo-gregorias",audience:"https://iam.googleapis.com/projects/555/locations/global/workloadIdentityPools/gregorias/providers/vercel"};
  const config={TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured",GREGORIAS_ADMIN_KEY:key,GREGORIAS_FIRESTORE:JSON.stringify(target)};
  const handler=createHandler(config,async()=>source,()=>cloud);
  const login=await request(handler,"/api/session/login",json({key}));
  const headers={Cookie:login.headers.get("set-cookie").split(";")[0]};
  const panel=async(app)=>(await request(app,"/api/admin",{headers})).json();
  const original=await panel(handler);
  const model=original.products.find(({slug})=>slug==="mimosa");
  const photoBytes=await readFile(new URL("../site/assets/safira.jpg",import.meta.url));
  const upload=await request(handler,"/api/admin/media",{
    method:"POST",headers:{...headers,Origin:site,"Content-Type":"image/jpeg"},body:photoBytes,
  });
  assert.equal(upload.status,201);
  const {url}=await upload.json();
  const item={id:model.id,price:model.price,top:"M",bottom:"L",quantity:1};
  const prepared=await request(handler,"/api/whatsapp-orders",json({requestId:crypto.randomUUID(),items:[item]}));
  assert.equal(prepared.status,201);
  const pending=await prepared.json();

  const path="/api/admin/firestore";
  const migrate=(origin=site)=>request(handler,path,{method:"POST",headers:{...headers,Origin:origin}});
  assert.equal((await request(handler,path)).status,401);
  assert.equal((await migrate("https://otra.example")).status,403);
  assert.match(await (await request(handler,path,{headers})).text(),/Importar y activar Firestore/);
  let stayedAvailable=false;
  cloud.beforeCommit=async()=>{
    const storefront=await request(handler,"/api/shop");
    assert.equal(storefront.status,200);
    await assert.rejects(client.execute("UPDATE products SET price=price+1"),/storage_cutover/);
    stayedAvailable=true;
    throw new Error("Fallo de escritura simulado");
  };
  assert.equal((await migrate()).status,503);
  assert.equal(stayedAvailable,true);
  assert.deepEqual((await panel(handler)).products,original.products);
  assert.equal((await client.execute("SELECT status FROM shop_backend")).rows[0].status,"turso");
  delete cloud.beforeCommit;

  const completed=await migrate();
  assert.equal(completed.status,200);
  assert.match(await completed.text(),/Firestore está en uso/);
  await assert.rejects(client.execute("UPDATE products SET price=price+1"),/storage_cutover/);
  assert.deepEqual((await panel(handler)).products,original.products);
  const photo=await request(handler,url,{headers});
  assert.equal(photo.status,200);
  assert.deepEqual(Buffer.from(await photo.arrayBuffer()),photoBytes);

  const phone=createHandler({...config,GREGORIAS_FIRESTORE:JSON.stringify({...target,active:true})},async()=>{
    assert.fail("Firestore activo no requiere Turso");
  },()=>cloud);
  const phoneLogin=await request(phone,"/api/session/login",json({key}));
  const phoneHeaders={Cookie:phoneLogin.headers.get("set-cookie").split(";")[0]};
  const update=await request(phone,"/api/admin/products/"+model.id+"/stock",json({version:model.version,changes:{"bottom:L":3}},{method:"PUT",headers:phoneHeaders}));
  assert.equal(update.status,200);
  const readStock=async()=>(await panel(handler)).products.find(({id})=>id===model.id).variants["bottom:L"];
  assert.equal(await readStock(),3);
  const orderPath="/api/admin/whatsapp-orders/"+pending.id;
  const confirm=()=>request(phone,orderPath,json({action:"confirm"},{method:"PUT",headers:phoneHeaders}));
  assert.equal((await (await confirm()).json()).reference,pending.reference);
  assert.equal((await confirm()).status,200);
  assert.equal(await readStock(),2);
});

test("las medidas por pieza, los tipos de foto y la política se guardan sin cambiar la ficha de muestra",async(t)=>{
  const client = createClient({url:"file::memory:"});
  t.after(()=>client.close());
  const key = randomBytes(32).toString("base64url");
  const config = {TURSO_DATABASE_URL:"configured",TURSO_AUTH_TOKEN:"configured",GREGORIAS_ADMIN_KEY:key};
  const handler = createHandler(config,()=>storageFromClient(client));
  const login = await request(handler,"/api/session/login",json({key}));
  assert.equal(login.status,200);
  const headers = {Cookie:login.headers.get("set-cookie").split(";")[0]};
  const panel = await (await request(handler,"/api/admin",{headers})).json();
  const original = panel.products.find((product)=>product.slug==="mimosa");
  const path = "/api/admin/products/" + original.id;

  const invalid = {...original,sizeMeasurements:{top:{S:"90–80"}}};
  assert.equal((await request(handler,path,json(invalid,{headers,method:"PUT"}))).status,400);

  const product = {...original,
    sizeMeasurements:{top:{S:"81,5 - 85",M:"87",L:"90–96"},bottom:{S:"88–92",M:"93–97",L:"98–103"}},
    images:[...original.images,{url:"/assets/rayas.jpg",alt:"Foto de prueba",view:"back"},
      {url:"/assets/safira.jpg",alt:"Foto de prueba",view:"fit"}],
  };
  const response = await request(handler,path,json(product,{headers,method:"PUT"}));
  assert.equal(response.status,200);
  const saved = await response.json();
  assert.equal(saved.slug,"mimosa");
  assert.equal(saved.demo,true);
  assert.deepEqual(saved.images[0],original.images[0]);
  assert.deepEqual(saved.sizeMeasurements,{
    top:{S:"81,5–85",M:"87",L:"90–96"},bottom:{S:"88–92",M:"93–97",L:"98–103"},
  });

  const shippingPolicy = {
    zones:"Zona de prueba", cost:"Costo de prueba", timing:"Plazo de prueba", changes:"Condiciones de prueba",
  };
  const settings = await request(handler,"/api/admin/settings",json({
    ...panel.settings,shippingPolicy:{...shippingPolicy,zones:" Zona de prueba "},
  },{headers,method:"PUT"}));
  assert.equal(settings.status,200);
  const shop = await (await request(handler,"/api/shop")).json();
  assert.deepEqual(shop.shippingPolicy,shippingPolicy);
  const mimosa = shop.products.find((model)=>model.slug==="mimosa");
  assert.deepEqual(mimosa.sizeMeasurements,saved.sizeMeasurements);
  assert.deepEqual(mimosa.images.slice(1).map((photo)=>photo.view),["back","fit"]);

  const {sizeMeasurements:_,...legacy} = {...saved,images:saved.images.map(({url,alt})=>({url,alt}))};
  const edited = await request(handler,path,json(legacy,{headers,method:"PUT"}));
  assert.equal(edited.status,200);
  const preserved = await edited.json();
  assert.deepEqual(preserved.sizeMeasurements,mimosa.sizeMeasurements);
  assert.deepEqual(preserved.images,mimosa.images);
});

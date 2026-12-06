import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {readFile} from "node:fs/promises";
import {test} from "node:test";
import {createClient} from "@libsql/client";
import {createHandler} from "../api/dispatch.js";
import {storageFromClient} from "../server/turso.js";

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

test("Vercel sirve el catálogo de muestra cuando faltan las credenciales de datos",async()=>{
  const handler = createHandler({});
  const response = await request(handler,"/api/shop");
  assert.equal(response.status,200);
  const catalog = await response.json();
  assert.equal(catalog.products[0].name,"Mimosa");
  assert.equal(catalog.checkoutEnabled,false);
  assert.equal((await request(handler,"/api/admin")).status,503);
  assert.equal((await request(handler,"/api/checkout",json({}))).status,503);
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

  const published = await request(handler,"/api/admin/products",json({
    name:"Prueba Vercel",description:"Foto y stock en la base",price:175000,kind:"set",
    status:"published",images:[{url,alt:"Bikini de prueba"}],variants:{"set:M":1},
  },{headers}));
  assert.equal(published.status,201);
  const item = await published.json();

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

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { localEnvironment } from "./local-runtime.mjs";

await import("./build.mjs");
const {default:worker}=await import("../dist/server/index.js");
const origin="https://gregorias.test";
const admin={"oai-authenticated-user-id":"owner","oai-authenticated-user-email":"admin@gregorias.local"};
async function store(t,overrides) {
  const dir=await mkdtemp(join(tmpdir(),"gregorias-test-"));
  const db=await localEnvironment(dir,overrides);
  t.after(async()=>{db.close();await rm(dir,{recursive:true,force:true});});
  return (path,options={})=>worker.fetch(new Request(origin+path,options),db.env);
}
const request = (data,method="POST",headers={})=>({
  method,headers:{"Content-Type":"application/json",...headers},body:JSON.stringify(data),
});

test("solo el administrador puede cargar, editar y publicar. El catálogo persiste los cambios",async(t)=>{
  const get=await store(t);
  assert.equal((await get("/api/admin")).status,401);
  const file=await readFile(new URL("../site/assets/mimosa.jpg",import.meta.url));
  const uploaded=await get("/api/admin/media",{method:"POST",headers:{...admin,"content-type":"image/jpeg"},body:file});
  assert.equal(uploaded.status,201);
  const photo=await uploaded.json();
  const sample={name:"Prueba de publicación",description:"Conjunto de prueba",color:"Rojo",fabric:"Lycra",care:"Agua fría",
    kind:"set",sizeGuide:"Cadera 90 cm",price:189000,images:[photo],variants:{"set:M":1},status:"draft"};
  const draft=await get("/api/admin/products",request(sample,"POST",admin));
  assert.equal(draft.status,201);
  const product=await draft.json();
  assert.equal((await (await get("/api/shop")).json()).products.some((x)=>x.id===product.id),false);
  assert.equal((await get(photo.url)).status,404);
  assert.equal((await get(photo.url,{headers:admin})).status,200);
  const productPath="/api/admin/products/"+product.id;
  const publish=await get(productPath,request({...sample,status:"published",price:199000,version:product.version},"PUT",admin));
  assert.equal(publish.status,200);
  const made=(await (await get("/api/shop")).json()).products.find((x)=>x.id===product.id);
  assert.equal(made.price,199000);
  assert.equal(made.variants["set:M"],true);
  assert.equal((await get(photo.url)).status,200);
  assert.equal((await get(productPath,request({...sample,version:product.version},"PUT",admin))).status,409);
  const archive=await get(productPath,request({...sample,status:"archived",version:made.version},"PUT",admin));
  assert.equal(archive.status,200);
  assert.equal((await (await get("/api/shop")).json()).products.some((x)=>x.id===product.id),false);
});

test("la última unidad se vende una sola vez. Un pago rechazado libera su reserva",async(t)=>{
  const get=await store(t);
  const data=await (await get("/api/admin",{headers:admin})).json();
  const p=data.products.find((x)=>x.slug==="safira");
  const stock=await get("/api/admin/products/"+p.id,request({...p,variants:{"set:M":1}},"PUT",admin));
  assert.equal(stock.status,200);
  const purchase=()=>({requestId:crypto.randomUUID(),delivery:"pickup",items:[{id:p.id,price:p.price,size:"M",quantity:1}]});
  const reject=await get("/api/checkout",request({...purchase(),outcome:"canceled"}));
  assert.equal(reject.status,201);
  const rejected=(await reject.json()).receipt;
  assert.equal((await (await get("/api/receipts/"+rejected)).json()).payment,"canceled");
  const a=purchase(),b=purchase();
  const result=await Promise.all([get("/api/checkout",request(a)),get("/api/checkout",request(b))]);
  assert.deepEqual(result.map((x)=>x.status).sort(),[201,409]);
  const winner=result[0].status===201 ? a : b;
  const confirmed=await result.find((x)=>x.status===201).json();
  const same=await (await get("/api/checkout",request(winner))).json();
  assert.equal(confirmed.receipt,same.receipt);
  assert.equal((await (await get("/api/receipts/"+confirmed.receipt)).json()).total,p.price);
  const state=await (await get("/api/admin",{headers:admin})).json();
  assert.equal(state.orders.filter((x)=>x.payment==="paid").length,1);
  assert.equal(state.products.find((x)=>x.id===p.id).variants["set:M"],0);
});

test("una compra de talles combinados descuenta el top y la bombacha elegidos",async(t)=>{
  const get=await store(t);
  const data=await (await get("/api/shop")).json();
  const p=data.products.find((x)=>x.slug==="mimosa");
  const order=await get("/api/checkout",request({
    requestId:crypto.randomUUID(),delivery:"shipping",items:[{id:p.id,top:"S",bottom:"L",quantity:2,price:p.price}],
  }));
  assert.equal(order.status,201);
  const result=await (await get("/api/admin",{headers:admin})).json();
  assert.equal(result.products.find((x)=>x.id===p.id).variants["top:S"],0);
  assert.equal(result.products.find((x)=>x.id===p.id).variants["bottom:L"],0);
  assert.equal(result.orders[0].total,2*p.price+24000);
});

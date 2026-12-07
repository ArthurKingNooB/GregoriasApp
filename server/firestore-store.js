import {ShopError,productView} from "../worker/sql-store.js";

const stockChanged = () => new ShopError("Cambió el stock o el precio. Revisá las cantidades.",409);
const staleProduct = () => new ShopError("El stock cambió. Cargá los saldos actuales antes de guardar.",409);
const photoUrls = (details)=>JSON.parse(details).images.map(({url})=>url);
const enabledStock = (inventory)=>Object.fromEntries(Object.entries(inventory)
  .filter(([,value])=>value.enabled).map(([key,value])=>[key,value.available]));

export function firestoreStore(db) {
  const configRef=db.doc("store/settings");
  const migrationRef=db.doc("store/migration");
  const products=db.collection("products");
  const productRef=(id)=>products.doc(id);
  const orders=db.collection("orders");
  const orderRef=(id)=>orders.doc(id);
  const whatsapp=db.collection("whatsapp_orders");
  const whatsappRef=(id)=>whatsapp.doc(id);
  const selector=(collection,field,value)=>collection.where(field,"==",value).limit(1);
  const first=async(query)=>(await query.get()).docs[0]?.data() || null;
  const read=async(ref)=>(await ref.get()).data() || null;
  let ready=false;

  async function readInventory(tx, stock, items=[]) {
    const ids=[...new Set([...stock,...items].map(({id})=>id))];
    const rows=(await tx.getAll(...ids.map(productRef))).map((snapshot)=>[snapshot.id,snapshot.data()]);
    return new Map(rows);
  }

  function checkStock(productsById, stock, items, {price=true,real=false}={}) {
    for (const item of items) {
      const row=productsById.get(item.id);
      if (!row || row.status!=="published" || (real && row.demo) || (price && row.price!==item.price)) throw stockChanged();
    }
    for (const {id,variant,quantity} of stock) {
      const row=productsById.get(id);
      const piece=row?.inventory[variant];
      if (row?.status!=="published" || !piece?.enabled || piece.available<quantity) throw stockChanged();
    }
  }

  function writeStock(tx, productsById, stock, direction) {
    for (const {id,variant,quantity} of stock) {
      const piece=productsById.get(id)?.inventory[variant];
      if (piece) piece.available+=direction*quantity;
    }
    for (const [id,row] of productsById) {
      if (row) tx.update(productRef(id),{inventory:row.inventory,version:row.version+1});
    }
  }

  async function cancelOrder(id, demoUntil) {
    await db.runTransaction(async(tx)=>{
      const ref=orderRef(id);
      const row=(await tx.get(ref)).data();
      if (!row || row.payment!=="pending") return;
      if (demoUntil!==undefined && (row.mode!=="demo" || row.expires_at>demoUntil)) return;
      if (row.stock.length) {
        const inventory=await readInventory(tx,row.stock);
        writeStock(tx,inventory,row.stock,1);
      }
      tx.update(ref,{payment:"canceled",pendingDemo:false});
    });
  }

  return {
    async initialize() {
      if (ready) return;
      const migration=await read(migrationRef);
      if (migration?.status!=="ready" || !await read(configRef)) {
        throw new ShopError("Todavía falta importar el catálogo a Firestore.",503,"migration");
      }
      ready=true;
    },
    async getSettings() {
      return (await read(configRef)).config;
    },
    async setSettings(config) {
      await configRef.update({config});
    },
    async listProducts({admin=false,hideSamples=false,slug=""}={}) {
      let query=admin ? products : products.where("status","==","published");
      if (slug) query=query.where("slug","==",slug);
      const {docs}=await query.get();
      return docs.map((doc)=>doc.data()).filter((row)=>admin || !hideSamples || !row.demo)
        .sort((a,b)=>b.featured-a.featured || b.created_at-a.created_at)
        .map((row)=>productView(row,enabledStock(row.inventory),admin));
    },
    findProduct:id=>read(productRef(id)),
    async putProduct({variants,details,...product},version) {
      const ref=productRef(product.id);
      const row=await db.runTransaction(async(tx)=>{
        const existing=(await tx.get(ref)).data();
        if (existing ? existing.version!==version : version!==undefined) throw staleProduct();
        const fields=JSON.stringify(details);
        const inventory=Object.fromEntries(Object.entries(existing?.inventory || {})
          .map(([key,value])=>[key,{...value,enabled:0}]));
        for (const [key,available] of variants) inventory[key]={available,enabled:1};
        const next={...product,details:fields,media:photoUrls(fields),inventory,
          version:existing ? existing.version+1 : 1,created_at:existing?.created_at ?? Date.now()};
        if (existing) tx.set(ref,next);
        else tx.create(ref,next);
        return next;
      });
      return productView(row,enabledStock(row.inventory),true);
    },
    async putStock(id,version,changes) {
      const ref=productRef(id);
      const row=await db.runTransaction(async(tx)=>{
        const product=(await tx.get(ref)).data();
        if (!product) throw new ShopError("Ese producto no existe.",404);
        if (product.version!==version) throw staleProduct();
        if (!changes.length || changes.some(([key])=>!product.inventory[key]?.enabled)) {
          throw new ShopError("Revisá los talles ofrecidos.");
        }
        for (const [key,count] of changes) product.inventory[key].available=count;
        product.version++;
        tx.update(ref,{inventory:product.inventory,version:product.version});
        return product;
      });
      return productView(row,enabledStock(row.inventory),true);
    },
    async isPublicPhoto(key,real) {
      const {docs}=await products.where("media","array-contains","/media/"+key).get();
      const hideSamples=real || (await read(configRef)).config.showSampleProducts===false;
      return docs.some((doc)=>{
        const row=doc.data();
        return row.status==="published" && (!hideSamples || !row.demo);
      });
    },
    async expireDemos(now) {
      const {docs}=await orders.where("pendingDemo","==",true).get();
      for (const doc of docs) if (doc.data().expires_at<=now) await cancelOrder(doc.id,now);
    },
    findOrder:id=>read(orderRef(id)),
    findReceipt:receipt=>first(selector(orders,"receipt",receipt)),
    async listOrders() {
      return (await orders.orderBy("created_at","desc").limit(100).get()).docs.map((doc)=>doc.data());
    },
    async insertOrder(order, stock, cancel) {
      await db.runTransaction(async(tx)=>{
        const ref=orderRef(order.id);
        if ((await tx.get(ref)).exists) throw new ShopError("Este pedido ya existe.",409);
        const items=JSON.parse(order.items);
        const inventory=await readInventory(tx,stock,items);
        checkStock(inventory,stock,items,{real:order.mode==="live"});
        if (!cancel) writeStock(tx,inventory,stock,-1);
        tx.create(ref,{...order,stock,fulfillment:"new",provider_id:null,
          payment:cancel ? "canceled" : order.payment,pendingDemo:!cancel && order.mode==="demo" && order.payment==="pending"});
      });
    },
    cancelOrder,
    async settlePayment(id,providerId,state,total) {
      const ref=orderRef(id);
      await db.runTransaction(async(tx)=>{
        const order=(await tx.get(ref)).data();
        if (!order || order.mode!=="live" || order.total!==total) return;
        if (state==="approved" && ["pending","canceled"].includes(order.payment) && !order.provider_id) {
          const provider=db.collection("provider_payments").doc(providerId);
          if ((await tx.get(provider)).exists) return;
          tx.create(provider,{id});
          tx.update(ref,{provider_id:providerId,payment:order.payment==="pending" ? "paid" : "review"});
        } else if (["refunded","charged_back"].includes(state) && order.provider_id===providerId && ["paid","review"].includes(order.payment)) {
          tx.update(ref,{payment:"refunded"});
        }
      });
    },
    async setFulfillment(id,fulfillment) {
      return db.runTransaction(async(tx)=>{
        const ref=orderRef(id);
        if ((await tx.get(ref)).data()?.payment!=="paid") return false;
        tx.update(ref,{fulfillment});
        return true;
      });
    },
    findWhatsApp:id=>read(whatsappRef(id)),
    async listWhatsApp(ref) {
      const query=ref ? selector(whatsapp,"reference",ref) : whatsapp.orderBy("created_at","desc").limit(100);
      return (await query.get()).docs.map((doc)=>doc.data());
    },
    async insertWhatsApp(order) {
      await db.runTransaction(async(tx)=>{
        const ref=whatsappRef(order.id);
        const code=db.collection("whatsapp_references").doc(order.reference);
        if ((await tx.get(ref)).exists) throw new ShopError("Este pedido ya existe.",409);
        if ((await tx.get(code)).exists) throw new Error("whatsapp_orders.reference");
        const stock=JSON.parse(order.stock);
        const items=JSON.parse(order.items);
        checkStock(await readInventory(tx,stock,items),stock,items);
        tx.create(code,{id:order.id});
        tx.create(ref,{...order,status:"pending",confirmed_at:null});
      });
    },
    async transitionWhatsApp(id,status,at) {
      await db.runTransaction(async(tx)=>{
        const ref=whatsappRef(id);
        const order=(await tx.get(ref)).data();
        if (!order || order.status!=="pending" || order.expires_at<=at) return;
        if (status==="confirmed") {
          const stock=JSON.parse(order.stock);
          const items=JSON.parse(order.items);
          const inventory=await readInventory(tx,stock,items);
          checkStock(inventory,stock,items,{price:false});
          writeStock(tx,inventory,stock,-1);
        }
        tx.update(ref,{status,confirmed_at:status==="confirmed" ? at : null});
      });
    },
  };
}

export function firestoreMedia(db) {
  const chunkBytes=384*1024;
  return {
    async put(key,bytes,{httpMetadata}) {
      const ref=db.collection("photos").doc(key);
      const batch=db.batch();
      const count=Math.ceil(bytes.byteLength/chunkBytes);
      batch.create(ref,{contentType:httpMetadata.contentType,count});
      for (let i=0;i<count;i++) {
        const data=Buffer.from(bytes.subarray(i*chunkBytes,(i+1)*chunkBytes));
        batch.create(ref.collection("chunks").doc(String(i)),{index:i,data});
      }
      await batch.commit();
    },
    async get(key) {
      const ref=db.collection("photos").doc(key);
      const photo=(await ref.get()).data();
      if (!photo) return null;
      const {docs}=await ref.collection("chunks").orderBy("index").get();
      if (docs.length!==photo.count) throw new Error("Foto incompleta en Firestore");
      return {
        httpMetadata:{contentType:photo.contentType},
        body:new ReadableStream({
          start(controller) {
            for (const chunk of docs) controller.enqueue(new Uint8Array(chunk.data().data));
            controller.close();
          },
        }),
      };
    },
  };
}

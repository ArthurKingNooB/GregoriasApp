export class ShopError extends Error {
  constructor(message, status = 400, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function productView(row, stock, admin) {
  const variants = admin ? stock : Object.fromEntries(Object.entries(stock).map(([key,count])=>[key,count>0]));
  return {
    id:row.id,slug:row.slug,name:row.name,price:row.price,kind:row.kind,status:row.status,
    demo:Boolean(row.demo),featured:Boolean(row.featured),version:row.version,variants,
    ...(!admin && {stock}),...JSON.parse(row.details),
  };
}

export function sqlStore(db) {
  async function listProducts({admin=false,hideSamples=false,slug=""}={}) {
    const bindings=[Number(admin),Number(hideSamples),slug,slug];
    const [products,inventory]=await db.batch([
      db.prepare(
        "SELECT * FROM products WHERE (?=1 OR (status='published' AND (?=0 OR demo=0))) " +
        "AND (?='' OR slug=?) ORDER BY featured DESC,created_at DESC"
      ).bind(...bindings),
      db.prepare(
        "SELECT i.* FROM inventory i JOIN products p ON p.id=i.product_id WHERE i.enabled=1 " +
        "AND (?=1 OR (p.status='published' AND (?=0 OR p.demo=0))) AND (?='' OR p.slug=?)"
      ).bind(...bindings),
    ]);
    const stockByProduct=new Map();
    for (const {product_id,variant,available} of inventory.results) {
      if (!stockByProduct.has(product_id)) stockByProduct.set(product_id,{});
      stockByProduct.get(product_id)[variant]=available;
    }
    return products.results.map((row)=>productView(row,stockByProduct.get(row.id) || {},admin));
  }

  function findProduct(id) {
    return db.prepare("SELECT * FROM products WHERE id=?").bind(id).first();
  }

  async function productBatch(mutations) {
    try { await db.batch(mutations); }
    catch(error) {
      if (String(error).includes("version > 0")) {
        throw new ShopError("El stock cambió mientras editabas. Cargá los datos actuales antes de guardar.",409);
      }
      throw error;
    }
  }

  return {
    async initialize(config,demos,lastSampleId,lastSampleSlug) {
      const {configured,sample}=await db.prepare(
        "SELECT EXISTS(SELECT 1 FROM store_settings WHERE id=1) AS configured, " +
        "EXISTS(SELECT 1 FROM products WHERE id=? OR slug=?) AS sample"
      ).bind(lastSampleId,lastSampleSlug).first();
      if (configured && sample) return;
      const now=Date.now();
      const writes=[];
      if (!configured) writes.push(db.prepare("INSERT OR IGNORE INTO store_settings VALUES (1,?)").bind(JSON.stringify(config)));
      for (const [index,{id,slug,name,kind,price,featured,variants,details}] of demos.entries()) {
        if (configured && id!==lastSampleId) continue;
        writes.push(db.prepare(
          "INSERT OR IGNORE INTO products (id,slug,name,details,kind,price,status,demo,featured,created_at) VALUES (?,?,?,?,?,?,'published',1,?,?)"
        ).bind(id,slug,name,JSON.stringify(details),kind,price,Number(featured),now-index));
        for (const [variant,stock] of Object.entries(variants)) {
          writes.push(db.prepare("INSERT OR IGNORE INTO inventory (product_id,variant,available) " +
            "SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM products WHERE id=?)").bind(id,variant,stock,id));
        }
      }
      await db.batch(writes);
    },
    async getSettings() {
      const row=await db.prepare("SELECT config FROM store_settings WHERE id=1").first();
      return JSON.parse(row.config);
    },
    async setSettings(config) {
      await db.prepare("UPDATE store_settings SET config=? WHERE id=1").bind(JSON.stringify(config)).run();
    },
    listProducts,
    findProduct,
    async putProduct({id,slug,name,details,kind,price,status,demo,featured,variants},version) {
      const text=JSON.stringify(details);
      const writes=version===undefined
        ? [db.prepare(
          "INSERT INTO products (id,slug,name,details,kind,price,status,demo,featured,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)"
        ).bind(id,slug,name,text,kind,price,status,demo,featured,Date.now())]
        : [db.prepare(
          "UPDATE products SET name=?,details=?,kind=?,price=?,status=?,demo=?,featured=?,version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=?"
        ).bind(name,text,kind,price,status,demo,featured,version,id),
        db.prepare("UPDATE inventory SET enabled=0 WHERE product_id=?").bind(id)];
      for (const [variant,stock] of variants) {
        writes.push(db.prepare(
          "INSERT INTO inventory (product_id,variant,available,enabled) VALUES (?,?,?,1) " +
          "ON CONFLICT(product_id,variant) DO UPDATE SET available=excluded.available,enabled=1"
        ).bind(id,variant,stock));
      }
      await productBatch(writes);
      return (await listProducts({admin:true,slug}))[0];
    },
    async putStock(id,version,changes) {
      const old=await findProduct(id);
      if (!old) throw new ShopError("Ese producto no existe.",404);
      if (old.version!==version) throw new ShopError("El stock cambió. Cargá los saldos actuales antes de guardar.",409);
      const {results}=await db.prepare("SELECT variant FROM inventory WHERE product_id=? AND enabled=1").bind(id).all();
      const offered=new Set(results.map(({variant})=>variant));
      if (!changes.length || changes.some(([variant])=>!offered.has(variant))) throw new ShopError("Revisá los talles ofrecidos.");
      await productBatch([
        db.prepare("UPDATE products SET version=CASE WHEN version=? THEN version+1 ELSE 0 END WHERE id=?").bind(version,id),
        ...changes.map(([variant,count])=>db.prepare(
          "UPDATE inventory SET available=? WHERE product_id=? AND variant=? AND enabled=1"
        ).bind(count,id,variant)),
      ]);
      return (await listProducts({admin:true,slug:old.slug}))[0];
    },
    async isPublicPhoto(key,real) {
      return Boolean(await db.prepare(
        "SELECT 1 FROM products p JOIN json_each(p.details,'$.images') AS i " +
        "WHERE p.status='published' AND (p.demo=0 OR (?=0 AND COALESCE(" +
        "(SELECT json_extract(config,'$.showSampleProducts') FROM store_settings WHERE id=1),1)=1)) " +
        "AND json_extract(i.value,'$.url')=? LIMIT 1"
      ).bind(Number(real),"/media/"+key).first());
    },
    async expireDemos(now) {
      await db.prepare("UPDATE orders SET payment='canceled' WHERE mode='demo' AND payment='pending' AND expires_at<=?").bind(now).run();
    },
    findOrder:id=>db.prepare("SELECT * FROM orders WHERE id=?").bind(id).first(),
    findReceipt:receipt=>db.prepare("SELECT * FROM orders WHERE receipt=?").bind(receipt).first(),
    async listOrders() {
      return (await db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT 100").all()).results;
    },
    async insertOrder(order, stock, cancel) {
      const writes=[db.prepare(
        "INSERT INTO orders (id,receipt,created_at,expires_at,mode,payment,total,customer,delivery,items) VALUES (?,?,?,?,?,?,?,?,?,?)"
      ).bind(order.id,order.receipt,order.created_at,order.expires_at,order.mode,order.payment,order.total,order.customer,order.delivery,order.items)];
      for (const {id,variant,quantity} of stock) {
        writes.push(db.prepare("INSERT INTO order_inventory VALUES (?,?,?,?)").bind(order.id,id,variant,quantity));
      }
      if (cancel) writes.push(db.prepare("UPDATE orders SET payment='canceled' WHERE id=?").bind(order.id));
      await db.batch(writes);
    },
    async cancelOrder(id) {
      await db.prepare("UPDATE orders SET payment='canceled' WHERE id=? AND payment='pending'").bind(id).run();
    },
    async settlePayment(id,providerId,state,total) {
      const order=await db.prepare("SELECT total,payment FROM orders WHERE id=? AND mode='live'").bind(id).first();
      if (!order || order.total!==total) return;
      if (state==="approved") {
        await db.prepare(
          "UPDATE orders SET provider_id=?,payment=CASE WHEN payment='pending' THEN 'paid' ELSE 'review' END " +
          "WHERE id=? AND payment IN ('pending','canceled') AND provider_id IS NULL"
        ).bind(providerId,id).run();
      } else if (state==="refunded" || state==="charged_back") {
        await db.prepare("UPDATE orders SET payment='refunded' WHERE id=? AND provider_id=? AND payment IN ('paid','review')")
          .bind(id,providerId).run();
      }
    },
    async setFulfillment(id,value) {
      const result=await db.prepare("UPDATE orders SET fulfillment=? WHERE id=? AND payment='paid'").bind(value,id).run();
      return Boolean(result.meta.changes);
    },
    findWhatsApp:id=>db.prepare("SELECT * FROM whatsapp_orders WHERE id=?").bind(id).first(),
    async listWhatsApp(ref) {
      return (ref
        ? await db.prepare("SELECT * FROM whatsapp_orders WHERE reference=?").bind(ref).all()
        : await db.prepare("SELECT * FROM whatsapp_orders ORDER BY created_at DESC LIMIT 100").all()).results;
    },
    async insertWhatsApp(row) {
      await db.prepare(
        "INSERT INTO whatsapp_orders (id,reference,created_at,expires_at,total,request_items,items,stock) VALUES (?,?,?,?,?,?,?,?)"
      ).bind(row.id,row.reference,row.created_at,row.expires_at,row.total,row.request_items,row.items,row.stock).run();
    },
    async transitionWhatsApp(id,status,at) {
      await db.prepare("UPDATE whatsapp_orders SET status=?,confirmed_at=? WHERE id=? AND status='pending' AND expires_at>?")
        .bind(status,status==="confirmed" ? at : null,id,at).run();
    },
  };
}

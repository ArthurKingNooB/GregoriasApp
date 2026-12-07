export const cartLineLimit = 20;
export const lineQuantityLimit = 10;

export function lineKey(item) {
  return [item.id,item.size || "",item.top || "",item.bottom || ""].join("|");
}

export function stockKey(id, variant) {
  return id + "|" + variant;
}

export function stockFor(product, variant) {
  const value = (product?.stock ?? product?.variants)?.[variant];
  if (value === true) return lineQuantityLimit;
  return Number.isSafeInteger(value) && value > 0 ? value : 0;
}

export function variantLabel(variant) {
  const [piece,size] = variant.split(":");
  return (piece === "top" ? "Top " : piece === "bottom" ? "Bombacha " : "Talle ") + size;
}

export function summarizeCart(items, products) {
  const byId = new Map(products.map((product)=>[product.id,product]));
  const demand = new Map();
  let subtotal = 0;
  const lines = items.map((item)=>{
    const p = byId.get(item.id);
    const variants = p?.kind === "mix" ? ["top:" + item.top,"bottom:" + item.bottom] : ["set:" + item.size];
    const closed = p ? p.kind === "set" : Boolean(item.size);
    const description = closed ? "Talle " + (item.size || "por elegir")
      : "Top " + (item.top || "por elegir") + " · Bombacha " + (item.bottom || "por elegir");
    const keys = variants.map((variant)=>{
      const key = stockKey(item.id,variant);
      const quantity = (demand.get(key)?.quantity || 0) + item.quantity;
      demand.set(key,{id:item.id,variant,quantity,stock:stockFor(p,variant)});
      return key;
    });
    subtotal += (p?.price || 0) * item.quantity;
    return {item,p,description,keys};
  });
  for (const row of lines) {
    row.shortages = row.keys.map((key)=>demand.get(key)).filter((entry)=>entry.quantity > entry.stock);
    row.available = Boolean(row.p && !row.shortages.length);
  }
  return {lines,demand,subtotal};
}

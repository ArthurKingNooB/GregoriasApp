export const sizes = ["XS","S","M","L","XL","XXL"];

export function escape(value) {
  return String(value ?? "").replace(/[&<>"']/g,(char)=>({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;",
  })[char]);
}

export const e = escape;
const uy = new Intl.NumberFormat("es-UY",{style:"currency",currency:"UYU",maximumFractionDigits:2,minimumFractionDigits:0});
export const price = (cents) => uy.format(Number(cents || 0)/100);
export const priceInput = (cents) => String(Number(cents || 0)/100).replace(".",",");

export function parsePrice(value) {
  const simple = String(value).trim();
  const normalized = /^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(simple) ? simple.replaceAll(".","") : simple;
  if (!/^\d{1,8}(?:[.,]\d{1,2})?$/.test(normalized)) throw new Error("Ingresá un precio en pesos, por ejemplo 1890 o 1890,50.");
  return Math.round(Number(normalized.replace(",","."))*100);
}

export async function api(path,options={}) {
  const response = await fetch(path,{credentials:"same-origin",...options,headers:{
    "Accept":"application/json", ...(options.headers || {}),
  }});
  let data;
  try { data = await response.json(); } catch { throw new Error("No se pudo conectar con la tienda."); }
  if (!response.ok) {
    const error = new Error(data.error || "No se pudo completar el cambio.");
    error.status = response.status;
    error.auth = data.auth;
    error.setup = data.setup;
    error.code = data.code;
    throw error;
  }
  return data;
}

export function write(path,data,method="POST") {
  return api(path,{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
}

export function image(photo,name,cls="") {
  return photo?.url
    ? '<img class="' + e(cls) + '" src="' + e(photo.url) + '" alt="' + e(photo.alt || name) + '" loading="lazy" decoding="async">'
    : '<span class="image-placeholder" aria-label="Sin foto"></span>';
}

export function labelPayment(state) {
  return {paid:"Pago confirmado",pending:"Pendiente de pago",canceled:"Pago cancelado",review:"Revisar el pago",refunded:"Pago devuelto"}[state] || state;
}

export function labelDelivery(state) {
  return {new:"Por preparar",prepared:"Preparado",sent:"Enviado",delivered:"Entregado"}[state] || state;
}

import {price} from "./shared.js";

export function whatsappLink(number, message = "") {
  if (!/^[1-9]\d{7,14}$/.test(number || "")) return "";
  return "https://wa.me/" + number + (message ? "?text=" + encodeURIComponent(message) : "");
}

export function whatsappOrder(number, rows, subtotal, reference = "") {
  if (!rows.length || rows.some((row)=>!row.available)) return "";
  const cart = rows.map(({p,item,description})=>
    "• " + item.quantity + " × " + p.name + " (" + description + ") — " + price(p.price*item.quantity));
  const notes = rows.some(({p})=>p.demo) ? ["Vi modelos del catálogo de muestra."] : [];
  return whatsappLink(number,[
    "¡Hola, Gregorias! Quiero hacer un pedido.",
    ...(reference ? ["Referencia " + reference] : []),
    ...notes,
    "",
    ...cart,
    "",
    "Subtotal " + price(subtotal) + " UYU",
    "¿Me confirmás disponibilidad y coordinamos el pago y la entrega?",
  ].join("\n"));
}

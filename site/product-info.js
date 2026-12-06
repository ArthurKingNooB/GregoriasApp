import {e} from "./shared.js";

export const fitSizes = ["S","M","L"];
export const fitPieces = [
  {key:"top",title:"Top",measure:"Busto",
    instructions:"Rodeá la parte más amplia del busto con la cinta horizontal, sin apretar."},
  {key:"bottom",title:"Bombacha",measure:"Cadera",
    instructions:"Rodeá la parte más ancha de la cadera y los glúteos, con la cinta horizontal."},
];
export const shippingTopics = [
  {key:"zones",title:"Zonas de entrega",fallback:"Consultá si hay entrega en tu localidad."},
  {key:"cost",title:"Costo de envío",fallback:"Pedí el costo para tu destino."},
  {key:"timing",title:"Plazos estimados",fallback:"Consultá el plazo para tu pedido."},
  {key:"changes",title:"Cambios de bikinis",fallback:"Consultá las condiciones para cambios de tu bikini."},
];
export const photoViews = {back:"Vista trasera",fit:"Foto de calce"};

export function sizeGuideMarkup(product,generalGuide) {
  if (product?.kind!=="mix") {
    const guide = product?.sizeGuide || generalGuide || "Tomá tus medidas de busto y cadera. Si estás entre dos talles, escribinos por WhatsApp.";
    return '<p class="preserve-lines">' + e(guide) + '</p>';
  }
  const hasMeasurements = fitPieces.some(({key})=>fitSizes.some((size)=>product.sizeMeasurements?.[key]?.[size]));
  const pending = '<p class="small muted">Medidas de este modelo pendientes de confirmación.</p>';
  return '<div class="info-sections">' + (hasMeasurements ? "" : pending) + fitPieces.map(({key,title,measure,instructions})=>{
    const measurements = product.sizeMeasurements?.[key] || {};
    const rows = fitSizes.filter((size)=>measurements[size]).map((size)=>
      '<tr><th scope="row">' + size + '</th><td>' + e(measurements[size]) + '</td></tr>').join("");
    const comparison = rows
      ? '<table class="size-chart" aria-labelledby="guide-' + key + '"><thead><tr><th scope="col">Talle</th><th scope="col">' +
        measure + ' (cm)</th></tr></thead><tbody>' + rows + '</tbody></table>'
      : (hasMeasurements ? '<p class="small muted">Falta confirmar esta medida.</p>' : "");
    return '<section class="info-section"><h3 id="guide-' + key + '">' + title + ' · ' + measure + '</h3><p>' +
      instructions + '</p>' + comparison + '</section>';
  }).join("") + '</div>' +
    (product.sizeGuide ? '<p class="info-extra preserve-lines">' + e(product.sizeGuide) + '</p>' : "") +
    '<p class="info-extra">Si estás entre dos talles, pasanos tus medidas y te ayudamos a elegir.</p>';
}

export function shippingPolicyMarkup(shop) {
  const details = shippingTopics.map(({key,title,fallback})=>
    '<section class="info-section"><h3>' + title + '</h3><p class="preserve-lines">' +
    e(shop.shippingPolicy?.[key] || fallback) + '</p></section>').join("");
  const extra = shop.policy
    ? '<section class="info-section"><h3>Otras condiciones</h3><p class="preserve-lines">' + e(shop.policy) + '</p></section>'
    : "";
  return '<div class="info-sections">' + details + extra + '</div>';
}

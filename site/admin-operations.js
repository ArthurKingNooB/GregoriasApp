import {e,price,sizes} from "/shared.js";

const orderDate = new Intl.DateTimeFormat("es-UY",{
  timeZone:"America/Montevideo",dateStyle:"short",timeStyle:"short",
});
const whatsappStatuses = {pending:"Pendiente de confirmación",confirmed:"Confirmado",expired:"Vencido",canceled:"Cancelado"};
const productStatuses = {published:"Publicado",draft:"Borrador",archived:"Archivado"};

export function whatsappOrdersMarkup(orders) {
  if (!orders.length) return '<p class="admin-note">No hay pedidos de WhatsApp para mostrar.</p>';
  return '<div class="orders">' + orders.map((order)=>
    '<details class="order" data-wa-order="' + e(order.id) + '"><summary><span><strong>' + e(order.reference) +
    '</strong><small>' + e(orderDate.format(order.created_at)) + '</small></span><span class="order-status">' +
    '<span class="tag' + (order.status==="confirmed" ? ' active' : '') + '">' + e(whatsappStatuses[order.status]) +
    '</span>' + (order.items.some(({demo})=>demo) ? '<span class="tag">Incluye modelos de muestra</span>' : '') +
    '</span><strong>' + e(price(order.total)) + '</strong></summary><div class="order-body"><ul class="review-items">' +
    order.items.map((item)=>'<li><span>' + e(item.name) + ' × ' + item.quantity +
      '<small>' + e(item.size) + '</small></span><span>' + e(price(item.price*item.quantity)) + '</span></li>').join("") +
    '</ul>' + (order.status==="pending"
      ? '<div class="operation-actions"><button class="btn" type="button" data-admin="confirm-whatsapp">Confirmar pedido</button>' +
        '<button class="text-button" type="button" data-admin="cancel-whatsapp">Cancelar pedido</button></div>'
      : '') + '<p class="form-error" role="alert"></p></div></details>'
  ).join("") + '</div>';
}

export function inventoryMarkup(products, drafts, onlyEmpty) {
  const models = products.filter(({variants})=>Object.keys(variants).length &&
    (!onlyEmpty || Object.values(variants).some((count)=>count===0)));
  return '<label class="check stock-filter"><input id="stock-empty-filter" type="checkbox"' +
    (onlyEmpty ? ' checked' : '') + '> Solo modelos con talles agotados</label>' +
    (models.length ? '<div class="admin-list">' + models.map((product)=>inventoryCard(product,drafts[product.id])).join("") + '</div>'
      : '<p class="admin-note">No hay modelos con ese filtro.</p>');
}

function inventoryCard(product,draft) {
  const groups=product.kind==="mix" ? [["top","Top"],["bottom","Bombacha"]] : [["set","Conjunto"]];
  const controls=groups.map(([piece,label])=>{
    const fields=sizes.filter((size)=>Object.hasOwn(product.variants,piece+":"+size)).map((size)=>{
      const variant=piece+":"+size;
      const count=draft?.changes?.[variant] ?? product.variants[variant];
      return '<label class="stock-count">' + size + '<input name="' + variant +
        '" type="number" inputmode="numeric" min="0" max="100000" step="1" required value="' + e(count) +
        '" aria-label="Stock ' + label + ' ' + size + '"' + (Number(count)===0 ? ' data-empty' : '') + '></label>';
    });
    return fields.length ? '<fieldset class="inventory-field"><legend>' + label + '</legend><div class="quick-sizes">' +
      fields.join("") + '</div></fieldset>' : "";
  }).join("");
  return '<form class="quick-stock" data-stock-product="' + e(product.id) + '"><div class="quick-stock-title"><h2>' +
    e(product.name) + '</h2><span class="tag">' + e(productStatuses[product.status]) + '</span></div>' +
    controls + '<p class="form-error" role="alert">' +
    (draft && draft.version!==product.version ? "El stock cambió. Revisá los saldos actuales antes de guardar." : "") + '</p>' +
    '<div class="operation-actions"><button class="btn secondary" type="submit"' + (draft ? '' : ' disabled') + '>Guardar stock</button>' +
    '<button class="text-button" type="button" data-admin="reset-stock"' + (draft ? '' : ' hidden') +
    '>Cargar saldos actuales</button></div></form>';
}

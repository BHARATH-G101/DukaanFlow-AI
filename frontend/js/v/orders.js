import { esc, inr, plural, ago, api, mutate, openModal, confirmDialog, I } from '../lib.js';
import { S, findProduct, productThumb, waLink } from '../ui.js';

export const orders = {
  title: 'Orders',
  render() {
    const s = S();
    const ticket = o => `
      <article class="ticket">
        <div style="display:flex;gap:10px;align-items:center">${productThumb(findProduct(o.product_id) || o, 'sm')}<div><b>${esc(o.product_name)}</b><div class="muted" style="font-size:13px">${esc(o.unit || '')} · ${esc(o.supplier_name)}</div></div></div>
        <div class="line"><span>${o.quantity} × ${inr(o.unit_cost)}</span><b class="money" style="color:var(--ink)">${inr(o.total)}</b></div>
        <div class="line"><span>${o.status === 'received' ? `Received ${ago(o.received_at)}${o.received_quantity != null && o.received_quantity !== o.quantity ? ` (${o.received_quantity} arrived)` : ''}` : o.status === 'placed' ? 'Placed ' + ago(o.placed_at) : 'Drafted ' + ago(o.created_at)}</span></div>
        ${o.status === 'draft' ? `<div class="actions"><button class="btn btn-sm btn-primary" data-action="advance-order" data-id="${o.id}">Mark as placed</button><button class="btn btn-sm btn-ghost" data-action="cancel-order" data-id="${o.id}">Cancel</button></div>` : ''}
        ${o.status === 'placed' ? `<div class="actions"><button class="btn btn-sm btn-primary" data-action="receive-order" data-id="${o.id}">Mark as received</button><button class="btn btn-sm btn-quiet" data-action="message-seller" data-id="${o.id}">${I.chat} Message seller</button><button class="btn btn-sm btn-ghost" data-action="cancel-order" data-id="${o.id}">Cancel</button></div>` : ''}
      </article>`;
    const col = (label, hint, list) => `
      <section class="column"><div class="column-head"><h3>${label} <span class="dim">${list.length}</span></h3><span class="dim" style="font-size:12px">${hint}</span></div>
      ${list.length ? list.map(ticket).join('') : '<p class="dim" style="padding:10px 6px;font-size:13px">Nothing here.</p>'}</section>`;
    return `
    <div class="view-head">
      <div><h1>Orders</h1><p class="muted">Drafts hold cash. Placing an order adds it to the seller’s dues; receiving it adds the stock with its expiry date.</p></div>
      <div class="view-actions"><a class="btn btn-primary" href="#/buy">${I.cart} Buy stock</a></div>
    </div>
    <div class="board">
      ${col('Drafts', 'not sent yet', s.orders.filter(o => o.status === 'draft'))}
      ${col('Placed', 'waiting for delivery', s.orders.filter(o => o.status === 'placed'))}
      ${col('Received', 'latest 8', s.orders.filter(o => o.status === 'received').slice(0, 8))}
    </div>`;
  }
};

export const actions = {
  'advance-order': el => mutate(`/orders/${el.dataset.id}/advance`),
  async 'receive-order'(el) {
    const o = S().orders.find(x => x.id === el.dataset.id);
    await openModal({
      title: `Receive ${o.product_name}`, intro: `Ordered ${o.quantity} from ${esc(o.supplier_name)}.`,
      body: `<div class="grid-2"><label class="field"><span>Quantity that arrived</span><input class="input" name="quantity" type="number" min="0" step="1" value="${o.quantity}" required></label>
        <label class="field"><span>Expiry date on the pack</span><input class="input" name="expiry_date" type="date"><small>Helps DukaanFlow warn you before it expires.</small></label></div>`,
      submit: 'Add to stock', onSubmit: v => mutate(`/orders/${o.id}/advance`, { body: v })
    });
  },
  async 'message-seller'(el) {
    const r = await api(`/orders/${el.dataset.id}/message`);
    window.open(waLink(r.phone, r.message), '_blank', 'noopener');
  },
  async 'cancel-order'(el) {
    if (await confirmDialog({ title: 'Cancel this order?', message: 'A placed order is also removed from the seller’s dues.', confirm: 'Cancel order', danger: true })) await mutate(`/orders/${el.dataset.id}/cancel`);
  }
};
export { plural };

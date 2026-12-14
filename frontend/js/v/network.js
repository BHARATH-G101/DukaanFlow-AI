import { state, $, esc, inr, plural, ago, api, mutate, toast, openModal, confirmDialog, refreshView, I } from '../lib.js';
import { S, findProduct, productThumb, empty, waLink, telLink } from '../ui.js';

let results = null;   // { query, results, for_product }
let searching = false;

const STATUS = {
  pending: ['tag-warn', 'Waiting'], accepted: ['tag-good', 'Accepted'], declined: ['tag-bad', 'Declined'],
  completed: ['tag-info', 'Received'], cancelled: ['', 'Cancelled']
};
const statusTag = s => `<span class="tag ${STATUS[s][0]}">${STATUS[s][1]}</span>`;
const contact = (phone, text, demo) => phone
  ? `<a class="btn btn-sm btn-ghost" href="${telLink(phone)}">${I.phone} Call</a><a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="${waLink(phone, text)}">${I.chat} WhatsApp</a>`
  : `<span class="dim" style="font-size:13px">${demo ? 'Demo shop: no phone number' : 'No phone number shared'}</span>`;

function resultsHTML() {
  if (searching) return '<div class="skel" style="height:80px"></div>';
  if (!results) return '';
  if (!results.results.length) return empty(`No nearby shop has spare ${esc(results.query)} right now.`);
  const mine = results.for_product ? findProduct(results.for_product) : null;
  return `<div class="rows">${results.results.map(r => `
    <div class="row net-row">
      <span class="initials">${esc(r.store_name.slice(0, 2).toUpperCase())}</span>
      <div style="min-width:0"><div class="title">${esc(r.store_name)} ${r.is_demo ? '<span class="tag">Demo</span>' : ''}</div>
        <div class="meta">${esc(r.area)}${r.distance_km != null ? ` · ${r.distance_km} km away` : ''}</div>
        <div class="meta"><b>${esc(r.product_name)}</b> ${esc(r.unit)} · can spare about <b>${r.available}</b> · MRP ${inr(r.mrp)}</div>
        <div class="view-actions" style="margin-top:8px">${contact(r.phone, `Namaste, this is ${S().store.name}. Can you spare ${r.product_name}?`, r.is_demo)}</div>
      </div>
      <button class="btn btn-sm btn-primary" data-action="net-request" data-store="${r.store_id}" data-product="${r.product_id}" data-mine="${mine?.id || ''}" data-name="${esc(r.store_name)}" data-item="${esc(r.product_name)}" data-max="${r.available}" data-suggest="${Math.min(r.available, mine?.suggested_qty || 10)}">Request</button>
    </div>`).join('')}</div>`;
}

export const network = {
  title: 'Shop network',
  render(param) {
    const s = S();
    const optIn = s.store.network_opt_in !== false;
    const low = s.products.filter(p => p.status === 'out' || p.status === 'reorder');
    const { incoming, outgoing } = s.network;
    if (param && !results && !searching) setTimeout(() => runSearch({ product_id: param }), 0);
    return `
    <div class="view-head">
      <div><h1>Shop network</h1><p class="muted">Short on an item before your supplier delivers? Ask nearby DukaanFlow shops. They only see the one item you ask for, never your stock list.</p></div>
    </div>
    ${optIn ? '' : `<div class="notice warn" style="margin-bottom:16px">You are not on the shop network. <button class="btn btn-sm btn-primary" data-action="net-optin" style="margin-left:8px">Join the network</button></div>`}
    <div class="layout-2">
      <section class="panel">
        <div class="panel-head"><div><h2>Find an item nearby</h2><p class="muted">Shops show only what they can spare after a week of their own sales.</p></div></div>
        <form id="netSearch" class="chat-input" style="margin-bottom:12px"><input class="input" name="q" placeholder="Item name, e.g. Amul Masti Dahi" autocomplete="off" ${optIn ? '' : 'disabled'}><button class="btn btn-primary" ${optIn ? '' : 'disabled'}>Search</button></form>
        ${low.length ? `<div class="chips scroll-x" style="margin-bottom:14px"><span class="dim" style="font-size:13px;align-self:center">You are low on:</span>${low.map(p => `<button class="chip" data-action="net-find" data-id="${p.id}" ${optIn ? '' : 'disabled'}>${esc(p.name)}</button>`).join('')}</div>` : ''}
        <div id="netResults">${resultsHTML()}</div>
      </section>
      <div class="stack">
        <section class="panel">
          <div class="panel-head"><h2>Requests from other shops</h2><span class="tag">${incoming.filter(r => r.status === 'pending').length} new</span></div>
          <div class="rows">${incoming.length ? incoming.slice(0, 10).map(r => `
            <div class="row" style="grid-template-columns:1fr;gap:6px">
              <div style="display:flex;justify-content:space-between;gap:10px"><b>${esc(r.from_store_name)} wants ${r.quantity} × ${esc(r.product_name)}</b>${statusTag(r.status)}</div>
              <div class="meta">${esc(r.from_store_city || '')} · ${ago(r.created_at)}${r.offer_price ? ` · offers ${inr(r.offer_price)} each` : ''}${r.note ? ` · “${esc(r.note)}”` : ''}</div>
              <div class="view-actions">${r.status === 'pending' ? `<button class="btn btn-sm btn-primary" data-action="net-answer" data-id="${r.id}" data-answer="accept">Accept</button><button class="btn btn-sm btn-ghost" data-action="net-answer" data-id="${r.id}" data-answer="decline">Decline</button>` : ''}${r.status !== 'declined' && r.status !== 'cancelled' ? contact(r.from_store_phone, `Namaste, this is ${S().store.name} about your request for ${r.product_name}.`) : ''}</div>
            </div>`).join('') : empty('When a nearby shop asks you for an item, it shows up here.')}</div>
        </section>
        <section class="panel">
          <div class="panel-head"><h2>Your requests</h2></div>
          <div class="rows">${outgoing.length ? outgoing.slice(0, 10).map(r => `
            <div class="row" style="grid-template-columns:1fr;gap:6px">
              <div style="display:flex;justify-content:space-between;gap:10px"><b>${r.quantity} × ${esc(r.product_name)} from ${esc(r.to_store_name)}</b>${statusTag(r.status)}</div>
              <div class="meta">${ago(r.created_at)}${r.reply ? ` · ${esc(r.reply)}` : ''}</div>
              <div class="view-actions">
                ${r.status === 'accepted' ? `<button class="btn btn-sm btn-primary" data-action="net-received" data-id="${r.id}" data-qty="${r.quantity}">Mark as received</button>` : ''}
                ${['pending', 'accepted'].includes(r.status) ? `${contact(r.to_store_phone, `Namaste, this is ${S().store.name} about ${r.quantity} × ${r.product_name}.`, r.to_is_demo)}<button class="btn btn-sm btn-ghost" data-action="net-cancel" data-id="${r.id}">Cancel</button>` : ''}
              </div>
            </div>`).join('') : empty('Items you ask nearby shops for show up here.')}</div>
        </section>
      </div>
    </div>`;
  },
  mount(el) {
    $('#netSearch', el).addEventListener('submit', e => {
      e.preventDefault();
      const q = e.target.q.value.trim();
      if (q) runSearch({ q });
    });
  }
};

async function runSearch(params) {
  searching = true;
  const box = $('#netResults');
  if (box) box.innerHTML = resultsHTML();
  try {
    const qs = new URLSearchParams(params).toString();
    const r = await api(`/network/search?${qs}`);
    results = { ...r, for_product: params.product_id || null };
  } catch (e) {
    results = null;
    toast(e.message, { error: true });
  } finally {
    searching = false;
    const b = $('#netResults');
    if (b) b.innerHTML = resultsHTML();
  }
}

export const actions = {
  'net-find'(el) { runSearch({ product_id: el.dataset.id }); },
  async 'net-optin'() { await mutate('/store', { method: 'PATCH', body: { network_opt_in: true }, quiet: true }); toast('You joined the shop network.'); },
  async 'net-request'(el) {
    const d = el.dataset;
    await openModal({
      title: `Ask ${d.name}`, intro: `For ${esc(d.item)}. They can spare about ${d.max}.`,
      body: `<div class="grid-2"><label class="field"><span>Quantity</span><input class="input" name="quantity" type="number" min="1" max="${d.max}" value="${d.suggest}" required></label>
        <label class="field"><span>Price you offer per unit (₹, optional)</span><input class="input" name="offer_price" type="number" min="0" step="0.5"></label></div>
        <label class="field"><span>Note</span><input class="input" name="note" maxlength="240" placeholder="I can pick it up in an hour."></label>
        ${d.mine ? '' : '<p class="dim" style="font-size:13px">This item is not in your stock list, so receiving it will not add stock automatically.</p>'}`,
      submit: 'Send request',
      onSubmit: async v => {
        await mutate('/network/requests', { body: { to_store_id: d.store, to_product_id: d.product, product_id: d.mine || undefined, quantity: v.quantity, offer_price: v.offer_price || undefined, note: v.note } });
        results = null;
        refreshView();
      }
    });
  },
  async 'net-answer'(el) {
    const accept = el.dataset.answer === 'accept';
    if (!accept && !(await confirmDialog({ title: 'Decline this request?', message: 'The other shop sees that you declined.', confirm: 'Decline' }))) return;
    await mutate(`/network/requests/${el.dataset.id}/respond`, { body: { action: el.dataset.answer } });
  },
  async 'net-received'(el) {
    await openModal({
      title: 'Mark as received', intro: 'Adds the units to your stock and takes them out of the other shop’s stock.',
      body: `<div class="grid-2"><label class="field"><span>Quantity received</span><input class="input" name="quantity" type="number" min="1" value="${el.dataset.qty}" required></label>
        <label class="field"><span>Expiry date on the pack</span><input class="input" name="expiry_date" type="date"></label></div>`,
      submit: 'Add to stock', onSubmit: v => mutate(`/network/requests/${el.dataset.id}/complete`, { body: v })
    });
  },
  async 'net-cancel'(el) {
    if (await confirmDialog({ title: 'Cancel this request?', message: 'The other shop sees that you cancelled.', confirm: 'Cancel request', danger: true })) await mutate(`/network/requests/${el.dataset.id}/cancel`);
  }
};
export { state, productThumb };

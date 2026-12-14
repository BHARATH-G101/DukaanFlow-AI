import { state, $, $$, esc, inr, plural, api, toast, openModal, confirmDialog, refreshView, saveCart, I } from '../lib.js';
import { S, M, findProduct, productThumb, productCard, categoryChips, empty, waLink } from '../ui.js';

const bestOffer = pid => (S().offers[pid] || [])[0];
const offerFor = (pid, sid) => (S().offers[pid] || []).find(o => o.supplier_id === sid) || bestOffer(pid);
const cartLine = pid => state.cart.find(l => l.product_id === pid);
export const cartTotal = () => state.cart.reduce((t, l) => t + l.quantity * (offerFor(l.product_id, l.supplier_id)?.unit_price ?? findProduct(l.product_id)?.unit_cost ?? 0), 0);
export const cartCount = () => state.cart.length;

function setQty(pid, qty, supplierId) {
  const line = cartLine(pid);
  if (qty <= 0) state.cart = state.cart.filter(l => l.product_id !== pid);
  else if (line) { line.quantity = qty; if (supplierId) line.supplier_id = supplierId; }
  else state.cart.push({ product_id: pid, supplier_id: supplierId || bestOffer(pid)?.supplier_id || findProduct(pid)?.supplier_id, quantity: qty });
  saveCart();
}

function budgetBar() {
  const total = cartTotal();
  const safe = M().safe_to_spend;
  const pct = safe ? Math.min(100, (total / safe) * 100) : 100;
  const over = total > safe;
  return `<div class="budget ${over ? 'over' : ''}">
    <div class="budget-line"><span>Cart ${inr(total)}</span><span>${over ? `${inr(total - safe)} over today’s safe limit` : `${inr(safe - total)} left of ${inr(safe)} safe to spend`}</span></div>
    <div class="bar ${over ? 'bad' : ''}"><i style="width:${Math.max(2, pct)}%"></i></div></div>`;
}

function cartHTML() {
  if (!state.cart.length) return empty('Your cart is empty. Add the order plan, or tap ADD on any product.');
  const groups = new Map();
  for (const l of state.cart) {
    const o = offerFor(l.product_id, l.supplier_id);
    const sid = o?.supplier_id || 'none';
    if (!groups.has(sid)) groups.set(sid, { name: o?.supplier_name || 'No seller', lines: [] });
    groups.get(sid).lines.push({ ...l, offer: o, product: findProduct(l.product_id) });
  }
  return [...groups.entries()].map(([sid, g]) => `
    <div class="cart-group">
      <div class="cart-seller"><b>${esc(g.name)}</b><span class="dim">${inr(g.lines.reduce((t, l) => t + l.quantity * (l.offer?.unit_price || 0), 0))}</span></div>
      ${g.lines.map(l => `
        <div class="cart-line">
          ${productThumb(l.product, 'sm')}
          <div class="cart-info"><b>${esc(l.product.name)}</b><span class="dim">${esc(l.product.unit || '')} · ${inr(l.offer?.unit_price || 0)} each</span>
            ${(S().offers[l.product_id] || []).length > 1 ? `<select class="select select-sm" data-seller="${l.product_id}" aria-label="Seller for ${esc(l.product.name)}">${S().offers[l.product_id].map(o => `<option value="${o.supplier_id}" ${o.supplier_id === l.offer?.supplier_id ? 'selected' : ''}>${esc(o.supplier_name)} · ${inr(o.unit_price)}</option>`).join('')}</select>` : ''}
          </div>
          <div class="stepper"><button data-action="cart-dec" data-id="${l.product_id}" aria-label="One less">−</button><input class="qty" data-qty="${l.product_id}" value="${l.quantity}" inputmode="numeric" aria-label="Quantity"><button data-action="cart-inc" data-id="${l.product_id}" aria-label="One more">+</button></div>
        </div>`).join('')}
    </div>`).join('') + `
    <div class="cart-total"><span>${plural(state.cart.length, 'item')} from ${plural(groups.size, 'seller')}</span><b>${inr(cartTotal())}</b></div>
    ${budgetBar()}
    <div class="view-actions" style="margin-top:12px"><button class="btn btn-primary" data-action="checkout">${I.send} Place orders with sellers</button><button class="btn btn-ghost" data-action="cart-clear">Empty cart</button></div>`;
}

function catalogHTML() {
  const { buyQ: q, buyCat: cat } = state.filters;
  const list = S().products
    .filter(p => cat === 'All' || p.category === cat)
    .filter(p => !q || `${p.name} ${p.brand || ''} ${p.category}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => Number(b.suggested_qty > 0) - Number(a.suggested_qty > 0) || a.name.localeCompare(b.name));
  if (!list.length) return empty('No products match.');
  return `<div class="pgrid">${list.map(p => {
    const o = offerFor(p.id, cartLine(p.id)?.supplier_id);
    const line = cartLine(p.id);
    return productCard(p, {
      price: o?.unit_price ?? p.unit_cost, mrp: p.mrp,
      qty: line?.quantity, add: 'cart-add', inc: 'cart-inc', dec: 'cart-dec', disabled: !o,
      badge: p.status === 'out' ? 'Out of stock' : p.status === 'reorder' ? 'Reorder now' : p.status === 'watch' ? 'Running low' : '',
      note: o ? `${esc(o.supplier_name)} · ${o.delivery_days ? plural(o.delivery_days, 'day') : 'same day'}` : 'No seller set'
    });
  }).join('')}</div>`;
}

export const buy = {
  title: 'Buy stock',
  render() {
    const plan = S().plan;
    const m = M();
    return `
    <div class="view-head">
      <div><h1>Buy stock</h1><p class="muted">Order from your sellers, within what is safe to spend.</p></div>
      <div class="view-actions"><a class="btn btn-ghost" href="#/orders">${I.orders} Orders</a></div>
    </div>
    <section class="hero plan-hero">
      <div class="hero-top">
        <div><div class="hero-label">Safe to order today</div><div class="hero-figure">${inr(plan.total)}</div></div>
        <p class="hero-sub">Out of ${inr(m.safe_to_spend)} safe to spend, after supplier dues, bills and your buffer. ${plan.deferred.length ? `<b>${plural(plan.deferred.length, 'restock')} wait</b> until more cash comes in.` : `<b>${inr(plan.remaining)}</b> stays free after the whole plan.`}</p>
      </div>
      <div class="plan-list">${plan.items.length ? plan.items.map(i => `
        <div class="plan-item">${productThumb(findProduct(i.product_id) || i, 'sm')}<div><b>${i.qty} × ${esc(i.name)}</b><span>${esc(i.reason)}${i.partial ? ` · partial (needs ${i.full_qty})` : ''}</span></div><b class="money">${inr(i.cost)}</b></div>`).join('') : '<p>Nothing needs restocking right now. Hold your cash.</p>'}
        ${plan.deferred.map(i => `<div class="plan-item deferred">${productThumb(findProduct(i.product_id) || i, 'sm')}<div><b>${i.qty} × ${esc(i.name)}</b><span>Wait: not enough safe cash today</span></div><b class="money">${inr(i.cost)}</b></div>`).join('')}
      </div>
      ${plan.items.length ? `<div class="view-actions" style="margin-top:16px"><button class="btn btn-primary" data-action="plan-to-cart">${I.cart} Add plan to cart (${inr(plan.total)})</button><a class="btn btn-ghost" href="#/copilot?q=${encodeURIComponent('Explain today’s safe order plan and what I should buy first')}">Ask why</a></div>` : ''}
    </section>
    <div class="buy-layout">
      <section>
        <div class="toolbar"><input class="input" type="search" id="buySearch" placeholder="Search products" value="${esc(state.filters.buyQ)}" aria-label="Search products"></div>
        ${categoryChips(S().products, state.filters.buyCat, 'buy-cat')}
        <div id="catalog" style="margin-top:14px">${catalogHTML()}</div>
      </section>
      <aside class="panel cart-panel" id="cart" aria-label="Cart">
        <div class="panel-head"><h2>${I.cart} Cart</h2><span class="tag">${plural(state.cart.length, 'item')}</span></div>
        <div id="cartBody">${cartHTML()}</div>
      </aside>
    </div>
    <button class="cart-fab ${state.cart.length ? '' : 'hidden'}" id="cartFab" data-action="scroll-cart">${I.cart} ${plural(state.cart.length, 'item')} · ${inr(cartTotal())}</button>`;
  },
  mount(el) {
    $('#buySearch', el).addEventListener('input', e => { state.filters.buyQ = e.target.value; $('#catalog', el).innerHTML = catalogHTML(); });
    el.addEventListener('change', e => {
      const sel = e.target.closest('[data-seller]');
      if (sel) { const l = cartLine(sel.dataset.seller); l.supplier_id = sel.value; saveCart(); refreshCart(); }
      const q = e.target.closest('[data-qty]');
      if (q) { setQty(q.dataset.qty, Math.max(0, Math.round(Number(q.value) || 0))); refreshCart(); }
    });
  }
};

function refreshCart() {
  const body = $('#cartBody');
  if (!body) return refreshView();
  body.innerHTML = cartHTML();
  $('#catalog').innerHTML = catalogHTML();
  const fab = $('#cartFab');
  if (fab) { fab.classList.toggle('hidden', !state.cart.length); fab.innerHTML = `${I.cart} ${plural(state.cart.length, 'item')} · ${inr(cartTotal())}`; }
  $$('[data-cart-count]').forEach(b => { b.textContent = state.cart.length || ''; b.hidden = !state.cart.length; });
}

async function showPOs(pos) {
  await openModal({
    title: 'Orders placed', intro: 'Send each seller their order. Nothing is sent until you tap a button.', submit: null, cancel: 'Done',
    body: `<div class="rows">${pos.map(po => `
      <div class="row" style="grid-template-columns:1fr;gap:8px">
        <div style="display:flex;justify-content:space-between;gap:10px"><b>${esc(po.supplier_name)}</b><b class="money">${inr(po.total)}</b></div>
        <pre class="po-text">${esc(po.message)}</pre>
        <div class="view-actions"><a class="btn btn-sm btn-primary" target="_blank" rel="noopener" href="${waLink(po.phone, po.message)}">${I.chat} Send on WhatsApp${po.phone ? '' : ' (choose contact)'}</a>
        <button type="button" class="btn btn-sm btn-quiet" data-copy="${esc(po.message)}">${I.copy} Copy</button></div>
      </div>`).join('')}</div>`,
    onMount: dlg => $$('[data-copy]', dlg).forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); toast('Order copied.'); } catch { toast('Copy is blocked here.', { error: true }); }
    }))
  });
}

export const actions = {
  'scroll-cart'() { $('#cart')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  'buy-cat'(el) { state.filters.buyCat = el.dataset.value; refreshView(); },
  'cart-add'(el) {
    const pid = el.dataset.id;
    const p = findProduct(pid);
    const qty = Number(el.dataset.qty) || p.suggested_qty || Math.max(1, Math.ceil(p.daily_sales * 3)) || 1;
    setQty(pid, (cartLine(pid)?.quantity || 0) + qty, el.dataset.supplier);
    toast(`${qty} × ${p.name} in cart.`);
    if ($('#cartBody')) refreshCart(); else refreshView();
  },
  'cart-inc'(el) { const l = cartLine(el.dataset.id); setQty(el.dataset.id, (l?.quantity || 0) + 1); refreshCart(); },
  'cart-dec'(el) { const l = cartLine(el.dataset.id); setQty(el.dataset.id, (l?.quantity || 0) - 1); refreshCart(); },
  async 'cart-clear'() { if (await confirmDialog({ title: 'Empty the cart?', message: 'Removes every item from the cart.', confirm: 'Empty cart' })) { state.cart = []; saveCart(); refreshView(); } },
  'plan-to-cart'() {
    for (const i of S().plan.items) setQty(i.product_id, Math.max(cartLine(i.product_id)?.quantity || 0, i.qty), i.supplier_id);
    toast(`${plural(S().plan.items.length, 'item')} from the plan are in your cart.`);
    if (location.hash.startsWith('#/buy')) refreshView(); else location.hash = '#/buy';
  },
  async checkout(el) {
    const items = state.cart.map(l => ({ product_id: l.product_id, supplier_id: offerFor(l.product_id, l.supplier_id)?.supplier_id, quantity: l.quantity }));
    const send = async override => {
      const r = await api('/purchase', { method: 'POST', body: { items, override } });
      state.cart = []; saveCart(); state.brief = null;
      toast(r.message);
      refreshView();
      await showPOs(r.pos);
    };
    el.disabled = true;
    try { await send(false); }
    catch (e) {
      if (e.code !== 'OVER_BUDGET') throw e;
      if (await confirmDialog({ title: 'Over today’s safe limit', message: `${esc(e.message)} Place the orders anyway? Your supplier dues go up by the full amount.`, confirm: 'Place anyway', danger: true })) await send(true);
    } finally { el.disabled = false; }
  }
};

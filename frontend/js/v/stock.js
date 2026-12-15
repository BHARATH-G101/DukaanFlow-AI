import { state, $, esc, inr, plural, fmtDate, api, mutate, toast, openModal, confirmDialog, refreshView, I } from '../lib.js';
import { S, M, findProduct, productThumb, productCard, statusTag, expiryTag, coverBar, trend, sparkBars, empty, supplierOptions, STATUS, telLink, waLink } from '../ui.js';
import { ART, artName, productArt } from '../art.js';

// ---------- STOCK LIST ----------
function stockList() {
  const { stock: f, q } = state.filters;
  const order = { out: 0, reorder: 1, watch: 2, slow: 3, healthy: 4 };
  return S().products
    .filter(p => f === 'all' || p.status === f || (f === 'reorder' && p.status === 'out') || (f === 'expiring' && (p.expiring_qty > 0 || p.expired_qty > 0)))
    .filter(p => !q || `${p.name} ${p.brand || ''} ${p.category} ${p.supplier_name} ${p.barcode || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => order[a.status] - order[b.status] || (a.cover_days ?? 999) - (b.cover_days ?? 999));
}
function stockBody() {
  const list = stockList();
  if (!list.length) return empty(S().products.length ? 'No products match.' : 'Add your first product to start tracking stock.', S().products.length ? '' : '<button class="btn btn-primary btn-sm" data-action="add-product">Add product</button>');
  if (state.filters.stockView === 'grid') {
    return `<div class="pgrid">${list.map(p => productCard(p, {
      add: 'order', addLabel: p.suggested_qty ? `ORDER ${p.suggested_qty}` : 'ORDER',
      badge: p.status === 'out' || p.status === 'reorder' ? STATUS[p.status][1] : p.expired_qty ? 'Expired' : (p.expiring_qty ? 'Expiring' : ''),
      note: `${p.stock} in stock · ${p.cover_days ?? '—'} days`
    })).join('')}</div>`;
  }
  return `<div class="table-wrap"><table class="table">
    <thead><tr><th>Product</th><th>In stock</th><th>Lasts</th><th class="hide-sm">Expiry</th><th class="hide-sm">Status</th><th></th></tr></thead>
    <tbody>${list.map(p => `
    <tr class="clickable" data-action="open-product" data-id="${p.id}">
      <td><div style="display:flex;gap:12px;align-items:center">${productThumb(p, 'sm')}<div><b>${esc(p.name)}</b><div class="dim" style="font-size:13px">${esc(p.unit || '')} · ${esc(p.category)}</div></div></div></td>
      <td class="num"><b>${p.stock}</b><div class="dim" style="font-size:12px">${p.daily_sales}/day ${trend(p.trend_pct)}</div></td>
      <td>${coverBar(p)}</td>
      <td class="hide-sm">${expiryTag(p) || (p.next_expiry ? `<span class="dim">${fmtDate(p.next_expiry)}</span>` : '<span class="dim">—</span>')}</td>
      <td class="hide-sm">${statusTag(p.status)}<div class="dim" style="font-size:12px;margin-top:4px">Reorder at ${p.reorder_point}</div></td>
      <td class="right">${p.suggested_qty ? `<button class="btn btn-sm btn-primary" data-action="order" data-id="${p.id}">Order ${p.suggested_qty}</button>` : ''}</td>
    </tr>`).join('')}</tbody></table></div>`;
}
export const stock = {
  title: 'Stock',
  render() {
    const s = S(), m = M();
    const n = f => s.products.filter(p => p.status === f || (f === 'reorder' && p.status === 'out')).length;
    const chips = [['all', 'All', s.products.length], ['reorder', 'Reorder now', n('reorder')], ['watch', 'Running low', n('watch')], ['expiring', 'Expiring', m.expiring_count], ['slow', 'Slow moving', n('slow')], ['healthy', 'Healthy', n('healthy')]];
    return `
    <div class="view-head">
      <div><h1>Stock</h1><p class="muted">${plural(s.products.length, 'product')} · ${m.reorder_count} at reorder point · ${m.expiring_count} expiring soon (${inr(m.value_at_risk)} at risk)</p></div>
      <div class="view-actions"><a class="btn btn-ghost" href="#/buy">${I.cart} Buy stock</a><button class="btn btn-primary" data-action="add-product">${I.plus} Add product</button></div>
    </div>
    <div class="toolbar">
      <input class="input" type="search" id="stockSearch" placeholder="Search name, brand, barcode" value="${esc(state.filters.q)}" aria-label="Search products">
      <div class="segmented" role="group" aria-label="Layout"><button data-action="stock-view" data-value="grid" aria-pressed="${state.filters.stockView === 'grid'}">Cards</button><button data-action="stock-view" data-value="list" aria-pressed="${state.filters.stockView === 'list'}">List</button></div>
    </div>
    <div class="chips scroll-x" style="margin-bottom:16px">${chips.map(([v, l, c]) => `<button class="chip" data-action="filter" data-group="stock" data-value="${v}" aria-pressed="${state.filters.stock === v}">${l}<span class="n">${c}</span></button>`).join('')}</div>
    <section id="stockBody">${stockBody()}</section>`;
  },
  mount(el) {
    $('#stockSearch', el).addEventListener('input', e => { state.filters.q = e.target.value; $('#stockBody', el).innerHTML = stockBody(); });
  }
};

// ---------- PRODUCT DETAIL ----------
export const product = {
  title: 'Product',
  render(id) {
    const p = findProduct(id);
    if (!p) return `<div class="view-head"><div><a href="#/stock" class="back">${I.back} Stock</a><h1>Product not found</h1></div></div>${empty('It may have been removed.')}`;
    this.title = p.name;
    const offers = S().offers[p.id] || [];
    const margin = p.selling_price - p.unit_cost;
    const mrpOff = p.mrp && p.mrp > p.selling_price ? Math.round(((p.mrp - p.selling_price) / p.mrp) * 100) : 0;
    const stat = (label, value, sub = '') => `<div class="stat"><b>${value}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const openReq = S().network.outgoing.filter(r => r.from_product_id === p.id && ['pending', 'accepted'].includes(r.status));
    return `
    <a href="#/stock" class="back">${I.back} Stock</a>
    <section class="pdp">
      <div class="pdp-img">${productThumb(p, 'xl')}</div>
      <div class="pdp-info">
        ${p.brand ? `<div class="pdp-brand">${esc(p.brand)}</div>` : ''}
        <h1>${esc(p.name)}</h1>
        <div class="muted">${esc(p.unit || '')}${p.barcode ? ` · Barcode ${esc(p.barcode)}` : ''}</div>
        <div class="pdp-price"><b>${inr(p.selling_price)}</b>${p.mrp && p.mrp > p.selling_price ? `<s>MRP ${inr(p.mrp)}</s><span class="tag tag-good">${mrpOff}% off MRP</span>` : `<span class="dim">MRP ${inr(p.mrp || p.selling_price)}</span>`}</div>
        <div class="muted">You buy at ${inr(p.unit_cost)} from ${esc(p.supplier_name)} · ${inr(margin)} margin per unit (${p.margin_pct}%)</div>
        <div class="tags">${statusTag(p.status)} ${expiryTag(p)} ${p.on_order ? `<span class="tag tag-info">${p.on_order} on order</span>` : ''}</div>
        ${p.description ? `<p class="pdp-desc">${esc(p.description)}</p>` : ''}
        <div class="view-actions">
          <button class="btn btn-primary" data-action="cart-add" data-id="${p.id}" data-qty="${p.suggested_qty || 10}">${I.cart} Add ${p.suggested_qty || 10} to cart</button>
          <button class="btn btn-ghost" data-action="order" data-id="${p.id}">Draft order</button>
          <a class="btn btn-ghost" href="#/network?product=${p.id}">${I.network} Ask nearby shops</a>
          <button class="btn btn-quiet" data-action="add-batch" data-id="${p.id}">${I.plus} Add stock</button>
          <button class="btn btn-quiet" data-action="edit-product" data-id="${p.id}">${I.edit} Edit</button>
        </div>
      </div>
    </section>
    <div class="stats">
      ${stat('In stock', p.stock, `Reorder at ${p.reorder_point}`)}
      ${stat('Sells per day', p.daily_sales, p.velocity_source === 'sales' ? 'from your bills' : 'your estimate')}
      ${stat('Lasts', p.cover_days != null ? `${p.cover_days} days` : '—', p.stockout_date ? `Runs out ${fmtDate(p.stockout_date)}` : '')}
      ${stat('Sold this week', p.sold_7d, p.trend_pct != null ? `${p.trend_pct >= 0 ? '+' : ''}${p.trend_pct}% vs last week` : '')}
      ${stat('Sales, 30 days', inr(p.revenue_30d), `${p.sold_30d} units`)}
    </div>
    <div class="layout-2">
      <section class="panel"><div class="panel-head"><div><h2>Sales, last 14 days</h2><p class="muted">Units sold each day</p></div></div>${sparkBars(p.series_14 || [])}</section>
      <section class="panel">
        <div class="panel-head"><div><h2>Batches & expiry</h2><p class="muted">Oldest expiry is sold first</p></div></div>
        <div class="rows">${p.batches.length ? p.batches.map(b => `
          <div class="row" style="grid-template-columns:1fr auto auto">
            <div><b>${b.quantity} units</b><div class="meta">${b.expiry_date ? `Expires ${fmtDate(b.expiry_date, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'No expiry date'}</div></div>
            ${b.days_left == null ? '<span class="tag">No date</span>' : b.days_left < 0 ? '<span class="tag tag-bad">Expired</span>' : b.days_left <= 7 ? `<span class="tag ${b.days_left <= 2 ? 'tag-bad' : 'tag-warn'}">${b.days_left} days</span>` : `<span class="tag tag-good">${b.days_left} days</span>`}
            <button class="btn btn-sm btn-ghost" data-action="writeoff" data-id="${p.id}" data-batch="${b.id}">Write off</button>
          </div>`).join('') : empty('No batches recorded. Add stock with an expiry date to track it.')}</div>
        ${p.at_risk_qty ? `<p class="notice warn" style="margin-top:12px">About ${p.at_risk_qty} units may not sell before they expire (${inr(p.at_risk_qty * p.unit_cost)}). Offer a discount, or offer them to a nearby shop.</p>` : ''}
      </section>
    </div>
    <section class="panel mt">
      <div class="panel-head"><div><h2>Sellers & prices</h2><p class="muted">Cheapest first. Add to cart from any seller.</p></div><button class="btn btn-sm btn-ghost" data-action="add-price" data-id="${p.id}">Add a price quote</button></div>
      <div class="rows">${offers.length ? offers.map((o, i) => `
        <div class="row">
          <span class="initials">${esc(o.supplier_name.slice(0, 2).toUpperCase())}</span>
          <div><b>${esc(o.supplier_name)}</b> ${o.current ? '<span class="tag">Current</span>' : ''} ${i === 0 && offers.length > 1 ? '<span class="tag tag-good">Cheapest</span>' : ''}<div class="meta">${inr(o.unit_price)} per unit · delivers in ${o.delivery_days ? plural(o.delivery_days, 'day') : 'same day'}</div></div>
          <div class="view-actions">${!o.current && o.unit_price < p.unit_cost ? `<button class="btn btn-sm btn-quiet" data-action="switch-to" data-id="${p.id}" data-supplier="${o.supplier_id}">Make default</button>` : ''}<button class="btn btn-sm btn-primary" data-action="cart-add" data-id="${p.id}" data-supplier="${o.supplier_id}" data-qty="${p.suggested_qty || 10}">${I.cart} Add</button></div>
        </div>`).join('') : empty('No seller set. Edit the product to pick its supplier.')}</div>
    </section>
    ${openReq.length ? `<section class="panel mt"><div class="panel-head"><h2>Asked nearby shops</h2><a class="btn btn-sm btn-ghost" href="#/network">Shop network</a></div><div class="rows">${openReq.map(r => `<div class="row" style="grid-template-columns:1fr auto"><div><b>${r.quantity} from ${esc(r.to_store_name)}</b><div class="meta">${r.status === 'accepted' ? 'Accepted. Collect and mark as received.' : 'Waiting for their answer.'}</div></div>${r.to_store_phone ? `<a class="btn btn-sm btn-ghost" href="${telLink(r.to_store_phone)}">${I.phone} Call</a>` : ''}</div>`).join('')}</div></section>` : ''}`;
  }
};

// ---------- forms & actions ----------
function pictureField(p) {
  const own = p.image_url && !ART.has(p.image_url) ? p.image_url : '';
  const tile = (value, picture, label, checked) => `<label class="art-tile" title="${esc(label)}"><input type="radio" name="image_url" value="${esc(value)}" ${checked ? 'checked' : ''}><span class="thumb">${picture}</span><small>${esc(label)}</small></label>`;
  return `<fieldset class="art-pick"><legend>Product picture</legend>
    <div class="art-grid">${tile('', `<span id="autoArt" class="art-auto">${productArt({ name: p.name, brand: p.brand, category: p.category })}</span>`, 'Match name', !p.image_url)}
      ${own ? tile(own, `<img src="${esc(own)}" alt="">`, 'Current', true) : ''}
      ${[...ART.keys()].map(id => tile(id, productArt({ image_url: id }), artName(id), p.image_url === id)).join('')}</div></fieldset>`;
}
// "Match name" shows what the name being typed would get.
function mountPicture(dlg) {
  const f = $('form', dlg);
  const update = () => { $('#autoArt', dlg).innerHTML = productArt({ name: f.elements.name.value, brand: f.brand.value, category: f.category.value }); };
  ['name', 'brand', 'category'].forEach(k => f.elements[k].addEventListener('input', update));
  const picked = $('.art-pick input:checked', dlg)?.closest('.art-tile');
  if (picked) picked.parentElement.scrollTop = picked.offsetTop - picked.parentElement.offsetTop - 8;
}

function productForm(p = {}) {
  return `${pictureField(p)}<div class="grid-2">
    <label class="field" style="grid-column:1/-1"><span>Product name</span><input class="input" name="name" value="${esc(p.name)}" required maxlength="80" placeholder="Aashirvaad Shudh Chakki Atta"></label>
    <label class="field"><span>Brand</span><input class="input" name="brand" value="${esc(p.brand || '')}" maxlength="40" placeholder="Aashirvaad"></label>
    <label class="field"><span>Pack size</span><input class="input" name="unit" value="${esc(p.unit || '')}" maxlength="30" placeholder="5 kg"></label>
    <label class="field"><span>Category</span><input class="input" name="category" value="${esc(p.category || '')}" maxlength="40" list="catList" placeholder="Rice, atta & dal"><datalist id="catList">${[...new Set(S().products.map(x => x.category))].map(c => `<option value="${esc(c)}">`).join('')}</datalist></label>
    <label class="field"><span>Barcode</span><input class="input" name="barcode" value="${esc(p.barcode || '')}" maxlength="20" inputmode="numeric"></label>
    <label class="field"><span>Cost price (₹)</span><input class="input" name="unit_cost" type="number" inputmode="decimal" min="0" step="0.5" value="${p.unit_cost ?? ''}" required></label>
    <label class="field"><span>Selling price (₹)</span><input class="input" name="selling_price" type="number" inputmode="decimal" min="0" step="0.5" value="${p.selling_price ?? ''}" required></label>
    <label class="field"><span>MRP (₹)</span><input class="input" name="mrp" type="number" inputmode="decimal" min="0" step="0.5" value="${p.mrp ?? ''}"></label>
    <label class="field"><span>Supplier</span><select class="select" name="supplier_id">${supplierOptions(p.supplier_id)}</select></label>
    <label class="field"><span>In stock</span><input class="input" name="stock" type="number" inputmode="numeric" min="0" step="1" value="${p.stock ?? ''}" required></label>
    <label class="field"><span>Sold per day (estimate)</span><input class="input" name="daily_sales" type="number" inputmode="decimal" min="0" step="0.1" value="${p.id ? (p.velocity_source === 'manual' ? p.daily_sales : '') : ''}" placeholder="${p.velocity_source === 'sales' ? `From bills: ${p.daily_sales}` : '5'}"><small>${p.velocity_source === 'sales' ? 'Your bills set this automatically.' : 'Replaced by real sales once you bill.'}</small></label>
    <label class="field"><span>Keep stock for (days)</span><input class="input" name="target_days" type="number" min="1" max="90" step="1" value="${p.target_days ?? 7}"></label>
    ${p.id ? '' : '<label class="field"><span>Expiry date of this stock</span><input class="input" name="expiry_date" type="date"></label>'}
    <label class="field" style="grid-column:1/-1"><span>Description</span><textarea class="textarea" name="description" maxlength="600" style="min-height:70px">${esc(p.description || '')}</textarea></label>
  </div>`;
}
const clean = v => { if (v.daily_sales === '') delete v.daily_sales; if (v.mrp === '') delete v.mrp; if (v.expiry_date === '') delete v.expiry_date; return v; };

async function draftOrder(product, quantity, supplierId) {
  const body = { product_id: product.id, quantity: Number(quantity), supplier_id: supplierId || undefined };
  try {
    return await mutate('/orders', { body });
  } catch (e) {
    if (e.code !== 'OVER_BUDGET') throw e;
    const ok = await confirmDialog({ title: 'Over today’s safe limit', message: `${esc(e.message)} Draft it anyway? It will reduce what is safe to spend.`, confirm: 'Draft anyway' });
    return ok ? mutate('/orders', { body: { ...body, override: true } }) : null;
  }
}

export const actions = {
  'stock-view'(el) { state.filters.stockView = el.dataset.value; refreshView(); },
  'open-product'(el) { location.hash = `#/product/${el.dataset.id}`; },
  async order(el) {
    const p = findProduct(el.dataset.id);
    if (!p) return;
    const qty = p.suggested_qty || 10;
    const offers = S().offers[p.id] || [];
    await openModal({
      title: `Order ${p.name}`,
      intro: `${p.stock} in stock, about ${p.cover_days ?? 0} days. Safe to spend today: ${inr(M().safe_to_spend)}.`,
      body: `<div class="grid-2"><label class="field"><span>Quantity</span><input class="input" name="quantity" type="number" min="1" step="1" value="${qty}" required></label>
        <label class="field"><span>Seller</span><select class="select" name="supplier_id">${offers.map(o => `<option value="${o.supplier_id}" data-price="${o.unit_price}" ${o.current ? 'selected' : ''}>${esc(o.supplier_name)} · ${inr(o.unit_price)}</option>`).join('') || '<option value="">No seller set</option>'}</select></label></div>
        <div class="field"><span>Total</span><b class="money" id="orderTotal" style="font-size:22px;font-family:var(--font-display)">${inr(qty * p.unit_cost)}</b></div>
        <p class="muted">Saved as a draft. Place it from Orders, or use the cart to send orders to sellers.</p>`,
      submit: 'Save draft order',
      onMount: dlg => {
        const f = $('form', dlg);
        const upd = () => { const price = Number(f.supplier_id.selectedOptions[0]?.dataset.price || p.unit_cost); $('#orderTotal', dlg).textContent = inr((Number(f.quantity.value) || 0) * price); };
        f.quantity.addEventListener('input', upd); f.supplier_id.addEventListener('change', upd);
      },
      onSubmit: async v => { await draftOrder(p, v.quantity, v.supplier_id); }
    });
  },
  async 'add-product'() {
    await openModal({ title: 'Add product', body: productForm(), submit: 'Add product', wide: true, onMount: mountPicture, onSubmit: async v => { const r = await mutate('/products', { body: clean(v) }); if (r.id) location.hash = `#/product/${r.id}`; } });
  },
  async 'edit-product'(el) {
    const p = findProduct(el.dataset.id);
    if (!p) return;
    await openModal({
      title: `Edit ${p.name}`, wide: true,
      body: productForm(p) + `<div><button type="button" class="btn btn-sm btn-danger" id="delProduct">Remove product</button></div>`,
      onMount: (dlg, close) => { mountPicture(dlg); $('#delProduct', dlg).addEventListener('click', async () => {
        close(null);
        if (await confirmDialog({ title: `Remove ${p.name}?`, message: 'Past sales stay in your reports. You can bring it back from Store & location, under Removed items.', confirm: 'Remove', danger: true })) {
          await mutate(`/products/${p.id}`, { method: 'DELETE' });
          location.hash = '#/stock';
        }
      }); },
      onSubmit: v => mutate(`/products/${p.id}`, { method: 'PATCH', body: clean(v) })
    });
  },
  async 'add-batch'(el) {
    const p = findProduct(el.dataset.id);
    await openModal({
      title: `Add stock: ${p.name}`, intro: 'For stock that arrived outside an order. Adds a batch with its expiry date.',
      body: `<div class="grid-2"><label class="field"><span>Quantity</span><input class="input" name="quantity" type="number" min="1" step="1" required></label>
        <label class="field"><span>Expiry date</span><input class="input" name="expiry_date" type="date"></label></div>`,
      submit: 'Add stock', onSubmit: v => mutate(`/products/${p.id}/batches`, { body: v })
    });
  },
  async writeoff(el) {
    const p = findProduct(el.dataset.id);
    const b = p.batches.find(x => x.id === el.dataset.batch);
    const ok = await confirmDialog({ title: `Write off ${b.quantity} × ${p.name}?`, message: `Removes them from stock and records a loss of ${inr(b.quantity * p.unit_cost)} under wastage in your profit & loss.`, confirm: 'Write off', danger: true });
    if (ok) await mutate(`/products/${p.id}/writeoff`, { body: { batch_id: b.id, reason: b.days_left != null && b.days_left < 0 ? 'expired' : 'removed' } });
  },
  async 'switch-to'(el) {
    const p = findProduct(el.dataset.id);
    const o = (S().offers[p.id] || []).find(x => x.supplier_id === el.dataset.supplier);
    if (await confirmDialog({ title: `Buy ${p.name} from ${esc(o.supplier_name)}?`, message: `Future orders use ${inr(o.unit_price)} instead of ${inr(p.unit_cost)}.`, confirm: 'Make default seller' })) {
      await mutate('/suppliers/switch', { body: { product_id: p.id, supplier_id: o.supplier_id } });
    }
  },
  async 'add-price'(el) {
    const s = S();
    if (!s.products.length || !s.suppliers.length) return toast('Add a product and a supplier first.', { error: true });
    const pid = el.dataset.id;
    await openModal({
      title: 'Add a price quote', intro: 'Save what a seller charges. DukaanFlow flags it when it is cheaper.',
      body: `<div class="grid-2"><label class="field" style="grid-column:1/-1"><span>Product</span><select class="select" name="product_id">${s.products.map(p => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.name)} ${esc(p.unit || '')} (now ${inr(p.unit_cost)})</option>`).join('')}</select></label>
        <label class="field"><span>Seller</span><select class="select" name="supplier_id">${s.suppliers.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></label>
        <label class="field"><span>Their price (₹)</span><input class="input" name="unit_price" type="number" min="0.01" step="0.5" required></label></div>`,
      submit: 'Save price', onSubmit: v => mutate('/supplier-prices', { body: v })
    });
  }
};
export { draftOrder, telLink, waLink, api };

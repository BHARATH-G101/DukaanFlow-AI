import { state, $, esc, inr, plural, ago, mutate, toast, openModal, refreshView, I } from '../lib.js';
import { S, M, findProduct, productThumb, productCard, categoryChips, empty, waLink } from '../ui.js';

const billLines = () => Object.entries(state.bill).map(([id, qty]) => ({ p: findProduct(id), qty })).filter(l => l.p && l.qty > 0);
const billTotal = () => billLines().reduce((t, l) => t + l.qty * l.p.selling_price, 0);
const billCount = () => billLines().reduce((t, l) => t + l.qty, 0);

function gridHTML() {
  const { sellQ: q, sellCat: cat } = state.filters;
  const list = S().products
    .filter(p => cat === 'All' || p.category === cat)
    .filter(p => !q || `${p.name} ${p.brand || ''} ${p.barcode || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.daily_sales - a.daily_sales);
  if (!list.length) return empty('No products match.');
  return `<div class="pgrid">${list.map(p => productCard(p, {
    qty: state.bill[p.id], add: 'bill-add', inc: 'bill-add', dec: 'bill-dec', disabled: p.stock <= 0, addLabel: p.stock <= 0 ? 'OUT' : 'ADD',
    note: `${p.stock} in stock`, href: `#/product/${p.id}`
  })).join('')}</div>`;
}

function billHTML() {
  const lines = billLines();
  if (!lines.length) return empty('Tap ADD on a product to start a bill.');
  return `<div class="bill-lines">${lines.map(l => `
    <div class="cart-line">${productThumb(l.p, 'sm')}
      <div class="cart-info"><b>${esc(l.p.name)}</b><span class="dim">${esc(l.p.unit || '')} · ${inr(l.p.selling_price)}</span></div>
      <div class="stepper"><button data-action="bill-dec" data-id="${l.p.id}" aria-label="One less">−</button><b>${l.qty}</b><button data-action="bill-add" data-id="${l.p.id}" aria-label="One more">+</button></div>
      <b class="money line-total">${inr(l.qty * l.p.selling_price)}</b>
    </div>`).join('')}</div>
    <div class="cart-total"><span>${plural(billCount(), 'item')}</span><b>${inr(billTotal())}</b></div>
    <div class="view-actions" style="margin-top:12px"><button class="btn btn-primary" data-action="checkout-bill">${I.check} Take payment</button><button class="btn btn-ghost" data-action="bill-clear">Clear</button></div>`;
}

export const sell = {
  title: 'Sell',
  render() {
    const m = M();
    return `
    <div class="view-head">
      <div><h1>Sell</h1><p class="muted">Today: ${inr(m.today_sales)} in sales${m.today_bills ? ` from ${plural(m.today_bills, 'bill')}` : ''}. Every bill updates stock, cash and what sells fastest.</p></div>
    </div>
    <div class="buy-layout">
      <section>
        <div class="toolbar"><input class="input" type="search" id="sellSearch" placeholder="Search or type a barcode" value="${esc(state.filters.sellQ)}" aria-label="Search products" autocomplete="off"></div>
        ${categoryChips(S().products, state.filters.sellCat, 'sell-cat')}
        <div id="sellGrid" style="margin-top:14px">${gridHTML()}</div>
      </section>
      <aside class="panel cart-panel" id="bill" aria-label="Current bill">
        <div class="panel-head"><h2>Bill</h2><span class="tag" id="billCount">${plural(billCount(), 'item')}</span></div>
        <div id="billBody">${billHTML()}</div>
      </aside>
    </div>
    <section class="panel mt">
      <div class="panel-head"><h2>Recent bills</h2></div>
      <div class="rows">${S().recent_sales.length ? S().recent_sales.map(s => `
        <div class="row" style="grid-template-columns:1fr auto"><div><b>${s.items.map(i => `${i.qty} × ${esc(i.name || findProduct(i.product_id)?.name || 'Item')}`).join(', ')}</b><div class="meta">${ago(s.created_at)} · ${s.credit_amount ? esc(s.note || 'Khata') : s.upi_amount ? 'UPI' : 'Cash'}</div></div><b class="money">${inr(s.total)}</b></div>`).join('') : empty('Bills you save appear here.')}</div>
    </section>
    <button class="cart-fab ${billCount() ? '' : 'hidden'}" id="billFab" data-action="checkout-bill">${I.check} Bill ${inr(billTotal())} · Take payment</button>`;
  },
  mount(el) {
    const input = $('#sellSearch', el);
    input.addEventListener('input', () => { state.filters.sellQ = input.value; $('#sellGrid', el).innerHTML = gridHTML(); });
    // A barcode scanner types digits then Enter: add the matching product straight to the bill.
    input.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const code = input.value.trim();
      const p = S().products.find(x => x.barcode && x.barcode === code);
      if (p) { addOne(p.id); input.value = ''; state.filters.sellQ = ''; $('#sellGrid', el).innerHTML = gridHTML(); }
    });
  }
};

function refreshBill() {
  if (!$('#billBody')) return refreshView();
  $('#billBody').innerHTML = billHTML();
  $('#sellGrid').innerHTML = gridHTML();
  $('#billCount').textContent = plural(billCount(), 'item');
  const fab = $('#billFab');
  fab.classList.toggle('hidden', !billCount());
  fab.innerHTML = `${I.check} Bill ${inr(billTotal())} · Take payment`;
}
function addOne(id) {
  const p = findProduct(id);
  const next = (state.bill[id] || 0) + 1;
  if (next > p.stock) return toast(`Only ${p.stock} × ${p.name} in stock.`, { error: true });
  state.bill[id] = next;
  refreshBill();
}

export const actions = {
  'sell-cat'(el) { state.filters.sellCat = el.dataset.value; refreshView(); },
  'bill-add'(el) { addOne(el.dataset.id); },
  'bill-dec'(el) { const id = el.dataset.id; state.bill[id] = (state.bill[id] || 0) - 1; if (state.bill[id] <= 0) delete state.bill[id]; refreshBill(); },
  'bill-clear'() { state.bill = {}; refreshBill(); },
  async 'checkout-bill'() {
    const lines = billLines();
    if (!lines.length) return;
    const total = billTotal();
    const customers = S().customers;
    await openModal({
      title: `Take payment: ${inr(total)}`, intro: `${plural(billCount(), 'item')}.`,
      body: `<div class="pay-options" role="radiogroup" aria-label="Payment">
          ${[['upi', 'UPI'], ['cash', 'Cash'], ['credit', 'Khata (pay later)']].map(([v, l], i) => `<label class="pay-option"><input type="radio" name="payment" value="${v}" ${i === 0 ? 'checked' : ''}><span>${l}</span></label>`).join('')}
        </div>
        <label class="field" id="custField" hidden><span>Customer</span><select class="select" name="customer_id"><option value="">Pick a customer</option>${customers.map(c => `<option value="${c.id}">${esc(c.name)}${c.balance ? ` (owes ${inr(c.balance)})` : ''}</option>`).join('')}</select><small>New customer? Add them in Khata first.</small></label>
        <label class="field"><span>Discount (₹)</span><input class="input" name="discount" type="number" min="0" max="${total}" step="1" value="0"></label>
        <label class="check"><input type="checkbox" name="share"><span>Send the bill to the customer on WhatsApp</span></label>`,
      submit: 'Save bill',
      onMount: dlg => {
        const f = $('form', dlg);
        f.addEventListener('change', () => { $('#custField', dlg).hidden = f.payment.value !== 'credit'; });
      },
      onSubmit: async v => {
        const r = await mutate('/sales', { body: { items: lines.map(l => ({ product_id: l.p.id, qty: l.qty })), payment: v.payment, customer_id: v.customer_id || undefined, discount: Number(v.discount) || 0 } });
        state.bill = {};
        refreshView();
        if (v.share) {
          const sale = r.sale;
          const c = customers.find(x => x.id === v.customer_id);
          const text = `${S().store.name}\nBill ${new Date(sale.created_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}\n${sale.items.map(i => `${i.name} × ${i.qty} = ${inr(i.qty * i.price)}`).join('\n')}${sale.discount ? `\nDiscount −${inr(sale.discount)}` : ''}\nTotal ${inr(sale.total)} (${v.payment === 'credit' ? 'added to khata' : v.payment.toUpperCase()})\nThank you!`;
          window.open(waLink(c?.phone, text), '_blank', 'noopener');
        }
      }
    });
  }
};

import { state, $, esc, inr, plural, fmtDate, api, mutate, toast, openModal, refreshView, download, mdLite, I } from '../lib.js';
import { S, M, cashStrip, stripLegend, profitChart, weekChart, empty, money, skeleton, sourceLabel, productThumb, findProduct } from '../ui.js';

const CATEGORY_LABEL = { rent: 'Rent', salary: 'Salaries', utilities: 'Electricity & utilities', wastage: 'Expired & damaged stock', other: 'Other costs', supplier: 'Paid to suppliers', collection: 'Khata collected', sale: 'Sales' };
const label = k => CATEGORY_LABEL[k] || k.charAt(0).toUpperCase() + k.slice(1);
const currentMonth = () => {
  const months = S().months;
  return months.find(m => m.month === state.filters.month) || months[months.length - 1];
};
const monthTabs = action => `<div class="segmented scroll-x" role="group" aria-label="Month">${S().months.map(m => `<button data-action="${action}" data-value="${m.month}" aria-pressed="${m.month === currentMonth().month}">${esc(m.label.split(' ')[0].slice(0, 3))} ${m.label.split(' ')[1].slice(2)}</button>`).join('')}</div>`;

function plStatement(m) {
  const lines = Object.entries(m.expenses).sort((a, b) => b[1] - a[1]);
  return `<div class="pl">
    <div class="pl-row"><span>Sales</span><b>${inr(m.revenue)}</b></div>
    <div class="pl-row sub"><span>Cost of the goods you sold</span><b>−${inr(m.cogs)}</b></div>
    <div class="pl-row strong"><span>Gross profit <small>${m.gross_margin_pct}% margin</small></span><b>${inr(m.gross_profit)}</b></div>
    ${lines.map(([k, v]) => `<div class="pl-row sub"><span>${label(k)}</span><b>−${inr(v)}</b></div>`).join('')}
    ${m.other_income ? `<div class="pl-row sub"><span>Other income</span><b>+${inr(m.other_income)}</b></div>` : ''}
    <div class="pl-row net ${m.net_profit < 0 ? 'loss' : 'gain'}"><span>${m.net_profit >= 0 ? 'Net profit' : 'Net loss'}</span><b>${inr(Math.abs(m.net_profit))}</b></div>
    ${m.is_current ? `<p class="dim" style="margin-top:10px;font-size:13px">${m.days_elapsed} of ${m.days_in_month} days. Rent and salaries are paid at the start of the month, so this improves as sales come in. At this pace the month ends with ${m.projected_net >= 0 ? 'a profit' : 'a loss'} of about <b>${inr(Math.abs(m.projected_net))}</b>.</p>` : ''}
  </div>`;
}

// ---------- MONEY ----------
let plan = 0;
function verdict(amount) {
  const m = M();
  if (!amount) return '<div class="verdict ok">Move the slider to test a purchase against today’s cash.</div>';
  if (amount <= m.safe_to_spend) return `<div class="verdict ok">Yes. ${inr(amount)} fits, and ${inr(m.safe_to_spend - amount)} stays free after it.</div>`;
  return `<div class="verdict no">Not today. ${inr(amount)} is ${inr(amount - m.safe_to_spend)} over what is safe. Collecting ${inr(m.overdue_total)} of overdue khata would ${m.overdue_total >= amount - m.safe_to_spend ? 'cover it' : 'help'}.</div>`;
}
export const moneyView = {
  title: 'Money',
  render() {
    const s = S(), m = M();
    const mo = currentMonth();
    const max = Math.max(1000, Math.ceil(m.cash_available / 500) * 500);
    const ch = mo.channels;
    const chTotal = ch.upi + ch.cash + ch.credit || 1;
    return `
    <div class="view-head">
      <div><h1>Money</h1><p class="muted">Profit, loss, expenses and balance, month by month.</p></div>
      <div class="view-actions"><button class="btn btn-ghost" data-action="edit-cash">${I.edit} Update cash in hand</button><button class="btn btn-primary" data-action="add-txn">${I.plus} Add expense or income</button></div>
    </div>
    ${monthTabs('money-month')}
    <div class="layout-2 mt">
      <section class="panel"><div class="panel-head"><div><h2>Profit & loss</h2><p class="muted">${esc(mo.label)}</p></div><a class="btn btn-sm btn-ghost" href="#/reports">Full report</a></div>${plStatement(mo)}</section>
      <div class="stack">
        <section class="panel"><div class="panel-head"><div><h2>Balance now</h2><p class="muted">Cash, what you are owed, what you owe</p></div></div>
          <div class="rows">
            <div class="row" style="grid-template-columns:1fr auto"><span>Cash in hand</span><b class="money">${inr(m.cash_available)}</b></div>
            <div class="row" style="grid-template-columns:1fr auto"><span>Customers owe you</span><b class="money">${inr(m.receivables)}</b></div>
            <div class="row" style="grid-template-columns:1fr auto"><span>You owe suppliers</span><b class="money">−${inr(m.supplier_dues_total)}</b></div>
            <div class="row total-row" style="grid-template-columns:1fr auto"><b>Net position</b>${money(m.net_position)}</div>
          </div></section>
        <section class="panel"><div class="panel-head"><div><h2>Cash in & out</h2><p class="muted">${esc(mo.label)}</p></div></div>
          <div class="inout"><div><span>Money in</span><b class="money gain">${inr(mo.cash_in)}</b></div><div><span>Money out</span><b class="money">${inr(mo.cash_out)}</b></div></div>
          <div class="stackbar">${[[ch.upi, 'var(--brand)'], [ch.cash, 'var(--seg-2)'], [ch.credit, 'var(--seg-4)']].map(([v, c]) => `<i style="flex-basis:${(v / chTotal) * 100}%;background:${c}"></i>`).join('')}</div>
          <div class="legend"><span><i class="seg-safe"></i>UPI <b>${inr(ch.upi)}</b></span><span><i class="seg-exp"></i>Cash <b>${inr(ch.cash)}</b></span><span><i class="seg-draft"></i>On khata <b>${inr(ch.credit)}</b></span><span>Collected <b>${inr(mo.collections)}</b></span></div>
        </section>
      </div>
    </div>
    <div class="layout-2 mt">
      <section class="panel"><div class="panel-head"><div><h2>Profit by month</h2><p class="muted">* this month so far</p></div></div>${profitChart(s.months)}</section>
      <section class="panel"><div class="panel-head"><div><h2>Last 4 weeks</h2></div></div>${weekChart(s.weeks)}</section>
    </div>
    <section class="hero whatif mt">
      <div class="hero-top">
        <div><div class="hero-label">Can I spend…</div><div class="hero-figure" id="planFig">${inr(plan)}</div></div>
        <label class="field" style="min-width:180px"><span>Amount</span><input class="input" type="number" inputmode="numeric" min="0" step="100" id="planInput" value="${plan || ''}" placeholder="20000"></label>
      </div>
      <input type="range" id="planRange" min="0" max="${max}" step="100" value="${Math.min(plan, max)}" aria-label="Purchase amount" style="margin-top:18px">
      <div id="planStrip">${cashStrip(m.split, { plan })}${stripLegend(m.split, plan)}</div>
      <div id="planVerdict">${verdict(plan)}</div>
    </section>
    <section class="panel mt">
      <div class="panel-head"><div><h2>Cash book</h2><p class="muted">Expenses, income, supplier payments and write-offs</p></div></div>
      <div class="rows">${s.transactions.length ? s.transactions.slice(0, 30).map(t => `
        <div class="row"><span class="emoji ${t.type}" aria-hidden="true">${t.type === 'income' ? '+' : '−'}</span>
        <div style="min-width:0"><div class="title">${esc(t.description)}</div><div class="meta">${fmtDate(t.date)} · ${label(t.category || 'other')} · ${t.channel.toUpperCase()}</div></div>
        <b class="money ${t.type === 'income' ? 'gain' : ''}">${t.type === 'income' ? '+' : '−'}${inr(t.amount)}</b></div>`).join('') : empty('No entries yet.', '<button class="btn btn-primary btn-sm" data-action="add-txn">Add your first entry</button>')}</div>
    </section>`;
  },
  mount(el) {
    const range = $('#planRange', el), input = $('#planInput', el);
    const update = (v, from) => {
      plan = Math.max(0, Math.round(Number(v) || 0));
      if (from !== 'range') range.value = Math.min(plan, Number(range.max));
      if (from !== 'input') input.value = plan || '';
      $('#planFig', el).textContent = inr(plan);
      $('#planStrip', el).innerHTML = cashStrip(M().split, { plan }) + stripLegend(M().split, plan);
      $('#planVerdict', el).innerHTML = verdict(plan);
    };
    range.addEventListener('input', () => update(range.value, 'range'));
    input.addEventListener('input', () => update(input.value, 'input'));
  }
};

// ---------- REPORTS ----------
const reportCache = new Map();
export const reports = {
  title: 'Reports',
  render() {
    const s = S(), m = M();
    const mo = currentMonth();
    const ai = reportCache.get(`${mo.month}:${state.lang}`);
    return `
    <div class="view-head no-print">
      <div><h1>Reports</h1><p class="muted">Monthly report with an AI summary. Print it or save as PDF.</p></div>
      <div class="view-actions"><button class="btn btn-ghost" data-action="report-csv">${I.download} Download CSV</button><button class="btn btn-ghost" data-action="print">Print / PDF</button><button class="btn btn-primary" data-action="report-ai">${I.copilot} ${ai ? 'Write again' : 'Write AI summary'}</button></div>
    </div>
    <div class="no-print">${monthTabs('report-month')}</div>
    <article class="report mt">
      <header class="report-head"><div><h2>${esc(s.store.name)}: ${esc(mo.label)}</h2><p class="muted">${esc(s.store.address || s.store.city || '')}${mo.is_current ? ` · ${mo.days_elapsed} of ${mo.days_in_month} days` : ''}</p></div><img src="/icons/icon.svg" alt="" width="40" height="40"></header>
      <div class="stats">
        <div class="stat"><b>${inr(mo.revenue)}</b><span>Sales</span></div>
        <div class="stat"><b>${inr(mo.gross_profit)}</b><span>Gross profit (${mo.gross_margin_pct}%)</span></div>
        <div class="stat"><b>${inr(mo.expense_total)}</b><span>Running costs</span></div>
        <div class="stat"><b class="${mo.net_profit < 0 ? 'neg' : 'gain'}">${mo.net_profit < 0 ? '−' : ''}${inr(Math.abs(mo.net_profit))}</b><span>${mo.net_profit >= 0 ? 'Net profit' : 'Net loss'}</span></div>
      </div>
      <section class="panel report-ai"><div class="panel-head"><h3>Summary</h3>${ai ? `<span class="source ${ai.source === 'rules' ? 'rules' : ''}">${sourceLabel(ai.source)}</span>` : ''}</div>
        <div id="reportText">${ai ? mdLite(ai.text) : '<p class="muted">Tap <b>Write AI summary</b> for a plain-language summary of this month: what went well, what to fix and a plan for next month.</p>'}</div></section>
      <div class="layout-2 mt">
        <section class="panel"><div class="panel-head"><h3>Profit & loss</h3></div>${plStatement(mo)}</section>
        <section class="panel"><div class="panel-head"><h3>Best sellers</h3><span class="dim">${mo.units_sold} units sold</span></div>
          <table class="table compact"><thead><tr><th>Product</th><th class="right">Units</th><th class="right">Sales</th><th class="right">Profit</th></tr></thead>
          <tbody>${mo.top_products.length ? mo.top_products.map(t => `<tr><td><div style="display:flex;gap:8px;align-items:center">${productThumb(findProduct(t.product_id) || t, 'xs')}${esc(t.name)}</div></td><td class="right num">${t.units}</td><td class="right num">${inr(t.revenue)}</td><td class="right num">${inr(t.profit)}</td></tr>`).join('') : `<tr><td colspan="4">${empty('No sales recorded this month.')}</td></tr>`}</tbody></table></section>
      </div>
      <div class="layout-3 mt">
        <section class="panel"><h3>Stock to watch</h3><ul class="plain">${s.products.filter(p => p.status === 'reorder' || p.status === 'out').map(p => `<li>${esc(p.name)}: ${p.stock} left</li>`).join('') || '<li>Nothing at its reorder point.</li>'}</ul></section>
        <section class="panel"><h3>Expiring & wasted</h3><ul class="plain">${s.expiring.map(e => `<li>${esc(e.name)}: ${e.expired_qty ? `${e.expired_qty} expired` : `expires in ${e.days_left} days`}</li>`).join('') || '<li>Nothing expiring this week.</li>'}<li>Written off this month: ${inr(mo.wastage)}</li></ul></section>
        <section class="panel"><h3>Khata</h3><ul class="plain"><li>Owed to you: ${inr(m.receivables)}</li><li>Overdue: ${inr(m.overdue_total)} from ${plural(m.overdue_count, 'customer')}</li><li>Collected this month: ${inr(mo.collections)}</li></ul></section>
      </div>
      <p class="dim report-foot">Made with DukaanFlow on ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}. Sales and costs come from your bills and cash book.</p>
    </article>`;
  }
};

export const actions = {
  'money-month'(el) { state.filters.month = el.dataset.value; refreshView(); },
  'report-month'(el) { state.filters.month = el.dataset.value; refreshView(); },
  print() { window.print(); },
  async 'report-ai'(el) {
    const mo = currentMonth();
    el.disabled = true;
    $('#reportText').innerHTML = skeleton(6);
    try {
      const r = await api('/ai/report', { method: 'POST', body: { month: mo.month, lang: state.lang } });
      reportCache.set(`${mo.month}:${state.lang}`, r);
      refreshView();
    } catch (e) { toast(e.message, { error: true }); refreshView(); }
  },
  'report-csv'() {
    const mo = currentMonth();
    const rows = [['Section', 'Item', 'Value'], ['Summary', 'Sales', mo.revenue], ['Summary', 'Cost of goods sold', mo.cogs], ['Summary', 'Gross profit', mo.gross_profit],
      ...Object.entries(mo.expenses).map(([k, v]) => ['Running costs', label(k), v]), ['Summary', 'Other income', mo.other_income], ['Summary', 'Net profit', mo.net_profit],
      ['Payments', 'UPI', mo.channels.upi], ['Payments', 'Cash', mo.channels.cash], ['Payments', 'On khata', mo.channels.credit], ['Payments', 'Khata collected', mo.collections],
      ...mo.top_products.map(t => ['Best sellers', t.name, `${t.units} units / ${t.revenue}`])];
    download(`dukaanflow-${mo.month}.csv`, rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));
  },
  async 'add-txn'() {
    await openModal({
      title: 'Add expense or income',
      body: `<div class="pay-options" role="radiogroup"><label class="pay-option"><input type="radio" name="type" value="expense" checked><span>Money out</span></label><label class="pay-option"><input type="radio" name="type" value="income"><span>Money in</span></label></div>
        <div class="grid-2"><label class="field" style="grid-column:1/-1"><span>What was it for?</span><input class="input" name="description" required maxlength="120" placeholder="Electricity bill"></label>
        <label class="field"><span>Amount (₹)</span><input class="input" name="amount" type="number" min="1" required></label>
        <label class="field"><span>Type</span><select class="select" name="category"><option value="rent">Rent</option><option value="salary">Salary</option><option value="utilities">Electricity & utilities</option><option value="supplier">Paid a supplier</option><option value="collection">Khata collected</option><option value="wastage">Expired / damaged stock</option><option value="other" selected>Other</option></select></label>
        <label class="field"><span>Paid by</span><select class="select" name="channel"><option value="cash">Cash</option><option value="upi">UPI</option><option value="bank">Bank</option></select></label>
        <label class="field"><span>Date</span><input class="input" name="date" type="date" value="${S().today}"></label></div>
        <label class="check"><input type="checkbox" name="affects_cash" checked><span>Update cash in hand</span></label>`,
      submit: 'Save entry', onSubmit: v => mutate('/transactions', { body: v })
    });
  },
  async 'edit-cash'() {
    const st = S().store;
    await openModal({
      title: 'Update cash in hand', intro: 'These numbers drive “safe to spend” and “safe to order”.',
      body: `<div class="grid-2"><label class="field"><span>Cash + bank balance now (₹)</span><input class="input" name="cash_available" type="number" min="0" value="${st.cash_available}" required></label>
        <label class="field"><span>Bills due this week (₹)</span><input class="input" name="upcoming_expenses" type="number" min="0" value="${st.upcoming_expenses}" required><small>Rent, salaries, electricity…</small></label>
        <label class="field"><span>Safety buffer (₹)</span><input class="input" name="operating_buffer" type="number" min="0" value="${st.operating_buffer}" required><small>Money you never want to touch.</small></label></div>`,
      onSubmit: v => mutate('/store', { method: 'PATCH', body: v })
    });
  }
};

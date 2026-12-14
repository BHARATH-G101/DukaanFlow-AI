import { state, $, $$, esc, inr, plural, initials, api, toast, countUp, I } from '../lib.js';
import { S, M, productThumb, cashStrip, stripLegend, weekChart, ring, meter, skeleton, empty, sourceLabel, trend, money } from '../ui.js';

const firstName = () => (S().store.owner_name || state.user.name || '').split(' ')[0];

function briefHTML() {
  const b = state.brief;
  if (!b) return skeleton(4);
  const btn = a => {
    if (a.kind === 'order') return `<button class="btn btn-sm btn-quiet" data-action="plan-to-cart">Add plan to cart</button>`;
    if (a.kind === 'collect' && a.target_id) return `<button class="btn btn-sm btn-quiet" data-action="remind" data-id="${a.target_id}">Remind</button>`;
    if (a.kind === 'supplier' && a.target_id && S().savings.some(s => s.product_id === a.target_id)) return `<button class="btn btn-sm btn-quiet" data-action="switch" data-id="${a.target_id}">Switch</button>`;
    if (a.kind === 'stock' && a.target_id) return `<a class="btn btn-sm btn-quiet" href="#/product/${a.target_id}">Open</a>`;
    if (a.kind === 'cash') return '<a class="btn btn-sm btn-quiet" href="#/money">Open</a>';
    return '';
  };
  const icon = { order: I.cart, collect: I.khata, supplier: I.suppliers, stock: I.alert, cash: I.cash };
  return `<p class="headline">${esc(b.headline)}</p>
    <ul class="brief-list">${b.actions.map(a => `<li><span class="brief-ico">${icon[a.kind] || I.check}</span><div><b>${esc(a.title)}</b><p>${esc(a.detail)}</p></div>${btn(a)}</li>`).join('')}</ul>
    <p class="source ${b.source === 'rules' ? 'rules' : ''}" style="margin-top:10px">${sourceLabel(b.source)}</p>`;
}

export async function loadBrief(force = false) {
  if (state.briefLoading || (state.brief && !force)) return;
  state.briefLoading = true;
  try {
    state.brief = await api(`/ai/brief?lang=${state.lang}${force ? '&refresh=1' : ''}`);
  } catch (e) {
    state.brief = { headline: 'The brief could not load right now.', actions: [], source: 'rules' };
    toast(e.message, { error: true });
  } finally {
    state.briefLoading = false;
    const el = $('#brief');
    if (el) el.innerHTML = briefHTML();
  }
}

export const today = {
  title: 'Today',
  render() {
    const s = S(), m = M();
    const month = s.months[s.months.length - 1];
    const h = new Date().getHours();
    const hello = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
    const owes = s.customers.filter(c => c.overdue).slice(0, 4);
    const urgent = s.alerts.filter(a => a.level !== 'info').length;
    return `
    <div class="view-head">
      <div><h1>${hello}, ${esc(firstName())}</h1><p class="muted">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })} · ${esc(s.store.name)}</p></div>
      <div class="view-actions"><a class="btn btn-ghost" href="#/sell">${I.sell} New bill</a><a class="btn btn-primary" href="#/buy">${I.cart} Buy stock</a></div>
    </div>
    <section class="hero" aria-labelledby="safe-label">
      <div class="hero-top">
        <div><div class="hero-label" id="safe-label">Safe to spend today</div><div class="hero-figure" id="heroFig">${inr(m.safe_to_spend)}</div></div>
        <div class="hero-side">
          <a class="hero-chip" href="#/buy"><span>Safe to order</span><b>${inr(m.safe_to_order)}</b><small>${plural(s.plan.items.length, 'item')} in today’s plan</small></a>
          <a class="hero-chip" href="#/money"><span>${month.net_profit >= 0 ? 'Profit' : 'Loss'} this month so far</span><b class="${month.net_profit < 0 ? 'neg' : ''}">${inr(Math.abs(month.net_profit))}</b><small>On pace for ${month.projected_net >= 0 ? '' : '−'}${inr(Math.abs(month.projected_net))}</small></a>
        </div>
      </div>
      <p class="hero-sub">Out of <b>${inr(m.cash_available)}</b> in hand, <b>${inr(m.committed)}</b> is already spoken for. Customers owe you <b>${inr(m.receivables)}</b>; today’s sales so far are <b>${inr(m.today_sales)}</b>.</p>
      ${cashStrip(m.split, { animate: true })}
      ${stripLegend(m.split)}
    </section>
    ${urgent ? `<button class="alert-strip" data-action="alerts">${I.bell}<span><b>${plural(urgent, 'alert')} need attention</b> · ${esc(s.alerts[0].title)}</span><span>View</span></button>` : ''}
    <div class="layout-2">
      <section class="panel">
        <div class="panel-head"><div><h2>Your morning brief</h2><p class="muted">What to do first today</p></div><button class="btn btn-quiet btn-icon btn-sm" data-action="brief-refresh" aria-label="Write the brief again">${I.refresh}</button></div>
        <div id="brief">${briefHTML()}</div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>Business health</h2><p class="muted">Cash, stock, collections, profit</p></div></div>
        <div class="health">${ring(m.health)}<div class="meters">${meter('Cash room', m.scores.cash)}${meter('Stock', m.scores.stock)}${meter('Collections', m.scores.collections)}${meter('Profit', m.scores.profit)}</div></div>
      </section>
    </div>
    <div class="layout-3 mt">
      <section class="panel">
        <div class="panel-head"><h2>Expiring soon</h2><a href="#/stock" class="btn btn-sm btn-ghost">Stock</a></div>
        <div class="rows">${s.expiring.length ? s.expiring.slice(0, 4).map(e => `<a class="row link-row" href="#/product/${e.id}">${productThumb(e, 'sm')}<div style="min-width:0"><div class="title">${esc(e.name)}</div><div class="meta">${e.expired_qty ? `${e.expired_qty} expired` : `${e.expiring_qty} expire ${e.days_left === 0 ? 'today' : e.days_left === 1 ? 'tomorrow' : `in ${e.days_left} days`}`}${e.at_risk_qty ? ` · ${e.at_risk_qty} may not sell` : ''}</div></div><span class="tag ${e.expired_qty || e.days_left <= 2 ? 'tag-bad' : 'tag-warn'}">${e.expired_qty ? 'Expired' : `${e.days_left}d`}</span></a>`).join('') : empty('Nothing expires this week.')}</div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Selling fast</h2><a href="#/reports" class="btn btn-sm btn-ghost">Reports</a></div>
        <div class="rows">${s.fast_sellers.slice(0, 4).map(f => `<a class="row link-row" href="#/product/${f.id}">${productThumb(f, 'sm')}<div style="min-width:0"><div class="title">${esc(f.name)}</div><div class="meta">${f.daily_sales}/day · ${f.sold_7d} this week ${trend(f.trend_pct)}</div></div>${f.status === 'reorder' || f.status === 'out' ? '<span class="tag tag-bad">Reorder</span>' : ''}</a>`).join('') || empty('Record a few bills to see what sells fastest.')}</div>
      </section>
      <section class="panel">
        <div class="panel-head"><h2>Who owes you</h2><a href="#/khata" class="btn btn-sm btn-ghost">Khata</a></div>
        <div class="rows">${owes.length ? owes.map(c => `<div class="row"><span class="initials">${esc(initials(c.name))}</span><div style="min-width:0"><div class="title">${esc(c.name)}</div><div class="meta">${c.days_overdue} days pending</div></div><div class="right"><b class="money">${inr(c.balance)}</b><br><button class="btn btn-sm btn-quiet" data-action="remind" data-id="${c.id}" style="margin-top:4px">Remind</button></div></div>`).join('') : empty('No one is overdue.')}</div>
      </section>
    </div>
    <div class="layout-2 mt">
      <section class="panel"><div class="panel-head"><div><h2>Last 4 weeks</h2><p class="muted">Sales against money going out</p></div><span class="tag ${m.sales_change_percent >= 0 ? 'tag-good' : 'tag-bad'}">${m.sales_change_percent >= 0 ? '+' : ''}${m.sales_change_percent}% vs last month</span></div>${weekChart(s.weeks)}</section>
      <section class="panel">
        <div class="panel-head"><div><h2>Balance</h2><p class="muted">Where your money stands right now</p></div></div>
        <div class="rows">
          <div class="row" style="grid-template-columns:1fr auto"><span>Cash in hand</span><b class="money">${inr(m.cash_available)}</b></div>
          <div class="row" style="grid-template-columns:1fr auto"><span>Customers owe you</span><b class="money">${inr(m.receivables)}</b></div>
          <div class="row" style="grid-template-columns:1fr auto"><span>You owe suppliers</span><b class="money">−${inr(m.supplier_dues_total)}</b></div>
          <div class="row total-row" style="grid-template-columns:1fr auto"><b>Net position</b>${money(m.net_position)}</div>
        </div>
      </section>
    </div>`;
  },
  mount(el) {
    countUp($('#heroFig', el), M().safe_to_spend);
    requestAnimationFrame(() => $$('.ring .val', el).forEach(c => { c.style.strokeDashoffset = c.dataset.target; }));
    loadBrief();
  }
};

export const actions = {
  'brief-refresh'() { state.brief = null; $('#brief').innerHTML = skeleton(4); return loadBrief(true); }
};

// Business rules. Everything the UI and the AI see is derived here from raw rows,
// so numbers stay consistent across the dashboard, the copilot, reports and admin.
import { randomUUID } from 'node:crypto';

const TZ = process.env.SHOP_TIMEZONE || 'Asia/Kolkata';
const DAY = 86_400_000;
const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
export const today = () => dateFmt.format(new Date());
export const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / DAY);
const monthOf = iso => String(iso).slice(0, 7);
const sum = (list, fn) => list.reduce((s, x) => s + (Number(fn(x)) || 0), 0);
const round2 = n => Math.round(n * 100) / 100;
const roundUp5 = n => Math.ceil(n / 5) * 5;
const clamp = (n, lo = 0, hi = 100) => Math.max(lo, Math.min(hi, n));
export const inr = v => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');

// Expense categories that are not running costs: paying suppliers buys stock, which is
// counted as cost of goods when it is sold.
const NON_PL_EXPENSE = new Set(['supplier']);
const NON_PL_INCOME = new Set(['collection']);

export function distanceKm(a, b) {
  if (a?.lat == null || a?.lng == null || b?.lat == null || b?.lng == null) return null;
  const r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r;
  const dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return Math.round(12742 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

// Units sold per product in a date window [from, to).
function unitsSold(sales, from, to) {
  const units = new Map();
  for (const s of sales) {
    if (s.date < from || s.date >= to) continue;
    for (const it of s.items || []) units.set(it.product_id, (units.get(it.product_id) || 0) + Number(it.qty || 0));
  }
  return units;
}

export function deriveProduct(p, ctx) {
  const { supplierById = {}, velocity = new Map(), sold7 = new Map(), prev7 = new Map(), sold30 = new Map(), batches = [], incoming = new Map(), velocityDays = 0, todayIso = today() } = ctx;
  const fromSales = velocityDays >= 3 && velocity.has(p.id);
  const daily = fromSales ? round2(velocity.get(p.id) / velocityDays) : Number(p.daily_sales) || 0;
  const stock = Number(p.stock) || 0;
  const cover = daily > 0 ? stock / daily : Infinity;
  const supplier = supplierById[p.supplier_id];
  const lead = Math.max(1, Number(supplier?.avg_delivery_days) || 1);
  const reorderPoint = Math.ceil(daily * (lead + 2));
  let status;
  if (stock <= 0) status = 'out';
  else if (daily > 0 && stock <= reorderPoint) status = 'reorder';
  else if (daily < 1.5 && cover > 30) status = 'slow';
  else if (cover <= Math.max(7, lead + 4)) status = 'watch';
  else status = 'healthy';
  const target = Math.max(Number(p.target_days) || 7, lead + 3);
  const onOrder = incoming.get(p.id) || 0;
  const need = daily * target - stock - onOrder;
  const suggested = ['out', 'reorder', 'watch'].includes(status) && need > 0 ? Math.max(5, roundUp5(need)) : 0;

  const myBatches = batches.filter(b => b.product_id === p.id && Number(b.quantity) > 0)
    .sort((a, b) => String(a.expiry_date || '9999').localeCompare(String(b.expiry_date || '9999')));
  let expiredQty = 0, expiringQty = 0, atRisk = 0, nextExpiry = null;
  for (const b of myBatches) {
    if (!b.expiry_date) continue;
    const left = daysBetween(todayIso, b.expiry_date);
    nextExpiry ??= b.expiry_date;
    if (left < 0) expiredQty += Number(b.quantity);
    else if (left <= 7) expiringQty += Number(b.quantity);
  }
  // Units that will not sell before their expiry, oldest batch first.
  let sellCapacity = 0;
  for (const b of myBatches) {
    if (!b.expiry_date) continue;
    const left = daysBetween(todayIso, b.expiry_date);
    if (left < 0) { atRisk += Number(b.quantity); continue; }
    const canSell = Math.max(0, daily * (left + 1) - sellCapacity);
    const unsold = Math.max(0, Number(b.quantity) - canSell);
    sellCapacity += Number(b.quantity) - unsold;
    if (left <= 7) atRisk += unsold;
  }

  const s7 = sold7.get(p.id) || 0;
  const p7 = prev7.get(p.id) || 0;
  const margin = (Number(p.selling_price) || 0) - (Number(p.unit_cost) || 0);
  return {
    ...p,
    supplier_name: supplier?.name || 'No supplier',
    daily_sales: daily,
    velocity_source: fromSales ? 'sales' : 'manual',
    cover_days: Number.isFinite(cover) ? Math.round(cover * 10) / 10 : null,
    stockout_date: Number.isFinite(cover) ? addDays(todayIso, Math.floor(cover)) : null,
    reorder_point: reorderPoint,
    lead_days: lead,
    on_order: onOrder,
    status,
    suggested_qty: suggested,
    margin_pct: p.selling_price > 0 ? Math.round((margin / p.selling_price) * 100) : 0,
    sold_7d: s7,
    sold_30d: sold30.get(p.id) || 0,
    trend_pct: p7 > 0 ? Math.round(((s7 - p7) / p7) * 100) : null,
    monthly_units: Math.round(daily * 30),
    revenue_30d: Math.round((sold30.get(p.id) || 0) * (Number(p.selling_price) || 0)),
    batches: myBatches.map(b => ({ id: b.id, quantity: Number(b.quantity), expiry_date: b.expiry_date, days_left: b.expiry_date ? daysBetween(todayIso, b.expiry_date) : null })),
    next_expiry: nextExpiry,
    expired_qty: expiredQty,
    expiring_qty: expiringQty,
    at_risk_qty: Math.round(atRisk)
  };
}

export function computeSavings(products, prices, supplierById) {
  const leaks = [];
  for (const p of products) {
    const offers = prices.filter(x => x.product_id === p.id && x.supplier_id !== p.supplier_id);
    if (!offers.length) continue;
    const best = offers.reduce((a, b) => (Number(b.unit_price) < Number(a.unit_price) ? b : a));
    if (Number(best.unit_price) >= Number(p.unit_cost)) continue;
    leaks.push({
      product_id: p.id, product_name: p.name, category: p.category, image_url: p.image_url || null,
      current_supplier: p.supplier_name, current_price: Number(p.unit_cost),
      better_supplier_id: best.supplier_id, better_supplier: supplierById[best.supplier_id]?.name || 'Unknown',
      better_price: Number(best.unit_price), monthly_units: p.monthly_units,
      monthly_saving: Math.round((p.unit_cost - best.unit_price) * p.monthly_units)
    });
  }
  return leaks.sort((a, b) => b.monthly_saving - a.monthly_saving);
}

// Every seller offer for every product: current supplier + saved quotes.
function sellerOffers(products, prices, supplierById) {
  const out = {};
  for (const p of products) {
    const list = [];
    if (p.supplier_id && supplierById[p.supplier_id]) list.push({ supplier_id: p.supplier_id, supplier_name: supplierById[p.supplier_id].name, unit_price: Number(p.unit_cost), current: true, delivery_days: supplierById[p.supplier_id].avg_delivery_days });
    for (const q of prices.filter(x => x.product_id === p.id && x.supplier_id !== p.supplier_id && supplierById[x.supplier_id])) {
      list.push({ supplier_id: q.supplier_id, supplier_name: supplierById[q.supplier_id].name, unit_price: Number(q.unit_price), current: false, delivery_days: supplierById[q.supplier_id].avg_delivery_days });
    }
    out[p.id] = list.sort((a, b) => a.unit_price - b.unit_price);
  }
  return out;
}

// The safe order plan: spend today's safe budget on the most urgent restocks first.
export function orderPlan(products, budget) {
  const rank = { out: 0, reorder: 1, watch: 2 };
  const candidates = products.filter(p => p.suggested_qty > 0 && p.unit_cost > 0)
    .sort((a, b) => rank[a.status] - rank[b.status] || (a.cover_days ?? 0) - (b.cover_days ?? 0) || b.daily_sales * b.selling_price - a.daily_sales * a.selling_price);
  let left = Math.max(0, budget);
  const items = [];
  const deferred = [];
  for (const p of candidates) {
    const full = p.suggested_qty * p.unit_cost;
    const reason = p.status === 'out' ? 'Out of stock' : `${p.stock} left, about ${p.cover_days ?? 0} days at ${p.daily_sales}/day`;
    const base = { product_id: p.id, name: p.name, unit: p.unit, category: p.category, image_url: p.image_url || null, supplier_id: p.supplier_id, supplier_name: p.supplier_name, unit_cost: p.unit_cost, status: p.status, reason, full_qty: p.suggested_qty };
    if (full <= left) {
      items.push({ ...base, qty: p.suggested_qty, cost: Math.round(full), partial: false });
      left -= full;
      continue;
    }
    const minQty = Math.max(1, Math.ceil(p.daily_sales * 2));
    const affordable = Math.floor(left / p.unit_cost);
    if (p.status !== 'watch' && affordable >= minQty) {
      items.push({ ...base, qty: affordable, cost: Math.round(affordable * p.unit_cost), partial: true });
      left -= affordable * p.unit_cost;
    } else {
      deferred.push({ ...base, qty: p.suggested_qty, cost: Math.round(full) });
    }
  }
  return { budget: Math.round(budget), total: Math.round(sum(items, i => i.cost)), remaining: Math.round(left), items, deferred };
}

function monthLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
}

export function monthReport(ym, sales, transactions, productById, todayIso = today()) {
  const ms = sales.filter(s => monthOf(s.date) === ym);
  const mt = transactions.filter(t => monthOf(t.date) === ym);
  const revenue = sum(ms, s => s.total);
  const cogs = sum(ms, s => s.cost_total);
  const expenses = {};
  for (const t of mt.filter(t => t.type === 'expense' && !NON_PL_EXPENSE.has(t.category))) {
    const k = t.category || 'other';
    expenses[k] = (expenses[k] || 0) + Number(t.amount);
  }
  const expenseTotal = sum(Object.values(expenses), v => v);
  const otherIncome = sum(mt.filter(t => t.type === 'income' && !NON_PL_INCOME.has(t.category)), t => t.amount);
  const gross = revenue - cogs;
  const net = gross + otherIncome - expenseTotal;
  const [y, m] = ym.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const isCurrent = ym === monthOf(todayIso);
  const elapsed = isCurrent ? Number(todayIso.slice(8, 10)) : daysInMonth;
  const byProduct = new Map();
  for (const s of ms) for (const it of s.items || []) {
    const cur = byProduct.get(it.product_id) || { units: 0, revenue: 0, profit: 0 };
    cur.units += Number(it.qty); cur.revenue += it.qty * it.price; cur.profit += it.qty * (it.price - it.cost);
    byProduct.set(it.product_id, cur);
  }
  const top = [...byProduct.entries()].map(([id, v]) => ({ product_id: id, name: productById[id]?.name || 'Removed product', category: productById[id]?.category, ...v, revenue: Math.round(v.revenue), profit: Math.round(v.profit) }))
    .sort((a, b) => b.revenue - a.revenue);
  return {
    month: ym, label: monthLabel(ym), is_current: isCurrent, days_elapsed: elapsed, days_in_month: daysInMonth,
    revenue: Math.round(revenue), cogs: Math.round(cogs), gross_profit: Math.round(gross),
    gross_margin_pct: revenue ? Math.round((gross / revenue) * 1000) / 10 : 0,
    other_income: Math.round(otherIncome), expenses, expense_total: Math.round(expenseTotal), net_profit: Math.round(net),
    projected_revenue: isCurrent && elapsed ? Math.round((revenue / elapsed) * daysInMonth) : Math.round(revenue),
    projected_net: isCurrent && elapsed ? Math.round((gross / elapsed) * daysInMonth + otherIncome - expenseTotal) : Math.round(net),
    channels: { upi: Math.round(sum(ms, s => s.upi_amount)), cash: Math.round(sum(ms, s => s.cash_amount)), credit: Math.round(sum(ms, s => s.credit_amount)) },
    collections: Math.round(sum(mt.filter(t => t.type === 'income' && t.category === 'collection'), t => t.amount)),
    cash_in: Math.round(sum(ms, s => (Number(s.upi_amount) || 0) + (Number(s.cash_amount) || 0)) + sum(mt.filter(t => t.type === 'income'), t => t.amount)),
    cash_out: Math.round(sum(mt.filter(t => t.type === 'expense'), t => t.amount)),
    supplier_payments: Math.round(sum(mt.filter(t => t.type === 'expense' && t.category === 'supplier'), t => t.amount)),
    wastage: Math.round(expenses.wastage || 0),
    sale_days: new Set(ms.map(s => s.date)).size,
    top_products: top.slice(0, 8),
    units_sold: sum(top, t => t.units)
  };
}

export function snapshot(raw) {
  const t = today();
  const store = raw.store;
  const supplierById = Object.fromEntries(raw.suppliers.map(s => [s.id, s]));
  const sales = raw.sales || [];

  // Sales velocity from the last 14 complete days (or fewer, for a new shop).
  const salesDates = sales.map(s => s.date).filter(d => d < t).sort();
  const firstSale = salesDates[0];
  const velocityDays = firstSale ? Math.min(14, daysBetween(firstSale, t)) : 0;
  const velocity = unitsSold(sales, addDays(t, -velocityDays), t);
  const sold7 = unitsSold(sales, addDays(t, -7), addDays(t, 1));
  const prev7 = unitsSold(sales, addDays(t, -14), addDays(t, -7));
  const sold30 = unitsSold(sales, addDays(t, -30), addDays(t, 1));
  const incoming = new Map();
  for (const o of raw.orders.filter(o => o.status === 'draft' || o.status === 'placed')) incoming.set(o.product_id, (incoming.get(o.product_id) || 0) + Number(o.quantity));

  const ctx = { supplierById, velocity, velocityDays, sold7, prev7, sold30, batches: raw.batches || [], incoming, todayIso: t };
  // Units sold per product for each of the last 14 days (oldest first), for the product page chart.
  const seriesDays = Array.from({ length: 14 }, (_, i) => addDays(t, i - 13));
  const series = new Map();
  for (const s of sales) {
    const idx = seriesDays.indexOf(s.date);
    if (idx < 0) continue;
    for (const it of s.items || []) {
      if (!series.has(it.product_id)) series.set(it.product_id, Array(14).fill(0));
      series.get(it.product_id)[idx] += Number(it.qty) || 0;
    }
  }
  const products = raw.products.map(p => ({ ...deriveProduct(p, ctx), series_14: series.get(p.id) || Array(14).fill(0) })).sort((a, b) => a.name.localeCompare(b.name));
  const productById = Object.fromEntries([...(raw.removed_products || []), ...products].map(p => [p.id, p]));

  const suppliers = raw.suppliers.map(s => ({
    ...s,
    due_in_days: s.due_date ? daysBetween(t, s.due_date) : (s.due_in_days ?? null),
    distance_km: distanceKm(store, s),
    product_count: products.filter(p => p.supplier_id === s.id).length
  })).sort((a, b) => (b.amount_due || 0) - (a.amount_due || 0));

  const orders = raw.orders.map(o => ({
    ...o,
    product_name: productById[o.product_id]?.name || 'Removed product',
    unit: productById[o.product_id]?.unit || '',
    category: productById[o.product_id]?.category || '',
    image_url: productById[o.product_id]?.image_url || null,
    supplier_name: supplierById[o.supplier_id]?.name || 'Unknown supplier'
  })).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));

  const customers = raw.customers.map(c => {
    const days = c.balance > 0 ? (c.credit_since ? daysBetween(c.credit_since, t) : Number(c.days_overdue) || 0) : 0;
    const ratio = c.usual_pay_days > 0 ? days / c.usual_pay_days : 0;
    const overdue = c.balance > 0 && days > c.usual_pay_days;
    return { ...c, days_overdue: days, overdue, risk: !overdue ? 'low' : ratio >= 1.5 ? 'high' : 'medium' };
  }).sort((a, b) => b.balance - a.balance);

  const draftTotal = sum(orders.filter(o => o.status === 'draft'), o => o.total);
  const duesSoon = sum(suppliers.filter(s => s.amount_due > 0 && s.due_in_days != null && s.due_in_days <= 7), s => s.amount_due);
  const duesTotal = sum(suppliers, s => s.amount_due);
  const receivables = sum(customers, c => c.balance);
  const overdueList = customers.filter(c => c.overdue);
  const overdueTotal = sum(overdueList, c => c.balance);
  const cash = Number(store.cash_available) || 0;
  const committed = duesSoon + (Number(store.upcoming_expenses) || 0) + (Number(store.operating_buffer) || 0) + draftTotal;
  const safeToSpend = Math.max(0, cash - committed);
  const savings = computeSavings(products, raw.supplier_prices, supplierById);
  const savingsTotal = sum(savings, s => s.monthly_saving);
  const plan = orderPlan(products, safeToSpend);

  // Months: current and the five before it.
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.parse(t.slice(0, 7) + '-01T00:00:00Z'));
    d.setUTCMonth(d.getUTCMonth() - i);
    months.push(monthReport(d.toISOString().slice(0, 7), sales, raw.transactions, productById, t));
  }
  const thisMonth = months[months.length - 1];
  const lastMonth = months[months.length - 2];
  const lastMonthSamePeriod = sum(sales.filter(s => monthOf(s.date) === lastMonth.month && Number(s.date.slice(8, 10)) <= thisMonth.days_elapsed), s => s.total);
  const salesChange = lastMonthSamePeriod ? Math.round(((thisMonth.revenue - lastMonthSamePeriod) / lastMonthSamePeriod) * 1000) / 10 : 0;

  // Last 4 weeks of money in (sales) and money out (all expenses).
  const weeks = [];
  for (let w = 3; w >= 0; w--) {
    const end = addDays(t, -7 * w + 1);
    const start = addDays(end, -7);
    weeks.push({
      label: new Date(Date.parse(start + 'T00:00:00Z')).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
      income: Math.round(sum(sales.filter(s => s.date >= start && s.date < end), s => s.total)),
      expenses: Math.round(sum(raw.transactions.filter(x => x.type === 'expense' && x.date >= start && x.date < end), x => x.amount))
    });
  }

  const needOrder = products.filter(p => p.status === 'reorder' || p.status === 'out');
  const slow = products.filter(p => p.status === 'slow');
  const reserve = (Number(store.upcoming_expenses) || 0) + (Number(store.operating_buffer) || 0);
  const scores = {
    cash: Math.round(clamp(reserve ? (safeToSpend / reserve) * 100 : 100)),
    stock: Math.round(products.length ? clamp(100 - (needOrder.length * 100 + slow.length * 40 + products.filter(p => p.at_risk_qty > 0).length * 40) / products.length) : 100),
    collections: Math.round(receivables ? clamp(100 - (overdueTotal / receivables) * 100) : 100),
    profit: Math.round(clamp(lastMonth.revenue ? 50 + (lastMonth.net_profit / lastMonth.revenue) * 500 : 50))
  };
  const health = Math.round(scores.cash * 0.3 + scores.stock * 0.25 + scores.collections * 0.2 + scores.profit * 0.25);

  const fastSellers = products.filter(p => p.daily_sales > 0).sort((a, b) => b.daily_sales * b.selling_price - a.daily_sales * a.selling_price).slice(0, 8)
    .map(p => ({ id: p.id, name: p.name, unit: p.unit, category: p.category, image_url: p.image_url || null, daily_sales: p.daily_sales, sold_7d: p.sold_7d, trend_pct: p.trend_pct, revenue_30d: p.revenue_30d, status: p.status }));
  const expiring = products.filter(p => p.expired_qty > 0 || p.expiring_qty > 0)
    .map(p => ({ id: p.id, name: p.name, unit: p.unit, category: p.category, image_url: p.image_url || null, next_expiry: p.next_expiry, days_left: p.next_expiry ? daysBetween(t, p.next_expiry) : null, expired_qty: p.expired_qty, expiring_qty: p.expiring_qty, at_risk_qty: p.at_risk_qty, value_at_risk: Math.round(p.at_risk_qty * p.unit_cost) }))
    .sort((a, b) => (a.days_left ?? 99) - (b.days_left ?? 99));

  const network = raw.network || { incoming: [], outgoing: [] };
  const alerts = buildAlerts({ products, suppliers, customers, expiring, network, t });

  return {
    today: t,
    store,
    metrics: {
      cash_available: cash,
      safe_to_spend: safeToSpend,
      safe_to_order: plan.total,
      committed,
      split: { supplier_dues_soon: duesSoon, upcoming_expenses: Number(store.upcoming_expenses) || 0, operating_buffer: Number(store.operating_buffer) || 0, draft_orders: draftTotal, safe_to_spend: safeToSpend },
      supplier_dues_total: duesTotal,
      receivables,
      overdue_total: overdueTotal,
      overdue_count: overdueList.length,
      reorder_count: needOrder.length,
      watch_count: products.filter(p => p.status === 'watch').length,
      slow_count: slow.length,
      expiring_count: expiring.length,
      value_at_risk: sum(expiring, e => e.value_at_risk),
      reorder_cost: Math.round(sum(needOrder, p => p.suggested_qty * p.unit_cost)),
      savings_total: savingsTotal,
      health,
      scores,
      net_position: Math.round(cash + receivables - duesTotal),
      month_revenue: thisMonth.revenue,
      month_net: thisMonth.net_profit,
      sales_change_percent: salesChange,
      today_sales: Math.round(sum(sales.filter(s => s.date === t), s => s.total)),
      today_bills: sales.filter(s => s.date === t && !s.summary).length
    },
    months,
    weeks,
    plan,
    alerts,
    fast_sellers: fastSellers,
    expiring,
    products,
    offers: sellerOffers(products, raw.supplier_prices, supplierById),
    suppliers,
    savings,
    customers,
    orders,
    network,
    recent_sales: sales.filter(s => !s.summary).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 15),
    reminders: [...raw.reminders].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 60),
    transactions: [...raw.transactions].sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.created_at).localeCompare(String(a.created_at))).slice(0, 80),
    archives: (raw.archives || []).filter(a => !a.restored_at && ['product', 'customer', 'shop'].includes(a.kind))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 50).map(({ id, kind, label, created_at }) => ({ id, kind, label, created_at })),
    imports: [...raw.import_history].sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 10)
  };
}

function buildAlerts({ products, suppliers, customers, expiring, network, t }) {
  const alerts = [];
  const add = (level, kind, target, title, detail, link) => alerts.push({ id: `${kind}:${target}`, level, kind, title, detail, link });
  for (const p of products) {
    if (p.status === 'out') add('critical', 'out', p.id, `${p.name} is out of stock`, `Sells about ${p.daily_sales} a day. Order ${p.suggested_qty} now.`, `#/product/${p.id}`);
    else if (p.status === 'reorder') add('warning', 'reorder', p.id, `${p.name} hit its reorder point`, `${p.stock} left (reorder at ${p.reorder_point}), about ${p.cover_days} days. Suggested order: ${p.suggested_qty}.`, `#/product/${p.id}`);
  }
  for (const e of expiring) {
    if (e.expired_qty > 0) add('critical', 'expired', e.id, `${e.expired_qty} × ${e.name} expired`, 'Remove from the shelf and write it off.', `#/product/${e.id}`);
    else if (e.days_left != null && e.days_left <= 7) add(e.days_left <= 2 ? 'critical' : 'warning', 'expiring', e.id, `${e.name} expires ${e.days_left === 0 ? 'today' : e.days_left === 1 ? 'tomorrow' : `in ${e.days_left} days`}`, e.at_risk_qty > 0 ? `About ${e.at_risk_qty} may not sell in time (${inr(e.value_at_risk)}). Offer a discount or ask nearby shops.` : `${e.expiring_qty} units in that batch. Keep them at the front of the shelf.`, `#/product/${e.id}`);
  }
  for (const s of suppliers) {
    if (s.amount_due > 0 && s.due_in_days != null && s.due_in_days <= 2) add(s.due_in_days < 0 ? 'critical' : 'warning', 'due', s.id, `${inr(s.amount_due)} due to ${s.name} ${s.due_in_days < 0 ? `${-s.due_in_days} days ago` : s.due_in_days === 0 ? 'today' : s.due_in_days === 1 ? 'tomorrow' : `in ${s.due_in_days} days`}`, 'Pay on time to keep your credit terms.', '#/suppliers');
  }
  for (const c of customers.filter(c => c.risk === 'high')) add('info', 'collect', c.id, `Collect ${inr(c.balance)} from ${c.name}`, `${c.days_overdue} days pending; usually pays in ${c.usual_pay_days}.`, '#/khata');
  for (const r of network.incoming.filter(r => r.status === 'pending')) add('info', 'request', r.id, `${r.from_store_name} asks for ${r.quantity} × ${r.product_name}`, 'Accept or decline in Shop network.', '#/network');
  const order = { critical: 0, warning: 1, info: 2 };
  return alerts.sort((a, b) => order[a.level] - order[b.level]);
}

// Rule-based brief, used when no AI key is set or the AI call fails.
export function rulesBrief(snap) {
  const m = snap.metrics;
  const actions = [];
  if (snap.plan.items.length) actions.push({ kind: 'order', target_id: snap.plan.items[0].product_id, title: `Order ${snap.plan.items.length} items for ${inr(snap.plan.total)}`, detail: `That is the safe amount to order today. Most urgent: ${snap.plan.items.slice(0, 3).map(i => i.name).join(', ')}.` });
  const exp = snap.expiring.find(e => e.at_risk_qty > 0 || e.expired_qty > 0);
  if (exp) actions.push({ kind: 'stock', target_id: exp.id, title: `Clear ${exp.name} before it expires`, detail: exp.expired_qty ? `${exp.expired_qty} already expired. Write them off.` : `About ${exp.at_risk_qty} may go unsold (${inr(exp.value_at_risk)}). Discount or offer to nearby shops.` });
  const topDebtor = snap.customers.find(c => c.overdue);
  if (topDebtor) actions.push({ kind: 'collect', target_id: topDebtor.id, title: `Collect ${inr(topDebtor.balance)} from ${topDebtor.name}`, detail: `${topDebtor.days_overdue} days pending; they usually pay in ${topDebtor.usual_pay_days}.` });
  if (snap.savings[0]) actions.push({ kind: 'supplier', target_id: snap.savings[0].product_id, title: `Buy ${snap.savings[0].product_name} from ${snap.savings[0].better_supplier}`, detail: `${inr(snap.savings[0].better_price)} instead of ${inr(snap.savings[0].current_price)} saves about ${inr(snap.savings[0].monthly_saving)} a month.` });
  const headline = snap.plan.deferred.length
    ? `You can safely order ${inr(snap.plan.total)} today; ${snap.plan.deferred.length} restocks wait for more cash.`
    : `You can safely order everything you need today (${inr(snap.plan.total)}), with ${inr(m.safe_to_spend - snap.plan.total)} to spare.`;
  return { headline, actions: actions.slice(0, 4) };
}

// Deterministic random numbers so the sample shop looks the same every time.
function prng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6D2B79F5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

// Turn the seed template into rows for a new store, with fresh ids so stores never collide.
export function seedRows(seed, storeId) {
  const idMap = new Map();
  const id = old => {
    if (old == null) return old;
    if (!idMap.has(old)) idMap.set(old, randomUUID());
    return idMap.get(old);
  };
  const t = today();
  const now = Date.now();
  const stamp = i => new Date(now - i * 1000).toISOString();
  const monthStart = back => { const d = new Date(Date.parse(t.slice(0, 7) + '-01T00:00:00Z')); d.setUTCMonth(d.getUTCMonth() - back); return d.toISOString().slice(0, 10); };
  const resolveDate = token => {
    const m = /^m(\d)-(\d{2})$/.exec(token || '');
    if (!m) return token;
    const d = monthStart(Number(m[1])).slice(0, 8) + m[2];
    return d > t ? null : d;
  };
  const base = (r, i) => ({ id: id(r.id), store_id: storeId, created_at: stamp(i) });

  const products = seed.products.map((p, i) => {
    const { batches, ...rest } = p;
    return { ...rest, ...base(p, i), supplier_id: id(p.supplier_id), image_url: null };
  });
  const batches = [];
  seed.products.forEach(p => (p.batches || []).forEach(([qty, days], i) => batches.push({ id: randomUUID(), store_id: storeId, product_id: id(p.id), quantity: qty, expiry_date: addDays(t, days), received_at: addDays(t, -2 - i), created_at: stamp(i) })));

  // 60 days of sales history, one summary row per day.
  const rand = prng(42);
  const sales = [];
  const istHour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date()));
  for (let back = 60; back >= 0; back--) {
    const date = addDays(t, -back);
    const dow = new Date(Date.parse(date + 'T00:00:00Z')).getUTCDay();
    const wf = dow === 0 ? 1.2 : dow === 6 ? 1.1 : 0.97;
    const trend = back > 30 ? 0.92 : 1;
    const dayPart = back === 0 ? clamp((istHour - 8) / 14, 0, 1) : 1;
    if (!dayPart) continue;
    const items = [];
    for (const p of seed.products) {
      const qty = Math.round(p.daily_sales * wf * trend * dayPart * (0.75 + rand() * 0.5));
      if (qty > 0) items.push({ product_id: id(p.id), qty, price: p.selling_price, cost: p.unit_cost });
    }
    const total = round2(sum(items, x => x.qty * x.price));
    sales.push({
      id: randomUUID(), store_id: storeId, date, created_at: new Date(Date.parse(date + 'T15:30:00Z')).toISOString(), items,
      total, cost_total: round2(sum(items, x => x.qty * x.cost)),
      upi_amount: round2(total * 0.55), cash_amount: round2(total * 0.3), credit_amount: round2(total * 0.15),
      customer_id: null, summary: true, note: 'Day total (sample data)'
    });
  }

  return {
    store: seed.store,
    suppliers: seed.suppliers.map((s, i) => {
      const { due_in_days, ...rest } = s;
      return { ...rest, ...base(s, i), due_date: due_in_days != null ? addDays(t, due_in_days) : null };
    }),
    products,
    batches,
    sales,
    supplier_prices: seed.supplier_prices.map((r, i) => ({ ...r, ...base(r, i), product_id: id(r.product_id), supplier_id: id(r.supplier_id) })),
    customers: seed.customers.map((c, i) => {
      const { days_overdue, ...rest } = c;
      return { ...rest, ...base(c, i), credit_since: c.balance > 0 ? addDays(t, -days_overdue) : null };
    }),
    orders: seed.orders.map((o, i) => ({ ...o, ...base(o, i), product_id: id(o.product_id), supplier_id: id(o.supplier_id) })),
    transactions: seed.transactions.map((r, i) => ({ ...r, ...base(r, i), date: resolveDate(r.date) })).filter(r => r.date)
  };
}

export function emptyFinancials() {
  return { cash_available: 0, upcoming_expenses: 0, operating_buffer: 0 };
}

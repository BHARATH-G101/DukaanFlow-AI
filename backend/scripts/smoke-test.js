// End-to-end API check against a running local server (demo sign-in must be available).
// Run: node scripts/smoke-test.js [baseUrl]
const BASE = (process.argv[2] || 'http://localhost:4173') + '/api';
let cookie = '';
let failures = 0;

async function call(path, { method = 'GET', body, expect = 200 } = {}) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', cookie },
    body: body ? JSON.stringify(body) : undefined
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  const ok = Array.isArray(expect) ? expect.includes(res.status) : res.status === expect;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${method} ${path} -> ${res.status}${ok ? '' : ' ' + JSON.stringify(data).slice(0, 300)}`);
  if (!ok) failures++;
  return data;
}
const check = (label, cond, extra = '') => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${label}${extra ? ' ' + extra : ''}`); if (!cond) failures++; };

const email = `smoke${Date.now()}@test.local`;
await call('/auth/dev', { method: 'POST', body: { name: 'Smoke Tester', email } });
let { snapshot: s } = await call('/stores', { method: 'POST', body: { name: 'Smoke Store', city: 'Bengaluru', lat: 12.97, lng: 77.59, sample: true }, expect: 201 });
const m = s.metrics;
const month = s.months.at(-1);
const prev = s.months.at(-2);
console.log('     safe_to_spend', m.safe_to_spend, 'safe_to_order', m.safe_to_order, 'health', m.health, 'reorder', m.reorder_count, 'expiring', m.expiring_count);
console.log('     this month', month.label, 'rev', month.revenue, 'gross', month.gross_profit, 'exp', month.expense_total, 'net', month.net_profit, 'proj', month.projected_net);
console.log('     last month', prev.label, 'rev', prev.revenue, 'net', prev.net_profit);
console.log('     alerts', s.alerts.length, s.alerts.slice(0, 4).map(a => a.title).join(' | '));
console.log('     plan', s.plan.items.map(i => `${i.qty}x${i.name}`).join(', '), '| deferred', s.plan.deferred.length);
check('products seeded', s.products.length === 33);
check('velocity from sales', s.products.every(p => p.velocity_source === 'sales'));
check('plan within budget', s.plan.total <= m.safe_to_spend);
check('previous month has revenue', prev.revenue > 0);

const milk = s.products.find(p => p.name.startsWith('Amul Cow Milk'));
const parle = s.products.find(p => p.name.startsWith('Parle-G'));
const cust = s.customers[0];

// Sell
let r = await call('/sales', { method: 'POST', body: { items: [{ product_id: parle.id, qty: 3 }, { product_id: milk.id, qty: 2 }], payment: 'upi' }, expect: 201 });
check('stock down after sale', r.snapshot.products.find(p => p.id === parle.id).stock === parle.stock - 3);
check('cash up after sale', r.snapshot.metrics.cash_available === m.cash_available + 3 * parle.selling_price + 2 * milk.selling_price);
await call('/sales', { method: 'POST', body: { items: [{ product_id: parle.id, qty: 1 }], payment: 'credit', customer_id: cust.id }, expect: 201 });
await call('/sales', { method: 'POST', body: { items: [{ product_id: milk.id, qty: 999 }], payment: 'cash' }, expect: 409 });

// Cart purchase
r = await call('/purchase', { method: 'POST', body: { items: s.plan.items.slice(0, 3).map(i => ({ product_id: i.product_id, supplier_id: i.supplier_id, quantity: i.qty })) }, expect: 201 });
check('purchase orders returned', r.pos?.length >= 1, r.pos?.map(p => p.supplier_name).join(', '));
const placed = r.snapshot.orders.find(o => o.status === 'placed');
r = await call(`/orders/${placed.id}/advance`, { method: 'POST', body: { expiry_date: '2027-03-01' } });
check('received adds batch', r.snapshot.products.find(p => p.id === placed.product_id).batches.some(b => b.expiry_date === '2027-03-01'));
await call(`/orders/${placed.id}/message`);

// Expiry write-off
const exp = r.snapshot.expiring[0];
if (exp) {
  const prod = r.snapshot.products.find(p => p.id === exp.id);
  r = await call(`/products/${prod.id}/writeoff`, { method: 'POST', body: { batch_id: prod.batches[0].id, reason: 'expired' } });
  check('wastage recorded', r.snapshot.months.at(-1).wastage > month.wastage);
}

// Network
const dahi = s.products.find(p => p.name.includes('Dahi'));
const found = await call(`/network/search?product_id=${dahi.id}`);
check('network finds neighbours', found.results.length > 0, found.results.map(x => `${x.store_name}:${x.available}`).join(', '));
check('network shows only that item', found.results.every(x => x.product_name.includes('Dahi')));
if (found.results[0]) {
  const before = (await call('/snapshot')).products.find(p => p.id === dahi.id).stock;
  r = await call('/network/requests', { method: 'POST', body: { to_store_id: found.results[0].store_id, to_product_id: found.results[0].product_id, product_id: dahi.id, quantity: Math.min(2, found.results[0].available) }, expect: 201 });
  const req = r.snapshot.network.outgoing[0];
  check('demo shop auto-accepts', req.status === 'accepted');
  r = await call(`/network/requests/${req.id}/complete`, { method: 'POST', body: {} });
  check('received from shop adds stock', r.snapshot.products.find(p => p.id === dahi.id).stock === before + req.quantity);
}

// AI (rules fallback without keys)
const a = await call('/ai/ask', { method: 'POST', body: { question: 'What should I order today?' } });
console.log('     ask:', a.source, a.answer.slice(0, 160).replace(/\n/g, ' / '));
const rep = await call('/ai/report', { method: 'POST', body: { month: month.month } });
console.log('     report:', rep.source, rep.text.slice(0, 120).replace(/\n/g, ' / '));
await call('/ai/brief');

// Admin endpoints must refuse a merchant
await call('/admin/overview', { expect: 403 });

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);

// End-to-end API check against a running local server (creates test accounts; use a test database).
// Run: node scripts/smoke-test.js [baseUrl]
const ADMIN = process.env.ADMIN_EMAILS || 'g3651078@gmail.com';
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
const password = 'smoke-pass-2026';
await call('/me', { expect: 401 });
await call('/auth/signup', { method: 'POST', body: { name: 'Weak', login: email, password: 'short' }, expect: 400 });
await call('/auth/signup', { method: 'POST', body: { name: 'Fake Admin', login: ADMIN, password }, expect: 403 });
const signup = await call('/auth/signup', { method: 'POST', body: { name: 'Smoke Tester', login: email, password }, expect: 201 });
check('no password data sent to the browser', !/hash/i.test(JSON.stringify(signup)));
await call('/auth/signup', { method: 'POST', body: { name: 'Twice', login: email.toUpperCase(), password }, expect: 409 });
await call('/auth/login', { method: 'POST', body: { login: email, password: 'wrong-password' }, expect: 401 });
const phone = '9' + String(Date.now()).slice(-9);
await call('/auth/signup', { method: 'POST', body: { name: 'Phone User', login: phone, password }, expect: 201 });
await call('/auth/login', { method: 'POST', body: { login: `+91 ${phone.slice(0, 5)} ${phone.slice(5)}`, password } });
const recovered = await call('/auth/recover', { method: 'POST', body: { login: email, code: signup.recovery_code, password: password + 'x' } });
check('a new recovery code replaces the used one', recovered.recovery_code && recovered.recovery_code !== signup.recovery_code);
await call('/auth/recover', { method: 'POST', body: { login: email, code: signup.recovery_code, password }, expect: 401 });
await call('/auth/login', { method: 'POST', body: { login: email, password }, expect: 401 });
await call('/auth/login', { method: 'POST', body: { login: email, password: password + 'x' } });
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

// Nothing is erased: removed things come back exactly as they were
const before = await call('/snapshot');
const gone = before.products.find(p => p.batches.length);
r = await call(`/products/${gone.id}`, { method: 'DELETE' });
check('removed product leaves the stock list', !r.snapshot.products.some(p => p.id === gone.id));
check('reports keep the removed product\'s name', !JSON.stringify(r.snapshot.months).includes('Removed product'));
r = await call(`/archives/${r.snapshot.archives[0].id}/restore`, { method: 'POST' });
const back = r.snapshot.products.find(p => p.id === gone.id);
check('product and batches come back', back?.stock === gone.stock && back.batches.length === gone.batches.length);
r = await call('/store/reset', { method: 'POST', body: { sample: false } });
check('fresh start is empty', r.snapshot.products.length === 0 && r.snapshot.metrics.cash_available === 0);
r = await call(`/archives/${r.snapshot.archives[0].id}/restore`, { method: 'POST' });
check('whole shop comes back', r.snapshot.products.length === before.products.length && r.snapshot.customers.length === before.customers.length
  && r.snapshot.metrics.cash_available === before.metrics.cash_available && r.snapshot.months.at(-1).revenue === before.months.at(-1).revenue);
const backup = await call('/backup');
check('backup has every sale', backup.sales.length >= 60 && backup.products.length >= 33 && !/password|hash/i.test(JSON.stringify(Object.keys(backup))));

// Demo data: a separate shop that stays on until it is turned off
const own = await call('/snapshot');
const login = { login: email, password: password + 'x' };
check('demo data is off by default', (await call('/auth/login', { method: 'POST', body: login })).user.use_demo === false);
await call('/auth/login', { method: 'POST', body: { ...login, use_demo: 'on' } });
const demo = await call('/snapshot');
check('demo shop is separate and full', demo.store.id !== own.store.id && demo.products.length === 33 && demo.metrics.month_revenue > 0);
check('demo stays on at the next sign-in', (await call('/auth/login', { method: 'POST', body: login })).user.use_demo === true);
check('demo sees only demo neighbours', (await call('/network/search?q=amul')).results.every(x => x.is_demo));
await call('/account/demo', { method: 'POST', body: { on: false } });
const ownAgain = await call('/snapshot');
check('own shop is untouched by demo use', ownAgain.store.id === own.store.id && ownAgain.metrics.cash_available === own.metrics.cash_available);
check('demo stays off once turned off', (await call('/auth/login', { method: 'POST', body: login })).user.use_demo === false);
r = await call('/products', { method: 'POST', body: { name: 'Picture Test', stock: 1, unit_cost: 5, selling_price: 8, image_url: 'art:milk-e9f1ff' }, expect: 201 });
check('picked picture is saved with the product', r.snapshot.products.find(p => p.id === r.id).image_url === 'art:milk-e9f1ff');

// AI (rules fallback without keys)
const a = await call('/ai/ask', { method: 'POST', body: { question: 'What should I order today?' } });
console.log('     ask:', a.source, a.answer.slice(0, 160).replace(/\n/g, ' / '));
const rep = await call('/ai/report', { method: 'POST', body: { month: month.month } });
console.log('     report:', rep.source, rep.text.slice(0, 120).replace(/\n/g, ' / '));
await call('/ai/brief');

// Admin endpoints must refuse a merchant
await call('/admin/overview', { expect: 403 });
await call('/admin/owners', { method: 'POST', body: { name: 'Nope', email: 'nope@test.local' }, expect: 403 });

// Admin page (needs ADMIN_PASSWORD, the same value the server was started with)
if (process.env.ADMIN_PASSWORD) {
  const n = Date.now();
  await call('/auth/login', { method: 'POST', body: { login: ADMIN, password: process.env.ADMIN_PASSWORD } });
  const admin = cookie;
  await call('/snapshot', { expect: 409 });
  let o = await call('/admin/owners', { method: 'POST', body: { name: 'New Owner', email: `owner${n}@test.local`, phone: '', password: 'given-by-admin' }, expect: 201 });
  await call('/admin/owners', { method: 'POST', body: { name: 'Same', email: `owner${n}@test.local` }, expect: 409 });
  await call('/admin/owners', { method: 'POST', body: { name: 'No login' }, expect: 400 });
  await call('/auth/login', { method: 'POST', body: { login: `owner${n}@test.local`, password: 'given-by-admin' } });
  await call('/stores', { method: 'POST', body: { name: 'Too early' }, expect: 403 });
  await call('/account/password', { method: 'POST', body: { current: 'given-by-admin', password: 'my-own-password' } });
  await call('/stores', { method: 'POST', body: { name: 'Owner Shop' }, expect: 201 });
  const owner = cookie;
  cookie = admin;
  o = await call(`/admin/owners/${o.user.id}`, { method: 'PATCH', body: { name: 'Renamed', email: `renamed${n}@test.local`, shop: { name: 'Renamed Shop', city: 'Mysuru' } } });
  const view = await call('/admin/overview');
  check('admin edits reach the shop', view.stores.some(x => x.name === 'Renamed Shop' && x.city === 'Mysuru') && view.users.some(x => x.email === `renamed${n}@test.local`));
  check('admin never receives password data', !/hash/i.test(JSON.stringify(view)));
  o = await call(`/admin/owners/${o.user.id}`, { method: 'PATCH', body: { generate_password: true } });
  cookie = owner;
  await call('/me', { expect: 401 });
  await call('/auth/login', { method: 'POST', body: { login: `renamed${n}@test.local`, password: 'my-own-password' }, expect: 401 });
  await call('/auth/login', { method: 'POST', body: { login: `renamed${n}@test.local`, password: o.password } });
  cookie = admin;
  await call(`/admin/owners/${o.user.id}`, { method: 'PATCH', body: { status: 'blocked' } });
  await call('/auth/login', { method: 'POST', body: { login: `renamed${n}@test.local`, password: o.password }, expect: 403 });
}

console.log(failures ? `\n${failures} check(s) failed` : '\nAll checks passed');
process.exit(failures ? 1 : 0);

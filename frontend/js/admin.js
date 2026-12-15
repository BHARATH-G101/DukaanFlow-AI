// The admin page: shop owners and their accounts. Separate from the shop app.
import { state, $, esc, inr, ago, initials, api, toast, openModal, confirmDialog, clearCache, makeMap, dotIcon, setAuthLostHandler, I } from './lib.js';
import { passwordField, showOnce, openAccount } from './account.js';

const root = $('#root');
let data = null;
let query = '';
setAuthLostHandler(() => location.replace('/'));

async function boot() {
  try {
    state.user = (await api('/me')).user;
    if (state.user.role !== 'admin' || state.user.must_change_password) return location.replace('/');
    renderShell();
    await load();
  } catch (e) {
    if (e.status === 401) return;
    root.innerHTML = `<div class="onboard"><div class="onboard-card"><h2>The admin page could not open</h2><p class="muted">${esc(e.message)}</p><div><a class="btn btn-primary" href="/admin">Try again</a></div></div></div>`;
  }
}
async function load() {
  data = await api('/admin/overview');
  renderPage();
}

const loginOf = u => [u.email, u.phone].filter(Boolean).join(' · ');
const shopOf = u => data.stores.find(s => s.id === u.own_store_id);
const owners = () => data.users.filter(u => u.role !== 'admin');

function renderShell() {
  root.innerHTML = `
  <header class="admin-top">
    <span class="brand"><img src="/icons/icon.svg" alt="">DukaanFlow admin</span>
    <div class="admin-top-actions">
      ${state.user.store_id ? '<a class="btn btn-sm" href="/">My shop</a>' : ''}
      <button class="btn btn-sm" data-action="account">${I.user} My account</button>
      <button class="btn btn-sm" data-action="logout">${I.logout} Sign out</button>
    </div>
  </header>
  <main class="view" id="view"><div class="skel" style="width:60%"></div></main>`;
}

function rowsHTML() {
  const q = query.trim().toLowerCase();
  const list = owners().filter(u => !q || `${u.name} ${loginOf(u)} ${shopOf(u)?.name || ''} ${shopOf(u)?.city || ''}`.toLowerCase().includes(q));
  if (!list.length) return `<tr><td colspan="5"><div class="empty"><p>${owners().length ? 'No owner matches that search.' : 'No owners yet. Add the first one.'}</p></div></td></tr>`;
  return list.map(u => {
    const s = shopOf(u);
    return `<tr>
      <td><div class="owner-cell"><span class="avatar">${esc(initials(u.name))}</span><div><b>${esc(u.name)}</b><div class="dim">${esc(u.email || '')}${u.email && u.phone ? '<br>' : ''}${esc(u.phone || '')}</div></div></div></td>
      <td>${s ? `<b>${esc(s.name)}</b><div class="dim">${esc(s.city || 'No city')}, ${inr(s.month_revenue)} sales this month</div>` : '<span class="dim">Not set up yet</span>'}</td>
      <td class="hide-sm">${ago(u.last_login_at)}</td>
      <td>${u.status === 'blocked' ? '<span class="tag tag-bad">Blocked</span>' : u.must_change_password ? '<span class="tag tag-warn">New password pending</span>' : '<span class="tag tag-good">Active</span>'}</td>
      <td class="right"><div class="view-actions" style="justify-content:flex-end"><button class="btn btn-sm btn-quiet" data-action="edit" data-id="${u.id}">${I.edit} Edit</button><button class="btn btn-sm btn-ghost" data-action="password" data-id="${u.id}">Set password</button></div></td>
    </tr>`;
  }).join('');
}

function renderPage() {
  const t = data.totals;
  $('#view').innerHTML = `
    <div class="view-head"><div><h1>Shop owners</h1><p class="muted">Add owners, change their details and give them a new password.</p></div>
      <div class="view-actions"><button class="btn btn-primary" data-action="add">${I.plus} Add owner</button></div></div>
    <div class="stats">
      <div class="stat"><b>${owners().length}</b><span>Owners</span></div>
      <div class="stat"><b>${t.stores}</b><span>Shops set up</span></div>
      <div class="stat"><b>${owners().filter(u => u.status === 'blocked').length}</b><span>Blocked</span></div>
      <div class="stat"><b>${inr(t.revenue)}</b><span>Sales this month, all shops</span></div>
    </div>
    <section class="panel">
      <div class="toolbar"><input class="input" type="search" id="q" placeholder="Search name, email, phone or shop" aria-label="Search owners" value="${esc(query)}"></div>
      <div class="table-wrap"><table class="table owners"><thead><tr><th>Owner</th><th>Shop</th><th class="hide-sm">Last sign-in</th><th>Status</th><th></th></tr></thead><tbody id="ownerRows">${rowsHTML()}</tbody></table></div>
      <p class="dim" style="font-size:13px;margin-top:12px">Passwords are stored scrambled and cannot be read back by anyone. If an owner forgets theirs, set a new one.</p>
    </section>
    <section class="panel mt"><div class="panel-head"><div><h2>Shop locations</h2><p class="muted">Red pins have a business health under 40</p></div></div><div class="map tall" id="map"></div></section>`;
  $('#q').addEventListener('input', e => { query = e.target.value; $('#ownerRows').innerHTML = rowsHTML(); });
  drawMap();
}
async function drawMap() {
  const box = $('#map');
  try {
    const { L, map } = await makeMap(box, { zoom: 5, lat: 20.6, lng: 78.9 });
    const pts = data.stores.filter(s => !s.is_demo && s.lat != null);
    pts.forEach(s => L.marker([s.lat, s.lng], { icon: dotIcon(L, s.health < 40 ? 'bad' : '') }).addTo(map).bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.owner_name)}<br>Health ${s.health}`));
    if (pts.length === 1) map.setView([pts[0].lat, pts[0].lng], 13);
    if (pts.length > 1) map.fitBounds(pts.map(s => [s.lat, s.lng]), { padding: [30, 30] });
  } catch { box.innerHTML = '<div class="empty"><p>The map could not load.</p></div>'; }
}

const loginFields = (u = {}) => `
  <label class="field" style="grid-column:1/-1"><span>Owner name</span><input class="input" name="name" value="${esc(u.name)}" maxlength="60" required></label>
  <label class="field"><span>Email</span><input class="input" name="email" type="email" value="${esc(u.email)}" maxlength="120" autocomplete="off"></label>
  <label class="field"><span>Phone number</span><input class="input" name="phone" value="${esc(u.phone)}" maxlength="20" inputmode="tel" autocomplete="off" placeholder="98xxxxxxxx"></label>`;
const mustChange = '<label class="check"><input type="checkbox" name="must_change_password" checked><span>Ask them to choose their own password when they sign in</span></label>';
const handOver = (user, password) => showOnce({
  title: `Password for ${user.name}`, intro: 'Give this to the owner now. It cannot be shown again, but you can always set a new one.',
  rows: [['Login', loginOf(user)], ['Password', password]], done: 'Done'
});

const actions = {
  account: openAccount,
  async logout() { await api('/auth/logout', { method: 'POST' }); clearCache(); location.replace('/'); },
  async add() {
    let made = null;
    await openModal({
      title: 'Add owner', intro: 'Enter an email, a phone number, or both. They set up their shop the first time they sign in.', submit: 'Add owner',
      body: `<div class="grid-2">${loginFields()}</div>${passwordField('password', 'Password', { required: false, hint: 'Leave empty to create one automatically.' })}${mustChange}`,
      onSubmit: async v => { made = await api('/admin/owners', { method: 'POST', body: v }); }
    });
    if (!made) return;
    toast(made.message);
    await load();
    await handOver(made.user, made.password);
  },
  async edit(el) {
    const u = data.users.find(x => x.id === el.dataset.id);
    const s = shopOf(u);
    const blocked = u.status === 'blocked';
    let toggle = false;
    const saved = await openModal({
      title: `Edit ${u.name}`, wide: true,
      body: `<div class="grid-2">${loginFields(u)}</div>
        ${s ? `<h3>Shop</h3><div class="grid-2">
          <label class="field"><span>Shop name</span><input class="input" name="shop_name" value="${esc(s.name)}" maxlength="80" required></label>
          <label class="field"><span>City</span><input class="input" name="shop_city" value="${esc(s.city)}" maxlength="60"></label>
          <label class="field"><span>Shop phone</span><input class="input" name="shop_phone" value="${esc(s.phone)}" maxlength="20" inputmode="tel"></label>
          <label class="field"><span>Address</span><input class="input" name="shop_address" value="${esc(s.address)}" maxlength="240"></label></div>` : '<p class="muted">This owner has not set up a shop yet.</p>'}
        <div><button type="button" class="btn btn-sm ${blocked ? 'btn-quiet' : 'btn-danger'}" id="toggleBlock">${blocked ? 'Unblock this owner' : 'Block this owner'}</button></div>`,
      onMount: (dlg, close) => $('#toggleBlock', dlg).addEventListener('click', () => { toggle = true; close(null); }),
      onSubmit: v => api(`/admin/owners/${u.id}`, { method: 'PATCH', body: { name: v.name, email: v.email, phone: v.phone, ...(s ? { shop: { name: v.shop_name, city: v.shop_city, phone: v.shop_phone, address: v.shop_address } } : {}) } })
    });
    if (toggle) {
      const ok = blocked || await confirmDialog({ title: `Block ${u.name}?`, message: 'They are signed out and cannot sign in until you unblock them. All their shop data is kept.', confirm: 'Block owner', danger: true });
      if (!ok) return;
      const r = await api(`/admin/owners/${u.id}`, { method: 'PATCH', body: { status: blocked ? 'active' : 'blocked' } });
      toast(`${r.user.name} is ${blocked ? 'unblocked' : 'blocked'}.`);
      return load();
    }
    if (saved) { toast(saved.message); await load(); }
  },
  async password(el) {
    const u = data.users.find(x => x.id === el.dataset.id);
    let r = null;
    await openModal({
      title: `Set a password for ${u.name}`, intro: 'Their old password stops working and they are signed out everywhere.', submit: 'Set password',
      body: passwordField('password', 'New password', { required: false, hint: 'Leave empty to create one automatically.' }) + mustChange,
      onSubmit: async v => { r = await api(`/admin/owners/${u.id}`, { method: 'PATCH', body: { password: v.password, generate_password: !v.password, must_change_password: v.must_change_password } }); }
    });
    if (!r) return;
    await load();
    await handOver(r.user, r.password);
  }
};
document.addEventListener('click', async e => {
  const el = e.target.closest('[data-action]');
  const fn = el && actions[el.dataset.action];
  if (!fn) return;
  e.preventDefault();
  try { await fn(el); } catch (err) { toast(err.message, { error: true }); }
});

boot();

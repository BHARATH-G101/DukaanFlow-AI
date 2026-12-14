import { state, $, $$, esc, inr, plural, initials, ago, api, mutate, toast, openModal, confirmDialog, refreshView, makeMap, dotIcon, getPosition, download, I } from '../lib.js';
import { S, empty, skeleton } from '../ui.js';

// ---------- IMPORT ----------
const TEMPLATES = {
  transactions: { head: 'date,description,amount,type,channel,category', sample: '2026-12-01,Shop rent,12000,expense,bank,rent\n2026-12-02,Khata collected,1500,income,upi,collection', help: 'type is income or expense; channel is upi, bank or cash; category is rent, salary, utilities, supplier, collection, wastage or other. Saved to the cash book; cash in hand is not changed.' },
  inventory: { head: 'product,stock,daily_sales,expiry_date', sample: 'Amul Cow Milk,40,18,2026-12-16\nParle-G Original Gluco Biscuits,90,12,2027-04-30', help: 'Use the product name or barcode from your Stock page. Updates the stock count, sales speed (optional) and expiry date (optional).' },
  receivables: { head: 'customer,balance,days_overdue', sample: 'Ramesh M.,1800,18\nNew Customer,500,2', help: 'Matches customers by name; new names are added to your khata.' }
};
let importType = 'transactions';
let importRows = null;
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const clean = rows.filter(r => r.some(c => c.trim()));
  if (clean.length < 2) throw new Error('The file needs a header row and at least one data row.');
  const alias = { productid: 'product', dailysales: 'daily_sales', customerid: 'customer', daysoverdue: 'days_overdue', expirydate: 'expiry_date', expiry: 'expiry_date' };
  const head = clean[0].map(h => { const k = h.trim().toLowerCase().replace(/\s+/g, '_'); return alias[k.replace(/_/g, '')] || k; });
  return clean.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}
function previewHTML() {
  if (!importRows) return '';
  const cols = Object.keys(importRows[0]);
  return `<div class="panel-head" style="margin-top:18px"><h3>${plural(importRows.length, 'row')} ready</h3><div class="view-actions"><button class="btn btn-ghost btn-sm" data-action="import-clear">Choose another file</button><button class="btn btn-primary btn-sm" data-action="import-run">Import ${plural(importRows.length, 'row')}</button></div></div>
    <div class="table-wrap"><table class="table"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${importRows.slice(0, 8).map(r => `<tr>${cols.map(c => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    ${importRows.length > 8 ? `<p class="dim" style="margin-top:8px">…and ${importRows.length - 8} more.</p>` : ''}`;
}
export const importView = {
  title: 'Import data',
  render() {
    const t = TEMPLATES[importType];
    return `
    <div class="view-head"><div><h1>Import data</h1><p class="muted">Bring in a bank or UPI statement, a stock count or your old khata from a CSV file.</p></div></div>
    <div class="layout-2">
      <section class="panel">
        <div class="segmented" role="group" aria-label="What are you importing">${[['transactions', 'Cash book'], ['inventory', 'Stock count'], ['receivables', 'Khata balances']].map(([v, l]) => `<button data-action="import-type" data-value="${v}" aria-pressed="${importType === v}">${l}</button>`).join('')}</div>
        <p class="muted" style="margin:14px 0">${t.help}</p>
        <label class="drop" id="drop">
          ${I.import}<b>Drop a CSV file here or tap to choose</b><span class="dim">Headers: ${esc(t.head)} · up to 500 rows</span>
          <input type="file" accept=".csv,text/csv" id="csvFile" class="sr-only">
        </label>
        <div id="preview">${previewHTML()}</div>
        <button class="btn btn-ghost btn-sm" data-action="import-template" style="margin-top:14px">${I.download} Download a sample file</button>
      </section>
      <section class="panel"><div class="panel-head"><h2>Recent imports</h2></div>
        <div class="rows">${S().imports.length ? S().imports.map(h => `<div class="row" style="grid-template-columns:1fr auto"><div><b>${plural(h.count, 'row')} · ${esc(h.type)}</b><div class="meta">${ago(h.created_at)}</div></div>${h.type === 'transactions' ? `<span class="money dim">+${inr(h.income)} / −${inr(h.expenses)}</span>` : ''}</div>`).join('') : empty('Nothing imported yet.')}</div>
      </section>
    </div>`;
  },
  mount(el) {
    const drop = $('#drop', el), input = $('#csvFile', el);
    const read = async file => {
      if (!file) return;
      if (file.size > 700_000) return toast('That file is over 700 KB. Split it into smaller files.', { error: true });
      try {
        importRows = parseCSV(await file.text());
        if (importRows.length > 500) { importRows = null; return toast('Import up to 500 rows at a time.', { error: true }); }
        $('#preview', el).innerHTML = previewHTML();
      } catch (e) { importRows = null; toast(e.message, { error: true }); }
    };
    input.addEventListener('change', () => read(input.files[0]));
    ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', e => read(e.dataTransfer.files[0]));
  }
};

// ---------- STORE & LOCATION ----------
export const storeView = {
  title: 'Store & location',
  render() {
    const st = S().store;
    const ai = state.config?.ai || {};
    const notif = 'Notification' in window ? Notification.permission : 'unsupported';
    return `
    <div class="view-head"><div><h1>Store & location</h1><p class="muted">Shop details, where you are, and how DukaanFlow runs.</p></div></div>
    <div class="layout-2">
      <form class="panel stack" id="storeForm" novalidate>
        <h2>Shop details</h2>
        <div class="grid-2">
          <label class="field"><span>Shop name</span><input class="input" name="name" value="${esc(st.name)}" required maxlength="80"></label>
          <label class="field"><span>Owner name</span><input class="input" name="owner_name" value="${esc(st.owner_name)}" maxlength="60"></label>
          <label class="field"><span>Phone / WhatsApp</span><input class="input" name="phone" value="${esc(st.phone)}" maxlength="20" inputmode="tel"><small>Shown to shops you trade with on the network.</small></label>
          <label class="field"><span>UPI ID</span><input class="input" name="upi_id" value="${esc(st.upi_id)}" maxlength="60" placeholder="shop@upi"><small>Added to payment reminders.</small></label>
          <label class="field"><span>City</span><input class="input" name="city" value="${esc(st.city)}" maxlength="60"></label>
          <label class="field"><span>Type of shop</span><input class="input" name="category" value="${esc(st.category)}" maxlength="60"></label>
        </div>
        <label class="field"><span>Address</span><input class="input" name="address" value="${esc(st.address)}" maxlength="240"></label>
        <div class="field"><span>Location</span><div class="map" id="storeMap"></div>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button type="button" class="btn btn-quiet btn-sm" id="detect">${I.pin} Use my current location</button><small id="coords">${st.lat != null ? `Pinned at ${Number(st.lat).toFixed(4)}, ${Number(st.lng).toFixed(4)}` : 'Drag the pin to your shop.'}</small>
          ${st.lat != null ? `<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${st.lat},${st.lng}">Open in Google Maps</a>` : ''}</div>
          <input type="hidden" name="lat" value="${st.lat ?? ''}"><input type="hidden" name="lng" value="${st.lng ?? ''}">
        </div>
        <label class="check"><input type="checkbox" name="network_opt_in" ${st.network_opt_in !== false ? 'checked' : ''}><span><b>Join the shop network</b><br><span class="muted">Nearby shops can ask you for an item you have extra of. They see only that item, your shop name, area and phone.</span></span></label>
        <div><button class="btn btn-primary">Save shop details</button></div>
      </form>
      <div class="stack">
        <section class="panel stack" style="gap:12px">
          <h2>Alerts on this phone</h2>
          <p class="muted">Get a notification when stock hits its reorder point, something is about to expire or a payment is due.</p>
          ${notif === 'granted' ? '<span class="tag tag-good">Phone alerts are on</span>' : notif === 'denied' ? '<p class="notice warn">Notifications are blocked. Allow them in your browser’s site settings.</p>' : notif === 'unsupported' ? '<p class="notice">This browser cannot show notifications.</p>' : `<button class="btn btn-primary" data-action="enable-notifications">${I.bell} Turn on phone alerts</button>`}
        </section>
        <section class="panel stack" style="gap:12px">
          <h2>Install the app</h2>
          <p class="muted">DukaanFlow works like a phone app: full screen, and it opens instantly from your home screen.</p>
          <button class="btn btn-primary" data-action="install" ${state.installPrompt ? '' : 'hidden'}>${I.install} Install DukaanFlow</button>
          <p class="notice" ${state.installPrompt ? 'hidden' : ''}>On Android Chrome: open the menu (⋮) and choose <b>Install app</b>. On iPhone Safari: tap Share, then <b>Add to Home Screen</b>.</p>
        </section>
        <section class="panel stack" style="gap:10px">
          <h2>How DukaanFlow runs</h2>
          <div class="rows">
            <div class="row" style="grid-template-columns:1fr auto"><span>Chat answers (Groq)</span>${ai.groq ? '<span class="tag tag-good">On</span>' : '<span class="tag">Not set</span>'}</div>
            <div class="row" style="grid-template-columns:1fr auto"><span>Brief, reports & reminders (Gemini)</span>${ai.gemini ? '<span class="tag tag-good">On</span>' : '<span class="tag">Not set</span>'}</div>
            <div class="row" style="grid-template-columns:1fr auto"><span>Database</span><span class="tag ${state.config?.storage === 'supabase' ? 'tag-good' : 'tag-warn'}">${state.config?.storage === 'supabase' ? 'Supabase' : 'Local file'}</span></div>
          </div>
        </section>
        <section class="panel stack" style="gap:12px">
          <h2>Reset shop data</h2>
          <p class="muted">Replaces all products, sales, khata, suppliers, orders and entries for this shop. Shop details and location stay.</p>
          <div class="view-actions"><button class="btn btn-ghost" data-action="reset" data-sample="1">Reload sample data</button><button class="btn btn-danger" data-action="reset" data-sample="0">Start empty</button></div>
        </section>
      </div>
    </div>`;
  },
  mount(el) {
    const form = $('#storeForm', el);
    const st = S().store;
    const setCoords = ({ lat, lng }) => { form.lat.value = lat.toFixed(6); form.lng.value = lng.toFixed(6); $('#coords', el).textContent = `Pinned at ${lat.toFixed(4)}, ${lng.toFixed(4)} (save to keep)`; };
    makeMap($('#storeMap', el), st.lat != null ? { lat: st.lat, lng: st.lng, zoom: 16 } : { zoom: 12 }).then(({ L, map }) => {
      const marker = L.marker(map.getCenter(), { draggable: true, icon: dotIcon(L) }).addTo(map);
      marker.on('dragend', () => setCoords(marker.getLatLng()));
      map.on('click', e => { marker.setLatLng(e.latlng); setCoords(e.latlng); });
      $('#detect', el).addEventListener('click', async () => {
        try { const p = await getPosition(); marker.setLatLng([p.lat, p.lng]); map.setView([p.lat, p.lng], 16); setCoords(p); }
        catch (e) { toast(e.message, { error: true }); }
      });
    }).catch(() => { $('#storeMap', el).innerHTML = empty('The map could not load.'); });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const v = Object.fromEntries(new FormData(form));
      v.network_opt_in = form.network_opt_in.checked;
      if (v.lat === '') { delete v.lat; delete v.lng; }
      try { await mutate('/store', { method: 'PATCH', body: v }); }
      catch (err) { toast(err.message, { error: true }); }
    });
  }
};

// ---------- ADMIN ----------
let adminData = null;
export const admin = {
  title: 'Admin console',
  render() {
    const d = adminData;
    const head = `<div class="view-head"><div><h1>Admin console</h1><p class="muted">Every shop on DukaanFlow, weakest health first.</p></div>
      <div class="view-actions">${!state.user.store_id ? '<button class="btn btn-ghost" data-action="admin-own-store">Set up my own shop</button>' : ''}<button class="btn btn-quiet btn-icon" data-action="admin-refresh" aria-label="Refresh">${I.refresh}</button></div></div>`;
    if (!d) return head + `<section class="panel">${skeleton(6)}</section>`;
    const t = d.totals;
    return head + `
    <div class="stats">
      <div class="stat"><b>${t.stores}</b><span>Shops${t.demo_stores ? ` (+${t.demo_stores} demo)` : ''}</span></div>
      <div class="stat"><b>${t.users}</b><span>Users (${t.admins} admin)</span></div>
      <div class="stat"><b>${t.avg_health}</b><span>Average health</span></div>
      <div class="stat"><b>${inr(t.revenue)}</b><span>Sales this month</span></div>
      <div class="stat"><b>${inr(t.overdue)}</b><span>Overdue khata</span></div>
    </div>
    <div class="layout-2">
      <section class="panel"><div class="panel-head"><h2>Shops</h2></div><div class="table-wrap"><table class="table">
        <thead><tr><th>Shop</th><th>Health</th><th class="hide-sm">This month</th><th class="hide-sm">Alerts</th><th></th></tr></thead>
        <tbody>${d.stores.length ? d.stores.map(s => `<tr>
          <td><b>${esc(s.name)}</b> ${s.is_demo ? '<span class="tag">Demo</span>' : ''}<div class="dim" style="font-size:12px">${esc(s.owner_name)} · ${esc(s.city || 'No city')}</div></td>
          <td><span class="tag ${s.health < 40 ? 'tag-bad' : s.health < 70 ? 'tag-warn' : 'tag-good'}">${s.health}</span></td>
          <td class="hide-sm money">${inr(s.month_revenue)}<div class="dim" style="font-size:12px">${s.month_net >= 0 ? 'profit' : 'loss'} ${inr(Math.abs(s.month_net))}</div></td>
          <td class="hide-sm">${s.alerts ? `<span class="tag tag-bad">${s.alerts}</span>` : '<span class="dim">—</span>'}</td>
          <td class="right"><button class="btn btn-sm btn-quiet" data-action="open-store" data-id="${s.id}" data-name="${esc(s.name)}">Open</button></td></tr>`).join('') : `<tr><td colspan="5">${empty('No shops yet.')}</td></tr>`}</tbody></table></div></section>
      <section class="panel"><div class="panel-head"><div><h2>Shop locations</h2><p class="muted">Red pins have health under 40</p></div></div><div class="map tall" id="adminMap"></div></section>
    </div>
    <section class="panel mt"><div class="panel-head"><h2>Users</h2></div><div class="table-wrap"><table class="table">
      <thead><tr><th>User</th><th>Role</th><th class="hide-sm">Last sign-in</th><th>Access</th></tr></thead>
      <tbody>${d.users.map(u => {
        const self = u.id === state.user.id;
        return `<tr><td><div style="display:flex;gap:10px;align-items:center">${u.picture ? `<img class="avatar" src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(initials(u.name))}</span>`}<div><b>${esc(u.name)}${self ? ' (you)' : ''}</b><div class="dim" style="font-size:12px">${esc(u.email)}</div></div></div></td>
        <td><select class="select" data-role="${u.id}" ${self ? 'disabled' : ''} style="min-height:34px;width:auto"><option value="merchant" ${u.role === 'merchant' ? 'selected' : ''}>Merchant</option><option value="admin" ${u.role === 'admin' ? 'selected' : ''}>Admin</option></select></td>
        <td class="hide-sm">${ago(u.last_login_at)}</td>
        <td>${self ? '<span class="tag tag-good">Active</span>' : `<button class="btn btn-sm ${u.status === 'blocked' ? 'btn-primary' : 'btn-danger'}" data-action="admin-block" data-id="${u.id}" data-status="${u.status === 'blocked' ? 'active' : 'blocked'}">${u.status === 'blocked' ? 'Unblock' : 'Block'}</button>`}</td></tr>`;
      }).join('')}</tbody></table></div></section>`;
  },
  async mount(el) {
    if (!adminData) {
      try { adminData = await api('/admin/overview'); }
      catch (e) { toast(e.message, { error: true }); return; }
      return refreshView();
    }
    $$('[data-role]', el).forEach(sel => sel.addEventListener('change', async () => {
      try { const r = await api(`/admin/users/${sel.dataset.role}`, { method: 'PATCH', body: { role: sel.value } }); toast(r.message); adminData = null; refreshView(); }
      catch (e) { toast(e.message, { error: true }); }
    }));
    const box = $('#adminMap', el);
    try {
      const { L, map } = await makeMap(box, { zoom: 5, lat: 20.6, lng: 78.9 });
      const pts = adminData.stores.filter(s => s.lat != null);
      pts.forEach(s => L.marker([s.lat, s.lng], { icon: dotIcon(L, s.health < 40 ? 'bad' : '') }).addTo(map).bindPopup(`<b>${esc(s.name)}</b><br>${esc(s.owner_name)}<br>Health ${s.health}`));
      if (pts.length === 1) map.setView([pts[0].lat, pts[0].lng], 13);
      if (pts.length > 1) map.fitBounds(pts.map(s => [s.lat, s.lng]), { padding: [30, 30] });
    } catch { box.innerHTML = empty('The map could not load.'); }
  }
};

export const actions = {
  'import-type'(el) { importType = el.dataset.value; importRows = null; refreshView(); },
  'import-clear'() { importRows = null; refreshView(); },
  'import-template'() { const t = TEMPLATES[importType]; download(`dukaanflow-${importType}-sample.csv`, `${t.head}\n${t.sample}\n`); },
  async 'import-run'(el) {
    el.disabled = true;
    try { await mutate('/imports', { body: { type: importType, rows: importRows } }); importRows = null; refreshView(); }
    finally { el.disabled = false; }
  },
  async install() {
    if (!state.installPrompt) return;
    state.installPrompt.prompt();
    const { outcome } = await state.installPrompt.userChoice;
    if (outcome === 'accepted') { toast('DukaanFlow is on your home screen.'); state.installPrompt = null; refreshView(); }
  },
  async reset(el) {
    const sample = el.dataset.sample === '1';
    const ok = await confirmDialog({ title: sample ? 'Reload sample data?' : 'Start with an empty shop?', message: 'All products, sales, khata, suppliers, orders, reminders and cash entries for this shop are replaced. This cannot be undone.', confirm: sample ? 'Reload sample data' : 'Clear everything', danger: true });
    if (ok) { await mutate('/store/reset', { body: { sample } }); state.chat = []; state.cart = []; state.bill = {}; location.hash = '#/today'; }
  },
  'admin-refresh'() { adminData = null; refreshView(); },
  async 'admin-block'(el) {
    const blocking = el.dataset.status === 'blocked';
    if (blocking && !(await confirmDialog({ title: 'Block this user?', message: 'They are signed out of DukaanFlow and cannot sign in until you unblock them. Their shop data is kept.', confirm: 'Block user', danger: true }))) return;
    const r = await api(`/admin/users/${el.dataset.id}`, { method: 'PATCH', body: { status: el.dataset.status } });
    toast(r.message); adminData = null; refreshView();
  },
  'admin-own-store'() { window.dispatchEvent(new CustomEvent('df:onboard')); }
};

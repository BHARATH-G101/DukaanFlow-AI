import { state, $, $$, esc, inr, plural, initials, ago, api, mutate, toast, openModal, confirmDialog, refreshView, makeMap, dotIcon, getPosition, download, I } from '../lib.js';
import { S, empty } from '../ui.js';
import { downloadBackup, setDemo } from '../account.js';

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
          <h2>Demo data</h2>
          <label class="check"><input type="checkbox" id="demoToggle" ${state.user.use_demo ? 'checked' : ''}><span><b>Use demo data</b><br><span class="muted">Shows a sample shop every time you sign in, until you untick this. Your own shop is kept separately and never changes.</span></span></label>
          ${state.user.use_demo ? '<div><button class="btn btn-ghost btn-sm" data-action="reset" data-sample="1">Reset the demo shop</button></div>' : ''}
        </section>
        <section class="panel stack" style="gap:12px">
          <h2>Your data</h2>
          <p class="muted">Nothing you record is deleted. Things you remove wait below until you bring them back.</p>
          <div class="view-actions"><button class="btn btn-primary" data-action="backup">${I.download} Download a backup</button></div>
          <h3 style="margin-top:8px">Removed items</h3>
          <div class="rows">${(S().archives || []).length ? S().archives.map(a => `<div class="row" style="grid-template-columns:1fr auto"><div><b>${esc(a.label)}</b><div class="meta">${{ product: 'Product', customer: 'Customer', shop: 'Whole shop' }[a.kind]} · ${ago(a.created_at)}</div></div><button class="btn btn-sm btn-quiet" data-action="restore" data-id="${a.id}" data-kind="${a.kind}">Bring back</button></div>`).join('') : '<p class="dim">Nothing has been removed.</p>'}</div>
          ${state.user.use_demo ? '' : `<h3 style="margin-top:8px">Start fresh</h3>
          <p class="muted">Puts today’s products, sales, khata and entries into Removed items and starts again.</p>
          <div class="view-actions"><button class="btn btn-ghost" data-action="reset" data-sample="0">Start with an empty shop</button></div>`}
        </section>
      </div>
    </div>`;
  },
  mount(el) {
    const form = $('#storeForm', el);
    $('#demoToggle', el).addEventListener('change', e => {
      e.target.disabled = true;
      setDemo(e.target.checked).catch(err => { toast(err.message, { error: true }); e.target.checked = !e.target.checked; e.target.disabled = false; });
    });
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
  backup: downloadBackup,
  async restore(el) {
    if (el.dataset.kind === 'shop' && !(await confirmDialog({ title: 'Bring back this shop data?', message: 'What is in your shop now moves to Removed items, and the earlier data takes its place.', confirm: 'Bring it back' }))) return;
    await mutate(`/archives/${el.dataset.id}/restore`);
  },
  async reset(el) {
    const sample = el.dataset.sample === '1';
    const ok = await confirmDialog({ title: sample ? 'Reset the demo shop?' : 'Start with an empty shop?', message: 'Your current products, sales, khata, suppliers, orders and cash entries move to Removed items. You can bring them all back later.', confirm: 'Start fresh' });
    if (ok) { await mutate('/store/reset', { body: { sample } }); state.chat = []; state.cart = []; state.bill = {}; location.hash = '#/today'; }
  }
};

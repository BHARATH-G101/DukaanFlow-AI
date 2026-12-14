import { state, $, $$, esc, inr, initials, api, toast, openModal, setRerender, setAuthLostHandler, cachedSnap, cacheSnap, clearCache, makeMap, dotIcon, getPosition, loadScript, reduceMotion, loadCart, I } from './lib.js';
import { views, actions, chatHTML, mountChat, cartCount } from './views.js';

const root = $('#root');
const STORE_ROUTES = ['today', 'sell', 'stock', 'product', 'buy', 'orders', 'money', 'reports', 'khata', 'suppliers', 'network', 'copilot', 'import', 'store'];
const NAV = [
  { group: 'Run the shop', items: [['today', 'Today', I.today], ['sell', 'Sell', I.sell], ['stock', 'Stock', I.stock], ['buy', 'Buy stock', I.cart], ['orders', 'Orders', I.orders]] },
  { group: 'Money', items: [['money', 'Profit & cash', I.cash], ['reports', 'Reports', I.report]] },
  { group: 'People', items: [['khata', 'Khata', I.khata], ['suppliers', 'Suppliers', I.suppliers], ['network', 'Shop network', I.network]] },
  { group: 'Tools', items: [['copilot', 'Ask DukaanFlow', I.copilot], ['import', 'Import data', I.import], ['store', 'Store & location', I.store]] }
];

// ---------- boot ----------
async function boot() {
  registerSW();
  setAuthLostHandler(message => {
    state.user = null; state.snap = null; state.viewStore = null;
    clearCache();
    showLogin();
    if (message) toast(message, { error: true, ms: 6000 });
  });
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); state.installPrompt = e; });
  try {
    const [config, me] = await Promise.all([
      api('/config'),
      api('/me').catch(e => (e.status === 401 ? null : Promise.reject(e)))
    ]);
    state.config = config;
    if (!me) return showLogin();
    state.user = me.user;
    await enterApp();
  } catch (e) {
    root.innerHTML = `<div class="onboard"><div class="onboard-card"><h2>DukaanFlow could not start</h2><p class="muted">${esc(e.message)}</p><button class="btn btn-primary" onclick="location.reload()">Try again</button></div></div>`;
  } finally {
    $('#boot').classList.add('gone');
  }
}

async function enterApp() {
  if (!state.user.store_id && state.user.role !== 'admin') return showOnboarding();
  if (state.user.store_id) {
    // Paint instantly from the last snapshot, then refresh in the background.
    const cached = cachedSnap(state.user.id);
    if (cached?.plan) {
      state.snap = cached;
      loadCart();
      renderShell();
      refreshSnapshot();
      return;
    }
    state.snap = await api('/snapshot');
    cacheSnap();
    loadCart();
  }
  renderShell();
  notifyNewAlerts();
}

async function refreshSnapshot() {
  if (!state.user || (!state.user.store_id && !state.viewStore)) return;
  try {
    state.snap = await api('/snapshot');
    cacheSnap();
    rerender();
    notifyNewAlerts();
  } catch { /* offline: keep showing what we have */ }
}
// Keep numbers fresh while the app is open (sales from another phone, other shops' requests).
setInterval(() => { if (document.visibilityState === 'visible') refreshSnapshot(); }, 5 * 60_000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.snap) refreshSnapshot(); });

function registerSW() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
  }
}

// ---------- alerts & phone notifications ----------
const SEEN_KEY = 'df-seen-alerts';
async function notifyNewAlerts() {
  if (!state.snap || state.viewStore || !('Notification' in window) || Notification.permission !== 'granted') return;
  let seen;
  try { seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || '[]')); } catch { seen = new Set(); }
  const fresh = state.snap.alerts.filter(a => a.level !== 'info' && !seen.has(`${state.snap.today}:${a.id}`));
  if (!fresh.length) return;
  const reg = await navigator.serviceWorker?.getRegistration?.().catch(() => null);
  const body = fresh.length === 1 ? fresh[0].detail : fresh.slice(0, 4).map(a => a.title).join('\n');
  const title = fresh.length === 1 ? fresh[0].title : `${fresh.length} things need attention`;
  const opts = { body, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'df-alerts', data: { url: fresh.length === 1 ? fresh[0].link : '#/today' } };
  try { if (reg) await reg.showNotification(title, opts); else new Notification(title, opts); } catch { /* not allowed here */ }
  fresh.forEach(a => seen.add(`${state.snap.today}:${a.id}`));
  try { localStorage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-300))); } catch { /* ignore */ }
}

function alertsHTML() {
  const list = state.snap?.alerts || [];
  if (!list.length) return '<div class="empty"><p>All clear. Nothing needs attention right now.</p></div>';
  const icon = { critical: I.alert, warning: I.alert, info: I.bell };
  return `<ul class="alert-list">${list.map(a => `<li class="alert-item ${a.level}"><a href="${a.link}" data-action="drawer-close">${icon[a.level]}<div><b>${esc(a.title)}</b><p>${esc(a.detail)}</p></div></a></li>`).join('')}</ul>`;
}
const urgentCount = () => (state.snap?.alerts || []).filter(a => a.level !== 'info').length;

// ---------- login ----------
function showLogin() {
  const c = state.config || {};
  root.innerHTML = `
  <main class="auth">
    <section class="auth-story">
      <a class="brand" href="#"><img src="/icons/icon.svg" alt="">DukaanFlow</a>
      <div style="display:grid;gap:18px">
        <h1>Know what your shop can afford today.</h1>
        <p>DukaanFlow reads your sales, stock and khata, then tells you what is safe to order, what is expiring, who to remind and whether the month is making a profit.</p>
      </div>
      <div class="auth-demo" aria-hidden="true">
        <div style="color:var(--rail-ink-dim);font-weight:600">Safe to spend today</div>
        <div class="big">₹10,550</div>
        <div class="strip animate" style="margin-top:16px">
          <i class="seg-safe" style="flex-basis:25%"></i><i style="flex-basis:36%;background:#E4F3EA"></i><i style="flex-basis:17%;background:#8FB29D"></i><i style="flex-basis:21%;background:#3F6650"></i><i class="seg-draft" style="flex-basis:1%"></i>
        </div>
        <div class="legend" style="color:var(--rail-ink-dim)"><span><i class="seg-safe"></i>Free</span><span><i style="background:#E4F3EA"></i>Supplier dues</span><span><i style="background:#8FB29D"></i>Bills</span><span><i style="background:#3F6650"></i>Buffer</span></div>
      </div>
    </section>
    <section class="auth-form">
      <div class="auth-card">
        <div><h2>Sign in</h2><p class="muted" style="margin-top:6px">Use the Google account you run your shop with.</p></div>
        ${c.googleClientId ? '<div class="gbtn-slot" id="gbtn"></div>' : '<p class="notice warn">Google sign-in needs GOOGLE_CLIENT_ID on the server. See the README.</p>'}
        ${c.devLogin ? `
          <div class="divider">or, on this computer only</div>
          <form id="devLogin" class="stack" style="gap:12px">
            <label class="field"><span>Your name</span><input class="input" name="name" value="Ravi Kumar" required></label>
            <label class="field"><span>Email</span><input class="input" name="email" type="email" value="demo@dukaanflow.local" required><small>Use an address from ADMIN_EMAILS to sign in as an admin.</small></label>
            <button class="btn btn-ghost">Continue with demo sign-in</button>
          </form>` : ''}
        <p class="dim" style="font-size:13px">Signing in creates your DukaanFlow account. Your shop data is visible only to you and the platform admins.</p>
      </div>
    </section>
  </main>`;
  if (c.googleClientId) mountGoogleButton(c.googleClientId);
  $('#devLogin')?.addEventListener('submit', async e => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try { const r = await api('/auth/dev', { method: 'POST', body }); state.user = r.user; await enterApp(); }
    catch (err) { toast(err.message, { error: true }); }
  });
}

async function mountGoogleButton(clientId) {
  try {
    await loadScript('https://accounts.google.com/gsi/client');
    google.accounts.id.initialize({
      client_id: clientId,
      callback: async ({ credential }) => {
        try { const r = await api('/auth/google', { method: 'POST', body: { credential } }); state.user = r.user; await enterApp(); }
        catch (err) { toast(err.message, { error: true }); }
      },
      ux_mode: 'popup',
      auto_select: false
    });
    google.accounts.id.renderButton($('#gbtn'), { theme: isDark() ? 'filled_black' : 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 320 });
  } catch {
    $('#gbtn').innerHTML = '<p class="notice warn">Google sign-in could not load. Check your connection.</p>';
  }
}

// ---------- onboarding ----------
function showOnboarding() {
  root.innerHTML = `
  <main class="onboard">
    <form class="onboard-card" id="onboard" novalidate>
      <div><a class="brand" href="#"><img src="/icons/icon.svg" alt="">DukaanFlow</a></div>
      <div><h1>Set up your shop</h1><p class="muted" style="margin-top:6px">This takes a minute. You can change everything later.</p></div>
      <div class="grid-2">
        <label class="field"><span>Shop name</span><input class="input" name="name" required maxlength="80" placeholder="Sri Lakshmi Stores"></label>
        <label class="field"><span>Owner name</span><input class="input" name="owner_name" maxlength="60" value="${esc(state.user.name)}"></label>
        <label class="field"><span>City</span><input class="input" name="city" maxlength="60" placeholder="Bengaluru"></label>
        <label class="field"><span>Phone / WhatsApp</span><input class="input" name="phone" maxlength="20" inputmode="tel" placeholder="98xxxxxxxx"></label>
      </div>
      <label class="field"><span>Address</span><input class="input" name="address" maxlength="240" placeholder="Shop no., street, area"></label>
      <div class="field">
        <span>Shop location</span>
        <div class="map" id="obMap"></div>
        <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
          <button type="button" class="btn btn-quiet btn-sm" id="detect">${I.pin} Use my current location</button>
          <small id="coords">Drag the pin to your shop.</small>
        </div>
        <input type="hidden" name="lat"><input type="hidden" name="lng">
      </div>
      <label class="check"><input type="checkbox" name="sample" checked><span><b>Start with sample data</b><br><span class="muted">Loads a demo kirana store (33 products, 60 days of sales, khata, suppliers) so you can explore. Turn off to start empty.</span></span></label>
      <p class="form-error" role="alert"></p>
      <div><button class="btn btn-primary">Create my shop</button></div>
    </form>
  </main>`;
  const form = $('#onboard');
  const setCoords = ({ lat, lng }) => {
    form.lat.value = lat.toFixed(6); form.lng.value = lng.toFixed(6);
    $('#coords').textContent = `Pinned at ${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  };
  makeMap($('#obMap'), { zoom: 12 }).then(({ L, map }) => {
    const marker = L.marker(map.getCenter(), { draggable: true, icon: dotIcon(L) }).addTo(map);
    marker.on('dragend', () => setCoords(marker.getLatLng()));
    map.on('click', e => { marker.setLatLng(e.latlng); setCoords(e.latlng); });
    $('#detect').addEventListener('click', async () => {
      try { const p = await getPosition(); marker.setLatLng([p.lat, p.lng]); map.setView([p.lat, p.lng], 16); setCoords(p); }
      catch (e) { toast(e.message, { error: true }); }
    });
  }).catch(() => { $('#obMap').innerHTML = '<p class="empty">The map could not load. You can add the location later.</p>'; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
    v.sample = form.sample.checked;
    if (!v.lat) { delete v.lat; delete v.lng; }
    const btn = $('button.btn-primary', form);
    btn.disabled = true;
    try {
      const r = await api('/stores', { method: 'POST', body: v });
      state.snap = r.snapshot;
      state.user = (await api('/me')).user;
      cacheSnap();
      loadCart();
      location.hash = '#/today';
      renderShell();
    } catch (err) {
      $('.form-error', form).textContent = err.message;
    } finally { btn.disabled = false; }
  });
}

// ---------- routing ----------
function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '');
  const [path, query = ''] = raw.split('?');
  const [name, param] = path.split('/');
  const q = new URLSearchParams(query);
  return { name, param: param || q.get('product') || q.get('q') || null };
}
function route() {
  const { name, param } = parseRoute();
  const isAdmin = state.user?.role === 'admin';
  if (name === 'admin' && isAdmin) return { name: 'admin', param };
  if (!state.snap) return { name: isAdmin ? 'admin' : 'today', param: null };
  return STORE_ROUTES.includes(name) ? { name, param } : { name: 'today', param: null };
}

// ---------- shell ----------
function navLinks() {
  const m = state.snap?.metrics;
  const counts = { stock: m ? m.reorder_count + (m.expiring_count || 0) : 0, khata: m?.overdue_count, buy: cartCount(), network: (state.snap?.network?.incoming || []).filter(r => r.status === 'pending').length };
  const groups = state.snap ? NAV : [];
  let html = groups.map(g => `<div class="nav-group">${g.group}</div>` + g.items.map(([id, label, icon]) =>
    `<a href="#/${id}" data-route="${id}">${icon}<span>${label}</span>${counts[id] ? `<span class="count ${id === 'buy' ? 'count-cart' : ''}">${counts[id]}</span>` : ''}</a>`).join('')).join('');
  if (state.user.role === 'admin') html += `<div class="nav-group">Platform</div><a href="#/admin" data-route="admin">${I.admin}<span>Admin console</span></a>`;
  return html;
}
const bellHTML = () => `${I.bell}${urgentCount() ? `<span class="bell-count">${urgentCount()}</span>` : ''}`;

function renderShell() {
  const u = state.user;
  const st = state.snap?.store;
  root.innerHTML = `
  <div class="shell">
    <aside class="rail" aria-label="Main navigation">
      <div class="rail-top"><a class="brand" href="#/today"><img src="/icons/icon.svg" alt="">DukaanFlow</a>${state.snap ? `<button class="icon-btn bell" data-action="alerts" aria-label="Alerts">${bellHTML()}</button>` : ''}</div>
      ${st ? `<div class="store-pill"><b>${esc(st.name)}</b><span>${esc([st.city, st.category].filter(Boolean).join(', ') || 'Your shop')}</span></div>` : ''}
      <nav class="nav" id="nav">${navLinks()}</nav>
      <div class="rail-foot">
        <div class="me">
          ${u.picture ? `<img class="avatar" src="${esc(u.picture)}" alt="" referrerpolicy="no-referrer">` : `<span class="avatar">${esc(initials(u.name))}</span>`}
          <div class="who"><b>${esc(u.name)}</b><span>${u.role === 'admin' ? 'Admin' : 'Merchant'}</span></div>
          <button class="icon-btn" data-action="theme" aria-label="Switch light or dark theme">${isDark() ? I.sun : I.moon}</button>
          <button class="icon-btn" data-action="logout" aria-label="Sign out">${I.logout}</button>
        </div>
      </div>
    </aside>
    <div class="main">
      <header class="topbar">
        <a class="brand" href="#/today"><img src="/icons/icon.svg" alt="">DukaanFlow</a>
        <div style="display:flex;gap:4px">
          ${state.snap ? `<button class="icon-btn bell" data-action="alerts" aria-label="Alerts">${bellHTML()}</button>` : ''}
          <button class="icon-btn" data-action="theme" aria-label="Switch theme">${isDark() ? I.sun : I.moon}</button>
          <button class="icon-btn" data-action="logout" aria-label="Sign out">${I.logout}</button>
        </div>
      </header>
      <div id="adminBanner"></div>
      <main class="view" id="view" tabindex="-1"></main>
    </div>
  </div>
  ${state.snap ? `
  <nav class="tabbar" aria-label="Quick navigation">
    <a href="#/today" data-route="today"><span>${I.today}</span><span>Today</span></a>
    <a href="#/sell" data-route="sell"><span>${I.sell}</span><span>Sell</span></a>
    <a href="#/copilot" data-route="copilot" class="ask"><span>${I.copilot}</span><span style="color:var(--ink-3)">Ask</span></a>
    <a href="#/stock" data-route="stock"><span>${I.stock}</span><span>Stock</span></a>
    <button data-action="more"><span>${I.more}</span><span>More</span></button>
  </nav>
  <button class="btn btn-primary fab" data-action="drawer" id="fab">${I.copilot} Ask DukaanFlow</button>
  <div class="drawer-backdrop" data-action="drawer-close"></div>
  <aside class="drawer" id="askDrawer" aria-label="Ask DukaanFlow">
    <div class="drawer-head"><h2>Ask DukaanFlow</h2><button class="btn btn-quiet btn-icon btn-sm" data-action="drawer-close" aria-label="Close">${I.close}</button></div>
    <div class="chat" id="drawerChat">${chatHTML()}</div>
  </aside>
  <aside class="drawer" id="alertsDrawer" aria-label="Alerts">
    <div class="drawer-head"><h2>Alerts</h2><button class="btn btn-quiet btn-icon btn-sm" data-action="drawer-close" aria-label="Close">${I.close}</button></div>
    <div class="drawer-body" id="alertsBody">${alertsHTML()}</div>
    ${'Notification' in window && Notification.permission === 'default' ? `<div class="drawer-foot"><button class="btn btn-primary" data-action="enable-notifications">${I.bell} Get these alerts on this phone</button></div>` : ''}
  </aside>` : ''}`;
  if (state.snap) mountChat($('#drawerChat'));
  renderView(false);
}

function updateChrome(name) {
  $$('[data-route]').forEach(a => { if (a.dataset.route === name || (name === 'product' && a.dataset.route === 'stock')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  const fab = $('#fab');
  if (fab) fab.hidden = name === 'copilot' || name === 'sell' || name === 'buy';
  $$('.bell').forEach(b => { b.innerHTML = bellHTML(); });
  const ab = $('#alertsBody');
  if (ab) ab.innerHTML = alertsHTML();
  const banner = $('#adminBanner');
  if (banner) banner.innerHTML = state.viewStore
    ? `<div class="admin-banner"><span>Admin view: you are working inside ${esc(state.viewStoreName)}.</span><button class="btn btn-sm btn-ghost" data-action="exit-store">Back to my console</button></div>` : '';
}

let lastRoute = null;
function renderView(animate = true) {
  const { name, param } = route();
  const el = $('#view');
  if (!el) return;
  const view = views[name];
  const key = `${name}/${param || ''}`;
  const paint = () => {
    el.innerHTML = view.render(param);
    document.title = `${view.title} · DukaanFlow`;
    updateChrome(name);
    view.mount?.(el, param);
  };
  const changed = key !== lastRoute;
  lastRoute = key;
  if (animate && changed && !reduceMotion()) {
    if (document.startViewTransition) document.startViewTransition(paint);
    else { paint(); el.classList.remove('enter'); void el.offsetWidth; el.classList.add('enter'); }
    window.scrollTo({ top: 0 });
  } else paint();
}

// Re-render after data changes: keep the page, refresh nav counts and alerts.
function rerender() {
  const nav = $('#nav');
  if (nav) nav.innerHTML = navLinks();
  renderView(false);
}
setRerender(rerender);
window.addEventListener('df:onboard', () => showOnboarding());
window.addEventListener('hashchange', () => { if (state.user && $('#view')) renderView(true); });

// ---------- global actions ----------
function isDark() {
  const t = document.documentElement.dataset.theme;
  return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
}
function openDrawer(id) {
  $$('.drawer').forEach(d => d.classList.toggle('open', d.id === id));
  $('.drawer-backdrop')?.classList.add('open');
}
const coreActions = {
  theme() {
    const next = isDark() ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('df-theme', next); } catch { /* ignore */ }
    $$('[data-action="theme"]').forEach(b => { b.innerHTML = next === 'dark' ? I.sun : I.moon; });
  },
  async logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    try { google?.accounts?.id?.disableAutoSelect(); } catch { /* not loaded */ }
    clearCache();
    Object.assign(state, { user: null, snap: null, viewStore: null, chat: [], brief: null, cart: [], bill: {} });
    location.hash = '';
    showLogin();
  },
  drawer() { openDrawer('askDrawer'); setTimeout(() => $('#drawerChat input')?.focus(), 300); },
  alerts() { const ab = $('#alertsBody'); if (ab) ab.innerHTML = alertsHTML(); openDrawer('alertsDrawer'); },
  'drawer-close'(el, ev) {
    $$('.drawer').forEach(d => d.classList.remove('open'));
    $('.drawer-backdrop')?.classList.remove('open');
    // Links inside a drawer still navigate.
    const href = el.getAttribute?.('href');
    if (href) location.hash = href;
  },
  async 'enable-notifications'() {
    if (!('Notification' in window)) return toast('This browser cannot show notifications.', { error: true });
    const p = await Notification.requestPermission();
    if (p === 'granted') { toast('Phone alerts are on.'); notifyNewAlerts(); }
    else toast('Notifications were not allowed.', { error: true });
    rerender();
    $$('.drawer-foot').forEach(f => f.remove());
  },
  more() {
    const links = [['buy', 'Buy stock', I.cart], ['orders', 'Orders', I.orders], ['money', 'Profit & cash', I.cash], ['reports', 'Reports', I.report], ['khata', 'Khata', I.khata], ['suppliers', 'Suppliers', I.suppliers], ['network', 'Shop network', I.network], ['import', 'Import', I.import], ['store', 'Store', I.store]];
    if (state.user.role === 'admin') links.push(['admin', 'Admin', I.admin]);
    openModal({
      title: 'More', submit: null, cancel: 'Close',
      body: `<div class="sheet-links">${links.map(([id, l, ic]) => `<a href="#/${id}" data-close-modal>${ic}${l}</a>`).join('')}</div>`,
      onMount: (dlg, close) => $$('[data-close-modal]', dlg).forEach(a => a.addEventListener('click', () => close(null)))
    });
  },
  async 'open-store'(el) {
    state.viewStore = el.dataset.id;
    state.viewStoreName = el.dataset.name;
    try {
      state.snap = await api('/snapshot');
      state.brief = null; state.chat = []; state.bill = {};
      loadCart();
      location.hash = '#/today';
      renderShell();
    } catch (e) { state.viewStore = null; toast(e.message, { error: true }); }
  },
  async 'exit-store'() {
    state.viewStore = null; state.viewStoreName = ''; state.brief = null; state.chat = []; state.bill = {};
    state.snap = state.user.store_id ? await api('/snapshot') : null;
    loadCart();
    location.hash = '#/admin';
    renderShell();
  }
};

document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const name = el.dataset.action;
  const fn = coreActions[name] || actions[name];
  if (!fn) return;
  ev.preventDefault();
  try { await fn(el, ev); }
  catch (e) { toast(e.message, { error: true }); }
});

// Notification taps open the right screen.
navigator.serviceWorker?.addEventListener?.('message', e => { if (e.data?.type === 'open' && e.data.url) location.hash = e.data.url; });

boot();

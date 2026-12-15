import { state, $, $$, esc, inr, initials, api, toast, openModal, setRerender, setAuthLostHandler, cachedSnap, cacheSnap, clearCache, makeMap, dotIcon, getPosition, reduceMotion, loadCart, I } from './lib.js';
import { passwordField, showRecoveryCode, openAccount, setDemo } from './account.js';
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
    state.user = null; state.snap = null;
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
  if (state.user.must_change_password) return showNewPassword();
  if (!state.user.store_id) return state.user.role === 'admin' ? location.replace('/admin') : showOnboarding();
  if (state.user.store_id) {
    // Paint instantly from the last snapshot, then refresh in the background.
    const cached = cachedSnap(state.user.id);
    if (cached?.plan && cached.store.id === state.user.store_id) {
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
  if (!state.user?.store_id) return;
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
  if (!state.snap || !('Notification' in window) || Notification.permission !== 'granted') return;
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
const FORMS = {
  signin: { title: 'Sign in', intro: 'Use the email or phone number you signed up with.', submit: 'Sign in', path: '/auth/login' },
  signup: { title: 'Create your account', intro: 'One account for your shop, on all your devices.', submit: 'Create account', path: '/auth/signup' },
  recover: { title: 'Forgot your password?', intro: 'Use the recovery code you saved when you signed up. If you lost it, ask your DukaanFlow admin to set a new password.', submit: 'Set new password', path: '/auth/recover' }
};
function showLogin(mode = 'signin') {
  const f = FORMS[mode];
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
        ${mode === 'recover' ? '' : `<div class="segmented" role="group" aria-label="Sign in or create an account"><button type="button" data-mode="signin" aria-pressed="${mode === 'signin'}">Sign in</button><button type="button" data-mode="signup" aria-pressed="${mode === 'signup'}">Create account</button></div>`}
        <div><h2>${f.title}</h2><p class="muted" style="margin-top:6px">${f.intro}</p></div>
        <form id="authForm" class="stack" style="gap:14px" novalidate>
          ${mode === 'signup' ? '<label class="field"><span>Your name</span><input class="input" name="name" autocomplete="name" maxlength="60" required></label>' : ''}
          <label class="field"><span>Email or phone number</span><input class="input" name="login" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="120" required></label>
          ${mode === 'recover' ? '<label class="field"><span>Recovery code</span><input class="input" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX" required></label>' : ''}
          ${passwordField('password', mode === 'recover' ? 'New password' : 'Password', mode === 'signin' ? { autocomplete: 'current-password' } : { hint: 'At least 8 characters.' })}
          ${mode === 'recover' ? '' : '<label class="check"><input type="checkbox" name="use_demo"><span><b>Use demo data</b><br><span class="muted" style="font-size:13px">Opens a sample shop with stock, sales and khata. Leave it empty to work in your own shop.</span></span></label>'}
          <p class="form-error" role="alert"></p>
          <button class="btn btn-primary">${f.submit}</button>
        </form>
        ${mode === 'signup' ? '<p class="dim" style="font-size:13px">Your shop data is private to your account. The platform admin can see shop totals and manage accounts.</p>' : `<div><button type="button" class="link-btn" data-mode="${mode === 'recover' ? 'signin' : 'recover'}">${mode === 'recover' ? 'Back to sign in' : 'Forgot your password?'}</button></div>`}
      </div>
    </section>
  </main>`;
  $$('[data-mode]', root).forEach(b => b.addEventListener('click', () => showLogin(b.dataset.mode)));
  submitAuth($('#authForm'), f.path);
}

// Shared by sign in, create account, forgot password and forced password change.
function submitAuth(form, path) {
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = $('.btn-primary', form);
    btn.disabled = true;
    $('.form-error', form).textContent = '';
    try {
      const r = await api(path, { method: 'POST', body: Object.fromEntries(new FormData(form)) });
      state.user = r.user;
      if (r.recovery_code) await showRecoveryCode(r.recovery_code);
      if (state.user.role === 'admin' && !state.user.must_change_password) return location.replace('/admin');
      await enterApp();
    } catch (err) {
      $('.form-error', form).textContent = err.message;
    } finally { btn.disabled = false; }
  });
}

function showNewPassword() {
  root.innerHTML = `
  <main class="onboard"><form class="onboard-card" style="width:min(440px,100%)" id="newPassword" novalidate>
    <div><h1>Choose your password</h1><p class="muted" style="margin-top:6px">The admin gave you a temporary password. Replace it with one only you know.</p></div>
    <input type="text" name="username" autocomplete="username" value="${esc(state.user.email || state.user.phone)}" hidden>
    ${passwordField('current', 'Temporary password', { autocomplete: 'current-password' })}
    ${passwordField('password', 'New password', { hint: 'At least 8 characters.' })}
    <p class="form-error" role="alert"></p>
    <div class="view-actions"><button class="btn btn-primary">Save and continue</button><button type="button" class="btn btn-ghost" data-action="logout">Sign out</button></div>
  </form></main>`;
  submitAuth($('#newPassword'), '/account/password');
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
      <p class="muted" style="font-size:14px">Your shop starts empty. Want to look around first? You can switch demo data on at sign-in or in Store & location.</p>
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
  }).catch(() => { if ($('#obMap')) $('#obMap').innerHTML = '<p class="empty">The map could not load. You can add the location later.</p>'; });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(form));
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
  return STORE_ROUTES.includes(name) ? { name, param } : { name: 'today', param: null };
}

// ---------- shell ----------
function navLinks() {
  const m = state.snap?.metrics;
  const counts = { stock: m ? m.reorder_count + (m.expiring_count || 0) : 0, khata: m?.overdue_count, buy: cartCount(), network: (state.snap?.network?.incoming || []).filter(r => r.status === 'pending').length };
  const groups = state.snap ? NAV : [];
  let html = groups.map(g => `<div class="nav-group">${g.group}</div>` + g.items.map(([id, label, icon]) =>
    `<a href="#/${id}" data-route="${id}">${icon}<span>${label}</span>${counts[id] ? `<span class="count ${id === 'buy' ? 'count-cart' : ''}">${counts[id]}</span>` : ''}</a>`).join('')).join('');
  if (state.user.role === 'admin') html += `<div class="nav-group">Platform</div><a href="/admin">${I.admin}<span>Admin page</span></a>`;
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
          <div class="who"><b>${esc(u.name)}</b><span>${u.role === 'admin' ? 'Admin' : 'Owner'}</span></div>
          <button class="icon-btn" data-action="account" aria-label="Your account and password">${I.user}</button>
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
          <button class="icon-btn" data-action="account" aria-label="Your account and password">${I.user}</button>
          <button class="icon-btn" data-action="theme" aria-label="Switch theme">${isDark() ? I.sun : I.moon}</button>
          <button class="icon-btn" data-action="logout" aria-label="Sign out">${I.logout}</button>
        </div>
      </header>
      ${u.use_demo ? '<div class="admin-banner"><span>You are using demo data. Your own shop is kept separately.</span><button class="btn btn-sm btn-ghost" data-action="demo-off">Use my own shop</button></div>' : ''}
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
    if (document.startViewTransition) {
      const vt = document.startViewTransition(paint);
      for (const p of [vt.ready, vt.finished, vt.updateCallbackDone]) p.catch(() => {}); // a newer page change may cut this one short
    }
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
  'demo-off': () => setDemo(false),
  async logout() {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    clearCache();
    Object.assign(state, { user: null, snap: null, chat: [], brief: null, cart: [], bill: {} });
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
    openModal({
      title: 'More', submit: null, cancel: 'Close',
      body: `<div class="sheet-links">${links.map(([id, l, ic]) => `<a href="#/${id}" data-close-modal>${ic}${l}</a>`).join('')}</div>`,
      onMount: (dlg, close) => $$('[data-close-modal]', dlg).forEach(a => a.addEventListener('click', () => close(null)))
    });
  },
  account() { return openAccount(); }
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

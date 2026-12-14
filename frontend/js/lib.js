// Shared helpers: state, API client, formatting, toasts, modals, lazy loaders.

export const state = {
  config: null,
  user: null,
  snap: null,
  viewStore: null,       // admin acting on another store
  viewStoreName: '',
  filters: { stock: 'all', q: '', khata: 'all', stockView: 'grid', sellQ: '', sellCat: 'All', buyQ: '', buyCat: 'All', month: null },
  cart: [],      // [{ product_id, supplier_id, quantity }]: purchase cart, saved per shop
  bill: {},      // { product_id: qty }: the bill being rung up on the Sell screen
  chat: [],
  lang: localStorage.getItem('df-lang') || 'en',
  brief: null,
  briefLoading: false,
  installPrompt: null
};

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const inr = v => '₹' + Math.round(Number(v) || 0).toLocaleString('en-IN');
export const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
export const initials = name => String(name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase();
export const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function fmtDate(d, opts = { day: 'numeric', month: 'short' }) {
  if (!d) return '—';
  const date = new Date(d.length === 10 ? d + 'T00:00:00' : d);
  return Number.isNaN(date.getTime()) ? d : date.toLocaleDateString('en-IN', opts);
}
export function ago(d) {
  if (!d) return 'never';
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return fmtDate(d);
}

// Tiny markdown: escape, then **bold**, bullet lists and line breaks.
export function mdLite(text) {
  const lines = esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').split(/\n/);
  let html = '';
  let inList = false;
  for (const line of lines) {
    const m = /^\s*(?:[-*•]|\d+[.)])\s+(.*)/.exec(line);
    if (m) { if (!inList) { html += '<ul>'; inList = true; } html += `<li>${m[1]}</li>`; continue; }
    if (inList) { html += '</ul>'; inList = false; }
    if (line.trim()) html += `<p>${line}</p>`;
  }
  return html + (inList ? '</ul>' : '');
}

// ---------- API ----------
const SNAP_KEY = 'df-snap';
export function cacheSnap() {
  try {
    if (state.snap && !state.viewStore && state.user) localStorage.setItem(SNAP_KEY, JSON.stringify({ uid: state.user.id, snap: state.snap }));
  } catch { /* storage full or blocked */ }
}
export function cachedSnap(uid) {
  try {
    const v = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null');
    return v?.uid === uid ? v.snap : null;
  } catch { return null; }
}
export function clearCache() {
  try { localStorage.removeItem(SNAP_KEY); } catch { /* ignore */ }
}

// The purchase cart survives reloads, per shop.
const cartKey = () => `df-cart-${state.snap?.store?.id || 'none'}`;
export function loadCart() {
  try { state.cart = JSON.parse(localStorage.getItem(cartKey()) || '[]').filter(l => state.snap?.products.some(p => p.id === l.product_id)); }
  catch { state.cart = []; }
}
export function saveCart() {
  try { localStorage.setItem(cartKey(), JSON.stringify(state.cart)); } catch { /* storage blocked */ }
}

let onAuthLost = () => {};
export const setAuthLostHandler = fn => { onAuthLost = fn; };

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (state.viewStore) headers['x-store-id'] = state.viewStore;
  let res;
  try {
    res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  } catch {
    throw Object.assign(new Error('You seem to be offline. Check your connection and try again.'), { status: 0 });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if ((res.status === 401 && data.code === 'AUTH') || data.code === 'BLOCKED') onAuthLost(data.code === 'BLOCKED' ? data.error : '');
    throw Object.assign(new Error(data.error || `Request failed (${res.status}).`), { status: res.status, code: data.code });
  }
  if (data.snapshot) { state.snap = data.snapshot; cacheSnap(); }
  return data;
}

let rerender = () => {};
export const setRerender = fn => { rerender = fn; };
export const refreshView = () => rerender();

// Run a write, toast its message, refresh the screen.
export async function mutate(path, { method = 'POST', body, quiet = false } = {}) {
  const data = await api(path, { method, body });
  if (!quiet && data.message) toast(data.message);
  state.brief = null;
  rerender();
  return data;
}

// ---------- toasts ----------
export function toast(message, { error = false, ms = 3200 } = {}) {
  const box = $('#toasts');
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' error' : '');
  el.textContent = message;
  box.append(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 260); }, ms);
}

// ---------- modal ----------
// openModal({ title, body (html), submit, danger, onSubmit(values, form) }) -> resolves when closed
let modalSeq = 0;
let pendingResolve = null;
export function openModal({ title, intro = '', body = '', submit = 'Save', cancel = 'Cancel', danger = false, onSubmit, onMount, wide = false }) {
  const dlg = $('#modal');
  // A modal opened from inside another one replaces it; the first one resolves as closed.
  pendingResolve?.(null);
  if (dlg.open) dlg.close();
  dlg.style.width = wide ? 'min(760px, calc(100% - 24px))' : '';
  dlg.innerHTML = `
    <form method="dialog" novalidate>
      <div class="modal-head">
        <div><h2>${esc(title)}</h2>${intro ? `<p class="muted" style="margin-top:6px">${intro}</p>` : ''}</div>
        <button type="button" class="btn btn-quiet btn-icon btn-sm" data-close aria-label="Close">${I.close}</button>
      </div>
      ${body}
      <p class="form-error" role="alert"></p>
      <div class="modal-foot">
        ${cancel ? `<button type="button" class="btn btn-ghost" data-close>${esc(cancel)}</button>` : ''}
        ${submit ? `<button type="submit" class="btn ${danger ? 'btn-danger' : 'btn-primary'}">${esc(submit)}</button>` : ''}
      </div>
    </form>`;
  const form = $('form', dlg);
  const errorEl = $('.form-error', dlg);
  return new Promise(resolve => {
    const seq = ++modalSeq;
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      if (pendingResolve === finish) pendingResolve = null;
      resolve(value);
    };
    pendingResolve = finish;
    const close = value => { finish(value); if (seq === modalSeq && dlg.open) dlg.close(); };
    $$('[data-close]', dlg).forEach(b => b.addEventListener('click', () => close(null)));
    dlg.addEventListener('close', () => { if (seq === modalSeq) finish(null); }, { once: true });
    form.addEventListener('submit', async ev => {
      ev.preventDefault();
      if (!onSubmit) return close(true);
      const values = Object.fromEntries(new FormData(form));
      $$('input[type=checkbox]', form).forEach(c => { values[c.name] = c.checked; });
      const btn = $('[type=submit]', form);
      btn.disabled = true;
      errorEl.textContent = '';
      try {
        const result = await onSubmit(values, form);
        if (result !== false) close(result ?? true);
      } catch (e) {
        errorEl.textContent = e.message;
      } finally {
        btn.disabled = false;
      }
    });
    dlg.showModal();
    onMount?.(dlg, close);
    $('input:not([type=hidden]), select, textarea', form)?.focus();
  });
}

export const confirmDialog = ({ title, message, confirm = 'Confirm', danger = false }) =>
  openModal({ title, body: `<p class="muted">${message}</p>`, submit: confirm, danger });

// ---------- lazy loaders ----------
const loaded = new Map();
export function loadScript(src) {
  if (!loaded.has(src)) {
    loaded.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = resolve;
      s.onerror = () => { loaded.delete(src); reject(new Error('Could not load ' + src)); };
      document.head.append(s);
    }));
  }
  return loaded.get(src);
}
export async function loadLeaflet() {
  if (!document.querySelector('link[data-leaflet]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'; l.dataset.leaflet = '1';
    document.head.append(l);
  }
  await loadScript('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js');
  return window.L;
}
export async function makeMap(el, { lat = 12.9716, lng = 77.5946, zoom = 13 } = {}) {
  const L = await loadLeaflet();
  const map = L.map(el, { zoomControl: true, attributionControl: true }).setView([lat, lng], zoom);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  return { L, map };
}
export const dotIcon = (L, cls = '') => L.divIcon({ className: '', html: `<div class="store-dot ${cls}"></div>`, iconSize: [18, 18], iconAnchor: [9, 9] });

export function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('This device cannot share its location.'));
    navigator.geolocation.getCurrentPosition(
      p => resolve({ lat: +p.coords.latitude.toFixed(6), lng: +p.coords.longitude.toFixed(6) }),
      e => reject(new Error(e.code === 1 ? 'Location permission was denied. Allow it in your browser settings, or drag the pin.' : 'Could not get your location. Drag the pin instead.')),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  });
}

export function countUp(el, to, ms = 900) {
  if (!el) return;
  if (reduceMotion()) { el.textContent = inr(to); return; }
  const start = performance.now();
  const step = t => {
    const k = Math.min(1, (t - start) / ms);
    el.textContent = inr(to * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

export function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- icons (inline, stroke = currentColor) ----------
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const I = {
  today: svg('<path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>'),
  cash: svg('<rect x="3" y="6" width="18" height="13" rx="2.5"/><path d="M3 10h18"/><circle cx="16.5" cy="14.5" r="1.3"/>'),
  stock: svg('<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v8"/>'),
  orders: svg('<path d="M3 6h11v10H3z"/><path d="M14 9h4l3 3v4h-7"/><circle cx="7" cy="18" r="1.8"/><circle cx="17" cy="18" r="1.8"/>'),
  khata: svg('<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M9 8h6"/>'),
  suppliers: svg('<path d="M4 9h16l-1.5-4h-13z"/><path d="M5 9v11h14V9"/><path d="M9 20v-6h6v6"/>'),
  copilot: svg('<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><path d="M12 8.5 13.2 11l2.3 1-2.3 1L12 15.5 10.8 13l-2.3-1 2.3-1z"/>'),
  import: svg('<path d="M12 15V4"/><path d="m7 9 5-5 5 5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>'),
  store: svg('<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>'),
  admin: svg('<path d="M12 3 4 6v6c0 4.5 3.4 8.2 8 9 4.6-.8 8-4.5 8-9V6z"/><path d="m9 12 2 2 4-4"/>'),
  sun: svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: svg('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>'),
  logout: svg('<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3"/><path d="M10 17l-5-5 5-5"/><path d="M5 12h11"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  mic: svg('<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>'),
  send: svg('<path d="M4 12 20 4l-6 16-3-7z"/>'),
  close: svg('<path d="M6 6l12 12M18 6 6 18"/>'),
  more: svg('<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>'),
  pin: svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
  phone: svg('<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/>'),
  chat: svg('<path d="M4 20l1.5-4A8 8 0 1 1 9 19.3z"/>'),
  copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>'),
  refresh: svg('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>'),
  check: svg('<path d="m5 12 5 5 9-10"/>'),
  alert: svg('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>'),
  trend: svg('<path d="m3 17 6-6 4 4 8-8"/><path d="M15 7h6v6"/>'),
  coins: svg('<ellipse cx="9" cy="7" rx="6" ry="3"/><path d="M3 7v5c0 1.7 2.7 3 6 3s6-1.3 6-3V7"/><path d="M15 11c3.3 0 6 1.3 6 3v4c0 1.7-2.7 3-6 3-2 0-3.8-.5-4.9-1.3"/>'),
  edit: svg('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>'),
  download: svg('<path d="M12 4v11"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/>'),
  install: svg('<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M12 7v7"/><path d="m9 11 3 3 3-3"/>'),
  sell: svg('<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>'),
  cart: svg('<path d="M3 4h2l2.4 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.2"/><circle cx="10" cy="20" r="1.4"/><circle cx="17" cy="20" r="1.4"/>'),
  report: svg('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>'),
  network: svg('<circle cx="6" cy="7" r="2.5"/><circle cx="18" cy="7" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.3 8.2 10.8 16M15.7 8.2 13.2 16M8.5 7h7"/>'),
  bell: svg('<path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/>'),
  back: svg('<path d="m15 5-7 7 7 7"/>'),
  google: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.8 3.6-4.9 6.7-4.9z"/></svg>'
};

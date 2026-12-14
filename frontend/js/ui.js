// Shared view components.
import { state, esc, inr, plural, I } from './lib.js';

export const S = () => state.snap;
export const M = () => state.snap.metrics;
export const findProduct = id => S().products.find(p => p.id === id);
export const findCustomer = id => S().customers.find(c => c.id === id);

// ---------- product thumbnail ----------
// Product images are paused for now: products show a category tile.
// To switch the doodle illustrations back on, return productArt(p) from './art.js' here.
const CATEGORY_ICON = {
  'dairy & bread': '🥛', snacks: '🍿', biscuits: '🍪', 'rice, atta & dal': '🌾', 'oil & masala': '🫙',
  'tea & coffee': '☕', 'cold drinks & juices': '🥤', 'instant food': '🍜', 'personal care': '🧴', household: '🧽'
};
const CATEGORY_TINT = {
  'dairy & bread': '#E8F1FF', snacks: '#FFEBDD', biscuits: '#FFF1D6', 'rice, atta & dal': '#F6EEDC', 'oil & masala': '#FFF6CC',
  'tea & coffee': '#F1E6DC', 'cold drinks & juices': '#FFE3E3', 'instant food': '#FFF4C2', 'personal care': '#F3E6FA', household: '#E2F1FA'
};
export function productThumb(p, size = 'md') {
  if (p.image_url) return `<span class="thumb thumb-${size}"><img src="${esc(p.image_url)}" alt="" loading="lazy" decoding="async"></span>`;
  const cat = String(p.category || '').toLowerCase();
  return `<span class="thumb thumb-${size}" style="background:${CATEGORY_TINT[cat] || '#EAF4EE'}" aria-hidden="true">${CATEGORY_ICON[cat] || '📦'}</span>`;
}

// ---------- status ----------
export const STATUS = {
  out: ['tag-bad', 'Out of stock'], reorder: ['tag-bad', 'Reorder now'], watch: ['tag-warn', 'Running low'],
  slow: ['tag-info', 'Slow moving'], healthy: ['tag-good', 'Healthy']
};
export const statusTag = s => `<span class="tag ${STATUS[s][0]}">${STATUS[s][1]}</span>`;
export function expiryTag(p) {
  if (p.expired_qty > 0) return `<span class="tag tag-bad">${p.expired_qty} expired</span>`;
  if (!p.next_expiry) return '';
  const d = p.batches?.find(b => b.expiry_date === p.next_expiry)?.days_left;
  if (d == null || d > 7) return '';
  return `<span class="tag ${d <= 2 ? 'tag-bad' : 'tag-warn'}">Expires ${d === 0 ? 'today' : d === 1 ? 'tomorrow' : `in ${d} days`}</span>`;
}
export function coverBar(p) {
  const days = p.cover_days;
  const pct = days == null ? 100 : Math.min(100, (days / Math.max(7, (p.target_days || 7) * 1.5)) * 100);
  const cls = p.status === 'reorder' || p.status === 'out' ? 'bad' : p.status === 'watch' ? 'warn' : '';
  return `<div class="cover"><span>${days == null ? 'No sales yet' : `${days} days left`}</span><div class="bar ${cls}"><i style="width:${Math.max(3, pct)}%"></i></div></div>`;
}
export const trend = pct => pct == null ? '' : `<span class="trend ${pct >= 0 ? 'up' : 'down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}%</span>`;

// ---------- grocery-style product card ----------
// opts: { price, mrp, qty, add: 'action-name', inc, dec, badge, note, href }
export function productCard(p, o) {
  const price = o.price ?? p.selling_price;
  const mrp = o.mrp ?? p.mrp;
  const control = o.qty
    ? `<div class="stepper" role="group" aria-label="Quantity of ${esc(p.name)}"><button data-action="${o.dec}" data-id="${p.id}" aria-label="One less">−</button><b>${o.qty}</b><button data-action="${o.inc}" data-id="${p.id}" aria-label="One more">+</button></div>`
    : `<button class="add-btn" data-action="${o.add}" data-id="${p.id}" ${o.disabled ? 'disabled' : ''}>${o.addLabel || 'ADD'}</button>`;
  return `<article class="pcard">
    <a class="pcard-img" href="${o.href || `#/product/${p.id}`}" aria-label="${esc(p.name)} details">${productThumb(p, 'lg')}${o.badge ? `<span class="pcard-badge">${o.badge}</span>` : ''}</a>
    ${o.note ? `<div class="pcard-note">${o.note}</div>` : ''}
    <h4 class="pcard-name">${esc(p.name)}</h4>
    <div class="pcard-unit">${esc(p.unit || '')}</div>
    <div class="pcard-foot"><div class="pcard-price"><b>${inr(price)}</b>${mrp && Number(mrp) > Number(price) ? `<s>${inr(mrp)}</s>` : ''}</div>${control}</div>
  </article>`;
}

export function categoryChips(products, current, action) {
  const cats = [...new Set(products.map(p => p.category).filter(Boolean))].sort();
  return `<div class="chips scroll-x">${['All', ...cats].map(c => `<button class="chip" data-action="${action}" data-value="${esc(c)}" aria-pressed="${current === c}">${esc(c)}</button>`).join('')}</div>`;
}

// ---------- money ----------
export function cashStrip(split, { plan = 0, animate = false } = {}) {
  const free = Math.max(0, split.safe_to_spend - plan);
  const usedPlan = Math.min(plan, split.safe_to_spend);
  const overPlan = Math.max(0, plan - split.safe_to_spend);
  const parts = [
    ['seg-safe', free], ['seg-plan', usedPlan + overPlan], ['seg-dues', split.supplier_dues_soon],
    ['seg-exp', split.upcoming_expenses], ['seg-buffer', split.operating_buffer], ['seg-draft', split.draft_orders]
  ];
  const total = parts.reduce((s, p) => s + p[1], 0) || 1;
  return `<div class="strip ${animate ? 'animate' : ''}" role="img" aria-label="How your cash is split">${parts.map(([c, v]) => `<i class="${c}" style="flex-basis:${(v / total) * 100}%;${v ? '' : 'display:none'}"></i>`).join('')}</div>`;
}
export function stripLegend(split, plan = 0, planLabel = 'This purchase') {
  const items = [
    ['seg-safe', 'Free to spend', Math.max(0, split.safe_to_spend - plan)],
    ...(plan ? [['seg-plan', planLabel, plan]] : []),
    ['seg-dues', 'Supplier dues this week', split.supplier_dues_soon],
    ['seg-exp', 'Upcoming bills', split.upcoming_expenses],
    ['seg-buffer', 'Safety buffer', split.operating_buffer],
    ['seg-draft', 'Draft orders', split.draft_orders]
  ].filter(i => i[2] > 0 || i[0] === 'seg-safe');
  return `<div class="legend">${items.map(([c, l, v]) => `<span><i class="${c}"></i>${l} <b>${inr(v)}</b></span>`).join('')}</div>`;
}

export function weekChart(weeks) {
  if (!weeks.length || !weeks.some(w => w.income || w.expenses)) return '<p class="empty">Weekly totals appear once you record sales and expenses.</p>';
  const max = Math.max(...weeks.flatMap(w => [w.income, w.expenses]), 1);
  const W = 400, H = 190, pad = 10, gw = (W - pad) / weeks.length;
  const bars = weeks.map((w, i) => {
    const x = pad + i * gw + gw * 0.14;
    const bw = gw * 0.34;
    const hi = (w.income / max) * (H - 40);
    const he = (w.expenses / max) * (H - 40);
    return `<rect class="inc" x="${x}" y="${H - 22 - hi}" width="${bw}" height="${hi}" rx="4" style="animation-delay:${i * 70}ms"><title>Week of ${esc(w.label)}: sales ${inr(w.income)}</title></rect>
      <rect class="exp" x="${x + bw + 4}" y="${H - 22 - he}" width="${bw}" height="${he}" rx="4" style="animation-delay:${i * 70 + 40}ms"><title>Week of ${esc(w.label)}: money out ${inr(w.expenses)}</title></rect>
      <text x="${x + bw}" y="${H - 6}" text-anchor="middle">${esc(w.label)}</text>`;
  }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly sales and money out">${bars}</svg>
    <div class="legend"><span><i class="seg-safe"></i>Sales</span><span><i class="seg-exp"></i>Money out</span></div>`;
}

// Profit/loss bars for several months (green up, red down).
export function profitChart(months) {
  const vals = months.map(m => m.net_profit);
  const max = Math.max(...vals.map(Math.abs), 1);
  const W = 420, H = 200, mid = 100, gw = W / months.length;
  return `<svg class="chart pl-chart" viewBox="0 0 ${W} ${H + 24}" role="img" aria-label="Profit or loss by month">
    <line x1="0" x2="${W}" y1="${mid}" y2="${mid}" class="axis"/>
    ${months.map((m, i) => {
      const h = (Math.abs(m.net_profit) / max) * 86;
      const x = i * gw + gw * 0.22;
      const y = m.net_profit >= 0 ? mid - h : mid;
      return `<rect class="${m.net_profit >= 0 ? 'inc' : 'loss'}" x="${x}" y="${y}" width="${gw * 0.56}" height="${Math.max(2, h)}" rx="4" style="transform-origin:${x}px ${mid}px;animation-delay:${i * 60}ms"><title>${esc(m.label)}: ${m.net_profit >= 0 ? 'profit' : 'loss'} ${inr(Math.abs(m.net_profit))}</title></rect>
        <text x="${x + gw * 0.28}" y="${H + 16}" text-anchor="middle">${esc(m.label.split(' ')[0].slice(0, 3))}${m.is_current ? '*' : ''}</text>`;
    }).join('')}
  </svg>`;
}

export function sparkBars(series, { height = 70 } = {}) {
  const max = Math.max(...series, 1);
  const W = 280, gw = W / series.length;
  return `<svg class="chart spark" viewBox="0 0 ${W} ${height + 16}" role="img" aria-label="Units sold per day, last 14 days">
    ${series.map((v, i) => { const h = (v / max) * height; return `<rect class="inc" x="${i * gw + 2}" y="${height - h}" width="${gw - 4}" height="${Math.max(1, h)}" rx="3" style="animation-delay:${i * 30}ms"><title>${v} sold</title></rect>`; }).join('')}
    <text x="0" y="${height + 13}">14 days ago</text><text x="${W}" y="${height + 13}" text-anchor="end">today</text>
  </svg>`;
}

export function ring(score) {
  const c = 2 * Math.PI * 52;
  return `<div class="ring"><svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52"/><circle class="val" cx="60" cy="60" r="52" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-target="${c * (1 - score / 100)}"/></svg>
    <div class="label"><div><b>${score}</b><br><span>of 100</span></div></div></div>`;
}
export const meter = (label, v) => `<div class="meter"><div><span>${label}</span><b>${v}</b></div><div class="bar ${v < 40 ? 'bad' : v < 70 ? 'warn' : ''}"><i style="width:${Math.max(3, v)}%"></i></div></div>`;
export const skeleton = (n = 3) => Array.from({ length: n }, (_, i) => `<div class="skel" style="width:${90 - i * 15}%;margin:12px 0"></div>`).join('');
export const empty = (text, action = '') => `<div class="empty"><p>${text}</p>${action}</div>`;
export const money = (v, { sign = false } = {}) => `<span class="money ${v < 0 ? 'neg' : ''}">${sign && v > 0 ? '+' : v < 0 ? '−' : ''}${inr(Math.abs(v))}</span>`;
export const supplierOptions = selected => `<option value="">No supplier</option>` + S().suppliers.map(s => `<option value="${s.id}" ${s.id === selected ? 'selected' : ''}>${esc(s.name)}</option>`).join('');
export const LANG_OPTIONS = [['en', 'English'], ['hi', 'हिन्दी Hindi'], ['kn', 'ಕನ್ನಡ Kannada'], ['ta', 'தமிழ் Tamil'], ['te', 'తెలుగు Telugu']];
export const langSelect = (name, value) => `<select class="select" name="${name}">${LANG_OPTIONS.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
export const sourceLabel = s => ({ groq: 'Answered by Groq', gemini: 'Written by Gemini', rules: 'Offline rules (add an AI key for smarter answers)', template: 'Template' }[s] || '');
export const waLink = (phone, text) => {
  const digits = String(phone || '').replace(/\D/g, '');
  const to = digits.length === 10 ? '91' + digits : digits.length >= 11 ? digits : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
};
export const telLink = phone => `tel:${String(phone || '').replace(/[^\d+]/g, '')}`;
export { plural, I };

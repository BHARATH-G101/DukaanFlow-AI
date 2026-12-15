// Doodle product illustrations, drawn as inline SVG.
// Each product gets a shape (milk pouch, chips packet, bottle...) and a colour,
// picked from its name/category, so new products get art automatically.
// Owners can pick a different picture; it is saved on the product as image_url = 'art:...'.

const INK = '#1E2B24';
const S = `stroke="${INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"`;
const s2 = `stroke="${INK}" stroke-width="2" stroke-linecap="round" fill="none"`;

const label = (x, y, w, text, size = 9) => {
  const fit = text.length * size * 0.68 > w - 8 ? ` textLength="${w - 8}" lengthAdjust="spacingAndGlyphs"` : '';
  return `
  <rect x="${x}" y="${y}" width="${w}" height="${size + 7}" rx="4" fill="#fff" ${S} stroke-width="2"/>
  <text x="${x + w / 2}" y="${y + size + 2.5}" text-anchor="middle" font-family="Bricolage Grotesque, Figtree, sans-serif" font-weight="800" font-size="${size}" fill="${INK}" letter-spacing=".5"${fit}>${text}</text>`;
};
const shine = (x, y, h) => `<path d="M${x} ${y} v${h}" stroke="#fff" stroke-width="3.5" stroke-linecap="round" opacity=".7"/>`;
const shadow = (rx = 30) => `<ellipse cx="60" cy="106" rx="${rx}" ry="5" fill="${INK}" opacity=".12"/>`;
const sparkle = (x, y) => `<path d="M${x} ${y - 5} v10 M${x - 5} ${y} h10" ${s2}/>`;
const zig = (x1, x2, y, up = true) => {
  let d = `M${x1} ${y}`;
  for (let x = x1, i = 0; x < x2; x += 4, i++) d += ` L${Math.min(x + 4, x2)} ${y + (i % 2 ? 0 : up ? -3 : 3)}`;
  return `<path d="${d}" ${s2}/>`;
};

const SHAPES = {
  pouch: (c, c2, t) => `${shadow(26)}
    <path d="M36 30 L84 30 L88 96 Q60 103 32 96 Z" fill="${c}" ${S}/>
    <rect x="34" y="22" width="52" height="10" rx="3" fill="${c2}" ${S}/>${zig(36, 84, 27)}
    ${label(40, 52, 40, t)}
    <path d="M60 74 q-7 9 0 13 q7 -4 0 -13z" fill="#fff" ${S} stroke-width="2"/>${shine(42, 38, 50)}${sparkle(98, 30)}`,
  butter: (c, c2, t) => `${shadow(36)}
    <path d="M26 54 L42 40 L96 40 L80 54 Z" fill="${c2}" ${S}/>
    <path d="M80 54 L96 40 L96 74 L80 90 Z" fill="${c}" ${S} opacity=".85"/>
    <rect x="26" y="54" width="54" height="36" rx="3" fill="${c}" ${S}/>
    ${label(31, 64, 44, t, 8)}${sparkle(100, 26)}`,
  tub: (c, c2, t) => `${shadow(30)}
    <path d="M32 46 L88 46 L81 98 Q60 103 39 98 Z" fill="${c}" ${S}/>
    <ellipse cx="60" cy="46" rx="29" ry="8" fill="${c2}" ${S}/>
    ${label(40, 62, 40, t)}${shine(40, 54, 36)}${sparkle(22, 34)}`,
  cheese: (c, c2, t) => `${shadow(36)}
    <path d="M24 84 L96 84 L96 56 L36 44 Z" fill="${c}" ${S}/>
    <path d="M24 84 L36 44" ${S}/>
    <circle cx="58" cy="68" r="5" fill="${c2}" ${S} stroke-width="2"/><circle cx="78" cy="74" r="4" fill="${c2}" ${S} stroke-width="2"/><circle cx="44" cy="76" r="3" fill="${c2}" ${S} stroke-width="2"/>
    <text x="72" y="62" text-anchor="middle" font-family="Bricolage Grotesque, sans-serif" font-weight="800" font-size="9" fill="${INK}">${t}</text>${sparkle(100, 32)}`,
  bread: (c, c2, t) => `${shadow(36)}
    <path d="M24 66 Q24 38 50 38 L74 38 Q98 38 96 62 L96 92 L24 92 Z" fill="${c}" ${S}/>
    <path d="M40 46 q-4 8 0 14 M58 44 q-4 8 0 16 M76 46 q-4 8 0 14" ${s2}/>
    ${label(36, 68, 48, t)}${sparkle(104, 34)}`,
  chips: (c, c2, t, motif = 'chips') => `${shadow(28)}
    <path d="M34 26 Q60 20 86 26 L90 96 Q60 102 30 96 Z" fill="${c}" ${S}/>${zig(36, 84, 31, false)}${zig(34, 86, 91)}
    ${motif === 'chips'
      ? `<ellipse cx="52" cy="72" rx="11" ry="7" fill="${c2}" ${S} stroke-width="2" transform="rotate(-18 52 72)"/><ellipse cx="68" cy="76" rx="10" ry="6" fill="${c2}" ${S} stroke-width="2" transform="rotate(14 68 76)"/>`
      : `<path d="M44 70 q6 -8 12 0 t12 0 t12 0 M44 80 q6 -8 12 0 t12 0 t12 0" ${s2} stroke-width="3"/>`}
    ${label(38, 42, 44, t)}${shine(40, 40, 44)}${sparkle(100, 24)}`,
  biscuit: (c, c2, t) => `${shadow(42)}
    <rect x="18" y="44" width="84" height="38" rx="8" fill="${c}" ${S}/>
    <path d="M18 50 l-4 3 l4 3 l-4 3 l4 3 l-4 3 l4 3 l-4 3 l4 3 M102 50 l4 3 l-4 3 l4 3 l-4 3 l4 3 l-4 3 l4 3 l-4 3" ${s2}/>
    <circle cx="36" cy="63" r="11" fill="${c2}" ${S} stroke-width="2"/><circle cx="33" cy="60" r="1.4" fill="${INK}"/><circle cx="39" cy="62" r="1.4" fill="${INK}"/><circle cx="35" cy="67" r="1.4" fill="${INK}"/>
    ${label(52, 55, 42, t, 8)}${sparkle(98, 28)}`,
  sack: (c, c2, t, motif = 'grain') => `${shadow(32)}
    <path d="M38 34 Q30 60 30 90 Q60 100 90 90 Q90 60 82 34 Z" fill="${c}" ${S}/>
    <path d="M38 34 Q46 22 52 30 Q60 20 68 30 Q74 22 82 34" fill="${c2}" ${S}/>
    <path d="M40 36 Q60 42 80 36" ${s2}/>
    ${label(40, 56, 40, t)}
    ${motif === 'wheat'
      ? `<path d="M60 92 v-14 M60 82 l-5 -4 M60 82 l5 -4 M60 87 l-5 -4 M60 87 l5 -4" ${s2}/>`
      : `<circle cx="52" cy="84" r="2" fill="${INK}"/><circle cx="60" cy="87" r="2" fill="${INK}"/><circle cx="68" cy="84" r="2" fill="${INK}"/>`}
    ${sparkle(100, 30)}`,
  dal: (c, c2, t) => `${shadow(28)}
    <path d="M36 30 L84 30 L88 96 Q60 102 32 96 Z" fill="#FFF8E6" ${S}/>
    <rect x="34" y="22" width="52" height="10" rx="3" fill="${c2}" ${S}/>
    ${[[46, 70], [56, 78], [66, 70], [74, 82], [50, 86], [62, 90], [42, 80], [70, 92], [58, 64]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="${c}" stroke="${INK}" stroke-width="1.5"/>`).join('')}
    ${label(40, 42, 40, t)}${sparkle(100, 26)}`,
  oil: (c, c2, t) => `${shadow(26)}
    <path d="M38 38 L74 26 L82 32 L86 96 Q60 102 34 96 Z" fill="${c}" ${S}/>
    <rect x="72" y="16" width="10" height="12" rx="2" fill="${c2}" ${S} transform="rotate(-18 77 22)"/>
    <circle cx="60" cy="80" r="7" fill="${c2}" ${S} stroke-width="2"/>
    ${[0, 60, 120, 180, 240, 300].map(a => `<ellipse cx="60" cy="69" rx="3" ry="5" fill="#FFD95A" stroke="${INK}" stroke-width="1.5" transform="rotate(${a} 60 80)"/>`).join('')}
    ${label(40, 48, 40, t)}${shine(42, 44, 44)}${sparkle(24, 30)}`,
  smallpack: (c, c2, t) => `${shadow(26)}
    <rect x="36" y="30" width="48" height="70" rx="6" fill="${c}" ${S}/>
    <path d="M36 42 h48" ${s2}/>
    ${label(40, 54, 40, t)}
    <path d="M52 84 l4 -5 l4 5 l4 -5 l4 5" ${s2}/>${sparkle(98, 28)}`,
  box: (c, c2, t, motif = 'leaf') => `${shadow(32)}
    <path d="M30 44 L44 32 L92 32 L78 44 Z" fill="${c2}" ${S}/>
    <path d="M78 44 L92 32 L92 86 L78 98 Z" fill="${c}" ${S} opacity=".85"/>
    <rect x="30" y="44" width="48" height="54" rx="2" fill="${c}" ${S}/>
    ${label(34, 52, 40, t, 8)}
    ${motif === 'leaf' ? `<path d="M46 90 q8 -18 20 -10 q-10 4 -20 10z" fill="#7BC67E" ${S} stroke-width="2"/>`
      : motif === 'bubbles' ? `<circle cx="46" cy="84" r="5" fill="#fff" ${S} stroke-width="2"/><circle cx="58" cy="88" r="3.5" fill="#fff" ${S} stroke-width="2"/><circle cx="64" cy="80" r="4" fill="#fff" ${S} stroke-width="2"/>`
        : `<path d="M44 86 h22" ${s2}/>`}
    ${sparkle(104, 26)}`,
  jar: (c, c2, t, motif = 'bean') => `${shadow(26)}
    <rect x="38" y="22" width="44" height="14" rx="4" fill="${c2}" ${S}/>
    <path d="M36 38 Q34 36 38 36 L82 36 Q86 36 84 40 L86 92 Q86 100 78 100 L42 100 Q34 100 34 92 Z" fill="${c}" ${S}/>
    ${label(40, 52, 40, t, 8)}
    ${motif === 'bean' ? `<ellipse cx="60" cy="82" rx="6" ry="8" fill="#7A4A2A" ${S} stroke-width="2"/><path d="M60 75 q-3 7 0 14" ${s2}/>` : `<circle cx="60" cy="82" r="7" fill="#fff" ${S} stroke-width="2"/>`}
    ${shine(42, 44, 46)}${sparkle(22, 30)}`,
  bottle: (c, c2, t) => `${shadow(20)}
    <rect x="53" y="14" width="14" height="8" rx="2" fill="${c2}" ${S}/>
    <path d="M54 22 L66 22 L66 32 Q80 40 80 56 L80 96 Q80 102 74 102 L46 102 Q40 102 40 96 L40 56 Q40 40 54 32 Z" fill="${c}" ${S}/>
    ${label(40, 60, 40, t, 8)}
    <circle cx="52" cy="86" r="2.5" fill="#fff" opacity=".8"/><circle cx="62" cy="92" r="2" fill="#fff" opacity=".8"/><circle cx="68" cy="84" r="1.6" fill="#fff" opacity=".8"/>
    ${shine(46, 44, 10)}${sparkle(96, 30)}`,
  carton: (c, c2, t) => `${shadow(28)}
    <path d="M38 34 L60 22 L82 34 Z" fill="${c2}" ${S}/>
    <rect x="38" y="34" width="44" height="66" rx="3" fill="${c}" ${S}/>
    <rect x="66" y="16" width="5" height="12" rx="1.5" fill="#fff" ${S} stroke-width="2"/>
    <circle cx="60" cy="80" r="10" fill="#FFB347" ${S} stroke-width="2"/><path d="M60 72 v16 M52 80 h16" stroke="#fff" stroke-width="1.5"/>
    ${label(42, 46, 36, t, 8)}${sparkle(98, 30)}`,
  noodles: (c, c2, t) => `${shadow(38)}
    <rect x="20" y="38" width="80" height="54" rx="8" fill="${c}" ${S}/>${zig(24, 96, 44, false)}
    <path d="M30 76 q5 -8 10 0 t10 0 t10 0 t10 0 t10 0 t10 0" ${s2} stroke-width="3"/>
    <path d="M30 84 q5 -8 10 0 t10 0 t10 0 t10 0 t10 0 t10 0" ${s2} stroke-width="3"/>
    ${label(36, 52, 48, t)}${sparkle(104, 28)}`,
  ketchup: (c, c2, t) => `${shadow(22)}
    <path d="M52 16 L68 16 L70 30 L50 30 Z" fill="${c2}" ${S}/>
    <path d="M48 30 L72 30 Q82 40 82 58 L82 94 Q82 102 74 102 L46 102 Q38 102 38 94 L38 58 Q38 40 48 30 Z" fill="${c}" ${S}/>
    <circle cx="60" cy="82" r="9" fill="#E8443A" ${S} stroke-width="2"/><path d="M56 73 l4 3 l4 -3" stroke="#3E8E41" stroke-width="2.5" fill="none" stroke-linecap="round"/>
    ${label(42, 50, 36, t, 8)}${shine(44, 40, 14)}${sparkle(98, 28)}`,
  soap: (c, c2, t) => `${shadow(40)}
    <rect x="22" y="48" width="76" height="40" rx="20" fill="${c}" ${S}/>
    <rect x="30" y="56" width="60" height="24" rx="12" fill="${c2}" ${S} stroke-width="2"/>
    <text x="60" y="72" text-anchor="middle" font-family="Bricolage Grotesque, sans-serif" font-weight="800" font-size="10" fill="${INK}">${t}</text>
    <circle cx="90" cy="36" r="7" fill="#fff" ${S} stroke-width="2"/><circle cx="100" cy="26" r="4" fill="#fff" ${S} stroke-width="2"/><circle cx="78" cy="30" r="3" fill="#fff" ${S} stroke-width="2"/>`,
  shampoo: (c, c2, t) => `${shadow(22)}
    <rect x="48" y="14" width="24" height="14" rx="4" fill="${c2}" ${S}/>
    <path d="M42 30 L78 30 Q84 30 84 38 L82 96 Q82 102 76 102 L44 102 Q38 102 38 96 L36 38 Q36 30 42 30 Z" fill="${c}" ${S}/>
    ${label(40, 52, 40, t, 7)}
    <path d="M50 80 q10 -10 20 0 q-10 10 -20 0z" fill="#fff" ${S} stroke-width="2"/>${shine(44, 38, 50)}${sparkle(98, 24)}`,
  dishbar: (c, c2, t) => `${shadow(38)}
    <rect x="22" y="50" width="76" height="36" rx="10" fill="${c}" ${S}/>
    <circle cx="40" cy="68" r="10" fill="#FFE45C" ${S} stroke-width="2"/><path d="M40 60 v16 M32 68 h16 M34 62 l12 12 M46 62 l-12 12" stroke="${INK}" stroke-width="1.2"/>
    ${label(56, 60, 36, t, 8)}${sparkle(100, 36)}`,
  generic: (c, c2, t) => SHAPES.box(c, c2, t, 'line')
};

// [match, shape, label, main colour, accent colour, motif]
const RULES = [
  [/milk/i, 'pouch', 'MILK', '#E9F1FF', '#5B8DEF'],
  [/butter|ghee/i, 'butter', 'BUTTER', '#FFE27A', '#FFF3B8'],
  [/\b(dahi|curd|yogh?urt|lassi)\b/i, 'tub', 'CURD', '#F4F8FF', '#6CB4EE'],
  [/paneer/i, 'tub', 'PANEER', '#FFFFFF', '#9AD3A6'],
  [/cheese/i, 'cheese', 'CHEESE', '#FFD34D', '#FFF0A8'],
  [/bread|bun|pav/i, 'bread', 'BREAD', '#D99A5B', '#F3D3A5'],
  [/cream\s*&?\s*onion|cream and onion/i, 'chips', 'CHIPS', '#7CCB7A', '#FFE7A0', 'chips'],
  [/chips|lay'?s|wafer/i, 'chips', 'CHIPS', '#4F86E8', '#FFD166', 'chips'],
  [/kurkure|bhujia|namkeen|mixture|\bsev\b|mad angles|puffs|snack/i, 'chips', 'SNACK', ['#F26B3A', '#E9548E', '#8E62D9', '#2FA37A'], '#FFD166', 'squiggle'],
  [/biscuit|cookie|marie|parle|good ?day|fantasy|bourbon|cracker|rusk/i, 'biscuit', 'BISCUIT', ['#F6B042', '#4F86E8', '#D2453C', '#6A4BA8'], '#E7B57A'],
  [/noodle|maggi|pasta|yippee/i, 'noodles', 'NOODLES', '#FFCF33', '#E2402F'],
  [/dishwash|vim\b|pril/i, 'dishbar', 'DISH', '#7CCB45', '#C7EE94'],
  [/basmati|rice|poha/i, 'sack', 'RICE', '#F7F3E8', '#4FA36B', 'grain'],
  [/dal|lentil|chana|moong|rajma|pulse/i, 'dal', 'DAL', '#F2B233', '#E97B3C'],
  [/oil/i, 'oil', 'OIL', '#FFE36E', '#F2A33A'],
  [/atta|flour|maida|besan|sooji|rava/i, 'sack', 'ATTA', '#F4D9A6', '#D98B3A', 'wheat'],
  [/salt/i, 'smallpack', 'SALT', '#E94F4F', '#FFFFFF'],
  [/sugar|jaggery/i, 'smallpack', 'SUGAR', '#F5F5F5', '#9BC8F2'],
  [/masala|spice|chilli|turmeric|haldi|jeera/i, 'smallpack', 'MASALA', '#E2603C', '#F7C948'],
  [/tea|chai/i, 'box', 'TEA', '#C9473F', '#E9786F', 'leaf'],
  [/coffee|bru|nescaf/i, 'jar', 'COFFEE', '#6B4630', '#C9A27E', 'bean'],
  [/horlicks|boost|bournvita|health drink|malt/i, 'jar', 'MALT', '#3F7CC9', '#F2C14E', 'dot'],
  [/sprite|7 ?up|lemon soda/i, 'bottle', 'LEMON', '#5CC77A', '#2E8B57'],
  [/thums|cola|coke|pepsi|soda|soft drink|fanta/i, 'bottle', 'COLA', '#C9302C', '#3B2A20'],
  [/juice|real |tropicana|maaza|frooti/i, 'carton', 'JUICE', '#FF9F43', '#FFD08A'],
  [/water/i, 'bottle', 'WATER', '#BFE6FF', '#3E9BD6'],
  [/ketchup|sauce/i, 'ketchup', 'KETCHUP', '#E8443A', '#FFFFFF'],
  [/jam|honey|pickle/i, 'jar', 'JAM', '#E85D75', '#F6C2CC', 'dot'],
  [/soap|beauty bar|body wash/i, 'soap', 'SOAP', '#BFE3F5', '#FFFFFF'],
  [/shampoo|conditioner|hair oil/i, 'shampoo', 'SHAMPOO', '#F27EB0', '#FFFFFF'],
  [/toothpaste|colgate|pepsodent/i, 'smallpack', 'PASTE', '#E23E3E', '#FFFFFF'],
  [/detergent|surf|wash|ariel|tide|\brin\b/i, 'box', 'WASH', '#3B6FD8', '#7FA6F0', 'bubbles'],
  [/egg/i, 'box', 'EGGS', '#F3E2C6', '#FFFFFF', 'line']
];
const CATEGORY_FALLBACK = {
  'dairy & bread': ['tub', 'DAIRY', '#F4F8FF', '#6CB4EE'],
  snacks: ['chips', 'SNACK', '#F26B3A', '#FFD166', 'squiggle'],
  biscuits: ['biscuit', 'BISCUITS', '#F6B042', '#C8843A'],
  'personal care': ['shampoo', 'CARE', '#8FD3C3', '#FFFFFF'],
  household: ['box', 'HOME', '#6DB1E8', '#A8D2F5', 'bubbles']
};

const hash = s => [...String(s)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);

export function artSpec(p) {
  const hay = `${p.name || ''} ${p.brand || ''}`;
  const rule = RULES.find(r => r[0].test(hay));
  if (rule) {
    const spec = rule.slice(1);
    if (Array.isArray(spec[2])) spec[2] = spec[2][hash(p.name) % spec[2].length];
    return spec;
  }
  const cat = CATEGORY_FALLBACK[String(p.category || '').toLowerCase()];
  if (cat) return cat;
  const word = String(p.name || 'ITEM').split(/\s+/).pop().slice(0, 7).toUpperCase();
  return ['generic', word.replace(/[^A-Z0-9]/g, '') || 'ITEM', '#9AD3A6', '#D8F0DE'];
}

// Every picture an owner can pick. The id is what gets saved with the product.
const artId = ([, text, c]) => `art:${text}-${c.slice(1)}`.toLowerCase();
export const ART = (() => {
  const all = new Map();
  for (const [, shape, text, colours, accent, motif] of RULES) {
    for (const c of [].concat(colours)) { const spec = [shape, text, c, accent, motif]; all.set(artId(spec), spec); }
  }
  for (const spec of [...Object.values(CATEGORY_FALLBACK), ['generic', 'ITEM', '#9AD3A6', '#D8F0DE']]) all.set(artId(spec), spec);
  return all;
})();
export const artName = id => { const text = ART.get(id)?.[1] || ''; return text.charAt(0) + text.slice(1).toLowerCase(); };

// The picked picture, or one matched to the product's name.
export function productArt(p) {
  const [shape, text, c, c2, motif] = ART.get(p.image_url) || artSpec(p);
  return `<svg class="pimg" viewBox="0 0 120 120" aria-hidden="true">${(SHAPES[shape] || SHAPES.generic)(c, c2, text, motif)}</svg>`;
}

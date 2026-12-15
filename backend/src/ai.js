// AI layer: Groq (fast chat) and Google Gemini (brief, reports, multilingual writing).
// Each provider backs up the other; if neither is configured or both fail,
// transparent rule-based answers keep the app useful.
import { inr, rulesBrief } from './logic.js';

export const LANGS = { en: 'English', hi: 'Hindi', kn: 'Kannada', ta: 'Tamil', te: 'Telugu' };

export function aiStatus() {
  return { groq: Boolean(process.env.GROQ_API_KEY), gemini: Boolean(process.env.GEMINI_API_KEY) };
}

// Tried in order. If a provider retires or rate-limits one model, the next one answers.
const unique = list => [...new Set(list.filter(Boolean))];
const MODELS = {
  groq: () => unique([process.env.GROQ_MODEL, 'openai/gpt-oss-120b', 'openai/gpt-oss-20b']),
  gemini: () => unique([process.env.GEMINI_MODEL, 'gemini-3.8-flash', 'gemini-flash-latest'])
};

async function callGroq(model, messages, { json = false, maxTokens = 900 } = {}) {
  const reasoning = model.includes('gpt-oss');
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, messages, temperature: 0.2,
      max_completion_tokens: maxTokens + (reasoning ? 700 : 0), // room to think before the answer
      ...(reasoning ? { reasoning_effort: 'low', include_reasoning: false } : {}),
      ...(json ? { response_format: { type: 'json_object' } } : {})
    }),
    signal: AbortSignal.timeout(25_000)
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
  const choice = (await res.json()).choices?.[0];
  if (choice?.finish_reason === 'length') throw new Error('answer was cut off');
  return choice?.message?.content?.trim() || '';
}

async function callGemini(model, messages, { json = false } = {}) {
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const contents = messages.filter(m => m.role !== 'system').map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents,
      ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
      generationConfig: { maxOutputTokens: 4096, ...(json ? { responseMimeType: 'application/json' } : {}), ...(model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) }
    }),
    signal: AbortSignal.timeout(40_000)
  });
  if (!res.ok) throw new Error(`${res.status}: ${(await res.text()).slice(0, 200)}`);
  const candidate = (await res.json()).candidates?.[0];
  if (candidate?.finishReason === 'MAX_TOKENS') throw new Error('answer was cut off');
  return candidate?.content?.parts?.filter(p => !p.thought).map(p => p.text || '').join('').trim() || '';
}

async function complete(messages, { prefer = 'groq', ...opts } = {}) {
  const status = aiStatus();
  const call = { groq: callGroq, gemini: callGemini };
  for (const provider of prefer === 'gemini' ? ['gemini', 'groq'] : ['groq', 'gemini']) {
    if (!status[provider]) continue;
    for (const model of MODELS[provider]()) {
      try {
        const text = await call[provider](model, messages, opts);
        if (text) return { text, source: provider };
      } catch (error) {
        console.warn(`[ai] ${provider} ${model} failed:`, error.message);
        if (/^401|^403/.test(error.message)) break; // a wrong key fails for every model
      }
    }
  }
  return null;
}

function parseJson(text) {
  try {
    return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, ''));
  } catch {
    return null;
  }
}

const plLine = m => `${m.label}${m.is_current ? ` (so far, ${m.days_elapsed} of ${m.days_in_month} days)` : ''}: sales ${m.revenue}; cost of goods ${m.cogs}; gross profit ${m.gross_profit} (${m.gross_margin_pct}% margin); running costs ${m.expense_total} (${Object.entries(m.expenses).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') || 'none'}); other income ${m.other_income}; NET ${m.net_profit >= 0 ? 'PROFIT' : 'LOSS'} ${Math.abs(m.net_profit)}${m.is_current ? `; on pace for month-end net ${m.projected_net}` : ''}; cash in ${m.cash_in}; cash out ${m.cash_out}; stock written off ${m.wastage}`;
const productRefs = snap => new Map(snap.products.map((p, i) => [`P${i + 1}`, p.id]));
const customerRefs = snap => new Map(snap.customers.map((c, i) => [`C${i + 1}`, c.id]));

// Everything the assistant may use, as compact text: it must fit the free AI plans' per-minute limits.
// Every figure is already worked out by logic.js, so the model explains numbers and never computes them.
export function buildContext(snap, { question = '' } = {}) {
  const m = snap.metrics;
  const months = snap.months;
  const month = months[months.length - 1];
  const q = question.toLowerCase();
  const refOf = new Map([...productRefs(snap)].map(([r, id]) => [id, r]));
  const custRef = new Map([...customerRefs(snap)].map(([r, id]) => [id, r]));
  const rank = { out: 0, reorder: 1, watch: 2, slow: 3, healthy: 4 };
  const asked = p => p.name.toLowerCase().split(/[^a-z0-9]+/).some(w => w.length > 3 && q.includes(w));
  const listed = [...snap.products].sort((a, b) => Number(asked(b)) - Number(asked(a)) || rank[a.status] - rank[b.status] || b.daily_sales - a.daily_sales).slice(0, 60);
  const owing = snap.customers.filter(c => c.balance > 0);
  const list = (title, rows, none) => `${title}\n${rows.length ? rows.join('\n') : none}`;
  return [
    `SHOP: ${snap.store.name}, ${snap.store.city || 'city not set'}. Today is ${snap.today}. All money in rupees.`,
    `BALANCE: cash in hand ${m.cash_available}; customers owe the shop ${m.receivables} (overdue ${m.overdue_total} from ${m.overdue_count}); shop owes suppliers ${m.supplier_dues_total}; net position ${m.net_position}.
SAFE TO SPEND TODAY: ${m.safe_to_spend} = cash ${m.cash_available} - supplier dues within 7 days ${m.split.supplier_dues_soon} - bills this week ${m.split.upcoming_expenses} - safety buffer ${m.split.operating_buffer} - draft orders ${m.split.draft_orders}.
SAFE TO ORDER TODAY: ${m.safe_to_order} (the part of safe-to-spend that the order plan below uses). Sales today: ${m.today_sales}. Sales this month vs same days last month: ${m.sales_change_percent}%.
BUSINESS HEALTH: ${m.health}/100 (cash ${m.scores.cash}, stock ${m.scores.stock}, collections ${m.scores.collections}, profit ${m.scores.profit}).`,
    `PROFIT AND LOSS\n${plLine(month)}\n${plLine(months[months.length - 2])}`,
    list(`ORDER PLAN FOR TODAY (most urgent first, within budget ${snap.plan.budget}, total ${snap.plan.total}, left after ${snap.plan.remaining})`,
      snap.plan.items.map(i => `${refOf.get(i.product_id)} ${i.name}: buy ${i.qty}${i.partial ? ` of ${i.full_qty} needed` : ''}, cost ${i.cost}, from ${i.supplier_name}. ${i.reason}`), 'Nothing needs ordering.'),
    ...(snap.plan.deferred.length ? [`WAIT FOR MORE CASH: ${snap.plan.deferred.map(i => `${i.name} ${i.qty} for ${i.cost}`).join('; ')}`] : []),
    list(`BEST SELLERS THIS MONTH (by sales value)`, month.top_products.map((t, i) => `${i + 1}. ${t.name}: ${t.units} units, sales ${t.revenue}, gross profit ${t.profit}`), 'No sales recorded this month.'),
    `SELLING SPEED NOW: ${[...snap.products].filter(p => p.daily_sales > 0).sort((a, b) => b.daily_sales - a.daily_sales).slice(0, 8).map(p => `${p.name} ${p.daily_sales}/day${p.trend_pct != null ? ` (${p.trend_pct >= 0 ? '+' : ''}${p.trend_pct}% vs last week)` : ''}`).join('; ') || 'not known yet'}`,
    list(`STOCK (${snap.products.length} products${listed.length < snap.products.length ? `, ${listed.length} most relevant shown` : ''}; ${m.reorder_count} at reorder point, ${m.slow_count} slow)
ref | product | status | in stock | sold/day | days left | reorder at | on order | suggested order | cost | price | supplier`,
      listed.map(p => `${refOf.get(p.id)} | ${p.name} ${p.unit || ''} | ${p.status} | ${p.stock} | ${p.daily_sales} | ${p.cover_days ?? '-'} | ${p.reorder_point} | ${p.on_order} | ${p.suggested_qty} | ${p.unit_cost} | ${p.selling_price} | ${p.supplier_name}`), 'No products yet.'),
    list('EXPIRING WITHIN 7 DAYS OR EXPIRED', snap.expiring.map(e => `${refOf.get(e.id)} ${e.name}: ${e.expired_qty ? `${e.expired_qty} expired` : `${e.expiring_qty} expire in ${e.days_left} days`}; ${e.at_risk_qty} may not sell, worth ${e.value_at_risk}`), 'None.'),
    list('KHATA (customers who owe)', owing.slice(0, 25).map(c => `${custRef.get(c.id)} ${c.name}: ${c.balance}, ${c.days_overdue} days pending, usually pays in ${c.usual_pay_days}${c.overdue ? ', OVERDUE' : ''}`), 'Nobody owes anything.'),
    list('SUPPLIERS', snap.suppliers.slice(0, 20).map(s => `${s.name}: shop owes ${s.amount_due}${s.amount_due > 0 && s.due_in_days != null ? ` due in ${s.due_in_days} days` : ''}; delivers in ${s.avg_delivery_days} days`), 'None saved.'),
    list('CHEAPER SUPPLIER QUOTES', snap.savings.slice(0, 12).map(s => `${s.product_name}: ${s.better_price} at ${s.better_supplier} instead of ${s.current_price} at ${s.current_supplier}, saves ${s.monthly_saving} a month`), 'None.'),
    `OPEN ORDERS: ${snap.orders.filter(o => ['draft', 'placed'].includes(o.status)).slice(0, 15).map(o => `${o.product_name} ${o.quantity} (${o.status}, ${o.total})`).join('; ') || 'none'}`,
    `LATEST CASH BOOK ENTRIES: ${snap.transactions.slice(0, 8).map(t => `${t.date} ${t.type === 'income' ? '+' : '-'}${t.amount} ${t.description}`).join('; ') || 'none'}`
  ].join('\n\n');
}

const SYSTEM = `You are the business advisor inside DukaanFlow, speaking to the owner of a small Indian retail shop. You write like a careful, courteous accountant.

Accuracy
- Use only the figures in the business data. Copy them exactly; do not recalculate, estimate or round them differently.
- If the data does not hold the answer, say so in one sentence and name what to record in DukaanFlow.
- Order advice comes from ORDER PLAN FOR TODAY: use its products, quantities and costs. Never suggest spending above SAFE TO SPEND TODAY. If the owner asks about a larger amount, say it is not safe and what to do first.
- A loss early in the month is often rent and salary paid up front: give the month-end pace along with it.
- Answer every part of a question that has several parts.
- You cannot place orders, send messages or move money. Tell the owner where to do it in the app.

Format
- Line 1: the direct answer in one sentence, in bold.
- Then 2 to 6 bullets starting with "- ", each with the key figures. Put product names and amounts where they are easy to scan.
- Last line: "**Next step:** " and one specific action for today.
- Rupees in Indian format, like ₹12,500. Plain professional language: no emojis, headings, tables, greetings or filler.
- Never show reference codes such as P12 or C3, or words from the data layout such as "ref".`;

export async function ask({ question, history = [], lang = 'en', snap }) {
  const language = LANGS[lang] || 'English';
  const messages = [
    { role: 'system', content: `${SYSTEM}\n- Reply in ${language}${lang === 'en' ? '' : `, including the "Next step" label`}.\n\nBUSINESS DATA\n${buildContext(snap, { question })}` },
    ...history.slice(-6).map(h => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content).slice(0, 900) })),
    { role: 'user', content: question }
  ];
  const result = await complete(messages, { prefer: 'groq', maxTokens: 700 });
  if (result) return { answer: result.text, source: result.source };
  return { answer: rulesAnswer(question, snap), source: 'rules' };
}

const KINDS = new Set(['order', 'collect', 'supplier', 'stock', 'cash']);

export async function brief({ snap, lang = 'en' }) {
  const language = LANGS[lang] || 'English';
  const messages = [
    { role: 'system', content: `${SYSTEM}\n\nFor this task, ignore the Format section: you write the owner's morning brief in ${language}, as JSON.` },
    {
      role: 'user',
      content: `BUSINESS DATA\n${buildContext(snap)}\n\nReturn JSON only:
{"headline": "one sentence on what is safe to order or spend today", "actions": [{"kind": "order|collect|supplier|stock|cash", "target_id": "reference code of the product such as P4 (order, supplier, stock) or of the customer such as C2 (collect), else null", "title": "short imperative, max 8 words", "detail": "one sentence with the numbers"}]}
Give 3 or 4 actions, most valuable first. Cover restocking within the safe budget, expiring stock, and collections when they apply. Put reference codes only in target_id.`
    }
  ];
  const result = await complete(messages, { prefer: 'gemini', json: true, maxTokens: 800 });
  const parsed = result && parseJson(result.text);
  if (parsed?.headline && Array.isArray(parsed.actions)) {
    const ids = new Map([...productRefs(snap), ...customerRefs(snap)]);
    const actions = parsed.actions
      .filter(a => a && KINDS.has(a.kind) && a.title)
      .slice(0, 4)
      .map(a => ({ kind: a.kind, target_id: ids.get(a.target_id) || null, title: String(a.title).slice(0, 80), detail: String(a.detail || '').slice(0, 260) }));
    if (actions.length) return { headline: String(parsed.headline).slice(0, 220), actions, source: result.source };
  }
  return { ...rulesBrief(snap), source: 'rules' };
}

export async function report({ snap, month, lang = 'en' }) {
  const m = snap.months.find(x => x.month === month) || snap.months[snap.months.length - 1];
  const idx = snap.months.indexOf(m);
  const prev = idx > 0 ? snap.months[idx - 1] : null;
  const language = LANGS[lang] || 'English';
  const messages = [
    { role: 'system', content: `${SYSTEM}\n\nFor this task, use the report layout you are given instead of the Format section. Write in ${language}.` },
    {
      role: 'user',
      content: `BUSINESS DATA\n${buildContext(snap)}\n\nMONTH TO REPORT ON\n${plLine(m)}\nPaid by UPI ${m.channels.upi}, cash ${m.channels.cash}, on khata ${m.channels.credit}; khata collected ${m.collections}\nBest sellers: ${m.top_products.map(t => `${t.name} ${t.units} units, sales ${t.revenue}`).join('; ') || 'none'}\nMONTH BEFORE\n${prev ? plLine(prev) : 'not available'}

Write the report as plain text with these four parts, each starting with its title on its own line in bold:
**Summary** (3 sentences: profit or loss, sales, margin, compared with the previous month)
**What went well** (2-3 bullets)
**What to fix** (2-3 bullets, include expiring stock, overdue khata and cheaper suppliers where relevant)
**Plan for next month** (3 bullets: what to stock more of, what to cut, a money target)
Under 230 words. Use only the numbers given.`
    }
  ];
  const result = await complete(messages, { prefer: 'gemini', maxTokens: 1200 });
  if (result) return { text: result.text, source: result.source };
  return { text: rulesReport(m, prev, snap), source: 'rules' };
}

function rulesReport(m, prev, snap) {
  const result = m.net_profit >= 0 ? `a profit of ${inr(m.net_profit)}` : `a loss of ${inr(-m.net_profit)}`;
  const change = prev && prev.revenue ? Math.round(((m.revenue - prev.revenue) / prev.revenue) * 100) : null;
  const top = m.top_products.slice(0, 3).map(t => t.name).join(', ');
  return `**Summary**
${m.label}${m.is_current ? ` (${m.days_elapsed} of ${m.days_in_month} days)` : ''}: sales of ${inr(m.revenue)} at a ${m.gross_margin_pct}% gross margin, and ${result} after running costs of ${inr(m.expense_total)}.${change != null ? ` Sales are ${change >= 0 ? 'up' : 'down'} ${Math.abs(change)}% on ${prev.label}.` : ''}${m.is_current ? ` At this pace the month ends near ${inr(m.projected_net)} net.` : ''}
**What went well**
- Best sellers: ${top || 'not enough sales recorded yet'}.
- ${inr(m.channels.upi)} came in by UPI, ${inr(m.channels.cash)} in cash.
**What to fix**
- ${snap.metrics.overdue_count} customers owe ${inr(snap.metrics.overdue_total)} past their usual time.
- ${snap.expiring.length ? `${snap.expiring.length} products are expiring soon (${inr(snap.metrics.value_at_risk)} at risk).` : 'No stock is close to expiry.'}
- ${snap.savings.length ? `Cheaper suppliers could save about ${inr(snap.metrics.savings_total)} a month.` : 'Supplier prices look competitive.'}
**Plan for next month**
- Keep fast sellers in stock: ${snap.fast_sellers.slice(0, 3).map(f => f.name).join(', ')}.
- Order less of slow movers: ${snap.products.filter(p => p.status === 'slow').map(p => p.name).slice(0, 3).join(', ') || 'none right now'}.
- Target: keep running costs under ${inr(m.expense_total)} and grow gross profit above ${inr(Math.max(m.gross_profit, m.projected_revenue * m.gross_margin_pct / 100))}.`;
}

const TEMPLATES = {
  en: (n, s, a) => `Namaste ${n}, this is ${s}. ${a} is pending from your purchases. Please pay when convenient. Thank you!`,
  hi: (n, s, a) => `नमस्ते ${n}, ${s} से। आपकी खरीदारी का ${a} बकाया है। कृपया सुविधानुसार भुगतान करें। धन्यवाद!`,
  kn: (n, s, a) => `ನಮಸ್ಕಾರ ${n}, ${s} ಇಂದ. ನಿಮ್ಮ ಖರೀದಿಯ ${a} ಬಾಕಿ ಇದೆ. ದಯವಿಟ್ಟು ಅನುಕೂಲವಾದಾಗ ಪಾವತಿಸಿ. ಧನ್ಯವಾದಗಳು!`,
  ta: (n, s, a) => `வணக்கம் ${n}, ${s} இலிருந்து. உங்கள் வாங்குதலில் ${a} நிலுவையில் உள்ளது. வசதியான போது செலுத்தவும். நன்றி!`,
  te: (n, s, a) => `నమస్కారం ${n}, ${s} నుండి. మీ కొనుగోళ్లలో ${a} బాకీ ఉంది. దయచేసి వీలైనప్పుడు చెల్లించండి. ధన్యవాదాలు!`
};

export function templateReminder(customer, storeName, lang) {
  const name = String(customer.name).replace(/\.$/, '');
  return (TEMPLATES[lang] || TEMPLATES.en)(name, storeName, inr(customer.balance));
}

export async function writeReminder({ customer, store, lang = 'en', tone = 'friendly' }) {
  const language = LANGS[lang] || 'English';
  const messages = [
    { role: 'system', content: 'You write short WhatsApp payment reminders for a neighbourhood shop in India. Warm, respectful, never threatening. Output only the message text, no quotes, max 300 characters.' },
    { role: 'user', content: `Write a ${tone === 'firm' ? 'polite but firm' : 'friendly'} reminder in ${language}.
Shop: ${store.name}. Customer: ${customer.name}. Pending amount: ${inr(customer.balance)}. Pending for ${customer.days_overdue} days (usually pays in ${customer.usual_pay_days}).
Mention the amount exactly as written. Include a thank-you. ${store.upi_id ? `UPI ID for payment: ${store.upi_id}.` : ''}` }
  ];
  const result = await complete(messages, { prefer: 'gemini', maxTokens: 300 });
  if (result) return { message: result.text.replace(/^["']|["']$/g, '').slice(0, 500), source: result.source };
  return { message: templateReminder(customer, store.name, lang), source: 'rules' };
}

// Answers written by the app itself (English) when no AI provider is reachable.
// Same layout as the AI: a bold direct answer, the figures, then one next step.
const signed = v => (v < 0 ? `-${inr(-v)}` : inr(v));
const days = n => `${n} ${n === 1 ? 'day' : 'days'}`;
const COMMON_WORDS = new Set(['real', 'good', 'gold', 'fresh', 'power', 'easy', 'wash', 'classic', 'premium', 'original', 'simply', 'smart', 'health', 'drink', 'cream', 'style', 'india', 'magic', 'instant', 'strength', 'shine', 'minute', 'gate', 'stock', 'product', 'item', 'with']);

const TOPICS = [
  { // how much is safe to use
    match: /safe|spend|afford|how much (can|should) i (use|order|buy)/,
    build({ metrics: m }) {
      return {
        head: `You can safely spend ${inr(m.safe_to_spend)} today, and ${inr(m.safe_to_order)} of that covers the stock you need.`,
        lines: [`Cash in hand: ${inr(m.cash_available)}`, `Kept for supplier dues this week: ${inr(m.split.supplier_dues_soon)}`, `Kept for bills this week: ${inr(m.split.upcoming_expenses)}`, `Safety buffer: ${inr(m.split.operating_buffer)}`, ...(m.split.draft_orders ? [`Draft orders: ${inr(m.split.draft_orders)}`] : [])],
        next: m.safe_to_order > 0 ? 'Open Buy stock and add the order plan to your cart.' : 'Keep the cash; nothing needs restocking today.'
      };
    }
  },
  {
    match: /re-?order|re-?stock|order|\bbuy\b|purchase|running low|low stock|out of stock|need.*stock/,
    build({ plan, products }) {
      if (!plan.items.length && !plan.deferred.length) return { head: products.length ? 'Nothing needs reordering today.' : 'You have no products saved yet, so there is nothing to reorder.', lines: [], next: products.length ? 'Keep your cash, and check again after tomorrow’s sales.' : 'Add your products on the Stock page.' };
      return {
        head: plan.items.length ? `Order ${plan.items.length} ${plan.items.length === 1 ? 'product' : 'products'} today for ${inr(plan.total)}, within your safe budget of ${inr(plan.budget)}.` : 'Your safe budget cannot cover a restock today.',
        lines: [...plan.items.slice(0, 8).map(i => `${i.name}: ${i.qty} units, ${inr(i.cost)}, from ${i.supplier_name}. ${i.reason}${i.partial ? ` (${i.full_qty} needed in full)` : ''}`),
          ...(plan.items.length > 8 ? [`Also in the plan: ${plan.items.slice(8).map(i => `${i.name} (${i.qty})`).join(', ')}`] : []),
          ...(plan.deferred.length ? [`Wait for more cash: ${plan.deferred.map(i => `${i.name} (${inr(i.cost)})`).join(', ')}`] : [])],
        next: plan.items.length ? `Start with ${plan.items[0].name}, then place the rest from Buy stock.` : 'Collect overdue khata first, then order the most urgent item.'
      };
    }
  },
  {
    match: /profit|loss|earn|margin|expense|cost|how.*(month|business)|month.*(going|doing)|revenue|turnover/,
    build({ months }) {
      const m = months[months.length - 1];
      const last = months[months.length - 2];
      if (!m.revenue && !m.expense_total) return { head: `No sales or expenses are recorded for ${m.label} yet, so profit cannot be worked out.`, lines: [], next: 'Record a bill on the Sell page and your costs in Profit & cash.' };
      const costs = Object.entries(m.expenses).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${inr(v)}`).join(', ');
      return {
        head: `${m.label} shows a ${m.net_profit >= 0 ? 'profit' : 'loss'} of ${inr(Math.abs(m.net_profit))} so far, after ${m.days_elapsed} of ${days(m.days_in_month)}.`,
        lines: [`Sales: ${inr(m.revenue)}`, `Gross profit: ${inr(m.gross_profit)} (${m.gross_margin_pct}% margin)`, `Running costs: ${inr(m.expense_total)}${costs ? ` (${costs})` : ''}`,
          `At this pace the month ends with a ${m.projected_net >= 0 ? 'profit' : 'loss'} of about ${inr(Math.abs(m.projected_net))}`, ...(last.revenue ? [`${last.label}: sales ${inr(last.revenue)}, ${last.net_profit >= 0 ? 'profit' : 'loss'} ${inr(Math.abs(last.net_profit))}`] : [])],
        next: m.net_profit < 0 && m.projected_net >= 0 ? 'Keep your best sellers in stock: monthly costs are already paid, so each sale now adds to profit.' : 'Review the cost breakdown in Profit & cash.'
      };
    }
  },
  {
    match: /sell(ing|s|er)?\b.*(most|fast|best|top)|(most|fast|best|top|popular|highest).*(sell|sold|sale|moving|product|item)|popular/,
    build({ months, products }) {
      const m = months[months.length - 1];
      const byId = new Map(products.map(p => [p.id, p]));
      if (!m.top_products.length) return { head: 'No sales are recorded this month yet, so there is no best seller to show.', lines: [], next: 'Record your bills on the Sell page.' };
      const low = m.top_products.map(t => byId.get(t.product_id)).find(p => p && ['out', 'reorder'].includes(p.status));
      const fastest = [...products].sort((a, b) => b.daily_sales - a.daily_sales)[0];
      return {
        head: `${m.top_products[0].name} is your best seller this month, with ${inr(m.top_products[0].revenue)} in sales.`,
        lines: [...m.top_products.slice(0, 5).map(t => `${t.name}: ${t.units} units, ${inr(t.revenue)} sales, ${inr(t.profit)} gross profit`), ...(fastest ? [`Fastest by units: ${fastest.name}, ${fastest.daily_sales} a day`] : [])],
        next: low ? `${low.name} is a best seller at its reorder point. Order ${low.suggested_qty || 'more'} today.` : 'Keep these products in stock at all times.'
      };
    }
  },
  {
    match: /expir|spoil|waste|write.?off/,
    build({ expiring, metrics }) {
      if (!expiring.length) return { head: 'Nothing expires in the next 7 days.', lines: [], next: 'Keep entering expiry dates when orders arrive.' };
      const gone = expiring.find(e => e.expired_qty);
      const risky = expiring.find(e => e.at_risk_qty);
      return {
        head: `${expiring.length} ${expiring.length === 1 ? 'product needs' : 'products need'} attention for expiry, with ${inr(metrics.value_at_risk)} of stock at risk.`,
        lines: expiring.slice(0, 8).map(e => `${e.name}: ${e.expired_qty ? `${e.expired_qty} already expired` : `${e.expiring_qty} expire ${e.days_left === 0 ? 'today' : `in ${days(e.days_left)}`}`}${e.at_risk_qty ? `, about ${e.at_risk_qty} may not sell (${inr(e.value_at_risk)})` : ', expected to sell in time'}`),
        next: gone ? `Take ${gone.name} off the shelf and write it off.` : risky ? `Put ${risky.name} at the front and offer a small discount.` : 'Keep these at the front of the shelf so they sell first.'
      };
    }
  },
  {
    match: /collect|customer|credit|\bowe|receivable|khata|udhaar|pending|remind/,
    build({ customers, metrics: m }) {
      const overdue = customers.filter(c => c.overdue);
      if (!overdue.length) return { head: `No customer is overdue. ${inr(m.receivables)} is outstanding in total.`, lines: customers.filter(c => c.balance > 0).slice(0, 5).map(c => `${c.name}: ${inr(c.balance)}, ${days(c.days_overdue)} pending`), next: 'No reminder is needed today.' };
      return {
        head: `${overdue.length} ${overdue.length === 1 ? 'customer is' : 'customers are'} overdue, for ${inr(m.overdue_total)} in total.`,
        lines: overdue.slice(0, 6).map(c => `${c.name}: ${inr(c.balance)}, ${days(c.days_overdue)} pending (usually pays in ${c.usual_pay_days})`),
        next: `Send ${overdue[0].name} a reminder from Khata.`
      };
    }
  },
  {
    match: /supplier|cheaper|saving|overpay|quote|\bdues?\b/,
    build({ suppliers, savings, metrics: m }) {
      const due = suppliers.filter(s => s.amount_due > 0);
      return {
        head: `You owe suppliers ${inr(m.supplier_dues_total)}${savings.length ? `, and cheaper quotes could save about ${inr(m.savings_total)} a month` : ''}.`,
        lines: [...due.slice(0, 5).map(s => `${s.name}: ${inr(s.amount_due)}${s.due_in_days == null ? '' : s.due_in_days < 0 ? `, ${days(-s.due_in_days)} late` : s.due_in_days === 0 ? ', due today' : `, due in ${days(s.due_in_days)}`}`),
          ...savings.slice(0, 4).map(s => `${s.product_name}: ${inr(s.better_price)} at ${s.better_supplier} instead of ${inr(s.current_price)}, saves ${inr(s.monthly_saving)} a month`)],
        next: savings.length ? `Check quality with ${savings[0].better_supplier}, then switch ${savings[0].product_name} on the Suppliers page.` : 'Pay the nearest due first.'
      };
    }
  },
  {
    match: /balance|cash|money|bank|net position|in hand/,
    build({ metrics: m }) {
      return {
        head: `You have ${inr(m.cash_available)} in hand, and a net position of ${signed(m.net_position)}.`,
        lines: [`Customers owe you: ${inr(m.receivables)}`, `You owe suppliers: ${inr(m.supplier_dues_total)}`, `Safe to spend today: ${inr(m.safe_to_spend)}`, `Sales today so far: ${inr(m.today_sales)}`],
        next: m.overdue_total > 0 ? `Collect the ${inr(m.overdue_total)} that is overdue.` : 'Update cash in hand if you counted a different amount.'
      };
    }
  },
  {
    match: /stock|inventory|slow|dead|shelf/,
    build({ products, metrics: m }) {
      const count = s => products.filter(p => p.status === s).length;
      const slow = products.filter(p => p.status === 'slow');
      const urgent = products.filter(p => ['out', 'reorder'].includes(p.status)).sort((a, b) => (a.cover_days ?? 0) - (b.cover_days ?? 0));
      return {
        head: `You stock ${products.length} products, and ${m.reorder_count} of them need reordering now.`,
        lines: [`Out of stock: ${count('out')}. At reorder point: ${count('reorder')}. Running low: ${count('watch')}. Healthy: ${count('healthy')}. Slow: ${slow.length}`,
          ...urgent.slice(0, 5).map(p => `${p.name}: ${p.stock} left, about ${days(p.cover_days ?? 0)}. Suggested order: ${p.suggested_qty}${p.on_order ? ` (${p.on_order} already on order)` : ''}`),
          ...(slow.length ? [`Slow, do not reorder: ${slow.map(p => `${p.name} (${p.stock})`).join(', ')}`] : [])],
        next: urgent.length ? `Reorder ${urgent[0].name} first.` : 'No order is needed today.'
      };
    }
  }
];

function productAnswer(p) {
  const order = p.suggested_qty ? `Order ${p.suggested_qty} from ${p.supplier_name} for ${inr(p.suggested_qty * p.unit_cost)}.` : '';
  return {
    head: `${p.name}${p.unit ? ` (${p.unit})` : ''}: ${p.stock} in stock${p.cover_days != null ? `, enough for about ${days(p.cover_days)}` : ''}.`,
    lines: [`Sales speed: ${p.daily_sales} a day, ${p.sold_7d} in the last 7 days`, `Reorder point: ${p.reorder_point}${p.on_order ? `. On order: ${p.on_order}` : ''}`, `Cost ${inr(p.unit_cost)}, price ${inr(p.selling_price)}, margin ${p.margin_pct}%`, ...(p.next_expiry ? [`Next expiry: ${p.next_expiry}`] : [])],
    next: order || (p.status === 'slow' ? 'Do not reorder; it is selling slowly.' : 'No order is needed now.')
  };
}

const layout = parts => parts.map(a => [`**${a.head}**`, ...a.lines.map(l => `- ${l}`)].join('\n')).join('\n\n') + `\n\n**Next step:** ${parts[0].next}`;

export function rulesAnswer(question, snap) {
  const q = String(question || '').toLowerCase();
  const m = snap.metrics;

  const amount = q.match(/(?:₹|rs\.?|inr)\s*(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand|lakh)?|(\d[\d,]*(?:\.\d+)?)\s*(k\b|thousand|lakh|rupees?)/i);
  if (amount) {
    const unit = amount[2] || amount[4] || '';
    const value = Number((amount[1] || amount[3]).replaceAll(',', '')) * (/lakh/.test(unit) ? 100000 : /k|thousand/.test(unit) ? 1000 : 1);
    const ok = value <= m.safe_to_spend;
    return layout([{
      head: ok ? `Yes, ${inr(value)} is safe to spend today.` : `No, ${inr(value)} is ${inr(value - m.safe_to_spend)} more than is safe to spend today.`,
      lines: [`Safe to spend today: ${inr(m.safe_to_spend)}`, ...(ok ? [`Left after this: ${inr(m.safe_to_spend - value)}`] : [`Overdue khata you could collect: ${inr(m.overdue_total)}`]), `Stock you need today: ${inr(snap.plan.total)} for ${snap.plan.items.length} products`],
      next: ok ? 'Use it on the order plan in Buy stock first.' : `Limit today’s order to ${inr(snap.plan.total)} and collect overdue khata.`
    }]);
  }

  const words = new Set(q.split(/[^a-z0-9]+/));
  const named = snap.products.filter(p => q.includes(p.name.toLowerCase()) || p.name.toLowerCase().split(/[^a-z0-9]+/).some(w => w.length > 3 && !COMMON_WORDS.has(w) && words.has(w)));
  if (named.length && named.length <= 3) return layout(named.map(productAnswer));

  const topics = TOPICS.filter(t => t.match.test(q));
  if (topics.length) return layout(topics.slice(0, 3).map(t => t.build(snap)));

  const month = snap.months[snap.months.length - 1];
  return layout([{
    head: `Today you can safely spend ${inr(m.safe_to_spend)}, and your shop’s health score is ${m.health} out of 100.`,
    lines: [`Balance: ${inr(m.cash_available)} in hand, ${inr(m.receivables)} owed to you, ${inr(m.supplier_dues_total)} owed to suppliers`, `${month.label} so far: ${month.net_profit >= 0 ? 'profit' : 'loss'} of ${inr(Math.abs(month.net_profit))} on sales of ${inr(month.revenue)}`,
      `Stock: ${m.reorder_count} products to reorder, ${m.expiring_count} expiring soon`, ...(month.top_products[0] ? [`Best seller: ${month.top_products[0].name}`] : []), `Khata: ${inr(m.overdue_total)} overdue from ${m.overdue_count} customers`],
    next: snap.plan.items.length ? `Order ${snap.plan.items[0].name} first. Ask me what to order for the full list.` : 'Ask me about stock, balance, profit or khata.'
  }]);
}

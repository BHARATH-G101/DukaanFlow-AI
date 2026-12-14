// AI layer: Groq (fast chat) and Google Gemini (brief, reports, multilingual writing).
// Each provider backs up the other; if neither is configured or both fail,
// transparent rule-based answers keep the app useful.
import { inr, rulesBrief } from './logic.js';

export const LANGS = { en: 'English', hi: 'Hindi', kn: 'Kannada', ta: 'Tamil', te: 'Telugu' };

export function aiStatus() {
  return { groq: Boolean(process.env.GROQ_API_KEY), gemini: Boolean(process.env.GEMINI_API_KEY) };
}

async function callGroq(messages, { json = false, maxTokens = 700 } = {}) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
      messages,
      temperature: 0.3,
      max_tokens: maxTokens,
      ...(json ? { response_format: { type: 'json_object' } } : {})
    }),
    signal: AbortSignal.timeout(25_000)
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.choices?.[0]?.message?.content?.trim() || '';
}

async function callGemini(messages, { json = false } = {}) {
  const system = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const contents = messages.filter(m => m.role !== 'system').map(m => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }]
  }));
  const body = {
    contents,
    generationConfig: { temperature: 0.3, maxOutputTokens: 4096, ...(json ? { responseMimeType: 'application/json' } : {}) }
  };
  if (system) body.systemInstruction = { parts: [{ text: system }] };
  const model = encodeURIComponent(process.env.GEMINI_MODEL || 'gemini-2.5-flash');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(40_000)
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = await res.json();
  return data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim() || '';
}

async function complete(messages, { prefer = 'groq', ...opts } = {}) {
  const status = aiStatus();
  const order = prefer === 'gemini' ? ['gemini', 'groq'] : ['groq', 'gemini'];
  for (const provider of order) {
    if (!status[provider]) continue;
    try {
      const text = provider === 'groq' ? await callGroq(messages, opts) : await callGemini(messages, opts);
      if (text) return { text, source: provider };
    } catch (error) {
      console.warn(`[ai] ${provider} failed:`, error.message);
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

const pl = m => ({ month: m.label, so_far: m.is_current ? `${m.days_elapsed} of ${m.days_in_month} days` : 'full month', revenue: m.revenue, cost_of_goods: m.cogs, gross_profit: m.gross_profit, gross_margin_pct: m.gross_margin_pct, running_costs: m.expenses, other_income: m.other_income, net_profit: m.net_profit, projected_net_profit: m.projected_net, wastage: m.wastage });

// A compact, token-cheap picture of the business for the model.
export function buildContext(snap) {
  const m = snap.metrics;
  const thisMonth = snap.months[snap.months.length - 1];
  const lastMonth = snap.months[snap.months.length - 2];
  return JSON.stringify({
    store: { name: snap.store.name, city: snap.store.city, owner: snap.store.owner_name },
    today: snap.today,
    cash: {
      in_hand: m.cash_available, safe_to_spend_today: m.safe_to_spend, safe_to_order_today: m.safe_to_order, committed: m.split,
      supplier_dues_total: m.supplier_dues_total, customer_receivables: m.receivables, overdue_khata: m.overdue_total,
      net_position: m.net_position, sales_today: m.today_sales, sales_change_vs_last_month_pct: m.sales_change_percent
    },
    profit_and_loss: { this_month: pl(thisMonth), last_month: pl(lastMonth) },
    health_score: { overall: m.health, ...m.scores },
    safe_order_plan: {
      budget: snap.plan.budget, total: snap.plan.total, left_after: snap.plan.remaining,
      buy_now: snap.plan.items.map(i => ({ product: i.name, qty: i.qty, cost: i.cost, supplier: i.supplier_name, partial: i.partial, why: i.reason })),
      wait_for_cash: snap.plan.deferred.map(i => ({ product: i.name, qty: i.qty, cost: i.cost }))
    },
    alerts: snap.alerts.slice(0, 15).map(a => `${a.level}: ${a.title}. ${a.detail}`),
    fast_sellers: snap.fast_sellers.map(f => ({ product: f.name, per_day: f.daily_sales, sold_7_days: f.sold_7d, trend_pct: f.trend_pct })),
    expiring: snap.expiring.map(e => ({ product: e.name, days_left: e.days_left, expired: e.expired_qty, may_not_sell: e.at_risk_qty, value_at_risk: e.value_at_risk })),
    products: snap.products.map(p => ({
      id: p.id, name: `${p.name} ${p.unit || ''}`.trim(), status: p.status, stock: p.stock, per_day: p.daily_sales,
      days_cover: p.cover_days, reorder_point: p.reorder_point, suggested_order: p.suggested_qty, cost: p.unit_cost,
      price: p.selling_price, mrp: p.mrp, margin_pct: p.margin_pct, supplier: p.supplier_name
    })),
    customers_with_balance: snap.customers.filter(c => c.balance > 0).map(c => ({ id: c.id, name: c.name, balance: c.balance, days_pending: c.days_overdue, usually_pays_in: c.usual_pay_days, overdue: c.overdue })),
    suppliers: snap.suppliers.map(s => ({ name: s.name, due: s.amount_due, due_in_days: s.due_in_days, delivery_days: s.avg_delivery_days, rating: s.rating })),
    cheaper_supplier_options: snap.savings.map(s => ({ product: s.product_name, now: `${inr(s.current_price)} at ${s.current_supplier}`, better: `${inr(s.better_price)} at ${s.better_supplier}`, monthly_saving: s.monthly_saving })),
    open_orders: snap.orders.filter(o => o.status === 'draft' || o.status === 'placed').map(o => ({ product: o.product_name, qty: o.quantity, total: o.total, status: o.status }))
  });
}

const SYSTEM = `You are DukaanFlow, a friendly, practical business advisor for a small Indian retail merchant (kirana / general store). You talk with the shop owner like a trusted accountant who knows their numbers.
Rules:
- Use ONLY the business data provided. If the data does not contain the answer, say so and suggest what to record.
- Lead with the answer, then the reason, then one clear next step. Keep it short: 2-6 sentences or a short list.
- When asked what to buy or how to spend, follow the safe order plan and the safe-to-spend figure. Say plainly when a purchase is not safe, and what to do first (collect khata, clear expiring stock, wait for sales).
- Warn about expiring stock, items at their reorder point, dues coming up and overdue khata when relevant.
- Money in Indian format with the rupee sign, e.g. ₹12,500. Never invent numbers.
- Never claim you sent messages, placed orders or moved money; the owner does that in the app.
- No markdown headings or tables. Use **bold** sparingly and "- " bullets for lists.`;

export async function ask({ question, history = [], lang = 'en', snap }) {
  const language = LANGS[lang] || 'English';
  const messages = [
    { role: 'system', content: `${SYSTEM}\n- Reply in ${language}.` },
    { role: 'system', content: `Business data (JSON):\n${buildContext(snap)}` },
    ...history.slice(-8).map(h => ({ role: h.role === 'assistant' ? 'assistant' : 'user', content: String(h.content).slice(0, 2000) })),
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
    { role: 'system', content: `${SYSTEM}\nYou write the merchant's morning brief in ${language}.` },
    {
      role: 'user',
      content: `Business data (JSON):\n${buildContext(snap)}\n\nReturn JSON only:
{"headline": "one sentence on what is safe to order or spend today", "actions": [{"kind": "order|collect|supplier|stock|cash", "target_id": "id of the product (order, supplier, stock) or customer (collect), else null", "title": "short imperative, max 8 words", "detail": "one sentence with the numbers"}]}
Give 3 or 4 actions, most valuable first. Cover restocking within the safe budget, expiring stock, and collections when they apply. Use ids exactly as they appear in the data.`
    }
  ];
  const result = await complete(messages, { prefer: 'gemini', json: true, maxTokens: 800 });
  const parsed = result && parseJson(result.text);
  if (parsed?.headline && Array.isArray(parsed.actions)) {
    const ids = new Set([...snap.products.map(p => p.id), ...snap.customers.map(c => c.id)]);
    const actions = parsed.actions
      .filter(a => a && KINDS.has(a.kind) && a.title)
      .slice(0, 4)
      .map(a => ({ kind: a.kind, target_id: ids.has(a.target_id) ? a.target_id : null, title: String(a.title).slice(0, 80), detail: String(a.detail || '').slice(0, 260) }));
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
    { role: 'system', content: `${SYSTEM}\nYou write a clear monthly business report for the shop owner in ${language}.` },
    {
      role: 'user',
      content: `Business data (JSON):\n${buildContext(snap)}\n\nReport month details (JSON):\n${JSON.stringify({ month: pl(m), top_products: m.top_products, channels: m.channels, collections: m.collections, cash_in: m.cash_in, cash_out: m.cash_out, previous_month: prev ? pl(prev) : null })}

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

// Transparent fallback answers (English) when no AI provider is reachable.
export function rulesAnswer(question, snap) {
  const q = String(question || '').toLowerCase();
  const m = snap.metrics;
  const plan = snap.plan;
  const month = snap.months[snap.months.length - 1];
  const amount = q.match(/(?:₹|rs\.?\s*)\s*(\d[\d,]*)|(\d[\d,]*)\s*(k\b|thousand|lakh|rupees?)/i);
  if (amount) {
    let value = Number((amount[1] || amount[2]).replaceAll(',', ''));
    if (/k\b|thousand/.test(amount[3] || '')) value *= 1000;
    if (/lakh/.test(amount[3] || '')) value *= 100000;
    if (value > m.safe_to_spend) return `${inr(value)} is ${inr(value - m.safe_to_spend)} more than is safe today (${inr(m.safe_to_spend)}). Spend ${inr(plan.total)} on the safe order plan instead: ${plan.items.slice(0, 4).map(i => `${i.qty} × ${i.name}`).join(', ')}. Collecting overdue khata of ${inr(m.overdue_total)} would free up more.`;
    return `Yes. ${inr(value)} fits inside today's safe-to-spend of ${inr(m.safe_to_spend)}, leaving ${inr(m.safe_to_spend - value)}. Put it on the items in the safe order plan first.`;
  }
  if (/order|buy|stock up|restock|reorder|purchase|what should i/.test(q)) {
    if (!plan.items.length) return 'Nothing needs restocking right now. Hold your cash.';
    return `You can safely order ${inr(plan.total)} today:\n${plan.items.map(i => `- ${i.qty} × ${i.name} from ${i.supplier_name} (${inr(i.cost)})${i.partial ? ', partial' : ''}`).join('\n')}${plan.deferred.length ? `\nWait for more cash before: ${plan.deferred.map(i => i.name).join(', ')}.` : ''}`;
  }
  if (/expir|expiry|waste|spoil/.test(q)) {
    if (!snap.expiring.length) return 'Nothing is expiring in the next 7 days.';
    return `${snap.expiring.length} products are expiring soon:\n${snap.expiring.map(e => `- ${e.name}: ${e.expired_qty ? `${e.expired_qty} expired` : `expires in ${e.days_left} days`}${e.at_risk_qty ? `, about ${e.at_risk_qty} may not sell` : ''}`).join('\n')}\nPut them at the front, offer a small discount, or offer them to nearby shops.`;
  }
  if (/fast|selling|best seller|top|popular/.test(q)) {
    return `Your fastest sellers:\n${snap.fast_sellers.slice(0, 6).map(f => `- ${f.name}: ${f.daily_sales}/day${f.trend_pct != null ? ` (${f.trend_pct >= 0 ? '+' : ''}${f.trend_pct}% vs last week)` : ''}`).join('\n')}`;
  }
  if (/profit|loss|month|report|earn|margin/.test(q)) {
    return `${month.label} so far: sales ${inr(month.revenue)}, gross profit ${inr(month.gross_profit)} (${month.gross_margin_pct}%), running costs ${inr(month.expense_total)}, so ${month.net_profit >= 0 ? 'a profit' : 'a loss'} of ${inr(Math.abs(month.net_profit))}. At this pace the month ends near ${inr(month.projected_net)}. Rent and salary are paid at the start of the month, so the figure improves as sales come in.`;
  }
  if (/collect|customer|credit|owe|receivable|khata|udhaar/.test(q)) {
    const overdue = snap.customers.filter(c => c.overdue);
    const top = overdue[0];
    if (!overdue.length) return `No customer is past their usual payment window. Total credit outstanding is ${inr(m.receivables)}.`;
    return `${overdue.length} customers are overdue, totalling ${inr(m.overdue_total)}. Start with ${top.name}: ${inr(top.balance)}, pending ${top.days_overdue} days (usually pays in ${top.usual_pay_days}).`;
  }
  if (/supplier|cheaper|saving|leak|price/.test(q)) {
    const top = snap.savings[0];
    if (!top) return 'Your current suppliers already have the best prices on record.';
    return `Switching suppliers on ${snap.savings.length} products could save about ${inr(m.savings_total)} a month. The biggest: ${top.product_name} at ${inr(top.better_price)} from ${top.better_supplier} instead of ${inr(top.current_price)}.`;
  }
  const product = snap.products.find(p => q.includes(p.name.toLowerCase()) || p.name.toLowerCase().split(/\s+/).some(w => w.length > 3 && q.includes(w)));
  if (product) {
    return `${product.name} ${product.unit || ''}: ${product.stock} in stock, sells ${product.daily_sales}/day, about ${product.cover_days ?? 0} days left (reorder at ${product.reorder_point}). ${product.suggested_qty ? `Order ${product.suggested_qty} from ${product.supplier_name} for ${inr(product.suggested_qty * product.unit_cost)}.` : 'No order needed now.'}${product.next_expiry ? ` Next batch expires ${product.next_expiry}.` : ''}`;
  }
  if (/cash|spend|money|balance/.test(q)) {
    return `You hold ${inr(m.cash_available)}. After supplier dues this week, bills, your buffer and draft orders, ${inr(m.safe_to_spend)} is safe to spend, and ${inr(m.safe_to_order)} of that is the safe amount to order. Customers owe you ${inr(m.receivables)}; you owe suppliers ${inr(m.supplier_dues_total)}.`;
  }
  return `Today: ${inr(m.safe_to_spend)} safe to spend, ${inr(m.safe_to_order)} safe to order, ${m.reorder_count} products at reorder point, ${m.expiring_count} expiring soon, ${m.overdue_count} customers overdue. This month: ${month.net_profit >= 0 ? 'profit' : 'loss'} of ${inr(Math.abs(month.net_profit))} so far. Ask me what to order, what is expiring, or how the month is going.`;
}

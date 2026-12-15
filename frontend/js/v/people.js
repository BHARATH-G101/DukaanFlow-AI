import { state, $, $$, esc, inr, plural, initials, api, mutate, toast, openModal, confirmDialog, refreshView, makeMap, dotIcon, getPosition, I } from '../lib.js';
import { S, M, findCustomer, empty, langSelect, LANG_OPTIONS, sourceLabel, waLink, telLink, productThumb } from '../ui.js';

// ---------- KHATA ----------
export const khata = {
  title: 'Khata',
  render() {
    const s = S(), m = M();
    const f = state.filters.khata;
    const list = s.customers.filter(c => f === 'all' || (f === 'overdue' ? c.overdue : c.balance <= 0));
    const riskTag = c => c.risk === 'high' ? '<span class="tag tag-bad">Late</span>' : c.risk === 'medium' ? '<span class="tag tag-warn">Overdue</span>' : c.balance > 0 ? '<span class="tag">On time</span>' : '<span class="tag tag-good">Paid up</span>';
    return `
    <div class="view-head">
      <div><h1>Khata</h1><p class="muted">${inr(m.receivables)} on credit · ${inr(m.overdue_total)} overdue from ${plural(m.overdue_count, 'customer')}</p></div>
      <div class="view-actions"><button class="btn btn-ghost" data-action="bulk-remind" ${m.overdue_count ? '' : 'disabled'}>${I.chat} Draft reminders for overdue</button><button class="btn btn-primary" data-action="add-customer">${I.plus} Add customer</button></div>
    </div>
    <div class="layout-2">
      <section class="panel">
        <div class="chips" style="margin-bottom:6px">${[['all', 'Everyone'], ['overdue', 'Overdue'], ['paid', 'Paid up']].map(([v, l]) => `<button class="chip" data-action="filter" data-group="khata" data-value="${v}" aria-pressed="${f === v}">${l}</button>`).join('')}</div>
        <div class="rows">${list.length ? list.map(c => `
          <div class="row" style="align-items:start">
            <span class="initials">${esc(initials(c.name))}</span>
            <div style="min-width:0"><div class="title">${esc(c.name)} ${riskTag(c)}</div>
              <div class="meta">${c.balance > 0 ? `Pending ${c.days_overdue} days · usually pays in ${c.usual_pay_days}` : 'Nothing pending'}${c.phone ? ' · ' + esc(c.phone) : ''}</div>
              <div class="view-actions" style="margin-top:8px">
                ${c.balance > 0 ? `<button class="btn btn-sm btn-quiet" data-action="remind" data-id="${c.id}">${I.chat} Remind</button><button class="btn btn-sm btn-quiet" data-action="payment" data-id="${c.id}">Record payment</button>` : ''}
                <button class="btn btn-sm btn-ghost" data-action="credit" data-id="${c.id}">Add credit</button>
                ${c.phone ? `<a class="btn btn-sm btn-ghost btn-icon" href="${telLink(c.phone)}" aria-label="Call ${esc(c.name)}">${I.phone}</a>` : ''}
                <button class="btn btn-sm btn-ghost btn-icon" data-action="edit-customer" data-id="${c.id}" aria-label="Edit ${esc(c.name)}">${I.edit}</button>
              </div></div>
            <b class="money" style="font-size:17px">${inr(c.balance)}</b>
          </div>`).join('') : empty(s.customers.length ? 'No customers in this list.' : 'Add the customers who buy on credit.', s.customers.length ? '' : '<button class="btn btn-primary btn-sm" data-action="add-customer">Add customer</button>')}</div>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>Reminders</h2><p class="muted">Nothing is sent automatically. Share each one yourself.</p></div></div>
        <div class="rows">${s.reminders.length ? s.reminders.slice(0, 12).map(r => `
          <div class="row" style="grid-template-columns:1fr;gap:8px">
            <div style="display:flex;justify-content:space-between;gap:10px"><b>${esc(r.customer_name)} · ${inr(r.amount)}</b>${r.status === 'shared' ? '<span class="tag tag-good">Shared</span>' : '<span class="tag">Draft</span>'}</div>
            <p class="muted" style="font-size:14px">${esc(r.message)}</p>
            <div class="view-actions"><button class="btn btn-sm btn-primary" data-action="share-wa" data-id="${r.id}">${I.chat} WhatsApp</button><button class="btn btn-sm btn-quiet" data-action="copy-reminder" data-id="${r.id}">${I.copy} Copy</button><button class="btn btn-sm btn-ghost" data-action="delete-reminder" data-id="${r.id}">Discard</button></div>
          </div>`).join('') : empty('Reminders you draft appear here.')}</div>
      </section>
    </div>`;
  }
};

// ---------- SUPPLIERS ----------
export const suppliers = {
  title: 'Suppliers',
  render() {
    const s = S(), m = M();
    return `
    <div class="view-head">
      <div><h1>Suppliers</h1><p class="muted">${inr(m.supplier_dues_total)} owed in total · ${inr(m.split.supplier_dues_soon)} due this week</p></div>
      <div class="view-actions"><button class="btn btn-ghost" data-action="add-price">Add a price quote</button><button class="btn btn-primary" data-action="add-supplier">${I.plus} Add supplier</button></div>
    </div>
    ${s.savings.length ? `
    <div class="saving-banner"><div><span>You are overpaying on ${plural(s.savings.length, 'product')}</span><br><b>Save ${inr(m.savings_total)} a month</b></div><span style="opacity:.7;max-width:36ch">Prices come from quotes you saved. Check quality before switching.</span></div>
    <section class="panel" style="margin-bottom:18px"><div class="rows">${s.savings.map(l => `
      <div class="row">${productThumb(l, 'sm')}
        <div style="min-width:0"><div class="title">${esc(l.product_name)}</div><div class="meta">${inr(l.current_price)} at ${esc(l.current_supplier)} → <b style="color:var(--brand)">${inr(l.better_price)}</b> at ${esc(l.better_supplier)} · ${l.monthly_units} units a month</div></div>
        <div class="right"><b class="money" style="color:var(--brand)">${inr(l.monthly_saving)}/mo</b><br><button class="btn btn-sm btn-quiet" data-action="switch" data-id="${l.product_id}" style="margin-top:4px">Switch</button></div></div>`).join('')}</div></section>` : ''}
    <div class="layout-2">
      <div class="cards">${s.suppliers.map(sp => `
        <article class="card">
          <div style="display:flex;justify-content:space-between;gap:10px;align-items:start"><div><h3>${esc(sp.name)}</h3><p class="muted" style="font-size:13px">${esc(sp.contact || 'No contact saved')}${sp.phone ? ` · ${esc(sp.phone)}` : ''}</p></div><span class="tag">★ ${Number(sp.rating).toFixed(1)}</span></div>
          <div class="facts">
            <div><span class="dim">You owe</span><b class="money">${inr(sp.amount_due)}</b>${sp.amount_due > 0 && sp.due_in_days != null ? `<span class="tag ${sp.due_in_days <= 2 ? 'tag-bad' : sp.due_in_days <= 7 ? 'tag-warn' : ''}">${sp.due_in_days < 0 ? `${-sp.due_in_days} days late` : sp.due_in_days === 0 ? 'due today' : `in ${sp.due_in_days} days`}</span>` : ''}</div>
            <div><span class="dim">Delivers in</span><b>${sp.avg_delivery_days ? plural(sp.avg_delivery_days, 'day') : 'Same day'}</b></div>
            <div><span class="dim">Supplies</span><b>${plural(sp.product_count, 'product')}</b></div>
            <div><span class="dim">Distance</span><b>${sp.distance_km != null ? sp.distance_km + ' km' : '—'}</b></div>
          </div>
          ${sp.notes ? `<p class="muted" style="font-size:13px">${esc(sp.notes)}</p>` : ''}
          <div class="view-actions">
            ${sp.amount_due > 0 ? `<button class="btn btn-sm btn-primary" data-action="pay-supplier" data-id="${sp.id}">Pay</button>` : ''}
            ${sp.phone ? `<a class="btn btn-sm btn-ghost" href="${telLink(sp.phone)}">${I.phone} Call</a><a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="${waLink(sp.phone, `Namaste ${sp.contact || sp.name}, `)}">${I.chat} WhatsApp</a>` : ''}
            <button class="btn btn-sm btn-ghost btn-icon" data-action="edit-supplier" data-id="${sp.id}" aria-label="Edit ${esc(sp.name)}">${I.edit}</button>
          </div>
        </article>`).join('') || empty('Add the wholesalers you buy from.')}</div>
      <section class="panel"><div class="panel-head"><div><h2>Map</h2><p class="muted">Your shop and suppliers with a saved location</p></div></div><div class="map tall" id="supMap"></div></section>
    </div>`;
  },
  async mount(el) {
    const s = S();
    const box = $('#supMap', el);
    try {
      const center = s.store.lat != null ? { lat: s.store.lat, lng: s.store.lng } : {};
      const { L, map } = await makeMap(box, { ...center, zoom: 12 });
      const pts = [];
      if (s.store.lat != null) { L.marker([s.store.lat, s.store.lng], { icon: dotIcon(L) }).addTo(map).bindPopup(`<b>${esc(s.store.name)}</b><br>Your shop`); pts.push([s.store.lat, s.store.lng]); }
      s.suppliers.filter(x => x.lat != null).forEach(x => { L.marker([x.lat, x.lng], { icon: dotIcon(L, 'sup') }).addTo(map).bindPopup(`<b>${esc(x.name)}</b><br>${x.distance_km != null ? x.distance_km + ' km away' : ''}`); pts.push([x.lat, x.lng]); });
      if (pts.length > 1) map.fitBounds(pts, { padding: [30, 30] });
    } catch { box.innerHTML = empty('The map could not load.'); }
  }
};

async function shareReminder(r) {
  window.open(waLink(r.phone, r.message), '_blank', 'noopener');
  if (r.status !== 'shared') await mutate(`/reminders/${r.id}`, { method: 'PATCH', body: { status: 'shared' }, quiet: true });
}

export const actions = {
  async 'add-customer'() {
    await openModal({
      title: 'Add customer',
      body: `<div class="grid-2"><label class="field" style="grid-column:1/-1"><span>Name</span><input class="input" name="name" required maxlength="60"></label>
        <label class="field"><span>WhatsApp number</span><input class="input" name="phone" maxlength="20" inputmode="tel" placeholder="98xxxxxxxx"></label>
        <label class="field"><span>Language for reminders</span>${langSelect('language', 'en')}</label>
        <label class="field"><span>Amount owed now (₹)</span><input class="input" name="balance" type="number" min="0" value="0"></label>
        <label class="field"><span>Usually pays within (days)</span><input class="input" name="usual_pay_days" type="number" min="1" value="7"></label></div>`,
      submit: 'Add customer', onSubmit: v => mutate('/customers', { body: v })
    });
  },
  async 'edit-customer'(el) {
    const c = findCustomer(el.dataset.id);
    await openModal({
      title: `Edit ${c.name}`,
      body: `<div class="grid-2"><label class="field" style="grid-column:1/-1"><span>Name</span><input class="input" name="name" value="${esc(c.name)}" required maxlength="60"></label>
        <label class="field"><span>WhatsApp number</span><input class="input" name="phone" value="${esc(c.phone)}" maxlength="20" inputmode="tel"></label>
        <label class="field"><span>Language</span>${langSelect('language', c.language)}</label>
        <label class="field"><span>Usually pays within (days)</span><input class="input" name="usual_pay_days" type="number" min="1" value="${c.usual_pay_days}"></label></div>
        <div><button type="button" class="btn btn-sm btn-danger" id="delCustomer">Remove customer</button></div>`,
      onMount: (dlg, close) => $('#delCustomer', dlg).addEventListener('click', async () => {
        close(null);
        if (await confirmDialog({ title: `Remove ${c.name}?`, message: `Their khata of ${inr(c.balance)} leaves your totals. You can bring them back from Store & location, under Removed items.`, confirm: 'Remove', danger: true })) await mutate(`/customers/${c.id}`, { method: 'DELETE' });
      }),
      onSubmit: v => mutate(`/customers/${c.id}`, { method: 'PATCH', body: v })
    });
  },
  async payment(el) {
    const c = findCustomer(el.dataset.id);
    await openModal({
      title: `Payment from ${c.name}`, intro: `They owe ${inr(c.balance)}.`,
      body: `<div class="grid-2"><label class="field"><span>Amount received (₹)</span><input class="input" name="amount" type="number" min="1" max="${c.balance}" value="${c.balance}" required></label>
        <label class="field"><span>Paid by</span><select class="select" name="channel"><option value="upi">UPI</option><option value="cash">Cash</option><option value="bank">Bank</option></select></label></div>`,
      submit: 'Record payment', onSubmit: v => mutate(`/customers/${c.id}/payment`, { body: v })
    });
  },
  async credit(el) {
    const c = findCustomer(el.dataset.id);
    await openModal({
      title: `Add to ${c.name}’s khata`, intro: `Current balance ${inr(c.balance)}. To bill items on khata, use Sell and choose Khata as the payment.`,
      body: `<label class="field"><span>Amount bought on credit (₹)</span><input class="input" name="amount" type="number" min="1" required></label>`,
      submit: 'Add credit', onSubmit: v => mutate(`/customers/${c.id}/credit`, { body: v })
    });
  },
  async remind(el) {
    const c = findCustomer(el.dataset.id);
    if (!c) return;
    const ai = state.config?.ai || {};
    await openModal({
      title: `Remind ${c.name}`, intro: `${inr(c.balance)} pending for ${c.days_overdue} days.`,
      body: `<div class="grid-2"><label class="field"><span>Language</span>${langSelect('lang', c.language || 'en')}</label>
        <label class="field"><span>Tone</span><select class="select" name="tone"><option value="friendly">Friendly</option><option value="firm">Polite but firm</option></select></label></div>
        <p class="dim" style="font-size:13px">${ai.gemini || ai.groq ? 'AI writes the message. You review it before sharing.' : 'Uses a ready template (no AI key set).'}</p>`,
      submit: 'Write message',
      onSubmit: async v => {
        const r = await api('/ai/reminder', { method: 'POST', body: { customer_id: c.id, lang: v.lang, tone: v.tone } });
        refreshView();
        const draft = S().reminders.find(x => x.customer_id === c.id);
        setTimeout(() => draft && actions['review-reminder']({ dataset: { id: draft.id } }), 50);
        return r;
      }
    });
  },
  async 'review-reminder'(el) {
    const r = S().reminders.find(x => x.id === el.dataset.id);
    if (!r) return;
    await openModal({
      title: `Message for ${r.customer_name}`, intro: sourceLabel(r.source),
      body: `<label class="field"><span>Edit before sharing</span><textarea class="textarea" name="message" maxlength="600">${esc(r.message)}</textarea></label>`,
      submit: 'Open WhatsApp', cancel: 'Later',
      onSubmit: async v => {
        if (v.message.trim() !== r.message) await api(`/reminders/${r.id}`, { method: 'PATCH', body: { message: v.message.trim() } });
        await shareReminder({ ...r, message: v.message.trim() });
      }
    });
  },
  async 'bulk-remind'() {
    await openModal({
      title: 'Draft reminders for overdue customers', intro: `${plural(M().overdue_count, 'customer')}, ${inr(M().overdue_total)} in total. Nothing is sent until you share each one.`,
      body: `<label class="field"><span>Language</span><select class="select" name="lang"><option value="auto">Each customer’s own language</option>${LANG_OPTIONS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`,
      submit: 'Draft reminders', onSubmit: v => mutate('/reminders/bulk', { body: v })
    });
  },
  'share-wa'(el) { const r = S().reminders.find(x => x.id === el.dataset.id); if (r) return shareReminder(r); },
  async 'copy-reminder'(el) {
    const r = S().reminders.find(x => x.id === el.dataset.id);
    try { await navigator.clipboard.writeText(r.message); toast('Message copied.'); }
    catch { toast('Copy is blocked here. Select the text and copy it.', { error: true }); }
  },
  'delete-reminder': el => mutate(`/reminders/${el.dataset.id}`, { method: 'DELETE', quiet: true }),

  async 'pay-supplier'(el) {
    const sp = S().suppliers.find(x => x.id === el.dataset.id);
    await openModal({
      title: `Pay ${sp.name}`, intro: `You owe ${inr(sp.amount_due)}${sp.due_in_days != null ? `, due in ${plural(sp.due_in_days, 'day')}` : ''}. Cash in hand: ${inr(M().cash_available)}.`,
      body: `<div class="grid-2"><label class="field"><span>Amount (₹)</span><input class="input" name="amount" type="number" min="1" max="${sp.amount_due}" value="${sp.amount_due}" required></label>
        <label class="field"><span>Paid by</span><select class="select" name="channel"><option value="bank">Bank</option><option value="upi">UPI</option><option value="cash">Cash</option></select></label></div>`,
      submit: 'Record payment', onSubmit: v => mutate(`/suppliers/${sp.id}/pay`, { body: v })
    });
  },
  async switch(el) {
    const l = S().savings.find(x => x.product_id === el.dataset.id);
    if (!l) return;
    const ok = await confirmDialog({ title: `Switch ${l.product_name}?`, message: `Future orders go to ${esc(l.better_supplier)} at ${inr(l.better_price)} instead of ${inr(l.current_price)} from ${esc(l.current_supplier)}. About ${inr(l.monthly_saving)} saved a month.`, confirm: 'Switch supplier' });
    if (ok) await mutate('/suppliers/switch', { body: { product_id: l.product_id, supplier_id: l.better_supplier_id } });
  },
  async 'add-supplier'() {
    await openModal({
      title: 'Add supplier',
      body: `<div class="grid-2"><label class="field" style="grid-column:1/-1"><span>Business name</span><input class="input" name="name" required maxlength="80"></label>
        <label class="field"><span>Contact person</span><input class="input" name="contact" maxlength="60"></label>
        <label class="field"><span>Phone / WhatsApp</span><input class="input" name="phone" maxlength="20" inputmode="tel"></label>
        <label class="field"><span>Delivers in (days)</span><input class="input" name="avg_delivery_days" type="number" min="0" value="1"></label>
        <label class="field"><span>Minimum order (₹)</span><input class="input" name="min_order" type="number" min="0" value="0"></label>
        <label class="field" style="grid-column:1/-1"><span>Notes</span><input class="input" name="notes" maxlength="240"></label></div>
        <label class="check"><input type="checkbox" name="here"><span>I am at this supplier now: save my current location for it</span></label>`,
      submit: 'Add supplier',
      onSubmit: async v => {
        if (v.here) Object.assign(v, await getPosition());
        delete v.here;
        return mutate('/suppliers', { body: v });
      }
    });
  },
  async 'edit-supplier'(el) {
    const sp = S().suppliers.find(x => x.id === el.dataset.id);
    await openModal({
      title: `Edit ${sp.name}`,
      body: `<div class="grid-2"><label class="field" style="grid-column:1/-1"><span>Business name</span><input class="input" name="name" value="${esc(sp.name)}" required maxlength="80"></label>
        <label class="field"><span>Contact person</span><input class="input" name="contact" value="${esc(sp.contact || '')}" maxlength="60"></label>
        <label class="field"><span>Phone / WhatsApp</span><input class="input" name="phone" value="${esc(sp.phone || '')}" maxlength="20" inputmode="tel"><small>Used to send orders on WhatsApp.</small></label>
        <label class="field"><span>Delivers in (days)</span><input class="input" name="avg_delivery_days" type="number" min="0" value="${sp.avg_delivery_days}"></label>
        <label class="field" style="grid-column:1/-1"><span>Notes</span><input class="input" name="notes" value="${esc(sp.notes || '')}" maxlength="240"></label></div>`,
      onSubmit: v => mutate(`/suppliers/${sp.id}`, { method: 'PATCH', body: v })
    });
  }
};
export { $$ };

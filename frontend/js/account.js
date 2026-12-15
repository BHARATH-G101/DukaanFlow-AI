// Account pieces shared by the shop app and the admin page.
import { state, $, $$, esc, api, toast, openModal, download, clearCache, I } from './lib.js';

export const passwordField = (name, label, { autocomplete = 'new-password', hint = '', required = true } = {}) => `
  <label class="field"><span>${label}</span>
    <span class="pw"><input class="input" type="password" name="${name}" autocomplete="${autocomplete}" maxlength="128" ${required ? 'required' : ''}>
    <button type="button" class="pw-toggle" aria-pressed="false">Show</button></span>${hint ? `<small>${hint}</small>` : ''}</label>`;

// One listener covers every password field, including ones added later.
document.addEventListener('click', e => {
  const b = e.target.closest('.pw-toggle');
  if (!b) return;
  e.preventDefault();
  const input = b.parentElement.querySelector('input');
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  b.textContent = show ? 'Hide' : 'Show';
  b.setAttribute('aria-pressed', String(show));
});

// Text the person must copy now because it is never shown again.
export async function showOnce({ title, intro, rows, done = 'I have saved it' }) {
  const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
  await openModal({
    title, intro, submit: done, cancel: null,
    body: `<dl class="secret">${rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <div><button type="button" class="btn btn-ghost btn-sm" id="copySecret">${I.copy} Copy</button></div>`,
    onMount: dlg => $('#copySecret', dlg).addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(text); toast('Copied.'); } catch { toast('Copy is blocked here. Write it down instead.', { error: true }); }
    })
  });
}
export const showRecoveryCode = code => showOnce({
  title: 'Save your recovery code',
  intro: 'If you forget your password, this code is how you get back in. Write it down or take a photo. It is shown only once.',
  rows: [['Login', state.user.email || state.user.phone], ['Recovery code', code]]
});

async function changePassword() {
  await openModal({
    title: 'Change password', intro: 'Your other devices are signed out.', submit: 'Change password',
    body: passwordField('current', 'Current password', { autocomplete: 'current-password' }) + passwordField('password', 'New password', { hint: 'At least 8 characters.' }),
    onSubmit: async v => { state.user = (await api('/account/password', { method: 'POST', body: v })).user; toast('Password changed.'); }
  });
}
async function newRecoveryCode() {
  let code = null;
  await openModal({
    title: 'Get a new recovery code', intro: 'The old code stops working.', submit: 'Get new code',
    body: passwordField('current', 'Current password', { autocomplete: 'current-password' }),
    onSubmit: async v => { code = (await api('/account/recovery-code', { method: 'POST', body: v })).recovery_code; }
  });
  if (code) await showRecoveryCode(code);
}
// Switches between the owner's shop and the demo shop, then reopens the app on it.
export async function setDemo(on) {
  await api('/account/demo', { method: 'POST', body: { on } });
  clearCache();
  location.hash = '#/today';
  location.reload();
}

export async function openAccount() {
  const u = state.user;
  let next = null;
  await openModal({
    title: u.name, intro: esc(u.email || u.phone), submit: null, cancel: 'Close',
    body: `<div class="stack" style="gap:8px"><button type="button" class="btn btn-ghost" data-next="password">Change password</button><button type="button" class="btn btn-ghost" data-next="code">Get a new recovery code</button></div>`,
    onMount: (dlg, close) => $$('[data-next]', dlg).forEach(b => b.addEventListener('click', () => { next = b.dataset.next; close(null); }))
  });
  if (next === 'password') return changePassword();
  if (next === 'code') return newRecoveryCode();
}

export async function downloadBackup() {
  const data = await api('/backup');
  download(`dukaanflow-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 1), 'application/json');
  toast('Backup downloaded. Keep the file somewhere safe.');
}

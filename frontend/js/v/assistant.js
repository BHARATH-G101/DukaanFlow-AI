import { state, $, $$, esc, mdLite, api, toast, I } from '../lib.js';
import { LANG_OPTIONS, sourceLabel } from '../ui.js';

const SPEECH_LANG = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN', ta: 'ta-IN', te: 'te-IN' };
const SUGGESTIONS = ['What should I order today within my budget?', 'Which items are expiring this week?', 'What is selling fast?', 'Did I make a profit this month?', 'Can I spend ₹20,000 on stock today?', 'Who should I collect from first?', 'How should I spend my money this week?'];

export function chatHTML() {
  return `<div class="chat-log" aria-live="polite"></div>
    <form class="chat-form">
      <div class="suggestions">${SUGGESTIONS.map(q => `<button type="button" class="btn btn-sm btn-ghost" data-q="${esc(q)}">${esc(q)}</button>`).join('')}</div>
      <div class="chat-input">
        <input class="input" name="q" autocomplete="off" maxlength="600" placeholder="Ask about orders, cash, profit, expiry, khata…" aria-label="Your question">
        <button type="button" class="btn btn-quiet btn-icon mic" aria-label="Speak your question">${I.mic}</button>
        <button class="btn btn-primary btn-icon" aria-label="Send">${I.send}</button>
      </div>
    </form>`;
}
function renderLogs() {
  $$('.chat-log').forEach(log => {
    log.innerHTML = state.chat.length ? state.chat.map(m => m.role === 'user'
      ? `<div class="msg user">${esc(m.content)}</div>`
      : m.pending ? '<div class="msg bot"><span class="typing"><i></i><i></i><i></i></span></div>'
        : `<div class="msg bot">${mdLite(m.content)}${m.source ? `<div class="source ${m.source === 'rules' ? 'rules' : ''}">${sourceLabel(m.source)}</div>` : ''}</div>`).join('')
      : `<div class="chat-hello"><h2>Talk to your business</h2><p>Ask what to order, how to spend, what is expiring or how the month is going. Answers use your own numbers. Type, tap a question, or use the mic.</p></div>`;
    log.scrollTop = log.scrollHeight;
  });
}
export async function send(question) {
  question = question.trim();
  if (!question || state.chat.some(m => m.pending)) return;
  const history = state.chat.filter(m => !m.pending).slice(-8).map(({ role, content }) => ({ role, content }));
  state.chat.push({ role: 'user', content: question }, { role: 'assistant', pending: true });
  renderLogs();
  try {
    const r = await api('/ai/ask', { method: 'POST', body: { question, history, lang: state.lang } });
    state.chat[state.chat.length - 1] = { role: 'assistant', content: r.answer, source: r.source };
  } catch (e) {
    state.chat[state.chat.length - 1] = { role: 'assistant', content: e.message, source: '' };
  }
  renderLogs();
}
export function mountChat(container) {
  const form = $('.chat-form', container);
  form.addEventListener('submit', e => { e.preventDefault(); const q = form.q.value; form.q.value = ''; send(q); });
  $$('[data-q]', form).forEach(b => b.addEventListener('click', () => send(b.dataset.q)));
  const mic = $('.mic', form);
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Rec) mic.hidden = true;
  else mic.addEventListener('click', () => {
    const rec = new Rec();
    rec.lang = SPEECH_LANG[state.lang] || 'en-IN';
    rec.interimResults = false;
    mic.classList.add('listening');
    rec.onresult = e => { form.q.value = e.results[0][0].transcript; form.requestSubmit(); };
    rec.onerror = e => { if (e.error !== 'aborted' && e.error !== 'no-speech') toast('Voice input is not available here. Type your question instead.', { error: true }); };
    rec.onend = () => mic.classList.remove('listening');
    rec.start();
  });
  renderLogs();
}

export const copilot = {
  title: 'Ask DukaanFlow',
  render() {
    const ai = state.config?.ai || {};
    return `
    <div class="view-head">
      <div><h1>Ask DukaanFlow</h1><p class="muted">${ai.groq || ai.gemini ? `AI on: ${[ai.groq && 'Groq', ai.gemini && 'Gemini'].filter(Boolean).join(' + ')}` : 'Running on offline rules. Add a Groq or Gemini key for full conversations.'}</p></div>
      <div class="view-actions"><label class="field"><span class="sr-only">Answer language</span><select class="select" id="langSel">${LANG_OPTIONS.map(([v, l]) => `<option value="${v}" ${v === state.lang ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <button class="btn btn-ghost" data-action="clear-chat">Clear</button></div>
    </div>
    <div class="chat" id="pageChat">${chatHTML()}</div>`;
  },
  mount(el, param) {
    mountChat($('#pageChat', el));
    $('#langSel', el).addEventListener('change', e => {
      state.lang = e.target.value; state.brief = null;
      try { localStorage.setItem('df-lang', state.lang); } catch { /* ignore */ }
    });
    if (param) { history.replaceState(null, '', '#/copilot'); send(param); }
  }
};

export const actions = {
  'clear-chat'() { state.chat = []; renderLogs(); }
};

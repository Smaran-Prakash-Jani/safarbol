// Owner screen: the live trip log, totals, flags, settlement, and questions by voice.

import { summarize, settlement, answerQuestion, parseUtterance, rupees, clock } from './core.js';
import { createStore, loadLexicon } from './store.js';
import { speak, listen, canListen } from './voice.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
if (new URLSearchParams(location.search).has('embed')) document.body.classList.add('embed');

let lex, store, st = null;
const seen = new Set();
let first = true;
let highlight = new Set();
let hlTimer = null;
const ui = new BroadcastChannel('safarbol-ui');

async function refresh() {
  st = await store.load();
  render();
}

function render() {
  const { trip, entries, stops } = st;
  const flags = st.flags || [];
  const sum = summarize(trip, entries);
  $('#trip-title').textContent = `${trip.origin} → ${trip.destination}`;
  $('#trip-meta').textContent = `${trip.truck} · Driver ${trip.driver} · ${trip.owner}`;
  $('#k-advance').textContent = rupees(trip.advance);
  $('#k-spent').textContent = rupees(sum.spent);
  $('#k-left').textContent = rupees(sum.balance);
  const asked = stops.length;
  const answered = stops.filter((s) => s.answered !== 'pending' && s.answered !== 'not_answered').length;
  $('#k-stops').textContent = asked ? `${answered} / ${asked}` : '0';
  $('#mode').textContent = store.mode === 'server' ? 'Live · server + SQLite' : 'Live · browser-only demo';

  // category totals
  const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]);
  const max = cats[0]?.[1] || 1;
  $('#cats').innerHTML = cats.length ? cats.map(([c, v]) => `
    <li><span>${esc(lex.categories[c]?.label || c)}</span><span class="bar"><i style="width:${Math.max(4, (v / max) * 100)}%"></i></span><b>${rupees(v)}</b></li>`).join('')
    : '<li class="empty">Totals appear as the driver speaks.</li>';

  // flags
  $('#flags-count').textContent = flags.length ? String(flags.length) : '';
  $('#flags').innerHTML = flags.length ? flags.map((f) => `<li class="flag ${f.type}">${esc(f.text)}</li>`).join('')
    : '<li class="empty">No flags. Cash tolls on a FASTag truck, hamali above ₹1,000 a stop, duplicates and unanswered stops show here.</li>';

  // settlement
  const s = settlement(trip, entries);
  const panel = $('#settle');
  if (panel.dataset.status && panel.dataset.status !== trip.status && trip.status === 'settling') {
    setTimeout(() => $('#settle-card').scrollIntoView({ block: 'center', behavior: 'smooth' }), 100);
  }
  panel.dataset.status = trip.status;
  if (trip.status === 'running') {
    panel.innerHTML = `<p class="muted">When the trip ends, the driver says <q>SafarBol, trip khatam</q>. The settlement appears here for you to approve.</p>
      <dl><dt>Spent so far</dt><dd>${rupees(s.spent)}</dd><dt>${s.toReturn >= 0 ? 'Driver returns' : 'You pay driver'}</dt><dd>${rupees(Math.abs(s.toReturn))}</dd></dl>`;
  } else {
    panel.innerHTML = `<dl><dt>Total spent</dt><dd>${rupees(s.spent)}</dd><dt>Advance</dt><dd>${rupees(s.advance)}</dd>
      <dt>${s.toReturn >= 0 ? 'Driver returns' : 'You pay driver'}</dt><dd class="big">${rupees(Math.abs(s.toReturn))}</dd></dl>
      <p class="ok">✓ Driver confirmed by voice at ${clock(trip.driver_confirmed_at)}</p>
      ${trip.status === 'settled' ? `<p class="ok">✓ You approved at ${clock(trip.owner_approved_at)}</p>`
        : '<button id="approve" class="btn primary">Approve settlement</button><p class="muted">or tap the mic and say <q>manzoor</q></p>'}`;
    $('#approve') && ($('#approve').onclick = approve);
  }

  // log
  const rows = [...entries].reverse();
  $('#log-count').textContent = `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}`;
  const flagged = new Set(flags.map((f) => f.entry_id).filter(Boolean));
  $('#log').innerHTML = rows.length ? rows.map((e) => {
    const isNew = !first && !seen.has(e.id);
    return `<tr class="${isNew ? 'new' : ''} ${highlight.has(e.id) ? 'hl' : ''} ${flagged.has(e.id) ? 'flagged' : ''} ${e.status}" data-id="${e.id}">
      <td class="time">${clock(e.created_at)}</td>
      <td>${esc(e.place || '—')}</td>
      <td><span class="chip ${e.category}">${esc(lex.categories[e.category]?.label || e.category)}</span>${e.payment === 'cash' ? ' <span class="chip warn">cash</span>' : ''}${e.note === 'Phone call' ? ' <span class="chip call">📞 call</span>' : ''}</td>
      <td class="amt">${e.amount != null ? rupees(e.amount) : '<em>voice note</em>'}</td>
      <td class="said">${e.transcript ? `“${esc(e.transcript)}”` : e.note && e.note !== 'Phone call' ? esc(e.note) : ''}${e.status === 'pending' ? ' <em>(waiting for network)</em>' : ''}</td>
      <td>${e.audio_path ? `<button class="play" data-id="${e.id}" aria-label="Play the driver's voice">▶</button>` : ''}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">Waiting for the driver. Start the demo trip on the driver screen.</td></tr>';
  for (const e of rows) seen.add(e.id);
  first = false;
  document.querySelectorAll('button.play').forEach((b) => (b.onclick = () => play(b)));
}

let player = null;
async function play(btn) {
  const e = st.entries.find((x) => String(x.id) === btn.dataset.id);
  const url = e && (await store.audioUrl(e));
  if (!url) return;
  if (player) player.pause();
  player = new Audio(url);
  btn.textContent = '■';
  player.onended = player.onpause = () => (btn.textContent = '▶');
  player.play().catch(() => (btn.textContent = '▶'));
}

async function approve() {
  await store.approve();
  await refresh();
  await speak('मंज़ूर। हिसाब पूरा हुआ।');
}

function lightUp(ids) {
  highlight = new Set(ids);
  render();
  const row = document.querySelector('tr.hl');
  row && row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  clearTimeout(hlTimer);
  hlTimer = setTimeout(() => { highlight = new Set(); render(); }, 8000);
}

async function ask() {
  const btn = $('#ask');
  if (btn.classList.contains('on')) return;
  btn.classList.add('on');
  $('#answer').textContent = 'Listening…';
  $('#question').textContent = '';
  ui.postMessage('owner-mic-on');
  const r = await listen({ lang: $('#lang').value, silenceMs: 7000, record: false, onInterim: (t) => ($('#question').textContent = `“${t}”`) });
  ui.postMessage('owner-mic-off');
  btn.classList.remove('on');
  if (!r.alternatives) {
    $('#answer').textContent = r.error === 'not-allowed' ? 'Microphone blocked. Allow it in the address bar, then try again.' : 'Didn\'t hear anything. Tap and ask again.';
    return;
  }
  const q = r.alternatives[0].text;
  $('#question').textContent = `“${q}”`;
  const approving = r.alternatives.some((a) => parseUtterance(a.text, lex).has.approve);
  if (approving && st.trip.status === 'settling') {
    $('#answer').textContent = 'Approved.';
    return approve();
  }
  const a = answerQuestion(q, st, lex);
  $('#answer').textContent = a.text;
  lightUp(a.highlight);
  await speak(a.speech, { lang: a.lang });
}

async function boot() {
  lex = await loadLexicon();
  store = await createStore(lex);
  store.subscribe(refresh);
  await refresh();
  $('#ask').onclick = ask;
  if (!canListen) { $('#ask').disabled = true; $('#answer').textContent = 'Voice questions need Chrome or Edge.'; }
  document.querySelectorAll('[data-q]').forEach((b) => (b.onclick = () => {
    const a = answerQuestion(b.dataset.q, st, lex);
    $('#question').textContent = `“${b.dataset.q}”`;
    $('#answer').textContent = a.text;
    lightUp(a.highlight);
    speak(a.speech, { lang: a.lang });
  }));
  $('#reset').onclick = async () => { if (confirmReset()) { await store.reset(); location.reload(); } };
}
function confirmReset() {
  const b = $('#reset');
  if (b.dataset.armed) return true;
  b.dataset.armed = '1';
  b.textContent = 'Tap again to clear the trip';
  setTimeout(() => { delete b.dataset.armed; b.textContent = 'Reset demo'; }, 4000);
  return false;
}
boot();

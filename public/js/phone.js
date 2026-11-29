// Phone simulator: a feature phone on screen running the real SafarBol call flow.
// With the server, the call runs on the server (the same code that answers Twilio calls).
// On static hosting, the same engine runs in the browser.

import { summarize, settlement } from './core.js';
import { createStore, loadLexicon } from './store.js';
import { speak, listen, canListen } from './voice.js';
import { ivrTurn, newSession, ivrContext } from './ivr.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let lex, store;
let inCall = false, callId = null, local = null, timer = null, startedAt = 0;
let keyHandler = null, abortListen = null, micOk = canListen;

// ---------- sounds: DTMF keys, Indian ring-back and ring tones ----------
let ac = null;
const audio = () => (ac ||= new (window.AudioContext || window.webkitAudioContext)());
function tone(freqs, ms, gain = 0.08) {
  const ctx = audio();
  const g = ctx.createGain();
  g.gain.value = gain;
  g.connect(ctx.destination);
  const oscs = freqs.map((f) => { const o = ctx.createOscillator(); o.frequency.value = f; o.connect(g); o.start(); return o; });
  return sleep(ms).then(() => { oscs.forEach((o) => o.stop()); g.disconnect(); });
}
const DTMF = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477], 7: [852, 1209], 8: [852, 1336], 9: [852, 1477], '*': [941, 1209], 0: [941, 1336], '#': [941, 1477] };
async function ringback(times = 2) {
  for (let i = 0; i < times && !hungUp; i++) { await tone([400, 450], 400, 0.05); await sleep(200); await tone([400, 450], 400, 0.05); await sleep(1600); }
}

// ---------- screen ----------
function screen(status, caption = '', you = '') {
  $('#lcd-status').textContent = status;
  if (caption !== null) $('#lcd-caption').textContent = caption;
  $('#lcd-you').textContent = you;
}
function clock() {
  const s = Math.floor((Date.now() - startedAt) / 1000);
  $('#lcd-time').textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

// ---------- one turn: server API, or the engine in the browser ----------
async function turn(input) {
  if (store.mode === 'server') {
    const url = input.start ? 'api/ivr/start' : 'api/ivr/turn';
    const body = input.start ? { kind: input.kind, place: input.place } : { callId, input };
    const r = await (await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
    if (r.callId) callId = r.callId;
    return r;
  }
  const st = await store.load();
  if (input.start) {
    local = { session: newSession(input.kind, input.place), entryIds: [], stopId: null };
    if (input.kind === 'callback') local.stopId = (await store.addStop({ type: 'call', place: input.place }))?.id ?? null;
  }
  const r = ivrTurn(local.session, input.start ? { start: true } : input, ivrContext(st, summarize, settlement), lex);
  local.session = r.session;
  for (const a of r.actions) {
    if (a.type === 'addEntries') {
      const res = await store.addEntries(a.entries.map((e) => ({ ...e, stop_id: local.stopId })), null);
      local.entryIds.push(...res.entries.map((e) => e.id));
      if (local.stopId) await store.updateStop(local.stopId, { answered: 'answered' });
    } else if (a.type === 'correctLast') {
      const now = await store.load();
      const mine = now.entries.filter((e) => local.entryIds.includes(e.id));
      const target = [...mine].reverse().find((e) => e.category === a.category) || mine[mine.length - 1];
      if (target) await store.updateEntry(target.id, { amount: a.amount });
    } else if (a.type === 'settle') await store.settle();
    else if (a.type === 'noAnswer' && local.stopId) await store.updateStop(local.stopId, { answered: 'not_answered' });
  }
  return { say: r.say, gather: r.gather, hangup: r.hangup };
}

// ---------- listening on the "line": speech and keypad together ----------
function gatherInput(g) {
  return new Promise((resolve) => {
    let digits = '';
    let done = false;
    const finish = (v) => { if (done) return; done = true; keyHandler = null; if (abortListen) { abortListen(); abortListen = null; } resolve(v); };
    keyHandler = (k) => {
      if (g.numDigits === 1) return finish({ digits: k });
      if (k === (g.finishOnKey || '#')) return finish(digits ? { digits } : { silence: true });
      digits += k;
      screen('Keypad', null, `Keys: ${digits}`);
    };
    if (g.mode !== 'dtmf' && micOk) {
      screen('Bol sakte hain…', null, '');
      listen({ lang: 'hi-IN', silenceMs: 7000, record: false, onReady: (a) => { abortListen = a; },
        onInterim: (t) => screen('Sun raha hai…', null, `“${t}”`) }).then((r) => {
        if (done) return;
        if (r.alternatives) { screen('Suna', null, `“${r.alternatives[0].text}”`); return finish({ speech: r.alternatives.map((a) => a.text) }); }
        if (r.error === 'not-allowed' || r.error === 'service-not-allowed') { micOk = false; $('#hint').textContent = 'Microphone blocked: use the keypad.'; }
        if (!digits) setTimeout(() => finish({ silence: true }), micOk ? 0 : 9000);
      });
    } else {
      screen(g.mode === 'dtmf' ? 'Keypad dabaiye' : 'Keypad dabaiye (mic off)', null, '');
      setTimeout(() => finish(digits ? { digits } : { silence: true }), 15000);
    }
  });
}

// ---------- the call ----------
let hungUp = false;
async function call(kind) {
  if (inCall) return;
  inCall = true; hungUp = false; callId = null;
  document.body.dataset.call = 'on';
  const place = kind === 'callback' ? 'Dhaba near Dhule' : null;
  if (kind === 'incoming') { screen('Calling SafarBol…', '1800 SAFARBOL', ''); await ringback(1); }
  if (hungUp) return reset();
  startedAt = Date.now();
  timer = setInterval(clock, 500);
  screen('Connected', '', '');
  try {
    let r = await turn({ start: true, kind, place });
    while (!hungUp) {
      $('#lcd-caption').textContent = r.say.text;
      screen('SafarBol', null, '');
      await speak(r.say.speech, { lang: 'hi-IN' });
      if (r.hangup || hungUp) break;
      const input = await gatherInput(r.gather);
      if (hungUp) break;
      r = await turn(input);
    }
  } catch (err) {
    console.error(err);
    $('#lcd-caption').textContent = 'Call dropped. Try again.';
  }
  await sleep(600);
  reset('Call ended');
}
function reset(status = 'Ready') {
  inCall = false;
  clearInterval(timer);
  document.body.dataset.call = 'off';
  screen(status, status === 'Ready' ? 'Press the green key to call SafarBol' : null, '');
}
function hangUp() {
  if (ringing) { stopRinging(); return; }
  if (!inCall) return;
  hungUp = true;
  if (abortListen) abortListen();
  speechSynthesis.cancel();
  if (keyHandler) keyHandler = null;
  reset('Call ended');
}

// SafarBol calls the driver after a stop: the phone rings, green answers.
let ringing = false;
async function ringIn() {
  if (inCall || ringing) return;
  ringing = true;
  document.body.dataset.call = 'ringing';
  screen('Incoming call', 'SafarBol calling… (truck moved off after a stop)', '');
  for (let i = 0; i < 6 && ringing; i++) { await tone([400, 450], 350, 0.06); await sleep(150); await tone([400, 450], 350, 0.06); await sleep(1300); }
  if (ringing) { stopRinging(); screen('Missed call', 'SafarBol will ask again later', ''); }
}
function stopRinging() { ringing = false; document.body.dataset.call = 'off'; }

// ---------- keys ----------
function press(k) {
  tone(DTMF[k], 120).catch(() => {});
  if (keyHandler) keyHandler(k);
}

async function boot() {
  lex = await loadLexicon();
  store = await createStore(lex);
  $('#mode').textContent = store.mode === 'server' ? 'Call runs on the server (same code as real Twilio calls)' : 'Call runs in your browser (static demo)';
  document.querySelectorAll('[data-key]').forEach((b) => (b.onclick = () => press(b.dataset.key)));
  $('#green').onclick = () => { if (ringing) { stopRinging(); call('callback'); } else call('incoming'); };
  $('#red').onclick = hangUp;
  $('#btn-call').onclick = () => call('incoming');
  $('#btn-ring').onclick = ringIn;
  window.addEventListener('keydown', (e) => { if (/^[0-9*#]$/.test(e.key)) press(e.key); });
  if (!canListen) { micOk = false; $('#hint').textContent = 'This browser cannot do speech: the keypad still works.'; }
  reset();
}
boot();

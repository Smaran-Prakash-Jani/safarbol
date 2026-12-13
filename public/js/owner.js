// Owner screen: the live trip log, totals, flags, settlement, and questions by voice.

import { summarize, settlement, answerQuestion, parseUtterance, rupees, fmt, clock, dieselCheck, tripSummaryText, upiLink, isKannada } from './core.js';
import { createStore, loadLexicon } from './store.js';
import { speak, listen, canListen } from './voice.js';
import { fleetRows, sampleState, CITIES, MINOR, LIVE_ROUTE, MAP_W, MAP_H, project } from './fleet.js';
import { VEHICLES, getProfile, vehicleName } from './profile.js';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const params = new URLSearchParams(location.search);
if (params.has('embed')) document.body.classList.add('embed');
// Inside the one-app shell (app.html) the shell owns the brand and tabs
const isApp = params.has('app');
if (isApp) document.body.classList.add('app');
// The app and an onboarded phone follow the profile; demo.html (embed only) stays the truck demo
const profile = getProfile();
const useProfile = isApp || (profile.onboarded && !params.has('embed'));
let liveVehicle = params.get('vehicle') || (useProfile ? profile.vehicle : 'truck');
if (!VEHICLES[liveVehicle]) liveVehicle = 'truck';
const business = useProfile ? profile.business : 'Gupta Roadways';
const vname = (v) => vehicleName(v, 'en').toLowerCase();
const catLabel = (c) => lex.categories[c]?.label || (c ? c[0].toUpperCase() + c.slice(1) : '');
// The live vehicle as the owner sees it: the profile's plate, driver and vehicle type over the store's trip
function liveView(s) {
  const r = LIVE_ROUTE[liveVehicle];
  const trip = { ...s.trip, owner: business };
  if (useProfile) Object.assign(trip, { truck: profile.number || trip.truck, driver: profile.name || trip.driver });
  if (r) Object.assign(trip, { origin: r.origin, destination: r.destination });
  return { ...s, trip, vehicle: liveVehicle };
}

let lex, store, st = null;
let liveSt = null;
let viewing = 'live'; // which truck the detail panel shows: 'live' or a sample truck's id
const seen = new Set();
let first = true;
let highlight = new Set();
let hlTimer = null;
const ui = new BroadcastChannel('safarbol-ui');

async function refresh() {
  liveSt = liveView(await store.load());
  st = viewing === 'live' ? liveSt : sampleState(viewing, lex, business);
  render();
  renderFleet();
}

function select(id) {
  if (id === viewing) return;
  viewing = id;
  first = true;
  seen.clear();
  st = id === 'live' ? liveSt : sampleState(id, lex, business);
  render();
  renderFleet();
  $('.truck-head').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// ---------- the fleet: every truck, the map, and what needs the owner ----------
const LANG = { 'hi-IN': 'हिंदी', 'kn-IN': 'ಕನ್ನಡ', 'en-IN': 'English' };
const VIA = { live: LIVE_ROUTE[liveVehicle] ? [] : ['Nashik', 'Dhule'] };
const liveProgress = (s) => (s.trip.status !== 'running' ? 1 : Math.min(0.92, 0.03 + s.stops.length * 0.15));
const routePts = (r) => [r.trip.origin, ...(VIA[r.id] || []), r.trip.destination].map((c) => project(CITIES[c]));
function along(pts, t) {
  const seg = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
  let d = seg.reduce((a, b) => a + b, 0) * Math.max(0, Math.min(1, t));
  const done = [pts[0]];
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i]) { const k = seg[i] ? d / seg[i] : 0; const p = [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * k, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * k]; done.push(p); return { at: p, done }; }
    d -= seg[i]; done.push(pts[i + 1]);
  }
  return { at: pts[pts.length - 1], done };
}
const poly = (pts) => pts.map((p) => p.map((v) => v.toFixed(1)).join(',')).join(' ');

function renderFleet() {
  const rows = fleetRows(liveSt, lex, liveProgress(liveSt), liveVehicle, business);
  const onRoad = rows.filter((r) => r.trip.status === 'running').length;
  const cash = rows.reduce((t, r) => t + Math.max(0, r.sum.balance), 0);
  const spent = rows.reduce((t, r) => t + r.sum.spent, 0);
  const stake = rows.reduce((t, r) => t + r.atStake, 0);
  const waiting = rows.reduce((t, r) => t + r.pending.length + (r.settling ? 1 : 0), 0);
  $('#fleet-kpis').innerHTML = `
    <div><small>Vehicles on the road</small><b>${onRoad}<i> of ${rows.length}</i></b></div>
    <div><small>Cash with drivers</small><b>${rupees(cash)}</b></div>
    <div><small>Spent on open trips</small><b>${rupees(spent)}</b></div>
    <div class="${stake ? 'bad' : ''}"><small>Money at stake in flags</small><b>${rupees(stake)}</b></div>
    <div class="${waiting ? 'wait' : ''}"><small>Waiting for you</small><b>${waiting}<i> ${waiting === 1 ? 'decision' : 'decisions'}</i></b></div>`;

  $('#trucks').innerHTML = rows.map((r) => {
    const state = r.settling ? 'Trip over: settle' : r.pending.length ? `Asks ${rupees(r.pending[0].amount)}` : r.flags.length ? `${r.flags.length} flag${r.flags.length > 1 ? 's' : ''}${r.atStake ? ' · ' + rupees(r.atStake) : ''}` : 'All clear';
    const cls = r.settling || r.pending.length ? 'wait' : r.flags.length ? 'bad' : 'ok';
    return `<li><button class="truck${r.id === viewing ? ' on' : ''}" data-truck="${r.id}">
      <span class="t-top"><span class="v-ico" title="${esc(vehicleName(r.vehicle, 'en'))}">${VEHICLES[r.vehicle]?.icon || '🚛'}</span><b class="plate">${esc(r.trip.truck)}</b>${r.live ? '<span class="live-dot">Live</span>' : ''}<span class="lang">${LANG[r.lang]}</span></span>
      <span class="t-route">${esc(r.trip.driver)} · ${esc(r.trip.origin)} → ${esc(r.trip.destination)}</span>
      <span class="t-where">${esc(r.where)}</span>
      <span class="t-foot"><span class="state ${cls}">${state}</span><span class="t-left">${r.sum.balance >= 0 ? rupees(r.sum.balance) + ' left' : 'Over by ' + rupees(-r.sum.balance)}</span></span>
    </button></li>`;
  }).join('');

  const cities = new Set(rows.flatMap((r) => [r.trip.origin, r.trip.destination]));
  const grid = [];
  for (let lat = 14; lat <= 28; lat += 2) { const [, y] = project([lat, 72]); grid.push(`<line x1="0" x2="${MAP_W}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}"/>`); }
  for (let lon = 72; lon <= 80; lon += 2) { const [x] = project([20, lon]); grid.push(`<line y1="0" y2="${MAP_H}" x1="${x.toFixed(1)}" x2="${x.toFixed(1)}"/>`); }
  const LEFT = new Set(['Mumbai']);
  const routes = rows.map((r) => {
    const pts = routePts(r);
    const { at, done } = along(pts, r.progress);
    const cls = `${r.id === viewing ? 'sel' : ''} ${r.live ? 'live' : ''} ${r.settling || r.pending.length ? 'wait' : r.flags.length ? 'bad' : ''}`;
    return `<g class="froute ${cls}" data-truck="${r.id}">
      <polyline class="plan" points="${poly(pts)}"/><polyline class="done" points="${poly(done)}"/>
      <circle class="thalo" cx="${at[0].toFixed(1)}" cy="${at[1].toFixed(1)}" r="9"/><circle class="tdot" cx="${at[0].toFixed(1)}" cy="${at[1].toFixed(1)}" r="4.5"/>
      <title>${esc(r.trip.truck)} · ${esc(r.trip.driver)} · ${esc(r.where)}</title></g>`;
  }).join('');
  const labels = [...cities].filter((c) => !MINOR.has(c)).map((c) => {
    const [x, y] = project(CITIES[c]);
    const left = LEFT.has(c);
    return `<g class="city"><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.2"/><text x="${(x + (left ? -6 : 6)).toFixed(1)}" y="${(y + (c === 'Mumbai' ? 9 : c === 'Bhiwandi' ? -4 : 3.5)).toFixed(1)}" text-anchor="${left ? 'end' : 'start'}">${c}</text></g>`;
  }).join('');
  $('#fleet-map').innerHTML = `<svg viewBox="0 0 ${MAP_W} ${MAP_H}" role="img" aria-label="Where each vehicle is on its route"><g class="grid">${grid.join('')}</g>${routes}${labels}</svg>
    <figcaption><span><i class="k live"></i>Live ${esc(vname(liveVehicle))}</span><span><i class="k"></i>Sample vehicles</span><span>Tap a vehicle</span></figcaption>`;

  document.querySelectorAll('[data-truck]').forEach((b) => (b.onclick = () => select(b.dataset.truck)));
}

function render() {
  const { trip, entries, stops } = st;
  const flags = st.flags || [];
  const ro = viewing !== 'live';
  $('#sample-note').hidden = !ro;
  document.body.classList.toggle('viewing-sample', ro);
  const sum = summarize(trip, entries);
  $('#trip-title').textContent = `${trip.origin} → ${trip.destination}`;
  const v = st.vehicle || 'truck';
  $('#trip-meta').textContent = `${VEHICLES[v].icon} ${trip.truck} · Driver ${trip.driver} · ${trip.owner}`;
  $('#go-live').textContent = liveSt.trip.truck;
  $('#sample-what').textContent = vname(v);
  $('#k-advance').textContent = rupees(sum.advance);
  $('#k-advance-note').textContent = trip.topup ? `${rupees(trip.advance)} + ${rupees(trip.topup)} top-up` : '';
  $('#k-spent').textContent = rupees(sum.spent);
  $('#k-left').textContent = rupees(sum.balance);
  const asked = stops.length;
  const answered = stops.filter((s) => s.answered !== 'pending' && s.answered !== 'not_answered').length;
  $('#k-stops').textContent = asked ? `${answered} / ${asked}` : '0';
  $('#mode').textContent = ro ? `Sample ${vname(v)} · read-only` : store.mode === 'server' ? 'Live · server + SQLite' : 'Live · browser-only demo';

  // category totals
  const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1]);
  const max = cats[0]?.[1] || 1;
  $('#cats').innerHTML = cats.length ? cats.map(([c, v]) => `
    <li><span>${esc(catLabel(c))}</span><span class="bar"><i style="width:${Math.max(4, (v / max) * 100)}%"></i></span><b>${rupees(v)}</b></li>`).join('')
    : '<li class="empty">Totals appear as the driver speaks.</li>';

  // flags, with the money at stake
  const lost = flags.reduce((t, f) => t + (f.extra || 0), 0);
  $('#flags-count').textContent = flags.length ? `${flags.length}${lost ? ' · ' + rupees(lost) + ' at stake' : ''}` : '';
  // flag rules speak of "the truck": on a cab, tempo or auto say what it is
  const fText = (t) => (v === 'truck' ? t : String(t).replace(/\btruck\b/g, vname(v)));
  $('#flags').innerHTML = flags.length ? flags.map((f) => `<li class="flag ${f.type}">${esc(fText(f.text))}</li>`).join('')
    : `<li class="empty">No flags. Cash tolls on a FASTag ${esc(vname(v))} (cash costs double), ${VEHICLES[v].fuel === 'cng' ? 'CNG above usual, challans' : 'diesel above what the route needs, hamali above ₹1,000 a stop'}, duplicates and unanswered stops show here.</li>`;

  // diesel: what this route should need, from the truck's own km/l (CNG vehicles: what went on gas today)
  const cng = VEHICLES[v].fuel === 'cng';
  $('#fuel-title').textContent = cng ? 'CNG check' : 'Diesel check';
  const gas = entries.filter((e) => e.category === 'cng' && e.amount).reduce((t, e) => t + e.amount, 0);
  const dc = cng ? null : dieselCheck(trip, entries, lex);
  $('#diesel').innerHTML = cng ? `<p><b>${rupees(gas)}</b> on CNG this trip${gas ? ` in ${entries.filter((e) => e.category === 'cng' && e.amount).length} fill${entries.filter((e) => e.category === 'cng' && e.amount).length === 1 ? '' : 's'}` : ''}</p>
    <p class="muted">A ${esc(vname(v))} runs on CNG: SafarBol flags fills above this ${esc(vname(v))}'s usual day.</p>`
    : dc ? `
    <div class="meter${dc.over ? ' over' : ''}"><i style="width:${Math.min(100, dc.pct)}%"></i></div>
    <p><b>${rupees(dc.claimed)}</b> claimed of about <b>${rupees(dc.expected)}</b> this trip needs</p>
    <p class="muted">${esc(trip.origin)} → ${esc(trip.destination)} ${dc.km} km ÷ ${dc.kmpl} km/l = ~${dc.litres} l at ₹${dc.price}/l.
      ${dc.claimed ? `Claimed ≈ ${dc.litresClaimed} l, enough for ~${fmt(dc.kmCovered)} km.` : ''}</p>`
    : '<p class="muted">Add the route distance to the trip to check diesel.</p>';

  // money requests from the driver
  const reqs = [...(st.requests || [])].reverse().slice(0, 3);
  const pending = reqs.find((r) => r.status === 'pending');
  $('#req-card').classList.toggle('attention', Boolean(pending));
  $('#req-count').textContent = pending ? 'waiting for you' : '';
  if (pending && !seenReq.has(pending.id) && !first) setTimeout(() => $('#req-card').scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 100);
  for (const r of reqs) seenReq.add(r.id);
  $('#requests').innerHTML = reqs.length ? reqs.map((r) => `
    <li class="req ${r.status}">
      <div class="req-top"><b>${rupees(r.amount)}</b><span class="muted">${clock(r.created_at)}${r.place ? ' · ' + esc(r.place) : ''}</span>${r.audio_path || ro ? `<button class="play" data-rid="${r.id}" aria-label="Play the driver's voice">▶</button>` : ''}</div>
      ${r.transcript ? `<div class="said">“${esc(r.transcript)}”</div>` : ''}
      ${r.status === 'pending' && ro
        ? `<p class="muted">Waiting for the owner. Open the live ${esc(vname(liveVehicle))} to approve by voice.</p>`
        : r.status === 'pending'
        ? `<div class="req-actions"><button class="btn primary" data-approve="${r.id}">Approve</button><button class="btn ghost" data-decline="${r.id}">Not now</button><span class="muted">or tap the mic and say <q>manzoor</q></span></div>`
        : r.status === 'approved'
          ? `<p class="ok">✓ Approved at ${clock(r.decided_at)}. The driver heard it.</p>
             <a class="btn upi" href="${esc(upiLink({ vpa: trip.driver_upi, name: trip.driver, amount: r.amount, note: `SafarBol ${trip.truck} top-up` }))}">Pay ${rupees(r.amount)} by UPI</a>
             <small class="muted">Opens GPay, PhonePe or Paytm on a phone. Demo UPI ID ${esc(trip.driver_upi)}: no money moves.</small>`
          : `<p class="muted">Not approved (${clock(r.decided_at)})</p>`}
    </li>`).join('')
    : '<li class="empty">When the driver says <q>SafarBol, owner se 3000 maango</q>, the request appears here with their voice. Approve it by voice.</li>';
  document.querySelectorAll('[data-approve]').forEach((b) => (b.onclick = () => decide(Number(b.dataset.approve), true)));
  document.querySelectorAll('[data-decline]').forEach((b) => (b.onclick = () => decide(Number(b.dataset.decline), false)));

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
        : ro ? `<p class="muted">Ready for your approval (sample ${esc(vname(v))}).</p>` : '<button id="approve" class="btn primary">Approve settlement</button><p class="muted">or tap the mic and say <q>manzoor</q></p>'}
      <a class="btn wa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(tripSummaryText(st, lex))}">Share summary on WhatsApp</a>`;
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
      <td><span class="chip ${e.category}">${esc(catLabel(e.category))}</span>${e.payment === 'cash' ? ' <span class="chip warn">cash</span>' : ''}${e.note === 'Phone call' ? ' <span class="chip call">📞 call</span>' : ''}${isKannada(e.transcript) ? ' <span class="chip lang">ಕನ್ನಡ</span>' : ''}</td>
      <td class="amt">${e.amount != null ? rupees(e.amount) : '<em>voice note</em>'}</td>
      <td class="said">${e.transcript ? `“${esc(e.transcript)}”` : e.note && e.note !== 'Phone call' ? esc(e.note) : ''}${e.status === 'pending' ? ' <em>(waiting for network)</em>' : ''}</td>
      <td>${e.audio_path || e.tts ? `<button class="play" data-id="${e.id}" aria-label="Play the driver's voice">▶</button>` : ''}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">Waiting for the driver. Start the demo trip on the driver screen.</td></tr>';
  for (const e of rows) seen.add(e.id);
  first = false;
  document.querySelectorAll('button.play').forEach((b) => (b.onclick = () => play(b)));
}
const seenReq = new Set();

async function decide(id, approve) {
  if (viewing !== 'live') return;
  const r = (st.requests || []).find((x) => x.id === id);
  await store.decideRequest(id, approve);
  await refresh();
  if (r) await speak(approve ? `मंज़ूर। ${fmt(r.amount)} भेजने का लिंक तैयार है। ड्राइवर को बता दिया।` : 'ठीक है। ड्राइवर को बता दिया।');
}

let player = null;
async function play(btn) {
  const e = btn.dataset.rid ? (st.requests || []).find((x) => String(x.id) === btn.dataset.rid) : st.entries.find((x) => String(x.id) === btn.dataset.id);
  if (e && !e.audio_path && e.transcript) { // sample trucks: no recorded clip, so the phone reads the driver's words
    if (player) player.pause();
    btn.textContent = '■';
    await speak(e.transcript, { lang: isKannada(e.transcript) ? 'kn-IN' : st.lang || 'hi-IN' });
    btn.textContent = '▶';
    return;
  }
  const url = e && (await store.audioUrl(e));
  if (!url) return;
  if (player) player.pause();
  player = new Audio(url);
  btn.textContent = '■';
  player.onended = player.onpause = () => (btn.textContent = '▶');
  player.play().catch(() => (btn.textContent = '▶'));
}

async function approve() {
  if (viewing !== 'live') return;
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
  if (approving && viewing !== 'live') {
    $('#answer').textContent = `This is a sample ${vname(st.vehicle || 'truck')}. Open the live ${vname(liveVehicle)} to approve.`;
    return;
  }
  const pendingReq = (st.requests || []).find((x) => x.status === 'pending');
  if (pendingReq && approving) {
    $('#answer').textContent = `Approved ${rupees(pendingReq.amount)} for ${st.trip.driver}.`;
    return decide(pendingReq.id, true);
  }
  if (pendingReq && /\b(nahi|nahin|abhi nahi|no|not now)\b|नहीं/.test(parseUtterance(q, lex).norm)) {
    $('#answer').textContent = 'Not approved. The driver has been told.';
    return decide(pendingReq.id, false);
  }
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
  if (useProfile) $('#who').textContent = isApp ? `Owner · ${business}` : `· Owner · ${business}`;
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
  $('#go-live').onclick = () => select('live');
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

// SafarBol app shell: one app for the driver and the owner. First run asks language, role, vehicle and name;
// then the driver gets Talk / Trips / Money / Profile and the owner Fleet / Approvals / Reports / Profile.
// The talking driver screen and the owner's fleet map are the existing pages, embedded and kept alive.

import { VEHICLES, ROLES, LANG_NAMES, getProfile, setProfile, onProfile, vehicleName, roleName } from './profile.js';
import { createStore, loadLexicon } from './store.js';
import { summarize, settlement, rupees, clock, activeEntries } from './core.js';
import { fleetRows } from './fleet.js';
import { t, title, setLang } from './app-i18n.js';

const VERSION = '1.1';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const params = new URLSearchParams(location.search);
const buzz = () => { try { navigator.vibrate?.(12); } catch { /* no vibration */ } };

// ---------- icons (24px grid, stroke 1.7, round caps) ----------
const P = {
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  wallet: '<rect x="3" y="6.5" width="18" height="13.5" rx="3"/><path d="M3 10.5h18M15.5 15h2.5M6.5 6.5 15 3.5l1.2 3"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  map: '<path d="M9 4 3 6.2v13.8l6-2.2 6 2.2 6-2.2V4l-6 2.2z"/><path d="M9 4v13.8M15 6.2V20"/>',
  approve: '<path d="M20.5 12a8.5 8.5 0 1 1-6-8.1"/><path d="m8.5 11.5 3 3L21 5"/>',
  bars: '<path d="M3 20.5h18M6 17v-5M11 17V6M16 17v-8M21 17v-3"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  play: '<path d="M8 5.8v12.4a.8.8 0 0 0 1.2.7l10-6.2a.8.8 0 0 0 0-1.4l-10-6.2A.8.8 0 0 0 8 5.8z" fill="currentColor" stroke="none"/>',
  stop: '<rect x="7" y="7" width="10" height="10" rx="2" fill="currentColor" stroke="none"/>',
  swap: '<path d="M4 8h14l-3.5-3.5M20 16H6l3.5 3.5"/>',
  steer: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.2"/><path d="M12 14.2V21M9.8 12H3.2M14.2 12h6.6"/>',
  case: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M8.5 7V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V7M3 12.5h18"/>',
  flag: '<path d="M5 21V4M5 4h11.5l-2.2 4 2.2 4H5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
  reset: '<path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v5h5"/>',
  tick: '<path d="m5 12.5 4.5 4.5L19 7"/>',
  x: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.2"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  pin: '<path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.4"/>',
};
const icon = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n]}</svg>`;

const TABS = { driver: ['talk', 'trips', 'money', 'profile'], owner: ['fleet', 'approvals', 'reports', 'profile'] };
const TAB_ICON = { talk: 'mic', trips: 'receipt', money: 'wallet', profile: 'user', fleet: 'map', approvals: 'approve', reports: 'bars' };
const FRAMES = { talk: 'driver.html?embed&app=1', fleet: 'owner.html?embed&app=1' };
const CAT_COLOR = { diesel: '#ffb627', cng: '#7ee0ff', petrol: '#ffd36e', toll: '#8fd0ff', khana: '#3ee6b5', hamali: '#ff9a6b', kanta: '#c9a7ff',
  puncture: '#ff5f52', repair: '#ff7a8a', parking: '#9fb4ff', checkpost: '#f0c36b', wash: '#6fd6ff', challan: '#ff6b9a', other: 'rgba(244,239,228,0.5)' };

let profile = getProfile();
let lex = null, store = null, st = null;
let tab = null;
let repScope = 'trip';
const seen = new Set();
let firstData = true;

// ---------- language ----------
function applyLang(lang = profile.lang) {
  setLang(lang);
  document.documentElement.lang = lang === 'en' ? 'en-IN' : lang;
  document.body.dataset.lang = lang;
}
const catName = (key) => {
  const c = lex?.categories?.[key];
  if (!c) return key;
  return (profile.lang === 'en' ? c.label : c[profile.lang]) || c.label || key;
};
const sig = (p) => [p.lang, p.vehicle, p.role, p.name, p.number, p.business].join('|');

// ---------- onboarding ----------
const ob = { step: 0, dir: 1, draft: null };
const STEPS = ['lang', 'role', 'vehicle', 'details', 'done'];

function startOnboarding() {
  ob.step = 0;
  ob.draft = { ...profile };
  $('#main').hidden = true;
  $('#onboard').hidden = false;
  renderOnboard();
}

function renderOnboard() {
  const d = ob.draft;
  applyLang(d.lang);
  const step = STEPS[ob.step];
  const dots = STEPS.slice(0, 4).map((s, i) => `<i class="${i < ob.step ? 'done' : i === ob.step ? 'on' : ''}"></i>`).join('');
  const top = `<div class="ob-top">
      ${ob.step ? `<button class="icon-btn" data-ob="back" aria-label="${esc(t('back'))}">${icon('back')}</button>` : '<span class="ob-mark"><img src="favicon.svg" alt="" width="28" height="28"><span>Safar<b>Bol</b></span></span>'}
      <div class="dots" role="progressbar" aria-valuemin="1" aria-valuemax="4" aria-valuenow="${Math.min(4, ob.step + 1)}">${dots}</div>
      <span class="ob-count">${step === 'done' ? '' : esc(t('step', { n: ob.step + 1, m: 4 }))}</span>
    </div>`;
  let body = '', foot = '';
  const owner = d.role === 'owner';
  if (step === 'lang') {
    const bars = Array.from({ length: 30 }, (_, i) => `<i style="--h:${(0.18 + 0.82 * Math.sin((Math.PI * i) / 29) * (0.45 + 0.55 * Math.abs(Math.sin(i * 2.3)))).toFixed(2)};--d:${(i * 0.07).toFixed(2)}s"></i>`).join('');
    body = `<div class="wave" aria-hidden="true">${bars}</div><p class="eyebrow">${esc(t('welcome'))}</p><h2 class="big">${title('langTitle')}</h2><p class="lede">${esc(t('langSub'))}</p>
      <div class="choices">${Object.entries(LANG_NAMES).map(([k, n]) => `
        <button class="choice lang-choice${d.lang === k ? ' on' : ''}" data-lang="${k}" lang="${k}">
          <span class="lc-name">${n}</span><span class="lc-sub">${{ hi: 'Hindi', kn: 'Kannada', en: 'India' }[k]}</span>
          <span class="radio">${icon('tick')}</span></button>`).join('')}</div>`;
  } else if (step === 'role') {
    body = `<h2 class="big">${title('roleTitle')}</h2><p class="lede">${esc(t('roleSub'))}</p>
      <div class="choices">${['driver', 'owner'].map((r) => `
        <button class="choice role-choice${d.role === r ? ' on' : ''}" data-role="${r}">
          <span class="rc-ic">${icon(r === 'driver' ? 'steer' : 'case')}</span>
          <span class="rc-txt"><b>${esc(roleName(r, d.lang))}</b><small>${esc(t(r === 'driver' ? 'driverDesc' : 'ownerDesc'))}</small></span>
          <span class="radio">${icon('tick')}</span></button>`).join('')}</div>`;
  } else if (step === 'vehicle') {
    body = `<h2 class="big">${title(owner ? 'vehTitleOwner' : 'vehTitleDriver')}</h2><p class="lede">${esc(t('vehSub'))}</p>
      <div class="veh-grid">${Object.entries(VEHICLES).map(([k, v]) => `
        <button class="choice veh-choice${d.vehicle === k ? ' on' : ''}" data-veh="${k}">
          <span class="vc-ic">${v.icon}</span><b>${esc(v[d.lang] || v.en)}</b><small>${esc(v.sub[d.lang] || v.sub.en)}</small>
          <span class="radio">${icon('tick')}</span></button>`).join('')}</div>`;
  } else if (step === 'details') {
    body = owner
      ? `<h2 class="big">${title('detTitleOwner')}</h2><p class="lede">${esc(t('detSubOwner'))}</p>
        <label class="field"><span>${esc(t('business'))}</span><input id="ob-business" value="${esc(d.business)}" autocomplete="organization" maxlength="40"></label>
        <div class="preview">${icon('case')}<div><b id="pv-a">${esc(d.business)}</b><small>${esc(roleName('owner', d.lang))} · ${VEHICLES[d.vehicle].icon} ${esc(vehicleName(d.vehicle, d.lang))}</small></div></div>`
      : `<h2 class="big">${title('detTitleDriver')}</h2><p class="lede">${esc(t('detSubDriver'))}</p>
        <label class="field"><span>${esc(t('name'))}</span><input id="ob-name" value="${esc(d.name)}" autocomplete="given-name" maxlength="30"></label>
        <label class="field"><span>${esc(t('number'))}</span><input id="ob-number" class="plate-in" value="${esc(d.number)}" autocapitalize="characters" maxlength="16" spellcheck="false"></label>
        <div class="preview"><span class="pv-veh">${VEHICLES[d.vehicle].icon}</span><div><b id="pv-a">${esc(d.name)}</b><small class="plate" id="pv-b">${esc(d.number)}</small></div></div>`;
    foot = `<button class="btn primary wide" data-ob="next">${esc(t('next'))}${icon('arrow')}</button>`;
  } else {
    const v = VEHICLES[d.vehicle];
    body = `<div class="done-badge">${icon('tick')}</div><h2 class="big center">${title('doneTitle')}</h2>
      <p class="lede center">${esc(t(owner ? 'doneOwner' : 'doneDriver'))}</p>
      <dl class="summary">
        <div><dt>${icon('globe')}</dt><dd>${LANG_NAMES[d.lang]}</dd></div>
        <div><dt>${icon(owner ? 'case' : 'steer')}</dt><dd>${esc(roleName(d.role, d.lang))}${owner ? ' · ' + esc(d.business) : ' · ' + esc(d.name)}</dd></div>
        <div><dt class="emoji">${v.icon}</dt><dd>${esc(vehicleName(d.vehicle, d.lang))}${owner ? '' : ` · <span class="plate">${esc(d.number)}</span>`}</dd></div>
      </dl>`;
    foot = `<button class="btn primary wide" data-ob="finish">${esc(t('start'))}${icon('arrow')}</button>`;
  }
  if (!foot && step !== 'done') foot = `<button class="btn primary wide" data-ob="next">${esc(t('next'))}${icon('arrow')}</button>`;
  const el = $('#onboard');
  el.innerHTML = `${top}<div class="ob-body ${ob.dir > 0 ? 'fwd' : 'rev'}" data-step="${step}">${body}</div><div class="ob-foot">${foot}</div>`;

  el.querySelectorAll('[data-ob]').forEach((b) => (b.onclick = () => obAction(b.dataset.ob)));
  el.querySelectorAll('[data-lang]').forEach((b) => (b.onclick = () => { d.lang = b.dataset.lang; pickThenNext(); }));
  el.querySelectorAll('[data-role]').forEach((b) => (b.onclick = () => { d.role = b.dataset.role; pickThenNext(); }));
  el.querySelectorAll('[data-veh]').forEach((b) => (b.onclick = () => { d.vehicle = b.dataset.veh; pickThenNext(); }));
  const live = (id, key, out, up) => {
    const i = $(id);
    if (!i) return;
    i.oninput = () => { if (up) i.value = i.value.toUpperCase(); d[key] = i.value; const o = $(out); if (o) o.textContent = i.value; };
    i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); obAction('next'); } };
  };
  live('#ob-name', 'name', '#pv-a');
  live('#ob-number', 'number', '#pv-b', true);
  live('#ob-business', 'business', '#pv-a');
}

let pickTimer = null;
function pickThenNext() {
  buzz();
  renderOnboard(); // shows the choice (and, on the language step, the whole screen in that language)
  clearTimeout(pickTimer);
  pickTimer = setTimeout(() => obAction('next'), 320);
}

function obAction(a) {
  clearTimeout(pickTimer);
  const d = ob.draft;
  if (a === 'back') { ob.dir = -1; ob.step = Math.max(0, ob.step - 1); return renderOnboard(); }
  if (a === 'next') {
    if (STEPS[ob.step] === 'details') {
      d.name = (d.name || '').trim() || 'Ramesh';
      d.number = (d.number || '').trim().toUpperCase() || 'MH-04-AB-1234';
      d.business = (d.business || '').trim() || 'Gupta Roadways';
    }
    ob.dir = 1; ob.step = Math.min(STEPS.length - 1, ob.step + 1); return renderOnboard();
  }
  if (a === 'finish') {
    buzz();
    $('#onboard').hidden = true;
    profile = setProfile({ ...d, onboarded: true });
    if (params.has('onboard')) { params.delete('onboard'); history.replaceState(null, '', location.pathname + (params.size ? '?' + params : '')); }
    showMain();
  }
}

// ---------- main: header, tabs, views ----------
function showMain(want) {
  applyLang();
  $('#onboard').hidden = true;
  $('#main').hidden = false;
  document.body.dataset.role = profile.role;
  buildTabs();
  const tabs = TABS[profile.role];
  go(tabs.includes(want) ? want : tabs[0], true);
}

function buildTabs() {
  $('#tabs').innerHTML = TABS[profile.role].map((k) => `
    <button class="tab" data-tab="${k}" type="button">
      <span class="tab-ic">${icon(TAB_ICON[k])}<i class="badge" hidden></i></span><span class="tab-l">${esc(t('tab_' + k))}</span>
    </button>`).join('');
  $$('#tabs .tab').forEach((b) => (b.onclick = () => { if (b.dataset.tab !== tab) buzz(); go(b.dataset.tab); }));
  updateBadges();
}

function viewEl(name) {
  let v = $(`.view[data-view="${name}"]`);
  if (!v) {
    v = document.createElement('section');
    v.className = 'view' + (FRAMES[name] ? ' frame-view' : '');
    v.dataset.view = name;
    v.hidden = true;
    if (FRAMES[name]) {
      v.innerHTML = `<iframe title="${esc(t('t_' + name))}" src="${FRAMES[name]}" allow="microphone; autoplay; screen-wake-lock" data-sig="${esc(sig(profile))}"></iframe><div class="frame-load"><span></span></div>`;
      const f = v.querySelector('iframe');
      f.addEventListener('load', () => v.classList.add('loaded'));
    } else {
      v.innerHTML = '<div class="pad"></div>';
    }
    $('#views').append(v);
  }
  return v;
}

function go(name, instant) {
  const prev = tab;
  tab = name;
  $$('#tabs .tab').forEach((b) => { const on = b.dataset.tab === name; b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false'); });
  $$('.view').forEach((v) => { if (v.dataset.view !== name) { v.hidden = true; v.classList.remove('enter'); } });
  const v = viewEl(name);
  if (FRAMES[name]) freshen(v.querySelector('iframe'));
  v.hidden = false;
  if (!instant && prev !== name) { v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); }
  renderHeader();
  renderView(name);
}

// An embedded page reads the profile once on load: reload it when the profile changed since.
function freshen(f) {
  if (!f || f.dataset.sig === sig(profile)) return;
  f.dataset.sig = sig(profile);
  f.closest('.view').classList.remove('loaded');
  try { f.contentWindow.location.reload(); } catch { f.src = f.getAttribute('src'); }
}

function renderHeader() {
  const v = VEHICLES[profile.vehicle];
  $('#bar-title').textContent = t('t_' + tab);
  $('#bar-eyebrow').textContent = profile.role === 'owner' ? profile.business : profile.number;
  const chip = $('#role-chip');
  chip.innerHTML = `<span class="rc-veh">${v.icon}</span><span>${esc(roleName(profile.role, profile.lang))}</span>${icon('swap')}`;
  chip.setAttribute('aria-label', `${t('switchRole')}: ${roleName(profile.role, 'en')}`);
  chip.onclick = roleSheet;
}

function updateBadges() {
  const b = $('#tabs [data-tab="approvals"] .badge');
  if (!b || !st) return;
  const n = (st.requests || []).filter((r) => r.status === 'pending').length + (st.trip.status === 'settling' ? 1 : 0);
  b.hidden = !n;
  b.textContent = n;
}

function renderView(name) {
  if (FRAMES[name]) return;
  const pad = viewEl(name).querySelector('.pad');
  if (name === 'profile') {
    if (pad.contains(document.activeElement) && document.activeElement.matches('input')) return; // don't wipe what is being typed
    pad.innerHTML = viewProfile();
    bindProfile(pad);
    return;
  }
  if (!st) { pad.innerHTML = '<div class="skeleton"><i></i><i></i><i></i></div>'; return; }
  pad.innerHTML = { trips: viewTrips, money: viewMoney, approvals: viewApprovals, reports: viewReports }[name]();
  bindCommon(pad);
}

async function refresh() {
  st = await store.load();
  // the live vehicle is this phone's: its plate and driver come from the profile, as on the owner screen
  if (profile.onboarded) st.trip = { ...st.trip, truck: profile.number || st.trip.truck, driver: profile.name || st.trip.driver };
  if (firstData) { for (const e of st.entries) seen.add(e.id); }
  updateBadges();
  if (!$('#main').hidden && tab) renderView(tab);
  for (const e of st.entries) seen.add(e.id);
  firstData = false;
}

// ---------- driver: Trips ----------
function flagsByEntry() {
  const m = new Map();
  for (const f of st.flags || []) if (f.entry_id != null) (m.get(f.entry_id) || m.set(f.entry_id, []).get(f.entry_id)).push(f);
  return m;
}

function viewTrips() {
  const { trip } = st;
  const entries = activeEntries(st.entries).slice().sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  const sum = summarize(trip, entries);
  const fl = flagsByEntry();
  const n = entries.length;
  const pct = sum.advance ? Math.min(100, Math.round((sum.spent / sum.advance) * 100)) : 0;
  const hero = `<div class="card hero trip-hero">
      <div class="route"><span>${esc(trip.origin)}</span><i class="route-line"><b style="width:${trip.status === 'running' ? Math.max(6, pct) : 100}%"></b></i><span>${esc(trip.destination)}</span></div>
      <small class="label">${esc(t('spentTrip'))}</small>
      <div class="figure">${rupees(sum.spent)}</div>
      <div class="hero-meta"><span class="plate">${esc(profile.number || trip.truck)}</span><span>${esc(n === 1 ? t('entry1') : t('entries', { n }))}</span>${statusPill(trip.status)}</div>
    </div>`;
  if (!n) {
    return hero + `<div class="empty">
      <div class="empty-ic">${icon('mic')}</div><h3>${esc(t('emptyTripsT'))}</h3><p>${esc(t('emptyTrips'))}</p><p class="say">${esc(t('emptyTripsEx'))}</p>
      <button class="btn primary" data-go="talk">${icon('mic')}${esc(t('goTalk'))}</button></div>`;
  }
  // consecutive entries at the same stop (or same place within half an hour) form one group
  const groups = [];
  for (const e of entries) {
    const key = e.stop_id != null ? 's' + e.stop_id : `${e.place || ''}|${Math.floor(new Date(e.created_at) / 1800000)}`;
    const g = groups[groups.length - 1];
    if (g && g.key === key) g.items.push(e); else groups.push({ key, items: [e] });
  }
  const groupHtml = groups.reverse().map((g) => {
    const first = g.items[0];
    const total = g.items.reduce((s, e) => s + (e.amount || 0), 0);
    return `<section class="group">
      <header class="g-head">${icon('pin')}<b>${esc(first.place || t('onRoad'))}</b><span class="g-time">${clock(first.created_at)}</span><span class="g-sum">${rupees(total)}</span></header>
      <ul class="entries">${g.items.map((e) => entryRow(e, fl.get(e.id))).join('')}</ul></section>`;
  }).join('');
  const loose = (st.flags || []).filter((f) => f.entry_id == null);
  const checks = loose.length ? `<section class="group"><header class="g-head">${icon('flag')}<b>${esc(t('checks'))}</b></header>
      <ul class="flag-list">${loose.map((f) => `<li>${esc(f.text)}</li>`).join('')}</ul></section>` : '';
  return hero + groupHtml + checks + `<div class="total-row"><span>${esc(t('total'))}</span><b>${rupees(sum.spent)}</b></div>`;
}

function entryRow(e, flags) {
  const isNew = !firstData && !seen.has(e.id);
  const color = CAT_COLOR[e.category] || CAT_COLOR.other;
  return `<li class="entry${flags ? ' flagged' : ''}${isNew ? ' new' : ''}${e.status === 'pending' ? ' queued' : ''}">
    <span class="cat-dot" style="--c:${color}"></span>
    <div class="e-main">
      <div class="e-top"><b>${esc(e.amount == null ? t('voiceNote') : catName(e.category))}</b>${e.payment === 'cash' ? `<span class="mini">${esc(t('cash'))}</span>` : ''}<span class="e-time">${clock(e.created_at)}</span></div>
      ${e.transcript ? `<q>${esc(e.transcript)}</q>` : e.note ? `<q>${esc(e.note)}</q>` : ''}
      ${e.status === 'pending' ? `<small class="queued-note">${esc(t('waitingNet'))}</small>` : ''}
      ${flags ? flags.map((f) => `<p class="flag-line">${icon('flag')}<span>${esc(f.text)}</span></p>`).join('') : ''}
    </div>
    <div class="e-amt">${e.amount != null ? rupees(e.amount) : '—'}</div>
    ${e.audio_path ? `<button class="play" data-play="${esc(e.id)}" aria-label="${esc(t('play'))}">${icon('play')}</button>` : '<span class="play-gap"></span>'}
  </li>`;
}

function statusPill(status) {
  const map = { running: ['live', t('live')], settling: ['wait', t('s_pending')], settled: ['ok', t('s_approved')] };
  const [cls, label] = map[status] || map.running;
  return `<span class="pill ${cls}">${status === 'running' ? '<i class="pulse"></i>' : ''}${esc(label)}</span>`;
}

// ---------- driver: Money ----------
function viewMoney() {
  const { trip } = st;
  const sum = summarize(trip, st.entries);
  const s = settlement(trip, st.entries);
  const pct = sum.advance ? Math.max(0, Math.min(100, Math.round((sum.balance / sum.advance) * 100))) : 0;
  const neg = sum.balance < 0;
  const reqs = [...(st.requests || [])].reverse();
  const hero = `<div class="card hero money-hero${neg ? ' neg' : ''}">
      <small class="label">${esc(neg ? t('over') : t('balance'))}</small>
      <div class="figure big-fig">${rupees(Math.abs(sum.balance))}</div>
      <div class="meter"><i style="width:${neg ? 100 : pct}%"></i></div>
      <p class="hero-sub">${esc(t('advanceLeft', { x: rupees(sum.advance) }))}</p>
    </div>
    <div class="tiles">
      <div class="tile"><small class="label">${esc(t('advance'))}</small><b>${rupees(sum.advance)}</b>${trip.topup ? `<span class="tile-note">${esc(t('topup', { x: rupees(trip.topup) }))}</span>` : ''}</div>
      <div class="tile"><small class="label">${esc(t('spent'))}</small><b>${rupees(sum.spent)}</b></div>
    </div>`;
  const reqHtml = `<h3 class="sec">${esc(t('requests'))}</h3>` + (reqs.length
    ? `<ul class="reqs">${reqs.map((r) => `<li class="req ${r.status}">
        <div class="req-amt">${rupees(r.amount)}</div>
        <div class="req-main">${r.transcript ? `<q>${esc(r.transcript)}</q>` : ''}<small>${clock(r.created_at)}${r.place ? ' · ' + esc(r.place) : ''}</small></div>
        <span class="pill ${r.status === 'approved' ? 'ok' : r.status === 'declined' ? 'off' : 'wait'}">${esc(t('s_' + r.status))}</span></li>`).join('')}</ul>`
    : `<div class="card soft hint">${icon('info')}<div><p>${esc(t('reqEmpty'))}</p><p class="say">${esc(t('reqEx'))}</p></div></div>`);
  const settleBody = trip.status === 'running'
    ? `<p class="muted">${esc(t('settleRunning'))}</p><button class="btn primary wide" data-act="settle">${esc(t('settleBtn'))}${icon('arrow')}</button>`
    : trip.status === 'settling'
      ? `<p class="state wait">${icon('clock')}${esc(t('settling'))}</p>`
      : `<p class="state ok">${icon('tick')}${esc(t('settled', { t: clock(trip.owner_approved_at) }))}</p>`;
  const settle = `<h3 class="sec">${esc(t('settlement'))}</h3><div class="card settle-card">
      <div class="settle-line"><span>${esc(s.toReturn >= 0 ? t('youReturn') : t('ownerPays'))}</span><b>${rupees(Math.abs(s.toReturn))}</b></div>
      ${settleBody}</div>`;
  return hero + reqHtml + settle;
}

// ---------- owner: Approvals ----------
function viewApprovals() {
  const { trip } = st;
  const pending = (st.requests || []).filter((r) => r.status === 'pending').reverse();
  const decided = (st.requests || []).filter((r) => r.status !== 'pending').reverse().slice(0, 4);
  const settling = trip.status === 'settling';
  let html = '';
  if (pending.length || settling) html += `<h3 class="sec first">${esc(t('pendingH'))}<span class="count">${pending.length + (settling ? 1 : 0)}</span></h3>`;
  html += pending.map((r) => `<article class="card ask">
      <div class="ask-top"><span class="avatar">${esc((trip.driver || 'D')[0])}</span>
        <div><b>${esc(t('asks', { d: trip.driver }))}</b><small><span class="plate">${esc(trip.truck)}</span> · ${clock(r.created_at)}${r.place ? ' · ' + esc(r.place) : ''}</small></div></div>
      <div class="ask-amt">${rupees(r.amount)}</div>
      ${r.transcript ? `<div class="voice"><button class="play" data-req="${esc(r.id)}" aria-label="${esc(t('play'))}"${r.audio_path ? '' : ' disabled'}>${icon('play')}</button><q>${esc(r.transcript)}</q></div>` : ''}
      <div class="ask-actions"><button class="btn ghost" data-decide="${esc(r.id)}" data-ok="0">${icon('x')}${esc(t('decline'))}</button><button class="btn go" data-decide="${esc(r.id)}" data-ok="1">${icon('tick')}${esc(t('approve'))}</button></div>
    </article>`).join('');
  if (settling) {
    const s = settlement(trip, st.entries);
    html += `<article class="card ask settle-ask">
      <div class="ask-top"><span class="avatar">${icon('receipt')}</span><div><b>${esc(t('settleH'))}</b><small>${esc(trip.origin)} → ${esc(trip.destination)} · <span class="plate">${esc(trip.truck)}</span></small></div></div>
      <dl class="rows"><div><dt>${esc(t('spent'))}</dt><dd>${rupees(s.spent)}</dd></div><div><dt>${esc(t('advance'))}</dt><dd>${rupees(s.advance)}</dd></div>
        <div class="em"><dt>${esc(s.toReturn >= 0 ? t('driverReturns') : t('youPay'))}</dt><dd>${rupees(Math.abs(s.toReturn))}</dd></div></dl>
      ${trip.driver_confirmed_at ? `<p class="state ok small">${icon('tick')}${esc(t('confirmedVoice', { t: clock(trip.driver_confirmed_at) }))}</p>` : ''}
      <button class="btn go wide" data-act="approve-settle">${icon('tick')}${esc(t('approveSettle'))}</button></article>`;
  }
  if (!pending.length && !settling) {
    html += `<div class="empty"><div class="empty-ic ok">${icon('tick')}</div><h3>${esc(t('emptyApprT'))}</h3><p>${esc(t('emptyAppr'))}</p><p class="say">${esc(t('reqEx'))}</p></div>`;
  }
  if (decided.length) {
    html += `<h3 class="sec">${esc(t('decidedH'))}</h3><ul class="reqs">${decided.map((r) => `<li class="req ${r.status}">
      <div class="req-amt">${rupees(r.amount)}</div><div class="req-main"><b>${esc(trip.driver)}</b><small>${clock(r.decided_at || r.created_at)}</small></div>
      <span class="pill ${r.status === 'approved' ? 'ok' : 'off'}">${esc(t('s_' + r.status))}</span></li>`).join('')}</ul>`;
  }
  return html;
}

// ---------- owner: Reports ----------
function viewReports() {
  const progress = st.trip.status !== 'running' ? 1 : Math.min(0.92, 0.03 + st.stops.length * 0.15);
  const rows = fleetRows(st, lex, progress, profile.vehicle, profile.business);
  const fleetSpend = rows.reduce((s, r) => s + r.sum.spent, 0);
  const onRoad = rows.filter((r) => r.trip.status === 'running').length;
  const stake = rows.reduce((s, r) => s + r.atStake, 0);
  const live = rows[0];
  const byCat = {};
  for (const r of repScope === 'trip' ? [live] : rows) for (const [c, v] of Object.entries(r.sum.byCategory)) byCat[c] = (byCat[c] || 0) + v;
  const cats = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const max = cats[0]?.[1] || 1;
  const totalCat = cats.reduce((s, [, v]) => s + v, 0);
  const kpis = `<div class="kpis">
      <div class="kpi"><small class="label">${esc(t('fleetSpend'))}</small><b>${rupees(fleetSpend)}</b></div>
      <div class="kpi"><small class="label">${esc(t('onRoadK'))}</small><b>${onRoad}<i>/${rows.length}</i></b></div>
      <div class="kpi${stake ? ' bad' : ''}"><small class="label">${esc(t('flagsH'))}</small><b>${rupees(stake)}</b></div>
    </div>`;
  const seg = `<div class="seg" role="tablist"><button data-scope="trip" class="${repScope === 'trip' ? 'on' : ''}">${esc(t('liveTrip'))}</button><button data-scope="fleet" class="${repScope === 'fleet' ? 'on' : ''}">${esc(t('fleetH'))}</button></div>`;
  const bars = `<div class="card"><div class="card-head"><h3>${esc(t('byCat'))}</h3>${seg}</div>${cats.length
    ? `<ul class="bars">${cats.map(([c, v]) => `<li><span class="b-name"><i style="--c:${CAT_COLOR[c] || CAT_COLOR.other}"></i>${esc(catName(c))}</span>
        <span class="b-track"><i style="width:${Math.max(3, (v / max) * 100).toFixed(1)}%;--c:${CAT_COLOR[c] || CAT_COLOR.other}"></i></span>
        <b>${rupees(v)}</b><small>${Math.round((v / totalCat) * 100)}%</small></li>`).join('')}</ul>`
    : `<p class="muted pad-s">${esc(t('noSpend'))}</p>`}</div>`;
  const flags = live.flags;
  const lost = live.atStake;
  const flagHtml = `<div class="card"><div class="card-head"><h3>${esc(t('flagsH'))} · <span class="plate">${esc(live.trip.truck)}</span></h3>${lost ? `<span class="pill bad">${esc(t('atStake', { x: rupees(lost) }))}</span>` : ''}</div>
      ${flags.length ? `<ul class="flags">${flags.map((f) => `<li>${icon('flag')}<span>${esc(f.text)}</span>${f.extra ? `<b>${rupees(f.extra)}</b>` : ''}</li>`).join('')}</ul>`
        : `<p class="state ok pad-s">${icon('tick')}${esc(t('noFlags'))}</p>`}</div>`;
  const table = `<div class="card"><div class="card-head"><h3>${esc(t('fleetH'))}</h3></div>
      <table class="fleet"><thead><tr><th>${esc(t('colVeh'))}</th><th>${esc(t('colDriver'))}</th><th class="r">${esc(t('colSpent'))}</th><th class="r">${esc(t('colFlags'))}</th></tr></thead>
      <tbody>${rows.map((r) => `<tr class="${r.live ? 'live' : ''}"><td><span class="plate">${esc(r.trip.truck)}</span>${r.live ? `<i class="live-dot" title="${esc(t('live'))}"></i>` : ''}</td>
        <td>${esc(r.trip.driver)}</td><td class="r">${rupees(r.sum.spent)}</td>
        <td class="r">${r.flags.length ? `<span class="fcount">${r.flags.length}</span>` : '<span class="fzero">0</span>'}</td></tr>`).join('')}</tbody></table></div>`;
  return kpis + bars + flagHtml + table;
}

// ---------- Profile (both roles) ----------
function viewProfile() {
  const p = profile;
  const v = VEHICLES[p.vehicle];
  const owner = p.role === 'owner';
  const other = owner ? 'driver' : 'owner';
  return `<div class="card id-card">
      <span class="id-veh">${v.icon}</span>
      <div class="id-txt"><b>${esc(owner ? p.business : p.name)}</b>
        <small>${esc(roleName(p.role, p.lang))} · ${esc(vehicleName(p.vehicle, p.lang))}</small>
        ${owner ? '' : `<span class="plate big-plate">${esc(p.number)}</span>`}</div>
    </div>
    <button class="card switch" data-act="switch-role">
      <span class="sw-ic">${icon(other === 'owner' ? 'case' : 'steer')}</span>
      <span class="sw-txt"><b>${esc(t(other === 'owner' ? 'useAsOwner' : 'useAsDriver'))}</b><small>${esc(t('oneApp'))}</small></span>${icon('swap', 'sw-arrow')}
    </button>
    <h3 class="sec">${esc(t('language'))}</h3>
    <div class="seg big">${Object.entries(LANG_NAMES).map(([k, n]) => `<button data-plang="${k}" lang="${k}" class="${p.lang === k ? 'on' : ''}">${n}</button>`).join('')}</div>
    <h3 class="sec">${esc(owner ? t('fleetVehicle') : t('vehicle'))}</h3>
    <div class="veh-row">${Object.entries(VEHICLES).map(([k, x]) => `<button data-pveh="${k}" class="${p.vehicle === k ? 'on' : ''}"><span>${x.icon}</span>${esc(x[p.lang] || x.en)}</button>`).join('')}</div>
    <h3 class="sec">${esc(t('details'))}</h3>
    <div class="card form">
      ${owner
        ? `<label class="field"><span>${esc(t('business'))}</span><input data-pfield="business" value="${esc(p.business)}" maxlength="40"></label>`
        : `<label class="field"><span>${esc(t('name'))}</span><input data-pfield="name" value="${esc(p.name)}" maxlength="30"></label>
           <label class="field"><span>${esc(t('number'))}</span><input data-pfield="number" class="plate-in" value="${esc(p.number)}" maxlength="16" autocapitalize="characters" spellcheck="false"></label>`}
    </div>
    <div class="list">
      <button class="row" data-act="redo">${icon('reset')}<span>${esc(t('redo'))}</span>${icon('chev', 'row-chev')}</button>
      <button class="row danger" data-act="reset">${icon('x')}<span>${esc(t('reset'))}</span>${icon('chev', 'row-chev')}</button>
    </div>
    <p class="version"><img src="favicon.svg" alt="" width="18" height="18">SafarBol · ${esc(t('version'))} ${VERSION}</p>`;
}

function bindProfile(pad) {
  pad.querySelectorAll('[data-plang]').forEach((b) => (b.onclick = () => { buzz(); setProfile({ lang: b.dataset.plang }); }));
  pad.querySelectorAll('[data-pveh]').forEach((b) => (b.onclick = () => { buzz(); setProfile({ vehicle: b.dataset.pveh }); }));
  pad.querySelectorAll('[data-pfield]').forEach((i) => {
    const k = i.dataset.pfield;
    if (k === 'number') i.oninput = () => { const at = i.selectionStart; i.value = i.value.toUpperCase(); i.setSelectionRange(at, at); };
    i.onkeydown = (e) => { if (e.key === 'Enter') i.blur(); };
    i.onchange = () => {
      const val = i.value.trim();
      if (!val || val === profile[k]) { i.value = profile[k]; return; }
      i.blur();
      setProfile({ [k]: k === 'number' ? val.toUpperCase() : val });
      toast(t('saved'));
    };
  });
  bindCommon(pad);
}

// buttons shared by every view
function bindCommon(root) {
  root.querySelectorAll('[data-go]').forEach((b) => (b.onclick = () => go(b.dataset.go)));
  root.querySelectorAll('[data-play]').forEach((b) => (b.onclick = () => play(b, st.entries.find((e) => String(e.id) === b.dataset.play))));
  root.querySelectorAll('[data-req]').forEach((b) => (b.onclick = () => play(b, (st.requests || []).find((r) => String(r.id) === b.dataset.req))));
  root.querySelectorAll('[data-decide]').forEach((b) => (b.onclick = () => decide(b)));
  root.querySelectorAll('[data-scope]').forEach((b) => (b.onclick = () => { repScope = b.dataset.scope; renderView('reports'); }));
  root.querySelectorAll('[data-act]').forEach((b) => (b.onclick = () => ACTS[b.dataset.act]?.(b)));
}

const ACTS = {
  settle: () => sheet({
    title: t('settleConfirmT'),
    body: (() => { const s = settlement(st.trip, st.entries); return `<p>${esc(t('settleConfirm', { owner: st.trip.owner || profile.business }))}</p>
      <div class="settle-line"><span>${esc(s.toReturn >= 0 ? t('youReturn') : t('ownerPays'))}</span><b>${rupees(Math.abs(s.toReturn))}</b></div>`; })(),
    yes: t('settleYes'),
    onYes: async () => { await store.settle(); toast(t('sentToast')); await refresh(); },
  }),
  'approve-settle': async (b) => { b.disabled = true; buzz(); await store.approve(); toast(t('settledToast'), 'ok'); await refresh(); },
  'switch-role': () => switchRole(profile.role === 'owner' ? 'driver' : 'owner'),
  redo: () => startOnboarding(),
  reset: () => sheet({
    title: t('resetConfirmT'), body: `<p>${esc(t('resetConfirm'))}</p>`, yes: t('resetYes'), danger: true,
    onYes: async () => {
      await store.reset();
      seen.clear(); firstData = true;
      $$('.frame-view iframe').forEach((f) => { f.dataset.sig = ''; if (!f.closest('.view').hidden) freshen(f); });
      toast(t('resetToast'));
      await refresh();
    },
  }),
};

async function decide(b) {
  const id = b.dataset.decide;
  const r = (st.requests || []).find((x) => String(x.id) === id);
  if (!r) return;
  const ok = b.dataset.ok === '1';
  b.closest('.ask')?.querySelectorAll('button').forEach((x) => (x.disabled = true));
  b.closest('.ask')?.classList.add(ok ? 'leaving-ok' : 'leaving-no');
  buzz();
  await store.decideRequest(r.id, ok);
  toast(ok ? t('approvedToast', { x: rupees(r.amount) }) : t('declinedToast'), ok ? 'ok' : '');
  await refresh();
}

let player = null, playingBtn = null;
async function play(btn, item) {
  if (!item) return;
  if (player && playingBtn === btn) { player.pause(); return; }
  if (player) player.pause();
  const url = await store.audioUrl(item);
  if (!url) return;
  player = new Audio(url);
  playingBtn = btn;
  btn.innerHTML = icon('stop');
  btn.classList.add('on');
  const done = () => { btn.innerHTML = icon('play'); btn.classList.remove('on'); if (playingBtn === btn) playingBtn = null; };
  player.onended = player.onpause = done;
  player.play().catch(done);
}

// ---------- role switching ----------
function switchRole(role) {
  if (role === profile.role) return;
  buzz();
  setProfile({ role }); // onProfile rebuilds the tabs
}

function roleSheet() {
  const p = profile;
  const opts = ['driver', 'owner'].map((r) => `<button class="choice role-choice${p.role === r ? ' on' : ''}" data-sheet-role="${r}">
      <span class="rc-ic">${icon(r === 'driver' ? 'steer' : 'case')}</span>
      <span class="rc-txt"><b>${esc(roleName(r, p.lang))}</b><small>${esc(r === 'driver' ? `${VEHICLES[p.vehicle].icon} ${p.name} · ${p.number}` : p.business)}</small></span>
      ${p.role === r ? `<span class="now">${esc(t('current'))}</span>` : `<span class="radio">${icon('tick')}</span>`}</button>`).join('');
  sheet({ title: t('switchRole'), body: `<p class="muted">${esc(t('oneApp'))}</p><div class="choices tight">${opts}</div>`, bind: (el) => {
    el.querySelectorAll('[data-sheet-role]').forEach((b) => (b.onclick = () => { closeSheet(); switchRole(b.dataset.sheetRole); }));
  } });
}

// ---------- bottom sheet + toast ----------
function sheet({ title: head, body, yes, onYes, danger, bind }) {
  const wrap = $('#sheet');
  const el = $('.sheet', wrap);
  el.innerHTML = `<div class="grab"></div><h3>${esc(head)}</h3><div class="sheet-body">${body}</div>
    ${yes ? `<div class="sheet-actions"><button class="btn ghost" data-close>${esc(t('cancel'))}</button><button class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(yes)}</button></div>` : ''}`;
  wrap.hidden = false;
  requestAnimationFrame(() => wrap.classList.add('open'));
  wrap.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeSheet));
  const y = $('[data-yes]', el);
  if (y) y.onclick = async () => { y.disabled = true; buzz(); await onYes?.(); closeSheet(); };
  bind?.(el);
}
function closeSheet() {
  const wrap = $('#sheet');
  wrap.classList.remove('open');
  setTimeout(() => { if (!wrap.classList.contains('open')) wrap.hidden = true; }, 200);
}
addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

let toastTimer = null;
function toast(msg, kind = '') {
  const el = $('#toast');
  el.textContent = msg;
  el.className = `toast show ${kind}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = 'toast'), 2600);
}

// ---------- profile changes (this page, another tab, or an iframe) ----------
function onProfileChange() {
  const prev = profile;
  profile = getProfile();
  if (!profile.onboarded || $('#main').hidden) return;
  applyLang();
  if (prev.role !== profile.role) { showMain(); return; }
  buildTabs();
  $$('#tabs .tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const v = tab && $(`.view[data-view="${tab}"]`);
  if (v && FRAMES[tab]) freshen(v.querySelector('iframe'));
  renderHeader();
  if (tab) renderView(tab);
}

// ---------- boot ----------
async function boot() {
  applyLang();
  const wantRole = params.get('role');
  if (profile.onboarded && ROLES[wantRole] && wantRole !== profile.role) profile = setProfile({ role: wantRole });
  if (!profile.onboarded || params.has('onboard')) startOnboarding(); else showMain(params.get('tab'));
  onProfile(onProfileChange);
  lex = await loadLexicon();
  store = await createStore(lex);
  store.subscribe(refresh);
  await refresh();
  if (!$('#main').hidden && tab && !FRAMES[tab]) renderView(tab);
}
boot();

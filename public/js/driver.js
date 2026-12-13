// Driver screen. The driver never touches the phone: the app asks at the right moment
// (after a stop, at a toll plaza, at a fuel pump), the driver answers, and entries are saved.

import {
  parseUtterance, bestOfAlternatives, resolveItems, isUnusual, summarize, settlement, fmt, rupees, clock,
  phrasesFor, LANGS, phraseSaved, phraseSummary, phraseAskAmount, phraseConfirmAmount, phraseChoose, phraseChanged,
  phraseAskDelete, phraseBalance, phraseToday, phraseSettlement, phraseRequestSent, phraseRequestApproved,
} from './core.js';
import { createStore, loadLexicon } from './store.js';
import { speak, listen, openMic, recordClip, WakeListener, canListen, canSpeak } from './voice.js';
import { VEHICLES, getProfile } from './profile.js';

const $ = (s) => document.querySelector(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const params = new URLSearchParams(location.search);
if (params.has('embed')) document.body.classList.add('embed');
// Inside the one-app shell (app.html): the shell owns the brand, tabs and language
const isApp = params.has('app');
if (isApp) document.body.classList.add('app');
// Who drives what: the app and an onboarded phone follow the profile; demo.html (embed only) stays the truck demo
const profile = getProfile();
const useProfile = isApp || (profile.onboarded && !params.has('embed'));
let vehicle = params.get('vehicle') || (useProfile ? profile.vehicle : 'truck');
if (!VEHICLES[vehicle]) vehicle = 'truck';
document.body.dataset.vehicle = vehicle;

let lex, store, st = null;
let busy = false;
let tripMode = 'none'; // none | demo | gps
let lastReadback = { at: 0, entries: [] };
const events = [];
let pendingRetries = 0;
let wake = null;
let abortListen = null;
let tapReply = null; // resolves the current listen with a tapped suggestion (test aid for judges without a mic)
let micOk = true;
const ui = new BroadcastChannel('safarbol-ui');

// ---------- language: Hindi (default) or Kannada; everything the driver hears and says follows it ----------
const LANG_OK = ['hi', 'kn', 'en'];
let lang = params.get('lang') || (useProfile ? profile.lang : null) || localStorage.getItem('safarbol:lang') || 'hi';
if (!LANG_OK.includes(lang)) lang = 'hi';
const PH = () => phrasesFor(lang);
const NOTES = {
  hi: {
    noAnswer: 'Jawab nahi mila. Thodi der mein phir poochhenge.', tripDone: 'Trip khatam. Hisaab owner ko bhej diya.',
    reached: 'Indore pahunch gaye. Boliye: "SafarBol, trip khatam"', noGps: 'GPS nahi mil raha. "SafarBol, likho" se bhi likh sakte hain.',
    recording: 'Network nahi. Awaaz record ho rahi hai…', askMoney: 'Advance kam ho raha hai? Boliye: "SafarBol, owner se teen hazaar maango"',
    waitOwner: 'Owner ke jawab ka intezaar…', reqWaiting: 'Owner se maang', reqOk: 'Owner ne bhej diye', reqNo: 'Owner ne mana kiya',
  },
  kn: {
    noAnswer: 'Uttara sikkilla. Swalpa hottu bittu matte kelteeni.', tripDone: 'Trip mugitu. Lekka owner-ge kaliside.',
    reached: 'Indore talupidvi. Heli: "SafarBol, trip mugitu"', noGps: 'GPS sikktilla. "SafarBol, bari" anta helabahudu.',
    recording: 'Network illa. Dhwani record aagtide…', askMoney: 'Advance kammi aagtideya? Heli: "SafarBol, mooru saavira duddu beku"',
    waitOwner: 'Owner uttarakke kaayuttiddeve…', reqWaiting: 'Owner-ge request', reqOk: 'Owner kalisidru', reqNo: 'Owner beda andru',
  },
  en: {
    noAnswer: 'No answer. I will ask again in a while.', tripDone: 'Trip over. The settlement went to the owner.',
    reached: 'Reached Indore. Say: "SafarBol, end trip"', noGps: 'No GPS. You can still tap the mic and speak.',
    recording: 'No network. Recording your voice…', askMoney: 'Advance running low? Say: "SafarBol, ask owner for 3000"',
    waitOwner: 'Waiting for the owner…', reqWaiting: 'Asked the owner', reqOk: 'Owner sent it', reqNo: 'Owner said no',
  },
};
const NT = () => NOTES[lang];
// What the demo banner suggests at each stop, in the driver's language
const SUGGEST = {
  hi: { godown: ['Haan, hamali 800, dharam kanta 150', 'Chai nashta dedh sau. Bas.'], toll: ['Cash 980'], pump: ['Aath hazaar'],
    dhaba: ['Chai pachaas', 'Galat', 'Chai tees'], money: ['SafarBol, owner se teen hazaar maango'], end: ['SafarBol, trip khatam', 'Haan, sahi hai'], gps: ['SafarBol, likho'],
    free: ['Puncture teen sau', 'Galat', 'Puncture dhai sau', 'Police ko do sau diye', 'Kitna bacha?', 'Owner se do hazaar maango', 'Trip khatam', 'Haan, sahi hai'] },
  kn: { godown: ['Haudu, hamali 800, kanta 150', 'Tea tindi 150. Saaku.'], toll: ['Cash 980'], pump: ['Entu saavira'],
    dhaba: ['Tea aivattu', 'Tappu', 'Tea moovattu'], money: ['SafarBol, mooru saavira duddu beku'], end: ['SafarBol, trip mugitu', 'Haudu, sari'], gps: ['SafarBol, bari'],
    free: ['Punchar munnooru', 'Tappu', 'Punchar innoora aivattu', 'Oota innooru', 'Eshtu ulidide?', 'SafarBol, eradu saavira duddu beku', 'Trip mugitu', 'Haudu, sari'] },
  en: { godown: ['Yes, loading 800, weighbridge 150', 'Tea 150. That is all.'], toll: ['Cash 980'], pump: ['Eight thousand'],
    dhaba: ['Tea 50', 'Wrong', 'Tea 30'], money: ['SafarBol, ask owner for 3000'], end: ['SafarBol, end trip', 'Yes, correct'], gps: ['SafarBol, write this'],
    free: ['Puncture 300', 'Wrong', 'Puncture 250', 'Paid the police 200', 'How much is left?', 'Ask owner for 2000', 'End trip', 'Yes, correct'] },
};
// The same banner for a tempo, a cab and an auto: their own stops and their own words (truck uses SUGGEST as is)
const SUGGEST_V = {
  tempo: {
    hi: { start: ['Haan, hamali teen sau, chai chaalis', 'Bas.'], toll: ['Cash 130'], pump: ['Do hazaar'], stop: ['Chai tees', 'Galat', 'Chai bees'],
      money: ['SafarBol, owner se ek hazaar maango'],
      free: ['Hamali do sau', 'Galat', 'Hamali dhai sau', 'Parking pachaas', 'Kitna bacha?', 'Owner se ek hazaar maango', 'Trip khatam', 'Haan, sahi hai'] },
    kn: { start: ['Haudu, hamali munnooru, tea nalavattu', 'Saaku.'], toll: ['Cash 130'], pump: ['Eradu saavira'], stop: ['Tea moovattu', 'Tappu', 'Tea ippattu'],
      money: ['SafarBol, ondu saavira duddu beku'],
      free: ['Hamali innooru', 'Tappu', 'Hamali innoora aivattu', 'Parking aivattu', 'Eshtu ulidide?', 'SafarBol, ondu saavira duddu beku', 'Trip mugitu', 'Haudu, sari'] },
    en: { start: ['Yes, loading 300, tea 40', 'That is all.'], toll: ['Cash 130'], pump: ['Two thousand'], stop: ['Tea 30', 'Wrong', 'Tea 20'],
      money: ['SafarBol, ask owner for 1000'],
      free: ['Loading 200', 'Wrong', 'Loading 250', 'Parking 50', 'How much is left?', 'Ask owner for 1000', 'End trip', 'Yes, correct'] },
  },
  cab: {
    hi: { start: ['Car wash do sau', 'Bas.'], pump: ['CNG chaar sau'], toll: ['Cash 230'], stop: ['Parking dedh sau', 'Galat', 'Parking sau'],
      money: ['SafarBol, owner se do hazaar maango'],
      free: ['CNG 400', 'Gas bharwaya teen sau', 'Galat', 'Car wash 200', 'Challan 500', 'Parking sau', 'Kitna bacha?', 'Owner se do hazaar maango', 'Trip khatam', 'Haan, sahi hai'] },
    kn: { start: ['Car wash innooru', 'Saaku.'], pump: ['ಸಿಎನ್‌ಜಿ ನಾನೂರು'], toll: ['Cash 230'], stop: ['Parking nooraivattu', 'Tappu', 'Parking nooru'],
      money: ['SafarBol, eradu saavira duddu beku'],
      free: ['ಸಿಎನ್‌ಜಿ ನಾನೂರು', 'Tappu', 'CNG munnooru', 'Car wash innooru', 'Challan ainooru', 'Eshtu ulidide?', 'SafarBol, eradu saavira duddu beku', 'Trip mugitu', 'Haudu, sari'] },
    en: { start: ['Car wash 200', 'That is all.'], pump: ['CNG 400'], toll: ['Cash 230'], stop: ['Parking 150', 'Wrong', 'Parking 100'],
      money: ['SafarBol, ask owner for 2000'],
      free: ['CNG 400', 'Wrong', 'CNG 300', 'Car wash 200', 'Challan 500', 'Parking 100', 'How much is left?', 'Ask owner for 2000', 'End trip', 'Yes, correct'] },
  },
  auto: {
    hi: { start: ['Stand ki parking tees, chai bees', 'Bas.'], pump: ['Gas bharwaya teen sau'], stop: ['Challan paanch sau', 'Galat', 'Challan teen sau'],
      money: ['SafarBol, owner se paanch sau maango'],
      free: ['Gas bharwaya teen sau', 'Galat', 'CNG dhai sau', 'Puncture dedh sau', 'Challan paanch sau', 'Chai bees', 'Kitna bacha?', 'Owner se paanch sau maango', 'Trip khatam', 'Haan, sahi hai'] },
    kn: { start: ['Parking moovattu, tea ippattu', 'Saaku.'], pump: ['CNG munnooru'], stop: ['Challan ainooru', 'Tappu', 'Challan munnooru'],
      money: ['SafarBol, ainooru duddu beku'],
      free: ['CNG munnooru', 'Tappu', 'ಸಿಎನ್‌ಜಿ ನಾನೂರು', 'Punchar nooraivattu', 'Challan ainooru', 'Tea ippattu', 'Eshtu ulidide?', 'SafarBol, ainooru duddu beku', 'Trip mugitu', 'Haudu, sari'] },
    en: { start: ['Parking 30, tea 20', 'That is all.'], pump: ['CNG 300'], stop: ['Challan 500', 'Wrong', 'Challan 300'],
      money: ['SafarBol, ask owner for 500'],
      free: ['CNG 300', 'Wrong', 'CNG 250', 'Puncture 150', 'Challan 500', 'Tea 20', 'How much is left?', 'Ask owner for 500', 'End trip', 'Yes, correct'] },
  },
};
const SG = () => ({ ...SUGGEST[lang], ...(SUGGEST_V[vehicle]?.[lang] || {}) });

// ---------- places along the demo route (seed coordinates), one route per vehicle ----------
// sg: which suggestion list the banner shows there; dot: where its dot sits on the route bar (truck: in driver.html)
const ROUTES = {
  truck: { end: 'Indore', pois: [
    { id: 'godown', type: 'stop', name: 'Bhiwandi godown', lat: 19.2967, lng: 73.0631, sg: 'godown', title: 'Godown stop' },
    { id: 'toll1', type: 'toll', name: 'Ghoti toll plaza', lat: 19.7166, lng: 73.6295, sg: 'toll', title: 'Toll plaza' },
    { id: 'pump1', type: 'pump', name: 'Fuel pump, Nashik', lat: 19.9975, lng: 73.7898, sg: 'pump', title: 'Fuel pump' },
    { id: 'dhaba1', type: 'stop', name: 'Dhaba near Dhule', lat: 20.9042, lng: 74.7749, sg: 'dhaba', title: 'Dhaba stop: try a correction' },
    { id: 'indore', type: 'end', name: 'Indore', lat: 22.7196, lng: 75.8577, title: 'Reached Indore' },
  ] },
  // a market delivery across Navi Mumbai and Thane
  tempo: { end: 'Kalyan market', pois: [
    { id: 'apmc', type: 'stop', name: 'Vashi APMC market', lat: 19.0790, lng: 73.0060, sg: 'start', title: 'Market loading', dot: 0, label: 'Vashi' },
    { id: 'airoli', type: 'toll', name: 'Airoli toll naka', lat: 19.1560, lng: 72.9930, sg: 'toll', title: 'Toll naka', dot: 22, label: 'Toll' },
    { id: 'thane', type: 'pump', name: 'Diesel pump, Thane', lat: 19.2183, lng: 72.9781, sg: 'pump', title: 'Diesel pump', dot: 42, label: 'Pump' },
    { id: 'naka', type: 'stop', name: 'Chai stop, Bhiwandi naka', lat: 19.2650, lng: 73.0400, sg: 'stop', title: 'Chai stop: try a correction', dot: 66, label: 'Chai' },
    { id: 'kalyan', type: 'end', name: 'Kalyan market', lat: 19.2403, lng: 73.1305, title: 'Reached Kalyan market', dot: 100, label: 'Kalyan' },
  ] },
  // city to the airport in Bengaluru: car wash, CNG, airport toll, airport parking
  cab: { end: 'Airport', pois: [
    { id: 'wash', type: 'stop', name: 'Car wash, Indiranagar', lat: 12.9719, lng: 77.6412, sg: 'start', title: 'Car wash stop', dot: 0, label: 'Indiranagar' },
    { id: 'cng', type: 'pump', name: 'CNG pump, Hebbal', lat: 13.0358, lng: 77.5970, sg: 'pump', title: 'CNG pump', dot: 30, label: 'CNG' },
    { id: 'sadahalli', type: 'toll', name: 'Sadahalli toll plaza', lat: 13.1690, lng: 77.6430, sg: 'toll', title: 'Airport toll', dot: 62, label: 'Toll' },
    { id: 'park', type: 'stop', name: 'Airport parking', lat: 13.1930, lng: 77.6950, sg: 'stop', title: 'Airport parking: try a correction', dot: 84, label: 'Parking' },
    { id: 'kia', type: 'end', name: 'Kempegowda Airport', lat: 13.1989, lng: 77.7068, title: 'Reached the airport', dot: 100, label: 'Airport' },
  ] },
  // a city day in Bengaluru: stand fee, CNG, a challan at Majestic
  auto: { end: 'Malleshwaram', pois: [
    { id: 'stand', type: 'stop', name: 'Auto stand, Jayanagar', lat: 12.9250, lng: 77.5838, sg: 'start', title: 'Auto stand', dot: 0, label: 'Jayanagar' },
    { id: 'cng', type: 'pump', name: 'CNG pump, Lalbagh Road', lat: 12.9530, lng: 77.5850, sg: 'pump', title: 'CNG pump', dot: 30, label: 'CNG' },
    { id: 'majestic', type: 'stop', name: 'Majestic signal', lat: 12.9770, lng: 77.5720, sg: 'stop', title: 'Challan: try a correction', dot: 62, label: 'Majestic' },
    { id: 'mall', type: 'end', name: 'Malleshwaram', lat: 13.0035, lng: 77.5700, title: 'Day over at Malleshwaram', dot: 100, label: 'Malleshwaram' },
  ] },
};
const ROUTE = ROUTES[vehicle] || ROUTES.truck;
const POIS = ROUTE.pois;
const CNG = VEHICLES[vehicle].fuel === 'cng';
// At a CNG pump the app asks about gas, not diesel
const CNG_ASK = {
  hi: { text: 'CNG kitne ki bharwayi?', speech: 'सीएनजी कितने की भरवाई?' },
  kn: { text: 'CNG eshtu haakisidri?', speech: 'ಸಿಎನ್‌ಜಿ ಎಷ್ಟು ಹಾಕಿಸಿದ್ರಿ?' },
  en: { text: 'How much CNG did you fill?', speech: 'How much CNG did you fill?' },
};
const fuelCat = () => (CNG && lex.categories.cng ? 'cng' : 'diesel');
const pumpAsk = () => (CNG ? CNG_ASK[lang] : PH().pumpAsk);
const reachedNote = () => (vehicle === 'truck' ? NT().reached
  : { hi: `${ROUTE.end} pahunch gaye. Boliye: "SafarBol, trip khatam"`, kn: `${ROUTE.end} talupidvi. Heli: "SafarBol, trip mugitu"`, en: `Reached ${ROUTE.end}. Say: "SafarBol, end trip"` }[lang]);
const askMoneyNote = () => (vehicle === 'truck' ? NT().askMoney
  : `${{ hi: 'Advance kam ho raha hai? Boliye:', kn: 'Advance kammi aagtideya? Heli:', en: 'Advance running low? Say:' }[lang]} "${SG().money[0]}"`);
// A category's name, even for one the lexicon does not know yet
const catLabel = (c) => lex.categories[c]?.label || (c ? c[0].toUpperCase() + c.slice(1) : '');

function distance(a, b) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
const nearest = (fix, type, within) => POIS.filter((p) => !type || p.type === type)
  .map((p) => ({ p, d: distance(fix, p) })).filter((x) => x.d <= within).sort((a, b) => a.d - b.d)[0]?.p || null;
const placeName = (fix) => nearest(fix, null, 3000)?.name || `${fix.lat.toFixed(3)}, ${fix.lng.toFixed(3)}`;

// ---------- stop / toll / pump detection from GPS fixes ----------
class TripWatcher {
  constructor(onEvent) { this.onEvent = onEvent; this.reset(); }
  reset() { this.prev = null; this.stillSince = null; this.stillAt = null; this.done = new Set(); this.pumpHandled = false; }
  feed(fix) {
    let speed = fix.speed;
    if ((speed == null || Number.isNaN(speed)) && this.prev) {
      const dt = (fix.t - this.prev.t) / 1000;
      speed = dt > 0 ? distance(this.prev, fix) / dt : 0;
    }
    speed = speed || 0;
    this.prev = fix;
    if (speed < 1.4) {
      if (!this.stillSince) { this.stillSince = fix.t; this.stillAt = fix; }
      const pump = nearest(fix, 'pump', 300);
      if (pump && !this.done.has(pump.id) && fix.t - this.stillSince >= 60000) {
        this.done.add(pump.id);
        this.pumpHandled = true;
        this.onEvent({ type: 'pump', place: pump.name, lat: fix.lat, lng: fix.lng });
      }
    } else if (speed > 3) {
      if (this.stillSince && fix.t - this.stillSince >= 180000 && !this.pumpHandled) {
        const at = this.stillAt;
        this.onEvent({ type: 'stop', place: placeName(at), lat: at.lat, lng: at.lng });
      }
      this.stillSince = null;
      this.pumpHandled = false;
    }
    const toll = nearest(fix, 'toll', 250);
    if (toll && !this.done.has(toll.id)) {
      this.done.add(toll.id);
      this.onEvent({ type: 'toll', place: toll.name, lat: fix.lat, lng: fix.lng });
    }
  }
}
const watcher = new TripWatcher(() => {});

// ---------- screen ----------
const STATUS_ALL = {
  hi: {
    off: ['Trip shuru karein', 'Mic dabaakar boliye, ya demo trip chalaiye'],
    idle: ['Chal rahe hain', 'Mic dabaiye, ya boliye "SafarBol"'],
    speaking: ['SafarBol bol raha hai', ''],
    listening: ['Sun raha hoon', 'Boliye…'],
    saved: ['Likh liya', ''],
    offline: ['Network nahi', 'Awaaz phone mein save hai. Network aate hi bhej denge.'],
  },
  kn: {
    off: ['Trip shuru maadi', 'Mic otti maataadi, athava demo trip shuru maadi'],
    idle: ['Hogtidivi', 'Mic otti, athava "SafarBol" anta heli'],
    speaking: ['SafarBol maataadtide', ''],
    listening: ['Kelstideeni', 'Heli…'],
    saved: ['Baredukonde', ''],
    offline: ['Network illa', 'Dhwani phone-nalli ide. Network bandaaga kalistivi.'],
  },
  en: {
    off: ['Start a trip', 'Tap the mic and speak, or start the demo trip'],
    idle: ['On the road', 'Tap the mic, or say "SafarBol"'],
    speaking: ['SafarBol is speaking', ''],
    listening: ['Listening', 'Speak now…'],
    saved: ['Saved', ''],
    offline: ['No network', 'Your voice is saved on the phone and goes out when the network is back.'],
  },
};
let STATUS = STATUS_ALL[lang];
let statusKey = 'off';
let idleNote = null; // a hint that stays under "Chal rahe hain" until the next conversation
function setStatus(key, sub) {
  statusKey = key;
  if (key === 'idle') { if (sub !== undefined) idleNote = sub; else sub = idleNote ?? undefined; }
  const [big, small] = STATUS[key];
  $('#status').textContent = store?.isOffline() && key === 'idle' ? STATUS.offline[0] : big;
  $('#status-sub').textContent = sub ?? (store?.isOffline() && key === 'idle' ? STATUS.offline[1] : small);
  document.body.dataset.state = key;
}
function showHeard(text) { $('#heard').textContent = text ? `“${text}”` : ''; }

async function refresh() {
  st = await store.load();
  render();
  checkRequests();
  return st;
}

// When the owner decides on a money request, tell the driver (after any conversation in progress).
const pendingSeen = new Set();
const announced = new Set();
function checkRequests() {
  for (const r of st.requests || []) {
    if (r.status === 'pending') { pendingSeen.add(r.id); continue; }
    if (!pendingSeen.has(r.id) || announced.has(r.id)) continue;
    announced.add(r.id);
    const bal = summarize(st.trip, st.entries).balance;
    queueEvent({ type: 'announce', phrase: r.status === 'approved' ? phraseRequestApproved(r.amount, bal, lang) : PH().requestDeclined });
  }
}

function render() {
  if (!st) return;
  const sum = summarize(st.trip, st.entries);
  $('#balance').textContent = fmt(sum.balance);
  $('#spent').textContent = rupees(sum.spent);
  $('#truck').textContent = useProfile ? `${VEHICLES[vehicle].icon} ${profile.number} · ${profile.name}` : `${st.trip.truck} · ${st.trip.driver}`;
  const recent = [...st.entries].reverse().slice(0, 3);
  $('#recent').innerHTML = recent.length ? recent.map((e) => `
    <li class="${e.status}">
      <span class="cat">${esc(catLabel(e.category))}${e.payment === 'cash' ? ' · cash' : ''}${e.note === 'Phone call' ? ' · 📞' : ''}</span>
      <span class="amt">${e.amount != null ? rupees(e.amount) : 'voice note'}</span>
      <span class="meta">${e.status === 'pending' ? 'waiting for network' : clock(e.created_at)}${e.place ? ' · ' + esc(e.place) : ''}</span>
    </li>`).join('') : '<li class="empty">No entries yet</li>';
  const req = [...(st.requests || [])].reverse()[0];
  $('#req').hidden = !req;
  if (req) {
    $('#req').className = `req-line ${req.status}`;
    $('#req').textContent = `${req.status === 'pending' ? NT().reqWaiting : req.status === 'approved' ? '✓ ' + NT().reqOk : NT().reqNo}: ${rupees(req.amount)}`;
  }
  $('#net').hidden = !store.isOffline() && !st.pendingCount;
  $('#net').textContent = store.isOffline() ? `Network nahi · ${st.pendingCount || 0} waiting` : `Sending ${st.pendingCount} saved entr${st.pendingCount === 1 ? 'y' : 'ies'}…`;
  if (statusKey === 'idle') setStatus('idle');
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- suggestions (demo banner) ----------
let suggestions = [];
function setSuggestions(list, title) {
  suggestions = list || [];
  if (title) $('#banner-title').textContent = title;
  showSuggestion();
}
function showSuggestion() {
  const s = suggestions[0];
  $('#suggest').hidden = !s;
  if (s) $('#suggest-text').textContent = s;
}
function nextSuggestion() {
  if (tripMode === 'free' && suggestions.length > 1) suggestions.push(suggestions.shift()); // free talk: examples cycle
  else suggestions.shift();
  showSuggestion();
}
const FREE_TITLE = { hi: 'Khud boliye', kn: 'Neeve heli', en: 'Your turn' };

// ---------- speaking and listening ----------
async function say(phrase, opts) {
  setStatus('speaking', phrase.text);
  $('#said').textContent = phrase.text;
  await speak(phrase.speech, { lang: LANGS[lang].tts, ...opts });
}

async function hear({ silenceMs = 6000 } = {}) {
  setStatus('listening');
  showHeard('');
  if (!micOk) {
    // no microphone: wait for a tapped suggestion instead (testing aid), treat 45 s as silence
    $('#status-sub').textContent = 'Mic off: tap the yellow suggestion to answer';
    const r = await Promise.race([
      new Promise((resolve) => { tapReply = (text) => resolve({ alternatives: [{ text, confidence: 1 }], audio: null }); }),
      sleep(45000).then(() => ({ alternatives: null, error: 'silence' })),
    ]);
    tapReply = null;
    if (r.alternatives) { showHeard(r.alternatives[0].text); if (r.alternatives[0].text === suggestions[0]) nextSuggestion(); }
    return r;
  }
  if (!navigator.onLine) {
    // speech recognition needs the network: keep the driver's voice as a clip instead
    $('#status-sub').textContent = NT().recording;
    const clip = await recordClip(6000);
    return { offlineClip: clip };
  }
  const tapped = new Promise((resolve) => { tapReply = (text) => resolve({ alternatives: [{ text, confidence: 1 }], audio: null, tapped: true }); });
  const heard = listen({ lang: LANGS[lang].rec, silenceMs, onInterim: showHeard, onReady: (abort) => { abortListen = abort; } });
  const r = await Promise.race([heard, tapped]);
  tapReply = null;
  if (r.tapped && abortListen) { abortListen(); await heard; }
  abortListen = null;
  if (r.alternatives) { showHeard(r.alternatives[0].text); nextSuggestion(); }
  if (r.error === 'not-allowed' || r.error === 'service-not-allowed') { micOk = false; showMicHelp('blocked'); }
  return r;
}

const parseHeard = (h) => bestOfAlternatives(h.alternatives, lex);
const amountsIn = (p) => [...p.items.map((i) => i.amount).filter((a) => a != null), ...p.bare];

// ---------- one conversation per stop ----------
async function converse(trig) {
  const ctxCat = trig.type === 'pump' ? fuelCat() : trig.type === 'toll' ? 'toll' : null;
  let stopId = trig.stopId ?? null;
  if (stopId == null && trig.type !== 'wake') {
    const s = await store.addStop({ type: trig.type, place: trig.place, lat: trig.lat, lng: trig.lng });
    stopId = s?.id ?? null;
  }
  if (trig.suggest) setSuggestions(trig.suggest, trig.title);
  const opening = trig.retry ? PH().again : { toll: PH().tollAsk, pump: pumpAsk(), stop: PH().stopAsk }[trig.type] || PH().wakeAsk;
  let first = trig.first || null;
  if (!first) await say(opening);

  const saved = [];
  let fails = 0;
  let turn = 0;
  const markAnswered = (how = 'answered') => stopId != null && store.updateStop(stopId, { answered: how });

  for (;;) {
    let p, ambiguous = null, audio = null;
    if (first) { p = first; first = null; }
    else {
      const h = await hear();
      if (h.offlineClip !== undefined) {
        await store.addEntries([entryFrom({ category: 'other', amount: null, note: 'Voice note recorded with no network' }, trig, stopId, '', 'voice_note')], h.offlineClip);
        await say(PH().offline);
        markAnswered();
        break;
      }
      if (!h.alternatives) {
        if (h.error === 'not-allowed' || h.error === 'service-not-allowed') break;
        if (!saved.length && turn === 0 && trig.type !== 'wake') await noAnswer(trig, stopId);
        else if (saved.length) await summary(saved);
        break;
      }
      ({ best: p, ambiguous } = parseHeard(h));
      audio = h.audio;
    }
    turn++;

    if (p.has.correction && !p.items.length && !p.bare.length) { await correction(); break; }
    if (p.has.request) { await requestMoney(p, audio); break; }
    if (p.has.endTrip) { await settle(); break; }
    if (p.has.delete) { await deleteLast(); break; }
    if (!p.items.length && !p.bare.length && (p.has.remaining || p.has.today)) { await answerDriver(p); break; }
    if (p.has.help && !p.items.length && !p.bare.length) { if (fails++ >= 2) break; await say(PH().help); continue; }

    let items = resolveItems(p, ctxCat);
    if (!items.length) {
      if (trig.type === 'toll' && p.has.fastag) { await say(PH().fastagOk); markAnswered('fastag'); break; }
      if (p.has.nothing || p.has.no || p.has.done) {
        if (saved.length) await summary(saved);
        else { await say(PH().ok); markAnswered('nothing'); }
        break;
      }
      if (p.has.yes && !saved.length && turn === 1) { await say(PH().wakeAsk); continue; }
      if (store.ai) items = await aiItems(p.text);
      if (!items.length) {
        fails++;
        if (fails >= 2) {
          await store.addEntries([entryFrom({ category: 'other', amount: null, note: 'Not understood, listen to the clip' }, trig, stopId, p.text, 'voice_note')], audio);
          await say(PH().voiceNote);
          markAnswered();
          break;
        }
        await say(PH().onlyAmount);
        continue;
      }
    }

    for (const it of items) if (it.amount == null) it.amount = await askAmount(it.category);
    const missing = items.filter((i) => i.amount == null);
    items = items.filter((i) => i.amount != null);
    if (missing.length && !items.length) {
      await store.addEntries([entryFrom({ category: missing[0].category, amount: null, note: 'Amount not heard, listen to the clip' }, trig, stopId, p.text, 'voice_note')], audio);
      await say(PH().voiceNote);
      markAnswered();
      break;
    }
    if (ambiguous) {
      const pick = await choose(ambiguous.options);
      const it = items.find((i) => i.category === ambiguous.category);
      if (it && pick != null) it.amount = pick;
    }
    for (const it of items) if (isUnusual(it, lex)) await confirmUnusual(it);

    const res = await store.addEntries(items.map((i) => entryFrom(i, trig, stopId, p.text)), audio);
    saved.push(...res.entries);
    lastReadback = { at: Date.now(), entries: res.entries };
    markAnswered();
    await refresh();
    setStatus('saved');
    if (res.queued) await say(PH().offline);
    if (trig.type === 'toll' || trig.type === 'pump') {
      // a specific question gets one answer: confirm it with the balance and close
      const done = phraseSaved(items, lex, false, lang);
      const bal = phraseBalance(summarize(st.trip, st.entries).balance, lang);
      await say({ text: `${done.text} ${bal.text}`, speech: `${done.speech} ${bal.speech}` });
      lastReadback.at = Date.now();
      break;
    }
    if (p.has.done) {
      await say(phraseSaved(items, lex, false, lang));
      await summary(saved);
      break;
    }
    await say(phraseSaved(items, lex, true, lang));
  }
}

function entryFrom(item, trig, stopId, transcript, status = 'saved') {
  return {
    category: item.category, amount: item.amount, payment: item.payment || null, note: item.note || null,
    stop_id: stopId, place: trig.place || lastFix?.place || null, lat: trig.lat ?? lastFix?.lat ?? null, lng: trig.lng ?? lastFix?.lng ?? null,
    transcript, status,
  };
}

async function summary(saved) {
  const s = await refresh();
  const count = saved.filter((e) => e.amount != null).length;
  await say(phraseSummary(count || saved.length, summarize(s.trip, s.entries).balance, lang));
  lastReadback.at = Date.now(); // "galat" still works for 10 seconds after this read-back
}

async function noAnswer(trig, stopId) {
  if (!trig.retry) {
    pendingRetries++;
    const delay = tripMode === 'demo' ? 15000 : 120000; // ask again after 2 minutes (15 s in the demo)
    setStatus('idle', NT().noAnswer);
    setTimeout(() => { pendingRetries--; queueEvent({ ...trig, retry: true, stopId, first: null }); }, delay);
  } else if (stopId != null) {
    await store.updateStop(stopId, { answered: 'not_answered' });
    setStatus('idle', 'Stop marked "not answered" for the owner.');
  }
}

async function askAmount(category) {
  for (const phrase of [phraseAskAmount(category, lex, lang), PH().onlyAmount]) {
    await say(phrase);
    const h = await hear();
    if (!h.alternatives) return null;
    const a = amountsIn(parseHeard(h).best)[0];
    if (a != null) return a;
  }
  return null;
}

async function choose(options) {
  await say(phraseChoose(options, lang));
  const h = await hear();
  if (!h.alternatives) return options[0];
  const p = parseHeard(h).best;
  const said = amountsIn(p).find((a) => options.includes(a));
  if (said != null) return said;
  if (/\b(dusra|doosra|second|eradaneyadu|eradanedu|latter|last)\b|दूसरा|एरडने/.test(p.norm)) return options[1];
  return options[0];
}

async function confirmUnusual(item) {
  await say(phraseConfirmAmount(item.amount, lang));
  const h = await hear();
  if (!h.alternatives) return; // silence keeps it; the owner still sees it
  const p = parseHeard(h).best;
  const fresh = amountsIn(p).find((a) => a !== item.amount);
  if (fresh != null) { item.amount = fresh; return; }
  if (p.has.no && !p.has.yes) {
    const a = await askAmount(item.category);
    if (a != null) item.amount = a;
  }
}

async function correction() {
  const targets = lastReadback.entries.filter((e) => typeof e.id === 'number');
  if (!targets.length) { await say(PH().notChanged); return; }
  await say(PH().whatToChange);
  const h = await hear();
  if (!h.alternatives) { await say(PH().notChanged); return; }
  const p = parseHeard(h).best;
  const changes = [];
  for (const it of p.items.filter((i) => i.amount != null)) {
    const e = targets.find((x) => x.category === it.category);
    if (e) changes.push([e, { amount: it.amount }]);
    else if (targets.length === 1) changes.push([targets[0], { category: it.category, amount: it.amount }]);
  }
  if (!changes.length && p.bare.length) changes.push([targets[targets.length - 1], { amount: p.bare[0] }]);
  if (!changes.length) { await say(PH().notChanged); return; }
  for (const [e, patch] of changes) {
    patch.transcript = `${e.transcript ? e.transcript + ' → ' : ''}galat: ${p.text}`; // keep what was said both times
    await store.updateEntry(e.id, patch);
    Object.assign(e, patch);
    await say(phraseChanged(e, lex, lang));
  }
  lastReadback.at = Date.now();
  await refresh();
}

async function deleteLast() {
  const s = await refresh();
  const last = [...s.entries].reverse().find((e) => typeof e.id === 'number' && e.amount != null);
  if (!last) { await say(PH().nothingToDelete); return; }
  await say(phraseAskDelete(last, lex, lang));
  const h = await hear();
  const p = h.alternatives ? parseHeard(h).best : null;
  if (p && p.has.yes && !p.has.no) { await store.deleteEntry(last.id); await refresh(); await say(PH().deleted); }
  else await say(PH().kept);
}

async function answerDriver(p) {
  const s = await refresh();
  const sum = summarize(s.trip, s.entries);
  if (p.has.remaining && !p.has.today) return say(phraseBalance(sum.balance, lang));
  const today = new Date().toDateString();
  const spentToday = s.entries.filter((e) => e.amount && new Date(e.created_at).toDateString() === today).reduce((a, e) => a + e.amount, 0);
  return say(phraseToday(spentToday, lang));
}

async function settle() {
  const s = await refresh();
  await say(phraseSettlement(settlement(s.trip, s.entries), lang));
  const h = await hear();
  const p = h.alternatives ? parseHeard(h).best : null;
  if (p && p.has.yes && !p.has.no) {
    await store.settle();
    await refresh();
    await say(PH().sentToOwner);
    setSuggestions([]);
    idleNote = NT().tripDone;
  } else {
    await say(PH().ok);
  }
}

// "SafarBol, owner se 3000 maango": the request reaches the owner with the driver's voice; the owner approves by voice.
async function requestMoney(p, audio) {
  let amount = p.nums?.[0] ?? null;
  if (amount == null) {
    await say(PH().askRequest);
    const h = await hear();
    if (h.alternatives) {
      const q = parseHeard(h).best;
      amount = amountsIn(q)[0] ?? q.nums?.[0] ?? null;
      audio = audio || h.audio;
    }
  }
  if (amount == null) { await say(PH().notUnderstood); return; }
  try {
    const r = await store.addRequest({ amount, transcript: p.text, place: lastFix?.place || null }, audio);
    if (r?.id != null) pendingSeen.add(r.id);
    await refresh();
    await say(phraseRequestSent(amount, lang));
    idleNote = NT().waitOwner;
  } catch {
    await say(PH().requestFailed);
  }
}

async function aiItems(text) {
  try {
    const r = await fetch('api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text }) });
    if (!r.ok) return [];
    return (await r.json()).items?.filter((i) => i.amount != null) || [];
  } catch { return []; }
}

// ---------- one thing at a time ----------
async function exclusive(fn) {
  busy = true;
  idleNote = null;
  wake?.stop();
  try { await fn(); } catch (err) { console.error(err); }
  finally {
    busy = false;
    if (tripMode !== 'none') { setStatus('idle'); wake?.start(); }
    else setStatus('off');
    pump();
  }
}
function queueEvent(e) { events.push(e); pump(); }
function pump() {
  if (busy || !events.length) return;
  const e = events.shift();
  if (e.type === 'announce') return exclusive(() => say(e.phrase));
  exclusive(() => converse(e));
}
async function untilIdle() {
  while (busy || events.length || pendingRetries) await sleep(300);
  await sleep(1200);
}

// Between conversations: only the wake word (or "galat" right after a read-back) does anything.
function onWakePhrase(alternatives) {
  if (busy) return;
  const { best: p } = bestOfAlternatives(alternatives.map((text) => ({ text })), lex);
  if (!p.wake) {
    if (p.has.correction && Date.now() - lastReadback.at < 10000) exclusive(correction);
    return;
  }
  showHeard(p.text);
  nextSuggestion();
  const q = parseUtterance(p.afterWake, lex);
  if (q.has.help && !q.items.length && !q.bare.length) return exclusive(() => say(PH().help));
  if (q.has.request) return exclusive(() => requestMoney(q, null));
  if (q.has.endTrip) return exclusive(settle);
  if (q.has.delete) return exclusive(deleteLast);
  if ((q.has.remaining || q.has.today) && !q.items.length && !q.bare.length) return exclusive(() => answerDriver(q));
  if (q.items.length || q.bare.length) return queueEvent({ type: 'wake', first: q });
  return queueEvent({ type: 'wake' });
}

// ---------- earphone button, screen awake ----------
let silentAudio = null;
function silentWav(seconds = 2, rate = 8000) {
  const n = seconds * rate, buf = new ArrayBuffer(44 + n), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  w(36, 'data'); v.setUint32(40, n, true);
  for (let i = 0; i < n; i++) v.setUint8(44 + i, 128);
  return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
}
function setupEarphoneButton() {
  if (!('mediaSession' in navigator)) return;
  silentAudio = new Audio(silentWav());
  silentAudio.loop = true;
  silentAudio.volume = 0.01;
  silentAudio.play().catch(() => {});
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'SafarBol', artist: 'Earphone button: bolkar likhiye' });
  const press = () => { silentAudio.play().catch(() => {}); if (!busy) queueEvent({ type: 'wake' }); };
  for (const a of ['play', 'pause', 'nexttrack', 'previoustrack']) {
    try { navigator.mediaSession.setActionHandler(a, press); } catch { /* not supported */ }
  }
}
let wakeLock = null;
async function keepAwake() {
  try { wakeLock = await navigator.wakeLock?.request('screen'); } catch { /* not supported */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && tripMode !== 'none') keepAwake(); });

// ---------- starting a trip ----------
async function prepare() {
  if (!canListen || params.has('taps')) micOk = false;
  else {
    try { await openMic(); micOk = true; } catch { micOk = false; }
  }
  if (!micOk) {
    $('#net').hidden = false;
    $('#net').textContent = 'Microphone off: tap the yellow suggestions to answer';
    $('#quick').hidden = false;
  }
  speak(' '); // unlock speech output on this tap
  keepAwake();
  setupEarphoneButton();
  wake = wake || new WakeListener(onWakePhrase, LANGS[lang].rec);
  if (!micOk) wake.start = () => {};
  return true;
}

let lastFix = null;
function feed(lat, lng, speed, t) {
  lastFix = { lat, lng, place: placeName({ lat, lng }) };
  watcher.feed({ lat, lng, speed, t });
  $('#truck-dot').style.left = `${routePct({ lat, lng })}%`;
}
function routePct(fix) {
  if (POIS[0].dot == null) { // truck: straight-line share of the trip, as before
    const total = distance(POIS[0], POIS[POIS.length - 1]);
    return Math.min(100, Math.max(0, (distance(POIS[0], fix) / total) * 100));
  }
  // other vehicles: the nearest leg of the route, placed between that leg's two dots
  let best = null;
  for (let i = 0; i < POIS.length - 1; i++) {
    const a = POIS[i], b = POIS[i + 1];
    const dx = b.lng - a.lng, dy = b.lat - a.lat, L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((fix.lng - a.lng) * dx + (fix.lat - a.lat) * dy) / L2));
    const d = Math.hypot(a.lng + t * dx - fix.lng, a.lat + t * dy - fix.lat);
    if (!best || d < best.d) best = { d, pct: a.dot + t * (b.dot - a.dot) };
  }
  return best.pct;
}
// Route bar dots and the moving icon follow the vehicle (the truck's are in driver.html)
function drawRoute() {
  if (POIS[0].dot == null) return;
  $('.route').innerHTML = `<div class="line"></div>${POIS.map((p, i) => `<div class="dot" style="left:${p.dot}%"><span${i === 0 ? ' style="left:-4px;transform:none"' : i === POIS.length - 1 ? ' style="left:auto;right:-4px;transform:none"' : ''}>${esc(p.label)}</span></div>`).join('')}<div id="truck-dot" style="left:0%">${VEHICLES[vehicle].icon}</div>`;
}

async function runDemo() {
  if (!(await prepare())) return;
  tripMode = 'demo';
  document.body.classList.add('trip-on');
  watcher.reset();
  setStatus('idle');
  wake.start();
  let t = Date.now();
  const at = (poi, dLat = 0, dLng = 0) => [poi.lat + dLat, poi.lng + dLng];
  const step = (pos, speed, simMs) => { t += simMs; feed(pos[0], pos[1], speed, t); };
  const drive = async (from, to, realMs) => {
    const n = 14;
    for (let i = 1; i <= n; i++) {
      const f = i / n;
      step([from.lat + (to.lat - from.lat) * f, from.lng + (to.lng - from.lng) * f], 14, 6 * 60000);
      await sleep(realMs / n);
    }
  };
  // Truck: godown, toll, pump, dhaba, money, Indore. Other vehicles walk their own stops the same way.
  const [godown] = POIS;
  const end = POIS[POIS.length - 1];
  const suggestAt = (p) => ({ title: p.title, suggest: SG()[p.sg] });

  // 1. Loading at the godown, stopped for 4 minutes, then the truck moves off: the app asks.
  setSuggestions(SG()[godown.sg], godown.title);
  step(at(godown), 0, 0); await sleep(600);
  step(at(godown), 0, 4 * 60000); await sleep(600);
  pendingStop = suggestAt(godown);
  step(at(godown, 0.004, 0.004), 12, 30000);
  await untilIdle();

  let prev = godown;
  for (const p of POIS.slice(1, -1)) {
    pendingStop = suggestAt(p);
    if (p.type === 'toll') {
      // 2. Toll plaza. Ghoti: FASTag ₹490 for a truck, cash is double (₹980) since 15 Nov 2025.
      await drive(prev, { lat: p.lat - 0.001, lng: p.lng - 0.001 }, 3000);
    } else if (p.type === 'pump') {
      // 3. Fuel pump: stops for more than a minute.
      await drive(prev, p, 3000);
      step(at(p), 0, 20000); await sleep(500);
      step(at(p), 0, 70000);
    } else {
      // 4. Dhaba: a 25-minute tea break, then moving again.
      await drive(prev, p, 3000);
      step(at(p), 0, 60000); await sleep(500);
      step(at(p), 0, 25 * 60000); await sleep(500);
      step(at(p, 0.004, 0.004), 12, 30000);
    }
    await untilIdle();
    prev = p;
  }

  // 5. Advance running low: the driver asks the owner for money by voice, the owner approves by voice.
  pendingStop = null;
  const before = (st.requests || []).length;
  setSuggestions(SG().money, 'Ask the owner for money');
  setStatus('idle', askMoneyNote());
  if (await waitFor(() => (st.requests || []).length > before, 40000)) {
    await waitFor(() => (st.requests || []).slice(before).every((r) => r.status !== 'pending'), 60000);
  }
  await untilIdle();

  // 6. Reached Indore.
  await drive(prev, end, 3000);
  setSuggestions(SG().end, end.title);
  setStatus('idle', reachedNote());
}

async function waitFor(fn, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (fn()) return true; await sleep(400); }
  return false;
}

// The demo attaches its banner text to the next event the watcher raises.
let pendingStop = null;
watcher.onEvent = (e) => {
  if (pendingStop && !e.retry) { e.title = pendingStop.title; e.suggest = pendingStop.suggest; pendingStop = null; }
  queueEvent(e);
};

// Tap the mic and speak: works at any time, with no trip started ("free" mode for anyone trying it).
async function talk() {
  if (busy) return;
  if (tripMode === 'none') {
    if (!(await prepare())) return;
    tripMode = 'free';
    watcher.reset();
    wake.start();
    setSuggestions(SG().free, FREE_TITLE[lang]);
  }
  queueEvent({ type: 'wake' });
}

let geoId = null;
async function runGps() {
  if (!('geolocation' in navigator)) { alertBox('GPS is not available on this device.'); return; }
  if (!(await prepare())) return;
  tripMode = 'gps';
  document.body.classList.add('trip-on');
  watcher.reset();
  setStatus('idle');
  setSuggestions(SG().gps, 'Real trip (GPS)');
  geoId = navigator.geolocation.watchPosition(
    (pos) => feed(pos.coords.latitude, pos.coords.longitude, pos.coords.speed, pos.timestamp),
    () => setStatus('idle', NT().noGps),
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
  wake.start();
}

// ---------- help when the microphone or browser cannot do voice ----------
function showMicHelp(kind) {
  const box = $('#mic-help');
  box.querySelector('.why').textContent = kind === 'unsupported'
    ? 'This browser cannot do voice. Open SafarBol in Google Chrome (Android or desktop) or Microsoft Edge.'
    : 'SafarBol needs the microphone. Allow it, then reload the page.';
  box.hidden = false;
  if (wake && kind === 'blocked') wake.start = () => {};
}
function alertBox(text) { $('#said').textContent = text; }

// ---------- language switch ----------
function applyLang() {
  STATUS = STATUS_ALL[lang];
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-lang]').forEach((b) => b.classList.toggle('on', b.dataset.lang === lang));
  document.querySelectorAll('[data-kn], [data-en]').forEach((el) => {
    el.dataset.hi ??= el.textContent;
    el.textContent = el.dataset[lang] ?? el.dataset.hi;
  });
  setStatus(statusKey);
}
function setLang(l) {
  if (l === lang) return;
  lang = l;
  try { localStorage.setItem('safarbol:lang', lang); } catch { /* private mode */ }
  applyLang();
  if (wake) {
    const was = wake.active;
    wake.stop();
    wake = new WakeListener(onWakePhrase, LANGS[lang].rec);
    if (!micOk) wake.start = () => {};
    if (was && !busy) wake.start();
  }
  if (tripMode === 'gps') setSuggestions(SG().gps, 'Real trip (GPS)');
  if (tripMode === 'free') setSuggestions(SG().free, FREE_TITLE[lang]);
}

// ---------- boot ----------
async function boot() {
  lex = await loadLexicon();
  store = await createStore(lex);
  store.subscribe(() => refresh());
  await refresh();
  setStatus('off');
  drawRoute();
  applyLang();
  document.querySelectorAll('[data-lang]').forEach((b) => (b.onclick = () => setLang(b.dataset.lang)));
  document.body.classList.toggle('local-mode', store.mode === 'local');
  $('#talk').onclick = () => talk();
  $('#start-demo').onclick = () => { $('#start-demo').disabled = true; $('#start-gps').disabled = true; runDemo(); };
  $('#start-gps').onclick = () => { $('#start-demo').disabled = true; $('#start-gps').disabled = true; runGps(); };
  $('#offline').onchange = (e) => { store.setForceOffline(e.target.checked); render(); };
  $('#reset').onclick = async () => { await store.reset(); location.reload(); };
  $('#suggest-tap').onclick = () => {
    const text = suggestions[0];
    if (!text) return;
    if (tapReply) tapReply(text);
    else if (!busy && tripMode !== 'none') onWakePhrase([text.toLowerCase().startsWith('safarbol') ? text : `SafarBol ${text}`]);
  };
  document.querySelectorAll('#quick [data-reply]').forEach((b) => (b.onclick = () => {
    const text = b.dataset.reply;
    if (tapReply) tapReply(text);
    else if (!busy && tripMode !== 'none') onWakePhrase([text]);
  }));
  $('#mic-reload').onclick = () => location.reload();
  $('#mic-skip').onclick = () => { $('#mic-help').hidden = true; micOk = false; };
  ui.onmessage = (e) => {
    if (e.data === 'owner-mic-on') wake?.stop();
    if (e.data === 'owner-mic-off' && !busy && tripMode !== 'none') wake?.start();
  };
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  if (!canListen) showMicHelp('unsupported');
}
boot();

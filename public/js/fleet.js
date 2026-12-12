// The owner's fleet: the live demo truck plus sample trucks on other corridors, so the owner screen
// shows what running a real transport business looks like. Sample trucks are fixed data (read-only);
// their flags come from the same rules as the live truck.

import { computeFlags, summarize, settlement } from './core.js';

// Cities on the map (latitude, longitude).
export const CITIES = {
  Bhiwandi: [19.30, 73.06], Indore: [22.72, 75.86], Nashik: [19.99, 73.79], Dhule: [20.90, 74.77],
  Bengaluru: [12.97, 77.59], Hubballi: [15.36, 75.12], Pune: [18.52, 73.86], Hyderabad: [17.39, 78.49],
  Ahmedabad: [23.02, 72.57], Mumbai: [19.08, 72.88], Jaipur: [26.91, 75.79], Delhi: [28.61, 77.21], Nagpur: [21.15, 79.09],
};

const today = (hm) => { const [h, m] = hm.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d.toISOString(); };
let nextId = 9000;
const e = (time, place, category, amount, transcript, extra = {}) =>
  ({ id: ++nextId, created_at: today(time), place, category, amount, transcript, status: 'ok', tts: true, ...extra });

// Each sample truck: its trip, what the driver said, and where it is on the route (0 = start, 1 = end).
export const SAMPLES = [
  {
    id: 'ka01', lang: 'kn-IN', progress: 0.62, where: 'Near Chitradurga',
    trip: { truck: 'KA-01-AK-7781', driver: 'Manjunath', origin: 'Bengaluru', destination: 'Hubballi', advance: 12000, topup: 0,
      fastag: 1, status: 'running', route_km: 410, kmpl: 4.5, diesel_price: 96 },
    entries: [
      e('05:40', 'Bengaluru, Peenya godown', 'hamali', 600, 'ಹಮಾಲಿಗೆ ಆರು ನೂರು'),
      e('05:41', 'Bengaluru, Peenya godown', 'kanta', 120, 'ಕಾಂಟಾಕ್ಕೆ ನೂರ ಇಪ್ಪತ್ತು'),
      e('08:15', 'Tumakuru pump', 'diesel', 7500, 'ಡೀಸೆಲ್ ಏಳು ಸಾವಿರದ ಐನೂರು'),
      e('10:05', 'Sira dhaba', 'khana', 180, 'ಊಟ ನೂರ ಎಂಬತ್ತು'),
    ],
    stops: [], requests: [],
  },
  {
    id: 'mh12', lang: 'hi-IN', progress: 0.36, where: 'Stopped at Solapur',
    trip: { truck: 'MH-12-QT-4410', driver: 'Sandeep', origin: 'Pune', destination: 'Hyderabad', advance: 14000, topup: 0,
      fastag: 1, status: 'running', route_km: 560, kmpl: 4, diesel_price: 98 },
    entries: [
      e('04:50', 'Pune, Chakan MIDC', 'hamali', 900, 'Hamali nau sau', { stop_id: 'mh12-s1' }),
      e('04:52', 'Pune, Chakan MIDC', 'hamali', 500, 'Aur hamali paanch sau, extra maal tha', { stop_id: 'mh12-s1' }),
      e('07:30', 'Indapur pump', 'diesel', 9000, 'Diesel nau hazaar'),
      e('09:10', 'Tembhurni', 'khana', 60, 'Chai saath'),
      e('11:20', 'Solapur', 'puncture', 350, 'Puncture teen sau pachaas'),
    ],
    stops: [],
    requests: [{ id: 'mh12-r1', amount: 2000, status: 'pending', created_at: today('11:24'), place: 'Solapur',
      transcript: 'SafarBol, owner se do hazaar maango, tyre badalna padega' }],
  },
  {
    id: 'gj06', lang: 'en-IN', progress: 1, where: 'Reached Mumbai, Bhiwandi bypass',
    trip: { truck: 'GJ-06-BV-2290', driver: 'Harpreet', origin: 'Ahmedabad', destination: 'Mumbai', advance: 13000, topup: 0,
      fastag: 1, status: 'settling', route_km: 530, kmpl: 4.2, diesel_price: 95, driver_confirmed_at: today('09:48') },
    entries: [
      e('22:10', 'Ahmedabad, Aslali', 'hamali', 700, 'Loading 700'),
      e('01:35', 'Vadodara pump', 'diesel', 6000, 'Diesel six thousand'),
      e('04:20', 'Bharuch dhaba', 'khana', 150, 'Food 150'),
      e('06:55', 'Vapi pump', 'diesel', 5500, 'Diesel 5500'),
      e('08:40', 'Bhiwandi bypass', 'parking', 100, 'Parking hundred'),
      e('09:30', 'Bhiwandi godown', 'hamali', 800, 'Unloading 800'),
    ],
    stops: [], requests: [],
  },
  {
    id: 'rj14', lang: 'hi-IN', progress: 0.55, where: 'Near Behror',
    trip: { truck: 'RJ-14-GC-3307', driver: 'Imran', origin: 'Jaipur', destination: 'Delhi', advance: 9000, topup: 0,
      fastag: 1, status: 'running', route_km: 280, kmpl: 4, diesel_price: 95 },
    entries: [
      e('06:10', 'Jaipur, Sitapura', 'hamali', 500, 'Hamali paanch sau'),
      e('07:45', 'Shahpura pump', 'diesel', 9500, 'Diesel saadhe nau hazaar'),
      e('09:30', 'Kotputli dhaba', 'khana', 120, 'Khana ek sau bees'),
    ],
    stops: [{ id: 'rj14-s2', place: 'Behror', answered: 'not_answered', asked_at: today('10:55') }],
    requests: [],
  },
  {
    id: 'mh04cd', lang: 'hi-IN', progress: 0.02, where: 'Loading at Bhiwandi godown',
    trip: { truck: 'MH-04-CD-8812', driver: 'Vijay', origin: 'Bhiwandi', destination: 'Nagpur', advance: 18000, topup: 0,
      fastag: 1, status: 'running', route_km: 830, kmpl: 4, diesel_price: 98 },
    entries: [e('11:05', 'Bhiwandi godown', 'hamali', 700, 'Hamali saat sau')],
    stops: [], requests: [],
  },
];

const OWNER = 'Gupta Roadways';

/** The full owner-screen state for a sample truck, flags from the same rules as the live truck. */
export function sampleState(id, lex) {
  const s = SAMPLES.find((x) => x.id === id);
  const trip = { id: s.id, owner: OWNER, ...s.trip };
  return { mode: 'sample', sample: true, trip, stops: s.stops, entries: s.entries, requests: s.requests,
    flags: computeFlags(trip, s.stops, s.entries, lex), lang: s.lang };
}

/** One row per truck for the fleet panel. `live` is the live truck's state from the store. */
export function fleetRows(live, lex, liveProgress = 0) {
  const rows = [{ id: 'live', live: true, lang: 'hi-IN', progress: liveProgress, where: live.entries.length ? (live.entries[live.entries.length - 1].place || 'On the road') : 'Waiting at Bhiwandi', st: live }];
  for (const s of SAMPLES) rows.push({ id: s.id, live: false, lang: s.lang, progress: s.progress, where: s.where, st: sampleState(s.id, lex) });
  return rows.map((r) => {
    const sum = summarize(r.st.trip, r.st.entries);
    const flags = r.st.flags || [];
    const pending = (r.st.requests || []).filter((q) => q.status === 'pending');
    const settling = r.st.trip.status === 'settling';
    return { ...r, trip: r.st.trip, sum, flags, atStake: flags.reduce((t, f) => t + (f.extra || 0), 0),
      pending, settling, toReturn: settlement(r.st.trip, r.st.entries).toReturn };
  });
}

// ---------- the map: equirectangular, scaled for India's latitude ----------
const BOX = { lat0: 12.2, lat1: 29.4, lon0: 71.6, lon1: 80.2 };
const K = Math.cos((21 * Math.PI) / 180);
export const MAP_W = 300;
export const MAP_H = Math.round((MAP_W * (BOX.lat1 - BOX.lat0)) / ((BOX.lon1 - BOX.lon0) * K));
export const project = ([lat, lon]) => [((lon - BOX.lon0) / (BOX.lon1 - BOX.lon0)) * MAP_W, ((BOX.lat1 - lat) / (BOX.lat1 - BOX.lat0)) * MAP_H];

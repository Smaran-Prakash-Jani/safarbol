// The owner's fleet: the live vehicle plus sample trucks, a tempo, cabs and an auto, so the owner screen
// shows what running a real transport business looks like. Sample vehicles are fixed data (read-only);
// their flags come from the same rules as the live vehicle, plus a few written for cabs and autos.

import { computeFlags, summarize, settlement } from './core.js';

// Cities on the map (latitude, longitude).
export const CITIES = {
  Bhiwandi: [19.30, 73.06], Indore: [22.72, 75.86], Nashik: [19.99, 73.79], Dhule: [20.90, 74.77],
  Bengaluru: [12.97, 77.59], Hubballi: [15.36, 75.12], Pune: [18.52, 73.86], Hyderabad: [17.39, 78.49],
  Ahmedabad: [23.02, 72.57], Mumbai: [19.08, 72.88], Jaipur: [26.91, 75.79], Delhi: [28.61, 77.21], Nagpur: [21.15, 79.09],
  // city points for tempos, cabs and autos (no label on the map: they sit on top of their city)
  Vashi: [19.08, 73.01], Kalyan: [19.24, 73.13], 'BLR Airport': [13.20, 77.71], Jayanagar: [12.93, 77.58], Malleshwaram: [13.00, 77.57],
  Swargate: [18.50, 73.86], Hinjewadi: [18.59, 73.74],
};
export const MINOR = new Set(['Vashi', 'Kalyan', 'BLR Airport', 'Jayanagar', 'Malleshwaram', 'Swargate', 'Hinjewadi']);

// Where the live vehicle runs in each vehicle's demo trip (the truck's is the store's own trip)
export const LIVE_ROUTE = {
  truck: null,
  tempo: { origin: 'Vashi', destination: 'Kalyan', start: 'Loading at Vashi APMC' },
  cab: { origin: 'Bengaluru', destination: 'BLR Airport', start: 'Waiting at Indiranagar' },
  auto: { origin: 'Jayanagar', destination: 'Malleshwaram', start: 'At the Jayanagar auto stand' },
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
    id: 'mh04gh', vehicle: 'tempo', lang: 'hi-IN', progress: 0.5, where: 'Delivering at Mumbai, Dadar market',
    trip: { truck: 'MH-04-GH-2093', driver: 'Santosh', origin: 'Bhiwandi', destination: 'Mumbai', advance: 4000, topup: 0,
      fastag: 1, status: 'running', route_km: 120, kmpl: 8, diesel_price: 94 },
    entries: [
      e('07:10', 'Bhiwandi godown', 'hamali', 400, 'Hamali chaar sau'),
      e('07:55', 'Thane pump', 'diesel', 1500, 'Diesel pandrah sau'),
      e('09:20', 'Dadar market', 'parking', 60, 'Parking saath'),
      e('09:40', 'Dadar market', 'hamali', 300, 'Utarne ki hamali teen sau'),
    ],
    stops: [], requests: [],
  },
  {
    id: 'ka03', vehicle: 'cab', lang: 'kn-IN', progress: 0.7, where: 'Near Hebbal flyover',
    trip: { truck: 'KA-03-AC-5518', driver: 'Mohan', origin: 'Bengaluru', destination: 'BLR Airport', advance: 3000, topup: 0,
      fastag: 1, status: 'running' },
    entries: [
      e('05:20', 'Indiranagar', 'wash', 200, 'ಕಾರ್ ವಾಶ್ ಇನ್ನೂರು'),
      e('05:50', 'Hebbal CNG pump', 'cng', 450, 'ಸಿಎನ್‌ಜಿ ನಾನೂರ ಐವತ್ತು'),
      e('06:30', 'Airport parking', 'parking', 150, 'ಪಾರ್ಕಿಂಗ್ ನೂರ ಐವತ್ತು'),
    ],
    stops: [], requests: [],
  },
  {
    id: 'mh02', vehicle: 'cab', lang: 'hi-IN', progress: 0.45, where: 'Lonavala food court',
    trip: { truck: 'MH-02-FT-7734', driver: 'Salim', origin: 'Mumbai', destination: 'Pune', advance: 5000, topup: 0,
      fastag: 1, status: 'running' },
    entries: [
      e('06:05', 'Andheri CNG pump', 'cng', 900, 'CNG nau sau'),
      e('06:40', 'Vashi signal', 'challan', 500, 'Challan paanch sau, signal pe pakda'),
      e('08:10', 'Khalapur CNG pump', 'cng', 450, 'Gas bharwaya chaar sau pachaas'),
      e('08:45', 'Lonavala food court', 'khana', 120, 'Nashta ek sau bees'),
    ],
    flags: [
      { type: 'cng_high', text: 'CNG above usual: ₹1,350 by Lonavala, a Mumbai–Pune run takes about ₹900', extra: 450 },
      { type: 'challan', text: 'Challan ₹500 at Vashi signal: the driver\'s fine or the company\'s?', extra: 500 },
    ],
    stops: [], requests: [],
  },
  {
    id: 'mh12rt', vehicle: 'auto', lang: 'hi-IN', progress: 0.6, where: 'Shivajinagar, on a ride',
    trip: { truck: 'MH-12-RT-4417', driver: 'Ganesh', origin: 'Swargate', destination: 'Hinjewadi', advance: 1000, topup: 0,
      fastag: 0, status: 'running' },
    entries: [
      e('06:30', 'Swargate auto stand', 'parking', 20, 'Stand ki parking bees'),
      e('07:00', 'Swargate CNG pump', 'cng', 280, 'Gas bharwaya do sau assi'),
      e('10:15', 'Deccan', 'puncture', 120, 'Puncture ek sau bees'),
      e('11:40', 'Shivajinagar CNG pump', 'cng', 280, 'CNG do sau assi'),
    ],
    flags: [{ type: 'cng_high', text: 'CNG above usual: ₹560 by noon, this auto takes about ₹350 a day', extra: 210 }],
    stops: [], requests: [],
  },
];

const OWNER = 'Gupta Roadways';

/** The full owner-screen state for a sample vehicle, flags from the same rules as the live vehicle. */
export function sampleState(id, lex, owner = OWNER) {
  const s = SAMPLES.find((x) => x.id === id);
  const trip = { id: s.id, owner, ...s.trip };
  return { mode: 'sample', sample: true, trip, stops: s.stops, entries: s.entries, requests: s.requests,
    flags: [...computeFlags(trip, s.stops, s.entries, lex), ...(s.flags || [])], lang: s.lang, vehicle: s.vehicle || 'truck' };
}

/** One row per vehicle for the fleet panel. `live` is the live vehicle's state from the store. */
export function fleetRows(live, lex, liveProgress = 0, liveVehicle = 'truck', owner = OWNER) {
  const start = LIVE_ROUTE[liveVehicle]?.start || 'Waiting at Bhiwandi';
  const rows = [{ id: 'live', live: true, vehicle: liveVehicle, lang: 'hi-IN', progress: liveProgress, where: live.entries.length ? (live.entries[live.entries.length - 1].place || 'On the road') : start, st: live }];
  for (const s of SAMPLES) rows.push({ id: s.id, live: false, vehicle: s.vehicle || 'truck', lang: s.lang, progress: s.progress, where: s.where, st: sampleState(s.id, lex, owner) });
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

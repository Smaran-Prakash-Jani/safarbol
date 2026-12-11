// Data layer with one interface and two backends:
//  - ServerStore: the Node server (docker compose up). SQLite, audio files, live updates over SSE.
//  - LocalStore: no server (static hosting). Browser storage, live updates between tabs over BroadcastChannel.
// Both keep an offline queue in IndexedDB, so an entry made with no network is never lost.

import { computeFlags, summarize } from './core.js';

// ---------- tiny IndexedDB helper ----------
let dbp = null;
function idb() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open('safarbol', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('clips');
        r.result.createObjectStore('queue', { keyPath: 'client_id' });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  }
  return dbp;
}
async function idbDo(store, mode, fn) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req && req.result);
    tx.onerror = () => reject(tx.error);
  });
}
const idbPut = (store, value, key) => idbDo(store, 'readwrite', (s) => (key === undefined ? s.put(value) : s.put(value, key)));
const idbGet = (store, key) => idbDo(store, 'readonly', (s) => s.get(key));
const idbAll = (store) => idbDo(store, 'readonly', (s) => s.getAll());
const idbDel = (store, key) => idbDo(store, 'readwrite', (s) => s.delete(key));

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));
const nowIso = () => new Date().toISOString();

class BaseStore {
  constructor(lex) {
    this.lex = lex;
    this.subs = new Set();
    this.forceOffline = false;
    this.pending = [];
  }
  subscribe(cb) { this.subs.add(cb); return () => this.subs.delete(cb); }
  emit() { for (const cb of this.subs) cb(); }
  isOffline() { return this.forceOffline || !navigator.onLine; }
  setForceOffline(v) { this.forceOffline = v; if (!v) this.flush(); this.emit(); }
  async loadPending() { try { this.pending = await idbAll('queue'); } catch { this.pending = []; } }
  withPending(st) {
    const extra = this.pending.flatMap((q) => q.entries.map((e, i) => ({ ...e, id: `q-${q.client_id}-${i}`, status: 'pending', created_at: e.created_at })));
    return { ...st, entries: [...st.entries, ...extra], pendingCount: this.pending.length };
  }
  // Queue an utterance's entries + audio while offline. Returns display copies.
  async enqueue(entries, audio) {
    const item = { client_id: uid(), entries: entries.map((e) => ({ ...e, client_id: uid(), created_at: e.created_at || nowIso() })), audio: audio || null, at: nowIso() };
    await idbPut('queue', item);
    await this.loadPending();
    this.emit();
    return item.entries.map((e, i) => ({ ...e, id: `q-${item.client_id}-${i}`, status: 'pending' }));
  }
  async flush() {
    if (this.flushing || this.isOffline()) return;
    this.flushing = true;
    try {
      for (const q of await idbAll('queue')) {
        await this.commit(q.entries, q.audio);
        await idbDel('queue', q.client_id);
      }
    } catch { /* still offline; try again later */ }
    this.flushing = false;
    await this.loadPending();
    this.emit();
  }
  async addEntries(entries, audio) {
    if (this.isOffline()) return { entries: await this.enqueue(entries, audio), queued: true };
    try {
      return { entries: await this.commit(entries.map((e) => ({ ...e, client_id: e.client_id || uid() })), audio), queued: false };
    } catch (err) {
      if (err && err.network) return { entries: await this.enqueue(entries, audio), queued: true };
      throw err;
    }
  }
}

// ---------- server backend ----------
class ServerStore extends BaseStore {
  constructor(lex) {
    super(lex);
    this.mode = 'server';
    this.state = null;
  }
  async req(method, url, body, headers) {
    let r;
    try {
      r = await fetch(url, { method, body, headers, cache: 'no-store' });
    } catch (e) {
      const err = new Error('network'); err.network = true; throw err;
    }
    if (!r.ok) throw new Error(`${method} ${url} failed: ${r.status}`);
    return r.json();
  }
  json(method, url, data) { return this.req(method, url, JSON.stringify(data || {}), { 'Content-Type': 'application/json' }); }
  async load() {
    try {
      this.state = await this.req('GET', 'api/state');
    } catch (e) {
      if (!this.state) throw e;
    }
    await this.loadPending();
    return this.withPending(this.state);
  }
  start() {
    const connect = () => {
      const es = new EventSource('api/events');
      es.addEventListener('change', () => this.emit());
      es.onerror = () => { es.close(); setTimeout(connect, 3000); };
    };
    connect();
    window.addEventListener('online', () => this.flush());
    setInterval(() => this.flush(), 15000);
    this.flush();
  }
  async commit(entries, audio) {
    let audio_path = null;
    if (audio) {
      const up = await this.req('POST', 'api/audio', audio, { 'Content-Type': audio.type || 'audio/webm' });
      audio_path = up.audio_path;
    }
    const r = await this.json('POST', 'api/entries', { entries: entries.map((e) => ({ ...e, audio_path })) });
    return r.entries;
  }
  addStop(stop) { return this.json('POST', 'api/stops', { ...stop, asked_at: stop.asked_at || nowIso() }).catch(() => ({ id: null, ...stop })); }
  updateStop(id, patch) { return id ? this.json('PATCH', `api/stops/${id}`, patch).catch(() => null) : null; }
  updateEntry(id, patch) { return this.json('PATCH', `api/entries/${id}`, patch); }
  deleteEntry(id) { return this.req('DELETE', `api/entries/${id}`); }
  settle() { return this.json('POST', 'api/trip/settle'); }
  approve() { return this.json('POST', 'api/trip/approve'); }
  async addRequest(r, audio) {
    let audio_path = null;
    if (audio) audio_path = (await this.req('POST', 'api/audio', audio, { 'Content-Type': audio.type || 'audio/webm' })).audio_path;
    return this.json('POST', 'api/requests', { ...r, audio_path });
  }
  decideRequest(id, approve) { return this.json('POST', `api/requests/${id}/${approve ? 'approve' : 'decline'}`); }
  async reset() { await this.json('POST', 'api/reset'); }
  async audioUrl(entry) {
    if (!entry.audio_path) return null;
    return `audio/${encodeURIComponent(entry.audio_path)}`;
  }
}

// ---------- browser-only backend (static hosting) ----------
const KEY = 'safarbol:v1';
const seedTrip = () => ({ id: 1, owner: 'Gupta Roadways', truck: 'MH-04-AB-1234', driver: 'Ramesh', origin: 'Bhiwandi', destination: 'Indore',
  advance: 15000, fastag: 1, status: 'running', driver_confirmed_at: null, owner_approved_at: null, created_at: nowIso(),
  route_km: 560, kmpl: 4, diesel_price: 98, driver_upi: 'ramesh@example', topup: 0 });
function seedState() {
  return { trip: seedTrip(), stops: [], entries: [], requests: [], nextId: 1 };
}

class LocalStore extends BaseStore {
  constructor(lex) {
    super(lex);
    this.mode = 'local';
    this.chan = 'BroadcastChannel' in window ? new BroadcastChannel('safarbol') : null;
  }
  read() {
    let db;
    try { db = JSON.parse(localStorage.getItem(KEY)) || seedState(); } catch { db = seedState(); }
    // a browser that ran the older demo keeps its trip, with the newer settings filled in
    db.trip = { ...seedTrip(), ...db.trip };
    for (const k of ['route_km', 'kmpl', 'diesel_price', 'driver_upi']) if (db.trip[k] == null) db.trip[k] = seedTrip()[k];
    db.requests ||= [];
    return db;
  }
  write(db) {
    try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* storage full or blocked */ }
    this.chan?.postMessage('change');
    this.emit();
  }
  async load() {
    const db = this.read();
    const entries = db.entries.filter((e) => e.status !== 'deleted');
    await this.loadPending();
    return this.withPending({ mode: 'local', trip: db.trip, stops: db.stops, entries, requests: db.requests,
      flags: computeFlags(db.trip, db.stops, entries, this.lex), summary: summarize(db.trip, entries) });
  }
  start() {
    this.chan && (this.chan.onmessage = () => this.emit());
    window.addEventListener('storage', (e) => { if (e.key === KEY) this.emit(); });
    window.addEventListener('online', () => this.flush());
    setInterval(() => this.flush(), 15000);
  }
  async commit(entries, audio) {
    const db = this.read();
    let audio_path = null;
    if (audio) {
      audio_path = `local-${uid()}`;
      try { await idbPut('clips', audio, audio_path); } catch { audio_path = null; }
    }
    const created = [];
    for (const e of entries) {
      if (e.client_id && db.entries.some((x) => x.client_id === e.client_id)) continue;
      const row = { payment: null, note: null, place: null, lat: null, lng: null, transcript: null, stop_id: null, ...e,
        id: db.nextId++, trip_id: db.trip.id, audio_path, status: e.status || 'saved', created_at: e.created_at || nowIso(), updated_at: nowIso() };
      if (!this.lex.categories[row.category]) row.category = 'other';
      db.entries.push(row);
      created.push(row);
    }
    this.write(db);
    return created;
  }
  async addStop(stop) {
    const db = this.read();
    const row = { id: db.nextId++, trip_id: db.trip.id, answered: 'pending', asks: 1, asked_at: nowIso(), ...stop };
    db.stops.push(row);
    this.write(db);
    return row;
  }
  async updateStop(id, patch) {
    const db = this.read();
    const s = db.stops.find((x) => x.id === id);
    if (s) Object.assign(s, patch);
    this.write(db);
    return s;
  }
  async updateEntry(id, patch) {
    const db = this.read();
    const e = db.entries.find((x) => x.id === id);
    if (e) Object.assign(e, patch, { updated_at: nowIso() });
    this.write(db);
    return e;
  }
  async deleteEntry(id) { return this.updateEntry(id, { status: 'deleted' }); }
  async settle() { const db = this.read(); Object.assign(db.trip, { status: 'settling', driver_confirmed_at: nowIso() }); this.write(db); }
  async approve() { const db = this.read(); Object.assign(db.trip, { status: 'settled', owner_approved_at: nowIso() }); this.write(db); }
  async addRequest(r, audio) {
    const db = this.read();
    let audio_path = null;
    if (audio) {
      audio_path = `local-${uid()}`;
      try { await idbPut('clips', audio, audio_path); } catch { audio_path = null; }
    }
    const amount = Math.round(Number(r.amount));
    const row = { id: db.nextId++, trip_id: db.trip.id, amount, transcript: r.transcript || null, place: r.place || null,
      audio_path, status: 'pending', created_at: nowIso(), decided_at: null };
    db.requests.push(row);
    this.write(db);
    return row;
  }
  async decideRequest(id, approve) {
    const db = this.read();
    const r = db.requests.find((x) => x.id === id);
    if (r && r.status === 'pending') {
      Object.assign(r, { status: approve ? 'approved' : 'declined', decided_at: nowIso() });
      if (approve) db.trip.topup = (db.trip.topup || 0) + r.amount;
      this.write(db);
    }
    return r;
  }
  async reset() {
    try { localStorage.removeItem(KEY); } catch { /* ignore */ }
    try { const db = await idb(); db.transaction('clips', 'readwrite').objectStore('clips').clear(); } catch { /* ignore */ }
    this.write(seedState());
  }
  async audioUrl(entry) {
    if (!entry.audio_path) return null;
    try {
      const blob = await idbGet('clips', entry.audio_path);
      return blob ? URL.createObjectURL(blob) : null;
    } catch { return null; }
  }
}

export async function createStore(lex) {
  let store;
  try {
    const r = await fetch('api/health', { cache: 'no-store' });
    const j = r.ok ? await r.json() : null;
    store = j && j.ok ? new ServerStore(lex) : new LocalStore(lex);
    if (j && j.ai) store.ai = true;
  } catch {
    store = new LocalStore(lex);
  }
  store.start();
  return store;
}

export async function loadLexicon() {
  const r = await fetch('lexicon.json', { cache: 'no-cache' });
  return r.json();
}

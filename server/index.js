// SafarBol server: zero dependencies. Node's built-in http + sqlite.
// Serves the driver and owner screens, stores trips/stops/entries, keeps voice clips,
// and pushes every change to open screens over Server-Sent Events.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { computeFlags, summarize } from '../public/js/core.js';
import { aiParse } from './ai.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const AUDIO = path.join(DATA, 'audio');
const PORT = Number(process.env.PORT || 3000);
const lex = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'lexicon.json'), 'utf8'));

fs.mkdirSync(AUDIO, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'safarbol.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS trips (
    id INTEGER PRIMARY KEY, owner TEXT, truck TEXT, driver TEXT, origin TEXT, destination TEXT,
    advance INTEGER NOT NULL, fastag INTEGER DEFAULT 1, status TEXT DEFAULT 'running',
    driver_confirmed_at TEXT, owner_approved_at TEXT, created_at TEXT);
  CREATE TABLE IF NOT EXISTS stops (
    id INTEGER PRIMARY KEY, trip_id INTEGER, type TEXT, place TEXT, lat REAL, lng REAL,
    asked_at TEXT, answered TEXT DEFAULT 'pending', asks INTEGER DEFAULT 1);
  CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY, client_id TEXT UNIQUE, trip_id INTEGER, stop_id INTEGER, category TEXT,
    amount INTEGER, payment TEXT, note TEXT, place TEXT, lat REAL, lng REAL, audio_path TEXT,
    transcript TEXT, status TEXT DEFAULT 'saved', created_at TEXT, updated_at TEXT);
`);

const now = () => new Date().toISOString();

function seed() {
  db.exec('DELETE FROM entries; DELETE FROM stops; DELETE FROM trips;');
  db.prepare(`INSERT INTO trips (id, owner, truck, driver, origin, destination, advance, fastag, status, created_at)
    VALUES (1, 'Gupta Roadways', 'MH-04-AB-1234', 'Ramesh', 'Bhiwandi', 'Indore', 15000, 1, 'running', ?)`).run(now());
  for (const f of fs.readdirSync(AUDIO)) fs.rmSync(path.join(AUDIO, f), { force: true });
}
if (!db.prepare('SELECT COUNT(*) AS n FROM trips').get().n) seed();

const trip = () => db.prepare('SELECT * FROM trips ORDER BY id DESC LIMIT 1').get();

function state() {
  const t = trip();
  const stops = db.prepare('SELECT * FROM stops WHERE trip_id = ? ORDER BY id').all(t.id);
  const entries = db.prepare("SELECT * FROM entries WHERE trip_id = ? AND status != 'deleted' ORDER BY id").all(t.id);
  return { mode: 'server', trip: t, stops, entries, flags: computeFlags(t, stops, entries, lex), summary: summarize(t, entries) };
}

// ---------- live updates ----------
const listeners = new Set();
let version = 0;
function changed() {
  version++;
  for (const res of listeners) res.write(`event: change\ndata: ${version}\n\n`);
}
setInterval(() => { for (const res of listeners) res.write(': ping\n\n'); }, 20000).unref();

// ---------- helpers ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webm': 'audio/webm', '.ogg': 'audio/ogg', '.mp4': 'audio/mp4', '.wav': 'audio/wav', '.webmanifest': 'application/manifest+json' };

function send(res, code, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(code, { 'Content-Type': isObj ? MIME['.json'] : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(isObj ? JSON.stringify(body) : body);
}

function readBody(req, limit = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}
const readJson = async (req) => { const b = await readBody(req, 1024 * 1024); return b.length ? JSON.parse(b.toString('utf8')) : {}; };

const ENTRY_FIELDS = ['stop_id', 'category', 'amount', 'payment', 'note', 'place', 'lat', 'lng', 'audio_path', 'transcript', 'status'];
const clean = (v) => (v === undefined ? null : v);

function insertEntry(t, e) {
  if (e.client_id) {
    const existing = db.prepare('SELECT * FROM entries WHERE client_id = ?').get(e.client_id);
    if (existing) return existing; // offline queue retried: keep one copy
  }
  if (!lex.categories[e.category]) e.category = 'other';
  const amount = e.amount == null ? null : Math.round(Number(e.amount));
  const r = db.prepare(`INSERT INTO entries (client_id, trip_id, stop_id, category, amount, payment, note, place, lat, lng, audio_path, transcript, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    clean(e.client_id), t.id, clean(e.stop_id), e.category, amount, clean(e.payment), clean(e.note), clean(e.place),
    clean(e.lat), clean(e.lng), clean(e.audio_path), clean(e.transcript), e.status || 'saved', e.created_at || now(), now());
  return db.prepare('SELECT * FROM entries WHERE id = ?').get(r.lastInsertRowid);
}

// ---------- routes ----------
async function api(req, res, url) {
  const p = url.pathname;
  const m = (method, re) => req.method === method && p.match(re);
  let g;

  if (m('GET', /^\/api\/health$/)) return send(res, 200, { ok: true, ai: Boolean(process.env.GEMINI_API_KEY) });
  if (m('GET', /^\/api\/state$/)) return send(res, 200, state());

  if (m('GET', /^\/api\/events$/)) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write(`event: change\ndata: ${version}\n\n`);
    listeners.add(res);
    req.on('close', () => listeners.delete(res));
    return;
  }

  if (m('POST', /^\/api\/stops$/)) {
    const b = await readJson(req);
    const t = trip();
    const r = db.prepare('INSERT INTO stops (trip_id, type, place, lat, lng, asked_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(t.id, b.type || 'stop', clean(b.place), clean(b.lat), clean(b.lng), b.asked_at || now());
    changed();
    return send(res, 201, db.prepare('SELECT * FROM stops WHERE id = ?').get(r.lastInsertRowid));
  }
  if ((g = m('PATCH', /^\/api\/stops\/(\d+)$/))) {
    const b = await readJson(req);
    if (b.answered) db.prepare('UPDATE stops SET answered = ? WHERE id = ?').run(String(b.answered), Number(g[1]));
    if (b.asks) db.prepare('UPDATE stops SET asks = ? WHERE id = ?').run(Number(b.asks), Number(g[1]));
    changed();
    return send(res, 200, db.prepare('SELECT * FROM stops WHERE id = ?').get(Number(g[1])) || {});
  }

  if (m('POST', /^\/api\/entries$/)) {
    const b = await readJson(req);
    const t = trip();
    const list = Array.isArray(b.entries) ? b.entries : [b];
    const created = list.map((e) => insertEntry(t, e));
    changed();
    return send(res, 201, { entries: created });
  }
  if ((g = m('PATCH', /^\/api\/entries\/(\d+)$/))) {
    const b = await readJson(req);
    const id = Number(g[1]);
    for (const f of ENTRY_FIELDS) if (f in b) db.prepare(`UPDATE entries SET ${f} = ?, updated_at = ? WHERE id = ?`).run(clean(b[f]), now(), id);
    changed();
    return send(res, 200, db.prepare('SELECT * FROM entries WHERE id = ?').get(id) || {});
  }
  if ((g = m('DELETE', /^\/api\/entries\/(\d+)$/))) {
    db.prepare("UPDATE entries SET status = 'deleted', updated_at = ? WHERE id = ?").run(now(), Number(g[1]));
    changed();
    return send(res, 200, { ok: true });
  }

  if (m('POST', /^\/api\/audio$/)) {
    const type = String(req.headers['content-type'] || 'audio/webm');
    const ext = type.includes('ogg') ? '.ogg' : type.includes('mp4') ? '.mp4' : type.includes('wav') ? '.wav' : '.webm';
    const body = await readBody(req);
    if (!body.length) return send(res, 400, { error: 'empty audio' });
    const name = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    fs.writeFileSync(path.join(AUDIO, name), body);
    return send(res, 201, { audio_path: name });
  }

  if (m('POST', /^\/api\/trip\/settle$/)) {
    db.prepare("UPDATE trips SET status = 'settling', driver_confirmed_at = ? WHERE id = ?").run(now(), trip().id);
    changed();
    return send(res, 200, state());
  }
  if (m('POST', /^\/api\/trip\/approve$/)) {
    db.prepare("UPDATE trips SET status = 'settled', owner_approved_at = ? WHERE id = ?").run(now(), trip().id);
    changed();
    return send(res, 200, state());
  }
  if (m('POST', /^\/api\/reset$/)) {
    seed();
    changed();
    return send(res, 200, state());
  }

  if (m('POST', /^\/api\/parse$/)) {
    const b = await readJson(req);
    const r = await aiParse(String(b.text || ''), lex);
    return send(res, r.error ? 503 : 200, r);
  }

  return send(res, 404, { error: 'not found' });
}

function serveFile(res, file, cache = 'no-cache') {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache });
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/audio/')) {
      const name = path.basename(decodeURIComponent(url.pathname.slice(7)));
      return serveFile(res, path.join(AUDIO, name), 'private, max-age=86400');
    }
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = path.normalize(path.join(PUBLIC, rel));
    if (!file.startsWith(PUBLIC)) return send(res, 403, 'Forbidden');
    if (!path.extname(file) && fs.existsSync(file + '.html')) return serveFile(res, file + '.html');
    return serveFile(res, file);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'server error' });
  }
});

server.listen(PORT, () => {
  console.log(`SafarBol is running on http://localhost:${PORT}`);
  console.log(process.env.GEMINI_API_KEY ? 'AI parsing: on (GEMINI_API_KEY set)' : 'AI parsing: key not set, using the rule-based parser');
});

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { server.close(); db.close(); process.exit(0); });

// Finale build: Kannada, money requests, diesel and toll checks, the owner's WhatsApp summary.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import {
  parseUtterance, bestOfAlternatives, computeFlags, summarize, settlement, dieselCheck, tripSummaryText, upiLink,
  knToDev, knForHindiVoice, isKannada, PHRASES_HI, PHRASES_KN, phraseSaved, phraseSettlement, phraseRequestSent, answerQuestion,
} from '../public/js/core.js';

const lex = JSON.parse(fs.readFileSync(new URL('../public/lexicon.json', import.meta.url)));
const items = (t) => parseUtterance(t, lex).items.map((i) => [i.category, i.amount]);
const trip = { advance: 15000, fastag: 1, origin: 'Bhiwandi', destination: 'Indore', truck: 'MH-04-AB-1234', driver: 'Ramesh', route_km: 560, kmpl: 4, diesel_price: 98 };
const at = (m) => new Date(Date.UTC(2026, 11, 13, 5, 0) + m * 60000).toISOString();

test('Kannada script: expenses, case endings, number words', () => {
  assert.deepEqual(items('ಹಮಾಲಿ 800 ಕಾಂಟಾ 150'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(items('ಹಮಾಲಿಗೆ 800 ಕೊಟ್ಟೆ, ಕಾಂಟಾಕ್ಕೆ 150'), [['hamali', 800], ['kanta', 150]]); // hamali-ge, kanta-kke
  assert.deepEqual(items('ಡೀಸೆಲ್ ಎಂಟು ಸಾವಿರ'), [['diesel', 8000]]);
  assert.deepEqual(items('ಡೀಸೆಲ್‌ಗೆ 8000'), [['diesel', 8000]]); // with a zero-width non-joiner
  assert.deepEqual(items('ಪಂಕ್ಚರ್ ಐನೂರು'), [['puncture', 500]]);
  assert.deepEqual(items('ಒಂದೂವರೆ ಸಾವಿರ ರಿಪೇರಿ'), [['repair', 1500]]);
  assert.deepEqual(items('ಪೊಲೀಸ್ 200'), [['checkpost', 200]]);
  assert.deepEqual(items('ಊಟಕ್ಕೆ 150 ಸಾಕು'), [['khana', 150]]);
  assert.deepEqual(items('೮೦೦ ಹಮಾಲಿ'), [['hamali', 800]]); // Kannada digits
  const toll = parseUtterance('ಟೋಲ್ 980 ಕ್ಯಾಶ್', lex).items[0];
  assert.deepEqual([toll.category, toll.amount, toll.payment], ['toll', 980, 'cash']);
});

test('Kannada in Latin letters, and control words', () => {
  assert.deepEqual(items('Haudu, hamali 800, kanta 150'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(items('eradu saavira entunooru diesel'), [['diesel', 2800]]);
  assert.deepEqual(items('Tea moovattu'), [['khana', 30]]);
  assert.deepEqual(parseUtterance('Entu saavira', lex).bare, [8000]);
  assert.ok(parseUtterance('Tea 150. Saaku.', lex).has.done);
  assert.ok(parseUtterance('ಏನೂ ಇಲ್ಲ', lex).has.nothing);
  assert.ok(parseUtterance('ತಪ್ಪು', lex).has.correction);
  assert.ok(parseUtterance('ಹೌದು ಸರಿ', lex).has.yes);
  const end = parseUtterance('ಸಫರ್ ಬೋಲ್ ಟ್ರಿಪ್ ಮುಗಿತು', lex);
  assert.ok(end.wake && end.has.endTrip);
  assert.ok(parseUtterance('SafarBol, trip mugitu', lex).has.endTrip);
});

test('scripts: Kannada maps onto Devanagari, and a Hindi voice can read it', () => {
  assert.equal(knToDev('ಹಮಾಲಿ'), 'हमालि');
  assert.equal(knForHindiVoice('ಡೀಸೆಲ್ ಎಷ್ಟು?'), 'डीसेल् एष्टु?');
  assert.ok(isKannada('ಹಮಾಲಿ 800') && !isKannada('हमाली 800'));
});

test('asking the owner for money, in Hindi and Kannada', () => {
  for (const [t, amount] of [['SafarBol, owner se 3000 maango', 3000], ['owner se teen hazaar maango diesel ke liye', 3000],
    ['SafarBol, mooru saavira duddu beku', 3000], ['ಸಫರ್ ಬೋಲ್ ಎರಡು ಸಾವಿರ ದುಡ್ಡು ಬೇಕು', 2000], ['paise khatam, 2000 bhejo paise', 2000]]) {
    const p = parseUtterance(t, lex);
    assert.ok(p.has.request, t);
    assert.equal(p.nums[0], amount, t);
    assert.deepEqual(p.items, [], `${t}: a request is not an expense`);
  }
  assert.ok(!parseUtterance('diesel 3000', lex).has.request);
});

test('top-ups raise the advance; settlement counts them', () => {
  const entries = [{ id: 1, category: 'diesel', amount: 8000, created_at: at(0) }];
  const t = { ...trip, topup: 3000 };
  assert.equal(summarize(t, entries).advance, 18000);
  assert.equal(summarize(t, entries).balance, 10000);
  assert.deepEqual(settlement(t, entries), { spent: 8000, advance: 18000, topup: 3000, toReturn: 10000 });
});

test('diesel check: route km / km per litre x price', () => {
  const dc = dieselCheck(trip, [{ id: 1, category: 'diesel', amount: 8000, created_at: at(0) }], lex);
  assert.equal(dc.litres, 140);
  assert.equal(dc.expected, 13720);
  assert.equal(dc.over, 0);
  assert.equal(dc.kmCovered, 327);
  const types = (entries) => computeFlags(trip, [], entries, lex).map((f) => f.type);
  assert.ok(!types([{ id: 1, category: 'diesel', amount: 14500, created_at: at(0) }]).includes('diesel_high')); // within 10%
  const high = computeFlags(trip, [], [{ id: 1, category: 'diesel', amount: 9000, created_at: at(0) }, { id: 2, category: 'diesel', amount: 8000, created_at: at(90) }], lex);
  const f = high.find((x) => x.type === 'diesel_high');
  assert.equal(f.entry_id, 2);
  assert.equal(f.extra, 17000 - 13720);
  assert.match(f.text, /560 km at 4 km\/l/);
  assert.equal(dieselCheck({ advance: 1 }, [], lex), null); // no route distance, no check
});

test('cash tolls: double the FASTag fee, and over-charges at a known plaza', () => {
  const flagsFor = (amount, place, fastag = 1) => computeFlags({ ...trip, fastag }, [], [{ id: 1, category: 'toll', amount, payment: 'cash', place, created_at: at(0) }], lex);
  const cash = flagsFor(980, 'Ghoti toll plaza')[0];
  assert.equal(cash.type, 'cash_toll');
  assert.equal(cash.extra, 490);
  assert.match(cash.text, /FASTag fee ₹490, so ₹490 lost to cash/);
  const over = flagsFor(1200, 'Ghoti toll plaza')[0];
  assert.equal(over.type, 'toll_over');
  assert.equal(over.extra, 220);
  assert.equal(flagsFor(400, 'Somewhere')[0].extra, 200); // unknown plaza: half of a cash toll is the extra
  assert.deepEqual(flagsFor(980, 'Ghoti toll plaza', 0), []); // no FASTag: cash at the cash rate is fine
});

test('owner WhatsApp summary and UPI link', () => {
  const entries = [
    { id: 1, category: 'diesel', amount: 8000, created_at: at(0) },
    { id: 2, category: 'toll', amount: 980, payment: 'cash', place: 'Ghoti toll plaza', created_at: at(30) },
  ];
  const t = { ...trip, topup: 3000, driver_confirmed_at: at(300) };
  const text = tripSummaryText({ trip: t, entries, flags: computeFlags(t, [], entries, lex) }, lex);
  assert.match(text, /MH-04-AB-1234 · Bhiwandi → Indore/);
  assert.match(text, /Spent ₹8,980 in 2 entries/);
  assert.match(text, /top-up ₹3,000/);
  assert.match(text, /Driver returns ₹9,020/);
  assert.match(text, /1 flag \(₹490 at stake\)/);
  assert.equal(upiLink({ vpa: 'ramesh@example', name: 'Ramesh', amount: 3000, note: 'SafarBol top-up' }),
    'upi://pay?pa=ramesh%40example&pn=Ramesh&am=3000&cu=INR&tn=SafarBol%20top-up');
});

test('every Hindi phrase has a Kannada version, spoken in Kannada script', () => {
  assert.deepEqual(Object.keys(PHRASES_KN).sort(), Object.keys(PHRASES_HI).sort());
  for (const p of Object.values(PHRASES_KN)) assert.ok(isKannada(p.speech) && p.text && !isKannada(p.text), p.text);
  assert.match(phraseSaved([{ category: 'hamali', amount: 800 }], lex, true, 'kn').speech, /^ಬರೆದುಕೊಂಡೆ: ಹಮಾಲಿ 800/);
  assert.match(phraseSettlement({ spent: 9450, advance: 15000, toReturn: 5550 }, 'kn').text, /5,550 owner-ge vaapas/);
  assert.match(phraseRequestSent(3000).text, /3,000 ki maang/);
});

test('owner asks about diesel', () => {
  const state = { trip, flags: [], entries: [{ id: 1, category: 'diesel', amount: 8000, created_at: new Date().toISOString() }] };
  const a = answerQuestion('diesel kitna gaya?', state, lex);
  assert.match(a.text, /needs about ₹13,720/);
});

test('the best alternative still wins in Kannada', () => {
  const { best } = bestOfAlternatives([{ text: 'ಹಮಾರಿ 800' }, { text: 'ಹಮಾಲಿ 800' }], lex);
  assert.deepEqual(best.items.map((i) => [i.category, i.amount]), [['hamali', 800]]);
});

test('server: money request, owner approval, top-up, and an old database upgraded', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'safarbol-'));
  // a database from the Round 2 build: no requests table, no trip settings, one entry already logged
  const old = new DatabaseSync(path.join(dir, 'safarbol.db'));
  old.exec(`CREATE TABLE trips (id INTEGER PRIMARY KEY, owner TEXT, truck TEXT, driver TEXT, origin TEXT, destination TEXT,
      advance INTEGER NOT NULL, fastag INTEGER DEFAULT 1, status TEXT DEFAULT 'running', driver_confirmed_at TEXT, owner_approved_at TEXT, created_at TEXT);
    CREATE TABLE entries (id INTEGER PRIMARY KEY, client_id TEXT UNIQUE, trip_id INTEGER, stop_id INTEGER, category TEXT,
      amount INTEGER, payment TEXT, note TEXT, place TEXT, lat REAL, lng REAL, audio_path TEXT, transcript TEXT, status TEXT DEFAULT 'saved', created_at TEXT, updated_at TEXT);
    INSERT INTO trips (id, owner, truck, driver, origin, destination, advance) VALUES (1, 'Gupta Roadways', 'MH-04-AB-1234', 'Ramesh', 'Bhiwandi', 'Indore', 15000);
    INSERT INTO entries (trip_id, category, amount) VALUES (1, 'hamali', 800);`);
  old.close();
  const port = 3900 + (process.pid % 500);
  const srv = spawn(process.execPath, ['server/index.js'], { env: { ...process.env, PORT: String(port), DATA_DIR: dir, GEMINI_API_KEY: '' }, stdio: 'pipe' });
  try {
    await new Promise((resolve, reject) => {
      srv.stdout.on('data', (d) => String(d).includes('running') && resolve());
      srv.on('exit', (c) => reject(new Error('server exited ' + c)));
      setTimeout(() => reject(new Error('server did not start')), 8000);
    });
    const api = async (method, p, body) => {
      const r = await fetch(`http://localhost:${port}${p}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
      return { status: r.status, json: await r.json() };
    };
    let s = (await api('GET', '/api/state')).json;
    assert.equal(s.trip.route_km, 560); // upgraded in place
    assert.equal(s.trip.topup, 0);
    assert.equal(s.entries.length, 1); // the old entry is kept
    assert.deepEqual(s.requests, []);
    assert.equal((await api('POST', '/api/requests', { amount: -5 })).status, 400);
    const r = (await api('POST', '/api/requests', { amount: 3000, transcript: 'SafarBol, owner se 3000 maango' })).json;
    assert.equal(r.status, 'pending');
    s = (await api('POST', `/api/requests/${r.id}/approve`)).json;
    assert.equal(s.trip.topup, 3000);
    assert.equal(s.summary.advance, 18000);
    s = (await api('POST', `/api/requests/${r.id}/approve`)).json; // approving twice adds once
    assert.equal(s.trip.topup, 3000);
    await api('POST', '/api/entries', { entries: [{ category: 'toll', amount: 980, payment: 'cash', place: 'Ghoti toll plaza' }] });
    s = (await api('GET', '/api/state')).json;
    assert.equal(s.flags.find((f) => f.type === 'cash_toll').extra, 490);
    s = (await api('POST', '/api/reset')).json;
    assert.equal(s.trip.topup, 0);
    assert.deepEqual(s.requests, []);
  } finally {
    srv.kill();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Kannada joined hundreds and bare hundreds', () => {
  const it = (t) => parseUtterance(t, lex).items.map((i) => [i.category, i.amount]);
  // Shreeya's demo line: "noora aivattu" is how 150 is said, not 50
  assert.deepEqual(it('ಹಮಾಲಿಗೆ ಎಂಟು ನೂರು, ಕಾಂಟಾಕ್ಕೆ ನೂರ ಐವತ್ತು'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(it('kanta noora aivattu'), [['kanta', 150]]);
  assert.deepEqual(it('ಕಾಂಟಾ ನೂರೈವತ್ತು'), [['kanta', 150]]);
  assert.deepEqual(it('ಕಾಂಟಾ ಒಂದು ನೂರ ಐವತ್ತು'), [['kanta', 150]]);
  assert.deepEqual(it('ಡೀಸೆಲ್ ಸಾವಿರದ ಐನೂರು'), [['diesel', 1500]]);
  assert.deepEqual(it('chai sau'), [['khana', 100]]);
  assert.deepEqual(it('kanta ek sau pachaas'), [['kanta', 150]]);
  // English "so" must not turn into a hundred
  assert.deepEqual(it('so chai 50'), [['khana', 50]]);
});

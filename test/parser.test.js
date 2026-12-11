import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseUtterance, resolveItems, bestOfAlternatives, computeFlags, settlement, summarize, isUnusual, answerQuestion, transliterate } from '../public/js/core.js';

const lex = JSON.parse(fs.readFileSync(new URL('../public/lexicon.json', import.meta.url)));
const items = (t) => parseUtterance(t, lex).items.map((i) => [i.category, i.amount]);

test('spec test cases', () => {
  assert.deepEqual(items('khana dedh sau'), [['khana', 150]]);
  const toll = parseUtterance('toll 350 cash', lex).items[0];
  assert.deepEqual([toll.category, toll.amount, toll.payment], ['toll', 350, 'cash']);
  assert.deepEqual(items('puncture'), [['puncture', null]]);
});

test('several items in one sentence, Latin and Devanagari', () => {
  assert.deepEqual(items('Haan, hamali 800, kanta 150'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(items('हमाली 800 कांटा 150'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(items('Bhiwandi godown pe hamali 800 di, kanta 150'), [['hamali', 800], ['kanta', 150]]);
});

test('punctuation from the recogniser does not break amounts', () => {
  assert.deepEqual(items('Khana dedh sau. Bas.'), [['khana', 150]]);
  assert.ok(parseUtterance('Khana dedh sau. Bas.', lex).has.done);
  assert.deepEqual(items('Hamali 800. Kanta 150.'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(items('Diesel 1.5 hazaar.'), [['diesel', 1500]]);
  assert.deepEqual(items('हमाली 800। कांटा 150।'), [['hamali', 800], ['kanta', 150]]);
});

test('Hindi and English number words', () => {
  assert.deepEqual(items('do sau parking'), [['parking', 200]]);
  assert.deepEqual(items('saade teen hazaar diesel'), [['diesel', 3500]]);
  assert.deepEqual(items('chai sava sau'), [['khana', 125]]);
  assert.deepEqual(items('paune do sau parking'), [['parking', 175]]);
  assert.deepEqual(items('eight hundred hamali'), [['hamali', 800]]);
  assert.deepEqual(items('डीज़ल आठ हज़ार'), [['diesel', 8000]]);
  assert.deepEqual(items('diesel 2 hazaar 500'), [['diesel', 2500]]);
  assert.deepEqual(items('dharam kanta dhai sau'), [['kanta', 250]]);
  assert.deepEqual(items('toll ₹1,250'), [['toll', 1250]]);
});

test('real recogniser output from Chrome hi-IN', () => {
  // "hamali" spoken into Chrome came back as "हमारी"; one-letter tolerance still maps it
  assert.deepEqual(items('हां हमारी 800 कांटा 150'), [['hamali', 800], ['kanta', 150]]);
  assert.ok(parseUtterance('सफर बोल ट्रिप खत्म', lex).has.endTrip);
});

test('more real recogniser variants', () => {
  assert.deepEqual(items('हां हमारी 800 धर्म कांटा 1-50'), [['hamali', 800], ['kanta', 150]]);
  assert.deepEqual(items('चाय -50'), [['khana', 50]]);
  const w = parseUtterance('सफल बोल ट्रिप खत्म', lex);
  assert.ok(w.wake && w.has.endTrip);
  assert.ok(parseUtterance('मंसूर', lex).has.approve);
});

test('accents and misspellings within one letter', () => {
  assert.deepEqual(items('hammali 500'), [['hamali', 500]]);
  assert.deepEqual(items('pancher 300'), [['puncture', 300]]);
  assert.equal(transliterate('टोल'), 'tol');
  assert.equal(transliterate('हमाली'), 'hamali');
});

test('control words', () => {
  assert.ok(parseUtterance('kuch nahi', lex).has.nothing);
  assert.ok(parseUtterance('कुछ नहीं', lex).has.nothing);
  assert.ok(parseUtterance('khana 150 bas', lex).has.done);
  assert.ok(parseUtterance('galat', lex).has.correction);
  const del = parseUtterance('SafarBol, pichhli entry hatao', lex);
  assert.ok(del.wake && del.has.delete);
  assert.deepEqual(del.items, []);
  const q = parseUtterance('सफर बोल एडवांस कितना बचा', lex);
  assert.ok(q.wake && q.has.remaining);
  assert.ok(parseUtterance('SafarBol trip khatam', lex).has.endTrip);
});

test('context: a bare amount at the pump is diesel, at the toll it is cash toll', () => {
  assert.deepEqual(resolveItems(parseUtterance('aath hazaar', lex), 'diesel').map((i) => [i.category, i.amount]), [['diesel', 8000]]);
  const t = resolveItems(parseUtterance('cash 350', lex), 'toll')[0];
  assert.deepEqual([t.category, t.amount, t.payment], ['toll', 350, 'cash']);
  assert.equal(resolveItems(parseUtterance('godam wale ko 300', lex), null)[0].category, 'other');
});

test('alternatives that disagree on the amount are flagged as ambiguous', () => {
  const r = bestOfAlternatives([{ text: 'hamali 800' }, { text: 'hamali 1800' }], lex);
  assert.deepEqual(r.ambiguous.options, [800, 1800]);
});

test('the top alternative wins unless another reading is clearly better', () => {
  const r = bestOfAlternatives([{ text: 'हां हमारी 800 टाटा 150' }, { text: 'हां हमारी 800 टाटा 1 50' }], lex);
  assert.deepEqual(r.best.items.map((i) => [i.category, i.amount]), [['hamali', 800], ['kanta', 150]]);
  // equal readings: keep the top one, and ask the driver which amount was meant
  const r2 = bestOfAlternatives([{ text: 'hamali aath' }, { text: 'hamali 800' }], lex);
  assert.deepEqual(r2.ambiguous.options, [8, 800]);
});

test('unusual amounts', () => {
  assert.ok(isUnusual({ category: 'khana', amount: 7000 }, lex));
  assert.ok(!isUnusual({ category: 'diesel', amount: 30000 }, lex));
  assert.ok(isUnusual({ category: 'parking', amount: 5 }, lex));
});

test('flags, totals and settlement', () => {
  const trip = { advance: 15000, fastag: 1 };
  const now = Date.now();
  const at = (m) => new Date(now + m * 60000).toISOString();
  const entries = [
    { id: 1, stop_id: 1, category: 'hamali', amount: 800, created_at: at(0) },
    { id: 2, stop_id: 1, category: 'hamali', amount: 400, created_at: at(1) },
    { id: 3, stop_id: 2, category: 'toll', amount: 350, payment: 'cash', created_at: at(40) },
    { id: 4, stop_id: 3, category: 'khana', amount: 150, created_at: at(50) },
    { id: 5, stop_id: 3, category: 'khana', amount: 150, created_at: at(60) },
    { id: 6, stop_id: 3, category: 'khana', amount: 999, status: 'deleted', created_at: at(61) },
  ];
  const stops = [{ id: 4, place: 'Dhaba', asked_at: at(70), answered: 'not_answered' }];
  const types = computeFlags(trip, stops, entries, lex).map((f) => f.type).sort();
  assert.deepEqual(types, ['cash_toll', 'duplicate', 'hamali_high', 'not_answered']);
  assert.equal(summarize(trip, entries).spent, 1850);
  assert.deepEqual(settlement(trip, entries), { spent: 1850, advance: 15000, topup: 0, toReturn: 13150 });
});

test('owner questions', () => {
  const state = { trip: { advance: 15000 }, flags: [], entries: [
    { id: 1, category: 'diesel', amount: 8000, place: 'Nashik', created_at: new Date().toISOString() },
    { id: 2, category: 'khana', amount: 150, created_at: new Date().toISOString() },
  ] };
  const a = answerQuestion('sabse bada kharcha kaunsa?', state, lex);
  assert.deepEqual(a.highlight, [1]);
  assert.match(a.speech, /डीज़ल 8,000/);
  assert.equal(answerQuestion('what is the biggest expense', state, lex).lang, 'en-IN');
  assert.match(answerQuestion('MH-04 ka aaj ka kharcha?', state, lex).text, /8,150/);
});

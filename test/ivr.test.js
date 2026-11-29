import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ivrTurn, newSession } from '../public/js/ivr.js';

const lex = JSON.parse(fs.readFileSync(new URL('../public/lexicon.json', import.meta.url)));
const ctx = { driver: 'Ramesh', balance: 15000, settlement: { spent: 9450, advance: 15000, toReturn: 5550 }, spentToday: 0 };

// run a scripted call; returns every turn
function call(inputs, kind = 'incoming') {
  let session = newSession(kind, kind === 'callback' ? 'Dhaba near Dhule' : null);
  const turns = [];
  for (const input of [{ start: true }, ...inputs]) {
    const r = ivrTurn(session, input, ctx, lex);
    session = r.session;
    turns.push(r);
  }
  return turns;
}
const saved = (turns) => turns.flatMap((t) => t.actions.filter((a) => a.type === 'addEntries').flatMap((a) => a.entries.map((e) => [e.category, e.amount])));

test('speech: several expenses in one sentence, then # to finish', () => {
  const t = call([{ speech: ['हां हमारी 800 धर्म कांटा 150'] }, { digits: '#' }]);
  assert.match(t[0].say.text, /Namaste Ramesh ji/);
  assert.deepEqual(saved(t), [['hamali', 800], ['kanta', 150]]);
  assert.match(t[1].say.text, /Likh liya: hamali 800, kanta 150\. Aur kuch\?/);
  assert.ok(t[2].hangup);
  assert.match(t[2].say.text, /Do cheezein likhi\. Advance mein 14,050 bache/);
});

test('keypad only: * opens the menu, 4 = toll, amount then #', () => {
  const t = call([{ digits: '*' }, { digits: '4' }, { digits: '350' }, { digits: '#' }]);
  assert.match(t[1].say.text, /Hamali 1, kanta 2/);
  assert.equal(t[2].gather.mode, 'dtmf');
  assert.deepEqual(saved(t), [['toll', 350]]);
  assert.equal(t[3].actions[0].entries[0].payment, 'cash');
  assert.ok(t[4].hangup);
});

test('a number key picks a category straight away', () => {
  assert.deepEqual(saved(call([{ digits: '3' }, { digits: '8000' }])), [['diesel', 8000]]);
});

test('category without amount: asks, and accepts keypad digits', () => {
  const t = call([{ speech: ['puncture'] }, { digits: '300' }]);
  assert.match(t[1].say.text, /Puncture ka kitna diya\?/);
  assert.deepEqual(saved(t), [['puncture', 300]]);
});

test('unusual amount needs a 1 to confirm', () => {
  const t = call([{ speech: ['khana 7000'] }, { digits: '1' }]);
  assert.match(t[1].say.text, /7,000\? Pakka\?/);
  assert.deepEqual(saved(t), [['khana', 7000]]);
});

test('galat corrects the last entry', () => {
  const t = call([{ speech: ['चाय 50'] }, { speech: ['गलत'] }, { speech: ['चाय 30'] }]);
  assert.deepEqual(t[3].actions, [{ type: 'correctLast', category: 'khana', amount: 30 }]);
  assert.match(t[3].say.text, /Khana 30 kar diya/);
});

test('settlement over the phone, confirmed with 1', () => {
  const t = call([{ speech: ['सफल बोल ट्रिप खत्म'] }, { digits: '1' }]);
  assert.match(t[1].say.text, /Kul kharcha 9,450\. Advance 15,000\. 5,550 owner ko wapas/);
  assert.deepEqual(t[2].actions, [{ type: 'settle' }]);
  assert.ok(t[2].hangup);
});

test('not understood twice: falls back to the keypad', () => {
  const t = call([{ speech: ['radio ki awaaz'] }, { speech: ['kuchh bhi'] }]);
  assert.match(t[1].say.text, /Aise boliye/);
  assert.match(t[2].say.text, /Keypad se likhte hain/);
});

test('callback after a stop: no answer twice ends politely and marks it', () => {
  const t = call([{ silence: true }, { silence: true }], 'callback');
  assert.match(t[0].say.text, /Abhi Dhaba near Dhule par ruke the/);
  assert.ok(t[2].hangup);
  assert.deepEqual(t[2].actions, [{ type: 'noAnswer' }]);
});

test('"kuch nahi" ends the call', () => {
  const t = call([{ speech: ['कुछ नहीं'] }]);
  assert.ok(t[1].hangup);
  assert.deepEqual(saved(t), []);
});

test('balance stays right when the store already counts this call (live server state)', () => {
  const live = { ...ctx };
  let session = newSession();
  const turns = [];
  for (const input of [{ start: true }, { speech: ['khana 150'] }, { speech: ['parking 50'] }, { speech: ['advance kitna bacha'] }, { digits: '#' }]) {
    const r = ivrTurn(session, input, live, lex);
    session = r.session;
    for (const a of r.actions) if (a.type === 'addEntries') live.balance -= a.entries.reduce((x, e) => x + e.amount, 0);
    turns.push(r);
  }
  assert.match(turns[3].say.text, /Advance mein 14,800 bache/);
  assert.match(turns[4].say.text, /Do cheezein likhi\. Advance mein 14,800 bache/);
});

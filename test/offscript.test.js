// Sentences a mentor or a new driver might say without a script. Every one must parse.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseUtterance, resolveItems, PHRASES_HI, PHRASES_EN, phrasesFor, phraseSaved, phraseSettlement, phraseSummary, LANGS } from '../public/js/core.js';

const lex = JSON.parse(fs.readFileSync(new URL('../public/lexicon.json', import.meta.url)));
// [utterance, expected "category amount, ..." or "intent:<control>"]
const cases = [
 // Hinglish / Hindi, off-script
 ['puncture 300', 'puncture 300'], ['puncture 300 one tea 30', 'puncture 300, khana 30'], ['Puncture 300, one tea 30.', 'puncture 300, khana 30'], ['tyre puncture ke 300 diye', 'puncture 300'], ['police ko 200 diye', 'checkpost 200'],
 ['parking 100', 'parking 100'], ['parking ke sau rupaye', 'parking 100'], ['khana 250', 'khana 250'], ['lunch 180', 'khana 180'],
 ['chai pani 40', 'khana 40'], ['diesel 5000', 'diesel 5000'], ['diesel paanch hazaar', 'diesel 5000'], ['diesel dedh hazaar', 'diesel 1500'],
 ['repair 1200', 'repair 1200'], ['mechanic ko 700', 'repair 700'], ['toll 350', 'toll 350'], ['toll cash 490', 'toll 490'],
 ['hamali 800 kanta 150 chai 50', 'hamali 800, kanta 150, khana 50'], ['RTO 500', 'checkpost 500'], ['challan 1000', 'checkpost 1000'],
 ['dhai sau parking', 'parking 250'], ['sava sau chai', 'khana 125'], ['saade teen sau khana', 'khana 350'], ['nau sau hamali', 'hamali 900'],
 ['हमाली आठ सौ', 'hamali 800'], ['डीज़ल पांच हज़ार', 'diesel 5000'], ['पंचर तीन सौ', 'puncture 300'], ['खाना दो सौ', 'khana 200'],
 ['पुलिस को दो सौ दिए', 'checkpost 200'], ['टोल 490', 'toll 490'], ['पार्किंग सौ रुपये', 'parking 100'],
 // English, off-script
 ['I paid 800 for loading', 'hamali 800'], ['loading charges 800', 'hamali 800'], ['weighbridge 150', 'kanta 150'], ['weigh bridge 150', 'kanta 150'],
 ['food 200', 'khana 200'], ['tea 30', 'khana 30'], ['breakfast 120', 'khana 120'], ['dinner 300', 'khana 300'], ['fuel 6000', 'diesel 6000'],
 ['diesel two thousand', 'diesel 2000'], ['diesel fifteen hundred', 'diesel 1500'], ['tyre puncture three hundred', 'puncture 300'],
 ['parking one hundred', 'parking 100'], ['police two hundred', 'checkpost 200'], ['bribe 200', 'checkpost 200'], ['toll four ninety', 'toll 490'],
 ['loading eight hundred weighbridge one fifty', 'hamali 800, kanta 150'], ['repair two thousand five hundred', 'repair 2500'],
 ['spent 500 on food', 'khana 500'], ['Rs 300 parking', 'parking 300'], ['₹300 for parking', 'parking 300'], ['mechanic 900', 'repair 900'],
 ['unloading 600', 'hamali 600'], ['labour 600', 'hamali 600'], ['tyre repair 400', 'puncture 400'], ['oil change 1500', 'repair 1500'],
 ['water bottle 20', 'khana 20'], ['phone recharge 199', 'other 199'], ['tip 50', 'other 50'],
 // Kannada / Kanglish
 ['ಊಟ ಇನ್ನೂರು', 'khana 200'], ['ಟೀ ಮೂವತ್ತು', 'khana 30'], ['ಡೀಸೆಲ್ ಐದು ಸಾವಿರ', 'diesel 5000'], ['ಪಂಕ್ಚರ್ ಮುನ್ನೂರು', 'puncture 300'],
 ['ಪೊಲೀಸ್ ಗೆ ಇನ್ನೂರು', 'checkpost 200'], ['ಪಾರ್ಕಿಂಗ್ ನೂರು', 'parking 100'], ['ಟೋಲ್ ನಾನೂರ ತೊಂಬತ್ತು', 'toll 490'], ['oota 200', 'khana 200'],
 ['diesel aidu saavira', 'diesel 5000'], ['hamali entu nooru', 'hamali 800'],
 // intents
 ['kitna bacha', 'intent:remaining'], ['advance kitna bacha hai', 'intent:remaining'], ['aaj kitna kharcha hua', 'intent:today'],
 ['how much is left', 'intent:remaining'], ['how much did I spend today', 'intent:today'], ['galat', 'intent:correction'], ['wrong', 'intent:correction'],
 ['delete the last one', 'intent:delete'], ['trip khatam', 'intent:endTrip'], ['trip over', 'intent:endTrip'], ['end trip', 'intent:endTrip'],
 ['nothing', 'intent:nothing'], ['kuch nahi', 'intent:nothing'], ['that is all', 'intent:done'], ['bas', 'intent:done'],
 ['owner se teen hazaar maango', 'intent:request'], ['ask owner for 3000', 'intent:request'], ['I need 2000 from the owner', 'intent:request'],
 ['send me money', 'intent:request'], ['yes', 'intent:yes'], ['haan', 'intent:yes'], ['no', 'intent:no'], ['approve', 'intent:approve'],
 ['help', 'intent:help'], ['what can you do', 'intent:help'], ['kya kar sakte ho', 'intent:help'],
];

// The sentences the driver screen suggests in "tap the mic" mode, in all three languages
const freeExamples = [
  ['Puncture teen sau', 'puncture 300'], ['Galat', 'intent:correction'], ['Puncture dhai sau', 'puncture 250'], ['Police ko do sau diye', 'checkpost 200'],
  ['Kitna bacha?', 'intent:remaining'], ['Owner se do hazaar maango', 'intent:request'], ['Trip khatam', 'intent:endTrip'], ['Haan, sahi hai', 'intent:yes'],
  ['Punchar munnooru', 'puncture 300'], ['Tappu', 'intent:correction'], ['Punchar innoora aivattu', 'puncture 250'], ['Oota innooru', 'khana 200'],
  ['Eshtu ulidide?', 'intent:remaining'], ['SafarBol, eradu saavira duddu beku', 'intent:request'], ['Trip mugitu', 'intent:endTrip'], ['Haudu, sari', 'intent:yes'],
  ['Puncture 300', 'puncture 300'], ['Wrong', 'intent:correction'], ['Puncture 250', 'puncture 250'], ['Paid the police 200', 'checkpost 200'],
  ['How much is left?', 'intent:remaining'], ['Ask owner for 2000', 'intent:request'], ['End trip', 'intent:endTrip'], ['Yes, correct', 'intent:yes'],
  ['Yes, loading 800, weighbridge 150', 'hamali 800, kanta 150'], ['Tea 150. That is all.', 'khana 150'],
];

function got(u, exp) {
  const p = parseUtterance(u, lex);
  if (exp.startsWith('intent:')) return p.has[exp.slice(7)] ? exp : `intent:${Object.keys(p.has).filter((k) => p.has[k]).join('|') || 'none'}`;
  return resolveItems(p, null).map((i) => `${i.category} ${i.amount}`).join(', ');
}

test('off-script sentences in Hindi, English and Kannada', () => {
  const misses = cases.filter(([u, exp]) => got(u, exp) !== exp).map(([u, exp]) => `${u} -> ${got(u, exp)} (want ${exp})`);
  assert.deepEqual(misses, []);
});

test('the tap-the-mic example sentences all parse', () => {
  const misses = freeExamples.filter(([u, exp]) => got(u, exp) !== exp).map(([u, exp]) => `${u} -> ${got(u, exp)} (want ${exp})`);
  assert.deepEqual(misses, []);
});

test('Indian English and Kannada hundreds', () => {
  const it = (t) => resolveItems(parseUtterance(t, lex), null).map((i) => [i.category, i.amount]);
  assert.deepEqual(it('toll four ninety'), [['toll', 490]]);
  assert.deepEqual(it('two fifty parking'), [['parking', 250]]);
  assert.deepEqual(it('hamali eight hundred fifty'), [['hamali', 850]]);
  assert.deepEqual(it('ಟೋಲ್ ನಾನೂರ ತೊಂಬತ್ತು'), [['toll', 490]]);
  // two amounts stay two amounts
  assert.deepEqual(it('hamali 800 kanta 150'), [['hamali', 800], ['kanta', 150]]);
  // "one" before a word that is not a tens number is just one
  assert.deepEqual(it('one tea 30'), [['khana', 30]]);
});

test('English replies exist for every phrase and read naturally', () => {
  assert.deepEqual(Object.keys(PHRASES_EN).sort(), Object.keys(PHRASES_HI).sort());
  assert.equal(phrasesFor('en'), PHRASES_EN);
  assert.equal(LANGS.en.rec, 'en-IN');
  assert.equal(phraseSaved([{ category: 'hamali', amount: 800 }, { category: 'kanta', amount: 150 }], lex, true, 'en').text, 'Saved: loading 800, weighbridge 150. Anything else?');
  assert.equal(phraseSummary(1, 14550, 'en').text, '1 expense saved. 14,550 left in the advance.');
  assert.match(phraseSettlement({ spent: 10110, advance: 18000, toReturn: 7890 }, 'en').text, /7,890 goes back to the owner/);
  assert.match(phraseSettlement({ spent: 20000, advance: 18000, toReturn: -2000 }, 'en').text, /owner owes you 2,000/);
  for (const l of ['hi', 'kn', 'en']) assert.ok(phrasesFor(l).help.text.length > 40, `help in ${l}`);
});

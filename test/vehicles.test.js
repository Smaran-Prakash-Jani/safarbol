// Every kind of driver: truck, tempo, cab (taxi) and auto-rickshaw, in Hindi, Kannada and English.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  parseUtterance, resolveItems, isUnusual, answerQuestion, computeFlags, dieselCheck,
  phraseSaved, phraseAskAmount, phraseChanged, phraseAskDelete,
} from '../public/js/core.js';

const lex = JSON.parse(fs.readFileSync(new URL('../public/lexicon.json', import.meta.url)));
const got = (u) => resolveItems(parseUtterance(u, lex), null).map((i) => `${i.category} ${i.amount}`).join(', ');

// [utterance, expected "category amount, ..."]
const byVehicle = {
  cab: [
    ['CNG 400', 'cng 400'], ['CNG bharwaya 400', 'cng 400'], ['cng gas 450', 'cng 450'], ['C.N.G. 450', 'cng 450'],
    ['Airport parking 150', 'parking 150'], ['Airport entry 150', 'parking 150'], ['Toll 85 cash', 'toll 85'],
    ['Car wash 200', 'wash 200'], ['washing 250', 'wash 250'], ['Challan 500 laga', 'challan 500'], ['e-challan 1000', 'challan 1000'],
    ['Petrol 1000', 'petrol 1000'], ['petrol do hazaar', 'petrol 2000'], ['fine 500', 'challan 500'], ['traffic fine 1000', 'challan 1000'],
    ['Police ne 500 ka challan kaata', 'challan 500'], ['challan kaata 500', 'challan 500'], ['CNG 400 aur parking 50', 'cng 400, parking 50'],
    ['Paid 300 for car wash', 'wash 300'], ['petrol 800 toll 85', 'petrol 800, toll 85'], ['Fine, 500 parking', 'parking 500'],
    ['petrol pump pe petrol 500', 'petrol 500'],
  ],
  auto: [
    ['Gas bharwaya teen sau', 'cng 300'], ['gas 350', 'cng 350'], ['LPG 600', 'cng 600'], ['Stand ka 20', 'parking 20'],
    ['auto stand 30', 'parking 30'], ['Chai 15', 'khana 15'], ['puncture 80', 'puncture 80'], ['gaadi dhulai 100', 'wash 100'],
    ['jurmana paanch sau', 'challan 500'], ['petrol 200 chai 20', 'petrol 200, khana 20'],
  ],
  tempo: [
    ['diesel 2000', 'diesel 2000'], ['hamali 300 aur kanta 80', 'hamali 300, kanta 80'], ['CNG paanch sau', 'cng 500'],
    ['truck wash 600', 'wash 600'], ['penalty 2000', 'challan 2000'], ['petrol pump pe diesel 3000', 'diesel 3000'],
  ],
  truck: [
    ['Police ko do sau diye', 'checkpost 200'], ['RTO 500', 'checkpost 500'], ['diesel 5000', 'diesel 5000'], ['toll 490', 'toll 490'],
    ['hamali 800 kanta 150', 'hamali 800, kanta 150'], ['challan 1000', 'challan 1000'],
  ],
  hindi: [
    ['चालान पांच सौ', 'challan 500'], ['चालान कटा 500', 'challan 500'], ['जुर्माना एक हज़ार', 'challan 1000'], ['सीएनजी चार सौ', 'cng 400'],
    ['सी एन जी 400', 'cng 400'], ['गैस तीन सौ', 'cng 300'], ['पेट्रोल पांच सौ', 'petrol 500'], ['गाड़ी धुलाई सौ रुपये', 'wash 100'],
    ['धुलाई 150', 'wash 150'], ['स्टैंड 20', 'parking 20'], ['पुलिस को दो सौ दिए', 'checkpost 200'],
  ],
  kannada: [
    ['ಸಿಎನ್‌ಜಿ ನಾನೂರು', 'cng 400'], ['ಸಿಎನ್ಜಿ 400', 'cng 400'], ['ಸಿಎನ್‌ಜಿಗೆ 450', 'cng 450'], ['ಗ್ಯಾಸ್ ಮುನ್ನೂರು', 'cng 300'],
    ['ದಂಡ ಐನೂರು', 'challan 500'], ['ಚಲನ್ ಸಾವಿರ', 'challan 1000'], ['ಪೆಟ್ರೋಲ್ ಸಾವಿರ', 'petrol 1000'], ['ಪೆಟ್ರೋಲ್‌ಗೆ 500', 'petrol 500'],
    ['ಗಾಡಿ ತೊಳೆಯೋದು ನೂರೈವತ್ತು', 'wash 150'], ['ವಾಶ್ ಇನ್ನೂರು', 'wash 200'], ['ಸ್ಟ್ಯಾಂಡ್ 20', 'parking 20'], ['ಪೊಲೀಸ್ ಗೆ ಇನ್ನೂರು', 'checkpost 200'],
    ['gas munnooru', 'cng 300'], ['petrol saavira', 'petrol 1000'],
  ],
};

for (const [kind, cases] of Object.entries(byVehicle)) {
  test(`${kind}: sentences parse to the right category and amount`, () => {
    const misses = cases.filter(([u, exp]) => got(u) !== exp).map(([u, exp]) => `${u} -> ${got(u)} (want ${exp})`);
    assert.deepEqual(misses, []);
  });
}

test('at least 40 vehicle sentences across hi, kn and en', () => {
  assert.ok(Object.values(byVehicle).flat().length >= 40);
});

test('negative: "fine" with no amount, police payments and fuel-station names', () => {
  for (const t of ["it's fine", 'It is fine', 'fine', 'that is fine', 'फाइन', 'ಫೈನ್']) assert.deepEqual(parseUtterance(t, lex).items, [], t);
  assert.equal(got('Police ko do sau diye'), 'checkpost 200'); // a payment to the police stays a check-post entry
  assert.equal(got("Police ko 200 diye, it's fine"), 'checkpost 200');
  assert.equal(got('police two hundred'), 'checkpost 200');
  // "police ne challan kaata": one challan entry, amount still to ask
  assert.deepEqual(parseUtterance('police ne challan kaata', lex).items, [{ category: 'challan', amount: null }]);
  // a petrol pump is a place, not petrol: a bare amount there keeps the pump's context
  assert.deepEqual(parseUtterance('petrol pump pe 5000', lex).items, []);
  assert.deepEqual(resolveItems(parseUtterance('petrol pump pe 5000', lex), 'diesel').map((i) => [i.category, i.amount]), [['diesel', 5000]]);
  // items keep their usual shape (no internal flags leak out)
  assert.deepEqual(parseUtterance('fine 500', lex).items, [{ category: 'challan', amount: 500 }]);
});

test('every new category has labels in all three languages', () => {
  for (const c of ['cng', 'petrol', 'wash', 'challan']) {
    const info = lex.categories[c];
    assert.ok(info && info.label && /[ऀ-ॿ]/.test(info.hi) && /[ಀ-೿]/.test(info.kn) && info.words.length >= 10, c);
  }
});

test('unusual amounts use per-category limits', () => {
  assert.ok(!isUnusual({ category: 'cng', amount: 900 }, lex));
  assert.ok(isUnusual({ category: 'cng', amount: 4000 }, lex));
  assert.ok(!isUnusual({ category: 'petrol', amount: 2500 }, lex));
  assert.ok(isUnusual({ category: 'petrol', amount: 6000 }, lex));
  assert.ok(isUnusual({ category: 'wash', amount: 3000 }, lex));
  assert.ok(isUnusual({ category: 'challan', amount: 4000 }, lex));
  assert.ok(!isUnusual({ category: 'challan', amount: 500 }, lex));
  // trucks unchanged
  assert.ok(!isUnusual({ category: 'diesel', amount: 30000 }, lex));
  assert.ok(isUnusual({ category: 'khana', amount: 7000 }, lex));
});

test('spoken replies name the new categories naturally', () => {
  const items = [{ category: 'cng', amount: 400 }, { category: 'challan', amount: 500 }];
  assert.equal(phraseSaved(items, lex, true, 'en').text, 'Saved: CNG 400, challan 500. Anything else?');
  assert.equal(phraseSaved(items, lex, false, 'hi').text, 'Likh liya: CNG 400, challan 500.');
  assert.equal(phraseSaved(items, lex, false, 'hi').speech, 'लिख लिया: सीएनजी 400, चालान 500।');
  assert.equal(phraseSaved(items, lex, false, 'kn').speech, 'ಬರೆದುಕೊಂಡೆ: ಸಿಎನ್‌ಜಿ 400, ದಂಡ 500.');
  assert.equal(phraseAskAmount('wash', lex, 'en').text, 'How much for vehicle wash?');
  assert.equal(phraseAskAmount('wash', lex, 'hi').speech, 'गाड़ी धुलाई का कितना दिया?');
  assert.equal(phraseAskAmount('petrol', lex, 'kn').speech, 'ಪೆಟ್ರೋಲ್: ಎಷ್ಟು ಕೊಟ್ರಿ?');
  assert.equal(phraseChanged({ category: 'petrol', amount: 600 }, lex, 'en').text, 'Changed to petrol 600.');
  assert.equal(phraseAskDelete({ category: 'challan', amount: 500 }, lex, 'hi').text, 'Challan 500 hataun?');
});

test('fuel questions: a CNG cab answers with CNG, a truck keeps the diesel check', () => {
  const now = new Date().toISOString();
  const cab = { trip: { advance: 3000, route_km: 120 }, flags: [], entries: [
    { id: 1, category: 'cng', amount: 400, created_at: now },
    { id: 2, category: 'cng', amount: 350, created_at: now },
    { id: 3, category: 'petrol', amount: 200, created_at: now },
  ] };
  const a = answerQuestion('fuel kitna laga?', cab, lex);
  assert.match(a.text, /Fuel: ₹950 in 3 entries \(CNG ₹750, Petrol ₹200\)/);
  assert.deepEqual(a.highlight, [1, 2, 3]);
  assert.match(answerQuestion('CNG kitna?', cab, lex).text, /CNG: ₹750 in 2 entries/);
  // no diesel rows: no diesel check, no diesel flag
  assert.equal(dieselCheck(cab.trip, cab.entries, lex).claimed, 0);
  assert.deepEqual(computeFlags(cab.trip, [], cab.entries, lex).filter((f) => f.type === 'diesel_high'), []);
  // truck: diesel answer still carries the route check
  const truck = { trip: { advance: 15000, route_km: 560, kmpl: 4, diesel_price: 98 }, flags: [], entries: [
    { id: 9, category: 'diesel', amount: 16000, created_at: now },
  ] };
  assert.match(answerQuestion('diesel kitna?', truck, lex).text, /This trip needs about ₹13,720/);
  assert.equal(computeFlags(truck.trip, [], truck.entries, lex).filter((f) => f.type === 'diesel_high').length, 1);
});

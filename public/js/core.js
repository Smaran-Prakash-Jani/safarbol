// SafarBol core: parsing, flags, totals and spoken phrases.
// Pure functions only, shared by the browser (driver + owner screens) and the Node server.

// ---------- text normalisation ----------

const DEV_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

// Kannada and Devanagari share one Unicode layout (both come from ISCII): every Kannada letter sits
// 0x380 above its Devanagari twin (ಕ U+0C95 -> क U+0915, ಾ -> ा, ್ -> ्, ೮ -> ८).
// Shifting Kannada into Devanagari lets the same lexicon, transliteration and fuzzy matching serve both.
const KN_SHIFT = 0x0c80 - 0x0900;
export const isKannada = (s) => /[\u0c80-\u0cff]/.test(String(s || ''));
export function knToDev(text) {
  return String(text || '').replace(/[\u0c80-\u0cff]/g, (c) => String.fromCharCode(c.charCodeAt(0) - KN_SHIFT));
}
/** Kannada text a Hindi voice can read aloud (laptops have no Kannada voice; Android phones do). */
export function knForHindiVoice(text) {
  const map = { 'ऎ': 'ए', 'ॆ': 'े', 'ऒ': 'ओ', 'ॊ': 'ो', 'ळ': 'ल', 'ऱ': 'र', 'ऴ': 'ल' };
  return knToDev(text).replace(/[ऎॆऒॊळऱऴ]/g, (c) => map[c]);
}

export function normalize(text) {
  let t = knToDev(String(text || '')).toLowerCase();
  t = t.replace(/[०-९]/g, (d) => DEV_DIGITS[d]);
  t = t.replace(/़/g, ''); // nukta: ज़ -> ज, ड़ -> ड
  t = t.replace(/(\d),(?=\d)/g, '$1'); // 1,500 -> 1500
  t = t.replace(/(\d)-(?=\d)/g, '$1').replace(/(^|\s)-(?=\d)/g, '$1'); // recogniser variants: 1-50 -> 150, -150 -> 150
  t = t.replace(/₹/g, ' ');
  t = t.replace(/[^\p{L}\p{M}\d.\s']/gu, ' '); // drop punctuation, keep letters, marks, digits
  t = t.replace(/(?<!\d)\.|\.(?!\d)/g, ' '); // keep only decimal points (1.5), drop full stops
  t = t.replace(/(\d)(?=[^\d\s.])/g, '$1 ').replace(/([^\d\s.])(?=\d)/g, '$1 '); // 800rs -> 800 rs
  return t.replace(/\s+/g, ' ').trim();
}

// Devanagari -> simple Latin, so "हमाली" can match "hamali" and fuzzy matching works across scripts.
const CONS = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h', 'ळ': 'l', 'ऱ': 'r', 'ऴ': 'l',
};
// ऎ ऒ ॆ ॊ are the short e/o that Kannada has and Hindi does not
const VOWELS = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o', 'ऎ': 'e', 'ऒ': 'o' };
const MATRAS = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e', 'ॆ': 'e', 'ॊ': 'o' };

export function transliterate(word) {
  const chars = [...String(word).replace(/़/g, '')];
  let out = '';
  let inherent = false; // was the last 'a' an inherent schwa?
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const next = chars[i + 1];
    if (CONS[c]) {
      out += CONS[c];
      if (next && MATRAS[next]) { out += MATRAS[next]; i++; inherent = false; }
      else if (next === '्') { i++; inherent = false; }
      else { out += 'a'; inherent = true; }
    } else if (VOWELS[c]) { out += VOWELS[c]; inherent = false; }
    else if (c === 'ं' || c === 'ँ') { out += 'n'; inherent = false; }
    else if (c === 'ः') { out += 'h'; inherent = false; }
    else { out += c; inherent = false; }
  }
  if (inherent && out.length > 2) out = out.slice(0, -1); // final schwa deletion: टोल -> tol
  return out;
}

const isDev = (w) => /[ऀ-ॿ]/.test(w);

export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      rowMin = Math.min(rowMin, cur[j]);
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

// ---------- lexicon index ----------

const STOPWORDS = new Set(('haan han ji di diya diye de do ka ki ke ko me mein main pe par se hua hui hue gaya gayi liya laga lage aur or and the tha thi hai hain ' +
  'wala wale wali abhi bhi toh to ne ye yeh wo woh is us pr mera mere meri hum humne maine kiya kiye karo kar diye mil ' +
  'का की के को में मैं पे पर से हुआ हुई हुए गया गई लिया लगा लगे और है हैं था थी थे दिया दिए दी ने ये यह वो वह भी तो अभी किया करो कर ' +
  // Kannada: "I gave", "it happened", "and", "there", "today", "for"...
  'kotte kottide kottidini kottiddini aaytu aytu matte mattu ide aagide anta alli ivattu naanu nanu haakisde haakside ' +
  'ಕೊಟ್ಟೆ ಕೊಟ್ಟಿದೆ ಕೊಟ್ಟಿದೀನಿ ಕೊಟ್ಟಿದ್ದೀನಿ ಆಯ್ತು ಮತ್ತೆ ಮತ್ತು ಇದೆ ಆಗಿದೆ ಅಂತ ಅಲ್ಲಿ ಇವತ್ತು ನಾನು ಹಾಕಿಸಿದೆ ಹಾಕ್ಸಿದೆ').split(' ').map((w) => normalize(w)));

// Kannada glues case endings onto nouns: hamali-ge (for hamali), kanta-kke, ooTa-kke, diesel-ge.
const KN_SUFFIXES = ['akke', 'kke', 'ige', 'ge', 'ke', 'nalli', 'alli', 'inda'];

const indexCache = new WeakMap();

export function buildIndex(lex) {
  if (indexCache.has(lex)) return indexCache.get(lex);
  const word2cat = new Map();
  const latinWords = [];
  const phrases = []; // multi-word synonyms, joined into one token before parsing
  const joinOf = (w) => normalize(w).replace(/ /g, '');
  const withTranslit = (list) => new Set((list || []).map(joinOf).flatMap((j) => (isDev(j) ? [j, transliterate(j)] : [j])));
  // short words that sit one letter from everyday words ("wash"/"wish", "chalan"/"chala"): exact match only
  const exact = new Set((lex.exactWords || []).map(joinOf));
  // words that are an expense only when an amount comes with them ("fine 500" yes, "it's fine" no)
  const weak = withTranslit(lex.weakWords);
  // place names that contain a category word but are not an expense ("petrol pump pe diesel 5000")
  const neutral = withTranslit(lex.neutralPhrases);
  for (const [cat, info] of Object.entries(lex.categories)) {
    for (const w of info.words) {
      const n = normalize(w);
      if (n.includes(' ')) phrases.push([n, n.replace(/ /g, '')]);
      const joined = n.replace(/ /g, '');
      word2cat.set(joined, cat);
      if (!isDev(joined) && joined.length >= 4 && !exact.has(joined)) latinWords.push([joined, cat]);
      if (isDev(joined)) word2cat.set(transliterate(joined), cat);
    }
  }
  for (const w of lex.neutralPhrases || []) {
    const n = normalize(w);
    if (n.includes(' ')) phrases.push([n, n.replace(/ /g, '')]);
  }
  const controls = {};
  for (const [k, list] of Object.entries(lex.controls)) controls[k] = list.map(normalize);
  const n = lex.numbers;
  const nk = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [normalize(k), v]));
  const N = { units: nk(n.units), ambiguousUnits: nk(n.ambiguousUnits), multipliers: nk(n.multipliers), fractions: nk(n.fractions), prefixes: nk(n.prefixes),
    bare: new Set((n.bareMultipliers || []).map(normalize)) };
  const numWords = new Set([...Object.keys(N.units), ...Object.keys(N.ambiguousUnits), ...Object.keys(N.multipliers),
    ...Object.keys(N.fractions), ...Object.keys(N.prefixes), 'k']);
  const idx = { word2cat, latinWords, phrases, controls, numWords, N, weak, neutral, fillers: new Set(lex.fillers.map(normalize)),
    wake: lex.wakeWords.map(normalize).sort((a, b) => b.length - a.length) };
  indexCache.set(lex, idx);
  return idx;
}

function hasPhrase(padded, list) {
  return list.some((p) => padded.includes(' ' + p + ' '));
}

// ---------- numbers ----------

const EN_ONES = new Set(['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine']);
function numberAt(tokens, i, N) {
  const mult = (t) => N.multipliers[t] ?? (t === 'k' ? 1000 : undefined);
  const isNumTok = (t) => t != null && (/^\d+(\.\d+)?$/.test(t) || N.units[t] != null || N.fractions[t] != null ||
    mult(t) != null || (N.ambiguousUnits[t] != null));
  let j = i, total = 0, cur = 0, prefix = 0, any = false, enOne = false, digits = false;
  while (j < tokens.length) {
    const t = tokens[j];
    const nxt = tokens[j + 1];
    if (N.prefixes[t] != null && isNumTok(nxt)) { prefix = N.prefixes[t]; j++; continue; }
    if (N.fractions[t] != null) { if (cur > 0) break; cur = N.fractions[t]; any = true; j++; continue; }
    if (/^\d+(\.\d+)?$/.test(t)) { if (cur > 0) break; cur = Number(t); any = true; digits = true; j++; continue; }
    const unit = N.units[t] ?? (N.ambiguousUnits[t] != null && mult(nxt) != null ? N.ambiguousUnits[t] : undefined);
    if (unit != null) {
      if (digits) break; // the recogniser already wrote the number in digits: "300 one tea 30" is 300, then a count
      if (enOne && unit >= 10 && unit < 100) { cur = cur * 100 + unit; enOne = false; j++; continue; } // Indian English "one fifty" = 150
      const onesAfterTens = cur >= 20 && cur % 10 === 0 && unit < 10; // "twenty five"
      const tensAfterHundreds = cur >= 100 && cur % 100 === 0 && unit < 100; // Kannada "naanoora tombattu" = 490
      if (cur > 0 && !onesAfterTens && !tensAfterHundreds) break; // "800 150" stays two numbers
      enOne = cur === 0 && EN_ONES.has(t);
      cur += unit; any = true; j++; continue;
    }
    enOne = false;
    const m = mult(t);
    // "sau", "nooru", "saavirada" on their own mean one hundred / one thousand ("noora aivattu" = 150)
    if (m != null && (any || prefix || N.bare.has(t))) {
      if (cur === 0) cur = 1;
      total += (cur + prefix) * m; cur = 0; prefix = 0; any = true; j++; continue;
    }
    break;
  }
  if (!any) return null;
  total += cur + (cur ? prefix : 0);
  return { value: Math.round(total), len: j - i };
}

// ---------- the parser ----------

/**
 * Parse one spoken sentence (Hindi, English or mixed; Devanagari or Latin).
 * Returns expense items plus every control intent the sentence carries.
 */
export function parseUtterance(text, lex) {
  const idx = buildIndex(lex);
  let norm = normalize(text);
  for (const [p, joined] of idx.phrases) norm = (' ' + norm + ' ').split(' ' + p + ' ').join(' ' + joined + ' ').trim();
  const translit = norm.split(' ').map((w) => (isDev(w) ? transliterate(w) : w)).join(' ');
  const padded = ' ' + norm + ' ';
  const paddedT = ' ' + translit + ' ';
  const has = {};
  for (const [k, list] of Object.entries(idx.controls)) has[k] = hasPhrase(padded, list) || hasPhrase(paddedT, list);

  // wake word
  let wake = false, afterWake = norm;
  for (const w of idx.wake) {
    const at = padded.indexOf(' ' + w + ' ');
    if (at >= 0) { wake = true; afterWake = padded.slice(at + w.length + 2).trim(); break; }
  }

  const tokens = norm.split(' ').filter(Boolean);
  const seq = [];
  const unknown = [];
  const controlWords = new Set(Object.values(idx.controls).flat().flatMap((p) => p.split(' ')));
  const wakeTokens = new Set(idx.wake.flatMap((w) => w.split(' ')));
  for (let i = 0; i < tokens.length;) {
    const t = tokens[i];
    if (idx.fillers.has(t) || idx.neutral.has(t) || (isDev(t) && idx.neutral.has(transliterate(t)))) { i++; continue; }
    const num = numberAt(tokens, i, idx.N);
    if (num) { seq.push({ t: 'num', v: num.value }); i += num.len; continue; }
    const cat = wakeTokens.has(t) ? null : categoryOf(t, idx, controlWords);
    if (cat) {
      const weak = idx.weak.has(t) || (isDev(t) && idx.weak.has(transliterate(t)));
      const last = seq[seq.length - 1];
      if (last && last.t === 'cat' && last.v === cat) { if (!weak) last.weak = false; }
      else seq.push({ t: 'cat', v: cat, weak });
    } else if (!STOPWORDS.has(t) && !controlWords.has(t) && !wakeTokens.has(t) && !idx.numWords.has(t)) {
      unknown.push(t);
    }
    i++;
  }

  let items = [];
  const bare = [];
  for (let i = 0; i < seq.length;) {
    const a = seq[i], b = seq[i + 1], c = seq[i + 2], d = seq[i + 3];
    // "Fine, 500 parking": a weak word does not take an amount that belongs to the next expense
    if (a.t === 'cat' && a.weak && b && b.t === 'num' && c && c.t === 'cat' && !(d && d.t === 'num')) { i++; continue; }
    if (a.t === 'cat' && b && b.t === 'num') { items.push({ category: a.v, amount: b.v, weak: a.weak }); i += 2; }
    else if (a.t === 'num' && b && b.t === 'cat' && !(c && c.t === 'num')) { items.push({ category: b.v, amount: a.v, weak: b.weak }); i += 2; }
    else if (a.t === 'cat') { items.push({ category: a.v, amount: null, weak: a.weak }); i++; }
    else { bare.push(a.v); i++; }
  }
  items = items.filter((it) => !(it.weak && it.amount == null)).map(({ weak, ...it }) => it);
  // "Police ne 500 ka challan kaata": police and a challan in one sentence is one challan
  const ch = items.find((it) => it.category === 'challan');
  const cp = items.find((it) => it.category === 'checkpost');
  if (ch && cp && (ch.amount == null || cp.amount == null)) {
    ch.amount ??= cp.amount;
    items.splice(items.indexOf(cp), 1);
  }
  // "challan 500 ka kaata": kaata (cut) sounds like kanta; a weighbridge with no amount next to a challan is that word
  if (ch) items = items.filter((it) => !(it.category === 'kanta' && it.amount == null));
  for (const it of items) {
    if (it.category === 'toll') it.payment = has.cash ? 'cash' : has.fastag ? 'fastag' : null;
  }
  // "pichhli entry hatao" is a command, not a check-post expense; "owner se 3000 maango" asks for money
  const command = has.request || has.delete || has.remaining || has.endTrip || has.biggest || has.flags || (has.today && !items.some((x) => x.amount != null));
  const nums = seq.filter((x) => x.t === 'num').map((x) => x.v);
  return {
    text: String(text || '').trim(), norm, items: command ? [] : items, bare: command ? [] : bare, nums, unknown, has, wake, afterWake,
  };
}

function categoryOf(t, idx, controlWords) {
  if (idx.word2cat.has(t)) return idx.word2cat.get(t);
  const lat = isDev(t) ? transliterate(t) : t;
  if (idx.word2cat.has(lat)) return idx.word2cat.get(lat);
  if (lat.length < 4 || controlWords.has(t) || STOPWORDS.has(t) || idx.numWords.has(t)) return null;
  for (const suf of KN_SUFFIXES) {
    if (lat.length - suf.length >= 3 && lat.endsWith(suf)) {
      const base = lat.slice(0, -suf.length);
      if (idx.word2cat.has(base)) return idx.word2cat.get(base);
    }
  }
  let best = null;
  for (const [w, cat] of idx.latinWords) {
    const d = editDistance(lat, w, 1);
    if (d <= 1 && (!best || d < best.d)) best = { d, cat };
  }
  return best ? best.cat : null;
}

/** Pick the best reading among the recogniser's alternatives, and say if they disagree on an amount. */
export function bestOfAlternatives(alternatives, lex) {
  const parsed = alternatives.filter((a) => a && a.text).map((a) => parseUtterance(a.text, lex));
  if (!parsed.length) return { best: parseUtterance('', lex), ambiguous: null };
  // prefer readings where every number belongs to an item; stray numbers and unknown words count against
  const score = (p) => p.items.filter((i) => i.amount != null).length * 3 + p.items.length - p.bare.length * 2 - p.unknown.length * 0.5;
  let best = parsed[0];
  for (const p of parsed) if (score(p) > score(best)) best = p;
  let ambiguous = null;
  const first = best.items.find((i) => i.amount != null);
  if (first) {
    for (const p of parsed) {
      const same = p.items.find((i) => i.category === first.category && i.amount != null && i.amount !== first.amount);
      if (same) { ambiguous = { category: first.category, options: [first.amount, same.amount] }; break; }
    }
  }
  return { best, ambiguous };
}

/** Turn a parse into savable items, using the stop's context ("Diesel kitna dalwaya?" -> a bare amount is diesel). */
export function resolveItems(p, contextCategory) {
  let items = p.items.map((i) => ({ ...i }));
  if (!items.length && p.bare.length) {
    items = p.bare.map((amount) => ({
      category: contextCategory || 'other', amount,
      payment: contextCategory === 'toll' ? (p.has.fastag ? 'fastag' : 'cash') : null,
      note: contextCategory ? null : p.unknown.join(' ') || null,
    }));
  } else if (p.bare.length && items.length && items.every((i) => i.amount != null)) {
    // a single digit next to real expenses is a count ("one tea 30"), not money
    for (const amount of p.bare) if (amount >= 10) items.push({ category: 'other', amount, note: p.unknown.join(' ') || null });
  }
  if (contextCategory === 'toll') for (const it of items) if (it.category === 'toll' && !it.payment) it.payment = 'cash';
  return items;
}

export function isUnusual(item, lex) {
  if (item.amount == null) return false;
  const L = lex.limits;
  // per-category ceiling from the lexicon: maxDiesel, maxCng, maxPetrol, maxWash, maxChallan; maxDefault otherwise
  const c = String(item.category || '');
  const max = L['max' + c.charAt(0).toUpperCase() + c.slice(1)] ?? L.maxDefault;
  return item.amount > max || item.amount < L.min;
}

// ---------- money, totals and flags ----------

export const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
export const rupees = (n) => (n < 0 ? '-₹' : '₹') + fmt(Math.abs(n));

export function activeEntries(entries) {
  return entries.filter((e) => e.status !== 'deleted');
}

/** The advance the driver holds: the starting advance plus every top-up the owner approved by voice. */
export const advanceOf = (trip) => (trip.advance || 0) + (trip.topup || 0);

export function summarize(trip, entries) {
  const act = activeEntries(entries);
  const byCategory = {};
  let spent = 0;
  for (const e of act) {
    if (!e.amount) continue;
    spent += e.amount;
    byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
  }
  const advance = advanceOf(trip);
  return { spent, advance, balance: advance - spent, byCategory, count: act.length };
}

/**
 * How much diesel this trip should need: route km / the truck's km per litre x the diesel price.
 * The owner sets km/l per truck; the price is the pump price on the route.
 */
export function dieselCheck(trip, entries, lex) {
  const L = lex.limits;
  const km = Number(trip.route_km) || 0;
  if (!km) return null;
  const kmpl = Number(trip.kmpl) || L.kmpl;
  const price = Number(trip.diesel_price) || L.dieselPrice;
  const litres = Math.round(km / kmpl);
  const expected = Math.round((litres * price) / 10) * 10;
  const rows = activeEntries(entries).filter((e) => e.category === 'diesel' && e.amount);
  const claimed = rows.reduce((s, e) => s + e.amount, 0);
  const over = claimed - Math.round(expected * (1 + L.dieselTolerance));
  return { km, kmpl, price, litres, expected, claimed, litresClaimed: Math.round(claimed / price),
    kmCovered: Math.round((claimed / price) * kmpl), pct: expected ? Math.round((claimed / expected) * 100) : 0,
    over: over > 0 ? claimed - expected : 0, lastId: rows.length ? rows[rows.length - 1].id : null };
}

export function computeFlags(trip, stops, entries, lex) {
  const flags = [];
  const act = activeEntries(entries);
  const L = lex.limits;
  const label = (c) => lex.categories[c]?.label || c;
  // Since 15 Nov 2025 a toll paid in cash costs 2x the FASTag fee (UPI 1.25x). A cash toll on a FASTag
  // truck is either a failed tag or a story, and half of it is money lost either way.
  for (const e of act) {
    if (e.category !== 'toll' || !e.amount || e.payment !== 'cash') continue;
    const plaza = (lex.tollPlazas || {})[e.place];
    const at = e.place ? ' at ' + e.place : '';
    if (plaza && e.amount > plaza.fastag * 2) {
      flags.push({ type: 'toll_over', entry_id: e.id, extra: e.amount - plaza.fastag * 2,
        text: `Toll ${rupees(e.amount)} cash${at}: the cash fee there is ${rupees(plaza.fastag * 2)} (FASTag ${rupees(plaza.fastag)} x 2)` });
    } else if (trip.fastag) {
      const fee = plaza ? plaza.fastag : Math.round(e.amount / 2);
      flags.push({ type: 'cash_toll', entry_id: e.id, extra: e.amount - fee,
        text: `Cash toll ${rupees(e.amount)}${at}, but the truck has FASTag: FASTag fee ${rupees(fee)}, so ${rupees(e.amount - fee)} lost to cash` });
    }
  }
  const dc = dieselCheck(trip, entries, lex);
  if (dc && dc.over) {
    flags.push({ type: 'diesel_high', entry_id: dc.lastId, extra: dc.over,
      text: `Diesel ${rupees(dc.claimed)} is more than this trip needs: ${dc.km} km at ${dc.kmpl} km/l is about ${dc.litres} l, ${rupees(dc.expected)} at ₹${dc.price}/l. ${rupees(dc.over)} over` });
  }
  const hamaliByStop = {};
  for (const e of act) if (e.category === 'hamali' && e.amount) {
    const k = e.stop_id ?? 'e' + e.id;
    (hamaliByStop[k] ||= []).push(e);
  }
  for (const list of Object.values(hamaliByStop)) {
    const sum = list.reduce((s, e) => s + e.amount, 0);
    if (sum > L.hamaliPerStop) {
      flags.push({ type: 'hamali_high', entry_id: list[list.length - 1].id, text: `Hamali ${rupees(sum)} at one stop${list[0].place ? ' (' + list[0].place + ')' : ''}, above the ${rupees(L.hamaliPerStop)} limit` });
    }
  }
  const sorted = [...act].filter((e) => e.amount).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  for (let i = 0; i < sorted.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = sorted[j], b = sorted[i];
      if (a.category === b.category && a.amount === b.amount &&
        Math.abs(new Date(b.created_at) - new Date(a.created_at)) <= L.duplicateMinutes * 60000) {
        flags.push({ type: 'duplicate', entry_id: b.id, text: `Possible duplicate: ${label(b.category)} ${rupees(b.amount)} twice within ${L.duplicateMinutes} minutes` });
        break;
      }
    }
  }
  for (const s of stops) {
    if (s.answered === 'not_answered') {
      flags.push({ type: 'not_answered', stop_id: s.id, text: `Stop not answered: ${s.place || 'unknown place'} at ${clock(s.asked_at)}` });
    }
  }
  return flags;
}

export function settlement(trip, entries) {
  const { spent, advance } = summarize(trip, entries);
  return { spent, advance, topup: trip.topup || 0, toReturn: advance - spent };
}

/** The owner's end-of-trip summary, ready to paste into WhatsApp. */
export function tripSummaryText(state, lex) {
  const { trip, entries } = state;
  const flags = state.flags || [];
  const sum = summarize(trip, entries);
  const s = settlement(trip, entries);
  const cats = Object.entries(sum.byCategory).sort((a, b) => b[1] - a[1])
    .map(([c, v]) => `• ${lex.categories[c]?.label || c}: ${rupees(v)}`).join('\n');
  const lost = flags.reduce((t, f) => t + (f.extra || 0), 0);
  return [
    `*SafarBol trip summary*`,
    `${trip.truck} · ${trip.origin} → ${trip.destination} · Driver ${trip.driver}`,
    ``,
    `Spent ${rupees(s.spent)} in ${sum.count} entries:`,
    cats || '• No expenses',
    ``,
    `Advance ${rupees(trip.advance)}${s.topup ? ` + top-up ${rupees(s.topup)}` : ''}`,
    s.toReturn >= 0 ? `Driver returns ${rupees(s.toReturn)}` : `Owner pays driver ${rupees(-s.toReturn)}`,
    flags.length ? `\n⚠ ${flags.length} flag${flags.length > 1 ? 's' : ''}${lost ? ` (${rupees(lost)} at stake)` : ''}:\n${flags.map((f) => '• ' + f.text).join('\n')}` : `\n✓ No flags`,
    trip.driver_confirmed_at ? `\nDriver confirmed by voice at ${clock(trip.driver_confirmed_at)}.` : '',
    `Every entry has the driver's voice clip as its receipt.`,
  ].filter((x) => x !== '').join('\n');
}

export function clock(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
}

// ---------- spoken phrases: text is shown on screen, speech goes to the hi-IN voice ----------

const COUNT_LAT = ['', 'Ek cheez likhi', 'Do cheezein likhi', 'Teen cheezein likhi', 'Chaar cheezein likhi', 'Paanch cheezein likhi', 'Chhe cheezein likhi', 'Saat cheezein likhi', 'Aath cheezein likhi', 'Nau cheezein likhi', 'Das cheezein likhi'];
const COUNT_DEV = ['', 'एक चीज़ लिखी', 'दो चीज़ें लिखीं', 'तीन चीज़ें लिखीं', 'चार चीज़ें लिखीं', 'पांच चीज़ें लिखीं', 'छह चीज़ें लिखीं', 'सात चीज़ें लिखीं', 'आठ चीज़ें लिखीं', 'नौ चीज़ें लिखीं', 'दस चीज़ें लिखीं'];

export const PHRASES_HI = {
  stopAsk: { text: 'Abhi ruke the. Kuch kharcha hua?', speech: 'अभी रुके थे। कुछ खर्चा हुआ?' },
  tollAsk: { text: 'Toll FASTag se gaya ya cash?', speech: 'टोल फास्टैग से गया या कैश?' },
  pumpAsk: { text: 'Diesel kitna dalwaya?', speech: 'डीज़ल कितना डलवाया?' },
  wakeAsk: { text: 'Haan, boliye. Kya kharcha hua?', speech: 'हाँ, बोलिए। क्या खर्चा हुआ?' },
  again: { text: 'Kuch kharcha hua tha? Bata dijiye.', speech: 'कुछ खर्चा हुआ था? बता दीजिए।' },
  ok: { text: 'Theek hai.', speech: 'ठीक है।' },
  fastagOk: { text: 'Theek hai, FASTag se gaya.', speech: 'ठीक है, फास्टैग से गया।' },
  onlyAmount: { text: 'Sirf rakam boliye.', speech: 'सिर्फ़ रकम बोलिए।' },
  voiceNote: { text: 'Samajh nahi aaya. Awaaz save kar li, owner sun lenge.', speech: 'समझ नहीं आया। आवाज़ सेव कर ली, ओनर सुन लेंगे।' },
  whatToChange: { text: 'Kya badalna hai?', speech: 'क्या बदलना है?' },
  notChanged: { text: 'Kuch nahi badla.', speech: 'कुछ नहीं बदला।' },
  deleted: { text: 'Hata diya.', speech: 'हटा दिया।' },
  kept: { text: 'Theek hai, rehne diya.', speech: 'ठीक है, रहने दिया।' },
  nothingToDelete: { text: 'Koi entry nahi hai.', speech: 'कोई एंट्री नहीं है।' },
  offline: { text: 'Network nahi hai, awaaz save kar li.', speech: 'नेटवर्क नहीं है, आवाज़ सेव कर ली।' },
  sentToOwner: { text: 'Theek hai. Owner ko bhej diya.', speech: 'ठीक है। ओनर को भेज दिया।' },
  notUnderstood: { text: 'Samajh nahi aaya. Phir se boliye.', speech: 'समझ नहीं आया। फिर से बोलिए।' },
  askRequest: { text: 'Kitne paise chahiye?', speech: 'कितने पैसे चाहिए?' },
  requestFailed: { text: 'Network nahi hai. Thodi der mein phir boliye.', speech: 'नेटवर्क नहीं है। थोड़ी देर में फिर बोलिए।' },
  requestDeclined: { text: 'Owner ne abhi paise nahi bheje. Unse baat kar lijiye.', speech: 'ओनर ने अभी पैसे नहीं भेजे। उनसे बात कर लीजिए।' },
  help: { text: 'Kharcha boliye, jaise "hamali 800". "Galat" bolkar sudhaariye. "Kitna bacha" poochiye. Paise chahiye to "owner se paise maango". Aakhir mein "trip khatam".',
    speech: 'खर्चा बोलिए, जैसे हमाली 800। गलत बोलकर सुधारिए। कितना बचा, पूछिए। पैसे चाहिए तो बोलिए, ओनर से पैसे मांगो। आखिर में बोलिए, ट्रिप खत्म।' },
};
export const PHRASES = PHRASES_HI;

// Kannada: text is what the screen shows (Latin, the way drivers type on WhatsApp), speech is Kannada script.
export const PHRASES_KN = {
  stopAsk: { text: 'Eega nillisidri. Enaadru kharchu aaytaa?', speech: 'ಈಗ ನಿಲ್ಲಿಸಿದ್ರಿ. ಏನಾದ್ರೂ ಖರ್ಚು ಆಯ್ತಾ?' },
  tollAsk: { text: 'Toll FASTag-inda hoytaa, illa cash kottraa?', speech: 'ಟೋಲ್ ಫಾಸ್ಟ್ಯಾಗ್‌ನಿಂದ ಹೋಯ್ತಾ, ಇಲ್ಲ ಕ್ಯಾಶ್ ಕೊಟ್ರಾ?' },
  pumpAsk: { text: 'Diesel eshtu haakisidri?', speech: 'ಡೀಸೆಲ್ ಎಷ್ಟು ಹಾಕಿಸಿದ್ರಿ?' },
  wakeAsk: { text: 'Heli. Enu kharchu aaytu?', speech: 'ಹೇಳಿ. ಏನು ಖರ್ಚು ಆಯ್ತು?' },
  again: { text: 'Enaadru kharchu aagittaa? Heli.', speech: 'ಏನಾದ್ರೂ ಖರ್ಚು ಆಗಿತ್ತಾ? ಹೇಳಿ.' },
  ok: { text: 'Sari.', speech: 'ಸರಿ.' },
  fastagOk: { text: 'Sari, FASTag-inda hoytu.', speech: 'ಸರಿ, ಫಾಸ್ಟ್ಯಾಗ್‌ನಿಂದ ಹೋಯ್ತು.' },
  onlyAmount: { text: 'Eshtu anta maatra heli.', speech: 'ಎಷ್ಟು ಅಂತ ಮಾತ್ರ ಹೇಳಿ.' },
  voiceNote: { text: 'Artha aaglilla. Dhwani ulisiddini, owner keltaare.', speech: 'ಅರ್ಥ ಆಗ್ಲಿಲ್ಲ. ಧ್ವನಿ ಉಳಿಸಿದ್ದೀನಿ, ಓನರ್ ಕೇಳ್ತಾರೆ.' },
  whatToChange: { text: 'Enu badalaayisabeku?', speech: 'ಏನು ಬದಲಾಯಿಸಬೇಕು?' },
  notChanged: { text: 'Enoo badalaagilla.', speech: 'ಏನೂ ಬದಲಾಗಿಲ್ಲ.' },
  deleted: { text: 'Tegedu haakide.', speech: 'ತೆಗೆದು ಹಾಕಿದೆ.' },
  kept: { text: 'Sari, haage ittiddini.', speech: 'ಸರಿ, ಹಾಗೇ ಇಟ್ಟಿದ್ದೀನಿ.' },
  nothingToDelete: { text: 'Yaava entry-noo illa.', speech: 'ಯಾವ ಎಂಟ್ರಿನೂ ಇಲ್ಲ.' },
  offline: { text: 'Network illa, dhwani ulisiddini.', speech: 'ನೆಟ್‌ವರ್ಕ್ ಇಲ್ಲ, ಧ್ವನಿ ಉಳಿಸಿದ್ದೀನಿ.' },
  sentToOwner: { text: 'Sari. Owner-ge kaliside.', speech: 'ಸರಿ. ಓನರ್‌ಗೆ ಕಳಿಸಿದೆ.' },
  notUnderstood: { text: 'Artha aaglilla. Matte heli.', speech: 'ಅರ್ಥ ಆಗ್ಲಿಲ್ಲ. ಮತ್ತೆ ಹೇಳಿ.' },
  askRequest: { text: 'Eshtu duddu beku?', speech: 'ಎಷ್ಟು ದುಡ್ಡು ಬೇಕು?' },
  requestFailed: { text: 'Network illa. Swalpa hottu bittu matte heli.', speech: 'ನೆಟ್‌ವರ್ಕ್ ಇಲ್ಲ. ಸ್ವಲ್ಪ ಹೊತ್ತು ಬಿಟ್ಟು ಮತ್ತೆ ಹೇಳಿ.' },
  requestDeclined: { text: 'Owner eega duddu kalisilla. Avara jothe maatadi.', speech: 'ಓನರ್ ಈಗ ದುಡ್ಡು ಕಳಿಸಿಲ್ಲ. ಅವರ ಜೊತೆ ಮಾತಾಡಿ.' },
  help: { text: 'Kharchu heli, "hamali 800" haage. "Tappu" andre sari maadteeni. "Eshtu ulidide" kelabahudu. "Duddu beku" andre owner-ge request. Kone-ge "trip mugitu".',
    speech: 'ಖರ್ಚು ಹೇಳಿ, ಹಮಾಲಿ 800 ಹಾಗೆ. ತಪ್ಪು ಅಂದ್ರೆ ಸರಿ ಮಾಡ್ತೀನಿ. ಎಷ್ಟು ಉಳಿದಿದೆ ಅಂತ ಕೇಳಬಹುದು. ದುಡ್ಡು ಬೇಕು ಅಂದ್ರೆ ಓನರ್‌ಗೆ ರಿಕ್ವೆಸ್ಟ್. ಕೊನೆಗೆ, ಟ್ರಿಪ್ ಮುಗಿತು.' },
};

// English, for drivers and visitors who prefer it: the screen text and the speech are the same.
const en1 = (text) => ({ text, speech: text });
export const PHRASES_EN = {
  stopAsk: en1('You just stopped. Did you spend anything?'),
  tollAsk: en1('Toll: FASTag or cash?'),
  pumpAsk: en1('How much diesel did you fill?'),
  wakeAsk: en1('Yes, tell me. What did you spend?'),
  again: en1('Did you spend anything? Tell me.'),
  ok: en1('Okay.'),
  fastagOk: en1('Okay, paid by FASTag.'),
  onlyAmount: en1('Just say the amount.'),
  voiceNote: en1("I didn't get that. I saved your voice for the owner."),
  whatToChange: en1('What should I change?'),
  notChanged: en1('Nothing changed.'),
  deleted: en1('Deleted.'),
  kept: en1('Okay, I kept it.'),
  nothingToDelete: en1('There is no entry yet.'),
  offline: en1('No network. I saved your voice.'),
  sentToOwner: en1('Done. Sent to the owner.'),
  notUnderstood: en1("I didn't get that. Please say it again."),
  askRequest: en1('How much money do you need?'),
  requestFailed: en1('No network. Try again in a little while.'),
  requestDeclined: en1("The owner hasn't sent money yet. Please call them."),
  help: en1("Say what you spent, like loading 800. Say wrong to fix it, how much is left for your balance, ask owner for 3000 for money, and end trip to settle."),
};

export const LANGS = { hi: { rec: 'hi-IN', tts: 'hi-IN', name: 'हिंदी' }, kn: { rec: 'kn-IN', tts: 'kn-IN', name: 'ಕನ್ನಡ' }, en: { rec: 'en-IN', tts: 'en-IN', name: 'English' } };
export const phrasesFor = (lang) => (lang === 'kn' ? PHRASES_KN : lang === 'en' ? PHRASES_EN : PHRASES_HI);

const catHi = (c, lex) => lex.categories[c]?.hi || c;
const catKn = (c, lex) => lex.categories[c]?.kn || catHi(c, lex);
const catLat = (c, lex) => lex.categories[c]?.label || c;
const kn = (lang) => lang === 'kn';
const en = (lang) => lang === 'en';
const CAT_EN = { hamali: 'loading', kanta: 'weighbridge', diesel: 'diesel', toll: 'toll', khana: 'food', puncture: 'puncture', parking: 'parking', repair: 'repair', checkpost: 'check-post',
  cng: 'CNG', petrol: 'petrol', wash: 'vehicle wash', challan: 'challan', other: 'other' };
const lower = (s) => (s === s.toUpperCase() ? s : s.toLowerCase()); // "CNG" stays in capitals
const catEn = (c) => CAT_EN[c] || c;

function itemWords(items, lex, lang) {
  if (en(lang)) {
    const t = items.map((i) => `${catEn(i.category)} ${fmt(i.amount)}${i.payment === 'cash' ? ' cash' : ''}`).join(', ');
    return { text: t, speech: t };
  }
  return {
    text: items.map((i) => `${lower(catLat(i.category, lex))} ${fmt(i.amount)}${i.payment === 'cash' ? ' cash' : ''}`).join(', '),
    speech: items.map((i) => `${kn(lang) ? catKn(i.category, lex) : catHi(i.category, lex)} ${fmt(i.amount)}${i.payment === 'cash' ? (kn(lang) ? ' ಕ್ಯಾಶ್' : ' कैश') : ''}`).join(', '),
  };
}

export function phraseSaved(items, lex, more = true, lang = 'hi') {
  const w = itemWords(items, lex, lang);
  if (en(lang)) return en1(`Saved: ${w.text}.${more ? ' Anything else?' : ''}`);
  if (kn(lang)) return { text: `Baredukonde: ${w.text}.${more ? ' Innenaadru?' : ''}`, speech: `ಬರೆದುಕೊಂಡೆ: ${w.speech}.${more ? ' ಇನ್ನೇನಾದ್ರೂ?' : ''}` };
  return {
    text: `Likh liya: ${w.text}.${more ? ' Aur kuch?' : ''}`,
    speech: `लिख लिया: ${w.speech}।${more ? ' और कुछ?' : ''}`,
  };
}

export function phraseSummary(count, balance, lang = 'hi') {
  if (en(lang)) return en1(`${count} ${count === 1 ? 'expense' : 'expenses'} saved. ${fmt(balance)} left in the advance.`);
  if (kn(lang)) return { text: `${count} kharchu barede. Advance-nalli ${fmt(balance)} ulidide.`, speech: `${count} ಖರ್ಚು ಬರೆದೆ. ಅಡ್ವಾನ್ಸ್‌ನಲ್ಲಿ ${fmt(balance)} ಉಳಿದಿದೆ.` };
  const lat = COUNT_LAT[count] || `${count} cheezein likhi`;
  const dev = COUNT_DEV[count] || `${count} चीज़ें लिखीं`;
  return { text: `${lat}. Advance mein ${fmt(balance)} bache.`, speech: `${dev}। एडवांस में ${fmt(balance)} बचे।` };
}

export function phraseAskAmount(category, lex, lang = 'hi') {
  if (en(lang)) return en1(`How much for ${catEn(category)}?`);
  if (kn(lang)) return { text: `${catLat(category, lex)}: eshtu kottri?`, speech: `${catKn(category, lex)}: ಎಷ್ಟು ಕೊಟ್ರಿ?` };
  return { text: `${catLat(category, lex)} ka kitna diya?`, speech: `${catHi(category, lex)} का कितना दिया?` };
}

export function phraseConfirmAmount(amount, lang = 'hi') {
  if (en(lang)) return en1(`${fmt(amount)}? Are you sure?`);
  if (kn(lang)) return { text: `${fmt(amount)}? Pakka-na?`, speech: `${fmt(amount)}? ಪಕ್ಕಾ ನಾ?` };
  return { text: `${fmt(amount)}? Pakka?`, speech: `${fmt(amount)}? पक्का?` };
}

export function phraseChoose(options, lang = 'hi') {
  if (en(lang)) return en1(`${fmt(options[0])} or ${fmt(options[1])}?`);
  if (kn(lang)) return { text: `${fmt(options[0])} athavaa ${fmt(options[1])}?`, speech: `${fmt(options[0])} ಅಥವಾ ${fmt(options[1])}?` };
  return { text: `${fmt(options[0])} ya ${fmt(options[1])}?`, speech: `${fmt(options[0])} या ${fmt(options[1])}?` };
}

export function phraseChanged(item, lex, lang = 'hi') {
  if (en(lang)) return en1(`Changed to ${catEn(item.category)} ${fmt(item.amount)}.`);
  if (kn(lang)) return { text: `${catLat(item.category, lex)} ${fmt(item.amount)} maadide.`, speech: `${catKn(item.category, lex)} ${fmt(item.amount)} ಮಾಡಿದೆ.` };
  return { text: `${catLat(item.category, lex)} ${fmt(item.amount)} kar diya.`, speech: `${catHi(item.category, lex)} ${fmt(item.amount)} कर दिया।` };
}

export function phraseAskDelete(entry, lex, lang = 'hi') {
  if (en(lang)) return en1(`Delete ${catEn(entry.category)} ${fmt(entry.amount)}?`);
  if (kn(lang)) return { text: `${catLat(entry.category, lex)} ${fmt(entry.amount)} tegedu haakalaa?`, speech: `${catKn(entry.category, lex)} ${fmt(entry.amount)} ತೆಗೆದು ಹಾಕಲಾ?` };
  return { text: `${catLat(entry.category, lex)} ${fmt(entry.amount)} hataun?`, speech: `${catHi(entry.category, lex)} ${fmt(entry.amount)} हटाऊं?` };
}

export function phraseBalance(balance, lang = 'hi') {
  if (en(lang)) return en1(`${fmt(balance)} left in the advance.`);
  if (kn(lang)) return { text: `Advance-nalli ${fmt(balance)} ulidide.`, speech: `ಅಡ್ವಾನ್ಸ್‌ನಲ್ಲಿ ${fmt(balance)} ಉಳಿದಿದೆ.` };
  return { text: `Advance mein ${fmt(balance)} bache.`, speech: `एडवांस में ${fmt(balance)} बचे।` };
}

export function phraseToday(spent, lang = 'hi') {
  if (en(lang)) return en1(`You spent ${fmt(spent)} today.`);
  if (kn(lang)) return { text: `Ivattina kharchu ${fmt(spent)}.`, speech: `ಇವತ್ತಿನ ಖರ್ಚು ${fmt(spent)}.` };
  return { text: `Aaj ka kharcha ${fmt(spent)}.`, speech: `आज का खर्चा ${fmt(spent)}।` };
}

export function phraseSettlement(s, lang = 'hi') {
  if (en(lang)) {
    const tail = s.toReturn >= 0 ? `${fmt(s.toReturn)} goes back to the owner.` : `The owner owes you ${fmt(-s.toReturn)}.`;
    return en1(`Total spent ${fmt(s.spent)}. Advance ${fmt(s.advance)}. ${tail} Is that right?`);
  }
  if (kn(lang)) {
    const tail = s.toReturn >= 0
      ? { text: `${fmt(s.toReturn)} owner-ge vaapas.`, speech: `${fmt(s.toReturn)} ಓನರ್‌ಗೆ ವಾಪಸ್.` }
      : { text: `Owner innoo ${fmt(-s.toReturn)} kodabeku.`, speech: `ಓನರ್ ಇನ್ನೂ ${fmt(-s.toReturn)} ಕೊಡಬೇಕು.` };
    return {
      text: `Ottu kharchu ${fmt(s.spent)}. Advance ${fmt(s.advance)}. ${tail.text} Sari-naa?`,
      speech: `ಒಟ್ಟು ಖರ್ಚು ${fmt(s.spent)}. ಅಡ್ವಾನ್ಸ್ ${fmt(s.advance)}. ${tail.speech} ಸರಿನಾ?`,
    };
  }
  const tail = s.toReturn >= 0
    ? { text: `${fmt(s.toReturn)} owner ko wapas.`, speech: `${fmt(s.toReturn)} ओनर को वापस।` }
    : { text: `Owner ko ${fmt(-s.toReturn)} aur dene hain.`, speech: `ओनर को ${fmt(-s.toReturn)} और देने हैं।` };
  return {
    text: `Kul kharcha ${fmt(s.spent)}. Advance ${fmt(s.advance)}. ${tail.text} Sahi hai?`,
    speech: `कुल खर्चा ${fmt(s.spent)}। एडवांस ${fmt(s.advance)}। ${tail.speech} सही है?`,
  };
}

export function phraseRequestSent(amount, lang = 'hi') {
  if (en(lang)) return en1(`Asked the owner for ${fmt(amount)}. I'll tell you when it's approved.`);
  if (kn(lang)) return { text: `Owner-ge ${fmt(amount)} request kaliside. Okay aadre heltini.`, speech: `ಓನರ್‌ಗೆ ${fmt(amount)} ರಿಕ್ವೆಸ್ಟ್ ಕಳಿಸಿದೆ. ಓಕೆ ಆದ್ರೆ ಹೇಳ್ತೀನಿ.` };
  return { text: `Owner ko ${fmt(amount)} ki maang bhej di. Manzoor hote hi bataunga.`, speech: `ओनर को ${fmt(amount)} की मांग भेज दी। मंज़ूर होते ही बताऊंगा।` };
}

export function phraseRequestApproved(amount, balance, lang = 'hi') {
  if (en(lang)) return en1(`The owner sent ${fmt(amount)}. ${fmt(balance)} left in the advance.`);
  if (kn(lang)) return { text: `Owner ${fmt(amount)} kalisidru. Advance-nalli ${fmt(balance)} ulidide.`, speech: `ಓನರ್ ${fmt(amount)} ಕಳಿಸಿದ್ರು. ಅಡ್ವಾನ್ಸ್‌ನಲ್ಲಿ ${fmt(balance)} ಉಳಿದಿದೆ.` };
  return { text: `Owner ne ${fmt(amount)} bhej diye. Advance mein ${fmt(balance)} bache.`, speech: `ओनर ने ${fmt(amount)} भेज दिए। एडवांस में ${fmt(balance)} बचे।` };
}

/** A UPI payment link (NPCI deep-link format). Opens GPay / PhonePe / Paytm on a phone with the amount filled in. */
export function upiLink({ vpa, name, amount, note }) {
  const q = new URLSearchParams({ pa: vpa, pn: name || '', am: String(amount), cu: 'INR', tn: note || 'SafarBol' });
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

// ---------- questions (owner, and the driver after the wake word) ----------

const FUELS = ['diesel', 'cng', 'petrol'];

export function answerQuestion(question, state, lex) {
  const p = parseUtterance(question, lex);
  const english = /[a-z]/.test(p.norm) && !isDev(p.norm) && /\b(what|which|how|biggest|largest|total|spent|balance|left|flags?|show|much)\b/.test(p.norm);
  const act = activeEntries(state.entries).filter((e) => e.amount);
  const sum = summarize(state.trip, state.entries);
  const out = (text, speech, highlight = [], lang = english ? 'en-IN' : 'hi-IN') => ({ text, speech: english ? text : speech, highlight, lang });

  if (p.has.biggest) {
    if (!act.length) return out('No expenses yet.', 'अभी कोई खर्चा नहीं है।');
    const top = act.reduce((a, b) => (b.amount > a.amount ? b : a));
    return out(`Biggest expense: ${catLat(top.category, lex)} ${rupees(top.amount)}${top.place ? ', ' + top.place : ''}.`,
      `सबसे बड़ा खर्चा: ${catHi(top.category, lex)} ${fmt(top.amount)}${top.place ? ', ' + top.place : ''}।`, [top.id]);
  }
  if (p.has.flags) {
    const flags = state.flags || [];
    if (!flags.length) return out('No flags. Everything looks fine.', 'कोई गड़बड़ नहीं है।');
    const ids = flags.map((f) => f.entry_id).filter(Boolean);
    return out(`${flags.length} flag${flags.length > 1 ? 's' : ''}. First: ${flags[0].text}.`,
      `${flags.length} गड़बड़ मिली। पहली: ${flags[0].text}।`, ids);
  }
  const cats = [...new Set(p.items.map((i) => i.category))];
  if (cats.length) {
    const c = cats[0];
    const rows = act.filter((e) => e.category === c);
    const total = rows.reduce((s, e) => s + e.amount, 0);
    // "fuel kitna?" on a CNG cab or a petrol auto: answer with the fuel it actually takes
    const fuelRows = FUELS.includes(c) && !rows.length ? act.filter((e) => FUELS.includes(e.category)) : [];
    if (fuelRows.length) {
      const by = FUELS.map((f) => [f, fuelRows.filter((e) => e.category === f).reduce((s, e) => s + e.amount, 0)]).filter(([, v]) => v);
      const all = fuelRows.reduce((s, e) => s + e.amount, 0);
      return out(`Fuel: ${rupees(all)} in ${fuelRows.length} entr${fuelRows.length === 1 ? 'y' : 'ies'} (${by.map(([f, v]) => `${catLat(f, lex)} ${rupees(v)}`).join(', ')}).`,
        `${by.map(([f, v]) => `${catHi(f, lex)} पर ${fmt(v)}`).join(', ')} खर्च हुए।`, fuelRows.map((e) => e.id));
    }
    const dc = c === 'diesel' ? dieselCheck(state.trip, state.entries, lex) : null;
    if (dc) {
      return out(`Diesel: ${rupees(total)} in ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}. This trip needs about ${rupees(dc.expected)} (${dc.km} km at ${dc.kmpl} km/l)${dc.over ? `: ${rupees(dc.over)} over` : ''}.`,
        `डीज़ल पर ${fmt(total)} खर्च हुए। इस ट्रिप में लगभग ${fmt(dc.expected)} लगना चाहिए।${dc.over ? ` ${fmt(dc.over)} ज़्यादा है।` : ''}`, rows.map((e) => e.id));
    }
    return out(`${catLat(c, lex)}: ${rupees(total)} in ${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}.`,
      `${catHi(c, lex)} पर ${fmt(total)} खर्च हुए।`, rows.map((e) => e.id));
  }
  if (p.has.remaining && !p.has.today) {
    return out(`Advance left: ${rupees(sum.balance)} of ${rupees(state.trip.advance)}.`, `एडवांस में ${fmt(sum.balance)} बचे।`);
  }
  if (p.has.today || p.has.remaining || /mh|kharch|खर्च/.test(p.norm)) {
    const today = new Date().toDateString();
    const rows = act.filter((e) => new Date(e.created_at).toDateString() === today);
    const total = rows.reduce((s, e) => s + e.amount, 0);
    return out(`Spent today: ${rupees(total)} in ${rows.length} entries. Advance left: ${rupees(sum.balance)}.`,
      `आज का खर्चा ${fmt(total)}। एडवांस में ${fmt(sum.balance)} बचे।`, rows.map((e) => e.id));
  }
  return out("Sorry, I didn't get that. Try: biggest expense, total today, or flags.",
    'माफ़ कीजिए, समझ नहीं आया। पूछिए: सबसे बड़ा खर्चा कौन सा?');
}

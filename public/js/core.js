// SafarBol core: parsing, flags, totals and spoken phrases.
// Pure functions only, shared by the browser (driver + owner screens) and the Node server.

// ---------- text normalisation ----------

const DEV_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };

export function normalize(text) {
  let t = String(text || '').toLowerCase();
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
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};
const VOWELS = { 'अ': 'a', 'आ': 'a', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऋ': 'ri', 'ऑ': 'o' };
const MATRAS = { 'ा': 'a', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ृ': 'ri', 'ॉ': 'o', 'ॅ': 'e' };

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
  'का की के को में मैं पे पर से हुआ हुई हुए गया गई लिया लगा लगे और है हैं था थी थे दिया दिए दी ने ये यह वो वह भी तो अभी किया करो कर').split(' '));

const indexCache = new WeakMap();

export function buildIndex(lex) {
  if (indexCache.has(lex)) return indexCache.get(lex);
  const word2cat = new Map();
  const latinWords = [];
  const phrases = []; // multi-word synonyms, joined into one token before parsing
  for (const [cat, info] of Object.entries(lex.categories)) {
    for (const w of info.words) {
      const n = normalize(w);
      if (n.includes(' ')) phrases.push([n, n.replace(/ /g, '')]);
      const joined = n.replace(/ /g, '');
      word2cat.set(joined, cat);
      if (!isDev(joined) && joined.length >= 4) latinWords.push([joined, cat]);
      if (isDev(joined)) word2cat.set(transliterate(joined), cat);
    }
  }
  const controls = {};
  for (const [k, list] of Object.entries(lex.controls)) controls[k] = list.map(normalize);
  const n = lex.numbers;
  const numWords = new Set([...Object.keys(n.units), ...Object.keys(n.ambiguousUnits), ...Object.keys(n.multipliers),
    ...Object.keys(n.fractions), ...Object.keys(n.prefixes), 'k']);
  const idx = { word2cat, latinWords, phrases, controls, numWords, fillers: new Set(lex.fillers.map(normalize)),
    wake: lex.wakeWords.map(normalize).sort((a, b) => b.length - a.length) };
  indexCache.set(lex, idx);
  return idx;
}

function hasPhrase(padded, list) {
  return list.some((p) => padded.includes(' ' + p + ' '));
}

// ---------- numbers ----------

function numberAt(tokens, i, lex) {
  const N = lex.numbers;
  const mult = (t) => N.multipliers[t] ?? (t === 'k' ? 1000 : undefined);
  const isNumTok = (t) => t != null && (/^\d+(\.\d+)?$/.test(t) || N.units[t] != null || N.fractions[t] != null ||
    mult(t) != null || (N.ambiguousUnits[t] != null));
  let j = i, total = 0, cur = 0, prefix = 0, any = false;
  while (j < tokens.length) {
    const t = tokens[j];
    const nxt = tokens[j + 1];
    if (N.prefixes[t] != null && isNumTok(nxt)) { prefix = N.prefixes[t]; j++; continue; }
    if (N.fractions[t] != null) { if (cur > 0) break; cur = N.fractions[t]; any = true; j++; continue; }
    if (/^\d+(\.\d+)?$/.test(t)) { if (cur > 0) break; cur = Number(t); any = true; j++; continue; }
    const unit = N.units[t] ?? (N.ambiguousUnits[t] != null && mult(nxt) != null ? N.ambiguousUnits[t] : undefined);
    if (unit != null) {
      if (cur > 0 && !(cur >= 20 && cur % 10 === 0 && unit < 10)) break; // "twenty five" ok, "800 150" not
      cur += unit; any = true; j++; continue;
    }
    const m = mult(t);
    if (m != null && (any || prefix)) {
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
    if (idx.fillers.has(t)) { i++; continue; }
    const num = numberAt(tokens, i, lex);
    if (num) { seq.push({ t: 'num', v: num.value }); i += num.len; continue; }
    const cat = wakeTokens.has(t) ? null : categoryOf(t, idx, controlWords);
    if (cat) {
      if (!(seq.length && seq[seq.length - 1].t === 'cat' && seq[seq.length - 1].v === cat)) seq.push({ t: 'cat', v: cat });
    } else if (!STOPWORDS.has(t) && !controlWords.has(t) && !wakeTokens.has(t) && !idx.numWords.has(t)) {
      unknown.push(t);
    }
    i++;
  }

  const items = [];
  const bare = [];
  for (let i = 0; i < seq.length;) {
    const a = seq[i], b = seq[i + 1], c = seq[i + 2];
    if (a.t === 'cat' && b && b.t === 'num') { items.push({ category: a.v, amount: b.v }); i += 2; }
    else if (a.t === 'num' && b && b.t === 'cat' && !(c && c.t === 'num')) { items.push({ category: b.v, amount: a.v }); i += 2; }
    else if (a.t === 'cat') { items.push({ category: a.v, amount: null }); i++; }
    else { bare.push(a.v); i++; }
  }
  for (const it of items) {
    if (it.category === 'toll') it.payment = has.cash ? 'cash' : has.fastag ? 'fastag' : null;
  }
  // "pichhli entry hatao" is a command, not a check-post expense
  const command = has.delete || has.remaining || has.endTrip || has.biggest || has.flags || (has.today && !items.some((x) => x.amount != null));
  return {
    text: String(text || '').trim(), norm, items: command ? [] : items, bare: command ? [] : bare, unknown, has, wake, afterWake,
  };
}

function categoryOf(t, idx, controlWords) {
  if (idx.word2cat.has(t)) return idx.word2cat.get(t);
  const lat = isDev(t) ? transliterate(t) : t;
  if (idx.word2cat.has(lat)) return idx.word2cat.get(lat);
  if (lat.length < 4 || controlWords.has(t) || STOPWORDS.has(t) || idx.numWords.has(t)) return null;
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
    for (const amount of p.bare) items.push({ category: 'other', amount, note: p.unknown.join(' ') || null });
  }
  if (contextCategory === 'toll') for (const it of items) if (it.category === 'toll' && !it.payment) it.payment = 'cash';
  return items;
}

export function isUnusual(item, lex) {
  if (item.amount == null) return false;
  const L = lex.limits;
  const max = item.category === 'diesel' ? L.maxDiesel : L.maxDefault;
  return item.amount > max || item.amount < L.min;
}

// ---------- money, totals and flags ----------

export const fmt = (n) => Number(n || 0).toLocaleString('en-IN');
export const rupees = (n) => (n < 0 ? '-₹' : '₹') + fmt(Math.abs(n));

export function activeEntries(entries) {
  return entries.filter((e) => e.status !== 'deleted');
}

export function summarize(trip, entries) {
  const act = activeEntries(entries);
  const byCategory = {};
  let spent = 0;
  for (const e of act) {
    if (!e.amount) continue;
    spent += e.amount;
    byCategory[e.category] = (byCategory[e.category] || 0) + e.amount;
  }
  return { spent, balance: trip.advance - spent, byCategory, count: act.length };
}

export function computeFlags(trip, stops, entries, lex) {
  const flags = [];
  const act = activeEntries(entries);
  const L = lex.limits;
  const label = (c) => lex.categories[c]?.label || c;
  for (const e of act) {
    if (e.category === 'toll' && e.payment === 'cash' && trip.fastag) {
      flags.push({ type: 'cash_toll', entry_id: e.id, text: `Cash toll ${rupees(e.amount)}${e.place ? ' at ' + e.place : ''}, but FASTag is active` });
    }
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
  const { spent } = summarize(trip, entries);
  return { spent, advance: trip.advance, toReturn: trip.advance - spent };
}

export function clock(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
}

// ---------- spoken phrases: text is shown on screen, speech goes to the hi-IN voice ----------

const COUNT_LAT = ['', 'Ek cheez likhi', 'Do cheezein likhi', 'Teen cheezein likhi', 'Chaar cheezein likhi', 'Paanch cheezein likhi', 'Chhe cheezein likhi', 'Saat cheezein likhi', 'Aath cheezein likhi', 'Nau cheezein likhi', 'Das cheezein likhi'];
const COUNT_DEV = ['', 'एक चीज़ लिखी', 'दो चीज़ें लिखीं', 'तीन चीज़ें लिखीं', 'चार चीज़ें लिखीं', 'पांच चीज़ें लिखीं', 'छह चीज़ें लिखीं', 'सात चीज़ें लिखीं', 'आठ चीज़ें लिखीं', 'नौ चीज़ें लिखीं', 'दस चीज़ें लिखीं'];

export const PHRASES = {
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
};

const catHi = (c, lex) => lex.categories[c]?.hi || c;
const catLat = (c, lex) => lex.categories[c]?.label || c;

function itemWords(items, lex) {
  return {
    text: items.map((i) => `${catLat(i.category, lex).toLowerCase()} ${fmt(i.amount)}${i.payment === 'cash' ? ' cash' : ''}`).join(', '),
    speech: items.map((i) => `${catHi(i.category, lex)} ${fmt(i.amount)}${i.payment === 'cash' ? ' कैश' : ''}`).join(', '),
  };
}

export function phraseSaved(items, lex, more = true) {
  const w = itemWords(items, lex);
  return {
    text: `Likh liya: ${w.text}.${more ? ' Aur kuch?' : ''}`,
    speech: `लिख लिया: ${w.speech}।${more ? ' और कुछ?' : ''}`,
  };
}

export function phraseSummary(count, balance) {
  const lat = COUNT_LAT[count] || `${count} cheezein likhi`;
  const dev = COUNT_DEV[count] || `${count} चीज़ें लिखीं`;
  return { text: `${lat}. Advance mein ${fmt(balance)} bache.`, speech: `${dev}। एडवांस में ${fmt(balance)} बचे।` };
}

export function phraseAskAmount(category, lex) {
  return { text: `${catLat(category, lex)} ka kitna diya?`, speech: `${catHi(category, lex)} का कितना दिया?` };
}

export function phraseConfirmAmount(amount) {
  return { text: `${fmt(amount)}? Pakka?`, speech: `${fmt(amount)}? पक्का?` };
}

export function phraseChoose(options) {
  return { text: `${fmt(options[0])} ya ${fmt(options[1])}?`, speech: `${fmt(options[0])} या ${fmt(options[1])}?` };
}

export function phraseChanged(item, lex) {
  return { text: `${catLat(item.category, lex)} ${fmt(item.amount)} kar diya.`, speech: `${catHi(item.category, lex)} ${fmt(item.amount)} कर दिया।` };
}

export function phraseAskDelete(entry, lex) {
  return { text: `${catLat(entry.category, lex)} ${fmt(entry.amount)} hataun?`, speech: `${catHi(entry.category, lex)} ${fmt(entry.amount)} हटाऊं?` };
}

export function phraseBalance(balance) {
  return { text: `Advance mein ${fmt(balance)} bache.`, speech: `एडवांस में ${fmt(balance)} बचे।` };
}

export function phraseToday(spent) {
  return { text: `Aaj ka kharcha ${fmt(spent)}.`, speech: `आज का खर्चा ${fmt(spent)}।` };
}

export function phraseSettlement(s) {
  const tail = s.toReturn >= 0
    ? { text: `${fmt(s.toReturn)} owner ko wapas.`, speech: `${fmt(s.toReturn)} ओनर को वापस।` }
    : { text: `Owner ko ${fmt(-s.toReturn)} aur dene hain.`, speech: `ओनर को ${fmt(-s.toReturn)} और देने हैं।` };
  return {
    text: `Kul kharcha ${fmt(s.spent)}. Advance ${fmt(s.advance)}. ${tail.text} Sahi hai?`,
    speech: `कुल खर्चा ${fmt(s.spent)}। एडवांस ${fmt(s.advance)}। ${tail.speech} सही है?`,
  };
}

// ---------- questions (owner, and the driver after the wake word) ----------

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

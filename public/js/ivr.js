// SafarBol over an ordinary phone call (IVR). Works on any phone, including feature phones.
// Speech first; the keypad is always there as a fallback (noisy cabin, strong accent, no data).
//
// Pure state machine shared by the server (real calls via Twilio webhooks) and the browser
// (the phone simulator). It never touches storage: it returns `actions` for the caller to run.
//
//   ivrTurn(session, input, ctx) -> { session, say, gather, hangup, actions }
//   input: { start, speech: [alternative texts], digits: '350' | '*' | '#', silence }
//   ctx:   { driver, balance, settlement: {spent, advance, toReturn}, spentToday }

import {
  bestOfAlternatives, resolveItems, isUnusual, fmt, PHRASES,
  phraseSaved, phraseSummary, phraseBalance, phraseToday, phraseSettlement, phraseChanged, phraseAskAmount, phraseConfirmAmount,
} from './core.js';

export const KEYPAD = { 1: 'hamali', 2: 'kanta', 3: 'diesel', 4: 'toll', 5: 'khana', 6: 'puncture', 7: 'parking', 8: 'repair', 9: 'checkpost', 0: 'other' };

const join = (...ps) => ({ text: ps.map((p) => p.text).join(' '), speech: ps.map((p) => p.speech).join(' ') });
const catLat = (c, lex) => lex.categories[c]?.label || c;
const catHi = (c, lex) => lex.categories[c]?.hi || c;

export const CALL = {
  greet: (driver) => ({ text: `Namaste ${driver} ji, SafarBol. Kya kharcha hua? Boliye, ya keypad ke liye star dabaiye.`,
    speech: `नमस्ते ${driver} जी, सफ़रबोल। क्या खर्चा हुआ? बोलिए, या कीपैड के लिए स्टार दबाइए।` }),
  greetStop: (driver, place) => ({ text: `Namaste ${driver} ji, SafarBol se. Abhi ${place ? place + ' par ' : ''}ruke the. Kuch kharcha hua? Boliye, ya keypad ke liye star.`,
    speech: `नमस्ते ${driver} जी, सफ़रबोल से। अभी ${place ? place + ' पर ' : ''}रुके थे। कुछ खर्चा हुआ? बोलिए, या कीपैड के लिए स्टार दबाइए।` }),
  menu: { text: 'Hamali 1, kanta 2, diesel 3, toll 4, khana 5, puncture 6, parking 7, repair 8, check-post 9, doosra 0.',
    speech: 'हमाली के लिए 1, कांटा 2, डीज़ल 3, टोल 4, खाना 5, पंक्चर 6, पार्किंग 7, रिपेयर 8, चेकपोस्ट 9, दूसरा 0 दबाइए।' },
  more: { text: 'Aur kuch? Khatam ho to hash dabaiye.', speech: 'और कुछ? ख़त्म हो तो हैश दबाइए।' },
  again: { text: 'Kuch kharcha hua? Boliye, ya keypad ke liye star dabaiye.', speech: 'कुछ खर्चा हुआ? बोलिए, या कीपैड के लिए स्टार दबाइए।' },
  sayLike: { text: 'Samajh nahi aaya. Aise boliye: hamali aath sau. Ya star dabaiye.', speech: 'समझ नहीं आया। ऐसे बोलिए: हमाली आठ सौ। या स्टार दबाइए।' },
  toKeypad: { text: 'Samajh nahi aaya. Keypad se likhte hain.', speech: 'समझ नहीं आया। कीपैड से लिखते हैं।' },
  keysOnly: { text: 'Rakam daba kar hash dabaiye.', speech: 'रकम दबाकर हैश दबाइए।' },
  orKeys: { text: 'Ya rakam daba kar hash dabaiye.', speech: 'या रकम दबाकर हैश दबाइए।' },
  yesNoKeys: { text: 'Haan ke liye 1, nahi ke liye 2.', speech: 'हाँ के लिए 1, नहीं के लिए 2 दबाइए।' },
  bye: { text: 'Dhanyavaad. Safar shubh ho.', speech: 'धन्यवाद। सफ़र शुभ हो।' },
  laterBye: { text: 'Koi baat nahi, baad mein phir poochhenge. Dhanyavaad.', speech: 'कोई बात नहीं, बाद में फिर पूछेंगे। धन्यवाद।' },
};

const listenBoth = { mode: 'both', numDigits: 1 }; // speech, or one key (*, #)
const oneKey = { mode: 'dtmf', numDigits: 1 };
const amountKeys = (mode = 'both') => ({ mode, finishOnKey: '#' });

export function newSession(kind = 'incoming', place = null) {
  return { step: 'start', kind, place, saved: [], pending: null, fails: 0, silences: 0, spentThisCall: 0 };
}

export function ivrTurn(session, input, ctx, lex) {
  const s = { ...session, saved: [...session.saved], pending: session.pending ? { ...session.pending } : null };
  const out = (say, gather, extra = {}) => ({ session: s, say, gather, hangup: false, actions: [], ...extra });
  // balance and today's spend as at the start of the call; the store's live numbers already include this call's entries
  const balanceNow = () => (s.balance0 ?? ctx.balance) - s.spentThisCall;

  const finish = (prefix) => {
    s.step = 'done';
    const count = s.saved.length;
    const tail = count ? join(phraseSummary(count, balanceNow()), CALL.bye) : CALL.bye;
    return { session: s, say: prefix ? join(prefix, tail) : tail, gather: null, hangup: true, actions: [] };
  };
  const save = (items, transcript, prefix) => {
    const entries = items.map((i) => ({ category: i.category, amount: i.amount, payment: i.payment || null,
      note: 'Phone call', place: s.place || null, transcript: transcript || null, status: 'saved' }));
    s.saved.push(...items);
    s.spentThisCall += items.reduce((a, i) => a + (i.amount || 0), 0);
    s.last = items;
    s.step = 'listen';
    s.fails = 0;
    const said = phraseSaved(items, lex, false);
    return { session: s, say: join(...(prefix ? [prefix] : []), said, CALL.more), gather: listenBoth, hangup: false, actions: [{ type: 'addEntries', entries }] };
  };
  const confirmOrSave = (items, transcript) => {
    const odd = items.find((i) => isUnusual(i, lex));
    if (odd) {
      s.step = 'confirm';
      s.pending = { items, transcript };
      return out(join(phraseConfirmAmount(odd.amount), CALL.yesNoKeys), listenBoth);
    }
    return save(items, transcript);
  };
  const silence = () => {
    s.silences = (s.silences || 0) + 1;
    if (s.silences >= 2) return s.saved.length ? finish() : { session: { ...s, step: 'done' }, say: CALL.laterBye, gather: null, hangup: true, actions: [{ type: 'noAnswer' }] };
    return null;
  };
  const amountFrom = (inp) => {
    if (inp.digits && /^\d+$/.test(inp.digits)) return Number(inp.digits);
    if (inp.speech) { const p = bestOfAlternatives(inp.speech.map((text) => ({ text })), lex).best; return [...p.items.map((i) => i.amount).filter((a) => a != null), ...p.bare][0] ?? null; }
    return null;
  };
  if (input.speech || input.digits) s.silences = 0;

  switch (s.step) {
    case 'start':
      s.step = 'listen';
      s.balance0 = ctx.balance;
      s.spentToday0 = ctx.spentToday || 0;
      return out(s.kind === 'callback' ? CALL.greetStop(ctx.driver, s.place) : CALL.greet(ctx.driver), listenBoth);

    case 'listen': {
      if (input.silence) return silence() || out(CALL.again, listenBoth);
      if (input.digits === '#') return finish();
      if (input.digits && KEYPAD[input.digits] !== undefined) { s.step = 'menu'; return ivrTurn(s, input, ctx, lex); } // a number key picks a category directly
      if (input.digits) { s.step = 'menu'; return out(CALL.menu, oneKey); } // * (or any other key) opens the keypad menu
      const { best: p } = bestOfAlternatives((input.speech || []).map((text) => ({ text })), lex);
      if (p.has.correction && !p.items.length && !p.bare.length) {
        if (!s.last) return out(join(PHRASES.notChanged, CALL.more), listenBoth);
        s.step = 'correct';
        return out(join(PHRASES.whatToChange, CALL.orKeys), amountKeys());
      }
      if (p.has.endTrip) { s.step = 'settle'; return out(join(phraseSettlement(ctx.settlement), CALL.yesNoKeys), listenBoth); }
      if (!p.items.length && !p.bare.length && (p.has.remaining || p.has.today)) {
        const a = p.has.remaining && !p.has.today ? phraseBalance(balanceNow()) : phraseToday((s.spentToday0 ?? ctx.spentToday ?? 0) + s.spentThisCall);
        return out(join(a, CALL.more), listenBoth);
      }
      const items = resolveItems(p, null);
      if (!items.length) {
        if (p.has.nothing || p.has.no || p.has.done) return finish(s.saved.length ? null : PHRASES.ok);
        s.fails++;
        if (s.fails >= 2) { s.step = 'menu'; return out(join(CALL.toKeypad, CALL.menu), oneKey); }
        return out(CALL.sayLike, listenBoth);
      }
      const missing = items.find((i) => i.amount == null);
      if (missing) {
        s.step = 'amount';
        s.pending = { category: missing.category, items: items.filter((i) => i.amount != null), transcript: p.text };
        return out(join(phraseAskAmount(missing.category, lex), CALL.orKeys), amountKeys());
      }
      if (p.has.done) {
        const r = confirmOrSave(items, p.text);
        if (r.actions.length) return { ...finish(phraseSaved(items, lex, false)), actions: r.actions, session: { ...r.session, step: 'done' } };
        return r;
      }
      return confirmOrSave(items, p.text);
    }

    case 'menu': {
      if (input.silence) return silence() || out(CALL.menu, oneKey);
      if (input.digits === '#') return finish();
      const cat = KEYPAD[input.digits?.[0]];
      if (!cat) return out(CALL.menu, oneKey);
      s.step = 'amountKeys';
      s.pending = { category: cat, items: [], transcript: `keypad: ${input.digits}` };
      return out({ text: `${catLat(cat, lex)}. ${CALL.keysOnly.text}`, speech: `${catHi(cat, lex)}। ${CALL.keysOnly.speech}` }, amountKeys('dtmf'));
    }

    case 'amount':
    case 'amountKeys': {
      if (input.silence) return silence() || out(s.step === 'amountKeys' ? CALL.keysOnly : join(phraseAskAmount(s.pending.category, lex), CALL.orKeys), amountKeys(s.step === 'amountKeys' ? 'dtmf' : 'both'));
      const amount = amountFrom(input);
      if (amount == null) return out(CALL.keysOnly, amountKeys('dtmf'));
      const items = [...(s.pending.items || []), { category: s.pending.category, amount, payment: s.pending.category === 'toll' ? 'cash' : null }];
      const transcript = input.digits ? `${s.pending.transcript || ''} → ${amount}`.trim() : s.pending.transcript;
      s.pending = null;
      return confirmOrSave(items, transcript);
    }

    case 'confirm': {
      if (input.silence) return silence() || save(s.pending.items, s.pending.transcript); // silence keeps it, as on the app
      const p = input.speech ? bestOfAlternatives(input.speech.map((text) => ({ text })), lex).best : null;
      const yes = input.digits === '1' || (p && p.has.yes && !p.has.no);
      const no = input.digits === '2' || (p && p.has.no);
      const fresh = p ? [...p.items.map((i) => i.amount).filter((a) => a != null), ...p.bare][0] : null;
      const pend = s.pending;
      s.pending = null;
      if (fresh != null) { const odd = pend.items.find((i) => isUnusual(i, lex)); odd.amount = fresh; return save(pend.items, pend.transcript); }
      if (yes) return save(pend.items, pend.transcript);
      if (no) { s.step = 'amountKeys'; const odd = pend.items.find((i) => isUnusual(i, lex)); s.pending = { category: odd.category, items: pend.items.filter((i) => i !== odd), transcript: pend.transcript }; return out(join(phraseAskAmount(odd.category, lex), CALL.keysOnly), amountKeys()); }
      s.pending = pend;
      s.step = 'confirm';
      return out(CALL.yesNoKeys, listenBoth);
    }

    case 'correct': {
      if (input.silence) { s.step = 'listen'; return out(join(PHRASES.notChanged, CALL.more), listenBoth); }
      let category = null;
      if (input.speech) { const p = bestOfAlternatives(input.speech.map((text) => ({ text })), lex).best; category = p.items[0]?.category || null; }
      const amount = amountFrom(input);
      s.step = 'listen';
      if (amount == null) return out(join(PHRASES.notChanged, CALL.more), listenBoth);
      const target = (category && s.last.find((i) => i.category === category)) || s.last[s.last.length - 1];
      s.spentThisCall += amount - (target.amount || 0);
      const changed = { ...target, amount };
      s.last = s.last.map((i) => (i === target ? changed : i));
      s.saved = s.saved.map((i) => (i === target ? changed : i));
      return { session: s, say: join(phraseChanged(changed, lex), CALL.more), gather: listenBoth, hangup: false,
        actions: [{ type: 'correctLast', category: target.category, amount }] };
    }

    case 'settle': {
      if (input.silence) return silence() || out(CALL.yesNoKeys, listenBoth);
      const p = input.speech ? bestOfAlternatives(input.speech.map((text) => ({ text })), lex).best : null;
      if (input.digits === '1' || (p && p.has.yes && !p.has.no)) {
        s.step = 'done';
        return { session: s, say: join(PHRASES.sentToOwner, CALL.bye), gather: null, hangup: true, actions: [{ type: 'settle' }] };
      }
      s.step = 'listen';
      return out(join(PHRASES.ok, CALL.more), listenBoth);
    }

    default:
      return finish();
  }
}

/** Context the engine needs, from the shared trip state. */
export function ivrContext(state, summarize, settlement) {
  const sum = summarize(state.trip, state.entries);
  const today = new Date().toDateString();
  const spentToday = state.entries.filter((e) => e.amount && new Date(e.created_at).toDateString() === today).reduce((a, e) => a + e.amount, 0);
  return { driver: state.trip.driver, balance: sum.balance, settlement: settlement(state.trip, state.entries), spentToday };
}

export { fmt };

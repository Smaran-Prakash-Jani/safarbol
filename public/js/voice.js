// Voice in and out: Web Speech API recognition (hi-IN / kn-IN / en-IN) and speechSynthesis replies.
// No keys needed. Recognition runs in Chrome and Edge.

import { knForHindiVoice } from './core.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
export const canListen = Boolean(SR);
export const canSpeak = 'speechSynthesis' in window;

let voices = [];
function loadVoices() { if (canSpeak) voices = speechSynthesis.getVoices(); }
if (canSpeak) { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; }

function voiceFor(lang) {
  const base = lang.split('-')[0];
  return voices.find((v) => v.lang === lang && /google/i.test(v.name)) || voices.find((v) => v.lang === lang) ||
    voices.find((v) => v.lang && v.lang.startsWith(base)) || null;
}

/** Is there a voice for this language? (Android has Kannada; desktop Chrome does not.) */
export const hasVoice = (lang) => voices.some((v) => v.lang && v.lang.replace('_', '-').startsWith(lang.split('-')[0]));

/** Speak a phrase. Resolves when finished (or after a safety timeout). */
export function speak(speech, { lang = 'hi-IN', rate = 1 } = {}) {
  // No Kannada voice on this device: the Hindi voice reads the Kannada sentence written in Devanagari,
  // which a Kannada speaker follows easily (both scripts spell sounds the same way).
  if (lang === 'kn-IN' && !hasVoice('kn-IN')) { speech = knForHindiVoice(speech); lang = 'hi-IN'; }
  return new Promise((resolve) => {
    if (!canSpeak || !speech) return resolve();
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(speech);
    u.lang = lang;
    const v = voiceFor(lang);
    if (v) u.voice = v;
    u.rate = rate;
    let done = false;
    const finish = () => { if (!done) { done = true; clearTimeout(timer); setTimeout(resolve, 150); } };
    const timer = setTimeout(finish, 2500 + speech.length * 110);
    u.onend = finish;
    u.onerror = finish;
    speechSynthesis.speak(u);
  });
}

// ---------- microphone + recording (the driver's own voice is the receipt) ----------
let micStream = null;
export async function openMic() {
  if (micStream) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  return micStream;
}

function startRecorder() {
  if (!micStream || !window.MediaRecorder) return null;
  try {
    const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t));
    const rec = new MediaRecorder(micStream, type ? { mimeType: type } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.start();
    return {
      stop: () => new Promise((resolve) => {
        if (rec.state === 'inactive') return resolve(null);
        rec.onstop = () => resolve(chunks.length ? new Blob(chunks, { type: rec.mimeType || 'audio/webm' }) : null);
        rec.stop();
      }),
    };
  } catch { return null; }
}

/**
 * Listen for one answer. Closes after `silenceMs` with no speech, so engine noise and radio are not logged.
 * Resolves { alternatives: [{text, confidence}], audio: Blob } or { alternatives: null, error }.
 */
export function listen({ lang = 'hi-IN', silenceMs = 6000, onInterim, onReady, record = true } = {}) {
  return new Promise((resolve) => {
    if (!SR) return resolve({ alternatives: null, error: 'unsupported' });
    const rec = new SR();
    rec.lang = lang;
    rec.interimResults = true;
    rec.maxAlternatives = 5;
    rec.continuous = false;
    const recorder = record ? startRecorder() : null;
    let alts = null, error = null, spoke = false, ended = false;
    const silence = setTimeout(() => { if (!spoke) { try { rec.abort(); } catch { /* ignore */ } } }, silenceMs);
    const hardStop = setTimeout(() => { try { rec.stop(); } catch { /* ignore */ } }, silenceMs + 12000);
    rec.onspeechstart = () => { spoke = true; };
    onReady && onReady(() => { try { rec.abort(); } catch { /* ignore */ } });
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) alts = Array.from(r).map((a) => ({ text: a.transcript, confidence: a.confidence }));
        else onInterim && onInterim(r[0].transcript);
      }
    };
    rec.onerror = (e) => { error = e.error; };
    rec.onend = async () => {
      if (ended) return;
      ended = true;
      clearTimeout(silence); clearTimeout(hardStop);
      const audio = recorder ? await recorder.stop() : null;
      resolve(alts && alts.some((a) => a.text.trim()) ? { alternatives: alts, audio } : { alternatives: null, error: error || 'silence' });
    };
    try { rec.start(); } catch (e) { ended = true; clearTimeout(silence); clearTimeout(hardStop); resolve({ alternatives: null, error: 'busy' }); }
  });
}

/** Record a short clip without recognition (used when there is no network for speech recognition). */
export async function recordClip(ms = 6000) {
  const r = startRecorder();
  if (!r) return null;
  await new Promise((res) => setTimeout(res, ms));
  return r.stop();
}

/**
 * Background listening between conversations. Only phrases that start with the wake word
 * (or "galat" right after a read-back) are passed on; everything else is ignored.
 */
export class WakeListener {
  constructor(onPhrase, lang = 'hi-IN') {
    this.onPhrase = onPhrase;
    this.lang = lang;
    this.active = false;
    this.rec = null;
    this.fails = 0;
  }
  start() {
    if (!SR || this.active) return;
    this.active = true;
    this.loop();
  }
  loop() {
    if (!this.active) return;
    const rec = new SR();
    this.rec = rec;
    rec.lang = this.lang;
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 3;
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) this.onPhrase(Array.from(e.results[i]).map((a) => a.transcript));
      }
      this.fails = 0;
    };
    rec.onerror = (e) => { if (e.error === 'not-allowed') this.active = false; else this.fails++; };
    rec.onend = () => {
      this.rec = null;
      if (this.active) setTimeout(() => this.loop(), Math.min(250 * (this.fails + 1), 3000)); // restart when it ends
    };
    try { rec.start(); } catch { setTimeout(() => this.loop(), 1000); }
  }
  stop() {
    this.active = false;
    if (this.rec) { try { this.rec.abort(); } catch { /* ignore */ } }
    this.rec = null;
  }
}

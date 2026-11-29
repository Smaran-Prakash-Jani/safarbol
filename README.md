# SafarBol: trip expenses by voice, for India's truck drivers

**Truck ka kharcha, bol ke likho.** SafarBol is a hands-free trip expense log for Indian truck drivers and the small fleet owners who pay them. The app asks at the right moment, the driver answers by voice, and the owner sees every rupee appear live, with the driver's own voice saved as the receipt.

Built for the Scaler × Wispr Flow "India Runs on Voice" hackathon, theme **Livelihoods and small business**, by team **MAD ANGLES**.

**Demo video (2:34):** https://youtu.be/62uH4z26X64

**Pitch deck:** [docs/SafarBol-pitch-deck.pdf](docs/SafarBol-pitch-deck.pdf)

**Live demo:** https://safarbol.vercel.app (open `/demo.html` for the driver phone and owner screen side by side). The live link runs in browser-only mode; `docker compose up` runs the full server with SQLite.

---

## Run it (one command, no keys)

```bash
docker compose up
```

Open **http://localhost:3000** in **Google Chrome or Microsoft Edge**, press **Start demo trip** and allow the microphone.

- No `.env` and no API key are needed. `.env.example` lists the optional settings.
- Data (SQLite + voice clips) lives in the `safarbol-data` Docker volume.
- Without Docker: Node.js 22.13 or newer, then `npm start` (zero npm dependencies).

**Pages**

| Page | What it is |
|---|---|
| `/` | Home |
| `/demo.html` | Driver phone and owner dashboard side by side, the fastest way to test |
| `/driver.html` | The driver's phone screen (dashboard mount, earphone) |
| `/owner.html` | The fleet owner's live screen |
| `/phone.html` | Phone-call version: a feature phone simulator next to the owner screen |

No microphone? The driver screen falls back to tapping the yellow suggested reply, so every step can still be tested. The voice is the product, though; please use a mic if you can.

---

## The problem

On every trip a driver carries a cash advance (₹10,000–20,000) and pays dozens of small expenses on the road: hamali (loading labour), dharam kanta (weighbridge), parking, puncture repairs, food, check-post payments. Most come with no bill. Drivers note them in a pocket diary or try to remember, and come back 15–20 days later with crumpled slips. At settlement the owner questions the numbers and the driver cannot prove them. Honest drivers get blamed and leave, in a country already short of about 22 lakh drivers.

Typing is not an option: the money is spent on the move, and using a handheld phone while driving is an offence under Section 184 of the Motor Vehicles Act. Today's fleet apps use forms and receipt photos, so they are filled days later from memory, or skipped.

## The voice flow

The driver never touches the phone.

| When | App says | Driver says | What happens |
|---|---|---|---|
| Truck moves again after a stop of 3+ minutes | "Abhi ruke the. Kuch kharcha hua?" | "Haan, hamali 800, kanta 150." | Both saved at once with time, GPS, transcript and the voice clip. App: "Likh liya: hamali 800, kanta 150. Aur kuch?" |
| | | "Khana dedh sau. Bas." | App: "Teen cheezein likhi. Advance mein 13,900 bache." |
| Passing a toll plaza | "Toll FASTag se gaya ya cash?" | "Cash 350." | Saved as toll ₹350 cash, and flagged for the owner (the truck has FASTag) |
| Stopped at a fuel pump for 1+ minute | "Diesel kitna dalwaya?" | "Aath hazaar." | Saved as diesel ₹8,000 (context: a bare amount at a pump is diesel) |
| A tea break | "Abhi ruke the. Kuch kharcha hua?" | "Kuch nahi." | "Theek hai." The stop is marked answered |
| Any time | | "SafarBol, likho" or the earphone button | "Haan, boliye. Kya kharcha hua?" |
| Within 10 s of a read-back | | "Galat" … "kanta 200" | "Kanta 200 kar diya." |
| Any time | | "SafarBol, advance kitna bacha?" | "Advance mein 13,900 bache." |
| Any time | | "SafarBol, pichhli entry hatao" | "Khana 150 hataun?" … "haan" … "Hata diya." |
| End of trip | | "SafarBol, trip khatam" | "Kul kharcha 9,450. Advance 15,000. 5,550 owner ko wapas. Sahi hai?" … "haan" → owner approves by saying "manzoor" |

**Owner side:** the trip log updates within a second (Server-Sent Events), each entry has a ▶ button that plays the driver's own voice, and the owner can ask by voice in Hindi or English: "sabse bada kharcha kaunsa?", "MH-04 ka aaj ka kharcha?", "koi gadbad?". Answers are spoken and the matching rows light up.

**Flags:** cash toll on a FASTag truck, hamali above ₹1,000 at one stop, the same category and amount twice within 30 minutes, any stop not answered.

**Demo trip mode** replays Bhiwandi → Indore in about two minutes through simulated GPS fixes (godown stop, toll plaza, fuel pump, dhaba). The same detector handles real GPS in "Real trip (GPS)" mode.

## Phone-call version: any phone, no app, no internet

Many drivers still carry feature phones, and data drops on highways. SafarBol runs the same conversation over an ordinary phone call.

- **Speech first, keypad always there.** Speak as usual ("hamali 800, kanta 150"), or press `*` for the menu. Two misunderstood answers move to the keypad automatically.
- **Two ways in.** The driver calls SafarBol, or SafarBol calls the driver when the truck moves off after a stop ("Abhi Dhaba par ruke the. Kuch kharcha hua?").
- **Same rules as the app:** read-backs, "galat" to correct, "pakka?" for odd amounts, settlement ("trip khatam", then 1 to confirm), and unanswered calls marked for the owner. Entries reach the owner tagged 📞 call.

| Key | Expense | Key | Expense |
|---|---|---|---|
| 1 | Hamali | 6 | Puncture |
| 2 | Kanta | 7 | Parking |
| 3 | Diesel | 8 | Repair |
| 4 | Toll | 9 | Check-post |
| 5 | Khana | 0 | Other |

Then type the amount and press `#`. `#` on its own ends the call.

**Try it:** open `/phone.html`. A feature phone on screen (keypad, call tones, Hindi prompts) sits next to the live owner screen. With the server, the call runs on the server through the same code that answers real calls; on the static live link it runs in the browser.

**On a real phone line (optional):** point a Twilio number's voice webhook at `POST /ivr/twilio/voice`. SafarBol answers with TwiML (`<Gather input="dtmf speech" language="hi-IN">`) and checks Twilio's request signature. `POST /api/ivr/call {"to": "+91…"}` places the "after a stop" call. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` and `PUBLIC_URL`; without them these answer "key not set" and everything else keeps working.

## When things go wrong

| Problem | What SafarBol does |
|---|---|
| Engine noise, horn, radio | The mic opens only inside a conversation and closes after 6 s of silence. Between conversations, only phrases that start with the wake word "SafarBol" do anything. |
| Accents | Every recognition alternative (up to 5) is parsed. Words within one letter of a known word match (hammali, humali, kaanta, pancher). |
| Mixed languages and scripts | Devanagari is transliterated and matched against the same word list, so "हमाली 800" and "hamali 800" mean the same. Hindi and English number words: sau, hazaar, dedh (1.5×), dhai (2.5×), sava, saade, paune, "eight hundred". |
| Alternatives disagree on the amount | "800 ya 1,800?" |
| Category without amount | "Puncture ka kitna diya?" then "Sirf rakam boliye." After two failures, the clip is saved as a voice note for the owner. |
| Unknown word | Saved as "Other" with the words as a note, and read back. Never dropped. |
| Unusual amount (over ₹5,000, ₹40,000 for diesel, under ₹10) | "7,000? Pakka?" before saving. |
| No answer | Asks again after 2 minutes (15 s in the demo), then marks the stop "not answered" for the owner. |
| No network | Entries and the voice clip wait in IndexedDB ("Network nahi hai, awaaz save kar li") and upload when back online. If speech recognition itself is offline, the clip is recorded and saved as a voice note. Try "Simulate no network" on the driver screen. |
| Screen sleeping | Screen Wake Lock API keeps it on during a trip. |
| Mic blocked or unsupported browser | Full-screen fix steps, or continue with taps. |

## How it is built

```
public/                    browser (plain HTML, CSS, ES modules)
  lexicon.json             every word the app listens for: categories (Latin + Devanagari), numbers, commands
  js/core.js               parser, flags, totals, settlement, spoken phrases (shared with the server)
  js/voice.js              Web Speech API recognition + speechSynthesis, voice clip recording, wake-word loop
  js/driver.js             the conversation engine, GPS stop/toll/pump detection, demo trip
  js/owner.js              live log, flags, settlement, voice questions
  js/store.js              data layer: server mode (API + SSE) or browser-only mode, plus the offline queue
  js/ivr.js                the phone-call conversation (speech + keypad), shared by the server and the simulator
  js/phone.js              the feature-phone simulator
server/
  index.js                 Node built-in http + node:sqlite, REST API, SSE, audio files
  ai.js                    optional Gemini fallback parser (only if GEMINI_API_KEY is set)
test/parser.test.js        parser, flags and settlement tests (npm test)
```

- **Zero dependencies.** Node's built-in `http` and `node:sqlite`; no build step.
- **Speech:** Web Speech API (`hi-IN`, `en-IN`) for recognition and `speechSynthesis` for replies, so no keys. Replies are spoken from Devanagari text for a natural Hindi voice, and shown in Hinglish on screen.
- **Rule-based first.** The parser is deterministic and tested; the optional AI parser only runs when the rules understand nothing.
- **Adding a language** means adding words to `lexicon.json`, not code.

**Tables:** `trips` (truck, driver, advance, fastag, status), `stops` (trip_id, type, place, lat, lng, asked_at, answered), `entries` (trip_id, stop_id, category, amount, payment, place, lat, lng, audio_path, transcript, status, created_at).

**API:** `GET /api/state`, `GET /api/events` (SSE), `POST /api/stops`, `PATCH /api/stops/:id`, `POST /api/entries`, `PATCH|DELETE /api/entries/:id`, `POST /api/audio`, `POST /api/trip/settle`, `POST /api/trip/approve`, `POST /api/reset`, `POST /api/parse`.

## Tests

```bash
npm test
```

The tests include real outputs we got back from Chrome's `hi-IN` recogniser while testing, and the fixes they forced:

| Spoken | Recogniser returned | How SafarBol copes |
|---|---|---|
| हमाली 800 | हमारी 800 | one-letter tolerance maps it to hamali |
| कांटा 150 | टाटा 150 | one-letter tolerance (kata → kanta) |
| …एक सौ पचास | 1-50, -150 in the alternatives | hyphenated digits are joined; the top alternative wins ties |
| सफ़र बोल | सफल बोल / सफल बाल | listed as wake-word variants |
| मंज़ूर | मंसूर | approval checks every alternative |

CI runs the tests and a `docker compose up` smoke test (no `.env`, no keys) on every push.

## Honest limits

- Web Speech API recognition needs Chrome or Edge and an internet connection. Offline, SafarBol records the clip and saves it as a voice note instead.
- Demo trip GPS is simulated; toll plaza and pump coordinates are approximate seed data.
- Version 1 listens in Hindi and Indian English. Marathi, Punjabi, Tamil and others are word lists away, not rewrites.
- Next: a phone-call version of the same conversation for drivers with feature phones.

## License

MIT

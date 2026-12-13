// One app, two roles. Who is using SafarBol on this phone, what they drive, and in which language.
// Every screen (app shell, driver, owner) reads this; only the app shell's onboarding and Profile tab write it.

export const VEHICLES = {
  truck: { icon: '🚛', en: 'Truck', hi: 'ट्रक', kn: 'ಲಾರಿ', fuel: 'diesel', sub: { en: 'Long-haul, loads, tolls', hi: 'लंबा सफ़र, माल, टोल', kn: 'ದೂರದ ಪ್ರಯಾಣ, ಸರಕು, ಟೋಲ್' } },
  tempo: { icon: '🛻', en: 'Tempo', hi: 'टेम्पो', kn: 'ಟೆಂಪೋ', fuel: 'diesel', sub: { en: 'City and nearby deliveries', hi: 'शहर और आसपास की डिलीवरी', kn: 'ನಗರ ಮತ್ತು ಹತ್ತಿರದ ಡೆಲಿವರಿ' } },
  cab: { icon: '🚕', en: 'Cab', hi: 'टैक्सी', kn: 'ಟ್ಯಾಕ್ಸಿ', fuel: 'cng', sub: { en: 'Airport, outstation, app rides', hi: 'एयरपोर्ट, आउटस्टेशन, ऐप राइड', kn: 'ಏರ್‌ಪೋರ್ಟ್, ಔಟ್‌ಸ್ಟೇಷನ್, ಆ್ಯಪ್ ರೈಡ್' } },
  auto: { icon: '🛺', en: 'Auto', hi: 'ऑटो', kn: 'ಆಟೋ', fuel: 'cng', sub: { en: 'Daily city rides', hi: 'रोज़ की शहर की सवारी', kn: 'ದಿನದ ನಗರ ಸವಾರಿ' } },
};

export const ROLES = {
  driver: { en: 'Driver', hi: 'ड्राइवर', kn: 'ಚಾಲಕ' },
  owner: { en: 'Owner', hi: 'मालिक', kn: 'ಮಾಲೀಕ' },
};

export const LANG_NAMES = { hi: 'हिंदी', kn: 'ಕನ್ನಡ', en: 'English' };

export const DEFAULT_PROFILE = {
  onboarded: false,
  role: 'driver', // 'driver' | 'owner'
  vehicle: 'truck', // key of VEHICLES
  lang: 'hi', // 'hi' | 'kn' | 'en'
  name: 'Ramesh', // driver's name
  number: 'MH-04-AB-1234', // vehicle number plate
  business: 'Gupta Roadways', // owner's business name
};

const KEY = 'safarbol:profile';
const chan = typeof BroadcastChannel === 'function' ? new BroadcastChannel('safarbol-profile') : null;

export function getProfile() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch { /* private mode */ }
  const p = { ...DEFAULT_PROFILE, ...saved };
  if (!VEHICLES[p.vehicle]) p.vehicle = 'truck';
  if (!ROLES[p.role]) p.role = 'driver';
  if (!LANG_NAMES[p.lang]) p.lang = 'hi';
  return p;
}

export function setProfile(patch) {
  const p = { ...getProfile(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
    localStorage.setItem('safarbol:lang', p.lang); // the driver screen's own language key
  } catch { /* private mode */ }
  if (chan) chan.postMessage(p);
  for (const cb of local) cb(p);
  return p;
}

const local = new Set();
// Calls cb(profile) whenever the profile changes in this page, another tab, or an iframe.
export function onProfile(cb) {
  local.add(cb);
  const fromChan = (e) => cb({ ...DEFAULT_PROFILE, ...e.data });
  const fromStorage = (e) => { if (e.key === KEY) cb(getProfile()); };
  if (chan) chan.addEventListener('message', fromChan);
  addEventListener('storage', fromStorage);
  return () => { local.delete(cb); if (chan) chan.removeEventListener('message', fromChan); removeEventListener('storage', fromStorage); };
}

// Label of a vehicle or role in the profile's language.
export const vehicleName = (key, lang = 'en') => (VEHICLES[key] || VEHICLES.truck)[lang] || VEHICLES[key]?.en || 'Truck';
export const roleName = (key, lang = 'en') => (ROLES[key] || ROLES.driver)[lang] || 'Driver';

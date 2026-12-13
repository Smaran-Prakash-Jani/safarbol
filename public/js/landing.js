// SafarBol landing page: a night highway in three.js, driven by scroll, plus the page's reveal animations.
import * as THREE from '../vendor/three.module.min.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const fine = matchMedia('(pointer: fine)').matches;
const small = Math.min(innerWidth, innerHeight) < 700 || !fine;
const inr = (n) => Math.round(n).toLocaleString('en-IN');
const graphemes = (s) => {
  try { return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment); } catch { return Array.from(s); }
};

const FONTS = ['italic 400 64px "Instrument Serif"', '800 100px "Inter Tight"', '600 40px "Inter Tight"', '700 100px Mukta', '700 100px "Noto Sans Kannada"', '600 40px "JetBrains Mono"'];
const fontsReady = document.fonts
  ? Promise.race([Promise.all(FONTS.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 2500))])
  : Promise.resolve();

/* =====================================================================
   1. Text: split words, scrubbed words, counters, scramble
   ===================================================================== */
function splitWords(el) {
  let i = 0;
  const walk = (node) => {
    for (const n of [...node.childNodes]) {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const part of n.textContent.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { frag.append(' '); continue; }
          const o = document.createElement('span'); o.className = 'sw';
          const inner = document.createElement('i'); inner.textContent = part; inner.style.setProperty('--i', i++);
          o.append(inner); frag.append(o);
        }
        n.replaceWith(frag);
      } else if (n.nodeType === 1) walk(n);
    }
  };
  walk(el);
}
$$('[data-split]').forEach(splitWords);

const scrubs = $$('[data-scrub]').map((el) => {
  const hot = new Set((el.dataset.hot || '').toLowerCase().split(/\s+/).filter(Boolean));
  const words = el.textContent.trim().split(/\s+/);
  el.textContent = '';
  const spans = words.map((w, k) => {
    const s = document.createElement('span'); s.className = 'w' + (hot.has(w.toLowerCase()) ? ' hot' : ''); s.textContent = w;
    el.append(s); if (k < words.length - 1) el.append(' ');
    return s;
  });
  return { el, spans };
});

function countUp(el) {
  const to = Number(el.dataset.count); const suffix = el.dataset.suffix || '';
  if (reduce) { el.textContent = inr(to) + suffix; return; }
  const t0 = performance.now(); const dur = 1600 + Math.min(900, to / 20);
  const tick = (now) => {
    const k = clamp((now - t0) / dur); const e = 1 - Math.pow(2, -10 * k);
    el.textContent = inr(to * (k >= 1 ? 1 : e)) + suffix;
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

const GLYPHS = 'अआकखगघचजटडतदनपबमयरलवसहಅಕಗಚಜಟತದನಪಬಮಯರಲವಸ0123456789₹#*';
function scramble(el) {
  const final = el.dataset.scramble; if (reduce) { el.textContent = final; return; }
  const chars = graphemes(final); const t0 = performance.now(); const dur = 1100;
  const tick = (now) => {
    const k = clamp((now - t0) / dur);
    const fixed = Math.floor(chars.length * smooth(k));
    let out = chars.slice(0, fixed).join('');
    for (let j = fixed; j < chars.length; j++) out += chars[j] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
    el.textContent = out;
    if (k < 1) requestAnimationFrame(tick); else el.textContent = final;
  };
  requestAnimationFrame(tick);
}

/* =====================================================================
   2. Reveal on view
   ===================================================================== */
function onReveal(el) {
  const counters = el.matches('[data-count]') ? [el] : $$('[data-count]', el);
  counters.forEach(countUp);
  $$('[data-scramble]', el).forEach((s, k) => setTimeout(() => scramble(s), 250 + k * 80));
}
const io = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add('in'); io.unobserve(e.target); onReveal(e.target);
  }
}, { rootMargin: '0px 0px -10% 0px', threshold: 0.12 });
const startReveals = () => $$('[data-split], [data-rise], #pipe').forEach((el) => io.observe(el));

/* =====================================================================
   3. Magnetic buttons
   ===================================================================== */
if (fine && !reduce) {
  $$('[data-mag]').forEach((b) => {
    b.addEventListener('pointermove', (e) => {
      const r = b.getBoundingClientRect();
      b.style.setProperty('--mx', ((e.clientX - r.left - r.width / 2) * 0.22).toFixed(1) + 'px');
      b.style.setProperty('--my', ((e.clientY - r.top - r.height / 2) * 0.32).toFixed(1) + 'px');
    });
    b.addEventListener('pointerleave', () => { b.style.setProperty('--mx', '0px'); b.style.setProperty('--my', '0px'); });
  });
}

/* =====================================================================
   4. The 3D world
   ===================================================================== */
/* The phone on the dashboard shows the conversation the page plays in the cab. */
const phoneState = { lines: [], mode: 'idle' };
const wrapText = (g, text, max) => {
  const out = []; let line = '';
  for (const w of text.split(' ')) { const t = line ? line + ' ' + w : w; if (line && g.measureText(t).width > max) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
};
function drawPhone(g, w, h) {
  g.fillStyle = '#0a0d14'; g.fillRect(0, 0, w, h);
  g.textBaseline = 'middle'; g.textAlign = 'left';
  g.fillStyle = 'rgba(244,239,228,.85)'; g.font = '600 20px "Inter Tight", sans-serif'; g.fillText('10:05', 30, 30);
  g.textAlign = 'right'; g.fillText('4G  87%', w - 30, 30); g.textAlign = 'left';
  g.font = '800 40px "Inter Tight", sans-serif'; g.fillStyle = '#f4efe4'; g.fillText('Safar', 30, 88);
  g.fillStyle = '#ffb627'; g.fillText('Bol', 30 + g.measureText('Safar').width, 88);
  g.font = '600 17px "JetBrains Mono", monospace'; g.fillStyle = 'rgba(244,239,228,.55)'; g.fillText('MH-04-AB-1234 · NASHIK', 30, 128);
  g.fillStyle = 'rgba(244,239,228,.1)'; g.fillRect(0, 152, w, 2);
  let y = h - 240;
  const items = phoneState.lines.slice(-5);
  for (let i = items.length - 1; i >= 0 && y > 190; i--) {
    const L = items[i]; const me = L.who === 'd'; const ok = L.who === 's';
    g.font = ok ? '700 24px "Inter Tight", sans-serif' : '600 27px "Inter Tight", sans-serif';
    const rows = wrapText(g, L.text, w - 130); const bh = rows.length * 36 + (ok ? 24 : 54);
    const bw = Math.min(w - 60, Math.max(...rows.map((r) => g.measureText(r).width)) + 40);
    y -= bh; const x = me || ok ? w - 30 - bw : 30;
    g.fillStyle = ok ? 'rgba(62,230,181,.14)' : me ? 'rgba(255,182,39,.16)' : '#161b27';
    g.strokeStyle = ok ? 'rgba(62,230,181,.55)' : me ? 'rgba(255,182,39,.55)' : 'rgba(244,239,228,.14)'; g.lineWidth = 2;
    g.beginPath(); g.roundRect(x, y, bw, bh, 20); g.fill(); g.stroke();
    let ty = y + 26;
    if (!ok) {
      g.font = '600 15px "JetBrains Mono", monospace'; g.fillStyle = me ? '#ffb627' : 'rgba(244,239,228,.55)'; g.fillText(me ? 'DRIVER' : 'SAFARBOL', x + 20, ty); ty += 32;
      g.font = '600 27px "Inter Tight", sans-serif';
    } else ty -= 2;
    g.fillStyle = ok ? '#3ee6b5' : '#f4efe4';
    for (const r of rows) { g.fillText(r, x + 20, ty + 2); ty += 36; }
    y -= 14;
  }
  const cx = w / 2, cy = h - 124; const now = performance.now() / 1000;
  if (phoneState.mode === 'listening') for (let k = 0; k < 3; k++) {
    const p = (now * 0.9 + k / 3) % 1; g.strokeStyle = `rgba(255,182,39,${((1 - p) * 0.75).toFixed(3)})`; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, 50 + p * 48, 0, Math.PI * 2); g.stroke();
  }
  if (phoneState.mode === 'asking') for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
    const hh = 8 + Math.abs(Math.sin(now * 8 + k * 1.4 + s)) * 34; g.fillStyle = 'rgba(244,239,228,.75)'; g.fillRect(cx + s * (72 + k * 14) - 3, cy - hh / 2, 6, hh);
  }
  g.fillStyle = '#ffb627'; g.beginPath(); g.arc(cx, cy, 48, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#1a1204'; g.beginPath(); g.roundRect(cx - 11, cy - 27, 22, 34, 11); g.fill();
  g.strokeStyle = '#1a1204'; g.lineWidth = 5; g.beginPath(); g.arc(cx, cy - 3, 19, 0.12 * Math.PI, 0.88 * Math.PI); g.stroke();
  g.beginPath(); g.moveTo(cx, cy + 16); g.lineTo(cx, cy + 26); g.stroke();
  g.textAlign = 'center'; g.font = '600 18px "JetBrains Mono", monospace'; g.fillStyle = 'rgba(244,239,228,.72)';
  g.fillText(phoneState.mode === 'listening' ? 'SUN RAHA HOON…' : phoneState.mode === 'asking' ? 'SAFARBOL BOL RAHA HAI' : 'BOLIYE “SAFARBOL”', cx, h - 44);
  g.textAlign = 'left';
}

const PRESETS = {
  //          camera position         look at              fov  dusk speed orbit
  hero:    { p: [27, 2.2, 5.6],      t: [0, -0.2, 5.6],     f: 27, dusk: 1.0, v: 9,  o: 0.10 },
  problem: { p: [-7.5, 2.7, 13.5],   t: [0, 1.9, -1.5],     f: 40, dusk: 0.55, v: 13, o: 0.35 },
  voice:   { p: [6.2, 2.9, -15],     t: [3.4, 2.3, -3.5],   f: 38, dusk: 0.35, v: 12, o: 0.25 },
  cab:     { p: [0.55, 2.76, -3.9],  t: [0.45, -1.0, -26],  f: 56, dusk: 0.6, v: 15, o: 0, via: { p: [0.4, 9.2, 6.6], t: [0.4, 1.8, -16] } },
  how:     { p: [0.01, 30, 13],      t: [0, 0, -11],        f: 40, dusk: 0.15, v: 18, o: 0.60 },
  route:   { p: [0.01, 46, 8],       t: [3, 0, -16],        f: 40, dusk: 0.12, v: 16, o: 0.35 },
  speak:   { p: [-9.5, 5, -12],      t: [0, 2.2, -2],       f: 36, dusk: 0.1, v: 14, o: 0.40 },
  owner:   { p: [11, 12, 17],        t: [0, 1.2, 0],        f: 40, dusk: 0.1, v: 14, o: 0.40 },
  phone:   { p: [-12.5, 3.2, 6],     t: [0, 2.1, 0],        f: 38, dusk: 0.15, v: 14, o: 0.40 },
  hood:    { p: [0, 3.1, 20],        t: [0, 2.2, 0],        f: 30, dusk: 0.15, v: 14, o: 0.30 },
  next:    { p: [7.5, 1.3, -17],     t: [0, 2.1, -4],       f: 38, dusk: 0.25, v: 16, o: 0.40 },
  market:  { p: [17, 19, 5],         t: [0, 0, -6],         f: 40, dusk: 0.2, v: 14, o: 0.40 },
  risks:   { p: [-4.2, 1.5, 17.5],   t: [0.4, 2.3, 2],      f: 30, dusk: 0.35, v: 12, o: 0.35 },
  app:     { p: [9.5, 1.4, 9],       t: [-1, 2.4, -1],      f: 34, dusk: 0.45, v: 10, o: 0.30 },
  close:   { p: [27, 2.2, 0.5],      t: [0, -2.6, 0.5],     f: 27, dusk: 1.0, v: 9,  o: 0.10 },
};

function makeWorld() {
  const canvas = $('#world');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !small, powerPreference: 'high-performance', stencil: false });
  } catch {
    document.documentElement.classList.add('no-webgl');
    return null;
  }
  const DPR = Math.min(devicePixelRatio || 1, small ? 1.5 : 2);
  renderer.setPixelRatio(DPR);
  renderer.setSize(innerWidth, innerHeight, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const scene = new THREE.Scene();
  const FOG = 0.021;
  scene.fog = new THREE.FogExp2(0x0b0c10, FOG);
  const camera = new THREE.PerspectiveCamera(30, innerWidth / innerHeight, 0.5, 900);
  camera.position.set(...PRESETS.hero.p);

  /* ---------- shared textures ---------- */
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,0.55)');
    r.addColorStop(0.45, 'rgba(255,255,255,0.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const faded = []; // additive things that should fade with distance, like fog
  const glow = (color, scale, opacity = 1) => {
    const m = new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const s = new THREE.Sprite(m); s.scale.setScalar(scale); s.userData.base = opacity; faded.push(s); return s;
  };
  // billboard quads for the truck's own lamps (sprites parented to the moving truck misbehaved on some GPUs)
  const flares = []; const flareGeo = new THREE.PlaneGeometry(1, 1);
  const flare = (color, scale, opacity = 1) => {
    const m = new THREE.Mesh(flareGeo, new THREE.MeshBasicMaterial({ map: glowTex, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    m.scale.setScalar(scale); m.userData.base = opacity; faded.push(m); flares.push(m); return m;
  };
  const canvasTex = (w, h, draw) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    t.userData.redraw = () => { g.clearRect(0, 0, w, h); draw(g, w, h); t.needsUpdate = true; };
    t.userData.redraw(); return t;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  /* ---------- sky ---------- */
  const skyU = { uDusk: { value: 1 } };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 48, 24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uDusk; varying vec3 vD;
      void main(){
        float h = vD.y;
        vec3 top = vec3(0.012, 0.014, 0.024);
        vec3 hor = mix(vec3(0.05, 0.055, 0.075), vec3(0.44, 0.17, 0.06), uDusk);
        float g = smoothstep(-0.02, 0.3, h);
        vec3 col = mix(hor, top, pow(g, 0.7));
        col = mix(col, vec3(0.07, 0.06, 0.09), smoothstep(0.05, 0.25, h) * (1.0 - smoothstep(0.25, 0.7, h)) * 0.35 * uDusk);
        vec3 sd = normalize(vec3(-1.0, 0.02, 0.18));
        float s = max(dot(vD, sd), 0.0);
        col += vec3(1.0, 0.55, 0.18) * pow(s, 60.0) * 1.0 * uDusk;
        col += vec3(1.0, 0.42, 0.14) * pow(s, 6.0) * 0.16 * uDusk * (1.0 - g);
        col = mix(col, hor * 0.5, smoothstep(0.0, -0.1, h));
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  scene.add(sky);
  const horizon = new THREE.Color();
  const setHorizon = (d) => { // the same colour as the sky's horizon, for the fog and the road
    const r = lerp(0.05, 0.44, d), g = lerp(0.055, 0.17, d), b = lerp(0.075, 0.06, d);
    horizon.setRGB(r * 0.75, g * 0.75, b * 0.75);
    scene.fog.color.setRGB(r * 0.75, g * 0.75, b * 0.75, THREE.LinearSRGBColorSpace); // fog is mixed after output conversion: give it the raw value
  };

  /* ---------- stars ---------- */
  {
    const n = small ? 700 : 1700; const pos = new Float32Array(n * 3); const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const u = Math.random() * Math.PI * 2; const v = 0.06 + Math.random() * 0.94; const y = Math.pow(v, 0.7);
      const r = Math.sqrt(1 - y * y); pos.set([Math.cos(u) * r * 420, y * 420, Math.sin(u) * r * 420], i * 3);
      const k = 0.35 + Math.random() * 0.65; col.set([k, k, k * (0.9 + Math.random() * 0.1)], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.5, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9, fog: false, depthWrite: false })));
  }

  /* ---------- ground + road: a four-lane divided highway ---------- */
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshStandardMaterial({ color: 0x090b0f, roughness: 1, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.04; scene.add(ground);

  // our carriageway runs from x -1.95 to 5.3 with the truck in the left lane at x 0; a raised median from 5.5 to 8.6;
  // the oncoming carriageway from 8.8 to 16.05; paved shoulders outside both
  const RX0 = -3.7, RX1 = 17.7;
  const roadU = { uOff: { value: 0 }, uFog: { value: horizon }, uDen: { value: FOG }, uBeam: { value: 1 } };
  const road = new THREE.Mesh(new THREE.PlaneGeometry(RX1 - RX0, 420), new THREE.ShaderMaterial({
    uniforms: roadU,
    vertexShader: `varying vec2 vUv; varying vec3 vW; varying float vD;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uOff; uniform vec3 uFog; uniform float uDen; uniform float uBeam;
      varying vec2 vUv; varying vec3 vW; varying float vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float ln(float x, float c, float w, float aa){ return smoothstep(w + aa, w, abs(x - c)); }
      void main(){
        float x = vW.x; float z = vW.z - uOff;
        float aa = fwidth(x) * 1.2 + 0.002;
        vec3 col = vec3(0.05, 0.052, 0.06) + (hash(floor(vec2(x, z) * 30.0)) - 0.5) * 0.014;
        float lx = x < 5.4 ? x + 1.95 : x - 8.8; float lane = mod(lx, 3.65);
        col *= 1.0 - (ln(lane, 0.95, 0.3, 0.35) + ln(lane, 2.7, 0.3, 0.35)) * 0.2; // polished tyre tracks
        float sh = 1.0 - step(-2.05, x) + step(16.15, x);
        col = mix(col, vec3(0.07, 0.067, 0.064) + (hash(floor(vec2(x, z) * 9.0)) - 0.5) * 0.03, sh);
        col = mix(col, vec3(0.026, 0.03, 0.024), step(5.42, x) * step(x, 8.68));
        float dash = step(fract(z / 9.0), 0.36);
        vec3 white = vec3(0.82, 0.8, 0.74), yellow = vec3(1.0, 0.74, 0.22);
        col = mix(col, white, ln(x, -1.95, 0.075, aa) * 0.8);
        col = mix(col, white, ln(x, 1.72, 0.065, aa) * dash * 0.85);
        col = mix(col, yellow, ln(x, 5.3, 0.07, aa) * 0.85);
        col = mix(col, yellow, ln(x, 8.82, 0.07, aa) * 0.85);
        col = mix(col, white, ln(x, 12.42, 0.065, aa) * dash * 0.85);
        col = mix(col, white, ln(x, 16.05, 0.075, aa) * 0.8);
        float ahead = smoothstep(-5.0, -7.0, vW.z) * exp(-pow((vW.z + 17.0) / 12.0, 2.0));
        col += vec3(1.0, 0.86, 0.62) * ahead * exp(-pow(vW.x / 3.0, 2.0)) * 0.26 * uBeam;
        float f = 1.0 - exp(-uDen * uDen * vD * vD);
        gl_FragColor = vec4(mix(col, uFog, f), 1.0);
      }`,
  }));
  road.rotation.x = -Math.PI / 2; road.position.set((RX0 + RX1) / 2, 0.01, -170); scene.add(road);
  { // the median: kerbs and a strip of earth
    const kerbM = new THREE.MeshStandardMaterial({ color: 0x3b3933, roughness: 0.9 });
    for (const x of [5.5, 8.6]) { const k = new THREE.Mesh(B(0.16, 0.24, 420), kerbM); k.position.set(x, 0.12, -170); scene.add(k); }
    const soil = new THREE.Mesh(B(2.94, 0.2, 420), new THREE.MeshStandardMaterial({ color: 0x12160e, roughness: 1 })); soil.position.set(7.05, 0.1, -170); scene.add(soil);
  }

  /* ---------- lights ---------- */
  scene.add(new THREE.HemisphereLight(0x8a96b8, 0x0b0b0d, 0.55));
  const moon = new THREE.DirectionalLight(0xa9bcff, 0.7); moon.position.set(22, 30, 26); scene.add(moon);
  const rim = new THREE.DirectionalLight(0xff8a3d, 1.8); rim.position.set(-40, 7, 6); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffd9a8, 0.35); fill.position.set(30, 6, -10); scene.add(fill);

  /* ---------- the truck ---------- */
  const truck = new THREE.Group(); scene.add(truck);
  const mats = [];
  const M = (o) => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m; };
  const cabPaint = M({ color: 0xd06a1c, roughness: 0.36, metalness: 0.35 });
  const bodyPaint = M({ color: 0x23272e, roughness: 0.6, metalness: 0.25 });
  const steel = M({ color: 0x2b2e33, roughness: 0.5, metalness: 0.7 });
  const chrome = M({ color: 0xc4c7cc, roughness: 0.16, metalness: 0.95 });
  const glass = M({ color: 0x111a26, roughness: 0.06, metalness: 0.9, emissive: 0x0a1220, emissiveIntensity: 0.6 });
  const rubber = M({ color: 0x0b0b0c, roughness: 0.95, metalness: 0 });
  const headM = M({ color: 0xffffff, emissive: 0xfff2d2, emissiveIntensity: 4 });
  const tailM = M({ color: 0x3a0000, emissive: 0xff0000, emissiveIntensity: 0.8 }); // kept low: ACES turns a bright red into beige
  const ambM = M({ color: 0x2a1500, emissive: 0xff8000, emissiveIntensity: 1.1 });
  const markM = M({ color: 0x402800, emissive: 0xffa21a, emissiveIntensity: 3.5 });
  const flapM = M({ color: 0x9a1717, roughness: 0.7, metalness: 0.1 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffb627, transparent: true, opacity: 0.4, depthWrite: false });

  const solids = []; const shell = []; // shell: the cab's outside, hidden while the camera is inside the cab
  const part = (geo, mat, x, y, z, edges = true, sample = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); truck.add(m);
    if (edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), lineMat));
    if (sample) solids.push(m);
    return m;
  };
  part(B(2.2, 0.3, 9.6), steel, 0, 0.95, 0.2);
  shell.push(part(B(2.44, 2.1, 2.2), cabPaint, 0, 2.15, -3.95));
  shell.push(part(B(2.52, 0.28, 2.0), cabPaint, 0, 3.34, -3.9));
  shell.push(part(B(2.1, 0.86, 0.04), glass, 0, 2.66, -5.07, false, false));
  shell.push(part(B(0.04, 0.72, 0.95), glass, 1.235, 2.66, -4.35, false, false));
  shell.push(part(B(0.04, 0.72, 0.95), glass, -1.235, 2.66, -4.35, false, false));
  part(B(1.5, 0.46, 0.04), chrome, 0, 1.62, -5.07, false, false);
  for (let k = 0; k < 5; k++) part(B(1.42, 0.035, 0.05), steel, 0, 1.44 + k * 0.088, -5.1, false, false); // grille slats
  part(B(2.52, 0.28, 0.3), chrome, 0, 0.98, -5.16, true, true);
  part(B(2.5, 2.5, 7.0), bodyPaint, 0, 2.35, 1.55);
  part(B(2.3, 0.14, 0.1), steel, 0, 0.7, 5.0, false, false);
  part(B(2.3, 0.22, 0.06), steel, 0, 0.92, 4.99, false, false); // rear light bar
  const tank = part(new THREE.CylinderGeometry(0.32, 0.32, 1.25, 20), chrome, 1.0, 0.72, -1.55, true, true); tank.rotation.x = Math.PI / 2;
  // sun visor with a tasselled fringe, the way Indian trucks wear it
  part(B(2.5, 0.06, 0.36), cabPaint, 0, 3.17, -5.2, false, false);
  let fringe; const flaps = [], markers = [];
  { // the fringe is plain geometry: coloured triangles with a gold band, no texture
    const cols = [0xe23b2e, 0xffb627, 0x2bb673, 0x2f7de1, 0xff5fa2].map((c) => new THREE.Color(c));
    const pos = [], col = []; const n = 32, W = 2.5, top = 0.1, bot = -0.09;
    for (let k = 0; k < n; k++) {
      const x0 = -W / 2 + (k * W) / n, x1 = x0 + W / n, c = cols[k % 5];
      pos.push(x0, top, 0, (x0 + x1) / 2, bot, 0, x1, top, 0); col.push(...c.toArray(), ...c.toArray(), ...c.toArray());
    }
    const gold = new THREE.Color(0xffd36a);
    pos.push(-W / 2, top + 0.03, 0.001, -W / 2, top - 0.01, 0.001, W / 2, top + 0.03, 0.001, W / 2, top + 0.03, 0.001, -W / 2, top - 0.01, 0.001, W / 2, top - 0.01, 0.001);
    for (let k = 0; k < 6; k++) col.push(...gold.toArray());
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); fg.computeVertexNormals();
    fringe = new THREE.Mesh(fg, M({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 }));
    fringe.position.set(0, 3.04, -5.385); truck.add(fringe);
  }
  for (const s of [-1, 1]) {
    part(B(0.46, 0.035, 0.035), steel, s * 1.44, 2.98, -4.86, false, false);   // mirror arms
    part(B(0.46, 0.035, 0.035), steel, s * 1.44, 2.5, -4.86, false, false);
    part(B(0.26, 0.56, 0.07), steel, s * 1.72, 2.74, -4.86, false, false);     // mirror
    part(B(0.22, 0.5, 0.012), glass, s * 1.72, 2.74, -4.82, false, false);
    const wiper = part(B(0.86, 0.022, 0.02), steel, s * 0.48, 2.28, -5.1, false, false); wiper.rotation.z = s * 0.1;
    part(B(0.42, 0.24, 0.05), headM, s * 0.86, 1.45, -5.1, false, false);
    part(B(0.15, 0.12, 0.05), ambM, s * 1.14, 1.45, -5.1, false, false);   // indicators
    part(B(0.22, 0.15, 0.04), tailM, s * 1.0, 0.92, 5.04, false, false);
    part(B(0.12, 0.15, 0.04), ambM, s * 0.76, 0.92, 5.04, false, false);
    const flap = new THREE.Group(); flap.position.set(s * 1.0, 0.82, 4.4); truck.add(flap); // hinged at the top so it can swing
    const fm = new THREE.Mesh(B(0.5, 0.5, 0.03), flapM); fm.position.y = -0.26; flap.add(fm); flaps.push(flap);
    for (let z = -1.7; z <= 4.9; z += 0.94) {
      const mm = M({ color: 0x402800, emissive: 0xffa21a, emissiveIntensity: 3.5 }); // one material each, so the lights can chase
      part(B(0.08, 0.08, 0.08), mm, s * 1.27, 3.62, z, false, false);
      const mg = glow(0xffa21a, 0.55, 0.8); mg.position.set(s * 1.3, 3.62, z); truck.add(mg);
      markers.push({ mm, mg, i: Math.round((z + 1.7) / 0.94) });
    }
  }
  const wheels = [];
  const tireG = new THREE.CylinderGeometry(0.52, 0.52, 0.36, 28); const hubG = new THREE.CylinderGeometry(0.26, 0.26, 0.38, 16); const lugG = B(0.06, 0.39, 0.12);
  for (const z of [-3.75, 2.6, 3.75]) for (const s of [-1, 1]) {
    const w = new THREE.Group(); w.position.set(s * 1.08, 0.52, z); truck.add(w);
    const t = new THREE.Mesh(tireG, rubber); t.rotation.z = Math.PI / 2; w.add(t);
    t.add(new THREE.LineSegments(new THREE.EdgesGeometry(tireG, 30), lineMat));
    const h = new THREE.Mesh(hubG, chrome); h.rotation.z = Math.PI / 2; w.add(h);
    for (let k = 0; k < 5; k++) { const l = new THREE.Mesh(lugG, steel); l.rotation.z = Math.PI / 2; l.rotation.x = (k / 5) * Math.PI * 2; l.position.x = s * 0.02; w.add(l); }
    wheels.push(w);
    const proxy = new THREE.Mesh(tireG); proxy.position.copy(w.position); proxy.rotation.z = Math.PI / 2; solids.push(proxy);
  }

  // yellow commercial number plates, front and back
  const plateTex = canvasTex(512, 112, (g, w, h) => {
    g.fillStyle = '#f2c230'; g.beginPath(); g.roundRect(2, 2, w - 4, h - 4, 12); g.fill();
    g.strokeStyle = '#141414'; g.lineWidth = 6; g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 9); g.stroke();
    g.fillStyle = '#141414'; g.font = '800 64px "Inter Tight", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('MH 04 AB 1234', w / 2, h / 2 + 3);
  });
  const plateM = M({ map: plateTex, roughness: 0.5, metalness: 0.1 });
  const rearPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.123), plateM); rearPlate.position.set(0, 0.92, 5.025); truck.add(rearPlate);
  const frontPlate = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.123), plateM); frontPlate.position.set(0, 0.98, -5.315); frontPlate.rotation.y = Math.PI; truck.add(frontPlate);
  fontsReady.then(() => plateTex.userData.redraw());

  // the back of the truck: the owner's name, the SafarBol mark, and a live voice waveform in front of it
  const backTex = canvasTex(1024, 1024, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#16203a'); bg.addColorStop(1, '#070a13'); g.fillStyle = bg; g.fillRect(0, 0, w, h);
    const sheen = g.createLinearGradient(0, 0, w, h); sheen.addColorStop(0, 'rgba(255,255,255,0.05)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); g.fillStyle = sheen; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,182,39,0.55)'; g.lineWidth = 4; g.strokeRect(22, 22, w - 44, h - 44);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffb627'; g.font = '600 34px "JetBrains Mono", monospace'; g.fillText('GUPTA ROADWAYS · BHIWANDI', w / 2, 86);
    // the app icon
    g.save(); g.translate(w / 2 - 170, 132); const k = 340 / 512; g.scale(k, k);
    const ib = g.createLinearGradient(0, 0, 0, 512); ib.addColorStop(0, '#1d2846'); ib.addColorStop(1, '#05070c');
    g.fillStyle = ib; g.beginPath(); g.roundRect(0, 0, 512, 512, 116); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.12)'; g.lineWidth = 6; g.stroke();
    const ia = g.createLinearGradient(64, 104, 448, 444); ia.addColorStop(0, '#ffd25e'); ia.addColorStop(1, '#ff8a00');
    g.fillStyle = ia; g.fill(new Path2D('M124 104h264a60 60 0 0 1 60 60v150a60 60 0 0 1-60 60H226l-86 70v-70h-16a60 60 0 0 1-60-60V164a60 60 0 0 1 60-60z'));
    const ir = g.createLinearGradient(0, 136, 0, 374); ir.addColorStop(0, '#2a3350'); ir.addColorStop(1, '#0b1020');
    g.fillStyle = ir; g.fill(new Path2D('M194 374l52-238h20l52 238z'));
    g.fillStyle = '#ffe9b8'; for (const [x, y, ww, hh] of [[251, 322, 10, 40], [252, 262, 8, 34], [253, 214, 6, 26], [254, 176, 4, 18], [255, 148, 2, 12]]) g.fillRect(x, y, ww, hh);
    g.restore();
    // the name
    g.font = '800 150px "Inter Tight", sans-serif'; const sw = g.measureText('Safar').width, bw = g.measureText('Bol').width; const x0 = w / 2 - (sw + bw) / 2;
    g.textAlign = 'left'; g.fillStyle = '#f4efe4'; g.fillText('Safar', x0, 604); g.fillStyle = '#ffb627'; g.fillText('Bol', x0 + sw, 604);
    g.textAlign = 'center'; g.fillStyle = 'rgba(244,239,228,0.86)'; g.font = 'italic 400 62px "Instrument Serif", Georgia, serif'; g.fillText('The driver’s voice is the receipt.', w / 2, 700);
    // reflective conspicuity tape along the bottom
    for (let i = 0; i < 32; i++) { g.fillStyle = i % 2 ? '#f4efe4' : '#d9261c'; g.beginPath(); const x = i * 36 - 20; g.moveTo(x, 958); g.lineTo(x + 36, 958); g.lineTo(x + 56, 1002); g.lineTo(x + 20, 1002); g.closePath(); g.fill(); }
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2.36, 2.36), new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.6, metalness: 0.1, emissive: 0xffffff, emissiveMap: backTex, emissiveIntensity: 0.22 }));
  back.position.set(0, 2.35, 5.055); truck.add(back);
  // the live waveform on the back: it jumps when someone speaks
  const WAVE = 33; const wave = new THREE.InstancedMesh(B(0.028, 1, 0.012), M({ color: 0x3a2500, emissive: 0xffb627, emissiveIntensity: 1.6 }), WAVE);
  truck.add(wave); const waveM = new THREE.Matrix4(); let waveLevel = 0;
  fontsReady.then(() => backTex.userData.redraw());

  // headlight beams (fake volumetric) + a real spot for the road and props
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uI: { value: 1 } },
    vertexShader: 'varying float vT; varying vec3 vN; varying vec3 vV; void main(){ vT = position.y / 18.0 + 0.5; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uI; varying float vT; varying vec3 vN; varying vec3 vV; void main(){ float e = pow(abs(dot(vN, vV)), 1.6); float a = pow(vT, 2.2) * e * 0.16 * uI; gl_FragColor = vec4(vec3(1.0, 0.9, 0.7) * a, a); }',
  });
  for (const s of [-1, 1]) {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 18, 40, 1, true), beamMat);
    cone.rotation.x = Math.PI / 2; cone.rotation.y = s * 0.04; cone.position.set(s * 0.86, 1.2, -5.15 - 9); truck.add(cone);
  }
  const spot = new THREE.SpotLight(0xfff0d0, 140, 60, 0.42, 0.75, 1.6); spot.position.set(0, 1.5, -5.3); spot.target.position.set(0, 0, -26); truck.add(spot, spot.target);

  /* ---------- inside the cab: dashboard, wheel, marigold garland, and the phone running SafarBol ---------- */
  const cabIn = new THREE.Group(); cabIn.visible = false; truck.add(cabIn);
  const inMat = (color, r = 0.85, m = 0.05) => new THREE.MeshStandardMaterial({ color, roughness: r, metalness: m });
  const dashM = inMat(0x16171b), trimM = inMat(0x24262b, 0.7), panelM = inMat(0x2b2925, 0.9), rimM = inMat(0x0f1012, 0.5, 0.1);
  const inner = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); cabIn.add(m); return m; };
  inner(B(2.36, 0.36, 0.52), dashM, 0, 2.05, -4.8);
  inner(B(2.36, 0.05, 0.58), trimM, 0, 2.245, -4.79);
  for (const s of [-1, 1]) {
    const p = inner(B(0.1, 0.98, 0.12), trimM, s * 1.14, 2.68, -4.98); p.rotation.z = s * -0.06;   // A-pillars
    inner(B(0.05, 1.15, 2.1), panelM, s * 1.19, 1.68, -3.95);                                        // door panels
    inner(B(0.07, 0.09, 2.1), trimM, s * 1.19, 3.1, -3.95);
    inner(B(0.07, 0.8, 0.08), trimM, s * 1.19, 2.68, -2.98);
  }
  inner(B(2.36, 0.18, 0.14), trimM, 0, 3.17, -4.98);
  inner(B(2.4, 0.05, 2.2), inMat(0x1d1b19, 1), 0, 3.24, -3.95);
  inner(B(2.4, 2.1, 0.05), panelM, 0, 2.15, -2.88);
  // the instrument binnacle
  inner(B(0.68, 0.22, 0.2), dashM, 0.55, 2.36, -4.72);
  const gaugeTex = canvasTex(512, 160, (g, w, h) => {
    g.fillStyle = '#050608'; g.fillRect(0, 0, w, h);
    for (const [x, val] of [[96, 0.58], [416, 0.34]]) {
      g.strokeStyle = 'rgba(255,182,39,0.85)'; g.lineWidth = 4; g.beginPath(); g.arc(x, 86, 62, Math.PI * 0.8, Math.PI * 2.2); g.stroke();
      for (let k = 0; k <= 10; k++) { const a = Math.PI * 0.8 + k * Math.PI * 0.14; g.beginPath(); g.moveTo(x + Math.cos(a) * 50, 86 + Math.sin(a) * 50); g.lineTo(x + Math.cos(a) * 60, 86 + Math.sin(a) * 60); g.stroke(); }
      const a = Math.PI * 0.8 + val * Math.PI * 1.4; g.strokeStyle = '#ff5a4e'; g.lineWidth = 5; g.beginPath(); g.moveTo(x, 86); g.lineTo(x + Math.cos(a) * 54, 86 + Math.sin(a) * 54); g.stroke();
    }
    g.fillStyle = '#0d1a14'; g.fillRect(184, 34, 144, 92);
    g.fillStyle = '#3ee6b5'; g.font = '700 22px "JetBrains Mono", monospace'; g.textAlign = 'center'; g.fillText('● MIC', 256, 66); g.fillText('SAFARBOL', 256, 98);
  });
  const gauge = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.19), new THREE.MeshBasicMaterial({ map: gaugeTex, toneMapped: false }));
  gauge.position.set(0.55, 2.37, -4.615); gauge.rotation.x = -0.3; cabIn.add(gauge);
  fontsReady.then(() => gaugeTex.userData.redraw());
  // steering wheel, bus-style, on a steep column
  const wheelMount = new THREE.Group(); wheelMount.position.set(0.55, 2.36, -4.42); wheelMount.rotation.x = -0.85; cabIn.add(wheelMount);
  const wheel = new THREE.Group(); wheelMount.add(wheel);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.235, 0.024, 12, 56), rimM));
  for (let k = 0; k < 3; k++) { const a = k * (Math.PI * 2 / 3) - Math.PI / 2; const sp = new THREE.Mesh(B(0.2, 0.035, 0.02), rimM); sp.position.set(Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0); sp.rotation.z = a; wheel.add(sp); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 0.045, 20), trimM); hub.rotation.x = Math.PI / 2; wheel.add(hub);
  const column = inner(new THREE.CylinderGeometry(0.035, 0.045, 0.6, 12), rimM, 0.55, 2.13, -4.62); column.rotation.x = 0.72;
  // a marigold garland across the top of the windscreen
  {
    const n = 44; const beads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.022, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff9a1a, roughness: 0.9, emissive: 0x4a1d00, emissiveIntensity: 0.8 }), n);
    const mtx = new THREE.Matrix4(); const col = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const u = k / (n - 1); mtx.makeTranslation(-1.04 + u * 2.08, 3.1 - 0.08 * Math.abs(Math.sin(u * Math.PI * 2)), -4.93); beads.setMatrixAt(k, mtx);
      beads.setColorAt(k, col.set(k % 6 === 0 ? 0xd9261c : k % 2 ? 0xffa51f : 0xff7f11));
    }
    cabIn.add(beads);
  }
  // the windscreen from inside: faint reflections, the road shows through
  const wsTex = canvasTex(256, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, 'rgba(160,190,255,0)'); gr.addColorStop(0.45, 'rgba(160,190,255,0.10)'); gr.addColorStop(0.5, 'rgba(160,190,255,0)');
    gr.addColorStop(0.7, 'rgba(160,190,255,0.06)'); gr.addColorStop(1, 'rgba(255,160,80,0.10)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  const ws = new THREE.Mesh(new THREE.PlaneGeometry(2.14, 0.9), new THREE.MeshBasicMaterial({ map: wsTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  ws.position.set(0, 2.66, -5.02); cabIn.add(ws);
  // the phone on its mount, running SafarBol
  const phoneTex = canvasTex(420, 840, drawPhone);
  const phone = new THREE.Group(); phone.position.set(-0.06, 2.48, -4.72); cabIn.add(phone);
  phone.add(new THREE.Mesh(B(0.19, 0.37, 0.018), inMat(0x07080a, 0.3, 0.4)));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.172, 0.344), new THREE.MeshBasicMaterial({ map: phoneTex, toneMapped: false }));
  screen.position.z = 0.0095; phone.add(screen);
  inner(new THREE.CylinderGeometry(0.014, 0.018, 0.24, 10), trimM, -0.06, 2.33, -4.76);
  truck.updateMatrixWorld(true); phone.lookAt(0.55, 2.76, -3.9);
  fontsReady.then(() => phoneTex.userData.redraw());
  const cabLight = new THREE.PointLight(0xffb060, 0, 2.4, 1.6); cabLight.position.set(0.1, 2.75, -4.3); truck.add(cabLight);

  /* ---------- particles that assemble into the truck ---------- */
  const N = small ? 2600 : 7200;
  const pts = (() => {
    const tris = []; let sum = 0; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); const tri = new THREE.Triangle();
    for (const m of solids) {
      m.updateMatrix();
      const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry; const p = g.attributes.position;
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i).applyMatrix4(m.matrix); b.fromBufferAttribute(p, i + 1).applyMatrix4(m.matrix); c.fromBufferAttribute(p, i + 2).applyMatrix4(m.matrix);
        tri.set(a, b, c); sum += tri.getArea(); tris.push([a.clone(), b.clone(), c.clone(), sum]);
      }
    }
    const pos = new Float32Array(N * 3), from = new Float32Array(N * 3), rnd = new Float32Array(N);
    const v = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const r = Math.random() * sum; let lo = 0, hi = tris.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tris[mid][3] < r) lo = mid + 1; else hi = mid; }
      const [A, Bv, C] = tris[lo]; let u = Math.random(), w = Math.random(); if (u + w > 1) { u = 1 - u; w = 1 - w; }
      v.copy(A).addScaledVector(Bv.clone().sub(A), u).addScaledVector(C.clone().sub(A), w);
      pos.set([v.x, v.y, v.z], i * 3);
      const th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1), rr = 14 + Math.random() * 26;
      from.set([Math.sin(ph) * Math.cos(th) * rr, Math.abs(Math.cos(ph)) * rr * 0.6 + 2, Math.sin(ph) * Math.sin(th) * rr], i * 3);
      rnd[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aFrom', new THREE.BufferAttribute(from, 3)); g.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: reduce ? 1 : 0 }, uTime: { value: 0 }, uPR: { value: DPR }, uOp: { value: 1 }, uColor: { value: new THREE.Color(0xffc45a) } },
      vertexShader: `attribute vec3 aFrom; attribute float aRnd; uniform float uT; uniform float uTime; uniform float uPR; varying float vA;
        void main(){
          float k = clamp(uT * 1.7 - aRnd * 0.7, 0.0, 1.0); k = 1.0 - pow(1.0 - k, 3.0);
          vec3 p = mix(aFrom, position, k);
          p.y += sin(uTime * 1.7 + aRnd * 50.0) * 0.012;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = uPR * (0.6 + aRnd * 1.1) * (16.0 / -mv.z) * 2.0;
          vA = (0.25 + 0.75 * k) * (0.55 + 0.45 * sin(uTime * 3.0 + aRnd * 80.0));
        }`,
      fragmentShader: 'uniform vec3 uColor; uniform float uOp; varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(uColor, smoothstep(0.5, 0.0, d) * vA * uOp); }',
    });
    const P = new THREE.Points(g, mat); P.frustumCulled = false; truck.add(P); return P;
  })();

  /* ---------- roadside: median lamps, oncoming traffic, signs, toll plaza, fuel stations, dhaba, Apna Ghar ---------- */
  const world = []; // things that stream past
  const poleM = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.7, metalness: 0.5 });
  const poolMatFor = () => new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff9b45, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const emis = (c, i = 3) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: i });
  const lampHeadM = new THREE.MeshStandardMaterial({ color: 0x332200, emissive: 0xffb25a, emissiveIntensity: 4 });
  const LAMP_GAP = 26, LAMPS = 13;
  const shrubG = new THREE.SphereGeometry(0.55, 10, 8); const shrubM = new THREE.MeshStandardMaterial({ color: 0x0f1a11, roughness: 1 });
  for (let i = 0; i < LAMPS; i++) { // double-armed lamps on the median, like the national highways
    const g = new THREE.Group(); g.position.set(7.05, 0, -i * LAMP_GAP + 30);
    const pole = new THREE.Mesh(B(0.18, 9, 0.18), poleM); pole.position.y = 4.5; g.add(pole);
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(B(2.3, 0.1, 0.12), poleM); arm.position.set(s * 1.15, 8.95, 0); g.add(arm);
      const head = new THREE.Mesh(B(0.75, 0.14, 0.34), lampHeadM); head.position.set(s * 2.25, 8.86, 0); g.add(head);
      const hg = glow(0xffa04a, 4.4, 0.85); hg.position.set(s * 2.25, 8.7, 0); g.add(hg);
      const pool = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), poolMatFor()); pool.rotation.x = -Math.PI / 2; pool.position.set(s * 3.8, 0.03, 0); pool.userData.base = 0.4; faded.push(pool); g.add(pool);
    }
    for (const z of [-8, 9]) { const sh = new THREE.Mesh(shrubG, shrubM); sh.scale.set(0.9, 0.42, 1.5); sh.position.set(0, 0.36, z); g.add(sh); }
    scene.add(g); world.push({ g, loop: LAMPS * LAMP_GAP });
  }
  // oncoming traffic on the far carriageway: headlights that sweep past
  const traffic = [];
  const trafficM = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.7, metalness: 0.3 });
  for (let i = 0; i < 4; i++) {
    const g = new THREE.Group(); g.position.set(i % 2 ? 14.25 : 10.6, 0, -70 - i * 115);
    for (const s of [-1, 1]) { const h = glow(0xfff1d6, 2.4, 0.95); h.position.set(s * 0.82, 1.15, 2.4); g.add(h); }
    const body = new THREE.Mesh(B(2.3, 2.5, 4.6), trafficM); body.position.y = 1.45; g.add(body);
    scene.add(g); traffic.push({ g, speed: 15 + i * 4 });
  }
  // a truck parked at a pump, a dhaba or a rest stop
  const miniBody = new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 0.7, metalness: 0.2 });
  const miniGlass = new THREE.MeshStandardMaterial({ color: 0x0c121c, roughness: 0.1, metalness: 0.9 });
  const miniTyre = new THREE.CylinderGeometry(0.5, 0.5, 0.34, 16); const miniRubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.95 });
  const miniTail = emis(0xff1406, 0.5);
  const mini = (color) => {
    const g = new THREE.Group();
    const cab = new THREE.Mesh(B(2.3, 2.0, 2.0), new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.3 })); cab.position.set(0, 2.0, -3.6); g.add(cab);
    const box = new THREE.Mesh(B(2.4, 2.4, 6.4), miniBody); box.position.set(0, 2.25, 0.9); g.add(box);
    const w = new THREE.Mesh(B(2.0, 0.7, 0.05), miniGlass); w.position.set(0, 2.45, -4.62); g.add(w);
    for (const z of [-3.4, 2.6]) for (const s of [-1, 1]) { const t = new THREE.Mesh(miniTyre, miniRubber); t.rotation.z = Math.PI / 2; t.position.set(s * 1.05, 0.5, z); g.add(t); }
    for (const s of [-1, 1]) { const l = new THREE.Mesh(B(0.24, 0.14, 0.04), miniTail); l.position.set(s * 0.95, 1.1, 4.12); g.add(l); }
    return g;
  };
  const LOOP = 560;
  const signTex = (w, h, draw) => { const t = canvasTex(w, h, draw); fontsReady.then(() => t.userData.redraw()); return t; };
  const MINT = 0x3ee6b5;
  { // overhead direction sign, green as on national highways
    const g = new THREE.Group(); g.position.z = -60;
    const post = new THREE.Mesh(B(0.35, 8.4, 0.35), poleM); post.position.set(-3.2, 4.2, 0); g.add(post);
    const arm = new THREE.Mesh(B(9.2, 0.3, 0.3), poleM); arm.position.set(1.3, 8.1, 0); g.add(arm);
    const t = signTex(1024, 320, (c, w, h) => {
      c.fillStyle = '#0b6b3a'; c.beginPath(); c.roundRect(0, 0, w, h, 26); c.fill();
      c.strokeStyle = '#f4efe4'; c.lineWidth = 8; c.beginPath(); c.roundRect(14, 14, w - 28, h - 28, 18); c.stroke();
      c.fillStyle = '#f4efe4'; c.textBaseline = 'middle';
      const row = (y, hi, en, km) => { c.font = '700 64px Mukta, sans-serif'; c.textAlign = 'left'; c.fillText(hi, 52, y); c.font = '700 60px "Inter Tight", sans-serif'; c.fillText(en, 330, y); c.textAlign = 'right'; c.fillText(km, w - 56, y); };
      row(98, 'नाशिक', 'Nashik', '34'); row(222, 'इंदौर', 'Indore', '412');
      c.fillStyle = '#f4efe4'; c.beginPath(); c.moveTo(w - 250, 160); c.lineTo(w - 190, 130); c.lineTo(w - 190, 190); c.closePath(); c.fill();
    });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 2.1), new THREE.MeshBasicMaterial({ map: t })); board.position.set(1.7, 7.0, 0.2); g.add(board);
    scene.add(g); world.push({ g, loop: LOOP });
  }
  { // toll plaza across both carriageways
    const g = new THREE.Group(); g.position.z = -120;
    for (const x of [-4.2, 7.05, 17.9]) { const p = new THREE.Mesh(B(0.7, 7.6, 0.7), poleM); p.position.set(x, 3.8, 0); g.add(p); }
    for (const x of [-2.9, 2.05, 12.45, 16.7]) {
      const booth = new THREE.Mesh(B(0.8, 2.6, 2.4), poleM); booth.position.set(x, 1.3, 2.5); g.add(booth);
      const bw = new THREE.Mesh(B(0.82, 0.6, 2.42), emis(0xffd9a0, 1.6)); bw.position.set(x, 1.9, 2.5); g.add(bw);
    }
    const beam = new THREE.Mesh(B(22.8, 1.3, 1.3), poleM); beam.position.set(6.85, 7.6, 0); g.add(beam);
    const strip = new THREE.Mesh(B(22.7, 0.12, 1.34), emis(0xffb627, 4)); strip.position.set(6.85, 6.9, 0); g.add(strip);
    const t = signTex(2048, 112, (c, w, h) => {
      c.fillStyle = '#0d0f14'; c.fillRect(0, 0, w, h); c.textBaseline = 'middle';
      c.fillStyle = '#ffb627'; c.font = '800 62px "Inter Tight", sans-serif'; c.fillText('GHOTI TOLL PLAZA', 40, 58);
      c.fillStyle = '#f4efe4'; c.font = '700 64px Mukta, sans-serif'; c.fillText('घोटी टोल प्लाज़ा', 640, 60);
      c.fillStyle = '#3ee6b5'; c.font = '700 44px "JetBrains Mono", monospace'; c.fillText('FASTag ▸  ▸  ▸', 1120, 60);
      c.fillStyle = '#ff8f84'; c.fillText('CASH = 2× FEE', 1600, 60);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(22.6, 1.2), new THREE.MeshBasicMaterial({ map: t })); sign.position.set(6.85, 7.6, 0.66); g.add(sign);
    for (const x of [0, 3.6]) { const gl = glow(MINT, 1.4, 0.85); gl.position.set(x, 6.75, 0.8); g.add(gl); }
    scene.add(g); world.push({ g, loop: LOOP });
  }
  const fuelStation = (z, withRest) => {
    const g = new THREE.Group(); g.position.set(-14.5, 0, z);
    const drive = new THREE.Mesh(new THREE.PlaneGeometry(11, 16), new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.95 })); drive.rotation.x = -Math.PI / 2; drive.position.set(6, 0.004, 0); g.add(drive);
    const canopy = new THREE.Mesh(B(13, 0.8, 10), poleM); canopy.position.y = 5.6; g.add(canopy);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(12.6, 9.6), emis(0xf4f7ff, 2.0)); under.rotation.x = Math.PI / 2; under.position.y = 5.17; g.add(under);
    const band = new THREE.Mesh(B(13.04, 0.34, 10.04), emis(withRest ? 0x5ab8ff : MINT, 2.6)); band.position.y = 5.8; g.add(band);
    for (const x of [-4.6, 4.6]) for (const pz of [-3.4, 3.4]) { const p = new THREE.Mesh(B(0.32, 5.2, 0.32), poleM); p.position.set(x, 2.6, pz); g.add(p); }
    const dispM = new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.4, metalness: 0.2 });
    for (const x of [-3, 3]) {
      const isl = new THREE.Mesh(B(1.2, 0.22, 6), new THREE.MeshStandardMaterial({ color: 0x3a3833, roughness: 0.9 })); isl.position.set(x, 0.11, 0); g.add(isl);
      for (const dz of [-1.6, 1.6]) {
        const d = new THREE.Mesh(B(0.7, 1.9, 0.55), dispM); d.position.set(x, 1.17, dz); g.add(d);
        const scr = new THREE.Mesh(B(0.72, 0.34, 0.4), emis(0x7dffd0, 1.6)); scr.position.set(x, 1.6, dz); g.add(scr);
      }
    }
    const parked = mini(withRest ? 0x1f6f8b : 0xb0352a); parked.position.set(0, 0, 0.6); g.add(parked);
    const office = new THREE.Mesh(B(5.5, 3.2, 6), poleM); office.position.set(-9.6, 1.6, 0); g.add(office);
    for (const wz of [-1.6, 0.4, 2.2]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.1), emis(0xfff0d0, 1.8)); w.position.set(-6.84, 1.8, wz); w.rotation.y = Math.PI / 2; g.add(w); }
    const totT = signTex(256, 560, (c, w, h) => {
      c.fillStyle = '#0c1a16'; c.fillRect(0, 0, w, h); c.textAlign = 'center';
      c.fillStyle = withRest ? '#5ab8ff' : '#3ee6b5'; c.font = '800 58px "Inter Tight", sans-serif'; c.fillText('FUEL', w / 2, 92);
      c.fillStyle = '#f4efe4'; c.font = '700 34px "JetBrains Mono", monospace'; c.fillText('DIESEL', w / 2, 200);
      c.fillStyle = '#ffb627'; c.font = '800 64px "Inter Tight", sans-serif'; c.fillText('₹98.00', w / 2, 270);
      c.fillStyle = '#f4efe4'; c.font = '700 34px "JetBrains Mono", monospace'; c.fillText('PETROL', w / 2, 370);
      c.fillStyle = '#ffb627'; c.font = '800 56px "Inter Tight", sans-serif'; c.fillText('₹104.20', w / 2, 436);
      c.fillStyle = 'rgba(244,239,228,.7)'; c.font = '700 30px "JetBrains Mono", monospace'; c.fillText('24 HRS', w / 2, 520);
    });
    const totPole = new THREE.Mesh(B(0.3, 2.2, 0.3), poleM); totPole.position.set(9.6, 1.1, 7); g.add(totPole);
    const tot = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 3.3), new THREE.MeshBasicMaterial({ map: totT })); tot.position.set(9.6, 3.9, 7.17); tot.rotation.y = 0.35; g.add(tot);
    const gl = glow(0xe8fff2, 10, 0.32); gl.position.set(0, 4.6, 0); g.add(gl);
    if (withRest) { // Apna Ghar: a truckers' rest stop beside the pump, with beds, baths and food
      const bld = new THREE.Mesh(B(7, 3.4, 16), new THREE.MeshStandardMaterial({ color: 0x2c2722, roughness: 0.85 })); bld.position.set(-6, 1.7, -20); g.add(bld);
      const tri = new THREE.Shape(); tri.moveTo(-3.9, 0); tri.lineTo(3.9, 0); tri.lineTo(0, 1.7); tri.closePath();
      const roofG = new THREE.ExtrudeGeometry(tri, { depth: 16.6, bevelEnabled: false }); roofG.translate(0, 0, -8.3);
      const roof = new THREE.Mesh(roofG, new THREE.MeshStandardMaterial({ color: 0x6b2a17, roughness: 0.8 })); roof.position.set(-6, 3.4, -20); g.add(roof);
      for (let k = 0; k < 6; k++) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.1), emis(0xffc27a, 2.0)); w.position.set(-2.48, 1.9, -26.5 + k * 2.4); w.rotation.y = Math.PI / 2; g.add(w); }
      const door = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.2), emis(0xfff0d0, 1.4)); door.position.set(-2.48, 1.1, -12.9); door.rotation.y = Math.PI / 2; g.add(door);
      const agT = signTex(1024, 300, (c, w, h) => {
        c.fillStyle = '#0d2a4a'; c.beginPath(); c.roundRect(0, 0, w, h, 24); c.fill();
        c.strokeStyle = '#ffb627'; c.lineWidth = 8; c.beginPath(); c.roundRect(12, 12, w - 24, h - 24, 16); c.stroke();
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillStyle = '#ffb627'; c.font = '700 120px Mukta, sans-serif'; c.fillText('अपना घर', w / 2, 112);
        c.fillStyle = '#f4efe4'; c.font = '800 46px "Inter Tight", sans-serif'; c.fillText('APNA GHAR · TRUCKERS’ REST STOP', w / 2, 204);
        c.fillStyle = 'rgba(244,239,228,.75)'; c.font = '600 32px "JetBrains Mono", monospace'; c.fillText('BEDS · BATH · FOOD · PARKING', w / 2, 256);
      });
      const ag = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 2.0), new THREE.MeshBasicMaterial({ map: agT })); ag.position.set(-6, 6.2, -11.6); g.add(ag);
      const agPole = new THREE.Mesh(B(0.3, 3.2, 0.3), poleM); agPole.position.set(9.4, 1.6, -9); g.add(agPole);
      const ag2 = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.06), new THREE.MeshBasicMaterial({ map: agT })); ag2.position.set(9.4, 3.8, -8.85); ag2.rotation.y = 0.3; g.add(ag2);
      for (const [x, col] of [[0.3, 0xd06a1c], [3.4, 0x2f7de1], [6.5, 0x1aa38f]]) { const t = mini(col); t.position.set(x, 0, -21); g.add(t); }
      const lot = new THREE.Mesh(new THREE.PlaneGeometry(10, 18), new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.95 })); lot.rotation.x = -Math.PI / 2; lot.position.set(3.4, 0.004, -20); g.add(lot);
      const lg = glow(0xffc27a, 12, 0.22); lg.position.set(-1, 4, -20); g.add(lg);
    }
    scene.add(g); world.push({ g, loop: LOOP });
  };
  fuelStation(-215, false);
  { // dhaba: string lights, charpais out front, a tandoor glowing
    const g = new THREE.Group(); g.position.set(-15, 0, -330);
    const house = new THREE.Mesh(B(8, 3.4, 5), poleM); house.position.y = 1.7; g.add(house);
    const roof = new THREE.Mesh(B(9, 0.3, 6.2), new THREE.MeshStandardMaterial({ color: 0x5a2a12, roughness: 0.8 })); roof.position.y = 3.5; g.add(roof);
    for (const x of [-2.4, 0, 2.4]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), emis(0xffb35c, 2.4)); w.position.set(x, 1.8, 2.52); g.add(w); }
    const cols = [0xffb627, 0xff4d3d, MINT, 0x6fa8ff];
    for (let k = 0; k < 18; k++) { const x = -4.4 + k * 0.52; const y = 3.9 + Math.sin((k / 17) * Math.PI) * -0.35; const b = glow(cols[k % 4], 0.55, 0.95); b.position.set(x, y, 3.2); g.add(b); }
    for (let k = 0; k < 18; k++) { const z = 2.6 + k * 0.5; const b = glow(cols[(k + 2) % 4], 0.5, 0.9); b.position.set(4.4, 3.7 - Math.sin((k / 17) * Math.PI) * 0.3, z); g.add(b); }
    const ropeM = new THREE.MeshStandardMaterial({ color: 0x8a6a3a, roughness: 0.95 }), legM = new THREE.MeshStandardMaterial({ color: 0x3a2412, roughness: 0.9 });
    for (const [x, z, r] of [[-2.6, 5.2, 0.1], [0.2, 5.6, -0.2], [2.9, 5.0, 0.3], [5.6, 7.2, 1.4]]) { // charpais
      const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = r;
      const top = new THREE.Mesh(B(1.0, 0.08, 2.0), ropeM); top.position.y = 0.5; c.add(top);
      for (const lx of [-0.45, 0.45]) for (const lz of [-0.92, 0.92]) { const l = new THREE.Mesh(B(0.08, 0.5, 0.08), legM); l.position.set(lx, 0.25, lz); c.add(l); }
      g.add(c);
    }
    const tandoor = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.6, 0.9, 16), new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.9 })); tandoor.position.set(-4.8, 0.45, 3.6); g.add(tandoor);
    const fire = glow(0xff6a1a, 2.2, 0.9); fire.position.set(-4.8, 1.0, 3.6); g.add(fire);
    const parked = mini(0x2f7de1); parked.position.set(9, 0, 3); g.add(parked);
    const signT = signTex(768, 160, (c, w, h) => { c.fillStyle = '#1a0d05'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffb627'; c.font = '700 84px Mukta, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('शेर-ए-पंजाब ढाबा', w / 2, 70); c.fillStyle = 'rgba(244,239,228,.8)'; c.font = '700 30px "JetBrains Mono", monospace'; c.fillText('24 HRS · TRUCK PARKING', w / 2, 134); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.25), new THREE.MeshBasicMaterial({ map: signT })); sign.position.set(0, 4.4, 2.6); g.add(sign);
    scene.add(g); world.push({ g, loop: LOOP });
  }
  fuelStation(-455, true);

  /* ---------- voice rings + receipt cards ---------- */
  const ringGeo = new THREE.RingGeometry(0.97, 1.0, 96);
  const rings = Array.from({ length: 9 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffb224, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    m.visible = false; m.userData.life = 9; scene.add(m); return m;
  });
  const mouth = new THREE.Vector3(0, 2.75, -4.7);
  let speaking = false, ringClock = 0;
  // a fixed pool of receipt cards: each one is redrawn when reused, so no texture is ever deleted mid-scene
  const receipts = []; let nextReceipt = 0;
  for (let k = 0; k < 9; k++) {
    const card = { label: '', amount: '', kind: 'ok' };
    const tex = canvasTex(640, 220, (g, w, h) => {
      if (!card.amount) return;
      const col = card.kind === 'flag' ? '#ff5f52' : '#3ee6b5';
      g.fillStyle = 'rgba(10,13,22,0.92)'; g.strokeStyle = col; g.lineWidth = 5;
      g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 34); g.fill(); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(78, h / 2, 34, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#06110a'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath();
      if (card.kind === 'flag') { g.moveTo(78, h / 2 - 16); g.lineTo(78, h / 2 + 4); g.moveTo(78, h / 2 + 17); g.lineTo(78, h / 2 + 18); } else { g.moveTo(62, h / 2); g.lineTo(74, h / 2 + 12); g.lineTo(96, h / 2 - 12); }
      g.stroke();
      g.fillStyle = '#f4efe4'; g.font = '800 84px "Inter Tight", sans-serif'; g.textBaseline = 'middle'; g.fillText(card.amount, 136, h / 2 - 22);
      g.fillStyle = col; g.font = '600 36px "JetBrains Mono", monospace'; g.fillText(card.label.toUpperCase(), 140, h / 2 + 50);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    s.scale.set(2.5, 0.86, 1); s.visible = false; s.userData = { life: 99, card, tex, from: new THREE.Vector3(), drift: 0 };
    truck.add(s); receipts.push(s);
  }
  const receipt = (label, amount, kind = 'ok') => {
    const s = receipts[nextReceipt++ % receipts.length]; const u = s.userData;
    Object.assign(u.card, { label, amount, kind }); u.tex.userData.redraw();
    u.life = 0; u.from.copy(mouth).add(tmpR.set((Math.random() - 0.5) * 0.6, 0.4, 0)); u.drift = (nextReceipt % 2 ? 1 : -1) * (0.5 + Math.random() * 0.6);
    s.visible = true;
  };
  const tmpR = new THREE.Vector3();


  /* ---------- dust in the headlight beams ---------- */
  const DUST = small ? 110 : 240;
  const dPos = new Float32Array(DUST * 3); const dSeed = new Float32Array(DUST);
  const dustAt = (i, z) => {
    const zz = z ?? -6 - Math.random() * 22; const spread = 0.35 + (-zz - 5.5) * 0.11;
    dPos[i * 3] = (Math.random() < 0.5 ? -0.86 : 0.86) + (Math.random() - 0.5) * 2 * spread; dPos[i * 3 + 1] = 1.25 + (Math.random() - 0.45) * spread * 0.9; dPos[i * 3 + 2] = zz; dSeed[i] = Math.random() * 100;
  };
  for (let i = 0; i < DUST; i++) dustAt(i);
  const dustG = new THREE.BufferGeometry(); dustG.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  const dust = new THREE.Points(dustG, new THREE.PointsMaterial({ color: 0xffe2b0, size: 0.06, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  dust.frustumCulled = false; truck.add(dust);
  /* ---------- a car overtaking in the right lane ---------- */
  const car = new THREE.Group(); car.position.set(3.6, 0, 60); scene.add(car);
  { const body = new THREE.Mesh(B(1.8, 0.75, 4.2), new THREE.MeshStandardMaterial({ color: 0x8a1c22, roughness: 0.35, metalness: 0.6 })); body.position.y = 0.62; car.add(body);
    const top = new THREE.Mesh(B(1.6, 0.6, 2.2), new THREE.MeshStandardMaterial({ color: 0x0c1018, roughness: 0.1, metalness: 0.9 })); top.position.set(0, 1.25, 0.2); car.add(top);
    for (const s of [-1, 1]) { const t = new THREE.Mesh(B(0.32, 0.12, 0.04), emis(0xff1406, 1.2)); t.position.set(s * 0.65, 0.78, 2.12); car.add(t); const h = glow(0xfff1d6, 1.6, 0.9); h.position.set(s * 0.62, 0.7, -2.2); car.add(h); const r = glow(0xff2a1a, 0.9, 0.7); r.position.set(s * 0.65, 0.78, 2.3); car.add(r); } }

  /* ---------- per-frame state ---------- */
  const cam = { p: new THREE.Vector3(...PRESETS.hero.p), t: new THREE.Vector3(...PRESETS.hero.t), f: 30, dusk: 1, v: 9 };
  const want = { p: new THREE.Vector3(), t: new THREE.Vector3(), f: 30, dusk: 1, v: 9 };
  const tmp = new THREE.Vector3(); const tmp2 = new THREE.Vector3(); let wasInCab = false, phoneAt = 0; const tmpQ = new THREE.Quaternion(); const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  let assemble = reduce ? 1 : 0, started = false, time = 0, odo = 0, wheelAngle = 0;
  const odoEl = $('#odo');
  const clock = new THREE.Clock();
  setHorizon(1);

  // camera moves on a sphere around the truck, so a transition never passes through it;
  // the cab is the exception: the camera rises above and behind the cab, then drops in through the roof
  const C = new THREE.Vector3(0, 1.6, 0.5);
  const SEAT = new THREE.Vector3(...PRESETS.cab.p);
  const sph = (p) => { const x = p[0] - C.x, y = p[1] - C.y, z = p[2] - C.z; const r = Math.hypot(x, y, z); return { r, az: Math.atan2(x, z), el: Math.asin(y / r) }; };
  function orbitTo(a, b, t) {
    const sa = sph(a.p), sb = sph(b.p);
    let dAz = sb.az - sa.az; if (dAz > Math.PI) dAz -= Math.PI * 2; if (dAz < -Math.PI) dAz += Math.PI * 2;
    const r = Math.max(lerp(sa.r, sb.r, t), 9 + Math.sin(t * Math.PI) * 4), az = sa.az + dAz * t, el = lerp(sa.el, sb.el, t);
    want.p.set(C.x + r * Math.cos(el) * Math.sin(az), C.y + r * Math.sin(el), C.z + r * Math.cos(el) * Math.cos(az));
    want.t.set(lerp(a.t[0], b.t[0], t), lerp(a.t[1], b.t[1], t), lerp(a.t[2], b.t[2], t));
  }
  function straight(a, b, t) {
    const k = smooth(clamp(t));
    want.p.set(lerp(a.p[0], b.p[0], k), lerp(a.p[1], b.p[1], k), lerp(a.p[2], b.p[2], k));
    want.t.set(lerp(a.t[0], b.t[0], k), lerp(a.t[1], b.t[1], k), lerp(a.t[2], b.t[2], k));
  }
  function aim(A, Bp, k, orbitT) {
    const pa = PRESETS[A], pb = PRESETS[Bp] || pa; const t = smooth(clamp(k));
    if (pb.via && pa !== pb) { if (t < 0.6) orbitTo(pa, pb.via, t / 0.6); else straight(pb.via, pb, (t - 0.6) / 0.4); }
    else if (pa.via && pa !== pb) { if (t < 0.4) straight(pa, pa.via, t / 0.4); else orbitTo(pa.via, pb, (t - 0.4) / 0.6); }
    else {
      orbitTo(pa, pb, t);
      const o = lerp(pa.o, pb.o, t) * (orbitT - 0.5); // a slow drift while the section scrolls
      tmp.copy(want.p).sub(want.t); tmp.applyAxisAngle(THREE.Object3D.DEFAULT_UP, o); want.p.copy(want.t).add(tmp);
    }
    want.f = lerp(pa.f, pb.f, t); want.dusk = lerp(pa.dusk, pb.dusk, t); want.v = lerp(pa.v, pb.v, t);
  }

  function frame() {
    requestAnimationFrame(frame);
    if (document.hidden) { clock.getDelta(); return; }
    const dt = Math.min(clock.getDelta(), 0.05); time += dt;
    if (started && assemble < 1) assemble = Math.min(1, assemble + dt / 2.6);
    const ease = 1 - Math.pow(1 - assemble, 3);
    pts.material.uniforms.uT.value = ease; pts.material.uniforms.uTime.value = time;
    pts.material.uniforms.uOp.value = lerp(1, 0.14, smooth(clamp((assemble - 0.7) / 0.3)));
    const solid = smooth(clamp((assemble - 0.55) / 0.45));
    for (const m of mats) { m.transparent = solid < 1; m.opacity = solid; }
    lineMat.opacity = 0.3 * solid + 0.1;

    // camera: critically damped towards the scroll target, plus a little pointer parallax
    const k = 1 - Math.exp(-dt * 3.4);
    pointer.sx += (pointer.x - pointer.sx) * k; pointer.sy += (pointer.y - pointer.sy) * k;
    cam.p.lerp(want.p, k); cam.t.lerp(want.t, k); cam.f = lerp(cam.f, want.f, k); cam.dusk = lerp(cam.dusk, want.dusk, k); cam.v = lerp(cam.v, want.v, k * 0.6);
    // inside the cab the pointer turns the driver's head instead of moving the camera
    const dSeat = cam.p.distanceTo(SEAT); const cabK = 1 - smooth(clamp((dSeat - 0.6) / 3.4));
    camera.position.copy(cam.p);
    camera.position.x += pointer.sx * 0.7 * (1 - cabK); camera.position.y += -pointer.sy * 0.35 * (1 - cabK) + truck.position.y * cabK;
    tmp.copy(cam.t); tmp.x += pointer.sx * 6 * cabK; tmp.y -= pointer.sy * 2.5 * cabK;
    camera.lookAt(tmp); if (Math.abs(camera.fov - cam.f) > 0.01) { camera.fov = cam.f; camera.updateProjectionMatrix(); }
    truck.worldToLocal(tmp2.copy(camera.position));
    const inCab = tmp2.x > -1.22 && tmp2.x < 1.22 && tmp2.y > 1.1 && tmp2.y < 3.48 && tmp2.z > -5.08 && tmp2.z < -2.85;
    if (inCab !== wasInCab) { wasInCab = inCab; for (const m of shell) m.visible = !inCab; pts.visible = !inCab; }
    cabIn.visible = inCab || cabK > 0.4;
    const nearP = dSeat < 7 ? 0.05 : 0.5; if (camera.near !== nearP) { camera.near = nearP; camera.updateProjectionMatrix(); }
    cabLight.intensity = cabK * 1.4;
    if (cabIn.visible && time - phoneAt > 0.08) { phoneAt = time; phoneTex.userData.redraw(); }
    skyU.uDusk.value = cam.dusk; setHorizon(cam.dusk); rim.intensity = 0.5 + cam.dusk * 1.6;

    // motion: the world streams past a truck that stays put
    const v = (reduce ? 0.3 : 1) * cam.v * (started ? 1 : 0);
    roadU.uOff.value -= v * dt;
    for (const o of world) { o.g.position.z += v * dt; if (o.g.position.z > 40) o.g.position.z -= o.loop; }
    for (const o of traffic) { o.g.position.z += (v + (started ? o.speed : 0)) * dt; if (o.g.position.z > 70) o.g.position.z -= 470; }
    wheelAngle -= (v * dt) / 0.52; for (const w of wheels) w.rotation.x = wheelAngle;
    truck.position.y = Math.sin(time * 9) * 0.012 + Math.sin(time * 2.3) * 0.008;
    truck.rotation.z = Math.sin(time * 1.6) * 0.004;
    odo += v * dt * 0.06; if (odoEl) odoEl.textContent = odo.toFixed(1).padStart(5, '0');

    // the truck comes alive: chasing roof lights, swaying fringe and mud flaps, a jolt on road joints, the waveform on the back
    const bump = Math.exp(-Math.pow(((time % 3.7) - 0.15) / 0.07, 2)) * 0.028 * (started ? 1 : 0);
    truck.position.y += bump; truck.rotation.x = -bump * 0.25;
    for (const m of markers) { const c = Math.max(0, Math.cos(time * 5 - m.i * 0.9)); m.mm.emissiveIntensity = 1.2 + 3.2 * c; m.mg.userData.base = 0.35 + 0.65 * c; }
    if (fringe) fringe.rotation.x = Math.sin(time * 2.6) * 0.05 + Math.sin(time * 7.1) * 0.015 - 0.06;
    for (const [k, f] of flaps.entries()) f.rotation.x = Math.sin(time * 6.5 + k * 1.7) * 0.06 + 0.12 + bump * 3;
    waveLevel = lerp(waveLevel, speaking || phoneState.mode !== 'idle' ? 1 : 0.3, 1 - Math.exp(-dt * 6));
    for (let i = 0; i < WAVE; i++) {
      const u = i / (WAVE - 1) - 0.5; const env = Math.exp(-u * u * 5);
      const hgt = 0.015 + env * waveLevel * (0.06 + 0.16 * Math.abs(Math.sin(time * 9 + i * 0.7) * Math.sin(time * 3.3 + i * 1.9)));
      waveM.makeScale(1, hgt, 1).setPosition(u * 1.7, 1.58, 5.068); wave.setMatrixAt(i, waveM);
    }
    wave.instanceMatrix.needsUpdate = true;
    // dust drifting through the beams, the steering wheel's small corrections, the overtaking car
    for (let i = 0; i < DUST; i++) {
      dPos[i * 3 + 2] += (v * 0.85 + 1.5) * dt; dPos[i * 3] += Math.sin(time * 1.3 + dSeed[i]) * 0.003; dPos[i * 3 + 1] += Math.cos(time * 1.1 + dSeed[i]) * 0.002;
      if (dPos[i * 3 + 2] > -5.4) dustAt(i, -28);
    }
    dustG.attributes.position.needsUpdate = true;
    wheel.rotation.z = Math.sin(time * 0.7) * 0.07 + Math.sin(time * 1.9) * 0.025;
    if (started) { car.position.z -= 5.5 * dt; if (car.position.z < -260) car.position.z = 70; }

    // fog-like fade for additive glows
    for (const s of faded) { s.getWorldPosition(tmp); const d = tmp.distanceTo(camera.position); s.material.opacity = s.userData.base * Math.exp(-Math.pow(FOG * 0.85 * d, 2)); }

    for (const f of flares) { f.parent.getWorldQuaternion(tmpQ).invert(); f.quaternion.copy(tmpQ).multiply(camera.quaternion); }
    // voice rings
    ringClock -= dt;
    if (speaking && ringClock <= 0) {
      ringClock = 0.28; const r = rings.find((x) => x.userData.life >= 1.6);
      if (r) { r.userData.life = 0; r.visible = true; }
    }
    const mouthW = truck.localToWorld(tmp.copy(mouth));
    for (const r of rings) {
      if (r.userData.life >= 1.6) { r.visible = false; continue; }
      r.userData.life += dt; const l = r.userData.life / 1.6;
      r.position.copy(mouthW); r.quaternion.copy(camera.quaternion); r.scale.setScalar(0.35 + l * 3.4); r.material.opacity = Math.pow(1 - l, 1.6) * 0.95;
    }
    // receipts float up and drift back, as if left behind on the road
    for (const s of receipts) {
      const u = s.userData; u.life += dt;
      s.position.copy(u.from).add(tmp.set(u.drift * u.life * 0.35, 0.6 + u.life * 0.32, 0.8 + u.life * 1.9));
      s.material.opacity = clamp(u.life / 0.35) * (1 - clamp((u.life - 3.2) / 0.8));
      if (u.life > 4.1) s.visible = false;
    }
    renderer.render(scene, camera);
  }

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight, false);
    camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  });

  requestAnimationFrame(frame);
  return {
    aim,
    start() { started = true; clock.getDelta(); },
    allow: true,
    speak(on) { speaking = on && this.allow; },
    receipt(l, a, k) { if (this.allow) receipt(l, a, k); },
  };
}

const W = makeWorld();

/* =====================================================================
   5. Scroll: sections drive the camera, the veil, the chapter ticks
   ===================================================================== */
const sections = $$('main > section');
const veil = $('#veil');
const ticks = $('#ticks'); const tickLabel = $('#tickLabel');
const tickLinks = sections.map((s, i) => {
  const a = document.createElement('a'); a.href = '#' + s.id; a.setAttribute('aria-label', s.dataset.chapter);
  const sp = document.createElement('span'); sp.textContent = String(i).padStart(2, '0') + ' ' + s.dataset.chapter; a.append(sp);
  a.addEventListener('click', (e) => { e.preventDefault(); s.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); });
  ticks.append(a); return a;
});
const nav = $('#nav'); let lastY = scrollY, current = -1;
const howSec = $('#how');
const pinned = () => getComputedStyle($('.how .stick')).position === 'sticky';

function onScroll() {
  const vh = innerHeight; const mid = vh * 0.5;
  let idx = 0, frac = 0;
  for (let i = 0; i < sections.length; i++) {
    const r = sections[i].getBoundingClientRect();
    if (r.top <= mid && r.bottom > mid) { idx = i; frac = clamp((mid - r.top) / r.height); break; }
    if (r.top > mid) { idx = Math.max(0, i - 1); frac = 1; break; }
  }
  const s = sections[idx]; const next = sections[idx + 1];
  if (W) { W.aim(s.dataset.cam, next ? next.dataset.cam : s.dataset.cam, (frac - 0.55) / 0.45, frac); W.allow = ['hero', 'voice', 'how', 'close'].includes(s.dataset.cam); if (!W.allow) W.speak(false); }
  // veil: blend towards the next section's darkness
  const v0 = Number(s.dataset.veil || 0), v1 = next ? Number(next.dataset.veil || 0) : v0;
  veil.style.setProperty('--veil', lerp(v0, v1, smooth(clamp((frac - 0.6) / 0.4))).toFixed(3));
  if (idx !== current) {
    current = idx; tickLinks.forEach((a, i) => a.classList.toggle('on', i === idx));
    tickLabel.textContent = String(idx).padStart(2, '0') + ' ' + s.dataset.chapter;
  }
  const y = scrollY; nav.classList.toggle('hide', y > lastY + 4 && y > vh * 0.8); if (y < lastY - 4) nav.classList.remove('hide'); lastY = y;

  // scrubbed paragraphs light up word by word
  for (const { el, spans } of scrubs) {
    const r = el.getBoundingClientRect(); const p = clamp((vh * 0.85 - r.top) / (vh * 0.55));
    const lit = Math.round(p * spans.length); spans.forEach((sp, k) => sp.classList.toggle('lit', k < lit));
  }
  // the route map follows the scroll
  if (routeSec) { const r = routeSec.getBoundingClientRect(); setRoute(clamp((vh * 0.72 - r.top) / (r.height * 0.78))); }
  // pinned "how it works"
  if (howSec && pinned()) {
    const r = howSec.getBoundingClientRect(); const p = clamp(-r.top / (r.height - vh));
    $('#howRail').style.setProperty('--p', p.toFixed(3));
    setStep(Math.min(STEPS.length - 1, Math.floor(p * STEPS.length * 0.999)));
  }
}

/* =====================================================================
   6. "How it works": the phone conversation follows the scroll
   ===================================================================== */
const STEPS = [
  { where: 'Bhiwandi godown', msgs: [['a', 'SafarBol', 'Abhi ruke the. Kuch kharcha hua?'], ['d', 'Driver', 'Haan, hamali 800, kanta 150.'], ['s', '', 'Hamali ₹800 · Kanta ₹150 ✓'], ['a', 'SafarBol', 'Likh liya. Aur kuch?'], ['d', 'Driver', 'Bas.']], r: [['Hamali', '₹800'], ['Kanta', '₹150']] },
  { where: 'Ghoti toll plaza', msgs: [['a', 'SafarBol', 'Toll FASTag se gaya ya cash?'], ['d', 'Driver', 'Cash 980.'], ['s', '', 'Toll, cash ₹980 ✓'], ['f', '', 'Flag for the owner: cash on a FASTag truck · ₹490 lost']], r: [['Toll cash', '₹980'], ['Lost to cash', '₹490', 'flag']] },
  { where: 'Fuel pump, Nashik', msgs: [['a', 'SafarBol', 'Diesel kitna dalwaya?'], ['d', 'Driver', 'Aath hazaar.'], ['s', '', 'Diesel ₹8,000 ✓'], ['o', 'Diesel check', 'Route needs about ₹13,720. Within limit.']], r: [['Diesel', '₹8,000']] },
  { where: 'Dhule bypass', msgs: [['d', 'Driver', 'SafarBol, owner se teen hazaar maango.'], ['a', 'SafarBol', 'Owner ko ₹3,000 ki maang bhej di.'], ['o', 'Owner', '“Manzoor.” Paid by UPI.'], ['a', 'SafarBol', 'Owner ne 3,000 bhej diye.']], r: [['Top-up', '+₹3,000']] },
  { where: 'Indore, unloading', msgs: [['d', 'Driver', 'SafarBol, trip khatam.'], ['a', 'SafarBol', 'Kul kharcha 10,110. 7,890 owner ko wapas. Sahi hai?'], ['d', 'Driver', 'Haan.'], ['s', '', 'Settled, confirmed by voice ✓']], r: [['Settled', '₹7,890']] },
];
const feed = $('#howFeed'); const stepLis = $$('#howSteps li'); let stepNow = -1; let stepTimers = [];
function setStep(i) {
  if (i === stepNow) return; stepNow = i;
  stepLis.forEach((li, k) => li.classList.toggle('on', k === i));
  $('#howWhere').innerHTML = STEPS[i].where + '<br>MH-04-AB-1234';
  stepTimers.forEach(clearTimeout); stepTimers = []; feed.textContent = '';
  STEPS[i].msgs.forEach(([cls, who, text], k) => {
    stepTimers.push(setTimeout(() => {
      const m = document.createElement('div'); m.className = 'm ' + cls;
      if (who) { const sm = document.createElement('small'); sm.textContent = who; m.append(sm); }
      m.append(text); feed.append(m);
      $('#howMic').textContent = cls === 'd' ? 'Hearing you' : 'Listening';
      if (W) W.speak(cls === 'd');
      if (cls === 's' || cls === 'f') { if (W) W.speak(false); }
    }, reduce ? 0 : k * 520));
  });
  stepTimers.push(setTimeout(() => { if (W) { W.speak(false); STEPS[i].r.forEach(([l, a, kind], k) => setTimeout(() => W.receipt(l, a, kind), k * 260)); } }, reduce ? 0 : STEPS[i].msgs.length * 520));
}

/* =====================================================================
   7. Hero: the app asks, the driver answers, receipts fly
   ===================================================================== */
const TALK = [
  { app: 'Abhi ruke the. Kuch kharcha hua?', drv: 'Haan, hamali 800, kanta 150.', chips: [['Hamali', '₹800'], ['Kanta', '₹150']], cls: 'hi' },
  { app: 'ಈಗ ನಿಲ್ಲಿಸಿದ್ರಿ. ಏನಾದ್ರೂ ಖರ್ಚು ಆಯ್ತಾ?', drv: 'ಹಮಾಲಿಗೆ 800, ಕಾಂಟಾಕ್ಕೆ 150', chips: [['Hamali', '₹800'], ['Kanta', '₹150']], cls: 'kn' },
  { app: 'Toll FASTag se gaya ya cash?', drv: 'Cash 980.', chips: [['Toll cash', '₹980'], ['Lost to cash', '₹490', 'flag']], cls: 'hi' },
  { app: 'You just stopped. Did you spend anything?', drv: 'Puncture 300, chai 30.', chips: [['Puncture', '₹300'], ['Khana', '₹30']], cls: '' },
];
const bApp = $('#bApp'), bDrv = $('#bDrv'), bChips = $('#bChips');
let talkIdx = 0;
function talk() {
  const t = TALK[talkIdx++ % TALK.length];
  const appText = $('span', bApp); const drvText = bDrv.lastElementChild;
  appText.className = drvText.className = t.cls; appText.textContent = t.app; drvText.textContent = '';
  bChips.textContent = ''; bDrv.classList.remove('on'); bApp.classList.add('on');
  setTimeout(() => {
    bDrv.classList.add('on'); if (W) W.speak(true);
    const g = graphemes(t.drv); let n = 0;
    const type = () => { drvText.textContent = g.slice(0, ++n).join(''); if (n < g.length) setTimeout(type, reduce ? 0 : 55); else done(); };
    type();
  }, 1500);
  const done = () => {
    setTimeout(() => {
      if (W) W.speak(false);
      t.chips.forEach(([l, a, kind], k) => {
        const c = document.createElement('span'); c.className = 'chip' + (kind ? ' ' + kind : ''); c.textContent = (kind === 'flag' ? '⚠ ' : '✓ ') + l + ' ' + a; bChips.append(c);
        setTimeout(() => c.classList.add('on'), 60 + k * 160);
        if (W) setTimeout(() => W.receipt(l, a, kind), k * 240);
      });
    }, 500);
    setTimeout(() => { bApp.classList.remove('on'); bDrv.classList.remove('on'); $$('.chip', bChips).forEach((c) => c.classList.remove('on')); }, 5200);
    setTimeout(talk, 6000);
  };
}

/* the language line under the headline */
const cyc = $$('#cycler span'); let cycI = 0;
setInterval(() => {
  const a = cyc[cycI % cyc.length], b = cyc[++cycI % cyc.length];
  a.classList.remove('on'); a.classList.add('off'); b.classList.remove('off'); b.classList.add('on');
  setTimeout(() => a.classList.remove('off'), 900);
}, 3400);

/* =====================================================================
   8. The keypad phone presses keys while it is on screen
   ===================================================================== */
const keys = $$('#keys span'); const keyOf = (ch) => keys.find((k) => k.firstChild.textContent === ch);
const lcdBig = $('#lcdBig'), lcdSub = $('#lcdSub');
const SEQ = [['1', '1 HAMALI', 'Rakam dabaiye, phir #'], ['8', 'HAMALI ₹8'], ['0', 'HAMALI ₹80'], ['0', 'HAMALI ₹800'], ['#', '✓ LIKH LIYA', 'Hamali 800. Aur kuch?'],
  ['3', '3 DIESEL', 'Rakam dabaiye, phir #'], ['8', 'DIESEL ₹8'], ['0', 'DIESEL ₹80'], ['0', 'DIESEL ₹800'], ['0', 'DIESEL ₹8,000'], ['#', '✓ LIKH LIYA', 'Diesel 8,000. Aur kuch?']];
let keyRun = false, keyI = 0, keyTimer = 0;
function pressNext() {
  if (!keyRun) return;
  const [ch, big, sub] = SEQ[keyI++ % SEQ.length]; const k = keyOf(ch);
  if (k) { k.classList.add('hit'); setTimeout(() => k.classList.remove('hit'), 200); }
  lcdBig.textContent = big; if (sub) lcdSub.textContent = sub;
  keyTimer = setTimeout(pressNext, ch === '#' ? 1900 : 560);
}
new IntersectionObserver(([e]) => {
  if (e.isIntersecting && !keyRun && !reduce) { keyRun = true; pressNext(); } else if (!e.isIntersecting) { keyRun = false; clearTimeout(keyTimer); }
}, { threshold: 0.3 }).observe($('.fphone'));

/* =====================================================================
   9. Voice on the page: the browser's own speech reads the lines
   ===================================================================== */
const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
let voices = [];
const loadVoices = () => { voices = synth ? synth.getVoices() : []; };
if (synth) { loadVoices(); synth.addEventListener('voiceschanged', loadVoices); }
const hindiVoice = () => voices.find((v) => v.lang === 'hi-IN' && /google/i.test(v.name)) || voices.find((v) => v.lang === 'hi-IN') || voices.find((v) => /^hi/i.test(v.lang));
const enVoice = () => voices.find((v) => v.lang === 'en-IN') || voices.find((v) => /^en/i.test(v.lang));
const VOICE = { a: { pitch: 1.12, rate: 1 }, d: { pitch: 0.7, rate: 0.95 }, o: { pitch: 0.85, rate: 0.95 } };
function say(hi, rom, who = 'a') {
  return new Promise((resolve) => {
    if (!synth) { setTimeout(resolve, 900 + rom.length * 55); return; }
    const hv = hindiVoice(); const u = new SpeechSynthesisUtterance(hv ? hi : rom);
    u.lang = hv ? 'hi-IN' : 'en-IN'; const v = hv || enVoice(); if (v) u.voice = v;
    const o = VOICE[who] || VOICE.a; u.pitch = o.pitch; u.rate = o.rate;
    let done = false; const fin = () => { if (!done) { done = true; clearTimeout(timer); resolve(); } };
    const timer = setTimeout(fin, 4000 + hi.length * 140);
    u.onend = fin; u.onerror = fin; synth.speak(u);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// the owner's ledger: each ▶ plays what was said
$$('.ledger .play').forEach((b) => b.addEventListener('click', async () => {
  const was = b.classList.contains('playing');
  if (synth) synth.cancel();
  $$('.ledger .play.playing').forEach((x) => x.classList.remove('playing'));
  stopCabSound();
  if (was) return;
  b.classList.add('playing');
  await say(b.dataset.say, b.dataset.rom, b.dataset.who);
  b.classList.remove('playing');
}));

/* =====================================================================
   10. Inside the cab: the conversation plays on the dashboard phone, with captions and, on request, sound
   ===================================================================== */
const CAB = [
  { who: 'a', rom: 'Abhi ruke the. Kuch kharcha hua?', hi: 'अभी रुके थे। कुछ खर्चा हुआ?', en: 'You just stopped. Did you spend anything?' },
  { who: 'd', rom: 'Haan, diesel aath hazaar, aur chai tees.', hi: 'हाँ, डीज़ल आठ हज़ार, और चाय तीस।', en: 'Yes. Diesel 8,000, and tea 30.' },
  { who: 'a', rom: 'Diesel ₹8,000, chai ₹30. Sahi hai?', hi: 'डीज़ल आठ हज़ार, चाय तीस। सही है?', en: 'Diesel ₹8,000, tea ₹30. Is that right?' },
  { who: 'd', rom: 'Haan.', hi: 'हाँ।', en: 'Yes.' },
  { who: 's', rom: '✓ Diesel ₹8,000 · Khana ₹30', en: 'Saved for the owner, with his voice as the receipt.' },
  { who: 'a', rom: 'Likh liya. Aaram se chalaiye.', hi: 'लिख लिया। आराम से चलाइए।', en: 'Noted. Drive safe.' },
  { who: 'd', rom: 'SafarBol, owner se teen hazaar maango.', hi: 'सफ़रबोल, ओनर से तीन हज़ार माँगो।', en: 'SafarBol, ask the owner for 3,000.' },
  { who: 'a', rom: 'Owner ko ₹3,000 ki maang bhej di.', hi: 'ओनर को तीन हज़ार की माँग भेज दी।', en: 'Your request for ₹3,000 has gone to the owner.' },
  { who: 'a', rom: 'Owner ne manzoor kiya. ₹3,000 UPI se aa gaye.', hi: 'ओनर ने मंज़ूर किया। तीन हज़ार यू पी आई से आ गए।', en: 'The owner approved. ₹3,000 arrived by UPI.' },
];
const WHO = { a: 'SafarBol', d: 'Driver', s: 'Saved', o: 'Owner' };
const cabBtn = $('#cabPlay'), cabCap = $('#cabCap'), capWho = $('#capWho'), capLine = $('#capLine'), capEn = $('#capEn');
let cabRun = 0, cabSound = false, cabOn = false;
async function playCab() {
  const run = ++cabRun; phoneState.lines = []; phoneState.mode = 'idle';
  for (const L of CAB) {
    if (run !== cabRun) return;
    cabCap.className = 'cab-cap ' + L.who; capWho.textContent = WHO[L.who]; capLine.textContent = L.rom; capEn.textContent = L.en;
    void cabCap.offsetWidth; cabCap.classList.add('in');
    phoneState.lines.push({ who: L.who, text: L.rom }); phoneState.mode = L.who === 'd' ? 'listening' : L.who === 'a' ? 'asking' : 'idle';
    if (cabSound && L.hi) await say(L.hi, L.rom, L.who); else await wait(reduce ? 2200 : 1300 + L.rom.length * 42);
    if (run !== cabRun) return;
    phoneState.mode = 'idle'; await wait(L.who === 's' ? 900 : 420);
  }
  await wait(2600);
  if (run === cabRun && cabOn) playCab();
}
function stopCabSound() {
  if (!cabSound) return;
  cabSound = false; cabBtn.classList.remove('on'); cabBtn.setAttribute('aria-pressed', 'false'); $('.tx', cabBtn).textContent = 'Play it with sound';
}
cabBtn.addEventListener('click', () => {
  if (synth) synth.cancel();
  if (cabSound) { stopCabSound(); playCab(); return; }
  $$('.ledger .play.playing').forEach((x) => x.classList.remove('playing'));
  cabSound = true; cabBtn.classList.add('on'); cabBtn.setAttribute('aria-pressed', 'true'); $('.tx', cabBtn).textContent = 'Stop the sound';
  playCab();
});
new IntersectionObserver(([e]) => {
  cabOn = e.isIntersecting;
  if (cabOn) playCab();
  else { cabRun++; if (cabSound && synth) synth.cancel(); stopCabSound(); }
}, { threshold: 0.12 }).observe($('#cab'));

/* =====================================================================
   11. The route: Bhiwandi to Indore, the truck moves as the section scrolls
   ===================================================================== */
const PLACES = { Bhiwandi: [19.30, 73.06], Shahapur: [19.45, 73.33], Kasara: [19.64, 73.48], Igatpuri: [19.70, 73.56], Ghoti: [19.72, 73.63], Nashik: [19.99, 73.79],
  Chandwad: [20.33, 74.25], Malegaon: [20.55, 74.53], Dhule: [20.90, 74.77], Shirpur: [21.35, 74.88], Sendhwa: [21.68, 75.10], Khalghat: [22.17, 75.46], Indore: [22.72, 75.86] };
const STOPS = [
  { at: 'Bhiwandi', t: '06:12', kind: 'load', title: 'Godown, loading', items: [['Hamali', '₹800'], ['Kanta', '₹150']], note: 'Asked the moment the truck moved off.' },
  { at: 'Ghoti', t: '08:47', kind: 'toll', title: 'Ghoti toll plaza', items: [['Toll, cash', '₹980', 'flag']], note: '₹490 lost: cash on a FASTag truck.' },
  { at: 'Nashik', t: '10:05', kind: 'fuel', title: 'Fuel pump', items: [['Diesel', '₹8,000']], note: 'Checked against the route: about ₹13,720 needed.' },
  { at: 'Malegaon', t: '13:30', kind: 'food', title: 'Dhaba', items: [['Chai', '₹30']], note: '“300” fixed to 30 with one word: “galat”.' },
  { at: 'Dhule', t: '14:02', kind: 'money', title: 'Dhule bypass', items: [['Top-up', '+₹3,000']], note: 'Asked by voice. The owner said “manzoor” and paid by UPI.' },
  { at: 'Shirpur', t: '21:40', kind: 'rest', title: 'Apna Ghar rest stop', next: true, note: '“Neend aa rahi hai.” SafarBol finds the rest stop and tells the owner he is resting, not late.' },
  { at: 'Indore', t: '06:30', kind: 'end', title: 'Unloaded, settled', items: [['Parking', '₹150']], note: '₹7,890 back to the owner. Both confirmed it by voice.' },
];
const POIS = [['Igatpuri', 'food'], ['Chandwad', 'fuel'], ['Sendhwa', 'fuel'], ['Khalghat', 'food']];
const ICON = {
  toll: 'M3 14V3h2.5v11M5.5 6.5H14', fuel: 'M3 14V3h7v11M3 7h7M10 5l3 2.2v4.6a1 1 0 0 0 2 0', food: 'M3 6h9v3.5A4.5 4.5 0 0 1 7.5 14v0A4.5 4.5 0 0 1 3 9.5zM12 7h1a1.6 1.6 0 0 1 0 3.2h-1',
  rest: 'M2 13V4M2 10h12v3M14 10V8.5A1.5 1.5 0 0 0 12.5 7H7v3M4.6 8.3a1.1 1.1 0 1 0 .01 0', load: 'M3 5.2 8 3l5 2.2v6.6L8 14l-5-2.2zM3 5.2 8 7.4l5-2.2M8 7.4V14', money: '', end: 'M4 14V2M4 3h8l-2.2 3L12 9H4',
};
const MB = { la0: 18.9, la1: 23.05, lo0: 72.45, lo1: 76.5 };
const MW = 560, MHt = Math.round((MW * (MB.la1 - MB.la0)) / ((MB.lo1 - MB.lo0) * Math.cos((21 * Math.PI) / 180)));
const pj = ([la, lo]) => [((lo - MB.lo0) / (MB.lo1 - MB.lo0)) * MW, ((MB.la1 - la) / (MB.la1 - MB.la0)) * MHt];
const f1 = (v) => v.toFixed(1);
const smoothPath = (pts) => {
  let d = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    d += ` C${f1(p1[0] + (p2[0] - p0[0]) / 6)} ${f1(p1[1] + (p2[1] - p0[1]) / 6)} ${f1(p2[0] - (p3[0] - p1[0]) / 6)} ${f1(p2[1] - (p3[1] - p1[1]) / 6)} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return d;
};
const rmSvg = $('#rmSvg'), rmStops = $('#rmStops'), routeSec = $('#route');
let routeLen = 0, stopAt = [], routeP = -1;
function buildRoute() {
  const NS = 'http://www.w3.org/2000/svg';
  rmSvg.setAttribute('viewBox', `0 0 ${MW} ${MHt}`);
  const grid = [];
  for (let la = 19; la <= 23; la++) { const [, y] = pj([la, 73]); grid.push(`<line x1="0" x2="${MW}" y1="${f1(y)}" y2="${f1(y)}"/><text x="6" y="${f1(y - 5)}">${la}°N</text>`); }
  for (let lo = 73; lo <= 76; lo++) { const [x] = pj([21, lo]); grid.push(`<line y1="0" y2="${MHt}" x1="${f1(x)}" x2="${f1(x)}"/><text x="${f1(x + 5)}" y="${MHt - 8}">${lo}°E</text>`); }
  const coast = [[18.9, 72.86], [19.4, 72.78], [19.9, 72.7], [20.4, 72.83], [20.9, 72.8], [21.2, 72.65], [21.7, 72.55], [22.3, 72.6], [23.05, 72.45]].map(pj);
  const sea = smoothPath(coast) + ` L0 0 L0 ${MHt} Z`;
  const river = smoothPath([[21.95, 74.1], [22.08, 74.6], [22.14, 75.0], [22.17, 75.45], [22.2, 75.85], [22.26, 76.5]].map(pj));
  const border = smoothPath([[21.75, 73.9], [21.6, 74.4], [21.5, 74.95], [21.45, 75.5], [21.6, 76.1], [21.8, 76.5]].map(pj));
  const pts = Object.values(PLACES).map(pj);
  const road = smoothPath(pts);
  const town = (name, big) => { const [x, y] = pj(PLACES[name]); const left = name === 'Bhiwandi' || name === 'Ghoti'; return `<g class="town${big ? ' big' : ''}"><circle cx="${f1(x)}" cy="${f1(y)}" r="${big ? 4.5 : 2.6}"/><text x="${f1(x + (left ? -9 : 9))}" y="${f1(y + 4)}" text-anchor="${left ? 'end' : 'start'}">${name === 'Kasara' ? 'Kasara ghat' : name}</text></g>`; };
  const icon = (kind, x, y, cls = '') => `<g class="pin ${kind} ${cls}" transform="translate(${f1(x)} ${f1(y)})"><circle r="11"/>${kind === 'money' ? '<text y="4.5" text-anchor="middle">₹</text>' : `<path d="${ICON[kind]}" transform="translate(-8 -8)"/>`}</g>`;
  rmSvg.innerHTML = `
    <defs><linearGradient id="rg" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#ffd36a"/><stop offset="1" stop-color="#ff7a1a"/></linearGradient></defs>
    <path class="sea" d="${sea}"/><text class="sea-l" x="${f1(pj([19.55, 72.6])[0])}" y="${f1(pj([19.55, 72.6])[1])}">Arabian Sea</text>
    <g class="grid">${grid.join('')}</g>
    <path class="border" d="${border}"/><text class="state" x="${f1(pj([21.3, 75.6])[0])}" y="${f1(pj([21.3, 75.6])[1])}">MAHARASHTRA</text><text class="state" x="${f1(pj([21.95, 75.75])[0])}" y="${f1(pj([21.95, 75.75])[1])}">MADHYA PRADESH</text>
    <path class="river" d="${river}"/><text class="river-l" x="${f1(pj([22.02, 74.3])[0])}" y="${f1(pj([22.02, 74.3])[1])}">Narmada</text>
    <path class="road-base" d="${road}"/><path class="road-on" id="rmOn" d="${road}"/>
    ${Object.keys(PLACES).filter((n) => !STOPS.some((s) => s.at === n) && n !== 'Ghoti' && n !== 'Igatpuri').map((n) => town(n, false)).join('')}
    ${STOPS.map((s) => town(s.at, true)).join('')}
    <g id="rmPins"></g>
    <g class="rtruck" id="rmTruck"><circle class="halo" r="16"/><circle class="core" r="7"/></g>`;
  const on = $('#rmOn'); routeLen = on.getTotalLength(); on.style.strokeDasharray = `${routeLen} ${routeLen}`;
  const sample = []; for (let i = 0; i <= 600; i++) { const p = on.getPointAtLength((routeLen * i) / 600); sample.push([p.x, p.y]); }
  const fracOf = (name) => { const [x, y] = pj(PLACES[name]); let best = 0, bd = 1e9; sample.forEach(([sx, sy], i) => { const d = (sx - x) ** 2 + (sy - y) ** 2; if (d < bd) { bd = d; best = i; } }); return best / 600; };
  stopAt = STOPS.map((s) => fracOf(s.at));
  const pinAt = (name, dx = 0, dy = -20) => { const [x, y] = pj(PLACES[name]); return [x + dx, y + dy]; };
  $('#rmPins').innerHTML = POIS.map(([n, k]) => { const [x, y] = pinAt(n, 16, -12); return icon(k, x, y, 'poi'); }).join('') +
    STOPS.map((s, i) => { const [x, y] = pinAt(s.at, s.at === 'Bhiwandi' ? -4 : 18, s.at === 'Bhiwandi' ? 22 : -16); return icon(s.kind, x, y, `stop s${i}${s.items && s.items.some((it) => it[2]) ? ' flag' : ''}${s.next ? ' next' : ''}`); }).join('');
  rmStops.innerHTML = STOPS.map((s, i) => `<li class="${s.next ? 'next' : ''}" data-i="${i}">
    <div class="rs-top"><span class="rs-t">${s.t}</span><span class="rs-at">${s.at}</span>${s.next ? '<span class="rs-tag">Coming next</span>' : ''}</div>
    <b>${s.title}</b>
    ${s.items ? `<div class="rs-items">${s.items.map(([l, a, k]) => `<span class="${k || ''}">${k ? '⚠ ' : '✓ '}${l} ${a}</span>`).join('')}</div>` : ''}
    <p>${s.note}</p></li>`).join('');
}
function setRoute(p) {
  if (!routeLen || Math.abs(p - routeP) < 0.0005) return; routeP = p;
  $('#rmOn').style.strokeDashoffset = f1(routeLen * (1 - p));
  const pt = $('#rmOn').getPointAtLength(routeLen * p); $('#rmTruck').setAttribute('transform', `translate(${f1(pt.x)} ${f1(pt.y)})`);
  $$('#rmStops li').forEach((li, i) => li.classList.toggle('on', p >= stopAt[i] - 0.004));
  $$('#rmPins .stop').forEach((g, i) => g.classList.toggle('on', p >= stopAt[i] - 0.004));
}
buildRoute();

/* =====================================================================
   11b. Get the app: the real driver app, live inside a phone
   ===================================================================== */
(() => {
  const dev = $('#gaDevice'), frame = $('#gaFrame'), wake = $('#gaWake');
  if (!dev || !frame) return;
  const load = () => { if (!frame.src) frame.src = frame.dataset.src; };
  new IntersectionObserver((es, o) => { if (es.some((e) => e.isIntersecting)) { load(); o.disconnect(); } }, { rootMargin: '600px 0px' }).observe(dev);
  wake.addEventListener('click', () => { load(); dev.classList.add('on'); setTimeout(() => { try { frame.focus(); } catch { /* cross-frame */ } }, 650); });
  if (reduce || matchMedia('(pointer: coarse)').matches) return;
  const box = dev.parentElement;
  box.addEventListener('pointermove', (e) => {
    const r = box.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    dev.style.setProperty('--ry', (14 - x * 16).toFixed(2) + 'deg'); dev.style.setProperty('--rx', (4 + y * -8).toFixed(2) + 'deg');
  });
  box.addEventListener('pointerleave', () => { dev.style.removeProperty('--ry'); dev.style.removeProperty('--rx'); });
})();

/* =====================================================================
   12. Start
   ===================================================================== */
addEventListener('scroll', onScroll, { passive: true });
addEventListener('resize', onScroll);
onScroll();
const begin = () => {
  $('#loader').classList.add('done');
  startReveals();
  if (W) W.start();
  if (!pinned()) { setStep(0); let k = 0; setInterval(() => setStep(++k % STEPS.length), 4200); }
  setTimeout(talk, reduce ? 0 : 1800);
};
fontsReady.then(() => setTimeout(begin, 300));

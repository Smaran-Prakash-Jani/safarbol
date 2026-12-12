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

const FONTS = ['800 100px "Inter Tight"', '600 40px "Inter Tight"', '700 100px Mukta', '700 100px "Noto Sans Kannada"', '600 40px "JetBrains Mono"'];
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
const PRESETS = {
  //          camera position         look at              fov  dusk speed orbit
  hero:    { p: [27, 2.2, 5.6],      t: [0, -0.2, 5.6],     f: 27, dusk: 1.0, v: 9,  o: 0.10 },
  problem: { p: [-7.5, 2.7, 13.5],   t: [0, 1.9, -1.5],     f: 40, dusk: 0.55, v: 13, o: 0.35 },
  voice:   { p: [6.2, 2.9, -15],     t: [3.4, 2.3, -3.5],   f: 38, dusk: 0.35, v: 12, o: 0.25 },
  how:     { p: [0.01, 30, 13],      t: [0, 0, -11],        f: 40, dusk: 0.15, v: 18, o: 0.60 },
  speak:   { p: [-9.5, 5, -12],      t: [0, 2.2, -2],       f: 36, dusk: 0.1, v: 14, o: 0.40 },
  owner:   { p: [11, 12, 17],        t: [0, 1.2, 0],        f: 40, dusk: 0.1, v: 14, o: 0.40 },
  phone:   { p: [-12.5, 3.2, 6],     t: [0, 2.1, 0],        f: 38, dusk: 0.15, v: 14, o: 0.40 },
  hood:    { p: [0, 3.1, 20],        t: [0, 2.2, 0],        f: 30, dusk: 0.15, v: 14, o: 0.30 },
  next:    { p: [7.5, 1.3, -17],     t: [0, 2.1, -4],       f: 38, dusk: 0.25, v: 16, o: 0.40 },
  market:  { p: [17, 19, 5],         t: [0, 0, -6],         f: 40, dusk: 0.2, v: 14, o: 0.40 },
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
  const DPR = Math.min(devicePixelRatio || 1, small ? 1.25 : 1.75);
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
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.userData.redraw = () => { g.clearRect(0, 0, w, h); draw(g, w, h); t.needsUpdate = true; };
    t.userData.redraw(); return t;
  };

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

  /* ---------- ground + road ---------- */
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 1, metalness: 0 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.04; scene.add(ground);

  const roadU = { uOff: { value: 0 }, uFog: { value: horizon }, uDen: { value: FOG }, uBeam: { value: 1 } };
  const road = new THREE.Mesh(new THREE.PlaneGeometry(9, 420), new THREE.ShaderMaterial({
    uniforms: roadU,
    vertexShader: `varying vec2 vUv; varying vec3 vW; varying float vD;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mv = viewMatrix * w; vD = -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform float uOff; uniform vec3 uFog; uniform float uDen; uniform float uBeam;
      varying vec2 vUv; varying vec3 vW; varying float vD;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        float x = vUv.x; float z = vW.z - uOff;
        vec3 col = vec3(0.05, 0.052, 0.058) + (hash(floor(vec2(vW.x, z) * 30.0)) - 0.5) * 0.014;
        float aa = fwidth(x) * 1.5 + 0.0005;
        float edge = smoothstep(0.011 + aa, 0.011, abs(x - 0.045)) + smoothstep(0.011 + aa, 0.011, abs(x - 0.955));
        col = mix(col, vec3(0.78, 0.75, 0.68), clamp(edge, 0.0, 1.0) * 0.75);
        float d = fract(z / 7.0); float dash = smoothstep(0.012 + aa, 0.012, abs(x - 0.5)) * smoothstep(0.0, 0.02, d) * smoothstep(0.47, 0.45, d);
        col = mix(col, vec3(1.0, 0.74, 0.22), dash * 0.95);
        float ahead = smoothstep(-5.0, -7.0, vW.z) * exp(-pow((vW.z + 17.0) / 12.0, 2.0));
        col += vec3(1.0, 0.86, 0.62) * ahead * exp(-pow(vW.x / 3.0, 2.0)) * 0.26 * uBeam;
        float f = 1.0 - exp(-uDen * uDen * vD * vD);
        gl_FragColor = vec4(mix(col, uFog, f), 1.0);
      }`,
  }));
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0.01, -170); scene.add(road);

  /* ---------- lights ---------- */
  scene.add(new THREE.HemisphereLight(0x8a96b8, 0x0b0b0d, 0.55));
  const moon = new THREE.DirectionalLight(0xa9bcff, 0.7); moon.position.set(22, 30, 26); scene.add(moon);
  const rim = new THREE.DirectionalLight(0xff8a3d, 1.8); rim.position.set(-40, 7, 6); scene.add(rim);
  const fill = new THREE.DirectionalLight(0xffd9a8, 0.35); fill.position.set(30, 6, -10); scene.add(fill);

  /* ---------- the truck ---------- */
  const truck = new THREE.Group(); scene.add(truck);
  const mats = [];
  const M = (o) => { const m = new THREE.MeshStandardMaterial(o); mats.push(m); return m; };
  const cabPaint = M({ color: 0xd06a1c, roughness: 0.42, metalness: 0.35 });
  const bodyPaint = M({ color: 0x23272e, roughness: 0.6, metalness: 0.25 });
  const steel = M({ color: 0x2b2e33, roughness: 0.5, metalness: 0.7 });
  const chrome = M({ color: 0xb9bcc2, roughness: 0.22, metalness: 0.95 });
  const glass = M({ color: 0x111a26, roughness: 0.08, metalness: 0.9, emissive: 0x0a1220, emissiveIntensity: 0.6 });
  const rubber = M({ color: 0x0b0b0c, roughness: 0.95, metalness: 0 });
  const headM = M({ color: 0xffffff, emissive: 0xfff2d2, emissiveIntensity: 4 });
  const tailM = M({ color: 0x400000, emissive: 0xff2a1a, emissiveIntensity: 3 });
  const markM = M({ color: 0x402800, emissive: 0xffa21a, emissiveIntensity: 3.5 });
  const flapM = M({ color: 0x9a1717, roughness: 0.7, metalness: 0.1 });
  const lineMat = new THREE.LineBasicMaterial({ color: 0xffb224, transparent: true, opacity: 0.55, depthWrite: false });

  const solids = [];
  const part = (geo, mat, x, y, z, edges = true, sample = true) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); truck.add(m);
    if (edges) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), lineMat));
    if (sample) solids.push(m);
    return m;
  };
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  part(B(2.2, 0.3, 9.6), steel, 0, 0.95, 0.2);
  part(B(2.44, 2.1, 2.2), cabPaint, 0, 2.15, -3.95);
  part(B(2.52, 0.28, 2.0), cabPaint, 0, 3.34, -3.9);
  part(B(2.1, 0.86, 0.04), glass, 0, 2.66, -5.07, false, false);
  part(B(0.04, 0.72, 0.95), glass, 1.235, 2.66, -4.35, false, false);
  part(B(0.04, 0.72, 0.95), glass, -1.235, 2.66, -4.35, false, false);
  part(B(1.5, 0.46, 0.04), chrome, 0, 1.62, -5.07, false, false);
  part(B(2.52, 0.28, 0.3), chrome, 0, 0.98, -5.16, true, true);
  part(B(2.5, 2.5, 7.0), bodyPaint, 0, 2.35, 1.55);
  part(B(2.3, 0.14, 0.1), steel, 0, 0.7, 5.0, false, false);
  const tank = part(new THREE.CylinderGeometry(0.32, 0.32, 1.25, 20), chrome, 1.0, 0.72, -1.55, true, true); tank.rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) {
    part(B(0.42, 0.24, 0.05), headM, s * 0.86, 1.45, -5.1, false, false);
    part(B(0.3, 0.18, 0.04), tailM, s * 0.95, 1.25, 5.08, false, false);
    part(B(0.5, 0.5, 0.03), flapM, s * 1.0, 0.56, 4.4, false, false);
    for (let z = -1.7; z <= 4.9; z += 0.94) {
      part(B(0.08, 0.08, 0.08), markM, s * 1.27, 3.62, z, false, false);
      const mg = glow(0xffa21a, 0.55, 0.8); mg.position.set(s * 1.3, 3.62, z); truck.add(mg);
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

  // decals: "HORN OK PLEASE" on the back, the name on both sides
  const backTex = canvasTex(1024, 1024, (g, w, h) => {
    g.fillStyle = '#16181c'; g.fillRect(0, 0, w, h);
    const stripes = ['#e23b2e', '#ffb224', '#1f8f5f', '#ffb224', '#e23b2e'];
    stripes.forEach((c, k) => { g.fillStyle = c; g.fillRect(0, 40 + k * 26, w, 16); });
    g.textAlign = 'center'; g.fillStyle = '#ffb224';
    g.font = '800 150px "Inter Tight", sans-serif'; g.fillText('HORN', w / 2, 400);
    g.font = '800 120px "Inter Tight", sans-serif'; g.fillText('OK PLEASE', w / 2, 540);
    g.fillStyle = '#f3efe6'; g.font = '700 120px Mukta, sans-serif'; g.fillText('सफ़रबोल', w / 2, 730);
    g.fillStyle = 'rgba(243,239,230,0.7)'; g.font = '600 46px "JetBrains Mono", monospace'; g.fillText('USE DIPPER AT NIGHT', w / 2, 860);
    stripes.forEach((c, k) => { g.fillStyle = c; g.fillRect(0, 900 + k * 22, w, 12); });
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(2.36, 2.36), new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.6, metalness: 0.1, emissive: 0xffffff, emissiveMap: backTex, emissiveIntensity: 0.18 }));
  back.position.set(0, 2.35, 5.055); truck.add(back);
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

  /* ---------- roadside: lamps, toll plaza, fuel pump, dhaba ---------- */
  const world = []; // things that stream past
  const poleM = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.7, metalness: 0.5 });
  const poolMatFor = () => new THREE.MeshBasicMaterial({ map: glowTex, color: 0xff9b45, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const LAMP_GAP = 24, LAMPS = 13;
  for (let i = 0; i < LAMPS; i++) {
    const s = -1; const g = new THREE.Group(); g.position.set(s * 6.3, 0, -i * LAMP_GAP + 30);
    const pole = new THREE.Mesh(B(0.16, 7.4, 0.16), poleM); pole.position.y = 3.7; g.add(pole);
    const arm = new THREE.Mesh(B(1.9, 0.1, 0.12), poleM); arm.position.set(-s * 0.9, 7.35, 0); g.add(arm);
    const head = new THREE.Mesh(B(0.7, 0.14, 0.32), new THREE.MeshStandardMaterial({ color: 0x332200, emissive: 0xffb25a, emissiveIntensity: 4 })); head.position.set(-s * 1.75, 7.26, 0); g.add(head);
    const hg = glow(0xffa04a, 4.2, 0.9); hg.position.set(-s * 1.75, 7.1, 0); g.add(hg);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(11, 11), poolMatFor()); pool.rotation.x = -Math.PI / 2; pool.position.set(-s * 2.2, 0.03, 0); pool.userData.base = 0.4; faded.push(pool); g.add(pool);
    scene.add(g); world.push({ g, loop: LAMPS * LAMP_GAP });
  }
  const LOOP = 450;
  const emis = (c, i = 3) => new THREE.MeshStandardMaterial({ color: 0x111111, emissive: c, emissiveIntensity: i });
  { // toll plaza gantry
    const g = new THREE.Group(); g.position.z = -120;
    for (const s of [-1, 1]) { const p = new THREE.Mesh(B(0.7, 7.6, 0.7), poleM); p.position.set(s * 7, 3.8, 0); g.add(p); const booth = new THREE.Mesh(B(1.6, 2.6, 2.4), poleM); booth.position.set(s * 5.6, 1.3, 2.5); g.add(booth); const bw = new THREE.Mesh(B(1.62, 0.6, 2.42), emis(0xffd9a0, 1.6)); bw.position.set(s * 5.6, 1.9, 2.5); g.add(bw); }
    const beam = new THREE.Mesh(B(14.8, 1.3, 1.3), poleM); beam.position.y = 7.6; g.add(beam);
    const strip = new THREE.Mesh(B(14.8, 0.12, 1.32), emis(0xffb224, 4)); strip.position.y = 6.92; g.add(strip);
    const signT = canvasTex(1024, 96, (c, w, h) => { c.fillStyle = '#0d0f12'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffb224'; c.font = '800 58px "Inter Tight", sans-serif'; c.textBaseline = 'middle'; c.fillText('TOLL PLAZA', 30, 50); c.fillStyle = '#f3efe6'; c.font = '700 58px Mukta, sans-serif'; c.fillText('टोल प्लाज़ा', 420, 52); c.fillStyle = '#3ddc84'; c.font = '700 40px "JetBrains Mono", monospace'; c.fillText('FASTag ▸', 820, 52); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(14.6, 1.2), new THREE.MeshBasicMaterial({ map: signT })); sign.position.set(0, 7.6, 0.66); g.add(sign);
    fontsReady.then(() => signT.userData.redraw());
    for (const x of [-4.5, 0, 4.5]) { const gl = glow(0x3ddc84, 1.4, 0.8); gl.position.set(x, 6.75, 0.8); g.add(gl); }
    scene.add(g); world.push({ g, loop: LOOP });
  }
  { // fuel pump
    const g = new THREE.Group(); g.position.set(13.5, 0, -270);
    const canopy = new THREE.Mesh(B(10, 0.7, 8), poleM); canopy.position.y = 5.4; g.add(canopy);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(9.6, 7.6), emis(0xf4f7ff, 2.2)); under.rotation.x = Math.PI / 2; under.position.y = 5.04; g.add(under);
    const edge = new THREE.Mesh(B(10.04, 0.18, 8.04), emis(0x3ddc84, 3)); edge.position.y = 5.7; g.add(edge);
    for (const x of [-3.8, 3.8]) for (const z of [-2.8, 2.8]) { const p = new THREE.Mesh(B(0.3, 5.1, 0.3), poleM); p.position.set(x, 2.55, z); g.add(p); }
    for (const z of [-1.6, 1.6]) { const u = new THREE.Mesh(B(0.9, 1.7, 0.6), poleM); u.position.set(-1, 0.85, z); g.add(u); const sc = new THREE.Mesh(B(0.5, 0.3, 0.62), emis(0x7dffb3, 2)); sc.position.set(-1, 1.3, z); g.add(sc); }
    const totT = canvasTex(256, 512, (c, w, h) => { c.fillStyle = '#0d1a12'; c.fillRect(0, 0, w, h); c.fillStyle = '#3ddc84'; c.font = '800 64px "Inter Tight", sans-serif'; c.textAlign = 'center'; c.fillText('FUEL', w / 2, 110); c.fillStyle = '#f3efe6'; c.font = '700 44px "JetBrains Mono", monospace'; c.fillText('DIESEL', w / 2, 260); c.fillStyle = '#ffb224'; c.font = '800 70px "Inter Tight", sans-serif'; c.fillText('₹98', w / 2, 350); });
    const tot = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.8), new THREE.MeshBasicMaterial({ map: totT })); tot.position.set(-5.6, 3.2, 4.5); tot.rotation.y = -0.5; g.add(tot);
    fontsReady.then(() => totT.userData.redraw());
    const gl = glow(0xe8fff2, 9, 0.35); gl.position.set(0, 4.6, 0); g.add(gl);
    scene.add(g); world.push({ g, loop: LOOP });
  }
  { // dhaba with string lights
    const g = new THREE.Group(); g.position.set(-15, 0, -390);
    const house = new THREE.Mesh(B(8, 3.4, 5), poleM); house.position.y = 1.7; g.add(house);
    const roof = new THREE.Mesh(B(9, 0.3, 6.2), M({ color: 0x5a2a12, roughness: 0.8 })); roof.position.y = 3.5; g.add(roof);
    for (const x of [-2.4, 0, 2.4]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.1), emis(0xffb35c, 2.4)); w.position.set(x, 1.8, 2.52); w.rotation.y = 0; g.add(w); }
    const cols = [0xffb224, 0xff4d3d, 0x3ddc84, 0x6fa8ff];
    for (let k = 0; k < 18; k++) { const x = -4.4 + k * 0.52; const y = 3.9 + Math.sin((k / 17) * Math.PI) * -0.35; const b = glow(cols[k % 4], 0.55, 0.95); b.position.set(x, y, 3.2); g.add(b); }
    const signT = canvasTex(512, 128, (c, w, h) => { c.fillStyle = '#1a0d05'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffb224'; c.font = '700 74px Mukta, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('शेर-ए-पंजाब ढाबा', w / 2, 68); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: signT })); sign.position.set(0, 4.4, 2.6); g.add(sign);
    fontsReady.then(() => signT.userData.redraw());
    scene.add(g); world.push({ g, loop: LOOP });
  }

  /* ---------- voice rings + receipt cards ---------- */
  const ringGeo = new THREE.RingGeometry(0.97, 1.0, 96);
  const rings = Array.from({ length: 9 }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffb224, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, depthWrite: false, fog: false }));
    m.visible = false; m.userData.life = 9; scene.add(m); return m;
  });
  const mouth = new THREE.Vector3(0, 2.75, -4.7);
  let speaking = false, ringClock = 0;
  const receipts = [];
  const receipt = (label, amount, kind = 'ok') => {
    const tex = canvasTex(640, 220, (g, w, h) => {
      const col = kind === 'flag' ? '#ff4d3d' : '#3ddc84';
      g.fillStyle = 'rgba(10,12,15,0.92)'; g.strokeStyle = col; g.lineWidth = 5;
      g.beginPath(); g.roundRect(6, 6, w - 12, h - 12, 34); g.fill(); g.stroke();
      g.fillStyle = col; g.beginPath(); g.arc(78, h / 2, 34, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#06110a'; g.lineWidth = 9; g.lineCap = 'round'; g.beginPath();
      if (kind === 'flag') { g.moveTo(78, h / 2 - 16); g.lineTo(78, h / 2 + 4); g.moveTo(78, h / 2 + 17); g.lineTo(78, h / 2 + 18); } else { g.moveTo(62, h / 2); g.lineTo(74, h / 2 + 12); g.lineTo(96, h / 2 - 12); }
      g.stroke();
      g.fillStyle = '#f3efe6'; g.font = '800 84px "Inter Tight", sans-serif'; g.textBaseline = 'middle'; g.fillText(amount, 136, h / 2 - 22);
      g.fillStyle = col; g.font = '600 36px "JetBrains Mono", monospace'; g.fillText(label.toUpperCase(), 140, h / 2 + 50);
    });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    s.scale.set(2.5, 0.86, 1); s.userData = { life: 0, from: mouth.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.6, 0.4, 0)), drift: (receipts.length % 2 ? 1 : -1) * (0.5 + Math.random() * 0.6) };
    truck.add(s); receipts.push(s);
    if (receipts.length > 8) { const o = receipts.shift(); truck.remove(o); o.material.map.dispose(); o.material.dispose(); }
  };

  /* ---------- per-frame state ---------- */
  const cam = { p: new THREE.Vector3(...PRESETS.hero.p), t: new THREE.Vector3(...PRESETS.hero.t), f: 30, dusk: 1, v: 9 };
  const want = { p: new THREE.Vector3(), t: new THREE.Vector3(), f: 30, dusk: 1, v: 9 };
  const tmp = new THREE.Vector3(); const tmpQ = new THREE.Quaternion(); const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  addEventListener('pointermove', (e) => { pointer.x = (e.clientX / innerWidth) * 2 - 1; pointer.y = (e.clientY / innerHeight) * 2 - 1; }, { passive: true });
  let assemble = reduce ? 1 : 0, started = false, time = 0, odo = 0, wheelAngle = 0;
  const odoEl = $('#odo');
  const clock = new THREE.Clock();
  setHorizon(1);

  // camera moves on a sphere around the truck, so a transition never passes through it
  const C = new THREE.Vector3(0, 1.6, 0.5);
  const sph = (p) => { const x = p[0] - C.x, y = p[1] - C.y, z = p[2] - C.z; const r = Math.hypot(x, y, z); return { r, az: Math.atan2(x, z), el: Math.asin(y / r) }; };
  function aim(A, Bp, k, orbitT) {
    const pa = PRESETS[A], pb = PRESETS[Bp] || pa; const t = smooth(clamp(k));
    const sa = sph(pa.p), sb = sph(pb.p);
    let dAz = sb.az - sa.az; if (dAz > Math.PI) dAz -= Math.PI * 2; if (dAz < -Math.PI) dAz += Math.PI * 2;
    const r = Math.max(lerp(sa.r, sb.r, t), 9 + Math.sin(t * Math.PI) * 4), az = sa.az + dAz * t, el = lerp(sa.el, sb.el, t);
    want.p.set(C.x + r * Math.cos(el) * Math.sin(az), C.y + r * Math.sin(el), C.z + r * Math.cos(el) * Math.cos(az));
    want.t.set(lerp(pa.t[0], pb.t[0], t), lerp(pa.t[1], pb.t[1], t), lerp(pa.t[2], pb.t[2], t));
    want.f = lerp(pa.f, pb.f, t); want.dusk = lerp(pa.dusk, pb.dusk, t); want.v = lerp(pa.v, pb.v, t);
    const orbit = lerp(pa.o, pb.o, t) * (orbitT - 0.5); // a slow drift while the section scrolls
    tmp.copy(want.p).sub(want.t); tmp.applyAxisAngle(THREE.Object3D.DEFAULT_UP, orbit); want.p.copy(want.t).add(tmp);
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
    lineMat.opacity = 0.55 * solid + 0.1;

    // camera: critically damped towards the scroll target, plus a little pointer parallax
    const k = 1 - Math.exp(-dt * 3.4);
    pointer.sx += (pointer.x - pointer.sx) * k; pointer.sy += (pointer.y - pointer.sy) * k;
    cam.p.lerp(want.p, k); cam.t.lerp(want.t, k); cam.f = lerp(cam.f, want.f, k); cam.dusk = lerp(cam.dusk, want.dusk, k); cam.v = lerp(cam.v, want.v, k * 0.6);
    camera.position.copy(cam.p);
    camera.position.x += pointer.sx * 0.7; camera.position.y += -pointer.sy * 0.35;
    camera.lookAt(cam.t); if (Math.abs(camera.fov - cam.f) > 0.01) { camera.fov = cam.f; camera.updateProjectionMatrix(); }
    skyU.uDusk.value = cam.dusk; setHorizon(cam.dusk); rim.intensity = 0.5 + cam.dusk * 1.6;

    // motion: the world streams past a truck that stays put
    const v = (reduce ? 0.3 : 1) * cam.v * (started ? 1 : 0);
    roadU.uOff.value -= v * dt;
    for (const o of world) { o.g.position.z += v * dt; if (o.g.position.z > 40) o.g.position.z -= o.loop; }
    wheelAngle -= (v * dt) / 0.52; for (const w of wheels) w.rotation.x = wheelAngle;
    truck.position.y = Math.sin(time * 9) * 0.012 + Math.sin(time * 2.3) * 0.008;
    truck.rotation.z = Math.sin(time * 1.6) * 0.004;
    odo += v * dt * 0.06; if (odoEl) odoEl.textContent = odo.toFixed(1).padStart(5, '0');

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
   9. Start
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

// Abu Dhabi, low-poly "early console game" sets. Every set: { scene, camera, bloom?, update(t, lt, o) }
// lt = seconds since the shot started, o.dur = shot length. update() is a pure function of time.
import * as G from '../lib/gl.js';
import * as M from '../lib/motion.js';
const { THREE } = G;

// ------------------------------------------------------------------ helpers
let SEED = 1;
const rnd = () => M.hash01(SEED++, 7);
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length) % arr.length];

const MATS = new Map();
function mat(color, o = {}) {
  const k = color + JSON.stringify(o);
  if (!MATS.has(k)) MATS.set(k, new THREE.MeshLambertMaterial({ color, flatShading: true, ...o }));
  return MATS.get(k);
}
function mesh(geo, m, x = 0, y = 0, z = 0, parent) {
  const me = new THREE.Mesh(geo, m);
  me.position.set(x, y, z);
  me.castShadow = true; me.receiveShadow = true;
  if (parent) parent.add(me);
  return me;
}
const box = (w, h, d, color, x, y, z, parent, o) => mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'object' ? color : mat(color, o), x, y + h / 2, z, parent);
const cyl = (rt, rb, h, seg, color, x, y, z, parent) => mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof color === 'object' ? color : mat(color), x, y + h / 2, z, parent);

function canvasTex(w, h, paint, rep = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  paint(c.getContext('2d'), w, h);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.repeat.set(...rep);
  tx.magFilter = THREE.NearestFilter;   // chunky texels: the console look
  return tx;
}
function texRep(base, rx, ry) { const t = base.clone(); t.repeat.set(rx, ry); t.needsUpdate = true; return t; }

// glass curtain-wall windows; lit = fraction of warm lit windows (night/dusk)
function windowTex(glass, frame, lit = 0, seed = 1) {
  return canvasTex(32, 32, (g, w, h) => {
    g.fillStyle = frame; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const on = M.hash01(x + y * 4, seed) < lit;
      g.fillStyle = on ? '#ffd98a' : glass;
      g.fillRect(x * 8 + 1, y * 8 + 1, 6, 6);
    }
  });
}
function noiseTex(base, spread, seed = 3, size = 64) {
  return canvasTex(size, size, (g, w, h) => {
    const [r, gg, b] = M.hexRgb(base);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = 1 + (M.hash01(x + y * w, seed) - 0.5) * spread;
      g.fillStyle = `rgb(${r * k | 0},${gg * k | 0},${b * k | 0})`; g.fillRect(x, y, 1, 1);
    }
  });
}
function tileTex(a, b, n = 8, seed = 5) {
  return canvasTex(64, 64, (g, w, h) => {
    const s = w / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      g.fillStyle = M.mix(a, b, M.hash01(x + y * n, seed) * 0.6); g.fillRect(x * s, y * s, s, s);
      g.strokeStyle = 'rgba(0,0,0,0.12)'; g.strokeRect(x * s + 0.5, y * s + 0.5, s - 1, s - 1);
    }
  });
}

function sky(scene, top, mid, bottom, { sun = null, sunColor = '#fff3c4', sunSize = 0.03 } = {}) {
  const geo = new THREE.SphereGeometry(900, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(top) }, mid: { value: new THREE.Color(mid) }, bot: { value: new THREE.Color(bottom) },
      sun: { value: new THREE.Vector3(...(sun || [0, -1, 0])).normalize() }, sunC: { value: new THREE.Color(sunColor) }, sunS: { value: sun ? sunSize : 0 } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `uniform vec3 top, mid, bot, sunC, sun; uniform float sunS; varying vec3 vP;
      void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(clamp(h*2.2,0.,1.), 0.8)) : mix(mid, bot, clamp(-h*6.,0.,1.));
        float d = 1.0 - dot(normalize(vP), sun); if (sunS > 0.0) { float disk = 1.0 - smoothstep(sunS*0.6, sunS, d); float halo = exp(-d / (sunS*6.0)) * 0.5; c = mix(c, sunC, clamp(disk + halo, 0., 1.)); } gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const me = new THREE.Mesh(geo, m); me.renderOrder = -1; scene.add(me);
  return me;
}

function lights(scene, { sky: skyC = '#bfe3ff', ground = '#c9a77a', hemi = 1.1, sun = '#fff1d6', sunI = 2.2, dir = [40, 60, 30], shadow = true, span = 60, target = [0, 0, 0] } = {}) {
  scene.add(new THREE.HemisphereLight(skyC, ground, hemi));
  const d = new THREE.DirectionalLight(sun, sunI);
  d.position.set(target[0] + dir[0], target[1] + dir[1], target[2] + dir[2]);
  d.target.position.set(...target); scene.add(d.target);
  if (shadow) {
    d.castShadow = true; d.shadow.mapSize.set(1024, 1024);
    const c = d.shadow.camera; c.left = -span; c.right = span; c.top = span; c.bottom = -span; c.near = 1; c.far = 400;
    d.shadow.bias = -0.0008;
  }
  scene.add(d);
  return d;
}

// ---- water: a low-poly grid, displaced from t (pure)
function water(scene, size, seg, color, y = 0, { shin = 60, spec = '#ffffff', amp = 0.25, cx = 0, cz = 0 } = {}) {
  const geo = new THREE.PlaneGeometry(size, size, seg, seg); geo.rotateX(-Math.PI / 2);
  const m = new THREE.MeshPhongMaterial({ color, shininess: shin, specular: spec, flatShading: true });
  const me = new THREE.Mesh(geo, m); me.position.set(cx, y, cz); me.receiveShadow = true; scene.add(me);
  const pos = geo.attributes.position, base = Float32Array.from(pos.array);
  return (t) => {
    for (let i = 0; i < pos.count; i++) {
      const x = base[i * 3], z = base[i * 3 + 2];
      pos.array[i * 3 + 1] = amp * (Math.sin(x * 0.18 + t * 1.3) + Math.sin(z * 0.23 - t * 1.1) * 0.8 + Math.sin((x + z) * 0.5 + t * 2.1) * 0.3);
    }
    pos.needsUpdate = true; geo.computeVertexNormals();
  };
}

// ---- palm tree
function palm(parent, x, z, h = 9, s = 1, seed = 1) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s); parent.add(g);
  const lean = (M.hash01(seed, 2) - 0.5) * 0.25, segs = 5;
  const trunkM = mat('#8a6a46');
  let px = 0, py = 0;
  for (let i = 0; i < segs; i++) {
    const sh = h / segs;
    const c = mesh(new THREE.CylinderGeometry(0.28 - i * 0.03, 0.34 - i * 0.03, sh * 1.05, 6), trunkM, px, py + sh / 2, 0, g);
    c.rotation.z = lean * (i / segs);
    px += Math.sin(lean * (i / segs)) * -sh; py += sh;
  }
  const crown = new THREE.Group(); crown.position.set(px, py, 0); g.add(crown);
  const frondM = mat('#3f7a2c', { side: THREE.DoubleSide });
  const fg = new THREE.ConeGeometry(0.7, 4.6, 3); fg.translate(0, 2.3, 0); fg.scale(1, 1, 0.25);
  const fronds = [];
  for (let i = 0; i < 9; i++) {
    const piv = new THREE.Group(); piv.rotation.y = (i / 9) * Math.PI * 2 + seed; crown.add(piv);
    const f = mesh(fg, frondM, 0, 0, 0, piv); f.rotation.x = 1.1 + (i % 2) * 0.35; fronds.push(f);
  }
  for (let i = 0; i < 3; i++) mesh(new THREE.SphereGeometry(0.25, 5, 4), mat('#6b4a22'), Math.cos(i * 2) * 0.3, -0.2, Math.sin(i * 2) * 0.3, crown);
  return (t) => fronds.forEach((f, i) => { f.rotation.x = 1.1 + (i % 2) * 0.35 + 0.06 * Math.sin(t * 1.7 + i + seed); });
}

// ---- people: blocky figures with a walk cycle
const SKIN = ['#c98d5e', '#a8714a', '#e0b08a', '#7a4f33'];
function person(parent, { top = '#ffffff', bottom = '#2b2b2b', skin = pick(SKIN), robe = false, headwear = null, s = 1 } = {}) {
  const g = new THREE.Group(); g.scale.setScalar(s); parent.add(g);
  const legL = new THREE.Group(), legR = new THREE.Group();
  legL.position.set(-0.13, 0.9, 0); legR.position.set(0.13, 0.9, 0); g.add(legL, legR);
  mesh(new THREE.BoxGeometry(0.2, 0.9, 0.22), mat(bottom), 0, -0.45, 0, legL);
  mesh(new THREE.BoxGeometry(0.2, 0.9, 0.22), mat(bottom), 0, -0.45, 0, legR);
  if (robe) mesh(new THREE.CylinderGeometry(0.28, 0.36, 1.0, 6), mat(top), 0, 0.55, 0, g);   // kandura / abaya skirt
  mesh(new THREE.BoxGeometry(0.52, 0.62, 0.3), mat(top), 0, 1.22, 0, g);
  const armL = new THREE.Group(), armR = new THREE.Group();
  armL.position.set(-0.33, 1.5, 0); armR.position.set(0.33, 1.5, 0); g.add(armL, armR);
  mesh(new THREE.BoxGeometry(0.14, 0.62, 0.16), mat(top), 0, -0.3, 0, armL);
  mesh(new THREE.BoxGeometry(0.14, 0.62, 0.16), mat(top), 0, -0.3, 0, armR);
  mesh(new THREE.BoxGeometry(0.3, 0.32, 0.3), mat(skin), 0, 1.72, 0, g);
  if (headwear === 'ghutra') { mesh(new THREE.BoxGeometry(0.36, 0.2, 0.36), mat('#f4f4f2'), 0, 1.86, 0, g); mesh(new THREE.BoxGeometry(0.38, 0.38, 0.12), mat('#f4f4f2'), 0, 1.66, 0.14, g); mesh(new THREE.BoxGeometry(0.37, 0.05, 0.37), mat('#1b1b1b'), 0, 1.95, 0, g); }
  else if (headwear === 'shayla') { mesh(new THREE.BoxGeometry(0.38, 0.42, 0.38), mat('#141414'), 0, 1.7, 0.02, g); mesh(new THREE.BoxGeometry(0.31, 0.2, 0.05), mat(skin), 0, 1.72, -0.18, g); }
  else mesh(new THREE.BoxGeometry(0.32, 0.1, 0.32), mat('#2a1d14'), 0, 1.92, 0, g);
  const pose = { legL, legR, armL, armR };
  // walk: phase in cycles; amount 0 = standing
  g.walk = (ph, amt = 1) => {
    const a = Math.sin(ph * Math.PI * 2) * 0.55 * amt;
    legL.rotation.x = a; legR.rotation.x = -a; armL.rotation.x = -a * 0.8; armR.rotation.x = a * 0.8;
    g.children.forEach(() => {}); g.position.y = Math.abs(Math.sin(ph * Math.PI * 2)) * 0.05 * amt;
  };
  g.sit = () => { legL.rotation.x = -1.45; legR.rotation.x = -1.45; armL.rotation.x = 0.3; armR.rotation.x = 0.3; };
  g.pose = pose;
  return g;
}
const OUTFITS = [
  { top: '#f6f6f2', bottom: '#f6f6f2', robe: true, headwear: 'ghutra' },
  { top: '#151515', bottom: '#151515', robe: true, headwear: 'shayla' },
  { top: '#3d6fb6', bottom: '#2a3140' }, { top: '#d94b3a', bottom: '#30343c' }, { top: '#f0e6d2', bottom: '#5b6b7d' },
  { top: '#2e8b6a', bottom: '#e8e0cc' }, { top: '#f6f6f2', bottom: '#f6f6f2', robe: true, headwear: 'ghutra' },
];
// a crowd of walkers along straight paths; returns updater
function walkers(parent, n, { x0, x1, z0, z1, speed = 1.3, dirs = [1, -1], outfits = OUTFITS, axis = 'x' }) {
  const ws = [];
  for (let i = 0; i < n; i++) {
    const p = person(parent, pick(outfits));
    ws.push({ p, a: rr(0, 1), lane: rr(z0, z1), dir: pick(dirs), sp: speed * rr(0.8, 1.15), ph: rnd() });
  }
  return (t) => ws.forEach((w) => {
    const L = x1 - x0, d = ((w.a * L + w.dir * w.sp * t) % L + L) % L;
    const x = x0 + d;
    if (axis === 'x') { w.p.position.x = x; w.p.position.z = w.lane; w.p.rotation.y = w.dir > 0 ? Math.PI / 2 : -Math.PI / 2; }
    else { w.p.position.z = x; w.p.position.x = w.lane; w.p.rotation.y = w.dir > 0 ? 0 : Math.PI; }
    w.p.walk(w.ph + t * w.sp * 0.9);
  });
}

// ---- cars
function car(parent, color, { sport = false, suv = false } = {}) {
  const g = new THREE.Group(); parent.add(g);
  const body = mat(color, { }), glass = mat('#1d2a33'), tyre = mat('#141414'), rim = mat('#b8bcc2');
  if (sport) {
    box(1.95, 0.55, 4.4, body, 0, 0.3, 0, g);
    const cab = box(1.6, 0.5, 2.0, glass, 0, 0.85, 0.15, g); cab.scale.set(1, 1, 1);
    box(1.7, 0.08, 1.2, body, 0, 1.35, 0.25, g);
    box(1.9, 0.12, 0.3, body, 0, 0.95, 2.0, g);   // rear wing
    box(0.35, 0.12, 0.05, mat('#ffffff', { emissive: '#ffffcc' }), -0.65, 0.6, -2.21, g); box(0.35, 0.12, 0.05, mat('#ffffff', { emissive: '#ffffcc' }), 0.65, 0.6, -2.21, g);
    box(0.4, 0.1, 0.05, mat('#ff2a1a', { emissive: '#aa0000' }), -0.65, 0.65, 2.21, g); box(0.4, 0.1, 0.05, mat('#ff2a1a', { emissive: '#aa0000' }), 0.65, 0.65, 2.21, g);
  } else {
    const h = suv ? 0.9 : 0.6;
    box(1.9, h, 4.4, body, 0, 0.35, 0, g);
    box(1.75, suv ? 0.75 : 0.6, suv ? 2.6 : 2.2, glass, 0, 0.35 + h, suv ? 0.3 : 0.1, g);
    box(1.6, 0.06, suv ? 2.4 : 2.0, body, 0, 0.35 + h + (suv ? 0.75 : 0.6), suv ? 0.3 : 0.1, g);
  }
  const wheels = [];
  for (const [x, z] of [[-0.95, -1.4], [0.95, -1.4], [-0.95, 1.4], [0.95, 1.4]]) {
    const w = mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.28, 10), tyre, x, 0.38, z, g); w.rotation.z = Math.PI / 2;
    const r = mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.3, 6), rim, x * 1.01, 0.38, z, g); r.rotation.z = Math.PI / 2;
    wheels.push(w, r);
  }
  g.roll = (dist) => wheels.forEach((w) => { w.rotation.x = dist / 0.38; });
  return g;
}

// ---- towers
function tower(parent, x, z, w, d, h, tex, { round = false, cap = null, top = '#d9dde2' } = {}) {
  const m = new THREE.MeshLambertMaterial({ map: texRep(tex, Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(h / 3))), flatShading: true });
  const geo = round ? new THREE.CylinderGeometry(w / 2 * 0.85, w / 2, h, 10) : new THREE.BoxGeometry(w, h, d);
  const me = mesh(geo, m, x, h / 2, z, parent);
  if (round) me.scale.z = d / w;
  if (cap) { const c = mesh(new THREE.ConeGeometry(w * 0.3, h * 0.12, 6), mat(top), x, h + h * 0.06, z, parent); }
  else box(w * 0.7, 1.2, d * 0.7, top, x, h, z, parent);
  return me;
}
// Etihad-like curved tower: stacked slices that bulge and lean back
function curvedTower(parent, x, z, h, w, tex) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const n = 14, m = new THREE.MeshLambertMaterial({ map: texRep(tex, 3, 2), flatShading: true });
  for (let i = 0; i < n; i++) {
    const p = i / n, bul = Math.sin(Math.PI * Math.min(1, p * 1.05)) * 0.35 + 0.75;
    const sh = h / n;
    const me = mesh(new THREE.CylinderGeometry(w / 2 * bul, w / 2 * bul, sh * 1.02, 10), m, 0, sh * (i + 0.5), -Math.pow(p, 2.2) * w * 0.6, g);
    me.scale.z = 0.62;
  }
  return g;
}

// ---- domes / minarets / arches
function dome(parent, x, y, z, r, color, { drum = 0.4, finial = '#d8b45a', segs = 16, squash = 1.12 } = {}) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  cyl(r * 0.98, r, r * drum, segs, color, 0, 0, 0, g);
  const dm = mesh(new THREE.SphereGeometry(r, segs, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat(color), 0, r * drum, 0, g);
  dm.scale.y = squash;
  cyl(r * 0.03, r * 0.06, r * 0.5, 6, finial, 0, r * drum + r * squash - 0.05, 0, g);
  mesh(new THREE.SphereGeometry(r * 0.07, 6, 4), mat(finial), 0, r * drum + r * squash + r * 0.38, 0, g);
  return g;
}
function minaret(parent, x, z, h, color, gold = '#d8b45a') {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  cyl(1.6, 1.8, h * 0.08, 8, color, 0, 0, 0, g);
  cyl(1.05, 1.25, h * 0.55, 8, color, 0, h * 0.08, 0, g);
  cyl(1.45, 1.1, h * 0.04, 8, color, 0, h * 0.63, 0, g);
  cyl(0.85, 1.0, h * 0.18, 8, color, 0, h * 0.67, 0, g);
  cyl(1.2, 0.9, h * 0.03, 8, color, 0, h * 0.85, 0, g);
  cyl(0.65, 0.75, h * 0.07, 8, color, 0, h * 0.88, 0, g);
  const c = mesh(new THREE.SphereGeometry(0.75, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat(gold), 0, h * 0.95, 0, g); c.scale.y = 1.6;
  cyl(0.06, 0.08, 1.6, 4, gold, 0, h * 0.95 + 1.1, 0, g);
  return g;
}
function arcade(parent, x0, x1, z, h, color, step = 3, { rot = 0, depth = 3 } = {}) {
  const g = new THREE.Group(); g.position.set(0, 0, z); g.rotation.y = rot; parent.add(g);
  const len = x1 - x0;
  box(len, h * 0.22, depth, color, x0 + len / 2, h * 0.78, 0, g);
  for (let x = x0; x <= x1 + 0.01; x += step) {
    box(0.55, h * 0.78, 0.55, color, x, 0, depth / 2 - 0.3, g);
    box(0.5, 0.35, 0.5, '#d8b45a', x, h * 0.62, depth / 2 - 0.3, g);   // gold palm capital
  }
  box(len, 0.2, depth, '#e9e6df', x0 + len / 2, 0, 0, g);
  return g;
}

// ---- the real Abu Dhabi skyline, left to right as seen from the Corniche side:
// Al Bahr Towers (honeycomb), Aldar HQ (the coin), Capital Gate (leaning), Burj Mohammed bin Rashid
// (slanted crown), ADNOC HQ (fins), Nation Towers (sky bridge), Etihad Towers (five curves), beige mid-rises.
// night: windows glow. ox shifts the whole skyline, z0 is its depth.
function adSkyline(scene, { ox = 0, z0 = -420, night = false, sx = 0.7 } = {}) {
  const X = (dx) => ox + dx * sx;
  const em = (tex, rx, ry, k = 0.75) => {
    const map = texRep(tex, rx, ry);
    return night ? new THREE.MeshLambertMaterial({ map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: k, flatShading: true })
      : new THREE.MeshLambertMaterial({ map, flatShading: true });
  };
  const lit = night ? 0.55 : 0.12;
  const glassBlue = windowTex(night ? '#2d3a66' : '#7fa3c8', night ? '#1a2038' : '#d9dde3', lit, 31);
  const glassGreen = windowTex(night ? '#24405a' : '#6f9fae', night ? '#16242e' : '#cfd8da', lit, 32);
  const glassGrey = windowTex(night ? '#2f3346' : '#8d9cb0', night ? '#1c1f2c' : '#c9ccd2', lit, 33);
  const sandWin = windowTex(night ? '#3a3040' : '#8c7d70', night ? '#4a3c34' : '#e2d3bb', night ? 0.5 : 0.05, 34);
  const diamond = canvasTex(32, 32, (c, w, h) => {
    c.fillStyle = night ? '#1c2440' : '#8fb2cf'; c.fillRect(0, 0, w, h);
    if (night) { for (let i = 0; i < 6; i++) { c.fillStyle = '#ffd98a'; c.fillRect(M.hash01(i, 9) * w, M.hash01(i, 10) * h, 4, 3); } }
    c.strokeStyle = night ? '#3b4670' : '#e8edf2'; c.lineWidth = 2;
    c.beginPath(); c.moveTo(0, 0); c.lineTo(w, h); c.moveTo(w, 0); c.lineTo(0, h); c.stroke();
  });
  const honey = canvasTex(32, 32, (c, w, h) => {
    c.fillStyle = night ? '#3a2e22' : '#c99a4e'; c.fillRect(0, 0, w, h);
    c.strokeStyle = night ? '#ffcf7a' : '#f3e1b8'; c.lineWidth = 2;
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) { const cx = x * 11 + (y % 2) * 5.5, cy = y * 11; c.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; c.lineTo(cx + 5 * Math.cos(a), cy + 5 * Math.sin(a)); } c.closePath(); c.stroke(); }
  });
  const Z = (dz) => z0 + dz;
  // shoreline + low beige city fabric
  box(1400, 2, 160, night ? '#3d3346' : '#a89488', ox, -1, Z(-20), scene);
  for (let i = 0; i < 70; i++) {
    const x = ox - 330 + i * 10 + rr(-3, 3), h = rr(14, 42);
    box(rr(8, 14), h, rr(8, 14), em(sandWin, 2, Math.max(1, Math.round(h / 5)), 0.5), x, 0, Z(rr(5, 50)), scene);
  }
  // Al Bahr Towers: two round towers in a honeycomb screen
  for (const dx of [0, 30]) { const c = mesh(new THREE.CylinderGeometry(11, 12, 120, 16), em(honey, 8, 12, 0.6), X(-175 + dx), 60, Z(10), scene); void c; }
  // Aldar HQ: the standing disc
  const disc = mesh(new THREE.CylinderGeometry(40, 40, 14, 40), em(diamond, 12, 2, 0.6), X(-122), 46, Z(30), scene);
  disc.rotation.x = Math.PI / 2; disc.rotation.z = 0.35;
  // Capital Gate: tapering tower, leaning 18 degrees
  const cgGeo = new THREE.CylinderGeometry(9, 13, 150, 8); cgGeo.translate(0, 75, 0);
  const cg = mesh(cgGeo, em(diamond, 6, 14, 0.6), X(-62), 0, Z(0), scene); cg.rotation.z = -0.31;
  // Burj Mohammed bin Rashid: the tallest, a slab with a slanted crown
  const slab = new THREE.Shape(); slab.moveTo(-12, 0); slab.lineTo(12, 0); slab.lineTo(12, 205); slab.lineTo(-12, 186); slab.closePath();
  const bg = new THREE.ExtrudeGeometry(slab, { depth: 18, bevelEnabled: false }); bg.translate(0, 0, -9);
  bg.computeBoundingBox();
  const uv = bg.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  mesh(bg, em(glassGreen, 1, 1, 0.8), X(-26), 0, Z(-10), scene);
  // ADNOC HQ: slim square tower with white vertical fins and a stepped top
  box(16, 175, 16, em(glassBlue, 4, 40, 0.8), X(4), 0, Z(5), scene);
  for (const fx of [-8.3, -2.8, 2.8, 8.3]) box(0.8, 172, 0.8, night ? '#9fb0d0' : '#f2f4f6', X(4) + fx, 0, Z(5) + 8.4, scene);
  box(12, 8, 12, night ? '#c8d4ee' : '#e9edf2', X(4), 175, Z(5), scene);
  box(7, 9, 7, night ? '#c8d4ee' : '#e9edf2', X(4), 183, Z(5), scene);
  // Nation Towers: two towers joined by a sky bridge near the top
  box(19, 158, 19, em(glassGrey, 4, 36, 0.8), X(34), 0, Z(-5), scene);
  box(19, 136, 19, em(glassGrey, 4, 30, 0.8), X(62), 0, Z(5), scene);
  box(24, 7, 10, night ? '#d8deea' : '#f1f2f4', X(48), 120, Z(0), scene);
  // Etihad Towers: five curved towers
  for (let i = 0; i < 5; i++) curvedTower(scene, X(88 + i * 22), Z(25) - (i % 2) * 14, 165 - i * 13, 15, glassBlue);
  if (night) for (const m of MATS.values()) void m;
}

// ================================================================== SETS
// shot 1: rooftop at pink sunset over the Corniche skyline
export function skylineSet() {
  SEED = 100;
  const scene = new THREE.Scene(), cam = G.camera(52, 0.5, 1500);
  scene.fog = new THREE.Fog('#e9a9a6', 200, 900);
  sky(scene, '#5b5fb0', '#f2a5a2', '#f5b38f', { sun: [0.6, 0.06, -1], sunColor: '#ffe2b0', sunSize: 0.012 });
  lights(scene, { sky: '#d9a6c8', ground: '#7d5a52', hemi: 1.0, sun: '#ffc79a', sunI: 2.0, dir: [60, 25, -90], span: 40, target: [0, 20, 30] });
  const wt = water(scene, 1400, 60, '#5d6fa8', -0.5, { amp: 0.35, spec: '#ffc8a0', shin: 40, cz: -300 });
  const winDusk = windowTex('#7a8fb8', '#c9c2c8', 0.18, 2), winDusk2 = windowTex('#566c9c', '#a9a7b6', 0.25, 9), winDusk3 = windowTex('#9cb0cc', '#dcd6d0', 0.1, 4);
  void winDusk; void winDusk2; void winDusk3;
  adSkyline(scene, { ox: 10, z0: -420 });
  // foreground rooftop: parapet, AC units, water tanks, satellite dish
  const roof = new THREE.Group(); scene.add(roof);
  box(60, 1, 40, '#c9b8a2', 0, 28, 30, roof);
  box(60, 1.3, 0.8, '#d9c8b0', 0, 29, 10.4, roof);
  const roofTex = new THREE.MeshLambertMaterial({ map: texRep(tileTex('#cdb89c', '#b29a7d'), 10, 7), flatShading: true });
  mesh(new THREE.BoxGeometry(60, 0.05, 40), roofTex, 0, 29.03, 30, roof);
  for (const [x, z] of [[-6, 16], [-2.5, 17], [6, 20]]) { box(2.6, 1.6, 1.6, '#e4e1dc', x, 29, z, roof); cyl(0.55, 0.55, 0.12, 10, '#555', x, 30.6, z, roof); }
  cyl(1.4, 1.4, 2.6, 10, '#efece6', -11, 29, 22, roof); cyl(1.4, 1.4, 2.6, 10, '#efece6', -8, 29, 24, roof);
  const dish = mesh(new THREE.SphereGeometry(1.1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 3), mat('#f2f2f2', { side: THREE.DoubleSide }), 9, 31, 15, roof); dish.rotation.x = -1.2;
  cyl(0.08, 0.08, 2, 4, '#777', 9, 29, 15.4, roof);
  // birds circling far
  const birds = [];
  for (let i = 0; i < 7; i++) { const b = mesh(new THREE.ConeGeometry(0.6, 1.8, 3), mat('#3a2f3f'), 0, 0, 0, scene); b.rotation.z = Math.PI / 2; birds.push(b); }
  return { scene, camera: cam, bloom: 0, update(t, u, o) { const lt = o.lt;
    wt(t);
    birds.forEach((b, i) => { const a = t * 0.25 + i * 0.6; b.position.set(-30 + Math.cos(a) * (20 + i * 3), 62 + Math.sin(a * 2 + i) * 2, -60 + Math.sin(a) * 12); b.rotation.y = -a; });
    const p = lt / 1.875;
    G.lookFrom(cam, [M.lerp(-3, -1, p), 36, M.lerp(30, 25, p)], [M.lerp(14, 16, p), 30, -400]);
  } };
}

// shot 2: Sheikh Zayed Grand Mosque. Wide, low white frontage; main pointed dome with a gold crescent,
// rows of medium domes either side, dozens of small domes on the arcades, four slender corner minarets,
// dark-blue reflecting pools along the front colonnade (gold palm capitals).
// SZGM dome profile: bulges slightly past its drum, then rises to a soft point (not a Taj onion).
function szgmDome(parent, x, y, z, r, { segs = 20, drum = 0.35, crescent = true } = {}) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  const white = mat('#f6f5f1'), gold = mat('#d9b25a', { emissive: '#3a2a08' });
  cyl(r * 0.92, r * 0.95, r * drum, segs, white, 0, 0, 0, g);
  box(r * 2.0, r * 0.06, r * 2.0, white, 0, r * drum - r * 0.03, 0, g).visible = false;
  const pts = [];
  for (let i = 0; i <= 14; i++) {
    const a = i / 14;                                    // 0 base -> 1 tip
    const rad = r * (1.0 + 0.06 * Math.sin(Math.PI * Math.min(1, a * 2.2))) * Math.pow(Math.cos(a * Math.PI / 2), 0.85);
    pts.push(new THREE.Vector2(Math.max(rad, 0.001), a * r * 1.32));
  }
  const dm = mesh(new THREE.LatheGeometry(pts, segs), white, 0, r * drum, 0, g);
  const top = r * drum + r * 1.32;
  cyl(r * 0.035, r * 0.06, r * 0.22, 6, gold, 0, top - 0.05, 0, g);
  mesh(new THREE.SphereGeometry(r * 0.07, 8, 6), gold, 0, top + r * 0.26, 0, g);
  if (crescent) {
    const c = mesh(new THREE.TorusGeometry(r * 0.12, r * 0.025, 4, 12, Math.PI * 1.3), gold, 0, top + r * 0.48, 0, g);
    c.rotation.z = Math.PI * 0.85;
  }
  void dm;
  return g;
}
function szgmMinaret(parent, x, z, h) {
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const white = mat('#f6f5f1'), gold = mat('#d9b25a', { emissive: '#3a2a08' });
  box(4.2, h * 0.30, 4.2, white, 0, 0, 0, g);                       // square shaft (lower)
  box(5.0, 0.8, 5.0, white, 0, h * 0.30, 0, g);                      // balcony 1
  cyl(1.9, 2.1, h * 0.25, 8, white, 0, h * 0.30 + 0.8, 0, g);         // octagonal shaft
  cyl(2.6, 2.0, 0.8, 8, white, 0, h * 0.55 + 0.8, 0, g);              // balcony 2
  cyl(1.45, 1.6, h * 0.22, 12, white, 0, h * 0.55 + 1.6, 0, g);       // round shaft
  cyl(2.0, 1.5, 0.7, 12, white, 0, h * 0.77 + 1.6, 0, g);             // balcony 3
  cyl(1.1, 1.2, h * 0.08, 8, white, 0, h * 0.77 + 2.3, 0, g);         // lantern arcade
  const cap = mesh(new THREE.SphereGeometry(1.2, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), gold, 0, h * 0.85 + 2.3, 0, g); cap.scale.y = 1.7;
  cyl(0.07, 0.1, 2.2, 4, gold, 0, h * 0.85 + 4.2, 0, g);
  const c = mesh(new THREE.TorusGeometry(0.45, 0.09, 4, 10, Math.PI * 1.3), gold, 0, h * 0.85 + 6.7, 0, g); c.rotation.z = Math.PI * 0.85;
  return g;
}
function szgmArcade(parent, x0, x1, z, h, depth, step, domes = true, rotY = 0) {
  const g = new THREE.Group(); g.rotation.y = rotY; parent.add(g);
  const white = mat('#f6f5f1'), gold = mat('#d9b25a', { emissive: '#3a2a08' });
  const len = x1 - x0;
  box(len, h * 0.25, depth, white, x0 + len / 2, h * 0.75, z, g);          // entablature
  box(len, 0.6, depth + 0.6, white, x0 + len / 2, h, z, g);                 // roof lip
  for (let x = x0; x <= x1 + 0.01; x += step) {
    box(0.8, h * 0.75, 0.8, white, x, 0, z + depth / 2 - 0.5, g);           // column
    box(1.3, 0.9, 1.3, gold, x, h * 0.66, z + depth / 2 - 0.5, g);          // gold palm capital
    if (domes && x < x1 - step / 2) szgmDome(g, x + step / 2, h + 0.6, z, step * 0.36, { segs: 12, crescent: false, drum: 0.25 });
  }
  return g;
}

export function mosqueSet() {
  SEED = 200;
  const scene = new THREE.Scene(), cam = G.camera(50, 0.5, 2000);
  scene.fog = new THREE.Fog('#d4ebf7', 320, 1100);
  sky(scene, '#4aa6ec', '#aedaf5', '#dff0f8');
  lights(scene, { sky: '#cfe8ff', ground: '#e8dfcf', hemi: 1.15, sun: '#fff4dc', sunI: 2.5, dir: [-60, 80, 90], span: 140, target: [0, 0, -60] });
  const ground = new THREE.MeshLambertMaterial({ map: texRep(tileTex('#efede6', '#dcd6ca', 8, 11), 50, 50) });
  mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), ground, 0, 0, 0, scene);
  const white = mat('#f6f5f1');
  const g = new THREE.Group(); g.position.set(0, 0, -90); scene.add(g);
  const HW = 120, FZ = 55;                         // half width of the compound, front line
  box(HW * 2 + 10, 1.5, 150, '#ecebe6', 0, 0, -10, g);             // podium
  // prayer hall: wide and LOW, so the domes carry the silhouette
  box(110, 15, 60, white, 0, 1.5, -25, g);
  box(44, 6, 44, white, 0, 16.5, -25, g);                          // raised base of the main dome
  szgmDome(g, 0, 22.5, -25, 17, { segs: 28, drum: 0.45 });
  // rows of medium domes flanking the main dome (front + back), and corner domes
  for (const x of [-26, -42, 26, 42]) for (const z of [-5, -45]) szgmDome(g, x, 16.5, z, 6.5, { drum: 0.4 });
  for (const x of [-26, 26]) szgmDome(g, x, 16.5, -25, 7.5, { drum: 0.4 });
  for (const x of [-52, 52]) szgmDome(g, x, 16.5, -25, 5.5, { drum: 0.4 });
  // front colonnade across the full width + side arcades, each crowned with small domes
  szgmArcade(g, -HW, HW, FZ - 4, 10, 8, 8);
  szgmArcade(g, -HW, -60, -25, 10, 8, 8, true, 0).position.set(0, 0, 0);
  for (const sgn of [-1, 1]) {
    const side = new THREE.Group(); side.position.set(sgn * HW, 0, -10); g.add(side);
    szgmArcade(side, -60, 60, 0, 10, 8, 8, true, Math.PI / 2);
  }
  // main entrance portal with a gold-trimmed arch, centred on the front
  box(22, 13, 10, white, 0, 1.5, FZ - 6, g);
  box(11, 9, 0.6, '#e9e2cf', 0, 2.5, FZ - 0.7, g);
  box(11.6, 0.6, 0.7, '#d9b25a', 0, 11.6, FZ - 0.6, g);
  // four slender minarets at the compound's corners, far apart
  for (const [x, z] of [[-HW - 4, FZ + 2], [HW + 4, FZ + 2], [-HW - 4, -78], [HW + 4, -78]]) szgmMinaret(g, x, z, 92);
  // reflecting pools along the front: dark blue tiles, with a white walkway between them
  for (const x of [-62, 62]) {
    box(104, 0.6, 14, '#ecebe6', x, 0, -90 + FZ + 13, scene);
    mesh(new THREE.BoxGeometry(100, 0.1, 11), new THREE.MeshPhongMaterial({ color: '#1f4d78', shininess: 110, specular: '#ffffff' }), x, 0.62, -90 + FZ + 13, scene);
  }
  const people = new THREE.Group(); scene.add(people);
  const wk = walkers(people, 26, { x0: 110, x1: 210, z0: 40, z1: 75, speed: 1.2, axis: 'x' });
  const palms = [];
  for (let i = 0; i < 5; i++) palms.push(palm(scene, 150 + i * 16, -40 - (i % 2) * 6, 9, 1.2, i + 3));
  return { scene, camera: cam, update(t, u, o) { const lt = o.lt;
    wk(t); palms.forEach((f) => f(t));
    const p = lt / 1.875;
    G.lookFrom(cam, [M.lerp(226, 214, p), 4.5, M.lerp(120, 112, p)], [M.lerp(44, 38, p), 34, -100]);
  } };
}

// shot 3: Corniche street, palms, white sports car
export function streetSet() {
  SEED = 300;
  const scene = new THREE.Scene(), cam = G.camera(55, 0.3, 1200);
  scene.fog = new THREE.Fog('#cfe7f6', 90, 520);
  sky(scene, '#4aa6ec', '#a5d6f4', '#dff0f8');
  lights(scene, { sky: '#d2ebff', ground: '#cdbb9b', hemi: 1.05, sun: '#fff0d4', sunI: 2.4, dir: [50, 60, 40], span: 50, target: [0, 0, -20] });
  const asphalt = new THREE.MeshLambertMaterial({ map: texRep(noiseTex('#4a4a4f', 0.25, 4), 30, 80) });
  mesh(new THREE.PlaneGeometry(14, 600).rotateX(-Math.PI / 2), asphalt, 4, 0.01, -200, scene);
  for (let z = 80; z > -500; z -= 9) box(0.25, 0.02, 4, '#f2f2f2', 4, 0.01, z, scene);
  const pave = new THREE.MeshLambertMaterial({ map: texRep(tileTex('#d8cdb8', '#bfae92', 8, 21), 3, 100) });
  mesh(new THREE.BoxGeometry(8, 0.25, 600), pave, -7, 0.125, -200, scene);
  box(0.4, 0.3, 600, '#e7e2d8', -3.2, 0, -200, scene);
  mesh(new THREE.BoxGeometry(10, 0.2, 600), mat('#d9c7a3'), 16, 0.1, -200, scene);   // sand verge
  const wt = water(scene, 700, 40, '#2f9fc0', -0.3, { amp: 0.2, cx: 220, cz: -200 });
  const winDay = windowTex('#6fa6cf', '#e8ebee', 0, 6), winDay2 = windowTex('#3f7fae', '#cfd8df', 0, 8), winDay3 = windowTex('#9cc6de', '#f2efe8', 0, 13);
  for (let i = 0; i < 30; i++) {
    const z = 30 - i * 16 + rr(-3, 3), h = rr(30, 95);
    tower(scene, rr(-38, -28), z, rr(12, 18), rr(12, 18), h, pick([winDay, winDay2, winDay3]), { round: rnd() < 0.25 });
  }
  const palms = [];
  for (let z = 30; z > -260; z -= 13) palms.push(palm(scene, -9.5, z, 9, 1, z));
  for (let z = 24; z > -260; z -= 13) palms.push(palm(scene, 12, z, 8, 1, z * 3));
  // the hero car parked at the kerb, near camera
  const hero = car(scene, '#f3f3f1', { sport: true }); hero.position.set(-1.6, 0, 6); hero.rotation.y = 0.04;
  const traffic = [car(scene, '#1b1d22'), car(scene, '#c7ccd2', { suv: true }), car(scene, '#7c1f22')];
  const people = new THREE.Group(); scene.add(people);
  const wk = walkers(people, 12, { x0: -120, x1: 30, z0: -9.5, z1: -4.5, speed: 1.3, axis: 'z' });
  return { scene, camera: cam, update(t, u, o) { const lt = o.lt;
    wt(t); wk(t); palms.forEach((f) => f(t));
    traffic.forEach((c, i) => { const z = 40 - ((t * (11 + i * 3) + i * 55) % 260); c.position.set(i % 2 ? 6.5 : 2.2, 0, z); c.rotation.y = 0; c.roll(-z); });
    const p = lt / 1.40625;
    G.lookFrom(cam, [M.lerp(-4.6, -4.2, p), 1.5, M.lerp(14.5, 12.6, p)], [M.lerp(0.4, 0.2, p), 1.2, -30]);
  } };
}

// shot 4: Louvre Abu Dhabi lattice dome over water
export function louvreSet() {
  SEED = 400;
  const scene = new THREE.Scene(), cam = G.camera(58, 0.3, 1500);
  scene.fog = new THREE.Fog('#d7ecf6', 120, 700);
  sky(scene, '#4aa6ec', '#b0dbf4', '#e4f3f8');
  lights(scene, { sky: '#dff1ff', ground: '#c8c1b4', hemi: 1.0, sun: '#fff3dc', sunI: 2.6, dir: [-30, 80, 20], span: 70, target: [0, 0, -40] });
  const wt = water(scene, 900, 70, '#3aa9c4', 0, { amp: 0.16, spec: '#ffffff', shin: 80 });
  const g = new THREE.Group(); g.position.set(0, 0, -55); scene.add(g);
  // museum blocks: white cubes on the water
  for (let i = 0; i < 22; i++) {
    const w = rr(4, 9), h = rr(2.5, 6), x = rr(-42, 42), z = rr(-35, 10);
    if (Math.hypot(x, z) > 44) continue;
    box(w, h, rr(5, 12), '#f1efe8', x, 0, z, g);
  }
  box(100, 1.2, 80, '#e9e4d8', 0, -0.6, 0, g);
  // the dome: a shallow cap with a lattice texture, on four hidden piers
  const lattice = canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = '#d7d9dc'; c.fillRect(0, 0, w, h);
    c.strokeStyle = '#8f949a'; c.lineWidth = 3;
    for (let k = -w; k < w * 2; k += 14) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k + h, h); c.stroke(); c.beginPath(); c.moveTo(k, h); c.lineTo(k + h, 0); c.stroke(); }
    for (let k = 0; k < w; k += 21) { c.beginPath(); c.moveTo(k, 0); c.lineTo(k, h); c.stroke(); }
  }, [8, 8]);
  lattice.magFilter = THREE.LinearFilter;
  const capGeo = new THREE.SphereGeometry(80, 40, 10, 0, Math.PI * 2, 0, 0.62);
  const cap = mesh(capGeo, new THREE.MeshLambertMaterial({ map: lattice, side: THREE.DoubleSide }), 0, -55, 0, g);
  cap.scale.y = 1.0;
  const rim = mesh(new THREE.TorusGeometry(80 * Math.sin(0.62), 0.9, 4, 48), mat('#e1e3e5'), 0, -55 + 80 * Math.cos(0.62), 0, g); rim.rotation.x = Math.PI / 2;
  for (const [x, z] of [[-30, -30], [30, -30], [-30, 30], [30, 30]]) cyl(1.6, 1.6, 15, 8, '#e5e1d8', x, 0, z, g);
  // light rays: dappled spots on the floor under the dome
  const spots = canvasTex(128, 128, (c, w, h) => {
    c.clearRect(0, 0, w, h);
    for (let i = 0; i < 120; i++) { c.fillStyle = 'rgba(255,248,220,0.55)'; c.beginPath(); c.ellipse(M.hash01(i, 3) * w, M.hash01(i, 4) * h, 2.2, 1.4, M.hash01(i, 5) * 3, 0, 7); c.fill(); }
  }, [3, 3]);
  mesh(new THREE.PlaneGeometry(110, 110).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: spots, transparent: true, depthWrite: false }), 0, 0.05, -55, scene);
  // the promenade edge with two friends sitting, legs over the water
  box(30, 1.2, 8, '#e8e2d4', -2, 0, 13, scene);
  const a = person(scene, { top: '#f6f6f2', bottom: '#f6f6f2', robe: false, headwear: 'ghutra' }), b = person(scene, { top: '#1f2a44', bottom: '#2b2b2b' });
  a.sit(); b.sit(); a.position.set(-1.9, 0.3, 9.4); b.position.set(-0.3, 0.3, 9.4); a.rotation.y = 0.1; b.rotation.y = -0.1;
  a.pose.armR.rotation.z = 0.5; b.pose.armL.rotation.x = -0.6;
  const boats = [];
  for (let i = 0; i < 3; i++) { const k = new THREE.Group(); box(1, 0.4, 3.2, i ? '#e0453a' : '#f2c94c', 0, 0, 0, k); const r = person(k, { top: '#f4a259', bottom: '#2b2b2b', s: 0.8 }); r.sit(); r.position.y = 0.1; scene.add(k); boats.push(k); }
  return { scene, camera: cam, update(t, u, o) { const lt = o.lt;
    wt(t);
    boats.forEach((k, i) => { k.position.set(-30 + i * 22 + Math.sin(t * 0.3 + i) * 3, 0.15 + Math.sin(t * 2 + i) * 0.05, -12 - i * 6); k.rotation.y = 0.4 + i; });
    a.pose.armL.rotation.x = -0.3 + 0.08 * Math.sin(t * 2);
    const p = lt / 1.40625;
    G.lookFrom(cam, [M.lerp(-2.5, -0.5, p), 4.2, M.lerp(18.5, 17, p)], [M.lerp(-3, -1.5, p), 14, -60]);
  } };
}

// shot 5: Ferrari World. The huge red soft-triangle roof with its glass funnel, and the tallest coaster:
// a yellow top-hat climbing far above the roof, a train of riders (hands up) cresting mid-shot and dropping.
export function ferrariSet() {
  SEED = 500;
  const scene = new THREE.Scene(), cam = G.camera(50, 0.5, 2000);
  scene.fog = new THREE.Fog('#f2d2b4', 300, 1200);
  sky(scene, '#4b8fdc', '#f1c9a2', '#f6dcc0', { sun: [0.9, 0.12, -0.6], sunColor: '#fff1cf', sunSize: 0.02 });
  lights(scene, { sky: '#ffe2c4', ground: '#b98a63', hemi: 1.0, sun: '#ffd2a0', sunI: 2.6, dir: [120, 50, 40], span: 140, target: [0, 0, 20] });
  const ground = new THREE.MeshLambertMaterial({ map: texRep(tileTex('#e6dccb', '#cdbfa6', 8, 51), 50, 50) });
  mesh(new THREE.PlaneGeometry(1200, 1200).rotateX(-Math.PI / 2), ground, 0, 0, 0, scene);

  // ---- the roof: soft triangle, red, bevelled edges, sitting on a dark glass wall
  const R = 105;
  const tri = (rr) => { const s = new THREE.Shape(); for (let i = 0; i <= 96; i++) { const a = (i / 96) * Math.PI * 2, r = rr * (1 + 0.13 * Math.cos(3 * a)); const x = Math.cos(a + Math.PI / 2) * r, y = Math.sin(a + Math.PI / 2) * r; if (i === 0) s.moveTo(x, y); else s.lineTo(x, y); } return s; };
  const rg = new THREE.ExtrudeGeometry(tri(R), { depth: 2, bevelEnabled: true, bevelThickness: 9, bevelSize: 14, bevelSegments: 4, curveSegments: 4 });
  rg.rotateX(-Math.PI / 2);
  const roof = mesh(rg, new THREE.MeshLambertMaterial({ color: '#c3121f', flatShading: true }), 0, 16, -70, scene);
  roof.rotation.y = 0.3;
  const wg = new THREE.ExtrudeGeometry(tri(R * 0.93), { depth: 16, bevelEnabled: false, curveSegments: 4 }); wg.rotateX(-Math.PI / 2);
  const wall = mesh(wg, new THREE.MeshPhongMaterial({ color: '#5a7590', shininess: 80, specular: '#cfe4f5' }), 0, 0, -70, scene); wall.rotation.y = 0.3;
  // red ribs radiating on the roof for texture
  for (let i = 0; i < 24; i++) { const a = (i / 24) * Math.PI * 2; const rib = box(1.2, 0.6, R * 0.8, '#a50e1a', 0, 27.2, 0, scene); rib.position.set(Math.cos(a) * R * 0.45, 27.2, -70 + Math.sin(a) * R * 0.45); rib.rotation.y = -a + Math.PI / 2; }
  // the glass funnel rising from the middle
  const fun = mesh(new THREE.CylinderGeometry(15, 4, 30, 18, 1, true), new THREE.MeshPhongMaterial({ color: '#cfe3f2', shininess: 120, specular: '#ffffff', side: THREE.DoubleSide, transparent: true, opacity: 0.85 }), 0, 30, -70, scene);
  void fun;

  // ---- the coaster: a top hat in the plane z = ZC, in front of the roof
  const ZC = 60;
  const P = [[-170, 3], [-110, 3], [-55, 3.5], [-24, 5], [-13, 16], [-8.5, 38], [-6, 62], [-2.5, 70], [2.5, 70], [6, 62], [8.5, 38], [13, 16], [24, 5], [60, 6], [100, 12], [140, 8]];
  const curve = new THREE.CatmullRomCurve3(P.map(([x, y]) => new THREE.Vector3(x, y, ZC)), false, 'centripetal');
  const yellow = mat('#f5c518', { emissive: '#3a2a00' }), grey = mat('#9aa3ab');
  for (const dz of [-0.75, 0.75]) { const tg = new THREE.TubeGeometry(curve, 600, 0.28, 6); tg.translate(0, 0, dz); mesh(tg, yellow, 0, 0, 0, scene); }
  const spine = new THREE.TubeGeometry(curve, 600, 0.45, 6); spine.translate(0, -0.7, 0); mesh(spine, yellow, 0, 0, 0, scene);
  // supports: columns under the low track, a lattice tower inside the top hat
  const L = curve.getLength();
  for (let s = 0; s < L; s += 7) { const p = curve.getPointAt(s / L); if (Math.abs(p.x) > 16 && p.y > 2) cyl(0.35, 0.45, p.y - 0.8, 6, grey, p.x, 0, ZC, scene); }
  for (const x of [-7, 7]) for (const dz of [-2.5, 2.5]) cyl(0.5, 0.7, 64, 6, grey, x * 0.8, 0, ZC + dz, scene);
  for (let y = 8; y < 64; y += 8) { box(12, 0.4, 0.4, grey, 0, y, ZC - 2.5, scene); box(12, 0.4, 0.4, grey, 0, y, ZC + 2.5, scene); }
  // ---- train timing: energy-based speed, precomputed (pure lookups in update)
  const N = 2000, ys = [], tAt = new Float32Array(N + 1);
  for (let i = 0; i <= N; i++) ys.push(curve.getPointAt(i / N).y);
  const yTop = Math.max(...ys), vTop = 9;
  const speed = (y) => Math.sqrt(vTop * vTop + 2 * 9.8 * Math.max(0, yTop - y));
  for (let i = 1; i <= N; i++) tAt[i] = tAt[i - 1] + (L / N) / speed((ys[i] + ys[i - 1]) / 2);
  const iTop = ys.indexOf(yTop);
  const sAtTime = (tt) => {                                   // time since the top -> arc length
    const target = tAt[iTop] + tt;
    let lo = 0, hi = N;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tAt[m] < target) lo = m; else hi = m; }
    return M.clamp(lo / N, 0, 1) * L;
  };
  const cars = [];
  for (let c = 0; c < 6; c++) {
    const g = new THREE.Group(); g.scale.setScalar(1.3); scene.add(g);
    box(2.3, 0.9, 2.6, '#d61a1a', 0, -0.2, 0, g);
    box(2.3, 0.5, 0.3, '#d61a1a', 0, 0.7, 1.15, g);           // seat back
    for (const x of [-0.55, 0.55]) {
      const r = person(g, pick([OUTFITS[2], OUTFITS[3], OUTFITS[4], OUTFITS[5], { top: '#f2f2f2', bottom: '#30343c' }]), );
      r.scale.setScalar(1.0); r.sit(); r.position.set(x, -0.05, 0.3); r.rotation.y = Math.PI;
      r.pose.armL.rotation.x = -2.9; r.pose.armR.rotation.x = -2.9; r.pose.armL.rotation.z = -0.25; r.pose.armR.rotation.z = 0.25;
    }
    cars.push(g);
  }
  const side = new THREE.Vector3(0, 0, 1), f = new THREE.Vector3(), up = new THREE.Vector3(), xx = new THREE.Vector3(), mtx = new THREE.Matrix4();
  // crowd + palms in front
  const people = new THREE.Group(); scene.add(people);
  const wk = walkers(people, 22, { x0: -30, x1: 40, z0: 98, z1: 112, speed: 1.2, axis: 'x' });
  const palms = [];
  for (let i = 0; i < 6; i++) palms.push(palm(scene, (i < 3 ? -48 : 26) + (i % 3) * 9, 92 + (i % 2) * 5, 10, 1.3, i + 50));
  return { scene, camera: cam, update(t, u, o) { const lt = o.lt;
    wk(t); palms.forEach((pf) => pf(t));
    const s0 = sAtTime(lt + 0.45);                            // already over the top as the shot opens, then the drop
    cars.forEach((g, c) => {
      const s = M.clamp(s0 - c * 3.6, 0.5, L - 0.5);
      const p = curve.getPointAt(s / L);
      f.copy(curve.getTangentAt(s / L)).normalize();
      up.crossVectors(side, f).normalize();
      xx.crossVectors(up, f).normalize();
      mtx.makeBasis(xx, up, f);
      g.quaternion.setFromRotationMatrix(mtx);
      g.position.copy(p).addScaledVector(up, 0.55);
    });
    const p = lt / 1.40625;
    G.lookFrom(cam, [M.lerp(22, 17, p), 44, M.lerp(116, 110, p)], [M.lerp(0, 2, p), 47, 58]);
  } };
}

// shot 6: Liwa desert at golden hour, camels, 4x4
export function desertSet() {
  SEED = 600;
  const scene = new THREE.Scene(), cam = G.camera(50, 0.5, 2000);
  scene.fog = new THREE.Fog('#f1b98a', 180, 900);
  sky(scene, '#5d80c4', '#f6c48e', '#f4a96c', { sun: [-0.8, 0.09, -1], sunColor: '#fff0c6', sunSize: 0.02 });
  lights(scene, { sky: '#ffd7a8', ground: '#a86b3e', hemi: 0.75, sun: '#ffb46a', sunI: 3.0, dir: [-90, 22, -100], span: 60, target: [0, 0, -20] });
  const geo = new THREE.PlaneGeometry(1400, 1400, 140, 140); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const H = (x, z) => 12 * Math.sin(x * 0.012 + 1.1) * Math.cos(z * 0.009) + 7 * Math.sin((x + z) * 0.021 + 2) + 4 * Math.abs(Math.sin(x * 0.03 - z * 0.02)) + 2 * Math.sin(z * 0.06 + x * 0.01);
  for (let i = 0; i < pos.count; i++) pos.setY(i, H(pos.getX(i), pos.getZ(i)));
  geo.computeVertexNormals();
  const sand = new THREE.MeshLambertMaterial({ map: texRep(noiseTex('#e3a868', 0.12, 31), 60, 60), flatShading: true });
  const dunes = new THREE.Mesh(geo, sand); dunes.receiveShadow = true; scene.add(dunes);
  // camel caravan along a ridge
  function camel() {
    const g = new THREE.Group(); scene.add(g);
    const c = '#b07a45';
    box(1.0, 1.0, 2.6, c, 0, 2.0, 0, g);
    const hump = mesh(new THREE.SphereGeometry(0.7, 6, 4), mat(c), 0, 3.0, 0.1, g); hump.scale.set(1, 0.8, 1.2);
    const neck = box(0.4, 1.6, 0.4, c, 0, 2.3, -1.4, g); neck.rotation.x = -0.5;
    box(0.4, 0.4, 0.9, c, 0, 3.55, -2.05, g);
    const legs = [];
    for (const [x, z] of [[-0.3, -1], [0.3, -1], [-0.3, 1], [0.3, 1]]) { const l = new THREE.Group(); l.position.set(x, 2.1, z); g.add(l); mesh(new THREE.BoxGeometry(0.22, 2.1, 0.22), mat(c), 0, -1.05, 0, l); legs.push(l); }
    const saddle = box(1.1, 0.25, 1.0, '#9b2d2d', 0, 3.4, 0.9, g);
    g.legs = legs; void saddle;
    return g;
  }
  const camels = [], riders = [];
  for (let i = 0; i < 5; i++) {
    const c = camel(); camels.push(c);
    if (i % 2 === 0) { const r = person(c, OUTFITS[0]); r.sit(); r.position.set(0, 2.75, 0.9); riders.push(r); }
  }
  const suv = car(scene, '#efefea', { suv: true }); suv.scale.setScalar(1.05);
  const palms = [palm(scene, 70, -150, 11, 1.4, 4), palm(scene, 78, -160, 9, 1.3, 9), palm(scene, 62, -168, 12, 1.4, 12)];
  return { scene, camera: cam, update(t, u, o) { const lt = o.lt;
    palms.forEach((f) => f(t));
    camels.forEach((c, i) => {
      const x = -30 + i * 6.5 + t * 1.4 - 20, z = -36 - i * 1.2;
      c.position.set(x, H(x, z), z); c.rotation.y = -Math.PI / 2 + 0.15;
      c.legs.forEach((l, j) => { l.rotation.x = Math.sin(t * 3.2 + i + (j % 2 ? Math.PI : 0) + (j > 1 ? Math.PI / 2 : 0)) * 0.4; });
    });
    const sx = 40 - t * 6, sz = -95;
    suv.position.set(sx, H(sx, sz) + 0.1, sz); suv.rotation.y = -Math.PI / 2; suv.rotation.z = Math.atan2(H(sx + 2, sz) - H(sx - 2, sz), 4); suv.roll(sx);
    const p = lt / 1.875;
    const cx = M.lerp(-24, -14, p), cz = -8;
    G.lookFrom(cam, [cx, H(cx, cz) + 4.2, cz], [cx + 10, H(cx + 10, -60) + 6, -80]);
  } };
}

// shot 7: Qasr Al Watan
export function palaceSet() {
  SEED = 700;
  const scene = new THREE.Scene(), cam = G.camera(50, 0.5, 1500);
  scene.fog = new THREE.Fog('#d9ecf6', 160, 800);
  sky(scene, '#4aa6ec', '#a3d4f2', '#dff0f8');
  lights(scene, { sky: '#e0f0ff', ground: '#d8c9a8', hemi: 1.05, sun: '#fff1d8', sunI: 2.6, dir: [40, 70, 70], span: 90, target: [0, 0, -60] });
  const stone = '#f3ede1', sandstone = '#e4d3b0';
  const ground = new THREE.MeshLambertMaterial({ map: texRep(tileTex('#efe7d6', '#d8c8a8', 8, 41), 50, 50) });
  mesh(new THREE.PlaneGeometry(700, 700).rotateX(-Math.PI / 2), ground, 0, 0, 0, scene);
  const g = new THREE.Group(); g.position.set(0, 0, -95); scene.add(g);
  box(150, 4, 60, sandstone, 0, 0, 0, g);
  box(110, 20, 46, stone, 0, 4, 0, g);
  for (let x = -50; x <= 50; x += 7) { box(3, 13, 1, '#c9b48a', x, 7, 23.1, g); box(2.2, 2.2, 1.1, '#c9b48a', x, 21, 23.2, g); }   // arched recesses
  box(46, 30, 30, stone, 0, 4, 4, g);
  box(20, 22, 1, '#c9b48a', 0, 4, 19.1, g);
  dome(g, 0, 34, 4, 18, stone, { drum: 0.6, squash: 1.15, finial: '#d3ae55' });
  for (const x of [-42, 42]) dome(g, x, 24, 4, 8, stone, { drum: 0.5, finial: '#d3ae55' });
  for (const x of [-64, 64]) { box(18, 26, 40, stone, x, 4, 0, g); dome(g, x, 30, 0, 6, stone, { drum: 0.5, finial: '#d3ae55' }); }
  // fountains along the axis
  const jets = [];
  for (let i = 0; i < 5; i++) {
    const z = -40 + i * 16;
    box(10, 0.8, 10, '#e9e0cc', 0, 0, z, scene);
    mesh(new THREE.BoxGeometry(8.6, 0.1, 8.6), new THREE.MeshPhongMaterial({ color: '#4fb3d4', shininess: 90 }), 0, 0.82, z, scene);
    const jm = new THREE.MeshLambertMaterial({ color: '#eaf8ff', transparent: true, opacity: 0.75, emissive: '#7fb8d0' });
    const j = mesh(new THREE.ConeGeometry(0.5, 1, 6), jm, 0, 0, z, scene); jets.push(j);
  }
  // flag on a mast
  cyl(0.15, 0.2, 30, 6, '#c9c9c9', 30, 0, -10, scene);
  const flagTex = canvasTex(60, 30, (c) => {
    c.fillStyle = '#00732f'; c.fillRect(15, 0, 45, 10); c.fillStyle = '#ffffff'; c.fillRect(15, 10, 45, 10); c.fillStyle = '#000000'; c.fillRect(15, 20, 45, 10); c.fillStyle = '#ff0000'; c.fillRect(0, 0, 15, 30);
  });
  const fgeo = new THREE.PlaneGeometry(9, 4.5, 12, 1);
  const flag = mesh(fgeo, new THREE.MeshLambertMaterial({ map: flagTex, side: THREE.DoubleSide }), 34.6, 27.6, -10, scene);
  const fpos = fgeo.attributes.position, fbase = Float32Array.from(fpos.array);
  const palms = [];
  for (let i = 0; i < 8; i++) { palms.push(palm(scene, -18, -45 + i * 12, 8, 1, i)); palms.push(palm(scene, 18, -45 + i * 12, 8, 1, i + 20)); }
  const people = new THREE.Group(); scene.add(people);
  const wk = walkers(people, 10, { x0: -50, x1: 60, z0: -12, z1: -6, speed: 1.1, axis: 'z' });
  const wk2 = walkers(people, 8, { x0: -50, x1: 60, z0: 7, z1: 12, speed: 1.1, axis: 'z' });
  return { scene, camera: cam, update(t, u, o) { const lt = o.lt;
    palms.forEach((f) => f(t)); wk(t); wk2(t);
    jets.forEach((j, i) => { const h = 4 + Math.sin(t * 5 + i) * 0.4; j.scale.set(1, h, 1); j.position.y = 0.8 + h / 2; j.rotation.x = Math.PI; j.position.y = 0.8 + h / 2; });
    for (let i = 0; i < fpos.count; i++) { const x = fbase[i * 3] + 4.5; fpos.array[i * 3 + 2] = Math.sin(x * 0.9 - t * 6) * 0.35 * (x / 9); }
    fpos.needsUpdate = true; fgeo.computeVertexNormals();
    const p = lt / 1.40625;
    G.lookFrom(cam, [M.lerp(-6, -5, p), 3.0, M.lerp(68, 58, p)], [0, 30, -95]);
  } };
}

// shot 8: dhow at dusk, skyline lights, Corniche
export function dhowSet() {
  SEED = 800;
  const scene = new THREE.Scene(), cam = G.camera(50, 0.5, 1800);
  scene.fog = new THREE.Fog('#7a5f8e', 250, 1100);
  sky(scene, '#1d2463', '#d4869a', '#f0a07a', { sun: [-0.3, 0.015, -1], sunColor: '#ffcf9a', sunSize: 0.016 });
  lights(scene, { sky: '#8e7ab8', ground: '#3a2c3a', hemi: 0.9, sun: '#ff9f72', sunI: 1.6, dir: [-40, 12, -120], span: 40, target: [0, 0, -10], shadow: false });
  const wt = water(scene, 1600, 80, '#3d4c86', -0.3, { amp: 0.3, spec: '#ffb48c', shin: 30, cz: -300 });
  const winN = windowTex('#2b3158', '#1b1f38', 0.6, 3), winN2 = windowTex('#373c66', '#22263f', 0.45, 15);
  void winN; void winN2;
  adSkyline(scene, { ox: -60, z0: -430, night: true });
  // the dhow
  const d = new THREE.Group(); scene.add(d);
  const wood = '#7a4a26';
  const hull = mesh(new THREE.BoxGeometry(4, 2, 16), mat(wood), 0, 1, 0, d);
  const bow = mesh(new THREE.ConeGeometry(2.0, 5, 4), mat(wood), 0, 1.4, -10, d); bow.rotation.x = -Math.PI / 2; bow.rotation.y = Math.PI / 4; bow.scale.set(1, 1, 0.7);
  box(4.2, 0.3, 16.2, '#5a3519', 0, 2, 0, d);
  box(4, 2, 3, wood, 0, 2, 6, d);
  cyl(0.15, 0.2, 14, 5, '#5a3519', 0, 2, -1, d);
  const yard = cyl(0.1, 0.1, 18, 4, '#5a3519', 0, 0, 0, d); yard.rotation.z = 1.2; yard.position.set(0, 13, -2);
  const sail = new THREE.Shape(); sail.moveTo(-7.5, 3.8); sail.lineTo(8, 9.6); sail.lineTo(1.5, -8.0); sail.closePath();
  const sm = mesh(new THREE.ShapeGeometry(sail), mat('#f1e6cf', { side: THREE.DoubleSide, emissive: '#6a4a3a' }), 0.3, 13, -2, d); sm.rotation.y = Math.PI / 2 - 0.25;
  // string lights on the dhow
  for (let i = 0; i < 9; i++) mesh(new THREE.SphereGeometry(0.16, 5, 3), new THREE.MeshBasicMaterial({ color: '#ffd48a' }), 2.1, 2.4, -7 + i * 1.8, d);
  const crew = [person(d, OUTFITS[0]), person(d, OUTFITS[2])];
  crew[0].position.set(0.5, 2.1, 3); crew[1].position.set(-0.8, 2.1, -4); crew[0].rotation.y = 2.4; crew[1].rotation.y = 1.4;
  const birds = [];
  for (let i = 0; i < 5; i++) { const b = mesh(new THREE.ConeGeometry(0.5, 1.6, 3), mat('#2a2238'), 0, 0, 0, scene); b.rotation.z = Math.PI / 2; birds.push(b); }
  return { scene, camera: cam, bloom: 0.55, bloomThreshold: 0.7, bloomRadius: 0.5, update(t, u, o) { const lt = o.lt;
    wt(t);
    d.position.set(M.lerp(-3, 6, lt / 4), Math.sin(t * 1.3) * 0.25, -38); d.rotation.set(Math.sin(t * 1.1) * 0.03, Math.PI / 2 - 0.35, Math.sin(t * 0.9) * 0.04);
    birds.forEach((b, i) => { const a = t * 0.3 + i; b.position.set(-40 + i * 9 + t * 4, 38 + Math.sin(a * 3) * 1.5 + i, -90); });
    const p = lt / 3.75;
    G.lookFrom(cam, [M.lerp(14, 9, p), 5.5, M.lerp(18, 14, p)], [-6, 12, -120]);
  } };
}

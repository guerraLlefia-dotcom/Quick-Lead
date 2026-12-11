/* ==========================================================================
   CUBIC STRIKE - Shooter 3D en tercera persona (Three.js r128)
   ========================================================================== */
(function () {
'use strict';

if (typeof THREE === 'undefined') {
  document.body.insertAdjacentHTML('beforeend', '<p style="position:fixed;top:40%;width:100%;text-align:center;color:#ff8a8a;z-index:99">No se pudo cargar Three.js. Comprueba que existe lib/three.min.js o que tienes conexión a internet.</p>');
  return;
}

/* ------------------------------------------------------------------ CONFIG */
const CFG = {
  res: 0.7,              // escala de resolución interna (menor = más pixelado)
  sens: 0.0022,          // sensibilidad del ratón
  fireRate: 0.17,        // segundos entre disparos del jugador
  maxHp: 3,
  regenDelay: 3.0,       // segundos sin daño antes de regenerar
  regenRate: 24,         // vida por segundo
  enemyDmg: 1,
  enemyMelee: 28,
  lives: 5,              // vidas del jugador
  enemyRespawn: 3,       // segundos hasta que un bot muerto reaparece
  playerBulletSpeed: 700,
  enemyBulletSpeed: 350
};
const STEP = 0.55;       // altura máxima que se sube andando
const GRAV = 26;

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
function angDiff(a, b) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
const $ = (id) => document.getElementById(id);

/* ------------------------------------------------------------------ AUDIO */
const Snd = {
  ctx: null, master: null, noiseBuf: null,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.45;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  },
  noise(dur, f0, f1, vol, type, delay) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (delay || 0);
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const fl = this.ctx.createBiquadFilter(); fl.type = type || 'lowpass';
    fl.frequency.setValueAtTime(f0, t); fl.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(fl); fl.connect(g); g.connect(this.master);
    src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.02);
  },
  tone(type, f0, f1, dur, vol, delay) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + (delay || 0);
    const o = this.ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.start(t); o.stop(t + dur + 0.02);
  },
  play(name, v) {
    if (!this.ctx) return;
    v = v === undefined ? 1 : v;
    switch (name) {
      case 'shot':   this.noise(0.13, 3500, 400, 0.7 * v); this.tone('square', 240, 60, 0.1, 0.25 * v); break;
      case 'eshot':  this.noise(0.16, 1800, 300, 0.5 * v); this.tone('sawtooth', 150, 50, 0.13, 0.2 * v); break;
      case 'impact': this.noise(0.06, 4500, 1500, 0.28 * v); break;
      case 'hit':    this.tone('square', 520, 240, 0.07, 0.25 * v); break;
      case 'head':   this.tone('triangle', 900, 1800, 0.14, 0.35 * v); this.tone('square', 300, 100, 0.12, 0.2 * v); break;
      case 'knife':  this.noise(0.18, 600, 5500, 0.35 * v, 'bandpass'); break;
      case 'knifehit': this.noise(0.1, 2500, 500, 0.5 * v); this.tone('sawtooth', 200, 70, 0.15, 0.3 * v); break;
      case 'hurt':   this.tone('sawtooth', 170, 55, 0.25, 0.4 * v); this.noise(0.12, 1500, 200, 0.3 * v); break;
      case 'death':  this.tone('square', 320, 40, 0.5, 0.3 * v); this.noise(0.4, 2000, 100, 0.3 * v); break;
      case 'win':    [523, 659, 784, 1047].forEach((f, i) => this.tone('square', f, f, 0.18, 0.25, i * 0.15)); break;
      case 'tick':   this.tone('square', 880, 880, 0.08, 0.2); break;
      case 'lose':   [392, 330, 262, 196].forEach((f, i) => this.tone('sawtooth', f, f * 0.95, 0.3, 0.28, i * 0.22)); break;
    }
  }
};

/* ------------------------------------------------------------------ RENDER */
const canvasHost = $('game');
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1) * CFG.res);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;
canvasHost.appendChild(renderer.domElement);
const canvas = renderer.domElement;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0b0e1c);
scene.fog = new THREE.Fog(0x0b0e1c, 38, 95);
const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.1, 160);

window.addEventListener('resize', () => {
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
});

/* ---------------------------------------------------------------- TEXTURAS */
function makeTex(draw, size, repeat) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
function R(g, x, y, w, h, c) { g.fillStyle = c; g.fillRect(x, y, w, h); }
function speckle(g, s, n, cols) {
  for (let i = 0; i < n; i++) R(g, (Math.random() * s) | 0, (Math.random() * s) | 0, 1, 1, cols[(Math.random() * cols.length) | 0]);
}

const TEX = {};
TEX.noise = makeTex((g, s) => { R(g, 0, 0, s, s, '#ececec'); speckle(g, s, 14, ['#ffffff', '#d2d2d2', '#f6f6f6']); }, 8, true);
TEX.floor = makeTex((g, s) => {
  for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
    R(g, tx * 16, ty * 16, 16, 16, '#1d2442');
    R(g, tx * 16 + 1, ty * 16 + 1, 14, 14, (tx + ty) % 2 ? '#37436b' : '#3e4b7a');
    R(g, tx * 16 + 1, ty * 16 + 1, 14, 1, '#5a69a3');
    R(g, tx * 16 + 2, ty * 16 + 2, 1, 1, '#8696cc'); R(g, tx * 16 + 13, ty * 16 + 13, 1, 1, '#8696cc');
  }
  speckle(g, s, 40, ['#2c3659', '#46558a']);
}, 32, true);
TEX.wall = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#7b879f');
  R(g, 0, 0, s, 2, '#444d66'); R(g, 0, 16, s, 2, '#444d66');
  R(g, 0, 2, s, 1, '#a3aec6'); R(g, 0, 18, s, 1, '#a3aec6');
  R(g, 0, 0, 2, s, '#444d66'); R(g, 16, 0, 2, s, '#444d66');
  R(g, 0, 24, s, 6, '#56648c'); R(g, 0, 21, s, 1, '#2ee6e6');
  [[4, 5], [12, 5], [22, 5], [28, 5], [4, 22], [28, 22]].forEach(p => R(g, p[0], p[1], 2, 2, '#d3dbee'));
  speckle(g, s, 60, ['#6d7992', '#8a96ae']);
}, 32, true);
function containerTex(col, dark, light) {
  return makeTex((g, s) => {
    R(g, 0, 0, s, s, col);
    for (let x = 2; x < s - 2; x += 4) { R(g, x, 2, 1, s - 4, dark); R(g, x + 1, 2, 1, s - 4, light); }
    R(g, 0, 0, s, 2, dark); R(g, 0, s - 2, s, 2, dark); R(g, 0, 0, 2, s, dark); R(g, s - 2, 0, 2, s, dark);
    R(g, 12, 12, 8, 3, '#111'); R(g, 13, 13, 6, 1, '#ffd23f');
  }, 32, true);
}
TEX.cont = [
  containerTex('#2d97a6', '#1b5d68', '#4cc4d3'),
  containerTex('#c23b2b', '#7a2218', '#ee6a57'),
  containerTex('#dcab2c', '#8b6a12', '#fbd75e'),
  containerTex('#5560d0', '#2f3786', '#7f8af2')
];
TEX.crate = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#b8742c');
  for (let i = 2; i < 14; i++) { R(g, i, i, 1, 1, '#8c551e'); R(g, 15 - i, i, 1, 1, '#8c551e'); }
  R(g, 0, 0, s, 2, '#6a3a12'); R(g, 0, s - 2, s, 2, '#6a3a12'); R(g, 0, 0, 2, s, '#6a3a12'); R(g, s - 2, 0, 2, s, '#6a3a12');
  speckle(g, s, 20, ['#cf8a3c', '#a2631f']);
}, 16, true);
TEX.col = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#4a5068');
  R(g, 0, 0, 2, s, '#2b2f40'); R(g, 14, 0, 2, s, '#2b2f40');
  R(g, 7, 0, 2, s, '#38f2ff'); R(g, 6, 0, 1, s, '#1a8b97'); R(g, 9, 0, 1, s, '#1a8b97');
  speckle(g, s, 18, ['#5c6382', '#3b4054']);
}, 16, true);
TEX.plat = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#59607a'); R(g, 2, 2, 12, 12, '#666e8c');
  for (let x = 0; x < 16; x++) { R(g, x, 0, 1, 2, ((x >> 2) & 1) ? '#ffcc00' : '#1a1a1a'); R(g, x, 14, 1, 2, ((x >> 2) & 1) ? '#1a1a1a' : '#ffcc00'); }
  speckle(g, s, 14, ['#747c9b', '#4a516b']);
}, 16, true);
TEX.low = makeTex((g, s) => {
  R(g, 0, 0, s, s, '#8d92a0'); R(g, 0, 5, s, 6, '#d83a3a');
  for (let x = 0; x < 16; x += 4) R(g, x, 5, 2, 6, '#f2f2f2');
  R(g, 0, 0, s, 1, '#b8bdca'); speckle(g, s, 20, ['#7a7f8d', '#a0a5b2']);
}, 16, true);

/* ---------------------------------------------------------------- MATERIALES */
const lam = (tex, color) => new THREE.MeshLambertMaterial({ map: tex, color: color === undefined ? 0xffffff : color });
const M = {
  floor: lam(TEX.floor), wall: lam(TEX.wall), crate: lam(TEX.crate), col: lam(TEX.col),
  plat: lam(TEX.plat), low: lam(TEX.low), cont: TEX.cont.map(t => lam(t)), step: lam(TEX.plat),
  dark: new THREE.MeshLambertMaterial({ color: 0x1a1d2c })
};
const basic = (c) => new THREE.MeshBasicMaterial({ color: c });
const unitBox = new THREE.BoxGeometry(1, 1, 1);

function boxGeo(w, h, d, unit) {
  unit = unit || 2;
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv;
  const sc = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
    const i = f * 4 + v;
    uv.setXY(i, uv.getX(i) * sc[f][0] / unit, uv.getY(i) * sc[f][1] / unit);
  }
  return g;
}

/* ------------------------------------------------------------------- MAPA */
const colliders = [];          // {x0,x1,z0,z1,top}
const BOUND = 27;

function addSolid(cx, cz, w, d, h, mat, y0) {
  y0 = y0 || 0;
  const m = new THREE.Mesh(boxGeo(w, h, d), mat);
  m.position.set(cx, y0 + h / 2, cz);
  m.castShadow = true; m.receiveShadow = true;
  scene.add(m);
  colliders.push({ x0: cx - w / 2, x1: cx + w / 2, z0: cz - d / 2, z1: cz + d / 2, top: y0 + h });
  return m;
}
function addDeco(cx, cy, cz, w, h, d, mat) {
  const m = new THREE.Mesh(unitBox, mat);
  m.scale.set(w, h, d); m.position.set(cx, cy, cz);
  scene.add(m);
  return m;
}

function buildLevel() {
  // Suelo: bloques grandes instanciados
  const tiles = 14, ts = 4;
  const floorMesh = new THREE.InstancedMesh(boxGeo(ts, 0.5, ts), M.floor, tiles * tiles);
  const mat4 = new THREE.Matrix4(), col = new THREE.Color();
  let k = 0;
  for (let i = 0; i < tiles; i++) for (let j = 0; j < tiles; j++) {
    mat4.setPosition(-26 + i * ts, -0.25, -26 + j * ts);
    floorMesh.setMatrixAt(k, mat4);
    const v = 0.82 + ((i * 7 + j * 3) % 5) * 0.045;
    col.setRGB(v, v, v * 1.02);
    floorMesh.setColorAt(k, col);
    k++;
  }
  floorMesh.instanceMatrix.needsUpdate = true;
  if (floorMesh.instanceColor) floorMesh.instanceColor.needsUpdate = true;
  floorMesh.receiveShadow = true;
  scene.add(floorMesh);

  // Suelo exterior oscuro
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ color: 0x0c1020 }));
  outer.rotation.x = -Math.PI / 2; outer.position.y = -0.6; scene.add(outer);

  // Muros perimetrales
  addSolid(0, -28, 58, 2, 6, M.wall);
  addSolid(0, 28, 58, 2, 6, M.wall);
  addSolid(-28, 0, 2, 58, 6, M.wall);
  addSolid(28, 0, 2, 58, 6, M.wall);

  // [tipo, cx, cz, w, d, h, extra]
  const OBST = [
    ['wall', -14, -14, 1, 20, 5], ['wall', -20, -14, 1, 20, 5],
    ['wall', 12.5, 8, 5, 1, 5], ['wall', 20.5, 8, 5, 1, 5],
    ['wall', 10, 14, 1, 12, 5], ['wall', 23, 14, 1, 12, 5],
    ['wall', 12, 20, 4, 1, 5], ['wall', 20, 20, 6, 1, 5],
    ['col', 5, 5, 1.4, 1.4, 5], ['col', -5, 5, 1.4, 1.4, 5], ['col', 5, -5, 1.4, 1.4, 5], ['col', -5, -5, 1.4, 1.4, 5],
    ['plat', 0, -14, 8, 6, 1.5], ['step', 0, -9.5, 4, 1, 0.5], ['step', 0, -10.5, 4, 1, 1.0],
    ['low', -10, 0, 5, 0.8, 1.2], ['low', 10, 0, 5, 0.8, 1.2], ['low', 0, 13, 6, 0.8, 1.2], ['low', -3, -21, 4, 0.8, 1.2],
    ['cont', -23, 8, 2.4, 7, 2.6, 0], ['cont', 22, -8, 7, 2.4, 2.6, 1], ['cont', 16, -20, 2.4, 6, 2.6, 2],
    ['cont', -8, 20, 6, 2.4, 2.6, 3], ['cont', 19.5, 16, 4.4, 2.2, 2.4, 1],
    ['crate', -8, 9, 1.6, 1.6, 1.6], ['crate', -6.4, 9.8, 1.2, 1.2, 1.2],
    ['crate', 9, -12, 2, 2, 2], ['crate', 11.2, -12.6, 1.6, 1.6, 1.2],
    ['crate', -18, 20, 1.8, 1.8, 1.8], ['crate', -20.2, 21.4, 1.4, 1.4, 1.4],
    ['crate', 4, 18, 1.6, 1.6, 1.6], ['crate', -24, -22, 2, 2, 2], ['crate', -22, -24.5, 1.6, 1.6, 1.6],
    ['crate', 24, -24, 2, 2, 2.4], ['crate', -17.8, -10, 1.6, 1.6, 1.6], ['crate', 14, 13, 1.6, 1.6, 1.6],
    ['crate', -12, -22, 1.6, 1.6, 1.6], ['crate', 12, 22.5, 1.6, 1.6, 1.6]
  ];
  const lampCols = [0x33f0ff, 0xff3fb4, 0xffd23f, 0x3dff7a];
  let colI = 0;
  OBST.forEach(o => {
    const t = o[0];
    let mat = M.wall;
    if (t === 'col') mat = M.col; else if (t === 'plat') mat = M.plat; else if (t === 'step') mat = M.step;
    else if (t === 'low') mat = M.low; else if (t === 'crate') mat = M.crate; else if (t === 'cont') mat = M.cont[o[6]];
    addSolid(o[1], o[2], o[3], o[4], o[5], mat);
    if (t === 'col') { // lámpara de neón sobre cada columna
      addDeco(o[1], 5.15, o[2], 0.7, 0.3, 0.7, basic(lampCols[colI % 4]));
      colI++;
    }
  });

  // Decoración: tiras de neón y puertas tecnológicas en los muros
  const neon = [0x33f0ff, 0xff3fb4, 0xffd23f, 0x3dff7a];
  addDeco(0, 4.2, -26.92, 52, 0.18, 0.1, basic(neon[0]));
  addDeco(0, 4.2, 26.92, 52, 0.18, 0.1, basic(neon[1]));
  addDeco(-26.92, 4.2, 0, 0.1, 0.18, 52, basic(neon[2]));
  addDeco(26.92, 4.2, 0, 0.1, 0.18, 52, basic(neon[3]));
  function door(x, z, side, color) {
    const along = side === 'n' || side === 's';
    const off = side === 'n' ? 0.15 : side === 's' ? -0.15 : side === 'w' ? 0.15 : -0.15;
    const px = along ? x : (side === 'w' ? -27 : 27) + off;
    const pz = along ? (side === 'n' ? -27 : 27) + off : z;
    const off2 = off * 1.9;
    addDeco(px, 2, pz, along ? 3.6 : 0.3, 4, along ? 0.3 : 3.6, M.dark);
    addDeco(along ? x : px + off2 - off, 1.9, along ? pz + off2 - off : z, along ? 2.6 : 0.12, 3.4, along ? 0.12 : 2.6, basic(color));
    addDeco(along ? x : px + off2 - off, 1.9, along ? pz + off2 - off : z, along ? 0.12 : 0.14, 3.4, along ? 0.14 : 0.12, M.dark);
  }
  door(-12, 0, 'n', neon[0]); door(12, 0, 'n', neon[1]);
  door(-14, 0, 's', neon[2]); door(14, 0, 's', neon[3]);
  door(0, -14, 'w', neon[1]); door(0, 14, 'w', neon[0]);
  door(0, -14, 'e', neon[3]); door(0, -2, 'e', neon[2]);
  // Paneles luminosos
  [[-20, 2.6, -26.9, 0], [20, 2.6, -26.9, 1], [-22, 2.6, 26.9, 2], [22, 2.6, 26.9, 3]].forEach(p => {
    addDeco(p[0], p[1], p[2], 1.6, 1.0, 0.08, basic(neon[p[3]]));
  });

  // Luces
  scene.add(new THREE.HemisphereLight(0xb4c0ff, 0x2a2f55, 0.95));
  const sun = new THREE.DirectionalLight(0xfff0dd, 0.85);
  sun.position.set(18, 42, 12);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const sc = sun.shadow.camera; sc.left = -42; sc.right = 42; sc.top = 42; sc.bottom = -42; sc.near = 5; sc.far = 110;
  sun.shadow.bias = -0.0008;
  scene.add(sun);
  [[5, 5.6, 5, 0], [-5, 5.6, 5, 1], [5, 5.6, -5, 2], [-5, 5.6, -5, 3]].forEach(p => {
    const l = new THREE.PointLight(lampCols[p[3]], 0.9, 24);
    l.position.set(p[0], p[1], p[2]); scene.add(l);
  });
}
buildLevel();

/* -------------------------------------------------- GEOMETRÍA / COLISIONES */
function segBox(ox, oy, oz, dx, dy, dz, x0, y0, z0, x1, y1, z1) {
  let tmin = 0, tmax = 1, a, b, t;
  if (Math.abs(dx) < 1e-9) { if (ox < x0 || ox > x1) return -1; }
  else { a = (x0 - ox) / dx; b = (x1 - ox) / dx; if (a > b) { t = a; a = b; b = t; } if (a > tmin) tmin = a; if (b < tmax) tmax = b; if (tmin > tmax) return -1; }
  if (Math.abs(dy) < 1e-9) { if (oy < y0 || oy > y1) return -1; }
  else { a = (y0 - oy) / dy; b = (y1 - oy) / dy; if (a > b) { t = a; a = b; b = t; } if (a > tmin) tmin = a; if (b < tmax) tmax = b; if (tmin > tmax) return -1; }
  if (Math.abs(dz) < 1e-9) { if (oz < z0 || oz > z1) return -1; }
  else { a = (z0 - oz) / dz; b = (z1 - oz) / dz; if (a > b) { t = a; a = b; b = t; } if (a > tmin) tmin = a; if (b < tmax) tmax = b; if (tmin > tmax) return -1; }
  return tmin;
}

// Primer impacto de un segmento contra el mundo (cajas + suelo). Devuelve t en [0,1] o 2 si no hay.
function rayWorld(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  let best = 2;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    const t = segBox(ax, ay, az, dx, dy, dz, c.x0, 0, c.z0, c.x1, c.top, c.z1);
    if (t >= 0 && t < best) best = t;
  }
  if (by < 0 && ay >= 0) { const t = ay / (ay - by); if (t < best) best = t; }
  return best;
}

function resolveCircle(e) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top <= e.y + STEP) continue;
    const cx = clamp(e.x, c.x0, c.x1), cz = clamp(e.z, c.z0, c.z1);
    const dx = e.x - cx, dz = e.z - cz, d2 = dx * dx + dz * dz;
    if (d2 < e.r * e.r) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2), p = (e.r - d) / d; e.x += dx * p; e.z += dz * p; }
      else {
        const l = e.x - c.x0, r = c.x1 - e.x, t = e.z - c.z0, b = c.z1 - e.z, m = Math.min(l, r, t, b);
        if (m === l) e.x = c.x0 - e.r; else if (m === r) e.x = c.x1 + e.r; else if (m === t) e.z = c.z0 - e.r; else e.z = c.z1 + e.r;
      }
    }
  }
}
function blockedAt(x, z, r, y) {
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top <= y + STEP) continue;
    const cx = clamp(x, c.x0, c.x1), cz = clamp(z, c.z0, c.z1);
    const dx = x - cx, dz = z - cz;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
function groundAt(x, z, y, r) {
  let g = 0;
  for (let i = 0; i < colliders.length; i++) {
    const c = colliders[i];
    if (c.top > g && c.top <= y + STEP + 0.001 && x > c.x0 - r * 0.6 && x < c.x1 + r * 0.6 && z > c.z0 - r * 0.6 && z < c.z1 + r * 0.6) g = c.top;
  }
  return g;
}
function physics(e, dt) {
  e.x += e.vx * dt; e.z += e.vz * dt;
  resolveCircle(e); resolveCircle(e);
  const g = groundAt(e.x, e.z, e.y, e.r);
  if (e.onGround && e.vy <= 0 && e.y - g <= 0.6) { e.y = g; e.vy = 0; }
  else {
    e.vy -= GRAV * dt; e.y += e.vy * dt;
    if (e.y <= g && e.vy <= 0) { e.y = g; e.vy = 0; e.onGround = true; } else e.onGround = false;
  }
}

/* ------------------------------------------------------------ PERSONAJES */
function faceTextures(cfg) {
  const enemy = cfg.type === 'enemy';
  const skin = enemy ? '#3a4054' : '#f2c28e';
  const skinD = enemy ? '#2b3040' : '#d9a574';
  const front = makeTex((g) => {
    R(g, 0, 0, 16, 16, enemy ? '#252a38' : skin);
    R(g, 0, 0, 16, 6, cfg.helmet); R(g, 0, 5, 16, 1, cfg.accent);
    if (enemy) {
      R(g, 1, 6, 14, 5, '#0b0d14');
      R(g, 3, 7, 3, 2, cfg.eye); R(g, 10, 7, 3, 2, cfg.eye);
      R(g, 6, 7, 1, 1, '#0b0d14'); R(g, 9, 7, 1, 1, '#0b0d14');
      R(g, 3, 6, 3, 1, '#0b0d14'); R(g, 10, 6, 3, 1, '#0b0d14');
      R(g, 4, 12, 8, 1, '#7b8499'); R(g, 4, 14, 8, 1, '#7b8499'); R(g, 4, 13, 8, 1, '#1a1d28');
      R(g, 1, 12, 1, 1, cfg.accent); R(g, 14, 12, 1, 1, cfg.accent);
    } else {
      R(g, 3, 8, 2, 3, '#101418'); R(g, 11, 8, 2, 3, '#101418');
      R(g, 3, 8, 1, 1, '#ffffff'); R(g, 11, 8, 1, 1, '#ffffff');
      R(g, 2, 6, 4, 1, '#5a3a1e'); R(g, 10, 6, 4, 1, '#5a3a1e');
      R(g, 6, 12, 4, 1, '#8a2a2a'); R(g, 5, 11, 1, 1, '#8a2a2a'); R(g, 10, 11, 1, 1, '#8a2a2a');
      R(g, 2, 11, 2, 1, '#f09a8a'); R(g, 12, 11, 2, 1, '#f09a8a');
    }
  }, 16, false);
  const side = makeTex((g) => {
    R(g, 0, 0, 16, 16, skin); R(g, 0, 0, 16, 6, cfg.helmet); R(g, 0, 5, 16, 1, cfg.accent);
    R(g, 6, 8, 4, 3, skinD);
  }, 16, false);
  const back = makeTex((g) => {
    R(g, 0, 0, 16, 16, skin); R(g, 0, 0, 16, 11, cfg.helmet); R(g, 0, 5, 16, 1, cfg.accent);
    R(g, 6, 8, 4, 2, cfg.accent);
  }, 16, false);
  const top = makeTex((g) => { R(g, 0, 0, 16, 16, cfg.helmet); R(g, 7, 0, 2, 16, cfg.accent); }, 16, false);
  const bottom = makeTex((g) => { R(g, 0, 0, 16, 16, skinD); }, 16, false);
  return { front, side, back, top, bottom };
}

class Character {
  constructor(cfg) {
    this.cfg = cfg;
    this.mats = [];
    const mk = (map) => { const m = new THREE.MeshLambertMaterial({ map: map }); this.mats.push(m); return m; };
    const flat = (c) => { const m = new THREE.MeshLambertMaterial({ color: c }); this.mats.push(m); return m; };
    const bas = (c) => new THREE.MeshBasicMaterial({ color: c });
    const piece = (w, h, d, mat, x, y, z, parent) => {
      const m = new THREE.Mesh(unitBox, mat);
      m.scale.set(w, h, d); m.position.set(x, y, z); m.castShadow = true; parent.add(m); return m;
    };
    const enemy = cfg.type === 'enemy';
    const skin = enemy ? '#3a4054' : '#f2c28e';

    this.root = new THREE.Group();
    this.body = new THREE.Group(); this.root.add(this.body);
    this.upper = new THREE.Group(); this.upper.position.y = 0.45; this.body.add(this.upper);

    const torsoTex = makeTex((g) => {
      R(g, 0, 0, 16, 16, cfg.body); R(g, 3, 2, 10, 7, cfg.plate); R(g, 7, 2, 2, 7, cfg.accent);
      R(g, 0, 12, 16, 2, '#1b1b24'); R(g, 7, 12, 2, 2, cfg.accent);
    }, 16, false);
    const armTex = makeTex((g) => {
      R(g, 0, 0, 16, 16, cfg.body); R(g, 0, 0, 16, 4, cfg.accent); R(g, 0, 11, 16, 5, enemy ? '#222633' : skin);
    }, 16, false);
    const legTex = makeTex((g) => {
      R(g, 0, 0, 16, 16, cfg.pants); R(g, 0, 6, 16, 2, cfg.accent); R(g, 0, 12, 16, 4, '#17171f');
    }, 16, false);
    const ft = faceTextures(cfg);
    const headMats = [ft.side, ft.side, ft.top, ft.bottom, ft.front, ft.back].map(mk);

    piece(0.62, 0.55, 0.4, mk(torsoTex), 0, 0.275, 0, this.upper);
    this.headG = new THREE.Group(); this.headG.position.y = 0.55; this.upper.add(this.headG);
    const head = new THREE.Mesh(unitBox, headMats);
    head.scale.set(0.9, 0.9, 0.9); head.position.y = 0.45; head.castShadow = true; this.headG.add(head);

    // Brazos
    this.armL = new THREE.Group(); this.armL.position.set(-0.42, 0.5, 0); this.upper.add(this.armL);
    piece(0.2, 0.5, 0.2, mk(armTex), 0, -0.25, 0, this.armL);
    this.wpn = new THREE.Group(); this.wpn.position.set(0.42, 0.5, 0); this.upper.add(this.wpn);
    piece(0.2, 0.5, 0.2, mk(armTex), 0, -0.25, 0, this.wpn);

    // Piernas
    this.legL = new THREE.Group(); this.legL.position.set(-0.16, 0.45, 0); this.body.add(this.legL);
    this.legR = new THREE.Group(); this.legR.position.set(0.16, 0.45, 0); this.body.add(this.legR);
    piece(0.25, 0.45, 0.28, mk(legTex), 0, -0.225, 0, this.legL);
    piece(0.25, 0.45, 0.28, mk(legTex), 0, -0.225, 0, this.legR);

    // Arma (cañón hacia -Y local; al girar el brazo -90° apunta a +Z)
    const gunMat = flat(0x2c313d), gunAcc = flat(cfg.accent);
    this.gunG = new THREE.Group(); this.gunG.position.set(0, -0.5, 0); this.wpn.add(this.gunG);
    piece(0.1, 0.42, 0.1, gunMat, 0, -0.2, 0, this.gunG);
    piece(0.13, 0.36, 0.05, gunAcc, 0, -0.18, 0.07, this.gunG);
    piece(0.1, 0.16, 0.1, gunMat, 0, -0.03, -0.1, this.gunG);
    this.muzzle = new THREE.Object3D(); this.muzzle.position.set(0, -0.46, 0); this.gunG.add(this.muzzle);
    this.flashMesh = new THREE.Mesh(unitBox, bas(0xffe46a));
    this.flashMesh.scale.set(0.24, 0.24, 0.24); this.flashMesh.position.set(0, -0.56, 0);
    this.flashMesh.visible = false; this.gunG.add(this.flashMesh);
    // Cuchillo
    this.knifeG = new THREE.Group(); this.knifeG.position.set(0, -0.5, 0); this.knifeG.visible = false; this.wpn.add(this.knifeG);
    const blade = new THREE.Mesh(unitBox, bas(0xe6f2ff)); blade.scale.set(0.04, 0.42, 0.11); blade.position.y = -0.24; this.knifeG.add(blade);
    piece(0.08, 0.14, 0.08, flat(0x3a2a1a), 0, 0.0, 0, this.knifeG);
    piece(0.2, 0.04, 0.1, gunAcc, 0, -0.04, 0, this.knifeG);

    // Detalles distintivos
    const acc = flat(cfg.accent);
    const hat = cfg.hat;
    if (hat === 'horns') { piece(0.14, 0.34, 0.14, acc, -0.33, 0.98, 0, this.headG); piece(0.14, 0.34, 0.14, acc, 0.33, 0.98, 0, this.headG); }
    else if (hat === 'antenna') { piece(0.06, 0.38, 0.06, flat(0x888ea0), 0.15, 1.1, 0, this.headG); piece(0.16, 0.16, 0.16, bas(cfg.eye), 0.15, 1.35, 0, this.headG); }
    else if (hat === 'mohawk') { for (let i = -2; i <= 2; i++) piece(0.12, 0.2 + (2 - Math.abs(i)) * 0.06, 0.16, acc, 0, 1.0 + (2 - Math.abs(i)) * 0.03, i * 0.17, this.headG); }
    else if (hat === 'flat') { piece(1.0, 0.1, 1.0, acc, 0, 0.93, 0, this.headG); }
    else if (hat === 'crest') { piece(0.1, 0.18, 0.8, acc, 0, 0.98, 0, this.headG); piece(0.12, 0.3, 0.12, acc, -0.5, 0.45, 0, this.headG); piece(0.12, 0.3, 0.12, acc, 0.5, 0.45, 0, this.headG); }
    if (!enemy) piece(0.46, 0.46, 0.2, flat(0x3a3f55), 0, 0.28, -0.3, this.upper);
    if (enemy) { piece(0.3, 0.12, 0.2, acc, -0.42, 0.56, 0, this.upper); piece(0.3, 0.12, 0.2, acc, 0.42, 0.56, 0, this.upper); }

    // Marcador de equipo (rombo flotante sobre la cabeza)
    this.marker = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: 0x33c8ff }));
    this.marker.scale.set(0.26, 0.26, 0.26); this.marker.position.set(0, 2.4, 0); this.marker.rotation.set(0.6, 0.785, 0);
    this.marker.visible = false; this.root.add(this.marker);

    this.phase = rnd(0, 6); this.crouch = 0; this.aimV = 0;
    this.hitT = 0; this.kick = 0; this.flashT = 0; this.muzzleT = 0; this.deathT = 0; this.flashOn = false;
    this.dead = false;
    this.root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  }
  revive() {
    this.dead = false; this.deathT = 0; this.body.rotation.x = 0; this.body.position.y = 0;
    this.flashT = 0; this.hitT = 0; this.kick = 0; this.muzzleT = 0;
  }
  getMuzzle(out) { this.root.updateMatrixWorld(true); return this.muzzle.getWorldPosition(out); }
  animate(dt, s) {
    const amp = clamp(s.speed / 7, 0, 1.1);
    this.phase += dt * (2 + s.speed * 1.25);
    const sw = Math.sin(this.phase) * amp * (s.run ? 1.0 : 0.75);
    this.crouch = lerp(this.crouch, s.crouch, Math.min(1, dt * 14));
    this.aimV = lerp(this.aimV, s.aim ? 1 : 0, Math.min(1, dt * 12));
    const d = 0.28 * this.crouch;
    const bob = Math.abs(Math.cos(this.phase)) * 0.05 * amp;
    this.upper.position.y = 0.45 - d + bob;
    const ls = (0.45 - d) / 0.45;
    this.legL.position.y = this.legR.position.y = 0.45 - d;
    this.legL.scale.y = this.legR.scale.y = ls;
    this.legL.rotation.x = sw * 0.9; this.legR.rotation.x = -sw * 0.9;

    this.hitT = Math.max(0, this.hitT - dt);
    this.kick = Math.max(0, this.kick - dt * 7);
    const hitLean = this.hitT > 0 ? Math.sin(this.hitT / 0.25 * Math.PI) * 0.35 : 0;
    this.upper.rotation.x = (s.run ? 0.14 : 0.03) * amp + 0.14 * this.crouch - hitLean;
    this.headG.rotation.x = -s.pitch * 0.5 + hitLean * 0.6;

    // Brazo del arma
    let wx = lerp(-1.15, -Math.PI / 2, this.aimV) - s.pitch * lerp(0.5, 0.95, this.aimV) - this.kick * 0.45;
    let wz = 0, thrust = 0, twist = 0;
    const stabbing = s.stab >= 0;
    if (stabbing) {
      const t = s.stab, sn = Math.sin(t * Math.PI);
      wx = -1.5; wz = -0.7 * (1 - sn); thrust = sn * 0.6; twist = sn * 0.35;
    }
    this.wpn.rotation.x = wx; this.wpn.rotation.z = wz; this.wpn.position.z = thrust;
    this.upper.rotation.y = twist;
    this.gunG.visible = !stabbing; this.knifeG.visible = stabbing;
    this.armL.rotation.x = lerp(-sw * 0.9, -1.3, this.aimV);
    this.armL.rotation.z = lerp(0, 0.35, this.aimV);

    // Destello del cañón
    this.muzzleT = Math.max(0, this.muzzleT - dt);
    this.flashMesh.visible = this.muzzleT > 0 && !stabbing;

    // Muerte
    if (s.dead) {
      this.deathT += dt;
      const p = Math.min(1, this.deathT / 0.5);
      this.body.rotation.x = -p * Math.PI / 2 * 0.98;
      this.body.position.y = 0.2 * p;
    }
    // Parpadeo de daño
    this.flashT = Math.max(0, this.flashT - dt);
    const on = this.flashT > 0;
    if (on !== this.flashOn) {
      this.flashOn = on;
      for (let i = 0; i < this.mats.length; i++) this.mats[i].emissive.setHex(on ? 0xaa2222 : 0x000000);
    }
  }
}

const CHAR_PLAYER = { type: 'player', helmet: '#1f6bff', body: '#2a3a8e', plate: '#f2f4ff', pants: '#2a2f55', accent: '#ff9a1e', eye: '#fff', hat: 'crest' };
const CHAR_ENEMY = [
  { type: 'enemy', helmet: '#d6322e', body: '#7a1b1b', plate: '#b02a2a', pants: '#4a1212', accent: '#ffd400', eye: '#ffee00', hat: 'horns' },
  { type: 'enemy', helmet: '#3fbf4a', body: '#1f5a28', plate: '#2f8a3a', pants: '#173f1d', accent: '#ff5ad0', eye: '#ff4040', hat: 'antenna' },
  { type: 'enemy', helmet: '#9b4dff', body: '#43207a', plate: '#6c36b8', pants: '#2c1650', accent: '#40f0ff', eye: '#40ff90', hat: 'mohawk' },
  { type: 'enemy', helmet: '#ff8c1a', body: '#7a3d0a', plate: '#c26212', pants: '#4a2506', accent: '#222233', eye: '#ffffff', hat: 'flat' },
  { type: 'enemy', helmet: '#2ad4d4', body: '#10575c', plate: '#1c8f96', pants: '#0b3a3e', accent: '#ff3b6b', eye: '#ff3b6b', hat: 'antenna' },
  { type: 'enemy', helmet: '#ff4fa3', body: '#7a1f55', plate: '#c4357f', pants: '#4d1236', accent: '#ffe600', eye: '#40ffea', hat: 'horns' },
  { type: 'enemy', helmet: '#ffd21a', body: '#7a6208', plate: '#c9a312', pants: '#4d3d05', accent: '#222233', eye: '#ff3b3b', hat: 'crest' },
  { type: 'enemy', helmet: '#e8ecf5', body: '#5d6478', plate: '#a9b1c7', pants: '#3a3f52', accent: '#ff3b3b', eye: '#33c8ff', hat: 'flat' },
  { type: 'enemy', helmet: '#a8683a', body: '#4e2f16', plate: '#7e4d27', pants: '#33200f', accent: '#3dff7a', eye: '#3dff7a', hat: 'mohawk' }
];

/* ------------------------------------------------- BRAZOS EN PRIMERA PERSONA */
const VM = (function () {
  scene.add(camera);
  const root = new THREE.Group(); root.visible = false; camera.add(root);
  let order = 1000;
  const mkMat = (color, map) => {
    const m = new THREE.MeshLambertMaterial({ color: color, map: map || null });
    m.depthTest = false; m.depthWrite = false; return m;
  };
  const mkBasic = (c) => { const m = new THREE.MeshBasicMaterial({ color: c }); m.depthTest = false; m.depthWrite = false; return m; };
  const part = (w, h, d, mat, x, y, z, parent) => {
    const m = new THREE.Mesh(unitBox, mat);
    m.scale.set(w, h, d); m.position.set(x, y, z); m.renderOrder = order++; m.frustumCulled = false;
    parent.add(m); return m;
  };
  const sleeve = mkMat(0x2a3a8e, TEX.noise), skin = mkMat(0xf2c28e, TEX.noise);
  const accent = mkMat(0xff9a1e), dark = mkMat(0x2c313d), darker = mkMat(0x1c2029);

  const right = new THREE.Group(); root.add(right);
  part(0.13, 0.13, 0.55, sleeve, 0, 0, 0.05, right);
  part(0.14, 0.14, 0.14, skin, 0, 0, -0.27, right);
  const gun = new THREE.Group(); right.add(gun);
  part(0.075, 0.085, 0.36, dark, 0, 0.075, -0.4, gun);
  part(0.06, 0.06, 0.12, darker, 0, 0.07, -0.62, gun);
  part(0.07, 0.15, 0.08, darker, 0, -0.04, -0.3, gun);
  part(0.08, 0.02, 0.2, accent, 0, 0.125, -0.38, gun);
  part(0.02, 0.03, 0.02, accent, 0, 0.14, -0.58, gun);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.075, -0.7); gun.add(muzzle);
  const flash = new THREE.Mesh(unitBox, mkBasic(0xffe46a));
  flash.scale.set(0.17, 0.17, 0.17); flash.position.set(0, 0.075, -0.75); flash.renderOrder = order++; flash.visible = false;
  flash.frustumCulled = false; gun.add(flash);
  const knife = new THREE.Group(); knife.visible = false; right.add(knife);
  part(0.03, 0.07, 0.4, mkBasic(0xe6f2ff), 0, 0, -0.5, knife);
  part(0.05, 0.05, 0.14, mkMat(0x3a2a1a), 0, 0, -0.27, knife);
  part(0.12, 0.03, 0.03, accent, 0, 0, -0.32, knife);

  const left = new THREE.Group(); root.add(left);
  part(0.13, 0.13, 0.5, sleeve, 0, 0, 0.0, left);
  part(0.14, 0.14, 0.14, skin, 0, 0, -0.27, left);

  let phase = 0, aimV = 0;
  function update(dt, s) {
    phase += dt * (2 + s.speed * 1.1);
    aimV = lerp(aimV, s.aim ? 1 : 0, Math.min(1, dt * 12));
    const amp = clamp(s.speed / 7, 0, 1.1) * (1 - aimV * 0.7);
    root.position.set(Math.sin(phase) * 0.024 * amp, -Math.abs(Math.cos(phase)) * 0.028 * amp, 0);
    const stab = s.stab >= 0, sn = stab ? Math.sin(s.stab * Math.PI) : 0;
    right.position.set(lerp(0.27, 0.0, aimV) - sn * 0.12, lerp(-0.29, -0.19, aimV) + sn * 0.07, -0.3 + s.kick * 0.07 - sn * 0.4);
    right.rotation.set(s.kick * 0.12 + (s.run ? -0.12 : 0) * (1 - aimV), lerp(0.09, 0, aimV) - sn * 0.25, sn * 0.2);
    left.position.set(lerp(-0.3, -0.12, aimV), lerp(-0.34, -0.27, aimV), -0.28 + (stab ? 0.06 : 0));
    left.rotation.set(0, lerp(-0.7, -0.35, aimV), 0);
    gun.visible = !stab; knife.visible = stab;
    flash.visible = s.flashOn && !stab;
  }
  function getMuzzle(out) { camera.updateMatrixWorld(true); return muzzle.getWorldPosition(out); }
  return { root: root, update: update, getMuzzle: getMuzzle };
})();

/* ---------------------------------------------------------- PARTÍCULAS Y BALAS */
const particles = [];
for (let i = 0; i < 200; i++) {
  const m = new THREE.Mesh(unitBox, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  m.visible = false; scene.add(m);
  particles.push({ m: m, vx: 0, vy: 0, vz: 0, life: 0, max: 1, size: 0.1, g: 14, on: false });
}
let pIdx = 0;
function burst(x, y, z, color, n, speed, size, life, g) {
  for (let i = 0; i < n; i++) {
    const p = particles[pIdx]; pIdx = (pIdx + 1) % particles.length;
    p.on = true; p.m.visible = true; p.m.position.set(x, y, z); p.m.material.color.set(color);
    const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, r = Math.sqrt(1 - u * u), sp = speed * rnd(0.4, 1);
    p.vx = Math.cos(a) * r * sp; p.vy = (u * 0.5 + 0.6) * sp; p.vz = Math.sin(a) * r * sp;
    p.size = size * rnd(0.6, 1.2); p.max = p.life = life * rnd(0.7, 1.2); p.g = g === undefined ? 14 : g;
    p.m.scale.setScalar(p.size);
  }
}
function updateParticles(dt) {
  for (let i = 0; i < particles.length; i++) {
    const p = particles[i]; if (!p.on) continue;
    p.life -= dt;
    if (p.life <= 0) { p.on = false; p.m.visible = false; continue; }
    p.vy -= p.g * dt;
    const pos = p.m.position;
    pos.x += p.vx * dt; pos.y += p.vy * dt; pos.z += p.vz * dt;
    if (pos.y < 0.05) { pos.y = 0.05; p.vy *= -0.3; p.vx *= 0.6; p.vz *= 0.6; }
    p.m.scale.setScalar(p.size * Math.min(1, p.life / p.max * 2));
  }
}

const bullets = [];
for (let i = 0; i < 256; i++) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.9), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  m.visible = false; scene.add(m);
  bullets.push({ m: m, active: false, x: 0, y: 0, z: 0, dx: 0, dy: 0, dz: 0, speed: 0, life: 0, owner: 'p', dmg: 0 });
}
let bIdx = 0;
function spawnBullet(x, y, z, dx, dy, dz, speed, owner, dmg) {
  let b = null;
  for (let i = 0; i < bullets.length; i++) {
    const c = bullets[(bIdx + i) % bullets.length];
    if (!c.active) { b = c; bIdx = (bIdx + i + 1) % bullets.length; break; }
  }
  if (!b) { b = bullets[bIdx]; bIdx = (bIdx + 1) % bullets.length; }
  b.active = true; b.x = x; b.y = y; b.z = z; b.dx = dx; b.dy = dy; b.dz = dz;
  b.speed = speed; b.life = 1.6; b.owner = owner; b.dmg = dmg;
  b.m.material.color.setHex(owner.bcolor);
  b.m.visible = true; b.m.scale.set(1, 1, 1); b.m.position.set(x, y, z); b.m.lookAt(x + dx, y + dy, z + dz);
}


/* ------------------------------------------------------------------ ESTADO */
let state = 'title';          // title | setup | playing | paused | ended
let time = 0, endDelay = 0, endShown = false;
const keys = {};
const mouse = { left: false, right: false };
let pendingKnife = false;
let activeWeapon = 'pistol', weaponT = 0;
let vig = 0, chSpread = 0, hitT = 0, msgT = 0, camShake = 0, hurtSndT = 0;
let shoulderSide = 1;   // hombro SOLO al apuntar (1 = derecho, -1 = izquierdo)
let fpMode = false; // R alterna entre primera y tercera persona.
const MATCH_TIME = 180;                    // 3 minutos
const match = { total: 6, teams: false, timeLeft: MATCH_TIME };
const setup = { total: 6, teams: false };  // elecciones del menú
let lastSec = -1;

function isFP() { return fpMode; }
function pitchClamp(v) { return isFP() ? clamp(v, -1.4, 1.4) : clamp(v, -0.6, 0.85); }

const FIGHTER_INFO = [
  { name: 'TÚ', css: '#1f6bff' }, { name: 'ROJO', css: '#d6322e' }, { name: 'VERDE', css: '#3fbf4a' },
  { name: 'MORADO', css: '#9b4dff' }, { name: 'NARANJA', css: '#ff8c1a' }, { name: 'CIAN', css: '#2ad4d4' },
  { name: 'ROSA', css: '#ff4fa3' }, { name: 'AMARILLO', css: '#ffd21a' }, { name: 'BLANCO', css: '#e8ecf5' },
  { name: 'MARRÓN', css: '#a8683a' }
];
const TEAM_INFO = [
  { name: 'ALFA', css: '#33c8ff', hex: 0x33c8ff, bullet: 0x66e0ff },
  { name: 'OMEGA', css: '#ff4a4a', hex: 0xff4a4a, bullet: 0xff7a3a }
];
// Posiciones de inicio para la vista previa de los menús (el jugador es el primero)
const HOMES = [[0, 23, 0], [-17, -20, 0], [14, 17.5, 0], [0, -15, 1.5], [22, -18, 0], [-23, 14, 0], [8, -24, 0],
  [-22, -4, 0], [6, 12, 0], [-8, -17, 0]];

const IDLE = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: false };
const DEADA = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: true };

const P = {
  id: 0, name: 'TÚ', team: 0, kills: 0, deaths: 0, active: true, bcolor: 0xfff060,
  x: 0, y: 0, z: 23, vx: 0, vz: 0, vy: 0, r: 0.4, onGround: true,
  yaw: Math.PI, pitch: 0.12, cy: Math.PI, hp: CFG.maxHp, alive: true,
  crouch: 0, crouchTarget: 0, aim: false, fireCd: 0, knifeCd: 0, stabT: -1, knifeHit: false,
  lastHit: -99, invT: 0, respawnT: 0, ch: new Character(CHAR_PLAYER)
};
scene.add(P.ch.root);

const muzzleLight = new THREE.PointLight(0xffd070, 0, 9);
scene.add(muzzleLight);
const tmpV = new THREE.Vector3();
const cam = { x: 0, y: 2, z: 20, init: false };

const fighters = [];     // [P, ...bots]
function isEnemyOf(a, b) { return a !== b && (!match.teams || a.team !== b.team); }

/* ------------------------------------------------------- IMPACTOS Y RAYOS */
// Cajas de impacto locales (antes de rotar por yaw): [nombre,x0,y0,z0,x1,y1,z1]
const PARTS = [
  ['head', -0.47, 1.0, -0.47, 0.47, 1.92, 0.47],
  ['torso', -0.33, 0.45, -0.22, 0.33, 1.02, 0.22],
  ['arm', -0.55, 0.45, -0.14, -0.31, 1.0, 0.14],
  ['arm', 0.31, 0.45, -0.14, 0.55, 1.0, 0.14],
  ['leg', -0.3, 0.0, -0.16, -0.03, 0.46, 0.16],
  ['leg', 0.03, 0.0, -0.16, 0.3, 0.46, 0.16]
];
const WP_RAW = [[-17, -18], [-17, -6], [-4, -8], [0, 6], [0, -2], [-12, 10], [12, -3], [-20, 16], [20, -14], [8, -22],
  [-8, -24], [0, 22], [24, 0], [-24, -8], [13, 11], [20, 11], [16, 17.5], [-4, 14], [6, 10], [-8, 4], [8, 4], [8, 16], [-14, 2]];
const WP = WP_RAW.filter(w => !blockedAt(w[0], w[1], 0.6, 0));

function rayPlayer(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const h = 1.9 - P.crouch * 0.55;
  const zones = [
    ['head', P.x - 0.38, P.y + 0.98, P.z - 0.38, P.x + 0.38, P.y + h, P.z + 0.38],
    ['body', P.x - 0.38, P.y + 0.45, P.z - 0.38, P.x + 0.38, P.y + 1.02, P.z + 0.38],
    ['body', P.x - 0.30, P.y, P.z - 0.20, P.x + 0.30, P.y + 0.46, P.z + 0.20]
  ];
  let best = null;
  for (const z of zones) {
    const t = segBox(ax, ay, az, dx, dy, dz, z[1], z[2], z[3], z[4], z[5], z[6]);
    if (t >= 0 && (!best || t < best.t)) best = { t, part: z[0] };
  }
  return best;
}
// Primer luchador alcanzado por un segmento (excepto "exclude"). Devuelve {t, f, part} o null.
function rayFighters(ax, ay, az, bx, by, bz, exclude) {
  let best = null;
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i]; if (!e.active || !e.alive || e === exclude) continue;
    const c = Math.cos(e.yaw), s = Math.sin(e.yaw);
    const lx = ax - e.x, lz = az - e.z, ly = ay - e.y;
    const ox = lx * c - lz * s, oz = lx * s + lz * c;
    const ddx = dx * c - dz * s, ddz = dx * s + dz * c;
    for (let k = 0; k < PARTS.length; k++) {
      const p = PARTS[k];
      const t = segBox(ox, ly, oz, ddx, dy, ddz, p[1], p[2], p[3], p[4], p[5], p[6]);
      if (t >= 0 && (!best || t < best.t - 1e-6)) best = { t: t, f: e, part: p[0] };
    }
  }
  if (P !== exclude && P.alive) {
    const hit = rayPlayer(ax, ay, az, bx, by, bz);
    if (hit && (!best || hit.t < best.t)) best = { t: hit.t, f: P, part: hit.part };
  }
  return best;
}

/* -------------------------------------------------------- PUNTUACIÓN Y AVISOS */
const feedItems = [];
function feedPush(att, vic, head, fr) {
  const col = (f) => '<b style="color:' + FIGHTER_INFO[f.id].css + '">' + f.name + '</b>';
  let h;
  if (att && att !== vic) h = col(att) + (fr ? ' <u>fuego amigo</u> ' : head ? ' »» ' : ' » ') + col(vic);
  else h = col(vic) + ' ha caído';
  feedItems.push({ h: h, t: time });
  if (feedItems.length > 5) feedItems.shift();
}
function creditKill(att, vic, head) {
  let fr = false;
  if (att && att !== vic) {
    if (match.teams && att.team === vic.team) fr = true;   // el fuego amigo no suma
    else att.kills++;
  }
  feedPush(att, vic, head, fr);
  if (att === P && vic !== P) {
    if (fr) showMsg('¡FUEGO AMIGO!', 1.1); else showMsg(head ? '¡HEADSHOT!' : 'ELIMINADO', 0.9);
  }
  updateHud(true);
}
function teamScore(t) {
  let n = 0;
  for (let i = 0; i < fighters.length; i++) if (fighters[i].active && fighters[i].team === t) n += fighters[i].kills;
  return n;
}
function standings() {
  const list = fighters.filter(f => f.active);
  list.sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
  return list;
}

function nearestEnemy(f) {
  let best = null, bd = 1e9;
  for (let i = 0; i < fighters.length; i++) {
    const o = fighters[i];
    if (!o.active || !o.alive || !isEnemyOf(f, o)) continue;
    const d = Math.hypot(o.x - f.x, o.z - f.z);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
// Los disparos alertan a los bots enemigos cercanos que estén patrullando
function alertAround(src, radius) {
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.active || !e.alive || e === src || e.state !== 'patrol' || !isEnemyOf(e, src)) continue;
    if (Math.hypot(e.x - src.x, e.z - src.z) < radius) {
      e.state = 'combat'; e.setLk(src.x, src.z); e.reactT = rnd(0.5, 1.5); e.stateT = 0;
    }
  }
}

// Punto libre del mapa: lejos de los enemigos y, si se puede, fuera de su vista.
function findSpawn(f) {
  let best = null, bs = -1e9;
  for (let i = 0; i < 60; i++) {
    const x = rnd(-25, 25), z = rnd(-25, 25);
    if (blockedAt(x, z, 0.9, 0)) continue;
    const y = groundAt(x, z, 0, 0.4);
    let md = 60, vis = 0;
    for (let k = 0; k < fighters.length; k++) {
      const o = fighters[k];
      if (o === f || !o.active || !o.alive || !isEnemyOf(f, o)) continue;
      const d = Math.hypot(x - o.x, z - o.z);
      if (d < md) md = d;
      if (d < 32 && rayWorld(o.x, o.y + 1.5, o.z, x, y + 1.5, z) > 1) vis++;
    }
    const score = md - vis * 12 + rnd(0, 5);
    if (score > bs) { bs = score; best = { x: x, z: z, y: y }; }
  }
  return best || { x: 0, z: 23, y: 0 };
}

/* ---------------------------------------------------------------- BOTS */
class Enemy {
  constructor(idx, cfg, home) {
    this.idx = idx; this.id = idx + 1; this.name = FIGHTER_INFO[this.id].name;
    this.ch = new Character(cfg); scene.add(this.ch.root);
    this.home = home; this.spawn = { x: home[0], z: home[1], y: home[2] || 0 };
    this.r = 0.42; this.active = true; this.team = 0; this.kills = 0; this.deaths = 0;
    this.bcolor = 0xff3a5a; this.crouch = 0;
    this.lk = { x: 0, z: 0 }; this.hasLk = false;
    this.as = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: false };
    this.reset();
  }
  reset() {
    const sp = this.spawn;
    this.x = sp.x; this.z = sp.z; this.y = sp.y; this.vx = this.vz = this.vy = 0; this.onGround = true;
    this.yaw = rnd(-3, 3); this.hp = 3; this.alive = true; this.state = 'patrol';
    this.wp = null; this.idleT = rnd(0.2, 1.5); this.sawT = 99; this.hasLk = false;
    this.reactT = 0; this.shootCd = 0; this.aimHead = Math.random() < 0.25; this.shotSoundT = 0; this.muzzleFxT = 0; this.strafe = Math.random() < 0.5 ? 1 : -1; this.strafeT = rnd(0.8, 2);
    this.coverT = 0; this.coverPt = null; this.coverCd = 0; this.stateT = 0; this.stun = 0;
    this.stabT = -1; this.stabCd = 0; this.stabHit = false; this.stabTgt = null;
    this.stuckT = 0; this.chkT = 0; this.chkX = this.x; this.chkZ = this.z;
    this.avoidT = 0; this.avoidSide = Math.random() < 0.5 ? 1 : -1; this.searchT = 0; this.aggr = Math.random() < 0.6;
    this.atCover = false; this.sees = false; this.tgt = null; this.lastTgt = null; this.scanT = rnd(0, 0.15);
    this.deadT = 0; this.invT = 1.5; this.crouch = 0;
    this.ch.revive();
    resolveCircle(this);
    this.sync();
  }
  setLk(x, z) { this.lk.x = x; this.lk.z = z; this.hasLk = true; }
  sync() { this.ch.root.position.set(this.x, this.y, this.z); this.ch.root.rotation.y = this.yaw; }

  canSee(f) {
    const dx = f.x - this.x, dz = f.z - this.z, dist = Math.hypot(dx, dz);
    if (dist > 48) return false;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const dot = (dx * fx + dz * fz) / (dist || 1);
    if (dot < Math.cos(1.1) && dist > 7) return false;
    const ty = f.y + (f.crouch > 0.5 ? 0.7 : 1.3);
    return rayWorld(this.x, this.y + 1.5, this.z, f.x, ty, f.z) > 1;
  }
  // Busca el enemigo visible más cercano
  scan() {
    let best = null, bd = 1e9;
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i];
      if (!f.active || !f.alive || !isEnemyOf(this, f)) continue;
      const d = Math.hypot(f.x - this.x, f.z - this.z);
      if (d >= bd) continue;
      if (this.canSee(f)) { best = f; bd = d; }
    }
    this.tgt = best; this.sees = !!best;
    return best;
  }
  free(x, z) { return !blockedAt(x, z, this.r * 0.95, this.y); }

  steer(tx, tz, speed, dt) {
    const dx = tx - this.x, dz = tz - this.z;
    if (Math.hypot(dx, dz) < 0.05 || speed <= 0) { this.setV(0, 0, dt); return; }
    const a = Math.atan2(dx, dz) + (this.avoidT > 0 ? this.avoidSide * 1.1 : 0);
    const p = this.avoidSide, offs = [0, 0.45 * p, -0.45 * p, 0.9 * p, -0.9 * p, 1.4 * p, -1.4 * p, 2.2 * p];
    for (let i = 0; i < offs.length; i++) {
      const aa = a + offs[i], sx = Math.sin(aa), cz = Math.cos(aa);
      if (this.free(this.x + sx * 1.1, this.z + cz * 1.1) && this.free(this.x + sx * 0.55, this.z + cz * 0.55)) {
        this.setV(sx * speed, cz * speed, dt); this.moving = true; return;
      }
    }
    this.setV(0, 0, dt);
  }
  setV(tx, tz, dt) {
    const k = Math.min(1, dt * 9);
    this.vx += (tx - this.vx) * k; this.vz += (tz - this.vz) * k;
  }
  turnTo(tyaw, dt, rate) {
    const d = angDiff(this.yaw, tyaw), m = (rate || 9) * dt;
    this.yaw += clamp(d, -m, m);
  }
  pickWp() {
    for (let i = 0; i < 8; i++) {
      const w = WP[(Math.random() * WP.length) | 0];
      if (Math.hypot(w[0] - this.x, w[1] - this.z) > 6) return { x: w[0], z: w[1] };
    }
    const w = WP[(Math.random() * WP.length) | 0];
    return { x: w[0], z: w[1] };
  }
  findCover(th) {
    let best = null, bd = 1e9;
    const ey = th.y + 1.6;
    for (let k = 0; k < 12; k++) {
      for (let r = 3; r <= 9; r += 3) {
        const a = k * Math.PI / 6 + rnd(-0.2, 0.2);
        const cx = this.x + Math.sin(a) * r, cz = this.z + Math.cos(a) * r;
        if (Math.abs(cx) > BOUND - 1 || Math.abs(cz) > BOUND - 1 || !this.free(cx, cz)) continue;
        if (rayWorld(th.x, ey, th.z, cx, this.y + 1.0, cz) <= 1 && r < bd) { bd = r; best = { x: cx, z: cz }; }
      }
    }
    return best;
  }
  startCover(th) {
    if (this.coverCd > 0 || !th) return;
    const c = this.findCover(th);
    if (c) { this.state = 'cover'; this.coverPt = c; this.coverT = rnd(1.6, 3); this.stateT = 0; this.atCover = false; }
    this.coverCd = 6;
  }
  fire(f, dist) {
    const m = this.ch.getMuzzle(tmpV);
    // Puntería exacta: apunta al centro de la cabeza o del torso (al azar) anticipando el movimiento
    const head = this.aimHead;
    let ty = f.y + (head ? (f === P ? 1.55 - P.crouch * 0.5 : 1.46) : (f === P ? 0.78 - P.crouch * 0.25 : 0.75));
    const lead = Math.hypot(f.x - m.x, ty - m.y, f.z - m.z) / CFG.enemyBulletSpeed;
    const tx = f.x + (f.vx || 0) * lead, tz = f.z + (f.vz || 0) * lead;
    ty += (f.vy || 0) * lead;
    let dx = tx - m.x, dy = ty - m.y, dz = tz - m.z;
    const l = Math.hypot(dx, dy, dz) || 1; dx /= l; dy /= l; dz /= l;
    spawnBullet(m.x, m.y, m.z, dx, dy, dz, CFG.enemyBulletSpeed, this, CFG.enemyDmg);
    this.ch.kick = 1; this.ch.muzzleT = 0.06;
    this.shootCd = 0.09; // fuego automático rápido: aproximadamente 11 disparos por segundo
    if (this.shotSoundT <= 0) {
      Snd.play('eshot', clamp(1 - Math.hypot(this.x - P.x, this.z - P.z) / 45, 0.12, 0.8));
      this.shotSoundT = 0.12;
    }
    if (this.muzzleFxT <= 0) {
      burst(m.x, m.y, m.z, 0xffb060, 2, 3, 0.06, 0.16, 0);
      this.muzzleFxT = 0.08;
    }
    alertAround(this, 20);
  }
  hit(head, att) {
    if (!this.alive || this.invT > 0) return false;
    if (head) this.hp = 0; else this.hp -= 1;
    this.ch.flashT = 0.12; this.ch.hitT = 0.25; this.stun = 0.18;
    if (att && isEnemyOf(this, att)) {
      this.setLk(att.x, att.z); this.sawT = 0;
      if (this.state === 'patrol') { this.state = 'combat'; this.reactT = rnd(0.5, 1.5); }
    }
    if (this.hp <= 0) { this.die(head, att); return true; }
    if (att && (this.hp === 1 || Math.random() < 0.25)) this.startCover(att);
    return false;
  }
  die(head, att) {
    this.alive = false; this.deaths++; this.deadT = 0;
    this.ch.dead = true; this.ch.deathT = 0; this.ch.marker.visible = false;
    const c = this.ch.cfg;
    burst(this.x, this.y + 1.0, this.z, c.helmet, 12, 7, 0.2, 0.9);
    burst(this.x, this.y + 1.0, this.z, c.body, 10, 6, 0.16, 0.8);
    burst(this.x, this.y + 1.0, this.z, 0xffffff, 5, 8, 0.1, 0.5);
    Snd.play('death', clamp(1 - Math.hypot(this.x - P.x, this.z - P.z) / 50, 0.15, 0.9));
    creditKill(att, this, head);
  }
  respawn() {
    const p = findSpawn(this);
    this.spawn = { x: p.x, z: p.z, y: p.y };
    this.reset();
    burst(p.x, p.y + 1.0, p.z, this.ch.cfg.helmet, 14, 5, 0.15, 0.7, -2);
    burst(p.x, p.y + 0.5, p.z, 0xffffff, 6, 3, 0.1, 0.5, -2);
    const th = nearestEnemy(this);
    if (th && Math.random() < 0.6) { this.state = 'combat'; this.setLk(th.x, th.z); this.sawT = 0; this.reactT = 0.3; }
  }

  update(dt) {
    const ch = this.ch, as = this.as;
    if (!this.alive) {
      ch.animate(dt, DEADA); this.sync();
      this.deadT += dt;
      if (this.deadT > CFG.enemyRespawn) this.respawn();
      return;
    }
    this.coverCd -= dt; this.stabCd -= dt; this.shootCd -= dt; this.reactT -= dt; this.stun -= dt;
    this.shotSoundT -= dt; this.muzzleFxT -= dt;
    this.avoidT -= dt; this.stateT += dt; this.invT -= dt;
    this.moving = false;
    ch.marker.visible = match.teams;

    // Percepción
    let tgt = this.tgt;
    if (tgt && (!tgt.alive || !tgt.active)) { tgt = this.tgt = null; this.sees = false; }
    this.scanT -= dt;
    if (this.scanT <= 0) { this.scanT = 0.05 + rnd(0, 0.04); tgt = this.scan(); }
    const see = !!(this.sees && tgt);
    if (see) {
      // Al detectar a un enemigo (o a uno nuevo) reacciona entre 0.5 y 1.5 s antes de actuar
      const acq = this.sawT > 0.05 || tgt !== this.lastTgt;
      this.sawT = 0; this.setLk(tgt.x, tgt.z); this.lastTgt = tgt;
      if (this.state === 'patrol') { this.state = 'combat'; this.stateT = 0; }
      if (acq) {
        this.reactT = rnd(0.5, 1.5);
        this.aimHead = Math.random() < 0.25; // 25% cabeza, 75% cuerpo
        this.shootCd = 0;
        this.stabCd = Math.min(this.stabCd, 0);
      }
    } else this.sawT += dt;

    let faceYaw = null;
    const stunned = this.stun > 0;
    const dx = see ? tgt.x - this.x : 0, dz = see ? tgt.z - this.z : 0, dist = Math.hypot(dx, dz);

    if (this.state === 'patrol') {
      if (this.idleT > 0) {
        this.idleT -= dt; this.setV(0, 0, dt);
        faceYaw = this.yaw + Math.sin(time * 1.3 + this.idx) * 0.6;
      } else {
        if (!this.wp) this.wp = this.pickWp();
        if (Math.hypot(this.wp.x - this.x, this.wp.z - this.z) < 1.4) { this.wp = null; this.idleT = rnd(0.4, 1.6); }
        else this.steer(this.wp.x, this.wp.z, stunned ? 0 : 3.0, dt);
      }
    } else if (this.state === 'combat') {
      if (!see && this.sawT > 8 && !this.hasLk) { this.state = 'patrol'; this.wp = null; }
      if (see) {
        faceYaw = Math.atan2(dx, dz);
        const canFire = this.reactT <= 0 && this.shootCd <= 0 && this.stabT < 0 && !stunned && Math.abs(angDiff(this.yaw, faceYaw)) < 0.6;
        if (dist < 2.5) {
          // A distancia de contacto, prioriza el cuchillo: mata de un solo impacto.
          this.setV(0, 0, dt);
          if (this.stabCd <= 0 && this.reactT <= 0 && !stunned) {
            this.stabT = 0; this.stabCd = 0.45; this.stabHit = false; this.stabTgt = tgt; Snd.play('knife', 0.6);
          }
        } else if (dist < 5.0) {
          // Si el rival está cerca, corre hacia él y NO dispara: busca rematarlo con el cuchillo.
          this.steer(tgt.x, tgt.z, stunned ? 0 : 7.2, dt);
        } else {
          if (dist > 19) this.steer(tgt.x, tgt.z, stunned ? 0 : 5.4, dt);
          else {
            this.strafeT -= dt;
            if (this.strafeT <= 0) { this.strafe = -this.strafe; this.strafeT = rnd(0.7, 1.8); }
            const nx = dx / (dist || 1), nz = dz / (dist || 1);
            const k = clamp((dist - 12) * 0.15, -0.7, 0.7);
            const mx = -nz * this.strafe + nx * k, mz = nx * this.strafe + nz * k;
            this.steer(this.x + mx * 3, this.z + mz * 3, stunned ? 0 : 3.2, dt);
          }
          if (canFire) this.fire(tgt, dist);
        }
        if (this.hp <= 1 && this.coverCd <= 0 && Math.random() < dt * 1.5) this.startCover(tgt);
      } else if (this.hasLk) {
        this.steer(this.lk.x, this.lk.z, stunned ? 0 : 5.4, dt);
        if (Math.hypot(this.lk.x - this.x, this.lk.z - this.z) < 1.8) { this.hasLk = false; this.searchT = rnd(1.5, 3); }
      } else if (this.searchT > 0) {
        this.searchT -= dt; this.setV(0, 0, dt); faceYaw = this.yaw + Math.sin(time * 3 + this.idx) * 1.2;
        if (this.searchT <= 0) { this.state = 'patrol'; this.wp = null; }
      } else { this.state = 'patrol'; this.wp = null; }
    } else if (this.state === 'cover') {
      const cp = this.coverPt;
      if (!cp || this.stateT > 7) { this.state = 'combat'; this.coverPt = null; }
      else if (Math.hypot(cp.x - this.x, cp.z - this.z) < 1.0) {
        this.atCover = true; this.setV(0, 0, dt); this.coverT -= dt;
        if (this.coverT <= 0) { this.state = 'combat'; this.atCover = false; this.coverPt = null; this.reactT = 0.2; this.coverCd = 5; }
      } else { this.atCover = false; this.steer(cp.x, cp.z, stunned ? 0 : 6.4, dt); }
    }

    // Ataque cuerpo a cuerpo
    if (this.stabT >= 0) {
      this.stabT += dt;
      if (!this.stabHit && this.stabT > 0.2) {
        this.stabHit = true;
        const v = this.stabTgt;
        if (v && v.alive && Math.hypot(v.x - this.x, v.z - this.z) < 2.5 && Math.abs(v.y - this.y) < 1.5) {
          Snd.play('knifehit', 0.7);
          if (v === P) damagePlayer(CFG.maxHp, this); else v.hit(true, this);
        }
      }
      if (this.stabT >= 0.4) this.stabT = -1;
    }

    // Detección de atasco
    this.chkT += dt;
    if (this.chkT > 0.6) {
      const moved = Math.hypot(this.x - this.chkX, this.z - this.chkZ);
      if (this.moving && moved < 0.15) {
        this.avoidT = 1.0; this.avoidSide = -this.avoidSide; this.stuckT++;
        if (this.stuckT >= 2 && this.state === 'patrol') { this.wp = null; this.stuckT = 0; }
      } else if (moved > 0.4) this.stuckT = 0;
      this.chkT = 0; this.chkX = this.x; this.chkZ = this.z;
    }

    // Orientación y movimiento
    const spd = Math.hypot(this.vx, this.vz);
    if (faceYaw !== null) this.turnTo(faceYaw, dt, 10);
    else if (spd > 0.6) this.turnTo(Math.atan2(this.vx, this.vz), dt, 9);

    physics(this, dt);
    this.sync();
    this.crouch = this.atCover ? 1 : 0;
    as.speed = spd; as.run = spd > 4.5; as.crouch = this.crouch; as.aim = this.state === 'combat' && see;
    as.pitch = see ? clamp(Math.atan2((tgt.y + (this.aimHead ? 1.5 : 0.75)) - (this.y + 1.2), dist), -0.5, 0.5) : 0;
    as.stab = this.stabT >= 0 ? this.stabT / 0.4 : -1; as.dead = false;
    ch.animate(dt, as);
  }
}

const enemies = [];
for (let i = 0; i < 9; i++) enemies.push(new Enemy(i, CHAR_ENEMY[i], HOMES[i + 1]));
fighters.push(P);
for (let i = 0; i < enemies.length; i++) fighters.push(enemies[i]);

function separate() {
  for (let i = 0; i < fighters.length; i++) {
    const a = fighters[i]; if (!a.active || !a.alive) continue;
    for (let j = i + 1; j < fighters.length; j++) {
      const b = fighters[j]; if (!b.active || !b.alive) continue;
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz), m = a.r + b.r;
      if (d < m && d > 1e-4 && Math.abs(a.y - b.y) < 1.2) {
        const p = (m - d) / 2 / d; a.x -= dx * p; a.z -= dz * p; b.x += dx * p; b.z += dz * p;
      }
    }
  }
}

/* ------------------------------------------------------------------ JUGADOR */
function damagePlayer(n, att) {
  if (!P.alive || state !== 'playing' || P.invT > 0) return;
  P.hp -= n; P.lastHit = time;
  vig = Math.min(1, vig + 0.55); camShake = 0.25;
  P.ch.flashT = 0.12; P.ch.hitT = 0.25;
  if (time - hurtSndT > 0.25) { Snd.play('hurt', 0.8); hurtSndT = time; }
  if (P.hp <= 0) {
    P.hp = 0; P.alive = false; P.deaths++; P.respawnT = 2.2;
    P.stabT = -1; mouse.left = mouse.right = false; P.aim = false;
    P.ch.marker.visible = false;
    Snd.play('death');
    showMsg('HAS CAÍDO', 1.8, true);
    creditKill(att, P, false);
  }
}

function respawnPlayer() {
  const p = findSpawn(P);
  P.x = p.x; P.z = p.z; P.y = p.y; P.vx = P.vz = P.vy = 0; P.onGround = true;
  P.yaw = Math.atan2(-p.x, -p.z); P.cy = P.yaw; P.pitch = 0.12;
  P.hp = CFG.maxHp; P.alive = true; P.crouch = 0; P.fireCd = 0; P.knifeCd = 0; P.stabT = -1;
  P.lastHit = -99; P.invT = 2.5;
  P.ch.revive(); P.ch.flashT = 0;
  cam.init = false; vig = 0; el.vig.style.opacity = 0;
  burst(p.x, p.y + 1.0, p.z, 0x33f0ff, 16, 5, 0.14, 0.7, -2);
  showMsg('¡RENACES!', 1.2);
  updateHud(true);
}

function aimPoint(out) {
  // Rayo desde la cámara hacia el centro de pantalla (empieza delante de la cámara, tras el jugador)
  const cp = Math.cos(P.pitch);
  const dx = Math.sin(P.yaw) * cp, dy = Math.sin(P.pitch), dz = Math.cos(P.yaw) * cp;
  const skip = Math.hypot(cam.x - P.x, cam.z - P.z) + 0.5;
  const ox = cam.x + dx * skip, oy = cam.y + dy * skip, oz = cam.z + dz * skip;
  const L = 110;
  const ex = ox + dx * L, ey = oy + dy * L, ez = oz + dz * L;
  let t = rayWorld(ox, oy, oz, ex, ey, ez);
  const re = rayFighters(ox, oy, oz, ex, ey, ez, P);
  if (re && re.t < t) t = re.t;
  if (t > 1) t = 1;
  out.x = ox + (ex - ox) * t; out.y = oy + (ey - oy) * t; out.z = oz + (ez - oz) * t;
  return out;
}
const aimTmp = { x: 0, y: 0, z: 0 };

function shootPlayer() {
  const m = isFP() ? VM.getMuzzle(tmpV) : P.ch.getMuzzle(tmpV);
  aimPoint(aimTmp);
  let dx = aimTmp.x - m.x, dy = aimTmp.y - m.y, dz = aimTmp.z - m.z;
  let l = Math.hypot(dx, dy, dz);
  const fx = Math.sin(P.yaw) * Math.cos(P.pitch), fy = Math.sin(P.pitch), fz = Math.cos(P.yaw) * Math.cos(P.pitch);
  if (l < 1.2 || (dx * fx + dy * fy + dz * fz) / l < 0.3) { dx = fx; dy = fy; dz = fz; l = 1; }
  dx /= l; dy /= l; dz /= l;
  if (!P.aim) { const s = 0.012; dx += rnd(-s, s); dy += rnd(-s, s); dz += rnd(-s, s); const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n; }
  spawnBullet(m.x, m.y, m.z, dx, dy, dz, CFG.playerBulletSpeed, P, 1);
  burst(m.x, m.y, m.z, 0xffd060, 4, 4, 0.08, 0.18, 0);
  burst(m.x, m.y, m.z, 0x999999, 2, 2, 0.1, 0.35, -2);
  P.ch.kick = 1; P.ch.muzzleT = 0.06;
  muzzleLight.intensity = 2.6; muzzleLight.position.set(m.x, m.y, m.z);
  P.pitch = pitchClamp(P.pitch + 0.012);
  chSpread = Math.min(18, chSpread + 9);
  camShake = Math.max(camShake, 0.08);
  Snd.play('shot');
  alertAround(P, 26);
}

function doKnife() {
  const fx = Math.sin(P.yaw), fz = Math.cos(P.yaw);
  let any = false;
  for (let i = 1; i < fighters.length; i++) {
    const e = fighters[i]; if (!e.active || !e.alive) continue;
    const dx = e.x - P.x, dz = e.z - P.z, d = Math.hypot(dx, dz);
    if (d < 2.5 && Math.abs(e.y - P.y) < 1.4 && (d < 1.0 || (dx * fx + dz * fz) / d > 0.42)) {
      any = true;
      burst(e.x, e.y + 1.0, e.z, 0xffffff, 8, 6, 0.12, 0.4);
      e.hit(true, P);
    }
  }
  if (any) { Snd.play('knifehit'); doHitmarker(true); camShake = 0.2; }
}

function updatePlayer(dt) {
  const fwd = (keys.KeyW ? 1 : 0) - (keys.KeyS ? 1 : 0), str = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  P.invT = Math.max(0, P.invT - dt);
  P.crouchTarget = (keys.ShiftLeft || keys.ShiftRight) ? 1 : 0;   // Shift = agacharse
  P.aim = mouse.right;
  if (!P.aim) shoulderSide = 1;   // al volver a apuntar, siempre empieza por el hombro derecho
  const run = keys.KeyC && fwd > 0 && !P.crouchTarget;                              // C = correr
  const s = Math.sin(P.yaw), c = Math.cos(P.yaw);
  let mx = s * fwd - c * str, mz = c * fwd + s * str;
  const len = Math.hypot(mx, mz); if (len > 0) { mx /= len; mz /= len; }
  let sp = 6.4;
  if (run) sp = 10.5;
  if (P.crouchTarget) sp = 3.3;
  if (P.aim) sp *= 0.6;
  const acc = P.onGround ? (len > 0 ? 14 : 11) : 3;
  const k = Math.min(1, acc * dt);
  P.vx += (mx * sp - P.vx) * k; P.vz += (mz * sp - P.vz) * k;
  if (keys.Space && P.onGround && !P.crouchTarget) { P.vy = 8.6; P.onGround = false; }
  physics(P, dt);
  P.crouch = lerp(P.crouch, P.crouchTarget, Math.min(1, dt * 12));
  P.cy += angDiff(P.cy, P.yaw) * Math.min(1, dt * 16);
  P.ch.root.position.set(P.x, P.y, P.z);
  P.ch.root.rotation.y = P.cy;
  P.ch.marker.visible = match.teams;

  // Disparo
  P.fireCd -= dt; P.knifeCd -= dt;
  if (mouse.left && P.fireCd <= 0 && P.stabT < 0) { shootPlayer(); P.fireCd = CFG.fireRate; }
  // Cuchillo
  if (pendingKnife) {
    pendingKnife = false;
    if (P.knifeCd <= 0 && P.stabT < 0) {
      P.stabT = 0; P.knifeCd = 0.55; P.knifeHit = false; Snd.play('knife');
      activeWeapon = 'knife'; weaponT = 0.7;
      const f = len > 0 ? 1 : 0;
      P.vx += Math.sin(P.yaw) * 4 * (1 + f * 0.3); P.vz += Math.cos(P.yaw) * 4 * (1 + f * 0.3);
    }
  }
  if (P.stabT >= 0) {
    P.stabT += dt;
    if (!P.knifeHit && P.stabT >= 0.1) { P.knifeHit = true; doKnife(); }
    if (P.stabT >= 0.32) P.stabT = -1;
  }

  // Regeneración
  if (P.hp < CFG.maxHp && time - P.lastHit > CFG.regenDelay) P.hp = Math.min(CFG.maxHp, P.hp + CFG.regenRate * dt);

  const spd = Math.hypot(P.vx, P.vz), as = P.as || (P.as = { speed: 0, run: false, crouch: 0, aim: false, pitch: 0, stab: -1, dead: false });
  as.speed = P.onGround ? spd : spd * 0.5; as.run = run; as.crouch = P.crouchTarget; as.aim = P.aim; as.pitch = P.pitch;
  as.stab = P.stabT >= 0 ? P.stabT / 0.32 : -1; as.dead = false;
  P.ch.animate(dt, as);
}

/* ------------------------------------------------------------------ BALAS */
function updateBullets(dt) {
  for (let i = 0; i < bullets.length; i++) {
    const b = bullets[i]; if (!b.active) continue;
    const st = b.speed * dt;
    const nx = b.x + b.dx * st, ny = b.y + b.dy * st, nz = b.z + b.dz * st;
    let tHit = 2, kind = 0, vic = null, part = null;
    const tw = rayWorld(b.x, b.y, b.z, nx, ny, nz);
    if (tw <= 1) { tHit = tw; kind = 1; }
    const r = rayFighters(b.x, b.y, b.z, nx, ny, nz, b.owner);
    if (r && r.t < tHit) { tHit = r.t; kind = 2; vic = r.f; part = r.part; }
    if (kind) {
      const hx = b.x + (nx - b.x) * tHit, hy = b.y + (ny - b.y) * tHit, hz = b.z + (nz - b.z) * tHit;
      b.active = false; b.m.visible = false;
      if (kind === 1) {
        burst(hx, hy, hz, 0xffcc66, 5, 5, 0.09, 0.3); burst(hx, hy, hz, 0x9aa3b8, 4, 3, 0.1, 0.4);
        Snd.play('impact', b.owner === P ? 0.8 : 0.35);
      } else if (vic === P) {
        burst(hx, hy, hz, 0xff4a4a, 6, 4, 0.1, 0.4);
        damagePlayer(part === 'head' ? CFG.maxHp : b.dmg, b.owner);
      } else {
        const head = part === 'head';
        burst(hx, hy, hz, head ? 0xffe14a : vic.ch.cfg.helmet, head ? 12 : 7, 6, head ? 0.16 : 0.12, 0.5);
        burst(hx, hy, hz, 0xff3b3b, 4, 4, 0.1, 0.4);
        const killed = vic.hit(head, b.owner);
        if (b.owner === P) { doHitmarker(head); if (!killed) Snd.play(head ? 'head' : 'hit'); }
      }
    } else {
      b.x = nx; b.y = ny; b.z = nz;
      // Estela alargada: a esta velocidad la bala recorre el tramo entero en un fotograma
      const sl = Math.min(14, Math.max(1.2, st));
      b.m.scale.z = sl / 0.9;
      b.m.position.set(nx - b.dx * sl * 0.5, ny - b.dy * sl * 0.5, nz - b.dz * sl * 0.5);
      b.life -= dt;
      if (b.life <= 0) { b.active = false; b.m.visible = false; }
    }
  }
}

/* ------------------------------------------------------------------ CÁMARA */
function updateCamera(dt) {
  if (state === 'title' || state === 'setup' || state === 'ended') {
    const a = time * 0.15;
    camera.position.set(Math.sin(a) * 22, 12, Math.cos(a) * 22);
    camera.lookAt(0, 1.2, 0);
    camera.fov = 72; camera.updateProjectionMatrix();
    cam.init = false;
    P.ch.root.visible = true; VM.root.visible = false;
    return;
  }
  const cp = Math.cos(P.pitch), sp = Math.sin(P.pitch);
  const dx = Math.sin(P.yaw) * cp, dy = sp, dz = Math.cos(P.yaw) * cp;
  const rx = -Math.cos(P.yaw), rz = Math.sin(P.yaw);
  const aim = P.aim && P.alive;
  if (isFP()) {
    // Primera persona: cámara en los ojos, sin cuerpo; solo se ven los brazos con el arma
    P.ch.root.visible = false; VM.root.visible = true; cam.init = false;
    let fx = 0, fy = 0;
    if (camShake > 0) { fx = rnd(-1, 1) * camShake * 0.12; fy = rnd(-1, 1) * camShake * 0.12; camShake = Math.max(0, camShake - dt * 1.2); }
    const eye = lerp(1.62, 1.12, P.crouch);
    camera.position.set(P.x + dx * 0.12 + fx, P.y + eye + fy, P.z + dz * 0.12);
    camera.lookAt(camera.position.x + dx * 20, camera.position.y + dy * 20, camera.position.z + dz * 20);
    cam.x = camera.position.x; cam.y = camera.position.y; cam.z = camera.position.z;
    const f1 = aim ? 52 : 80;
    if (Math.abs(camera.fov - f1) > 0.05) { camera.fov += (f1 - camera.fov) * Math.min(1, dt * 12); camera.updateProjectionMatrix(); }
    return;
  }
  P.ch.root.visible = true; VM.root.visible = false;
  // En movimiento normal el personaje queda siempre a la izquierda (cámara sobre el hombro derecho);
  // al apuntar se puede cambiar de hombro con Shift.
  const dist = aim ? 2.5 : 4.3, shoulder = aim ? 0.6 * shoulderSide : 0.9;
  const ph = lerp(1.7, 1.15, P.crouch);
  if (!cam.init) { cam.sx = P.x; cam.sy = P.y + ph; cam.sz = P.z; cam.init = true; cam.d = dist; cam.sh = shoulder; }
  const k = Math.min(1, dt * 16);
  cam.sx += (P.x - cam.sx) * k; cam.sy += (P.y + ph - cam.sy) * k; cam.sz += (P.z - cam.sz) * k;
  cam.d += (dist - cam.d) * Math.min(1, dt * 12);
  cam.sh += (shoulder - cam.sh) * Math.min(1, dt * 12);
  const ox = cam.sx + rx * cam.sh, oy = cam.sy + 0.15, oz = cam.sz + rz * cam.sh;
  let ex = ox - dx * cam.d, ey = oy - dy * cam.d, ez = oz - dz * cam.d;
  if (ey < 0.35) ey = 0.35;
  const t = rayWorld(ox, oy, oz, ex, ey, ez);
  if (t <= 1) { const tt = Math.max(0.12, t - 0.1); ex = ox + (ex - ox) * tt; ey = oy + (ey - oy) * tt; ez = oz + (ez - oz) * tt; }
  cam.x = ex; cam.y = ey; cam.z = ez;
  let sx = 0, sy = 0;
  if (camShake > 0) { sx = rnd(-1, 1) * camShake * 0.25; sy = rnd(-1, 1) * camShake * 0.25; camShake = Math.max(0, camShake - dt * 1.2); }
  camera.position.set(ex + sx, ey + sy, ez);
  camera.lookAt(ex + dx * 20, ey + dy * 20, ez + dz * 20);
  const fov = aim ? 58 : 72;
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 10); camera.updateProjectionMatrix(); }
}

/* --------------------------------------------------------------------- HUD */
const el = {
  hud: $('hud'), vig: $('vignette'), cross: $('crosshair'), hitm: $('hitmarker'),
  hpFill: $('hp-fill'), hpTxt: $('hp-txt'), regen: $('regen'), en: $('en-count'), msg: $('msg'),
  slotP: $('slot-pistol'), slotK: $('slot-knife'), timer: $('timer'), board: $('board'), feed: $('feed')
};
const scr = { title: $('screen-title'), setup: $('screen-setup'), pause: $('screen-pause'), end: $('screen-end') };
function showScreen(name) { Object.keys(scr).forEach(k => scr[k].classList.toggle('hidden', k !== name)); }

let lastHp = -1, lastKills = -1, lastGap = -1, lastAim = null, lastTimer = '', lastBoard = '', lastFeed = '', boardT = 0;
function showMsg(text, dur, big) {
  el.msg.textContent = text; msgT = dur; el.msg.classList.toggle('big', !!big); el.msg.style.opacity = 1;
}
function doHitmarker(head) {
  el.hitm.classList.toggle('head', !!head); el.hitm.style.opacity = 1; hitT = 0.15;
}
function fmtTime(s) { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function updateBoard() {
  const list = standings();
  let h = '';
  if (match.teams) {
    h += '<div class="tm"><span style="color:' + TEAM_INFO[0].css + '">' + TEAM_INFO[0].name + ' ' + teamScore(0) + '</span>' +
         '<span style="color:' + TEAM_INFO[1].css + '">' + TEAM_INFO[1].name + ' ' + teamScore(1) + '</span></div>';
  }
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    h += '<div class="row' + (f === P ? ' me' : '') + (f.alive ? '' : ' dead') + '"' +
         (match.teams ? ' style="border-left-color:' + TEAM_INFO[f.team].css + '"' : '') + '><i style="background:' +
         FIGHTER_INFO[f.id].css + '"></i><span>' + f.name + '</span><b>' + f.kills + '</b></div>';
  }
  if (h !== lastBoard) { lastBoard = h; el.board.innerHTML = h; }
}
function updateHud(force) {
  const hp = Math.ceil(P.hp);
  if (hp !== lastHp || force) {
    lastHp = hp;
    el.hpFill.style.width = (P.hp / CFG.maxHp * 100) + '%';
    el.hpFill.classList.toggle('low', P.hp <= 1);
    el.hpTxt.textContent = hp;
  }
  if (P.kills !== lastKills || force) { lastKills = P.kills; el.en.textContent = P.kills; }
  const tt = fmtTime(match.timeLeft);
  if (tt !== lastTimer || force) {
    lastTimer = tt; el.timer.textContent = tt; el.timer.classList.toggle('warn', match.timeLeft <= 10);
  }
  if (force) { boardT = 0; }
}
function updateHudFrame(dt) {
  if (vig > 0) { vig = Math.max(0, vig - dt * 1.1); el.vig.style.opacity = vig; }
  if (hitT > 0) { hitT -= dt; if (hitT <= 0) el.hitm.style.opacity = 0; }
  if (msgT > 0) { msgT -= dt; if (msgT <= 0) el.msg.style.opacity = 0; }
  chSpread = Math.max(0, chSpread - dt * 50);
  const gap = Math.round((P.aim ? 5 : 10) + chSpread);
  if (gap !== lastGap) { lastGap = gap; el.cross.style.setProperty('--gap', gap + 'px'); }
  if (P.aim !== lastAim) { lastAim = P.aim; el.cross.classList.toggle('aiming', P.aim); }
  if (weaponT > 0) { weaponT -= dt; if (weaponT <= 0) activeWeapon = 'pistol'; }
  el.slotP.classList.toggle('active', activeWeapon === 'pistol');
  el.slotK.classList.toggle('active', activeWeapon === 'knife');
  const regen = P.alive && P.hp < CFG.maxHp && time - P.lastHit > CFG.regenDelay;
  el.regen.classList.toggle('invisible', !regen);
  boardT -= dt;
  if (boardT <= 0) { boardT = 0.25; updateBoard(); }
  // Registro de eliminaciones
  while (feedItems.length && time - feedItems[0].t > 5) feedItems.shift();
  let fh = '';
  for (let i = 0; i < feedItems.length; i++) fh += '<div>' + feedItems[i].h + '</div>';
  if (fh !== lastFeed) { lastFeed = fh; el.feed.innerHTML = fh; }
  updateHud(false);
}

/* ------------------------------------------------------------- FLUJO JUEGO */
function requestLock() {
  try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignorado */ }
}

// Vista previa de los personajes elegidos (menús)
function applyPreview() {
  const n = setup.total;
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i], on = i < n, h = HOMES[i];
    f.active = on; f.team = i % 2; f.alive = true; f.kills = 0; f.deaths = 0;
    f.ch.root.visible = on;
    f.ch.marker.material.color.setHex(TEAM_INFO[f.team].hex);
    f.ch.marker.visible = on && setup.teams;
    const yaw = Math.atan2(-h[0], -h[1]);
    if (f === P) {
      P.x = h[0]; P.z = h[1]; P.y = h[2]; P.vx = P.vz = P.vy = 0; P.yaw = P.cy = yaw; P.alive = true; P.hp = CFG.maxHp;
      P.ch.revive(); P.ch.root.position.set(P.x, P.y, P.z); P.ch.root.rotation.y = yaw;
    } else {
      f.spawn = { x: h[0], z: h[1], y: h[2] }; f.reset(); f.yaw = yaw; f.sync();
    }
  }
  match.teams = setup.teams; match.timeLeft = MATCH_TIME;
}

function startMatch() {
  Snd.init();
  match.total = setup.total; match.teams = setup.teams; match.timeLeft = MATCH_TIME; lastSec = -1;
  for (let i = 0; i < fighters.length; i++) {
    const f = fighters[i];
    f.active = i < match.total; f.ch.root.visible = f.active; f.team = i % 2; f.kills = 0; f.deaths = 0; f.alive = false;
    f.ch.marker.material.color.setHex(TEAM_INFO[f.team].hex);
    f.ch.marker.visible = f.active && match.teams;
    if (i === 0) f.bcolor = 0xfff060;
    else f.bcolor = match.teams ? TEAM_INFO[f.team].bullet : 0xff3a5a;
  }
  // Jugador
  P.vx = P.vz = P.vy = 0; P.onGround = true; P.pitch = 0.12; P.hp = CFG.maxHp; P.crouch = 0; P.fireCd = 0; P.knifeCd = 0;
  P.stabT = -1; P.lastHit = -99; P.invT = 2.5; P.aim = false; P.ch.revive(); P.ch.flashT = 0;
  const pp = findSpawn(P);
  P.x = pp.x; P.z = pp.z; P.y = pp.y; P.yaw = P.cy = Math.atan2(-pp.x, -pp.z); P.alive = true;
  P.ch.root.position.set(P.x, P.y, P.z); P.ch.root.rotation.y = P.cy;
  // Bots
  for (let i = 0; i < enemies.length; i++) {
    const e = enemies[i];
    if (!e.active) { e.alive = false; continue; }
    const p = findSpawn(e);
    e.spawn = { x: p.x, z: p.z, y: p.y }; e.reset();
  }
  bullets.forEach(b => { b.active = false; b.m.visible = false; });
  particles.forEach(p => { p.on = false; p.m.visible = false; });
  feedItems.length = 0; lastFeed = ''; lastBoard = '';
  vig = 0; camShake = 0; cam.init = false; activeWeapon = 'pistol'; weaponT = 0;
  shoulderSide = 1; pendingKnife = false; endShown = false;
  for (const k in keys) keys[k] = false;
  muzzleLight.intensity = 0;
  el.vig.style.opacity = 0; el.msg.style.opacity = 0;
  state = 'playing';
  showScreen(null);
  el.hud.classList.remove('hidden');
  updateHud(true); updateBoard();
  requestLock();
  showMsg(match.teams ? 'EQUIPO ' + TEAM_INFO[0].name + ': ¡MÁS KILLS QUE ' + TEAM_INFO[1].name + '!' : '¡MÁS KILLS QUE NADIE!', 2.4);
}

function computeResult() {
  const list = standings();
  if (match.teams) {
    const a = teamScore(0), b = teamScore(1);
    if (a === b) return { kind: 'draw', text: 'Empate entre equipos: ' + a + ' - ' + b };
    const w = a > b ? 0 : 1;
    return { kind: w === 0 ? 'win' : 'lose', text: 'Gana el equipo ' + TEAM_INFO[w].name + ' (' + a + ' - ' + b + ')' };
  }
  const top = list[0].kills, tied = list.filter(f => f.kills === top);
  if (tied.length > 1) return { kind: P.kills === top ? 'draw' : 'lose', text: 'Empate a ' + top + ' kills: ' + tied.map(f => f.name).join(', ') };
  return { kind: list[0] === P ? 'win' : 'lose', text: 'Gana ' + list[0].name + ' con ' + top + ' kills' };
}
function buildEndScreen(res) {
  const t = $('end-title');
  t.textContent = res.kind === 'win' ? 'VICTORIA' : res.kind === 'draw' ? 'EMPATE' : 'DERROTA';
  t.className = res.kind === 'win' ? 'win' : res.kind === 'draw' ? '' : 'lose';
  $('end-sub').textContent = res.text;
  const list = standings();
  let h = '<tr><th></th><th>JUGADOR</th>' + (match.teams ? '<th>EQUIPO</th>' : '') + '<th>KILLS</th><th>MUERTES</th></tr>';
  for (let i = 0; i < list.length; i++) {
    const f = list[i];
    h += '<tr class="' + (f === P ? 'me' : '') + '"><td>' + (i + 1) + '</td><td><i style="background:' + FIGHTER_INFO[f.id].css + '"></i>' + f.name + '</td>' +
         (match.teams ? '<td style="color:' + TEAM_INFO[f.team].css + '">' + TEAM_INFO[f.team].name + '</td>' : '') +
         '<td>' + f.kills + '</td><td>' + f.deaths + '</td></tr>';
  }
  $('end-table').innerHTML = h;
  return res;
}
function endMatch() {
  state = 'ended'; endDelay = 2.0; endShown = false;
  mouse.left = mouse.right = false; P.aim = false;
  const res = buildEndScreen(computeResult());
  Snd.play(res.kind === 'win' ? 'win' : 'lose');
  showMsg('¡TIEMPO!', 2.2, true);
  updateBoard();
}
function goTitle() {
  state = 'title';
  el.hud.classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  applyPreview();
  showScreen('title');
}
function goSetup() { state = 'setup'; applyPreview(); showScreen('setup'); }

function wireUI() {
  const markSel = () => {
    document.querySelectorAll('#opt-total .opt').forEach(b => b.classList.toggle('sel', +b.dataset.total === setup.total));
    document.querySelectorAll('#opt-mode .opt').forEach(b => b.classList.toggle('sel', (b.dataset.teams === '1') === setup.teams));
    $('mode-desc').textContent = setup.teams
      ? 'Dos equipos (ALFA y OMEGA) con el mismo número de jugadores. Siempre hay fuego amigo y matar a un compañero no suma. Tú juegas en ALFA.'
      : 'Todos contra todos: cada jugador va por su cuenta y gana quien consiga más kills.';
  };
  document.querySelectorAll('#opt-total .opt').forEach(b => b.addEventListener('click', () => { setup.total = +b.dataset.total; markSel(); applyPreview(); }));
  document.querySelectorAll('#opt-mode .opt').forEach(b => b.addEventListener('click', () => { setup.teams = b.dataset.teams === '1'; markSel(); applyPreview(); }));
  markSel();
  $('btn-title-play').addEventListener('click', () => { Snd.init(); goSetup(); });
  $('btn-back').addEventListener('click', goTitle);
  $('btn-start').addEventListener('click', startMatch);
  $('btn-resume').addEventListener('click', () => { Snd.init(); requestLock(); });
  $('btn-quit').addEventListener('click', goTitle);
  $('btn-again').addEventListener('click', startMatch);
  $('btn-menu').addEventListener('click', goTitle);
}
wireUI();

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    if (state === 'paused') state = 'playing';
    showScreen(null);
  } else {
    mouse.left = mouse.right = false;
    for (const k in keys) keys[k] = false;
    if (state === 'playing') { state = 'paused'; showScreen('pause'); }
  }
});
document.addEventListener('pointerlockerror', () => { /* el usuario puede volver a hacer clic */ });

document.addEventListener('mousemove', (e) => {
  if (state !== 'playing' || document.pointerLockElement !== canvas || !P.alive) return;
  P.yaw -= e.movementX * CFG.sens;
  P.pitch = pitchClamp(P.pitch - e.movementY * CFG.sens);
});
document.addEventListener('mousedown', (e) => {
  if (state !== 'playing' || document.pointerLockElement !== canvas || !P.alive) return;
  if (e.button === 0) mouse.left = true;
  if (e.button === 2) mouse.right = true;
});
document.addEventListener('mouseup', (e) => {
  if (e.button === 0) mouse.left = false;
  if (e.button === 2) mouse.right = false;
});
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'Tab'].indexOf(e.code) >= 0) e.preventDefault();
  if (state !== 'playing') return;
  keys[e.code] = true;
  if (e.code === 'KeyF' && !e.repeat) pendingKnife = true;
  if (e.code === 'KeyR' && !e.repeat) {
    fpMode = !fpMode;
    if (!fpMode) P.pitch = pitchClamp(P.pitch);
    cam.init = false;
    showMsg(fpMode ? 'PRIMERA PERSONA' : 'TERCERA PERSONA', 0.8);
  }
  if (e.code === 'KeyQ' && !e.repeat && mouse.right) {
    // Apuntando: Q cambia el hombro de la cámara (para asomarse a un lado de la cobertura)
    shoulderSide = -shoulderSide;
    showMsg(shoulderSide > 0 ? 'HOMBRO DERECHO' : 'HOMBRO IZQUIERDO', 0.7);
  }
});
document.addEventListener('keyup', (e) => {
  keys[e.code] = false;
});
window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; mouse.left = mouse.right = false; });

/* -------------------------------------------------------------- BUCLE */
function simulate(dt) {
  match.timeLeft -= dt;
  const sec = Math.ceil(match.timeLeft);
  if (sec !== lastSec) { lastSec = sec; if (sec <= 5 && sec > 0) Snd.play('tick'); }
  if (P.alive) updatePlayer(dt);
  else {
    P.ch.animate(dt, DEADA);
    P.respawnT -= dt;
    if (P.respawnT <= 0) respawnPlayer();
  }
  for (let i = 0; i < enemies.length; i++) if (enemies[i].active) enemies[i].update(dt);
  separate();
  updateBullets(dt);
  if (match.timeLeft <= 0) { match.timeLeft = 0; endMatch(); }
}

function update(dt) {
  time += dt;
  if (state === 'playing') {
    simulate(dt);
  } else if (state === 'ended') {
    // Acción congelada: los personajes quedan en su sitio
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i]; if (!f.active) continue;
      f.ch.animate(dt, f.alive ? IDLE : DEADA);
    }
    endDelay -= dt;
    if (endDelay <= 0 && !endShown) {
      endShown = true; showScreen('end'); el.hud.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    }
  } else if (state === 'title' || state === 'setup') {
    // Vista previa: los personajes giran lentamente
    for (let i = 0; i < fighters.length; i++) {
      const f = fighters[i]; if (!f.active) continue;
      f.ch.animate(dt, IDLE);
      if (f === P) { P.cy += dt * 0.3; P.ch.root.rotation.y = P.cy; }
      else { f.yaw += dt * 0.3; f.sync(); }
    }
  }
  if (muzzleLight.intensity > 0) muzzleLight.intensity = Math.max(0, muzzleLight.intensity - dt * 40);
  updateParticles(dt);
  if (isFP() && state === 'playing') {
    VM.update(dt, {
      speed: P.onGround ? Math.hypot(P.vx, P.vz) : 0, aim: P.aim, kick: P.ch.kick, flashOn: P.ch.muzzleT > 0,
      stab: P.stabT >= 0 ? P.stabT / 0.32 : -1, run: !!keys.KeyC
    });
  }
  updateCamera(dt);
  if (state === 'playing' || state === 'ended') updateHudFrame(dt);
}

let last = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
  last = now;
  if (state !== 'paused') update(dt);
  renderer.render(scene, camera);
}
applyPreview();
showScreen('title');
requestAnimationFrame(frame);

// Acceso para depuración
window.__CS = {
  update: update, P: P, enemies: enemies, fighters: fighters, match: match, setup: setup, startMatch: startMatch,
  getState: () => state, keys: keys, mouse: mouse, damagePlayer: damagePlayer, goSetup: goSetup, goTitle: goTitle
};

})();

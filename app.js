// ImprovPlant — pattern generator from hand-drawn plant assets.
'use strict';
const M = window.MANIFEST;
const cv = document.getElementById('cv'), ctx = cv.getContext('2d');
const cap = document.getElementById('cap');
const Q = new URLSearchParams(location.search);
const SCENE_SECS = +(Q.get('secs') || 16);
let W = 0, H = 0, DPR = 1;
function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, +(Q.get('dpr') || 2));
  W = cv.width = Math.round(innerWidth * DPR); H = cv.height = Math.round(innerHeight * DPR);
}
addEventListener('resize', resize); resize();

// ---------- random ----------
let seed = (Q.get('seed') | 0) || (Date.now() % 1e9);
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
const R = (a, b) => a + (b - a) * rnd();
const pick = a => a[(rnd() * a.length) | 0];
const chance = p => rnd() < p;
const TAU = Math.PI * 2, GOLD = Math.PI * (3 - Math.sqrt(5));
const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(1 - x, 3);
const back = x => { if (x <= 0) return 0; if (x >= 1) return 1; const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

// ---------- assets ----------
const IMG = {};
function loadAll() {
  const srcs = new Set();
  M.sprites.forEach(s => srcs.add(s.src)); M.plants.forEach(p => p.layers.forEach(l => srcs.add(l.src)));
  return Promise.all([...srcs].map(src => new Promise(res => {
    const im = new Image(); im.onload = () => { IMG[src] = im; res(); }; im.onerror = () => res(); im.src = src;
  })));
}
const BY = {}; // BY[kind] -> sprites ; BY[plant+kind]
function index() {
  for (const s of M.sprites) {
    s.img = IMG[s.src]; if (!s.img) continue;
    s.ar = s.w / s.h;
    (BY[s.kind] = BY[s.kind] || []).push(s);
    const k = s.plant + ':' + s.kind; (BY[k] = BY[k] || []).push(s);
  }
  BY.upright = [...(BY.plant || []), ...(BY.stem || [])];
  BY.round = [...(BY.flower || []), ...(BY.bud || [])];
}
const kinds = (plant, ...ks) => {
  let out = [];
  for (const k of ks) out = out.concat((plant ? BY[plant + ':' + k] : BY[k]) || []);
  return out.length ? out : ks.flatMap(k => BY[k] || []);
};
const PLANTS = M.plants.map(p => p.id);

// tinted copies (cached)
const TC = new Map();
function tinted(s, f) {
  if (!f) return s.img;
  const key = s.src + '|' + f; let c = TC.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = s.img.width; c.height = s.img.height;
  const g = c.getContext('2d'); g.filter = f; g.drawImage(s.img, 0, 0); TC.set(key, c); return c;
}

// ---------- palettes ----------
const BGS = [
  { n: 'paper', g: ['#f3ead8', '#e6d8bd'] }, { n: 'night', g: ['#0b1430', '#03060f'] },
  { n: 'dusk', g: ['#f6a96b', '#5b2a5e'] }, { n: 'mint', g: ['#d6f1e3', '#9ccdb7'] },
  { n: 'ink', g: ['#0d0d0d', '#000'] }, { n: 'terracotta', g: ['#c8643f', '#7c3420'] },
  { n: 'sky', g: ['#8fd3ff', '#e9f7ff'] }, { n: 'forest', g: ['#163a2a', '#06140d'] },
  { n: 'sun', g: ['#ffe38a', '#ffb347'] }, { n: 'lilac', g: ['#d9c8f2', '#8a74b8'] },
  { n: 'teal', g: ['#0f5257', '#062a2d'] }, { n: 'rose', g: ['#f7d6d9', '#e89aa5'] },
];
const TINTS = [
  { n: 'natural', f: () => '' }, { n: 'natural', f: () => '' }, { n: 'natural', f: () => '' },
  { n: 'hue shift', f: () => { const h = R(30, 330) | 0; return () => `hue-rotate(${h}deg)`; } },
  { n: 'confetti', f: () => () => `hue-rotate(${(R(0, 12) | 0) * 30}deg) saturate(1.3)` },
  { n: 'botanical print', f: () => () => 'grayscale(1) sepia(.6) contrast(1.1)' },
  { n: 'silhouette', f: () => () => 'brightness(0)' },
  { n: 'ghost', f: () => () => 'grayscale(1) brightness(2.2)' },
  { n: 'neon', f: () => () => 'saturate(2.4) brightness(1.2)' },
];
function palette() {
  const bg = pick(BGS); const t = pick(TINTS); let f = t.f();
  if (f === '') f = null; else if (typeof f === 'function' && f.length === 0 && t.n !== 'confetti') { const s = f(); f = () => s; }
  if (t.n === 'silhouette' && bg.n.match(/night|ink|forest|teal/)) return { bg: BGS[0], tint: f, name: 'paper · silhouette' };
  if (t.n === 'ghost' && !bg.n.match(/night|ink|forest|teal/)) return { bg: BGS[1], tint: f, name: 'night · ghost' };
  return { bg, tint: f, name: bg.n + (t.n === 'natural' ? '' : ' · ' + t.n) };
}

// ---------- items ----------
// item: {s, x, y, h (px height), rot, flip, sway, sf, ph, born, gd, alpha, f (filter), upd(t,it)}
function item(s, x, y, h, o = {}) {
  return Object.assign({ s, x, y, h, rot: 0, flip: 1, sway: 0, sf: R(.3, .7), ph: R(0, TAU), born: 0, gd: 1.6, alpha: 1, f: null, grow: 'scale' }, o);
}
function drawItem(it, t) {
  const g = (t - it.born) / it.gd; if (g <= 0) return;
  const k = it.grow === 'back' ? back(g) : ease(g);
  if (it.upd) it.upd(t, it);
  const s = it.s, img = tinted(s, it.f), hh = it.h, ww = hh * s.ar;
  ctx.save(); ctx.globalAlpha = it.alpha * (it.grow === 'fade' ? k : 1);
  ctx.translate(it.x, it.y);
  ctx.rotate(it.rot + it.sway * Math.sin(t * it.sf * TAU + it.ph));
  const sy = it.grow === 'fade' ? 1 : k, sx = it.grow === 'rise' ? 1 : (it.grow === 'fade' ? 1 : k);
  ctx.scale(sx * it.flip, sy);
  ctx.drawImage(img, -s.ax * ww, -s.ay * hh, ww, hh);
  ctx.restore();
}

// ---------- scenes ----------
const SCENES = {};
function bgGrad(c, t) {
  const g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, c[0]); g.addColorStop(1, c[1]);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
}

SCENES.reconstruct = P => {
  const plant = pick(M.plants), k = H * 0.96 / plant.h, ox = (W - plant.w * k) / 2, oy = H * 0.02;
  const items = [];
  plant.layers.forEach((L, i) => {
    if (L.kind === 'bg' || L.kind === 'shade') return;
    const s = { img: IMG[L.src], src: L.src, ar: L.w / L.h, ax: .5, ay: 1 };
    if (!s.img) return;
    const soft = L.kind === 'wash';
    items.push(item(s, ox + (L.x + L.w / 2) * k, oy + (L.y + L.h) * k, L.h * k,
      { born: i * 0.18, gd: 1.4, grow: soft ? 'fade' : 'rise', alpha: L.op / 255 * (soft ? .7 : 1), sway: soft ? 0 : R(.004, .015), f: P.tint && P.tint() }));
  });
  return { name: 'reconstruction — ' + plant.id.slice(10), items };
};

SCENES.meadow = P => {
  const sp = pick(PLANTS), sp2 = chance(.5) ? pick(PLANTS) : sp;
  const pool = kinds(sp, 'plant', 'stem').concat(kinds(sp2, 'plant')), mass = kinds(sp, 'mass');
  const items = [], rows = 7, span = W * 1.6, speed = R(-0.05, 0.05) * W;
  for (let r = 0; r < rows; r++) {
    const d = r / (rows - 1), y = H * (0.42 + 0.62 * d), hgt = H * (0.18 + 0.55 * d * d);
    const n = Math.round(R(6, 10) * (1.4 - d * .6));
    for (let i = 0; i < n; i++) {
      const s = (r < 2 && mass.length && chance(.6)) ? pick(mass) : pick(pool);
      const x0 = R(0, span);
      items.push(item(s, x0, y + R(-.02, .02) * H, hgt * R(.75, 1.15), {
        flip: chance(.5) ? 1 : -1, sway: R(.02, .05), sf: R(.15, .35), born: d * 2 + R(0, 1.2), grow: 'rise',
        f: P.tint && P.tint(), alpha: .55 + .45 * d,
        upd: (t, it) => { it.x = ((x0 + t * speed * (0.4 + d)) % span + span) % span - (span - W) / 2; }
      }));
    }
  }
  return { name: 'meadow', items };
};

SCENES.frieze = P => {
  const sp = pick(PLANTS), up = kinds(sp, 'plant', 'stem'), fl = kinds(null, 'flower', 'bud');
  const n = (R(5, 9) | 0), items = [], gap = W / n, hgt = H * R(.32, .45), alt = chance(.5);
  for (let i = 0; i < n; i++) {
    const s = alt ? up[i % 2 % up.length] : pick(up), x = gap * (i + .5), f = P.tint && P.tint();
    items.push(item(s, x, H, hgt, { flip: i % 2 ? -1 : 1, sway: R(.02, .04), born: i * .15, grow: 'rise', f }));
    items.push(item(s, x, 0, hgt, { rot: Math.PI, flip: i % 2 ? 1 : -1, sway: R(.02, .04), born: .5 + i * .15, grow: 'rise', f }));
  }
  const fs = pick(fl), m = n * 2;
  for (let i = 0; i < m; i++) {
    const x = W / m * (i + .5), sz = H * .09;
    items.push(item(fs, x, H / 2, sz, { born: 1.5 + i * .06, grow: 'back', f: P.tint && P.tint(),
      upd: (t, it) => { it.rot = t * .4 * (i % 2 ? 1 : -1); } }));
  }
  return { name: 'frieze', items };
};

SCENES.mandala = P => {
  const cx = W / 2, cy = H / 2, k = pick([5, 6, 8, 10, 12, 16]), items = [];
  const rings = [
    { kind: ['leaf', 'stem'], r: .40, sz: .26, out: true },
    { kind: ['flower', 'bud'], r: .30, sz: .14 },
    { kind: ['leaf'], r: .20, sz: .15, out: true },
    { kind: ['flower', 'bud'], r: .11, sz: .09 },
  ];
  rings.forEach((rg, ri) => {
    const s = pick(kinds(null, ...rg.kind)), spin = (ri % 2 ? 1 : -1) * R(.02, .07), kk = ri % 2 ? k : k * (chance(.5) ? 2 : 1), f = P.tint && P.tint();
    const isUp = s.ay === 1;
    for (let i = 0; i < kk; i++) {
      const a0 = i / kk * TAU + (ri % 2 ? Math.PI / kk : 0);
      items.push(item(s, 0, 0, H * rg.sz, { born: ri * .7 + i * .04, grow: 'back', f,
        upd: (t, it) => {
          const a = a0 + t * spin, r = H * rg.r * (isUp ? .55 : 1);
          it.x = cx + Math.cos(a) * r; it.y = cy + Math.sin(a) * r; it.rot = a + Math.PI / 2 + (isUp ? 0 : t * .3);
          if (isUp) { it.x = cx + Math.cos(a) * H * .04; it.y = cy + Math.sin(a) * H * .04; it.rot = a + Math.PI / 2; it.h = H * rg.r; }
        } }));
    }
  });
  items.push(item(pick(BY.flower), cx, cy, H * .16, { born: 3, grow: 'back', f: P.tint && P.tint(), upd: (t, it) => { it.rot = t * .15; } }));
  return { name: k + '-fold mandala', items };
};

SCENES.wallpaper = P => {
  const a = pick(kinds(null, 'flower')), b = pick(kinds(null, 'leaf', 'bud', 'flower')), items = [];
  const cell = H * R(.16, .26), cols = Math.ceil(W / cell) + 3, rows = Math.ceil(H / cell) + 3;
  const drop = chance(.5), quarter = chance(.5), vx = R(-.03, .03) * H, vy = R(.01, .04) * H, f1 = P.tint && P.tint(), f2 = P.tint && P.tint();
  const spanX = cols * cell, spanY = rows * cell;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const odd = (r + c) % 2, s = odd ? b : a, x0 = c * cell + (drop && c % 2 ? 0 : 0), y0 = r * cell + (drop && c % 2 ? cell / 2 : 0);
    const rot0 = quarter ? ((r + c * 3) % 4) * Math.PI / 2 : (odd ? Math.PI / 4 : 0);
    items.push(item(s, 0, 0, cell * (odd ? .7 : .85), { rot: rot0, born: (r + c) * .05, grow: 'back', f: odd ? f2 : f1,
      upd: (t, it) => { it.x = ((x0 + t * vx) % spanX + spanX) % spanX - cell; it.y = ((y0 + t * vy) % spanY + spanY) % spanY - cell; } }));
  }
  return { name: 'wallpaper' + (drop ? ' · half-drop' : '') + (quarter ? ' · p4' : ''), items };
};

SCENES.phyllotaxis = P => {
  const pool = kinds(null, 'flower', 'bud'), one = chance(.5) ? [pick(pool)] : pool, n = 220, items = [], c = H * .033, cx = W / 2, cy = H / 2;
  for (let i = n - 1; i >= 0; i--) {
    const a = i * GOLD, r = c * Math.sqrt(i), sz = H * (.03 + .05 * Math.sqrt(i / n));
    items.push(item(pick(one), 0, 0, sz, { born: i * .025, grow: 'back', f: P.tint && P.tint(),
      upd: (t, it) => { const aa = a + t * .05; it.x = cx + Math.cos(aa) * r; it.y = cy + Math.sin(aa) * r; it.rot = aa; } }));
  }
  return { name: 'phyllotaxis · golden angle', items };
};

SCENES.bouquet = P => {
  const sp = pick(PLANTS), up = kinds(sp, 'stem', 'plant'), fl = kinds(chance(.5) ? sp : null, 'flower', 'bud');
  const n = (R(11, 21) | 0), items = [], bx = W / 2, by = H * 1.02, len = H * .8;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i / (n - 1) - .5) * R(1.6, 2.4), L = len * R(.7, 1), sw = R(.015, .03), sf = R(.15, .3), ph = R(0, TAU);
    const f = P.tint && P.tint();
    items.push(item(pick(up), bx, by, L, { rot: a + Math.PI / 2, sway: sw, sf, ph, born: i * .08, grow: 'rise', f }));
    items.push(item(pick(fl), 0, 0, H * R(.08, .14), { born: 1.6 + i * .08, grow: 'back', f,
      upd: (t, it) => { const aa = a + sw * Math.sin(t * sf * TAU + ph); it.x = bx + Math.cos(aa) * L * .97; it.y = by + Math.sin(aa) * L * .97; it.rot = aa + Math.PI / 2; } }));
  }
  return { name: 'bouquet burst', items };
};

SCENES.wreath = P => {
  const lv = kinds(null, 'leaf'), fl = kinds(null, 'flower', 'bud'), items = [], cx = W / 2, cy = H / 2, r = H * .34, n = 36;
  const l = pick(lv), f0 = pick(fl), f1 = pick(fl), tl = P.tint && P.tint(), tf = P.tint && P.tint();
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU;
    items.push(item(l, cx + Math.cos(a) * r, cy + Math.sin(a) * r, H * .16, { rot: a + R(.6, 1.1), born: i * .05, grow: 'back', f: tl, sway: .05, sf: .2, ph: a }));
    if (i % 3 === 0) items.push(item(i % 6 ? f0 : f1, cx + Math.cos(a + .08) * r, cy + Math.sin(a + .08) * r, H * .1, { rot: a, born: 2 + i * .05, grow: 'back', f: tf }));
  }
  return { name: 'wreath', items };
};

SCENES.fall = P => {
  const pool = kinds(null, 'flower', 'bud', 'leaf'), items = [], n = 70, mass = kinds(null, 'mass', 'plant');
  for (let i = 0; i < 9; i++) items.push(item(pick(mass), W * (i + .5) / 9, H * 1.03, H * R(.25, .4), { flip: chance(.5) ? 1 : -1, sway: .03, grow: 'rise', born: i * .1, f: P.tint && P.tint() }));
  for (let i = 0; i < n; i++) {
    const x0 = R(0, W), sp = R(.05, .14) * H, dr = R(-.02, .02) * W, rs = R(-1, 1), z = R(.4, 1), off = R(0, H * 1.3);
    items.push(item(pick(pool), 0, 0, H * .09 * z, { alpha: .5 + .5 * z, grow: 'fade', born: R(0, 2), f: P.tint && P.tint(),
      upd: (t, it) => { const y = (off + t * sp * z) % (H * 1.3) - H * .15; it.y = y; it.x = x0 + Math.sin(t * .5 + off) * dr * 3; it.rot = t * rs; } }));
  }
  return { name: 'petal fall', items };
};

SCENES.garden = P => {
  const n = (R(4, 8) | 0), items = [], all = kinds(null, 'plant');
  const pickSet = []; for (let i = 0; i < n; i++) pickSet.push(pick(all));
  for (let row = 0; row < 3; row++) for (let i = 0; i < n; i++) {
    const d = row / 2, s = pickSet[(i + row) % n];
    items.push(item(s, W * (i + .5 + (row % 2) * .5) / n, H * (.62 + .2 * d), H * (.35 + .3 * d), { flip: (i + row) % 2 ? 1 : -1,
      sway: .03, born: row * 1.5 + i * .2, gd: 2.5, grow: 'rise', alpha: .6 + .4 * d, f: P.tint && P.tint() }));
  }
  return { name: 'growing garden', items };
};

SCENES.kaleido = P => {
  const cx = W / 2, cy = H / 2, k = pick([6, 8, 12]), items = [], pool = kinds(null, 'flower', 'leaf', 'bud', 'stem');
  for (let j = 0; j < 7; j++) {
    const s = pick(pool), r = H * R(.05, .48), a = R(0, TAU / k), sz = H * R(.06, .18), rot0 = R(0, TAU), spin = R(-.2, .2), f = P.tint && P.tint();
    for (let i = 0; i < k; i++) {
      const mir = i % 2 ? -1 : 1, base = Math.floor(i / 2) * 2 * TAU / k;
      items.push(item(s, 0, 0, sz, { flip: mir, born: j * .4, grow: 'back', f,
        upd: (t, it) => { const aa = base + mir * (a + t * .03); it.x = cx + Math.cos(aa) * r; it.y = cy + Math.sin(aa) * r; it.rot = mir * (rot0 + t * spin) + base; } }));
    }
  }
  return { name: k + '-way kaleidoscope', items };
};

// ---------- director ----------
const ORDER = Object.keys(SCENES);
let cur = null, prev = null, t0 = 0, fadeT = 0, idx = -1;
function makeScene(name) {
  const P = palette(); const sc = SCENES[name](P);
  sc.bg = P.bg; sc.pal = P.name; sc.t0 = performance.now() / 1000; sc.key = name; return sc;
}
function next(dir = 1, name) {
  idx = name ? ORDER.indexOf(name) : (idx + dir + ORDER.length) % ORDER.length;
  if (!name && !Q.get('mode') && chance(.35)) idx = (rnd() * ORDER.length) | 0;
  prev = cur; cur = makeScene(ORDER[idx]); fadeT = cur.t0;
  cap.textContent = cur.name + '  ·  ' + cur.pal; cap.style.opacity = 1; setTimeout(() => cap.style.opacity = 0, 4000);
}
function render(sc, now, alpha) {
  const t = now - sc.t0;
  ctx.globalAlpha = alpha; bgGrad(sc.bg.g, t);
  for (const it of sc.items) { const a = it.alpha; it.alpha *= alpha; drawItem(it, t); it.alpha = a; }
  ctx.globalAlpha = 1;
}
let frames = 0, fpsT = 0, fps = 0;
function loop() {
  const now = performance.now() / 1000;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const f = Math.min(1, (now - fadeT) / 1.5);
  if (prev && f < 1) { render(prev, now, 1); render(cur, now, f); } else { prev = null; render(cur, now, 1); }
  if (!Q.get('hold') && now - cur.t0 > SCENE_SECS) next(1, Q.get('mode'));
  frames++; if (now - fpsT > 1) { fps = frames; frames = 0; fpsT = now; }
  if (Q.get('fps')) { ctx.fillStyle = '#fff'; ctx.font = 24 * DPR + 'px monospace'; ctx.fillText(fps + ' fps', 20, 40 * DPR); }
  requestAnimationFrame(loop);
}
addEventListener('click', e => {
  if (!document.fullscreenElement && document.documentElement.requestFullscreen) { document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => { cap.textContent = 'fullscreen'; }).catch(err => { cap.textContent = 'FS ERR ' + err; cap.style.opacity = 1; }); return; }
  next(e.clientX < innerWidth / 3 ? -1 : 1);
});
addEventListener('keydown', e => { if (e.key === 'ArrowLeft') next(-1); else next(1); });
window.IP = { next, SCENES, ORDER };
loadAll().then(() => {
  index(); document.getElementById('load').remove();
  next(1, Q.get('mode') || undefined); loop();
});

// ImprovPlant tuft assembler v2. See SPEC.md for the rules and the data contract.
// Rules from the artist (3 Dec 2026):
//  * one species per tuft; parts never cross species
//  * atoms are ground truth for scale: every part is drawn at its native PSD px, never resized
//  * strict hierarchy: petal -> flower -> stem/branch -> group -> tuft. A part only attaches to the level directly above it
//  * variety comes from recombination: groups, branches, forks (branches of branches), rotation, mirroring, choice and count
// A tuft is built as display lists in native PSD px (base at 0,0), one list per top-level unit (so each unit sways).
// Each list is rasterised once at a global render scale RS. The view applies one uniform zoom to everything.
'use strict';
const TUFT = (() => {
  const C = window.CATALOG, IM = {}, by = {};
  for (const p of C) { const k = p.species + ':' + p.role; (by[k] = by[k] || []).push(p); }
  const SPECIES = ['dandelion', 'buttercup', 'bellflower', 'garlic'];
  // native stem line (measured from the drawn stems: buttercup ~23 px incl. outline)
  const STEM = { dandelion: { w: 20, ink: 6, col: '#7aa332', dark: '#2d3a10' }, buttercup: { w: 16, ink: 6, col: '#2f9612', dark: '#0e2406' },
                 bellflower: { w: 9, ink: 4, col: '#41a83c', dark: '#0f2a10' }, garlic: { w: 12, ink: 5, col: '#4fae40', dark: '#14301a' } };
  const LEN = { dandelion: [700, 1500], buttercup: [800, 1700], bellflower: [900, 1800], garlic: [700, 1400] };
  const DRAWN = { dandelion: .5, buttercup: .35, bellflower: .6, garlic: 1 };
  const SPEC = window.TUFT_SPEC || { studies: [], exemplars: {} }, STUDY = new Set(SPEC.studies || []);
  // usable parts of one species at one role: no soft wash/shade layers, no close-up studies (awaiting the artist)
  // assembly form per species (spec 'forms', Pedro 04 Dec: "pieces that don't make sense"): attachment and rotation rules that
  // make impossible combinations ungeneratable. Missing keys = no constraint (other species unchanged).
  //  tipHead: every stem tip carries a head (no naked stalks); headTilt: max head rotation from upright (rad); tipTilt: max stem-tip
  //  direction from upright (no hooks with hanging heads); maxLean: max unit/fork lean from vertical; leafZone: [from,to] share of a
  //  stem's length that bears leaves (bare flower stalk above); kidLeaves: max leaves on a fork; minDrawnH: drawn stems/branches shorter
  //  than this (px) are fragments, not units; drawnUnits:false = never use drawn stems/branches as units; axisHeads = side heads/buds
  //  sit on the tip by their drawn base->tip axis; skipDrawn: drawn pieces whose catalogue anchors can't be pivoted (listed with why); maxForkDepth: forks of forks allowed (default 2); headGap: a fork whose head would land
  //  closer than this (px) to another head of the tuft is not grown (no head balls); rosetteFan: [lo,hi] basal leaf angle from vertical (leaves splay, never stand straight up)
  const FORM = sp => ((SPEC.forms || {})[sp]) || {};
  const nrm = a => Math.atan2(Math.sin(a), Math.cos(a)), clampA = (a, m) => m == null ? a : Math.max(-m, Math.min(m, a));
  const own = (sp, ...roles) => roles.flatMap(r => (by[sp + ':' + r] || []).filter(p => p.alpha >= 200 && p.w >= 40 && p.h >= 40 && !STUDY.has(p.name)));
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  // ImprovPose genome rule (tools/genome.js): 70% inside the family range, 30% exploring up to 40% past it, clamped to limits
  function familyGenome(run, sp, fam, k) {
    const F = SPEC.families[fam], R = rng(hash(`${run}-${sp}-${fam}-${k}`)), P = {};
    for (const [key, v] of Object.entries(F)) {
      if (typeof v[0] === 'string') { P[key] = R.pick(v); continue; }
      const [lo, hi] = v, [a, b] = (SPEC.limits || {})[key] || [-1e9, 1e9], t = R() < .7 ? R() : -.4 + 1.8 * R();
      P[key] = Math.round(Math.max(a, Math.min(b, lo + (hi - lo) * t)) * 1000) / 1000;
    }
    return { override: P, seed: hash(`${run}-${sp}-${fam}-${k}-s`), family: fam, species: sp };
  }
  function load() { return Promise.all(C.map(p => new Promise(r => { const i = new Image(); i.onload = () => { IM[p.name] = i; r(); }; i.onerror = r; i.src = p.src; }))); }
  function rng(seed) {
    let s = (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ (seed >>> 13)) >>> 0 || 1; for (let i = 0; i < 4; i++) s = (s * 1664525 + 1013904223) >>> 0;
    const f = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
    f.r = (a, b) => a + (b - a) * f(); f.i = (a, b) => Math.floor(f.r(a, b + 1)); f.pick = a => a[(f() * a.length) | 0]; f.ch = p => f() < p; return f;
  }
  const subset = (R, a, k) => { const c = a.slice(); for (let i = c.length - 1; i > 0; i--) { const j = (R() * (i + 1)) | 0; [c[i], c[j]] = [c[j], c[i]]; } return c.slice(0, Math.max(1, Math.min(k, c.length))); };

  // ---------- genome ----------
  function genome(seed, opt = {}) {
    const R = rng(seed), sp = opt.species || R.pick(SPECIES);
    const g = { seed, species: sp,
      groups: R.i(1, 3), perGroup: R.i(1, 4), groupSpread: R.r(.2, .7), spread: R.r(.08, .45),
      fork: R.r(0, .6), forkLen: R.r(.35, .65),
      drawn: DRAWN[sp] * R.r(.6, 1.4), len: LEN[sp].slice(), curve: R.r(-.3, .3), droop: R.ch(.2) ? R.r(.1, .4) : 0,
      leafMode: R.pick(['alt', 'alt', 'opp', 'whorl', 'basal']), leafEvery: R.r(170, 420), leafAngle: R.r(.5, 1.1),
      flowerRate: R.r(.6, 1), budRate: R.r(0, .5), rosette: R.ch(.4) ? R.i(3, 7) : 0, petalRings: R.ch(.6) ? 2 : 1,
      level: 'branch',                                        // what the top-level units are: 'branch' (stems/branches) or 'plant' (whole drawn plants)
    };
    Object.assign(g, opt.override || {});
    // growth habit of the species (from drawings + reference photos) wins over family and override
    const hab = (SPEC.habits || {})[sp] || {};
    for (const [k, v] of Object.entries(hab)) {
      if (k === 'ref') continue;
      if (Array.isArray(v) && typeof v[0] === 'string') { if (!v.includes(g[k])) g[k] = v[0]; }
      else if (Array.isArray(v)) g[k] = Math.max(v[0], Math.min(v[1], g[k] ?? v[0]));
      else g[k] = v;
    }
    if (opt.fault === 'habit') { const k = Object.keys(hab).find(k => k !== 'ref' && k !== 'level'); if (k) { const v = hab[k]; g[k] = Array.isArray(v) && typeof v[0] === 'string' ? 'whorl' : Array.isArray(v) ? v[1] + 1 : (typeof v === 'number' ? v + .9 : v); g._habitBroken = k; } }
    g.groups = Math.max(1, Math.round(g.groups)); g.perGroup = Math.max(1, Math.round(g.perGroup)); g.rosette = Math.max(0, Math.round(g.rosette));
    // categorical choices: a small subset of the species' atoms per tuft keeps each tuft coherent
    g.leaves = own(sp, 'leaf'); g.leaves = g.leaves.length ? subset(R, g.leaves, R.i(1, 3)) : [];
    g.flowers = own(sp, 'flower'); g.flowers = g.flowers.length ? subset(R, g.flowers, R.i(1, 2)) : [];
    g.buds = own(sp, 'bud'); g.petals = own(sp, 'petal'); g.discs = own(sp, 'disc');
    if (g.synth == null || !g.petals.length) g.synth = g.petals.length ? R.r(.4, 1) : 0; // share of flowers grown from petals
    g.stems = FORM(sp).drawnUnits === false ? [] : own(sp, 'stem', 'branch').filter(p => (!FORM(sp).minDrawnH || p.h >= FORM(sp).minDrawnH) && !(FORM(sp).skipDrawn || []).includes(p.name)); g.plants = own(sp, 'plant');
    if (!g.flowers.length && !g.petals.length) g.drawn = 1;   // no loose heads (e.g. bellflower while its bell is a study): use drawn branches as drawn
    if (!g.stems.length && !g.flowers.length && !g.petals.length) g.level = 'plant'; // e.g. garlic: only whole drawn plants exist
    if (g.level === 'plant' && !g.plants.length) g.level = 'branch';
    if (!g.leaves.length) g.rosette = 0;
    return g;
  }

  // ---------- display-list helpers (native px) ----------
  // op: {img, w, h, m: DOMMatrix image-local -> tuft-native, part}  |  {stem: pts, w, ink, col, dark}
  const M0 = () => new DOMMatrix();
  const DEG = 180 / Math.PI;
  function opImg(ops, p, m) { const img = IM[p.name]; if (img) ops.push({ img, w: p.w, h: p.h, m, part: p }); }
  // place a part by an anchor and an axis: anchor at (x,y), anchor->pointTo axis along dir; mirror across its own axis if flip
  function axisOp(ops, p, x, y, dir, flip) {
    const ax = p.attach[0] * p.w, ay = p.attach[1] * p.h, th = Math.atan2((p.pointTo[1] - p.attach[1]) * p.h, (p.pointTo[0] - p.attach[0]) * p.w);
    let m = M0().translate(x, y).rotate(dir * DEG); if (flip) m = m.scale(1, -1); m = m.rotate(-th * DEG).translate(-ax, -ay);
    opImg(ops, p, m);
  }
  // LEVEL 0 -> 1: a flower grown from petal atoms around a disc atom (face), or a fan of petals (side). Petals exist ONLY here.
  function petalFlower(ops, g, R, x, y, dir) {
    const side = R.ch(.35), base = M0().translate(x, y).rotate((dir + Math.PI / 2) * DEG), P = g.petals, local = [];
    // diameter must sit inside the artist's drawn flowers (exemplars): pull the ring inwards (more overlap), never scale
    const ex = ((SPEC.exemplars || {})[g.species] || {}).headDiameter || [0, 1e9], D = R.r(ex[0] + 40, ex[1] - 40);
    for (let r = 0; r < g.petalRings; r++) {
      const p = R.pick(P), n = side ? R.i(7, 13) : R.i(12, 24), off = R.r(0, 6.28), arc = side ? R.r(2.2, 3) : 6.283;
      const L = Math.hypot((p.pointTo[0] - p.attach[0]) * p.w, (p.pointTo[1] - p.attach[1]) * p.h) * 1.08, inset = Math.max(0, L - D / 2 * (r ? .72 : 1));
      for (let i = 0; i < n; i++) {
        const a = side ? -Math.PI / 2 + (i / (n - 1) - .5) * arc : off + i / n * arc;
        axisOp(local, R.ch(.85) ? p : R.pick(P), -Math.cos(a) * inset, -Math.sin(a) * inset, a + R.r(-.05, .05), R.ch(.5));
      }
    }
    local.forEach(o => o.host = 'flower');
    if (g.discs.length) { const d = R.pick(g.discs); opImg(local, d, M0().translate(-d.w / 2, -d.h / 2)); local[local.length - 1].host = 'flower'; }
    const bb = bounds(local); (ops.heads = ops.heads || []).push({ d: Math.round(Math.max(bb[2] - bb[0], bb[3] - bb[1])), side, target: Math.round(D) });
    for (const o of local) { o.m = base.multiply(o.m); ops.push(o); }
  }
  // LEVEL 1 on a stem tip: drawn flower, petal-grown flower, or bud
  function headOp(ops, g, R, x, y, dir, bud) {
    const F = FORM(g.species); if (F.headTilt != null) dir = clampA(nrm(dir + Math.PI / 2), F.headTilt) - Math.PI / 2;
    const kind = headPlace(ops, g, R, x, y, dir, bud); (ops.tips = ops.tips || []).push({ x: Math.round(x), y: Math.round(y), tilt: +nrm(dir + Math.PI / 2).toFixed(3), head: kind || null }); return kind;
  }
  // form.axisHeads: a side flower or bud sits on the stem tip by its own drawn base, its base->tip axis along the (clamped) stem
  // direction, so a head drawn tilted in the PSD does not end up sideways on its stalk
  const axisM = (p, x, y, rot) => { const bx = p.base[0] * p.w, by = p.base[1] * p.h, a0 = Math.atan2(p.tip[0] * p.w - bx, -(p.tip[1] * p.h - by));
    return M0().translate(x, y).rotate((rot - a0) * DEG).translate(-bx, -by); };
  function headPlace(ops, g, R, x, y, dir, bud) {
    const AX = FORM(g.species).axisHeads;
    if (bud) { if (!g.buds.length) return null; const p = R.pick(g.buds);
      opImg(ops, p, AX ? axisM(p, x, y, dir + Math.PI / 2) : M0().translate(x, y).rotate((dir + Math.PI / 2) * DEG).translate(-.5 * p.w, -.85 * p.h)); return 'bud'; }
    if (g.petals.length && R.ch(g.synth)) { petalFlower(ops, g, R, x, y, dir); return 'synth'; }
    if (!g.flowers.length) return null;
    const p = R.pick(g.flowers), face = /_face_/.test(p.name);
    const rot = dir + Math.PI / 2 + R.r(-.15, .15), m = M0().translate(x, y).rotate(rot * DEG);
    if (AX && !face) { opImg(ops, p, axisM(p, x, y, rot)); return 'flower'; }
    opImg(ops, p, face ? m.translate(-p.centre[0] * p.w, -p.centre[1] * p.h) : m.translate(-.5 * p.w, -.9 * p.h)); return 'flower';
  }
  // a stem tip with nothing on it (recorded so autoQC can fail it where the form demands a head)
  const nakedTip = (ops, x, y, dir) => (ops.tips = ops.tips || []).push({ x: Math.round(x), y: Math.round(y), tilt: +nrm(dir + Math.PI / 2).toFixed(3), head: null });
  // the stem tip itself: flower by flowerRate, else a bud; with form.tipHead a tip is never left naked (no bud atoms -> flower)
  function tipHead(ops, g, R, x, y, dir) {
    const F = FORM(g.species), fl = R.ch(g.flowerRate);
    if (fl || (F.tipHead && !g.buds.length)) return headOp(ops, g, R, x, y, dir);
    if (F.tipHead || R.ch(.6)) return headOp(ops, g, R, x, y, dir, true);
    nakedTip(ops, x, y, dir); return null;
  }
  const bez = (p0, p1, p2, p3, t) => { const u = 1 - t; return [u*u*u*p0[0] + 3*u*u*t*p1[0] + 3*u*t*t*p2[0] + t*t*t*p3[0], u*u*u*p0[1] + 3*u*u*t*p1[1] + 3*u*t*t*p2[1] + t*t*t*p3[1]]; };
  const plen = pts => { let L = 0; for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return L; };

  // LEVEL 2, procedural: a connector stem in the species' native line, carrying leaves, forks (sub-branches) and a head
  function procBranch(ops, g, R, x0, y0, ang, L, depth) {
    const st = STEM[g.species], F = FORM(g.species); let c = g.curve + R.r(-.15, .15), droop = g.droop * L, pts;
    ang = clampA(nrm(ang), F.maxLean);
    if (depth === 0 && F.headGap && g._tips) {   // stagger top-level stalks so their heads don't sit on each other
      const L0 = L, near = l => g._tips.some(q => Math.hypot(q[0] - (x0 + Math.sin(ang) * l), q[1] - (y0 - Math.cos(ang) * l)) < F.headGap);
      for (let k = 1; k <= 6 && near(L); k++) L = L0 * (k % 2 ? 1 - .12 * Math.ceil(k / 2) : 1 + .12 * Math.ceil(k / 2));
    }
    for (let k = 0; ; k++) {   // form.tipTilt: straighten the curve/droop until the tip points within tipTilt of upright (no hooks)
      const tip = [x0 + Math.sin(ang) * L + Math.sign(Math.sin(ang) || 1) * droop * .4, y0 - Math.cos(ang) * L + droop];
      const p1 = [x0 + Math.sin(ang) * L * .1 + c * L * .3, y0 - Math.cos(ang) * L * .45], p2 = [x0 + Math.sin(ang) * L * .8 + c * L * .4, y0 - Math.cos(ang) * L * .9 - droop * .2];
      pts = []; for (let s = 0; s <= 30; s++) pts.push(bez([x0, y0], p1, p2, tip, s / 30));
      const td = nrm(Math.atan2(pts[30][1] - pts[27][1], pts[30][0] - pts[27][0]) + Math.PI / 2);
      if (F.tipTilt == null || Math.abs(td) <= F.tipTilt || k >= 8) break;
      c *= .6; droop *= .5;
    }
    const back = [], front = [], at = t => { const k = Math.min(29, Math.floor(t * 30)); const a = pts[k], b = pts[k + 1]; return [a, Math.atan2(b[1] - a[1], b[0] - a[0])]; };
    if (g.leaves.length && g.leafMode !== 'basal') {
      const total = plen(pts), [z0, z1] = F.leafZone || [0, .85], cap = depth > 0 && F.kidLeaves != null ? F.kidLeaves : 1e9; let j = 0;
      for (let d = Math.max(z0 * total, g.leafEvery * R.r(.5, 1)); d < total * z1 && j < cap; d += g.leafEvery * R.r(.8, 1.2), j++) {
        const [a, dir] = at(d / total), sides = g.leafMode === 'opp' ? [1, -1] : g.leafMode === 'whorl' ? [1, -1, .35] : [j % 2 ? 1 : -1];
        for (const s of sides) axisOp(j % 2 ? back : front, R.pick(g.leaves), a[0], a[1], dir + s * g.leafAngle, s < 0);
      }
    }
    const kids = [], tips = g._tips || (g._tips = []);   // planned head positions of this tuft (form.headGap keeps heads apart)
    tips.push(pts[30]);
    if (depth < (F.maxForkDepth ?? 2) && R.ch(g.fork)) for (let i = 0, n = R.i(1, 2); i < n; i++) {
      const [a, dir] = at(R.r(.35, .7)), s = R.ch(.5) ? 1 : -1, k = [a[0], a[1], dir + Math.PI / 2 + s * R.r(.35, .8), L * g.forkLen * R.r(.8, 1.1)];
      if (F.headGap) { const ka = clampA(nrm(k[2]), F.maxLean), e = [k[0] + Math.sin(ka) * k[3], k[1] - Math.cos(ka) * k[3]];
        if (tips.some(q => Math.hypot(q[0] - e[0], q[1] - e[1]) < F.headGap)) continue; tips.push(e); }
      kids.push(k); }
    ops.push(...back);
    ops.push({ stem: pts, w: st.w, ink: st.ink, col: st.col, dark: st.dark });
    for (const k of kids) procBranch(ops, g, R, k[0], k[1], k[2], k[3], depth + 1);
    ops.push(...front);
    const a = pts[30], dir = Math.atan2(pts[30][1] - pts[27][1], pts[30][0] - pts[27][0]);
    tipHead(ops, g, R, a[0], a[1], dir);
    if (g.buds.length && R.ch(g.budRate)) { const [b, d2] = at(R.r(.6, .85)), s = R.ch(.5) ? 1 : -1, e = [b[0] + Math.cos(d2 + s * .7) * 140, b[1] + Math.sin(d2 + s * .7) * 140];
      ops.push({ stem: [b, e], w: st.w, ink: st.ink, col: st.col, dark: st.dark }); headOp(ops, g, R, e[0], e[1], d2 + s * .7, true); }
  }
  // LEVEL 2, drawn: one of the artist's own stems/branches, native size, pivoted at its base.
  // Only bare stems (role 'stem') receive heads and leaves; drawn branches already carry their own and are left as drawn.
  function drawnBranch(ops, g, R, x0, y0, ang) {
    const p = R.pick(g.stems), mir = R.ch(.5) ? -1 : 1, F = FORM(g.species);
    const mk = a => M0().translate(x0, y0).rotate(a * DEG).scale(mir, 1).translate(-p.base[0] * p.w, -p.base[1] * p.h);
    let m = mk(ang * .8);
    if (F.maxLean != null) {   // the drawn piece's own base->tip lean counts too: rotate it back inside maxLean (never upside down)
      const b = m.transformPoint({ x: p.base[0] * p.w, y: p.base[1] * p.h }), t = m.transformPoint({ x: p.tip[0] * p.w, y: p.tip[1] * p.h });
      const lean = Math.atan2(t.x - b.x, -(t.y - b.y)), want = clampA(lean, F.maxLean); if (want !== lean) m = mk(ang * .8 + want - lean);
    }
    if (p.role !== 'stem') return opImg(ops, p, m);
    const sp = p.spine, P = i => m.transformPoint({ x: sp[i][0] * p.w, y: sp[i][1] * p.h }), back = [], front = [], [z0, z1] = F.leafZone || [0, 1];
    if (g.leaves.length && g.leafMode !== 'basal') for (let i = 3; i < sp.length - 2; i += R.i(2, 4)) {
      if (i / (sp.length - 1) < z0 || i / (sp.length - 1) > z1) continue;
      const a = P(i), b = P(i + 1), s = i % 2 ? 1 : -1; axisOp(s > 0 ? back : front, R.pick(g.leaves), a.x, a.y, Math.atan2(b.y - a.y, b.x - a.x) + s * g.leafAngle, s < 0); }
    ops.push(...back); opImg(ops, p, m); ops.push(...front);
    const tp = m.transformPoint({ x: p.tip[0] * p.w, y: p.tip[1] * p.h }), tq = P(sp.length - 2);
    const td = Math.atan2(tp.y - tq.y, tp.x - tq.x);
    if (F.tipHead || R.ch(g.flowerRate)) headOp(ops, g, R, tp.x, tp.y, td); else nakedTip(ops, tp.x, tp.y, td);
  }
  // LEVEL 3 unit: a whole drawn plant, used only when the tuft is built at plant level (clumps of plants, never mixed with branches)
  function drawnPlant(ops, g, R, x0, y0, ang) {
    const p = R.pick(g.plants), mir = R.ch(.5) ? -1 : 1;
    opImg(ops, p, M0().translate(x0, y0).rotate(ang * .5 * DEG).scale(mir, 1).translate(-p.base[0] * p.w, -p.base[1] * p.h));
  }

  // ---------- build: groups of units at one level ----------
  function build(seed, opt = {}) {
    const g = genome(seed, opt), R = rng(seed * 7 + 3), units = []; g._tips = [];
    g.overrideKeys = Object.keys(opt.override || {});
    for (let gi = 0; gi < g.groups; gi++) {
      const ga = (gi - (g.groups - 1) / 2) * g.groupSpread, gx = (gi - (g.groups - 1) / 2) * R.r(60, 220) * (g.level === 'plant' ? 2.5 : 1);
      for (let b = 0; b < g.perGroup; b++) {
        const a = ga + (g.perGroup === 1 ? 0 : (b / (g.perGroup - 1) - .5) * 2 * g.spread) + R.r(-.06, .06), ops = [];
        if (g.level === 'plant') drawnPlant(ops, g, R, gx + R.r(-120, 120), 0, a);
        else if (R.ch(g.drawn) && g.stems.length) drawnBranch(ops, g, R, gx, 0, a);
        else procBranch(ops, g, R, gx, 0, a, R.r(g.len[0], g.len[1]) * (1 - Math.abs(a) * .2), 0);
        if (ops.length) units.push({ ops, sway: R.r(.012, .035), ph: R.r(0, 6.28), sf: R.r(.15, .3) });
      }
    }
    units.sort(() => R() - .5);
    if (g.level === 'branch' && g.rosette && g.leaves.length) { const ops = [];  // basal leaves belong to the plant base (level 2 sibling of stems)
      const fan = FORM(g.species).rosetteFan;   // form.rosetteFan: basal leaves splay sideways from the crown, alternating sides
      for (let i = 0; i < g.rosette; i++) { const f = g.rosette === 1 ? 0 : i / (g.rosette - 1) * 2 - 1;
        if (fan) { const sd = i % 2 ? 1 : -1, a = sd * (fan[0] + (fan[1] - fan[0]) * R()); axisOp(ops, R.pick(g.leaves), sd * 20, 0, -Math.PI / 2 + a, sd < 0); }
        else axisOp(ops, R.pick(g.leaves), f * 30, 0, -Math.PI / 2 + f * 1.2, f < 0); }
      units.push({ ops, sway: .006, ph: 0, sf: .2 }); }
    // planted faults for autoQC (each breaks one artist rule; the QC catch rate per check is reported)
    const F = opt.fault, u0 = units.find(u => u.ops.length) || units[0], n0 = units.reduce((a, u) => a + u.ops.length, 0);
    if (F === 'float') { const p = g.flowers[0] || g.plants[0] || g.stems[0] || g.leaves[0]; if (p) { const ops = []; opImg(ops, p, M0().translate(R.r(-300, 300), -LEN[g.species][1] * 1.4)); units.push({ ops, sway: 0, ph: 0, sf: 0 }); } }
    if (F === 'levelSkip' && u0) { const p = own(g.species, 'petal', 'leaf')[0]; if (p) { const ops = u0.ops, st = ops.find(o => o.stem); const q = st ? st.stem[st.stem.length - 1] : [0, -600]; opImg(ops, p, M0().translate(q[0], q[1])); ops[ops.length - 1].skip = true; } }
    if (F === 'crossSpecies' && u0) { const other = C.find(p => p.species !== g.species && p.role === 'leaf'); if (other) opImg(u0.ops, other, M0().translate(0, -400)); }
    if (F === 'resized' && u0) { const p = g.leaves[0] || g.flowers[0] || g.stems[0]; if (p) opImg(u0.ops, p, M0().translate(0, -500).scale(1.6)); }
    if (F === 'sizeKey') g.leafSize = 1.5;
    const applied = F === 'sizeKey' || (F === 'habit' && g._habitBroken) || units.reduce((a, u) => a + u.ops.length, 0) > n0;
    const tuft = { g, units, fault: F && applied ? F : null, family: opt.family || null };
    measure(tuft); return tuft;
  }
  function bounds(ops) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const add = (x, y) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; };
    for (const o of ops) {
      if (o.stem) { for (const p of o.stem) { add(p[0] - o.w, p[1] - o.w); add(p[0] + o.w, p[1] + o.w); } continue; }
      for (const [u, v] of [[0, 0], [o.w, 0], [0, o.h], [o.w, o.h]]) { const q = o.m.transformPoint({ x: u, y: v }); add(q.x, q.y); }
    }
    return [x0, y0, x1, y1];
  }
  function measure(t) {
    let heads = 0, leaves = 0, petals = 0, n = 0; const all = [];
    for (const u of t.units) { u.b = bounds(u.ops); all.push(u.b); for (const o of u.ops) { n++; const r = o.part && o.part.role;
      if (r === 'flower' || r === 'bud' || r === 'disc') heads++; if (r === 'leaf') leaves++; if (r === 'petal') petals++; } }
    t.b = all.length ? [Math.min(...all.map(b => b[0])), Math.min(...all.map(b => b[1])), Math.max(...all.map(b => b[2])), Math.max(...all.map(b => b[3]))] : [0, 0, 1, 1];
    t.counts = { heads, leaves, petals, ops: n, units: t.units.length };
    t.synthHeads = t.units.flatMap(u => u.ops.heads || []);
    t.tips = t.units.flatMap(u => u.ops.tips || []);
  }
  // rasterise each unit once at render scale RS (native px -> canvas px). Same RS for every part: no relative scaling.
  function raster(t, RS) {
    if (t.RS === RS) return; t.RS = RS;
    for (const u of t.units) {
      const [x0, y0, x1, y1] = u.b, cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.ceil((x1 - x0) * RS)); cv.height = Math.max(1, Math.ceil((y1 - y0) * RS));
      const x = cv.getContext('2d'); x.lineCap = 'round'; x.lineJoin = 'round';
      for (const o of u.ops) {
        x.setTransform(RS, 0, 0, RS, -x0 * RS, -y0 * RS);
        if (o.stem) {
          for (const [w, c] of [[o.w + o.ink, o.dark], [o.w - o.ink * .4, o.col]]) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); o.stem.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); }
        } else { x.transform(o.m.a, o.m.b, o.m.c, o.m.d, o.m.e, o.m.f); x.drawImage(o.img, 0, 0, o.w, o.h); }
      }
      u.cv = cv; u.ox = x0; u.oy = y0;
    }
  }
  // draw at (x,y) screen px; s = view zoom (screen px per native px), identical for every tuft in a view
  function draw(ctx, t, x, y, s, time, flip = 1, alpha = 1, RS = .25) {
    raster(t, RS); ctx.globalAlpha = alpha;
    for (const u of t.units) {
      ctx.save(); ctx.translate(x, y); ctx.rotate(u.sway * Math.sin(time * u.sf * 6.283 + u.ph)); ctx.scale(s * flip, s);
      ctx.drawImage(u.cv, u.ox, u.oy, u.cv.width / RS, u.cv.height / RS); ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  const label = g => g.level === 'plant' ? `${g.species} · clump of ${g.groups * g.perGroup} drawn plants`
    : `${g.species} · ${g.groups}×${g.perGroup} branches${g.fork > .3 ? ' · forks' : ''} · ${g.leafMode} leaves${g.petals.length && g.synth > .5 ? ' · petal-grown flowers' : ''}${g.rosette ? ' · rosette' : ''}`;
  // stage export contract (mirrors ImprovPose sprites.json): native bounds + ground anchor; the stage places it at (x, groundY)
  // with k = viewZoom * laneDepth applied to the whole tuft only
  const exportTuft = t => ({ species: t.g.species, seed: t.g.seed, family: t.family || null, nativeBounds: t.b.map(Math.round), groundAnchor: [0, 0],
    units: t.units.map(u => ({ bounds: u.b.map(Math.round), sway: +u.sway.toFixed(4), ph: +u.ph.toFixed(3), sf: +u.sf.toFixed(3), ops: u.ops.length })), counts: t.counts,
    genome: Object.fromEntries(Object.entries(t.g).filter(([k, v]) => typeof v !== 'object' || v === null)) });
  return { load, build, draw, genome, familyGenome, label, raster, measure, exportTuft, SPECIES, own, LEN, SPEC, C, FORM };
})();

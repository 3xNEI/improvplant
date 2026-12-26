// ImprovPlant evolution: ImprovPose's genetic loop (tools/genome.js breed/updatePool, tools/run-round.js review cycle) on plant tufts.
//  * genomes: 60% bred from the family's elite pool (when it has >= 4), the rest drawn 70/30 from the current (learned) ranges
//  * breed: parent b = farthest of 3 tries from a; gene = a + (b-a)*t, t in [-0.25, 1.25], + mutation +-8% of the range; categorical genes from a or b
//  * autoQC per tuft (rules = fails, craft = flags) + read (how clearly it reads as its family, z-scored features) -> rank = score + 10*read
//  * learning per species/family (>= 5 top): top fifth; new range = half-way to the top's 10th-90th percentile; under 90% pass jump to it;
//    width never below the base width (variety: re-centre only); habits are pins/sets and are never learned past
//  * elite pool per species/family: takes scoring >= 95, cap 50, greedy farthest-point spread from the best
//  * state persists in localStorage 'improvplant.evo' (learned, elite, history, ratings); window.EVO exposes it for export
//  * artist verdicts (spec/verdicts.js, window.TUFT_VERDICTS, merged into ratings on load): an 'anti' genome and everything within
//    ANTI_R of it (same distance as breeding, per species/family) is purged from the elite pool, never re-enters it, and bred/drawn
//    children that land that close are redrawn; 'gold' genomes join the pool with a +5 boost
'use strict';
const EVO = (() => {
  const SPEC = TUFT.SPEC, KEY = 'improvplant.evo', FAULTS = ['float', 'levelSkip', 'crossSpecies', 'resized', 'sizeKey', 'habit'];
  const CHECK_OF = { float: 'float', levelSkip: 'levelSkip', crossSpecies: 'crossSpecies', resized: 'resized', sizeKey: 'whitelist', habit: 'habit' };
  const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rngOf = seed => { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; };
  const r3 = x => Math.round(x * 1000) / 1000;
  const ANTI_R = .12;   // squared distance in family-range units (sum over numeric genes) inside which a genome counts as the anti one
  let S = load();
  function load() { let st; try { st = JSON.parse(localStorage.getItem(KEY)) || fresh(); } catch { st = fresh(); }
    st.ratings = Object.assign({}, st.ratings || {}, (window.TUFT_VERDICTS || {}).ratings || {}); return st; }
  function fresh() { return { round: 0, learned: {}, elite: {}, history: [], ratings: {} }; }
  function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
  function reset() { S = fresh(); save(); }
  const base = fam => SPEC.families[fam];
  const ranges = (sp, fam) => Object.assign({}, base(fam), (S.learned[sp + '/' + fam] || {}));
  const numGenes = fam => Object.entries(base(fam)).filter(([k, v]) => typeof v[0] === 'number' && v[1] > v[0]);
  // habit pin for a numeric gene (clamp) - learning and breeding never pass it
  function pinOf(sp, k) { const h = (SPEC.habits || {})[sp] || {}, v = h[k]; if (v == null || k === 'ref') return null; if (Array.isArray(v) && typeof v[0] === 'number') return v; if (typeof v === 'number') return [v, v]; return null; }
  const gdist = (fam, x, y) => numGenes(fam).reduce((s, [g, [lo, hi]]) => Number.isFinite(x[g]) && Number.isFinite(y[g]) ? s + ((x[g] - y[g]) / (hi - lo)) ** 2 : s, 0);
  const verdicts = (sp, fam, ref) => Object.values(S.ratings).filter(r => r.reference === ref && r.sp === sp && r.fam === fam && r.P);
  const nearAnti = (sp, fam, P) => verdicts(sp, fam, 'anti').some(r => (P._seed != null && P._seed === r.P._seed) || gdist(fam, P, r.P) < ANTI_R);
  // pick a genome for take k; children/draws that land on an anti verdict are redrawn (up to 6 tries)
  function pick(sp, fam, run, k) { let P; for (let i = 0; i < 6; i++) { P = breed(sp, fam, run, i ? `${k}r${i}` : k); if (!nearAnti(sp, fam, P)) return P; } return P; }
  function draw(sp, fam, run, k) {
    const F = ranges(sp, fam), R = rngOf(hash(`${run}-${sp}-${fam}-${k}`)), P = {};
    for (const [key, v] of Object.entries(F)) {
      if (typeof v[0] === 'string') { P[key] = v[(R() * v.length) | 0]; continue; }
      const [lo, hi] = v, [a, b] = (SPEC.limits || {})[key] || [-1e9, 1e9], t = R() < .7 ? R() : -.4 + 1.8 * R();
      P[key] = r3(Math.max(a, Math.min(b, lo + (hi - lo) * t)));
    }
    return P;
  }
  function breed(sp, fam, run, k, share = .6) {
    const P0 = draw(sp, fam, run, k), pool = S.elite[sp + '/' + fam] || [];
    if (pool.length < 4) return P0;
    const R = rngOf(hash(`${run}-${sp}-${fam}-${k}-b`)); if (R() >= share) return P0;
    const genes = numGenes(fam), dist = (x, y) => genes.reduce((s, [g, [lo, hi]]) => s + (((x[g] ?? 0) - (y[g] ?? 0)) / (hi - lo)) ** 2, 0);
    const a = pool[(R() * pool.length) | 0]; let b = null, bd = -1;
    for (let i = 0; i < 3; i++) { const c = pool[(R() * pool.length) | 0]; const d = c === a ? -1 : dist(a, c); if (d > bd) { bd = d; b = c; } }
    if (!b) return P0;
    const P = { ...P0 };
    for (const [g, [lo, hi]] of genes) {
      if (!Number.isFinite(a[g]) || !Number.isFinite(b[g])) continue;
      const [L0, L1] = (SPEC.limits || {})[g] || [-1e9, 1e9], pin = pinOf(sp, g), Lmin = pin ? Math.max(L0, pin[0]) : L0, Lmax = pin ? Math.min(L1, pin[1]) : L1;
      const t = -.25 + 1.5 * R(), m = (R() - .5) * .16 * (hi - lo);
      P[g] = r3(Math.max(Lmin, Math.min(Lmax, a[g] + (b[g] - a[g]) * t + m)));
    }
    for (const [g, v] of Object.entries(base(fam))) if (typeof v[0] === 'string') P[g] = R() < .5 ? a[g] ?? P[g] : b[g] ?? P[g];
    P.bred = 1; return P;
  }
  function updatePool(key, fam, cands, cap = 50) {
    const genes = numGenes(fam), dist = (x, y) => genes.reduce((s, [g, [lo, hi]]) => s + (((x.P[g] ?? 0) - (y.P[g] ?? 0)) / (hi - lo)) ** 2, 0);
    const [sp] = key.split('/');
    const all = [...(S.elite[key] || []).map(P => ({ P, s: P._s ?? 100 })), ...cands].filter(x => !nearAnti(sp, fam, x.P));
    let keep;
    if (all.length <= cap) keep = all;
    else { all.sort((x, y) => y.s - x.s); keep = [all[0]]; const rest = all.slice(1), dmin = rest.map(x => dist(x, all[0]));
      while (keep.length < cap && rest.length) { let j = 0; for (let i = 1; i < rest.length; i++) if (dmin[i] * (.5 + rest[i].s / 200) > dmin[j] * (.5 + rest[j].s / 200)) j = i;
        const x = rest.splice(j, 1)[0]; dmin.splice(j, 1); keep.push(x); for (let i = 0; i < rest.length; i++) dmin[i] = Math.min(dmin[i], dist(rest[i], x)); } }
    S.elite[key] = keep.map(x => { const P = { ...x.P }; delete P.bred; P._s = r3(x.s); return P; });
  }
  // ---- autoQC (rules fail, craft flags) ----
  function qc(t) {
    const g = t.g, fails = [], flags = [], wl = new Set(SPEC.whitelist), qs = SPEC.qc, ex = (SPEC.exemplars[g.species] || {}).headDiameter;
    if (g.overrideKeys.some(k => !wl.has(k)) || Object.keys(g).some(k => /size|height|scale/i.test(k))) fails.push('whitelist');
    const hab = (SPEC.habits || {})[g.species] || {};
    for (const [k, v] of Object.entries(hab)) { if (k === 'ref') continue; const x = g[k];
      const bad = Array.isArray(v) ? (typeof v[0] === 'string' ? !v.includes(x) : (x < v[0] - 1e-6 || x > v[1] + 1e-6)) : x !== v; if (bad) { fails.push('habit'); break; } }
    let skip = 0, cross = 0, resized = 0, float = 0, area = 0;
    for (const u of t.units) {
      if (u.b[3] < -60) float++;
      for (const o of u.ops) {
        if (o.stem) { area += o.w * 30 * o.stem.length; continue; }
        if (!o.part) continue; area += o.w * o.h * o.part.fill;
        if (o.skip || ((o.part.role === 'petal' || o.part.role === 'disc') && o.host !== 'flower')) skip++;
        if (o.part.species !== g.species) cross++;
        if (Math.abs(Math.abs(o.m.a * o.m.d - o.m.b * o.m.c) - 1) > .01) resized++;
      }
    }
    // assembly form (spec forms): a stem tip left naked or a head turned past headTilt is an impossible piece (Pedro 04 Dec)
    const F = (SPEC.forms || {})[g.species] || {};
    if ((t.tips || []).some(q => (F.tipHead && !q.head) || (F.headTilt != null && q.head && Math.abs(q.tilt) > F.headTilt + .02))) fails.push('form');
    if (float) fails.push('float'); if (skip) fails.push('levelSkip'); if (cross) fails.push('crossSpecies'); if (resized) fails.push('resized');
    const [x0, y0, x1, y1] = t.b, w = x1 - x0, h = y1 - y0, c = t.counts, cover = area / Math.max(1, w * h);
    if (ex) for (const hd of t.synthHeads) if (!hd.side && (hd.d < ex[0] || hd.d > ex[1])) { flags.push('headDiameter'); break; }
    if (cover > (qs.coverMax || 1.1)) flags.push('clutter');
    if (w / h < qs.aspectRange[0] || w / h > qs.aspectRange[1]) flags.push('aspect');
    if (h < 350 || (c.heads === 0 && c.leaves < 3 && g.level === 'branch')) flags.push('sparse');
    if (g.level === 'branch' && (g.flowers.length || g.petals.length) && c.heads === 0) flags.push('noHeads');
    const score = Math.max(0, 100 - 40 * fails.length - 10 * flags.length);
    return { score, verdict: fails.length ? 'fail' : flags.length ? 'flag' : 'pass', fails, flags, cover: r3(cover),
      feat: [g.groups * g.perGroup, c.heads, c.leaves, Math.log(w / h), g.fork, c.units, cover] };
  }
  // ---- one round over every species x family ----
  function round(n = 24, onlySp) {
    const run = 'evo' + (S.round + 1), out = { run, takes: [], planted: {}, caught: {} }, sps = onlySp ? [onlySp] : TUFT.SPECIES;
    for (const sp of sps) for (const fam of Object.keys(SPEC.families)) for (let k = 0; k < n; k++) {
      const P = pick(sp, fam, run, k), seed = hash(`${run}-${sp}-${fam}-${k}-s`);
      const fault = (seed % 1000) / 1000 < SPEC.qc.plantedFaultRate ? FAULTS[seed % FAULTS.length] : null;
      const genes = Object.fromEntries(Object.entries(P).filter(([g]) => g !== 'bred'));
      const t = TUFT.build(seed, { species: sp, family: fam, override: Object.assign(genes, fault === 'sizeKey' ? { leafSize: 1.5 } : {}), fault });
      const q = qc(t); q.sp = sp; q.fam = fam; q.k = k; q.P = P; q.t = t; q.planted = t.fault;
      if (t.fault) { const ch = CHECK_OF[t.fault]; out.planted[ch] = (out.planted[ch] || 0) + 1; if (q.fails.includes(ch)) out.caught[ch] = (out.caught[ch] || 0) + 1; }
      out.takes.push(q);
    }
    // read: own-family vs other-family centroid distance in z-scored features (per species), as ImprovPose autoqc v4
    const clean = out.takes.filter(q => !q.planted);
    for (const sp of sps) {
      const L = clean.filter(q => q.sp === sp); if (!L.length) continue;
      const F = L[0].feat.length, mu = [], sd = [];
      for (let i = 0; i < F; i++) { const v = L.map(q => q.feat[i]); mu[i] = v.reduce((a, b) => a + b, 0) / v.length; sd[i] = Math.sqrt(v.reduce((a, b) => a + (b - mu[i]) ** 2, 0) / v.length) || 1; }
      const z = q => q.feat.map((v, i) => (v - mu[i]) / sd[i]), cen = {};
      for (const fam of Object.keys(SPEC.families)) { const Z = L.filter(q => q.fam === fam).map(z); cen[fam] = Z[0].map((_, i) => Z.reduce((a, r) => a + r[i], 0) / Z.length); }
      for (const q of L) { const zq = z(q), d = c => Math.hypot(...zq.map((v, i) => v - c[i])), own = d(cen[q.fam]);
        const oth = Math.min(...Object.keys(cen).filter(f => f !== q.fam).map(f => d(cen[f]))); q.read = r3(oth / (own + oth || 1)); q.rank = r3(q.score + 10 * q.read); }
    }
    // learn + elite, per species/family
    const stats = {};
    for (const sp of sps) for (const fam of Object.keys(SPEC.families)) {
      const key = sp + '/' + fam, L = clean.filter(q => q.sp === sp && q.fam === fam), pass = L.filter(q => q.verdict === 'pass').length;
      const top = L.filter(q => q.verdict !== 'fail').sort((a, b) => b.rank - a.rank).slice(0, Math.max(5, Math.ceil(L.length / 5)));
      stats[key] = { n: L.length, pass, passRate: r3(pass / Math.max(1, L.length)), meanRank: r3(L.reduce((a, q) => a + (q.rank || 0), 0) / Math.max(1, L.length)), bred: L.filter(q => q.P.bred).length };
      if (top.length >= 5) {
        const cur = ranges(sp, fam), out2 = {}, urgent = pass / Math.max(1, L.length) < .9;
        for (const [g, b0] of numGenes(fam)) {
          const xs = top.map(q => q.P[g]).filter(Number.isFinite).sort((a, b) => a - b); if (xs.length < 5) continue;
          const lo = xs[Math.floor(xs.length * .1)], hi = xs[Math.ceil(xs.length * .9) - 1], v = cur[g];
          let Lo = urgent ? lo : (v[0] + lo) / 2, Hi = Math.max(urgent ? hi : (v[1] + hi) / 2, Lo);
          const minW = Math.abs(b0[1] - b0[0]); if (Hi - Lo < minW) { const c2 = (Lo + Hi) / 2; Lo = c2 - minW / 2; Hi = c2 + minW / 2; } // variety: re-centre only
          const pin = pinOf(sp, g); if (pin) { Lo = Math.max(Lo, pin[0]); Hi = Math.min(Hi, pin[1]); if (Hi < Lo) [Lo, Hi] = pin; }
          out2[g] = [r3(Lo), r3(Hi)];
        }
        S.learned[key] = out2;
      }
      // artist ratings: gold joins the pool with a boost, anti never does (and children too close to an anti are dropped next round: TODO)
      const cands = top.filter(q => q.score >= 95).map(q => ({ P: Object.assign({}, q.P, { _seed: hash(`${run}-${sp}-${fam}-${q.k}-s`) }), s: q.rank }))
        .concat(verdicts(sp, fam, 'gold').map(r => ({ P: Object.assign({}, r.P), s: (r.P._s ?? 100) + 5 })));
      updatePool(key, fam, cands);
      out.top = out.top || {}; out.top[key] = top.slice(0, 3).concat(L.filter(q => q.verdict === 'pass' && !top.slice(0, 3).includes(q)).sort((a, b) => a.read - b.read).slice(0, 2));
    }
    S.round++; out.stats = stats;
    const tot = clean.length, passN = clean.filter(q => q.verdict === 'pass').length;
    S.history.push({ run, total: out.takes.length, pass: r3(passN / tot), meanRank: r3(clean.reduce((a, q) => a + (q.rank || 0), 0) / tot),
      bredShare: r3(clean.filter(q => q.P.bred).length / tot), elite: Object.values(S.elite).reduce((a, p) => a + p.length, 0),
      catchRate: Object.fromEntries(Object.keys(out.planted).map(k => [k, `${out.caught[k] || 0}/${out.planted[k]}`])) });
    save(); return out;
  }
  // r: {score 1-5, verdict ship|fix|redo, reference gold|anti, defects[], reason, sp, fam, P (the genome, with _seed)}
  function rate(id, r) { S.ratings[id] = Object.assign({ t: Date.now() }, r); save(); }
  // re-check the elite pools against the verdicts and today's assembler: drop anti (and near-anti) genomes and any entry whose own
  // tuft now fails autoQC, then run n rounds so the pools refill with takes bred away from the anti ones
  function refresh(sps = TUFT.SPECIES, n = 3, takes = 24) {
    const out = { purgedAnti: {}, purgedQC: {} };
    for (const key of Object.keys(S.elite)) { const [sp, fam] = key.split('/'); if (!sps.includes(sp)) continue;
      const before = S.elite[key] || [];
      const keep1 = before.filter(P => !nearAnti(sp, fam, P));
      const keep2 = keep1.filter(P => { const ov = Object.fromEntries(Object.entries(P).filter(([k]) => k[0] !== '_'));
        return qc(TUFT.build(P._seed ?? 1, { species: sp, family: fam, override: ov })).verdict !== 'fail'; });
      out.purgedAnti[key] = before.length - keep1.length; out.purgedQC[key] = keep1.length - keep2.length; S.elite[key] = keep2; }
    for (const sp of sps) for (let i = 0; i < n; i++) round(takes, sp);
    save(); return out;
  }
  // import a snapshot (scene/elite.json shape {elite, round}) into the state, e.g. on a fresh browser
  function adopt(snap) { if (snap && snap.elite) { S.elite = JSON.parse(JSON.stringify(snap.elite)); S.round = Math.max(S.round, snap.round || 0); save(); } }
  return { round, reset, rate, refresh, adopt, nearAnti, get state() { return S; }, qc };
})();

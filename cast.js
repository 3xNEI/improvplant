'use strict';
// Cast loader: reads scene/cast.json, then each character's sprites.json from its `source`
// (a folder or base URL holding characters/<id>/cache/). Switching to newer caches = change `source` (or re-run sync_cast.sh).
// World units: a character is charHeight metres tall at its own stand px (metres per sprite px = charHeight / stand), so every
// character keeps its set height. Walk speed is native px per animation frame -> metres/s = speed * fps * mPerPx (no foot sliding).
// The strip's facing is right; walkers going left (dir -1) are mirrored.
window.CAST = (() => {
  const img = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  async function load(url = 'scene/cast.json') {
    const list = await (await fetch(url, { cache: 'no-cache' })).json(), out = [];   // a stale cast.json hid new sets (13 Dec)
    for (const c of list) {
      try {
        const base = c.source.replace(/\/?$/, '/') + `characters/${c.id}/cache/`, sp = await (await fetch(base + 'sprites.json')).json();
        const [state, mood = 'neutral'] = c.gait.split('-'), w = sp.walks.find(w => w.state === state && w.mood === mood) || sp.walks[0];
        const a = { ...c, sp, w, img: await img(base + w.file), x: 0, f: 0 };
        if (c.sourceHi) try {                                            // same clip at a higher stand, used when upscaled
          const hb = c.sourceHi.replace(/\/?$/, '/') + `characters/${c.id}/cache/`, hs = await (await fetch(hb + 'sprites.json')).json();
          const hw = hs.walks.find(x => x.clip === w.clip && x.frames === w.frames);
          if (hw) a.hi = { sp: hs, w: hw, img: await img(hb + hw.file) };
        } catch (e) { console.warn('cast: no hi set', c.id); }
        if (c.tree) try {
          a.anim = await (await fetch(c.tree.replace(/\/?$/, '/') + `characters/${c.id}/anim.json`, { cache: 'no-cache' })).json();
          if (c.treeHi) try { a.animHi = await (await fetch(c.treeHi.replace(/\/?$/, '/') + `characters/${c.id}/anim.json`, { cache: 'no-cache' })).json(); } catch (e) { a.animHi = null; }
          initSchedule(a, c.tree, c.treeHi);
          try {                                                          // CMU mocap dances baked on the PC (tools/sync_dances.py)
            const dd = (c.dances || 'cast-dances').replace(/\/?$/, '/') + `characters/${c.id}/`, D = await (await fetch(dd + 'dances.json', { cache: 'no-cache' })).json();
            for (const t of D.takes) if (!/moonwalk/i.test(t.name || '')) a.pools.inplace['mocap.' + t.src] = [{ key: 'mocap.' + t.src, kind: 'inplace', mocap: true, ...clipSet(dd, { ...t, facing: 'right' }, D.stand), hi: null }];
          } catch (e) { /* no dances for this character yet */ }
          if (c.treeExtra) try {                                          // Pedro, 13 Dec "more animations": extra in-place states (tools/sync_tree.py --extra)
            const xd = c.treeExtra.replace(/\/?$/, '/') + `characters/${c.id}/`, X = await (await fetch(xd + 'anim.json', { cache: 'no-cache' })).json();
            for (const cl of X.clips) if (cl.kind === 'inplace' && (cl.view === 'F34' || cl.view === 'F')) { const key = 'x.' + cl.state + (cl.mood === 'neutral' ? '' : '.' + cl.mood);
              (a.pools.inplace[key] ||= []).push({ key, kind: 'inplace', ...clipSet(xd, cl, X.stand), hi: null, sharp: X.stand >= 300 }); }
          } catch (e) { /* no extra set for this character */ }
        }
        catch (e) { console.warn('cast: no anim tree', c.id); }
        out.push(a);
      } catch (e) { console.warn('cast: skip', c.id, e); }
    }
    return out;
  }
  const mPerPx = (a, charHeight) => charHeight / (a.sp.stand || a.sp.height);
  // ---------- animation schedule (scene/cast.json `tree`: tools/sync_tree.py output) ----------
  // Each walker travels with a gait that changes now and then (its base walk, walk moods, march, sneak, jog) and sometimes stops to
  // play an in-place action (dance, wave, cheer, spin, bow, clap...) for a couple of loops. Per-character pools, random with no
  // immediate repeat, staggered start times. Clip strips are loaded only when picked; each walker keeps at most 3 decoded.
  const rnd = (a, b) => a + Math.random() * (b - a), pick = arr => arr[Math.floor(Math.random() * arr.length)];
  // a clip set: strips split in parts of fpp frames (each under the tablet's 8192 px texture limit), decoded lazily
  const clipSet = (dir, c, stand) => ({ srcs: (c.parts ? c.parts.map(p => p[0]) : c.files || [c.file]).map(f => dir + f),
    starts: c.parts ? c.parts.map(p => p[1]) : (c.files || [c.file]).map((f, k) => k * (c.fpp || c.frames)),
    sp: { cellW: c.cellW, height: c.cellH, groundY: c.groundY, stand }, w: { frames: c.frames, fps: c.fps || 12, speed: c.kind === 'travel' ? c.speed : 0, facing: c.facing } });
  function initSchedule(a, treeBase, hiBase) {
    const dir = treeBase.replace(/\/?$/, '/') + `characters/${a.id}/`, pools = { travel: {}, inplace: {} }, hi = {};
    if (a.animHi) { const hd = hiBase.replace(/\/?$/, '/') + `characters/${a.id}/`; for (const c of a.animHi.clips) hi[c.clip] = clipSet(hd, c, a.animHi.stand); }
    a.depthClips = {};
    for (const c of a.anim.clips) {
      if (c.kind === 'depth') { (a.depthClips[c.view] ||= []).push({ key: 'depth', kind: 'depth', view: c.view, ...clipSet(dir, c, a.anim.stand), hi: hi[c.clip] || null }); continue; }
      if (c.kind === 'travel' ? c.view !== 'S1' : c.view !== 'F34' && c.view !== 'F') continue;
      const key = c.state + (c.mood === 'neutral' ? '' : '.' + c.mood);
      (pools[c.kind][key] ||= []).push({ key, kind: c.kind, ...clipSet(dir, c, a.anim.stand), hi: hi[c.clip] || null });
    }
    // Pedro, 13 Dec: no walking in place. A travel clip far slower than the character's usual pace (1-2 px/frame against 6-15) steps on the spot: leave it out
    const sp = Object.values(pools.travel).flat().map(v => v.w.speed).sort((x, y) => x - y), med = sp.length ? sp[sp.length >> 1] : 0;
    for (const k of Object.keys(pools.travel)) { pools.travel[k] = pools.travel[k].filter(v => v.w.speed >= .45 * med); if (!pools.travel[k].length) delete pools.travel[k]; }
    pools.travel.base = [null];                                      // the walker's own walk (stand 200 + hi set), e.g. Phoebe's current one
    a.pools = pools; a.cur = null; a.curKey = 'base'; a.next = null; a.mode = 'travel'; a.clock = 0; a.until = rnd(3, 14); a.cache = new Map();
  }
  function imgs(a, set) {                                            // Image per part, cached per walker (at most 8 decoded parts)
    return set.imgs ||= set.srcs.map(src => {
      let im = a.cache.get(src);
      if (!im) { im = new Image(); im.src = src; a.cache.set(src, im); if (a.cache.size > 8) a.cache.delete(a.cache.keys().next().value); }
      return im;
    });
  }
  const ready = set => set.imgs && set.imgs.every(im => im.complete && im.naturalWidth);
  function want(a, kind) {
    // full pool; while the walker is near the camera (drawn upscaled), prefer clips that have a 380 twin so it stays sharp
    const hasHi = vs => vs.some(v => !v || v.hi || v.sharp), near = a.near && !!a.animHi;   // Pedro, 13 Dec: no low-res clips up close (mocap dances have no 380 set yet)
    let keys = Object.keys(a.pools[kind]).filter(k => k !== a.curKey && (!near || hasHi(a.pools[kind][k])));
    if (kind === 'inplace' && PREFER) { const pk = keys.filter(k => PREFER.includes(k.split('.')[0])); if (pk.length) keys = pk; }   // party acts: dances only
    if (!keys.length) return null;
    if (kind === 'inplace' && !PREFER) { const dk = keys.filter(k => /^(dance|mocap\.)/.test(k)); if (dk.length && Math.random() < .5) keys = dk; else if (dk.length < keys.length) keys = keys.filter(k => !dk.includes(k)); }   // Pedro, 13 Dec: the dance moves come up about half the time
    const key = kind === 'travel' && keys.includes('base') && Math.random() < .3 ? 'base' : pick(keys), vs = a.pools[kind][key], v = pick(near ? vs.filter(v => !v || v.hi || v.sharp) : vs);   // own walk stays common (Pedro likes Phoebe's)
    if (!v) return { key, set: null };                               // base walk
    const set = { ...v, hi: v.hi && { ...v.hi } }; imgs(a, set);
    return { key, set };
  }
  let inPlace = .55, depthP = .3, CORS = null, PREFER = null, CHAIN = 0;   // CHAIN: chance an in-place clip is followed by another (dance runs)
  // walking into / out of the field: pick a corridor 1-2 lanes nearer or farther and a heading (straight F/B or diagonal F45/B45);
  // the walker crosses the rows in between (drawn at its own depth) and carries on in the new corridor
  function wantDepth(a) {
    if (!a.depthClips || !Object.keys(a.depthClips).length) return null;
    const n = CORS.length, t = Math.max(0, Math.min(n - 1, a.corridor + (Math.random() < .5 ? -1 : 1) * (1 + (Math.random() < .35 ? 1 : 0))));
    if (t === a.corridor) return null;
    const dz = CORS[t].z - CORS[a.corridor].z, base = dz < 0 ? 'F' : 'B', diag = Math.random() < .55, vs = a.depthClips[diag ? base + '45' : base] || a.depthClips[base];
    if (!vs) return null; const hv = a.near && a.animHi ? vs.filter(v => v.hi) : vs; if (!hv.length) return null; const v = pick(hv), set = { ...v, hi: v.hi && { ...v.hi } }; imgs(a, set);
    return { key: 'depth', set, roam: { t, zt: CORS[t].z, sz: Math.sign(dz), sx: diag ? (Math.random() < .5 ? -1 : 1) : 0 } };
  }
  function schedule(a, dt) {
    a.clock += dt;
    if (a.next) {                                                    // wait until the picked strip has decoded, then switch
      const s = a.next.set; if (s && !ready(s)) return;
      a.cur = s; a.curKey = a.next.key; a.mode = s ? s.kind : 'travel'; a.f = 0; a.clock = 0;
      if (a.next.roam) { a.roam = a.next.roam; a.z = CORS[a.corridor].z; a.next = null; a.until = 1e9; return; }
      a.next = null;
      a.until = a.mode === 'inplace' ? (s.mocap ? 1 : Math.max(1, Math.round(rnd(1, 2.4)))) * s.w.frames / s.w.fps : rnd(3, 6);   // switch every few seconds (Pedro 2026-12-04: 7-18 s was monotonous)
      return;
    }
    if (a.near && a.animHi && a.cur && !a.cur.hi && !a.cur.sharp && a.mode !== 'depth') a.until = Math.min(a.until, a.clock);   // came close on a low-res clip: switch now
    if (a.clock < a.until) return;
    if (a.mode !== 'depth' && CORS && Math.random() < depthP && (a.next = wantDepth(a))) return;
    const again = a.mode === 'inplace' && Math.random() < CHAIN;
    a.next = (a.mode === 'inplace' && !again) || (a.mode !== 'inplace' && Math.random() > inPlace) ? want(a, 'travel') : want(a, 'inplace');   // inPlace: share of in-place actions (show acts raise it)
    if (!a.next) a.clock = 0;
  }
  // advance along x (metres) inside [x0, x1], wrapping
  function step(a, dt, charHeight, x0, x1) {
    if (a.pools) schedule(a, dt);
    const s = a.cur || a, fps = s.w.fps || 12; a.f += dt * fps;
    if (a.mode === 'depth' && a.roam) {                              // crossing rows: move in depth (and sideways on a diagonal)
      const v = (s.w.speed || 0) * (a.speedMul || 1) * fps * mPerPx(s, charHeight) * dt * .8, R = a.roam;
      a.z += R.sz * v * (R.sx ? .7 : 1); a.x += R.sx * v * .7; if (a.x > x1) a.x = x0; if (a.x < x0) a.x = x1;
      if ((a.z - R.zt) * R.sz >= 0) { a.corridor = R.t; a.roam = null; a.mode = 'travel'; a.cur = null; a.curKey = 'base'; a.clock = 0; a.until = 0; if (R.sx) a.dir = R.sx; }
      return;
    }
    a.x += a.dir * (s.w.speed || 0) * (a.speedMul || 1) * fps * mPerPx(s, charHeight) * dt;
    if (a.x > x1) a.x = x0; if (a.x < x0) a.x = x1;
  }
  // (sx, sy) = screen point of the feet; pxPerM = screen px per metre at that depth. Picks the hi-res set when the base set
  // would be upscaled (> hiAbove screen px per sprite px); both sets are the same clip, so only sharpness changes.
  function draw(ctx, a, sx, sy, pxPerM, charHeight, hiAbove = 1, reflect = false) {
    let set = a.cur || a, s = pxPerM * charHeight / (set.sp.stand || set.sp.height);
    a.near = pxPerM * charHeight / 200 > hiAbove * .85;               // near band: a stand-200 strip would be (almost) upscaled here
    if (!a.cur && a.hi && s > hiAbove) { set = a.hi; s = pxPerM * charHeight / (a.hi.sp.stand || a.hi.sp.height); }
    else if (a.cur && a.cur.hi && s > hiAbove) {                     // tree clip up close: its hi-res twin (same clip id), loaded on first need
      const h = a.cur.hi; imgs(a, h); if (ready(h)) { set = h; s = pxPerM * charHeight / h.sp.stand; }
    }
    const fr = Math.floor(a.f) % set.w.frames, cw = set.sp.cellW, ch = set.sp.height, mirror = (a.mode === 'depth' && a.roam ? (a.roam.sx ? (set.w.facing === 'left') !== (a.roam.sx < 0) : false) : (set.w.facing === 'left') !== (a.dir < 0)) !== !!a.viewFlip;   // viewFlip: camera turned round, so screen motion reverses
    if (!reflect) { const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, cw * .32 * s); g.addColorStop(0, '#0000004d'); g.addColorStop(1, '#00000000');
    ctx.save(); ctx.fillStyle = g; ctx.translate(sx, sy); ctx.scale(1, .22); ctx.beginPath(); ctx.arc(0, 0, cw * .32 * s, 0, 7); ctx.fill(); ctx.restore(); }
    ctx.save(); ctx.translate(sx, sy); if (mirror || reflect) ctx.scale(mirror ? -1 : 1, reflect ? -1 : 1);   // reflect: mirrored in water about the feet
    let pi = 0; if (set.starts) while (pi + 1 < set.starts.length && fr >= set.starts[pi + 1]) pi++;
    const im = set.imgs ? set.imgs[pi] : set.img, fx = set.starts ? fr - set.starts[pi] : fr;
    ctx.drawImage(im, fx * cw, 0, cw, ch, -cw / 2 * s, -set.sp.groundY * s, cw * s, ch * s); ctx.restore();
  }
  return { load, step, draw, mPerPx, setInPlace: p => { inPlace = p; }, setDepth: p => { depthP = p; }, setCorridors: c => { CORS = c; }, setParty: (states, chain) => { PREFER = states && states.length ? states : null; CHAIN = chain || 0; } };
})();

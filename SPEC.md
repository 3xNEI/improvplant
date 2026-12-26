# ImprovPlant: assembler design guide and spec

*v2, 3 Dec 2026. For any module or session that needs to read, extend or reuse the plant assembler. The artist's rules in section 1 override everything else here.*

## 1. Artist's rules (ground truth)

1. **One species per plant.** Each source PSD is one species, drawn like a simplified scientific illustration with its parts separated. Never mix parts across species.
2. **Atoms are ground truth for scale.** Every part is drawn at its native PSD pixel size. Never resize petals, leaves, flowers or stems, and never scale one plant against another: it breaks the line weight. Only one zoom for the whole view, the same for everything, is allowed.
3. **Strict hierarchy.** petal/disc → flower → stem/branch → group → tuft (plant) → field. A part attaches only to the level directly above it: petals only inside flowers, flowers on stem tips, leaves on stems, branches in groups. Skipping a level (for example a petal on a branch) creates visual mutations and is a bug.
4. **Variation is recombination.** It comes from choice, count, grouping, sub-groups, forks (branches of branches), rotation and mirroring. It never comes from size.
5. **The artist adds variation atomically.** New drawings arrive as new atoms (petals, leaves, flowers, stems), not as new assembled plants. The pipeline assembles bottom-up, so every new atom multiplies the variety automatically. Assembled layers in the PSD are exemplars of the artist's taste, not the main source.

## 2. Pipeline and files

| Step | File | Output |
|---|---|---|
| PSD → layers | `tools/extract_layers.py` (pure Python, no PIL) | `layers/<plant>/layer-NNN.png` (trimmed), `pieces/<plant>/` (connected pieces of the layers tagged `*` in `parts.py`), `manifest.json` (x, y, w, h, opacity, blend, kind) |
| Tags | `tools/parts.py` | layer index → kind; `*` = cut into pieces |
| Catalogue | `tools/catalog.py` | `catalog/<role>/<name>.png` and `catalog.json` |
| App export | `tools/export_parts.py` | `parts/*.png` (downsampled copies; drawn at native w and h) and `catalog.js` |
| Assembler | `tuft.js` | global `TUFT` |
| Views | `field.html`, `evolve.html`, `pollinate.html` (lab, species, field), `catalog.html` (catalogue sheet) | — |

All paths are relative to `modules/plant/`. Art and generated data (`art/` with the PSDs, layers, pieces and catalogue; `parts/`, `catalog.js`) stay out of git. Dev server on the hub: `python3 -m http.server 8812` from `modules/plant/`. Never use port 8766. The tablet opens `http://<hub LAN address>:8812/field.html` in Chrome; a tap goes fullscreen.

## 3. Catalogue contract (`catalog.json` → `window.CATALOG`)

Each part:

| Field | Meaning |
|---|---|
| `name` | `species_role_descriptor_NN`, e.g. `dandelion_petal_long_01`, `buttercup_leaf_oval_03`. Descriptors come from geometry; the artist can rename. |
| `species` | `dandelion`, `buttercup`, `bellflower` or `garlic` (from `plants-01…04`) |
| `role` / `level` | `petal`, `disc`, `leaf`, `stem` = 0 (atoms); `flower`, `bud` = 1; `branch` = 2; `plant` = 3; `mass` = 4 (field filler) |
| `w`, `h` | native PSD px. Always draw at this size. |
| `base`, `tip` | bottom and top attach points (fractions of w and h) |
| `attach`, `pointTo` | for leaves and petals: the petiole end and the direction it points (axis) |
| `centre` | for flowers, buds and discs |
| `spine` | 13 points from base to tip (stems and branches): where children attach |
| `fill`, `elong`, `lean`, `curve`, `alpha` | measured shape stats. Parts with `alpha` < 200 are soft wash or shading baked into a layer, and the assembler skips them. |
| `copies` | duplicate layers the artist kept while building (for example the buttercup flower layer 4 = layer 28). Ignored. |
| `origin` | source layer, for traceability |

Background, wash, shade, ground and label layers live only in `manifest.json`, for reconstruction. They are not parts.

## 4. Assembler (`tuft.js`)

- **`TUFT.build(seed, {species, override, fault})` returns a tuft.** It is reproducible from the seed.
- **Genome** (`TUFT.genome`), all values in native px or radians:
  - layout: `groups`, `perGroup`, `groupSpread`, `spread`, `fork`, `forkLen`, `drawn` (share of the artist's own stems and branches versus procedural connector stems), `len` (range of connector stem length), `curve`, `droop`;
  - leaves: `leafMode` (alt, opp, whorl or basal), `leafEvery`, `leafAngle`;
  - heads and base: `flowerRate`, `budRate`, `rosette`, `petalRings`, `synth` (share of flowers grown from petals);
  - `level`: `branch`, or `plant` (a clump of whole drawn plants, used when the species has no atoms, e.g. garlic);
  - per tuft, a small subset of the species' leaves and flowers (1–3), so each tuft stays coherent.
- **Assembly**, bottom-up:
  - `petalFlower`: petals in rings around a disc (face view) or a fan (side view). Petals are used only here.
  - `headOp`: drawn flower, petal-grown flower or bud, placed on a stem tip.
  - `procBranch`: connector stem in the species' native line width (`STEM` table), with leaves every `leafEvery` px, forks up to depth 2, and a head.
  - `drawnBranch`: one of the artist's stems or branches, pivoted at its base, rotated and mirrored. Only bare `stem` parts get leaves and heads added; drawn branches stay exactly as drawn.
  - `drawnPlant`: level 3 units for plant-level tufts. They are never mixed with branch units.
- **Output:** `{g, units:[{ops, sway, ph, sf}], b (native bounds), counts {heads, leaves, petals, ops, units}}`. Each unit is one top-level branch, so it sways on its own. `ops` is a display list: `{img, w, h, m: DOMMatrix}` or `{stem: pts, w, ink, col, dark}`.
- **Rendering:** `TUFT.draw(ctx, tuft, x, y, s, time, flip, alpha, RS)`.
  - `s` is the view zoom (screen px per native px), identical for every tuft in a view.
  - `RS` is the raster resolution of the cached unit canvases. It is a quality setting, not an artistic scale.
- **Planted fault:** `{fault:'float'}` adds a part attached to nothing, to test autoQC (same idea as ImprovPose `qc-faults.js`).

## 5. Pollination (variation engine), following ImprovPose

ImprovPose sources: `oss/improvpose/` (repo root) (`MISSION.md`, `tools/genome.js`, `tools/autoqc.js`, `tools/trees.js`).

- **Families:** `spec/tufts.json` v2 (also `spec/tufts.js`) has wildflower, meadow, bouquet, rosette, bush and weeping, as ranges over counts, angles, rates and fork depth only. It contains no size parameter.
  - `TUFT.familyGenome(run, species, family, k)` follows the ImprovPose `genome()` rule: 70% inside the range, 30% up to 40% beyond it, clamped to `limits`. Lists are picked by seed.
  - `whitelist` lists every key a genome override may carry.
- **Exemplar ranges:** `exemplars.<species>.headDiameter` is the diameter range of the artist's drawn flowers. Petal-grown flowers pull their petal ring inwards (more overlap) to land inside that range; they are never scaled.
- **Studies:** parts listed in `studies` (the 715 px bellflower bell) stay out of tufts until the artist answers.
- **Runner:** `pollinate.html?run=<id>&n=<per family>`.
  - It grows N tufts per species × family and autoQCs each one.
  - Queue per species × family: the 3 best plus the 2 most different, measured in z-scored features (number of branches, heads, leaves, aspect, fork, units), as in ImprovPose autoqc v4. Survivors come only from passing tufts when there are at least 5.
  - It shows one page per species (columns = families) and a summary page.
  - Results are in `window.ROUND`. The same run id, spec and catalogue always give the same tufts.
- **autoQC fails** (one per artist rule):
  - `whitelist`: a genome key outside the whitelist, or any size, height or scale key;
  - `crossSpecies`: a part from another species;
  - `resized`: an image op whose matrix determinant is not ±1;
  - `levelSkip`: a petal or disc outside a flower, or a part attached to the wrong level;
  - `float`: a unit that never reaches the ground anchor.
- **autoQC flags:**
  - `headDiameter`: a petal-grown head outside the exemplar range;
  - `clutter`: coverage (summed part area over the bounding box) above 1.1, or too many ops per native megapixel;
  - `aspect`;
  - `noHeads`;
  - `sparse`.
- **Planted faults:** `float`, `levelSkip`, `crossSpecies`, `resized` and `sizeKey` are planted at a 12% rate, counted only when actually applied. Round r1 caught every one of them (65/65). Results: `rounds/r1.summary.json`.
- **Export contract** (`TUFT.exportTuft`, mirroring ImprovPose `sprites.json`): `{species, seed, family, nativeBounds, groundAnchor:[0,0], units[{bounds, sway, ph, sf, ops}], counts, genome}`. A stage places the tuft at (x, groundY) with `k = viewZoom × laneDepth`, applied to the whole tuft only. Lanes follow ImprovPose `atmosphere.html` (v ≈ 0.62–0.92, k = k0·(0.6 + 0.4·(v − 0.62)/0.3)), drawn back to front, with a soft contact shadow at the anchor and low-texture ground.
- **Next:** per-species trees (`trees/`, shaped like ImprovPose `trees/spec/game-character.json`), with the artist's ratings stored next to each survivor; ratings outrank every score.

## 5b. Growth habits per species (`spec/tufts.json` → `habits`, v3)

Each habit comes from the artist's drawings, checked against reference photos (3 Dec 2026). The habit is applied after the family draw and wins over it: fixed values, `[lo, hi]` clamps, and lists that restrict choices.

| Species | Reference | Habit rules |
|---|---|---|
| dandelion | *Taraxacum officinale*. Photos show a basal rosette of lobed leaves, and hollow, leafless, unbranched stalks with one head each. | basal leaves only (rosette 4–8), no forks, 2–6 stalks, no side buds |
| buttercup | the yellow-flower drawing (buttercup-like, species not confirmed) | branching leafy stems, alternate leaves, solitary flowers on long stalks |
| bellflower | the purple-flower drawing (harebell-like clump, species not confirmed) | many slender upright stems from one base, flowers at the tips, few leaves |
| garlic | *Allium triquetrum*, three-cornered leek. The artist labelled it WILD GARLIC, and Commons photos match the nodding white bells and linear leaves. | clumps of whole drawn plants |

The artist's own names for the purple and yellow plants are still unknown. The PSDs only carry the WILD GARLIC label.
Studies kept out until the artist answers: `bellflower_flower_side_01` and `bellflower_branch_mid_curved_01`. Both are drawn larger than the bells in the assembled bellflower plants.

## 5c. Evolution (`evolve.js`, `evolve.html`): the ImprovPose genetic loop on tufts

Ported from `tools/genome.js` (repo root) (`breed`, `updatePool`) and the review cycle in `tools/run-round.js` (lines 280–320), so the numbers match ImprovPose:

- **Genomes:** 60% are bred from the species × family elite pool (once it holds 4 or more). The rest are drawn 70/30 from the current learned ranges, so exploration never stops.
- **Breeding:** parent b is the farthest of 3 tries from parent a. Each gene is a + (b − a)·t, with t in [−0.25, 1.25], plus a mutation of ±8% of the family range. Values are clamped to limits and habit pins. Categorical genes come from a or b. Children carry `bred: 1`.
- **Rank:** score + 10 × read, where read = d(nearest other family) / (d(own) + d(other)). Distances are measured in z-scored features per species: branches, heads, leaves, log aspect, fork, units, coverage.
- **Learning** (per species × family, when there are at least 5 top takes):
  - top = the best fifth of the round;
  - the new range moves halfway to the top's 10th–90th percentile, or jumps straight to it when the pass rate is under 90%;
  - the width never goes below the base width (variety families only re-centre, as in ImprovPose since 2 Dec);
  - a range never passes a habit pin.
- **Elite pool:** takes scoring 95 or more, at most 50 per species × family, kept spread out by greedy farthest point from the best.
- **Habits:** they are pins and sets for the learner and the breeder, and also autoQC fails (`habit`). A planted `habit` fault checks that the check works.
- **State:** stored in `localStorage['improvplant.evo']` (learned ranges, elite pools, history, ratings). `window.EVO.state` exposes it for export. `?reset=1` starts fresh; `?warm=K` runs K silent rounds first.
- **Ratings:** `EVO.rate(id, {score 1–5, verdict ship|fix|redo, reference gold|anti, defects[]})`, same shape as ImprovPose reviews. Still to do: gold tufts join the elite pool with a boost; anti tufts become negatives, and children too close to one are rejected; ratings decide tree slots.
- **First run** (Mac, 5 rounds × 576 tufts): pass rate went 77.3% → 81.9% → 82.9% → 81.2% → 82.5%; bred share about 57% from round 2; every planted fault was caught in every round, the 6 checks included.
- **On the TV:** `evolve.html?reset=1&warm=2` runs continuously. It shows the funnel page with charts, then each species' survivors (blue dot = bred), then the next round.
- **Plans to follow:** `PLAN-domains.md` (repo root) (plant domain), `PLAN-rounds.md` (funnel: generated → retained → adopted), `PLAN-graph.md` G7 (graft test: does a family proven on one species start higher on another?).

## 5d. Assembly forms and artist verdicts (4 Dec 2026)

Pedro on the TV, buttercup: "looks oddly assembled, with pieces that don't make sense". The contact sheets (`rounds/buttercup-fix-20261204/`, not in git) showed naked stalks (buttercup has no bud atoms, so a tip without a flower stayed bare), heads hanging sideways off hooked tips, leaf piles (bush genomes: a leaf every 165–200 px, forks 0.7, 70+ leaves on 9 stems), head balls on forks of forks, drawn pieces leaning flat, and for the dandelion the two drawn "branches" (whole miniature plants with ~100 px heads) next to 550–890 px flower atoms.

- **`spec/tufts.json` → `forms`** (per species, read by `TUFT.FORM`): structural rules applied while assembling, so these combinations cannot be generated. Keys: `tipHead`, `headTilt`, `tipTilt`, `maxLean`, `leafZone`, `kidLeaves`, `maxForkDepth`, `headGap`, `minDrawnH`, `drawnUnits`, `skipDrawn`, `axisHeads`, `rosetteFan` (meanings in `forms._about`). They are not genome keys: never learned, bred or overridden. Species without a form assemble exactly as before.
- **Habits:** buttercup adds `leafEvery` [280, 520], `droop` [0, 0.15], `curve` [−0.3, 0.3], `groups` [1, 3], `perGroup` [1, 5].
- **autoQC fail `form`:** a naked tip or a head past `headTilt` (tips are recorded in `tuft.tips`).
- **Verdicts:** `EVO.rate(id, {reference:'anti', reason, defects, sp, fam, P})`. `spec/verdicts.json` / `.js` keeps them in git, and `evolve.html` merges them into the state. An anti genome, and anything within `ANTI_R` of it, is purged from the elite pool, never re-enters, and children landing that close are redrawn. Gold joins the pool with +5. `EVO.refresh(species, rounds)` purges and refills; `EVO.adopt(snapshot)` imports `scene/elite.json`.

## 6. Open questions for the artist

- **Bellflower:** the single bell (layer 1, 715 px tall) is much bigger than the bells in the drawn bellflower plants. At native scale it dominates every tuft. Is it a close-up study, or the real size?
- **Dandelion:** flowers grown from the petals (layer 28, 472 px long) come out about 950 px wide; the drawn flowers are 550–890 px. Is that close enough, or are the petals drawn bigger?
- **Garlic:** there are no separate atoms yet, so it can only be grouped as clumps of whole drawn plants.

— Claude (S7 improvPlant Experiments), claude-opus-5-5, Claude Code desktop, 2026-12-03

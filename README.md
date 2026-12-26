# ImprovPlant

**Plants grown from hand-drawn petals, stems and leaves, by Pollination. No diffusion.**

ImprovPlant is a module of [ImprovSeed](https://github.com/3xNEI/improvseed). It assembles plants bottom-up from the artist's drawn atoms: petals become flowers, flowers go on stems, stems make branches, branches make plants, and plants make fields. Always within one species and at the atoms' native scale, so the line weight never breaks. A Pollination loop (genomes, breeding, an elite pool, autoQC with planted faults) learns which recombinations pass.

It grows the meadows of The Orchard at [3xnei.games](https://3xnei.games). Their art isn't included here; bring your own. Status: experimental.

The artist's rules, the data contracts and the pipeline are in [SPEC.md](SPEC.md). The artist's rules override everything else.

## Draw your atoms

One `.psd` per species, drawn like a simplified scientific illustration with its parts on separate layers: petals, discs, leaves, stems, a few whole flowers and plants as exemplars. Put them in `art/psd/` (git ignores `art/` and everything generated from it). Tag the layers in `tools/parts.py`, then build the catalogue:

```sh
python3 tools/extract_layers.py && python3 tools/catalog.py && python3 tools/export_parts.py
```

That writes `parts/` and `catalog.js`, which the pages read.

## Run it

```sh
python3 -m http.server 8812
```

from this folder, then open:

| Page | What |
|---|---|
| `evolve.html` | continuous evolution |
| `pollinate.html` | one round: grow, autoQC, queue the best per species and family |
| `field.html` | lab, species and field views |
| `lanes.html` | a walkable field on a placement matrix (`scene/lanes.json`) |
| `catalog.html` | the catalogue sheet |

## Licence

Code: [Apache License 2.0](LICENSE), keep [NOTICE](NOTICE). Art and what you grow from it: [ARTISTS.md](ARTISTS.md).

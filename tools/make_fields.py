#!/usr/bin/env python3
"""Derive extra field presets from scene/fields/tapecaria.json (same grid, corridors, cast lanes).
One species per row; a row that changes species takes the tuft list of a base row of that species. Atoms untouched.
usage: python3 tools/make_fields.py   (rewrites ondas / clareira / mar-roxo and their index entries)"""
import copy, json, os
os.chdir(os.path.join(os.path.dirname(__file__), '..'))
B = json.load(open('scene/fields/tapecaria.json'))
TUFTS = {}; CELL = {}
for r in B['rows']: TUFTS.setdefault(r['species'], r['tufts']); CELL.setdefault(r['species'], r['cell'])
def field(about, rows):
    f = copy.deepcopy(B); f['about'] = about; f['rows'] = rows; return f
def row(r, sp, **kw):
    o = {k: v for k, v in r.items() if k not in ('gaps', 'sink')}; o['species'] = sp; o['tufts'] = TUFTS[sp]; o.update(kw); return o
n = len(B['rows'])
# Ondas: two species alternating, every row striped with the same period, phase sliding row to row -> diagonal waves through the depth.
ondas = [row(r, 'bellflower' if i % 2 else 'buttercup', cell=.12 if i % 2 else .16, gaps={'period': 3.2, 'duty': .55, 'phase': round(i * .13, 3)}, sink=.15 * (i % 3))
         for i, r in enumerate(B['rows'])]
# Clareira: dense rows with one clearing in the middle, wider in front, narrower behind (a lens-shaped meadow opening the walkers cross).
cl_sp = ['garlic', 'bellflower', 'dandelion', 'bellflower', 'buttercup', 'bellflower', 'garlic', 'bellflower', 'buttercup', 'dandelion']
clareira = []
for i, r in enumerate(B['rows']):
    hole = 3 + 9 * i / (n - 1); P = 60.0; duty = 1 - hole / P
    clareira.append(row(r, cl_sp[i], cell=CELL[cl_sp[i]] * .8, gaps={'period': P, 'duty': round(duty, 3), 'phase': round(1 - hole / P / 2, 3)}, sink=.1 if i % 2 else 0))
# Mar roxo: bellflower only; density and sink breathe row to row (monochrome sea; layers read as swell).
mar = [row(r, 'bellflower', cell=[.07, .12, .09, .16, .08][i % 5], sink=[0, .35, .15, .5, .05][i % 5],
           **({'gaps': {'period': 7, 'duty': .8, 'phase': round(i * .21, 3)}} if i % 3 == 1 else {})) for i, r in enumerate(B['rows'])]
NEW = [('ondas', 'Ondas', 'Two species alternating; every row striped (3.2 m), phase sliding .13 per row: diagonal waves through depth.', ondas, {'cam': 'tour', 'day': '150', 'dayAt': '0.3'}),
       ('clareira', 'Clareira', 'Dense mixed rows opened by one central clearing, 3 m wide at the back to 12 m in front.', clareira, {'cam': 'tour', 'day': '120', 'dayAt': '0.62'}),
       ('mar-roxo', 'Mar Roxo', 'Bellflower only; density and sink vary row to row so the layers read as a swell; some rows broken.', mar, {'cam': 'tour', 'wind': '0.9', 'day': '100', 'dayAt': '0.72'})]
idx = json.load(open('scene/fields/index.json')); idx = [e for e in idx if e['id'] not in [x[0] for x in NEW]]
for fid, name, about, rows, params in NEW:
    json.dump(field(f"Field preset '{name}': {about} One species per row; atoms at native scale.", rows), open(f'scene/fields/{fid}.json', 'w'), indent=1, ensure_ascii=False)
    idx.append({'id': fid, 'name': name, 'file': f'{fid}.json', 'params': params, 'saved': '2026-12-04', 'note': about})
json.dump(idx, open('scene/fields/index.json', 'w'), indent=1, ensure_ascii=False); print([e['id'] for e in idx])

# ---- Prado Natural: no rows of one species, no gaps. Many rows (denser grid, wider field); every row is a meadow mix whose species
# follow smooth patch fields: buttercup haze with dense mats, bellflower clumps, sparse dandelions, rare garlic clumps (blurry edges).
def meadow(nrows=12, spacing=1.3, widen=10, name='prado-natural', title='Prado Natural', params=None, density=1.0, cell=.15, stripMinD=14):
    f = copy.deepcopy(B); rows = []
    for i in range(nrows):
        z = 8 + spacing * (nrows - 1 - i); h = round(.9 * z + widen, 1)
        rows.append({'i': i, 'species': 'buttercup', 'source': 'elite', 'cell': cell, 'x': [-h, h], 'tufts': TUFTS['buttercup'], 'density': density, 'floor': .8,
                     'spread': spacing * .8, 'sink': .25,
                     'mix': [{'species': 'buttercup', 'tufts': TUFTS['buttercup'], 'w': .9, 'scale': 7, 'seed': 1, 'sharp': 1.2},
                             {'species': 'bellflower', 'tufts': TUFTS['bellflower'], 'w': .8, 'scale': 2.6, 'seed': 4, 'sharp': 3},
                             {'species': 'dandelion', 'tufts': TUFTS['dandelion'], 'w': .25, 'scale': 1.4, 'seed': 9, 'sharp': 2.5},
                             {'species': 'garlic', 'tufts': TUFTS['garlic'], 'w': 1, 'scale': 3.2, 'seed': 13, 'sharp': 6, 'excl': .28}]})
    f['lod'] = dict(f['lod'], stripMinD=stripMinD)
    f['rows'] = rows; f['grid'] = {'rowSpacing': spacing, 'zNear': 8.0, 'note': B['grid']['note']}
    step = max(1, (nrows - 1) // 9); cors = []
    for k in range(9):
        a = min(nrows - 2, k * step); cors.append({'i': k, 'between': [a, a + 1], 'slot': 1.0, 'dir': -1 if k % 2 == 0 else 1})
    f['corridors'] = cors; f.pop('subRows', None)
    f['about'] = f"Field preset '{title}': {nrows} meadow rows at {spacing} m, no gaps; species follow patch fields (buttercup haze and mats, bellflower clumps, sparse dandelion, rare garlic). One species per tuft; atoms at native scale."
    json.dump(f, open(f'scene/fields/{name}.json', 'w'), indent=1, ensure_ascii=False)
    idx = json.load(open('scene/fields/index.json')); idx = [e for e in idx if e['id'] != name]
    idx.append({'id': name, 'name': title, 'file': f'{name}.json', 'params': params or {'cam': 'tour', 'wind': '0.6'}, 'saved': '2026-12-04', 'note': f['about']})
    json.dump(idx, open('scene/fields/index.json', 'w'), indent=1, ensure_ascii=False)
meadow()
meadow(nrows=18, spacing=1.0, widen=14, name='prado-natural-xl', title='Prado Natural XL', cell=.17, density=1.0, stripMinD=11)

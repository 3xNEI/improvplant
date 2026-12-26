#!/usr/bin/env python3
"""Resize assets from ./art into ./assets and write manifest.js (works on file://)."""
import json, os, subprocess
SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'art')
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'assets')
m = json.load(open(os.path.join(SRC, 'manifest.json')))
NOSPRITE = {'bg', 'wash', 'shade', 'label', 'ground', 'skip', 'shape'}
CENTRE = {'flower', 'leaf', 'bud', 'seed', 'shape'}
def resize(rel, maxd, w, h):
    dst = os.path.join(OUT, rel.replace('/', '_'))
    if not os.path.exists(dst):
        if max(w, h) > maxd:
            subprocess.run(['sips', '-Z', str(maxd), os.path.join(SRC, rel), '--out', dst], check=True, capture_output=True)
        else:
            subprocess.run(['cp', os.path.join(SRC, rel), dst], check=True)
    return 'assets/' + os.path.basename(dst)
os.makedirs(OUT, exist_ok=True)
plants, sprites = [], []
for p in m['plants']:
    layers = []
    for L in p['layers']:
        if L['kind'] == 'skip': continue
        big = L['kind'] in ('bg', 'wash', 'shade')
        src = resize(L['file'], 400 if big else 800, L['w'], L['h'])
        layers.append(dict(src=src, kind=L['kind'], x=L['x'], y=L['y'], w=L['w'], h=L['h'], op=L['opacity'], blend=L['blend']))
        if L['kind'] not in NOSPRITE and not L['split']:
            sprites.append(dict(plant=p['id'], kind=L['kind'], src=src, w=L['w'], h=L['h']))
    for pc in p['pieces']:
        if pc['w'] < 40 or pc['h'] < 40: continue
        src = resize(pc['file'], 500, pc['w'], pc['h'])
        kind = pc['kind']
        sprites.append(dict(plant=p['id'], kind=kind, src=src, w=pc['w'], h=pc['h']))
    plants.append(dict(id=p['id'], w=p['width'], h=p['height'], layers=layers))
for s in sprites:
    s['ax'], s['ay'] = (0.5, 0.5) if s['kind'] in CENTRE else (0.5, 1.0)
open(os.path.join(os.path.dirname(OUT), 'manifest.js'), 'w').write(
    'window.MANIFEST=' + json.dumps(dict(plants=plants, sprites=sprites)) + ';\n')
from collections import Counter
print(len(sprites), 'sprites', Counter((s['plant'][7:], s['kind']) for s in sprites))

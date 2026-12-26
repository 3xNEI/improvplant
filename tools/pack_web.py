#!/usr/bin/env python3
"""Pack the ImprovPlant web header for 3xnei.games into dist/web-header/ (not in git: it holds art).
Layout: header.html (+ poster.jpg if present) and scene/ (lanes.html runtime, plant atoms, walk-cycle sprites).
Light build: the 1.2 GB animation trees are left out (walkers use their base walk only); cast.json is rewritten without tree/treeHi.
usage: python3 tools/pack_web.py"""
import json, os, shutil
os.chdir(os.path.join(os.path.dirname(__file__), '..'))
OUT = 'dist/web-header'; SC = OUT + '/scene'
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(SC)
for f in ['lanes.html', 'catalog.js', 'tuft.js', 'cast.js']: shutil.copy(f, SC)
shutil.copytree('spec', SC + '/spec'); shutil.copytree('scene', SC + '/scene', ignore=shutil.ignore_patterns('*.bak*'))
t = open('catalog.js').read(); C = json.loads(t[t.index('['):t.rindex(']') + 1])
for c in C:
    d = os.path.join(SC, os.path.dirname(c['src'])); os.makedirs(d, exist_ok=True); shutil.copy(c['src'], d)
cast = json.load(open('scene/cast.json'))
for c in cast:
    c.pop('tree', None); c.pop('treeHi', None); c.pop('origin', None)
    for k in ('source', 'sourceHi'):
        if c.get(k):
            src = c[k] + f"characters/{c['id']}/cache/"; sp = json.load(open(src + 'sprites.json'))
            dst = os.path.join(SC, src); os.makedirs(dst, exist_ok=True); shutil.copy(src + 'sprites.json', dst)
            for v in json.dumps(sp).split('"'):
                if v.endswith('.png') and os.path.exists(src + v): shutil.copy(src + v, dst)
json.dump(cast, open(SC + '/scene/cast.json', 'w'), indent=1)
shutil.copy('web/header.html', OUT + '/header.html')
if os.path.exists('web/poster.jpg'): shutil.copy('web/poster.jpg', OUT)
n = sum(len(fs) for _, _, fs in os.walk(OUT)); sz = sum(os.path.getsize(os.path.join(r, f)) for r, _, fs in os.walk(OUT) for f in fs)
print(f'{OUT}: {n} files, {sz / 1e6:.1f} MB')

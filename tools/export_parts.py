#!/usr/bin/env python3
"""Export the catalogue for the app: downsample art/catalog/* into parts/ (drawn at native w,h anyway) and write catalog.js.
Run after tools/catalog.py. Paths are relative to the module."""
import json, os, subprocess
M = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); A = os.path.join(M, 'art')
c = json.load(open(os.path.join(A, 'catalog.json')))
os.makedirs(os.path.join(M, 'parts'), exist_ok=True)
for q in c['parts']:
    dst = 'parts/' + q['name'] + '.png'; mx = 520 if q['role'] in ('plant', 'mass', 'branch', 'stem') else 360
    src = os.path.join(A, q['file']); out = os.path.join(M, dst)
    if max(q['w'], q['h']) > mx: subprocess.run(['sips', '-Z', str(mx), src, '--out', out], check=True, capture_output=True)
    else: subprocess.run(['cp', src, out], check=True)
    q['src'] = dst
    for k in ('source', 'x', 'y', 'file'): q.pop(k, None)
open(os.path.join(M, 'catalog.js'), 'w').write('window.CATALOG=' + json.dumps(c['parts']) + ';\n')
print(len(c['parts']), 'parts exported')

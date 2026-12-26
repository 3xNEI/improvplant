#!/usr/bin/env python3
"""Build catalog/: descriptive names, roles, anchors and stem spines for every usable part.
Reads PNGs written by extract_layers.py (filter-0 RGBA), writes catalog/<role>/<name>.png + catalog.json."""
import json, math, os, shutil, struct, zlib
ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'art')  # module/art: PSDs in, layers/pieces/catalog out (gitignored)
SPECIES = {'plants-01-dandelion': 'dandelion', 'plants-02-purple-flowers': 'bellflower',
           'plants-03-yellow-flower': 'buttercup', 'plants-04-white-flowers': 'garlic'}

def read_alpha(path, step):
    d = open(path, 'rb').read(); p = 8; idat = b''
    while p < len(d):
        n = struct.unpack('>I', d[p:p+4])[0]; t = d[p+4:p+8]
        if t == b'IHDR': w, h = struct.unpack('>II', d[p+8:p+16])
        elif t == b'IDAT': idat += d[p+8:p+8+n]
        p += 12 + n
    raw = zlib.decompress(idat); st = w*4 + 1
    gw, gh = (w + step - 1)//step, (h + step - 1)//step
    A = [[raw[y*st + 1 + x*4 + 3] for x in range(0, w, step)] for y in range(0, h, step)]
    return w, h, A

def analyse(path):
    w, h, A = read_alpha(path, 4)
    gh, gw = len(A), len(A[0]); S = 4
    pts = [(x, y) for y in range(gh) for x in range(gw) if A[y][x] > 100]
    if not pts: return None
    n = len(pts); fill = n / (gw*gh)
    soft = [A[y][x] for y in range(gh) for x in range(gw) if A[y][x] > 20]
    meanA = sum(soft)/len(soft)
    mx = sum(p[0] for p in pts)/n; my = sum(p[1] for p in pts)/n
    sxx = sum((p[0]-mx)**2 for p in pts)/n; syy = sum((p[1]-my)**2 for p in pts)/n; sxy = sum((p[0]-mx)*(p[1]-my) for p in pts)/n
    ang = 0.5*math.atan2(2*sxy, sxx - syy)          # major axis angle (rad, image coords)
    l1 = (sxx+syy)/2 + math.sqrt(((sxx-syy)/2)**2 + sxy**2); l2 = (sxx+syy)/2 - math.sqrt(((sxx-syy)/2)**2 + sxy**2)
    elong = math.sqrt(l1/max(l2, 1e-6))
    # spine: mean x of opaque cells per row band (bottom -> top)
    spine = []
    for i in range(13):
        y = int((gh-1) * (1 - i/12)); xs = [x for x in range(gw) if A[y][x] > 100]
        if not xs:
            for dy in (1, -1, 2, -2, 3, -3):
                yy = min(gh-1, max(0, y+dy)); xs = [x for x in range(gw) if A[yy][x] > 100]
                if xs: break
        if xs: spine.append([round((sum(xs)/len(xs))*S/w, 3), round(y*S/h, 3)])
    # base = bottom-most opaque row centre; tip = top-most row centre
    bot = max(p[1] for p in pts); top = min(p[1] for p in pts)
    bx = [p[0] for p in pts if p[1] >= bot - 1]; tx = [p[0] for p in pts if p[1] <= top + 1]
    base = [round((sum(bx)/len(bx))*S/w, 3), round(min(1, (bot+1)*S/h), 3)]
    tip = [round((sum(tx)/len(tx))*S/w, 3), round(top*S/h, 3)]
    # leaf attach: along major axis, the end whose cross-width is smaller
    ca, sa = math.cos(ang), math.sin(ang)
    proj = [((p[0]-mx)*ca + (p[1]-my)*sa, p) for p in pts]; lo = min(q[0] for q in proj); hi = max(q[0] for q in proj)
    def width_at(t):
        sel = [p for q, p in proj if abs(q - t) < (hi-lo)*0.08]
        if not sel: return 0
        c = [(-(p[0]-mx)*sa + (p[1]-my)*ca) for p in sel]; return max(c) - min(c)
    e0 = lo + (hi-lo)*0.06; e1 = hi - (hi-lo)*0.06
    t = e0 if width_at(e0) <= width_at(e1) else e1; t2 = e1 if t == e0 else e0
    attach = [round((mx + ca*t)*S/w, 3), round((my + sa*t)*S/h, 3)]
    pointTo = [round((mx + ca*t2)*S/w, 3), round((my + sa*t2)*S/h, 3)]
    # curvature: max deviation of spine from straight base->tip, relative to height
    dev = 0
    if len(spine) > 2:
        (x0, y0), (x1, y1) = spine[0], spine[-1]
        for x, y in spine:
            f = (y - y0)/((y1 - y0) or 1); dev = max(dev, abs(x - (x0 + (x1-x0)*f))*w/h)
    lean = math.degrees(math.atan2((tip[0]-base[0])*w, (base[1]-tip[1])*h))
    return dict(alpha=round(meanA), fill=round(fill, 3), elong=round(elong, 2), axis=round(math.degrees(ang), 1), curve=round(dev, 3),
                lean=round(lean, 1), base=base, tip=tip, attach=attach, pointTo=pointTo, spine=spine,
                centre=[round(mx*S/w, 3), round(my*S/h, 3)])

LEVEL = {'petal': 0, 'disc': 0, 'leaf': 0, 'stem': 0, 'bud': 1, 'flower': 1, 'branch': 2, 'plant': 3, 'mass': 4}
# hand overrides from the PSD build order (petals -> flowers -> branches -> plant)
OVERRIDE = {('dandelion', 'layer 28 piece'): lambda g: 'petal' if g['elong'] > 3 else 'disc',
            ('bellflower', 'layer 3'): lambda g: 'branch', ('bellflower', 'layer 7'): lambda g: 'branch'}
def role_of(kind, g, w, h):
    if kind in ('flower', 'bud', 'leaf', 'stem', 'mass'): return kind
    if kind == 'plant':
        if h < 700 and g['elong'] < 2.2: return 'leaf' if g['fill'] > 0.35 else 'branch'
        if h < 1300: return 'branch'
        return 'plant'
    return kind

def descriptor(role, g, w, h):
    d = []
    if role in ('petal',):
        d.append('long' if g['elong'] > 6.3 else 'wide')
    elif role == 'disc':
        d.append('seed')
    elif role in ('stem', 'branch', 'plant', 'mass'):
        d.append('tall' if h > 1800 else 'short' if h < 900 else 'mid')
        if abs(g['lean']) > 18: d.append('lean' + ('R' if g['lean'] > 0 else 'L'))
        if role != 'mass': d.append('curved' if g['curve'] > 0.06 else 'straight')
        if role in ('plant', 'mass') and g['fill'] < 0.22: d.append('airy')
        elif role in ('plant', 'mass') and g['fill'] > 0.45: d.append('dense')
    elif role == 'leaf':
        d.append('slender' if g['elong'] > 3 else 'broad' if g['elong'] < 1.7 else 'oval')
    elif role in ('flower', 'bud'):
        d.append('face' if g['elong'] < 1.35 else 'side')
    return '_'.join(d)

m = json.load(open(os.path.join(ROOT, 'manifest.json')))
cat_dir = os.path.join(ROOT, 'catalog'); shutil.rmtree(cat_dir, ignore_errors=True)
parts, counts = [], {}
SKIP = {'bg', 'wash', 'shade', 'label', 'ground', 'skip', 'shape', 'specimen'}   # specimen: uprooted plant lying flat (garlic layer 11), illustration detail
# Ground line per source (Pedro 05 Dec 2026: garlic "protrudes from the ground"). The garlic sheet is a botanical illustration that
# shows the underground parts: white neck, bulb and roots. In the field a plant must stand rooted with nothing underground visible,
# so these sources are cut at their ground line: the first row (native px from the layer's top) from which, for 20 rows, at least half
# of the opaque pixels are white (leaf bases fade into the white neck there; neck, bulb and roots lie below). Rows below it are dropped (a crop, never a resize: w and the kept pixels are untouched); base, spine and h are measured
# on the cut image, while role, name and descriptor still come from the whole drawing so names stay stable. Originals: the layer PNGs.
GROUND_CUT = {'layers/plants-04-white-flowers/layer-005.png': 563, 'layers/plants-04-white-flowers/layer-007.png': 965,
              'layers/plants-04-white-flowers/layer-009.png': 1241, 'pieces/plants-04-white-flowers/L002-01.png': 1567,
              'pieces/plants-04-white-flowers/L002-02.png': 1175}

def crop_rows(src, dst, keep):
    """Copy the top `keep` rows of a filter-0 RGBA PNG (as written by extract_layers.py) to dst. Returns (w, keep)."""
    d = open(src, 'rb').read(); p = 8; idat = b''
    while p < len(d):
        n = struct.unpack('>I', d[p:p+4])[0]; t = d[p+4:p+8]
        if t == b'IHDR': w, h = struct.unpack('>II', d[p+8:p+16])
        elif t == b'IDAT': idat += d[p+8:p+8+n]
        p += 12 + n
    raw = zlib.decompress(idat); st = w*4 + 1; keep = min(keep, h)
    assert all(raw[y*st] == 0 for y in range(keep)), 'expected filter-0 rows: ' + src
    def chunk(t, b): return struct.pack('>I', len(b)) + t + b + struct.pack('>I', zlib.crc32(t + b) & 0xffffffff)
    open(dst, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, keep, 8, 6, 0, 0, 0))
                          + chunk(b'IDAT', zlib.compress(raw[:keep*st], 6)) + chunk(b'IEND', b''))
    return w, keep
for p in m['plants']:
    sp = SPECIES[p['id']]
    cands = [(L['file'], L['kind'], L, 'layer %d' % (L['z']+1)) for L in p['layers'] if L['kind'] not in SKIP and not L['split']]
    cands += [(c['file'], c['kind'], c, 'layer %d piece' % c['layer']) for c in p['pieces'] if c['w'] >= 40 and c['h'] >= 40]
    for f, kind, L, origin in cands:
        g = analyse(os.path.join(ROOT, f))
        if not g: continue
        role = role_of(kind, g, L['w'], L['h'])
        ov = OVERRIDE.get((sp, origin)); role = ov(g) if ov else role
        dup = next((q for q in parts if q['species'] == sp and q['role'] == role and abs(q['w'] - L['w']) <= 3 and abs(q['h'] - L['h']) <= 3 and abs(q['fill'] - g['fill']) < .02), None)
        if dup: dup.setdefault('copies', []).append(origin); continue
        desc = descriptor(role, g, L['w'], L['h'])
        key = '%s_%s_%s' % (sp, role, desc) if desc else '%s_%s' % (sp, role)
        counts[key] = counts.get(key, 0) + 1
        name = '%s_%02d' % (key, counts[key])
        os.makedirs(os.path.join(cat_dir, role), exist_ok=True)
        dst = 'catalog/%s/%s.png' % (role, name); h = L['h']; extra = {}
        if f in GROUND_CUT:
            _, h = crop_rows(os.path.join(ROOT, f), os.path.join(ROOT, dst), GROUND_CUT[f])
            extra = dict(groundCut=L['h'] - h); g = analyse(os.path.join(ROOT, dst))   # anchors/spine measured on the rooted (cut) image
        else: shutil.copy(os.path.join(ROOT, f), os.path.join(ROOT, dst))
        parts.append(dict(name=name, species=sp, role=role, level=LEVEL.get(role, 3), file=dst, source=f, origin=origin,
                          x=L['x'], y=L['y'], w=L['w'], h=h, **g, **extra))
json.dump(dict(note='anchors are fractions of w/h; spine runs base->tip; level 0 atom (petal/disc/leaf/stem), 1 flower/bud, 2 branch, 3 plant, 4 mass; copies = duplicate layers the artist used while building', parts=parts), open(os.path.join(ROOT, 'catalog.json'), 'w'), indent=1)
from collections import Counter
print(len(parts), 'parts'); [print(' ', sp, dict(Counter(q['role'] for q in parts if q['species'] == sp))) for sp in SPECIES.values()]

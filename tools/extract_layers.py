#!/usr/bin/env python3
"""Pure-Python PSD layer extractor (no PIL/numpy).
Writes trimmed RGBA PNGs to layers/<plant>/layer-NNN.png and manifest.json.
Also writes composite previews to previews/<plant>.png (downscaled)."""
import json, os, struct, sys, zlib
from parts import TAGS

ROOT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'art')  # module/art: PSDs in, layers/pieces/catalog out (gitignored)


def png_write(path, w, h, rows):
    """rows: list of bytes, each w*4 RGBA."""
    raw = b''.join(b'\x00' + r for r in rows)
    def chunk(t, d):
        c = struct.pack('>I', len(d)) + t + d
        return c + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0))
    data += chunk(b'IDAT', zlib.compress(raw, 6)) + chunk(b'IEND', b'')
    with open(path, 'wb') as f:
        f.write(data)


def packbits(src, n):
    out = bytearray(); i = 0; L = len(src)
    while len(out) < n and i < L:
        c = src[i]; i += 1
        if c < 128:
            out += src[i:i + c + 1]; i += c + 1
        elif c > 128:
            out += bytes([src[i]]) * (257 - c); i += 1
    return bytes(out[:n]).ljust(n, b'\x00')


def parse(path):
    d = open(path, 'rb').read()
    ch, H, W = struct.unpack('>H I I', d[12:22])
    o = 26
    o += 4 + struct.unpack('>I', d[o:o+4])[0]
    o += 4 + struct.unpack('>I', d[o:o+4])[0]
    o += 4  # layer&mask length
    li = struct.unpack('>I', d[o:o+4])[0]
    n = abs(struct.unpack('>h', d[o+4:o+6])[0]) if li else 0
    p = o + 6
    layers = []
    for i in range(n):
        t, l, b, r = struct.unpack('>iiii', d[p:p+16]); p += 16
        nch = struct.unpack('>H', d[p:p+2])[0]; p += 2
        chans = []
        for _ in range(nch):
            cid, clen = struct.unpack('>hI', d[p:p+6]); p += 6
            chans.append((cid, clen))
        p += 4  # sig
        blend = d[p:p+4].decode('latin1'); p += 4
        opacity, clip, flags = d[p], d[p+1], d[p+2]; p += 4
        el = struct.unpack('>I', d[p:p+4])[0]; e0 = p + 4
        mk = struct.unpack('>I', d[e0:e0+4])[0]; bb = e0 + 4 + mk
        bl = struct.unpack('>I', d[bb:bb+4])[0]; nm = bb + 4 + bl
        name = d[nm+1:nm+1+d[nm]].decode('latin1')
        p = e0 + el
        layers.append(dict(name=name, rect=(t, l, b, r), chans=chans, blend=blend,
                           opacity=opacity, visible=not (flags & 2), clip=clip))
    # channel image data
    for L in layers:
        t, l, b, r = L['rect']; w, h = r - l, b - t
        data = {}
        for cid, clen in L['chans']:
            seg = d[p:p+clen]; p += clen
            if w <= 0 or h <= 0 or cid < -1:
                continue
            comp = struct.unpack('>H', seg[:2])[0]
            if comp == 0:
                plane = seg[2:2+w*h]
            elif comp == 1:
                counts = struct.unpack('>%dH' % h, seg[2:2+2*h]); q = 2 + 2*h
                rows = []
                for c in counts:
                    rows.append(packbits(seg[q:q+c], w)); q += c
                plane = b''.join(rows)
            else:
                raise ValueError('compression %d' % comp)
            data[cid] = plane
        L['data'] = data
    return W, H, layers


def trim_and_save(L, out_png):
    t, l, b, r = L['rect']; w, h = r - l, b - t
    D = L['data']
    if w <= 0 or h <= 0 or 0 not in D:
        return None
    A = D.get(-1, b'\xff' * (w*h))
    # alpha bounds
    ys = [y for y in range(h) if any(A[y*w:(y+1)*w])]
    if not ys:
        return None
    y0, y1 = ys[0], ys[-1] + 1
    x0, x1 = w, 0
    for y in range(y0, y1):
        row = A[y*w:(y+1)*w]
        s = len(row) - len(row.lstrip(b'\x00')); e = len(row.rstrip(b'\x00'))
        if e > s:
            x0 = min(x0, s); x1 = max(x1, e)
    R, G, B = D[0], D.get(1, D[0]), D.get(2, D[0])
    tw, th = x1 - x0, y1 - y0
    rows = []
    for y in range(y0, y1):
        a = y*w + x0; z = y*w + x1
        px = bytearray(tw*4)
        px[0::4] = R[a:z]; px[1::4] = G[a:z]; px[2::4] = B[a:z]; px[3::4] = A[a:z]
        rows.append(bytes(px))
    png_write(out_png, tw, th, rows)
    # coverage + avg colour
    tot = 0; sr = sg = sb = 0; step = max(1, (tw*th)//20000)
    for k in range(0, tw*th, step):
        y, x = divmod(k, tw); idx = (y0+y)*w + x0 + x
        if A[idx] > 64:
            tot += 1; sr += R[idx]; sg += G[idx]; sb += B[idx]
    avg = [sr//tot, sg//tot, sb//tot] if tot else [0, 0, 0]
    return dict(x=l + x0, y=t + y0, w=tw, h=th, avg=avg, rows=rows)


def pieces(info, out_dir, prefix, scale=4, min_area=60):
    """Split a trimmed layer into connected pieces using a downsampled, dilated alpha mask."""
    rows = info['rows']; W, H = info['w'], info['h']
    gw, gh = (W + scale - 1)//scale, (H + scale - 1)//scale
    m = bytearray(gw*gh)
    for y in range(H):
        r = rows[y]; gy = (y//scale)*gw
        for x in range(3, W*4, 4*2):
            if r[x] > 40: m[gy + (x//4)//scale] = 1
    # dilate 1 cell
    d = bytearray(m)
    for gy in range(gh):
        for gx in range(gw):
            if m[gy*gw+gx]:
                for yy in (gy-1, gy, gy+1):
                    if 0 <= yy < gh:
                        for xx in (gx-1, gx, gx+1):
                            if 0 <= xx < gw: d[yy*gw+xx] = 1
    lab = [0]*(gw*gh); comps = []
    for s0 in range(gw*gh):
        if d[s0] and not lab[s0]:
            k = len(comps) + 1; st = [s0]; lab[s0] = k; area = 0
            x0 = y0 = 1 << 30; x1 = y1 = -1
            while st:
                c = st.pop(); cy, cx = divmod(c, gw); area += m[c]
                x0 = min(x0, cx); x1 = max(x1, cx); y0 = min(y0, cy); y1 = max(y1, cy)
                for nb in (c-1 if cx else -1, c+1 if cx < gw-1 else -1, c-gw, c+gw):
                    if 0 <= nb < gw*gh and d[nb] and not lab[nb]:
                        lab[nb] = k; st.append(nb)
            comps.append((k, area, x0, y0, x1, y1))
    out = []
    for k, area, x0, y0, x1, y1 in comps:
        if area < min_area: continue
        px0, py0 = x0*scale, y0*scale; px1, py1 = min(W, (x1+1)*scale), min(H, (y1+1)*scale)
        tw, th = px1 - px0, py1 - py0
        prow = []
        for y in range(py0, py1):
            r = bytearray(rows[y][px0*4:px1*4]); gy = (y//scale)*gw
            for x in range(tw):
                if lab[gy + (px0 + x)//scale] != k: r[x*4+3] = 0
            prow.append(bytes(r))
        f = '%s-%02d.png' % (prefix, len(out) + 1)
        png_write(os.path.join(out_dir, f), tw, th, prow)
        out.append(dict(file=f, x=info['x'] + px0, y=info['y'] + py0, w=tw, h=th, area=area))
    return out


def composite(W, H, items, out, scale=4):
    w, h = W // scale, H // scale
    buf = bytearray(w*h*4)
    for it in items:
        rows = it['rows']; X, Y = it['x'], it['y']
        for yy in range(0, it['h'], scale):
            ty = (Y + yy) // scale
            if not 0 <= ty < h: continue
            row = rows[yy]
            for xx in range(0, it['w'], scale):
                tx = (X + xx) // scale
                if not 0 <= tx < w: continue
                k = xx*4; a = row[k+3]
                if a == 0: continue
                o = (ty*w + tx)*4
                ia = 255 - a; oa = buf[o+3]
                for c in range(3):
                    buf[o+c] = (row[k+c]*a + buf[o+c]*ia) // 255
                buf[o+3] = min(255, a + oa*ia//255)
    png_write(out, w, h, [bytes(buf[y*w*4:(y+1)*w*4]) for y in range(h)])


def main():
    psd_dir = os.path.join(ROOT, 'psd')
    manifest = {'plants': []}
    os.makedirs(os.path.join(ROOT, 'previews'), exist_ok=True)
    for fn in sorted(os.listdir(psd_dir)):
        if not fn.endswith('.psd'): continue
        plant = fn[:-4]
        W, H, layers = parse(os.path.join(psd_dir, fn))
        od = os.path.join(ROOT, 'layers', plant); os.makedirs(od, exist_ok=True)
        items = []; entries = []; plist = []
        tags = TAGS.get(plant, {})
        pd = os.path.join(ROOT, 'pieces', plant); os.makedirs(pd, exist_ok=True)
        for i, L in enumerate(layers):  # bottom -> top
            f = 'layer-%03d.png' % (i + 1)
            info = trim_and_save(L, os.path.join(od, f))
            if not info:
                continue
            tag = tags.get(i + 1, 'plant'); split = tag.endswith('*'); kind = tag.rstrip('*')
            if kind == 'skip': continue
            if kind not in ('bg', 'wash', 'shade'): items.append(info)
            if split:
                for pc in pieces(info, pd, 'L%03d' % (i + 1)):
                    pc['file'] = 'pieces/%s/%s' % (plant, pc['file']); pc['kind'] = kind; pc['layer'] = i + 1
                    plist.append(pc)
            entries.append(dict(file='layers/%s/%s' % (plant, f), name=L['name'], z=i,
                                x=info['x'], y=info['y'], w=info['w'], h=info['h'],
                                opacity=L['opacity'], visible=L['visible'], blend=L['blend'],
                                avg=info['avg'], kind=kind, split=split))
        composite(W, H, items, os.path.join(ROOT, 'previews', plant + '.png'))
        manifest['plants'].append(dict(id=plant, psd='psd/' + fn, width=W, height=H, layers=entries, pieces=plist))
        print(plant, W, H, len(layers), 'layers ->', len(entries), 'non-empty,', len(plist), 'pieces', flush=True)
    json.dump(manifest, open(os.path.join(ROOT, 'manifest.json'), 'w'), indent=1)


if __name__ == '__main__':
    main()

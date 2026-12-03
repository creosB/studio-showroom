"""Asset kit for the studio showroom. Work folder layout: raw/*.png (generated pictures),
packed/ (web-ready plates, strips, flow maps), manifest.json (measurements the rigs read).

  python showkit.py unpack <assets.js>   rebuild packed/ and manifest.json from an existing assets.js
  python showkit.py inline <assets.js>   write assets.js (and assets.late.js beside it) from packed/ and manifest.json

Everything else is used from a short build script:  from showkit import *  ...  done()
"""
import base64, json, os, re, sys
import numpy as np, cv2
from PIL import Image

RAW, OUT, MAN = 'raw', 'packed', 'manifest.json'
GROUPS = ('plates', 'flows', 'strips', 'flaps', 'rings', 'turns', 'shapes', 'heads')
M = {g: {} for g in GROUPS}
LATE = {False: {}, True: {'late': True}}
if os.path.exists(MAN):
    M.update(json.load(open(MAN)))
os.makedirs(OUT, exist_ok=True)

def done():
    json.dump(M, open(MAN, 'w'), indent=1)

def rd(name):
    return np.asarray(Image.open(f'{RAW}/{name}.png').convert('RGBA')).astype(np.float32) / 255
def bbox(a, th=0.08):
    ys, xs = np.where(a > th); return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1
def premul(im):
    o = im.copy(); o[..., :3] *= o[..., 3:4]; return o
def unpremul(w):
    w = w.copy(); w[..., :3] = np.where(w[..., 3:4] > 1e-4, w[..., :3] / np.maximum(w[..., 3:4], 1e-4), 0); return np.clip(w, 0, 1)
def s2l(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def blue(im):
    r, g, b, a = [im[..., i] for i in range(4)]; return (a > 0.95) & ((b - np.maximum(r, g)) > 0.2)
def gold(im, a_min=0.6, d=0.15):
    r, g, b, a = [im[..., i] for i in range(4)]; return (a > a_min) & ((g - b) > d) & (r >= g - 0.03)
def magenta(im):
    r, g, b, a = [im[..., i] for i in range(4)]; return (r > 0.6) & (b > 0.6) & (g < 0.45) & (a > 0.5)

def refs(im):
    """Median linear colour of the blue slot (refP) and the gold slot (refM): the shader recolours relative to these."""
    out = {}; mp = blue(im); mm = gold(im, 0.95, 0.2)
    if mp.sum() > 500: out['refP'] = [round(float(x), 4) for x in np.median(s2l(im[..., :3][mp]), axis=0)]
    if mm.sum() > 200: out['refM'] = [round(float(x), 4) for x in np.median(s2l(im[..., :3][mm]), axis=0)]
    return out

def save(name, im, size=None, q=86, group='plates', extra=None, late=False):
    pil = Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    if size: pil = pil.resize(size, Image.LANCZOS)
    pil.save(f'{OUT}/{name}.webp', 'WEBP', quality=q, method=6, exact=True)
    arr = np.asarray(pil).astype(np.float32) / 255
    x0, y0, x1, y1 = bbox(arr[..., 3]); W, H = pil.size
    M[group][name] = {'w': W, 'h': H, 'box': [round(x0 / W, 4), round(y0 / H, 4), round(x1 / W, 4), round(y1 / H, 4)], **refs(arr), **(extra or {}), **LATE[late]}

def crop_save(name, im, long_side=512):
    """Tight crop for small hanging parts (charms, drops, pearls)."""
    x0, y0, x1, y1 = bbox(im[..., 3]); c = im[y0:y1, x0:x1]; s = long_side / max(c.shape[:2])
    save(name, c, size=(max(1, int(c.shape[1] * s)), max(1, int(c.shape[0] * s))))

def align(B, A):
    """Scale and shift B so its width and bottom edge match A. Two generations of the same product never
    land on the same pixels; every pair that will morph or wipe must be aligned first."""
    ax0, ay0, ax1, ay1 = bbox(A[..., 3]); bx0, by0, bx1, by1 = bbox(B[..., 3])
    s = (ax1 - ax0) / (bx1 - bx0); tx = (ax0 + ax1) / 2 - s * (bx0 + bx1) / 2; ty = ay1 - s * by1
    w = cv2.warpAffine(premul(B), np.array([[s, 0, tx], [0, s, ty]], np.float32), (A.shape[1], A.shape[0]),
                       flags=cv2.INTER_AREA if s < 1 else cv2.INTER_LINEAR, borderValue=0)
    return unpremul(w)

def components(im, n):
    """Split one picture holding n separate objects (three rings, a pair of earrings), left to right."""
    a = cv2.dilate((im[..., 3] > 0.08).astype(np.uint8), np.ones((9, 9), np.uint8))
    k, lab, st, _ = cv2.connectedComponentsWithStats(a)
    idx = sorted(sorted(range(1, k), key=lambda i: -st[i, 4])[:n], key=lambda i: st[i, 0]); out = []
    for i in idx:
        x, y, w, h = st[i, :4]; c = im[y:y + h, x:x + w].copy(); c[..., 3] *= (lab[y:y + h, x:x + w] == i); out.append(c)
    return out
def square(im):
    h, w = im.shape[:2]; S = max(h, w); c = np.zeros((S, S, 4), np.float32); c[(S - h) // 2:(S - h) // 2 + h, (S - w) // 2:(S - w) // 2 + w] = im; return c

def _guide(im):
    rgb = im[..., :3]; a = im[..., 3]; lum = rgb @ np.array([0.299, 0.587, 0.114], np.float32)
    g = cv2.GaussianBlur(lum * a, (0, 0), 1.2)
    gx = cv2.Sobel(g, cv2.CV_32F, 1, 0, ksize=3); gy = cv2.Sobel(g, cv2.CV_32F, 0, 1, ksize=3)
    e = cv2.GaussianBlur(np.sqrt(gx * gx + gy * gy), (0, 0), 2.0); e = e / (np.percentile(e, 99.5) + 1e-6)
    return (np.clip(0.55 * np.clip(e, 0, 1) + 0.25 * lum * a + 0.2 * a, 0, 1) * 255).astype(np.uint8)
def _remap(img, dx, dy):
    h, w = img.shape[:2]; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    return cv2.remap(img, xx + dx, yy + dy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
def _flow(A, B, work=512, sigmas=(8.0, 4.0, 2.5), clampv=None):
    a = cv2.resize(A, (work, work), interpolation=cv2.INTER_AREA); b = cv2.resize(B, (work, work), interpolation=cv2.INTER_AREA)
    F = np.zeros((work, work, 2), np.float32); ga = _guide(a)
    for s in sigmas:  # coarse to fine: warp B by the flow so far, estimate what is left, compose
        bw = _remap(b, F[..., 0], F[..., 1])
        d = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM); d.setFinestScale(1)
        d.setVariationalRefinementIterations(8); d.setVariationalRefinementAlpha(40.0)
        f = cv2.GaussianBlur(d.calc(ga, _guide(bw), None), (0, 0), s)
        F = f + np.stack([_remap(F[..., 0], f[..., 0], f[..., 1]), _remap(F[..., 1], f[..., 0], f[..., 1])], -1)
        if clampv:
            m = np.linalg.norm(F, axis=-1, keepdims=True); F = F * np.minimum(1, clampv * work / np.maximum(m, 1e-6))
    return F / work
def _sdf(alpha, N=256, rng=0.06):
    a = (cv2.resize(alpha, (1024, 1024), interpolation=cv2.INTER_AREA) > 0.5).astype(np.uint8)
    sd = (cv2.distanceTransform(a, cv2.DIST_L2, 5) - cv2.distanceTransform(1 - a, cv2.DIST_L2, 5)) / 1024.0
    return np.clip(cv2.resize(sd, (N, N), interpolation=cv2.INTER_AREA) / (2 * rng) + 0.5, 0, 1)
def flowpair(name, A, B, clampv=0.08, N=256, late=False):
    """Writes packed/flow_<name>.png, 2N x N: left half flow A->B, right half B->A in RG (value/amp + 0.5),
    B = signed distance of each silhouette (range +-0.06). The shader warps both plates toward each other and
    uses the blended distance field for the edge, so the outline stays crisp instead of ghosting.
    Lower clampv (0.05) when a small part should move without dragging the body."""
    fab = _flow(A, B, clampv=clampv); fba = _flow(B, A, clampv=clampv)
    amp = float(max(np.abs(fab).max(), np.abs(fba).max())) * 2.1 + 1e-4
    enc = lambda f: np.clip(cv2.resize(f, (N, N), interpolation=cv2.INTER_AREA) / amp + 0.5, 0, 1)
    img = np.zeros((N, 2 * N, 3), np.float32); img[:, :N, :2] = enc(fab); img[:, N:, :2] = enc(fba)
    img[:, :N, 2] = _sdf(A[..., 3]); img[:, N:, 2] = _sdf(B[..., 3])
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGB').save(f'{OUT}/flow_{name}.png', optimize=True)
    M['flows'][name] = {'amp': round(amp, 5), **LATE[late]}; print(f'flow {name}: amp {amp:.3f}')
def morph_sheet(A, B, name, path, steps=(0.25, 0.5, 0.75)):
    """Preview of the mid frames; look at it before wiring the option. Ghost edges or torn details mean the pair
    needs better alignment, a lower clamp, or a different rig."""
    enc = np.asarray(Image.open(f'{OUT}/flow_{name}.png')).astype(np.float32) / 255; amp = M['flows'][name]['amp']
    S = 384; yy, xx = np.mgrid[0:S, 0:S].astype(np.float32); u = (xx + 0.5) / S; v = (yy + 0.5) / S
    def samp(t, uu, vv): h, w = t.shape[:2]; return cv2.remap(t, (uu * w - 0.5).astype(np.float32), (vv * h - 0.5).astype(np.float32), cv2.INTER_LINEAR, borderValue=0)
    fab = (samp(enc, u * 0.5, v)[..., :2] - 0.5) * amp; fba = (samp(enc, u * 0.5 + 0.5, v)[..., :2] - 0.5) * amp
    tiles = []
    for t in (0,) + tuple(steps) + (1,):
        f0 = -(1 - t) * t * fab + t * t * fba; f1 = (1 - t) * (1 - t) * fab - t * (1 - t) * fba
        a = samp(premul(A), u + f0[..., 0], v + f0[..., 1]); b = samp(premul(B), u + f1[..., 0], v + f1[..., 1])
        k = t * t * (3 - 2 * t); m = a * (1 - k) + b * k
        tiles.append(m[..., :3] + 0.88 * (1 - m[..., 3:4]))
    Image.fromarray((np.clip(np.concatenate(tiles, 1), 0, 1) * 255).astype(np.uint8)).save(path, quality=85)

def stretch_pair(short_name, long_name, A, B, flow_name=None):
    """A = short state, B = long state (already aligned). Finds the row where the body starts, stretches A's part
    above it to B's height and stores `squash` [row, factor] so the shader squashes it back for the short state.
    The growth is then exact geometry and the optional flow only cleans up small differences."""
    ax0, ay0, ax1, ay1 = bbox(A[..., 3]); bx0, by0, bx1, by1 = bbox(B[..., 3]); H = A.shape[0]
    wd = (A[..., 3] > 0.5).sum(1); yr = int(np.argmax(wd > 0.8 * wd.max())) - 6; sy = (yr - by0) / (yr - ay0)
    yy, xx = np.mgrid[0:H, 0:A.shape[1]].astype(np.float32)
    As = unpremul(cv2.remap(premul(A), xx, np.where(yy < yr, yr - (yr - yy) / sy, yy).astype(np.float32), cv2.INTER_LINEAR, borderValue=0))
    save(short_name, As); save(long_name, B)
    M['plates'][short_name]['squash'] = [round(yr / H, 4), round(float(sy), 4)]
    if flow_name: flowpair(flow_name, As, B, clampv=0.05)

def _largest(m):
    k, lab, st, _ = cv2.connectedComponentsWithStats(m.astype(np.uint8)); return lab == 1 + int(np.argmax(st[1:, 4]))
def _fill(m):
    h, w = m.shape; pad = cv2.copyMakeBorder(m.astype(np.uint8) * 255, 1, 1, 1, 1, cv2.BORDER_CONSTANT, value=0)
    cv2.floodFill(pad, np.zeros((h + 4, w + 4), np.uint8), (0, 0), 128); return m | (pad[1:-1, 1:-1] == 0)
def _over(top, bot):
    a = top[..., 3:4]; b = bot[..., 3:4]; oa = a + b * (1 - a)
    return np.concatenate([(top[..., :3] * a + bot[..., :3] * b * (1 - a)) / np.maximum(oa, 1e-5), oa], -1)
def flapset(name, C, mask_img, O, open_hinge, grow=7, hardware_box=None, cut=0):
    """C = closed product. mask_img = the same picture with the moving part painted flat magenta.
    O = the product generated with the part open. open_hinge = pixel row of the hinge line in O (read it off a
    gridded preview). Writes <name> (closed), <name>_flap (the part alone) and <name>_under (what shows once the
    part has lifted, taken from O and aligned to C below the hinge), plus the hinge line and flap extent.
    hardware_box (x0, y0, x1, y1 as fractions) adds a clasp that the mask missed to the flap."""
    h, w = C.shape[:2]; m = _fill(_largest(magenta(mask_img)))
    if hardware_box:
        x0, y0, x1, y1 = [int(v * (w if i % 2 == 0 else h)) for i, v in enumerate(hardware_box)]
        g = np.zeros_like(m); g[y0:y1, x0:x1] = gold(C)[y0:y1, x0:x1]; m = m | cv2.dilate(g.astype(np.uint8), np.ones((7, 7), np.uint8)).astype(bool)
    m = cv2.dilate(m.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1))).astype(bool)
    m = _fill(m) & (C[..., 3] > 0.03); soft = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.1)
    ys, xs = np.where(m); hinge = int(np.percentile(ys, 0.4)); tip = ys.max() + 1
    F = C.copy(); F[..., 3] *= soft
    ca = C[..., 3] > 0.5; oa = O[..., 3] > 0.5; cb = np.where(ca.any(1))[0].max() + 1; ob = np.where(oa.any(1))[0].max() + 1
    def ext(a, top, bot):
        cols = np.where(a[int(top + 0.35 * (bot - top)):bot].any(0))[0]; return cols.min(), cols.max() + 1
    cx0, cx1 = ext(ca, hinge, cb); ox0, ox1 = ext(oa, open_hinge, ob)
    sx = (cx1 - cx0) / (ox1 - ox0); sy = (cb - hinge) / (ob - open_hinge)
    A = np.array([[sx, 0, (cx0 + cx1) / 2 - sx * (ox0 + ox1) / 2], [0, sy, cb - sy * ob]], np.float32)
    Ow = unpremul(cv2.warpAffine(premul(O), A, (w, h), flags=cv2.INTER_AREA, borderValue=0))
    below = np.clip((np.arange(h, dtype=np.float32)[:, None] - (hinge + cut)) / 2.0, 0, 1)
    U = Ow.copy(); U[..., 3] *= below; top = C.copy(); top[..., 3] *= (1 - soft) * (1 - below); U = _over(top, U)
    save(name, C); save(name + '_flap', F); save(name + '_under', U)
    M['flaps'][name] = {'hinge': round(hinge / h, 4), 'tip': round(tip / h, 4), 'left': round(xs.min() / w, 4), 'right': round((xs.max() + 1) / w, 4)}
    print(f'flap {name}: hinge row {hinge}, tip row {tip}, scale {sx:.3f} x {sy:.3f}')

def rings(name, C, ymax):
    """Finds the two gold strap rings above row fraction ymax: [x, y, height] each, where the strap anchors."""
    g = gold(C); g[int(ymax * C.shape[0]):] = False
    k, lab, st, cen = cv2.connectedComponentsWithStats(cv2.dilate(g.astype(np.uint8), np.ones((5, 5), np.uint8)))
    idx = sorted(sorted(range(1, k), key=lambda i: -st[i, 4])[:2], key=lambda i: cen[i, 0])
    M['rings'][name] = [[round(float(cen[i, 0]) / C.shape[1], 4), round(float(cen[i, 1]) / C.shape[0], 4), round(float(st[i, 3]) / C.shape[0], 4)] for i in idx]
def strip(name, src, count, out_w=512, pad=0.12, blend=0):
    """Cuts a seamlessly tiling strip from a picture of a straight horizontal strap or chain. count = how many
    repeats (stitches, links) one tile holds; blend > 0 cross-fades the seam for materials without a hard repeat."""
    S = rd(src); a = S[..., 3]; rows = np.where((a > 0.5).mean(1) > 0.3)[0]; y0, y1 = rows.min(), rows.max() + 1; bh = y1 - y0
    lum = (S[y0:y1][..., :3].mean(2) * S[y0:y1][..., 3]).mean(0); s = lum[200:-56] - lum[200:-56].mean()
    ac = np.correlate(s, s, 'full')[len(s) - 1:]; ac /= ac[0]; lo, hi = int(bh * 0.08), int(bh * 1.6)
    p = lo + int(np.argmax(ac[lo:hi])); best = p
    for k in range(6, 14):
        win = range(max(lo, k * p - 6), min(len(ac) - 1, k * p + 7))
        if len(win) == 0: break
        best = max(win, key=lambda i: ac[i]) / k
    L = best * count; x0 = (S.shape[1] - L) / 2; mg = int(bh * pad); crop = premul(S[max(0, y0 - mg):y1 + mg])
    out_h = int(round(out_w * crop.shape[0] / L / 4) * 4)
    def cut(shift):
        A = np.array([[L / out_w, 0, x0 + shift], [0, crop.shape[0] / out_h, 0]], np.float32)
        return cv2.warpAffine(crop, A, (out_w, out_h), flags=cv2.INTER_AREA | cv2.WARP_INVERSE_MAP, borderValue=0)
    T = cut(0)
    if blend:
        k = np.clip(np.arange(out_w) / blend, 0, 1)[None, :, None]; k2 = np.clip((out_w - 1 - np.arange(out_w)) / blend, 0, 1)[None, :, None]
        T = T * np.minimum(k * 0.5 + 0.5, k2 * 0.5 + 0.5) + cut(L) * (0.5 - 0.5 * k) + cut(-L) * (0.5 - 0.5 * k2)
    save(name, unpremul(T), group='strips', extra={'tile': round(out_w / out_h, 4), 'band': round(bh / crop.shape[0], 4)})

def grid_sheet(names, path, cell=512, step=0.1):
    """Plates on grey with a labelled grid: read hinge rows, hook points and pivots off this instead of guessing."""
    tiles = []
    for n in names:
        im = cv2.resize(rd(n), (cell, cell), interpolation=cv2.INTER_AREA); t = im[..., :3] * im[..., 3:4] + 0.86 * (1 - im[..., 3:4])
        t = (t * 255).astype(np.uint8).copy()
        for i in range(1, int(round(1 / step))):
            p = int(i * step * cell); cv2.line(t, (p, 0), (p, cell), (255, 60, 60), 1); cv2.line(t, (0, p), (cell, p), (255, 60, 60), 1)
            cv2.putText(t, f'{i * step:.1f}', (p + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 0), 1); cv2.putText(t, f'{i * step:.1f}', (2, p - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.35, (0, 0, 0), 1)
        cv2.putText(t, n, (6, cell - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 0), 1); tiles.append(t)
    Image.fromarray(np.concatenate(tiles, 1)).save(path, quality=85)

def shape(name, rgb, size=None, q=88, late=False):
    """Stores a relief picture (see shapekit.bake) for the plate or turn sheet of the same name."""
    pil = Image.fromarray(rgb, 'RGB')
    if size: pil = pil.resize(size, Image.LANCZOS)
    pil.save(f'{OUT}/shape_{name}.webp', 'WEBP', quality=q, method=6); M['shapes'][name] = {'w': pil.size[0], 'h': pil.size[1], **LATE[late]}

def head(name, sheet, box, q=90, late=False):
    """Stores the enlarged head boxes of a turn sheet; box is where they sit in a cell, as fractions."""
    Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(f'{OUT}/head_{name}.webp', 'WEBP', quality=q, method=6, exact=True)
    M['heads'][name] = {'box': box, **LATE[late]}

def drop(group, name):
    """Forgets one packed picture and deletes its file."""
    prefix = {'plates': '', 'flows': 'flow_', 'turns': 'turn_', 'shapes': 'shape_', 'heads': 'head_'}[group]
    for ext in ('webp', 'png'):
        f = f'{OUT}/{prefix}{name}.{ext}'
        if os.path.exists(f): os.remove(f)
    M[group].pop(name, None)

def _uri(f):
    return ('data:image/webp;base64,' if f.endswith('.webp') else 'data:image/png;base64,') + base64.b64encode(open(f'{OUT}/{f}', 'rb').read()).decode()
PICTURES = (('plates', '', 'webp'), ('flows', 'flow_', 'png'), ('turns', 'turn_', 'webp'), ('shapes', 'shape_', 'webp'), ('heads', 'head_', 'webp'))
FIELDS = {'plates': ('w', 'h', 'box', 'refP', 'refM', 'squash', 'zone', 'seat', 'chin'), 'flows': ('amp',), 'turns': ('w', 'h', 'cols', 'rows', 'zone', 'collar'),
          'shapes': ('w', 'h'), 'heads': ('box',)}
def inline(dst):
    """Writes assets.js and, beside it, assets.late.js: the pictures marked late, which the page fetches after it shows."""
    later = {g.upper(): {} for g, _, _ in PICTURES}
    def entry(group, prefix, ext, k, p):
        e = ', '.join(f'{x}: {json.dumps(p[x])}' for x in FIELDS[group] if x in p)
        if not p.get('late'): return f'  {k}: {{ {e}, url: "{_uri(f"{prefix}{k}.{ext}")}" }},'
        later[group.upper()][k] = _uri(f'{prefix}{k}.{ext}'); return f'  {k}: {{ {e}, url: late("{group.upper()}", "{k}") }},'
    L = ['// Generated: every picture is carried inline so the canvas can read its pixels.', '',
         'let later;', 'const warm = () => (later ??= import("./assets.late"));', 'const late = (group, name) => () => warm().then((urls) => urls[group][name]);']
    for group, prefix, ext in PICTURES[:2]:
        L += ['', f'export const {group.upper()} = {{'] + [entry(group, prefix, ext, k, p) for k, p in M[group].items()] + ['};']
    L += ['', 'export const STRIPS = {']
    for k, p in M['strips'].items():
        e = [f'tile: {p["tile"]}', f'band: {p["band"]}'] + [f'{x}: {json.dumps(p[x])}' for x in ('refP', 'refM') if x in p]
        L.append(f'  {k.replace("strip_", "")}: {{ {", ".join(e)}, url: "{_uri(k + ".webp")}" }},')
    L += ['};']
    for group, prefix, ext in PICTURES[2:]:
        L += ['', f'export const {group.upper()} = {{'] + [entry(group, prefix, ext, k, p) for k, p in M[group].items()] + ['};']
    L += ['', 'export const FLAPS = ' + json.dumps(M['flaps']) + ';', 'export const RINGS = ' + json.dumps(M['rings']) + ';']
    open(dst, 'w').write('\n'.join(L) + '\n')
    side = dst[:-3] + '.late.js'
    open(side, 'w').write('// Generated: the pictures the page fetches after it shows.\n\n' + '\n\n'.join(
        f'export const {group} = {{\n' + '\n'.join(f'  {k}: "{url}",' for k, url in urls.items()) + '\n};' for group, urls in later.items()) + '\n')
    print('assets.js', round(os.path.getsize(dst) / 1e6, 2), 'MB, assets.late.js', round(os.path.getsize(side) / 1e6, 2), 'MB')
def unpack(src):
    txt = open(src).read(); side = src[:-3] + '.late.js'; held = open(side).read() if os.path.exists(side) else ''
    block = lambda n, t=txt: re.search(r'export const ' + n + r' = \{\n(.*?)\n\};', t, re.S).group(1)
    line = re.compile(r'^\s*(\w+): \{ (.*), url: (?:"data:image/\w+;base64,([^"]+)"|late\("\w+", "\w+"\)) \},$', re.M)
    def fields(s): return json.loads('{' + re.sub(r'(\w+):', r'"\1":', s) + '}')
    for group, prefix, ext in PICTURES:
        if f'export const {group.upper()}' not in txt: continue
        late = dict(re.findall(r'^\s*(\w+): "data:image/\w+;base64,([^"]+)",$', block(group.upper(), held), re.M)) if held else {}
        for k, f, b64 in line.findall(block(group.upper())):
            open(f'{OUT}/{prefix}{k}.{ext}', 'wb').write(base64.b64decode(b64 or late[k])); M[group][k] = {**fields(f), **LATE[not b64]}
    for k, f, b64 in line.findall(block('STRIPS')):
        open(f'{OUT}/strip_{k}.webp', 'wb').write(base64.b64decode(b64)); im = Image.open(f'{OUT}/strip_{k}.webp'); M['strips']['strip_' + k] = {'w': im.size[0], 'h': im.size[1], **fields(f)}
    M['flaps'] = json.loads(re.search(r'export const FLAPS = (.*);', txt).group(1)); M['rings'] = json.loads(re.search(r'export const RINGS = (.*);', txt).group(1))
    done(); print({g: len(M[g]) for g in GROUPS})

if __name__ == '__main__':
    {'unpack': unpack, 'inline': inline}[sys.argv[1]](sys.argv[2])

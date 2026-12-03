"""Builds one runway look from a folder of pictures and a small look.json, then repacks the showroom.

  python tools/buildlook.py <look folder> [--work DIR] [--dry] [--poses]

Folder: look.json, front.png, turn_a.png (45, 90, 135, 180), turn_b.png (225, 270, 315).
Every option value after the first adds <key>_<value>_front.png, <key>_<value>_turn_a.png and <key>_<value>_turn_b.png.
look.json lists up to 5 options: {key, label, values: [[id, label, price add], ...], kind, marks}. The first value is
what front.png shows. kind hem, doors or zip moves the part and takes two values; anything else is a morph (the
default) with up to 4 values. marks are optional overrides, except for zip, which needs centre, teeth and travel.
look.json may list up to 8 poses: [[id, label], ...]; each adds pose_<id>_front.png, the same look in another stance.
A pose that reaches past the plate takes a third item, {"wide": true}; {"scale": 0.99} pins its size when the face misleads.
--poses rebuilds only the poses of a look that was built before.
look.json may name a model (a folder under model/) and, as "of", the look this one recasts with that model.
The work folder holds model/<id>/{base,turn_a,turn_b}.png, models/ and pack/. Exit code 1 when the gate fails.
"""
import argparse, itertools, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
ap = argparse.ArgumentParser()
ap.add_argument('look'); ap.add_argument('--work', default=os.path.join(REPO, '..', 'fashion-study')); ap.add_argument('--dry', action='store_true'); ap.add_argument('--poses', action='store_true')
args = ap.parse_args()
LOOK, WORK = os.path.abspath(args.look), os.path.abspath(args.work)
os.environ.setdefault('LOOKKIT_MODELS', os.path.join(WORK, 'models'))
sys.path.insert(0, HERE)
os.chdir(os.path.join(WORK, 'pack'))

import numpy as np, cv2
from PIL import Image
import lookkit, turnkit, partkit, showkit, shapekit

GATE = {'face': 0.95, 'head_diff': 1.0, 'turn_match': 0.7, 'turn_head_diff': 1.0, 'outside': 0.001, 'axis_drift': 14.0, 'halo': 120, 'haze': 0.1}
MOST = {'options': 5, 'values': 4, 'poses': 8}
POSE_REACH = 0.16
WIDE = {'size': (1792, 1920), 'at': (384, 384), 'rise': 6}
MOVES = ('hem', 'doors', 'zip')
ZIP = {'gap': 0.045, 'reach': 0.16, 'notch': 0.07}
DOORS = {'depth': 0.22}
HEM_RISE = 0.16
COLLAR_ROWS = 0.2
SEAM_EASE = 0.1
SEAM_HOLD = 0.05
SEAM_REACH = 0.08
WORD = re.compile(r'^[a-z][a-z0-9]*$')
SKIN, CLOTHES = (turnkit.BODY, turnkit.FACE), turnkit.CLOTHES
MODEL = 'atelier-01'
CELL = (turnkit.W, turnkit.H)
disc = partkit.disc

def path(name): return os.path.join(LOOK, name)
def mask_plate(m):
    out = np.zeros(m.shape + (4,), np.float32); out[..., :3] = 1; out[..., 3] = m; return out

def changed_rows(front, raw, base):
    """Rows an option changes: lay its picture over the look by the whole body and read where the two differ."""
    height = front.shape[0]
    try: fitted, _ = lookkit.lock(raw, base, front, (lookkit.CHIN + 14, lookkit.FLOOR - 20))
    except cv2.error: sys.exit('could not lay the option picture over the look; add marks.rows to look.json')
    d = cv2.GaussianBlur(np.abs(partkit.premul(front) - partkit.premul(fitted)).max(-1), (0, 0), 3)
    body = np.maximum((front[..., 3] > 0.3).sum(1), (fitted[..., 3] > 0.3).sum(1))
    share = (d > 0.12).sum(1) / np.maximum(body, 40); share[: lookkit.CHIN] = 0
    on = (share > 0.22).astype(np.uint8)[:, None]
    on = cv2.morphologyEx(cv2.morphologyEx(on, cv2.MORPH_CLOSE, np.ones((int(0.05 * height), 1), np.uint8)), cv2.MORPH_OPEN, np.ones((int(0.02 * height), 1), np.uint8))[:, 0]
    edges = np.flatnonzero(np.diff(np.concatenate([[0], on, [0]])))
    runs = list(zip(edges[::2], edges[1::2]))
    if not runs: sys.exit('the option picture does not differ from the look')
    a, b = max(runs, key=lambda r: share[r[0]:r[1]].sum())
    return [round(max(a / height - 0.01, lookkit.CHIN / height), 3), round(min(b / height + 0.01, 1.0), 3)]

def steady_rows(zone, height):
    above = (lookkit.CHIN + 14, int(zone[0] * height) - 20)
    below = (int(zone[1] * height) + 20, lookkit.FLOOR - 20)
    rows = max((above, below), key=lambda r: r[1] - r[0])
    if rows[1] - rows[0] < 150: sys.exit('the option changes the whole outfit; build it as its own look')
    return rows

def toned(im, like, rows, skin, chin):
    """Brings the cloth of a second picture to the tone of the first, read on rows both pictures share."""
    def cloth(p):
        band = p[rows[0]:rows[1]]; sel = (band[..., 3] > 0.9) & (skin(p)[rows[0]:rows[1]] < 0.3)
        return np.median(lookkit.s2l(band[..., :3][sel]), 0) if sel.sum() > 500 else None
    a, b = cloth(like), cloth(im)
    if a is None or b is None: return im
    keep = skin(im)[..., None].copy(); keep[:chin] = 1
    out = im.copy(); out[..., :3] = lookkit.l2s(lookkit.s2l(im[..., :3]) * np.power(np.clip(a / np.maximum(b, 1e-4), 0.7, 1.4)[None, None], 1 - keep)); return out

def hem_row(cat, top):
    height = cat.shape[0]; wide = (cat == CLOTHES).sum(1).astype(np.float32); t = int(top * height)
    rows = np.where(wide[t:] < 0.4 * np.median(wide[t:t + int(0.1 * height)]))[0]
    return (t + int(rows[0])) / height

def hem_top(cat, alpha, short):
    """Where the piece that gets shorter starts: its own waistline when skin shows above it, else a little above the short hem."""
    height = cat.shape[0]; cover = (cat == CLOTHES).sum(1) / np.maximum((alpha > 0.3).sum(1), 1)
    row = int(short * height) - int(0.02 * height)
    while row > lookkit.CHIN and cover[row] > 0.5: row -= 1
    return round(max(row / height + 0.01, short - HEM_RISE), 3)

def hem(front, alt, marks, rows):
    ca, cb = turnkit.classes(front), turnkit.classes(alt); height = ca.shape[0]
    top = marks.get('top') or hem_top(ca, front[..., 3], rows[0])
    low, short = hem_row(ca, top), hem_row(cb, top)
    m = ((ca == CLOTHES) & (front[..., 3] > 0.3)).astype(np.uint8)
    m[: int(top * height)] = 0; m[int(low * height) + 2:] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, disc(2))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    m = np.isin(lab, [i for i in range(1, n) if st[i, cv2.CC_STAT_AREA] > 4000]).astype(np.uint8)
    grown = cv2.dilate(m, disc(3)) & (front[..., 3] > 0.02).astype(np.uint8)
    grown[: int(top * height)] = 0; grown[int(low * height) + 2:] = 0
    grown[cv2.dilate(np.isin(ca, SKIN).astype(np.uint8), disc(1)) > 0] = 0
    return (grown | m).astype(np.float32), {'kind': 'hem', 'top': top, 'long': round(low, 4), 'short': round(short, 4)}

def doors(front, alt, marks):
    ca = turnkit.classes(front); height, width = ca.shape
    d = np.abs(cv2.GaussianBlur(partkit.premul(front), (0, 0), 7) - cv2.GaussianBlur(partkit.premul(alt), (0, 0), 7)).max(-1)
    m = ((d > 0.12) & (ca == CLOTHES) & (front[..., 3] > 0.3)).astype(np.uint8)
    m = cv2.morphologyEx(cv2.morphologyEx(m, cv2.MORPH_CLOSE, disc(6)), cv2.MORPH_OPEN, disc(3))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    m = (lab == 1 + int(np.argmax(st[1:, cv2.CC_STAT_AREA]))).astype(np.uint8)
    outline, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); filled = np.zeros_like(m); cv2.drawContours(filled, outline, -1, 1, -1)
    skin = np.isin(ca, SKIN).astype(np.uint8); solid = (front[..., 3] > 0.02).astype(np.uint8)
    m = filled & solid & (1 - skin)
    m = (cv2.dilate(m, disc(2)) & solid & (1 - cv2.dilate(skin, disc(1)))) | m
    ys, xs = np.where(m > 0)
    motion = {'kind': 'doors', 'centre': round(float((xs.min() + xs.max() + 1) / 2 / width), 4), 'half': round(float((xs.max() + 1 - xs.min()) / 2 / width), 3),
              'pivot': round(float((ys.min() + ys.max()) / 2 / height), 2), **DOORS, **{k: marks[k] for k in ('half', 'pivot', 'depth') if k in marks}}
    return m.astype(np.float32), motion

def tidy(view):
    core = cv2.dilate((view[..., 3] > 0.95).astype(np.uint8), disc(3))
    out = view.copy(); out[..., 3] *= core; out[out[..., 3] == 0] = 0; return out

def cells(sheet): return [sheet[(i // 4) * turnkit.H:(i // 4 + 1) * turnkit.H, (i % 4) * turnkit.W:(i % 4 + 1) * turnkit.W] for i in range(8)]
def tiled(parts): return np.concatenate([np.concatenate(parts[:4], 1), np.concatenate(parts[4:], 1)], 0)

def axes(sheet):
    out = []
    for a in [c[..., 3] for c in cells(sheet)]:
        head = a[: int(0.14 * turnkit.H)] > 0.1; out.append(float((head.sum(0) * np.arange(turnkit.W)).sum() / max(head.sum(), 1)))
    return out

def measure(sheet, home):
    """How far the head wanders between neighbouring views, beyond what the model's own turn does, and the worst halo."""
    alphas = [c[..., 3] for c in cells(sheet)]; off = [a - b for a, b in zip(axes(sheet), home)]
    halo = [int(((a > 0.05) & (a < 0.95) & (cv2.dilate((a > 0.95).astype(np.uint8), disc(3)) == 0)).sum()) for a in alphas]
    return {'axis_drift': round(max(abs(off[i] - off[(i + 1) % 8]) for i in range(8)), 2), 'halo': max(halo)}

def band_of(cover):
    """The rows an option really occupies, as fractions: slivers along the outline do not count."""
    bulk = cv2.morphologyEx(cover, cv2.MORPH_OPEN, disc(int(0.03 * cover.shape[1]))); ys = np.where(bulk.any(1))[0]
    return ys.min() / cover.shape[0] - 0.02, (ys.max() + 1) / cover.shape[0] + 0.02

def edges_of(band, like):
    """Band edges for one turned view, in rows: slid off the hands where that is close, None where the band runs off the body."""
    skin = np.isin(turnkit.classes(like), SKIN).sum(1); reach = int(SEAM_REACH * turnkit.H)
    def edge(row, away):
        if not on_body(row, turnkit.H): return None
        return min((row + away * i for i in range(reach)), key=lambda r: skin[max(0, r - 6):r + 7].sum())
    return edge(int(band[0] * turnkit.H), -1), edge(int(band[1] * turnkit.H), 1)

def band_mask(edges):
    rows = np.arange(turnkit.H, dtype=np.float32); top, low = edges
    return (np.clip((rows - top) / 6 + 0.5, 0, 1) if top else 1) * (np.clip((low - rows) / 6 + 0.5, 0, 1) if low else 1) * np.ones(turnkit.H, np.float32)

def eased(view, like, edges):
    """Widens or narrows a second picture around its (top, low) seam rows until its outline meets the first one there."""
    height, width = view.shape[:2]; rows = np.arange(height, dtype=np.float32); near = 6 * height // turnkit.H
    def span(im, row):
        xs = np.where((im[max(0, row - near):row + near + 1, :, 3] > 0.5).any(0))[0]
        return (float(xs.min()), float(xs.max() + 1)) if len(xs) > 8 else None
    scale, shift = np.ones(height, np.float32), np.zeros(height, np.float32)
    for row, inward in zip(edges, (1, -1)):
        a, b = (span(view, row), span(like, row)) if row else (None, None)
        if not a or not b: continue
        depth = (rows - row) * inward / height
        w = np.clip(1 - np.where(depth > 0, depth - SEAM_HOLD, -depth) / SEAM_EASE, 0, 1); w = w * w * (3 - 2 * w)
        k = (a[1] - a[0]) / (b[1] - b[0])
        scale += (k - 1) * w; shift += (a[0] - k * b[0]) * w
    xx = np.arange(width, dtype=np.float32)[None, :] * scale[:, None] + shift[:, None]
    return cv2.remap(partkit.premul(view), xx, np.repeat(rows[:, None], width, 1), cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)

def banded(view, like, edges):
    """Keeps a turned option view inside its band and the look everywhere else."""
    m = band_mask(edges)[:, None, None]
    return partkit.unpremul(partkit.premul(like) * (1 - m) + eased(view, like, edges) * m)

def haze(view):
    """How much of a cutout is soft matte lying away from its solid body, as a share of the figure: a backdrop glow."""
    a = view[..., 3]; far = cv2.dilate((a > 0.95).astype(np.uint8), disc(3)) == 0
    return round(float(((a > 0.05) & (a < 0.95) & far).sum() / max((a > 0.5).sum(), 1)), 4)

def on_body(row, height): return row if 0.18 * height < row < 0.93 * height else None

def turned(prefix, front, ref, home, like=None, rows=None, band=None):
    views, rep = turnkit.turn(path(prefix + 'turn_a.png'), path(prefix + 'turn_b.png'), ref)
    views = {a: tidy(v) for a, v in views.items()}; edges = {}
    for a in views if like else ():
        lab = cv2.cvtColor((lookkit.l2s(ref[a]['tone'])[None, None] * 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)[0, 0]
        views[a] = toned(views[a], like[a], rows, lambda p: turnkit.skin_weight(p, lab), ref[a]['chin'] + 2)
        if band: edges[a] = edges_of(band, like[a]); views[a] = banded(views[a], like[a], edges[a])
    sheet = turnkit.atlas(front, views)
    return sheet, views, edges, {'views': rep, **measure(sheet, home)}, turnkit.crisp_sheet(views, ref, rep)

def zone_plate(cover):
    return mask_plate(cv2.GaussianBlur(cv2.dilate(cover, disc(4)).astype(np.float32), (0, 0), 2))

def turn_zone(front_zone, edges):
    """The zone of a whole turn sheet: the front cell keeps the front zone, every turned cell its own band."""
    strips = [np.repeat(band_mask(edges[a])[:, None], turnkit.W, 1) for a in turnkit.ANGLES]
    return mask_plate(tiled([cv2.resize(front_zone[..., 3], CELL, interpolation=cv2.INTER_AREA)] + strips))

def pack_turn(name, sheet, more, late):
    im = Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    im.save(f'{showkit.OUT}/turn_{name}.webp', 'WEBP', quality=82, method=6, exact=True)
    showkit.M['turns'][name] = {'w': im.size[0], 'h': im.size[1], 'cols': 4, 'rows': 2, **more, **showkit.LATE[late]}
    relief = tiled([shapekit.bake(c, turnkit.TOP + 0.13) for c in cells(sheet)])
    showkit.shape(f'turn_{name}', relief, size=(relief.shape[1] // 2, relief.shape[0] // 2), late=late)

def faces(im):
    """The clearest face in a picture, looked for at three sizes: a pose can carry it small, tilted or off centre."""
    bgr = lookkit.on_white(im); found = []
    for k in (1.0, 0.5, 1.5):
        b = cv2.resize(bgr, None, fx=k, fy=k) if k != 1 else bgr
        _, f = cv2.FaceDetectorYN.create(f'{lookkit.MODELS}/face_detection_yunet.onnx', '', (b.shape[1], b.shape[0]), 0.6, 0.3, 50).detect(b)
        if f is not None: found.append(f[np.argmax(f[:, 2] * f[:, 3])] / np.array([k] * 14 + [1]))
    if not found: sys.exit('no face found in a pose picture')
    return max(found, key=lambda f: f[14])

def sole(im): return int(np.where((im[..., 3] > 0.5).sum(1) > 3)[0].max())

def wide(front, raw, scale=None):
    """A pose on a wider plate: brought to the standing figure's size by her face, her eyes over the standing eyes,
    her lowest foot on the standing floor line. Returns the plate and how it sits against a standing plate."""
    (w, h), (ox, oy) = WIDE['size'], WIDE['at']; fb, fp = faces(front), faces(raw)
    eyes = lambda f: np.array([(f[4] + f[6]) / 2, (f[5] + f[7]) / 2]); apart = lambda f: np.hypot(f[4] - f[6], f[5] - f[7])
    floor, low = sole(front), sole(raw); eb, ep = eyes(fb), eyes(fp)
    s = scale or min((apart(fb) / apart(fp) + np.sqrt(fb[2] * fb[3] / (fp[2] * fp[3]))) / 2, (floor - eb[1] + WIDE['rise']) / (low - ep[1]))
    A = np.array([[s, 0, ox + eb[0] - ep[0] * s], [0, s, oy + floor - low * s]], np.float32)
    plate = partkit.unpremul(cv2.warpAffine(partkit.premul(raw), A, (w, h), flags=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC, borderValue=0))
    chin = (A[1, 2] + s * (fp[1] + fp[3]) + 3) / h
    seat = [round(max(w, h) / max(front.shape[:2]), 4), round((ox + turnkit.PU * front.shape[1]) / w, 4), round((oy + turnkit.SOLE * front.shape[0]) / h, 5)]
    return plate, {'seat': seat, 'chin': round(float(chin), 4)}, {'scale': round(float(s), 3), 'cut': bool((raw[[0, -1], :, 3] > 0.5).any() or (raw[:, [0, -1], 3] > 0.5).any())}

def stances(spec, name, front, base):
    """Every pose of a look: plates, the flows that carry the plain ones, how the wide ones sit, and the book entries."""
    plates, flows, seats, report, entries = {}, [], {}, {'fronts': {}, 'poses': {}}, []
    for pose, label, *more in spec['poses']:
        stance = f'{name}_pose_{pose}'; how = more[0] if more else {}; raw = lookkit.rd(path(f'pose_{pose}_front.png'))
        if how.get('wide'):
            plates[stance], seats[stance], report['poses'][stance] = wide(front, tidy(raw), how.get('scale'))
            report['poses'][stance]['haze'] = haze(raw)
        else:
            plates[stance], report['fronts'][stance] = lookkit.lock(raw, base); flows.append((stance, front, plates[stance], POSE_REACH))
        entries.append({'id': pose, 'label': label, 'plate': stance, 'flow': None if how.get('wide') else stance})
    return plates, flows, seats, report, entries

def pack_plates(plates, extra, seats, late):
    for key, im in plates.items():
        seat = seats.get(key)
        showkit.save(key, im, q=90 if seat else 86, extra={**extra.get(key, {}), **(seat or {})}, late=late or bool(seat))
        relief = cv2.resize(partkit.premul(im), (im.shape[1] // 2, im.shape[0] // 2), interpolation=cv2.INTER_AREA)
        showkit.shape(key, shapekit.bake(partkit.unpremul(relief), seat['chin'] if seat else lookkit.CHIN / im.shape[0]), late=late or bool(seat))

def book(look, change):
    file = os.path.join(REPO, 'src', 'show', 'looks.json'); data = json.load(open(file))
    at = next((i for i, l in enumerate(data['looks']) if l['id'] == look), None)
    entry = change(data['looks'][at] if at is not None else None)
    if at is None: data['looks'].append(entry)
    else: data['looks'][at] = entry
    open(file, 'w').write(json.dumps(data, indent=2) + '\n')

def recast(spec):
    """True when the look wears a model other than the house model: its pictures then load after the first page."""
    return spec.get('model', MODEL) != json.load(open(os.path.join(REPO, 'src', 'show', 'looks.json')))['model']['id']

def repose(spec):
    look = spec['id']; name = f'look_{look}'
    if not os.path.exists(path(f'built/{name}.png')): sys.exit('build the look once before --poses')
    base = lookkit.rd(os.path.join(WORK, 'model', spec.get('model', MODEL), 'base.png')); front = lookkit.rd(path(f'built/{name}.png'))
    plates, flows, seats, report, entries = stances(spec, name, front, base)
    bad = [f'{state} face lock {r["after"]} / {r["head_diff"]}' for state, r in report['fronts'].items() if not r['pass']]
    bad += [f'{state} glows around the figure ({r["haze"]}): cut it out again' for state, r in report['poses'].items() if r['haze'] > GATE['haze']]
    print(json.dumps({'look': look, 'poses': report['poses'], 'failed': bad}))
    if bad or args.dry: sys.exit(1 if bad else 0)
    posed = lambda n: n.startswith(f'{name}_pose_')
    for group in ('plates', 'flows', 'shapes'):
        for n in [n for n in showkit.M[group] if posed(n)]: showkit.drop(group, n)
    os.makedirs(path('built'), exist_ok=True)
    for key, im in plates.items(): lookkit.wr(path(f'built/{key}.png'), im)
    late = recast(spec); pack_plates(plates, {}, seats, late)
    for key, a, b, reach in flows: showkit.flowpair(key, a, b, clampv=reach, late=late)
    showkit.done(); showkit.inline(os.path.join(REPO, 'src', 'show', 'assets.js'))
    book(look, lambda entry: {**entry, 'poses': entries})

def forget(look):
    mine = lambda name: name == f'look_{look}' or name.startswith(f'look_{look}_') or name == f'mask_{look}'
    for group in ('plates', 'flows', 'turns', 'heads'):
        for name in [n for n in showkit.M[group] if mine(n)]: showkit.drop(group, name)
    for name in [n for n in showkit.M['shapes'] if mine(n[5:] if n.startswith('turn_') else n)]: showkit.drop('shapes', name)

def read_spec():
    spec = json.load(open(path('look.json'))); options = spec.setdefault('options', [])
    if not WORD.match(spec['id']): sys.exit('the look id must be lower case letters and digits')
    if len(options) > MOST['options']: sys.exit(f'a look takes at most {MOST["options"]} options')
    for o in options:
        o.setdefault('kind', 'morph'); o.setdefault('marks', {}); ids = [v[0] for v in o['values']]
        if not all(WORD.match(w) for w in [o['key']] + ids): sys.exit(f'option {o["key"]}: keys and value ids must be lower case letters and digits')
        if o['kind'] in MOVES and len(ids) != 2: sys.exit(f'option {o["key"]}: {o["kind"]} takes exactly two values')
        if o['kind'] not in MOVES + ('morph',): sys.exit(f'option {o["key"]}: unknown kind {o["kind"]}')
        if not 2 <= len(ids) <= MOST['values']: sys.exit(f'option {o["key"]}: 2 to {MOST["values"]} values')
        if o['kind'] == 'zip' and not all(k in o['marks'] for k in ('rows', 'centre', 'teeth', 'travel')): sys.exit(f'option {o["key"]}: a zip needs marks rows, centre, teeth and travel')
    poses = spec.setdefault('poses', [])
    if len(poses) > MOST['poses'] or not all(WORD.match(p[0]) for p in poses): sys.exit(f'a look takes at most {MOST["poses"]} poses with lower case ids')
    if spec.get('of') and not WORD.match(spec['of']): sys.exit('"of" must be the id of another look')
    return spec

def check(report):
    bad = []
    def need(ok, what):
        if not ok: bad.append(what)
    for state, r in report['fronts'].items():
        need(r['after'] >= GATE['face'] and r['head_diff'] <= GATE['head_diff'] and r['blue_in_head'] == 0, f'{state} face lock {r["after"]} / {r["head_diff"]}')
    for state, z in report['zones'].items(): need(z['outside'] <= GATE['outside'], f'{state} leaks outside its zone ({z["outside"]})')
    for name, t in report['turns'].items():
        for angle, v in t['views'].items():
            need(v['match'] >= GATE['turn_match'] and v['head_diff'] <= GATE['turn_head_diff'], f'{name} {angle} head {v["match"]} / {v["head_diff"]}')
        need(t['axis_drift'] <= GATE['axis_drift'], f'{name} axis drifts {t["axis_drift"]} px between views')
        need(t['halo'] <= GATE['halo'], f'{name} halo {t["halo"]} px')
    for state, r in report.get('poses', {}).items(): need(r['haze'] <= GATE['haze'], f'{state} glows around the figure ({r["haze"]}): cut it out again')
    return bad

def main():
    spec = read_spec(); look = spec['id']; name = f'look_{look}'
    if args.poses: return repose(spec)
    model = os.path.join(WORK, 'model', spec.get('model', MODEL))
    base = lookkit.rd(os.path.join(model, 'base.png'))
    ref = turnkit.reference(os.path.join(model, 'turn_a.png'), os.path.join(model, 'turn_b.png'))
    front, locked = lookkit.lock(lookkit.rd(path('front.png')), base)
    home = axes(turnkit.atlas(base, {a: ref[a]['im'] for a in turnkit.ANGLES}))
    report = {'fronts': {name: locked}, 'zones': {}, 'turns': {}}
    plates, sheets, masks, zones, flows, extra, heads, notes = {name: front}, {}, {}, {}, [], {}, {}, {}
    sheets[name], views, _, report['turns'][name], heads[name] = turned('', front, ref, home)
    layered = sum(len(o['values']) - 1 for o in spec['options']) > 1
    entry = {k: spec[k] for k in ('id', 'name', 'short', 'line', 'price', 'model', 'of') if k in spec}
    entry.update({'dye': spec['dye']} if spec.get('dye') else {'paper': spec['paper'], 'cards': spec['cards']}, plate=name, turn=name, options=[])
    for o in spec['options']:
        key, marks, worn = o['key'], o['marks'], {o['values'][0][0]: front}; span = []
        part = {'key': key, 'label': o['label'], 'values': o['values'], 'plates': {}, 'turns': {}}
        for value in [v[0] for v in o['values'][1:]]:
            other = f'{name}_{key}_{value}'; raw = lookkit.rd(path(f'{key}_{value}_front.png'))
            rows = marks.get('rows') or changed_rows(front, raw, base)
            steady = steady_rows(rows, front.shape[0])
            fitted, report['fronts'][other] = lookkit.lock(raw, base, front, steady)
            fitted = toned(fitted, front, steady, lookkit.skin_weight, lookkit.CHIN)
            fitted = partkit.unpremul(eased(fitted, front, [on_body(int(r * front.shape[0]), front.shape[0]) for r in rows]))
            alt, cover, report['zones'][other] = partkit.split(front, fitted, rows)
            report['zones'][other]['rows'] = rows; ys = np.where(cover.any(1))[0]; span += [ys.min() / cover.shape[0], (ys.max() + 1) / cover.shape[0]]
            plates[other] = worn[value] = alt; part['plates'][value] = part['turns'][value] = other
            band = band_of(cover) if layered else None
            sheets[other], _, edges, report['turns'][other], heads[other] = turned(f'{key}_{value}_', alt, ref, home, views, [r * turnkit.H // front.shape[0] for r in steady], band)
            if layered:
                zones[f'{other}_zone'] = zone_plate(cover); zones[f'{other}_turnzone'] = turn_zone(zones[f'{other}_zone'], edges)
                extra[other] = {'zone': f'{other}_zone'}
                notes[other] = {'zone': f'{other}_turnzone', **({'collar': True} if rows[0] < COLLAR_ROWS else {})}
            if o['kind'] == 'hem': masks[f'{name}_{key}_mask'], motion = hem(front, alt, marks, rows)
            elif o['kind'] == 'doors': masks[f'{name}_{key}_mask'], motion = doors(front, alt, marks)
            elif o['kind'] == 'zip': motion = {'kind': 'zip', 'centre': marks['centre'], **ZIP, 'teeth': marks['teeth'], 'travel': marks['travel']}
        if o['kind'] == 'morph':
            motion = {'kind': 'morph', 'rows': [round(float(min(span)), 3), round(float(max(span)), 3)], 'flows': {}}
            for a, b in itertools.combinations(worn, 2):
                motion['flows'][f'{a}>{b}'] = f'{name}_{key}_{a}_{b}'; flows.append((f'{name}_{key}_{a}_{b}', worn[a], worn[b], 0.05))
        elif o['kind'] != 'zip': motion = {'kind': motion['kind'], 'mask': f'{name}_{key}_mask', **{k: v for k, v in motion.items() if k != 'kind'}}
        entry['options'].append({**part, 'motion': motion})
    posed, pose_flows, seats, pose_report, entry['poses'] = stances(spec, name, front, base)
    plates.update(posed); flows += pose_flows; report['fronts'].update(pose_report['fronts']); report['poses'] = pose_report['poses']
    report['failed'] = check(report); report['entry'] = entry
    json.dump(report, open(path('report.json'), 'w'), indent=1)
    os.makedirs(path('built'), exist_ok=True)
    for key, im in plates.items(): lookkit.wr(path(f'built/{key}.png'), im)
    for key, im in sheets.items(): lookkit.wr(path(f'built/turn_{key}.png'), im)
    print(json.dumps({'look': look, 'face': locked['after'], 'turns': {k: [v['axis_drift'], v['halo']] for k, v in report['turns'].items()},
                      'zones': {k: v['rows'] for k, v in report['zones'].items()}, 'motions': [o['motion'] for o in entry['options']], 'failed': report['failed']}))
    if report['failed'] or args.dry: sys.exit(1 if report['failed'] else 0)
    forget(look); late = recast(spec)
    pack_plates(plates, extra, seats, late)
    for key, m in masks.items(): showkit.save(key, mask_plate(m), size=CELL, q=90, late=late)
    for key, z in zones.items(): showkit.save(key, z, size=CELL if key.endswith('_zone') else (z.shape[1] // 2, z.shape[0] // 2), q=90, late=late)
    for key, sheet in sheets.items(): pack_turn(key, sheet, notes.get(key, {}), late)
    box = [round(v / s, 4) for v, s in zip(turnkit.HEAD_BOX, CELL * 2)]
    for key, sheet in heads.items():
        if sheet is not None: showkit.head(key, sheet, box, late=late)
    for key, a, b, reach in flows: showkit.flowpair(key, a, b, clampv=reach, late=late)
    showkit.done(); showkit.inline(os.path.join(REPO, 'src', 'show', 'assets.js'))
    book(look, lambda _: entry)

main()

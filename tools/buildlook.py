"""Builds one runway look from a folder of pictures and a small look.json, then repacks the showroom.

  python tools/buildlook.py <look folder> [--work DIR] [--dry]

Folder: front.png, turn_a.png (45, 90, 135, 180), turn_b.png (225, 270, 315), look.json.
A look with an option adds alt_front.png, alt_turn_a.png, alt_turn_b.png for its second state.
The work folder holds model/<id>/{base,turn_a,turn_b}.png, models/ and pack/. Exit code 1 when the gate fails.
"""
import argparse, json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
ap = argparse.ArgumentParser()
ap.add_argument('look'); ap.add_argument('--work', default=os.path.join(REPO, '..', 'fashion-study')); ap.add_argument('--dry', action='store_true')
args = ap.parse_args()
LOOK, WORK = os.path.abspath(args.look), os.path.abspath(args.work)
os.environ.setdefault('LOOKKIT_MODELS', os.path.join(WORK, 'models'))
sys.path.insert(0, HERE)
os.chdir(os.path.join(WORK, 'pack'))

import numpy as np, cv2
from PIL import Image
import lookkit, turnkit, partkit, showkit

GATE = {'face': 0.95, 'head_diff': 1.0, 'turn_match': 0.7, 'turn_head_diff': 1.0, 'outside': 0.001, 'axis_drift': 14.0, 'halo': 120}
ZIP = {'gap': 0.045, 'reach': 0.16, 'notch': 0.07}
DOORS = {'depth': 0.22}
SKIN, CLOTHES = (turnkit.BODY, turnkit.FACE), turnkit.CLOTHES
disc = partkit.disc

def path(name): return os.path.join(LOOK, name)
def mask_plate(m):
    out = np.zeros(m.shape + (4,), np.float32); out[..., :3] = 1; out[..., 3] = m; return out

def steady_rows(zone, height):
    above = (lookkit.CHIN + 14, int(zone[0] * height) - 20)
    below = (int(zone[1] * height) + 20, lookkit.FLOOR - 20)
    rows = max((above, below), key=lambda r: r[1] - r[0])
    if rows[1] - rows[0] < 150: sys.exit('the option zone leaves no unchanged rows to align the second picture on')
    return rows

def hem_row(cat, top):
    height = cat.shape[0]; wide = (cat == CLOTHES).sum(1).astype(np.float32); t = int(top * height)
    rows = np.where(wide[t:] < 0.4 * np.median(wide[t:t + int(0.1 * height)]))[0]
    return (t + int(rows[0])) / height

def hem(front, alt, top):
    ca, cb = turnkit.classes(front), turnkit.classes(alt); height = ca.shape[0]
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

def measure(sheet):
    cells = [sheet[(i // 4) * turnkit.H:(i // 4 + 1) * turnkit.H, (i % 4) * turnkit.W:(i % 4 + 1) * turnkit.W, 3] for i in range(8)]
    axis = []
    for a in cells:
        head = a[: int(0.14 * turnkit.H)] > 0.1; axis.append(float((head.sum(0) * np.arange(turnkit.W)).sum() / max(head.sum(), 1)))
    halo = [int(((a > 0.05) & (a < 0.95) & (cv2.dilate((a > 0.95).astype(np.uint8), disc(3)) == 0)).sum()) for a in cells]
    return {'axis_drift': round(max(abs(axis[i] - axis[(i + 1) % 8]) for i in range(8)), 2), 'halo': max(halo)}

def turned(prefix, front, ref):
    views, rep = turnkit.turn(path(prefix + 'turn_a.png'), path(prefix + 'turn_b.png'), ref)
    sheet = turnkit.atlas(front, {a: tidy(v) for a, v in views.items()})
    return sheet, {'views': rep, **measure(sheet)}

def pack_turn(name, sheet):
    im = Image.fromarray((np.clip(sheet, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA')
    im.save(f'{showkit.OUT}/turn_{name}.webp', 'WEBP', quality=82, method=6, exact=True)
    showkit.M['turns'][name] = {'w': im.size[0], 'h': im.size[1], 'cols': 4, 'rows': 2}

def check(report):
    bad = []
    def need(ok, what):
        if not ok: bad.append(what)
    for state in ('front', 'alt'):
        r = report.get(state)
        if r: need(r['after'] >= GATE['face'] and r['head_diff'] <= GATE['head_diff'] and r['blue_in_head'] == 0, f'{state} face lock {r["after"]} / {r["head_diff"]}')
    if 'zone' in report: need(report['zone']['outside'] <= GATE['outside'], f'option leaks outside its zone ({report["zone"]["outside"]})')
    for name, t in report['turns'].items():
        for angle, v in t['views'].items():
            need(v['match'] >= GATE['turn_match'] and v['head_diff'] <= GATE['turn_head_diff'], f'{name} {angle} head {v["match"]} / {v["head_diff"]}')
        need(t['axis_drift'] <= GATE['axis_drift'], f'{name} axis drifts {t["axis_drift"]} px between views')
        need(t['halo'] <= GATE['halo'], f'{name} halo {t["halo"]} px')
    return bad

def main():
    spec = json.load(open(path('look.json'))); look = spec['id']; option = spec.get('option')
    if option and len(option['values']) != 2: sys.exit('an option needs exactly two values')
    if option and option['kind'] not in ('hem', 'doors', 'zip'): sys.exit(f'unknown option kind {option["kind"]}')
    model = os.path.join(WORK, 'model', spec.get('model', 'atelier-01'))
    base = lookkit.rd(os.path.join(model, 'base.png'))
    ref = turnkit.reference(os.path.join(model, 'turn_a.png'), os.path.join(model, 'turn_b.png'))
    front, report = lookkit.lock(lookkit.rd(path('front.png')), base); report = {'front': report, 'turns': {}}
    name = f'look_{look}'; plates = {name: front}; masks = {}; sheets = {}
    sheets[name], report['turns'][name] = turned('', front, ref)
    entry = {k: spec[k] for k in ('id', 'name', 'short', 'line', 'price')}
    if spec.get('dye'): entry.update(dye=spec['dye'], plate=name, turn=name)
    elif not option: entry.update(paper=spec['paper'], cards=spec['cards'], plate=name, turn=name)
    else:
        marks = option['marks']; (a, _), (b, _) = option['values']; other = f'{name}_{b}'
        fitted, report['alt'] = lookkit.lock(lookkit.rd(path('alt_front.png')), base, front, steady_rows(marks['rows'], front.shape[0]))
        alt, _, report['zone'] = partkit.split(front, fitted, marks['rows'])
        plates[other] = alt
        if option['kind'] == 'hem': masks[f'mask_{look}'], motion = hem(front, alt, marks['top'])
        elif option['kind'] == 'doors': masks[f'mask_{look}'], motion = doors(front, alt, marks)
        else: motion = {'kind': 'zip', 'centre': marks['centre'], **ZIP, 'teeth': marks['teeth'], 'travel': marks['travel']}
        if masks: motion = {'kind': motion['kind'], 'mask': f'mask_{look}', **{k: v for k, v in motion.items() if k != 'kind'}}
        sheets[other], report['turns'][other] = turned('alt_', alt, ref)
        entry.update(paper=spec['paper'], cards=spec['cards'], option={k: option[k] for k in ('key', 'label', 'values')},
                     plates={a: name, b: other}, turns={a: name, b: other}, motion=motion)
    report['failed'] = check(report); report['entry'] = entry
    json.dump(report, open(path('report.json'), 'w'), indent=1)
    os.makedirs(path('built'), exist_ok=True)
    for key, im in plates.items(): lookkit.wr(path(f'built/{key}.png'), im)
    for key, im in sheets.items(): lookkit.wr(path(f'built/turn_{key}.png'), im)
    print(json.dumps({'look': look, 'face': report['front']['after'], 'turns': {k: [v['axis_drift'], v['halo']] for k, v in report['turns'].items()},
                      'motion': entry.get('motion'), 'failed': report['failed']}))
    if report['failed'] or args.dry: sys.exit(1 if report['failed'] else 0)
    for key, im in plates.items(): showkit.save(key, im)
    for key, m in masks.items(): showkit.save(key, mask_plate(m), size=(512, 768), q=90)
    for key, sheet in sheets.items(): pack_turn(key, sheet)
    showkit.done(); showkit.inline(os.path.join(REPO, 'src', 'show', 'assets.js'))
    book = os.path.join(REPO, 'src', 'show', 'looks.json'); data = json.load(open(book))
    at = next((i for i, l in enumerate(data['looks']) if l['id'] == look), None)
    if at is None: data['looks'].append(entry)
    else: data['looks'][at] = entry
    open(book, 'w').write(json.dumps(data, indent=2) + '\n')

main()

import os, sys, json
import numpy as np, cv2
from PIL import Image
import mediapipe as mp
from mediapipe.tasks import python as mpp
from mediapipe.tasks.python import vision

W, H = 512, 768
TOP, SOLE, PU = 0.0039, 0.9896, 0.4966
ANGLES = (45, 90, 135, 180, 225, 270, 315)
HEAD_BOX = (128, 0, 384, 176)
FACING = (45, 315)
HAIR, BODY, FACE, CLOTHES = 1, 2, 3, 4
MODELS = os.environ.get('LOOKKIT_MODELS', '/opt/models')

def rd(p): return np.asarray(Image.open(p).convert('RGBA')).astype(np.float32) / 255
def wr(p, im): Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(p)
def premul(im): o = im.copy(); o[..., :3] *= o[..., 3:4]; return o
def unpremul(w):
    w = w.copy(); w[..., :3] = np.where(w[..., 3:4] > 1e-4, w[..., :3] / np.maximum(w[..., 3:4], 1e-4), 0); return np.clip(w, 0, 1)
def on(im, v=1.0): return ((im[..., :3] * im[..., 3:4] + v * (1 - im[..., 3:4])) * 255).astype(np.uint8)
def s2l(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def l2s(c): c = np.clip(c, 0, 1); return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)

_seg = []
def classes(im):
    if not _seg:
        _seg.append(vision.ImageSegmenter.create_from_options(vision.ImageSegmenterOptions(
            base_options=mpp.BaseOptions(model_asset_path=f'{MODELS}/image_segmenter_hair_face_body_clothes.tflite'), output_category_mask=True)))
    big = cv2.resize(on(im), None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    cat = _seg[0].segment(mp.Image(image_format=mp.ImageFormat.SRGB, data=np.ascontiguousarray(big))).category_mask.numpy_view()
    return cv2.resize(cat[..., 0] if cat.ndim == 3 else cat, (im.shape[1], im.shape[0]), interpolation=cv2.INTER_NEAREST)

def defringe(im):
    solid = (im[..., 3] > 0.97).astype(np.float32)[..., None]
    near = cv2.GaussianBlur(im[..., :3] * solid, (0, 0), 1.6) / np.maximum(cv2.GaussianBlur(solid, (0, 0), 1.6)[..., None], 1e-4)
    out = im.copy(); edge = (im[..., 3:4] < 0.97) & (cv2.GaussianBlur(solid, (0, 0), 1.6)[..., None] > 0.02)
    out[..., :3] = np.where(edge, near, im[..., :3]); return out

def figures(path, count):
    im = rd(path); solid = cv2.morphologyEx((im[..., 3] > 0.35).astype(np.uint8), cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)) > 0
    xs = np.where(solid.any(0))[0]; runs = []; s = p = xs[0]
    for x in xs[1:]:
        if x - p > 10: runs.append((s, p + 1)); s = x
        p = x
    runs = [r for r in runs + [(s, p + 1)] if r[1] - r[0] >= 40]
    assert len(runs) == count, (path, runs)
    out = []
    for x0, x1 in runs:
        x0, x1 = max(0, x0 - 6), min(im.shape[1], x1 + 6); ys = np.where(solid[:, x0:x1].any(1))[0]
        fig = premul(im[max(0, ys.min() - 2):ys.max() + 1, x0:x1]); fig[..., 3][fig[..., 3] < 0.02] = 0; fig[fig[..., 3] == 0] = 0
        out.append(fig)
    return out

def stand(fig, scale=1.0):
    s = scale * (SOLE - TOP) * H / fig.shape[0]
    fig = cv2.resize(fig, (max(1, round(fig.shape[1] * s)), max(1, round(fig.shape[0] * s))), interpolation=cv2.INTER_AREA if s < 1 else cv2.INTER_CUBIC)
    head = fig[:int(0.1 * fig.shape[0]), :, 3]; cx = (head.sum(0) * np.arange(head.shape[1])).sum() / max(head.sum(), 1e-6)
    canvas = np.zeros((H + 80, W, 4), np.float32); ox, oy = int(round(PU * W - cx)), int(round(TOP * H))
    xa, xb = max(0, ox), min(W, ox + fig.shape[1]); yb = min(H + 80, oy + fig.shape[0])
    canvas[oy:yb, xa:xb] = fig[:yb - oy, xa - ox:xb - ox]
    return canvas

def ground(canvas, chin):
    bottom = np.where((canvas[..., 3] > 0.08).any(1))[0].max() + 1; s = (SOLE * H - chin) / (bottom - chin)
    A = np.array([[1, 0, 0], [0, s, chin * (1 - s)]], np.float32)
    return np.clip(cv2.warpAffine(canvas, A, (W, H), flags=cv2.INTER_LINEAR, borderValue=0), 0, 1), s

def head_span(cat, facing):
    rows = np.where((cat == HAIR).any(1) | (cat == FACE).any(1))[0]; top = rows.min()
    if facing:
        f = np.where((cat == FACE)[: int(0.2 * H)].any(1))[0]; return top, f.max() + 1
    hair = np.where((cat == HAIR)[: int(0.2 * H)].any(1))[0]; return top, hair.max() + 1

def head_mask(cat, bottom):
    m = ((cat == HAIR) | (cat == FACE)).astype(np.uint8); m[bottom:] = 0
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    if n > 1: m = (lab == 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    outline, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    return cv2.drawContours(np.zeros_like(m), outline, -1, 1, cv2.FILLED)

def skin_tone(im, cat):
    sel = ((cat == FACE) | (cat == BODY)) & (im[..., 3] > 0.9)
    return np.median(s2l(im[..., :3][sel]), 0) if sel.sum() > 200 else None

def skin_weight(im, ref_lab):
    lab = cv2.cvtColor((im[..., :3] * 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    d2 = ((lab[..., 1] - ref_lab[1]) / 9.0) ** 2 + ((lab[..., 2] - ref_lab[2]) / 11.0) ** 2 + ((lab[..., 0] - ref_lab[0]) / 70.0) ** 2
    return cv2.GaussianBlur(np.exp(-0.5 * d2).astype(np.float32), (0, 0), 1.2)

def reference(model_a, model_b):
    ref = {}
    for sheet, angles in ((model_a, ANGLES[:4]), (model_b, ANGLES[4:])):
        for angle, fig in zip(angles, figures(sheet, len(angles))):
            im = defringe(unpremul(stand(fig)[:H])); cat = classes(im); top, bottom = head_span(cat, angle in FACING)
            ref[angle] = {'im': im, 'cat': cat, 'top': top, 'bottom': bottom, 'mask': head_mask(cat, bottom), 'tone': skin_tone(im, cat)}
    for a, b in ((90, 45), (135, 45), (180, 45), (225, 315), (270, 315)): ref[a]['chin'] = ref[b]['bottom']
    for a in FACING: ref[a]['chin'] = ref[a]['bottom']
    for a in ANGLES:
        sharp = os.path.join(os.path.dirname(model_a), f'head_{a}.png')
        if os.path.exists(sharp): ref[a]['sharp'] = rd(sharp)
    return ref

def crisp(view, r, shift):
    """The head box of one locked view at twice the size: the view enlarged, with the model's sharp head laid over it
    and tucked under the collar. None when the model has no sharp head for this angle."""
    if 'sharp' not in r: return None
    x0, y0, x1, y1 = HEAD_BOX; dx, dy = shift; size = (2 * (x1 - x0), 2 * (y1 - y0))
    grow = lambda m: cv2.resize(m[y0:y1, x0:x1].astype(np.float32), size, interpolation=cv2.INTER_LINEAR)
    under = np.clip(cv2.resize(premul(view)[y0:y1, x0:x1], size, interpolation=cv2.INTER_CUBIC), 0, 1)
    head = cv2.warpAffine(premul(r['sharp']), np.array([[1, 0, 2 * (dx - x0)], [0, 1, 2 * (dy - y0)]], np.float32), size, flags=cv2.INTER_LINEAR, borderValue=0)
    cat = classes(view); collar = (cat == CLOTHES).astype(np.float32); collar[: int(r['top'] + dy + 0.62 * (r['bottom'] - r['top']))] = 0
    head *= 1 - cv2.GaussianBlur(grow(collar), (0, 0), 2.0)[..., None]
    old = cv2.dilate(grow((cat == HAIR) | (cat == FACE)), np.ones((7, 7), np.uint8))
    old[np.where((head[..., 3] > 0.5).any(1))[0].max() - 4:] = 0
    under *= 1 - cv2.GaussianBlur(old, (0, 0), 1.0)[..., None]
    return unpremul(head + under * (1 - head[..., 3:4]))

def crisp_sheet(views, ref, report):
    """All seven head boxes in the layout of the turn sheet (the front cell stays empty). None without sharp heads."""
    x0, y0, x1, y1 = HEAD_BOX; w, h = 2 * (x1 - x0), 2 * (y1 - y0); sheet = np.zeros((2 * h, 4 * w, 4), np.float32)
    for i, a in enumerate(ANGLES, 1):
        box = crisp(views[a], ref[a], report[a]['shift'])
        if box is None: return None
        sheet[(i // 4) * h:(i // 4 + 1) * h, (i % 4) * w:(i % 4 + 1) * w] = box
    return sheet

def lock(view, cat, ref, angle):
    r = ref[angle]; m = r['mask']; ys, xs = np.where(m > 0); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    grey = lambda im: cv2.cvtColor(on(im, 0.5), cv2.COLOR_RGB2GRAY)
    tpl, tm = grey(r['im'])[y0:y1, x0:x1], m[y0:y1, x0:x1] * 255
    pad = 14; sy0, sx0 = max(0, y0 - pad), max(0, x0 - pad)
    area = grey(view)[sy0:y1 + pad, sx0:x1 + pad]
    score = cv2.matchTemplate(area, tpl, cv2.TM_CCORR_NORMED, mask=tm); score[~np.isfinite(score)] = 0
    _, best, _, at = cv2.minMaxLoc(score); dx, dy = sx0 + at[0] - x0, sy0 + at[1] - y0
    A = np.array([[1, 0, dx], [0, 1, dy]], np.float32)
    head = cv2.warpAffine(premul(r['im']), A, (W, H), flags=cv2.INTER_LINEAR, borderValue=0)
    mask = cv2.warpAffine(m.astype(np.float32), A, (W, H), flags=cv2.INTER_LINEAR, borderValue=0)
    cut = r['bottom'] + dy
    keep = ((cat == BODY) | (cat == CLOTHES)).astype(np.uint8); n, lab = cv2.connectedComponents(keep)
    rooted = np.isin(lab, np.unique(lab[min(H - 1, cut + 2):][keep[min(H - 1, cut + 2):] > 0])) & (keep > 0)
    gone = np.ones((H, W), np.float32); gone[max(0, cut - 2):] = 0; gone[rooted] = 0
    gone[max(0, cut - 2):cut + 26][(cat == HAIR)[max(0, cut - 2):cut + 26]] = 1
    out = premul(view) * (1 - cv2.GaussianBlur(gone, (0, 0), 0.7))[..., None]
    mask = cv2.dilate(mask, np.ones((5, 5), np.uint8)) * (head[..., 3] > 0.5)
    collar = (cat == CLOTHES).astype(np.float32); collar[: int(r['top'] + dy + 0.62 * (r['bottom'] - r['top']))] = 0
    soft = cv2.GaussianBlur(mask, (0, 0), 1.1) * (1 - cv2.GaussianBlur(collar, (0, 0), 1.0))
    soft = soft[..., None]
    res = unpremul(head * soft + out * (1 - soft))
    empty = (res[..., 3] < 0.5).astype(np.uint8); n, lab = cv2.connectedComponents(empty)
    inside = empty.astype(bool) & ~np.isin(lab, np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])))
    inside[cut + 30:] = False
    if inside.any():
        solid = (res[..., 3] > 0.9).astype(np.float32)[..., None]
        near = cv2.GaussianBlur(res[..., :3] * solid, (0, 0), 2.5) / np.maximum(cv2.GaussianBlur(solid, (0, 0), 2.5), 1e-4)[..., None]
        grow = cv2.dilate(inside.astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
        res[..., :3] = np.where(grow[..., None], near, res[..., :3]); res[..., 3] = np.where(grow, 1.0, res[..., 3])
    core = cv2.erode(((mask > 0.99) & (collar < 0.01)).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    diff = float(np.abs(premul(res)[core] - head[core]).max() * 255) if core.any() else 0.0
    return res, {'shift': [int(dx), int(dy)], 'match': round(float(best), 3), 'head_diff': round(diff, 2)}

def turn(sheet_a, sheet_b, ref):
    views, report = {}, {}
    for sheet, angles, lead in ((sheet_a, ANGLES[:4], 45), (sheet_b, ANGLES[4:], 315)):
        figs = dict(zip(angles, figures(sheet, len(angles))))
        first = unpremul(stand(figs[lead])[:H]); top, bottom = head_span(classes(first), True)
        ratio = float(np.clip((ref[lead]['bottom'] - ref[lead]['top']) / (bottom - top), 0.9, 1.12))
        for angle in angles:
            im, squash = ground(stand(figs[angle], ratio), ref[angle]['chin']); im = defringe(unpremul(im)); cat = classes(im)
            tone = skin_tone(im, cat)
            if tone is not None:
                gain = ref[angle]['tone'] / np.maximum(tone, 1e-4)
                lab = cv2.cvtColor((l2s(tone)[None, None] * 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)[0, 0]
                im[..., :3] = l2s(s2l(im[..., :3]) * np.power(gain[None, None], skin_weight(im, lab)[..., None]))
            views[angle], rep = lock(im, cat, ref, angle)
            report[angle] = {**rep, 'head_scale': round(ratio, 3), 'ground': round(float(squash), 3)}
    return views, report

def atlas(front, views):
    sheet = np.zeros((2 * H, 4 * W, 4), np.float32)
    small = unpremul(cv2.resize(premul(front), (W, H), interpolation=cv2.INTER_AREA))
    for i, im in enumerate([small] + [views[a] for a in ANGLES]):
        sheet[(i // 4) * H:(i // 4 + 1) * H, (i % 4) * W:(i % 4 + 1) * W] = im
    return sheet

"""CLI: python tools/lookkit.py lock <base.png> <look.png> <out.png> [--like <locked.png> --rows Y0 Y1] [--models DIR]
Models: face_detection_yunet.onnx and face_recognition_sface.onnx (OpenCV model zoo)."""
import argparse, json, os, sys
import numpy as np, cv2
from PIL import Image

HEAD = np.array([(430, 0), (590, 0), (590, 150), (580, 158), (560, 166), (553, 176), (549, 190), (535, 201), (508, 206),
                 (482, 201), (468, 190), (464, 176), (457, 166), (438, 158), (430, 150)], np.int32)
SKIN = (478, 60, 540, 100)
CHIN, FLOOR = 206, 1520
MODELS = os.environ.get('LOOKKIT_MODELS', '/opt/models')

def rd(p): return np.asarray(Image.open(p).convert('RGBA')).astype(np.float32) / 255
def wr(p, im): Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(p)
def premul(im): o = im.copy(); o[..., :3] *= o[..., 3:4]; return o
def unpremul(w):
    w = w.copy(); w[..., :3] = np.where(w[..., 3:4] > 1e-4, w[..., :3] / np.maximum(w[..., 3:4], 1e-4), 0); return np.clip(w, 0, 1)
def on_white(im): return cv2.cvtColor(((im[..., :3] * im[..., 3:4] + (1 - im[..., 3:4])) * 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
def s2l(c): return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def l2s(c): c = np.clip(c, 0, 1); return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
def warp(im, A): return unpremul(cv2.warpAffine(premul(im), A.astype(np.float32), (im.shape[1], im.shape[0]), flags=cv2.INTER_LINEAR, borderValue=0))

_nets = {}
def face(im):
    if not _nets:
        _nets['det'] = cv2.FaceDetectorYN.create(f'{MODELS}/face_detection_yunet.onnx', '', (1024, 1536), 0.6, 0.3, 5)
        _nets['rec'] = cv2.FaceRecognizerSF.create(f'{MODELS}/face_recognition_sface.onnx', '')
    bgr = on_white(im); _nets['det'].setInputSize((bgr.shape[1], bgr.shape[0])); _, f = _nets['det'].detect(bgr)
    f = f[np.argmax(f[:, -1])]; return f, _nets['rec'].feature(_nets['rec'].alignCrop(bgr, f)).copy()
def same(a, b): return float(_nets['rec'].match(a, b, cv2.FaceRecognizerSF_FR_COSINE))

def head_mask(shape, feather=2.2):
    m = np.zeros(shape[:2], np.float32); cv2.fillPoly(m, [HEAD], 1.0); return cv2.GaussianBlur(m, (0, 0), feather)
def skin_weight(im):
    lab = cv2.cvtColor((im[..., :3] * 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    x0, y0, x1, y1 = SKIN; ref = np.median(lab[y0:y1, x0:x1].reshape(-1, 3), 0)
    d2 = ((lab[..., 1] - ref[1]) / 9.0) ** 2 + ((lab[..., 2] - ref[2]) / 11.0) ** 2 + ((lab[..., 0] - ref[0]) / 70.0) ** 2
    return cv2.GaussianBlur(np.exp(-0.5 * d2).astype(np.float32), (0, 0), 1.5)

def fit(variant, like, rows):
    g = lambda im: cv2.cvtColor(on_white(im), cv2.COLOR_BGR2GRAY).astype(np.float32)
    mask = np.zeros(like.shape[:2], np.uint8); mask[rows[0]:rows[1]] = 255
    W = np.eye(2, 3, dtype=np.float32)
    _, W = cv2.findTransformECC(g(like), g(variant), W, cv2.MOTION_AFFINE, (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-6), mask, 5)
    return unpremul(cv2.warpAffine(premul(variant), W, (like.shape[1], like.shape[0]), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderValue=0)), W

def ground(im):
    bottom = np.where((im[..., 3] > 0.08).any(1))[0].max() + 1; s = (FLOOR - CHIN) / (bottom - CHIN)
    return warp(im, np.array([[1, 0, 0], [0, s, CHIN * (1 - s)]])), s

def lock(look, base, like=None, rows=None):
    fb, eb = face(base); fl, el = face(look); report = {'before': round(same(eb, el), 3)}
    if like is not None:
        out, W = fit(look, like, rows); report['fit'] = [round(float(v), 4) for v in W.ravel()]
    else:
        d = ((fb[4:6] + fb[6:8]) - (fl[4:6] + fl[6:8])) / 2
        out = warp(look, np.array([[1, 0, d[0]], [0, 1, d[1]]])); report['shift'] = [round(float(v), 2) for v in d]
    out, s = ground(out); report['ground'] = round(float(s), 4)
    x0, y0, x1, y1 = SKIN
    gain = np.median(s2l(base[y0:y1, x0:x1, :3]).reshape(-1, 3), 0) / np.maximum(np.median(s2l(out[y0:y1, x0:x1, :3]).reshape(-1, 3), 0), 1e-4)
    out[..., :3] = l2s(s2l(out[..., :3]) * np.power(gain[None, None, :], skin_weight(out)[..., None]))
    m = head_mask(look.shape); below = np.clip((np.arange(look.shape[0], dtype=np.float32) - 160) / 10, 0, 1)[:, None]
    m = (m * (1 - below * np.clip(out[..., 3] - base[..., 3], 0, 1)))[..., None]
    res = unpremul(premul(base) * m + premul(out) * (1 - m))
    core = cv2.erode((m[..., 0] > 0.99).astype(np.uint8), np.ones((3, 3), np.uint8)) > 0
    hair = np.zeros(core.shape, bool); hair[:CHIN, 420:600] = True
    blue = lambda im: (im[..., 2] - np.maximum(im[..., 0], im[..., 1]) > 0.03) & (im[..., 3] > 0.2) & hair & core
    report.update(after=round(same(eb, face(res)[1]), 3), head_diff=round(float(np.abs(premul(res)[core] - premul(base)[core]).max() * 255), 2),
                  skin_gain=[round(float(v), 3) for v in gain], blue_in_head=int((blue(res) & ~blue(base)).sum()))
    report['pass'] = bool(report['after'] >= 0.95 and report['head_diff'] <= 1.0 and report['blue_in_head'] == 0)
    return res, report

def swatch(w=448, h=400, seed=7):
    rng = np.random.default_rng(seed); yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    twill = 0.5 + 0.5 * np.sin((xx + yy) * 2 * np.pi / 7.0); weave = 0.5 + 0.5 * np.sin((xx - yy) * 2 * np.pi / 3.1)
    grain = cv2.GaussianBlur(rng.random((h, w)).astype(np.float32), (0, 0), 0.8)
    shade = 0.9 + 0.1 * twill + 0.035 * weave + 0.07 * (grain - 0.5) * 4 - 0.06 * (yy / h) + 0.05 * (1 - xx / w)
    rgb = np.stack([0.07 * shade, 0.255 * shade, 0.64 * shade], -1)
    band = int(h * 0.84); paper = np.array([0.972, 0.966, 0.95], np.float32) * (0.985 + 0.03 * (grain[..., None] - 0.5) * 4)
    rgb[band:] = paper[band:]; rgb[band:band + 2] *= 0.86
    tooth = 14.0; saw = lambda t: np.abs((t / tooth) % 1.0 - 0.5) * tooth
    edge = np.minimum.reduce([xx - saw(yy) * 0.9, (w - 1 - xx) - saw(yy) * 0.9, yy - saw(xx) * 0.9, (h - 1 - yy) + 0 * xx + 2])
    a = np.clip(edge - 2.0, 0, 1)
    hole = np.hypot(xx - (w - 34), yy - (band + (h - band) / 2)); a *= np.clip(hole - 7, 0, 1)
    return np.clip(np.concatenate([rgb, a[..., None]], -1), 0, 1).astype(np.float32)

if __name__ == '__main__':
    ap = argparse.ArgumentParser(); ap.add_argument('cmd', choices=['lock']); ap.add_argument('base'); ap.add_argument('look'); ap.add_argument('out')
    ap.add_argument('--like'); ap.add_argument('--rows', nargs=2, type=int); ap.add_argument('--models')
    a = ap.parse_args()
    if a.models: MODELS = a.models
    res, report = lock(rd(a.look), rd(a.base), rd(a.like) if a.like else None, a.rows)
    wr(a.out, res); print(json.dumps(report)); sys.exit(0 if report['pass'] else 1)

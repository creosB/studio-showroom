"""Bakes the relief picture the runway shader lights a flat plate with: R, G = surface normal x, y and B = how much
of the key light reaches the pixel. The body is read as round limbs: the normal tips outward toward the silhouette."""
import numpy as np, cv2

KEY = np.array([-1.25, 0.85, 1.9], np.float32) / np.linalg.norm([-1.25, 0.85, 1.9])
SOFT = 5.0

def _top(a, mask, q=99.5):
    hi = float(np.percentile(a[mask], q)) if mask.any() else 1.0
    return np.clip(np.maximum(a, 0) / (hi if hi > 1e-5 else 1.0), 0, 1)

def _blur(x, mask, sigma):
    m = mask.astype(np.float32); k = max(3, int(round(sigma * 6)) | 1)
    return cv2.GaussianBlur((x * m).astype(np.float32), (k, k), sigma) / np.maximum(cv2.GaussianBlur(m, (k, k), sigma), 1e-4)

def _unit(nx, ny, most=0.96):
    k = np.minimum(most / np.maximum(np.sqrt(nx * nx + ny * ny), 1e-5), 1.0); return nx * k, ny * k

def _light(height, mask):
    h, w = height.shape
    valley = np.maximum(_blur(height, mask, 5.5) - height, 0) * mask
    deep = float(np.percentile(valley[mask], 97.0)) if mask.any() else 1.0
    occ = 1.0 - 0.58 * np.clip(valley / max(deep, 1e-4), 0, 1)
    px, py = float(KEY[0] / KEY[2]), float(KEY[1] / KEY[2])
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); blocked = np.zeros((h, w), np.float32)
    for dist in np.linspace(4.0, 46.0, 15, dtype=np.float32):
        toward = cv2.remap(height, xx + px * dist, yy - py * dist, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        blocked = np.maximum(blocked, np.clip((toward - height - 0.018) / 0.11, 0, 1) * (1.0 - dist / 58.0) * 0.14)
    occ *= 1.0 - 0.62 * np.clip(cv2.GaussianBlur(blocked, (0, 0), 1.8), 0, 1)
    return np.clip(occ, 0.38, 1.0)

def bake(rgba, head=0.134):
    """rgba: float32 H x W x 4, straight alpha. Returns uint8 H x W x 3. Rows above `head` stay flat and unshaded."""
    a = np.asarray(rgba, dtype=np.float32); alpha = np.clip(a[..., 3], 0, 1); mask = alpha >= 0.02; h, w = mask.shape
    dt = cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, 5).astype(np.float32)
    lum = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
    detail = np.clip((_blur(lum, mask, 5.0) - _blur(lum, mask, 17.0)) * 1.25, -0.14, 0.14)
    rad = max(3, int(round(min(h, w) * 0.006)))
    half = cv2.dilate(dt, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * rad + 1, 2 * rad + 1)))
    half = np.maximum(cv2.GaussianBlur(half, (0, 0), max(2.0, rad * 0.16)), dt + 1e-3)
    rel = np.clip(dt / half, 0.0, 1.0)
    lo, hi = np.percentile(half[mask], 55), np.percentile(half[mask], 90)
    rel = np.clip(rel + 0.08 * np.clip((half - lo) / max(hi - lo, 1e-3), 0, 1) * rel, 0, 1)
    q = np.sqrt(np.maximum(1.0 - rel * rel, 0.0))
    sd = cv2.GaussianBlur(dt, (0, 0), 2.3)
    gx = cv2.Sobel(sd, cv2.CV_32F, 1, 0, ksize=3, scale=1 / 8); gy = cv2.Sobel(sd, cv2.CV_32F, 0, 1, ksize=3, scale=1 / 8)
    gm = np.maximum(np.sqrt(gx * gx + gy * gy), 1e-4); nx, ny = -q * gx / gm, -q * gy / gm
    dgx = cv2.Sobel(detail, cv2.CV_32F, 1, 0, ksize=3, scale=1 / 8); dgy = cv2.Sobel(detail, cv2.CV_32F, 0, 1, ksize=3, scale=1 / 8)
    dm = np.sqrt(dgx * dgx + dgy * dgy); tilt = np.clip(dm * 1.8, 0, 0.15) * rel
    nx += dgx / np.maximum(dm, 1e-4) * tilt; ny += dgy / np.maximum(dm, 1e-4) * tilt
    nx, ny = _unit(nx, ny); nx, ny = _unit(_blur(nx, mask, SOFT), _blur(ny, mask, SOFT))
    occ = _blur(_light(np.clip(_top(half, mask) * np.sqrt(np.maximum(1 - nx * nx - ny * ny, 0)), 0, 1), mask), mask, SOFT)
    f = np.clip((np.arange(h, dtype=np.float32)[:, None] / h - float(head)) / 0.03, 0, 1); f = f * f * (3 - 2 * f)
    nx, ny, occ = nx * f, ny * f, 1 - f * (1 - occ)
    nx[~mask] = 0; ny[~mask] = 0; occ[~mask] = 1
    return np.rint(np.clip(np.stack((nx * .5 + .5, ny * .5 + .5, occ), -1), 0, 1) * 255).astype(np.uint8)

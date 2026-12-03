import json, os, sys
import numpy as np, cv2
from PIL import Image

def rd(p): return np.asarray(Image.open(p).convert('RGBA')).astype(np.float32) / 255
def wr(p, im): Image.fromarray((np.clip(im, 0, 1) * 255 + 0.5).astype(np.uint8), 'RGBA').save(p)
def premul(im): o = im.copy(); o[..., :3] *= o[..., 3:4]; return o
def unpremul(w):
    o = w.copy(); a = np.maximum(w[..., 3:4], 1e-6); o[..., :3] = np.clip(w[..., :3] / a, 0, 1); return o
def disc(r): return cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * r + 1, 2 * r + 1))

def zone(base, variant, rows, thr=0.09, grow=9, feather=5):
    A, B = premul(base), premul(variant)
    d = cv2.GaussianBlur(np.abs(A - B).max(-1), (0, 0), 1.5)
    m = (d > thr).astype(np.uint8)
    h = m.shape[0]
    m[: int(rows[0] * h)] = 0; m[int(rows[1] * h):] = 0
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, disc(12))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] > 900: keep[lab == i] = 1
    cnt, _ = cv2.findContours(keep, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    cv2.drawContours(keep, cnt, -1, 1, -1)
    core = cv2.dilate(keep, disc(grow))
    soft = np.clip((cv2.GaussianBlur(core.astype(np.float32), (0, 0), feather) - 0.5) * 2, 0, 1)
    cover = cv2.dilate((soft > 0.004).astype(np.uint8), disc(4))
    return soft, cover

def split(base, variant, rows, **kw):
    soft, cover = zone(base, variant, rows, **kw)
    A, B = premul(base), premul(variant)
    locked = A * (1 - soft[..., None]) + B * soft[..., None]
    c = cover.astype(np.float32)[..., None]
    back = A * c + (A * (1 - c)) * (1 - A[..., 3:4] * c)
    ys, xs = np.where(cover > 0)
    H, W = cover.shape
    r = dict(box=[round(xs.min() / W, 4), round(ys.min() / H, 4), round((xs.max() + 1) / W, 4), round((ys.max() + 1) / H, 4)],
             rest_err=round(float(np.abs(back - A).max()), 5), outside=round(float(np.abs(locked - A)[cover == 0].max()), 5), area=round(float(cover.mean()), 4))
    return unpremul(locked), cover, r

def skin(im, tone):
    lab = cv2.cvtColor((im[..., :3] * 255).astype(np.uint8), cv2.COLOR_RGB2LAB).astype(np.float32)
    d = np.sqrt(((lab[..., 1:] - tone[1:]) ** 2).sum(-1) + ((lab[..., 0] - tone[0]) * 0.35) ** 2)
    return (d < 16) & (im[..., 3] > 0.5)

def rows_profile(im, cover, tone):
    s = skin(im, tone) & (cover > 0)
    solid = (im[..., 3] > 0.5) & (cover > 0)
    return s.sum(1) / np.maximum(solid.sum(1), 1), solid.sum(1)

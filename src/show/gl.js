const COMMON = `
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
`;

const VERT = `
attribute vec2 aPos;
attribute vec2 aUv;
uniform vec4 uView;
varying vec2 vUv;
varying vec2 vPos;
void main() {
  vUv = aUv;
  vPos = aPos;
  gl_Position = vec4(aPos.x * uView.x + uView.z, aPos.y * uView.y + uView.w, 0.0, 1.0);
}`;

const STRAND = `
precision highp float;
varying vec2 vUv;
uniform float uMode;
uniform vec3 uC0;
uniform vec3 uC1;
uniform float uCt;
uniform vec4 uStyle;
uniform sampler2D uA;
uniform sampler2D uB;
uniform vec4 uTile;
uniform vec3 uRefPA;
uniform vec3 uRefPB;
uniform vec3 uRefMA;
uniform vec3 uRefMB;
uniform vec3 uP;
uniform vec3 uM;
uniform float uAlpha;
${COMMON}
vec4 strip(sampler2D t, float tile, vec3 refP, vec3 refM) {
  vec4 s = texture2D(t, vec2(vUv.y / tile, vUv.x * 0.5 + 0.5));
  if (s.a < 0.003) return vec4(0.0);
  vec3 c = s.rgb / s.a;
  vec3 l0 = toLinear(c);
  vec3 l = l0;
  float wP = smoothstep(0.03, 0.13, c.b - max(c.r, c.g));
  float wM = smoothstep(0.04, 0.15, c.g - c.b) * smoothstep(-0.08, -0.01, c.r - c.g);
  float k = clamp((l0.b - l0.r) / max(refP.b - refP.r, 0.001), 0.0, 3.0);
  float kc = k < 1.0 ? k : 1.0 + (k - 1.0) * 0.4;
  l = mix(l, l0 + (uP - refP) * kc, wP);
  float km = clamp((l0.r - l0.b) / max(refM.r - refM.b, 0.001), 0.0, 2.2);
  l = mix(l, l0 + (uM - refM) * km, wM);
  return vec4(toSrgb(max(l, 0.0)) * s.a, s.a);
}
void main() {
  if (uMode > 0.5) {
    vec4 a = strip(uA, uTile.x, uRefPA, uRefMA);
    vec4 b = strip(uB, uTile.y, uRefPB, uRefMB);
    float s = vUv.y / uTile.z;
    float m = 1.0 - abs(2.0 * s - 1.0);
    float soft = 0.06;
    float e = uTile.w * (1.0 + 2.0 * soft) - soft;
    float k = 1.0 - smoothstep(e - soft, e + soft, m);
    float gap = (m - e) / 0.05;
    float lit = exp(-gap * gap) * step(0.002, uTile.w) * step(uTile.w, 0.998);
    vec4 c = mix(a, b, k);
    float fromRing = min(s, 1.0 - s) * uTile.z;
    float shade = 0.9 + 0.1 * smoothstep(0.0, 6.0, fromRing);
    gl_FragColor = vec4(c.rgb * shade + lit * 0.3 * c.a, c.a) * uAlpha;
    return;
  }
  float soft = 0.08;
  float e = uCt * (1.0 + 2.0 * soft) - soft;
  float m = 1.0 - smoothstep(e - soft, e + soft, vUv.y);
  vec3 c = toLinear(mix(uC0, uC1, m));
  float x = vUv.x;
  float body = sqrt(max(0.0, 1.0 - x * x));
  vec3 n = normalize(vec3(x, 0.25, body + 0.001));
  vec3 l = normalize(vec3(-0.5, 0.5, 0.7));
  float diff = max(dot(n, l), 0.0);
  float twist = uStyle.y > 0.0 ? sin(vUv.y * uStyle.y + x * 2.6) : 0.0;
  vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
  float spec = pow(max(dot(n, h), 0.0), 48.0) * uStyle.x * (1.0 + 0.5 * twist);
  vec3 col = c * (0.28 + 0.8 * diff) * (1.0 + 0.12 * twist) * (1.0 - 0.4 * pow(1.0 - body, 3.0)) + spec;
  float a = (1.0 - smoothstep(1.0 - uStyle.z, 1.0, abs(x))) * uStyle.w * uAlpha;
  gl_FragColor = vec4(toSrgb(col) * a, a);
}`;

const SPRITE = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uFlow;
uniform float uMode;
uniform float uT;
uniform float uAmp;
uniform vec2 uHalf;
uniform float uPx;
uniform vec4 uBox;
uniform vec4 uWipe;
uniform vec4 uWipe2;
uniform vec2 uSquash;
uniform vec3 uRefPA;
uniform vec3 uRefPB;
uniform vec3 uRefMA;
uniform vec3 uRefMB;
uniform vec3 uP0;
uniform vec3 uP1;
uniform vec3 uM0;
uniform vec3 uM1;
uniform vec4 uNative;
uniform vec2 uCt;
uniform vec4 uDyeP;
uniform vec4 uDyeM;
uniform vec4 uOn;
uniform float uSplit;
uniform vec4 uCards[3];
uniform float uCardRot[3];
uniform float uCardOn[3];
uniform float uSweep;
uniform vec4 uCellA;
uniform vec4 uCellB;
uniform float uSmear;
uniform float uFloor;
uniform float uKind;
uniform vec4 uPart;
uniform vec4 uPart2;
uniform sampler2D uShapeA;
uniform sampler2D uShapeB;
uniform vec2 uShapeU;
uniform float uTurn;
uniform vec2 uRelight;
varying vec2 vPos;
uniform vec4 uTint;
uniform vec4 uMono;
uniform float uBias;
uniform float uTime;
${COMMON}
vec4 tap(sampler2D t, vec2 uv, vec4 cell) {
  vec2 inside = step(vec2(0.0), uv) * step(uv, vec2(1.0));
  return texture2D(t, cell.xy + clamp(uv, 0.0, 1.0) * cell.zw, uBias) * inside.x * inside.y;
}
vec4 pick(sampler2D t, vec2 uv, vec4 cell) {
  if (uSmear <= 0.0) return tap(t, uv, cell);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 7; i++) sum += tap(t, uv + vec2((float(i) / 3.0 - 1.0) * uSmear, 0.0), cell);
  return sum / 7.0;
}
vec4 turned(sampler2D t, vec4 cell, vec2 span, vec2 shown, vec2 uv, float theta, out float seen) {
  float xi = (uv.x - shown.x) / shown.y;
  float inside = step(abs(xi), 1.0);
  float phi = asin(clamp(xi, -1.0, 1.0)) - theta;
  seen = clamp((1.5708 - abs(phi)) / 0.25, 0.0, 1.0) * inside;
  float bent = span.x + span.y * sin(clamp(phi, -1.5708, 1.5708));
  float straight = span.x + (uv.x - shown.x) * span.y / shown.y;
  return pick(t, vec2(mix(straight, bent, inside), uv.y), cell);
}
vec3 relit(vec3 c, vec2 span, vec2 uv) {
  float xi = clamp((uv.x - span.x) / span.y, -1.0, 1.0);
  vec3 n = normalize(vec3(xi, 0.12, sqrt(max(1.0 - xi * xi, 0.0)) + 0.08));
  vec3 key = normalize(vec3(-1.25, 1.35, 1.9));
  float wrap = (dot(n, key) + 0.5) / 1.5;
  float centre = (dot(normalize(vec3(0.0, 0.12, 1.08)), key) + 0.5) / 1.5;
  vec3 l = toLinear(c) * mix(1.0, clamp(wrap / centre, 0.0, 1.25), uRelight.x);
  float edge = 1.0 - n.z;
  float rim = edge * edge * edge * smoothstep(0.0, 0.6, xi);
  float gloss = pow(max(dot(n, normalize(key + vec3(0.0, 0.0, 1.0))), 0.0), 22.0);
  l += uRelight.x * (0.22 * rim * vec3(0.86, 0.92, 1.0) + 0.1 * gloss * dot(l, LUMA));
  return mix(c, toSrgb(max(l, 0.0)), smoothstep(uRelight.y, uRelight.y + 0.035, uv.y));
}
float partMask(vec2 uv) {
  return smoothstep(0.35, 0.65, texture2D(uFlow, uv).a);
}
vec4 shaded(vec4 c, float k) {
  return vec4(c.rgb * k, c.a);
}
vec4 hemPart(vec4 a, vec4 b, vec2 uv) {
  float top = uPart.x, low = uPart.y, hem = uPart.w;
  float gather = clamp(1.0 - (hem - top) / (low - top), 0.0, 1.0);
  vec2 src = vec2(uv.x, top + (uv.y - top) * (low - top) / max(hem - top, 0.0005));
  float worn = step(top, uv.y) * step(uv.y, hem);
  vec4 cloth = pick(uA, src, uCellA) * partMask(src) * worn;
  cloth.rgb *= 1.0 + 0.055 * gather * sin(src.y * 170.0 + uv.x * 11.0);
  vec4 rest = a * (1.0 - partMask(uv) * step(top, uv.y));
  vec4 bare = uv.y > low ? mix(a, b, smoothstep(0.0, 0.2, uT)) : b;
  float shadow = 1.0 - 0.4 * exp(-max(uv.y - hem, 0.0) / 0.014) * step(0.002, gather);
  vec4 under = mix(rest, shaded(bare, shadow), smoothstep(hem - 0.002, hem + 0.002, uv.y));
  return cloth + under * (1.0 - cloth.a);
}
vec4 doorPart(vec4 a, vec4 b, vec2 uv) {
  float c = cos(uPart2.x), s = sin(uPart2.x);
  float side = uv.x < uPart.x ? -1.0 : 1.0;
  float hinge = uPart.x + side * uPart.y;
  float d = (hinge - uv.x) * side;
  float along = d / max(c, 0.03);
  float k = clamp(along / uPart.y, 0.0, 1.0);
  vec2 src = vec2(hinge - side * along, uPart.z + (uv.y - uPart.z) / (1.0 + uPart.w * s * k));
  float open = uPart.y * c;
  vec4 leaf = pick(uA, src, uCellA) * partMask(src) * step(0.0, d) * step(along, uPart.y);
  leaf.rgb *= mix(1.0, 0.58, s) + 0.3 * s * smoothstep(0.8, 1.0, k);
  leaf *= 1.0 - smoothstep(1.0, 1.4, uPart2.x);
  vec4 rest = a * (1.0 - partMask(uv));
  float shadow = 1.0 - 0.36 * exp(-max(d - open, 0.0) / 0.035) * step(0.002, s);
  vec4 under = mix(rest, shaded(b, shadow), max(smoothstep(open, open + 0.008, d), step(d, 0.0)));
  return leaf + under * (1.0 - leaf.a);
}
vec4 zipPart(vec4 b, vec2 uv) {
  float slider = uPart.w;
  float above = slider - uv.y;
  float dx = uv.x - uPart.x;
  float pinch = clamp(1.0 - above / uPart2.x, 0.0, 1.0) * step(0.0, above) * step(uPart2.y, uv.y) * step(slider, uPart2.z);
  float reach = 1.0 - smoothstep(uPart.y, uPart.z, abs(dx));
  vec4 open = pick(uA, vec2(uv.x + sign(dx) * uPart.y * pinch * reach, uv.y), uCellA);
  vec4 col = mix(open, b, smoothstep(-0.004, 0.004, -above));
  float live = step(uPart2.y, slider) * step(slider, uPart2.z);
  float pull = 1.0 - smoothstep(7.0, 9.5, length(vec2(dx * 1024.0, (uv.y - slider - 0.007) * 1536.0 * 0.62)));
  float glint = 0.72 + 0.5 * smoothstep(4.0, -4.0, dx * 1024.0 + (uv.y - slider) * 1536.0);
  return mix(col, vec4(vec3(0.74, 0.75, 0.79) * glint, 1.0), pull * live * col.a);
}
vec2 front(vec2 uv, vec4 dye, float t) {
  vec2 q = (uv - uBox.xy) / uBox.zw - 0.5;
  float f = dot(q, dye.xy) + 0.5 + (noise(uv * 14.0) - 0.5) * dye.z;
  float s = dye.w;
  float e = t * (1.0 + 2.0 * s) - s;
  float d = (f - e) / (s * 0.9);
  float lit = exp(-d * d) * step(0.002, t) * step(t, 0.998);
  return vec2(1.0 - smoothstep(e - s, e + s, f), lit);
}
vec3 recolor(vec3 c, vec3 refP, vec3 refM, vec2 uv, float side) {
  vec3 l0 = toLinear(c);
  vec3 l = l0;
  vec2 on = mix(uOn.xy, uOn.zw, side);
  float wP = on.x * smoothstep(0.03, 0.13, c.b - max(c.r, c.g));
  float wM = on.y * smoothstep(0.04, 0.15, c.g - c.b) * smoothstep(-0.08, -0.01, c.r - c.g);
  if (wP > 0.001) {
    vec2 fr = uSplit > 0.5 ? vec2(side, 0.0) : front(uv, uDyeP, uCt.x);
    vec3 target = mix(mix(uP0, refP, uNative.x), mix(uP1, refP, uNative.y), fr.x);
    float k = clamp((l0.b - l0.r) / max(refP.b - refP.r, 0.001), 0.0, 3.0);
    float kc = k < 1.0 ? k : 1.0 + (k - 1.0) * 0.4;
    float sheen = fr.y * (0.03 + 0.1 * dot(l0, LUMA));
    l = mix(l, l0 + (target - refP) * kc + sheen, wP);
  }
  if (wM > 0.001) {
    vec2 fr = front(uv, uDyeM, uCt.y);
    float scale = dot(refM, LUMA) / 0.536;
    vec3 target = mix(mix(uM0 * scale, refM, uNative.z), mix(uM1 * scale, refM, uNative.w), fr.x);
    float k = clamp((l0.r - l0.b) / max(refM.r - refM.b, 0.001), 0.0, 2.2);
    float peak = smoothstep(0.75, 1.25, k);
    float twinkle = 0.5 + 0.5 * sin(uTime * 1.1 + uv.x * 37.0 - uv.y * 29.0);
    l = mix(l, l0 + (target - refM) * k + fr.y * 0.4 * vec3(1.0, 0.97, 0.9) + peak * twinkle * 0.07, wM);
  }
  if (uMono.a > 0.0) {
    float y = dot(l, LUMA) / uMono.a;
    l = uMono.rgb * (y < 1.0 ? y : 1.0 + (y - 1.0) * 0.6);
  }
  return toSrgb(max(l, 0.0));
}
vec3 paint(vec4 s, vec3 refP, vec3 refM, vec2 uv, float side) {
  return s.a > 0.003 ? recolor(s.rgb / s.a, refP, refM, uv, side) : vec3(0.0);
}
float swatchCover() {
  float m = 0.0;
  for (int i = 0; i < 3; i++) {
    vec2 d = vPos - uCards[i].xy;
    float c = cos(uCardRot[i]), s = sin(uCardRot[i]);
    vec2 e = uCards[i].zw - abs(vec2(c * d.x + s * d.y, c * d.y - s * d.x));
    m = max(m, smoothstep(-0.004, 0.014, min(e.x, e.y)) * uCardOn[i]);
  }
  return m;
}
void main() {
  vec2 uv = vUv;
  if (uSquash.y != 1.0 && uv.y < uSquash.x) uv.y = uSquash.x - (uSquash.x - uv.y) * uSquash.y;
  vec2 span = uRelight.x > 0.0 ? texture2D(uShapeA, vec2(uShapeU.x, uv.y)).rg : vec2(0.5, 0.25);
  vec4 result;
  if (uMode < 0.5) {
    vec4 a = pick(uA, uv, uCellA);
    result = vec4(paint(a, uRefPA, uRefMA, uv, 0.0) * a.a, a.a);
  } else if (uMode < 1.5) {
    float t = uT;
    float lo = 0.5 / 512.0;
    float hx = clamp(uv.x * 0.5, lo, 0.5 - lo);
    vec2 fab = (texture2D(uFlow, vec2(hx + uHalf.x, uv.y)).rg - 0.5) * uAmp;
    vec2 fba = (texture2D(uFlow, vec2(hx + uHalf.y, uv.y)).rg - 0.5) * uAmp;
    vec2 ua = uv + (-(1.0 - t) * t * fab + t * t * fba);
    vec2 ub = uv + ((1.0 - t) * (1.0 - t) * fab - t * (1.0 - t) * fba);
    vec4 a = pick(uA, ua, uCellA);
    vec4 b = pick(uB, ub, uCellB);
    float sa = (texture2D(uFlow, vec2(clamp(ua.x * 0.5, lo, 0.5 - lo) + uHalf.x, ua.y)).b - 0.5) * 0.12;
    float sb = (texture2D(uFlow, vec2(clamp(ub.x * 0.5, lo, 0.5 - lo) + uHalf.y, ub.y)).b - 0.5) * 0.12;
    float k = t * t * (3.0 - 2.0 * t);
    float wa = a.a * (1.0 - k);
    float wb = b.a * k;
    vec3 col = (paint(a, uRefPA, uRefMA, uv, 0.0) * wa + paint(b, uRefPB, uRefMB, uv, 1.0) * wb) / max(wa + wb, 0.0001);
    float shape = clamp(mix(sa, sb, k) / (1.5 * uPx) + 0.5, 0.0, 1.0);
    float differ = abs(a.a - b.a) * clamp(min(t, 1.0 - t) / 0.12, 0.0, 1.0);
    float alpha = mix(wa + wb, shape, differ);
    result = vec4(col * alpha, alpha);
  } else if (uMode < 2.5) {
    vec4 a = pick(uA, uv, uCellA);
    vec4 b = pick(uB, uv, uCellB);
    vec2 q = uv - uWipe.xy;
    float linear = dot((uv - uBox.xy) / uBox.zw - 0.5, uWipe2.xy) + 0.5;
    float around = (3.14159265 - atan(-q.y, q.x)) / 6.2831853;
    float f = mix(linear, around, uWipe.z) * uWipe.w + (noise(uv * 22.0) - 0.5) * uWipe2.z;
    float s = uWipe2.w;
    float e = uT * (1.0 + 2.0 * s) - s;
    float sweep = 1.0 - smoothstep(e - s, e + s, f);
    float whole = uT * uT * (3.0 - 2.0 * uT);
    float before = 1.0 - smoothstep(-0.08 - 2.0 * s, -2.0 * s, f);
    float k = mix(sweep, whole, max(smoothstep(0.92, 1.08, f), before));
    float d = (f - e) / (s * 1.2);
    float lit = exp(-d * d) * step(0.002, uT) * step(uT, 0.998) * step(f, 1.0);
    vec3 col = paint(a, uRefPA, uRefMA, uv, 0.0) * a.a * (1.0 - k) + paint(b, uRefPB, uRefMB, uv, 1.0) * b.a * k;
    float alpha = a.a * (1.0 - k) + b.a * k;
    result = vec4(col + lit * 0.22 * alpha, alpha);
  } else if (uMode < 3.5) {
    vec4 a = pick(uA, uv, uCellA);
    vec4 b = pick(uB, uv, uCellB);
    if (uKind < 0.5) result = mix(hemPart(a, b, uv), b, uPart2.w);
    else if (uKind < 1.5) result = mix(doorPart(a, b, uv), b, uPart2.w);
    else result = zipPart(b, uv);
  } else if (uMode < 4.5) {
    vec2 spanA = texture2D(uShapeA, vec2(uShapeU.x, uv.y)).rg;
    vec2 spanB = texture2D(uShapeB, vec2(uShapeU.y, uv.y)).rg;
    span = mix(spanA, spanB, uTurn);
    float seenA, seenB;
    vec4 a = turned(uA, uCellA, spanA, span, uv, uTurn * 0.7854, seenA);
    vec4 b = turned(uB, uCellB, spanB, span, uv, (uTurn - 1.0) * 0.7854, seenB);
    float wa = (1.0 - uT) * (0.15 + 0.85 * seenA);
    float wb = uT * (0.15 + 0.85 * seenB);
    float sum = max(wa + wb, 0.0001);
    vec3 col = (paint(a, uRefPA, uRefMA, uv, 0.0) * a.a * wa + paint(b, uRefPB, uRefMB, uv, 1.0) * b.a * wb) / sum;
    result = vec4(col, (a.a * wa + b.a * wb) / sum);
  } else {
    vec4 a = pick(uA, uv, uCellA);
    vec4 b = pick(uB, uv, uCellB);
    vec3 col = paint(a, uRefPA, uRefMA, uv, 0.0) * a.a * (1.0 - uT) + paint(b, uRefPB, uRefMB, uv, 1.0) * b.a * uT;
    result = vec4(col, a.a * (1.0 - uT) + b.a * uT);
  }
  if (uRelight.x > 0.0 && result.a > 0.003) result.rgb = relit(result.rgb / result.a, span, uv) * result.a;
  if (uSweep > 0.5 && result.a > 0.003) {
    vec3 c = result.rgb / result.a;
    float grey = toSrgb(vec3(dot(toLinear(c), LUMA))).r;
    grey = clamp(0.5 + (grey - 0.5) * 1.1, 0.0, 1.0);
    result.rgb = mix(vec3(grey), c, swatchCover()) * result.a;
  }
  gl_FragColor = vec4(result.rgb * uTint.rgb, result.a) * uTint.a * (1.0 - smoothstep(uFloor - 0.0015, uFloor + 0.0015, vPos.y));
}`;

const STAGE_VERT = `#version 300 es
in vec2 aPos;
in vec2 aUv;
void main() {
  gl_Position = vec4(aPos + aUv * 0.0, 0.0, 1.0);
}`;

const STAGE = `#version 300 es
precision highp float;
out vec4 outColor;
uniform vec2 uRes;
uniform vec3 uCam;
uniform vec3 uEye;
uniform vec3 uRoom;
uniform vec4 uPl;
uniform float uShape;
uniform vec3 uWall;
uniform vec3 uPlinth;
uniform vec4 uLight;
uniform vec4 uFill;
uniform sampler2D uProd;
uniform vec4 uExt;
uniform vec4 uProdK;
uniform vec3 uRing;
uniform float uTime;

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; }
  return s;
}
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

float sdPlinth(vec3 p) {
  float hy = uPl.z * 0.5;
  vec3 q = p + vec3(0.0, hy, 0.0);
  float r = uPl.w;
  vec2 dc = vec2(length(q.xz) - uPl.x, abs(q.y) - hy) + r;
  float cyl = min(max(dc.x, dc.y), 0.0) + length(max(dc, 0.0)) - r;
  vec3 db = abs(q) - vec3(uPl.x, hy, uPl.y) + r;
  float box = length(max(db, 0.0)) + min(max(db.x, max(db.y, db.z)), 0.0) - r;
  return mix(cyl, box, uShape);
}
vec3 plinthNormal(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float e = 0.0008;
  return normalize(k.xyy * sdPlinth(p + k.xyy * e) + k.yyx * sdPlinth(p + k.yyx * e) + k.yxy * sdPlinth(p + k.yxy * e) + k.xxx * sdPlinth(p + k.xxx * e));
}
float march(vec3 ro, vec3 rd, float tmax, out vec2 graze) {
  graze = vec2(1e9, 0.0);
  vec3 hi = vec3(uPl.x + 0.02, 0.02, max(uPl.x, uPl.y) + 0.02);
  vec3 lo = vec3(-hi.x, -uPl.z - 0.02, -hi.z);
  vec3 inv = 1.0 / rd;
  vec3 t0 = (lo - ro) * inv, t1 = (hi - ro) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  float near = max(max(tn.x, tn.y), tn.z), far = min(min(min(tf.x, tf.y), tf.z), tmax);
  if (near > far || far < 0.0) return 1e9;
  float t = max(near, 0.0);
  for (int i = 0; i < 56; i++) {
    float d = sdPlinth(ro + rd * t);
    if (d < 0.0004) return t;
    if (d < graze.x) graze = vec2(d, t);
    t += d * 0.9;
    if (t > far) break;
  }
  return 1e9;
}
float plinthShadow(vec3 p, vec3 l) {
  vec3 hi = vec3(uPl.x + 0.06, 0.05, max(uPl.x, uPl.y) + 0.06);
  vec3 lo = vec3(-hi.x, -uPl.z - 0.05, -hi.z);
  vec3 inv = 1.0 / l;
  vec3 t0 = (lo - p) * inv, t1 = (hi - p) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  if (max(max(tn.x, tn.y), tn.z) > min(min(tf.x, tf.y), tf.z) || min(min(tf.x, tf.y), tf.z) < 0.0) return 1.0;
  float res = 1.0, t = 0.015;
  for (int i = 0; i < 22; i++) {
    float h = sdPlinth(p + l * t);
    if (h < 0.0006) return 0.0;
    res = min(res, 7.0 * h / t);
    t += clamp(h, 0.012, 0.14);
    if (t > 2.4) break;
  }
  return clamp(res, 0.0, 1.0);
}
float plinthAO(vec3 p, vec3 n) {
  if (sdPlinth(p) > 0.3) return 1.0;
  float occ = 0.0, sca = 1.0;
  for (int i = 0; i < 4; i++) {
    float h = 0.02 + 0.07 * float(i);
    occ += (h - sdPlinth(p + n * h)) * sca;
    sca *= 0.6;
  }
  return clamp(1.0 - 1.5 * occ, 0.35, 1.0);
}

vec4 prod(vec2 at, float blur) {
  vec2 uv = (at - vec2(0.0, uProdK.y) - uExt.xy) * uExt.zw;
  vec2 edge = smoothstep(vec2(0.0), vec2(0.02), uv) * smoothstep(vec2(0.0), vec2(0.02), 1.0 - uv);
  float texels = blur * uProdK.w;
  float lod = log2(max(texels, 1.0));
  vec2 o = vec2(blur) * uExt.zw * 0.5;
  vec4 s = textureLod(uProd, uv, lod) * 0.4
    + textureLod(uProd, uv + o * vec2(0.9, 0.35), lod) * 0.15
    + textureLod(uProd, uv + o * vec2(-0.35, 0.9), lod) * 0.15
    + textureLod(uProd, uv + o * vec2(-0.9, -0.35), lod) * 0.15
    + textureLod(uProd, uv + o * vec2(0.35, -0.9), lod) * 0.15;
  return s * edge.x * edge.y * uProdK.x;
}
float prodShadow(vec3 p, vec3 l) {
  float s = 0.0;
  for (int k = 0; k < 2; k++) {
    float zb = (float(k) - 0.5) * uProdK.z;
    float t = (zb - p.z) / l.z;
    if (t > 0.0) {
      vec3 h = p + l * t;
      s = max(s, prod(vec2(h.x, -h.y), 0.006 + t * 0.085).a);
    }
  }
  return 1.0 - 0.92 * s;
}
float prodContact(vec3 p, vec3 n) {
  if (n.y < 0.6 || p.y < -0.01) return 1.0;
  float dz = abs(p.z);
  float a = prod(vec2(p.x, -0.012), 0.012 + dz * 0.6).a;
  float grounded = 1.0 - clamp(-uProdK.y / 0.03, 0.0, 1.0);
  return 1.0 - 0.6 * a * exp(-dz / (uProdK.z * 1.4 + 0.012)) * grounded;
}

vec3 keyLight(vec3 p, out vec3 l) {
  vec3 d = uLight.xyz - p;
  float dist = length(d);
  l = d / dist;
  vec3 aim = normalize(vec3(0.12, 0.05, -0.3) - uLight.xyz);
  vec3 right = normalize(cross(aim, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(right, aim);
  vec2 q = vec2(dot(-d, right), dot(-d, up)) / max(dot(-d, aim), 0.01);
  float spot = smoothstep(1.3, 0.15, length(q * vec2(1.0, 1.2)));
  vec2 w = q * 2.1 + vec2(0.16 * sin(uTime * 0.07) + 0.3, 0.12);
  float bars = smoothstep(0.02, 0.2, abs(fract(w.x) - 0.5)) * smoothstep(0.02, 0.2, abs(fract(w.y * 0.62) - 0.5));
  float d0 = length(uLight.xyz);
  return vec3(1.0, 0.985, 0.955) * uLight.w * spot * mix(1.0, bars, uFill.y) * (d0 * d0) / (dist * dist);
}

vec3 lit(vec3 p, vec3 n, vec3 rd, vec3 albedo, bool onPlinth) {
  vec3 l;
  vec3 key = keyLight(p, l);
  float ndl = max(dot(n, l), 0.0);
  float sh = ndl > 0.0 ? plinthShadow(p + n * 0.004, l) * prodShadow(p, l) : 0.0;
  float ao = plinthAO(p, n);
  vec3 amb = mix(uWall * 0.8, vec3(1.0), 0.5 + 0.5 * n.y) * uFill.x;
  vec3 col = albedo * (key * ndl * sh + amb * ao) * prodContact(p, n);
  if (onPlinth) {
    vec3 hv = normalize(l - rd);
    col += key * sh * pow(max(dot(n, hv), 0.0), 70.0) * 0.1;
    vec3 r = reflect(rd, n);
    if (n.y > 0.8 && r.z < -1e-4) {
      float tr = -p.z / r.z;
      if (tr > 0.0) {
        vec3 h = p + r * tr;
        vec4 s = prod(vec2(h.x, -h.y), 0.003 + tr * 0.22);
        float fres = 0.04 + 0.96 * pow(1.0 - max(dot(n, -rd), 0.0), 5.0);
        col = mix(col, toLinear(s.rgb / max(s.a, 0.001)) * 0.9, s.a * fres * 0.5);
      }
    }
  }
  return col;
}
vec3 ringChip(float turn) {
  float h = floor(turn * 36.0) / 36.0;
  vec3 c = 0.5 + 0.5 * cos(6.2831853 * (h + vec3(0.0, 0.33, 0.67)));
  return toLinear(mix(vec3(dot(c, LUMA)), c, 0.8) * 0.92);
}
vec3 plinthAt(vec3 p, vec3 rd) {
  vec3 n = plinthNormal(p);
  vec3 albedo = uPlinth * (0.97 + 0.06 * fbm(p.xz * 14.0 + p.y * 9.0));
  if (uRing.y > 0.002 && abs(n.y) < 0.4) {
    float turn = atan(p.z, p.x) / 6.2831853 + uRing.x;
    vec3 chips = vec3(0.0);
    for (int i = 0; i < 5; i++) chips += ringChip(turn + (float(i) - 2.0) * 0.25 * uRing.z) * 0.2;
    float cell = fract(turn * 36.0);
    float seam = mix(smoothstep(0.0, 0.08, cell) * smoothstep(1.0, 0.92, cell), 1.0, clamp(abs(uRing.z) * 50.0, 0.0, 1.0));
    float v = -p.y / uPl.z;
    float band = smoothstep(0.14, 0.22, v) * smoothstep(0.86, 0.78, v);
    albedo = mix(albedo, chips, uRing.y * seam * band);
  }
  return lit(p, n, rd, albedo, true);
}

void main() {
  vec2 px = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 at = (px - uCam.xy) * uCam.z;
  vec3 ro = uEye;
  vec3 rd = normalize(vec3(at.x, -at.y, 0.0) - ro);

  float H = uRoom.x, Zw = uRoom.y, rc = uRoom.z;
  float tF = rd.y < -1e-5 ? (-H - ro.y) / rd.y : 1e9;
  float tW = (-Zw - ro.z) / rd.z;
  float t = min(tF, tW);
  vec3 p = ro + rd * t;
  vec3 n = tF < tW ? vec3(0.0, 1.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec2 cc = vec2(-H + rc, -Zw + rc);
  if (p.y < cc.x && p.z < cc.y) {
    vec2 o = ro.yz - cc, d = rd.yz;
    float a = dot(d, d), b = dot(o, d), c = dot(o, o) - rc * rc;
    t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;
    p = ro + rd * t;
    n = normalize(vec3(0.0, cc - p.yz));
  }
  vec2 graze;
  float tP = march(ro, rd, t, graze);
  vec3 col;
  if (tP < t) {
    col = plinthAt(ro + rd * tP, rd);
  } else {
    col = lit(p, n, rd, uWall * (0.985 + 0.03 * fbm(vec2(p.x, p.y - p.z) * 9.0)), false);
    float pixel = uCam.z * graze.y / length(uEye);
    if (graze.x < pixel) col = mix(plinthAt(ro + rd * graze.y, rd), col, graze.x / pixel);
  }
  col = mix(col, 0.8 + 0.2 * tanh((col - 0.8) / 0.2), step(0.8, col));
  vec3 shown = toSrgb(col);
  vec2 uv = (at - vec2(0.0, uProdK.y) - uExt.xy) * uExt.zw;
  vec4 piece = (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) ? texture(uProd, uv) * uProdK.x : vec4(0.0);
  if (piece.a > 0.0) {
    vec3 toKey;
    float fall = dot(keyLight(vec3(at.x, -at.y, 0.0), toKey), LUMA) / max(uLight.w, 0.001);
    float raised = smoothstep(0.0, 0.06, uProdK.y - at.y);
    vec3 bounce = uPlinth / max(max(uPlinth.r, uPlinth.g), max(uPlinth.b, 0.001));
    piece.rgb *= mix(1.0, fall, 0.35) * (0.6 + 0.4 * uLight.w / 1.16) * mix(0.9 * mix(vec3(1.0), bounce, 0.2), vec3(1.0), raised);
  }
  shown = piece.rgb + shown * (1.0 - piece.a);
  vec2 v = (gl_FragCoord.xy / uRes - 0.5) * vec2(1.05, 1.0);
  shown *= 1.0 - uFill.w * smoothstep(0.3, 0.95, length(v));
  shown += (hash(gl_FragCoord.xy) + hash(gl_FragCoord.xy + 17.3) - 1.0) * uFill.z;
  outColor = vec4(shown, 1.0);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader) || "shader failed");
  return shader;
}

function program(gl, vert, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(p, 0, "aPos");
  gl.bindAttribLocation(p, 1, "aUv");
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link failed");
  const u = {};
  const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i += 1) {
    const info = gl.getActiveUniform(p, i);
    u[info.name] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

const FULL = new Float32Array([-1, -1, 0, 0, 1, -1, 0, 0, -1, 1, 0, 0, 1, 1, 0, 0]);

export function createRenderer(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, premultipliedAlpha: true, powerPreference: "high-performance" });
  if (!gl) return null;

  const programs = { strand: program(gl, VERT, STRAND), sprite: program(gl, VERT, SPRITE), stage: program(gl, STAGE_VERT, STAGE) };
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 16, 0);
  gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 16, 8);
  gl.disable(gl.DEPTH_TEST);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const blank = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, blank);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));

  const layer = { tex: gl.createTexture(), fbo: gl.createFramebuffer(), size: 0 };
  function sizeLayer(size) {
    if (layer.size === size) return;
    layer.size = size;
    gl.bindTexture(gl.TEXTURE_2D, layer.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, layer.tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  let current = null;
  let view = [1, 1, 0, 0];
  function select(name) {
    const prog = programs[name];
    if (current !== prog) {
      gl.useProgram(prog.p);
      current = prog;
    }
    if (prog.u.uView) gl.uniform4f(prog.u.uView, view[0], view[1], view[2], view[3]);
    return prog.u;
  }
  function bind(unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex || blank);
  }
  function draw(vertices, count) {
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, count);
  }

  return {
    gl,
    select,
    bind,
    draw,
    maxLayer: Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE)),
    beginLayer(size, extent) {
      sizeLayer(size);
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.fbo);
      gl.viewport(0, 0, size, size);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      view = [2 / extent.w, 2 / extent.h, -1 - (2 * extent.x0) / extent.w, -1 - (2 * extent.y0) / extent.h];
    },
    endLayer() {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      bind(0, layer.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    },
    stage(set) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.disable(gl.BLEND);
      const u = select("stage");
      bind(0, layer.tex);
      gl.uniform1i(u.uProd, 0);
      gl.uniform2f(u.uRes, canvas.width, canvas.height);
      gl.uniform3fv(u.uCam, set.cam);
      gl.uniform3fv(u.uEye, set.eye);
      gl.uniform3fv(u.uRoom, set.room);
      gl.uniform4fv(u.uPl, set.plinth);
      gl.uniform1f(u.uShape, set.shape);
      gl.uniform3fv(u.uWall, set.wall);
      gl.uniform3fv(u.uPlinth, set.plinthColour);
      gl.uniform4fv(u.uLight, set.light);
      gl.uniform4fv(u.uFill, set.fill);
      gl.uniform4fv(u.uExt, set.extent);
      gl.uniform4fv(u.uProdK, set.piece);
      gl.uniform3fv(u.uRing, set.ring);
      gl.uniform1f(u.uTime, set.time);
      draw(FULL, 4);
    },
    texture(image, { data = false, repeat = false } = {}) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, !data);
      gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (!data) gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, data ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR);
      return tex;
    },
    silhouette(image, cells) {
      const wide = 256;
      const tall = 192;
      const board = document.createElement("canvas");
      board.width = wide * cells.cols;
      board.height = tall * cells.rows;
      const ctx = board.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0, board.width, board.height);
      const alpha = ctx.getImageData(0, 0, board.width, board.height).data;
      const count = cells.cols * cells.rows;
      const spans = new Float32Array(count * tall * 2);
      for (let cell = 0; cell < count; cell += 1) {
        const x0 = (cell % cells.cols) * wide;
        const y0 = Math.floor(cell / cells.cols) * tall;
        const left = new Float32Array(tall);
        const right = new Float32Array(tall);
        for (let y = 0; y < tall; y += 1) {
          const row = ((y0 + y) * board.width + x0) * 4 + 3;
          let a = 0;
          let b = wide - 1;
          while (a < wide && alpha[row + a * 4] < 128) a += 1;
          while (b > a && alpha[row + b * 4] < 128) b -= 1;
          const empty = a >= wide;
          left[y] = empty ? wide / 2 - 1 : a;
          right[y] = empty ? wide / 2 + 1 : b + 1;
        }
        for (let y = 0; y < tall; y += 1) {
          let l = 0;
          let rr = 0;
          let weight = 0;
          for (let k = -5; k <= 5; k += 1) {
            const at = Math.min(tall - 1, Math.max(0, y + k));
            const w = Math.exp(-(k * k) / 10.6);
            l += left[at] * w;
            rr += right[at] * w;
            weight += w;
          }
          const slot = (y * count + cell) * 2;
          spans[slot] = (l + rr) / (2 * weight * wide);
          spans[slot + 1] = Math.max((rr - l) / (2 * weight * wide), 0.004);
        }
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, count, tall, 0, gl.RG, gl.FLOAT, spans);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      return tex;
    },
    release(tex) {
      gl.deleteTexture(tex);
    },
    lost() {
      return gl.isContextLost();
    },
  };
}

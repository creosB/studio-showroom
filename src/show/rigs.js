import { FLAPS, PLATES, RINGS } from "./assets";
import { CORD, FABRIC, LEATHER, METAL, PEARL, STONE } from "./catalog";
import RUNWAY from "./looks.json";

const clamp01 = (x) => Math.min(1, Math.max(0, x));
const ease = (t) => t * t * (3 - 2 * t);
const smooth = (a, b, x) => ease(clamp01((x - a) / (b - a)));
const lerp = (a, b, t) => a + (b - a) * t;

class Spring {
  constructor(value, stiffness = 8, damping = 1) {
    this.x = value;
    this.v = 0;
    this.to = value;
    this.w = stiffness;
    this.z = damping;
  }
  update(dt) {
    this.v += (this.w * this.w * (this.to - this.x) - 2 * this.z * this.w * this.v) * dt;
    this.x += this.v * dt;
  }
  get busy() {
    return Math.abs(this.to - this.x) > 0.0005 || Math.abs(this.v) > 0.002;
  }
}

class Tone {
  constructor(colour, dur = 0.75) {
    this.a = colour;
    this.b = colour;
    this.t = 1;
    this.dur = dur;
  }
  set(colour) {
    if (colour === this.b) return;
    this.a = this.t < 0.5 ? this.a : this.b;
    this.b = colour;
    this.t = 0;
  }
  update(dt) {
    if (this.t < 1) this.t = Math.min(1, this.t + dt / this.dur);
  }
  get busy() {
    return this.t < 1;
  }
}

class Blend {
  constructor(value, dur = 0.75) {
    this.a = value;
    this.b = value;
    this.t = 0;
    this.dir = 0;
    this.next = null;
    this.dur = dur;
  }
  get moving() {
    return this.t > 0 || this.dir !== 0;
  }
  set(value) {
    if (!this.moving) {
      if (value !== this.a) {
        this.b = value;
        this.dir = 1;
      }
      return;
    }
    if (value === this.b) {
      this.dir = 1;
      this.next = null;
    } else if (value === this.a) {
      this.dir = -1;
      this.next = null;
    } else {
      this.next = value;
      this.dir = this.t > 0.5 ? 1 : -1;
    }
  }
  update(dt) {
    if (this.dir === 0) return;
    this.t += (this.dir * dt * (this.next ? 2.2 : 1)) / this.dur;
    if (this.t >= 1) {
      this.a = this.b;
      this.t = 0;
      this.dir = 0;
    } else if (this.t <= 0) {
      this.t = 0;
      this.dir = 0;
    }
    if (this.dir === 0 && this.next !== null) {
      const next = this.next;
      this.next = null;
      if (next !== this.a) {
        this.b = next;
        this.dir = 1;
      }
    }
  }
  get goal() {
    if (!this.moving) return this.a;
    return this.next ?? (this.dir < 0 ? this.a : this.b);
  }
  weight(value) {
    if (!this.moving) return value === this.a ? 1 : 0;
    const e = ease(this.t);
    return value === this.a ? 1 - e : value === this.b ? e : 0;
  }
}

const SETS = { leather: LEATHER, stone: STONE, metal: METAL };
const standing = (plate, size) => ({ x: 0, y: 0, size, pu: (plate.box[0] + plate.box[2]) / 2, pv: plate.box[3] });

function flowOf(flows, a, b) {
  if (flows[`${a}>${b}`]) return { name: flows[`${a}>${b}`], swap: false };
  return { name: flows[`${b}>${a}`], swap: true };
}

class Strap {
  static needs = ["strip:leather", "strip:chain"];
  constructor(cfg, state, size) {
    this.c = cfg;
    this.size = size;
    this.kind = new Blend(state.strap, 1.2);
    this.len = new Spring(cfg.lengths[state.drop], 4.4, 0.6);
    this.sway = new Spring(0, 5, 0.16);
    this.longest = Math.max(...Object.values(cfg.lengths)) * size;
  }
  set(state) {
    this.kind.set(state.strap);
    const to = this.c.lengths[state.drop];
    if (to !== this.len.to) {
      this.sway.v += to > this.len.to ? 0.9 : -0.9;
      this.len.to = to;
    }
  }
  update(dt) {
    this.kind.update(dt);
    this.len.update(dt);
    this.sway.update(dt);
  }
  ringY(place) {
    const [l, r] = RINGS[this.c.rings];
    return ((l[1] + r[1]) / 2 - place.pv) * this.size;
  }
  top(place) {
    return this.ringY(place) - Math.max(0.04, this.len.x) * this.size;
  }
  draw(pen, place, P, M) {
    const [l, r] = RINGS[this.c.rings];
    const x0 = (l[0] - place.pu) * this.size;
    const x1 = (r[0] - place.pu) * this.size;
    const y0 = this.ringY(place);
    const rise = y0 - this.top(place);
    const lean = this.sway.x * rise * 0.2 + Math.sin(pen.time * 0.6) * 0.003 * pen.life;
    const count = 60;
    const pts = new Float32Array((count + 1) * 2);
    for (let i = 0; i <= count; i += 1) {
      const a = (Math.PI * i) / count;
      const up = Math.sin(a);
      pts[i * 2] = (x0 + x1) / 2 - ((x1 - x0) / 2) * Math.cos(a) + lean * up * up;
      pts[i * 2 + 1] = y0 - rise * up ** 0.9;
    }
    const k = this.kind;
    pen.strip(pts, this.c.width, { from: k.a, to: k.moving ? k.b : k.a, t: k.moving ? ease(k.t) : 0, P, M });
  }
}

class PlateRig {
  static needs(cfg) {
    const plates = cfg.shape ? Object.values(cfg.shape.plates) : [cfg.base];
    const flows = cfg.shape?.flows ? Object.values(cfg.shape.flows) : [];
    return [...plates.map((p) => `plate:${p}`), ...flows.map((f) => `flow:${f}`), ...(cfg.strap ? Strap.needs : [])];
  }
  constructor(cfg, state) {
    this.c = cfg;
    this.shape = cfg.shape ? new Blend(state[cfg.shape.key], cfg.shape.dur) : null;
    this.P = cfg.P ? new Tone(SETS[cfg.P][state[cfg.P]]) : null;
    this.M = cfg.M ? new Tone(METAL[state[cfg.M]], 0.65) : null;
    this.ref = PLATES[cfg.base];
    this.place = standing(this.ref, cfg.size);
    this.strap = cfg.strap ? new Strap(cfg.strap, state, cfg.size) : null;
    const heights = cfg.shape ? Object.keys(cfg.shape.plates).map((value) => this.heightOf(value)) : [this.heightOf()];
    this.tallest = Math.max(...heights, this.strap ? this.strap.longest - this.strap.ringY(this.place) : 0);
  }
  set(state) {
    const c = this.c;
    this.shape?.set(state[c.shape.key]);
    this.P?.set(SETS[c.P][state[c.P]]);
    this.M?.set(METAL[state[c.M]]);
    this.strap?.set(state);
  }
  update(dt) {
    this.shape?.update(dt);
    this.P?.update(dt);
    this.M?.update(dt);
    this.strap?.update(dt);
  }
  heightOf(value) {
    const s = this.c.shape;
    if (s?.heights) return s.heights[value];
    const p = s ? PLATES[s.plates[value]] : this.ref;
    return (p.box[3] - p.box[1]) * this.c.size;
  }
  focus() {
    const s = this.shape;
    const w = (this.ref.box[2] - this.ref.box[0]) * this.c.size;
    const body = s ? lerp(this.heightOf(s.a), this.heightOf(s.b), s.moving ? ease(s.t) : 0) : this.heightOf();
    return { h: this.strap ? Math.max(body, -this.strap.top(this.place)) : body, w };
  }
  reach() {
    return { w: (this.ref.box[2] - this.ref.box[0]) * this.c.size + 0.05, h: this.tallest + 0.03 };
  }
  draw(pen) {
    const c = this.c;
    const place = this.place;
    const look = { P: this.P, M: this.M, box: this.ref.box, dyeP: c.dyeP };
    this.strap?.draw(pen, place, this.P, this.M);
    const s = this.shape;
    if (!s) return pen.plate(c.base, place, look);
    const names = c.shape.plates;
    if (c.shape.squash) {
      const [line, factor] = PLATES[c.shape.squash].squash;
      look.squash = [line, factor / (1 + (factor - 1) * s.weight("long"))];
    }
    if (!s.moving) return pen.plate(names[s.a], place, look);
    const t = ease(s.t);
    if (c.shape.kind === "flow") {
      const flow = flowOf(c.shape.flows, s.a, s.b);
      return pen.morph(names[s.a], names[s.b], flow.name, flow.swap, t, place, look);
    }
    return pen.wipe(names[s.a], names[s.b], t, c.shape.wipe, place, look);
  }
}

const FLAP_ROWS = 14;

class FlapRig {
  static needs(cfg) {
    return [`plate:${cfg.name}`, `plate:${cfg.name}_flap`, `plate:${cfg.name}_under`, ...(cfg.strap ? Strap.needs : [])];
  }
  constructor(cfg, state) {
    this.c = cfg;
    this.plate = PLATES[cfg.name];
    this.flap = FLAPS[cfg.name];
    this.place = standing(this.plate, cfg.size);
    this.open = new Spring(state.view === "open" ? 1 : 0, 4.2, 0.78);
    this.P = new Tone(LEATHER[state.leather]);
    this.M = new Tone(METAL[state.metal], 0.65);
    this.strap = cfg.strap ? new Strap(cfg.strap, state, cfg.size) : null;
    this.hingeY = (this.flap.hinge - this.place.pv) * cfg.size;
    this.length = (this.flap.tip - this.flap.hinge) * cfg.size;
    this.body = (this.plate.box[3] - this.plate.box[1]) * cfg.size;
    this.mesh = new Float32Array((FLAP_ROWS + 1) * 8);
    this.cast = new Float32Array((FLAP_ROWS + 1) * 8);
  }
  set(state) {
    this.open.to = state.view === "open" ? 1 : 0;
    this.P.set(LEATHER[state.leather]);
    this.M.set(METAL[state.metal]);
    this.strap?.set(state);
  }
  update(dt) {
    this.open.update(dt);
    this.P.update(dt);
    this.M.update(dt);
    this.strap?.update(dt);
  }
  focus() {
    const lifted = this.length * 0.95 * clamp01(this.open.x) - this.hingeY;
    return { h: Math.max(this.body, lifted, this.strap ? -this.strap.top(this.place) : 0), w: (this.plate.box[2] - this.plate.box[0]) * this.c.size };
  }
  reach() {
    const strap = this.strap ? this.strap.longest - this.strap.ringY(this.place) : 0;
    return { w: (this.plate.box[2] - this.plate.box[0]) * this.c.size * 1.14 + 0.04, h: Math.max(this.body, this.length - this.hingeY, strap) + 0.03 };
  }
  draw(pen) {
    const { c, place, flap } = this;
    const size = c.size;
    const look = { P: this.P, M: this.M, box: this.plate.box };
    this.strap?.draw(pen, place, this.P, this.M);
    const amount = clamp01(this.open.x);
    if (amount < 0.0004) return pen.plate(c.name, place, look);

    pen.plate(`${c.name}_under`, place, { ...look, alpha: smooth(0, 0.03, amount) });
    const closed = 1 - smooth(0.03, 0.1, amount);
    if (closed > 0.002) pen.plate(c.name, place, { ...look, alpha: closed });

    const swing = amount * Math.PI * 0.94;
    const follow = Math.max(-0.5, Math.min(0.5, this.open.v * 0.16));
    const depth = size * 3.4;
    const step = this.length / FLAP_ROWS;
    let down = 0;
    let out = 0;
    for (let i = 0; i <= FLAP_ROWS; i += 1) {
      const f = i / FLAP_ROWS;
      const k = 1 / (1 - out / depth);
      const y = this.hingeY + down * k;
      const v = flap.hinge + f * (flap.tip - flap.hinge);
      const left = -place.pu * size * k;
      const right = (1 - place.pu) * size * k;
      this.mesh.set([left, y, 0, v, right, y, 1, v], i * 8);
      const drop = 0.035 * size * Math.sin(swing) * f;
      this.cast.set([left + drop * 0.5, y + drop, 0, v, right + drop * 0.5, y + drop, 1, v], i * 8);
      const bend = swing - follow * f * f;
      down += step * Math.cos(bend);
      out += step * Math.sin(bend);
    }
    const outside = swing < Math.PI / 2;
    const count = (FLAP_ROWS + 1) * 2;
    const ref = this.plate;
    if (outside) {
      const shade = 0.36 * Math.sin(swing) * smooth(Math.PI / 2, Math.PI / 2 - 0.35, swing);
      pen.mesh(`${c.name}_flap`, this.cast, count, size, { box: this.plate.box, ref, tint: [0, 0, 0], alpha: shade, blur: 3.2 });
    }
    const lit = outside ? 1 + 0.1 * Math.sin(swing) : 0.7 - 0.16 * Math.cos(swing);
    pen.mesh(`${c.name}_flap`, this.mesh, count, size, { ...look, ref, tint: [lit, lit, lit] });
    if (!outside) pen.plate(`${c.name}_under`, place, { ...look, crop: [0, flap.hinge] });
  }
}

class SoraRig {
  static needs() {
    return ["plate:sora_closed", "plate:sora_open"];
  }
  constructor(cfg, state) {
    this.c = cfg;
    this.open = new Spring(state.view === "open" ? 1 : 0, 5.2, 0.92);
    this.P = new Tone(LEATHER[state.leather]);
    this.M = new Tone(METAL[state.metal], 0.65);
    const closed = PLATES.sora_closed;
    this.w = cfg.size;
    this.h = (cfg.size * closed.h) / closed.w;
    this.mesh = new Float32Array(22 * 4);
  }
  set(state) {
    this.open.to = state.view === "open" ? 1 : 0;
    this.P.set(LEATHER[state.leather]);
    this.M.set(METAL[state.metal]);
  }
  update(dt) {
    this.open.update(dt);
    this.P.update(dt);
    this.M.update(dt);
  }
  focus() {
    return { h: this.h * (1 + clamp01(this.open.x)), w: this.w };
  }
  reach() {
    return { w: this.w * 1.3, h: this.h * 2 + 0.03 };
  }
  draw(pen) {
    const { w, h } = this;
    const amount = clamp01(this.open.x);
    const angle = amount * Math.PI;
    const look = { P: this.P, M: this.M, box: [0, 0, 1, 1] };
    const full = { x: 0, y: 0, pu: 0.5, pv: 1 };
    if (amount > 0.002) {
      const shade = 0.6 + 0.4 * smooth(0.1, 0.9, amount);
      pen.plate("sora_open", { ...full, size: w }, { ...look, tint: [shade, shade, shade], crop: [0.5, 1] });
    }
    const outside = angle < Math.PI / 2;
    const depth = h * 4.2;
    const rows = 10;
    for (let i = 0; i <= rows; i += 1) {
      const d = (i / rows) * h;
      const z = d * Math.sin(angle);
      const scale = 1 / (1 - z / depth);
      const y = -h + d * Math.cos(angle) * scale;
      const half = (w / 2) * scale;
      const v = outside ? i / rows : 0.5 - 0.5 * (i / rows);
      this.mesh.set([-half, y, 0, v, half, y, 1, v], i * 8);
    }
    const lit = outside ? 1 - 0.32 * Math.sin(angle) : 0.7 + 0.3 * -Math.cos(angle);
    pen.mesh(outside ? "sora_closed" : "sora_open", this.mesh, (rows + 1) * 2, w, { ...look, tint: [lit, lit, lit] });
  }
}

const BUST = { size: 0.49, pu: 0.5, pv: 0.9307, lum: 0.4 };
const propLook = (pen, lum) => ({ mono: [pen.prop[0], pen.prop[1], pen.prop[2], lum] });
const onBust = (u, v) => [(u - BUST.pu) * BUST.size, (v - BUST.pv) * BUST.size];

function drape(bottom, power, count = 48) {
  const top = 0.268;
  const pts = [];
  for (let i = 0; i <= count; i += 1) {
    const s = i / count;
    const along = 1 - Math.abs(2 * s - 1);
    const [x, y] = onBust(lerp(0.34, 0.66, s), top + (bottom - top) * (1 - (1 - along) ** power));
    pts.push(x, y, along);
  }
  return pts;
}

class LuneRig {
  static needs() {
    return ["plate:bust", "plate:moon"];
  }
  static bottoms = { short: 0.46, mid: 0.56, long: 0.68 };
  constructor(cfg, state) {
    this.M = new Tone(METAL[state.metal], 0.65);
    this.cord = new Tone(CORD[state.cord], 0.9);
    this.bottom = new Spring(LuneRig.bottoms[state.length], 7, 0.5);
    this.swing = new Spring(0, 6.5, 0.16);
    this.swing.v = 0.9;
  }
  set(state) {
    this.M.set(METAL[state.metal]);
    this.cord.set(CORD[state.cord]);
    const to = LuneRig.bottoms[state.length];
    if (to !== this.bottom.to) {
      this.swing.v += to > this.bottom.to ? 1.4 : -1.4;
      this.bottom.to = to;
    }
  }
  update(dt) {
    this.M.update(dt);
    this.cord.update(dt);
    this.bottom.update(dt);
    this.swing.update(dt);
  }
  focus() {
    return { h: 0.39, w: 0.37 };
  }
  reach() {
    return { w: 0.42, h: 0.43 };
  }
  draw(pen) {
    pen.plate("bust", standing(PLATES.bust, BUST.size), propLook(pen, BUST.lum));
    const pts = drape(this.bottom.x, 1.55);
    const shadow = pts.map((v, i) => (i % 3 === 0 ? v + 0.003 : i % 3 === 1 ? v + 0.0045 : v));
    pen.strand(shadow, 0.0085, { a: [0.2, 0.1, 0.25], b: [0.2, 0.1, 0.25], t: 1, alpha: 0.22, soft: 0.8 });
    pen.strand(pts, 0.0062, { a: this.cord.a.srgb, b: this.cord.b.srgb, t: ease(this.cord.t), gloss: 0.22, twist: 150 });
    const [x, y] = onBust(0.5, this.bottom.x);
    const sway = this.swing.x * 0.22 + Math.sin(pen.time * 0.8) * 0.014 * pen.life;
    pen.plate("moon", { x, y: y - 0.004, size: 0.088, pu: 0.52, pv: 0.07, rot: sway }, { M: this.M, box: [0, 0, 1, 1] });
  }
}

class TideRig {
  static needs() {
    return ["plate:bust", "plate:pearl"];
  }
  static bottoms = { short: 0.49, long: 0.61 };
  constructor(cfg, state) {
    this.from = PEARL[state.tone].srgb;
    this.to = PEARL[state.tone].srgb;
    this.t = 1;
    this.bottom = new Spring(TideRig.bottoms[state.length], 6.5, 0.6);
    this.second = new Spring(state.rows === "two" ? 1 : 0, 3.2, 1);
  }
  set(state) {
    const tone = PEARL[state.tone].srgb;
    if (tone !== this.to) {
      this.from = this.t < 0.5 ? this.from : this.to;
      this.to = tone;
      this.t = 0;
    }
    this.bottom.to = TideRig.bottoms[state.length];
    this.second.to = state.rows === "two" ? 1 : 0;
  }
  update(dt) {
    if (this.t < 1) this.t = Math.min(1, this.t + dt / 1.1);
    this.bottom.update(dt);
    this.second.update(dt);
  }
  focus() {
    return { h: 0.39, w: 0.37 };
  }
  reach() {
    return { w: 0.42, h: 0.43 };
  }
  row(pen, bottom, presence) {
    if (presence < 0.004) return;
    const pts = drape(bottom, 2.1, 56);
    const n = pts.length / 3;
    const lengths = [0];
    for (let i = 1; i < n; i += 1) lengths.push(lengths[i - 1] + Math.hypot(pts[i * 3] - pts[i * 3 - 3], pts[i * 3 + 1] - pts[i * 3 - 2]));
    const total = lengths[n - 1];
    const size = 0.0138;
    const gap = size * 0.97;
    const half = Math.floor(total / 2 / gap);
    const shadow = pts.map((v, i) => (i % 3 === 0 ? v + 0.003 : i % 3 === 1 ? v + 0.005 : v));
    pen.strand(shadow, size * 1.15, { a: [0.2, 0.1, 0.25], b: [0.2, 0.1, 0.25], t: 1, alpha: 0.2 * presence ** 3, soft: 0.85 });
    let seg = 0;
    for (let k = -half; k <= half; k += 1) {
      const at = total / 2 + k * gap;
      while (seg < n - 2 && lengths[seg + 1] < at) seg += 1;
      const f = (at - lengths[seg]) / (lengths[seg + 1] - lengths[seg] || 1);
      const x = lerp(pts[seg * 3], pts[seg * 3 + 3], f);
      const y = lerp(pts[seg * 3 + 1], pts[seg * 3 + 4], f);
      const fromEnd = Math.min(at, total - at);
      const order = (k + half) / (2 * half || 1);
      const centre = 1 - Math.abs(2 * order - 1);
      const grow = smooth(0, 1, (presence * 1.35 - centre) / 0.35) * smooth(0, size * 0.9, fromEnd);
      if (grow < 0.01) continue;
      const m = smooth(0, 1, (ease(this.t) * 1.3 - order) / 0.3);
      const tint = [lerp(this.from[0], this.to[0], m), lerp(this.from[1], this.to[1], m), lerp(this.from[2], this.to[2], m)];
      pen.plate("pearl", { x, y, size: size * grow, pu: 0.5, pv: 0.5 }, { tint });
    }
  }
  draw(pen) {
    pen.plate("bust", standing(PLATES.bust, BUST.size), propLook(pen, BUST.lum));
    this.row(pen, this.bottom.x + 0.085, clamp01(this.second.x));
    this.row(pen, this.bottom.x, 1);
  }
}

class TrioRig {
  static needs() {
    return ["plate:trio_0", "plate:trio_1", "plate:trio_2"];
  }
  static counts = { one: 1, two: 2, three: 3 };
  static mixed = ["gold", "silver", "rose"];
  constructor(cfg, state) {
    const n = TrioRig.counts[state.stack];
    this.size = 0.15;
    this.gap = 0.108;
    this.rings = [0, 1, 2].map((i) => ({
      here: new Spring(i < n ? 1 : 0, 5.5, 0.85),
      x: new Spring((i - (n - 1) / 2) * this.gap, 7, 0.9),
      M: new Tone(METAL[this.metalOf(state, i)], 0.65),
    }));
  }
  metalOf(state, i) {
    return state.metal === "mixed" ? TrioRig.mixed[i] : state.metal;
  }
  set(state) {
    const n = TrioRig.counts[state.stack];
    this.rings.forEach((ring, i) => {
      ring.here.to = i < n ? 1 : 0;
      if (i < n) ring.x.to = (i - (n - 1) / 2) * this.gap;
      ring.M.set(METAL[this.metalOf(state, i)]);
    });
  }
  update(dt) {
    for (const ring of this.rings) {
      ring.here.update(dt);
      ring.x.update(dt);
      ring.M.update(dt);
    }
  }
  focus() {
    return { h: 0.14, w: this.spread() + 0.07 };
  }
  reach() {
    return { w: 0.44, h: 0.2 };
  }
  spread() {
    const shown = this.rings.reduce((sum, ring) => sum + clamp01(ring.here.x), 0);
    return 0.07 + shown * 0.085;
  }
  draw(pen) {
    this.rings.forEach((ring, i) => {
      const here = clamp01(ring.here.x);
      if (here < 0.004) return;
      const plate = PLATES[`trio_${i}`];
      const radius = (plate.box[3] - 0.5) * this.size;
      const away = (1 - ring.here.x) * 0.26;
      pen.plate(
        `trio_${i}`,
        { x: ring.x.x + away, y: -radius, size: this.size, pu: 0.5, pv: 0.5, rot: away / radius },
        { M: ring.M, box: plate.box, alpha: smooth(0, 0.4, here) },
      );
    });
  }
}

class TetherRig {
  static needs() {
    return ["plate:tether", "plate:heart", "plate:moon"];
  }
  constructor(cfg, state) {
    this.M = new Tone(METAL[state.metal], 0.65);
    this.charms = ["heart", "moon"].map((name) => ({ name, here: new Spring(state.charm === name ? 1 : 0, 6, 0.75), swing: new Spring(0, 7, 0.14) }));
  }
  set(state) {
    this.M.set(METAL[state.metal]);
    for (const charm of this.charms) {
      const to = state.charm === charm.name ? 1 : 0;
      if (to !== charm.here.to) charm.swing.v += to ? 1.6 : -0.6;
      charm.here.to = to;
    }
  }
  update(dt) {
    this.M.update(dt);
    for (const charm of this.charms) {
      charm.here.update(dt);
      charm.swing.update(dt);
    }
  }
  focus() {
    return { h: 0.19, w: 0.28 };
  }
  reach() {
    return { w: 0.36, h: 0.28 };
  }
  draw(pen) {
    const plate = PLATES.tether;
    const size = 0.35;
    const place = standing(plate, size);
    const hookX = (0.515 - place.pu) * size;
    const hookY = (0.338 - place.pv) * size;
    for (const charm of this.charms) {
      const here = Math.max(0, charm.here.x);
      if (here < 0.01) continue;
      const sway = charm.swing.x * 0.3 + Math.sin(pen.time * 0.9 + 1) * 0.02 * pen.life;
      pen.plate(charm.name, { x: hookX, y: hookY, size: 0.086 * here, pu: 0.5, pv: 0.03, rot: sway }, { M: this.M, box: [0, 0, 1, 1], alpha: smooth(0, 0.3, here) });
    }
    pen.plate("tether", place, { M: this.M, box: plate.box });
  }
}

const STAND = { size: 0.42, bar: 0.196, hooks: [0.31, 0.69], lum: 0.4 };
function standPlace() {
  return standing(PLATES.stand, STAND.size);
}
function hookAt(i) {
  const place = standPlace();
  return [(STAND.hooks[i] - place.pu) * STAND.size, (STAND.bar - place.pv) * STAND.size];
}

class HoopsRig {
  static needs() {
    return ["plate:stand", "plate:hoop_smooth", "plate:hoop_twist"];
  }
  static sizes = { small: 0.078, mid: 0.104, large: 0.13 };
  constructor(cfg, state) {
    this.M = new Tone(METAL[state.metal], 0.65);
    this.style = new Blend(state.style, 0.9);
    this.size = new Spring(HoopsRig.sizes[state.size], 7, 0.55);
    this.swings = [new Spring(0, 6, 0.12), new Spring(0, 6.4, 0.12)];
    this.swings[0].v = 1;
    this.swings[1].v = -0.8;
  }
  set(state) {
    this.M.set(METAL[state.metal]);
    this.style.set(state.style);
    const to = HoopsRig.sizes[state.size];
    if (to !== this.size.to) {
      this.size.to = to;
      this.swings[0].v += 0.8;
      this.swings[1].v -= 0.6;
    }
  }
  update(dt) {
    this.M.update(dt);
    this.style.update(dt);
    this.size.update(dt);
    for (const s of this.swings) s.update(dt);
  }
  focus() {
    return { h: 0.33, w: 0.28 };
  }
  reach() {
    return { w: 0.36, h: 0.38 };
  }
  draw(pen) {
    pen.plate("stand", standPlace(), propLook(pen, STAND.lum));
    const names = { smooth: "hoop_smooth", twist: "hoop_twist" };
    const wipe = { cx: 0.5, cy: 0.5, around: 1, range: 1, noise: 0.02, soft: 0.04 };
    this.swings.forEach((swing, i) => {
      const [x, y] = hookAt(i);
      const rot = swing.x * 0.22 + Math.sin(pen.time * 0.7 + i * 2.1) * 0.016 * pen.life;
      const place = { x, y: y - 0.004, size: this.size.x, pu: 0.5, pv: 0.05, rot };
      const look = { M: this.M, box: [0.05, 0.05, 0.95, 0.95] };
      if (!this.style.moving) pen.plate(names[this.style.a], place, look);
      else pen.wipe(names[this.style.a], names[this.style.b], ease(this.style.t), wipe, place, look);
    });
  }
}

class DropsRig {
  static needs() {
    return ["plate:stand", "plate:drop"];
  }
  static lengths = { short: 0.004, mid: 0.05, long: 0.1 };
  constructor(cfg, state) {
    this.M = new Tone(METAL[state.metal], 0.65);
    this.P = new Tone(STONE[state.stone], 0.8);
    this.len = new Spring(DropsRig.lengths[state.drop], 7, 0.5);
    this.swings = [new Spring(0, 5.6, 0.12), new Spring(0, 6, 0.12)];
    this.swings[0].v = 0.9;
    this.swings[1].v = -0.7;
  }
  set(state) {
    this.M.set(METAL[state.metal]);
    this.P.set(STONE[state.stone]);
    const to = DropsRig.lengths[state.drop];
    if (to !== this.len.to) {
      this.len.to = to;
      this.swings[0].v += 0.7;
      this.swings[1].v -= 0.9;
    }
  }
  update(dt) {
    this.M.update(dt);
    this.P.update(dt);
    this.len.update(dt);
    for (const s of this.swings) s.update(dt);
  }
  focus() {
    return { h: 0.33, w: 0.28 };
  }
  reach() {
    return { w: 0.36, h: 0.38 };
  }
  draw(pen) {
    pen.plate("stand", standPlace(), propLook(pen, STAND.lum));
    this.swings.forEach((swing, i) => {
      const [x, y] = hookAt(i);
      const angle = swing.x * 0.2 + Math.sin(pen.time * 0.75 + i * 1.7) * 0.02 * pen.life;
      const len = Math.max(0.002, this.len.x);
      const ex = x - Math.sin(angle) * len;
      const ey = y + Math.cos(angle) * len;
      if (len > 0.008) {
        pen.strand([x, y, 0, (x + ex) / 2, (y + ey) / 2, 0.5, ex, ey, 1], 0.0022, { a: this.M.a.srgb, b: this.M.b.srgb, t: ease(this.M.t), gloss: 0.5 });
      }
      pen.plate("drop", { x: ex, y: ey - 0.003, size: 0.092, pu: 0.47, pv: 0.03, rot: angle * 1.2 }, { P: this.P, M: this.M, box: [0, 0, 1, 1], dyeP: [0.1, 0.9, 0.25, 0.3] });
    });
  }
}

const FIGURE = RUNWAY.model;
const GARMENT_DYE = [0.12, 0.96, 0.1, 0.07];
const CARD = { wide: 0.47, tall: 0.423, margin: 0.012 };
const CARDS = [
  { up: 0.84, x: -0.03, tilt: -0.36 },
  { up: 0.56, x: 0.035, tilt: 0.3 },
  { up: 0.28, x: -0.02, tilt: -0.27 },
];
const STOPS = 8;
const CHANGE = { dur: 3, leave: 0.34, spin: [0.08, 0.86], turns: 1, enter: 0.56, rise: 0.3, lag: 0.25 };
const ARRIVE = { from: 0.75, turn: 0.85, dur: 1.35 };
const FLIP = { slow: 0.14, fast: 0.04 };
const PACE = { morph: 2, part: 1.7, swing: 4.6, dye: 1.2, step: 6.5 };
const SHADE = { x: 0.035, y: 0.045, alpha: 0.14, blur: 4.2 };
const SHADOW = [0, 0, 0];
const SETTLED = { risen: 0.8, left: 0.25 };
const SMEAR = { from: 0.8, gain: 0.04, most: 0.04 };
const UNSETTLE = 0.3;
const MORPH_SPREAD = 1.1;
const UPRIGHT = "stand";
const POSE = { dur: 1.5, flash: 0.3, pop: 0.2, cut: { dur: 0.55, flash: 0.8 } };
const LIT = [1, FIGURE.chin];
const HEAD_CUT = FIGURE.chin + 0.02;
const CHIPS = 36;
const RING_FRONT = 0.25;

const frac = (x) => x - Math.floor(x);

function chipFor(lin) {
  const c = lin.map((v) => Math.max(0, v) ** (1 / 2.2));
  const grey = (c[0] + c[1] + c[2]) / 3;
  const chroma = Math.hypot(c[0] - grey, c[1] - grey, c[2] - grey);
  if (chroma < 0.09) return null;
  let best = 0;
  let score = -Infinity;
  for (let k = 0; k < CHIPS; k += 1) {
    const chip = [0, 0.33, 0.67].map((shift) => 0.5 + 0.5 * Math.cos(2 * Math.PI * ((k + 0.5) / CHIPS + shift)));
    const mid = (chip[0] + chip[1] + chip[2]) / 3;
    const match = (chip[0] - mid) * (c[0] - grey) + (chip[1] - mid) * (c[1] - grey) + (chip[2] - mid) * (c[2] - grey);
    if (match > score) [best, score] = [k, match];
  }
  return (best + 0.5) / CHIPS - RING_FRONT;
}

const poseOf = (part, value) => (value === part.to ? 1 : 0);

class Outfit {
  constructor(cfg, state) {
    this.c = cfg;
    this.parts = cfg.parts.map((part) => ({ part, ...this.rest(part, state[part.key]) }));
    this.pose = new Blend(state.pose ?? UPRIGHT, POSE.dur);
    this.wanted = state;
    this.posable = true;
    this.flash = 0;
    this.P = cfg.dye ? new Tone(FABRIC[state[cfg.dye]], PACE.dye) : null;
    this.cards = this.palette(state).map((colour) => new Tone(colour, 0.9));
  }
  rest(part, value) {
    return { blend: new Blend(value, part.motion.dur ?? (part.motion.kind === "morph" ? PACE.morph : PACE.part)), swing: part.motion.kind === "morph" ? null : new Spring(poseOf(part, value), PACE.swing, 0.6) };
  }
  palette(state) {
    if (!this.c.dye) return this.c.cards;
    const fabric = FABRIC[state[this.c.dye]];
    return [fabric, fabric.tint, fabric.shade];
  }
  moves(state) {
    return (state.pose ?? UPRIGHT) !== this.pose.goal || this.parts.some((p) => state[p.part.key] !== p.blend.goal);
  }
  set(state, settle) {
    this.wanted = state;
    if (settle) {
      this.pose = new Blend(state.pose ?? UPRIGHT, POSE.dur);
      for (const p of this.parts) Object.assign(p, this.rest(p.part, state[p.part.key]));
    }
    this.tint(state);
  }
  busy(p) {
    return p.blend.moving || Boolean(p.swing?.busy);
  }
  follow() {
    const pose = this.wanted.pose ?? UPRIGHT;
    const standing = !this.pose.moving && this.pose.a === UPRIGHT;
    if (standing) {
      for (const p of this.parts) {
        const value = this.wanted[p.part.key];
        if (value === p.blend.goal) continue;
        for (const other of this.parts) if (other !== p && this.busy(other)) Object.assign(other, this.rest(other.part, other.blend.goal));
        p.blend.set(value);
      }
    }
    const dressed = this.parts.every((p) => !this.busy(p) && p.blend.a === this.wanted[p.part.key]);
    if (pose !== this.pose.goal && (dressed || pose === UPRIGHT)) this.pose.set(pose);
  }
  tint(state) {
    this.P?.set(FABRIC[state[this.c.dye]]);
    this.palette(state).forEach((colour, i) => this.cards[i].set(colour));
  }
  update(dt) {
    this.follow();
    if (this.pose.moving) this.pose.dur = this.carry(this.pose.a, this.pose.b) ? POSE.dur : POSE.cut.dur;
    if (this.posable) this.pose.update(dt);
    for (const { part, blend: s, swing } of this.parts) {
      s.update(dt);
      if (!swing) continue;
      const heading = s.moving && s.dir > 0 ? s.b : s.a;
      const unsettling = s.moving && heading === part.from && (s.a === part.to ? s.t : 1 - s.t) < UNSETTLE * 0.8;
      swing.to = unsettling ? 1 : poseOf(part, heading);
      swing.update(dt);
    }
    this.P?.update(dt);
    for (const card of this.cards) card.update(dt);
  }
  named(kind, base, valueOf) {
    const alts = this.parts.map((p) => p.part[kind][valueOf(p)]).filter(Boolean);
    return alts.length < 2 ? (alts[0] ?? base) : [base, ...alts].join("~");
  }
  worn(p) {
    return p.blend.moving && p.blend.t > 0.5 ? p.blend.b : p.blend.a;
  }
  stance(pose) {
    return pose === UPRIGHT ? this.named("plates", this.c.plate, (p) => this.worn(p)) : this.c.poses[pose].plate;
  }
  front() {
    return this.stance(this.pose.moving && this.pose.t > 0.5 ? this.pose.b : this.pose.a);
  }
  carry(a, b) {
    return a === UPRIGHT ? this.c.poses[b].flow : b === UPRIGHT ? this.c.poses[a].flow : null;
  }
  strike(pen, at, dressed) {
    const { a, b, t } = this.pose;
    const flow = this.carry(a, b);
    this.posable = pen.has(this.stance(b)) && (!flow || pen.hasFlow(flow));
    this.flash = (flow ? POSE.flash : POSE.cut.flash) * Math.exp(-(((t - 0.5) / POSE.pop) ** 2)) * smooth(0, 0.12, Math.min(t, 1 - t));
    const look = { ...dressed, flash: this.flash };
    if (flow) return pen.morph(this.stance(a), this.stance(b), flow, a !== UPRIGHT, ease(t), at, look);
    return pen.view({ plate: this.stance(t < 0.5 ? a : b) }, at, look);
  }
  sheet() {
    return this.named("turns", this.c.turn, (p) => this.worn(p));
  }
  colour() {
    return this.P ? (this.P.t < 0.5 ? this.P.a : this.P.b) : null;
  }
  lead() {
    return this.P ? this.P.b.lin : this.c.cards[0].lin;
  }
  view(pen, index) {
    const sheet = this.sheet();
    return index === 0 || !pen.hasTurn(sheet) ? { plate: this.front() } : { plate: this.stance(UPRIGHT), turn: sheet, index };
  }
  draw(pen, at, look) {
    const dressed = { P: this.P, dyeP: GARMENT_DYE, ...look };
    pen.hasTurn(this.sheet());
    this.flash = 0;
    if (this.pose.moving) return this.strike(pen, at, dressed);
    for (const pose of Object.values(this.c.poses)) pen.has(pose.plate);
    const live = this.parts.find((p) => this.busy(p));
    if (!live) return pen.view({ plate: this.front() }, at, dressed);
    const { part, blend: s, swing } = live;
    const m = part.motion;
    const wearing = (value) => this.named("plates", this.c.plate, (p) => (p === live ? value : this.worn(p)));
    if (m.kind === "morph") {
      const flow = flowOf(m.flows, s.a, s.b);
      return pen.morph(wearing(s.a), wearing(s.b), flow.name, flow.swap, s.t, at, { ...dressed, front: [...m.rows, MORPH_SPREAD] });
    }
    const t = s.moving ? (s.a === part.from ? s.t : 1 - s.t) : poseOf(part, s.a);
    const closing = (s.moving && s.dir > 0 ? s.b : s.a) === part.to;
    const settle = closing ? smooth(0.62, 0.92, t) : 1 - smooth(0, UNSETTLE, 1 - t);
    const pose = { t, part: [0, 0, 0, 0], part2: [0, 0, 0, settle] };
    if (m.kind === "hem") pose.part = [m.top, m.long, m.short, lerp(m.long, m.short, Math.min(1.03, Math.max(-0.04, swing.x)))];
    else if (m.kind === "doors") {
      pose.part = [m.centre, m.half, m.pivot, m.depth];
      pose.part2[0] = 1.5 * clamp01(swing.x);
    } else {
      pose.part = [m.centre, m.gap, m.reach, lerp(m.travel[0], m.travel[1], ease(t))];
      pose.part2 = [m.notch, m.teeth[0], m.teeth[1], settle];
    }
    return pen.part(wearing(part.from), wearing(part.to), m, pose, at, dressed);
  }
}

class RunwayRig {
  static light(cfg) {
    const fronts = [cfg.plate, ...cfg.parts.flatMap((p) => Object.values(p.plates))];
    const masks = cfg.parts.map((p) => p.motion.mask).filter(Boolean);
    const flows = cfg.parts.flatMap((p) => Object.values(p.motion.flows ?? {}));
    return ["plate:swatch", ...[...fronts, ...masks].map((name) => `plate:${name}`), ...flows.map((name) => `flow:${name}`)];
  }
  static needs(cfg) {
    const alts = cfg.parts.flatMap((p) => Object.values(p.turns));
    return [...RunwayRig.light(cfg), `turn:${cfg.turn}`, ...(alts.length === 1 ? [`turn:${alts[0]}`] : [])];
  }
  constructor(cfg, state) {
    this.size = cfg.size;
    this.tall = cfg.size * FIGURE.tall;
    this.outfits = new Map([[cfg.id, new Outfit(cfg, state)]]);
    this.worn = cfg.id;
    this.look = new Blend(cfg.id, CHANGE.dur);
    this.leg = "";
    this.held = false;
    this.patience = 0;
    this.queued = null;
    this.arrive = -0.4;
    this.yaw = new Spring(ARRIVE.from, PACE.step, 0.9);
    this.facing = Math.round(ARRIVE.from * STOPS);
    this.last = this.facing;
    this.flip = 1;
    this.spinFrom = 0;
    this.spinTo = 1;
    this.rate = 0;
    this.grip = false;
    this.ring = new Spring(chipFor(this.outfits.get(cfg.id).lead()) ?? 0, 5.2, 0.62);
    this.sweep = { rects: new Float32Array(12), turns: new Float32Array(3), on: new Float32Array(3), settled: 0 };
  }
  aimRing(outfit, least) {
    const chip = chipFor(outfit.lead());
    const from = this.ring.to + least;
    this.ring.to = chip === null ? from + 5 / CHIPS : from + frac(chip - from);
  }
  wear(cfg, state) {
    const known = this.outfits.get(cfg.id);
    if (known) known.set(state, true);
    else this.outfits.set(cfg.id, new Outfit(cfg, state));
    if (cfg.id !== this.worn) this.aimRing(this.outfits.get(cfg.id), 0.3);
    this.worn = cfg.id;
    this.queued = null;
    this.look.set(cfg.id);
  }
  set(state) {
    const outfit = this.outfits.get(this.worn);
    const before = outfit.P?.b;
    if (outfit.moves(state) && !this.fronting()) {
      this.queued = state;
      this.grip = false;
      this.yaw.to = Math.round(this.yaw.to);
      outfit.tint(state);
    } else {
      this.queued = null;
      outfit.set(state, false);
    }
    if (outfit.P && outfit.P.b !== before) this.aimRing(outfit, 0);
  }
  fronting() {
    return !this.look.moving && this.arrive >= ARRIVE.turn && Math.abs(this.yaw.x - Math.round(this.yaw.x)) < 0.004 && Math.abs(this.yaw.v) < 0.05;
  }
  turn(steps) {
    if (this.look.moving || this.arrive < ARRIVE.turn) return;
    this.grip = false;
    this.yaw.to = Math.round(this.yaw.to * STOPS + steps) / STOPS;
  }
  drag(turns) {
    if (this.look.moving || this.arrive < ARRIVE.turn) return;
    if (!this.grip) this.yaw.to = this.yaw.x;
    this.grip = true;
    this.yaw.to += turns;
  }
  release() {
    if (!this.grip) return;
    this.grip = false;
    this.yaw.to = Math.round(this.yaw.to * STOPS) / STOPS;
  }
  update(dt) {
    const L = this.look;
    const before = this.yaw.x;
    const stalled = this.held && L.moving && L.dir > 0 && L.t >= CHANGE.spin[0] - 0.02 && this.patience < 2;
    this.patience = stalled ? this.patience + dt : 0;
    if (!stalled) L.update(dt);
    this.arrive = Math.min(1, this.arrive + dt / ARRIVE.dur);
    const leg = L.moving ? `${L.a}>${L.b}` : "";
    if (leg && leg !== this.leg) {
      this.spinFrom = frac(this.yaw.x);
      this.spinTo = CHANGE.turns + (this.spinFrom > 0.375 ? 1 : 0);
      this.grip = false;
    }
    this.leg = leg;
    if (L.moving) {
      this.yaw.x = lerp(this.spinFrom, this.spinTo, ease(clamp01((L.t - CHANGE.spin[0]) / (CHANGE.spin[1] - CHANGE.spin[0]))));
      this.yaw.to = this.yaw.x;
      this.yaw.v = 0;
    } else if (this.arrive < ARRIVE.turn) {
      this.yaw.x = lerp(ARRIVE.from, 1, ease(clamp01(this.arrive / ARRIVE.turn)));
      this.yaw.to = this.yaw.x;
      this.yaw.v = 0;
    } else {
      this.yaw.update(dt);
    }
    this.rate = dt > 0 ? (this.yaw.x - before) / dt : 0;
    const settled = Math.abs(this.yaw.to - this.yaw.x) < 0.006 && Math.abs(this.yaw.v) < 0.08;
    if (!L.moving && !this.grip && this.arrive >= ARRIVE.turn && settled) {
      const rest = frac(this.yaw.to + 0.0005) < 0.001 ? 0 : frac(this.yaw.to);
      const whole = Math.round(this.yaw.x - rest) * STOPS;
      this.facing -= whole;
      this.last -= whole;
      this.yaw.x = rest;
      this.yaw.to = rest;
      this.yaw.v = 0;
    }
    const turned = this.yaw.x * STOPS;
    if (Math.abs(turned - this.facing) > 0.56) {
      this.last = this.facing;
      this.facing = Math.round(turned);
      this.flip = 0;
    }
    const dwell = 1 / Math.max(STOPS * Math.abs(this.rate), 0.001);
    this.flip = Math.min(1, this.flip + dt / Math.min(FLIP.slow, Math.max(FLIP.fast, dwell * 0.6)));
    if (this.queued && this.fronting()) {
      this.outfits.get(this.worn).set(this.queued, false);
      this.queued = null;
    }
    this.ring.update(dt);
    for (const outfit of this.outfits.values()) outfit.update(dt);
  }
  focus() {
    return { h: this.tall, w: this.size * 0.36 };
  }
  near() {
    return { h: this.tall * 0.5, top: this.tall * 1.03 };
  }
  reach() {
    return { w: this.size * 0.62, h: this.tall * 1.2 };
  }
  spin() {
    return { turn: this.ring.x, blur: this.ring.v * 0.03 };
  }
  flash() {
    return this.outfits.get(this.worn).flash;
  }
  pose() {
    const { pose } = this.outfits.get(this.worn);
    return pose.moving ? null : pose.a;
  }
  place(pen, outfit, risen, left) {
    const { rects, turns, on } = this.sweep;
    const k = this.tall;
    const half = (CARD.tall * k) / 2;
    const sink = half + (CARD.wide * k) / 2 * 0.4;
    const cards = CARDS.map((card, i) => {
      const up = ease(clamp01(risen * (1 + CHANGE.lag * 2) - CHANGE.lag * i));
      const out = clamp01(left * (1 + CHANGE.lag * 2) - CHANGE.lag * i);
      const gone = out * out;
      const settled = smooth(0.35, 1, up);
      const sway = pen.life * settled;
      const rot = card.tilt * (0.45 + 0.55 * settled) + Math.sin(pen.time * 0.7 + i * 1.9) * 0.012 * sway - gone * card.tilt * 0.5;
      const y = lerp(sink, -card.up * k, up) - gone * 0.42 * k + Math.sin(pen.time * 0.9 + i * 1.7) * 0.004 * k * sway;
      const at = { x: card.x * k * settled, y, size: CARD.wide * k, pu: 0.5, pv: 0.5, rot };
      const alpha = 1 - smooth(0.45, 1, out);
      const live = up > 0.001 && alpha > 0.004;
      rects.set(live ? [at.x, at.y, (CARD.wide * k) / 2 + CARD.margin, half + CARD.margin] : [0, 0, -1, -1], i * 4);
      turns[i] = rot;
      on[i] = live ? alpha : 0;
      this.sweep.settled = Math.min(i ? this.sweep.settled : 1, smooth(SETTLED.risen, 1, up) * (1 - smooth(0, SETTLED.left, out)));
      const blur = 3.2 * Math.max(out > 0 ? Math.min(1, out * 2.5) : 0, Math.sin(Math.PI * up) * (up < 1 ? 1 : 0));
      return { at, alpha, blur, live, tone: outfit.cards[i] };
    });
    for (const card of cards.reverse()) if (card.live) pen.plate("swatch", card.at, { P: card.tone, alpha: card.alpha, blur: card.blur, floor: 0 });
  }
  draw(pen) {
    const L = this.look;
    const from = this.outfits.get(L.a);
    const to = L.moving ? this.outfits.get(L.b) : null;
    this.held = Boolean(to) && !(pen.hasTurn(from.sheet()) && pen.hasTurn(to.sheet()));
    const here = clamp01(this.arrive);
    if (to && L.t >= CHANGE.enter) this.place(pen, to, (L.t - CHANGE.enter) / CHANGE.rise, 0);
    else this.place(pen, from, here, to ? L.t / CHANGE.leave : 0);

    const at = { x: 0, y: 0, size: this.size, pu: FIGURE.pu, pv: FIGURE.pv };
    const cell = (index) => ((index % STOPS) + STOPS) % STOPS;
    const swap = to ? (this.spinTo - 0.5) * STOPS : Infinity;
    const wearer = (index) => (index >= swap ? to : from);
    const look = { sweep: this.sweep, smear: this.look.moving ? Math.min(SMEAR.most, Math.max(0, Math.abs(this.rate) - SMEAR.from) * SMEAR.gain) : 0, lit: LIT };
    const outfit = wearer(this.facing);
    const shown = outfit.view(pen, cell(this.facing));
    pen.view(shown, { ...at, x: SHADE.x * this.size, y: SHADE.y * this.size }, { sweep: this.sweep, tint: SHADOW, alpha: SHADE.alpha, blur: SHADE.blur, shade: true });
    if (this.flip < 1) {
      const before = wearer(this.last);
      return pen.blend(before.view(pen, cell(this.last)), shown, this.flip, at, { split: { a: before.colour(), b: outfit.colour() }, headCut: HEAD_CUT, ...look });
    }
    if (cell(this.facing) === 0) return outfit.draw(pen, at, look);
    return pen.view(shown, at, { P: outfit.P, dyeP: GARMENT_DYE, ...look });
  }
}

const TYPES = { runway: RunwayRig, plate: PlateRig, flap: FlapRig, sora: SoraRig, lune: LuneRig, tide: TideRig, trio: TrioRig, tether: TetherRig, hoops: HoopsRig, drops: DropsRig };

export const needsOf = (piece) => TYPES[piece.rig.type].needs(piece.rig);
export const lightNeedsOf = (piece) => (TYPES[piece.rig.type].light ?? TYPES[piece.rig.type].needs)(piece.rig);
export const createRig = (piece, state) => new TYPES[piece.rig.type](piece.rig, state);

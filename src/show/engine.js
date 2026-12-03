import { FLOWS, HEADS, PLATES, SHAPES, STRIPS, TURNS } from "./assets";
import { pieceById, piecesIn, roomById, toneOf } from "./catalog";
import { createRenderer } from "./gl";
import { createRig, lightNeedsOf, needsOf } from "./rigs";

const LIMITS = { plate: 40, flow: 8, strip: 4, turn: 6 };
const SOURCES = { plate: PLATES, flow: FLOWS, strip: STRIPS, turn: TURNS };
const WHOLE = [0, 0, 1, 1];
const PART_KINDS = { hem: 0, doors: 1, zip: 2 };
const NO_COLOUR = [0, 0, 0];
const UNLIT = [0, 0];
const NO_FIGURE = [0, 0, 0, 0];
const NO_FRONT = [0, 1, 0];
const LIGHT_IN_MS = 600;
const DYE_LEATHER = [0.62, 0.38, 0.1, 0.09];
const DYE_METAL = [0.7, 0.3, 0.04, 0.12];
const EYE = [0, 0.25, 2.6];
const WALL_DEPTH = 0.62;
const COVE = 0.3;
const LIGHT = [-1.25, 1.35, 1.9];
const FLASH_ON_SET = 0.35;
const HEAD_BOX = ((box) => [box[0], box[1], box[2] - box[0], box[3] - box[1]])(Object.values(HEADS)[0]?.box ?? WHOLE);
const LUMA = [0.2126, 0.7152, 0.0722];

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const easeOut = (t) => 1 - (1 - t) ** 3;
const ease = (t) => t * t * (3 - 2 * t);
const lum = (c) => c[0] * LUMA[0] + c[1] * LUMA[1] + c[2] * LUMA[2];

async function loadImage(source) {
  const url = typeof source.url === "function" ? await source.url() : source.url;
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("image did not load"));
    img.src = url;
  });
}

function between(tone, ref, gain = 1) {
  const a = tone.a.native ? ref : tone.a.lin;
  const b = tone.b.native ? ref : tone.b.lin;
  const ka = tone.a.native ? 1 : gain;
  const kb = tone.b.native ? 1 : gain;
  const t = ease(tone.t);
  return [0, 1, 2].map((i) => a[i] * ka + (b[i] * kb - a[i] * ka) * t);
}

export function createStage(canvas, hooks = {}) {
  const r = createRenderer(canvas);
  if (!r) return null;
  const { gl } = r;
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

  const store = new Map();
  let stamp = 0;
  let dead = false;
  const rootOf = (name) => name.split("~")[0];
  const shapeName = (kind, name) => (kind === "turn" ? `turn_${name}` : name);
  function want(key) {
    let entry = store.get(key);
    if (entry) {
      entry.used = stamp += 1;
      return entry;
    }
    const [kind, name] = key.split(":");
    entry = { kind, tex: null, shape: null, since: 0, done: false, used: (stamp += 1) };
    store.set(key, entry);
    if (name.includes("~")) {
      const [base, ...alts] = name.split("~");
      entry.layers = { base, alts: alts.map((alt) => [`${kind}:${alt}`, `plate:${SOURCES[kind][alt].zone}`]) };
      return entry;
    }
    const source = SOURCES[kind]?.[name];
    if (!source) {
      entry.error = `no ${kind} named ${name}`;
      entry.done = true;
      return entry;
    }
    loadImage(source)
      .then((img) => {
        if (dead || store.get(key) !== entry) return;
        entry.tex = r.texture(img, { data: kind === "flow", repeat: kind === "strip" });
      })
      .catch((error) => {
        entry.error = String(error);
      })
      .finally(() => {
        entry.done = true;
      });
    const head = kind === "turn" && HEADS[name];
    if (head) {
      loadImage(head)
        .then((img) => {
          if (!dead && store.get(key) === entry) entry.head = r.texture(img);
        })
        .catch(() => {});
    }
    const shape = SHAPES[shapeName(kind, name)];
    if (shape) {
      loadImage(shape)
        .then((img) => {
          if (dead || store.get(key) !== entry) return;
          entry.shape = r.texture(img, { data: true });
          entry.since = performance.now();
        })
        .catch(() => {});
    }
    return entry;
  }
  function stack(entry) {
    const { base, alts } = entry.layers;
    const under = want(`${entry.kind}:${base}`);
    const over = alts.map(([picture, zone]) => [want(picture), want(zone)]);
    const size = SOURCES[entry.kind][base];
    const relief = SHAPES[shapeName(entry.kind, base)];
    const drawn = under.tex && over.every(([picture, zone]) => picture.tex && zone.tex);
    const shaped = !relief || (under.shape && over.every(([picture]) => picture.shape));
    if (!drawn || !shaped) return;
    entry.tex = r.compose(under.tex, over.map(([picture, zone]) => [picture.tex, zone.tex]), size.w, size.h, false);
    if (relief) entry.shape = r.compose(under.shape, over.map(([picture, zone]) => [picture.shape, zone.tex]), relief.w, relief.h, true);
    entry.head = (over.find(([picture], i) => SOURCES[entry.kind][alts[i][0].split(":")[1]].collar)?.[0] ?? under).head;
    entry.borrowed = true;
    entry.done = true;
  }
  function drop(entry) {
    if (entry.tex) r.release(entry.tex);
    if (entry.shape) r.release(entry.shape);
    if (entry.head && !entry.borrowed) r.release(entry.head);
  }
  const texOf = (key) => want(key).tex;
  const settled = (keys) => keys.every((key) => want(key).done);
  function prune(keep) {
    for (const kind of Object.keys(LIMITS)) {
      const entries = [...store.entries()].filter(([key, e]) => e.kind === kind && e.done && !keep.has(key));
      const total = [...store.values()].filter((e) => e.kind === kind).length;
      entries.sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < total - LIMITS[kind] && i < entries.length; i += 1) {
        drop(entries[i][1]);
        store.delete(entries[i][0]);
      }
    }
  }

  let frozen = false;
  let time = 0;
  let size = { w: 1, h: 1 };
  let quality = 0.35;
  const TRIAL_FRAMES = 6;
  const tuning = { on: true, samples: [], base: 0, slow: 0, steady: 0, calm: 0, ceiling: 1.01, trial: 0, late: 0, from: 0.35, retry: 120 };
  let layout = { fx: 0.5, fy: 0.62, top: 0.14 };
  let closer = false;
  let actors = [];
  let lead = null;
  const view = { s: 0, x: 0, y: 0, vs: 0, vx: 0, vy: 0, set: false };
  const set = { plinth: null, shape: 0, wall: null, colour: null, dim: 1, ring: 0 };
  const quad = new Float32Array(16);

  const unit = () => Math.min(size.h, size.w / 0.8);

  function aim() {
    if (!lead) return null;
    const room = roomById[lead.piece.room];
    const focus = lead.rig ? lead.rig.focus() : { h: 0.3, w: 0.3 };
    const base = unit();
    const x = layout.fx * size.w;
    const near = closer && lead.rig?.near?.();
    if (near) {
      const z = (size.h * 0.78) / near.h / base;
      return { s: base * z, x, y: size.h * 0.1 + near.top * base * z };
    }
    if (closer) {
      const tall = (size.h * 0.6) / focus.h / base;
      const broad = (size.w * 2 * layout.fx * 0.8) / focus.w / base;
      const z = clamp(Math.min(tall, broad), room.zoom * 1.12, 3.6);
      return { s: base * z, x, y: Math.min(size.h * 0.9, size.h * 0.5 + (focus.h / 2) * base * z) };
    }
    const floor = room.floor ?? layout.fy;
    const fit = (size.h * (floor - (room.head ?? layout.top))) / focus.h / base;
    return { s: base * Math.min(room.zoom, fit), x, y: floor * size.h };
  }

  function place(pieceId, state) {
    const piece = pieceById[pieceId];
    const moved = !lead || lead.piece.room !== piece.room;
    const needs = needsOf(piece);
    needs.forEach(want);
    if (!moved && lead.phase !== "out" && lead.rig?.wear) {
      const before = needsOf(lead.piece);
      Object.assign(lead, { piece, state: { ...state }, needs: [...new Set([...lead.needs, ...needs])] });
      lead.rig.wear(piece.rig, state);
      prune(new Set([...before, ...needs]));
      return;
    }
    for (const actor of actors) if (actor.phase !== "out") actor.phase = "out";
    lead = { piece, state: { ...state }, rig: null, needs, phase: "wait", p: 0, wait: moved ? 0.3 : 0.12, age: 0 };
    actors.push(lead);
    prune(new Set(actors.flatMap((a) => a.needs)));
    if (!set.plinth) {
      const room = roomById[piece.room];
      const tone = toneOf(piece, state);
      Object.assign(set, { plinth: [...room.plinth], shape: room.shape, wall: [...tone.wall], colour: [...tone.plinth] });
    }
  }

  function step(dt) {
    time += dt;
    const pace = calm ? 4 : 1;
    const busy = actors.some((a) => a !== lead && a.p > 0);
    for (const actor of actors) {
      actor.age += dt;
      if (actor.phase === "wait") {
        const patient = actor.age < 2.5;
        if (!busy && actor.age >= actor.wait && (settled(actor.needs) || !patient)) {
          actor.rig = createRig(actor.piece, actor.state);
          actor.phase = "in";
          hooks.onShown?.(actor.piece.id);
        }
      } else if (actor.phase === "in") {
        actor.p = Math.min(1, actor.p + (dt * pace) / 0.7);
        if (actor.p >= 1) {
          actor.phase = "live";
          if (actor === lead) piecesIn(actor.piece.room).forEach((p) => lightNeedsOf(p).forEach(want));
        }
      } else if (actor.phase === "out") {
        actor.p = Math.max(0, actor.p - (dt * pace) / 0.22);
      }
      actor.rig?.update(dt * pace);
    }
    actors = actors.filter((a) => a === lead || !(a.phase === "out" && a.p <= 0));

    if (lead && set.plinth) {
      const room = roomById[lead.piece.room];
      const tone = toneOf(lead.piece, lead.state);
      const k = 1 - Math.exp(-dt * pace * 4.2);
      const slow = 1 - Math.exp(-dt * pace * 2.6);
      for (let i = 0; i < 4; i += 1) set.plinth[i] += (room.plinth[i] - set.plinth[i]) * k;
      set.shape += (room.shape - set.shape) * k;
      set.ring += ((room.ring ?? 0) - set.ring) * k;
      for (let i = 0; i < 3; i += 1) {
        set.wall[i] += (tone.wall[i] - set.wall[i]) * slow;
        set.colour[i] += (tone.plinth[i] - set.colour[i]) * slow;
      }
      const lit = lead.phase === "wait" ? 0.72 : 1;
      set.dim += (lit - set.dim) * (1 - Math.exp(-dt * pace * 5));
    }

    const to = aim();
    if (to) {
      if (!view.set) Object.assign(view, { s: to.s, x: to.x, y: to.y, set: true });
      const w = calm ? 16 : 5.2;
      for (const [k, v] of [
        ["s", "vs"],
        ["x", "vx"],
        ["y", "vy"],
      ]) {
        view[v] += (w * w * (to[k] - view[k]) - 2 * w * view[v]) * dt;
        view[k] += view[v] * dt;
      }
    }
  }

  function spriteLook(u, a, b, look, mode, t, px) {
    gl.uniform1i(u.uA, 0);
    gl.uniform1i(u.uB, 1);
    gl.uniform1i(u.uFlow, 2);
    gl.uniform1i(u.uShapeA, 3);
    gl.uniform1i(u.uShapeB, 4);
    const shapeA = look.shapeA;
    const shapeB = look.shapeB || shapeA;
    r.bind(3, shapeA?.tex);
    r.bind(4, shapeB?.tex);
    const lit = shapeA && look.lit ? look.lit : UNLIT;
    gl.uniform2f(u.uRelight, lit[0] * Math.min(shapeA?.gain ?? 0, shapeB?.gain ?? 0), a.chin ?? lit[1]);
    gl.uniform3fv(u.uFront, look.front ?? NO_FRONT);
    gl.uniform1f(u.uShade, look.shade ? 1 : 0);
    gl.uniform1f(u.uFlash, look.flash ?? 0);
    gl.uniform1i(u.uHeadA, 5);
    gl.uniform1i(u.uHeadB, 6);
    r.bind(5, look.headA?.tex);
    r.bind(6, look.headB?.tex);
    gl.uniform4fv(u.uHeadCellA, look.headA?.cell ?? WHOLE);
    gl.uniform4fv(u.uHeadCellB, look.headB?.cell ?? WHOLE);
    gl.uniform4fv(u.uHeadBox, HEAD_BOX);
    gl.uniform2f(u.uHeadOn, look.headA ? 1 : 0, look.headB ? 1 : 0);
    gl.uniform1f(u.uHeadCut, look.headCut ?? -1);
    gl.uniform1f(u.uMode, mode);
    gl.uniform1f(u.uT, t);
    gl.uniform1f(u.uPx, px);
    gl.uniform1f(u.uBias, look.blur || 0);
    gl.uniform1f(u.uTime, calm ? 0 : time);
    const box = look.box || a.box;
    gl.uniform4f(u.uBox, box[0], box[1], box[2] - box[0], box[3] - box[1]);
    gl.uniform2f(u.uSquash, look.squash ? look.squash[0] : 0, look.squash ? look.squash[1] : 1);
    const ra = look.ref || a;
    const rb = look.ref || b;
    gl.uniform3fv(u.uRefPA, ra.refP || NO_COLOUR);
    gl.uniform3fv(u.uRefPB, rb.refP || ra.refP || NO_COLOUR);
    gl.uniform3fv(u.uRefMA, ra.refM || NO_COLOUR);
    gl.uniform3fv(u.uRefMB, rb.refM || ra.refM || NO_COLOUR);
    const split = look.split;
    const P = !split && look.P && ra.refP ? look.P : null;
    const M = look.M && ra.refM ? look.M : null;
    const from = split ? ra.refP && split.a : P?.a;
    const to = split ? rb.refP && split.b : P?.b;
    gl.uniform4f(u.uOn, from ? 1 : 0, M ? 1 : 0, to ? 1 : 0, M ? 1 : 0);
    gl.uniform1f(u.uSplit, split ? 1 : 0);
    gl.uniform3fv(u.uP0, from ? from.lin : NO_COLOUR);
    gl.uniform3fv(u.uP1, to ? to.lin : NO_COLOUR);
    gl.uniform3fv(u.uM0, M ? M.a.lin : NO_COLOUR);
    gl.uniform3fv(u.uM1, M ? M.b.lin : NO_COLOUR);
    gl.uniform4f(u.uNative, from?.native ? 1 : 0, to?.native ? 1 : 0, M?.a.native ? 1 : 0, M?.b.native ? 1 : 0);
    gl.uniform1f(u.uSweep, look.sweep ? 1 : 0);
    if (look.sweep) {
      gl.uniform4fv(u["uCards[0]"], look.sweep.rects);
      gl.uniform1fv(u["uCardRot[0]"], look.sweep.turns);
      gl.uniform1fv(u["uCardOn[0]"], look.sweep.on);
      gl.uniform1f(u.uSettled, look.sweep.settled);
    }
    gl.uniform4fv(u.uCellA, look.cellA || WHOLE);
    gl.uniform4fv(u.uCellB, look.cellB || WHOLE);
    gl.uniform1f(u.uSmear, look.smear || 0);
    gl.uniform1f(u.uFloor, look.floor ?? 1e6);
    gl.uniform2f(u.uCt, P ? ease(P.t) : 1, M ? ease(M.t) : 1);
    gl.uniform4fv(u.uDyeP, look.dyeP || DYE_LEATHER);
    gl.uniform4fv(u.uDyeM, look.dyeM || DYE_METAL);
    const mono = look.mono;
    gl.uniform4f(u.uMono, mono ? mono[0] : 0, mono ? mono[1] : 0, mono ? mono[2] : 0, mono ? mono[3] : 0);
    const tint = look.tint || [1, 1, 1];
    gl.uniform4f(u.uTint, tint[0], tint[1], tint[2], look.alpha ?? 1);
  }

  function makePen(scale) {
    function corners(plate, at, crop) {
      const [grow, pu, pv] = plate.seat ?? [1, at.pu, at.pv];
      const m = Math.max(plate.w, plate.h);
      const W = (grow * at.size * plate.w) / m;
      const H = (grow * at.size * plate.h) / m;
      const cos = Math.cos(at.rot || 0);
      const sin = Math.sin(at.rot || 0);
      const v0 = crop ? crop[0] : 0;
      const v1 = crop ? crop[1] : 1;
      [
        [0, v0],
        [1, v0],
        [0, v1],
        [1, v1],
      ].forEach(([cu, cv], i) => {
        const lx = (cu - pu) * W;
        const ly = (cv - pv) * H;
        quad[i * 4] = at.x + lx * cos - ly * sin;
        quad[i * 4 + 1] = at.y + lx * sin + ly * cos;
        quad[i * 4 + 2] = cu;
        quad[i * 4 + 3] = cv;
      });
      return 1 / Math.max(1, at.size * scale);
    }
    function ribbon(points, width, along) {
      const n = points.length / 2;
      const out = new Float32Array(n * 8);
      for (let i = 0; i < n; i += 1) {
        const p = Math.max(0, i - 1) * 2;
        const q = Math.min(n - 1, i + 1) * 2;
        let tx = points[q] - points[p];
        let ty = points[q + 1] - points[p + 1];
        const len = Math.hypot(tx, ty) || 1;
        tx /= len;
        ty /= len;
        const x = points[i * 2];
        const y = points[i * 2 + 1];
        out.set([x + (ty * width) / 2, y - (tx * width) / 2, -1, along[i], x - (ty * width) / 2, y + (tx * width) / 2, 1, along[i]], i * 8);
      }
      return out;
    }
    const plateOf = (name) => PLATES[rootOf(name)];
    function shapeOf(key) {
      const entry = store.get(key);
      if (!entry?.shape) return null;
      return { tex: entry.shape, gain: calm ? 1 : clamp((performance.now() - entry.since) / LIGHT_IN_MS, 0, 1) };
    }
    function shapes(nameA, nameB) {
      const a = shapeOf(`plate:${nameA}`);
      const b = shapeOf(`plate:${nameB}`);
      return a && b ? { shapeA: a, shapeB: b } : null;
    }
    function source(view) {
      const meta = plateOf(view.plate);
      if (!view.turn) return { tex: texOf(`plate:${view.plate}`), cell: WHOLE, meta, shape: shapeOf(`plate:${view.plate}`) };
      const sheet = TURNS[rootOf(view.turn)];
      const cell = [(view.index % sheet.cols) / sheet.cols, Math.floor(view.index / sheet.cols) / sheet.rows, 1 / sheet.cols, 1 / sheet.rows];
      const head = store.get(`turn:${view.turn}`)?.head;
      return { tex: texOf(`turn:${view.turn}`), cell, meta, shape: shapeOf(`turn:${view.turn}`), head: head ? { tex: head, cell } : null };
    }
    return {
      time,
      life: calm ? 0 : 1,
      prop: set.colour,
      has: (name) => Boolean(texOf(`plate:${name}`)),
      hasTurn: (name) => Boolean(texOf(`turn:${name}`)),
      hasFlow: (name) => Boolean(texOf(`flow:${name}`)),
      view(view, at, look = {}) {
        const a = source(view);
        if (!a.tex) return;
        const px = corners(a.meta, at);
        const u = r.select("sprite");
        r.bind(0, a.tex);
        spriteLook(u, a.meta, a.meta, { ...look, cellA: a.cell, shapeA: a.shape, headA: a.head }, 0, 0, px);
        r.draw(quad, 4);
      },
      blend(viewA, viewB, t, at, look = {}) {
        const a = source(viewA);
        const b = source(viewB);
        if (!a.tex) return;
        if (!b.tex) return this.view(viewA, at, look);
        if (a.meta.seat !== b.meta.seat) {
          const tone = t < 0.5 ? look.split?.a : look.split?.b;
          return this.view(t < 0.5 ? viewA : viewB, at, { ...look, split: look.split && { a: tone, b: tone } });
        }
        const px = corners(a.meta, at);
        const u = r.select("sprite");
        r.bind(0, a.tex);
        r.bind(1, b.tex);
        const lit = a.shape && b.shape;
        spriteLook(u, a.meta, b.meta, { ...look, cellA: a.cell, cellB: b.cell, shapeA: lit ? a.shape : null, shapeB: b.shape, headA: a.head, headB: b.head }, 4, t, px);
        r.draw(quad, 4);
      },
      part(nameA, nameB, motion, pose, at, look = {}) {
        const a = texOf(`plate:${nameA}`);
        const b = texOf(`plate:${nameB}`);
        const mask = motion.mask ? texOf(`plate:${motion.mask}`) : null;
        if (!a) return;
        if (!b || (motion.mask && !mask)) return this.plate(pose.t > 0.5 && b ? nameB : nameA, at, look);
        const px = corners(plateOf(nameA), at);
        const u = r.select("sprite");
        r.bind(0, a);
        r.bind(1, b);
        r.bind(2, mask);
        spriteLook(u, plateOf(nameA), plateOf(nameB), { ...look, ...shapes(nameA, nameB) }, 3, pose.t, px);
        gl.uniform1f(u.uKind, PART_KINDS[motion.kind]);
        gl.uniform4fv(u.uPart, pose.part);
        gl.uniform4fv(u.uPart2, pose.part2);
        r.draw(quad, 4);
      },
      plate(name, at, look = {}) {
        const tex = texOf(`plate:${name}`);
        if (!tex) return;
        const plate = plateOf(name);
        const px = corners(plate, at, look.crop);
        const u = r.select("sprite");
        r.bind(0, tex);
        spriteLook(u, plate, plate, look, 0, 0, px);
        r.draw(quad, 4);
      },
      morph(nameA, nameB, flowName, swap, t, at, look) {
        const a = texOf(`plate:${nameA}`);
        const b = texOf(`plate:${nameB}`);
        const flow = texOf(`flow:${flowName}`);
        if (!a) return;
        if (!b || !flow) return this.plate(nameA, at, look);
        const px = corners(plateOf(nameA), at);
        const u = r.select("sprite");
        r.bind(0, a);
        r.bind(1, b);
        r.bind(2, flow);
        spriteLook(u, plateOf(nameA), plateOf(nameB), { ...look, ...shapes(nameA, nameB) }, 1, t, px);
        gl.uniform1f(u.uAmp, FLOWS[flowName].amp);
        gl.uniform2f(u.uHalf, swap ? 0.5 : 0, swap ? 0 : 0.5);
        r.draw(quad, 4);
      },
      wipe(nameA, nameB, t, wipe, at, look) {
        const a = texOf(`plate:${nameA}`);
        const b = texOf(`plate:${nameB}`);
        if (!a) return;
        if (!b) return this.plate(nameA, at, look);
        const px = corners(PLATES[nameA], at);
        const u = r.select("sprite");
        r.bind(0, a);
        r.bind(1, b);
        spriteLook(u, PLATES[nameA], PLATES[nameB], look, 2, t, px);
        const dir = wipe.dir || [1, 0];
        gl.uniform4f(u.uWipe, wipe.cx, wipe.cy, wipe.around, wipe.range);
        gl.uniform4f(u.uWipe2, dir[0], dir[1], wipe.noise, wipe.soft);
        r.draw(quad, 4);
      },
      mesh(name, verts, count, width, look) {
        const tex = texOf(`plate:${name}`);
        if (!tex) return;
        const u = r.select("sprite");
        r.bind(0, tex);
        spriteLook(u, PLATES[name], PLATES[name], look, 0, 0, 1 / Math.max(1, width * scale));
        r.draw(verts, count);
      },
      strand(points, width, style) {
        const n = points.length / 3;
        const flat = new Float32Array(n * 2);
        const along = new Float32Array(n);
        for (let i = 0; i < n; i += 1) {
          flat[i * 2] = points[i * 3];
          flat[i * 2 + 1] = points[i * 3 + 1];
          along[i] = points[i * 3 + 2];
        }
        const u = r.select("strand");
        gl.uniform1f(u.uMode, 0);
        gl.uniform3fv(u.uC0, style.a);
        gl.uniform3fv(u.uC1, style.b);
        gl.uniform1f(u.uCt, style.t);
        const soft = style.soft ?? clamp(3 / Math.max(1, width * scale), 0.08, 0.9);
        gl.uniform4f(u.uStyle, style.gloss || 0, style.twist || 0, soft, style.alpha ?? 1);
        gl.uniform1f(u.uAlpha, 1);
        r.draw(ribbon(flat, width, along), n * 2);
      },
      strip(points, width, style) {
        const from = STRIPS[style.from];
        const to = STRIPS[style.to];
        const a = texOf(`strip:${style.from}`);
        const b = texOf(`strip:${style.to}`);
        if (!a || !b) return;
        const n = points.length / 2;
        const full = width / from.band;
        const along = new Float32Array(n);
        for (let i = 1; i < n; i += 1) along[i] = along[i - 1] + Math.hypot(points[i * 2] - points[i * 2 - 2], points[i * 2 + 1] - points[i * 2 - 1]) / full;
        const u = r.select("strand");
        r.bind(0, a);
        r.bind(1, b);
        gl.uniform1i(u.uA, 0);
        gl.uniform1i(u.uB, 1);
        gl.uniform1f(u.uMode, 1);
        gl.uniform4f(u.uTile, from.tile, to.tile, along[n - 1], style.t);
        gl.uniform3fv(u.uRefPA, from.refP || NO_COLOUR);
        gl.uniform3fv(u.uRefPB, to.refP || NO_COLOUR);
        gl.uniform3fv(u.uRefMA, from.refM || NO_COLOUR);
        gl.uniform3fv(u.uRefMB, to.refM || NO_COLOUR);
        const refP = from.refP || to.refP || NO_COLOUR;
        const refM = from.refM || to.refM || NO_COLOUR;
        gl.uniform3fv(u.uP, between(style.P, refP));
        gl.uniform3fv(u.uM, between(style.M, refM, lum(refM) / 0.536));
        gl.uniform1f(u.uAlpha, style.alpha ?? 1);
        r.draw(ribbon(points, full, along), n * 2);
      },
    };
  }

  function render() {
    if (r.lost() || !lead || !set.plinth || !view.set) return;
    for (const entry of store.values()) if (entry.layers && !entry.tex) stack(entry);
    const shown = actors.find((a) => a.rig && a.p > 0);
    const ratio = canvas.width / size.w;
    let extent = { x0: -0.3, y0: -0.56, w: 0.6, h: 0.6 };
    let piece = [0, 0, 0.05, 1];
    if (shown) {
      const reach = shown.rig.reach();
      const side = Math.max(reach.w, reach.h) * 1.08 + 0.05;
      extent = { x0: -side / 2, y0: 0.03 - side, w: side, h: side };
      const target = aim();
      const need = side * (target ? target.s : view.s) * ratio;
      const texels = Math.min(r.maxLayer, need < 900 ? 1024 : need < 1400 ? 1536 : 2048);
      r.beginLayer(texels, extent);
      shown.rig.draw(makePen(texels / side));
      r.endLayer();
      const entering = shown.phase !== "out";
      const e = entering ? easeOut(shown.p) : shown.p;
      const lift = entering ? -(1 - e) * 0.07 : -(1 - e) * 0.035;
      const alpha = entering ? clamp(shown.p * 2.4, 0, 1) : e;
      piece = [alpha, lift, shown.piece.depth ?? 0.05, texels / side];
    } else {
      r.beginLayer(256, extent);
      r.endLayer();
    }
    const spin = lead.rig?.spin?.() ?? { turn: 0, blur: 0 };
    r.stage({
      cam: [view.x * ratio, view.y * ratio, 1 / (view.s * ratio)],
      eye: EYE,
      room: [set.plinth[2], WALL_DEPTH, COVE],
      plinth: set.plinth,
      shape: set.shape,
      wall: set.wall,
      plinthColour: set.colour,
      light: [LIGHT[0], LIGHT[1], LIGHT[2], 1.16 * set.dim * (1 + FLASH_ON_SET * (lead.rig?.flash?.() ?? 0))],
      ring: [spin.turn, set.ring, spin.blur],
      fill: [0.4, 0.16, 0.014, 0.1],
      extent: [extent.x0, extent.y0, 1 / extent.w, 1 / extent.h],
      piece,
      figure: roomById[lead.piece.room].figure ?? NO_FIGURE,
      time: calm ? 0 : time,
    });
  }

  let raf = 0;
  let last = performance.now();
  function advance(seconds) {
    let left = seconds;
    while (left > 0) {
      const dt = Math.min(1 / 120, left);
      step(dt);
      left -= dt;
    }
  }
  function setQuality(value, ceiling) {
    quality = value;
    tuning.ceiling = ceiling;
    tuning.slow = 0;
    tuning.steady = 0;
    sizeCanvas(size.w, size.h, size.dpr || 1);
  }
  function loading() {
    for (const entry of store.values()) if (!entry.done) return true;
    return false;
  }
  function tune(gap) {
    if (!tuning.on) return;
    tuning.calm = loading() ? 0 : tuning.calm + 1;
    if (tuning.calm < 4) return;
    if (!tuning.base) {
      tuning.samples.push(gap);
      if (tuning.samples.length < 8) return;
      const sorted = tuning.samples.slice(3).sort((x, y) => x - y);
      tuning.base = Math.max(16.7, sorted[Math.floor(sorted.length / 2)]);
      if (tuning.base > 40) {
        tuning.retry = Infinity;
        setQuality(0.35, 0.35);
      } else tuning.steady = 40;
      return;
    }
    const late = gap > tuning.base * 1.5 + 2;
    if (tuning.trial > 0) {
      tuning.trial -= 1;
      if (late && tuning.trial < TRIAL_FRAMES - 1) tuning.late += 1;
      if (tuning.late >= 2) {
        tuning.trial = 0;
        tuning.retry = Math.min(2400, tuning.retry * 2);
        setQuality(tuning.from, quality);
      }
      return;
    }
    tuning.slow = late ? tuning.slow + 1 : 0;
    tuning.steady = late ? 0 : tuning.steady + 1;
    if (tuning.slow >= 4 && quality > 0.36) return setQuality(Math.max(0.35, quality * 0.72), quality);
    const up = Math.min(1, quality * 1.4);
    if (quality < 1 && ((tuning.steady >= 40 && up < tuning.ceiling) || tuning.steady >= tuning.retry)) {
      tuning.from = quality;
      tuning.trial = TRIAL_FRAMES;
      tuning.late = 0;
      setQuality(up, Math.max(tuning.ceiling, up + 0.01));
    }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = now - last;
    const dt = Math.min(0.05, gap / 1000);
    last = now;
    if (document.hidden || !lead || frozen) return;
    tune(gap);
    advance(dt);
    render();
  }
  raf = requestAnimationFrame(frame);

  const onLost = (event) => {
    event.preventDefault();
    hooks.onLost?.();
  };
  canvas.addEventListener("webglcontextlost", onLost);

  function sizeCanvas(w, h, dpr) {
    const cap = Math.min(dpr, Math.sqrt(2400000 / Math.max(1, w * h))) * quality;
    const pw = Math.max(1, Math.round(w * cap));
    const ph = Math.max(1, Math.round(h * cap));
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
  }

  return {
    resize(w, h, dpr) {
      size = { w: Math.max(1, w), h: Math.max(1, h), dpr };
      sizeCanvas(size.w, size.h, dpr);
      const to = aim();
      if (to && view.set) Object.assign(view, { s: to.s, x: to.x, y: to.y, vs: 0, vx: 0, vy: 0 });
    },
    frame(next) {
      const changed = next.fx !== layout.fx || next.fy !== layout.fy;
      layout = next;
      if (changed) {
        const to = aim();
        if (to) Object.assign(view, { x: to.x, y: closer ? view.y : to.y, vx: 0 });
      }
    },
    show(pieceId, state) {
      if (lead && lead.piece.id === pieceId && lead.phase !== "out") return this.set(state);
      place(pieceId, state);
    },
    set(state) {
      if (!lead) return;
      lead.state = { ...state };
      lead.rig?.set(state);
    },
    closer(on) {
      closer = on;
    },
    turn(steps) {
      lead?.rig?.turn?.(steps);
    },
    drag(turns) {
      lead?.rig?.drag?.(turns);
    },
    release() {
      lead?.rig?.release?.();
    },
    advance(seconds) {
      advance(seconds);
      render();
    },
    freeze(on) {
      frozen = on;
    },
    quality(value) {
      tuning.on = false;
      quality = value;
      sizeCanvas(size.w, size.h, size.dpr || 1);
    },
    info() {
      return { quality, base: tuning.base, yaw: lead?.rig?.yaw?.x ?? null, pose: lead?.rig?.pose?.() ?? null, heads: [...store.values()].filter((e) => e.head).length, view: { ...view }, set: { ...set }, actors: actors.map((a) => [a.piece.id, a.phase, +a.p.toFixed(2)]), textures: store.size, size, canvas: [canvas.width, canvas.height], missing: [...store.entries()].filter(([, e]) => e.done && !e.tex).map(([key, e]) => [key, e.error]) };
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      canvas.removeEventListener("webglcontextlost", onLost);
      for (const entry of store.values()) drop(entry);
      store.clear();
    },
  };
}

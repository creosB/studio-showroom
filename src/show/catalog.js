import { PLATES } from "./assets";

export const ROOMS = [
  { id: "bags", name: "Bags", zoom: 1.5, plinth: [0.25, 0.25, 0.15, 0.01], shape: 0 },
  { id: "wallets", name: "Wallets", zoom: 1.9, plinth: [0.19, 0.12, 0.06, 0.008], shape: 1 },
  { id: "necklaces", name: "Necklaces", zoom: 1.35, plinth: [0.2, 0.2, 0.12, 0.01], shape: 0 },
  { id: "rings", name: "Rings", zoom: 1.75, plinth: [0.2, 0.13, 0.08, 0.007], shape: 1 },
  { id: "bracelets", name: "Bracelets", zoom: 1.9, plinth: [0.19, 0.19, 0.08, 0.008], shape: 0 },
  { id: "earrings", name: "Earrings", zoom: 1.7, plinth: [0.16, 0.16, 0.1, 0.008], shape: 0 },
  { id: "runway", name: "Runway", zoom: 1.6, plinth: [0.3, 0.3, 0.06, 0.008], shape: 0, floor: 0.88, head: 0.12, ring: 1 },
];

export const LEATHER = {
  cobalt: { name: "Cobalt", css: "oklch(0.402 0.162 262)", native: true, lin: [0.0045, 0.05, 0.34] },
  tomato: { name: "Tomato", css: "oklch(0.588 0.188 31)", lin: [0.6654, 0.0529, 0.0273] },
  butter: { name: "Butter", css: "oklch(0.831 0.143 86)", lin: [0.8796, 0.5271, 0.0685] },
  pistachio: { name: "Pistachio", css: "oklch(0.733 0.1 123)", lin: [0.3372, 0.4508, 0.147] },
  plaster: { name: "Plaster", css: "oklch(0.793 0.084 26)", lin: [0.8469, 0.3864, 0.3515] },
  cream: { name: "Cream", css: "oklch(0.923 0.035 83)", lin: [0.8796, 0.7758, 0.6038] },
  ink: { name: "Ink", css: "oklch(0.252 0.046 276)", lin: [0.0116, 0.0144, 0.0395] },
};

const toLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const swatch = (hex) => ({ lin: [1, 3, 5].map((i) => toLin(parseInt(hex.slice(i, i + 2), 16) / 255)) });
const mixLin = (a, b, t) => ({ lin: a.map((v, i) => v + (b[i] - v) * t) });

export const FABRIC = Object.fromEntries(
  ["cobalt", "tomato", "butter", "pistachio", "plaster", "ink"].map((id) => {
    const { lin } = LEATHER[id];
    return [id, { ...LEATHER[id], tint: mixLin(lin, [0.82, 0.8, 0.76], 0.6), shade: mixLin(lin, [0.02, 0.02, 0.03], 0.55) }];
  }),
);

export const METAL = {
  gold: { name: "Gold", css: "oklch(0.814 0.103 81)", paper: [0.9, 0.05, 92], native: true, lin: [0.78, 0.5, 0.17], srgb: [0.86, 0.68, 0.34] },
  silver: { name: "Silver", css: "oklch(0.895 0.006 258)", paper: [0.895, 0.028, 255], lin: [0.7, 0.72, 0.75], srgb: [0.8, 0.81, 0.84] },
  rose: { name: "Rose gold", css: "oklch(0.782 0.082 35)", paper: [0.895, 0.04, 32], lin: [0.8, 0.38, 0.3], srgb: [0.87, 0.6, 0.53] },
};

export const STONE = {
  sapphire: { name: "Sapphire", css: "oklch(0.381 0.191 264)", native: true, lin: [0.002, 0.03, 0.38] },
  ruby: { name: "Ruby", css: "oklch(0.5 0.195 19)", lin: [0.48, 0.004, 0.035] },
  emerald: { name: "Emerald", css: "oklch(0.59 0.137 158)", lin: [0, 0.3, 0.11] },
  citrine: { name: "Citrine", css: "oklch(0.793 0.153 86)", lin: [0.8, 0.45, 0.02] },
  ice: { name: "Aquamarine", css: "oklch(0.867 0.051 213)", lin: [0.42, 0.72, 0.8] },
};

export const CORD = {
  tomato: { name: "Tomato", css: "oklch(0.588 0.188 31)", srgb: [0.835, 0.255, 0.18] },
  cobalt: { name: "Cobalt", css: "oklch(0.402 0.162 262)", srgb: [0.07, 0.27, 0.65] },
  ink: { name: "Ink", css: "oklch(0.252 0.046 276)", srgb: [0.13, 0.15, 0.25] },
  cream: { name: "Cream", css: "oklch(0.923 0.035 83)", srgb: [0.945, 0.894, 0.8] },
  butter: { name: "Butter", css: "oklch(0.831 0.143 86)", srgb: [0.945, 0.753, 0.29] },
};

export const PEARL = {
  white: { name: "White", css: "oklch(0.96 0.012 85)", paper: [0.87, 0.045, 280], srgb: [1, 1, 1] },
  blush: { name: "Blush", css: "oklch(0.88 0.045 25)", paper: [0.87, 0.05, 18], srgb: [1, 0.84, 0.82] },
  silver: { name: "Silver grey", css: "oklch(0.72 0.02 262)", paper: [0.85, 0.035, 258], srgb: [0.68, 0.71, 0.79] },
  gold: { name: "Golden", css: "oklch(0.88 0.075 88)", paper: [0.88, 0.06, 88], srgb: [1, 0.88, 0.62] },
};

const swatches = (key, label, set, ids, fallback, adds = {}) => ({
  key,
  label,
  kind: "swatch",
  fallback,
  values: ids.map((id) => ({ id, name: set[id].name, css: set[id].css, add: adds[id] || 0 })),
});
const choices = (key, label, fallback, values) => ({
  key,
  label,
  kind: "choice",
  fallback,
  values: values.map(([id, name, add = 0]) => ({ id, name, add })),
});

const LEATHERS = ["cobalt", "tomato", "butter", "pistachio", "plaster", "cream", "ink"];
const METALS = ["gold", "silver", "rose"];
const STONES = ["sapphire", "ruby", "emerald", "citrine", "ice"];
const leather = (fallback) => swatches("leather", "Leather", LEATHER, LEATHERS, fallback);
const metal = (label = "Metal", adds = { rose: 20 }) => swatches("metal", label, METAL, METALS, "gold", adds);
const hardware = () => metal("Hardware", {});

const TOTE = 0.425;
const tote = PLATES.tote_hand;
const toteHeights = {
  hand: (tote.box[3] - tote.squash[0] + (tote.squash[0] - tote.box[1]) / tote.squash[1]) * TOTE,
  long: (tote.box[3] - tote.box[1]) * TOTE,
};

const FLOOR = 0.9896;
const RUNWAY = 0.94;
const fabric = (fallback) => swatches("colour", "Colour", FABRIC, Object.keys(FABRIC), fallback);
const look = (id, rig) => ({ type: "runway", id, size: RUNWAY, ...rig });

const LOOKS = [
  {
    id: "eyelet",
    paper: [0.885, 0.012, 250],
    name: "Eyelet Suit",
    short: "Eyelet",
    line: "Quilted grey leather, steel eyelets and a few stray patches.",
    price: 1280,
    options: [choices("legs", "Trousers", "full", [["full", "Full"], ["crop", "Cropped"]])],
    rig: look("eyelet", {
      plates: { full: "look_eyelet", crop: "look_eyelet_crop" },
      part: { key: "legs", from: "full", to: "crop", zone: [0.775, FLOOR], dir: "up" },
      cards: [swatch("#8d9091"), swatch("#d3262a"), swatch("#e6a81e")],
    }),
  },
  {
    id: "bolt",
    paper: [0.9, 0.04, 92],
    name: "Bolt Jacket",
    short: "Bolt",
    line: "Sunflower leather with a red lightning lapel.",
    price: 940,
    options: [choices("jacket", "Jacket", "on", [["on", "On"], ["off", "Off"]])],
    rig: look("bolt", {
      plates: { on: "look_bolt", off: "look_bolt_off" },
      part: { key: "jacket", from: "on", to: "off", zone: [0.135, 0.5], dir: "down" },
      cards: [swatch("#f0b40c"), swatch("#d6221c"), swatch("#a8a9ad")],
    }),
  },
  {
    id: "strata",
    paper: [0.895, 0.035, 70],
    name: "Strata Knit",
    short: "Strata",
    line: "Three bands of boiled wool, cut wide at the cuff.",
    price: 520,
    options: [choices("below", "Below", "trousers", [["trousers", "Trousers"], ["skirt", "Mini skirt"]])],
    rig: look("strata", {
      plates: { trousers: "look_strata", skirt: "look_strata_skirt" },
      part: { key: "below", from: "trousers", to: "skirt", zone: [0.565, FLOOR], dir: "up" },
      cards: [swatch("#3a6630"), swatch("#e2a21c"), swatch("#c7531f")],
    }),
  },
  {
    id: "gulp",
    paper: [0.89, 0.035, 125],
    name: "Gulp Bomber",
    short: "Gulp",
    line: "A bomber that stares back, teeth and all.",
    price: 760,
    options: [choices("zip", "Zip", "open", [["open", "Open"], ["shut", "Zipped"]])],
    rig: look("gulp", {
      plates: { open: "look_gulp", shut: "look_gulp_shut" },
      part: { key: "zip", from: "open", to: "shut", zone: [0.125, 0.41], dir: "up" },
      cards: [swatch("#5b632f"), swatch("#16a8b6"), swatch("#c8292e")],
    }),
  },
  {
    id: "lotus",
    paper: [0.9, 0.035, 8],
    name: "Lotus Set",
    short: "Lotus",
    line: "Hand crochet, silk lotus blooms and a ruffled wrap skirt.",
    price: 430,
    options: [choices("skirt", "Skirt", "maxi", [["maxi", "Maxi"], ["mini", "Mini"]])],
    rig: look("lotus", {
      plates: { maxi: "look_lotus", mini: "look_lotus_mini" },
      part: { key: "skirt", from: "maxi", to: "mini", zone: [0.525, FLOOR], dir: "up" },
      cards: [swatch("#a9cf97"), swatch("#f2a9b6"), swatch("#de6b9c")],
    }),
  },
  {
    id: "bubble",
    tone: [FABRIC, "colour"],
    name: "Bubble Dress",
    short: "Bubble",
    line: "Taffeta that holds its own air, sleeve to hem.",
    price: 690,
    options: [fabric("cobalt")],
    rig: look("bubble", { plate: "look_bubble", dye: "colour" }),
  },
  {
    id: "fan",
    tone: [FABRIC, "colour"],
    name: "Fan Skirt",
    short: "Fan",
    line: "Knife pleats in satin under a borrowed white shirt.",
    price: 480,
    options: [fabric("tomato")],
    rig: look("fan", { plate: "look_fan", dye: "colour" }),
  },
  {
    id: "trench",
    tone: [FABRIC, "colour"],
    name: "Harbour Trench",
    short: "Trench",
    line: "Double breasted gabardine, storm flap, tall boots.",
    price: 1150,
    options: [fabric("butter")],
    rig: look("trench", { plate: "look_trench", dye: "colour" }),
  },
].map((piece) => ({ room: "runway", depth: 0.1, ...piece }));

export const PIECES = [
  ...LOOKS,
  {
    id: "tote",
    tone: [LEATHER, "leather"],
    depth: 0.1,
    room: "bags",
    name: "Meadow Tote",
    short: "Tote",
    line: "Structured saffiano with room for a laptop.",
    price: 420,
    options: [leather("cobalt"), hardware(), choices("handles", "Handles", "hand", [["hand", "Hand"], ["long", "Shoulder", 30]])],
    rig: {
      type: "plate",
      size: TOTE,
      base: "tote_long",
      P: "leather",
      M: "metal",
      shape: { key: "handles", kind: "flow", dur: 0.85, plates: { hand: "tote_hand", long: "tote_long" }, flows: { "hand>long": "tote_hand_long" }, squash: "tote_hand", heights: toteHeights },
    },
  },
  {
    id: "saddle",
    tone: [LEATHER, "leather"],
    depth: 0.08,
    room: "bags",
    name: "Arc Saddle Bag",
    short: "Saddle",
    line: "A half moon that sits close to the hip.",
    price: 360,
    options: [
      leather("cream"),
      hardware(),
      choices("strap", "Strap", "leather", [["leather", "Leather"], ["chain", "Chain", 45]]),
      choices("drop", "Length", "short", [["short", "Short"], ["long", "Long", 15]]),
      choices("view", "Show it", "closed", [["closed", "Closed"], ["open", "Open"]]),
    ],
    rig: { type: "flap", name: "saddle", size: 0.52, strap: { rings: "saddle", width: 0.0145, lengths: { short: 0.36, long: 0.62 } } },
  },
  {
    id: "bucket",
    tone: [LEATHER, "leather"],
    depth: 0.1,
    room: "bags",
    name: "Well Bucket Bag",
    short: "Bucket",
    line: "Soft sides and a drawstring that knows its job.",
    price: 340,
    options: [leather("pistachio"), hardware(), choices("top", "Top", "open", [["open", "Open"], ["cinch", "Cinched"]])],
    rig: {
      type: "plate",
      size: 0.41,
      base: "bucket_open",
      P: "leather",
      M: "metal",
      shape: { key: "top", kind: "flow", dur: 0.8, plates: { open: "bucket_open", cinch: "bucket_cinch" }, flows: { "open>cinch": "bucket_open_cinch" } },
    },
  },
  {
    id: "backpack",
    tone: [LEATHER, "leather"],
    depth: 0.1,
    room: "bags",
    name: "Day Backpack",
    short: "Backpack",
    line: "Small enough for the city, big enough for the day.",
    price: 390,
    options: [leather("ink"), hardware(), choices("view", "Show it", "closed", [["closed", "Closed"], ["open", "Open"]])],
    rig: { type: "flap", name: "backpack", size: 0.5 },
  },
  {
    id: "baguette",
    tone: [LEATHER, "leather"],
    depth: 0.07,
    room: "bags",
    name: "Crescent Baguette",
    short: "Baguette",
    line: "Tucks under the arm and stays there.",
    price: 310,
    options: [
      leather("plaster"),
      hardware(),
      choices("strap", "Strap", "leather", [["leather", "Leather"], ["chain", "Chain", 45]]),
      choices("drop", "Length", "short", [["short", "Short"], ["long", "Long", 15]]),
    ],
    rig: { type: "plate", size: 0.37, base: "baguette", P: "leather", M: "metal", strap: { rings: "baguette", width: 0.013, lengths: { short: 0.36, long: 0.66 } } },
  },
  {
    id: "sora",
    tone: [LEATHER, "leather"],
    depth: 0.025,
    room: "wallets",
    name: "Sora Long Wallet",
    short: "Sora",
    line: "Twelve cards, one zip pocket, no bulge.",
    price: 180,
    options: [leather("cobalt"), hardware(), choices("view", "Show it", "closed", [["closed", "Closed"], ["open", "Open"]])],
    rig: { type: "sora", size: 0.285, P: "leather", M: "metal" },
  },
  {
    id: "petal",
    tone: [LEATHER, "leather"],
    depth: 0.025,
    room: "wallets",
    name: "Petal Card Case",
    short: "Petal",
    line: "Six cards and a folded note.",
    price: 95,
    options: [leather("tomato"), metal("Snap", {}), choices("flap", "Flap", "point", [["point", "Pointed"], ["scallop", "Scallop"], ["round", "Round"]])],
    rig: {
      type: "plate",
      size: 0.34,
      base: "petal_point",
      P: "leather",
      M: "metal",
      shape: {
        key: "flap",
        kind: "flow",
        dur: 0.7,
        plates: { point: "petal_point", scallop: "petal_scallop", round: "petal_round" },
        flows: { "point>scallop": "petal_point_scallop", "scallop>round": "petal_scallop_round", "point>round": "petal_point_round" },
      },
    },
  },
  {
    id: "lune",
    tone: [CORD, "cord"],
    depth: 0.07,
    room: "necklaces",
    name: "Lune Pendant",
    short: "Lune",
    line: "A crescent on a silk cord.",
    price: 140,
    options: [
      metal(),
      swatches("cord", "Cord", CORD, ["tomato", "cobalt", "ink", "cream", "butter"], "tomato"),
      choices("length", "Length", "mid", [["short", "40 cm"], ["mid", "50 cm"], ["long", "60 cm"]]),
    ],
    rig: { type: "lune" },
  },
  {
    id: "tide",
    tone: [PEARL, "tone"],
    depth: 0.07,
    room: "necklaces",
    name: "Tide Pearls",
    short: "Tide",
    line: "Freshwater pearls, knotted by hand.",
    price: 260,
    options: [
      swatches("tone", "Pearl", PEARL, ["white", "blush", "silver", "gold"], "white"),
      choices("rows", "Rows", "one", [["one", "Single"], ["two", "Double", 180]]),
      choices("length", "Length", "short", [["short", "45 cm"], ["long", "55 cm", 60]]),
    ],
    rig: { type: "tide" },
  },
  {
    id: "aster",
    tone: [STONE, "stone"],
    depth: 0.03,
    room: "rings",
    name: "Aster Solitaire",
    short: "Aster",
    line: "One stone, four claws, nothing else.",
    price: 640,
    options: [
      metal(),
      swatches("stone", "Stone", STONE, STONES, "ruby", { sapphire: 60, emerald: 60 }),
      choices("cut", "Cut", "round", [["round", "Round"], ["emerald", "Emerald cut", 40]]),
    ],
    rig: {
      type: "plate",
      size: 0.35,
      base: "aster_round",
      P: "stone",
      M: "metal",
      dyeP: [0.15, 0.85, 0.3, 0.3],
      shape: { key: "cut", kind: "flow", dur: 0.7, plates: { round: "aster_round", emerald: "aster_emerald" }, flows: { "round>emerald": "aster_round_emerald" } },
    },
  },
  {
    id: "trio",
    tone: [METAL, "metal"],
    depth: 0.02,
    room: "rings",
    name: "Trio Stack",
    short: "Trio",
    line: "Rope, plain and beaded. Wear one or all three.",
    price: 120,
    options: [
      {
        key: "metal",
        label: "Metal",
        kind: "swatch",
        fallback: "gold",
        values: [
          ...METALS.map((id) => ({ id, name: METAL[id].name, css: METAL[id].css, add: 0 })),
          { id: "mixed", name: "Mixed", css: `conic-gradient(${METAL.gold.css} 0 33%, ${METAL.silver.css} 0 66%, ${METAL.rose.css} 0)`, add: 15 },
        ],
      },
      choices("stack", "Stack", "three", [["one", "One"], ["two", "Two", 110], ["three", "Three", 200]]),
    ],
    rig: { type: "trio" },
  },
  {
    id: "cuff",
    tone: [METAL, "metal"],
    depth: 0.06,
    room: "bracelets",
    name: "Bow Cuff",
    short: "Cuff",
    line: "A wide band that slips on from the side.",
    price: 210,
    options: [metal(), choices("finish", "Finish", "polished", [["polished", "Polished"], ["hammered", "Hammered", 25], ["brushed", "Brushed"]])],
    rig: {
      type: "plate",
      size: 0.35,
      base: "cuff_polished",
      M: "metal",
      shape: {
        key: "finish",
        kind: "wipe",
        dur: 0.9,
        plates: { polished: "cuff_polished", hammered: "cuff_hammered", brushed: "cuff_brushed" },
        wipe: { cx: 0.5, cy: 0.5, around: 0, range: 1, dir: [1, 0], noise: 0.22, soft: 0.1 },
      },
    },
  },
  {
    id: "tether",
    tone: [METAL, "metal"],
    depth: 0.05,
    room: "bracelets",
    name: "Tether Chain",
    short: "Tether",
    line: "Paperclip links with a clasp you can work one handed.",
    price: 165,
    options: [metal(), choices("charm", "Charm", "none", [["none", "None"], ["heart", "Heart", 35], ["moon", "Moon", 35]])],
    rig: { type: "tether" },
  },
  {
    id: "hoops",
    tone: [METAL, "metal"],
    depth: 0.04,
    room: "earrings",
    name: "Orbit Hoops",
    short: "Orbit",
    line: "Hollow, so they weigh almost nothing.",
    price: 130,
    options: [
      metal(),
      choices("style", "Style", "smooth", [["smooth", "Smooth"], ["twist", "Twist", 20]]),
      choices("size", "Size", "mid", [["small", "20 mm"], ["mid", "30 mm", 15], ["large", "40 mm", 30]]),
    ],
    rig: { type: "hoops" },
  },
  {
    id: "drops",
    tone: [STONE, "stone"],
    depth: 0.04,
    room: "earrings",
    name: "Dew Drops",
    short: "Dew",
    line: "A pear cut stone that catches the window light.",
    price: 290,
    options: [
      metal(),
      swatches("stone", "Stone", STONE, STONES, "sapphire", { ruby: 60, emerald: 40 }),
      choices("drop", "Drop", "mid", [["short", "Short"], ["mid", "Mid", 15], ["long", "Long", 30]]),
    ],
    rig: { type: "drops" },
  },
];

export const pieceById = Object.fromEntries(PIECES.map((p) => [p.id, p]));
export const roomById = Object.fromEntries(ROOMS.map((r) => [r.id, r]));
export const piecesIn = (roomId) => PIECES.filter((p) => p.room === roomId);

export const defaultsOf = (piece) => Object.fromEntries(piece.options.map((o) => [o.key, o.fallback]));

export function priceOf(piece, state) {
  return piece.options.reduce((sum, o) => sum + (o.values.find((v) => v.id === state[o.key])?.add || 0), piece.price);
}

function oklchToLinear(L, C, h) {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const n = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * n, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * n, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * n].map((v) => Math.max(0, v));
}

const tones = new Map();

function paperFor(entry) {
  if (entry.paper) return entry.paper;
  const [L, C, h] = entry.css.match(/oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)/).slice(1).map(Number);
  const deeper = Math.max(0, L - 0.55) * Math.max(0, 1 - C / 0.12) * 0.32;
  const wallL = 0.9 - deeper;
  return [wallL, Math.max(Math.min(0.04, Math.max(0.012, C * 0.3)), 0.012 + deeper * 0.26), h];
}

function toneFrom(entry) {
  if (tones.has(entry)) return tones.get(entry);
  const [L, C, h] = paperFor(entry);
  const round = (v) => +v.toFixed(3);
  const tone = {
    wall: oklchToLinear(L, C, h),
    plinth: oklchToLinear(L - 0.045, C * 1.35, h),
    css: { wall: `oklch(${round(L)} ${round(C)} ${h})`, price: `oklch(0.9 ${round(Math.min(0.06, C * 1.3))} ${h})` },
  };
  tones.set(entry, tone);
  return tone;
}

export function toneOf(piece, state) {
  if (piece.paper) return toneFrom(piece);
  const [set, key] = piece.tone;
  return toneFrom(set[state[key]] || METAL.gold);
}

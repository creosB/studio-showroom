import { statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

function watch(page) {
  const problems = [];
  const report = (kind, detail) => problems.push(`${kind}: ${detail}`);
  page.on("console", (message) => {
    if (message.type() === "error") report("Console error", message.text());
  });
  page.on("pageerror", (error) => report("Uncaught exception", error.message));
  page.on("requestfailed", (request) => report("Request failed", `${request.method()} ${request.url()}`));
  page.on("response", (response) => {
    if (response.status() >= 400) report("HTTP error", `${response.status()} ${response.url()}`);
  });
  return problems;
}

test("loads without browser or network errors", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await expect(page.locator("#root > *").first()).toBeAttached();
  await expect(page.getByRole("heading", { name: "Meadow Tote" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("a room opens on its first piece", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "Wallets", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sora Long Wallet" })).toBeVisible();
  await page.getByRole("radio", { name: "Petal", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Petal Card Case" })).toBeVisible();
  expect(problems).toEqual([]);
});

test("a choice reprices the piece", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "Shoulder", exact: true }).click();
  await expect(page.getByText("$450")).toBeVisible();
  expect(problems).toEqual([]);
});

test("the bag counts an added piece", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Add to bag" }).click();
  await expect(page.getByText("Bag:").locator("xpath=following-sibling::span")).toHaveText("1");
  expect(problems).toEqual([]);
});

const FIXTURE = "fixturecoat";

test.beforeEach(async ({ page }, testInfo) => {
  const own = FIXTURE + testInfo.project.name;
  await page.route("**/inbox", async (route) => {
    const answer = await route.fetch();
    const found = await answer.json();
    await route.fulfill({ response: answer, json: { ...found, looks: found.looks.filter((look) => !look.id.startsWith(FIXTURE) || look.id.startsWith(own)) } });
  });
});

const stage = (page, act, value) => page.evaluate(([act, value]) => document.querySelector("canvas").stage[act](value), [act, value]);

async function holdClock(page) {
  await page.waitForFunction(() => document.querySelector("canvas")?.stage);
  await stage(page, "freeze", true);
}

async function yawAfter(page, seconds) {
  await stage(page, "advance", seconds);
  return (await stage(page, "info")).yaw;
}

async function missingAfter(page, seconds) {
  await stage(page, "advance", seconds);
  return (await stage(page, "info")).missing;
}

async function openRunway(page) {
  await page.goto("/");
  await holdClock(page);
  await page.getByRole("radio", { name: "Runway", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Eyelet Suit" })).toBeVisible();
  await expect.poll(() => yawAfter(page, 1), { timeout: 20_000 }).toBeCloseTo(0, 2);
}

test("runway switches looks, options, and dye without errors", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await stage(page, "advance", 2.5);
  await page.getByRole("radio", { name: "Bolt", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bolt Jacket" })).toBeVisible();
  await stage(page, "advance", 2);
  await stage(page, "advance", 2);
  await expect(page.getByRole("radio", { name: "Full", exact: true })).toBeChecked();
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await stage(page, "advance", 1);
  await stage(page, "advance", 2);
  await page.getByRole("radio", { name: "Trench", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Harbour Trench" })).toBeVisible();
  await stage(page, "advance", 4);
  await page.getByRole("radio", { name: "Tomato", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Tomato", exact: true })).toBeChecked();
  expect(await missingAfter(page, 2)).toEqual([]);
  expect(problems).toEqual([]);
});

test("runway turns by eighths with a sharp head and faces front again for a part change", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("button", { name: "Turn right" }).click();
  await page.getByRole("button", { name: "Turn right" }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 10_000 }).toBeCloseTo(0.25, 2);
  await expect.poll(async () => (await stage(page, "info")).heads, { timeout: 10_000 }).toBeGreaterThan(0);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 10_000 }).toBeCloseTo(0, 2);
  expect(problems).toEqual([]);
});

test("runway stacks two options on one look", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await stage(page, "advance", 1);
  await page.getByRole("radio", { name: "Off", exact: true }).click();
  await stage(page, "advance", 1);
  await expect(page.getByRole("radio", { name: "Cropped", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Off", exact: true })).toBeChecked();
  await stage(page, "advance", 3);
  await page.getByRole("button", { name: "Turn right" }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 10_000 }).toBeCloseTo(0.125, 2);
  expect(await missingAfter(page, 1)).toEqual([]);
  expect(problems).toEqual([]);
});

test("she strikes a pose, and a part change stands her up again", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Hip", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Hip", exact: true })).toBeChecked();
  await expect.poll(async () => (await stage(page, "advance", 0.5), (await stage(page, "info")).pose), { timeout: 15_000 }).toBe("hip");
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Stand", exact: true })).toBeChecked();
  await expect.poll(async () => (await stage(page, "advance", 0.5), (await stage(page, "info")).pose), { timeout: 15_000 }).toBe("stand");
  await page.getByRole("radio", { name: "Walk", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Full", exact: true })).toBeChecked();
  await expect.poll(async () => (await stage(page, "advance", 0.5), (await stage(page, "info")).pose), { timeout: 15_000 }).toBe("walk");
  expect(await missingAfter(page, 1)).toEqual([]);
  expect(problems).toEqual([]);
});

const poseAfter = async (page, seconds) => (await stage(page, "advance", seconds), (await stage(page, "info")).pose);

test("a wide pose cuts in under the flash and stands up again", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Power", exact: true }).click();
  await expect.poll(() => poseAfter(page, 0.5), { timeout: 20_000 }).toBe("power");
  await page.getByRole("radio", { name: "Flamingo", exact: true }).click();
  await expect.poll(() => poseAfter(page, 0.5), { timeout: 15_000 }).toBe("flamingo");
  await page.getByRole("radio", { name: "Off", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Stand", exact: true })).toBeChecked();
  await expect.poll(() => poseAfter(page, 0.5), { timeout: 15_000 }).toBe("stand");
  expect(await missingAfter(page, 1)).toEqual([]);
  expect(problems).toEqual([]);
});

async function picture(page) {
  return page.evaluate(() => {
    const shown = document.querySelector("canvas");
    shown.stage.advance(0.03);
    const small = document.createElement("canvas");
    small.width = 160;
    small.height = Math.round((160 * shown.height) / shown.width);
    const pen = small.getContext("2d");
    pen.drawImage(shown, 0, 0, small.width, small.height);
    return [...pen.getImageData(0, 0, small.width, small.height).data];
  });
}

function apart(a, b) {
  let changed = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 90) changed += 1;
  return changed / (a.length / 4);
}

async function turnTo(page, button, steps, yaw) {
  for (let i = 0; i < steps; i += 1) await page.getByRole("button", { name: button }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 15_000 }).toBeCloseTo(yaw, 2);
  await expect.poll(async () => (await stage(page, "info")).heads, { timeout: 10_000 }).toBeGreaterThan(0);
  await stage(page, "advance", 2);
}

test("turned away from a wide pose she is the same size as turned from standing", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await turnTo(page, "Turn right", 3, 0.375);
  const standing = await picture(page);
  await turnTo(page, "Turn left", 3, 0);
  await page.getByRole("radio", { name: "Power", exact: true }).click();
  await expect.poll(() => poseAfter(page, 0.5), { timeout: 20_000 }).toBe("power");
  await stage(page, "advance", 2);
  const posed = await picture(page);
  await turnTo(page, "Turn right", 3, 0.375);
  expect(apart(posed, await picture(page))).toBeGreaterThan(0.05);
  expect(apart(standing, await picture(page))).toBeLessThan(0.02);
  expect(problems).toEqual([]);
});

test("a second model wears the look, keeps the options, and hands it back", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Bolt", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bolt Jacket" })).toBeVisible();
  await stage(page, "advance", 4);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await stage(page, "advance", 3);
  await page.getByRole("radio", { name: "Mila", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Mila", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Cropped", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Bolt", exact: true })).toBeChecked();
  await expect.poll(async () => (await stage(page, "advance", 1), (await stage(page, "info")).actors), { timeout: 30_000 }).toEqual([["bolt2", "live", expect.any(Number)]]);
  await page.getByRole("radio", { name: "Point", exact: true }).click();
  await expect.poll(() => poseAfter(page, 0.5), { timeout: 20_000 }).toBe("point");
  await page.getByRole("radio", { name: "Lara", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Stand", exact: true })).toBeChecked();
  await expect.poll(async () => (await stage(page, "advance", 1), (await stage(page, "info")).actors), { timeout: 30_000 }).toEqual([["bolt", "live", expect.any(Number)]]);
  expect((await stage(page, "info")).pose).toBe("stand");
  await page.getByRole("radio", { name: "Strata", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Strata Knit" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "Mila", exact: true })).toHaveCount(0);
  expect(await missingAfter(page, 2)).toEqual([]);
  expect(problems).toEqual([]);
});

test("the designer brief opens from the runway and asks for what is missing", async ({ page, request }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "Runway", exact: true }).click();
  await page.getByRole("link", { name: "New look" }).click();
  await expect(page.getByRole("heading", { name: "New look" })).toBeVisible();
  await page.getByRole("button", { name: "Save look" }).click();
  await expect(page.getByText("Add a photo of the front.")).toBeVisible();
  expect((await request.get("/inbox")).status()).toBe(200);
  expect((await request.post("/inbox/sample")).status()).toBe(400);
  expect(problems).toEqual([]);
});

const photo = (side) => fileURLToPath(new URL(`./fixtures/coat_${side}.jpg`, import.meta.url));
const INBOX = { "x-look-inbox": "1" };

test("a designer's photos upload and wait on the runway as in fitting", async ({ page, request }, testInfo) => {
  const problems = watch(page);
  const name = `Fixture Coat ${testInfo.project.name} ${Date.now().toString(36)}`;
  const id = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  await page.goto("/new-look");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Price in dollars").fill("940");
  await page.getByLabel("One line about it").fill("Felted wool in hot peony.");
  const slots = page.locator("#shots input[type=file]");
  for (const [i, side] of ["front", "back", "left", "right"].entries()) await slots.nth(i).setInputFiles(photo(side));
  await page.getByRole("button", { name: "Add an option" }).click();
  await page.locator("#options .part").fill("Belt");
  await page.locator("#options .choice .label").nth(0).fill("Loose");
  await page.locator("#options .choice .label").nth(1).fill("Belted");
  await page.locator("#options .choice .note input").nth(1).fill("Same coat with a pink belt at the waist.");
  await page.getByRole("button", { name: "Save look" }).click();
  await expect(page.getByRole("heading", { name: "Saved" })).toBeVisible();
  try {
    const waiting = (await (await request.get("/inbox")).json()).looks.find((look) => look.id === id);
    expect(waiting).toMatchObject({ name, price: 940, front: `/inbox/${id}/front.jpg` });
    expect((await (await request.get(waiting.front)).body()).length).toBe(statSync(photo("front")).size);
    await page.goto("/");
    await page.getByRole("radio", { name: "Runway", exact: true }).click();
    await expect(page.getByRole("list", { name: "Looks in fitting" }).getByText(name)).toBeVisible();
  } finally {
    expect((await request.delete(`/inbox/${id}`, { headers: INBOX })).status()).toBe(200);
  }
  expect((await (await request.get("/inbox")).json()).looks.some((look) => look.id === id)).toBe(false);
  expect(problems).toEqual([]);
});

test("the coat built from uploaded photos walks the runway", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Peony", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Peony Coat" })).toBeVisible();
  await stage(page, "advance", 2);
  await stage(page, "advance", 2);
  for (let i = 0; i < 4; i += 1) await page.getByRole("button", { name: "Turn right" }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 15_000 }).toBeCloseTo(0.5, 2);
  await page.getByRole("radio", { name: "Editorial", exact: true }).click();
  await expect.poll(async () => (await stage(page, "advance", 0.5), (await stage(page, "info")).pose), { timeout: 15_000 }).toBe("edit");
  expect(await missingAfter(page, 1)).toEqual([]);
  expect(problems).toEqual([]);
});

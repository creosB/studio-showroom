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
  await stage(page, "advance", 2);
  await page.getByRole("radio", { name: "Bolt", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bolt Jacket" })).toBeVisible();
  await stage(page, "advance", 1.2);
  await stage(page, "advance", 2);
  await page.getByRole("radio", { name: "Off", exact: true }).click();
  await stage(page, "advance", 0.6);
  await stage(page, "advance", 2);
  await page.getByRole("radio", { name: "Trench", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Harbour Trench" })).toBeVisible();
  await stage(page, "advance", 3);
  await page.getByRole("radio", { name: "Tomato", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Tomato", exact: true })).toBeChecked();
  expect(await missingAfter(page, 2)).toEqual([]);
  expect(problems).toEqual([]);
});

test("runway turns by eighths and faces front again for a part change", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("button", { name: "Turn right" }).click();
  await page.getByRole("button", { name: "Turn right" }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 10_000 }).toBeCloseTo(0.25, 2);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 10_000 }).toBeCloseTo(0, 2);
  expect(problems).toEqual([]);
});

test("runway stacks two options on one look", async ({ page }) => {
  const problems = watch(page);
  await openRunway(page);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await stage(page, "advance", 0.6);
  await page.getByRole("radio", { name: "Off", exact: true }).click();
  await stage(page, "advance", 0.6);
  await expect(page.getByRole("radio", { name: "Cropped", exact: true })).toBeChecked();
  await expect(page.getByRole("radio", { name: "Off", exact: true })).toBeChecked();
  await stage(page, "advance", 2);
  await page.getByRole("button", { name: "Turn right" }).click();
  await expect.poll(() => yawAfter(page, 0.5), { timeout: 10_000 }).toBeCloseTo(0.125, 2);
  expect(await missingAfter(page, 1)).toEqual([]);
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

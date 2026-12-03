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

test("runway switches looks, options, and dye without errors", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "Runway", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Eyelet Suit" })).toBeVisible();
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await page.getByRole("radio", { name: "Bolt", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Bolt Jacket" })).toBeVisible();
  await page.getByRole("radio", { name: "Off", exact: true }).click();
  await page.getByRole("radio", { name: "Trench", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Harbour Trench" })).toBeVisible();
  await page.getByRole("radio", { name: "Tomato", exact: true }).click();
  await expect(page.getByRole("radio", { name: "Tomato", exact: true })).toBeChecked();
  expect(problems).toEqual([]);
});

const yaw = (page) => page.evaluate(() => document.querySelector("canvas").stage.info().yaw);

test("runway turns by eighths and faces front again for a part change", async ({ page }) => {
  const problems = watch(page);
  await page.goto("/");
  await page.getByRole("radio", { name: "Runway", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Eyelet Suit" })).toBeVisible();
  await expect.poll(() => yaw(page), { timeout: 20_000 }).toBeCloseTo(0, 2);
  await page.getByRole("button", { name: "Turn right" }).click();
  await page.getByRole("button", { name: "Turn right" }).click();
  await expect.poll(() => yaw(page), { timeout: 10_000 }).toBeCloseTo(0.25, 2);
  await page.getByRole("radio", { name: "Cropped", exact: true }).click();
  await expect.poll(() => yaw(page), { timeout: 10_000 }).toBeCloseTo(0, 2);
  expect(problems).toEqual([]);
});
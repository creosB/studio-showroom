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

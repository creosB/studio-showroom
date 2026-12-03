import { defineConfig, devices } from "@playwright/test";

const port = Number(process.env.PORT || 4173);
const url = `http://localhost:${port}`;

export default defineConfig({
  testDir: "tests",
  timeout: 60_000,
  use: { baseURL: url },
  webServer: {
    command: `npm run build && npm run preview -- --port ${port} --strictPort`,
    url,
    reuseExistingServer: true,
    timeout: 180_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});
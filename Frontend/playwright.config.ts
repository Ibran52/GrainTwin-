import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  reporter: "list",
  timeout: 45_000,
  use: {
    baseURL: process.env.GRAINTWIN_E2E_BASE_URL || "http://127.0.0.1:5173",
    trace: "retain-on-failure",
  },
});

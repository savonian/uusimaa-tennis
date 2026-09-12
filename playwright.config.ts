import { defineConfig } from "@playwright/test";
const baseURL = process.env.BASE_URL || "http://127.0.0.1:3100";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  use: { baseURL, locale: "fi-FI", timezoneId: "Europe/Helsinki", screenshot: "only-on-failure", trace: "retain-on-failure" },
  projects: [{ name: "mobile", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }, { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } }],
  webServer: process.env.BASE_URL ? undefined : { command: "npm run start -- --hostname 127.0.0.1 --port 3100", url: baseURL, reuseExistingServer: false, timeout: 60000 },
});

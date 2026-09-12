import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  use: { baseURL: "http://localhost:3000", locale: "fi-FI", timezoneId: "Europe/Helsinki", screenshot: "only-on-failure", trace: "retain-on-failure" },
  projects: [{ name: "mobile", use: { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } }, { name: "desktop", use: { viewport: { width: 1440, height: 1000 } } }],
  webServer: { command: "npm run dev", url: "http://localhost:3000", reuseExistingServer: !process.env.CI, timeout: 60000 },
});

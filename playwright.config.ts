import { defineConfig, devices } from "@playwright/test";

const desktop = { width: 1440, height: 900 };

// The smoke test runs against the Docker container: `docker compose up --build -d` first.
// Point it elsewhere with PLAYWRIGHT_BASE_URL (for example a `next dev` server).
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  retries: 0,
  // A test.only left in would skip every other test and still pass.
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000",
    trace: "retain-on-failure",
  },
  // Every test runs once at 390 px. Tag a test `@layout` if what it checks depends on the width,
  // so it also runs at the other sizes. Accessibility scans (`@a11y`) also run at 1440 px.
  // Tag a test `@browsers` if it depends on something each browser does itself, such as saving,
  // dialogs, focus or fonts, so it also runs in the other browsers. Phones skip `@keyboard` tests.
  projects: [
    // Mobile first: 390 px is the design width (design.md §4).
    { name: "mobile-390", use: { viewport: { width: 390, height: 844 } } },
    { name: "tablet-768", grep: /@layout/, use: { viewport: { width: 768, height: 1024 } } },
    { name: "desktop-1024", grep: /@layout/, use: { viewport: { width: 1024, height: 900 } } },
    { name: "desktop-1440", grep: /@layout|@a11y/, use: { viewport: desktop } },
    // Installed browsers, not Playwright's Chromium (docs/SRS.md NFR-COMP-01).
    { name: "chrome", grep: /@browsers/, use: { channel: "chrome", viewport: desktop } },
    { name: "edge", grep: /@browsers/, use: { channel: "msedge", viewport: desktop } },
    { name: "firefox", grep: /@browsers/, use: { browserName: "firefox", viewport: desktop } },
    // Emulated phones: screen size, touch and user agent on Chromium and WebKit, not real devices.
    { name: "android", grep: /@browsers/, grepInvert: /@keyboard/, use: { ...devices["Pixel 10"] } },
    { name: "iphone", grep: /@browsers/, grepInvert: /@keyboard/, use: { ...devices["iPhone 17e"] } },
  ],
});

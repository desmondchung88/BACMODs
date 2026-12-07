import { defineConfig } from "@playwright/test";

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
  projects: [
    // Mobile first: 390 px is the design width (design.md §4).
    { name: "mobile-390", use: { viewport: { width: 390, height: 844 } } },
    { name: "tablet-768", grep: /@layout/, use: { viewport: { width: 768, height: 1024 } } },
    { name: "desktop-1024", grep: /@layout/, use: { viewport: { width: 1024, height: 900 } } },
    { name: "desktop-1440", grep: /@layout|@a11y/, use: { viewport: { width: 1440, height: 900 } } },
  ],
});

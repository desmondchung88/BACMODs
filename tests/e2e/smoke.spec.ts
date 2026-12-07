import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";

// The main flow walks the S1 shell at 390, 768, 1024 and 1440 px: sign-in preview → sample setup → modules → timetable → export.
// Mock data only. Run against the Docker container: `docker compose up --build -d`.
test("the container was built from the checked-out commit", async ({ page }) => {
  test.skip(process.env.PLAYWRIGHT_EXPECT_BUILD === undefined, "Set PLAYWRIGHT_EXPECT_BUILD for Docker acceptance");
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  await page.goto("/");
  await expect(page.locator('meta[name="bacmods-git-commit"]')).toHaveAttribute("content", commit);
});

test("setup → modules → timetable → export", { tag: "@layout" }, async ({ page }) => {
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  // Sign-in preview and sample setup
  await page.goto("/");
  await page.getByRole("link", { name: "Open sample planner" }).click();
  await expect(page.getByRole("heading", { name: "Plan your BAC timetable" })).toBeVisible();
  await expect(page.getByText(
    "Unofficial planning tool. Check the registration system before you register. Sample data · version mock-1",
    { exact: true },
  )).toBeVisible();
  await page.getByRole("button", { name: "Start planning" }).click();

  // Modules
  await expect(page).toHaveURL(/\/modules$/);
  await expect(page.getByRole("heading", { name: "Modules", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Modules" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("No optional modules in Y1T2.")).toBeVisible();

  // Tabs: in the Header row on desktop, a second row below it otherwise.
  const headerTabs = page.locator("header").getByRole("link", { name: "Modules" });
  if (desktop) await expect(headerTabs).toBeVisible();
  else await expect(headerTabs).toBeHidden();

  // Pick a different lab section for INF1107
  await page.getByRole("button", { name: /Laboratory · pick one/ }).click();
  // The radio is visually hidden; a student taps its label.
  await page.locator("label", { hasText: "P2" }).click();
  await expect(page.getByRole("radio", { name: /P2/ })).toBeChecked();

  if (desktop) {
    // Two columns: the live week preview sits to the right of the cards and shows the pick.
    const preview = page.getByRole("complementary", { name: "Week preview" });
    await expect(preview.getByRole("img", { name: /INF1107 LAB P2/ })).toBeVisible();
    const card = await page.getByRole("region", { name: "INF1107" }).boundingBox();
    const aside = await preview.boundingBox();
    expect(aside!.x).toBeGreaterThan(card!.x + card!.width);
  } else {
    await expect(page.getByRole("complementary", { name: "Week preview", includeHidden: true })).toHaveCount(0);
  }

  // Add a module that clashes with INF1107's lecture
  await page.getByRole("button", { name: "Add BAC4000A" }).click();
  await expect(page.getByRole("button", { name: "Remove BAC4000A" })).toBeVisible();

  // Timetable: clash status, week view, week switching
  await page.getByRole("link", { name: "Timetable" }).click();
  await expect(page).toHaveURL(/\/timetable$/);
  await expect(page.getByRole("status").filter({ hasText: /Clash: 1 overlap/ })).toBeVisible();
  // Week is the default view on desktop.
  if (desktop) await expect(page.getByRole("group", { name: "Week timetable" })).toBeVisible();
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await expect(page.getByRole("group", { name: "Week timetable" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()?.width);
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByText("Week 2")).toBeVisible();

  // Export: section list reflects the picks, share sheet opens and closes
  await page.getByRole("link", { name: "Export" }).click();
  await expect(page).toHaveURL(/\/export$/);
  // Previous routes stay mounted but hidden (Activity), so query by role to see only the visible page.
  await expect(page.getByRole("listitem").filter({ hasText: "INF1107" }).getByText("LAB P2")).toBeVisible();
  await page.getByRole("button", { name: /^Share code/ }).click();
  const sheet = page.getByRole("dialog", { name: "Share your plan" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText("BACMODS-7KQ2X")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
});

test("an unknown share code shows the error state", async ({ page }) => {
  await page.goto("/setup");
  await page.getByRole("textbox", { name: "Share code" }).fill("BACMODS-ZZZZZ");
  await page.getByRole("button", { name: "Load plan" }).click();
  await expect(page.getByText("That code doesn't match a saved plan. Check it and try again.")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Share code" })).toHaveAttribute("aria-invalid", "true");
});

test("a known share code loads that plan", async ({ page }) => {
  await page.goto("/setup");
  await page.getByRole("textbox", { name: "Share code" }).fill("bacmods-7kq2x");
  await page.getByRole("button", { name: "Load plan" }).click();
  await expect(page).toHaveURL(/\/modules$/);
  // The shared plan includes INF2006 as an added module.
  await expect(page.getByRole("button", { name: "Remove INF2006" })).toBeVisible();
});

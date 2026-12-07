import { expect, test } from "@playwright/test";

test.use({ javaScriptEnabled: false });

test("account inputs and actions are unavailable before authentication is connected", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("status")).toHaveText("Account access is coming soon.");
  await expect(page.getByLabel("SIT email")).toBeDisabled();
  await expect(page.getByLabel("Password")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeDisabled();
  await expect(page.locator("form")).toHaveCount(0);

  await page.getByRole("link", { name: "Register" }).press("Enter");
  await expect(page).toHaveURL("/register");
  await expect(page.getByLabel("SIT email")).toHaveAccessibleDescription("Use an @sit.singaporetech.edu.sg email address.");
  await expect(page.getByLabel("SIT email")).toBeDisabled();
  await expect(page.getByLabel("Password")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Create account" })).toBeDisabled();
  await expect(page.locator("form")).toHaveCount(0);

  await page.getByRole("link", { name: "Sign in" }).press("Enter");
  await expect(page).toHaveURL("/");
  await page.getByRole("link", { name: "Open sample planner" }).press("Enter");
  await expect(page).toHaveURL("/setup");
  await expect(page.getByRole("heading", { name: "Plan your BAC timetable" })).toBeVisible();
});

test("email verification describes the Outlook code and stays unavailable", async ({ page }) => {
  await page.goto("/verify-email");
  await expect(page.getByRole("heading", { name: "Verify your email" })).toBeVisible();
  await expect(page.getByText("After registering, enter the six-digit code from your SIT Outlook inbox.")).toBeVisible();
  await expect(page.getByLabel("Verification code")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Verify email" })).toBeDisabled();
  await expect(page.locator("form")).toHaveCount(0);
  await page.getByRole("link", { name: "Back to registration" }).press("Enter");
  await expect(page).toHaveURL("/register");
});

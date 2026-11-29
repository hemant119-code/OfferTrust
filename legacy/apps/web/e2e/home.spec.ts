import { expect, test } from "@playwright/test";

test("homepage loads and shows its main heading", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Is this job offer real?" })).toBeVisible();
});

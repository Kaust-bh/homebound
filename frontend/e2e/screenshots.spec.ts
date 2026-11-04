import { test } from "@playwright/test";
import { mkdirSync } from "fs";
import { join } from "path";

const ARTIFACT_DIR = "/Users/kaustubhsingh/.gemini/antigravity/brain/0b531db3-2b9a-4a31-8376-1d2661e4228b";
const SCREENSHOTS_DIR = join(ARTIFACT_DIR, "screenshots");
mkdirSync(SCREENSHOTS_DIR, { recursive: true });

test("capture light and dark mode UI screenshots for Homebound V2", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 960 });

  // 1. Landing Page - Light Mode
  await page.goto("/", { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "01_home_light.png"), fullPage: false });

  // 2. Landing Page - Dark Mode
  const darkToggleBtn = page.getByRole("button", { name: "Dark mode" });
  await darkToggleBtn.click();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "02_home_dark.png"), fullPage: false });

  // Switch back to light mode for timetable upload flow
  const lightToggleBtn = page.getByRole("button", { name: "Light mode" });
  await lightToggleBtn.click();
  await page.waitForTimeout(200);

  // 3. Timetable Upload & Multi-pass verification
  const csvContent = `Subject,Code,Day,Start,End,Type,Room,Batch
Data Structures & Algorithms,CS2101,Monday,09:00,10:00,lecture,AB5 204,Section H
Operating Systems,CS2102,Tuesday,10:00,11:00,lecture,AB5 204,Section H
Computer Networks Lab,CS2103,Wednesday,14:00,17:00,practical,Lab 3,H1
Microprocessors Lab,CS2104,Wednesday,14:00,17:00,practical,Lab 4,H2
Database Systems,CS2105,Thursday,11:00,12:00,lecture,AB5 204,Section H
Software Engineering,CS2106,Friday,09:00,10:00,lecture,AB5 204,Section H
`;

  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "mit_manipal_cse_timetable.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csvContent),
  });

  await page.waitForSelector("#step-review-heading");
  await page.waitForTimeout(400);

  // Scroll to timetable preview
  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);

  // 3. Timetable Preview in Light Mode
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "03_timetable_preview_light.png") });

  // 4. Timetable Preview in Dark Mode
  await page.getByRole("button", { name: "Dark mode" }).click();
  await page.waitForTimeout(300);
  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "04_timetable_preview_dark.png") });

  // Select Practical Subgroup H2
  const h2Btn = page.getByRole("button", { name: "Subgroup H2" });
  if (await h2Btn.isVisible()) {
    await h2Btn.click();
    await page.waitForTimeout(300);
  }

  // Confirm Timetable
  await page.getByRole("button", { name: /Confirm timetable/i }).click();
  await page.waitForSelector("#step-pref-heading");
  await page.waitForTimeout(300);

  // Find Best Dates (Optimize)
  await page.getByRole("button", { name: /Find my best dates/i }).click();
  await page.waitForSelector("#results-heading", { timeout: 15000 });
  await page.waitForTimeout(400);

  // Scroll to results
  await page.locator("#results-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);

  // 5. Results in Dark Mode
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "05_results_dark.png") });

  // 6. Results in Light Mode
  await page.getByRole("button", { name: "Light mode" }).click();
  await page.waitForTimeout(300);
  await page.locator("#results-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "06_results_light.png") });
});

import { test } from "@playwright/test";
import { mkdirSync } from "fs";
import { join } from "path";

const ARTIFACT_DIR = "/Users/kaustubhsingh/.gemini/antigravity/brain/0b531db3-2b9a-4a31-8376-1d2661e4228b";
const SCREENSHOTS_DIR = join(ARTIFACT_DIR, "screenshots");
mkdirSync(SCREENSHOTS_DIR, { recursive: true });

test("capture V2.1 high-resolution screenshots in Light and Dark modes", async ({ page }) => {
  // Set high-res desktop viewport
  await page.setViewportSize({ width: 1440, height: 1000 });

  // Helper for setting light/dark mode
  const setMode = async (mode: "light" | "dark") => {
    const btn = page.getByRole("button", { name: mode === "dark" ? "Dark mode" : "Light mode" });
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(200);
    }
  };

  // -------------------------------------------------------------
  // 1. LOGIN PAGE (Light & Dark)
  // -------------------------------------------------------------
  await page.goto("/login", { waitUntil: "networkidle" });
  await setMode("light");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "01_login_light.png") });

  await setMode("dark");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "01_login_dark.png") });

  // -------------------------------------------------------------
  // 2. SIGNUP PAGE (Light & Dark)
  // -------------------------------------------------------------
  await page.goto("/register", { waitUntil: "networkidle" });
  await setMode("dark");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "02_register_dark.png") });

  await setMode("light");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "02_register_light.png") });

  // -------------------------------------------------------------
  // 3. UPLOAD PAGE WITH AI CONVERSION EXPANDED (Light & Dark)
  // -------------------------------------------------------------
  await page.goto("/", { waitUntil: "networkidle" });
  await setMode("light");
  await page.waitForTimeout(300);

  // Scroll to AI helper and expand prompt
  const viewPromptBtn = page.getByRole("button", { name: /view prompt/i });
  await viewPromptBtn.scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  if (await viewPromptBtn.isVisible()) {
    await viewPromptBtn.click();
    await page.waitForTimeout(300);
  }
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "03_upload_ai_expanded_light.png") });

  await setMode("dark");
  await page.waitForTimeout(300);
  await page.locator("#ai-helper-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "03_upload_ai_expanded_dark.png") });

  // -------------------------------------------------------------
  // 4. TIMETABLE PREVIEW WITH LAB BATCH SELECTION (Light & Dark)
  // -------------------------------------------------------------
  await page.goto("/", { waitUntil: "networkidle" });
  await setMode("light");

  const csvContent = `Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Data Structures & Algorithms,CS2101,Monday,09:00,10:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Operating Systems,CS2102,Tuesday,10:00,11:00,lecture,AB5 204,Prof. Sharma,Section H,both,Section H
Computer Networks Lab,CS2103,Wednesday,14:00,17:00,practical,Lab 3,Dr. Rao,Section H,1,H1
Microprocessors Lab,CS2104,Wednesday,14:00,17:00,practical,Lab 4,Prof. Sharma,Section H,2,H2
Database Systems,CS2105,Thursday,11:00,12:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Software Engineering,CS2106,Friday,09:00,10:00,lecture,AB5 204,Prof. Sharma,Section H,both,Section H
`;

  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "mit_manipal_cse_timetable.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csvContent),
  });

  await page.waitForSelector("#step-review-heading");
  await page.waitForTimeout(400);

  // Select Batch 2
  const batch2Btn = page.getByRole("button", { name: "Batch 2", exact: true });
  if (await batch2Btn.isVisible()) {
    await batch2Btn.click();
    await page.waitForTimeout(300);
  }

  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "04_timetable_preview_light.png") });

  await setMode("dark");
  await page.waitForTimeout(300);
  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "04_timetable_preview_dark.png") });

  // -------------------------------------------------------------
  // 5. OPTIMIZER RESULTS PAGE (Light & Dark)
  // -------------------------------------------------------------
  // Confirm Timetable
  await page.getByRole("button", { name: /Confirm timetable/i }).click();
  await page.waitForSelector("#step-pref-heading");
  await page.waitForTimeout(300);

  // Find Best Dates (Optimize)
  await page.getByRole("button", { name: /Find my best dates/i }).click();
  await page.waitForSelector("#results-heading", { timeout: 20000 });
  await page.waitForTimeout(500);

  await page.locator("#results-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "05_results_dark.png") });

  await setMode("light");
  await page.waitForTimeout(300);
  await page.locator("#results-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "05_results_light.png") });

  // -------------------------------------------------------------
  // 6. MOBILE VIEWPORT (Light & Dark)
  // -------------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 }); // iPhone 14 / standard modern mobile
  await page.goto("/", { waitUntil: "networkidle" });
  await setMode("light");
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "06_mobile_light.png") });

  await setMode("dark");
  await page.waitForTimeout(400);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "06_mobile_dark.png") });
});

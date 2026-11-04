import { expect, test } from "@playwright/test";
import { mkdirSync } from "fs";
import { join } from "path";

const ARTIFACT_DIR = "/Users/kaustubhsingh/.gemini/antigravity/brain/0b531db3-2b9a-4a31-8376-1d2661e4228b";
const SCREENSHOTS_DIR = join(ARTIFACT_DIR, "screenshots");
mkdirSync(SCREENSHOTS_DIR, { recursive: true });

test("capture V2.2 high-resolution screenshots for review and audit", async ({ page }) => {
  // Set high-res desktop viewport
  await page.setViewportSize({ width: 1440, height: 1050 });

  const setMode = async (mode: "light" | "dark") => {
    const btn = page.getByRole("button", { name: mode === "dark" ? "Dark mode" : "Light mode" });
    if (await btn.isVisible()) {
      await btn.click();
      await page.waitForTimeout(200);
    }
  };

  const sampleCsv = `Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Data Structures & Algorithms,CS2101,Monday,09:00,10:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Operating Systems,CS2102,Tuesday,10:00,11:00,lecture,AB5 204,Prof. Sharma,Section H,both,Section H
Computer Networks Lab,CS2103,Wednesday,14:00,17:00,practical,Lab 3,Dr. Rao,Section H,1,H1
Microprocessors Lab,CS2104,Wednesday,14:00,17:00,practical,Lab 4,Prof. Sharma,Section H,2,H2
Compiler Design,CS2105,Thursday,11:00,12:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Embedded Systems Practical,CS2106,Friday,14:00,17:00,practical,Lab 2,Dr. K,Section H,unknown,
Discrete Mathematics,MA2101,Saturday,09:00,10:00,tutorial,AB5 301,Prof. Joshi,Section H,both,Section H
`;

  // -------------------------------------------------------------
  // 1. UPLOAD PAGE IN LIGHT & DARK MODES WITH OPTIONAL BATCH SELECTOR
  // -------------------------------------------------------------
  await page.goto("/", { waitUntil: "networkidle" });
  await setMode("light");
  await page.locator("#step-upload-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "01_upload_light.png") });

  await setMode("dark");
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "01_upload_dark.png") });

  // -------------------------------------------------------------
  // 2. OPTIONAL LAB BATCH SELECTION CLOSE-UP
  // -------------------------------------------------------------
  await setMode("light");
  const batch1Btn = page.getByRole("button", { name: "Batch 1" }).first();
  await batch1Btn.click();
  await page.waitForTimeout(200);
  await page.locator('div[aria-label="Pre-upload lab batch selection"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "02_optional_batch_selection.png") });

  // -------------------------------------------------------------
  // 3. WEEKLY TIMETABLE REVIEW IN LIGHT & DARK MODES
  // -------------------------------------------------------------
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "mit_manipal_semester_timetable.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(sampleCsv),
  });

  await page.waitForSelector("#step-review-heading");
  await page.waitForTimeout(400);

  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "03_weekly_timetable_review_light.png") });

  await setMode("dark");
  await page.waitForTimeout(300);
  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "03_weekly_timetable_review_dark.png") });

  // -------------------------------------------------------------
  // 4. SESSION EDITOR MODAL
  // -------------------------------------------------------------
  await setMode("light");
  await page.waitForTimeout(200);
  // Click class block in grid
  const dsBlock = page.getByText("Data Structures & Algorithms").first();
  await dsBlock.scrollIntoViewIfNeeded();
  await dsBlock.click();
  await expect(page.getByRole("heading", { name: "Edit Class Session" })).toBeVisible();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "04_session_editor_modal.png") });

  // Close modal
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.waitForTimeout(200);

  // -------------------------------------------------------------
  // 5. EXTRACTION WARNING SUMMARY
  // -------------------------------------------------------------
  // Expand extraction warnings details
  const viewClassesBtn = page.getByRole("button", { name: /view classes/i }).first();
  if (await viewClassesBtn.isVisible()) {
    await viewClassesBtn.click();
    await page.waitForTimeout(200);
  }
  const warningsBanner = page.locator('div[aria-label="Extraction warnings summary"]');
  if (await warningsBanner.isVisible()) {
    await warningsBanner.scrollIntoViewIfNeeded();
    await page.waitForTimeout(200);
    await page.screenshot({ path: join(SCREENSHOTS_DIR, "05_extraction_warning_summary.png") });
  }

  // -------------------------------------------------------------
  // 6. SUCCESSFUL CONFIRMATION STATE (Preferences Step)
  // -------------------------------------------------------------
  // Click Confirm Timetable
  const confirmBtn = page.getByRole("button", { name: /Confirm timetable/i });
  await confirmBtn.scrollIntoViewIfNeeded();
  await confirmBtn.click();
  await page.waitForSelector("#step-pref-heading");
  await page.waitForTimeout(400);

  await page.locator("#step-pref-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "06_successful_confirmation.png") });

  // -------------------------------------------------------------
  // 7. PLANNING & RESULTS AFTER CONFIRMATION
  // -------------------------------------------------------------
  const findDatesBtn = page.getByRole("button", { name: /Find my best dates/i });
  await findDatesBtn.scrollIntoViewIfNeeded();
  await findDatesBtn.click();
  await page.waitForSelector("#results-heading", { timeout: 20000 });
  await page.waitForTimeout(400);

  await page.locator("#results-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "07_planning_page.png") });

  // -------------------------------------------------------------
  // 8. MOBILE UPLOAD WORKFLOW
  // -------------------------------------------------------------
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/", { waitUntil: "networkidle" });
  await setMode("light");
  await page.locator("#step-upload-heading").scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "08_mobile_upload.png") });

  // -------------------------------------------------------------
  // 9. MOBILE TIMETABLE REVIEW WORKFLOW
  // -------------------------------------------------------------
  const mobileFileInput = page.locator('input[type="file"]');
  await mobileFileInput.setInputFiles({
    name: "mit_mobile_timetable.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(sampleCsv),
  });
  await page.waitForSelector("#step-review-heading");
  await page.waitForTimeout(300);
  await page.locator("#step-review-heading").scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(SCREENSHOTS_DIR, "09_mobile_timetable_review.png") });
});

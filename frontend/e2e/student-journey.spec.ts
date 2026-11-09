import { expect, test, type APIResponse, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const enabled = Boolean(process.env.PLAYWRIGHT_TEST_EMAIL && process.env.PLAYWRIGHT_TEST_PASSWORD && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const testAccount = process.env.PLAYWRIGHT_TEST_EMAIL ?? "student@example.test";
const password = process.env.PLAYWRIGHT_TEST_PASSWORD ?? "not-a-real-password";

type InspectedResponse = {
  response?: APIResponse;
  status: number;
  url: string;
  contentType: string;
  bodyText: string;
  body: unknown;
  error?: string;
};

async function inspectJsonResponse(route: Route, expectedStatus: number): Promise<InspectedResponse> {
  const response = await route.fetch();
  const status = response.status();
  const url = response.url();
  const contentType = response.headers()["content-type"] ?? "(missing)";
  const bodyText = await response.text();
  const preview = bodyText.replace(/\s+/g, " ").slice(0, 240) || "(empty)";
  const diagnostic = `Unexpected API response: status=${status}, url=${url}, content-type=${contentType}, body preview=${JSON.stringify(preview)}`;

  if (status !== expectedStatus) {
    return { response, status, url, contentType, bodyText, body: undefined, error: diagnostic };
  }
  if (!contentType.toLowerCase().includes("application/json")) {
    return { response, status, url, contentType, bodyText, body: undefined, error: diagnostic };
  }
  try {
    return { response, status, url, contentType, bodyText, body: JSON.parse(bodyText) as unknown, error: undefined };
  } catch (cause) {
    return { response, status, url, contentType, bodyText, body: undefined, error: `${diagnostic}; JSON parse error=${cause instanceof Error ? cause.message : String(cause)}` };
  }
}

test("student registers, verifies synthetic data, plans, saves and revisits history", async ({ page }) => {
  test.skip(!enabled, "Configure a dedicated Supabase test project, unconfirmed-signup test tenant, and PLAYWRIGHT_TEST_EMAIL/PASSWORD.");
  const [local, domain] = testAccount.split("@");
  const uniqueEmail = `${local}+homebound-${Date.now()}@${domain}`;
  await page.goto("/register");
  await page.getByLabel("Email").fill(uniqueEmail);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(page.getByText("No semesters yet")).toBeVisible();
  const dashboardA11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(dashboardA11y.violations).toEqual([]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
  const loginForm = page.locator('form[data-hydrated="true"]');
  await expect(loginForm).toBeVisible();
  await loginForm.getByLabel("Email").fill(uniqueEmail);
  await loginForm.getByLabel("Password").fill(password);
  await loginForm.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.getByRole("link", { name: "Create your first semester" }).click();
  await page.getByLabel("Semester name").fill("Synthetic beta term");
  await page.getByLabel("Starts").fill("2027-01-01");
  await page.getByLabel("Ends").fill("2027-05-31");
  await page.getByRole("button", { name: "Create semester" }).click();
  await expect(page.getByRole("heading", { name: "Synthetic beta term" })).toBeVisible();
  const semesterId = new URL(page.url()).pathname.split("/").pop()!;

  await page.getByRole("link", { name: "Upload timetable" }).click();
  await expect(page.getByRole("heading", { name: "Already have your timetable? Let AI format it." })).toBeVisible();
  await expect(page.getByText("Don't have a CSV? Use AI to convert your timetable.")).toBeVisible();
  await expect(page.getByRole("link", { name: "ChatGPT" })).toHaveAttribute("href", "https://chatgpt.com/");
  await expect(page.getByRole("link", { name: "Gemini" })).toHaveAttribute("href", "https://gemini.google.com/");
  await expect(page.getByRole("link", { name: "Claude" })).toHaveAttribute("href", "https://claude.ai/");
  await expect(page.getByText("Reminder: Remember to attach your timetable")).toBeVisible();
  await expect(page.getByText("Reminder: Download the generated CSV and upload it back to Homebound.")).toBeVisible();
  await page.getByRole("button", { name: "View prompt" }).click();
  await expect(page.getByText("Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup").first()).toBeVisible();
  await page.getByRole("button", { name: "Copy prompt" }).first().click();
  await expect(page.getByText("Copied prompt!")).toBeVisible();
  const uploadA11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(uploadA11y.violations).toEqual([]);

  const upload = page.locator('input[type="file"]');
  await upload.setInputFiles({ name: "bad.txt", mimeType: "text/plain", buffer: Buffer.from("synthetic invalid file") });
  await expect(page.getByRole("alert").filter({ hasText: "Choose a PDF, XLSX or CSV file" })).toBeVisible();
  await upload.setInputFiles({ name: "synthetic-timetable.csv", mimeType: "text/csv", buffer: Buffer.from("Subject,Day,Start,End,Type\nSynthetic lecture,Monday,09:00,10:00,Lecture\nSynthetic lab,Wednesday,13:00,15:00,Practical\n") });
  await page.getByRole("button", { name: /Continue to review/ }).click();
  await expect(page.getByRole("heading", { name: /Review your timetable/ })).toBeVisible();
  await page.getByRole("button", { name: "Confirm data" }).click();
  await expect(page.getByText("Verified and ready for planning")).toBeVisible();
  await page.getByRole("link", { name: "My semesters" }).click();
  await page.getByRole("link", { name: /Synthetic beta term/ }).click();

  await page.getByRole("link", { name: "Upload calendar" }).click();
  await page.locator('input[type="file"]').setInputFiles({ name: "synthetic-calendar.csv", mimeType: "text/csv", buffer: Buffer.from("Date,Event,Category\n2027-01-15,Synthetic break,Holiday\n") });
  await page.getByRole("button", { name: /Continue to review/ }).click();
  await expect(page.getByRole("heading", { name: /Review your calendar/ })).toBeVisible();
  await page.getByRole("button", { name: "Confirm data" }).click();
  await expect(page.getByText("Verified and ready for planning")).toBeVisible();
  await page.getByRole("link", { name: "My semesters" }).click();
  await page.getByRole("link", { name: /Synthetic beta term/ }).click();

  await page.getByRole("link", { name: "Plan a trip" }).click();
  await page.getByLabel("Duration").selectOption("2");
  await page.getByLabel("Earliest departure").fill("2027-01-04");
  await page.getByLabel("Latest return").fill("2027-01-09");
  await page.getByRole("button", { name: /Find travel windows/ }).click();
  await expect(page.getByRole("heading", { name: "Best travel windows" })).toBeVisible();
  const plannerA11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(plannerA11y.violations).toEqual([]);

  const optionCards = page.locator("article").filter({ hasText: /Option \d+/ });
  await optionCards.nth(0).getByLabel("Compare").check();
  await optionCards.nth(1).getByLabel("Compare").check();
  await expect(page.getByRole("heading", { name: "Compare selected windows" })).toBeVisible();
  let hasMissedDetail = false;
  for (let index = 0; index < await optionCards.count(); index += 1) {
    await optionCards.nth(index).getByRole("button", { name: "Details" }).click();
    if (await page.getByText("Synthetic lecture", { exact: true }).count()) { hasMissedDetail = true; break; }
  }
  expect(hasMissedDetail).toBeTruthy();
  await page.getByRole("button", { name: "Save" }).first().click();
  await expect(page.getByRole("button", { name: "Saved" }).first()).toBeVisible();
  const runUrl = page.url();
  await page.getByRole("link", { name: "Back to trip planner" }).click();
  await expect(page.getByRole("heading", { name: "Previous planning runs" })).toBeVisible();
  await page.route("**/api/semesters/*/optimize", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ detail: "Synthetic planning service outage" }) }));
  await page.getByRole("button", { name: /Find travel windows/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Synthetic planning service outage" })).toBeVisible();
  await page.unroute("**/api/semesters/*/optimize");
  await page.locator(`a[href="${new URL(runUrl).pathname}"]`).click();
  await expect(page.getByRole("heading", { name: "Best travel windows" })).toBeVisible();

  await page.goto(`/semesters/${semesterId}`);
  await expect(page.getByRole("heading", { name: "One-time changes and extra events" })).toBeVisible();
  const scheduleForm = page.locator("form").first();
  const eventForm = page.locator("form").nth(1);
  await scheduleForm.getByLabel("Change type").selectOption("cancel");
  await scheduleForm.getByLabel("Verified session").selectOption({ label: "Synthetic lecture · lecture · monday" });
  await scheduleForm.getByLabel("Session date").fill("2027-01-04");
  await scheduleForm.getByRole("button", { name: "Save cancellation" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Schedule changes saved" })).toBeVisible();

  await scheduleForm.getByLabel("Change type").selectOption("replace");
  await scheduleForm.getByLabel("Verified session").selectOption({ label: "Synthetic lab · practical · wednesday" });
  await scheduleForm.getByLabel("Session date").fill("2027-01-06");
  await expect(scheduleForm.getByLabel("Subject", { exact: true })).toHaveValue("Synthetic lab");
  await expect(scheduleForm.getByLabel("Session type")).toHaveValue("practical");
  await expect(scheduleForm.getByLabel("Starts")).toHaveValue("13:00");
  await expect(scheduleForm.getByLabel("Ends")).toHaveValue("15:00");
  await scheduleForm.getByLabel("Subject", { exact: true }).fill("Synthetic lab revised");
  await scheduleForm.getByRole("textbox", { name: "Room" }).fill("Synthetic Room B");
  const replacementRequest = page.waitForRequest((request) => request.method() === "PUT" && request.url().includes(`/api/semesters/${semesterId}/schedule-overrides`));
  await scheduleForm.getByRole("button", { name: "Save class change" }).click();
  const replacementPayload = JSON.parse((await replacementRequest).postData() ?? "{}") as { overrides: { action: string; replacement?: { session_type: string; start_time: string; end_time: string; warnings?: string[] } }[] };
  const submittedReplacement = replacementPayload.overrides.find((item) => item.action === "replace")?.replacement;
  expect(submittedReplacement).toMatchObject({ session_type: "practical", start_time: "13:00", end_time: "15:00" });
  expect(submittedReplacement).not.toHaveProperty("warnings");
  await expect(page.getByRole("status").filter({ hasText: "Schedule changes saved" })).toBeVisible();

  await eventForm.getByLabel("Event title").fill("Synthetic extra assessment");
  await eventForm.getByLabel("Category").selectOption("assignment");
  await eventForm.getByLabel("Starts").fill("2027-01-20");
  await eventForm.getByLabel("Ends").fill("2027-01-20");
  await eventForm.getByRole("button", { name: "Add event" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Event added" })).toBeVisible();

  await page.goto(`/semesters/${semesterId}`);
  await page.getByRole("link", { name: "Plan a trip" }).click();
  await expect(page.getByText("Earlier data").first()).toBeVisible();
  const historicalRunId = new URL(runUrl).pathname.split("/").pop();
  expect(historicalRunId).toBeTruthy();
  const historicalRunApiPath = `/api/optimization-runs/${historicalRunId}`;
  const historicalRunMatcher = (url: URL) => url.pathname === historicalRunApiPath;
  let historicalRunCapture: InspectedResponse | undefined;
  let resolveHistoricalRun!: (value: InspectedResponse) => void;
  const historicalRunPromise = new Promise<InspectedResponse>((resolve) => {
    resolveHistoricalRun = resolve;
  });
  let historicalRunResolved = false;
  const resolveHistoricalRunOnce = (value: InspectedResponse) => {
    if (!historicalRunResolved) {
      historicalRunResolved = true;
      resolveHistoricalRun(value);
    }
  };
  let historicalRunHandled = false;
  const historicalRunHandler = async (route: Route) => {
    if (route.request().method() !== "GET" || historicalRunHandled) {
      await route.continue().catch(() => {});
      return;
    }
    historicalRunHandled = true;
    try {
      const inspected = await inspectJsonResponse(route, 200);
      historicalRunCapture = inspected;
      if (inspected.response) {
        try {
          await route.fulfill({ response: inspected.response });
        } catch (cause) {
          await route.continue().catch(() => {});
          const fulfillError = `route.fulfill() failed: ${cause instanceof Error ? cause.message : String(cause)}`;
          inspected.error = inspected.error ? `${inspected.error}; ${fulfillError}` : fulfillError;
        }
      } else {
        await route.continue().catch(() => {});
      }
      resolveHistoricalRunOnce(inspected);
    } catch (cause) {
      await route.continue().catch(() => {});
      const failure: InspectedResponse = {
        response: undefined,
        status: 0,
        url: route.request().url(),
        contentType: "",
        bodyText: "",
        body: undefined,
        error: `route.fetch() failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      };
      historicalRunCapture = failure;
      resolveHistoricalRunOnce(failure);
    }
  };
  await page.route(historicalRunMatcher, historicalRunHandler);
  try {
    await page.locator(`a[href="${new URL(runUrl).pathname}"]`).click();
    await historicalRunPromise;
    expect(historicalRunCapture?.error, historicalRunCapture?.error).toBeUndefined();
    expect(historicalRunCapture?.url).toContain(historicalRunApiPath);
    expect(historicalRunCapture?.contentType.toLowerCase()).toContain("application/json");
    const historicalRun = historicalRunCapture?.body as { input_snapshot: { overrides: { action: string }[]; semester: { sessions: { subject: string }[]; events: { title: string }[] } } } | undefined;
    expect(historicalRun).toBeDefined();
    await expect(page.getByText("This run uses an earlier academic data revision.")).toBeVisible();
    expect(historicalRun!.input_snapshot.overrides).toEqual([]);
    expect(historicalRun!.input_snapshot.semester.sessions.some((session) => session.subject === "Synthetic lab revised")).toBeFalsy();
    expect(historicalRun!.input_snapshot.semester.events.some((event) => event.title === "Synthetic extra assessment")).toBeFalsy();
  } finally {
    try {
      if (!page.isClosed()) await page.unroute(historicalRunMatcher, historicalRunHandler);
    } catch {
      // A closed browser context must not replace the original assertion failure.
    }
  }

  await page.getByRole("link", { name: "Back to trip planner" }).click();
  const optimizePath = `/api/semesters/${semesterId}/optimize`;
  const optimizeMatcher = (url: URL) => url.pathname === optimizePath;
  let updatedRunCapture: InspectedResponse | undefined;
  let resolveUpdatedRun!: (value: InspectedResponse) => void;
  const updatedRunPromise = new Promise<InspectedResponse>((resolve) => {
    resolveUpdatedRun = resolve;
  });
  let updatedRunResolved = false;
  const resolveUpdatedRunOnce = (value: InspectedResponse) => {
    if (!updatedRunResolved) {
      updatedRunResolved = true;
      resolveUpdatedRun(value);
    }
  };
  let updatedRunHandled = false;
  const optimizeHandler = async (route: Route) => {
    if (route.request().method() !== "POST" || updatedRunHandled) {
      await route.continue().catch(() => {});
      return;
    }
    updatedRunHandled = true;
    try {
      const inspected = await inspectJsonResponse(route, 201);
      updatedRunCapture = inspected;
      if (inspected.response) {
        try {
          await route.fulfill({ response: inspected.response });
        } catch (cause) {
          await route.continue().catch(() => {});
          const fulfillError = `route.fulfill() failed: ${cause instanceof Error ? cause.message : String(cause)}`;
          inspected.error = inspected.error ? `${inspected.error}; ${fulfillError}` : fulfillError;
        }
      } else {
        await route.continue().catch(() => {});
      }
      resolveUpdatedRunOnce(inspected);
    } catch (cause) {
      await route.continue().catch(() => {});
      const failure: InspectedResponse = {
        response: undefined,
        status: 0,
        url: route.request().url(),
        contentType: "",
        bodyText: "",
        body: undefined,
        error: `route.fetch() failed: ${cause instanceof Error ? cause.message : String(cause)}`,
      };
      updatedRunCapture = failure;
      resolveUpdatedRunOnce(failure);
    }
  };
  await page.route(optimizeMatcher, optimizeHandler);
  try {
    await page.getByRole("button", { name: /Find travel windows/ }).click();
    await updatedRunPromise;
    expect(updatedRunCapture?.error, updatedRunCapture?.error).toBeUndefined();
    expect(updatedRunCapture?.status).toBe(201);
    expect(updatedRunCapture?.url).toContain(optimizePath);
    expect(updatedRunCapture?.contentType.toLowerCase()).toContain("application/json");
    const updatedRun = updatedRunCapture?.body as { input_snapshot: { overrides: { action: string }[]; semester: { events: { title: string }[] } } } | undefined;
    expect(updatedRun).toBeDefined();
    expect(updatedRun!.input_snapshot.overrides.map((override) => override.action)).toEqual(["cancel", "replace"]);
    expect(updatedRun!.input_snapshot.semester.events.some((event) => event.title === "Synthetic extra assessment")).toBeTruthy();
  } finally {
    try {
      if (!page.isClosed()) await page.unroute(optimizeMatcher, optimizeHandler);
    } catch {
      // A closed browser context must not replace the original assertion failure.
    }
  }

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/login$/);
});

test("obsolete login and registration routes redirect immediately to home", async ({ page }) => {
  await page.goto("/login");
  await expect(page).toHaveURL(/\/$/);

  await page.goto("/register");
  await expect(page).toHaveURL(/\/$/);
});

test("obsolete dashboard redirects to local timetable library", async ({ page }) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/timetable$/);
});

test("timetable upload page displays AI assistant instructions, external links, and copyable prompt", async ({ page }) => {
  await page.goto("/upload");
  await expect(page.getByRole("heading", { name: "Already have your timetable? Let AI format it." })).toBeVisible();
  await expect(page.getByText("Don't have a CSV? Use AI to convert your timetable.")).toBeVisible();

  // Links to external AI assistants
  await expect(page.getByRole("link", { name: "ChatGPT" })).toHaveAttribute("href", "https://chatgpt.com/");
  await expect(page.getByRole("link", { name: "Gemini" })).toHaveAttribute("href", "https://gemini.google.com/");
  await expect(page.getByRole("link", { name: "Claude" })).toHaveAttribute("href", "https://claude.ai/");

  // Reminders
  await expect(page.getByText("Reminder: Remember to attach your timetable")).toBeVisible();
  await expect(page.getByText("Reminder: Download the generated CSV and upload it back to Homebound.")).toBeVisible();

  // View prompt toggle
  await page.getByRole("button", { name: "View prompt" }).click();
  await expect(page.getByText("Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup").first()).toBeVisible();
  await page.getByRole("button", { name: "Hide prompt" }).click();

  // Copy prompt button
  await page.getByRole("button", { name: "Copy prompt" }).first().click();
  await expect(page.getByText("Copied prompt!")).toBeVisible();

  // Accessibility check on upload page with AI helper
  const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(a11y.violations).toEqual([]);

  // Optional lab batch selector is present and functional
  await expect(page.getByRole("heading", { name: "Which lab batch are you in?" })).toBeVisible();
  const b1 = page.getByRole("button", { name: "Batch 1" });
  const b2 = page.getByRole("button", { name: "Batch 2" });
  const bSkip = page.getByRole("button", { name: "Not sure / Skip" });
  await expect(b1).toBeVisible();
  await expect(b2).toBeVisible();
  await expect(bSkip).toBeVisible();

  await b1.click();
  await b2.click();
  await bSkip.click();
});

test("anonymous student lands on page, views MIT Manipal calendar, uploads CSV, and optimizes", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Go home. Miss less." })).toBeVisible();

  // Academic calendar should be loaded and visible
  await expect(page.getByRole("heading", { name: "MIT Manipal Academic Calendar" })).toBeVisible();
  await expect(page.getByText("MIT Manipal Academic Calendar 2026–2027")).toBeVisible();

  // Timetable upload section with AI helper & optional lab batch selection
  await expect(page.getByRole("heading", { name: "Upload your timetable CSV" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Which lab batch are you in?" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Already have your timetable? Let AI format it." })).toBeVisible();

  // Optionally select Batch 1 before upload
  await page.getByRole("button", { name: "Batch 1" }).first().click();

  // Upload timetable CSV
  const csvData = "Subject,Code,Day,Start,End,Type\nAlgorithms,CS2101,Monday,09:00,10:00,lecture\nNetworks Lab,CS2102,Wednesday,14:00,17:00,practical\n";
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "my-mit-timetable.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csvData),
  });

  // Step 2: Review and confirm sessions in weekly grid
  await expect(page.getByRole("heading", { name: /Review & confirm your classes/i })).toBeVisible();
  await expect(page.getByRole("button", { name: "Weekly Grid" })).toBeVisible();

  // Verify class blocks appear in the weekly grid
  await expect(page.getByText("Algorithms").first()).toBeVisible();
  await expect(page.getByText("Networks Lab").first()).toBeVisible();

  // Test interactive session edit via modal
  await page.getByText("Algorithms").first().click();
  await expect(page.getByRole("heading", { name: "Edit Class Session" })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  // Test adding a class session via modal
  await page.getByRole("button", { name: "Add Class" }).click();
  const addModal = page.getByRole("dialog", { name: "Add Class Session" });
  await expect(addModal).toBeVisible();
  await addModal.getByPlaceholder("e.g. Operating Systems Lab").fill("Database Systems");
  await addModal.getByRole("button", { name: "Add Class" }).click();
  await expect(page.getByText("Database Systems").first()).toBeVisible();

  // Test deleting the added session via table or modal
  await page.getByText("Database Systems").first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete Class" }).click();
  await expect(page.getByText("Database Systems")).not.toBeVisible();

  // Confirm timetable and proceed
  await page.getByRole("button", { name: /Confirm timetable/i }).click();

  // Step 3: Set trip preferences
  await expect(page.getByRole("heading", { name: /Set your trip preferences/i })).toBeVisible();
  await page.getByRole("button", { name: /Find my best dates/i }).click();

  // Results should appear
  await expect(page.getByRole("heading", { name: /Top 5 Travel Windows/i })).toBeVisible();
  await expect(page.getByText("Option 1")).toBeVisible();
  await expect(page.getByText("weighted penalty").first()).toBeVisible();

  // Accessibility check on landing page results
  const a11y = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(a11y.violations).toEqual([]);
});

test("Homebound V3.0 Phase 1: local timetable persists across reload, supports backup, and purges cleanly", async ({ page }) => {
  const sampleCsv = `Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Deep Learning,CS3101,Monday,09:00,10:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Computer Networks Lab,CS3103,Wednesday,14:00,17:00,practical,Lab 3,Dr. Rao,Section H,1,H1
`;

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /MIT Manipal Academic Calendar/i })).toBeVisible();

  // Step 1: Upload timetable
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "deep_learning_schedule.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(sampleCsv),
  });

  // Verify it enters Step 2 (Review) and displays save indicator
  await expect(page.getByRole("heading", { name: "Review & confirm your classes" })).toBeVisible();
  await expect(page.getByText("Deep Learning").first()).toBeVisible();
  await expect(page.getByText(/Saved on device/i)).toBeVisible();

  // Reload page to verify IndexedDB persistence
  await page.reload();

  // Verify "Saved Schedule Available" banner is present
  await expect(page.getByText(/Saved Schedule Available/i)).toBeVisible();
  await expect(page.getByText(/2 class sessions saved on this device/i)).toBeVisible();

  // Click resume to verify sessions restored
  await page.getByRole("button", { name: /Open Weekly Grid/i }).click();
  await expect(page.getByRole("heading", { name: "Review & confirm your classes" })).toBeVisible();
  await expect(page.getByText("Deep Learning").first()).toBeVisible();

  // Open Data & Backup Modal
  await page.getByRole("button", { name: /Data & Backup/i }).click();
  await expect(page.getByRole("heading", { name: "My Local Schedule Data" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Download Backup (.json)" })).toBeVisible();

  // Switch to Danger Zone tab and clear all data
  await page.getByRole("button", { name: "Delete Data" }).click();
  await page.getByRole("button", { name: "Clear All Local Data" }).click();
  await page.getByRole("button", { name: "Yes, Delete Everything" }).click();

  await expect(page.getByText(/All local schedules, preferences, and cached data have been deleted/i)).toBeVisible();

  // Close modal
  await page.getByRole("button", { name: "Close dialog" }).click();

  // Verify application reset to clean state without saved schedule banner
  await expect(page.getByText(/Saved Schedule Available/i)).not.toBeVisible();
  await expect(page.getByText("Drop your timetable CSV here")).toBeVisible();
});

test("Homebound V3.0 Phase 2: complete account-free journey across upload, timetable library, planning, settings, and local reset", async ({ page }) => {
  const sampleCsv = `Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Deep Learning,CS3101,Monday,09:00,10:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Computer Networks Lab,CS3103,Wednesday,14:00,17:00,practical,Lab 3,Dr. Rao,Section H,1,H1
`;

  // 1. Open Homebound without authentication
  await page.goto("/");
  await expect(page.getByText(/academic travel planning/i).first()).toBeVisible();

  // 2. Open dedicated upload route
  await page.goto("/upload");
  await expect(page.getByRole("heading", { name: "Upload your weekly timetable." })).toBeVisible();

  // 3. Optional batch selection
  await page.getByRole("button", { name: "Batch 1" }).click();

  // 4. Upload timetable file
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "phase2_schedule.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(sampleCsv),
  });

  // Click continue to review
  await page.getByRole("button", { name: /Continue to review/i }).click();

  // 5. Lands on /timetable review grid
  await expect(page).toHaveURL(/\/timetable$/, { timeout: 10000 });
  await expect(page.getByRole("heading", { name: "Weekly Timetable Review" })).toBeVisible();
  await expect(page.getByText("Saved on device").first()).toBeVisible();
  await expect(page.getByText("Deep Learning").first()).toBeVisible();

  // 6. Confirm and Plan Travel
  await page.getByRole("button", { name: /Confirm & Plan Travel/i }).click();

  // 7. Lands on /planning
  await expect(page).toHaveURL(/\/planning$/, { timeout: 10000 });
  await expect(page.getByRole("heading", { name: "Travel Recommendations" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your Trip Preferences" })).toBeVisible();

  // 8. Generate travel windows
  await page.getByRole("button", { name: /Find Travel Windows/i }).click();
  await expect(page.getByRole("heading", { name: "Top Travel Windows" })).toBeVisible();
  await expect(page.getByText("Option 1", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Weighted Penalty").first()).toBeVisible();

  // 9. Reload browser and verify data persistence in /timetable
  await page.goto("/timetable");
  await expect(page.getByRole("heading", { name: "Weekly Timetable Review" })).toBeVisible();
  await expect(page.getByText("Deep Learning").first()).toBeVisible();

  // 10. Navigate to /settings
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Platform & Data Settings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "MIT Manipal" })).toBeVisible();

  // 11. Create a new semester in Settings
  await page.getByRole("button", { name: /Add Semester/i }).click();
  await page.getByPlaceholder("e.g. Even Semester 2026-27").fill("Even Semester 2026-27");
  await page.getByRole("button", { name: "Save Semester" }).click();
  await expect(page.getByText("Created and switched to semester: \"Even Semester 2026-27\".").first()).toBeVisible();

  // 12. Delete all local data in Danger Zone
  await page.getByRole("button", { name: "Clear All Local Data" }).click();
  await page.getByRole("button", { name: "Yes, Delete Everything" }).click();
  await expect(page.getByText(/All local schedules, history, and settings have been completely cleared/i)).toBeVisible();

  // 13. Verify timetable library is now empty
  await page.goto("/timetable");
  await expect(page.getByRole("heading", { name: "No timetable saved on this device" })).toBeVisible();
});

test("V3.0 Phase 3: Multi-institution switching and calendar verification notices", async ({ page }) => {
  // 1. Start at settings page
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Platform & Data Settings" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "MIT Manipal" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "VIT Vellore" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "VIT Chennai" })).toBeVisible();

  // 2. Switch institution to VIT Vellore
  await page.locator('[data-institution-id="vit_vellore"]').getByRole("button", { name: "Select" }).click();
  await expect(page.getByText(/Active institution switched to VIT Vellore/i)).toBeVisible();

  // 3. Header should reflect VIT Vellore
  await expect(page.locator("header").getByText("VIT Vellore").first()).toBeVisible();

  // 4. Navigate to /planning and verify academic calendar pending notice
  await page.goto("/planning");
  await expect(page.getByRole("heading", { name: "Academic calendar verification pending" })).toBeVisible();
  await expect(page.getByText(/Authoritative calendar dates and exam schedules for Vellore Institute of Technology, Vellore/i).or(page.getByText(/Academic calendar verification pending for Vellore Institute of Technology, Vellore/i))).toBeVisible();

  // 5. Navigate to /upload and verify VIT FFCS messaging
  await page.goto("/upload");
  await expect(page.getByText("Vellore Institute of Technology, Vellore")).toBeVisible();
  await expect(page.getByText(/VTOP course registration/i)).toBeVisible();

  // 6. Switch back to MIT Manipal in Settings
  await page.goto("/settings");
  await page.locator('[data-institution-id="mit_manipal"]').getByRole("button", { name: "Select" }).click();
  await expect(page.getByText(/Active institution switched to MIT Manipal/i)).toBeVisible();
  await expect(page.locator("header").getByText("MIT Manipal").first()).toBeVisible();
});

test("V3.0 Phase 4: Flight discovery prefill, date editing, academic impact recalculation, and Skyscanner URL generation", async ({ page, context }) => {
  const sampleCsv = `Subject,Code,Day,Start,End,Type,Room,Faculty,Section,Lab_Batch,Original_Subgroup
Deep Learning,CS3101,Monday,09:00,10:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
Computer Networks Lab,CS3103,Wednesday,14:00,17:00,practical,Lab 3,Dr. Rao,Section H,1,H1
Compiler Design,CS3105,Friday,10:00,11:00,lecture,AB5 204,Dr. Rao,Section H,both,Section H
`;

  // 1. Ensure MIT Manipal is selected
  await page.goto("/settings");
  const mitBtn = page.locator('[data-institution-id="mit_manipal"]').getByRole("button", { name: "Select" });
  if (await mitBtn.isVisible()) {
    await mitBtn.click();
    await expect(page.getByText(/Active institution switched to MIT Manipal/i)).toBeVisible();
  }

  // 2. Upload timetable to populate local IndexedDB
  await page.goto("/upload");
  await page.getByRole("button", { name: "Batch 1" }).click();
  const fileInput = page.locator('input[type="file"]');
  await fileInput.setInputFiles({
    name: "phase4_schedule.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(sampleCsv),
  });
  await page.getByRole("button", { name: /Continue to review/i }).click();
  await expect(page).toHaveURL(/\/timetable$/, { timeout: 10000 });
  await page.getByRole("button", { name: /Confirm & Plan Travel/i }).click();

  // 3. Lands on /planning
  await expect(page).toHaveURL(/\/planning$/, { timeout: 10000 });

  // 4. Set travel preferences and find windows
  await page.locator('#pref-duration').fill("4");
  await page.getByLabel("Earliest Departure").fill("2026-08-01");
  await page.getByLabel("Latest Return").fill("2026-08-25");
  await page.getByRole("button", { name: /Find Travel Windows/i }).click();

  // 5. Optimization results load
  await expect(page.getByRole("heading", { name: "Top Travel Windows" })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText("Option 1", { exact: true }).first()).toBeVisible();

  // 6. Flight Discovery card is rendered and prefilled
  const flightSection = page.getByRole("region", { name: "Flight Discovery" });
  await expect(flightSection).toBeVisible();
  await flightSection.scrollIntoViewIfNeeded();

  // Verify MIT Manipal airport suggestions exist
  await expect(flightSection.getByRole("button", { name: /IXE/i })).toBeVisible();
  await expect(flightSection.getByRole("button", { name: /BLR/i })).toBeVisible();
  await expect(flightSection.getByRole("button", { name: /GOI/i })).toBeVisible();

  // Verify disclosure notice is visible
  await expect(
    flightSection.getByText(/You will be redirected to Skyscanner in a new tab/i)
  ).toBeVisible();

  // 7. Verify prefilled dates match Option 1
  const outboundInput = flightSection.locator('input[type="date"]').first();
  const returnInput = flightSection.locator('input[type="date"]').nth(1);
  const initialOutbound = await outboundInput.inputValue();
  const initialReturn = await returnInput.inputValue();
  expect(initialOutbound).toBeTruthy();
  expect(initialReturn).toBeTruthy();

  // 8. Modify outbound date to test real-time academic impact recalculation
  // Move outbound date 2 days earlier (e.g. 2026-07-30 instead of 2026-08-01)
  const [year, month, day] = initialOutbound.split("-").map(Number);
  const earlierDate = new Date(year, month - 1, Math.max(1, day - 2));
  const newOutboundVal = earlierDate.toISOString().slice(0, 10);

  await outboundInput.fill(newOutboundVal);

  // 9. Verify comparison card appears with delta calculations and reset button
  await expect(
    flightSection.getByRole("heading", { name: /Modified Dates Academic Impact Comparison/i })
  ).toBeVisible({ timeout: 10000 });
  await expect(flightSection.getByText("Missed Lectures")).toBeVisible();
  await expect(flightSection.getByText("Weighted Penalty")).toBeVisible();

  const resetBtn = flightSection.getByRole("button", { name: /Reset to Recommended Window/i });
  await expect(resetBtn).toBeVisible();

  // 10. Click Reset button to return to optimal academic window
  await resetBtn.click();
  await expect(outboundInput).toHaveValue(initialOutbound);
  await expect(resetBtn).not.toBeVisible();
  await expect(
    flightSection.getByRole("heading", { name: /Modified Dates Academic Impact Comparison/i })
  ).not.toBeVisible();

  // 11. Test airport switching (e.g. switch origin to BLR)
  await flightSection.getByRole("button", { name: /BLR/i }).click();
  const originInput = flightSection.getByLabel("Departure airport code");
  await expect(originInput).toHaveValue("BLR");

  // 12. Test Skyscanner popup trigger
  const searchBtn = flightSection.getByRole("button", { name: /Search Flights on Skyscanner/i });
  await expect(searchBtn).toBeVisible();

  const popupPromise = page.waitForEvent("popup");
  await searchBtn.click();
  const popup = await popupPromise;
  const popupUrl = popup.url();
  expect(popupUrl.toLowerCase()).toContain("skyscanner");
  if (popupUrl.includes("captcha") && new URL(popupUrl).searchParams.has("url")) {
    const targetPath = Buffer.from(new URL(popupUrl).searchParams.get("url")!, "base64").toString("utf-8");
    expect(targetPath.toLowerCase()).toContain("/transport/flights/blr/del/");
  } else {
    expect(popupUrl.toLowerCase()).toContain("blr");
  }
  await popup.close();
});

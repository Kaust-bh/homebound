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

test("login never puts credentials in the URL before hydration", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  const email = "synthetic-login@example.test";
  const password = "synthetic-password-not-real";
  let submittedMethod = "";

  await page.route("**/login", async (route) => {
    if (route.request().method() === "POST") {
      submittedMethod = route.request().method();
      await route.fulfill({ status: 200, contentType: "text/html", body: "Form submission intercepted for regression test." });
      return;
    }
    await route.continue();
  });
  await page.goto("/login");
  const loginForm = page.locator("form");
  await expect(loginForm).toHaveAttribute("method", "post");
  await loginForm.getByLabel("Email").fill(email);
  await loginForm.getByLabel("Password").fill(password);
  await loginForm.getByRole("button", { name: "Sign in" }).click();

  await expect.poll(() => submittedMethod).toBe("POST");
  expect(page.url()).not.toContain(email);
  expect(page.url()).not.toContain(password);
  expect(new URL(page.url()).search).toBe("");
  await context.close();
});

test("login becomes interactive after hydration and sends credentials by POST", async ({ page }) => {
  const email = "synthetic-hydration@example.test";
  const password = "synthetic-password-not-real";
  const loginGetUrls: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && request.url().includes("/login")) loginGetUrls.push(request.url());
  });
  await page.route("**/auth/v1/token**", (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_grant", error_description: "Synthetic login rejection" }) }));
  await page.goto("/login");
  const loginForm = page.locator('form[data-hydrated="true"]');
  await expect(loginForm).toBeVisible();
  const authRequestPromise = page.waitForRequest((request) => request.url().includes("/auth/v1/token") && request.method() === "POST");
  await loginForm.getByLabel("Email").fill(email);
  await loginForm.getByLabel("Password").fill(password);
  await loginForm.getByRole("button", { name: "Sign in" }).click();
  const authRequest = await authRequestPromise;
  expect(JSON.parse(authRequest.postData() ?? "{}")).toMatchObject({ email, password });
  await expect(page.locator('p[role="alert"]')).toContainText("Synthetic login rejection");
  expect(page.url()).not.toContain(email);
  expect(page.url()).not.toContain(password);
  expect(loginGetUrls.every((url) => !url.includes(email) && !url.includes(password))).toBeTruthy();
});

test("expired Supabase session returns the student to sign-in", async ({ page }) => {
  test.skip(!enabled, "Configure a dedicated Supabase test project and credentials for expired-token checks.");
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  await page.addInitScript((storageKey) => {
    localStorage.setItem(storageKey, JSON.stringify({ access_token: "expired-access-token", refresh_token: "expired-refresh-token", expires_at: 1, expires_in: 1, token_type: "bearer", user: { id: "expired-test-user" } }));
  }, `sb-${projectRef}-auth-token`);
  await page.route(`${supabaseUrl}/auth/v1/token**`, (route) => route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_grant", error_description: "Refresh token expired" }) }));
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/login$/);
});

test("timetable upload page displays AI assistant instructions, external links, and copyable prompt", async ({ page }) => {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || "https://ladwkxvvuibzukkfzzcp.supabase.co";
  const projectRef = new URL(supabaseUrl).hostname.split(".")[0];
  await page.addInitScript((storageKey) => {
    localStorage.setItem(
      storageKey,
      JSON.stringify({
        access_token: "synthetic-valid-token",
        refresh_token: "synthetic-refresh-token",
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        expires_in: 3600,
        token_type: "bearer",
        user: { id: "synthetic-user-uuid", email: "student@example.test" },
      }),
    );
  }, `sb-${projectRef}-auth-token`);

  await page.goto("/upload?semester_id=test-semester-uuid&kind=timetable");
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

import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const enabled = Boolean(process.env.PLAYWRIGHT_TEST_EMAIL && process.env.PLAYWRIGHT_TEST_PASSWORD && process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
const testAccount = process.env.PLAYWRIGHT_TEST_EMAIL ?? "student@example.test";
const password = process.env.PLAYWRIGHT_TEST_PASSWORD ?? "not-a-real-password";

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
  await scheduleForm.getByLabel("Subject", { exact: true }).fill("Synthetic lab revised");
  await scheduleForm.getByLabel("Room").fill("Synthetic Room B");
  await scheduleForm.getByRole("button", { name: "Save class change" }).click();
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
  const oldRunResponse = page.waitForResponse((response) => response.url().includes(`/api/optimization-runs/${new URL(runUrl).pathname.split("/").pop()}`));
  await page.locator(`a[href="${new URL(runUrl).pathname}"]`).click();
  await expect(page.getByText("This run uses an earlier academic data revision.")).toBeVisible();
  const snapshotResponse = await oldRunResponse;
  const historicalRun = await snapshotResponse.json();
  expect(historicalRun.input_snapshot.overrides).toEqual([]);
  expect(historicalRun.input_snapshot.semester.sessions.some((session: { subject: string }) => session.subject === "Synthetic lab revised")).toBeFalsy();
  expect(historicalRun.input_snapshot.semester.events.some((event: { title: string }) => event.title === "Synthetic extra assessment")).toBeFalsy();

  await page.getByRole("link", { name: "Back to trip planner" }).click();
  const updatedRunResponsePromise = page.waitForResponse((response) => response.request().method() === "POST" && response.url().includes(`/api/semesters/${semesterId}/optimize`));
  await page.getByRole("button", { name: /Find travel windows/ }).click();
  const updatedRunResponse = await updatedRunResponsePromise;
  expect(updatedRunResponse.status()).toBe(201);
  const updatedRun = await updatedRunResponse.json();
  expect(updatedRun.input_snapshot.overrides.map((override: { action: string }) => override.action)).toEqual(["cancel", "replace"]);
  expect(updatedRun.input_snapshot.semester.events.some((event: { title: string }) => event.title === "Synthetic extra assessment")).toBeTruthy();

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

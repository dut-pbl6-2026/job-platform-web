import { expect, test, type Page } from "@playwright/test";

const JOB_ID = "55555555-5555-4555-8555-555555555555";

const JOB = {
  id: JOB_ID,
  title: "Lập trình viên React",
  description: "Phát triển giao diện web.",
  location: "Hà Nội",
  companyId: "33333333-3333-3333-3333-333333333333",
  companyName: "Công ty thử nghiệm",
  employmentType: "FullTime",
  experienceLevel: "Mid",
  salaryMin: 10000000,
  salaryMax: 20000000,
  salaryCurrency: "VND",
  status: "active",
  createdAt: "2026-11-16T00:00:00Z",
  updatedAt: "2026-11-16T00:00:00Z",
};

const PDF = { name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e") };

async function signInAsCandidate(page: Page) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.addInitScript(() => localStorage.setItem("accessToken", "e2e-token"));
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "user@e2e.local", fullName: "Ứng viên thử", role: "User", isActive: true },
    }),
  );
}

/** Goes through the three steps and sends; the backend answers 409 with the given body. */
async function applyAndConflict(page: Page, body: Record<string, unknown>) {
  await signInAsCandidate(page);
  await page.route(`**/api/jobs/${JOB_ID}`, (route) => route.fulfill({ json: JOB }));
  await page.route("**/api/applications", (route) =>
    route.request().method() === "POST" ? route.fulfill({ status: 409, json: body }) : route.fallback(),
  );

  await page.goto(`/jobs/${JOB_ID}/apply`);
  await page.getByRole("checkbox", { name: /Tôi đã kiểm tra/ }).check();
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.locator('input[type="file"]').setInputFiles(PDF);
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.getByRole("button", { name: "Gửi hồ sơ", exact: true }).click();
  return page.getByRole("alert").filter({ hasText: /hồ sơ/ });
}

test("a job that closed meanwhile is reported as closed, not as a second application", async ({ page }) => {
  const alert = await applyAndConflict(page, {
    status: 409,
    errorCode: "JOB_NOT_ACCEPTING_APPLICATIONS",
    message: "This job is not accepting applications (status: Closed).",
  });

  await expect(alert).toContainText("Tin này đã ngừng nhận hồ sơ.");
  await expect(alert.getByRole("link", { name: "Tìm việc khác" })).toHaveAttribute("href", "/jobs");
  await expect(page.getByText("Bạn đã nộp hồ sơ cho tin này rồi.")).toHaveCount(0);
});

test("a second application is reported as already sent", async ({ page }) => {
  const alert = await applyAndConflict(page, {
    status: 409,
    errorCode: "ALREADY_APPLIED",
    message: "Bạn đã ứng tuyển vào công việc này trước đó (409 Conflict).",
  });

  await expect(alert).toContainText("Bạn đã nộp hồ sơ cho tin này rồi.");
  await expect(alert.getByRole("link", { name: "Xem đơn đã nộp" })).toBeVisible();
});

test("a 409 without a code does not claim the candidate already applied", async ({ page }) => {
  const alert = await applyAndConflict(page, { status: 409, message: "conflict" });

  await expect(alert).toContainText("Chưa gửi được hồ sơ cho tin này.");
  await expect(page.getByText("Bạn đã nộp hồ sơ cho tin này rồi.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Xem đơn đã nộp" })).toHaveCount(0);
});

test("opening the form for a job that has closed says so instead of showing the form", async ({ page }) => {
  await signInAsCandidate(page);
  await page.route(`**/api/jobs/${JOB_ID}`, (route) => route.fulfill({ json: { ...JOB, status: "closed" } }));

  await page.goto(`/jobs/${JOB_ID}/apply`);

  await expect(page.getByText("Tin này đã ngừng nhận hồ sơ.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Tìm việc khác" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /Tôi đã kiểm tra/ })).toHaveCount(0);
});

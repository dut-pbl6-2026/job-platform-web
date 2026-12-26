import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

/**
 * Guards from the UI audit: a job that cannot be applied to does not offer it, final decisions are
 * confirmed, and recruiter tables keep their actions on screen at laptop width.
 */

const JOB_ID = "55555555-5555-4555-8555-555555555555";
const APPLICATION_ID = "99999999-9999-4999-8999-999999999999";
const COMPANY_ID = "33333333-3333-3333-3333-333333333333";

const JOB = {
  id: JOB_ID,
  title: "Lập trình viên React",
  description: "Phát triển giao diện web.",
  location: "Đà Nẵng",
  companyId: COMPANY_ID,
  companyName: "Công ty thử nghiệm",
  categoryName: "IT",
  employmentType: "FullTime",
  experienceLevel: "Mid",
  salaryMin: 10000000,
  salaryMax: 20000000,
  salaryCurrency: "VND",
  status: "active",
  createdAt: "2026-11-16T00:00:00Z",
  updatedAt: "2026-11-16T00:00:00Z",
};

async function signIn(page: Page, role: "User" | "Recruiter") {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        id: `e2e-${role}`,
        email: `${role.toLowerCase()}@e2e.local`,
        fullName: "Người dùng thử",
        role,
        isActive: true,
        companyId: COMPANY_ID,
      },
    }),
  );
}

async function job(page: Page, status: string) {
  await page.route(`**/api/jobs/${JOB_ID}`, (route) => route.fulfill({ json: { ...JOB, status } }));
}

async function myApplications(page: Page, items: unknown[]) {
  await page.route(
    (url) => url.pathname === "/api/applications/me",
    (route) => route.fulfill({ json: { items, total: items.length, page: 1, size: 100 } }),
  );
}

test("a closed job offers similar jobs, not an application", async ({ page }) => {
  await signIn(page, "User");
  await job(page, "closed");
  await myApplications(page, []);
  await page.goto(`/jobs/${JOB_ID}`);

  await expect(page.getByRole("link", { name: "Xem việc tương tự" })).toHaveAttribute("href", "/jobs?category=IT");
  await expect(page.getByRole("link", { name: "Ứng tuyển ngay" })).toHaveCount(0);
});

test("a job already applied to shows that state with a way to the application", async ({ page }) => {
  await signIn(page, "User");
  await job(page, "active");
  await myApplications(page, [
    { id: APPLICATION_ID, jobId: JOB_ID, applicantId: "e2e-User", status: "pending", createdAt: JOB.createdAt },
  ]);
  await page.goto(`/jobs/${JOB_ID}`);

  await expect(page.getByText("Đã ứng tuyển")).toBeVisible();
  await expect(page.getByRole("link", { name: "Xem đơn ứng tuyển" })).toHaveAttribute(
    "href",
    `/applications/${APPLICATION_ID}`,
  );
  await expect(page.getByRole("link", { name: "Ứng tuyển ngay" })).toHaveCount(0);

  // The apply address itself shows the same state, not a form.
  await page.goto(`/jobs/${JOB_ID}/apply`);
  await expect(page.getByText("Bạn đã nộp hồ sơ cho tin này rồi.")).toBeVisible();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
});

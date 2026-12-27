import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

/**
 * When a recruiter deletes a job, app-svc cancels the applications still waiting on it. The candidate
 * sees "Đã huỷ" with the reason, and is not sent to the job page, which no longer exists.
 */

const APP_ID = "aaaaaaaa-0000-4000-8000-000000000001";
const JOB_ID = "bbbbbbbb-0000-4000-8000-000000000001";

const CANCELLED = {
  id: APP_ID,
  jobId: JOB_ID,
  jobTitle: "Lập trình viên React",
  companyName: "Công ty thử nghiệm",
  location: "Đà Nẵng",
  applicantId: "e2e-User",
  status: "cancelled",
  cvUrl: "/api/applications/cv/cv.pdf",
  createdAt: "2026-12-01T08:00:00Z",
  updatedAt: "2026-12-20T08:00:00Z",
  statusHistory: [
    {
      id: "h1",
      applicationId: APP_ID,
      status: "pending",
      note: "Application submitted",
      changedAt: "2026-12-01T08:00:00Z",
    },
    { id: "h2", applicationId: APP_ID, status: "cancelled", note: "Job removed", changedAt: "2026-12-20T08:00:00Z" },
  ],
};

async function candidate(page: Page) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "u@e2e.local", fullName: "Ứng viên", role: "User", isActive: true },
    }),
  );
  await page.route(
    (url) => url.pathname.endsWith("/api/applications/me"),
    (route) => route.fulfill({ json: { items: [CANCELLED], total: 1, page: 1, size: 20 } }),
  );
  await page.route(`**/api/applications/${APP_ID}`, (route) => route.fulfill({ json: CANCELLED }));
}

test("a cancelled application reads as cancelled in the list", async ({ page }) => {
  await candidate(page);
  await page.goto("/applications");

  const row = page.getByRole("listitem").filter({ hasText: "Lập trình viên React" });
  await expect(row).toContainText("Đã huỷ");
  await expect(row).not.toContainText("Chờ xem");
});

test("a cancelled application explains why and does not link to the removed job", async ({ page }) => {
  await candidate(page);
  await page.goto(`/applications/${APP_ID}`);

  await expect(page.getByText("Nhà tuyển dụng đã gỡ tin này nên hồ sơ của bạn được đóng lại.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Xem việc làm" })).toHaveCount(0);
  await expect(page.getByText("Job removed")).toHaveCount(0);
  await expect(page.getByText("Application submitted")).toHaveCount(0);
});

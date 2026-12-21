import { expect, test, type Page } from "@playwright/test";

/** Backend unreachable for every call that is not mocked below. */
async function offlineBackend(page: Page) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
}

async function signInAsCandidate(page: Page) {
  await page.addInitScript(() => localStorage.setItem("accessToken", "e2e-token"));
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "user@e2e.local", fullName: "Ứng viên thử", role: "User", isActive: true },
    }),
  );
}

const BASE = {
  applicantId: "e2e-User",
  status: "pending",
  cvUrl: "/api/applications/cv/a.pdf",
  coverLetter: null,
  createdAt: "2026-12-10T08:00:00Z",
  updatedAt: "2026-12-10T08:00:00Z",
};

/** ApplicationSummaryDto rows as app-svc returns them: two snapshotted jobs and one whose job is gone. */
const APPLICATIONS = [
  {
    ...BASE,
    id: "aaaaaaaa-0000-4000-8000-000000000001",
    jobId: "11111111-1111-4111-8111-000000000001",
    jobTitle: "Lập trình viên Backend",
    companyName: "Công ty Một",
    location: "Đà Nẵng",
  },
  {
    ...BASE,
    id: "aaaaaaaa-0000-4000-8000-000000000002",
    jobId: "11111111-1111-4111-8111-000000000002",
    jobTitle: "Kỹ sư kiểm thử",
    companyName: "Công ty Hai",
    location: "Hà Nội",
  },
  {
    ...BASE,
    id: "aaaaaaaa-0000-4000-8000-000000000003",
    jobId: "11111111-1111-4111-8111-000000000003",
    jobTitle: null,
    companyName: null,
    location: null,
  },
];

test("my applications names each job, and says when a job is no longer listed", async ({ page }) => {
  await offlineBackend(page);
  await signInAsCandidate(page);
  await page.route(
    (url) => url.pathname.endsWith("/api/applications/me"),
    (route) => route.fulfill({ json: { items: APPLICATIONS, total: 3, page: 1, size: 10 } }),
  );

  await page.goto("/applications");

  const rows = page.getByRole("list", { name: "Đơn ứng tuyển" }).getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Lập trình viên Backend");
  await expect(rows.nth(0)).toContainText("Công ty Một");
  await expect(rows.nth(1)).toContainText("Kỹ sư kiểm thử");
  await expect(rows.nth(1)).toContainText("Công ty Hai");
  await expect(rows.nth(2)).toContainText("Tin không còn trên hệ thống");
  // No placeholder company under a job that no longer exists.
  await expect(rows.nth(2)).not.toContainText("Chưa cập nhật");
});

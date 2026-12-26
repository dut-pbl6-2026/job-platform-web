import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

/**
 * A recruiter stops taking applications with "Đóng tin" instead of removing the job, opens it again
 * with "Mở lại", and still reaches the applicants of a removed job through the "Đã gỡ" filter.
 */

const BASE = {
  description: "Mô tả.",
  companyId: "22222222-2222-2222-2222-222222222222",
  companyName: "Công ty thử nghiệm",
  location: "Đà Nẵng",
  salaryMin: 10000000,
  salaryMax: 20000000,
  salaryCurrency: "VND",
  categoryId: null,
  categoryName: null,
  requirements: null,
  benefits: null,
  employmentType: "FullTime",
  experienceLevel: "Mid",
  recruiterId: "e2e-Recruiter",
  viewCount: 0,
  createdAt: "2026-11-10T08:00:00Z",
  updatedAt: "2026-11-10T08:00:00Z",
};

const OPEN_ID = "11111111-1111-4111-8111-111111111111";
const CLOSED_ID = "11111111-1111-4111-8111-222222222222";
const REMOVED_ID = "11111111-1111-4111-8111-333333333333";

async function recruiterJobs(page: Page) {
  const jobs = [
    { ...BASE, id: OPEN_ID, title: "Lập trình viên React", status: "Active" },
    { ...BASE, id: CLOSED_ID, title: "Kỹ sư dữ liệu", status: "Closed" },
    { ...BASE, id: REMOVED_ID, title: "Nhân viên kinh doanh", status: "Deleted" },
  ];
  const posts: string[] = [];
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "e2e-Recruiter",
        email: "r@e2e.local",
        fullName: "Nhà tuyển dụng",
        role: "Recruiter",
        isActive: true,
      },
    }),
  );
  await page.route(
    (url) => url.pathname.endsWith("/api/jobs/recruiter"),
    (route) => {
      const status = new URL(route.request().url()).searchParams.get("status");
      // job-svc leaves removed jobs out unless they are asked for.
      const items = status ? jobs.filter((j) => j.status === status) : jobs.filter((j) => j.status !== "Deleted");
      route.fulfill({ json: { items, total: items.length, page: 1, size: 10, totalPages: 1 } });
    },
  );
  await page.route(
    (url) => /\/api\/jobs\/[^/]+\/(close|reopen)$/.test(url.pathname),
    (route) => {
      const path = new URL(route.request().url()).pathname;
      posts.push(path);
      const id = path.split("/")[3];
      const job = jobs.find((j) => j.id === id);
      if (job) job.status = path.endsWith("/close") ? "Closed" : "Active";
      route.fulfill({ status: 204, body: "" });
    },
  );
  return posts;
}

const row = (page: Page, title: string) => page.getByRole("row").filter({ hasText: title });
const openActions = (page: Page, title: string) =>
  row(page, title)
    .getByRole("button", { name: `Thao tác với ${title}` })
    .click();

test("an open job is closed, and a closed one opened again", async ({ page }) => {
  const posts = await recruiterJobs(page);
  await page.goto("/recruiter/jobs");

  await openActions(page, "Lập trình viên React");
  await page.getByRole("menuitem", { name: "Đóng tin" }).click();
  // Closing stops applications, so it asks first.
  expect(posts).toEqual([]);
  await page.getByRole("alertdialog").getByRole("button", { name: "Đóng tin" }).click();
  await expect(page.getByText("Đã đóng tin. Tin không còn nhận hồ sơ mới.")).toBeVisible();
  await expect(row(page, "Lập trình viên React")).toContainText("Đã đóng");

  await openActions(page, "Kỹ sư dữ liệu");
  await page.getByRole("menuitem", { name: "Mở lại" }).click();
  await expect(page.getByText("Đã mở lại tin. Ứng viên có thể nộp hồ sơ.")).toBeVisible();

  expect(posts).toEqual([`/api/jobs/${OPEN_ID}/close`, `/api/jobs/${CLOSED_ID}/reopen`]);
});

test("each row offers only the actions its status allows", async ({ page }) => {
  await recruiterJobs(page);
  await page.goto("/recruiter/jobs");

  await openActions(page, "Lập trình viên React");
  await expect(page.getByRole("menuitem", { name: "Đóng tin" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Mở lại" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openActions(page, "Kỹ sư dữ liệu");
  await expect(page.getByRole("menuitem", { name: "Mở lại" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Đóng tin" })).toHaveCount(0);
});

test("applicants of a removed job stay reachable through the removed filter", async ({ page }) => {
  await recruiterJobs(page);
  await page.goto("/recruiter/jobs");
  await expect(row(page, "Nhân viên kinh doanh")).toHaveCount(0);

  await page.getByRole("button", { name: "Đã gỡ" }).click();
  const removed = row(page, "Nhân viên kinh doanh");
  await expect(removed).toBeVisible();
  // The public page of a removed job is a 404, and nothing can be done to it any more.
  await expect(removed.getByRole("link", { name: "Nhân viên kinh doanh" })).toHaveCount(0);
  await expect(removed.getByRole("button")).toHaveCount(0);
  await expect(removed.getByRole("link", { name: "Xem ứng viên" })).toHaveAttribute(
    "href",
    `/recruiter/jobs/${REMOVED_ID}/applications`,
  );

  // job-svc answers 404 for a removed job; the page keeps its title and says what happened.
  await page.route(`**/api/jobs/${REMOVED_ID}`, (route) =>
    route.fulfill({ status: 404, json: { message: "Job not found" } }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/applications/job/"),
    (route) => route.fulfill({ json: { items: [], total: 0, page: 1, size: 20 } }),
  );
  await removed.getByRole("link", { name: "Xem ứng viên" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Nhân viên kinh doanh");
  await expect(page.getByText("Tin này đã gỡ khỏi bảng việc làm.", { exact: false })).toBeVisible();
});

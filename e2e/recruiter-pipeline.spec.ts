import { expect, test, type Page, type Request } from "@playwright/test";
import { seedSession } from "./support/session";

const JOB_ID = "11111111-1111-4111-8111-111111111111";
const HOUR = 60 * 60 * 1000;

/** Backend unreachable for every call that is not mocked below. */
async function offlineBackend(page: Page) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
}

async function signInAsRecruiter(page: Page) {
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "e2e-Recruiter",
        email: "recruiter@e2e.local",
        fullName: "Nhà tuyển dụng thử",
        role: "Recruiter",
        isActive: true,
      },
    }),
  );
}

const STATUS_COUNTS = { pending: 150, reviewed: 50, shortlisted: 20, accepted: 10, rejected: 10 };

/**
 * 240 applications, newest first, one hour apart from half an hour ago: the newest 168 are within the last 7 days.
 * Statuses are spread so every status occurs among the newest 100.
 */
function applications(now: number) {
  const statuses = Object.entries(STATUS_COUNTS).flatMap(([status, n]) => Array<string>(n).fill(status));
  // Interleave so the first page is not all one status.
  const order = statuses.map((s, i) => ({ s, k: (i * 37) % statuses.length })).sort((a, b) => a.k - b.k);
  return order.map(({ s }, i) => ({
    id: `aaaaaaaa-0000-4000-8000-${String(i).padStart(12, "0")}`,
    jobId: JOB_ID,
    applicantId: `bbbbbbbb-0000-4000-8000-${String(i).padStart(12, "0")}`,
    applicantName: `Ứng viên ${i + 1}`,
    applicantEmail: `ung-vien-${i + 1}@e2e.local`,
    status: s,
    cvUrl: "/api/applications/cv/a.pdf",
    coverLetter: null,
    createdAt: new Date(now - (i + 0.5) * HOUR).toISOString(),
    updatedAt: new Date(now - (i + 0.5) * HOUR).toISOString(),
  }));
}

/** job-svc recruiter jobs (one job) and app-svc applications by job (1-based page, optional status). */
async function mockPipelineApi(page: Page) {
  const now = await page.evaluate(() => Date.now()).catch(() => Date.now());
  const all = applications(now);
  const listCalls: Request[] = [];
  await page.route(
    (url) => url.pathname.endsWith("/api/jobs/recruiter"),
    (route) =>
      route.fulfill({
        json: {
          items: [
            {
              id: JOB_ID,
              title: "Lập trình viên React",
              description: "Mô tả.",
              companyId: "22222222-2222-4222-8222-222222222222",
              companyName: "Công ty thử nghiệm",
              location: "Hà Nội",
              status: "Active",
              employmentType: "FullTime",
              experienceLevel: "Mid",
              salaryCurrency: "VND",
              recruiterId: "e2e-Recruiter",
              viewCount: 0,
              createdAt: "2026-11-10T08:00:00Z",
              updatedAt: "2026-11-10T08:00:00Z",
            },
          ],
          total: 1,
          page: 1,
          size: 100,
          totalPages: 1,
        },
      }),
  );
  await page.route(
    (url) => url.pathname.endsWith("/api/applications/status-flow"),
    (route) =>
      route.fulfill({
        json: {
          all_statuses: Object.keys(STATUS_COUNTS),
          terminal_statuses: ["accepted", "rejected"],
          transitions: {
            pending: ["reviewed", "rejected"],
            reviewed: ["shortlisted", "rejected"],
            shortlisted: ["accepted", "rejected"],
            accepted: [],
            rejected: [],
          },
        },
      }),
  );
  await page.route(
    (url) => url.pathname === `/api/applications/job/${JOB_ID}`,
    (route) => {
      listCalls.push(route.request());
      const url = new URL(route.request().url());
      const status = url.searchParams.get("status");
      const size = Number(url.searchParams.get("size")) || 20;
      const p = Number(url.searchParams.get("page")) || 1;
      const filtered = status ? all.filter((a) => a.status === status) : all;
      route.fulfill({
        json: { items: filtered.slice((p - 1) * size, p * size), total: filtered.length, page: p, size },
      });
    },
  );
  return listCalls;
}

test("the pipeline shows the real totals and loads every applicant on demand", async ({ page }) => {
  await offlineBackend(page);
  await signInAsRecruiter(page);
  await mockPipelineApi(page);

  await page.goto(`/recruiter/candidates?job=${JOB_ID}`);

  const stats = page.locator(".jp-pipeline-stats");
  await expect(stats).toContainText("240 hồ sơ");
  // Shortlisted + accepted, counted by the API, not from the loaded page.
  await expect(stats).toContainText("30 đang ở vòng phỏng vấn");
  // The newest 100 are all from the last 7 days, and more are not loaded yet: a lower bound.
  await expect(stats).toContainText("100+ mới trong 7 ngày");

  const board = page.getByRole("list", { name: "Bảng ứng viên theo trạng thái" });
  await expect(board.getByRole("listitem", { name: "Chờ xem, 150 hồ sơ" })).toBeVisible();
  await expect(board.locator(".jp-cand-card")).toHaveCount(100);
  await expect(page.getByText("Đang hiện 100 trên 240 hồ sơ")).toBeVisible();

  await page.getByRole("button", { name: "Tải thêm hồ sơ" }).click();
  await expect(board.locator(".jp-cand-card")).toHaveCount(200);
  await expect(page.getByText("Đang hiện 200 trên 240 hồ sơ")).toBeVisible();
  // Older applications are loaded now, so the 7-day count is exact.
  await expect(stats).toContainText("168 mới trong 7 ngày");

  await page.getByRole("button", { name: "Tải thêm hồ sơ" }).click();
  await expect(board.locator(".jp-cand-card")).toHaveCount(240);
  await expect(page.getByRole("button", { name: "Tải thêm hồ sơ" })).toHaveCount(0);
  await expect(page.getByText(/Đang hiện \d+ trên/)).toHaveCount(0);
});

test("without a job in the URL, the first of the newest jobs with applicants opens, checked in parallel", async ({
  page,
}) => {
  await offlineBackend(page);
  await signInAsRecruiter(page);
  const calls = await mockPipelineApi(page);

  await page.goto("/recruiter/candidates");

  await expect(page.locator(".jp-pipeline-stats")).toContainText("240 hồ sơ");
  expect(calls.length).toBeGreaterThan(0);
});

test("the view switch sits on the same line and height as the job picker", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name.startsWith("mobile"), "the bar wraps on a phone");
  await offlineBackend(page);
  await signInAsRecruiter(page);
  await mockPipelineApi(page);
  await page.goto(`/recruiter/candidates?job=${JOB_ID}`);

  const picker = await page.locator("#pipeline-job").boundingBox();
  const viewSwitch = await page.locator(".jp-board-switch").boundingBox();
  expect(Math.abs(viewSwitch!.y - picker!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(viewSwitch!.height - picker!.height)).toBeLessThanOrEqual(1);
  // The counts share that row on a laptop screen instead of wrapping under it.
  const stats = await page.locator(".jp-pipeline-stats").boundingBox();
  expect(stats!.y).toBeLessThan(picker!.y + picker!.height);
});

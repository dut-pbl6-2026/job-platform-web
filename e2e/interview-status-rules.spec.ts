import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

/**
 * Interviews follow the application: only open applications offer "Đặt lịch phỏng vấn", app-svc's
 * two refusals read in Vietnamese, and rejecting a candidate says their upcoming interview was cancelled.
 */

const JOB_ID = "55555555-5555-4555-8555-555555555555";
const OPEN_ID = "77777777-7777-4777-8777-000000000001";
const REJECTED_ID = "77777777-7777-4777-8777-000000000002";

const BASE = {
  jobId: JOB_ID,
  applicantId: "66666666-6666-4666-8666-666666666666",
  cvUrl: "",
  coverLetter: null,
  createdAt: "2026-12-10T08:00:00Z",
  updatedAt: "2026-12-10T08:00:00Z",
};
const APPLICATIONS = [
  { ...BASE, id: OPEN_ID, applicantName: "Trần Thị Bình", applicantEmail: "binh@e2e.local", status: "reviewed" },
  { ...BASE, id: REJECTED_ID, applicantName: "Lê Minh Cường", applicantEmail: "cuong@e2e.local", status: "rejected" },
];

async function recruiter(page: Page, opts: { scheduleError?: string; cancelledInterviews?: number } = {}) {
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
    (url) => url.pathname === `/api/jobs/${JOB_ID}`,
    (route) => route.fulfill({ json: { id: JOB_ID, title: "Lập trình viên React", status: "Active" } }),
  );
  await page.route(
    (url) => url.pathname === "/api/applications/status-flow",
    (route) =>
      route.fulfill({
        json: {
          all_statuses: ["pending", "reviewed", "shortlisted", "accepted", "rejected"],
          terminal_statuses: ["accepted", "rejected"],
          transitions: { reviewed: ["shortlisted", "rejected"], rejected: [] },
        },
      }),
  );
  await page.route(
    (url) => url.pathname === `/api/applications/job/${JOB_ID}`,
    (route) => route.fulfill({ json: { items: APPLICATIONS, total: APPLICATIONS.length, page: 1, size: 20 } }),
  );
  await page.route(
    (url) => url.pathname.endsWith("/status"),
    (route) =>
      route.fulfill({
        json: { id: OPEN_ID, status: "rejected", cancelled_interviews: opts.cancelledInterviews ?? 0 },
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/interviews",
    (route) =>
      route.request().method() === "POST" && opts.scheduleError
        ? route.fulfill({ status: 409, json: { errorCode: opts.scheduleError, message: "English text" } })
        : route.fulfill({ json: [] }),
  );
}

const row = (page: Page, name: string) => page.locator(".jp-apps-table tbody tr").filter({ hasText: name });
const openActions = (page: Page, name: string) =>
  row(page, name)
    .getByRole("button", { name: `Thao tác với ${name}` })
    .click();
const scheduleItem = (page: Page) => page.getByRole("menuitem", { name: "Đặt lịch", exact: true });

test("only an open application offers to schedule an interview", async ({ page }) => {
  await recruiter(page);
  await page.goto(`/recruiter/jobs/${JOB_ID}/applications`);

  await openActions(page, "Trần Thị Bình");
  await expect(scheduleItem(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await openActions(page, "Lê Minh Cường");
  await expect(page.getByRole("menuitem", { name: "Gửi email" })).toBeVisible();
  await expect(scheduleItem(page)).toHaveCount(0);
});

for (const [code, copy] of [
  ["INTERVIEW_ALREADY_SCHEDULED", "Ứng viên đã có lịch phỏng vấn vào giờ này. Hãy chọn giờ khác."],
  ["APPLICATION_NOT_INTERVIEWABLE", "Hồ sơ này đã có kết quả nên không thể mời phỏng vấn."],
] as const) {
  test(`a refused schedule (${code}) reads in Vietnamese`, async ({ page }) => {
    await recruiter(page, { scheduleError: code });
    await page.goto(`/recruiter/jobs/${JOB_ID}/applications`);

    await openActions(page, "Trần Thị Bình");
    await scheduleItem(page).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Ngày").fill("2027-01-15");
    await dialog.getByLabel("Giờ").fill("09:00");
    await dialog.getByRole("button", { name: "Tạo lịch" }).click();

    await expect(dialog.getByText(copy)).toBeVisible();
  });
}

/** Opens the schedule dialog at 10:00 on 10 December 2026, Vietnam time, and counts the requests. */
async function openSchedule(page: Page) {
  await page.clock.setFixedTime(new Date("2026-12-10T03:00:00Z"));
  await recruiter(page, { scheduleError: "INTERVIEW_ALREADY_SCHEDULED" });
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/interviews") posts.push(request.url());
  });
  await page.goto(`/recruiter/jobs/${JOB_ID}/applications`);
  // Scrolling closes the menu, and on a phone the scroll to its button can end after the tap: open it again then.
  await expect(async () => {
    await openActions(page, "Trần Thị Bình");
    await scheduleItem(page).click({ timeout: 1_000 });
  }).toPass();
  return { dialog: page.getByRole("dialog"), posts };
}

for (const [name, date, time, field, copy] of [
  ["a past day", "2026-12-01", "09:00", "Ngày", "Ngày này đã qua. Hãy chọn ngày khác."],
  ["an hour already gone today", "2026-12-10", "09:59", "Giờ", "Giờ này đã qua. Hãy chọn giờ khác."],
  ["the current minute", "2026-12-10", "10:00", "Giờ", "Giờ này đã qua. Hãy chọn giờ khác."],
  ["a mistyped year", "2062-12-15", "09:00", "Ngày", "Chỉ đặt lịch được trong vòng 2 năm tới."],
] as const) {
  test(`scheduling at ${name} is explained on the field and sends nothing`, async ({ page }) => {
    const { dialog, posts } = await openSchedule(page);
    await dialog.getByLabel("Ngày").fill(date);
    await dialog.getByLabel("Giờ").fill(time);
    await dialog.getByRole("button", { name: "Tạo lịch" }).click();

    await expect(dialog.getByText(copy)).toBeVisible();
    await expect(dialog.getByLabel(field)).toHaveAttribute("aria-invalid", "true");
    await expect(dialog.getByLabel(field)).toBeFocused();
    expect(posts).toHaveLength(0);

    await dialog.getByLabel("Ngày").fill("2026-12-15");
    await expect(dialog.getByText(copy)).toHaveCount(0);
  });
}

test("one minute from now can be scheduled", async ({ page }) => {
  const { dialog, posts } = await openSchedule(page);
  await dialog.getByLabel("Ngày").fill("2026-12-10");
  await dialog.getByLabel("Giờ").fill("10:01");
  await dialog.getByRole("button", { name: "Tạo lịch" }).click();

  await expect.poll(() => posts.length).toBe(1);
});

test("a time only the server refuses (wrong clock on this computer) is still explained", async ({ page }) => {
  const { dialog } = await openSchedule(page);
  await page.route("**/api/interviews", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 400,
          json: { status: 400, errors: { startsAtUtc: ["The interview must be scheduled in the future."] } },
        })
      : route.fallback(),
  );
  await dialog.getByRole("button", { name: "Tạo lịch" }).click();

  await expect(dialog.getByText("Hệ thống không nhận thời gian này.", { exact: false })).toBeVisible();
});

test("rejecting a candidate says their upcoming interview was cancelled", async ({ page }) => {
  await recruiter(page, { cancelledInterviews: 1 });
  await page.goto(`/recruiter/jobs/${JOB_ID}/applications`);

  const open = row(page, "Trần Thị Bình");
  await open.getByRole("button", { name: /đổi trạng thái/ }).click();
  await page.getByRole("menuitem", { name: "Chuyển sang Không đậu" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Chuyển sang Không đậu" }).click();

  await expect(page.getByText("Đã huỷ 1 lịch phỏng vấn sắp tới và gửi thông báo cho ứng viên.")).toBeVisible();
});

test("a meeting link longer than app-svc keeps is reported, not cut", async ({ page }) => {
  const { dialog, posts } = await openSchedule(page);
  const link = dialog.locator("#interview-location");
  const long = `https://meet.example.test/${"a".repeat(275)}`;
  await link.fill(long);
  await dialog.getByRole("button", { name: "Tạo lịch" }).click();

  await expect(dialog.getByText("Chỉ nhập được tối đa 300 ký tự.", { exact: false })).toBeVisible();
  await expect(link).toHaveValue(long);
  await expect(link).toBeFocused();
  expect(posts).toHaveLength(0);

  await link.fill(long.slice(0, 300));
  await expect(dialog.getByText("Chỉ nhập được tối đa 300 ký tự.", { exact: false })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Tạo lịch" }).click();
  await expect.poll(() => posts.length).toBe(1);
});

import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

const INTERVIEW_ID = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

// 09:00 in Vietnam on 15 December 2026.
const STARTS_AT = "2026-12-15T02:00:00.000Z";

function interview(extra: Record<string, unknown> = {}) {
  return {
    id: INTERVIEW_ID,
    applicationId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    jobId: "11111111-1111-1111-1111-111111111111",
    jobTitle: "Lập trình viên React",
    companyId: "33333333-3333-3333-3333-333333333333",
    applicantId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    applicantName: "Nguyễn Văn An",
    applicantEmail: "an@example.test",
    recruiterId: "e2e-Recruiter",
    recruiterName: "Nhà tuyển dụng thử",
    recruiterEmail: "recruiter@e2e.local",
    startsAtUtc: STARTS_AT,
    endsAtUtc: "2026-12-15T02:45:00.000Z",
    durationMinutes: 45,
    mode: "online",
    location: "https://meet.example.test/room",
    notes: null,
    status: "scheduled",
    calendarUid: INTERVIEW_ID,
    createdAt: "2026-12-01T00:00:00Z",
    inviteSentAt: null,
    inviteFailed: false,
    ...extra,
  };
}

/** The recruiter's interview page with one interview; PUT answers as app-svc does and is recorded. */
async function interviewsPage(page: Page, first: Record<string, unknown>) {
  await page.clock.setFixedTime(new Date("2026-12-10T03:00:00Z"));
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "e2e-Recruiter",
        email: "recruiter@e2e.local",
        fullName: "Nhà tuyển dụng thử",
        role: "Recruiter",
        isActive: true,
        companyId: "33333333-3333-3333-3333-333333333333",
      },
    }),
  );

  let current = first;
  const puts: Record<string, unknown>[] = [];
  await page.route(
    (url) => url.pathname.startsWith("/api/interviews"),
    (route) => {
      const request = route.request();
      if (request.method() === "PUT") {
        const body = request.postDataJSON() as Record<string, unknown>;
        puts.push(body);
        current = {
          ...current,
          startsAtUtc: body.startsAtUtc,
          inviteSentAt: "2026-12-10T03:00:00Z",
          inviteFailed: false,
        };
        route.fulfill({ json: { interview: current, inviteSent: true, inviteError: null } });
        return;
      }
      route.fulfill({ json: [current] });
    },
  );

  await page.goto("/recruiter/interviews");
  await expect(page.getByRole("link", { name: "Lập trình viên React" })).toBeVisible();
  return puts;
}

test("an interview whose invite failed says so and can send it again at the same time", async ({ page }) => {
  const puts = await interviewsPage(page, interview({ inviteFailed: true }));
  const row = page.locator(".jp-interview");

  await expect(row.getByText("Chưa gửi thư")).toBeVisible();
  await row.getByRole("button", { name: "Gửi lại thư" }).click();

  await expect.poll(() => puts).toEqual([{ startsAtUtc: STARTS_AT, durationMinutes: 45, sendUpdate: true }]);
  await expect(page.getByText("Đã gửi lại thư mời cho ứng viên.")).toBeVisible();
  await expect(row.getByText("Chưa gửi thư")).toHaveCount(0);
});

test("an interview whose invite went out shows no warning and no resend", async ({ page }) => {
  await interviewsPage(page, interview({ inviteSentAt: "2026-12-01T00:00:00Z" }));
  const row = page.locator(".jp-interview");

  await expect(row.getByText("Chưa gửi thư")).toHaveCount(0);
  await expect(row.getByRole("button", { name: "Gửi lại thư" })).toHaveCount(0);
});

test("the recruiter moves an interview to a new time and the candidate is mailed the change", async ({ page }) => {
  const puts = await interviewsPage(page, interview());

  await page.locator(".jp-interview").getByRole("button", { name: "Đổi lịch" }).click();
  const dialog = page.getByRole("dialog", { name: "Đổi lịch phỏng vấn" });
  await expect(dialog.getByLabel("Ngày")).toHaveValue("2026-12-15");
  await expect(dialog.getByLabel("Giờ")).toHaveValue("09:00");
  await dialog.getByLabel("Giờ").fill("10:30");
  await dialog.getByRole("button", { name: "Lưu lịch mới" }).click();

  await expect
    .poll(() => puts)
    .toEqual([{ startsAtUtc: "2026-12-15T03:30:00.000Z", durationMinutes: 45, sendUpdate: true }]);
  await expect(page.getByText("Đã đổi lịch phỏng vấn.")).toBeVisible();
  await expect(dialog).toHaveCount(0);
});

test("moving an interview to a time already gone is explained and sends nothing", async ({ page }) => {
  const puts = await interviewsPage(page, interview());

  await page.locator(".jp-interview").getByRole("button", { name: "Đổi lịch" }).click();
  const dialog = page.getByRole("dialog", { name: "Đổi lịch phỏng vấn" });
  await dialog.getByLabel("Ngày").fill("2026-12-09");
  await dialog.getByRole("button", { name: "Lưu lịch mới" }).click();

  await expect(dialog.getByText("Ngày này đã qua. Hãy chọn ngày khác.")).toBeVisible();
  expect(puts).toHaveLength(0);
});

test("moving an interview over another one says so and keeps the dialog open", async ({ page }) => {
  await interviewsPage(page, interview());
  await page.route(
    (url) => url.pathname === `/api/interviews/${INTERVIEW_ID}`,
    (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({ status: 409, json: { errorCode: "INTERVIEW_ALREADY_SCHEDULED", message: "English text" } })
        : route.fallback(),
  );

  await page.locator(".jp-interview").getByRole("button", { name: "Đổi lịch" }).click();
  const dialog = page.getByRole("dialog", { name: "Đổi lịch phỏng vấn" });
  await dialog.getByLabel("Giờ").fill("10:30");
  await dialog.getByRole("button", { name: "Lưu lịch mới" }).click();

  await expect(dialog.getByText("Ứng viên đã có lịch phỏng vấn vào giờ này. Hãy chọn giờ khác.")).toBeVisible();
  await expect(dialog.getByLabel("Giờ")).toHaveValue("10:30");
});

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

/** How far the document scrolls past the viewport. */
const overflowY = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight - document.documentElement.clientHeight);

for (const [width, height] of [
  [1366, 768],
  [1440, 900],
]) {
  test(`applying is a focused flow that fits ${width}x${height}, errors included`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await signIn(page, "User");
    await job(page, "active");
    await myApplications(page, []);
    await page.route("**/api/profiles/me", (route) => route.fulfill({ status: 404, json: {} }));
    await page.goto(`/jobs/${JOB_ID}/apply`);

    await expect(page.getByRole("navigation", { name: /chính/i })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Thoát" })).toBeInViewport();
    await page.getByRole("button", { name: "Tiếp tục" }).click();
    await expect(page.getByText("Hãy chọn file CV")).toBeInViewport();
    await expect(page.getByRole("button", { name: "Tiếp tục" })).toBeInViewport({ ratio: 1 });
    expect(await overflowY(page)).toBe(0);

    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e") });
    await page.getByRole("button", { name: "Tiếp tục" }).click();
    await expect(page.getByRole("button", { name: "Gửi hồ sơ", exact: true })).toBeInViewport({ ratio: 1 });
    expect(await overflowY(page)).toBe(0);
  });
}

test("leaving a started application asks first", async ({ page }) => {
  await signIn(page, "User");
  await job(page, "active");
  await myApplications(page, []);
  await page.goto(`/jobs/${JOB_ID}/apply`);
  await page.getByLabel(/Thư xin việc/).fill("Tôi muốn ứng tuyển.");
  await page.getByRole("button", { name: "Thoát" }).click();

  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Ở lại" }).click();
  await expect(page.getByLabel(/Thư xin việc/)).toHaveValue("Tôi muốn ứng tuyển.");

  await page.getByRole("button", { name: "Thoát" }).click();
  await dialog.getByRole("button", { name: "Thoát" }).click();
  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}$`));
});

test("the profile is completed beside the form without losing it", async ({ page }) => {
  await signIn(page, "User");
  await job(page, "active");
  await myApplications(page, []);
  let phone = "";
  await page.route("**/api/profiles/me", async (route) => {
    if (route.request().method() === "PUT") {
      phone = route.request().postDataJSON().phone;
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({
      json: { userId: "e2e-User", fullName: "Người dùng thử", address: "Đà Nẵng", phone, skills: [] },
    });
  });
  await page.goto(`/jobs/${JOB_ID}/apply`);
  await page.getByLabel(/Thư xin việc/).fill("Chào anh chị.");

  await page.getByRole("button", { name: "Sửa", exact: true }).click();
  const drawer = page.getByRole("dialog", { name: "Sửa hồ sơ" });
  await drawer.getByLabel("Điện thoại").fill("0905123456");
  await drawer.getByRole("button", { name: /^Lưu/ }).last().click();

  await expect(drawer).toBeHidden();
  await expect(page.getByText("0905123456")).toBeVisible();
  await expect(page.getByLabel(/Thư xin việc/)).toHaveValue("Chào anh chị.");
});

const AUTH_FLOWS: [name: string, path: string, act: (page: Page) => Promise<void>][] = [
  ["sign in", "/login", (page) => page.getByRole("button", { name: "Đăng nhập", exact: true }).click()],
  ["sign up", "/register", (page) => page.getByRole("button", { name: "Đăng ký ứng viên" }).click()],
  [
    "recruiter sign up",
    "/register",
    async (page) => {
      await page.getByRole("button", { name: "Nhà tuyển dụng" }).click();
      await page.getByRole("button", { name: "Đăng ký nhà tuyển dụng" }).click();
    },
  ],
  ["company sign up", "/register-company", (page) => page.getByRole("button", { name: "Đăng ký công ty" }).click()],
  ["forgot password", "/forgot-password", (page) => page.getByRole("button", { name: "Gửi liên kết đặt lại" }).click()],
  ["reset password", "/reset-password", (page) => page.getByRole("button", { name: "Đặt lại mật khẩu" }).click()],
];

for (const [width, height] of [
  [1366, 768],
  [1440, 900],
]) {
  for (const [name, path, submitEmpty] of AUTH_FLOWS) {
    test(`${name} fits ${width}x${height}, errors included`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.route("**/api/**", (route) => route.abort("connectionrefused"));
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(await overflowY(page)).toBe(0);
      await submitEmpty(page);
      await expect(page.getByRole("alert").first()).toBeVisible();
      expect(await overflowY(page)).toBe(0);
    });
  }
}

test("a kanban card moves from the keyboard, without dragging", async ({ page }) => {
  await signIn(page, "Recruiter");
  const moves: unknown[] = [];
  const application = {
    id: APPLICATION_ID,
    jobId: JOB_ID,
    applicantId: "a1",
    applicantName: "Trần Thị Bình",
    status: "pending",
    createdAt: JOB.createdAt,
  };
  await page.route("**/api/jobs/recruiter**", (route) =>
    route.fulfill({ json: { items: [JOB], total: 1, page: 1, size: 100 } }),
  );
  await page.route("**/api/applications/status-flow", (route) =>
    route.fulfill({ json: { transitions: { pending: ["reviewed", "rejected"] } } }),
  );
  await page.route(
    (url) => url.pathname === `/api/applications/job/${JOB_ID}`,
    (route) => route.fulfill({ json: { items: [application], total: 1, page: 1, size: 50 } }),
  );
  await page.route(`**/api/applications/${APPLICATION_ID}/status`, (route) => {
    moves.push(route.request().postDataJSON());
    return route.fulfill({ json: {} });
  });
  await page.goto("/recruiter/candidates");

  await page.getByRole("button", { name: "Thao tác với Trần Thị Bình" }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "Mở hồ sơ ứng tuyển" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");

  await expect.poll(() => moves).toEqual([{ status: "reviewed" }]);
  await expect(page).toHaveURL(/\/recruiter\/candidates/);
});

test("home shows a signed-in candidate their latest applications first", async ({ page }) => {
  await signIn(page, "User");
  await page.route(
    (url) => url.pathname === "/api/applications/me",
    (route) =>
      route.fulfill({
        json: {
          items: [
            { id: APPLICATION_ID, jobId: JOB_ID, jobTitle: JOB.title, status: "reviewed", createdAt: JOB.createdAt },
          ],
          total: 1,
          page: 1,
          size: 3,
        },
      }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Đơn gần đây" })).toBeInViewport();
  await expect(page.getByRole("list", { name: "Đơn gần đây" }).getByRole("link", { name: JOB.title })).toBeVisible();
});

for (const path of ["/register", "/register-company"]) {
  test(`${path} asks for the password once, with a way to see it`, async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    await page.goto(path);
    await expect(page.locator('input[autocomplete="new-password"]')).toHaveCount(1);
    await page.getByLabel(/^Mật khẩu/).fill("Abcdefg1");
    await page.getByRole("button", { name: "Hiện mật khẩu" }).click();
    await expect(page.locator('input[autocomplete="new-password"]')).toHaveAttribute("type", "text");
  });
}

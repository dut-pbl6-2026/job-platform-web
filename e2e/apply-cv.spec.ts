import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

/** Applying with the CV made in the builder: GET /api/cv says what it holds, export renders what is sent. */

const JOB_ID = "55555555-5555-4555-8555-555555555555";

const JOB = {
  id: JOB_ID,
  title: "Lập trình viên React",
  description: "Phát triển giao diện web.",
  location: "Đà Nẵng",
  companyId: "33333333-3333-3333-3333-333333333333",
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

const EMPTY_CV = {
  schemaVersion: 1,
  locale: "vi",
  generatedAt: "2026-11-16T00:00:00Z",
  template: { code: "classic", name: "Classic", version: 1, styleJson: "{}" },
  sectionOrder: ["experience"],
  personal: { fullName: "Ứng viên thử" },
  sections: [] as unknown[],
  documentVersion: 1,
};

const FILLED_CV = {
  ...EMPTY_CV,
  sections: [
    {
      type: "experience",
      title: "Kinh nghiệm",
      items: [{ id: "e1", source: "profile", title: "Frontend", isCurrent: true, meta: {} }],
    },
  ],
};

const PDF_HEADERS = {
  "content-type": "application/pdf",
  "content-disposition": 'attachment; filename="cv-20261116.pdf"',
};

/** Candidate on the apply page. `exportStatus` other than 200 makes rendering fail. */
async function open(page: Page, cv: unknown, exportStatus = 200, size = 64) {
  const sent: string[] = [];
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "user@e2e.local", fullName: "Ứng viên thử", role: "User", isActive: true },
    }),
  );
  await page.route(`**/api/jobs/${JOB_ID}`, (route) => route.fulfill({ json: JOB }));
  await page.route(
    (url) => url.pathname === "/api/applications/me",
    (route) => route.fulfill({ json: { items: [], total: 0, page: 1, size: 100 } }),
  );
  await page.route(
    (url) => url.pathname === "/api/cv",
    (route) => route.fulfill({ json: cv }),
  );
  await page.route("**/api/cv/export*", (route) =>
    exportStatus === 200
      ? route.fulfill({
          headers: PDF_HEADERS,
          body: Buffer.concat([Buffer.from("%PDF-1.4 builder "), Buffer.alloc(size)]),
        })
      : route.fulfill({ status: exportStatus, json: { title: "Render failed" } }),
  );
  await page.route(
    (url) => url.pathname === "/api/applications",
    (route) => {
      sent.push(route.request().postData() ?? "");
      return route.fulfill({ status: 201, json: { id: "a1", jobId: JOB_ID, status: "pending" } });
    },
  );
  await page.goto(`/jobs/${JOB_ID}/apply`);
  return sent;
}

const source = (page: Page, name: "Từ trình tạo CV" | "Tải file lên") =>
  page.getByRole("button", { name, exact: true });
const next = (page: Page) => page.getByRole("button", { name: "Tiếp tục" });

test("a builder CV with content is preselected, previewed and attached", async ({ page }) => {
  const sent = await open(page, FILLED_CV);

  await expect(source(page, "Từ trình tạo CV")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("cv-20261116.pdf")).toBeVisible();
  await page.getByRole("button", { name: "Xem trước" }).click();
  await expect(page.getByRole("dialog", { name: "Xem trước CV" })).toBeVisible();
  await page.keyboard.press("Escape");

  await next(page).click();
  await expect(page.getByText("cv-20261116.pdf")).toBeVisible();
  await expect(page.getByText("Từ trình tạo CV")).toBeVisible();
  await page.getByRole("button", { name: "Gửi hồ sơ", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Đã gửi hồ sơ" })).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain('filename="cv-20261116.pdf"');
  expect(sent[0]).toContain("%PDF-1.4 builder");
});

test("an empty builder CV is never sent: upload is selected and the builder offers to create one", async ({ page }) => {
  let exports = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/cv/export")) exports += 1;
  });
  const sent = await open(page, EMPTY_CV);

  await expect(source(page, "Tải file lên")).toHaveAttribute("aria-pressed", "true");
  await source(page, "Từ trình tạo CV").click();
  await expect(page.getByText("CV trong trình tạo chưa có nội dung.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Tạo CV" })).toHaveAttribute("href", "/cv");
  await next(page).click();
  await expect(page.getByText("CV từ trình tạo chưa dùng được.")).toBeVisible();
  expect(exports).toBe(0);
  expect(sent).toHaveLength(0);
});

for (const [status, message] of [
  [422, "Không tạo được PDF từ CV này"],
  [503, "Chưa tạo được PDF lúc này"],
] as const) {
  test(`when rendering answers ${status}, uploading still works`, async ({ page }) => {
    await open(page, FILLED_CV, status);

    await expect(page.getByRole("alert")).toContainText(message);
    await source(page, "Tải file lên").click();
    await page
      .locator('input[type="file"]')
      .setInputFiles({ name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e") });
    await next(page).click();
    await expect(page.getByRole("button", { name: "Gửi hồ sơ", exact: true })).toBeVisible();
  });
}

test("a rendered CV over 5 MB is refused with the reason", async ({ page }) => {
  await open(page, FILLED_CV, 200, 5 * 1024 * 1024);

  await expect(page.getByRole("alert")).toContainText("lớn hơn 5 MB");
  await next(page).click();
  await expect(page.getByRole("heading", { name: "Xem lại trước khi gửi" })).toHaveCount(0);
});

test("editing the CV returns to the application as it was left", async ({ page }) => {
  await open(page, FILLED_CV);
  await page.getByLabel(/Thư xin việc/).fill("Chào anh chị.");
  await page.getByRole("link", { name: "Sửa CV" }).click();
  await expect(page).toHaveURL(/\/cv$/);

  await expect(page.getByText("Đang nộp hồ sơ: Lập trình viên React")).toBeVisible();
  await page.getByRole("button", { name: "Quay lại nộp hồ sơ" }).click();

  await expect(page).toHaveURL(new RegExp(`/jobs/${JOB_ID}/apply$`));
  await expect(page.getByLabel(/Thư xin việc/)).toHaveValue("Chào anh chị.");
});

for (const [width, height] of [
  [1366, 768],
  [1440, 900],
]) {
  test(`the builder CV step fits ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, FILLED_CV);
    await expect(page.getByText("cv-20261116.pdf")).toBeVisible();
    await expect(next(page)).toBeInViewport({ ratio: 1 });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollHeight - document.documentElement.clientHeight,
    );
    expect(overflow).toBe(0);
  });
}

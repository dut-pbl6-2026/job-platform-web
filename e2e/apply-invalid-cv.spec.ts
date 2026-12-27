import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

/**
 * app-svc checks the CV's content, not only its name. A refused file is named as the problem on the
 * file field, because sending the same file again can never work.
 */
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

const FAKE_PDF = { name: "cv-hong.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") };
const GOOD_PDF = { name: "cv.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 e2e") };
const UNREADABLE = "Nội dung file không đúng định dạng PDF, DOC hoặc DOCX. Hãy chọn file khác.";

/** Opens the form as a candidate; each POST takes the next answer. */
async function openForm(page: Page, answers: { status: number; json: Record<string, unknown> }[]) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "user@e2e.local", fullName: "Ứng viên thử", role: "User", isActive: true },
    }),
  );
  await page.route(`**/api/jobs/${JOB_ID}`, (route) => route.fulfill({ json: JOB }));
  const sent: string[] = [];
  await page.route("**/api/applications", (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    sent.push("POST");
    return route.fulfill(answers[sent.length - 1]);
  });
  await page.goto(`/jobs/${JOB_ID}/apply`);
  return sent;
}

async function send(page: Page) {
  await page.getByRole("button", { name: "Tiếp tục" }).click();
  await page.getByRole("button", { name: "Gửi hồ sơ", exact: true }).click();
}

test("a CV refused for its content is reported on the file field, and another file can be sent", async ({ page }) => {
  const sent = await openForm(page, [
    { status: 400, json: { errorCode: "INVALID_CV_FILE", message: "File content signature does not match." } },
    { status: 201, json: { id: "99999999-9999-4999-8999-999999999999", status: "pending" } },
  ]);
  await page.locator('input[type="file"]').setInputFiles(FAKE_PDF);
  await page.getByLabel("Thư xin việc").fill("Lời nhắn giữ lại.");
  await send(page);

  await expect(page.getByRole("alert").filter({ hasText: UNREADABLE })).toBeVisible();
  await expect(page.getByText("cv-hong.pdf")).toBeVisible();
  await expect(page.getByLabel("Thư xin việc")).toHaveValue("Lời nhắn giữ lại.");
  await expect(page.getByText("Vui lòng thử lại")).toHaveCount(0);

  await page.locator('input[type="file"]').setInputFiles(GOOD_PDF);
  await expect(page.getByText(UNREADABLE)).toHaveCount(0);
  await send(page);
  await expect(page.getByRole("heading", { name: "Đã gửi hồ sơ" })).toBeVisible();
  expect(sent).toHaveLength(2);
});

test("a refused file cannot be sent again unchanged", async ({ page }) => {
  const sent = await openForm(page, [{ status: 400, json: { errorCode: "INVALID_CV_FILE", message: "x" } }]);
  await page.locator('input[type="file"]').setInputFiles(FAKE_PDF);
  await send(page);
  await expect(page.getByText(UNREADABLE)).toBeVisible();

  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText(UNREADABLE)).toBeVisible();
  await expect(page.getByRole("button", { name: "Gửi hồ sơ", exact: true })).toHaveCount(0);
  expect(sent).toHaveLength(1);
});

test("a 400 without a code does not blame the file", async ({ page }) => {
  await openForm(page, [{ status: 400, json: { message: "bad request" } }]);
  await page.locator('input[type="file"]').setInputFiles(GOOD_PDF);
  await send(page);

  await expect(page.getByText("Gửi hồ sơ thất bại. Vui lòng thử lại.")).toBeVisible();
  await expect(page.getByText(UNREADABLE)).toHaveCount(0);
});

test("an empty file is refused before anything is sent", async ({ page }) => {
  const sent = await openForm(page, []);
  await page
    .locator('input[type="file"]')
    .setInputFiles({ name: "rong.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(0) });
  await page.getByRole("button", { name: "Tiếp tục" }).click();

  await expect(page.getByText("File không có nội dung. Hãy chọn file khác.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Gửi hồ sơ", exact: true })).toHaveCount(0);
  expect(sent).toHaveLength(0);
});

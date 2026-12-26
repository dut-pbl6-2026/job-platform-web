import { expect, test, type Page } from "@playwright/test";

/**
 * search-svc filters by category id only (api-conventions: `category=<categoryId UUID>`). The URL
 * carries the backend category name (`?category=IT`) and the page sends the id. The mocked search
 * below behaves like search-svc: a name, or any other value, matches nothing.
 */

const IT_ID = "11111111-1111-4111-8111-111111111111";
const CATEGORIES = [
  { id: IT_ID, name: "IT" },
  { id: "22222222-2222-4222-8222-222222222222", name: "Marketing" },
];
const IT_JOB_TITLE = "Kỹ sư phần mềm Java";

function searchItem() {
  return {
    id: "99999999-9999-4999-8999-999999999999",
    title: IT_JOB_TITLE,
    description: "Phát triển dịch vụ.",
    companyId: "33333333-3333-4333-8333-333333333333",
    companyName: "Công ty thử nghiệm",
    location: "Hà Nội",
    salaryMin: 20000000,
    salaryMax: 30000000,
    currency: "VND",
    categoryId: IT_ID,
    categoryName: "IT",
    employmentType: "FullTime",
    experienceLevel: "Mid",
    status: "Active",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
    skills: [],
  };
}

async function backend(page: Page, categories: () => Promise<void> = async () => {}) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.route("**/api/categories", async (route) => {
    await categories();
    await route.fulfill({ json: CATEGORIES });
  });
  const sent: (string | null)[] = [];
  await page.route(
    (url) => url.pathname === "/api/search/jobs",
    (route) => {
      const category = new URL(route.request().url()).searchParams.get("category");
      sent.push(category);
      const items = !category || category === IT_ID ? [searchItem()] : [];
      route.fulfill({ json: { items, total: items.length, page: 0, size: 20, totalPages: 1 } });
    },
  );
  return sent;
}

async function expectFilteredByIt(page: Page, sent: (string | null)[]) {
  await expect(page).toHaveURL(/\/jobs\?category=IT$/);
  await expect(page.locator("main").getByText(IT_JOB_TITLE).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Công nghệ Thông tin", pressed: true })).toBeVisible();
  await expect(page.getByRole("group", { name: "Bộ lọc đang bật" })).toContainText("Công nghệ Thông tin");
  // Only the id ever reaches search-svc.
  expect(sent.filter((c) => c !== null && c !== IT_ID)).toEqual([]);
  expect(sent).toContain(IT_ID);
}

test("the footer category link filters by the category", async ({ page }) => {
  const sent = await backend(page);
  await page.goto("/jobs");
  await page.getByRole("contentinfo").getByRole("link", { name: "Công nghệ Thông tin" }).click();
  await expectFilteredByIt(page, sent);
});

test("a home page category tile filters by the category", async ({ page }) => {
  const sent = await backend(page);
  await page.goto("/");
  await page
    .locator(".jp-home-cats")
    .getByRole("link", { name: /Công nghệ Thông tin/ })
    .click();
  await expectFilteredByIt(page, sent);
});

test("the category row puts the name in the URL and sends the id", async ({ page }) => {
  const sent = await backend(page);
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Công nghệ Thông tin" }).click();
  await expectFilteredByIt(page, sent);
});

test("an old link with the category id still works and shows the name", async ({ page }) => {
  const sent = await backend(page);
  await page.goto(`/jobs?category=${IT_ID}`);
  await expectFilteredByIt(page, sent);
});

test("a category name in another case works", async ({ page }) => {
  const sent = await backend(page);
  await page.goto("/jobs?category=it");
  await expectFilteredByIt(page, sent);
});

test("an unknown category says so and offers to drop the filter", async ({ page }) => {
  const sent = await backend(page);
  await page.goto("/jobs?category=abc");
  await expect(page.getByText("Không tìm thấy ngành nghề này.")).toBeVisible();
  expect(sent).toEqual([]);
  await page.getByRole("button", { name: "Bỏ lọc ngành nghề", exact: true }).click();
  await expect(page).toHaveURL(/\/jobs$/);
  await expect(page.locator("main").getByText(IT_JOB_TITLE).first()).toBeVisible();
});

test("the jobs wait for the categories instead of searching by the name", async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const sent = await backend(page, () => gate);
  await page.goto("/jobs?category=IT");
  await expect(page.getByRole("status", { name: "Đang tải bảng việc làm" })).toBeVisible();
  expect(sent).toEqual([]);
  release();
  await expectFilteredByIt(page, sent);
});

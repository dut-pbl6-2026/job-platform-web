import { expect, test, type Page } from "@playwright/test";

/**
 * search-svc compares the salary filter with VND amounts and has no currency parameter, so a USD
 * filter returned wrong jobs. The product serves Vietnam only: the filter is VND only.
 */

async function searchRequests(page: Page) {
  const urls: URL[] = [];
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.route("**/api/search/jobs**", (route) => {
    urls.push(new URL(route.request().url()));
    route.fulfill({ json: { items: [], total: 0, page: 0, size: 20, totalPages: 0 } });
  });
  return urls;
}

test("the salary filter offers no USD", async ({ page }) => {
  await searchRequests(page);
  await page.goto("/jobs");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

  await expect(page.getByRole("group", { name: "Đơn vị tiền" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "USD", exact: true })).toHaveCount(0);
  await expect(page.getByText("Trên $2.000")).toHaveCount(0);
});

test("an old link with a USD salary drops the amounts instead of reading them as đồng", async ({ page }) => {
  const urls = await searchRequests(page);
  await page.goto("/jobs?currency=USD&minSalary=2000&maxSalary=5000");

  await expect.poll(() => urls.length).toBeGreaterThan(0);
  const last = urls[urls.length - 1];
  expect(last.searchParams.get("minSalary")).toBeNull();
  expect(last.searchParams.get("maxSalary")).toBeNull();
  await expect(page.getByText("2.000", { exact: false })).toHaveCount(0);
});

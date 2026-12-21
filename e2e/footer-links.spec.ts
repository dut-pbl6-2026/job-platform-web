import { expect, test } from "@playwright/test";

/**
 * search-svc matches `location` as a phrase in the job's place ("Hà Nội"). No job says "Miền Bắc",
 * so region links returned nothing until search-svc gets a region filter: the footer must not offer
 * them. City links stay.
 */
test("the footer offers only location links the search API can serve", async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.goto("/");
  const footer = page.getByRole("contentinfo");

  await expect(footer.getByRole("link", { name: "Việc làm tại Hà Nội" })).toBeVisible();
  await expect(footer.getByRole("link", { name: "Việc làm tại TP. Hồ Chí Minh" })).toBeVisible();
  await expect(footer.getByRole("link", { name: "Việc làm tại Đà Nẵng" })).toBeVisible();
  await expect(footer.getByRole("link", { name: /Miền (Bắc|Trung|Nam)/ })).toHaveCount(0);
});

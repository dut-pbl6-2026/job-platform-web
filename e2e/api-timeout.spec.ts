import { expect, test } from "@playwright/test";

/**
 * A backend that accepts the connection and never answers must not leave the screen loading forever:
 * the request gives up after the client timeout and the page says the server took too long.
 */
test("a request the server never answers ends in a message, not an endless spinner", async ({ page }) => {
  test.setTimeout(75_000);
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.addInitScript(() => localStorage.setItem("accessToken", "e2e-token"));
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "user@e2e.local", fullName: "Ứng viên thử", role: "User", isActive: true },
    }),
  );
  // Never fulfilled: the server hangs.
  await page.route(
    (url) => url.pathname === "/api/interviews",
    () => {},
  );

  await page.goto("/interviews");

  await expect(
    page.getByText("Máy chủ phản hồi quá lâu nên chưa tải được lịch phỏng vấn.", { exact: false }),
  ).toBeVisible({ timeout: 45_000 });
});

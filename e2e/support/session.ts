import type { Page } from "@playwright/test";

/**
 * Starts every page signed in, as the app stores a session: the access token per tab in sessionStorage
 * and the "has a session" flag in localStorage. The refresh token is an HttpOnly cookie the page never
 * sees, so specs that need a refresh mock `/api/auth/refresh`.
 */
export async function seedSession(page: Page, accessToken = "e2e-token") {
  await page.addInitScript((token) => {
    sessionStorage.setItem("accessToken", token);
    localStorage.setItem("jp.session", "1");
  }, accessToken);
}

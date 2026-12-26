import type { Page, Request } from "@playwright/test";

/** auth-svc's HttpOnly access-token cookie in cookie mode (`X-Auth-Transport: cookie`). */
export const ACCESS_COOKIE = "__Host-jp_at";

/**
 * Starts every page signed in, as the app keeps a session: the access token in the HttpOnly cookie that
 * the browser sends and the page never reads, and the "has a session" flag in localStorage. The refresh
 * token is another HttpOnly cookie on /api/auth; specs that need a refresh mock `/api/auth/refresh`.
 */
export async function seedSession(page: Page, accessToken = "e2e-token") {
  await page.context().addCookies([
    {
      name: ACCESS_COOKIE,
      value: accessToken,
      domain: "localhost",
      path: "/",
      secure: true,
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  await page.addInitScript(() => {
    if (!localStorage.getItem("jp.session")) localStorage.setItem("jp.session", "e2e-session");
  });
}

/** The access token a mocked endpoint received, read from the cookie the browser sent. */
export function accessTokenOf(request: Request): string | null {
  const cookie = request.headers().cookie ?? "";
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${ACCESS_COOKIE}=([^;]*)`));
  return match ? match[1] : null;
}

/** The Set-Cookie header a mocked login or refresh answers with, as auth-svc does in cookie mode. */
export function accessCookieHeader(accessToken: string) {
  return { "set-cookie": `${ACCESS_COOKIE}=${accessToken}; Path=/; Secure; HttpOnly; SameSite=Strict` };
}

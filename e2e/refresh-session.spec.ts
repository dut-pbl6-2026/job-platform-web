import { expect, test, type Page, type Request } from "@playwright/test";
import { seedSession } from "./support/session";

/**
 * Session and token refresh (src/lib/api.ts). The refresh token is an HttpOnly cookie set by auth-svc
 * (`X-Auth-Transport: cookie`), so the page never holds it: the access token is kept per tab in
 * sessionStorage and the "has a session" flag in localStorage. Only a rejected refresh (401/403) ends
 * the session. Most cases use /verify-email without a token: it makes no data request, so /auth/me is
 * the only 401 in flight.
 */

const ME = {
  id: "e2e-user",
  email: "user@e2e.local",
  fullName: "Người dùng thử",
  role: "User",
  isActive: true,
};

/** /auth/me accepts only the new access token; the old one gets 401 and forces a refresh. */
async function mockMe(page: Page) {
  const authHeaders: string[] = [];
  await page.route("**/api/auth/me", (route) => {
    const auth = route.request().headers().authorization ?? "";
    authHeaders.push(auth);
    if (auth === "Bearer new-access") route.fulfill({ json: ME });
    else route.fulfill({ status: 401, json: { message: "expired" } });
  });
  return authHeaders;
}

function stored(page: Page) {
  return page.evaluate(() => ({
    access: sessionStorage.getItem("accessToken"),
    session: localStorage.getItem("jp.session"),
    legacyAccess: localStorage.getItem("accessToken"),
    legacyRefresh: localStorage.getItem("refreshToken"),
  }));
}

/** A refresh request as the cookie flow sends it: the opt-in header and no token of its own. */
function expectCookieRefresh(request: Request) {
  expect(request.headers()["x-auth-transport"]).toBe("cookie");
  expect(request.postData() ?? "").toBe("");
}

test.describe("refresh failures", () => {
  test("429 on refresh keeps the session and the original request is retried after it succeeds", async ({ page }) => {
    await seedSession(page, "old-access");
    const authHeaders = await mockMe(page);
    const refreshes: Request[] = [];
    await page.route("**/api/auth/refresh", (route) => {
      refreshes.push(route.request());
      if (refreshes.length === 1) {
        route.fulfill({ status: 429, headers: { "Retry-After": "0" }, json: { message: "rate limited" } });
      } else {
        route.fulfill({ json: { accessToken: "new-access", refreshToken: null } });
      }
    });

    await page.goto("/verify-email");

    await expect.poll(() => authHeaders.includes("Bearer new-access")).toBe(true);
    expect(refreshes).toHaveLength(2);
    expectCookieRefresh(refreshes[1]);
    expect(authHeaders[0]).toBe("Bearer old-access");
    expect(await stored(page)).toEqual({ access: "new-access", session: "1", legacyAccess: null, legacyRefresh: null });
  });

  test("429 that never clears keeps the session", async ({ page }) => {
    await seedSession(page, "old-access");
    await mockMe(page);
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ status: 429, headers: { "Retry-After": "0" }, json: { message: "rate limited" } });
    });

    await page.goto("/verify-email");

    await expect.poll(() => refreshCalls).toBe(3);
    expect(await stored(page)).toMatchObject({ access: "old-access", session: "1" });
  });

  test("401 on refresh ends the session and clears what the page stored", async ({ page }) => {
    await seedSession(page, "old-access");
    await mockMe(page);
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ status: 401, json: { message: "invalid refresh token" } });
    });

    await page.goto("/verify-email");

    await expect.poll(() => refreshCalls).toBe(1);
    await expect.poll(async () => (await stored(page)).session).toBeNull();
    expect((await stored(page)).access).toBeNull();
  });
});

test.describe("refresh token kept out of page storage", () => {
  test("login asks for the cookie and stores no refresh token the page can read", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    const logins: Request[] = [];
    await page.route("**/api/auth/login", (route) => {
      logins.push(route.request());
      route.fulfill({ json: { accessToken: "new-access", refreshToken: null, user: ME } });
    });
    await mockMe(page);

    await page.goto("/login");
    await page.getByLabel("Email").fill(ME.email);
    await page.locator("#login-pwd").fill("SecureP@ss123");
    await page.getByRole("button", { name: "Đăng nhập" }).click();

    await expect(page.getByRole("button", { name: `Tài khoản của ${ME.fullName}` })).toBeVisible();
    expect(logins[0].headers()["x-auth-transport"]).toBe("cookie");
    expect(await stored(page)).toEqual({ access: "new-access", session: "1", legacyAccess: null, legacyRefresh: null });
    const keys = await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)]);
    expect(keys.some((key) => /refresh/i.test(key))).toBe(false);
  });

  test("a new tab of a signed-in browser refreshes once through the cookie", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("jp.session", "1"));
    await mockMe(page);
    const refreshes: Request[] = [];
    await page.route("**/api/auth/refresh", (route) => {
      refreshes.push(route.request());
      route.fulfill({ json: { accessToken: "new-access", refreshToken: null } });
    });

    await page.goto("/verify-email");

    await expect.poll(async () => (await stored(page)).access).toBe("new-access");
    expect(refreshes).toHaveLength(1);
    expectCookieRefresh(refreshes[0]);
  });

  test("a reload keeps the tab's access token and does not refresh", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    await mockMe(page);
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ json: { accessToken: "new-access", refreshToken: null } });
    });
    await page.goto("/verify-email");
    await page.evaluate(() => {
      sessionStorage.setItem("accessToken", "new-access");
      localStorage.setItem("jp.session", "1");
    });

    await page.reload();

    await expect.poll(async () => (await stored(page)).access).toBe("new-access");
    expect(refreshCalls).toBe(0);
  });

  test("a guest never calls refresh", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ status: 401, json: {} });
    });

    await page.goto("/jobs");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    expect(refreshCalls).toBe(0);
  });

  test("a session from an older build moves into the cookie and leaves localStorage", async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("accessToken", "legacy-access");
      localStorage.setItem("refreshToken", "legacy-refresh");
    });
    await mockMe(page);
    const refreshes: Request[] = [];
    await page.route("**/api/auth/refresh", (route) => {
      refreshes.push(route.request());
      route.fulfill({ json: { accessToken: "new-access", refreshToken: null } });
    });

    await page.goto("/verify-email");

    await expect.poll(async () => (await stored(page)).access).toBe("new-access");
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0].headers()["x-auth-transport"]).toBe("cookie");
    expect(refreshes[0].postDataJSON()).toEqual({ refreshToken: "legacy-refresh" });
    expect(await stored(page)).toEqual({ access: "new-access", session: "1", legacyAccess: null, legacyRefresh: null });
  });

  test("logout asks auth-svc to revoke the cookie and sends no token", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    await seedSession(page, "new-access");
    await mockMe(page);
    const logouts: Request[] = [];
    await page.route("**/api/auth/logout", (route) => {
      logouts.push(route.request());
      route.fulfill({ status: 204, body: "" });
    });

    await page.goto("/jobs");
    await page.getByRole("button", { name: `Tài khoản của ${ME.fullName}` }).click();
    await page.getByRole("menuitem", { name: "Đăng xuất" }).click();

    await expect.poll(() => logouts.length).toBe(1);
    expect(logouts[0].headers()["x-auth-transport"]).toBe("cookie");
    expect(logouts[0].headers().authorization).toBe("Bearer new-access");
    expect(logouts[0].postData() ?? "").toBe("");
    await expect.poll(async () => (await stored(page)).session).toBeNull();
  });
});

test.describe("session ended while signed in", () => {
  test("a rejected refresh shows the login form and signing in returns to the page", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    await seedSession(page, "old-access");
    // /auth/me accepts the old token once (the session looks fine on load); the interview list then
    // gets 401 and the refresh is rejected, as when the refresh token was revoked elsewhere.
    await page.route("**/api/auth/me", (route) => {
      const auth = route.request().headers().authorization ?? "";
      if (auth === "Bearer old-access" || auth === "Bearer new-access") route.fulfill({ json: ME });
      else route.fulfill({ status: 401, json: {} });
    });
    await page.route(
      (url) => url.pathname === "/api/interviews",
      (route) => {
        const auth = route.request().headers().authorization ?? "";
        if (auth === "Bearer new-access") route.fulfill({ json: [] });
        else route.fulfill({ status: 401, json: {} });
      },
    );
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ status: 401, json: { message: "invalid refresh token" } });
    });
    await page.route("**/api/auth/login", (route) =>
      route.fulfill({ json: { accessToken: "new-access", refreshToken: null, user: ME } }),
    );

    await page.goto("/interviews");

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByText("Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại.")).toHaveCount(1);
    expect(refreshCalls).toBe(1);

    await page.getByLabel("Email").fill(ME.email);
    await page.locator("#login-pwd").fill("SecureP@ss123");
    await page.getByRole("button", { name: "Đăng nhập" }).click();
    await expect(page).toHaveURL(/\/interviews$/);
  });
});

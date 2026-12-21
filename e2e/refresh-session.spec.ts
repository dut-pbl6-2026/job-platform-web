import { expect, test, type Page, type Request } from "@playwright/test";
import { accessCookieHeader, accessTokenOf, seedSession } from "./support/session";

/**
 * Session and token refresh (src/lib/api.ts). In cookie mode (`X-Auth-Transport: cookie`) auth-svc sets
 * both tokens as HttpOnly cookies and leaves them out of the body, so no token is visible to the page:
 * it keeps only a "has a session" flag and a generation in localStorage. Only a rejected refresh
 * (401/403) ends the session. Most cases use /verify-email without a token: it makes no data request,
 * so /auth/me is the only 401 in flight.
 */

const ME = {
  id: "e2e-user",
  email: "user@e2e.local",
  fullName: "Người dùng thử",
  role: "User",
  isActive: true,
};

/**
 * /auth/me accepts only the new access cookie; the old one (or none) gets 401 and forces a refresh.
 * `everyTab` mocks it for the whole browser context (page routes would win over it otherwise).
 */
async function mockMe(page: Page, everyTab = false) {
  const tokens: (string | null)[] = [];
  const target = everyTab ? page.context() : page;
  await target.route("**/api/auth/me", (route) => {
    const token = accessTokenOf(route.request());
    tokens.push(token);
    if (token === "new-access") route.fulfill({ json: ME });
    else route.fulfill({ status: 401, json: { message: "expired" } });
  });
  return tokens;
}

/** A successful cookie-mode refresh: the new access token arrives as a cookie, the body holds none. */
function refreshed() {
  return { headers: accessCookieHeader("new-access"), json: { accessToken: null, refreshToken: null, user: ME } };
}

/** What the page could read: storage keys and values, and the cookies scripts can see. */
function readable(page: Page) {
  return page.evaluate(() => ({
    session: localStorage.getItem("jp.session"),
    keys: [...Object.keys(localStorage), ...Object.keys(sessionStorage)],
    values: [...Object.values(localStorage), ...Object.values(sessionStorage)],
    cookies: document.cookie,
  }));
}

/** Nothing the page can read holds a token. */
async function expectNoTokenReadable(page: Page) {
  const state = await readable(page);
  expect(state.keys.filter((key) => /token/i.test(key))).toEqual([]);
  expect(state.values.filter((value) => /access|refresh/.test(value))).toEqual([]);
  expect(state.cookies).not.toContain("jp_at");
}

/** A refresh request as the cookie flow sends it: the opt-in header and no token of its own. */
function expectCookieRefresh(request: Request) {
  expect(request.headers()["x-auth-transport"]).toBe("cookie");
  expect(request.postData() ?? "").toBe("");
}

test.describe("refresh failures", () => {
  test("429 on refresh keeps the session and the original request is retried after it succeeds", async ({ page }) => {
    await seedSession(page, "old-access");
    const tokens = await mockMe(page);
    const refreshes: Request[] = [];
    await page.route("**/api/auth/refresh", (route) => {
      refreshes.push(route.request());
      if (refreshes.length === 1) {
        route.fulfill({ status: 429, headers: { "Retry-After": "0" }, json: { message: "rate limited" } });
      } else {
        route.fulfill(refreshed());
      }
    });

    await page.goto("/verify-email");

    await expect.poll(() => tokens.includes("new-access")).toBe(true);
    expect(tokens[0]).toBe("old-access");
    expect(refreshes).toHaveLength(2);
    expectCookieRefresh(refreshes[1]);
    expect((await readable(page)).session).not.toBeNull();
    await expectNoTokenReadable(page);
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
    expect((await readable(page)).session).not.toBeNull();
  });

  test("401 on refresh ends the session", async ({ page }) => {
    await seedSession(page, "old-access");
    await mockMe(page);
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ status: 401, json: { message: "invalid refresh token" } });
    });

    await page.goto("/verify-email");

    await expect.poll(() => refreshCalls).toBe(1);
    await expect.poll(async () => (await readable(page)).session).toBeNull();
  });
});

test.describe("tokens kept out of the page", () => {
  test("login asks for cookie mode and leaves no token the page can read", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    const logins: Request[] = [];
    await page.route("**/api/auth/login", (route) => {
      logins.push(route.request());
      route.fulfill(refreshed());
    });
    await mockMe(page);

    await page.goto("/login");
    await page.getByLabel("Email").fill(ME.email);
    await page.locator("#login-pwd").fill("SecureP@ss123");
    await page.getByRole("button", { name: "Đăng nhập" }).click();

    await expect(page.getByRole("button", { name: `Tài khoản của ${ME.fullName}` })).toBeVisible();
    expect(logins[0].headers()["x-auth-transport"]).toBe("cookie");
    expect((await readable(page)).session).not.toBeNull();
    await expectNoTokenReadable(page);
  });

  test("every API request asks for cookie mode and sends no Authorization header", async ({ page }) => {
    await seedSession(page, "new-access");
    await mockMe(page);
    const searches: Request[] = [];
    await page.route("**/api/search/jobs**", (route) => {
      searches.push(route.request());
      route.fulfill({ json: { items: [], total: 0, page: 0, size: 20 } });
    });

    await page.goto("/jobs");

    await expect.poll(() => searches.length).toBeGreaterThan(0);
    expect(searches[0].headers()["x-auth-transport"]).toBe("cookie");
    expect(searches[0].headers().authorization).toBeUndefined();
    expect(accessTokenOf(searches[0])).toBe("new-access");
  });

  test("a browser with a session but an expired access cookie refreshes once", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("jp.session", "e2e-session"));
    const tokens = await mockMe(page);
    const refreshes: Request[] = [];
    await page.route("**/api/auth/refresh", (route) => {
      refreshes.push(route.request());
      route.fulfill(refreshed());
    });

    await page.goto("/verify-email");

    await expect.poll(() => tokens.includes("new-access")).toBe(true);
    expect(refreshes).toHaveLength(1);
    expectCookieRefresh(refreshes[0]);
  });

  test("two tabs that hit an expired access cookie together refresh once", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("jp.session", "e2e-session"));
    const tokens = await mockMe(page, true);
    let refreshCalls = 0;
    await page.context().route("**/api/auth/refresh", async (route) => {
      refreshCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.fulfill(refreshed());
    });
    const second = await page.context().newPage();

    await Promise.all([page.goto("/verify-email"), second.goto("/verify-email")]);

    await expect.poll(() => tokens.filter((token) => token === "new-access").length).toBeGreaterThanOrEqual(2);
    expect(refreshCalls).toBe(1);
  });

  test("a reload keeps the session without a refresh", async ({ page }) => {
    await seedSession(page, "new-access");
    const tokens = await mockMe(page);
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill(refreshed());
    });
    await page.goto("/verify-email");
    await expect.poll(() => tokens.length).toBeGreaterThan(0);

    await page.reload();

    await expect.poll(() => tokens.length).toBeGreaterThan(1);
    expect(tokens.every((token) => token === "new-access")).toBe(true);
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

  test("a session from an older build moves into the cookies and leaves localStorage", async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("accessToken", "legacy-access");
      localStorage.setItem("refreshToken", "legacy-refresh");
    });
    const tokens = await mockMe(page);
    const refreshes: Request[] = [];
    await page.route("**/api/auth/refresh", (route) => {
      refreshes.push(route.request());
      route.fulfill(refreshed());
    });

    await page.goto("/verify-email");

    await expect.poll(() => tokens.includes("new-access")).toBe(true);
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0].headers()["x-auth-transport"]).toBe("cookie");
    expect(refreshes[0].postDataJSON()).toEqual({ refreshToken: "legacy-refresh" });
    await page.evaluate(() => sessionStorage.removeItem("seeded"));
    expect((await readable(page)).session).not.toBeNull();
    await expectNoTokenReadable(page);
  });

  test("logout asks auth-svc to revoke the cookies and sends no token", async ({ page }) => {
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
    expect(logouts[0].headers().authorization).toBeUndefined();
    expect(accessTokenOf(logouts[0])).toBe("new-access");
    expect(logouts[0].postData() ?? "").toBe("");
    await expect.poll(async () => (await readable(page)).session).toBeNull();
  });
});

test.describe("session ended while signed in", () => {
  test("a rejected refresh shows the login form and signing in returns to the page", async ({ page }) => {
    await page.route("**/api/**", (route) => route.abort("connectionrefused"));
    await seedSession(page, "old-access");
    // /auth/me accepts the old cookie (the session looks fine on load); the interview list then gets 401
    // and the refresh is rejected, as when the refresh token was revoked elsewhere.
    await page.route("**/api/auth/me", (route) => {
      const token = accessTokenOf(route.request());
      if (token === "old-access" || token === "new-access") route.fulfill({ json: ME });
      else route.fulfill({ status: 401, json: {} });
    });
    await page.route(
      (url) => url.pathname === "/api/interviews",
      (route) => {
        if (accessTokenOf(route.request()) === "new-access") route.fulfill({ json: [] });
        else route.fulfill({ status: 401, json: {} });
      },
    );
    let refreshCalls = 0;
    await page.route("**/api/auth/refresh", (route) => {
      refreshCalls += 1;
      route.fulfill({ status: 401, json: { message: "invalid refresh token" } });
    });
    await page.route("**/api/auth/login", (route) => route.fulfill(refreshed()));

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

import { expect, test, type Page } from "@playwright/test";
import { accessCookieHeader, accessTokenOf } from "./support/session";

/**
 * Two people on one browser tab: Alice signs out, Bob signs in. Nothing Alice loaded may show on
 * Bob's screens. The interview list is cached for 30 seconds, so a cache that survives the logout
 * shows Alice's interview to Bob without any request.
 */

const PEOPLE = {
  alice: { token: "alice-access", email: "alice@e2e.local", fullName: "Alice Nguyễn", job: "Phỏng vấn của Alice" },
  bob: { token: "bob-access", email: "bob@e2e.local", fullName: "Bob Trần", job: "Phỏng vấn của Bob" },
} as const;

type Person = keyof typeof PEOPLE;

/** Who the access cookie belongs to. Logout clears it, as auth-svc does. */
function personFor(accessToken: string | null): Person | null {
  if (accessToken === PEOPLE.alice.token) return "alice";
  if (accessToken === PEOPLE.bob.token) return "bob";
  return null;
}

function interviewOf(person: Person) {
  const starts = new Date(Date.now() + 60 * 60_000);
  return {
    id: `interview-${person}`,
    applicationId: `application-${person}`,
    jobId: `job-${person}`,
    jobTitle: PEOPLE[person].job,
    startsAtUtc: starts.toISOString(),
    endsAtUtc: new Date(starts.getTime() + 45 * 60_000).toISOString(),
    durationMinutes: 45,
    mode: "online",
    status: "scheduled",
  };
}

async function backend(page: Page, holdBobsInterviews: Promise<void>) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.route("**/api/auth/login", (route) => {
    const { email } = route.request().postDataJSON() as { email: string };
    const person: Person = email === PEOPLE.alice.email ? "alice" : "bob";
    route.fulfill({
      headers: accessCookieHeader(PEOPLE[person].token),
      json: {
        accessToken: null,
        refreshToken: null,
        user: { id: person, email, fullName: PEOPLE[person].fullName, role: "User" },
      },
    });
  });
  await page.route("**/api/auth/me", (route) => {
    const person = personFor(accessTokenOf(route.request()));
    if (!person) return route.fulfill({ status: 401, json: {} });
    return route.fulfill({
      json: {
        id: person,
        email: PEOPLE[person].email,
        fullName: PEOPLE[person].fullName,
        role: "User",
        isActive: true,
      },
    });
  });
  await page.route("**/api/auth/logout", (route) =>
    route.fulfill({
      status: 204,
      headers: { "set-cookie": "__Host-jp_at=; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=0" },
      body: "",
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/interviews",
    async (route) => {
      const person = personFor(accessTokenOf(route.request()));
      if (!person) return route.fulfill({ status: 401, json: {} });
      if (person === "bob") await holdBobsInterviews;
      return route.fulfill({ json: [interviewOf(person)] });
    },
  );
}

async function signIn(page: Page, person: Person) {
  await page.getByLabel("Email").fill(PEOPLE[person].email);
  await page.locator("#login-pwd").fill("SecureP@ss123");
  await page.getByRole("button", { name: "Đăng nhập" }).click();
}

/** Client-side navigation: a full page load would drop the in-memory cache and hide the bug. */
async function navigateInApp(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState({}, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test("after Alice signs out, Bob never sees Alice's interviews", async ({ page }) => {
  let releaseBob = () => {};
  const bobsInterviews = new Promise<void>((resolve) => {
    releaseBob = resolve;
  });
  await backend(page, bobsInterviews);

  await page.goto("/interviews");
  await signIn(page, "alice");
  await expect(page).toHaveURL(/\/interviews$/);
  await expect(page.getByText(PEOPLE.alice.job).filter({ visible: true }).first()).toBeVisible();

  await page.getByRole("button", { name: `Tài khoản của ${PEOPLE.alice.fullName}` }).click();
  await page.getByRole("menuitem", { name: "Đăng xuất" }).click();

  await navigateInApp(page, "/login");
  await signIn(page, "bob");
  await expect(page.getByRole("button", { name: `Tài khoản của ${PEOPLE.bob.fullName}` })).toBeVisible();
  await navigateInApp(page, "/interviews");

  // While Bob's own list is still loading, nothing of Alice's may be on screen.
  await expect(page).toHaveURL(/\/interviews$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.getByText(PEOPLE.alice.job).count()).toBe(0);

  releaseBob();
  await expect(page.getByText(PEOPLE.bob.job).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByText(PEOPLE.alice.job)).toHaveCount(0);
});

import { expect, test, type Page } from "@playwright/test";

/**
 * The signed-in shell polls the 20 newest jobs every 30 s and announces new ones. A job deleted from
 * that window lets an old job slide in; it is not new and must not be announced.
 */

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date("2026-12-24T03:00:00Z").getTime();

function job(n: number, createdAt: number) {
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    title: `Tin số ${n}`,
    companyName: "Công ty thử",
    location: "Đà Nẵng",
    createdAt: new Date(createdAt).toISOString(),
    status: "active",
  };
}

// Jobs 1..21, job 1 the newest; the poll sees 1..20.
const catalogue = Array.from({ length: 21 }, (_, i) => job(i + 1, NOW - (i + 1) * DAY));

async function signedInWithJobs(page: Page) {
  let items = catalogue.slice(0, 20);
  await page.clock.install({ time: NOW });
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await page.addInitScript(() => localStorage.setItem("accessToken", "e2e-token"));
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: { id: "e2e-User", email: "user@e2e.local", fullName: "Ứng viên thử", role: "User", isActive: true },
    }),
  );
  await page.route("**/api/search/jobs**", (route) =>
    route.fulfill({ json: { items, total: items.length, page: 0, size: 20, totalPages: 1 } }),
  );
  // The first poll only records what exists; wait for it before moving the clock.
  const firstPoll = page.waitForResponse((r) => r.url().includes("/api/search/jobs") && r.url().includes("size=20"));
  await page.goto("/profile");
  await firstPoll;
  await page.clock.runFor(1000);
  return {
    set(next: typeof items) {
      items = next;
    },
  };
}

test("deleting a job does not announce the older job that slides into the window", async ({ page }) => {
  const feed = await signedInWithJobs(page);

  // Job 5 is deleted; job 21, posted three weeks ago, moves up.
  feed.set([...catalogue.slice(0, 4), ...catalogue.slice(5, 21)]);
  await page.clock.runFor(31_000);

  await expect(page.getByText("Tin số 21")).toHaveCount(0);
});

test("a job posted after the last one seen is announced", async ({ page }) => {
  const feed = await signedInWithJobs(page);

  feed.set([job(99, NOW + 60_000), ...catalogue.slice(0, 19)]);
  await page.clock.runFor(31_000);

  await expect(page.getByText("Tin số 99")).toBeVisible();
});

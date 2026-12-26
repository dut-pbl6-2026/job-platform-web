import { expect, test, type Page } from "@playwright/test";
import { seedSession } from "./support/session";

const JOB_ID = "55555555-5555-4555-8555-555555555555";
const OTHER_ID = "77777777-7777-4777-8777-777777777777";
const COMPANY_ID = "33333333-3333-3333-3333-333333333333";

const JOB = {
  id: JOB_ID,
  title: "Lập trình viên React",
  description: "Phát triển giao diện web.",
  location: "Hà Nội",
  companyId: COMPANY_ID,
  companyName: "Công ty thử nghiệm",
  categoryId: "",
  employmentType: "FullTime",
  experienceLevel: "Mid",
  salaryMin: 10000000,
  salaryMax: 20000000,
  salaryCurrency: "VND",
  status: "active",
  createdAt: "2026-11-16T00:00:00Z",
  updatedAt: "2026-11-16T00:00:00Z",
};

function searchDocument(id: string, title: string) {
  return {
    id,
    title,
    description: JOB.description,
    companyId: COMPANY_ID,
    companyName: JOB.companyName,
    location: JOB.location,
    salaryMin: JOB.salaryMin,
    salaryMax: JOB.salaryMax,
    currency: "VND",
    categoryId: null,
    categoryName: null,
    employmentType: "FullTime",
    experienceLevel: "Mid",
    status: "Active",
    createdAt: JOB.createdAt,
    updatedAt: JOB.updatedAt,
    skills: [],
  };
}

async function signInAsRecruiter(page: Page) {
  await page.route("**/api/**", (route) => route.abort("connectionrefused"));
  await seedSession(page);
  await page.route("**/api/auth/me", (route) =>
    route.fulfill({
      json: {
        id: "e2e-Recruiter",
        email: "recruiter@e2e.local",
        fullName: "Nhà tuyển dụng thử",
        role: "Recruiter",
        isActive: true,
        companyId: COMPANY_ID,
      },
    }),
  );
}

/** Client-side navigation, so the query cache survives (page.goto would reload the app). */
async function navigate(page: Page, path: string) {
  await page.evaluate((to) => {
    window.history.pushState({}, "", to);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

test("a job the recruiter removes leaves the cached search results at once", async ({ page }) => {
  await signInAsRecruiter(page);

  // search-svc learns of the delete through Kafka a few seconds later: until then it still returns the job.
  await page.route("**/api/search/jobs**", (route) =>
    route.fulfill({
      json: {
        items: [searchDocument(JOB_ID, JOB.title), searchDocument(OTHER_ID, "Kế toán tổng hợp")],
        total: 2,
        page: 0,
        size: 20,
        totalPages: 1,
      },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/jobs/recruiter",
    (route) => route.fulfill({ json: { items: [JOB], total: 1, page: 1, size: 10, totalPages: 1 } }),
  );
  const deletes: string[] = [];
  await page.route(`**/api/jobs/${JOB_ID}`, (route) => {
    if (route.request().method() === "DELETE") {
      deletes.push(JOB_ID);
      route.fulfill({ status: 204, body: "" });
      return;
    }
    route.fulfill({ json: JOB });
  });

  await page.goto("/jobs");
  const board = page.locator("main");
  await expect(board.getByText(JOB.title).first()).toBeVisible();
  await expect(board.getByText("Kế toán tổng hợp").first()).toBeVisible();

  await navigate(page, "/recruiter/jobs");
  await page
    .getByRole("button", { name: /^Thao tác với / })
    .first()
    .click();
  await page.getByRole("menuitem", { name: "Gỡ tin" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Gỡ tin" }).click();
  await expect.poll(() => deletes).toEqual([JOB_ID]);

  await navigate(page, "/jobs");
  await expect(board.getByText("Kế toán tổng hợp").first()).toBeVisible();
  await expect(board.getByText(JOB.title)).toHaveCount(0);
});

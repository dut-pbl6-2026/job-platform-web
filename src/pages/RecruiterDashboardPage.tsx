import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import {
  ActivityBars,
  Alert,
  ButtonLink,
  Donut,
  EmptyState,
  Icon,
  Panel,
  SkeletonRows,
  StatusMark,
  cx,
} from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchApplicationsByJob } from "../lib/applicationsApi";
import { fetchMyCompany } from "../lib/companyApi";
import { formatDate } from "../lib/dates";
import { loadErrorMessage } from "../lib/http";
import { companyInitials, fetchRecruiterJobs, type RecruiterJobStatus } from "../lib/jobsApi";
import { jobStatusLabel } from "../lib/labels";
import { safeHttpUrl } from "../lib/safeUrl";
import { KNOWN_APPLICATION_STATUSES, STATUS_LABEL, type ApplicationStatus } from "../types/application";

const COUNT_TILES: {
  status: RecruiterJobStatus;
  labelKey: "recruiter.dashboard.tiles.active" | "recruiter.dashboard.tiles.closed";
  subKey: "recruiter.dashboard.tiles.activeSub" | "recruiter.dashboard.tiles.closedSub";
  icon: "briefcase" | "checkCircle";
  tone: "is-open" | "is-closed";
}[] = [
  {
    status: "Active",
    labelKey: "recruiter.dashboard.tiles.active",
    subKey: "recruiter.dashboard.tiles.activeSub",
    icon: "briefcase",
    tone: "is-open",
  },
  {
    status: "Closed",
    labelKey: "recruiter.dashboard.tiles.closed",
    subKey: "recruiter.dashboard.tiles.closedSub",
    icon: "checkCircle",
    tone: "is-closed",
  },
];

const STATUS_COLORS: Record<ApplicationStatus, string> = {
  pending: "var(--c-amber)",
  reviewed: "var(--c-navy)",
  shortlisted: "var(--c-navy-line)",
  accepted: "var(--c-success)",
  rejected: "var(--c-danger)",
  cancelled: "var(--c-muted)",
};

/** How many jobs the dashboard reads applications for (KPI, status mix and seven-day activity). */
const TRACKED_JOBS = 30;
/** How many recent jobs the list and the per-job chart show. */
const RECENT_JOBS = 8;

/**
 * The recruiter overview: four headline numbers, the recent jobs with their applicant counts, quick
 * links and the company card, then the three charts (status mix, seven-day activity, applications per
 * job). Everything comes from the existing job and application endpoints; no table, no invented figures.
 */
export default function RecruiterDashboardPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  useDocumentTitle(t("recruiter.documentTitles.dashboard"));

  const counts = useQueries({
    queries: COUNT_TILES.map((tile) => ({
      queryKey: ["recruiter", "jobs", "count", tile.status],
      queryFn: () => fetchRecruiterJobs({ page: 1, size: 1, status: tile.status }),
      staleTime: 0,
    })),
  });
  const recent = useQuery({
    queryKey: ["recruiter", "jobs", "recent"],
    queryFn: () => fetchRecruiterJobs({ page: 1, size: 50 }),
    staleTime: 0,
  });
  const company = useQuery({
    queryKey: ["company", "mine", user?.id],
    queryFn: () => fetchMyCompany(user?.companyId),
    staleTime: 5 * 60_000,
  });

  const jobs = recent.data?.items ?? [];
  const trackedJobs = jobs.slice(0, TRACKED_JOBS);
  const recentJobs = jobs.slice(0, RECENT_JOBS);
  const applicants = useQueries({
    queries: trackedJobs.map((job) => ({
      queryKey: ["recruiter", "applications", "list", job.id],
      queryFn: () => fetchApplicationsByJob(job.id, { page: 1, size: 100 }),
      staleTime: 0,
    })),
  });

  const countError = counts.find((q) => q.isError);
  const totalJobs = counts[0].data && counts[1].data ? counts[0].data.total + counts[1].data.total : null;

  const appStat = new Map(trackedJobs.map((job, index) => [job.id, applicants[index]]));
  const applications = applicants.flatMap((a) => a.data?.items ?? []);
  const appsLoading = applicants.some((a) => a.isPending) || recent.isPending;
  const appsFailed = applicants.some((a) => a.isError) || recent.isError;
  const totalApplications =
    appsFailed || appsLoading
      ? null
      : trackedJobs.reduce((sum, job) => sum + (appStat.get(job.id)?.data?.total ?? 0), 0);

  const statusCounts = KNOWN_APPLICATION_STATUSES.reduce<Record<ApplicationStatus, number>>(
    (acc, status) => {
      acc[status] = applications.filter((a) => a.status === status).length;
      return acc;
    },
    { pending: 0, reviewed: 0, shortlisted: 0, accepted: 0, rejected: 0, cancelled: 0 },
  );
  const statusTotal = applications.length;

  const chartJobs = recentJobs
    .map((job) => ({ job, count: appStat.get(job.id)?.data?.total ?? 0 }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const maxChart = Math.max(1, ...chartJobs.map((entry) => entry.count));
  const hasApplicants = recentJobs.some((job) => (appStat.get(job.id)?.data?.total ?? 0) > 0);
  const isCompanyAdmin = company.data?.isCompanyAdmin === true;

  // Seven local calendar days, oldest first; the labels are the Vietnamese weekday short names.
  const activity = Array.from({ length: 7 }, (_, index) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - (6 - index));
    const key = day.toDateString();
    return {
      label: day.toLocaleDateString("vi-VN", { weekday: "short" }),
      value: applications.filter((a) => new Date(a.createdAt).toDateString() === key).length,
    };
  });

  // One placeholder convention for every metric: "—" when the count failed, "…" while loading.
  const metricText = (value: number | null | undefined, failed: boolean) =>
    failed ? "—" : value == null ? "…" : value.toLocaleString("vi-VN");
  const pendingSub = appsFailed
    ? "—"
    : appsLoading
      ? "…"
      : t("recruiter.dashboard.tiles.applicantsSub", { count: statusCounts.pending });

  const myCompany = company.data?.company;
  const companyLogo = safeHttpUrl(myCompany?.logoUrl);

  return (
    <RecruiterShell
      title={t("recruiter.dashboard.title")}
      lead={t("recruiter.dashboard.lead")}
      actions={
        <>
          <ButtonLink to="/recruiter/company" variant="secondary" icon="building">
            {t("recruiter.dashboard.companyLink")}
          </ButtonLink>
          <ButtonLink to="/recruiter/jobs?new=1" icon="plus">
            {t("recruiter.jobs.newJob")}
          </ButtonLink>
        </>
      }
    >
      <div className="jp-rdash">
        {countError && (
          <Alert tone="error">{loadErrorMessage(countError.error, t("recruiter.dashboard.countWhat"))}</Alert>
        )}

        <section className="jp-rdash-kpis" aria-label={t("recruiter.dashboard.tilesLabel")}>
          {COUNT_TILES.map((tile, index) => {
            const q = counts[index];
            return (
              <Link
                key={tile.status}
                to={`/recruiter/jobs?status=${tile.status}`}
                className={cx("jp-rdash-kpi", tile.tone)}
              >
                <span className="jp-rdash-kpi-top">
                  <span className="jp-rdash-kpi-label">{t(tile.labelKey)}</span>
                  <span className="jp-rdash-kpi-icon" aria-hidden="true">
                    <Icon name={tile.icon} size={19} />
                  </span>
                </span>
                <strong className="jp-rdash-kpi-value">{metricText(q.data?.total, q.isError)}</strong>
                <span className="jp-rdash-kpi-sub">{t(tile.subKey)}</span>
              </Link>
            );
          })}
          <div className="jp-rdash-kpi is-total">
            <span className="jp-rdash-kpi-top">
              <span className="jp-rdash-kpi-label">{t("recruiter.dashboard.tiles.total")}</span>
              <span className="jp-rdash-kpi-icon" aria-hidden="true">
                <Icon name="file" size={19} />
              </span>
            </span>
            <strong className="jp-rdash-kpi-value">{metricText(totalJobs, Boolean(countError))}</strong>
            <span className="jp-rdash-kpi-sub">{t("recruiter.dashboard.tiles.totalSub")}</span>
          </div>
          <div className="jp-rdash-kpi is-apps">
            <span className="jp-rdash-kpi-top">
              <span className="jp-rdash-kpi-label">{t("recruiter.dashboard.tiles.applicants")}</span>
              <span className="jp-rdash-kpi-icon" aria-hidden="true">
                <Icon name="users" size={19} />
              </span>
            </span>
            <strong className="jp-rdash-kpi-value">{metricText(totalApplications, appsFailed)}</strong>
            <span className="jp-rdash-kpi-sub">{pendingSub}</span>
          </div>
        </section>

        <div className="jp-rdash-main">
          <Panel
            title={t("recruiter.dashboard.recent")}
            actions={
              <Link className="jp-link" to="/recruiter/jobs">
                {t("recruiter.dashboard.viewAll")}
              </Link>
            }
          >
            {recent.isPending && <SkeletonRows rows={3} label={t("recruiter.dashboard.loadingRecent")} />}
            {recent.isError && (
              <Alert tone="error">{loadErrorMessage(recent.error, t("recruiter.dashboard.recentWhat"))}</Alert>
            )}
            {recent.data && recentJobs.length === 0 && <EmptyState title={t("recruiter.dashboard.empty")} />}
            {recentJobs.length > 0 && (
              <ul className="jp-rdash-jobs">
                {recentJobs.map((job) => {
                  const a = appStat.get(job.id);
                  const count = a?.data?.total;
                  const meta = [formatDate(job.createdAt), job.location].filter(Boolean).join(" · ");
                  return (
                    <li key={job.id} className="jp-rdash-job">
                      <div className="jp-rdash-job-main">
                        <Link className="jp-rdash-job-title" to={`/recruiter/jobs/${job.id}/applications`}>
                          {job.title}
                        </Link>
                        {meta && <span className="jp-rdash-job-meta">{meta}</span>}
                      </div>
                      <span className={cx("jp-rdash-job-apps", count === 0 && "is-zero")}>
                        {a?.isError
                          ? t("recruiter.dashboard.applicantsFailed")
                          : count == null
                            ? "…"
                            : t("recruiter.dashboard.applicantsCount", { count })}
                      </span>
                      <StatusMark tone={job.status === "closed" ? "neutral" : "success"}>
                        {jobStatusLabel(job.status)}
                      </StatusMark>
                      <Link
                        className="jp-rdash-job-go"
                        to={`/recruiter/jobs/${job.id}/applications`}
                        aria-label={t("recruiter.dashboard.openApplicants", { title: job.title })}
                      >
                        <Icon name="chevronRight" size={16} />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <div className="jp-rdash-side">
            <Panel title={t("recruiter.dashboard.quickTitle")}>
              <ul className="jp-rdash-quick">
                <li>
                  <Link to="/recruiter/jobs?new=1">
                    <span className="jp-rdash-quick-icon" aria-hidden="true">
                      <Icon name="plus" size={17} />
                    </span>
                    <span className="jp-rdash-quick-text">{t("recruiter.nav.post")}</span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
                <li>
                  <Link to="/recruiter/jobs">
                    <span className="jp-rdash-quick-icon" aria-hidden="true">
                      <Icon name="briefcase" size={17} />
                    </span>
                    <span className="jp-rdash-quick-text">{t("recruiter.nav.jobs")}</span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
                <li>
                  <Link to="/recruiter/candidates">
                    <span className="jp-rdash-quick-icon" aria-hidden="true">
                      <Icon name="kanban" size={17} />
                    </span>
                    <span className="jp-rdash-quick-text">{t("recruiter.nav.candidates")}</span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
                <li>
                  <Link to="/recruiter/interviews">
                    <span className="jp-rdash-quick-icon" aria-hidden="true">
                      <Icon name="calendar" size={17} />
                    </span>
                    <span className="jp-rdash-quick-text">{t("recruiter.nav.interviews")}</span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
                <li>
                  <Link to="/recruiter/company">
                    <span className="jp-rdash-quick-icon" aria-hidden="true">
                      <Icon name="building" size={17} />
                    </span>
                    <span className="jp-rdash-quick-text">{t("recruiter.nav.company")}</span>
                    <Icon name="chevronRight" size={16} />
                  </Link>
                </li>
                {isCompanyAdmin && (
                  <>
                    <li>
                      <Link to="/recruiter/company?tab=invites">
                        <span className="jp-rdash-quick-icon" aria-hidden="true">
                          <Icon name="mail" size={17} />
                        </span>
                        <span className="jp-rdash-quick-text">{t("invite.navLabel")}</span>
                        <Icon name="chevronRight" size={16} />
                      </Link>
                    </li>
                    <li>
                      <Link to="/recruiter/company?tab=requests">
                        <span className="jp-rdash-quick-icon" aria-hidden="true">
                          <Icon name="inbox" size={17} />
                        </span>
                        <span className="jp-rdash-quick-text">{t("joinRequest.admin.navLabel")}</span>
                        <Icon name="chevronRight" size={16} />
                      </Link>
                    </li>
                  </>
                )}
              </ul>
            </Panel>

            {myCompany && (
              <Panel title={t("recruiter.dashboard.companyTitle")}>
                <div className="jp-rdash-company">
                  <span className="jp-company-logo jp-company-logo--sm" aria-hidden="true">
                    {companyLogo ? (
                      <img src={companyLogo} alt="" referrerPolicy="no-referrer" />
                    ) : (
                      companyInitials(myCompany.name)
                    )}
                  </span>
                  <div className="jp-rdash-company-body">
                    <p className="jp-rdash-company-name">{myCompany.name}</p>
                    <p className="jp-muted jp-rdash-company-meta">
                      {[myCompany.industry, myCompany.size, myCompany.address].filter(Boolean).join(" · ") ||
                        t("company.noFacts")}
                    </p>
                  </div>
                </div>
                <div className="jp-rdash-company-links">
                  <Link className="jp-link" to="/recruiter/company">
                    {t("recruiter.dashboard.companyLink")}
                  </Link>
                  <Link className="jp-link" to={`/companies/${myCompany.id}`}>
                    {t("recruiter.dashboard.viewPublicCompany")}
                  </Link>
                </div>
              </Panel>
            )}
          </div>
        </div>

        <div className="jp-rdash-charts">
          <Panel title={t("recruiter.dashboard.statusTitle")}>
            {applications.length === 0 ? (
              <p className="jp-muted">{t("recruiter.dashboard.statusEmpty")}</p>
            ) : (
              <Donut
                label={t("recruiter.dashboard.statusTitle")}
                centerValue={statusTotal.toLocaleString("vi-VN")}
                centerLabel={t("recruiter.dashboard.statusCenter")}
                slices={KNOWN_APPLICATION_STATUSES.map((status) => ({
                  label: STATUS_LABEL[status],
                  value: statusCounts[status],
                  color: STATUS_COLORS[status],
                }))}
              />
            )}
          </Panel>

          <Panel title={t("recruiter.dashboard.activityTitle")}>
            <ActivityBars points={activity} label={t("recruiter.dashboard.activityTitle")} />
          </Panel>

          <Panel
            title={t("recruiter.dashboard.chartTitle")}
            actions={
              <Link className="jp-link" to="/recruiter/jobs">
                {t("recruiter.dashboard.viewAll")}
              </Link>
            }
          >
            {recentJobs.length === 0 || !hasApplicants ? (
              <p className="jp-muted">{t("recruiter.dashboard.chartNoData")}</p>
            ) : (
              <div className="jp-bars">
                {chartJobs.map(({ job, count }) => (
                  <div className="jp-bar-row" key={job.id}>
                    <div className="jp-bar-main">
                      <Link className="jp-bar-label" to={`/recruiter/jobs/${job.id}/applications`}>
                        {job.title}
                      </Link>
                      <div className="jp-bar-track">
                        {count > 0 && (
                          <span className="jp-bar-fill" style={{ width: `${Math.round((count / maxChart) * 100)}%` }} />
                        )}
                      </div>
                    </div>
                    <span className="jp-bar-value">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </RecruiterShell>
  );
}

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQueries, useQuery } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { AreaChart, ColumnChart, StackedBar } from "../components/DashboardCharts";
import { Alert, ButtonLink, Donut, Icon, Panel } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchApplicationsByJob } from "../lib/applicationsApi";
import { loadErrorMessage } from "../lib/http";
import { listInterviews } from "../lib/engagementApi";
import { fetchRecruiterJobs, type RecruiterJobStatus } from "../lib/jobsApi";
import { KNOWN_APPLICATION_STATUSES, STATUS_LABEL, type ApplicationStatus } from "../types/application";

const COUNT_TILES: {
  status: RecruiterJobStatus;
  labelKey: "recruiter.dashboard.tiles.active" | "recruiter.dashboard.tiles.closed";
  icon: "briefcase" | "checkCircle";
  tone: "is-open" | "is-closed";
}[] = [
  { status: "Active", labelKey: "recruiter.dashboard.tiles.active", icon: "briefcase", tone: "is-open" },
  { status: "Closed", labelKey: "recruiter.dashboard.tiles.closed", icon: "checkCircle", tone: "is-closed" },
];

const SCORE_BUCKET_KEYS = [
  "recruiter.dashboard.scoreBuckets.b0",
  "recruiter.dashboard.scoreBuckets.b1",
  "recruiter.dashboard.scoreBuckets.b2",
  "recruiter.dashboard.scoreBuckets.b3",
  "recruiter.dashboard.scoreBuckets.b4",
] as const;

const STATUS_COLORS: Record<ApplicationStatus, string> = {
  pending: "var(--c-amber)",
  reviewed: "var(--c-navy)",
  shortlisted: "var(--c-navy-line)",
  accepted: "var(--c-success)",
  rejected: "var(--c-danger)",
  cancelled: "var(--c-muted)",
};

/** How many jobs the analytics read applications for. */
const TRACKED_JOBS = 30;
/** Days shown in the daily application trend. */
const TREND_DAYS = 14;

/**
 * The recruiter analytics: four headline numbers and five charts (daily trend, status mix, jobs by
 * applications, AI score distribution and upcoming interviews by mode). Every number comes from
 * the job, application and interview endpoints; there are no navigation shortcuts (the sidebar has
 * them) and no recent-jobs list (the jobs screen has it).
 */
export default function RecruiterDashboardPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("recruiter.documentTitles.dashboard"));

  const counts = useQueries({
    queries: COUNT_TILES.map((tile) => ({
      queryKey: ["recruiter", "jobs", "count", tile.status],
      queryFn: () => fetchRecruiterJobs({ page: 1, size: 1, status: tile.status }),
      staleTime: 0,
    })),
  });
  const jobsQuery = useQuery({
    queryKey: ["recruiter", "jobs", "recent"],
    queryFn: () => fetchRecruiterJobs({ page: 1, size: 50 }),
    staleTime: 0,
  });
  const interviewsQuery = useQuery({
    queryKey: ["recruiter", "interviews", "all"],
    queryFn: () => listInterviews(),
    staleTime: 0,
  });

  const trackedJobs = (jobsQuery.data?.items ?? []).slice(0, TRACKED_JOBS);
  const applicants = useQueries({
    queries: trackedJobs.map((job) => ({
      queryKey: ["recruiter", "applications", "list", job.id],
      queryFn: () => fetchApplicationsByJob(job.id, { page: 1, size: 100 }),
      staleTime: 0,
    })),
  });

  const countError = counts.find((q) => q.isError);
  const appStat = new Map(trackedJobs.map((job, index) => [job.id, applicants[index]]));
  const applications = applicants.flatMap((a) => a.data?.items ?? []);
  const appsLoading = applicants.some((a) => a.isPending) || jobsQuery.isPending;
  const appsFailed = applicants.some((a) => a.isError) || jobsQuery.isError;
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

  // Daily applications over the last 14 local calendar days, oldest first.
  const trend = Array.from({ length: TREND_DAYS }, (_, index) => {
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() - (TREND_DAYS - 1 - index));
    const next = new Date(day);
    next.setDate(day.getDate() + 1);
    const value = applications.filter((a) => {
      const at = new Date(a.createdAt).getTime();
      return at >= day.getTime() && at < next.getTime();
    }).length;
    return { label: day.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }), value };
  });
  const newLast7Days = trend.slice(-7).reduce((sum, point) => sum + point.value, 0);

  // AI match scores: average and 20-point buckets.
  const scores = applications
    .map((a) => a.score)
    .filter((score): score is number => typeof score === "number" && Number.isFinite(score));
  const averageScore =
    scores.length > 0 ? Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length) : null;
  const bucketCounts = [0, 0, 0, 0, 0];
  for (const score of scores) {
    const bucket = Math.min(4, Math.max(0, Math.floor(score / 20)));
    bucketCounts[bucket] += 1;
  }
  const scoreBuckets = SCORE_BUCKET_KEYS.map((key, index) => ({ label: t(key), value: bucketCounts[index] }));

  // Top jobs by applications.
  const chartJobs = trackedJobs
    .map((job) => ({ job, count: appStat.get(job.id)?.data?.total ?? 0 }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);
  const maxChart = Math.max(1, ...chartJobs.map((entry) => entry.count));

  // Upcoming scheduled interviews by mode.
  const now = Date.now();
  const allInterviews = interviewsQuery.data ?? [];
  const upcoming = allInterviews.filter(
    (interview) => interview.status === "scheduled" && new Date(interview.startsAtUtc).getTime() >= now,
  );
  const cancelledInterviews = allInterviews.filter((interview) => interview.status === "cancelled").length;
  const interviewModes = [
    {
      key: "online",
      label: t("recruiter.interview.modeOnline"),
      color: "var(--c-navy)",
      value: upcoming.filter((interview) => interview.mode === "online").length,
    },
    {
      key: "onsite",
      label: t("recruiter.interview.modeOnsite"),
      color: "var(--c-amber)",
      value: upcoming.filter((interview) => interview.mode === "onsite").length,
    },
    {
      key: "phone",
      label: t("recruiter.interview.modePhone"),
      color: "var(--c-navy-line)",
      value: upcoming.filter((interview) => interview.mode === "phone").length,
    },
  ];

  // One placeholder convention for every metric: "—" when it failed, "…" while loading.
  const metricText = (value: number | null | undefined, failed: boolean) =>
    failed ? "—" : value == null ? "…" : value.toLocaleString("vi-VN");

  const interviewValue = interviewsQuery.isError
    ? "—"
    : interviewsQuery.isPending
      ? "…"
      : upcoming.length.toLocaleString("vi-VN");
  const interviewSub = interviewsQuery.isError
    ? "—"
    : interviewsQuery.isPending
      ? "…"
      : t("recruiter.dashboard.tiles.interviewsSub", { count: cancelledInterviews });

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
          <Link to="/recruiter/jobs?status=Active" className="jp-rdash-kpi is-open">
            <span className="jp-rdash-kpi-top">
              <span className="jp-rdash-kpi-label">{t("recruiter.dashboard.tiles.active")}</span>
              <span className="jp-rdash-kpi-icon" aria-hidden="true">
                <Icon name="briefcase" size={19} />
              </span>
            </span>
            <strong className="jp-rdash-kpi-value">{metricText(counts[0].data?.total, counts[0].isError)}</strong>
            <span className="jp-rdash-kpi-sub">{t("recruiter.dashboard.tiles.activeSub")}</span>
          </Link>

          <Link to="/recruiter/candidates" className="jp-rdash-kpi is-apps">
            <span className="jp-rdash-kpi-top">
              <span className="jp-rdash-kpi-label">{t("recruiter.dashboard.tiles.applicants")}</span>
              <span className="jp-rdash-kpi-icon" aria-hidden="true">
                <Icon name="users" size={19} />
              </span>
            </span>
            <strong className="jp-rdash-kpi-value">{metricText(totalApplications, appsFailed)}</strong>
            <span className="jp-rdash-kpi-sub">
              {appsFailed
                ? "—"
                : appsLoading
                  ? "…"
                  : t("recruiter.dashboard.tiles.applicantsSub", { count: newLast7Days })}
            </span>
          </Link>

          <div className="jp-rdash-kpi is-score">
            <span className="jp-rdash-kpi-top">
              <span className="jp-rdash-kpi-label">{t("recruiter.dashboard.tiles.avgScore")}</span>
              <span className="jp-rdash-kpi-icon" aria-hidden="true">
                <Icon name="chart" size={19} />
              </span>
            </span>
            <strong className="jp-rdash-kpi-value">
              {metricText(averageScore, appsFailed)}
              {averageScore !== null && !appsFailed && <span className="jp-rdash-kpi-unit">/100</span>}
            </strong>
            <span className="jp-rdash-kpi-sub">
              {appsFailed
                ? "—"
                : appsLoading
                  ? "…"
                  : t("recruiter.dashboard.tiles.avgScoreSub", { count: scores.length })}
            </span>
          </div>

          <div className="jp-rdash-kpi is-interviews">
            <span className="jp-rdash-kpi-top">
              <span className="jp-rdash-kpi-label">{t("recruiter.dashboard.tiles.interviews")}</span>
              <span className="jp-rdash-kpi-icon" aria-hidden="true">
                <Icon name="calendar" size={19} />
              </span>
            </span>
            <strong className="jp-rdash-kpi-value">{interviewValue}</strong>
            <span className="jp-rdash-kpi-sub">{interviewSub}</span>
          </div>
        </section>

        <div className="jp-rdash-main">
          <Panel
            title={t("recruiter.dashboard.trendTitle")}
            actions={<span className="jp-rdash-note">{t("recruiter.dashboard.trendRange")}</span>}
          >
            {jobsQuery.isPending && <p className="jp-muted">{t("recruiter.dashboard.loadingRecent")}</p>}
            {jobsQuery.isError && (
              <Alert tone="error">{loadErrorMessage(jobsQuery.error, t("recruiter.dashboard.recentWhat"))}</Alert>
            )}
            {jobsQuery.data && <AreaChart points={trend} label={t("recruiter.dashboard.trendTitle")} />}
          </Panel>

          <Panel title={t("recruiter.dashboard.statusTitle")}>
            {statusTotal === 0 ? (
              <p className="jp-muted">{t("recruiter.dashboard.statusEmpty")}</p>
            ) : (
              <Donut
                label={t("recruiter.dashboard.statusTitle")}
                centerValue={statusTotal.toLocaleString("vi-VN")}
                centerLabel={t("recruiter.dashboard.statusCenter")}
                size={164}
                slices={KNOWN_APPLICATION_STATUSES.map((status) => ({
                  label: STATUS_LABEL[status],
                  value: statusCounts[status],
                  color: STATUS_COLORS[status],
                }))}
              />
            )}
          </Panel>
        </div>

        <div className="jp-rdash-charts">
          <Panel title={t("recruiter.dashboard.chartTitle")}>
            {chartJobs.length === 0 ? (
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
                        <span className="jp-bar-fill" style={{ width: `${Math.round((count / maxChart) * 100)}%` }} />
                      </div>
                    </div>
                    <span className="jp-bar-value">{count}</span>
                  </div>
                ))}
              </div>
            )}
          </Panel>

          <Panel
            title={t("recruiter.dashboard.scoreDistTitle")}
            actions={
              <span className="jp-rdash-note">
                {appsFailed ? "—" : appsLoading ? "…" : t("recruiter.dashboard.scoreDistSub", { count: scores.length })}
              </span>
            }
          >
            {scores.length === 0 ? (
              <p className="jp-muted">{t("recruiter.dashboard.scoreDistEmpty")}</p>
            ) : (
              <ColumnChart points={scoreBuckets} label={t("recruiter.dashboard.scoreDistTitle")} />
            )}
          </Panel>

          <Panel title={t("recruiter.dashboard.interviewsTitle")}>
            {interviewsQuery.isPending && <p className="jp-muted">{t("common.loading")}</p>}
            {interviewsQuery.isError && <p className="jp-muted">{t("recruiter.dashboard.interviewsFailed")}</p>}
            {interviewsQuery.data &&
              (upcoming.length === 0 && cancelledInterviews === 0 ? (
                <p className="jp-muted">{t("recruiter.dashboard.interviewsEmpty")}</p>
              ) : (
                <div className="jp-rd-interviews">
                  <div className="jp-rd-interviews-head">
                    <strong>{upcoming.length}</strong>
                    <span className="jp-muted">{t("recruiter.dashboard.interviewsUpcomingLabel")}</span>
                  </div>
                  <StackedBar segments={interviewModes} label={t("recruiter.dashboard.interviewsTitle")} />
                  <ul className="jp-rd-legend">
                    {interviewModes.map((mode) => (
                      <li key={mode.key}>
                        <i style={{ background: mode.color }} aria-hidden="true" />
                        {mode.label}
                        <strong>{mode.value}</strong>
                      </li>
                    ))}
                  </ul>
                  {upcoming.length === 0 && (
                    <p className="jp-muted jp-rd-foot">{t("recruiter.dashboard.interviewsEmpty")}</p>
                  )}
                  {cancelledInterviews > 0 && (
                    <p className="jp-muted jp-rd-foot">
                      {t("recruiter.dashboard.interviewsCancelled", { count: cancelledInterviews })}
                    </p>
                  )}
                </div>
              ))}
          </Panel>
        </div>
      </div>
    </RecruiterShell>
  );
}

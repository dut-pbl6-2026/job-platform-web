import { useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { EmailComposerDialog } from "../components/EmailComposerDialog";
import { InterviewDialog } from "../components/InterviewDialog";
import { StageBoard } from "../components/StageBoard";
import { DecisionDialog, isDecision, type Decision } from "../components/DecisionDialog";
import {
  Alert,
  Button,
  ButtonLink,
  EmptyState,
  FilterChip,
  Icon,
  Panel,
  SkeletonRows,
  SkeletonBlock,
  StatusMark,
  cx,
} from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { fetchApplicationsByJob, fetchStatusFlow, updateApplicationStatus } from "../lib/applicationsApi";
import { formatDate } from "../lib/dates";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { fetchRecruiterJobs } from "../lib/jobsApi";
import { showToast } from "../lib/toastBus";
import {
  APPLICATION_STATUSES,
  canScheduleInterview,
  STATUS_LABEL,
  type Application,
  type ApplicationStatus,
} from "../types/application";

const COLUMN_COLORS: Record<ApplicationStatus, string> = {
  pending: "var(--c-amber)",
  reviewed: "var(--c-navy)",
  shortlisted: "var(--c-navy-line)",
  accepted: "var(--c-success)",
  rejected: "var(--c-danger)",
  cancelled: "var(--c-muted)",
};

/** app-svc's largest page. Further pages load on request ("Tải thêm hồ sơ"), never automatically. */
const PAGE_SIZE = 100;
/** Newest jobs checked, in parallel, for applicants when the URL names no job. */
const BEST_JOB_CANDIDATES = 5;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The candidate pipeline for one job: five status columns, drag a card to a column (or use its move
 * menu) to advance it through the same state machine the backend enforces. Cards carry the actions a
 * recruiter needs next: email the candidate or schedule an interview.
 */
export default function RecruiterCandidatesPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  useDocumentTitle(t("recruiter.documentTitles.candidates"));
  const [params, setParams] = useSearchParams();
  const [emailFor, setEmailFor] = useState<Application | null>(null);
  const [interviewFor, setInterviewFor] = useState<Application | null>(null);
  const [dragging, setDragging] = useState<Application | null>(null);
  const [decision, setDecision] = useState<Decision | null>(null);
  // A drag that ends over a column must not also count as a click on the card.
  const draggedRef = useRef(false);
  const [hover, setHover] = useState<ApplicationStatus | null>(null);
  const view = params.get("view") === "stage" ? "stage" : "status";
  function setView(next: "status" | "stage") {
    const merged = new URLSearchParams(params);
    merged.set("view", next);
    setParams(merged, { replace: true });
  }

  const jobs = useQuery({
    queryKey: ["recruiter", "jobs", "pipeline", user?.id],
    queryFn: () => fetchRecruiterJobs({ page: 1, size: 100 }),
    staleTime: 30_000,
  });
  const jobList = jobs.data?.items ?? [];
  const requested = params.get("job");

  // With no explicit job in the URL, open the newest job that actually has applicants instead of one
  // with an empty board. Only the newest few are checked, in parallel (one tiny request each); if none
  // has applicants the newest job opens. Cached for 5 minutes.
  const jobIds = jobList.map((job) => job.id).join(",");
  const bestJob = useQuery({
    queryKey: ["recruiter", "pipeline", "best-job", jobIds],
    queryFn: async () => {
      const candidates = jobList.slice(0, BEST_JOB_CANDIDATES);
      const pages = await Promise.all(
        candidates.map((job) => fetchApplicationsByJob(job.id, { page: 1, size: 1 }).catch(() => null)),
      );
      const index = pages.findIndex((page) => (page?.total ?? 0) > 0);
      return (index >= 0 ? candidates[index] : jobList[0])?.id ?? "";
    },
    enabled: jobList.length > 0 && !requested,
    staleTime: 5 * 60_000,
  });

  const selectedJob =
    jobList.find((job) => job.id === requested) ?? jobList.find((job) => job.id === bestJob.data) ?? jobList[0];

  const flow = useQuery({
    queryKey: ["applications", "status-flow"],
    queryFn: fetchStatusFlow,
    staleTime: 10 * 60_000,
  });

  // Newest first, PAGE_SIZE at a time. Invalidating the job's pipeline key refetches every loaded page.
  const list = useInfiniteQuery({
    queryKey: ["recruiter", "pipeline", selectedJob?.id, "all"],
    queryFn: ({ pageParam }) => fetchApplicationsByJob(selectedJob!.id, { page: pageParam, size: PAGE_SIZE }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: Boolean(selectedJob?.id),
    staleTime: 0,
  });

  // Column totals from the API (one size-1 request per status), so counts and the bar stay right while
  // only some applications are loaded.
  const counts = useQuery({
    queryKey: ["recruiter", "pipeline", selectedJob?.id, "counts"],
    queryFn: async () => {
      const pages = await Promise.all(
        APPLICATION_STATUSES.map((status) => fetchApplicationsByJob(selectedJob!.id, { page: 1, size: 1, status })),
      );
      return Object.fromEntries(APPLICATION_STATUSES.map((status, i) => [status, pages[i].total])) as Record<
        ApplicationStatus,
        number
      >;
    },
    enabled: Boolean(selectedJob?.id),
    staleTime: 0,
  });

  const move = useMutation({
    mutationFn: ({ id, next }: { id: string; next: ApplicationStatus }) => updateApplicationStatus(id, next),
    onSuccess: (data, vars) => {
      showToast({
        title: t("recruiter.candidates.moved", { status: STATUS_LABEL[vars.next] }),
        body: data.cancelledInterviews
          ? t("recruiter.interview.cancelledOnReject", { count: data.cancelledInterviews })
          : undefined,
        kind: "success",
      });
      if (data.cancelledInterviews) void queryClient.invalidateQueries({ queryKey: ["recruiter", "interviews"] });
      void queryClient.invalidateQueries({ queryKey: ["recruiter", "pipeline", selectedJob?.id] });
      void queryClient.invalidateQueries({ queryKey: ["recruiter", "applications"] });
    },
    onError: (error: unknown) => {
      showToast({
        title:
          httpStatus(error) === 409
            ? t("recruiter.candidates.stale")
            : apiErrorMessage(error, t("recruiter.candidates.moveFailed")),
        kind: "error",
      });
      void queryClient.invalidateQueries({ queryKey: ["recruiter", "pipeline", selectedJob?.id] });
    },
  });

  const applications = useMemo(() => {
    // A new application arriving between two page loads shifts the offsets: keep each one once.
    const byId = new Map<string, Application>();
    for (const page of list.data?.pages ?? []) for (const item of page.items) byId.set(item.id, item);
    return [...byId.values()];
  }, [list.data]);
  const flowMap = flow.data ?? {};
  const grouped = useMemo(() => {
    const map: Record<ApplicationStatus, Application[]> = {
      pending: [],
      reviewed: [],
      shortlisted: [],
      accepted: [],
      rejected: [],
      cancelled: [],
    };
    for (const application of applications) map[application.status].push(application);
    return map;
  }, [applications]);

  const total = list.data?.pages[0]?.total ?? 0;
  const loaded = applications.length;
  const columnCount = (status: ApplicationStatus) => counts.data?.[status] ?? grouped[status].length;
  // Applications come newest first. Once a loaded one is older than 7 days, or all are loaded, every
  // recent one is loaded too; until then the count is only a lower bound.
  const now = Date.now();
  const recentCount = applications.filter((a) => now - new Date(a.createdAt).getTime() < WEEK_MS).length;
  const recentExact = !list.hasNextPage || recentCount < loaded;
  const interviewing = columnCount("shortlisted") + columnCount("accepted");

  function selectJob(id: string) {
    const merged = new URLSearchParams(params);
    merged.set("job", id);
    setParams(merged, { replace: true });
  }

  function canMove(application: Application, next: ApplicationStatus): boolean {
    return (flowMap[application.status] ?? []).includes(next);
  }

  function drop(status: ApplicationStatus) {
    setHover(null);
    if (!dragging) return;
    const application = dragging;
    setDragging(null);
    if (application.status === status || !canMove(application, status)) return;
    moveTo(application, status);
  }

  function moveTo(application: Application, next: ApplicationStatus) {
    const name = application.applicantName || application.applicantEmail || t("recruiter.candidates.anonymous");
    if (isDecision(next)) setDecision({ id: application.id, name, next });
    else move.mutate({ id: application.id, next });
  }

  return (
    <RecruiterShell
      title={t("recruiter.candidates.title")}
      lead={t("recruiter.candidates.lead")}
      actions={
        <ButtonLink to="/recruiter/jobs?new=1" icon="plus">
          {t("recruiter.jobs.newJob")}
        </ButtonLink>
      }
    >
      {jobs.isPending && <SkeletonBlock height={120} label={t("recruiter.candidates.loadingJobs")} />}
      {jobs.isError && <Alert tone="error">{loadErrorMessage(jobs.error, t("recruiter.candidates.loadWhat"))}</Alert>}

      {jobs.data && jobList.length === 0 && (
        <EmptyState
          title={t("recruiter.candidates.noJobs")}
          action={<ButtonLink to="/recruiter/jobs?new=1">{t("recruiter.jobs.newJob")}</ButtonLink>}
        >
          {t("recruiter.candidates.noJobsText")}
        </EmptyState>
      )}

      {jobList.length > 0 && (
        <>
          <div className="jp-pipeline-bar">
            <label className="jp-pipeline-select" htmlFor="pipeline-job">
              <span>{t("recruiter.candidates.jobLabel")}</span>
              <select
                id="pipeline-job"
                className="jp-input"
                value={selectedJob?.id ?? ""}
                onChange={(event) => selectJob(event.target.value)}
              >
                {jobList.map((job) => (
                  <option key={job.id} value={job.id}>
                    {job.title}
                  </option>
                ))}
              </select>
            </label>
            <div className="jp-recruiter-filters jp-board-switch" role="group" aria-label={t("collab.board.view")}>
              <FilterChip pressed={view === "status"} onClick={() => setView("status")}>
                {t("collab.board.byStatus")}
              </FilterChip>
              <FilterChip pressed={view === "stage"} onClick={() => setView("stage")}>
                {t("collab.board.byStage")}
              </FilterChip>
            </div>
            <div className="jp-pipeline-stats">
              <span>
                <strong>{total}</strong> {t("recruiter.candidates.statTotal")}
              </span>
              <span>
                <strong>{recentExact ? recentCount : t("recruiter.candidates.atLeast", { count: recentCount })}</strong>{" "}
                {t("recruiter.candidates.statNew")}
              </span>
              <span>
                <strong>{interviewing}</strong> {t("recruiter.candidates.statInterview")}
              </span>
            </div>
          </div>

          {view === "stage" && selectedJob && <StageBoard jobId={selectedJob.id} applications={applications} />}

          <Panel className={view === "stage" ? "jp-hidden" : undefined} title={t("recruiter.candidates.pipelineTitle")}>
            <p className="jp-dash-note">{t("recruiter.candidates.pipelineLead")}</p>
            <div className="jp-pipe" role="img" aria-label={t("recruiter.candidates.pipelineAria", { total })}>
              {APPLICATION_STATUSES.map((status) => {
                const count = columnCount(status);
                const width = total > 0 ? Math.max(count > 0 ? 4 : 0, Math.round((count / total) * 100)) : 0;
                return (
                  <span
                    key={status}
                    className="jp-pipe-seg"
                    style={{ width: `${width}%`, background: COLUMN_COLORS[status] }}
                    title={`${STATUS_LABEL[status]}: ${count}`}
                  />
                );
              })}
            </div>
            <ul className="jp-pipe-legend">
              {APPLICATION_STATUSES.map((status) => (
                <li key={status}>
                  <i style={{ background: COLUMN_COLORS[status] }} aria-hidden="true" />
                  {STATUS_LABEL[status]} <strong>{columnCount(status)}</strong>
                </li>
              ))}
            </ul>
          </Panel>

          {list.isPending && <SkeletonRows rows={4} label={t("recruiter.candidates.loading")} />}
          {list.isError && (
            <Alert
              tone="error"
              action={
                <Button variant="secondary" loading={list.isFetching} onClick={() => void list.refetch()}>
                  {list.isFetching ? t("jobs.retrying") : t("jobs.retry")}
                </Button>
              }
            >
              {loadErrorMessage(list.error, t("recruiter.candidates.loadWhat"))}
            </Alert>
          )}

          {list.data && total === 0 && (
            <EmptyState title={t("recruiter.candidates.empty")}>{t("recruiter.candidates.emptyText")}</EmptyState>
          )}

          {total > 0 && view === "status" && (
            <div className="jp-kanban" role="list" aria-label={t("recruiter.candidates.boardLabel")}>
              {APPLICATION_STATUSES.map((status) => (
                <section
                  key={status}
                  role="listitem"
                  className={cx("jp-kanban-col", hover === status && "is-hover", `is-${status}`)}
                  aria-label={t("recruiter.candidates.columnLabel", {
                    status: STATUS_LABEL[status],
                    count: columnCount(status),
                  })}
                  onDragOver={(event) => {
                    if (!dragging) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setHover(status);
                  }}
                  onDragLeave={() => setHover((current) => (current === status ? null : current))}
                  onDrop={(event) => {
                    event.preventDefault();
                    drop(status);
                  }}
                >
                  <header className="jp-kanban-head">
                    <span className="jp-kanban-dot" style={{ background: COLUMN_COLORS[status] }} aria-hidden="true" />
                    <h2>{STATUS_LABEL[status]}</h2>
                    <span className="jp-kanban-count">{columnCount(status)}</span>
                  </header>

                  <div className="jp-kanban-list">
                    {grouped[status].map((application) => {
                      const next = flowMap[application.status] ?? [];
                      const name = application.applicantName || application.applicantEmail;
                      const activateCard = (target: EventTarget | null) => {
                        // A card opens the application page; the identity links and its controls keep their own targets.
                        if (draggedRef.current) {
                          draggedRef.current = false;
                          return;
                        }
                        if ((target as HTMLElement).closest("a,button,select,input,label")) return;
                        navigate(`/recruiter/applications/${application.id}`);
                      };
                      return (
                        <article
                          key={application.id}
                          className={cx("jp-cand-card", dragging?.id === application.id && "is-dragging")}
                          draggable={next.length > 0}
                          onDragStart={(event) => {
                            event.dataTransfer.effectAllowed = "move";
                            event.dataTransfer.setData("text/plain", application.id);
                            draggedRef.current = true;
                            setDragging(application);
                          }}
                          onDragEnd={() => {
                            setDragging(null);
                            setHover(null);
                            // Some browsers emit a click just after a drag; keep suppressing it briefly.
                            window.setTimeout(() => {
                              draggedRef.current = false;
                            }, 300);
                          }}
                          onClick={(event) => activateCard(event.target)}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            activateCard(event.target);
                          }}
                        >
                          <div className="jp-cand-top">
                            <Link
                              className="jp-cand-avatar"
                              to={`/candidates/${application.applicantId}`}
                              aria-label={t("recruiter.candidates.profileLink", { name: name || "" })}
                            >
                              {(name || "?").trim().charAt(0).toUpperCase()}
                            </Link>
                            <div className="jp-cand-id">
                              <Link className="jp-cand-name" to={`/candidates/${application.applicantId}`}>
                                {name || t("recruiter.candidates.anonymous")}
                              </Link>
                              {application.applicantEmail && application.applicantName && (
                                <span>{application.applicantEmail}</span>
                              )}
                            </div>
                            {typeof application.score === "number" && (
                              <span className="jp-cand-score" title={t("recruiter.candidates.scoreTitle")}>
                                {Math.round(application.score)}
                              </span>
                            )}
                          </div>

                          <p className="jp-cand-meta">
                            <span>
                              <Icon name="clock" size={13} />
                              {formatDate(application.createdAt)}
                            </span>
                            {application.coverLetter && (
                              <span title={application.coverLetter}>
                                <Icon name="file" size={13} />
                                {t("recruiter.candidates.hasLetter")}
                              </span>
                            )}
                          </p>

                          <div className="jp-cand-actions">
                            <button
                              type="button"
                              className="jp-icon-btn"
                              title={t("recruiter.email.title")}
                              aria-label={t("recruiter.candidates.emailAria", { name: name || "" })}
                              onClick={() => setEmailFor(application)}
                            >
                              <Icon name="mail" size={16} />
                            </button>
                            {canScheduleInterview(application.status) && (
                              <button
                                type="button"
                                className="jp-icon-btn"
                                title={t("recruiter.interview.title")}
                                aria-label={t("recruiter.candidates.scheduleAria", { name: name || "" })}
                                onClick={() => setInterviewFor(application)}
                              >
                                <Icon name="calendar" size={16} />
                              </button>
                            )}
                            <Link
                              className="jp-icon-btn"
                              title={t("recruiter.candidates.openApplication")}
                              aria-label={t("recruiter.candidates.openApplication")}
                              to={`/recruiter/applications/${application.id}`}
                            >
                              <Icon name="file" size={16} />
                            </Link>
                            <Link
                              className="jp-icon-btn"
                              title={t("recruiter.candidates.openJob")}
                              aria-label={t("recruiter.candidates.openJob")}
                              to={`/recruiter/jobs/${application.jobId}/applications`}
                            >
                              <Icon name="external" size={16} />
                            </Link>
                          </div>

                          {next.length === 0 && (
                            <StatusMark
                              tone={
                                application.status === "rejected"
                                  ? "danger"
                                  : application.status === "cancelled"
                                    ? "neutral"
                                    : "success"
                              }
                            >
                              {t("recruiter.candidates.closed")}
                            </StatusMark>
                          )}
                        </article>
                      );
                    })}

                    {grouped[status].length === 0 && (
                      <p className="jp-kanban-empty">{t("recruiter.candidates.columnEmpty")}</p>
                    )}
                  </div>
                </section>
              ))}
            </div>
          )}

          {total > 0 && list.hasNextPage && (
            <div className="jp-pipeline-more">
              <p>{t("recruiter.candidates.showing", { shown: loaded, total })}</p>
              <Button variant="secondary" loading={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {t("recruiter.candidates.loadMore")}
              </Button>
            </div>
          )}
        </>
      )}

      <DecisionDialog
        decision={decision}
        busy={move.isPending}
        onClose={() => setDecision(null)}
        onConfirm={({ id, next }) => move.mutate({ id, next }, { onSettled: () => setDecision(null) })}
      />
      <EmailComposerDialog
        open={Boolean(emailFor)}
        application={emailFor}
        onClose={() => setEmailFor(null)}
        onSent={(threadId) =>
          showToast({
            title: t("recruiter.email.sent"),
            kind: "success",
            href: threadId ? `/inbox?thread=${threadId}` : undefined,
          })
        }
      />
      <InterviewDialog
        open={Boolean(interviewFor)}
        application={interviewFor}
        onClose={() => setInterviewFor(null)}
        onCreated={() => void queryClient.invalidateQueries({ queryKey: ["recruiter", "interviews"] })}
      />
    </RecruiterShell>
  );
}

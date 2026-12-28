import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { ActivityFeed, Scorecards, StagePicker } from "../components/CollaborationExtras";
import { AssignmentsPanel, NotesPanel, TasksPanel } from "../components/CollaborationPanels";
import { TabBar } from "../components/Tabs";
import { BAND_KEYS, ScoreReport, ScoreRing } from "../components/ScoreReport";
import { CvViewer } from "../components/CvViewer";
import { EmailComposerDialog } from "../components/EmailComposerDialog";
import { InterviewDialog } from "../components/InterviewDialog";
import { DecisionDialog, isDecision, type Decision } from "../components/DecisionDialog";
import {
  ActionMenu,
  Alert,
  BackLink,
  Button,
  Icon,
  SkeletonBlock,
  StatusMark,
  cx,
  type ActionItem,
} from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useJobReadOnly } from "../lib/people";
import { fetchApplicationById, fetchStatusFlow, updateApplicationStatus } from "../lib/applicationsApi";
import { fetchJobById } from "../lib/jobsApi";
import { formatDate } from "../lib/dates";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { listInterviews, type Interview } from "../lib/engagementApi";
import { canScheduleInterview, STATUS_LABEL, type Application, type ApplicationStatus } from "../types/application";
import { showToast } from "../lib/toastBus";

/** The forward path of an application; rejected and cancelled leave it. */
const PIPELINE: ApplicationStatus[] = ["pending", "reviewed", "shortlisted", "accepted"];

type PanelKey = "profile" | "score" | "interviews" | "notes" | "tasks" | "activity";

const INTERVIEW_MODE_KEYS = {
  online: "recruiter.interview.modeOnline",
  onsite: "recruiter.interview.modeOnsite",
  phone: "recruiter.interview.modePhone",
} as const satisfies Record<Interview["mode"], string>;

/**
 * One application in full, on one screen: the status pipeline, a three-card overview (AI score, job
 * applied to, next interview), a full-width tab bar, then the submitted CV (in the browser's PDF
 * frame) beside the active tab. The page itself is the only scroll container; the PDF frame keeps
 * its own scroll.
 */
export default function RecruiterApplicationDetailPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const tabsId = useId();
  const [emailOpen, setEmailOpen] = useState(false);
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [view, setView] = useState<PanelKey>("profile");

  const application = useQuery({
    queryKey: ["recruiter", "application", id],
    queryFn: () => fetchApplicationById(id, ""),
    enabled: !!id,
  });
  const job = useQuery({
    queryKey: ["job", application.data?.jobId ?? ""],
    queryFn: () => fetchJobById(application.data!.jobId),
    enabled: Boolean(application.data?.jobId),
    staleTime: 60_000,
  });
  const flow = useQuery({
    queryKey: ["applications", "status-flow"],
    queryFn: fetchStatusFlow,
    staleTime: 10 * 60_000,
  });

  const app = application.data;
  const readOnly = useJobReadOnly(app?.jobId);
  const name = app?.applicantName || app?.applicantEmail || t("recruiter.candidates.anonymous");
  useDocumentTitle(
    app
      ? `${name} — ${t("recruiter.applicationDetail.documentTitle")}`
      : t("recruiter.applicationDetail.documentTitle"),
  );

  const update = useMutation({
    mutationFn: ({ next }: { next: ApplicationStatus }) => updateApplicationStatus(id, next),
    onSuccess: (data, vars) => {
      showToast({
        title: t("recruiter.applications.statusToast", { status: STATUS_LABEL[vars.next] }),
        body: data.cancelledInterviews
          ? t("recruiter.interview.cancelledOnReject", { count: data.cancelledInterviews })
          : undefined,
        kind: "success",
      });
      if (data.cancelledInterviews) void queryClient.invalidateQueries({ queryKey: ["recruiter", "interviews"] });
      void queryClient.invalidateQueries({ queryKey: ["recruiter", "application", id] });
      void queryClient.invalidateQueries({ queryKey: ["recruiter", "applications"] });
    },
  });

  const interviews = useQuery({
    queryKey: ["recruiter", "interviews", "job", app?.jobId ?? ""],
    queryFn: () => listInterviews({ jobId: app!.jobId }),
    enabled: Boolean(app?.jobId),
    staleTime: 60_000,
  });

  const next = (flow.data?.[app?.status ?? "pending"] ?? []) as ApplicationStatus[];
  const scoreStatus = (app?.scoringStatus ?? "").toLowerCase();
  const advance = next.find((status) => status !== "rejected");

  const detail = app?.scoreDetail ?? null;
  const scoreValue = detail?.overall_score ?? (typeof app?.score === "number" ? Math.round(app.score) : null);
  const scoreHeadline = detail
    ? t(BAND_KEYS[detail.band])
    : scoreValue !== null
      ? t("recruiter.applicationDetail.overviewScoreOnly", { score: scoreValue })
      : scoreStatus === "failed"
        ? t("recruiter.applications.scoreFailed")
        : scoreStatus === "pending"
          ? t("recruiter.applications.scorePending")
          : t("recruiter.applications.scoreNone");
  const scoreBreakdown = detail
    ? t("recruiter.applicationDetail.overviewScoreBreakdown", {
        skills: detail.breakdown.skills.score ?? "—",
        semantic: detail.breakdown.semantic.score,
        experience: detail.breakdown.experience.score ?? "—",
      })
    : null;

  const now = Date.now();
  const upcomingInterviews = (interviews.data ?? [])
    .filter(
      (interview) =>
        interview.applicationId === app?.id &&
        interview.status === "scheduled" &&
        new Date(interview.startsAtUtc).getTime() >= now,
    )
    .sort((a, b) => new Date(a.startsAtUtc).getTime() - new Date(b.startsAtUtc).getTime());
  const nextInterview = upcomingInterviews[0];
  const companyName = job.data?.company?.name && job.data.company.name !== "—" ? job.data.company.name : null;

  function move(status: ApplicationStatus) {
    if (isDecision(status)) setDecision({ id: app!.id, name, next: status });
    else update.mutate({ next: status });
  }

  const actions: ActionItem[] = app
    ? [
        ...next
          .filter((status) => status !== advance)
          .map((status) => ({
            label: t("decision.confirm", { status: STATUS_LABEL[status] }),
            icon: status === "rejected" ? ("x" as const) : ("arrowRight" as const),
            tone: status === "rejected" ? ("danger" as const) : undefined,
            onSelect: () => move(status),
          })),
        { label: t("recruiter.applications.email"), icon: "mail", onSelect: () => setEmailOpen(true) },
        ...(canScheduleInterview(app.status)
          ? [
              {
                label: t("recruiter.applications.schedule"),
                icon: "calendar" as const,
                onSelect: () => setInterviewOpen(true),
              },
            ]
          : []),
        { label: t("collab.job.title"), icon: "users", to: `/recruiter/jobs/${app.jobId}/team` },
      ]
    : [];

  // A rejected or cancelled application stopped somewhere on the path; the mark says where it ended.
  const reached = app ? PIPELINE.indexOf(app.status) : -1;

  return (
    <RecruiterShell
      className="jp-appview"
      title={name}
      lead={
        app
          ? [
              job.data?.title ?? t("recruiter.applicationDetail.jobFallback"),
              formatDate(app.createdAt),
              app.applicantEmail,
            ]
              .filter(Boolean)
              .join(" · ")
          : undefined
      }
      back={
        <BackLink to={app ? `/recruiter/jobs/${app.jobId}/applications` : "/recruiter/jobs"}>
          {t("recruiter.applicationDetail.back")}
        </BackLink>
      }
      actions={
        app ? (
          <>
            {advance && (
              <Button loading={update.isPending} iconEnd="arrowRight" onClick={() => move(advance)}>
                {t("decision.confirm", { status: STATUS_LABEL[advance] })}
              </Button>
            )}
            <ActionMenu label={t("recruiter.applicationDetail.more")} items={actions} />
          </>
        ) : undefined
      }
    >
      {application.isPending && <SkeletonBlock height={360} label={t("recruiter.applicationDetail.loading")} />}
      {application.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={application.isFetching} onClick={() => void application.refetch()}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(application.error, t("recruiter.applicationDetail.loadWhat"))}
        </Alert>
      )}
      {app === null && !application.isError && (
        <Alert tone="warning">{t("recruiter.applicationDetail.notFound")}</Alert>
      )}

      {app && (
        <>
          <div className="jp-app-status">
            {reached >= 0 ? (
              <ol className="jp-pipeline" aria-label={t("recruiter.applicationDetail.pipeline")}>
                {PIPELINE.map((status, index) => (
                  <li
                    key={status}
                    className={cx(index < reached && "is-done", index === reached && "is-current")}
                    aria-current={index === reached ? "step" : undefined}
                  >
                    {index < reached && <Icon name="check" size={14} />}
                    {STATUS_LABEL[status]}
                  </li>
                ))}
              </ol>
            ) : (
              <StatusMark tone={app.status === "rejected" ? "danger" : "neutral"}>
                {STATUS_LABEL[app.status]}
              </StatusMark>
            )}
          </div>

          {update.isError && (
            <Alert tone="error">
              {httpStatus(update.error) === 409
                ? t("recruiter.applications.statusChanged")
                : apiErrorMessage(update.error, t("recruiter.applications.updateFailed"))}
            </Alert>
          )}
          {readOnly && <Alert tone="info">{t("collab.readOnly")}</Alert>}

          <div className="jp-appview-overview">
            <div className="jp-ov-card">
              {scoreValue !== null ? (
                <ScoreRing value={scoreValue} band={detail?.band ?? "Good"} compact />
              ) : (
                <span className="jp-ov-icon" aria-hidden="true">
                  <Icon name="chart" size={19} />
                </span>
              )}
              <div className="jp-ov-body">
                <span className="jp-ov-label">{t("recruiter.applicationDetail.overviewScoreLabel")}</span>
                <span className={cx("jp-ov-value", detail && `rs-${detail.band.toLowerCase()}`)}>{scoreHeadline}</span>
                {scoreBreakdown && <span className="jp-ov-sub">{scoreBreakdown}</span>}
              </div>
            </div>
            <div className="jp-ov-card">
              <span className="jp-ov-icon" aria-hidden="true">
                <Icon name="briefcase" size={19} />
              </span>
              <div className="jp-ov-body">
                <span className="jp-ov-label">{t("recruiter.applicationDetail.overviewAppliedLabel")}</span>
                <span className="jp-ov-value">{job.data?.title ?? t("recruiter.applicationDetail.jobFallback")}</span>
                {companyName && <span className="jp-ov-sub">{companyName}</span>}
              </div>
            </div>
            <div className="jp-ov-card">
              <span className="jp-ov-icon" aria-hidden="true">
                <Icon name="calendar" size={19} />
              </span>
              <div className="jp-ov-body">
                <span className="jp-ov-label">{t("recruiter.applicationDetail.overviewInterviewLabel")}</span>
                <span className="jp-ov-value">
                  {nextInterview
                    ? `${formatDate(nextInterview.startsAtUtc)} · ${t(INTERVIEW_MODE_KEYS[nextInterview.mode])}`
                    : interviews.isPending
                      ? t("common.loading")
                      : t("recruiter.applicationDetail.overviewInterviewEmpty")}
                </span>
                {!interviews.isPending && (
                  <span className="jp-ov-sub">
                    {nextInterview
                      ? t("recruiter.applicationDetail.overviewInterviewCount", { count: upcomingInterviews.length })
                      : t("recruiter.applicationDetail.overviewInterviewEmptyHint")}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="jp-appview-tabs">
            <TabBar
              idBase={tabsId}
              label={t("collab.application.teamwork")}
              items={[
                { key: "profile", label: t("collab.application.profile") },
                { key: "score", label: t("recruiter.applicationDetail.scoreTab") },
                { key: "interviews", label: t("collab.application.interviews") },
                { key: "notes", label: t("collab.application.notes") },
                { key: "tasks", label: t("collab.tasks.title") },
                { key: "activity", label: t("collab.application.activity") },
              ]}
              value={view}
              onChange={setView}
            />
          </div>

          <div className="jp-appview-grid">
            <section className="jp-appview-cv" aria-label={t("recruiter.applicationDetail.cvTitle")}>
              <div className="jp-appview-cv-head">
                <span className="jp-appview-cv-label">{t("recruiter.applicationDetail.cvTitle")}</span>
              </div>
              {app.cvUrl ? (
                <CvViewer cvUrl={app.cvUrl} fileName={app.cvFileName} />
              ) : (
                <p className="jp-cv-empty">{t("recruiter.applicationDetail.cvEmpty")}</p>
              )}
            </section>

            <div
              id={`${tabsId}-panel`}
              role="tabpanel"
              aria-labelledby={`${tabsId}-${view}`}
              className="jp-tabpanel jp-appview-panel"
            >
              {view === "profile" && (
                <div className="jp-appview-stack">
                  <h2 className="jp-h3">{t("recruiter.applicationDetail.coverTitle")}</h2>
                  {app.coverLetter ? (
                    <p className="jp-app-cover">{app.coverLetter}</p>
                  ) : (
                    <p className="jp-muted">{t("recruiter.applicationDetail.coverEmpty")}</p>
                  )}
                  <StagePicker
                    applicationId={app.id}
                    jobId={app.jobId}
                    stageId={app.pipelineStageId ?? null}
                    readOnly={readOnly}
                  />
                  <AssignmentsPanel applicationId={app.id} readOnly={readOnly} />
                </div>
              )}
              {view === "score" && (
                <div className="jp-appview-stack">
                  <h2 className="jp-h3">{t("recruiter.applicationDetail.scoreTitle")}</h2>
                  <p className="jp-muted jp-score-note">{t("recruiter.applications.scoreNote")}</p>
                  {app.scoreDetail ? (
                    <ScoreReport detail={app.scoreDetail} showSuggestions={false} />
                  ) : scoreStatus === "failed" ? (
                    <Alert tone="warning">{t("recruiter.applicationDetail.scoreFailed")}</Alert>
                  ) : (
                    <Alert tone="info">
                      {scoreStatus === "done"
                        ? t("recruiter.applicationDetail.scoreNoDetail")
                        : t("recruiter.applicationDetail.scorePending")}
                    </Alert>
                  )}
                </div>
              )}
              {view === "interviews" && <Scorecards applicationId={app.id} jobId={app.jobId} readOnly={readOnly} />}
              {view === "notes" && <NotesPanel applicationId={app.id} readOnly={readOnly} />}
              {view === "tasks" && <TasksPanel applicationId={app.id} jobId={app.jobId} readOnly={readOnly} />}
              {view === "activity" && <ActivityFeed scope="applications" id={app.id} />}
            </div>
          </div>
        </>
      )}

      <DecisionDialog
        decision={decision}
        busy={update.isPending}
        onClose={() => setDecision(null)}
        onConfirm={({ next }) => update.mutate({ next }, { onSettled: () => setDecision(null) })}
      />
      <EmailComposerDialog
        open={emailOpen}
        application={app as Application | null}
        onClose={() => setEmailOpen(false)}
        onSent={(threadId) =>
          showToast({
            title: t("recruiter.email.sent"),
            kind: "success",
            href: threadId ? `/inbox?thread=${threadId}` : undefined,
          })
        }
      />
      <InterviewDialog
        open={interviewOpen}
        application={app as Application | null}
        onClose={() => setInterviewOpen(false)}
        onCreated={() => void queryClient.invalidateQueries({ queryKey: ["recruiter", "interviews"] })}
      />
    </RecruiterShell>
  );
}

import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { ActivityFeed, Scorecards, StagePicker } from "../components/CollaborationExtras";
import { AssignmentsPanel, NotesPanel, TasksPanel } from "../components/CollaborationPanels";
import { Tabs } from "../components/Tabs";
import { ScoreReport } from "../components/ScoreReport";
import { CvViewer } from "../components/CvViewer";
import { EmailComposerDialog } from "../components/EmailComposerDialog";
import { InterviewDialog } from "../components/InterviewDialog";
import { DecisionDialog, isDecision, type Decision } from "../components/DecisionDialog";
import { Alert, BackLink, Button, Panel, SkeletonBlock, StatusMark } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { useJobReadOnly } from "../lib/people";
import { fetchApplicationById, fetchStatusFlow, updateApplicationStatus } from "../lib/applicationsApi";
import { fetchJobById } from "../lib/jobsApi";
import { formatDate } from "../lib/dates";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { canScheduleInterview, STATUS_LABEL, type Application, type ApplicationStatus } from "../types/application";
import { showToast } from "../lib/toastBus";

/**
 * One application in full: the AI report behind the score, the cover letter, and the CV the candidate
 * submitted rendered by the browser's PDF viewer inside the page (no new tab). The table stays a
 * scanning surface; everything that needs reading lives here.
 */
export default function RecruiterApplicationDetailPage() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const queryClient = useQueryClient();
  const [emailOpen, setEmailOpen] = useState(false);
  const [interviewOpen, setInterviewOpen] = useState(false);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [view, setView] = useState<"profile" | "score" | "interviews" | "activity">("profile");
  const [side, setSide] = useState<"notes" | "tasks" | "assignees">("notes");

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

  const next = (flow.data?.[app?.status ?? "pending"] ?? []) as ApplicationStatus[];
  const scoreStatus = (app?.scoringStatus ?? "").toLowerCase();

  return (
    <RecruiterShell
      title={name}
      lead={
        app
          ? t("recruiter.applicationDetail.lead", {
              job: job.data?.title ?? t("recruiter.applicationDetail.jobFallback"),
              date: formatDate(app.createdAt),
            })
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
            <Button variant="secondary" icon="mail" onClick={() => setEmailOpen(true)}>
              {t("recruiter.applications.email")}
            </Button>
            {canScheduleInterview(app.status) && (
              <Button variant="secondary" icon="calendar" onClick={() => setInterviewOpen(true)}>
                {t("recruiter.applications.schedule")}
              </Button>
            )}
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
        <div className="jp-app-detail">
          <div className="jp-app-detail-bar">
            <StatusMark
              tone={
                app.status === "rejected"
                  ? "danger"
                  : app.status === "accepted"
                    ? "success"
                    : app.status === "cancelled"
                      ? "neutral"
                      : "info"
              }
            >
              {STATUS_LABEL[app.status]}
            </StatusMark>
            <span className="jp-apps-email">{app.applicantEmail ?? ""}</span>
            {typeof app.score === "number" && (
              <button type="button" className="jp-textbtn" onClick={() => setView("score")}>
                {t("collab.application.score", { score: Math.round(app.score) })}
              </button>
            )}
            <span className="jp-spacer" />
            <StagePicker
              applicationId={app.id}
              jobId={app.jobId}
              stageId={app.pipelineStageId ?? null}
              readOnly={readOnly}
            />
            <Link className="jp-link" to={`/recruiter/jobs/${app.jobId}/team`}>
              {t("collab.job.title")}
            </Link>
            {next.length > 0 ? (
              <form
                className="jp-apps-status"
                onSubmit={(e) => {
                  e.preventDefault();
                  const form = new FormData(e.currentTarget);
                  const value = String(form.get("next") ?? "") as ApplicationStatus;
                  if (!value) return;
                  if (isDecision(value)) setDecision({ id: app.id, name, next: value });
                  else update.mutate({ next: value });
                }}
              >
                <label className="jp-sr-only" htmlFor="detail-next">
                  {t("recruiter.applications.updateStatusLabel")}
                </label>
                <select id="detail-next" name="next" className="jp-input" defaultValue="" required>
                  <option value="" disabled>
                    {t("recruiter.applications.chooseNext")}
                  </option>
                  {next.map((s) => (
                    <option key={s} value={s}>
                      {STATUS_LABEL[s]}
                    </option>
                  ))}
                </select>
                <Button type="submit" size="sm" loading={update.isPending}>
                  {t("recruiter.applications.update")}
                </Button>
              </form>
            ) : (
              <span className="jp-muted">{t("recruiter.applications.ended")}</span>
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

          <div className="jp-workbench">
            <Tabs
              label={t("recruiter.applicationDetail.documentTitle")}
              items={[
                { key: "profile", label: t("collab.application.profile") },
                { key: "score", label: t("recruiter.applicationDetail.scoreTitle") },
                { key: "interviews", label: t("collab.application.interviews") },
                { key: "activity", label: t("collab.application.activity") },
              ]}
              value={view}
              onChange={setView}
            >
              {view === "profile" && (
                <>
                  <Panel title={t("recruiter.applicationDetail.coverTitle")}>
                    {app.coverLetter ? (
                      <p className="jp-app-cover">{app.coverLetter}</p>
                    ) : (
                      <p className="jp-muted">{t("recruiter.applicationDetail.coverEmpty")}</p>
                    )}
                  </Panel>
                  <Panel title={t("recruiter.applicationDetail.cvTitle")}>
                    {app.cvUrl ? (
                      <CvViewer cvUrl={app.cvUrl} fileName={app.cvFileName} />
                    ) : (
                      <p className="jp-muted">{t("recruiter.applicationDetail.cvEmpty")}</p>
                    )}
                  </Panel>
                </>
              )}
              {view === "score" && (
                <Panel title={t("recruiter.applicationDetail.scoreTitle")}>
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
                </Panel>
              )}
              {view === "interviews" && (
                <Panel>
                  <Scorecards applicationId={app.id} jobId={app.jobId} readOnly={readOnly} />
                </Panel>
              )}
              {view === "activity" && (
                <Panel>
                  <ActivityFeed scope="applications" id={app.id} />
                </Panel>
              )}
            </Tabs>

            <aside className="jp-workbench-side" aria-label={t("collab.application.teamwork")}>
              <Tabs
                label={t("collab.application.teamwork")}
                items={[
                  { key: "notes", label: t("collab.application.notes") },
                  { key: "tasks", label: t("collab.tasks.title") },
                  { key: "assignees", label: t("collab.assignments.title") },
                ]}
                value={side}
                onChange={setSide}
              >
                {side === "notes" && <NotesPanel applicationId={app.id} readOnly={readOnly} />}
                {side === "tasks" && <TasksPanel applicationId={app.id} jobId={app.jobId} readOnly={readOnly} />}
                {side === "assignees" && <AssignmentsPanel applicationId={app.id} readOnly={readOnly} />}
              </Tabs>
            </aside>
          </div>
        </div>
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

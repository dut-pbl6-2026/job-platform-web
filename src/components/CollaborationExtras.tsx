import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QueryState, TASK_STATUSES, useCollabAction, useTaskLabels } from "./CollaborationPanels";
import { Alert, Button, Field, Input, Pagination, Select, Textarea } from "./ui";
import {
  fetchActivity,
  fetchFeedback,
  fetchPipelineStages,
  moveApplicationStage,
  saveFeedback,
} from "../lib/collaborationApi";
import { formatDateTime } from "../lib/dates";
import { listInterviews, type Interview } from "../lib/engagementApi";
import { httpStatus } from "../lib/http";
import { collabError, usePeople } from "../lib/people";
import { showToast } from "../lib/toastBus";
import type { Activity, Feedback, Recommendation } from "../types/collaboration";

/* Activity ---------------------------------------------------------------------------------------- */

const ACTIVITY_TYPES = [
  "team.created",
  "team.renamed",
  "team.deleted",
  "team.member_added",
  "team.member_removed",
  "team.member_role_changed",
  "assignment.added",
  "assignment.removed",
  "note.created",
  "note.updated",
  "note.deleted",
  "stage.created",
  "stage.updated",
  "stage.deleted",
  "application.stage_moved",
  "task.created",
  "task.updated",
  "task.assigned",
  "task.status_changed",
  "task.deleted",
  "task.checklist_item_added",
  "task.checklist_item_completed",
  "task.checklist_item_reopened",
  "task.checklist_item_removed",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
const ROLES = ["Owner", "Reviewer", "Observer"] as const;

export function ActivityFeed({ scope, id }: { scope: "jobs" | "applications"; id: string }) {
  const { t } = useTranslation();
  const { nameOf } = usePeople();
  const labels = useTaskLabels();
  const [page, setPage] = useState(0);
  const activity = useQuery({
    queryKey: ["collab", "activity", scope, id, page],
    queryFn: () => fetchActivity(scope, id, page),
    staleTime: 0,
  });

  // `from`/`to` may be an enum, a name or an id; only the first two are shown.
  function value(raw: string | null): string | null {
    if (!raw || UUID.test(raw)) return null;
    const status = TASK_STATUSES.find((s) => s === raw);
    if (status) return labels.status(status);
    const role = ROLES.find((r) => r === raw);
    return role ? t(`collab.teams.role.${role}`) : raw;
  }

  function line(entry: Activity) {
    const type = ACTIVITY_TYPES.find((known) => known === entry.type);
    const what = type ? t(`collab.activity.${type.replace(".", "_") as "team_created"}`) : t("collab.activity.other");
    const label = entry.label && !UUID.test(entry.label) ? entry.label : null;
    const subject = entry.subjectUserId ? nameOf(entry.subjectUserId) : null;
    const from = value(entry.from);
    const to = value(entry.to);
    const change = from && to ? `${from} → ${to}` : to;
    return (
      <li key={entry.id}>
        <p>
          <strong>{nameOf(entry.actorId, entry.actorName)}</strong> {what}
          {label && <span className="jp-history-label"> {label}</span>}
          {subject && <span> · {subject}</span>}
          {change && <span> · {change}</span>}
        </p>
        <time dateTime={entry.createdAt}>{formatDateTime(entry.createdAt)}</time>
      </li>
    );
  }

  const data = activity.data;
  return (
    <div className="jp-collab">
      <QueryState query={activity} />
      {data?.items.length === 0 && <p className="jp-muted">{t("collab.activity.empty")}</p>}
      {data && data.items.length > 0 && <ol className="jp-history">{data.items.map(line)}</ol>}
      {data && data.total > data.size && (
        <Pagination page={page} totalPages={Math.ceil(data.total / data.size)} onPage={setPage} />
      )}
    </div>
  );
}

/* Pipeline stage of one applicant ----------------------------------------------------------------- */

export function useStageMove() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function move(applicationId: string, stageId: string, expected: string | null) {
    setBusy(true);
    try {
      const result = await moveApplicationStage(applicationId, stageId, expected);
      const created = result.createdTaskIds?.length ?? 0;
      showToast({
        kind: "success",
        title: created ? t("collab.stages.movedWithTasks", { count: created }) : t("collab.stages.moved"),
      });
    } catch (e) {
      showToast({
        kind: "error",
        title: httpStatus(e) === 409 ? t("collab.stages.stale") : collabError(e, t("collab.actionFailed")),
      });
    }
    await queryClient.invalidateQueries({ queryKey: ["recruiter"] });
    await queryClient.invalidateQueries({ queryKey: ["collab"] });
    setBusy(false);
  }

  return { busy, move };
}

export function StagePicker({
  applicationId,
  jobId,
  stageId,
  readOnly,
}: {
  applicationId: string;
  jobId: string;
  stageId: string | null;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const { busy, move } = useStageMove();
  const stages = useQuery({ queryKey: ["collab", "stages", jobId], queryFn: () => fetchPipelineStages(jobId) });
  if (stages.isError) return <span className="jp-muted">{collabError(stages.error, t("collab.loadFailed"))}</span>;
  if (!stages.data?.length) return null;
  return (
    <div className="jp-control-field">
      <span aria-hidden="true">{t("collab.stages.current")}</span>
      <Select
        aria-label={t("collab.stages.current")}
        value={stageId ?? ""}
        disabled={busy || readOnly}
        onChange={(event) => void move(applicationId, event.target.value, stageId)}
      >
        {!stageId && <option value="">{t("collab.stages.unset")}</option>}
        {stages.data.map((stage) => (
          <option key={stage.id} value={stage.id}>
            {stage.name}
          </option>
        ))}
      </Select>
    </div>
  );
}

/* Interview scorecards ---------------------------------------------------------------------------- */

const RECOMMENDATIONS: Recommendation[] = ["StrongYes", "Yes", "No", "StrongNo"];

export function Scorecards({
  applicationId,
  jobId,
  readOnly,
}: {
  applicationId: string;
  jobId: string;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const interviews = useQuery({
    queryKey: ["recruiter", "interviews", "job", jobId],
    queryFn: () => listInterviews({ jobId }),
  });
  const mine = interviews.data?.filter((interview) => interview.applicationId === applicationId) ?? [];
  return (
    <div className="jp-collab">
      <QueryState query={interviews} />
      {interviews.data && mine.length === 0 && <p className="jp-muted">{t("collab.feedback.noInterviews")}</p>}
      {mine.map((interview) => (
        <InterviewScorecard key={interview.id} interview={interview} readOnly={readOnly} />
      ))}
    </div>
  );
}

function InterviewScorecard({ interview, readOnly }: { interview: Interview; readOnly: boolean }) {
  const { t } = useTranslation();
  const { nameOf, me } = usePeople();
  const [editing, setEditing] = useState(false);
  const cancelled = interview.status === "cancelled";
  const feedback = useQuery({
    queryKey: ["collab", "feedback", interview.id],
    queryFn: () => fetchFeedback(interview.id),
  });
  const own = feedback.data?.find((entry) => entry.authorId === me);

  return (
    <section className="jp-scorecard">
      <header>
        <h3>{formatDateTime(interview.startsAtUtc)}</h3>
        {cancelled && <span className="jp-tag">{t("collab.feedback.cancelled")}</span>}
        {!readOnly && !cancelled && !editing && feedback.data && (
          <Button variant="secondary" icon={own ? "pencil" : "plus"} onClick={() => setEditing(true)}>
            {own ? t("collab.feedback.editMine") : t("collab.feedback.add")}
          </Button>
        )}
      </header>
      <QueryState query={feedback} />
      {feedback.data?.length === 0 && !editing && <p className="jp-muted">{t("collab.feedback.empty")}</p>}
      {feedback.data?.map((entry) => (
        <article key={entry.id} className="jp-feedback">
          <p>
            <strong>{nameOf(entry.authorId, entry.authorName)}</strong>
            <span className={entry.recommendation.endsWith("Yes") ? "jp-tag is-success" : "jp-tag is-danger"}>
              {t(`collab.feedback.recommend.${entry.recommendation}`)}
            </span>
          </p>
          <dl>
            {entry.competencies.map((competency) => (
              <div key={competency.name}>
                <dt>{competency.name}</dt>
                <dd>{t("collab.feedback.score", { score: competency.score })}</dd>
              </div>
            ))}
          </dl>
          {entry.notes && <p className="jp-feedback-notes">{entry.notes}</p>}
        </article>
      ))}
      {editing && <FeedbackForm interviewId={interview.id} initial={own} onDone={() => setEditing(false)} />}
    </section>
  );
}

function FeedbackForm({
  interviewId,
  initial,
  onDone,
}: {
  interviewId: string;
  initial: Feedback | undefined;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const { busy, run } = useCollabAction();
  const [rows, setRows] = useState(initial?.competencies ?? [{ name: "", score: 3 }]);
  const [notes, setNotes] = useState(initial?.notes ?? "");
  const [recommendation, setRecommendation] = useState<string>(initial?.recommendation ?? "");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const competencies = rows.filter((r) => r.name.trim()).map((r) => ({ name: r.name.trim(), score: r.score }));
    const unique = new Set(competencies.map((c) => c.name.toLowerCase())).size === competencies.length;
    if (!competencies.length || !unique || !recommendation) return setError(t("collab.feedback.required"));
    setError(null);
    const ok = await run(
      () =>
        saveFeedback(interviewId, {
          competencies,
          notes: notes.trim() || null,
          recommendation: recommendation as Recommendation,
        }),
      t("collab.feedback.saved"),
    );
    if (ok) onDone();
  }

  return (
    <form className="jp-template-form" onSubmit={(event) => void submit(event)}>
      {error && <Alert tone="error">{error}</Alert>}
      <ul className="jp-score-rows">
        {rows.map((row, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows have no id and all fields are controlled.
          <li key={index}>
            <Input
              aria-label={t("collab.feedback.competency", { n: index + 1 })}
              placeholder={t("collab.feedback.competencyHint")}
              value={row.name}
              maxLength={100}
              onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, name: e.target.value } : r)))}
            />
            <Select
              aria-label={t("collab.feedback.scoreOf", { n: index + 1 })}
              value={row.score}
              onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, score: Number(e.target.value) } : r)))}
            >
              {[1, 2, 3, 4, 5].map((score) => (
                <option key={score} value={score}>
                  {t("collab.feedback.score", { score })}
                </option>
              ))}
            </Select>
            <Button
              variant="ghost"
              className="jp-iconly"
              icon="x"
              disabled={rows.length === 1}
              aria-label={t("collab.templates.removeItem", { n: index + 1 })}
              onClick={() => setRows(rows.filter((_, i) => i !== index))}
            />
          </li>
        ))}
      </ul>
      <div>
        <Button
          variant="ghost"
          icon="plus"
          disabled={rows.length >= 20}
          onClick={() => setRows([...rows, { name: "", score: 3 }])}
        >
          {t("collab.feedback.addCompetency")}
        </Button>
      </div>
      <Field id={`fb-rec-${interviewId}`} label={t("collab.feedback.recommendation")} required>
        <Select value={recommendation} onChange={(e) => setRecommendation(e.target.value)}>
          <option value="">{t("collab.feedback.choose")}</option>
          {RECOMMENDATIONS.map((value) => (
            <option key={value} value={value}>
              {t(`collab.feedback.recommend.${value}`)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`fb-notes-${interviewId}`} label={t("collab.feedback.notes")} optional>
        <Textarea rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
      </Field>
      <div className="jp-form-actions">
        <Button variant="secondary" onClick={onDone} disabled={busy}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" loading={busy}>
          {t("collab.feedback.save")}
        </Button>
      </div>
    </form>
  );
}

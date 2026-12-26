import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Alert, Button, Checkbox, Field, Icon, Input, Select, SkeletonBlock, Textarea, cx, ConfirmDialog } from "./ui";
import {
  applyChecklistTemplate,
  assignRecruiter,
  createApplicationNote,
  deleteApplicationNote,
  fetchApplicationNotes,
  fetchAssignments,
  fetchChecklistTemplates,
  unassignRecruiter,
  updateApplicationNote,
} from "../lib/collaborationApi";
import { formatDateTime, formatDayTime } from "../lib/dates";
import { collabError, usePeople } from "../lib/people";
import {
  addChecklistItem,
  assignTask,
  changeTaskStatus,
  createApplicationTask,
  deleteChecklistItem,
  deleteTask,
  fetchApplicationTasks,
  toggleChecklistItem,
  updateTask,
  type TaskAction,
} from "../lib/tasksApi";
import { showToast } from "../lib/toastBus";
import type { Note, RecruiterTask } from "../types/collaboration";
import { useConfirmState } from "../hooks/useConfirmState";

/** Loading and failure of a panel's query, with a retry. */
export function QueryState({
  query,
}: {
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown };
}) {
  const { t } = useTranslation();
  if (query.isPending) return <SkeletonBlock height={120} label={t("collab.loading")} />;
  if (!query.isError) return null;
  return (
    <Alert
      tone="error"
      action={
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {t("jobs.retry")}
        </Button>
      }
    >
      {collabError(query.error, t("collab.loadFailed"))}
    </Alert>
  );
}

/** Runs one change, reports a failure as a toast and reloads the collaboration data either way. */
export function useCollabAction() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function run(job: () => Promise<unknown>, done?: string): Promise<boolean> {
    setBusy(true);
    let ok = true;
    try {
      await job();
      if (done) showToast({ kind: "success", title: done });
    } catch (e) {
      ok = false;
      showToast({ kind: "error", title: collabError(e, t("collab.actionFailed")) });
    }
    await queryClient.invalidateQueries({ queryKey: ["collab"] });
    setBusy(false);
    return ok;
  }

  return { busy, run };
}

/* Notes ------------------------------------------------------------------------------------------- */

const MENTION = /@\[([^\]]+)\]\(([^)]+)\)/g;
type Mention = { name: string; userId: string };

/** "@[Name](id)" as stored → "@Name" as written, remembering who each name stands for. */
function readMentions(body: string): { text: string; mentions: Mention[] } {
  const mentions: Mention[] = [];
  const text = body.replace(MENTION, (_match, name: string, userId: string) => {
    mentions.push({ name, userId });
    return `@${name}`;
  });
  return { text, mentions };
}

function writeMentions(text: string, mentions: Mention[]): string {
  // Longest names first, so "An" never eats the start of "An Nguyen".
  return [...mentions]
    .sort((a, b) => b.name.length - a.name.length)
    .reduce((body, m) => body.split(`@${m.name}`).join(`@\u0000[${m.name}](${m.userId})`), text)
    .split("\u0000")
    .join("");
}

function NoteBody({ body }: { body: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  for (const match of body.matchAll(MENTION)) {
    parts.push(body.slice(last, match.index));
    parts.push(
      <span key={match.index} className="jp-mention">
        @{match[1]}
      </span>,
    );
    last = match.index + match[0].length;
  }
  parts.push(body.slice(last));
  return <p className="jp-note-body">{parts}</p>;
}

/** A textarea that offers colleagues after "@". */
function NoteComposer({
  initial = "",
  label,
  submitLabel,
  busy,
  onSubmit,
  onCancel,
  extra,
}: {
  initial?: string;
  label: string;
  submitLabel: string;
  busy: boolean;
  onSubmit: (body: string) => Promise<boolean>;
  onCancel?: () => void;
  extra?: ReactNode;
}) {
  const { t } = useTranslation();
  const { people, me } = usePeople();
  const parsed = useRef(readMentions(initial));
  const [text, setText] = useState(parsed.current.text);
  const mentions = useRef<Mention[]>(parsed.current.mentions);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);
  const area = useRef<HTMLTextAreaElement>(null);
  const id = useId();

  const matches =
    query === null
      ? []
      : people
          .filter((p) => p.userId !== me && (p.fullName || p.email).toLowerCase().includes(query.toLowerCase()))
          .slice(0, 5);

  function track(value: string, caret: number) {
    setText(value);
    const at = /(?:^|\s)@([^@\n]{0,30})$/.exec(value.slice(0, caret));
    setQuery(at ? at[1] : null);
    setActive(0);
  }

  function pick(userId: string, name: string) {
    const element = area.current;
    const caret = element?.selectionStart ?? text.length;
    const before = text.slice(0, caret);
    const start = before.lastIndexOf("@");
    const next = `${before.slice(0, start)}@${name} ${text.slice(caret)}`;
    mentions.current = [...mentions.current.filter((m) => m.userId !== userId), { name, userId }];
    setText(next);
    setQuery(null);
    element?.focus();
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (!text.trim() || busy) return;
    if (await onSubmit(writeMentions(text.trim(), mentions.current))) {
      setText("");
      mentions.current = [];
    }
  }

  return (
    <form className="jp-composer" onSubmit={(event) => void submit(event)}>
      <label className="jp-sr-only" htmlFor={id}>
        {label}
      </label>
      <Textarea
        ref={area}
        id={id}
        rows={3}
        maxLength={4000}
        value={text}
        placeholder={t("collab.notes.placeholder")}
        onChange={(event) => track(event.target.value, event.target.selectionStart)}
        onBlur={() => setQuery(null)}
        onKeyDown={(event) => {
          if (matches.length > 0) {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const delta = event.key === "ArrowDown" ? 1 : -1;
              setActive((active + delta + matches.length) % matches.length);
              return;
            }
            if (event.key === "Enter" || event.key === "Tab") {
              event.preventDefault();
              pick(matches[active].userId, matches[active].fullName || matches[active].email);
              return;
            }
            if (event.key === "Escape") return setQuery(null);
          }
          if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) void submit();
        }}
      />
      {matches.length > 0 && (
        <ul className="jp-mention-list" aria-label={t("collab.notes.mentionList")}>
          {matches.map((person, index) => (
            <li key={person.userId}>
              <button
                type="button"
                className={cx(index === active && "is-active")}
                // Keep focus in the textarea while choosing with the mouse.
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(person.userId, person.fullName || person.email)}
              >
                <strong>{person.fullName || person.email}</strong>
                <span className="jp-muted">{person.email}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="jp-composer-foot">
        {extra ?? <span className="jp-muted jp-composer-hint">{t("collab.notes.hint")}</span>}
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
        <Button type="submit" loading={busy} disabled={!text.trim()}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function NotesPanel({ applicationId, readOnly }: { applicationId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const { nameOf, me } = usePeople();
  const { busy, run } = useCollabAction();
  const [visibility, setVisibility] = useState("Team");
  const [replying, setReplying] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const notes = useQuery({
    queryKey: ["collab", "notes", applicationId],
    queryFn: () => fetchApplicationNotes(applicationId),
    staleTime: 0,
  });
  const items = notes.data?.items ?? [];
  const roots = items.filter((note) => !note.parentNoteId);

  const post = (body: string, parent: Note | null) =>
    run(async () => {
      await createApplicationNote(applicationId, {
        body,
        // A reply to a private note has to stay private.
        visibility: parent?.visibility === "Private" ? "Private" : parent ? "Team" : visibility,
        parentNoteId: parent?.id ?? null,
      });
      setReplying(null);
    });

  function render(note: Note): ReactNode {
    const mine = note.authorId === me;
    const replies = items.filter((other) => other.parentNoteId === note.id);
    return (
      <li key={note.id} className={cx("jp-note", note.visibility === "Private" && "is-private")}>
        <div className="jp-note-head">
          <strong>{nameOf(note.authorId, note.authorName)}</strong>
          {note.visibility === "Private" && <span className="jp-tag is-amber">{t("collab.notes.private")}</span>}
          <time dateTime={note.createdAt}>{formatDayTime(note.createdAt)}</time>
          {note.editedAt && <span className="jp-muted">{t("collab.notes.edited")}</span>}
        </div>
        {editing === note.id ? (
          <NoteComposer
            initial={note.body}
            label={t("collab.notes.editLabel")}
            submitLabel={t("sections.save")}
            busy={busy}
            onCancel={() => setEditing(null)}
            onSubmit={(body) =>
              run(async () => {
                await updateApplicationNote(applicationId, note.id, body);
                setEditing(null);
              })
            }
          />
        ) : (
          <NoteBody body={note.body} />
        )}
        {!readOnly && editing !== note.id && (
          <div className="jp-note-actions">
            <button type="button" className="jp-textbtn" onClick={() => setReplying(note.id)}>
              {t("collab.notes.reply")}
            </button>
            {mine && (
              <button type="button" className="jp-textbtn" onClick={() => setEditing(note.id)}>
                {t("collab.notes.edit")}
              </button>
            )}
            {mine && (
              <button type="button" className="jp-textbtn" onClick={() => setDeleting(note.id)}>
                {t("collab.delete")}
              </button>
            )}
            <ConfirmDialog
              open={deleting === note.id}
              title={t("collab.notes.deleteTitle")}
              confirmLabel={t("collab.delete")}
              busy={busy}
              onConfirm={() =>
                void run(() => deleteApplicationNote(applicationId, note.id)).then(() => setDeleting(null))
              }
              onClose={() => setDeleting(null)}
            />
          </div>
        )}
        {replies.length > 0 && <ul className="jp-note-replies">{replies.map(render)}</ul>}
        {replying === note.id && (
          <NoteComposer
            label={t("collab.notes.replyingTo", { name: nameOf(note.authorId, note.authorName) })}
            submitLabel={t("collab.notes.reply")}
            busy={busy}
            onCancel={() => setReplying(null)}
            onSubmit={(body) => post(body, note)}
          />
        )}
      </li>
    );
  }

  return (
    <div className="jp-collab">
      {!readOnly && (
        <NoteComposer
          label={t("collab.notes.body")}
          submitLabel={t("collab.notes.add")}
          busy={busy}
          onSubmit={(body) => post(body, null)}
          extra={
            <Select
              className="jp-composer-visibility"
              aria-label={t("collab.notes.visibility")}
              value={visibility}
              onChange={(event) => setVisibility(event.target.value)}
            >
              <option value="Team">{t("collab.notes.team")}</option>
              <option value="Private">{t("collab.notes.private")}</option>
            </Select>
          }
        />
      )}
      <QueryState query={notes} />
      {notes.data && roots.length === 0 && <p className="jp-muted">{t("collab.notes.emptyText")}</p>}
      {roots.length > 0 && <ul className="jp-notes">{roots.map(render)}</ul>}
    </div>
  );
}

/* Assignments ------------------------------------------------------------------------------------- */

export function AssignmentsPanel({ applicationId, readOnly }: { applicationId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const { people, nameOf } = usePeople();
  const { busy, run } = useCollabAction();
  const assignments = useQuery({
    queryKey: ["collab", "assignments", applicationId],
    queryFn: () => fetchAssignments(applicationId),
    staleTime: 0,
  });
  const taken = new Set(assignments.data?.map((a) => a.userId));
  const free = people.filter((person) => !taken.has(person.userId));

  return (
    <div className="jp-collab">
      {!readOnly && (
        <Select
          aria-label={t("collab.assignments.pick")}
          value=""
          disabled={busy || free.length === 0}
          onChange={(event) => {
            const userId = event.target.value;
            if (userId) void run(() => assignRecruiter(applicationId, userId));
          }}
        >
          <option value="">{t("collab.assignments.pick")}</option>
          {free.map((person) => (
            <option key={person.userId} value={person.userId}>
              {nameOf(person.userId, person.fullName)}
            </option>
          ))}
        </Select>
      )}
      <QueryState query={assignments} />
      {assignments.data?.length === 0 && <p className="jp-muted">{t("collab.assignments.empty")}</p>}
      <ul className="jp-people">
        {assignments.data?.map((assignment) => (
          <li key={assignment.userId}>
            <div>
              <strong>{nameOf(assignment.userId)}</strong>
              <span className="jp-muted">
                {t("collab.assignments.by", {
                  name: nameOf(assignment.assignedBy),
                  date: formatDateTime(assignment.assignedAt),
                })}
              </span>
            </div>
            {!readOnly && (
              <Button
                variant="ghost"
                className="jp-iconly"
                icon="x"
                disabled={busy}
                aria-label={t("collab.assignments.removeName", { name: nameOf(assignment.userId) })}
                onClick={() => void run(() => unassignRecruiter(applicationId, assignment.userId))}
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/* Tasks ------------------------------------------------------------------------------------------- */

export const TASK_STATUSES = ["Todo", "InProgress", "Blocked", "Done", "Cancelled"] as const;
export const PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;

export function useTaskLabels() {
  const { t } = useTranslation();
  return {
    status: (value: string) => {
      const key = TASK_STATUSES.find((s) => s === value);
      return key ? t(`collab.tasks.status.${key}`) : t("labels.unknown");
    },
    priority: (value: string) => {
      const key = PRIORITIES.find((s) => s === value);
      return key ? t(`collab.tasks.priority.${key}`) : t("labels.unknown");
    },
  };
}

const ACTIONS: Record<string, TaskAction[]> = {
  Todo: ["complete", "start"],
  InProgress: ["complete", "block"],
  Blocked: ["start", "complete"],
  Done: ["reopen"],
  Cancelled: ["reopen"],
};

const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const date = new Date(iso);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

export type TaskDraft = {
  title: string;
  description: string;
  due: string;
  priority: string;
  assigneeId: string;
};

export function TaskForm({
  initial,
  busy,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  initial: TaskDraft;
  busy: boolean;
  submitLabel: string;
  onSubmit: (draft: TaskDraft) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const { people, nameOf } = usePeople();
  const labels = useTaskLabels();
  const [draft, setDraft] = useState(initial);
  const id = useId();
  const set = (patch: Partial<TaskDraft>) => setDraft((current) => ({ ...current, ...patch }));

  return (
    <form
      className="jp-taskform"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.title.trim()) onSubmit({ ...draft, title: draft.title.trim() });
      }}
    >
      <Field id={`${id}-title`} label={t("collab.tasks.newTitle")} required className="jp-field--wide">
        <Input value={draft.title} maxLength={200} required onChange={(e) => set({ title: e.target.value })} />
      </Field>
      <Field id={`${id}-desc`} label={t("sections.field.description")} optional className="jp-field--wide">
        <Textarea
          rows={2}
          maxLength={2000}
          value={draft.description}
          onChange={(e) => set({ description: e.target.value })}
        />
      </Field>
      <Field id={`${id}-assignee`} label={t("collab.tasks.assignee")} className="jp-field--wide">
        <Select value={draft.assigneeId} onChange={(e) => set({ assigneeId: e.target.value })}>
          <option value="">{t("collab.nobody")}</option>
          {people.map((person) => (
            <option key={person.userId} value={person.userId}>
              {nameOf(person.userId, person.fullName)}
            </option>
          ))}
        </Select>
      </Field>
      <Field id={`${id}-due`} label={t("collab.tasks.due")} optional>
        <Input type="datetime-local" value={draft.due} onChange={(e) => set({ due: e.target.value })} />
      </Field>
      <Field id={`${id}-priority`} label={t("collab.tasks.priorityLabel")}>
        <Select value={draft.priority} onChange={(e) => set({ priority: e.target.value })}>
          {PRIORITIES.map((value) => (
            <option key={value} value={value}>
              {labels.priority(value)}
            </option>
          ))}
        </Select>
      </Field>
      <div className="jp-form-actions jp-field--wide">
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" loading={busy}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

const draftOf = (task: RecruiterTask): TaskDraft => ({
  title: task.title,
  description: task.description ?? "",
  due: toLocalInput(task.dueAtUtc),
  priority: task.priority,
  assigneeId: task.assigneeId ?? "",
});

export function TaskCard({
  task,
  readOnly,
  showApplication,
}: {
  task: RecruiterTask;
  readOnly: boolean;
  showApplication?: boolean;
}) {
  const { t } = useTranslation();
  const { nameOf } = usePeople();
  const labels = useTaskLabels();
  const { busy, run } = useCollabAction();
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useConfirmState(busy);
  const [cancelling, setCancelling] = useConfirmState(busy);
  const [label, setLabel] = useState("");
  const closed = task.status === "Done" || task.status === "Cancelled";
  const locked = readOnly || closed;
  const done = task.checklist.filter((item) => item.isDone).length;

  async function save(draft: TaskDraft) {
    const ok = await run(async () => {
      await updateTask(task.id, {
        title: draft.title,
        description: draft.description.trim() || null,
        dueAtUtc: draft.due ? new Date(draft.due).toISOString() : null,
        priority: draft.priority,
      });
      if (draft.assigneeId && draft.assigneeId !== task.assigneeId) await assignTask(task.id, draft.assigneeId);
    });
    if (ok) setEditing(false);
  }

  if (editing) {
    return (
      <div className="jp-task">
        <TaskForm
          initial={draftOf(task)}
          busy={busy}
          submitLabel={t("sections.save")}
          onSubmit={(draft) => void save(draft)}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  return (
    <div className={cx("jp-task", closed && "is-done")}>
      <div className="jp-task-head">
        <strong>{task.title}</strong>
        <span className="jp-tags">
          <span className="jp-tag">{labels.status(task.status)}</span>
          <span className={cx("jp-tag", (task.priority === "High" || task.priority === "Urgent") && "is-amber")}>
            {labels.priority(task.priority)}
          </span>
        </span>
      </div>
      <p className="jp-task-meta">
        <span>{nameOf(task.assigneeId)}</span>
        {task.dueAtUtc && (
          <span className={cx(task.isOverdue && "is-overdue")}>
            {t(task.isOverdue ? "collab.tasks.overdueAt" : "collab.tasks.dueAt", {
              date: formatDateTime(task.dueAtUtc),
            })}
          </span>
        )}
        {task.checklist.length > 0 && <span>{t("collab.tasks.progress", { done, total: task.checklist.length })}</span>}
      </p>
      {task.description && <p className="jp-task-desc">{task.description}</p>}
      {showApplication && task.applicationId && (
        <Link className="jp-link" to={`/recruiter/applications/${task.applicationId}`}>
          {t("collab.tasks.openApplication")}
        </Link>
      )}

      {task.checklist.length > 0 && (
        <ul className="jp-task-checklist">
          {task.checklist.map((item) => (
            <li key={item.id}>
              <Checkbox
                label={item.label}
                checked={item.isDone}
                disabled={busy || locked}
                onChange={() => void run(() => toggleChecklistItem(item.id))}
              />
              {!locked && (
                <button
                  type="button"
                  className="jp-task-remove"
                  aria-label={t("sections.delete", { name: item.label })}
                  onClick={() => void run(() => deleteChecklistItem(task.id, item.id))}
                >
                  <Icon name="x" size={14} />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!locked && (
        <form
          className="jp-inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (label.trim()) void run(() => addChecklistItem(task.id, label.trim())).then((ok) => ok && setLabel(""));
          }}
        >
          <Input
            aria-label={t("collab.tasks.itemLabel")}
            value={label}
            maxLength={200}
            placeholder={t("collab.tasks.itemPlaceholder")}
            onChange={(event) => setLabel(event.target.value)}
          />
          <Button type="submit" variant="secondary" disabled={busy || !label.trim()}>
            {t("collab.tasks.addItem")}
          </Button>
        </form>
      )}

      {!readOnly && (
        <div className="jp-task-actions">
          {(ACTIONS[task.status] ?? []).map((action, index) => (
            <Button
              key={action}
              variant={index === 0 && !closed ? "primary" : "secondary"}
              disabled={busy}
              onClick={() => void run(() => changeTaskStatus(task.id, action))}
            >
              {t(`collab.tasks.actions.${action}`)}
            </Button>
          ))}
          <span className="jp-task-actions-end">
            {!closed && (
              <>
                <Button variant="ghost" disabled={busy} onClick={() => setCancelling(true)}>
                  {t("collab.tasks.actions.cancel")}
                </Button>
                <Button
                  variant="ghost"
                  className="jp-iconly"
                  icon="pencil"
                  aria-label={t("sections.edit", { name: task.title })}
                  onClick={() => setEditing(true)}
                />
              </>
            )}
            <Button
              variant="ghost"
              className="jp-iconly"
              icon="trash"
              aria-label={t("sections.delete", { name: task.title })}
              onClick={() => setConfirming(true)}
            />
            <ConfirmDialog
              open={confirming}
              title={t("sections.confirmDelete", { name: task.title })}
              confirmLabel={t("sections.confirm")}
              busy={busy}
              onConfirm={() => void run(() => deleteTask(task.id))}
              onClose={() => setConfirming(false)}
            />
            <ConfirmDialog
              open={cancelling}
              title={t("collab.tasks.cancelTitle", { name: task.title })}
              cancelLabel={t("collab.tasks.keep")}
              confirmLabel={t("collab.tasks.actions.cancel")}
              busy={busy}
              onConfirm={() => void run(() => changeTaskStatus(task.id, "cancel"))}
              onClose={() => setCancelling(false)}
            />
          </span>
        </div>
      )}
    </div>
  );
}

export function TasksPanel({
  applicationId,
  jobId,
  readOnly,
}: {
  applicationId: string;
  jobId: string;
  readOnly: boolean;
}) {
  const { t } = useTranslation();
  const { me } = usePeople();
  const { busy, run } = useCollabAction();
  const [adding, setAdding] = useState(false);
  const tasks = useQuery({
    queryKey: ["collab", "applicationTasks", applicationId],
    queryFn: () => fetchApplicationTasks(applicationId),
    staleTime: 0,
  });
  const templates = useQuery({
    queryKey: ["collab", "templates", jobId],
    queryFn: () => fetchChecklistTemplates(jobId),
    staleTime: 30_000,
  });

  async function create(draft: TaskDraft) {
    const ok = await run(() =>
      createApplicationTask(applicationId, {
        title: draft.title,
        description: draft.description.trim() || null,
        dueAtUtc: draft.due ? new Date(draft.due).toISOString() : null,
        priority: draft.priority,
        visibility: "Team",
        assigneeId: draft.assigneeId || null,
      }),
    );
    if (ok) setAdding(false);
  }

  return (
    <div className="jp-collab">
      {!readOnly && !adding && (
        <div className="jp-collab-bar">
          <Button variant="secondary" icon="plus" onClick={() => setAdding(true)}>
            {t("collab.tasks.create")}
          </Button>
          {templates.data && templates.data.length > 0 && (
            <Select
              aria-label={t("collab.tasks.applyTemplate")}
              value=""
              disabled={busy}
              onChange={(event) => {
                const templateId = event.target.value;
                if (templateId)
                  void run(() => applyChecklistTemplate(applicationId, templateId), t("collab.tasks.applied"));
              }}
            >
              <option value="">{t("collab.tasks.applyTemplate")}</option>
              {templates.data.map((template) => (
                <option key={template.id} value={template.id}>
                  {template.name}
                </option>
              ))}
            </Select>
          )}
        </div>
      )}
      {adding && (
        <div className="jp-task">
          <TaskForm
            initial={{ title: "", description: "", due: "", priority: "Normal", assigneeId: me ?? "" }}
            busy={busy}
            submitLabel={t("collab.tasks.create")}
            onSubmit={(draft) => void create(draft)}
            onCancel={() => setAdding(false)}
          />
        </div>
      )}
      <QueryState query={tasks} />
      {tasks.data?.items.length === 0 && <p className="jp-muted">{t("collab.tasks.empty")}</p>}
      {tasks.data?.items.map((task) => (
        <TaskCard key={task.id} task={task} readOnly={readOnly} />
      ))}
    </div>
  );
}

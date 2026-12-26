import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useQuery } from "@tanstack/react-query";
import { QueryState, useCollabAction } from "./CollaborationPanels";
import { Alert, Button, Checkbox, EmptyState, Field, Input, Panel, Select, ConfirmDialog } from "./ui";
import {
  addHiringTeamMember,
  createChecklistTemplate,
  createHiringTeam,
  createPipelineStage,
  deleteChecklistTemplate,
  deleteHiringTeam,
  deletePipelineStage,
  fetchChecklistTemplates,
  fetchHiringTeams,
  fetchPipelineStages,
  removeHiringTeamMember,
  renameHiringTeam,
  updateChecklistTemplate,
  updateHiringTeamMember,
  updatePipelineStage,
  type ChecklistTemplateInput,
} from "../lib/collaborationApi";
import { usePeople } from "../lib/people";
import type { ChecklistTemplate, HiringTeam, PipelineStage } from "../types/collaboration";
import { useConfirmState } from "../hooks/useConfirmState";

const ROLES = ["Owner", "Reviewer", "Observer"] as const;
const KINDS = ["Active", "Hired", "Rejected"] as const;

/** A name field with its submit button, for creating or renaming. */
function NameForm({
  label,
  submitLabel,
  initial = "",
  busy,
  onSubmit,
  onCancel,
}: {
  label: string;
  submitLabel: string;
  initial?: string;
  busy: boolean;
  onSubmit: (name: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (name.trim() && (await onSubmit(name.trim()))) setName("");
  }
  return (
    <form className="jp-inline-form" onSubmit={(event) => void submit(event)}>
      <Input
        aria-label={label}
        placeholder={label}
        value={name}
        maxLength={100}
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" variant="secondary" loading={busy} disabled={!name.trim()}>
        {submitLabel}
      </Button>
      {onCancel && (
        <Button variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
      )}
    </form>
  );
}

function ConfirmDelete({ name, busy, onDelete }: { name: string; busy: boolean; onDelete: () => void }) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useConfirmState(busy);
  return (
    <>
      <Button
        variant="ghost"
        className="jp-iconly"
        icon="trash"
        aria-label={t("sections.delete", { name })}
        onClick={() => setConfirming(true)}
      />
      <ConfirmDialog
        open={confirming}
        title={t("sections.confirmDelete", { name })}
        confirmLabel={t("sections.confirm")}
        busy={busy}
        onConfirm={onDelete}
        onClose={() => setConfirming(false)}
      />
    </>
  );
}

export function HiringTeamsPanel({ jobId, readOnly }: { jobId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const { busy, run } = useCollabAction();
  const teams = useQuery({ queryKey: ["collab", "teams", jobId], queryFn: () => fetchHiringTeams(jobId) });

  return (
    <div className="jp-collab">
      {!readOnly && (
        <NameForm
          label={t("collab.teams.name")}
          submitLabel={t("collab.teams.create")}
          busy={busy}
          onSubmit={(name) => run(() => createHiringTeam(jobId, name))}
        />
      )}
      <QueryState query={teams} />
      {teams.data?.length === 0 && (
        <Panel>
          <EmptyState title={t("collab.teams.empty")}>{t("collab.teams.emptyText")}</EmptyState>
        </Panel>
      )}
      <div className="jp-team-grid">
        {teams.data?.map((team) => (
          <Team key={team.id} team={team} readOnly={readOnly} />
        ))}
      </div>
    </div>
  );
}

function Team({ team, readOnly }: { team: HiringTeam; readOnly: boolean }) {
  const { t } = useTranslation();
  const { people, nameOf } = usePeople();
  const { busy, run } = useCollabAction();
  const [renaming, setRenaming] = useState(false);
  const [role, setRole] = useState<string>("Reviewer");
  const inTeam = new Set(team.members.map((member) => member.userId));
  const roleName = (value: string) => {
    const known = ROLES.find((r) => r === value);
    return known ? t(`collab.teams.role.${known}`) : t("labels.unknown");
  };

  return (
    <Panel
      title={team.name}
      actions={
        readOnly ? undefined : (
          <>
            <Button
              variant="ghost"
              className="jp-iconly"
              icon="pencil"
              aria-label={t("sections.edit", { name: team.name })}
              onClick={() => setRenaming(!renaming)}
            />
            <ConfirmDelete name={team.name} busy={busy} onDelete={() => void run(() => deleteHiringTeam(team.id))} />
          </>
        )
      }
    >
      {renaming && (
        <NameForm
          label={t("collab.teams.name")}
          submitLabel={t("sections.save")}
          initial={team.name}
          busy={busy}
          onCancel={() => setRenaming(false)}
          onSubmit={async (name) => {
            const ok = await run(() => renameHiringTeam(team.id, name));
            if (ok) setRenaming(false);
            return false;
          }}
        />
      )}
      <ul className="jp-people">
        {team.members.map((member) => (
          <li key={member.userId}>
            <div>
              <strong>{nameOf(member.userId)}</strong>
              {readOnly && <span className="jp-muted">{roleName(member.role)}</span>}
            </div>
            {!readOnly && (
              <>
                <Select
                  aria-label={t("collab.teams.roleOf", { name: nameOf(member.userId) })}
                  value={member.role}
                  disabled={busy}
                  onChange={(event) =>
                    void run(() => updateHiringTeamMember(team.id, member.userId, event.target.value))
                  }
                >
                  {ROLES.map((value) => (
                    <option key={value} value={value}>
                      {roleName(value)}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="ghost"
                  className="jp-iconly"
                  icon="x"
                  disabled={busy}
                  aria-label={t("collab.teams.removeName", { name: nameOf(member.userId) })}
                  onClick={() => void run(() => removeHiringTeamMember(team.id, member.userId))}
                />
              </>
            )}
          </li>
        ))}
      </ul>
      {!readOnly && (
        <div className="jp-collab-bar jp-team-add">
          <Select
            aria-label={t("collab.teams.addMember")}
            value=""
            disabled={busy}
            onChange={(event) => {
              const userId = event.target.value;
              if (userId) void run(() => addHiringTeamMember(team.id, userId, role));
            }}
          >
            <option value="">{t("collab.teams.addMember")}</option>
            {people
              .filter((person) => !inTeam.has(person.userId))
              .map((person) => (
                <option key={person.userId} value={person.userId}>
                  {nameOf(person.userId, person.fullName)}
                </option>
              ))}
          </Select>
          <Select aria-label={t("collab.teams.newRole")} value={role} onChange={(event) => setRole(event.target.value)}>
            {ROLES.map((value) => (
              <option key={value} value={value}>
                {roleName(value)}
              </option>
            ))}
          </Select>
        </div>
      )}
    </Panel>
  );
}

export function PipelineStagesPanel({ jobId, readOnly }: { jobId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const { busy, run } = useCollabAction();
  const [kind, setKind] = useState("Active");
  const [renaming, setRenaming] = useState<string | null>(null);
  const stages = useQuery({ queryKey: ["collab", "stages", jobId], queryFn: () => fetchPipelineStages(jobId) });
  const items = stages.data ?? [];
  const kindName = (value: string) => {
    const known = KINDS.find((k) => k === value);
    return known ? t(`collab.stages.kind.${known}`) : t("labels.unknown");
  };

  function swap(current: PipelineStage, other: PipelineStage) {
    void run(async () => {
      await updatePipelineStage(current.id, { sortOrder: other.sortOrder });
      await updatePipelineStage(other.id, { sortOrder: current.sortOrder });
    });
  }

  return (
    <Panel title={t("collab.stages.title")} className="jp-narrow-panel">
      <QueryState query={stages} />
      {stages.data?.length === 0 && <p className="jp-muted">{t("collab.stages.emptyText")}</p>}
      <ol className="jp-stage-list">
        {items.map((stage, index) => (
          <li key={stage.id}>
            <span className="jp-stage-order">{index + 1}</span>
            {renaming === stage.id ? (
              <NameForm
                label={t("collab.stages.name")}
                submitLabel={t("sections.save")}
                initial={stage.name}
                busy={busy}
                onCancel={() => setRenaming(null)}
                onSubmit={async (name) => {
                  const ok = await run(() => updatePipelineStage(stage.id, { name }));
                  if (ok) setRenaming(null);
                  return false;
                }}
              />
            ) : (
              <>
                <span className="jp-stage-name">{stage.name}</span>
                <span className="jp-tag">{kindName(stage.kind)}</span>
                {!readOnly && (
                  <span className="jp-item-actions">
                    <Button
                      variant="ghost"
                      className="jp-iconly"
                      icon="chevronUp"
                      aria-label={t("collab.stages.moveUp", { name: stage.name })}
                      disabled={busy || index === 0}
                      onClick={() => swap(stage, items[index - 1])}
                    />
                    <Button
                      variant="ghost"
                      className="jp-iconly"
                      icon="chevronDown"
                      aria-label={t("collab.stages.moveDown", { name: stage.name })}
                      disabled={busy || index === items.length - 1}
                      onClick={() => swap(stage, items[index + 1])}
                    />
                    <Button
                      variant="ghost"
                      className="jp-iconly"
                      icon="pencil"
                      aria-label={t("sections.edit", { name: stage.name })}
                      onClick={() => setRenaming(stage.id)}
                    />
                    <ConfirmDelete
                      name={stage.name}
                      busy={busy}
                      onDelete={() => void run(() => deletePipelineStage(stage.id))}
                    />
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {!readOnly && (
        <div className="jp-stage-add">
          <Select
            aria-label={t("collab.stages.kindLabel")}
            value={kind}
            onChange={(event) => setKind(event.target.value)}
          >
            {KINDS.map((value) => (
              <option key={value} value={value}>
                {kindName(value)}
              </option>
            ))}
          </Select>
          <NameForm
            label={t("collab.stages.name")}
            submitLabel={t("collab.stages.create")}
            busy={busy}
            onSubmit={(name) => run(() => createPipelineStage(jobId, { name, kind }))}
          />
        </div>
      )}
    </Panel>
  );
}

const emptyItem = { label: "", createsTask: false, dueOffsetDays: null };

function TemplateForm({
  initial,
  stages,
  busy,
  onSubmit,
  onCancel,
}: {
  initial: ChecklistTemplateInput;
  stages: PipelineStage[];
  busy: boolean;
  onSubmit: (input: ChecklistTemplateInput) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState(false);
  const setItem = (index: number, patch: Partial<ChecklistTemplateInput["items"][number]>) =>
    setDraft((d) => ({ ...d, items: d.items.map((item, i) => (i === index ? { ...item, ...patch } : item)) }));

  function submit(event: FormEvent) {
    event.preventDefault();
    const items = draft.items
      .filter((item) => item.label.trim())
      .map((item, sortOrder) => ({
        label: item.label.trim(),
        createsTask: item.createsTask,
        dueOffsetDays: item.createsTask ? item.dueOffsetDays : null,
        sortOrder,
      }));
    if (!draft.name.trim() || items.length === 0) return setError(true);
    onSubmit({ name: draft.name.trim(), stageId: draft.stageId || null, items });
  }

  return (
    <form className="jp-template-form" onSubmit={submit} noValidate>
      {error && <Alert tone="error">{t("collab.templates.required")}</Alert>}
      <div className="jp-form-grid">
        <Field id="tpl-name" label={t("collab.templates.name")} required>
          <Input value={draft.name} maxLength={100} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </Field>
        <Field id="tpl-stage" label={t("collab.templates.stage")} hint={t("collab.templates.stageHint")}>
          <Select value={draft.stageId ?? ""} onChange={(e) => setDraft({ ...draft, stageId: e.target.value })}>
            <option value="">{t("collab.templates.anyStage")}</option>
            {stages.map((stage) => (
              <option key={stage.id} value={stage.id}>
                {stage.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <ul className="jp-template-items">
        {draft.items.map((item, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: new rows have no id; all fields are controlled.
          <li key={index}>
            <Input
              aria-label={t("collab.templates.item", { n: index + 1 })}
              placeholder={t("collab.templates.item", { n: index + 1 })}
              value={item.label}
              maxLength={200}
              onChange={(e) => setItem(index, { label: e.target.value })}
            />
            <Checkbox
              label={t("collab.templates.createsTask")}
              checked={item.createsTask}
              onChange={(e) => setItem(index, { createsTask: e.target.checked })}
            />
            <Input
              type="number"
              min={0}
              max={365}
              aria-label={t("collab.templates.offset")}
              placeholder={t("collab.templates.offset")}
              disabled={!item.createsTask}
              value={item.dueOffsetDays ?? ""}
              onChange={(e) => setItem(index, { dueOffsetDays: e.target.value ? Number(e.target.value) : null })}
            />
            <Button
              variant="ghost"
              className="jp-iconly"
              icon="x"
              disabled={draft.items.length === 1}
              aria-label={t("collab.templates.removeItem", { n: index + 1 })}
              onClick={() => setDraft({ ...draft, items: draft.items.filter((_, i) => i !== index) })}
            />
          </li>
        ))}
      </ul>
      <div className="jp-collab-bar">
        <Button
          variant="ghost"
          icon="plus"
          onClick={() => setDraft({ ...draft, items: [...draft.items, { ...emptyItem }] })}
        >
          {t("collab.templates.addItem")}
        </Button>
        <span className="jp-spacer" />
        <Button variant="secondary" onClick={onCancel} disabled={busy}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" loading={busy}>
          {t("sections.save")}
        </Button>
      </div>
    </form>
  );
}

export function ChecklistTemplatesPanel({ jobId, readOnly }: { jobId: string; readOnly: boolean }) {
  const { t } = useTranslation();
  const { busy, run } = useCollabAction();
  const [editing, setEditing] = useState<string | null>(null);
  const templates = useQuery({
    queryKey: ["collab", "templates", jobId],
    queryFn: () => fetchChecklistTemplates(jobId),
  });
  const stages = useQuery({ queryKey: ["collab", "stages", jobId], queryFn: () => fetchPipelineStages(jobId) });
  const stageName = (id: string | null) =>
    stages.data?.find((stage) => stage.id === id)?.name ?? t("collab.templates.anyStage");

  const form = (id: string, initial: ChecklistTemplateInput) => (
    <TemplateForm
      initial={initial}
      stages={stages.data ?? []}
      busy={busy}
      onCancel={() => setEditing(null)}
      onSubmit={(input) =>
        void run(() =>
          id === "new" ? createChecklistTemplate(jobId, input) : updateChecklistTemplate(id, input),
        ).then((ok) => ok && setEditing(null))
      }
    />
  );

  const inputOf = (template: ChecklistTemplate): ChecklistTemplateInput => ({
    name: template.name,
    stageId: template.stageId,
    items: template.items.length ? template.items : [{ ...emptyItem }],
  });

  return (
    <div className="jp-collab">
      {!readOnly && editing !== "new" && (
        <div>
          <Button variant="secondary" icon="plus" onClick={() => setEditing("new")}>
            {t("collab.templates.create")}
          </Button>
        </div>
      )}
      {editing === "new" && (
        <Panel title={t("collab.templates.create")}>
          {form("new", { name: "", stageId: null, items: [{ ...emptyItem }] })}
        </Panel>
      )}
      <QueryState query={templates} />
      {templates.data?.length === 0 && editing !== "new" && (
        <Panel>
          <EmptyState title={t("collab.templates.empty")}>{t("collab.templates.emptyText")}</EmptyState>
        </Panel>
      )}
      <div className="jp-team-grid">
        {templates.data?.map((template) => (
          <Panel
            key={template.id}
            title={template.name}
            actions={
              readOnly ? undefined : (
                <>
                  <Button
                    variant="ghost"
                    className="jp-iconly"
                    icon="pencil"
                    aria-label={t("sections.edit", { name: template.name })}
                    onClick={() => setEditing(template.id)}
                  />
                  <ConfirmDelete
                    name={template.name}
                    busy={busy}
                    onDelete={() => void run(() => deleteChecklistTemplate(template.id))}
                  />
                </>
              )
            }
          >
            {editing === template.id ? (
              form(template.id, inputOf(template))
            ) : (
              <>
                <p className="jp-muted">{stageName(template.stageId)}</p>
                <ul className="jp-template-view">
                  {template.items.map((item) => (
                    <li key={item.id ?? item.label}>
                      <span>{item.label}</span>
                      {item.createsTask && (
                        <span className="jp-tag">
                          {item.dueOffsetDays !== null
                            ? t("collab.templates.taskDue", { count: item.dueOffsetDays })
                            : t("collab.templates.task")}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </Panel>
        ))}
      </div>
    </div>
  );
}

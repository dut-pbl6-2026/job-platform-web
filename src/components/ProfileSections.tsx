import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { createSectionItem, deleteSectionItem, reorderSection, updateSectionItem } from "../lib/profileApi";
import {
  SECTION_FIELDS,
  itemView,
  sectionName,
  toBody,
  toValues,
  type FieldSpec,
  type SectionKey,
  type Values,
} from "../lib/profileSections";
import { safeHttpUrl } from "../lib/safeUrl";
import type { CustomSection } from "../types/profile";
import { RichText } from "./RichText";
import { SectionForm } from "./SectionForm";
import { Alert, Button, Panel } from "./ui";

export type SectionOps = {
  create: (body: Record<string, unknown>) => Promise<unknown>;
  /** Absent when the service has no update endpoint for the section. */
  update?: (id: string, body: Record<string, unknown>) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
  /** Absent when the section has a fixed (server-side) order. */
  reorder?: (ids: string[]) => Promise<unknown>;
};

export const restOps = (path: string): SectionOps => ({
  create: (body) => createSectionItem(path, body),
  update: (id, body) => updateSectionItem(path, id, body),
  remove: (id) => deleteSectionItem(path, id),
  reorder: (ids) => reorderSection(path, ids),
});

const moved = <T,>(list: T[], index: number, delta: number): T[] => {
  const next = [...list];
  [next[index], next[index + delta]] = [next[index + delta], next[index]];
  return next;
};

/** Move handlers for a row: undefined hides the button, null disables it (already first or last). */
function moves(ids: string[], index: number, reorder: ((ids: string[]) => void) | null) {
  if (!reorder || ids.length < 2) return { onUp: undefined, onDown: undefined };
  return {
    onUp: index > 0 ? () => reorder(moved(ids, index, -1)) : null,
    onDown: index < ids.length - 1 ? () => reorder(moved(ids, index, 1)) : null,
  };
}

/** Move, edit and delete controls of one entry. Deleting asks first, in place. */
export function ItemActions({
  name,
  deleteLabel,
  busy,
  onUp,
  onDown,
  onEdit,
  onDelete,
}: {
  name: string;
  deleteLabel?: string;
  busy: boolean;
  onUp?: (() => void) | null;
  onDown?: (() => void) | null;
  onEdit?: () => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [confirming, setConfirming] = useState(false);
  if (confirming) {
    return (
      <div className="jp-item-confirm">
        <span>{t("sections.confirmDelete", { name })}</span>
        <Button variant="secondary" onClick={() => setConfirming(false)} disabled={busy}>
          {t("common.cancel")}
        </Button>
        <Button variant="danger" loading={busy} onClick={onDelete}>
          {t("sections.confirm")}
        </Button>
      </div>
    );
  }
  return (
    <div className="jp-item-actions">
      {onUp !== undefined && (
        <Button
          variant="ghost"
          icon="chevronUp"
          className="jp-iconly"
          aria-label={t("sections.moveUp", { name })}
          disabled={!onUp || busy}
          onClick={() => onUp?.()}
        />
      )}
      {onDown !== undefined && (
        <Button
          variant="ghost"
          icon="chevronDown"
          className="jp-iconly"
          aria-label={t("sections.moveDown", { name })}
          disabled={!onDown || busy}
          onClick={() => onDown?.()}
        />
      )}
      {onEdit && (
        <Button
          variant="ghost"
          icon="pencil"
          className="jp-iconly"
          aria-label={t("sections.edit", { name })}
          title={t("sections.edit", { name })}
          onClick={onEdit}
        />
      )}
      <Button
        variant="ghost"
        icon="trash"
        className="jp-iconly"
        aria-label={deleteLabel ?? t("sections.delete", { name })}
        title={deleteLabel ?? t("sections.delete", { name })}
        onClick={() => setConfirming(true)}
      />
    </div>
  );
}

/** A panel listing one section's entries with add, edit, delete and reorder. */
export function ProfileSectionPanel({
  section,
  title,
  items,
  ops,
  onChange,
  emptyText,
  submitLabel,
  deleteLabel,
  initiallyOpen = false,
  headActions,
  addDefaults,
  id,
}: {
  section: SectionKey;
  title?: string;
  items: { id: string }[];
  ops: SectionOps;
  onChange: () => Promise<void>;
  emptyText?: string;
  submitLabel?: string;
  deleteLabel?: (name: string) => string;
  initiallyOpen?: boolean;
  headActions?: ReactNode;
  addDefaults?: Record<string, unknown>;
  id?: string;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<string | null>(initiallyOpen ? "new" : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fields: FieldSpec[] = SECTION_FIELDS[section];

  async function act(key: string, job: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await job();
      await onChange();
    } catch (e) {
      setError(httpStatus(e) === 404 ? t("sections.gone") : apiErrorMessage(e, t("sections.changeFailed")));
      await onChange();
    }
    setBusy(null);
  }

  async function save(values: Values, itemId: string) {
    const body = toBody(fields, values);
    if (itemId === "new") await ops.create(body);
    else await ops.update?.(itemId, body);
    await onChange();
    setEditing(null);
  }

  const form = (itemId: string, initial: Values) => (
    <SectionForm
      fields={fields}
      initial={initial}
      submitLabel={submitLabel ?? t("sections.save")}
      failure={t("sections.saveFailed")}
      onSubmit={(values) => save(values, itemId)}
      onCancel={() => setEditing(null)}
    />
  );

  const ids = items.map((item) => item.id);
  const reorder = ops.reorder ? (next: string[]) => void act("order", () => ops.reorder!(next)) : null;

  return (
    <div id={id} className="jp-section">
      <Panel
        title={title ?? sectionName(section)}
        actions={
          <>
            {headActions}
            <Button
              variant="secondary"
              icon={editing === "new" ? "x" : "plus"}
              aria-expanded={editing === "new"}
              onClick={() => setEditing(editing === "new" ? null : "new")}
            >
              {editing === "new" ? t("profile.close") : t("profile.add")}
            </Button>
          </>
        }
      >
        {error && (
          <Alert tone="error" className="jp-panel-alert">
            {error}
          </Alert>
        )}
        {items.length === 0 ? (
          editing !== "new" && <p className="jp-muted jp-section-empty">{emptyText ?? t("sections.empty")}</p>
        ) : (
          <ul className="jp-items">
            {items.map((item, index) => {
              if (editing === item.id) {
                return (
                  <li key={item.id} className="jp-item is-editing">
                    {form(item.id, toValues(fields, item as unknown as Record<string, unknown>))}
                  </li>
                );
              }
              const view = itemView(section, item);
              const link = safeHttpUrl(view.url);
              return (
                <li key={item.id} className="jp-item">
                  <div className="jp-item-main">
                    <strong className="jp-item-title">{view.title}</strong>
                    {view.sub && <span className="jp-item-sub">{view.sub}</span>}
                    {view.meta && <span className="jp-item-meta">{view.meta}</span>}
                    {link && (
                      <a className="jp-item-link" href={link} target="_blank" rel="noopener noreferrer">
                        {view.url}
                      </a>
                    )}
                    {view.description && <RichText text={view.description} className="jp-item-text" />}
                  </div>
                  <ItemActions
                    name={view.title}
                    deleteLabel={deleteLabel?.(view.title)}
                    busy={busy === item.id}
                    {...moves(ids, index, reorder)}
                    onEdit={ops.update ? () => setEditing(item.id) : undefined}
                    onDelete={() => void act(item.id, () => ops.remove(item.id))}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {editing === "new" && form("new", toValues(fields, addDefaults))}
      </Panel>
    </div>
  );
}

/** The user's own sections: each has a title, its own entries, and can be renamed, moved or removed. */
export function CustomSectionPanels({
  sections,
  onChange,
}: {
  sections: CustomSection[];
  onChange: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [renaming, setRenaming] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ids = sections.map((section) => section.id);
  const titleField: FieldSpec[] = [{ ...SECTION_FIELDS.custom[0], max: 100, wide: true }];

  async function act(key: string, job: () => Promise<unknown>) {
    setBusy(key);
    setError(null);
    try {
      await job();
    } catch (e) {
      setError(apiErrorMessage(e, t("sections.changeFailed")));
    }
    await onChange();
    setBusy(null);
  }

  const reorder = (next: string[]) => void act("order", () => reorderSection("custom-sections", next));

  return (
    <>
      {error && <Alert tone="error">{error}</Alert>}
      {sections.map((section, index) => (
        <div key={section.id} className="jp-custom">
          <div className="jp-custom-bar">
            <span className="jp-muted">{t("sections.customLabel")}</span>
            <ItemActions
              name={section.title}
              busy={busy === section.id}
              {...moves(ids, index, reorder)}
              onEdit={() => setRenaming(section.id)}
              onDelete={() => void act(section.id, () => deleteSectionItem("custom-sections", section.id))}
            />
          </div>
          {renaming === section.id && (
            <Panel title={t("sections.rename")}>
              <SectionForm
                fields={titleField}
                initial={{ title: section.title }}
                submitLabel={t("sections.save")}
                failure={t("sections.saveFailed")}
                onCancel={() => setRenaming(null)}
                onSubmit={async (values) => {
                  await updateSectionItem("custom-sections", section.id, toBody(titleField, values));
                  await onChange();
                  setRenaming(null);
                }}
              />
            </Panel>
          )}
          <ProfileSectionPanel
            section="custom"
            title={section.title}
            items={section.entries}
            ops={restOps(`custom-sections/${section.id}/entries`)}
            onChange={onChange}
          />
        </div>
      ))}
    </>
  );
}

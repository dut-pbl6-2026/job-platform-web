import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { createCvSupplement, deleteCvSupplement, promoteCvSupplement, updateCvSupplement } from "../lib/cvApi";
import { apiErrorMessage, httpStatus } from "../lib/http";
import {
  SECTION_FIELDS,
  dateRange,
  fromSupplement,
  levelLabel,
  sectionName,
  supplementPayload,
  toSupplement,
  toValues,
  type FieldSpec,
  type SectionKey,
  type Values,
} from "../lib/profileSections";
import { safeHttpUrl } from "../lib/safeUrl";
import { showToast } from "../lib/toastBus";
import type { CvData, CvEntry, CvSupplement, CvTemplateCatalog } from "../types/cv";
import { ItemActions } from "./ProfileSections";
import { RichText } from "./RichText";
import { SectionForm } from "./SectionForm";
import { Button, EmptyState, Field, Input, Select, cx } from "./ui";

const isSectionKey = (value: string): value is SectionKey => value in SECTION_FIELDS;

/** A CV-only entry needs just its title; what promotion additionally requires is asked at that point. */
const supplementFields = (section: SectionKey): FieldSpec[] =>
  SECTION_FIELDS[section].map((field) => ({ ...field, required: field.sup === "title" }));

/** What the CV composer shows under an entry's title. */
function entryFacts(section: string, item: CvEntry): string {
  const subtitle = section === "languages" && item.subtitle ? levelLabel(item.subtitle) : item.subtitle;
  return [subtitle, dateRange(item.startDate, item.endDate, item.isCurrent)].filter(Boolean).join(" · ");
}

type Editing = { section: SectionKey; id: string | null; customTitle: string } | null;

export function CvContentTab({
  cv,
  supplements,
  catalog,
  onChange,
}: {
  cv: CvData;
  supplements: CvSupplement[];
  catalog: CvTemplateCatalog;
  onChange: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState<Editing>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const open = supplements.filter((item) => !item.isPromoted);
  const byId = new Map(open.map((item) => [item.id, item]));
  // Entries of a section that is hidden on the CV would otherwise be unreachable.
  const hidden = open.filter((item) => !cv.sectionOrder.includes(item.sectionType));
  const creatable = catalog.sections.filter(isSectionKey);

  async function remove(id: string) {
    setBusy(id);
    try {
      await deleteCvSupplement(id);
      showToast({ kind: "success", title: t("cvBuilder.deleted") });
    } catch (e) {
      showToast({ kind: "error", title: apiErrorMessage(e, t("cvBuilder.deleteFailed")) });
    }
    await onChange();
    setBusy(null);
  }

  async function promote(item: CvSupplement) {
    setBusy(item.id);
    try {
      await promoteCvSupplement(item.id);
      showToast({ kind: "success", title: t("cvBuilder.promoted") });
    } catch (e) {
      const status = httpStatus(e);
      const needs =
        item.sectionType === "experience" ||
        item.sectionType === "education" ||
        item.sectionType === "languages" ||
        item.sectionType === "links"
          ? t(`cvBuilder.promoteNeeds.${item.sectionType}`)
          : t("cvBuilder.promoteFailed");
      showToast({
        kind: "error",
        title:
          status === 409
            ? t("cvBuilder.alreadyPromoted")
            : status === 400
              ? needs
              : apiErrorMessage(e, t("cvBuilder.promoteFailed")),
      });
    }
    await onChange();
    setBusy(null);
  }

  function edit(item: CvSupplement) {
    if (!isSectionKey(item.sectionType)) return;
    setEditing({ section: item.sectionType, id: item.id, customTitle: supplementPayload(item).section ?? "" });
  }

  async function submit(values: Values, state: NonNullable<Editing>) {
    const existing = state.id ? byId.get(state.id) : undefined;
    const payload = existing ? supplementPayload(existing) : {};
    if (state.section === "custom") payload.section = state.customTitle.trim();
    if (state.section === "custom" && !payload.section) delete payload.section;
    const input = toSupplement(state.section, values, payload);
    if (state.id) await updateCvSupplement(state.id, input);
    else await createCvSupplement(input);
    await onChange();
    setEditing(null);
    showToast({ kind: "success", title: state.id ? t("cvBuilder.updated") : t("cvBuilder.added") });
  }

  function form(state: NonNullable<Editing>) {
    const fields = supplementFields(state.section);
    const existing = state.id ? byId.get(state.id) : undefined;
    return (
      <div className="jp-cv-formbox">
        <h3 className="jp-h3">{state.id ? t("cvBuilder.editSupplement") : t("cvBuilder.addSupplement")}</h3>
        <p className="jp-muted">{t("cvBuilder.addSupplementHint")}</p>
        <SectionForm
          fields={fields}
          initial={existing ? fromSupplement(state.section, existing) : toValues(fields)}
          submitLabel={state.id ? t("sections.save") : t("cvBuilder.add")}
          failure={t("cvBuilder.addFailed")}
          onCancel={() => setEditing(null)}
          onSubmit={(values) => submit(values, state)}
        >
          {!state.id && (
            <Field id="cv-sup-section" label={t("cvBuilder.sectionField")} className="jp-field--wide">
              <Select
                value={state.section}
                onChange={(event) => setEditing({ ...state, section: event.target.value as SectionKey })}
              >
                {creatable.map((section) => (
                  <option key={section} value={section}>
                    {sectionName(section)}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {state.section === "custom" && (
            <Field id="cv-sup-custom" label={t("cvBuilder.customTitle")} optional className="jp-field--wide">
              <Input
                value={state.customTitle}
                maxLength={100}
                onChange={(event) => setEditing({ ...state, customTitle: event.target.value })}
              />
            </Field>
          )}
        </SectionForm>
      </div>
    );
  }

  const add = (section: SectionKey) => setEditing({ section, id: null, customTitle: "" });

  function row(section: string, item: CvEntry) {
    const supplement = item.source === "supplement" ? byId.get(item.id) : undefined;
    if (supplement && editing?.id === supplement.id) {
      return (
        <li key={item.id} className="jp-cv-entry">
          {form(editing)}
        </li>
      );
    }
    const facts = entryFacts(section, item);
    const link = safeHttpUrl(item.url);
    const name = item.title || sectionName(section);
    return (
      <li key={`${item.source}-${item.id}`} className={cx("jp-cv-entry", supplement && "is-supplement")}>
        <div className="jp-cv-entry-main">
          {item.title && (
            <div className="jp-cv-entry-head">
              <strong>{item.title}</strong>
              {supplement && <span className="jp-cv-source">{t("cvBuilder.cvOnly")}</span>}
            </div>
          )}
          {facts && <p className="jp-cv-entry-meta">{facts}</p>}
          {link && (
            <a className="jp-item-link" href={link} target="_blank" rel="noopener noreferrer">
              {item.url}
            </a>
          )}
          {item.description && <RichText text={item.description} className="jp-cv-entry-desc" />}
        </div>
        {supplement && (
          <div className="jp-cv-entry-actions">
            {supplement.sectionType !== "summary" && (
              <Button variant="secondary" loading={busy === item.id} onClick={() => void promote(supplement)}>
                {t("cvBuilder.promote")}
              </Button>
            )}
            <ItemActions
              name={name}
              busy={busy === item.id}
              onEdit={() => edit(supplement)}
              onDelete={() => void remove(item.id)}
            />
          </div>
        )}
      </li>
    );
  }

  const empty = cv.sections.length === 0 && open.length === 0;

  return (
    <div className="jp-cv-content">
      <div className="jp-cv-toolbar">
        <p className="jp-muted">{t("cvBuilder.sourceHint")}</p>
        <Button
          variant="secondary"
          icon="plus"
          onClick={() => add(creatable.includes("projects") ? "projects" : creatable[0])}
        >
          {t("cvBuilder.addSupplement")}
        </Button>
      </div>

      {editing && !editing.id && form(editing)}

      {empty && !editing && (
        <EmptyState
          title={t("cvBuilder.emptyTitle")}
          action={
            <Link className="jp-btn jp-btn--primary" to="/profile">
              {t("cvBuilder.editProfile")}
            </Link>
          }
        >
          {t("cvBuilder.emptyText")}
        </EmptyState>
      )}

      {cv.sections.map((section, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: several "custom" sections can share type and title.
        <section key={`${section.type}-${section.title}-${index}`} className="jp-cv-section">
          <header className="jp-cv-section-head">
            <h3>{section.title}</h3>
            <span className="jp-cv-count">{t("cvBuilder.entryCount", { count: section.items.length })}</span>
            {section.items.some((item) => item.source === "profile") && (
              <Link className="jp-link" to="/profile">
                {t("cvBuilder.editInProfile")}
              </Link>
            )}
          </header>
          <ul className="jp-cv-entries">{section.items.map((item) => row(section.type, item))}</ul>
        </section>
      ))}

      {hidden.length > 0 && (
        <section className="jp-cv-section is-hidden">
          <header className="jp-cv-section-head">
            <h3>{t("cvBuilder.hiddenEntries")}</h3>
          </header>
          <ul className="jp-cv-entries">
            {hidden.map((item) =>
              row(item.sectionType, {
                id: item.id,
                source: "supplement",
                title: item.title,
                subtitle: item.subtitle,
                startDate: item.startDate,
                endDate: item.endDate,
                isCurrent: item.isCurrent ?? false,
                description: item.description,
                url: item.url,
                meta: {},
              }),
            )}
          </ul>
        </section>
      )}
    </div>
  );
}

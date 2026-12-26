import { useId, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { levelLabel, type FieldSpec, type Values } from "../lib/profileSections";
import { apiErrorMessage } from "../lib/http";
import { LANGUAGE_LEVELS } from "../types/profile";
import { Alert, Button, Checkbox, Field, Input, Select, Textarea, cx } from "./ui";

/** Field names the server rejected (400 {errors:{field:[msg]}}). Its English text is never shown. */
function rejectedFields(e: unknown): string[] {
  const errors = (e as { response?: { data?: { errors?: unknown } } })?.response?.data?.errors;
  return errors && typeof errors === "object" ? Object.keys(errors).map((key) => key.toLowerCase()) : [];
}

/**
 * Add/edit form for one CV section entry. `onSubmit` throws on failure; the form keeps what was typed,
 * marks the fields the server rejected and shows `failure`.
 */
export function SectionForm({
  fields,
  initial,
  submitLabel,
  failure,
  onSubmit,
  onCancel,
  children,
}: {
  fields: FieldSpec[];
  initial: Values;
  submitLabel: string;
  failure: string;
  onSubmit: (values: Values) => Promise<void>;
  onCancel: () => void;
  /** Extra controls placed before the fields (the CV builder's section picker). */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const formId = useId();
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (key: string, value: string | boolean) => setValues((old) => ({ ...old, [key]: value }));
  const hidden = (field: FieldSpec) => field.sup === "endDate" && values.isCurrent === true;

  function validate(): Record<string, string> {
    const next: Record<string, string> = {};
    for (const field of fields) {
      if (hidden(field) || field.kind === "check") continue;
      const text = String(values[field.key] ?? "").trim();
      if (field.required && !text) next[field.key] = t(field.requiredText ?? "sections.required") as string;
      else if (field.kind === "url" && text && !/^https:\/\/\S+$/i.test(text)) next[field.key] = t("sections.https");
      else if (field.key === "yearsOfExperience" && text && !(Number(text) >= 0 && Number(text) <= 40))
        next[field.key] = t("profile.skills.yearsInvalid");
    }
    const start = fields.find((field) => field.sup === "startDate");
    const end = fields.find((field) => field.sup === "endDate");
    if (start && end && !hidden(end)) {
      const from = String(values[start.key] ?? "");
      const to = String(values[end.key] ?? "");
      if (from && to && to < from) next[end.key] = t("sections.dateOrder");
    }
    return next;
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      await onSubmit(values);
    } catch (e) {
      const rejected = rejectedFields(e);
      setErrors(
        Object.fromEntries(
          fields
            .filter((field) => rejected.includes(field.key.toLowerCase()))
            .map((field) => [field.key, t("sections.invalid")]),
        ),
      );
      setError(apiErrorMessage(e, failure));
      setSaving(false);
      return;
    }
    setSaving(false);
  }

  return (
    <form className="jp-addform jp-form-grid" onSubmit={(event) => void submit(event)} noValidate>
      {error && (
        <Alert tone="error" className="jp-field--wide">
          {error}
        </Alert>
      )}
      {children}
      {fields.map((field) => {
        if (hidden(field)) return null;
        const id = `${formId}-${field.key}`;
        const value = String(values[field.key] ?? "");
        const label = t(field.label) as string;
        if (field.kind === "check") {
          return (
            <div key={field.key} className="jp-field--wide">
              <Checkbox
                label={label}
                checked={values[field.key] === true}
                onChange={(e) => set(field.key, e.target.checked)}
              />
            </div>
          );
        }
        let control: ReactElement;
        if (field.kind === "textarea") {
          control = (
            <Textarea rows={4} maxLength={field.max} value={value} onChange={(e) => set(field.key, e.target.value)} />
          );
        } else if (field.kind === "level") {
          control = (
            <Select value={value} onChange={(e) => set(field.key, e.target.value)}>
              <option value="">{t("sections.chooseLevel")}</option>
              {LANGUAGE_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {levelLabel(level)}
                </option>
              ))}
            </Select>
          );
        } else if (field.kind === "rating") {
          control = (
            <Select value={value} onChange={(e) => set(field.key, e.target.value)}>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}/5
                </option>
              ))}
            </Select>
          );
        } else {
          control = (
            <Input
              type={field.kind === "date" ? "date" : field.kind === "number" ? "number" : "text"}
              inputMode={field.kind === "url" ? "url" : field.kind === "number" ? "numeric" : undefined}
              placeholder={field.kind === "url" ? "https://" : undefined}
              min={field.kind === "number" ? 0 : undefined}
              maxLength={field.max}
              value={value}
              onChange={(e) => set(field.key, e.target.value)}
            />
          );
        }
        return (
          <Field
            key={field.key}
            id={id}
            label={label}
            required={field.required}
            optional={!field.required && field.kind !== "rating"}
            error={errors[field.key]}
            hint={field.kind === "textarea" ? t("sections.richHint") : undefined}
            className={cx(field.wide && "jp-field--wide")}
          >
            {control}
          </Field>
        );
      })}
      <div className="jp-form-actions jp-form-actions--sticky jp-field--wide">
        <Button variant="secondary" onClick={onCancel} disabled={saving}>
          {t("common.cancel")}
        </Button>
        <Button type="submit" loading={saving}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

import { useTranslation } from "react-i18next";
import { normalizeLanguage } from "../i18n";
import { sectionName } from "../lib/profileSections";
import type { CvData, CvStyle, CvTemplateCatalog } from "../types/cv";
import { Button, Field, Input, Select, cx } from "./ui";

export type CvLayout = {
  templateCode: string;
  locale: string;
  style: CvStyle;
  /** Visible sections, in order. A section that is not listed is hidden from the CV. */
  order: string[];
};

export const DEFAULT_STYLE: CvStyle = { accent: "#133a6b", fontSizePt: 9.75, marginCm: 1.5 };

const ACCENTS = ["#133a6b", "#0f6b5c", "#1f6f3f", "#7a1a12", "#4b2e83", "#14202e"];

export function CvLayoutTab({
  layout,
  catalog,
  cv,
  onChange,
}: {
  layout: CvLayout;
  catalog: CvTemplateCatalog;
  cv: CvData;
  onChange: (next: CvLayout) => void;
}) {
  const { t, i18n } = useTranslation();
  const uiLanguage = normalizeLanguage(i18n.resolvedLanguage ?? i18n.language);
  const style = (patch: Partial<CvStyle>) => onChange({ ...layout, style: { ...layout.style, ...patch } });
  const hidden = catalog.sections.filter((key) => !layout.order.includes(key));
  const count = (key: string) =>
    cv.sections.filter((section) => section.type === key).reduce((sum, section) => sum + section.items.length, 0);

  function move(index: number, delta: number) {
    const order = [...layout.order];
    [order[index], order[index + delta]] = [order[index + delta], order[index]];
    onChange({ ...layout, order });
  }

  function templateLabel(code: string, fallback: string) {
    if (code === "ats-single" || code === "modern-two-column" || code === "minimal-academic") {
      return { name: t(`cvBuilder.templates.${code}.name`), text: t(`cvBuilder.templates.${code}.text`) };
    }
    return { name: fallback, text: "" };
  }

  return (
    <div className="jp-cv-settings">
      <fieldset className="jp-cv-templates">
        <legend className="jp-label">{t("cvBuilder.template")}</legend>
        {catalog.templates.map((template) => {
          const label = templateLabel(template.code, template.name);
          return (
            <label
              key={template.code}
              className={cx("jp-cv-template", layout.templateCode === template.code && "is-on")}
            >
              <input
                type="radio"
                name="cv-template"
                checked={layout.templateCode === template.code}
                onChange={() => onChange({ ...layout, templateCode: template.code })}
              />
              <span className={`jp-cv-thumb is-${template.code}`} aria-hidden="true" />
              <strong>{label.name}</strong>
              <span className="jp-muted">{label.text}</span>
            </label>
          );
        })}
      </fieldset>

      <div className="jp-cv-settings-row">
        <Field
          id="cv-locale"
          label={t("cvBuilder.locale")}
          hint={layout.locale !== uiLanguage ? t("cvBuilder.localeHint") : undefined}
        >
          <Select value={layout.locale} onChange={(event) => onChange({ ...layout, locale: event.target.value })}>
            <option value="vi">{t("cvBuilder.localeVi")}</option>
            <option value="en">{t("cvBuilder.localeEn")}</option>
          </Select>
        </Field>

        <fieldset className="jp-cv-accents">
          <legend className="jp-label">{t("cvBuilder.accent")}</legend>
          {ACCENTS.map((accent) => (
            <button
              key={accent}
              type="button"
              className="jp-cv-swatch"
              style={{ background: accent }}
              aria-label={t("cvBuilder.accentOption", { color: accent })}
              aria-pressed={layout.style.accent.toLowerCase() === accent}
              onClick={() => style({ accent })}
            />
          ))}
          <input
            type="color"
            className="jp-cv-color"
            aria-label={t("cvBuilder.accentCustom")}
            title={t("cvBuilder.accentCustom")}
            value={layout.style.accent}
            onChange={(event) => style({ accent: event.target.value })}
          />
        </fieldset>
      </div>

      <div className="jp-cv-settings-row">
        <Field id="cv-font-size" label={`${t("cvBuilder.fontSize")}: ${layout.style.fontSizePt} pt`}>
          <Input
            type="range"
            min={8}
            max={14}
            step={0.25}
            value={layout.style.fontSizePt}
            onChange={(event) => style({ fontSizePt: Number(event.target.value) })}
          />
        </Field>
        <Field id="cv-margin" label={`${t("cvBuilder.margin")}: ${layout.style.marginCm} cm`}>
          <Input
            type="range"
            min={0.5}
            max={3}
            step={0.1}
            value={layout.style.marginCm}
            onChange={(event) => style({ marginCm: Number(event.target.value) })}
          />
        </Field>
      </div>

      <div>
        <h3 className="jp-label">{t("cvBuilder.order")}</h3>
        <ol className="jp-cv-order">
          {layout.order.map((key, index) => (
            <li key={key}>
              <span className="jp-cv-order-num" aria-hidden="true">
                {index + 1}
              </span>
              <span className="jp-cv-order-name">{sectionName(key)}</span>
              <span className="jp-muted">
                {count(key) > 0 ? t("cvBuilder.entryCount", { count: count(key) }) : t("cvBuilder.noEntries")}
              </span>
              <Button
                variant="ghost"
                icon="chevronUp"
                className="jp-iconly"
                aria-label={t("cvBuilder.moveUp", { name: sectionName(key) })}
                disabled={index === 0}
                onClick={() => move(index, -1)}
              />
              <Button
                variant="ghost"
                icon="chevronDown"
                className="jp-iconly"
                aria-label={t("cvBuilder.moveDown", { name: sectionName(key) })}
                disabled={index === layout.order.length - 1}
                onClick={() => move(index, 1)}
              />
              <Button
                variant="ghost"
                icon="eyeOff"
                className="jp-iconly"
                aria-label={t("cvBuilder.hide", { name: sectionName(key) })}
                title={t("cvBuilder.hide", { name: sectionName(key) })}
                onClick={() => onChange({ ...layout, order: layout.order.filter((other) => other !== key) })}
              />
            </li>
          ))}
        </ol>
        {hidden.length > 0 && (
          <>
            <h3 className="jp-label jp-cv-hidden-title">{t("cvBuilder.hiddenSections")}</h3>
            <div className="jp-cv-hidden">
              {hidden.map((key) => (
                <Button
                  key={key}
                  variant="secondary"
                  icon="plus"
                  aria-label={t("cvBuilder.show", { name: sectionName(key) })}
                  onClick={() => onChange({ ...layout, order: [...layout.order, key] })}
                >
                  {sectionName(key)}
                </Button>
              ))}
            </div>
          </>
        )}
      </div>

      <Button variant="ghost" onClick={() => onChange({ ...layout, style: DEFAULT_STYLE })}>
        {t("cvBuilder.resetStyle")}
      </Button>
    </div>
  );
}

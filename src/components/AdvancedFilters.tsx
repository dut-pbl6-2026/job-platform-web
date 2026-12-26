import { useEffect, useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { JobSearchParams, SearchFacets } from "../types/job";
import { EMPLOYMENT_OPTIONS, EXPERIENCE_OPTIONS, SALARY_BANDS_VND, splitCsv, toggleCsv } from "../lib/searchFilters";
import { employmentTypeLabel, experienceLevelLabel } from "../lib/labels";
import { Checkbox, Icon, RemovableChip } from "./ui";

const MILLION = 1_000_000;

type Props = {
  params: JobSearchParams;
  facets?: SearchFacets;
  onChange: (patch: Record<string, string | undefined>) => void;
};

/**
 * Buckets arrive in whatever spelling the source uses ("Mid", "Middle", "Full-time", "FullTime"), so
 * they are matched through the one display label each spelling maps to.
 */
function facetCount(facets: SearchFacets | undefined, key: "experienceLevel" | "employmentType", value: string) {
  const label = key === "experienceLevel" ? experienceLevelLabel : employmentTypeLabel;
  const want = label(value, "");
  if (!want) return undefined;
  const hits = facets?.[key]?.filter((item) => label(item.value, "") === want) ?? [];
  return hits.length ? hits.reduce((sum, item) => sum + item.count, 0) : undefined;
}

/** Amounts are typed in millions of đồng ("15" = 15,000,000 VND). The URL always holds the raw amount. */
function SalaryInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value?: number;
  onCommit: (raw: string | undefined) => void;
}) {
  const id = useId();
  const current = value != null ? String(value / MILLION) : "";
  const [draft, setDraft] = useState(current);
  useEffect(() => setDraft(current), [current]);
  const commit = () => {
    const typed = draft.trim().replace(",", ".");
    if (typed === current) return;
    const n = Number(typed);
    if (!typed) onCommit(undefined);
    else if (Number.isFinite(n) && n >= 0) onCommit(String(Math.round(n * MILLION)));
    else setDraft(current);
  };
  return (
    <div className="jp-filter-salary-input">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        className="jp-input"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          }
        }}
      />
    </div>
  );
}

function Radio({
  name,
  checked,
  label,
  onSelect,
}: {
  name: string;
  checked: boolean;
  label: string;
  onSelect: () => void;
}) {
  return (
    <label className="jp-check jp-radio">
      <input type="radio" name={name} checked={checked} onChange={onSelect} />
      <span className="jp-check-box" aria-hidden="true" />
      <span className="jp-check-label">{label}</span>
    </label>
  );
}

/** A group that starts folded unless one of its filters is on. */
function FilterGroup({ title, active, children }: { title: string; active: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(active);
  return (
    <details className="jp-filter-group" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="jp-filter-title">{title}</summary>
      <fieldset className="jp-filter-group" aria-label={title}>
        {children}
      </fieldset>
    </details>
  );
}

/**
 * Filter groups for the board: salary, level, type, skills. Category and place have their own rows
 * above the board. Every change goes straight to the URL (`onChange`), the single source of truth.
 */
export function AdvancedFilters({ params, facets, onChange }: Props) {
  const { t } = useTranslation();
  const uid = useId();
  const [skillQ, setSkillQ] = useState("");
  const selectedTypes = splitCsv(params.employmentType);
  const selectedLevels = splitCsv(params.experienceLevel);
  const selectedSkills = splitCsv(params.skills);
  const bands = SALARY_BANDS_VND;
  const noSalary = params.minSalary == null && params.maxSalary == null;
  const bandMatch = bands.find((band) => params.minSalary === band.min && params.maxSalary === band.max);

  function addSkill(name: string) {
    const typed = name.trim();
    if (typed && !selectedSkills.some((s) => s.toLowerCase() === typed.toLowerCase())) {
      onChange({ skills: toggleCsv(params.skills, typed) || undefined });
    }
    setSkillQ("");
  }

  return (
    <div className="jp-filters">
      <fieldset className="jp-filter-group">
        <legend className="jp-filter-title">{t("jobs.filters.salaryGroup")}</legend>
        <Radio
          name={`${uid}-salary`}
          checked={noSalary}
          label={t("jobs.filters.allSalaries")}
          onSelect={() => onChange({ minSalary: undefined, maxSalary: undefined, currency: undefined })}
        />
        {bands.map((band) => (
          <Radio
            key={band.labelKey}
            name={`${uid}-salary`}
            checked={bandMatch === band}
            label={t(band.labelKey)}
            onSelect={() =>
              onChange({
                minSalary: String(band.min),
                maxSalary: band.max != null ? String(band.max) : undefined,
                currency: undefined,
              })
            }
          />
        ))}
        <div className="jp-filter-salary">
          <SalaryInput
            label={t("jobs.filters.fromMillion")}
            value={params.minSalary}
            onCommit={(raw) => onChange({ minSalary: raw, currency: undefined })}
          />
          <SalaryInput
            label={t("jobs.filters.toMillion")}
            value={params.maxSalary}
            onCommit={(raw) => onChange({ maxSalary: raw, currency: undefined })}
          />
        </div>
      </fieldset>

      <fieldset className="jp-filter-group">
        <legend className="jp-filter-title">{t("jobs.filters.levelGroup")}</legend>
        {EXPERIENCE_OPTIONS.map((value) => (
          <Checkbox
            key={value}
            label={experienceLevelLabel(value)}
            count={facetCount(facets, "experienceLevel", value)}
            checked={selectedLevels.includes(value)}
            onChange={() => onChange({ experienceLevel: toggleCsv(params.experienceLevel, value) || undefined })}
          />
        ))}
      </fieldset>

      <FilterGroup title={t("jobs.filters.typeGroup")} active={selectedTypes.length > 0}>
        {EMPLOYMENT_OPTIONS.map((value) => (
          <Checkbox
            key={value}
            label={employmentTypeLabel(value)}
            count={facetCount(facets, "employmentType", value)}
            checked={selectedTypes.includes(value)}
            onChange={() => onChange({ employmentType: toggleCsv(params.employmentType, value) || undefined })}
          />
        ))}
      </FilterGroup>

      <FilterGroup title={t("jobs.filters.skillsGroup")} active={selectedSkills.length > 0}>
        <label className="jp-sr" htmlFor={`${uid}-skill`}>
          {t("jobs.filters.addSkill")}
        </label>
        <div className="jp-filter-skill">
          <input
            id={`${uid}-skill`}
            className="jp-input"
            placeholder={t("jobs.filters.skillPlaceholder")}
            value={skillQ}
            onChange={(e) => setSkillQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              addSkill(skillQ);
            }}
          />
          <button
            type="button"
            className="jp-filter-skill-add"
            aria-label={t("jobs.filters.addSkill")}
            disabled={!skillQ.trim()}
            onClick={() => addSkill(skillQ)}
          >
            <Icon name="plus" />
          </button>
        </div>
        {selectedSkills.length > 0 && (
          <div className="jp-filter-chips">
            {selectedSkills.map((skill) => (
              <RemovableChip
                key={skill}
                label={skill}
                onRemove={() => onChange({ skills: toggleCsv(params.skills, skill) || undefined })}
              />
            ))}
          </div>
        )}
        {selectedSkills.length > 1 && (
          <Checkbox
            label={t("jobs.filters.matchAllSkills")}
            checked={params.skillOp === "and"}
            onChange={(e) => onChange({ skillOp: e.target.checked ? "and" : undefined })}
          />
        )}
      </FilterGroup>
    </div>
  );
}

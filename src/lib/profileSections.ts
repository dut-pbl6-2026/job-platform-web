/*
 * One description of every CV section's fields, shared by the profile page, the CV builder's CV-only
 * entries and the public candidate profile, so the three never disagree on labels, limits or order.
 */
import type { ParseKeys } from "i18next";
import i18n from "../i18n";
import { LANGUAGE_LEVELS } from "../types/profile";
import type { CvSupplement, CvSupplementInput } from "../types/cv";
import { formatMonth } from "./dates";

export type SectionKey =
  | "summary"
  | "experience"
  | "education"
  | "skills"
  | "projects"
  | "certifications"
  | "languages"
  | "awards"
  | "volunteer"
  | "publications"
  | "links"
  | "custom";

/** Where a field lands in a CV-only entry (POST /api/cv/supplements). */
type SupplementTarget =
  | "title"
  | "subtitle"
  | "startDate"
  | "endDate"
  | "isCurrent"
  | "url"
  | "description"
  | `payload:${string}`;

export type FieldSpec = {
  key: string;
  kind: "text" | "textarea" | "url" | "date" | "check" | "number" | "level" | "rating";
  label: ParseKeys;
  required?: boolean;
  requiredText?: ParseKeys;
  max?: number;
  wide?: boolean;
  sup: SupplementTarget;
};

export type Values = Record<string, string | boolean>;

const description = (max?: number): FieldSpec => ({
  key: "description",
  kind: "textarea",
  label: "sections.field.description",
  max,
  wide: true,
  sup: "description",
});

const period = (startRequired = false): FieldSpec[] => [
  { key: "startDate", kind: "date", label: "sections.field.startDate", required: startRequired, sup: "startDate" },
  { key: "endDate", kind: "date", label: "sections.field.endDate", sup: "endDate" },
];

const current: FieldSpec = {
  key: "isCurrent",
  kind: "check",
  label: "sections.field.isCurrent",
  wide: true,
  sup: "isCurrent",
};

export const SECTION_FIELDS: Record<SectionKey, FieldSpec[]> = {
  summary: [
    { key: "title", kind: "text", label: "sections.field.heading", required: true, max: 200, wide: true, sup: "title" },
    description(2000),
  ],
  experience: [
    {
      key: "title",
      kind: "text",
      label: "sections.field.jobTitle",
      required: true,
      requiredText: "profile.experience.titleRequired",
      max: 200,
      sup: "title",
    },
    {
      key: "company",
      kind: "text",
      label: "sections.field.company",
      required: true,
      requiredText: "profile.experience.companyRequired",
      max: 200,
      sup: "subtitle",
    },
    ...period(true),
    { ...current, label: "profile.experience.current" },
    description(2000),
  ],
  education: [
    {
      key: "institution",
      kind: "text",
      label: "sections.field.school",
      required: true,
      requiredText: "profile.education.schoolRequired",
      max: 200,
      wide: true,
      sup: "title",
    },
    {
      key: "degree",
      kind: "text",
      label: "sections.field.degree",
      required: true,
      requiredText: "profile.education.degreeRequired",
      max: 128,
      sup: "payload:degree",
    },
    {
      key: "field",
      kind: "text",
      label: "sections.field.major",
      required: true,
      requiredText: "profile.education.fieldRequired",
      max: 128,
      sup: "payload:field",
    },
    ...period(true),
    { key: "grade", kind: "text", label: "sections.field.grade", max: 32, wide: true, sup: "payload:grade" },
    description(2000),
  ],
  skills: [
    {
      key: "name",
      kind: "text",
      label: "sections.field.skillName",
      required: true,
      requiredText: "profile.skills.nameRequired",
      max: 100,
      wide: true,
      sup: "title",
    },
    { key: "proficiency", kind: "rating", label: "sections.field.proficiency", sup: "payload:proficiency" },
    { key: "yearsOfExperience", kind: "number", label: "sections.field.years", sup: "payload:yearsOfExperience" },
  ],
  projects: [
    { key: "name", kind: "text", label: "sections.field.projectName", required: true, max: 200, sup: "title" },
    { key: "role", kind: "text", label: "sections.field.role", max: 128, sup: "subtitle" },
    ...period(),
    current,
    { key: "url", kind: "url", label: "sections.field.url", max: 512, wide: true, sup: "url" },
    description(2000),
  ],
  certifications: [
    { key: "name", kind: "text", label: "sections.field.certName", required: true, max: 200, sup: "title" },
    { key: "issuer", kind: "text", label: "sections.field.issuer", max: 200, sup: "subtitle" },
    { key: "issuedOn", kind: "date", label: "sections.field.issuedOn", sup: "startDate" },
    { key: "expiresOn", kind: "date", label: "sections.field.expiresOn", sup: "endDate" },
    { key: "credentialId", kind: "text", label: "sections.field.credentialId", max: 128, sup: "payload:credentialId" },
    { key: "credentialUrl", kind: "url", label: "sections.field.credentialUrl", max: 512, sup: "url" },
  ],
  languages: [
    { key: "name", kind: "text", label: "sections.field.language", required: true, max: 100, sup: "title" },
    { key: "level", kind: "level", label: "sections.field.level", required: true, sup: "subtitle" },
  ],
  awards: [
    {
      key: "title",
      kind: "text",
      label: "sections.field.awardName",
      required: true,
      max: 200,
      wide: true,
      sup: "title",
    },
    { key: "issuer", kind: "text", label: "sections.field.issuer", max: 200, sup: "subtitle" },
    { key: "awardedOn", kind: "date", label: "sections.field.awardedOn", sup: "startDate" },
    description(1000),
  ],
  volunteer: [
    { key: "organization", kind: "text", label: "sections.field.organization", required: true, max: 200, sup: "title" },
    { key: "role", kind: "text", label: "sections.field.role", max: 128, sup: "subtitle" },
    ...period(),
    current,
    description(2000),
  ],
  publications: [
    {
      key: "title",
      kind: "text",
      label: "sections.field.publication",
      required: true,
      max: 200,
      wide: true,
      sup: "title",
    },
    { key: "venue", kind: "text", label: "sections.field.venue", max: 200, sup: "subtitle" },
    { key: "publishedOn", kind: "date", label: "sections.field.publishedOn", sup: "startDate" },
    { key: "url", kind: "url", label: "sections.field.url", max: 512, sup: "url" },
    { key: "doi", kind: "text", label: "sections.field.doi", max: 128, sup: "payload:doi" },
    description(1000),
  ],
  links: [
    { key: "label", kind: "text", label: "sections.field.linkLabel", required: true, max: 50, sup: "title" },
    { key: "url", kind: "url", label: "sections.field.url", required: true, max: 512, sup: "url" },
  ],
  custom: [
    { key: "title", kind: "text", label: "sections.field.heading", required: true, max: 200, sup: "title" },
    { key: "subtitle", kind: "text", label: "sections.field.subtitle", max: 200, sup: "subtitle" },
    ...period(),
    description(2000),
  ],
};

export function sectionName(key: string): string {
  switch (key) {
    case "summary":
    case "experience":
    case "education":
    case "skills":
    case "projects":
    case "certifications":
    case "languages":
    case "awards":
    case "volunteer":
    case "publications":
    case "links":
    case "custom":
      return i18n.t(`sections.name.${key}`);
    default:
      return i18n.t("sections.name.custom");
  }
}

export function levelLabel(level: string): string {
  const known = LANGUAGE_LEVELS.find((candidate) => candidate === level);
  return known ? i18n.t(`sections.level.${known}`) : level;
}

export function toValues(fields: FieldSpec[], source: Record<string, unknown> = {}): Values {
  return Object.fromEntries(
    fields.map((field) => {
      const value = source[field.key];
      if (field.kind === "check") return [field.key, Boolean(value)];
      if (value == null) return [field.key, field.kind === "rating" ? "3" : ""];
      return [field.key, field.kind === "date" ? String(value).slice(0, 10) : String(value)];
    }),
  );
}

/** A full-replace body for the profile section endpoints: empty values become null. */
export function toBody(fields: FieldSpec[], values: Values): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => {
      if (field.kind === "check") return [field.key, values[field.key] === true];
      if (field.key === "endDate" && values.isCurrent === true) return [field.key, null];
      const text = String(values[field.key] ?? "").trim();
      if (field.kind === "number" || field.kind === "rating") return [field.key, text ? Number(text) : 0];
      return [field.key, text || null];
    }),
  );
}

export function toSupplement(
  section: SectionKey,
  values: Values,
  payload: Record<string, string> = {},
): CvSupplementInput {
  const input: CvSupplementInput = { sectionType: section, title: "" };
  const extra: Record<string, string> = { ...payload };
  const isCurrent = values.isCurrent === true;
  for (const field of SECTION_FIELDS[section]) {
    const text = String(values[field.key] ?? "").trim();
    const target = field.sup;
    if (target === "isCurrent") input.isCurrent = isCurrent;
    else if (target === "title") input.title = text;
    else if (target === "endDate") input.endDate = isCurrent ? null : text || null;
    else if (target === "startDate") input.startDate = text || null;
    else if (target === "subtitle") input.subtitle = text || null;
    else if (target === "url") input.url = text || null;
    else if (target === "description") input.description = text || null;
    else {
      const key = target.slice("payload:".length);
      if (text) extra[key] = text;
      else delete extra[key];
    }
  }
  // Education keeps degree and major apart for promotion, and shows them together on the CV.
  if (section === "education") input.subtitle = [extra.degree, extra.field].filter(Boolean).join(" · ") || null;
  input.payloadJson = Object.keys(extra).length > 0 ? JSON.stringify(extra) : null;
  return input;
}

export function supplementPayload(item: CvSupplement): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(item.payloadJson || "{}");
    return parsed && typeof parsed === "object" ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function fromSupplement(section: SectionKey, item: CvSupplement): Values {
  const payload = supplementPayload(item);
  const source = Object.fromEntries(
    SECTION_FIELDS[section].map((field) => {
      const target = field.sup;
      const value = target.startsWith("payload:")
        ? payload[target.slice("payload:".length)]
        : item[target as Exclude<SupplementTarget, `payload:${string}`>];
      return [field.key, value];
    }),
  );
  return toValues(SECTION_FIELDS[section], source);
}

/** "03/2022 – Hiện tại", "Từ 09/2018", or a single month. */
export function dateRange(start?: string | null, end?: string | null, isCurrent = false): string {
  const from = formatMonth(start);
  const to = isCurrent ? i18n.t("profile.present") : formatMonth(end);
  if (from && to) return i18n.t("profile.range", { from, to });
  if (from) return i18n.t("profile.from", { date: from });
  return to;
}

export type ItemView = {
  title: string;
  sub?: string | null;
  meta?: string | null;
  description?: string | null;
  url?: string | null;
};

const joined = (...parts: (string | null | undefined | false)[]) => parts.filter(Boolean).join(" · ") || null;

/** How one stored item reads, in the profile and on a candidate's public page. */
export function itemView(section: SectionKey, raw: object): ItemView {
  const item = raw as Record<string, string | null | undefined>;
  const range = () => dateRange(item.startDate, item.endDate, Boolean((raw as { isCurrent?: boolean }).isCurrent));
  switch (section) {
    case "experience":
      return { title: item.title ?? "", sub: item.company, meta: range(), description: item.description };
    case "education":
      return {
        title: joined(item.degree, item.field) ?? item.institution ?? "",
        sub: item.institution,
        meta: joined(range(), item.grade && i18n.t("profile.education.gradeNote", { grade: item.grade })),
        description: item.description,
      };
    case "projects":
      return { title: item.name ?? "", sub: item.role, meta: range(), description: item.description, url: item.url };
    case "certifications":
      return {
        title: item.name ?? "",
        sub: item.issuer,
        meta: joined(
          item.issuedOn && i18n.t("sections.issued", { date: formatMonth(item.issuedOn) }),
          item.expiresOn && i18n.t("sections.expires", { date: formatMonth(item.expiresOn) }),
          item.credentialId && i18n.t("sections.credential", { id: item.credentialId }),
        ),
        url: item.credentialUrl,
      };
    case "languages":
      return { title: item.name ?? "", meta: levelLabel(item.level ?? "") };
    case "awards":
      return {
        title: item.title ?? "",
        sub: item.issuer,
        meta: formatMonth(item.awardedOn),
        description: item.description,
      };
    case "volunteer":
      return { title: item.organization ?? "", sub: item.role, meta: range(), description: item.description };
    case "publications":
      return {
        title: item.title ?? "",
        sub: item.venue,
        meta: joined(formatMonth(item.publishedOn), item.doi && `DOI ${item.doi}`),
        description: item.description,
        url: item.url,
      };
    case "links":
      return { title: item.label ?? "", url: item.url };
    case "skills":
      return {
        title: item.name ?? "",
        meta: i18n.t("profile.skills.meta", {
          level: (raw as { proficiency?: number }).proficiency,
          years: (raw as { yearsOfExperience?: number }).yearsOfExperience,
        }),
      };
    default:
      return { title: item.title ?? "", sub: item.subtitle, meta: range(), description: item.description };
  }
}

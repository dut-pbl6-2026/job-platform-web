import i18n from "../i18n";

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})/;

/** Numeric dates stay dd/mm/yyyy in both languages; only the locale of the formatter changes. */
function dateLocale(): string {
  return (i18n.resolvedLanguage ?? i18n.language) === "en" ? "en-GB" : "vi-VN";
}

function toDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  // "2020-01-31" is a calendar date, not an instant: read it as local so it never slips a day.
  const m = DATE_ONLY.exec(iso);
  const d = m && iso.length <= 10 ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "31/1/2020", or "" when the value is missing or not a date. */
export function formatDate(iso: string | null | undefined): string {
  return toDate(iso)?.toLocaleDateString(dateLocale()) ?? "";
}

/** "14:05 31/1/2020", or "" when the value is missing or not a date. */
export function formatDateTime(iso: string | null | undefined): string {
  const d = toDate(iso);
  if (!d) return "";
  const locale = dateLocale();
  const time = d.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${time} ${d.toLocaleDateString(locale)}`;
}

/** Local date + time from a form → the UTC ISO instant the API stores. "" when unparseable. */
export function localDateTimeToUtcIso(date: string, time: string): string {
  const local = new Date(`${date}T${time}:00`);
  return Number.isNaN(local.getTime()) ? "" : local.toISOString();
}

/** "03/2022", or "" when the value is missing or not a date. */
export function formatMonth(iso: string | null | undefined): string {
  const d = toDate(iso);
  return d ? `${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}` : "";
}

/** "14:05 31/1", for feeds where the year would be noise. "" when the value is missing or not a date. */
export function formatDayTime(iso: string | null | undefined): string {
  return formatDateTime(iso).replace(/\/\d{4}$/, "");
}

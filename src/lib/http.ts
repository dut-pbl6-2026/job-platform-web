import { isAxiosError } from "axios";
import i18n from "../i18n";
import { MOCKS_ENABLED } from "./config";

export function httpStatus(e: unknown): number | undefined {
  return (
    (e as { status?: number; response?: { status?: number } })?.response?.status ?? (e as { status?: number })?.status
  );
}

/**
 * Whether a failed call may fall back to mock data: only with VITE_ENABLE_MOCKS=true, and only
 * when the backend is unreachable (no response) or failing (5xx). Never on 4xx: a 404 means the
 * URL or contract is wrong and must surface, not be hidden behind fake data.
 */
export function shouldUseMock(e: unknown, what: string): boolean {
  if (!MOCKS_ENABLED) return false;
  const status = httpStatus(e);
  const use = !status || status >= 500;
  if (use) console.warn(`[mock] ${what}: backend unavailable (${status ?? "no response"}), using mock data`);
  return use;
}

/**
 * User-facing message for a failed GET, naming what could not be loaded (the `what` phrase, e.g. the job list) and what the
 * failure was. The real cause stays visible (no mock, no silent fallback), just in the user's language.
 */
/** The request was sent but no answer came back within the client timeout. */
export function timedOut(e: unknown): boolean {
  return isAxiosError(e) && !e.response && (e.code === "ECONNABORTED" || e.code === "ETIMEDOUT");
}

export function loadErrorMessage(e: unknown, what: string): string {
  const status = httpStatus(e);
  if (timedOut(e)) return i18n.t("httpError.loadTimeout", { what });
  if (isAxiosError(e) && !e.response) return i18n.t("httpError.loadNoConnection", { what });
  if (status && status >= 500) return i18n.t("httpError.loadServerError", { what, status });
  if (status === 401 || status === 403) return i18n.t("httpError.loadForbidden", { what });
  if (status === 404) return i18n.t("httpError.loadNotFound", { what });
  if (status) return i18n.t("httpError.loadStatus", { what, status });
  // Not an HTTP failure: most likely a bug or a contract change (e.g. normalizeJob throwing on a new
  // shape). React Query does not log query errors, so log it for whoever opens the console.
  console.error("[load]", what, e);
  return i18n.t("httpError.loadUnknown", { what });
}

/**
 * Stable machine-readable `errorCode` from a problem body (job-svc and auth-svc company sign-up
 * endpoints use one). Never shown to users: the page maps it to its own copy.
 */
export function apiErrorCode(e: unknown): string | undefined {
  const code = (e as { response?: { data?: { errorCode?: unknown } } })?.response?.data?.errorCode;
  return typeof code === "string" ? code : undefined;
}

/** True when a validation problem body (`errors: { field: [...] }`) names this field. The texts are English: never shown. */
export function hasFieldError(e: unknown, field: string): boolean {
  const errors = (e as { response?: { data?: { errors?: unknown } } })?.response?.data?.errors;
  return typeof errors === "object" && errors !== null && field in errors;
}

/** Unwrap common API envelopes used across services. */
export function unwrap<T>(raw: unknown): T {
  if (raw && typeof raw === "object" && "data" in (raw as object) && (raw as { data: unknown }).data != null) {
    const inner = (raw as { data: unknown }).data;
    if (typeof inner === "object") return inner as T;
  }
  return raw as T;
}

/**
 * The UI pages from 0 (like search-svc). app-svc and the auth/job admin APIs page from 1:
 * convert at the boundary until Phase 2 unifies on 0-based (api-conventions §5).
 */
export const toOneBased = (page0: number) => Math.max(0, page0) + 1;
export const fromOneBased = (page1: unknown, fallback0: number) =>
  typeof page1 === "number" && Number.isFinite(page1) ? Math.max(0, page1 - 1) : fallback0;

export function pickStr(obj: Record<string, unknown>, ...keys: string[]): string | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "string" && v) return v;
  }
  return undefined;
}

export function pickNum(obj: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v && !Number.isNaN(Number(v))) return Number(v);
  }
  return undefined;
}

/**
 * User-facing text for a failed action (`fallback` names the action, e.g. "could not update the job").
 * - No response or 5xx: a generic message; a 5xx body may carry internals.
 * - 401, 403, 429: the shared texts in `httpError`.
 * - Other 4xx: `fallback`. Backend bodies (`message`, ProblemDetails `title`/`detail`) are English and
 *   are never shown: the status says what happened, the caller's fallback says what failed.
 * - Never axios's own English text ("Network Error", "Request failed with status code 403").
 * - Errors this client throws on purpose keep their (translated) message; JS runtime errors are bugs,
 *   so they are logged and replaced by `fallback`.
 */
export function apiErrorMessage(e: unknown, fallback: string): string {
  if (isAxiosError(e)) {
    if (timedOut(e)) return i18n.t("httpError.timeout");
    if (!e.response) return i18n.t("httpError.noConnection");
    const status = e.response.status;
    if (status >= 500) return i18n.t("httpError.serverError", { status });
    if (status === 401) return i18n.t("httpError.unauthorized");
    if (status === 403) return i18n.t("httpError.forbidden");
    if (status === 429) return i18n.t("httpError.tooManyRequests");
    return fallback;
  }
  if (e instanceof TypeError || e instanceof SyntaxError || e instanceof RangeError || e instanceof ReferenceError) {
    console.error("[api]", fallback, e);
    return fallback;
  }
  return (e instanceof Error && e.message) || fallback;
}

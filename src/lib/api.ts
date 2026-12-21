import axios, { type AxiosResponse, type InternalAxiosRequestConfig } from "axios";
import { API_BASE_URL } from "./config";

const API_BASE = API_BASE_URL;
const ACCESS_KEY = "accessToken";
/** In localStorage: "this browser has a session", shared by the tabs. Holds no secret. */
const SESSION_FLAG_KEY = "jp.session";
/** Where older builds kept both tokens, readable by any script on the page. */
const LEGACY_ACCESS_KEY = "accessToken";
const LEGACY_REFRESH_KEY = "refreshToken";

/** Asks auth-svc to put the refresh token in an HttpOnly cookie instead of the JSON body. */
const COOKIE_TRANSPORT = { "X-Auth-Transport": "cookie" } as const;

/*
 * The refresh token lives in an HttpOnly cookie (`__Secure-jp_rt`, path /api/auth) that no script can
 * read; the browser sends it to /auth/* only. The short-lived access token is kept per tab in
 * sessionStorage, so a reload does not spend a refresh. A new tab starts without one and refreshes
 * once, which the session flag allows.
 *
 * auth-svc rotates the refresh token on each /auth/refresh and treats a second use of a rotated token
 * as theft (it revokes the whole family). The cookie jar is shared by every tab, and refreshes are
 * serialised by a Web Lock, so each refresh sends the cookie the previous one set.
 */
export function setAccessToken(access: string | null) {
  try {
    if (access) {
      sessionStorage.setItem(ACCESS_KEY, access);
      localStorage.setItem(SESSION_FLAG_KEY, "1");
    } else {
      sessionStorage.removeItem(ACCESS_KEY);
      localStorage.removeItem(SESSION_FLAG_KEY);
    }
  } catch {
    /* storage blocked: the session lasts as long as the page */
  }
}

export function getAccessToken() {
  try {
    return sessionStorage.getItem(ACCESS_KEY);
  } catch {
    return null;
  }
}

/** Whether this browser holds a session (a refresh cookie we cannot read ourselves). */
export function hasSession() {
  try {
    return localStorage.getItem(SESSION_FLAG_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Older builds stored both tokens in localStorage. The next refresh sends that refresh token once in
 * the body, auth-svc answers with the cookie, and the copy is deleted. Remove after 2027-01-31 (the
 * longest refresh token lives 30 days).
 */
export function migrateLegacyTokens() {
  try {
    localStorage.removeItem(LEGACY_ACCESS_KEY);
    if (localStorage.getItem(LEGACY_REFRESH_KEY)) localStorage.setItem(SESSION_FLAG_KEY, "1");
  } catch {
    /* storage unavailable: nothing to move */
  }
}

function takeLegacyRefreshToken(): string | null {
  try {
    return localStorage.getItem(LEGACY_REFRESH_KEY);
  } catch {
    return null;
  }
}

function dropLegacyRefreshToken() {
  try {
    localStorage.removeItem(LEGACY_REFRESH_KEY);
  } catch {
    /* nothing stored */
  }
}

/**
 * Another tab logged in or out (`storage` only fires in the other tabs). `loggedIn` is whether the
 * browser still holds a session.
 */
export function subscribeTokenChanges(onChange: (loggedIn: boolean) => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key === SESSION_FLAG_KEY || e.key === null) onChange(hasSession());
  };
  window.addEventListener("storage", handler);
  return () => window.removeEventListener("storage", handler);
}

const sessionEndedHandlers = new Set<() => void>();

/**
 * The server rejected the refresh token, so this tab's session is over. The `storage` event of
 * `subscribeTokenChanges` does not fire in the tab that cleared the tokens, hence this signal.
 */
export function subscribeSessionEnded(onEnded: () => void): () => void {
  sessionEndedHandlers.add(onEnded);
  return () => {
    sessionEndedHandlers.delete(onEnded);
  };
}

export const api = axios.create({
  baseURL: API_BASE,
  headers: { "Content-Type": "application/json" },
});

api.interceptors.request.use((config) => {
  const accessToken = getAccessToken();
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  // /auth/* is where the refresh cookie lives: ask for cookie mode and let the browser send it
  // (the dev compose web runs on another port than the gateway, so credentials must be allowed).
  if (/^\/?auth\//.test(config.url ?? "")) {
    config.headers.set(COOKIE_TRANSPORT);
    config.withCredentials = true;
  }
  // Let the browser set multipart boundary (APP-01-01 FormData cv_file)
  if (typeof FormData !== "undefined" && config.data instanceof FormData) {
    delete config.headers["Content-Type"];
  }
  return config;
});

type RetryConfig = InternalAxiosRequestConfig & { _retry?: boolean };

/** A 401 from these means bad credentials or token, not an expired access token: never refresh. */
const NO_REFRESH = /\/auth\/(login|register|refresh|forgot-password|reset-password)$/;

let inflight: Promise<string> | null = null;

/** Web Lock shared by every tab of this origin; falls back to no lock where unsupported. */
function withRefreshLock(fn: () => Promise<string>): Promise<string> {
  const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
  // lib.dom types the result as Promise<Promise<string>>; the browser flattens it to Promise<string>.
  return locks ? (locks.request("jp-auth-refresh", fn) as unknown as Promise<string>) : fn();
}

/** Refresh retries on 429 (per-IP rate limit): at most this many calls in total, each waiting at most the cap. */
const REFRESH_MAX_ATTEMPTS = 3;
const REFRESH_MAX_BACKOFF_MS = 5_000;

/** Retry-After (seconds) when the server sends one, otherwise 1s, 2s, ... always capped. */
function refreshBackoffMs(res: AxiosResponse | undefined, attempt: number): number {
  const header = res?.headers?.["retry-after"];
  const seconds = typeof header === "string" ? Number(header) : Number.NaN;
  const delay = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000 * 2 ** (attempt - 1);
  return Math.min(delay, REFRESH_MAX_BACKOFF_MS);
}

/**
 * POST /auth/refresh with the cookie (and, once, the legacy token in the body). A 429 is retried after
 * a bounded backoff: the rate limiter rejects the call before the token family is touched, so the
 * refresh token is still valid for the next attempt.
 */
async function postRefresh(legacyRefreshToken: string | null) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await axios.post<{ accessToken: string }>(
        `${API_BASE}/auth/refresh`,
        legacyRefreshToken ? { refreshToken: legacyRefreshToken } : undefined,
        { headers: COOKIE_TRANSPORT, withCredentials: true },
      );
    } catch (e) {
      if (!axios.isAxiosError(e) || e.response?.status !== 429 || attempt >= REFRESH_MAX_ATTEMPTS) throw e;
      await new Promise((resolve) => setTimeout(resolve, refreshBackoffMs(e.response, attempt)));
    }
  }
}

/**
 * One refresh at a time: single-flight inside the tab, Web Lock across tabs. Once the lock is held,
 * if this tab's access token is no longer the one the failed request carried, an earlier call already
 * refreshed: use that token instead of refreshing again.
 */
function refreshAccessToken(sentAccess: string): Promise<string> {
  inflight ??= withRefreshLock(async () => {
    const access = getAccessToken();
    if (access && access !== sentAccess) return access;
    if (!hasSession()) throw new Error("No session");
    const legacy = takeLegacyRefreshToken();
    try {
      const res = await postRefresh(legacy);
      if (legacy) dropLegacyRefreshToken();
      setAccessToken(res.data.accessToken);
      return res.data.accessToken;
    } catch (e) {
      // A rejected legacy token is spent; a network error or a 5xx keeps it for the next attempt.
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      if (legacy && (status === 401 || status === 403)) dropLegacyRefreshToken();
      throw e;
    }
  }).finally(() => {
    inflight = null;
  });
  return inflight;
}

api.interceptors.response.use(
  (r) => r,
  async (error) => {
    const original = error.config as RetryConfig | undefined;
    if (
      !original ||
      error.response?.status !== 401 ||
      original._retry ||
      NO_REFRESH.test(original.url ?? "") ||
      !hasSession()
    ) {
      throw error;
    }
    original._retry = true;
    const sentAccess = String(original.headers?.Authorization ?? "").replace(/^Bearer /, "");
    let access: string;
    try {
      access = await refreshAccessToken(sentAccess);
    } catch (e) {
      // Only a rejected refresh (401/403) ends the session. A 429, a 5xx or a network error keeps
      // the tokens for a later attempt. The refresh error is thrown in that case, not the original
      // 401, so callers such as AuthContext do not read it as a logout.
      const status = axios.isAxiosError(e) ? e.response?.status : undefined;
      if (!axios.isAxiosError(e) || status === 401 || status === 403) {
        // Requests that failed together all land here: only the first one still finds the session,
        // so the session-ended handlers run once.
        if (hasSession()) {
          setAccessToken(null);
          for (const handler of sessionEndedHandlers) handler();
        }
        throw error;
      }
      throw e;
    }
    original.headers.Authorization = `Bearer ${access}`;
    return api(original);
  },
);

// Typed helpers. Registration answers 202 with { message } only: no tokens and no user id, because the
// account must be verified by email before it can log in.
export async function register(payload: {
  email: string;
  password: string;
  fullName: string;
  role?: string;
  inviteCode?: string;
}) {
  const { data } = await api.post("/auth/register", payload);
  return data as { message: string };
}
/**
 * Company self-serve sign-up (SRS AUTH-01-10). Anonymous, and the server answers 202 with one fixed
 * message for every business outcome (new sign-up, existing email, taken name or tax code, or a
 * domain that routes to a join request), so the client never learns which case applied. 422 is a
 * free public email domain; 503 means a job-svc lookup failed and nothing was stored.
 */
export async function registerCompany(payload: {
  companyName: string;
  taxCode?: string;
  email: string;
  password: string;
  fullName: string;
}) {
  const { data } = await api.post("/auth/register-company", payload);
  return data as { message: string };
}
export async function verifyEmail(token: string) {
  const { data } = await api.post("/auth/verify-email", { token });
  return data as { message: string };
}
/** Always 202 for any address, so the body is not read. 429 when the IP is rate limited. */
export async function resendVerification(email: string) {
  await api.post("/auth/resend-verification", { email });
}
export async function login(payload: { email: string; password: string; rememberMe?: boolean }) {
  // The refresh token comes back as an HttpOnly cookie; the body's `refreshToken` is null.
  const { data } = await api.post("/auth/login", payload);
  return data as {
    accessToken: string;
    user: { id: string; email: string; fullName: string; role: string };
  };
}
export async function fetchMe() {
  const { data } = await api.get("/auth/me");
  return data as {
    id: string;
    email: string;
    fullName: string;
    role: string;
    isActive: boolean;
    companyId?: string | null;
  };
}
/** auth-svc revokes the refresh token from the cookie and clears the cookie. */
export async function logoutApi() {
  if (!hasSession()) return;
  await api.post("/auth/logout");
}
export async function forgotPassword(email: string) {
  const { data } = await api.post("/auth/forgot-password", { email });
  return data as { message: string };
}
export async function resetPassword(payload: { token: string; newPassword: string }) {
  const { data } = await api.post("/auth/reset-password", payload);
  return data as { message: string };
}

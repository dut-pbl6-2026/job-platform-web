import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import i18n from "../i18n";
import {
  fetchMe,
  forgotPassword as apiForgot,
  getAccessToken,
  hasSession,
  login as apiLogin,
  logoutApi,
  register as apiRegister,
  resetPassword as apiReset,
  setAccessToken,
  subscribeSessionEnded,
  subscribeTokenChanges,
} from "../lib/api";
import { showToast } from "../lib/toastBus";

type User = { id: string; email: string; fullName: string; role: string; isActive: boolean; companyId?: string | null };

type AuthState = {
  user: User | null;
  loading: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string, rememberMe?: boolean) => Promise<User>;
  register: (p: {
    email: string;
    password: string;
    fullName: string;
    role?: string;
    inviteCode?: string;
  }) => Promise<string>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  forgotPassword: (email: string) => Promise<void>;
  resetPassword: (token: string, newPassword: string) => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const queryClient = useQueryClient();

  // Many query keys carry no user id (["candidate", "interviews"], ["recruiter", "jobs", ...]), so the
  // cache is dropped whenever the account changes: nothing one account loaded may show for the next.
  const dropCachedData = useCallback(() => {
    void queryClient.cancelQueries();
    queryClient.clear();
  }, [queryClient]);

  const endSession = useCallback(() => {
    dropCachedData();
    setUser(null);
  }, [dropCachedData]);

  const refreshUser = useCallback(async () => {
    // A new tab has no access token yet but may share the browser's session: /auth/me then gets a
    // 401 and the interceptor refreshes through the cookie.
    if (!getAccessToken() && !hasSession()) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await fetchMe();
      setUser(me);
    } catch (e) {
      setUser(null);
      // The interceptor already ends the session when the refresh token is rejected.
      // A network error or 5xx (backend restarting) must not log the user out.
      const status = (e as { response?: { status?: number } })?.response?.status;
      if (status === 401 || status === 403) setAccessToken(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  // Keep tabs in sync: logout in one tab logs out the others, login in one tab logs in the others.
  const userRef = useRef(user);
  userRef.current = user;
  useEffect(
    () =>
      subscribeTokenChanges((loggedIn) => {
        if (!loggedIn) endSession();
        else if (!userRef.current) {
          dropCachedData();
          void refreshUser();
        }
      }),
    [refreshUser, endSession, dropCachedData],
  );

  // The refresh token was rejected in this tab: show the signed-out state, so the route guards send
  // the user to /login (with the page to come back to) instead of leaving them on a dead page.
  const [sessionEndedAt, setSessionEndedAt] = useState(0);
  useEffect(
    () =>
      subscribeSessionEnded(() => {
        endSession();
        setSessionEndedAt(Date.now());
      }),
    [endSession],
  );
  // Shown from an effect: ToastProvider (a child, so its effects run first) clears every toast when
  // the user signs out, which would drop a toast pushed together with setUser(null).
  useEffect(() => {
    if (sessionEndedAt) showToast({ title: i18n.t("httpError.unauthorized"), kind: "info" });
  }, [sessionEndedAt]);

  const login = useCallback(
    async (email: string, password: string, rememberMe = false) => {
      const res = await apiLogin({ email, password, rememberMe });
      setAccessToken(res.accessToken);
      const me = await fetchMe();
      dropCachedData();
      setUser(me);
      return me;
    },
    [dropCachedData],
  );

  // Registration does not sign the user in: the account must verify its email first. No tokens are stored.
  const register = useCallback(
    async (p: { email: string; password: string; fullName: string; role?: string; inviteCode?: string }) => {
      const res = await apiRegister(p);
      return res.message;
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await logoutApi();
    } catch {
      /* ignore */
    }
    setAccessToken(null);
    endSession();
  }, [endSession]);

  // The backend message is English and is not shown: the pages say what happened in Vietnamese.
  const forgotPassword = useCallback(async (email: string) => {
    await apiForgot(email);
  }, []);

  const resetPassword = useCallback(async (token: string, newPassword: string) => {
    await apiReset({ token, newPassword });
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      loading,
      isAuthenticated: !!user,
      login,
      register,
      logout,
      refreshUser,
      forgotPassword,
      resetPassword,
    }),
    [user, loading, login, register, logout, refreshUser, forgotPassword, resetPassword],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be inside AuthProvider");
  return v;
}

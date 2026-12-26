import { QueryClient } from "@tanstack/react-query";
import { timedOut } from "./http";

/** Week 6 Redis TTL for popular searches is 5 minutes — keep client cache in step. */
export const SEARCH_STALE_MS = 5 * 60 * 1000;

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: SEARCH_STALE_MS,
        gcTime: SEARCH_STALE_MS * 2,
        refetchOnWindowFocus: false,
        // One retry for a blip, but not after a timeout: the server already kept the user waiting
        // API_TIMEOUT_MS, and a second wait as long would only hide the error for twice as long.
        retry: (failures, error) => failures < 1 && !timedOut(error),
      },
    },
  });
}

export const queryKeys = {
  allJobs: ["jobs"] as const,
  jobs: (params: unknown) => ["jobs", params] as const,
  job: (id: string) => ["job", id] as const,
  categories: ["categories"] as const,
  locations: (q: string) => ["locations", q] as const,
  applications: (params: unknown) => ["applications", params] as const,
  application: (id: string) => ["application", id] as const,
  profile: (userId: string) => ["profile", userId] as const,
  cv: ["cv"] as const,
  cvTemplates: ["cv", "templates"] as const,
  cvSupplements: ["cv", "supplements"] as const,
  connectedApps: ["connected-apps"] as const,
  adminStats: ["admin", "stats"] as const,
  adminHealth: ["admin", "health"] as const,
  adminUsers: (params: unknown) => ["admin", "users", params] as const,
  allAdminJobs: ["admin", "jobs"] as const,
  adminJobs: (params: unknown) => ["admin", "jobs", "list", params] as const,
  adminJob: (id: string) => ["admin", "jobs", "detail", id] as const,
};

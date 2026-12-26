import type { QueryClient } from "@tanstack/react-query";
import { queryKeys } from "./queryClient";

/**
 * search-svc hears about a removed or restored job through the outbox and Kafka, a few seconds
 * after job-svc answers. Reloading the job lists sooner would cache the old result again.
 */
export const SEARCH_SYNC_DELAY_MS = 10_000;

type Paged = { items: unknown[]; total?: number };

function idOf(entry: unknown): string | undefined {
  if (!entry || typeof entry !== "object") return undefined;
  const record = entry as { id?: unknown; job?: { id?: unknown } };
  const id = record.job?.id ?? record.id;
  return typeof id === "string" ? id : undefined;
}

/** Drops the job from a cached list: a search page ({ items, total }) or a plain array (recommendations). */
function withoutJob(data: unknown, jobId: string): unknown {
  if (Array.isArray(data)) {
    const kept = data.filter((entry) => idOf(entry) !== jobId);
    return kept.length === data.length ? data : kept;
  }
  if (data && typeof data === "object" && Array.isArray((data as Paged).items)) {
    const page = data as Paged;
    const kept = page.items.filter((entry) => idOf(entry) !== jobId);
    if (kept.length === page.items.length) return data;
    const removed = page.items.length - kept.length;
    return {
      ...page,
      items: kept,
      ...(typeof page.total === "number" ? { total: Math.max(0, page.total - removed) } : {}),
    };
  }
  return data;
}

/** Reloads the public job lists once search-svc has caught up with a change. */
export function refreshJobListsLater(queryClient: QueryClient) {
  setTimeout(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.allJobs });
    void queryClient.invalidateQueries({ queryKey: ["company"] });
  }, SEARCH_SYNC_DELAY_MS);
}

/**
 * After a job is removed: take it out of every cached job list (search, home, recommendations,
 * company pages) right away, forget its detail, and reload the lists once search-svc has caught up.
 */
export function forgetJob(queryClient: QueryClient, jobId: string) {
  for (const queryKey of [queryKeys.allJobs, ["company"]]) {
    queryClient.setQueriesData({ queryKey }, (data: unknown) => withoutJob(data, jobId));
  }
  queryClient.removeQueries({ queryKey: queryKeys.job(jobId) });
  queryClient.removeQueries({ queryKey: ["job", "edit", jobId] });
  refreshJobListsLater(queryClient);
}

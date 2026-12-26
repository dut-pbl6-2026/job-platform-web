import { useQuery } from "@tanstack/react-query";
import { useAuth } from "../contexts/AuthContext";
import { fetchMyApplications } from "../lib/applicationsApi";
import { isUser } from "../lib/roles";

/** app-svc has no "did I apply to this job" lookup, so the candidate's applications are read once. */
const PAGE_SIZE = 100;
const MAX_PAGES = 10;

/**
 * The signed-in candidate's application for `jobId`, if there is one. A candidate applies to a job
 * once, so job detail and the apply flow show that state instead of offering to apply again. When the
 * lookup fails the offer stays: app-svc still answers 409 ALREADY_APPLIED.
 */
export function useMyApplication(jobId: string | undefined) {
  const { user } = useAuth();
  const query = useQuery({
    queryKey: ["applications", "mine-by-job", user?.id],
    queryFn: async () => {
      const byJob: Record<string, string> = {};
      for (let page = 0; page < MAX_PAGES; page += 1) {
        const data = await fetchMyApplications({ userId: user!.id, page, size: PAGE_SIZE });
        for (const item of data.items) byJob[item.jobId] ??= item.id;
        if (page + 1 >= data.totalPages) break;
      }
      return byJob;
    },
    enabled: Boolean(user && jobId && isUser(user.role)),
    staleTime: 0,
  });
  return {
    applicationId: jobId ? query.data?.[jobId] : undefined,
    checking: query.isLoading,
  };
}

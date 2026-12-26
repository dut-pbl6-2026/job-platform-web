import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ApplicationRow } from "./ApplicationRow";
import { Alert, Button, SkeletonRows } from "./ui";
import { useAuth } from "../contexts/AuthContext";
import { fetchMyApplications } from "../lib/applicationsApi";
import { loadErrorMessage } from "../lib/http";
import { queryKeys } from "../lib/queryClient";

const SHOWN = 3;

/** A signed-in candidate's latest applications and where they stand. Nothing to show, no section. */
export function RecentApplications() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const query = useQuery({
    queryKey: [...queryKeys.applications({ userId: user?.id, status: "", page: 0 }), "recent"],
    queryFn: () => fetchMyApplications({ page: 0, size: SHOWN, userId: user!.id }),
    enabled: Boolean(user),
    staleTime: 0,
  });

  if (query.data && query.data.items.length === 0) return null;

  return (
    <section className="jp-home-section" aria-labelledby="home-applications">
      <div className="jp-home-section-head">
        <h2 className="jp-h2" id="home-applications">
          {t("home.myApplications")}
        </h2>
        <Link className="jp-link" to="/applications">
          {t("home.viewAll")}
        </Link>
      </div>
      {query.isPending && <SkeletonRows rows={SHOWN} label={t("applications.loading")} />}
      {query.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(query.error, t("applications.loadWhat"))}
        </Alert>
      )}
      {query.data && (
        <div className="jp-apps">
          <ol className="jp-apps-rows" aria-label={t("home.myApplications")}>
            {query.data.items.map((app) => (
              <ApplicationRow key={app.id} app={app} />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}

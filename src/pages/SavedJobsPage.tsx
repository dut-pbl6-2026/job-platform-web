import { useState } from "react";
import { useTranslation } from "react-i18next";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  Alert,
  Board,
  Button,
  ButtonLink,
  EmptyState,
  JobRow,
  PageHead,
  Pagination,
  SkeletonRows,
} from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { formatDate } from "../lib/dates";
import { loadErrorMessage } from "../lib/http";
import { fetchSavedJobs } from "../lib/savedJobsApi";

const PAGE_SIZE = 10;

export default function SavedJobsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("savedJobs.title"));
  const [page, setPage] = useState(0);
  const saved = useQuery({
    queryKey: ["savedJobs", "page", page],
    queryFn: () => fetchSavedJobs(page + 1, PAGE_SIZE),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });

  return (
    <main className="jp-page">
      <PageHead
        title={t("savedJobs.title")}
        lead={t("savedJobs.lead")}
        actions={<ButtonLink to="/jobs">{t("jobs.detail.viewBoard")}</ButtonLink>}
      />
      {saved.isPending && <SkeletonRows rows={5} label={t("savedJobs.loading")} />}
      {saved.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={saved.isFetching} onClick={() => void saved.refetch()}>
              {t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(saved.error, t("savedJobs.loadWhat"))}
        </Alert>
      )}
      {saved.data?.items.length === 0 && (
        <EmptyState title={t("savedJobs.empty")}>{t("savedJobs.emptyText")}</EmptyState>
      )}
      {saved.data && saved.data.items.length > 0 && (
        <>
          <Board label={t("savedJobs.title")}>
            {saved.data.items.map((item) => (
              <JobRow
                key={item.jobId}
                job={item.job}
                note={
                  item.status && item.status !== "Active"
                    ? t("savedJobs.closed")
                    : t("savedJobs.savedOn", { date: formatDate(item.savedAt) })
                }
              />
            ))}
          </Board>
          {saved.data.totalPages > 1 && <Pagination page={page} totalPages={saved.data.totalPages} onPage={setPage} />}
        </>
      )}
    </main>
  );
}

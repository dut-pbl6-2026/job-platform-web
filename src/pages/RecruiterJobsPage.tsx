import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { JobFormDialog } from "../components/JobFormDialog";
import { Alert, Button, ButtonLink, EmptyState, FilterChip, Pagination, SkeletonRows } from "../components/ui";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { formatDate } from "../lib/dates";
import { apiErrorMessage, loadErrorMessage } from "../lib/http";
import { jobStatusLabel, locationLabel } from "../lib/labels";
import { forgetJob } from "../lib/forgetJob";
import { closeJob, deleteJob, fetchRecruiterJobs, reopenJob, type RecruiterJobStatus } from "../lib/jobsApi";
import { showToast } from "../lib/toastBus";
import type { Job } from "../types/job";

const FILTERS: {
  value: RecruiterJobStatus | "";
  labelKey: "recruiter.jobs.all" | "recruiter.jobs.active" | "recruiter.jobs.closed" | "recruiter.jobs.removedFilter";
}[] = [
  { value: "", labelKey: "recruiter.jobs.all" },
  { value: "Active", labelKey: "recruiter.jobs.active" },
  { value: "Closed", labelKey: "recruiter.jobs.closed" },
  { value: "Deleted", labelKey: "recruiter.jobs.removedFilter" },
];

const PAGE_SIZE = 10;

function parseStatus(raw: string | null): RecruiterJobStatus | "" {
  return FILTERS.some((f) => f.value === raw) ? (raw as RecruiterJobStatus | "") : "";
}

export default function RecruiterJobsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("recruiter.documentTitles.jobs"));
  const [params, setParams] = useSearchParams();
  const status = parseStatus(params.get("status"));
  // The URL is 1-based, like the API. The Pagination component counts from 0.
  const page = Math.max(1, Number(params.get("page")) || 1);

  // Posting and editing happen in a dialog; the query keeps deep links (dashboard, old /new route) working.
  const [dialogJobId, setDialogJobId] = useState<string | null>(params.get("edit") ?? null);
  const dialogOpen = params.get("new") === "1" || Boolean(dialogJobId);

  function openDialog(jobId: string | null) {
    const merged = new URLSearchParams(params);
    merged.delete("new");
    merged.delete("edit");
    if (jobId) merged.set("edit", jobId);
    else merged.set("new", "1");
    setParams(merged, { replace: true });
    setDialogJobId(jobId);
  }

  function closeDialog() {
    const merged = new URLSearchParams(params);
    merged.delete("new");
    merged.delete("edit");
    setParams(merged, { replace: true });
    setDialogJobId(null);
  }

  const list = useQuery({
    queryKey: ["recruiter", "jobs", "list", status, page],
    queryFn: () => fetchRecruiterJobs({ page, size: PAGE_SIZE, status: status || undefined }),
    placeholderData: keepPreviousData,
    staleTime: 0,
  });
  const client = useQueryClient();
  const [removing, setRemoving] = useState<Job | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => deleteJob(id),
    onSuccess: (_, id) => {
      showToast({ title: t("recruiter.jobs.removed"), kind: "success" });
      setRemoving(null);
      forgetJob(client, id);
      void client.invalidateQueries({ queryKey: ["recruiter", "jobs"] });
    },
  });

  // Closing keeps the job and its applicants; it only stops new applications. Reopening undoes that.
  const openState = useMutation({
    mutationFn: ({ job, open }: { job: Job; open: boolean }) => (open ? reopenJob(job.id) : closeJob(job.id)),
    onSuccess: (_, { job, open }) => {
      showToast({ title: t(open ? "recruiter.jobs.reopened" : "recruiter.jobs.closedToast"), kind: "success" });
      client.removeQueries({ queryKey: ["job", job.id] });
      void client.invalidateQueries({ queryKey: ["recruiter", "jobs"] });
    },
    onError: (error: unknown, { open }) =>
      showToast({
        title: apiErrorMessage(error, t(open ? "recruiter.jobs.reopenFailed" : "recruiter.jobs.closeFailed")),
        kind: "error",
      }),
  });

  function patch(next: { status?: RecruiterJobStatus | ""; page?: number }) {
    const merged = new URLSearchParams(params);
    if (next.status !== undefined) {
      if (next.status) merged.set("status", next.status);
      else merged.delete("status");
      merged.delete("page");
    }
    if (next.page !== undefined) {
      if (next.page > 1) merged.set("page", String(next.page));
      else merged.delete("page");
    }
    setParams(merged);
  }

  const data = list.data;

  return (
    <RecruiterShell
      title={t("recruiter.jobs.title")}
      lead={t("recruiter.jobs.lead")}
      actions={
        <Button icon="plus" onClick={() => openDialog(null)}>
          {t("recruiter.jobs.newJob")}
        </Button>
      }
    >
      <div className="jp-recruiter-filters" role="group" aria-label={t("recruiter.jobs.filterGroup")}>
        {FILTERS.map((f) => (
          <FilterChip key={f.value || "all"} pressed={status === f.value} onClick={() => patch({ status: f.value })}>
            {t(f.labelKey)}
          </FilterChip>
        ))}
      </div>

      {list.isPending && <SkeletonRows rows={5} label={t("recruiter.jobs.loading")} />}

      {list.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={list.isFetching} onClick={() => void list.refetch()}>
              {list.isFetching ? t("jobs.retrying") : t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(list.error, t("recruiter.jobs.loadWhat"))}
        </Alert>
      )}

      {data && data.items.length === 0 && (
        <EmptyState title={status ? t("recruiter.jobs.emptyFiltered") : t("recruiter.jobs.empty")} />
      )}

      {removing && (
        <div className="jp-recruiter-confirm" role="alertdialog" aria-labelledby="remove-job-title">
          <div>
            <p className="jp-recruiter-confirm-title" id="remove-job-title">
              {t("recruiter.jobs.removeTitle", { title: removing.title })}
            </p>
            <p className="jp-recruiter-confirm-text">{t("recruiter.jobs.removeText")}</p>
            {remove.isError && (
              <p className="jp-error">{apiErrorMessage(remove.error, t("recruiter.jobs.removeFailed"))}</p>
            )}
          </div>
          <div className="jp-recruiter-confirm-actions">
            <Button variant="secondary" onClick={() => setRemoving(null)} disabled={remove.isPending}>
              {t("recruiter.jobs.removeCancel")}
            </Button>
            <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate(removing.id)}>
              {remove.isPending ? t("recruiter.jobs.removing") : t("recruiter.jobs.removeConfirm")}
            </Button>
          </div>
        </div>
      )}

      {data && data.items.length > 0 && (
        <>
          <div className="jp-table-wrap">
            <table className="jp-table jp-recruiter-table">
              <thead>
                <tr>
                  <th scope="col">{t("recruiter.jobs.colJob")}</th>
                  <th scope="col">{t("recruiter.jobs.colLocation")}</th>
                  <th scope="col">{t("recruiter.jobs.colStatus")}</th>
                  <th scope="col">{t("recruiter.jobs.colPosted")}</th>
                  <th scope="col">
                    <span className="jp-sr-only">{t("recruiter.jobs.applicantsSr")}</span>
                  </th>
                  <th scope="col">
                    <span className="jp-sr-only">{t("recruiter.jobs.colActions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((job) => {
                  const removed = job.status === "deleted";
                  const busy = openState.isPending && openState.variables?.job.id === job.id;
                  return (
                    <tr key={job.id}>
                      <td>
                        {/* A removed job's public page is a 404: its title is not a link. */}
                        {removed ? job.title : <Link to={`/jobs/${job.id}`}>{job.title}</Link>}
                        {job.postedByMe === false && (
                          <span className="jp-recruiter-poster">{t("recruiter.jobs.byColleague")}</span>
                        )}
                      </td>
                      <td data-label={t("recruiter.jobs.colLocation")}>{locationLabel(job.location)}</td>
                      <td data-label={t("recruiter.jobs.colStatus")}>{jobStatusLabel(job.status)}</td>
                      <td data-label={t("recruiter.jobs.colPosted")}>{formatDate(job.createdAt)}</td>
                      <td data-label={t("recruiter.jobs.applicantsSr")}>
                        <Link to={`/recruiter/jobs/${job.id}/applications`} state={{ jobTitle: job.title }}>
                          {t("recruiter.jobs.viewApplicants")}
                        </Link>
                      </td>
                      <td className="jp-recruiter-row-actions" data-label={t("recruiter.jobs.colActions")}>
                        {!removed && (
                          <>
                            <ButtonLink variant="secondary" size="sm" to={`/recruiter/jobs/${job.id}/team`}>
                              {t("collab.job.title")}
                            </ButtonLink>
                            {job.canManage === false ? (
                              <span className="jp-muted jp-recruiter-poster">{t("recruiter.jobs.cannotManage")}</span>
                            ) : (
                              <>
                                <Button variant="secondary" size="sm" onClick={() => openDialog(job.id)}>
                                  {t("recruiter.jobs.edit")}
                                </Button>
                                {job.status === "active" && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    loading={busy}
                                    onClick={() => openState.mutate({ job, open: false })}
                                  >
                                    {t("recruiter.jobs.close")}
                                  </Button>
                                )}
                                {job.status === "closed" && (
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    loading={busy}
                                    onClick={() => openState.mutate({ job, open: true })}
                                  >
                                    {t("recruiter.jobs.reopen")}
                                  </Button>
                                )}
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={() => {
                                    remove.reset();
                                    setRemoving(job);
                                  }}
                                >
                                  {t("recruiter.jobs.remove")}
                                </Button>
                              </>
                            )}
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={data.page - 1} totalPages={data.totalPages} onPage={(p) => patch({ page: p + 1 })} />
        </>
      )}

      <JobFormDialog
        open={dialogOpen}
        jobId={dialogJobId}
        onClose={closeDialog}
        onSaved={() => void client.invalidateQueries({ queryKey: ["recruiter", "jobs"] })}
      />
    </RecruiterShell>
  );
}

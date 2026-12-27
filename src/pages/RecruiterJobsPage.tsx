import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RecruiterShell } from "../components/RecruiterShell";
import { JobFormDialog } from "../components/JobFormDialog";
import {
  ActionMenu,
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  FilterChip,
  Pagination,
  SkeletonRows,
} from "../components/ui";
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
  // Closing and removing both stop applications, so both ask first. Reopening does not.
  const [confirming, setConfirming] = useState<{ job: Job; kind: "close" | "remove" } | null>(null);
  const remove = useMutation({
    mutationFn: (id: string) => deleteJob(id),
    onSuccess: (_, id) => {
      showToast({ title: t("recruiter.jobs.removed"), kind: "success" });
      setConfirming(null);
      forgetJob(client, id);
      void client.invalidateQueries({ queryKey: ["recruiter", "jobs"] });
    },
  });

  // Closing keeps the job and its applicants; it only stops new applications. Reopening undoes that.
  const openState = useMutation({
    mutationFn: ({ job, open }: { job: Job; open: boolean }) => (open ? reopenJob(job.id) : closeJob(job.id)),
    onSuccess: (_, { job, open }) => {
      setConfirming(null);
      showToast({ title: t(open ? "recruiter.jobs.reopened" : "recruiter.jobs.closedToast"), kind: "success" });
      client.removeQueries({ queryKey: ["job", job.id] });
      void client.invalidateQueries({ queryKey: ["recruiter", "jobs"] });
    },
    onError: (error: unknown, { open }) =>
      open &&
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
                            {job.canManage === false ? (
                              <span className="jp-muted jp-recruiter-poster">{t("recruiter.jobs.cannotManage")}</span>
                            ) : (
                              <Button variant="secondary" onClick={() => openDialog(job.id)}>
                                {t("recruiter.jobs.edit")}
                              </Button>
                            )}
                            <ActionMenu
                              label={t("recruiter.jobs.more", { title: job.title })}
                              disabled={busy}
                              items={[
                                { label: t("collab.job.title"), icon: "users", to: `/recruiter/jobs/${job.id}/team` },
                                ...(job.canManage === false
                                  ? []
                                  : [
                                      job.status === "closed"
                                        ? {
                                            label: t("recruiter.jobs.reopen"),
                                            icon: "unlock" as const,
                                            onSelect: () => openState.mutate({ job, open: true }),
                                          }
                                        : {
                                            label: t("recruiter.jobs.close"),
                                            icon: "lock" as const,
                                            disabled: job.status !== "active",
                                            onSelect: () => {
                                              openState.reset();
                                              setConfirming({ job, kind: "close" });
                                            },
                                          },
                                      {
                                        label: t("recruiter.jobs.remove"),
                                        icon: "trash" as const,
                                        tone: "danger" as const,
                                        onSelect: () => {
                                          remove.reset();
                                          setConfirming({ job, kind: "remove" });
                                        },
                                      },
                                    ]),
                              ]}
                            />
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

      <ConfirmDialog
        open={confirming?.kind === "close"}
        title={t("recruiter.jobs.closeTitle", { title: confirming?.job.title ?? "" })}
        cancelLabel={t("recruiter.jobs.closeCancel")}
        confirmLabel={t("recruiter.jobs.close")}
        busy={openState.isPending}
        error={openState.isError ? apiErrorMessage(openState.error, t("recruiter.jobs.closeFailed")) : null}
        onConfirm={() => confirming && openState.mutate({ job: confirming.job, open: false })}
        onClose={() => setConfirming(null)}
      >
        <p>{t("recruiter.jobs.closeText")}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming?.kind === "remove"}
        title={t("recruiter.jobs.removeTitle", { title: confirming?.job.title ?? "" })}
        cancelLabel={t("recruiter.jobs.removeCancel")}
        confirmLabel={t("recruiter.jobs.removeConfirm")}
        busyLabel={t("recruiter.jobs.removing")}
        busy={remove.isPending}
        error={remove.isError ? apiErrorMessage(remove.error, t("recruiter.jobs.removeFailed")) : null}
        onConfirm={() => confirming && remove.mutate(confirming.job.id)}
        onClose={() => setConfirming(null)}
      >
        <p>{t("recruiter.jobs.removeText")}</p>
      </ConfirmDialog>

      <JobFormDialog
        open={dialogOpen}
        jobId={dialogJobId}
        onClose={closeDialog}
        onSaved={() => void client.invalidateQueries({ queryKey: ["recruiter", "jobs"] })}
      />
    </RecruiterShell>
  );
}

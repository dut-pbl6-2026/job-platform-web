import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AdminShell } from "../components/AdminShell";
import { AdminJobForm } from "../components/AdminJobForm";
import {
  ActionMenu,
  Alert,
  Button,
  ConfirmDialog,
  EmptyState,
  FactStrip,
  Field,
  Input,
  Modal,
  Pagination,
  Select,
  SkeletonRows,
  StatusMark,
  Textarea,
  type StatusTone,
} from "../components/ui";
import {
  ADMIN_JOB_STATUSES,
  fetchAdminJob,
  fetchAdminJobs,
  hardDeleteAdminJob,
  isAdminJobStatus,
  restoreAdminJob,
  takedownAdminJob,
  updateAdminJob,
  type AdminJobInput,
} from "../lib/adminApi";
import { timeAgo } from "../lib/jobsApi";
import { formatDate } from "../lib/dates";
import { forgetJob, refreshJobListsLater } from "../lib/forgetJob";
import { apiErrorMessage, httpStatus, loadErrorMessage } from "../lib/http";
import { categoryLabel, jobStatusLabel } from "../lib/labels";
import { queryKeys } from "../lib/queryClient";
import type { PendingJob } from "../types/admin";
import { useDocumentTitle } from "../hooks/useDocumentTitle";

const PAGE_SIZE = 8;
const REASON_MAX = 500;

const STATUS_TONE: Record<string, StatusTone> = {
  active: "success",
  pending: "warning",
  rejected: "danger",
  closed: "neutral",
  deleted: "neutral",
};

/** The dialog on screen. It keeps the job itself: a reload may drop the row while the dialog is open. */
type Open = { job: PendingJob; kind: "read" | "edit" | "takedown" | "restore" | "purge" };

/**
 * Job moderation. Jobs publish instantly, so there is no approve/reject step and no admin create form.
 * The admin can read and edit any job, take a job off the public board with a required reason, restore
 * it, and permanently delete a job that is already soft-deleted.
 */
export default function AdminJobsPage() {
  const { t } = useTranslation();
  useDocumentTitle(t("admin.documentTitles.jobs"));
  const queryClient = useQueryClient();
  const [sp, setSp] = useSearchParams();
  const q = sp.get("q") || "";
  const rawStatus = sp.get("status") || "";
  const status = isAdminJobStatus(rawStatus) ? rawStatus : "";
  const page = Math.max(0, Number(sp.get("page")) || 0);
  const [draftQ, setDraftQ] = useState(q);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const dirtyRef = useRef(false);
  const setDirty = useCallback((dirty: boolean) => {
    dirtyRef.current = dirty;
  }, []);
  const [reason, setReason] = useState("");
  const [reasonErr, setReasonErr] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    setDraftQ(q);
  }, [q]);

  const query = useQuery({
    queryKey: queryKeys.adminJobs({ q, status, page }),
    queryFn: () => fetchAdminJobs({ q, status, page, size: PAGE_SIZE }),
    staleTime: 0,
  });
  const data = query.data;
  const filtered = !!(q || status);

  const patchQuery = useCallback(
    (next: Record<string, string>) => {
      const params = new URLSearchParams(sp);
      for (const [k, value] of Object.entries(next)) {
        if (value) params.set(k, value);
        else params.delete(k);
      }
      if (!("page" in next)) params.delete("page");
      setSp(params);
      setOpen(null);
    },
    [sp, setSp],
  );

  useEffect(() => {
    if (data && data.items.length === 0 && page > 0) patchQuery({ page: page > 1 ? String(page - 1) : "" });
  }, [data, page, patchQuery]);

  function search(e: FormEvent) {
    e.preventDefault();
    patchQuery({ q: draftQ.trim() });
  }

  function show(job: PendingJob, kind: Open["kind"]) {
    setOpen({ job, kind });
    setReason("");
    setReasonErr(null);
    setActionErr(null);
    setDone(null);
    setDiscarding(false);
    dirtyRef.current = false;
  }

  function closeDialog() {
    setOpen(null);
    setActionErr(null);
    setDiscarding(false);
  }

  /** Esc, the backdrop and Cancel ask first when the edit form holds changes. */
  function requestCloseEdit() {
    if (dirtyRef.current) setDiscarding(true);
    else closeDialog();
  }

  /**
   * The admin lists read job-svc and reload now. The public lists read search-svc, which catches up a
   * few seconds later: a removed job leaves them at once, any other change reloads them after a delay.
   */
  async function refresh(jobId: string, change: "removed" | "changed") {
    queryClient.removeQueries({ queryKey: queryKeys.adminJob(jobId) });
    if (change === "removed") {
      forgetJob(queryClient, jobId);
    } else {
      queryClient.removeQueries({ queryKey: queryKeys.job(jobId) });
      refreshJobListsLater(queryClient);
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.adminStats });
    await queryClient.invalidateQueries({ queryKey: queryKeys.allAdminJobs });
  }

  async function run(jobId: string, change: "removed" | "changed", action: () => Promise<string>, fallback: string) {
    setBusy(true);
    setActionErr(null);
    setDone(null);
    try {
      const message = await action();
      setOpen(null);
      setReason("");
      setDone(message);
      await refresh(jobId, change);
    } catch (e: unknown) {
      const status = httpStatus(e);
      // The row is out of date: nothing left to retry in the dialog.
      if (status === 404 || status === 409) {
        setOpen(null);
        void refresh(jobId, status === 404 ? "removed" : "changed");
      }
      setActionErr(
        status === 404
          ? t("admin.jobs.gone")
          : status === 409
            ? t("admin.jobs.conflict")
            : apiErrorMessage(e, fallback),
      );
    } finally {
      setBusy(false);
    }
  }

  function takedown(job: PendingJob) {
    // The backend requires a reason; stop here instead of sending a request it will reject.
    if (!reason.trim()) {
      setReasonErr(t("admin.jobs.takedownReasonRequired"));
      return;
    }
    setReasonErr(null);
    void run(
      job.id,
      "removed",
      async () => {
        await takedownAdminJob(job.id, reason);
        return t("admin.jobs.takenDown", { title: job.title });
      },
      t("admin.jobs.takedownFailed"),
    );
  }

  async function save(jobId: string, input: AdminJobInput) {
    await updateAdminJob(jobId, input);
    setOpen(null);
    setActionErr(null);
    setDone(t("admin.jobs.saved", { title: input.title }));
    await refresh(jobId, "changed");
  }

  const showing = status ? jobStatusLabel(status).toLowerCase() : null;
  const target = open?.job;
  const kind = open?.kind;

  return (
    <AdminShell title={t("admin.jobs.title")} lead={t("admin.jobs.lead")}>
      <form
        className="jp-user-filters jp-job-filters"
        onSubmit={search}
        role="search"
        aria-label={t("admin.jobs.searchLabel")}
      >
        <Field id="job-q" label={t("admin.jobs.titleLabel")} className="jp-user-filters-q">
          <Input type="search" value={draftQ} onChange={(e) => setDraftQ(e.target.value)} autoComplete="off" />
        </Field>
        <Field id="job-status" label={t("admin.jobs.statusLabel")}>
          <Select value={status} onChange={(e) => patchQuery({ status: e.target.value })}>
            <option value="">{t("admin.jobs.allStatuses")}</option>
            {ADMIN_JOB_STATUSES.map((s) => (
              <option key={s} value={s}>
                {jobStatusLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Button type="submit" className="jp-user-filters-go">
          {t("admin.jobs.search")}
        </Button>
      </form>

      {actionErr && !open && <Alert tone="error">{actionErr}</Alert>}
      {done && <Alert tone="success">{done}</Alert>}

      {query.isError && (
        <Alert
          tone="error"
          action={
            <Button variant="secondary" loading={query.isFetching} onClick={() => void query.refetch()}>
              {query.isFetching ? t("jobs.retrying") : t("jobs.retry")}
            </Button>
          }
        >
          {loadErrorMessage(query.error, t("admin.jobs.loadWhat"))}
        </Alert>
      )}

      {query.isPending && <SkeletonRows rows={4} label={t("admin.jobs.loading")} />}

      {data && data.items.length === 0 && page === 0 && (
        <EmptyState
          title={
            q
              ? t("admin.jobs.emptySearch")
              : showing
                ? t("admin.jobs.emptyStatus", { status: showing })
                : t("admin.jobs.emptyNone")
          }
          action={
            filtered ? (
              <Button variant="secondary" onClick={() => patchQuery({ q: "", status: "" })}>
                {t("jobs.clearFilters")}
              </Button>
            ) : undefined
          }
        />
      )}

      {data && data.items.length > 0 && (
        <>
          <p className="jp-count" aria-live="polite">
            {t("admin.jobs.count", { total: data.total.toLocaleString("vi-VN"), status: showing ? ` ${showing}` : "" })}
          </p>
          <div className="jp-queue jp-queue--manage">
            <div className="jp-queue-head" aria-hidden="true">
              <span>{t("admin.jobs.colJob")}</span>
              <span>{t("admin.jobs.colStatus")}</span>
              <span>{t("admin.jobs.colCategory")}</span>
              <span>{t("admin.jobs.colPosted")}</span>
              <span className="jp-queue-head-actions">{t("admin.jobs.colActions")}</span>
            </div>
            <ol className="jp-queue-rows" aria-label={t("admin.jobs.listLabel")}>
              {data.items.map((job) => {
                const deleted = job.status === "deleted";
                const takenDown = deleted && !!job.moderationReason;
                return (
                  <li key={job.id} className="jp-queue-item">
                    <div className="jp-queue-row">
                      <div className="jp-row-main">
                        <h3 className="jp-row-title">{job.title}</h3>
                        <p className="jp-row-company" title={job.company.name}>
                          {job.company.name || t("common.notProvided")}
                        </p>
                        {job.recruiterName && (
                          <p className="jp-queue-by">{t("admin.jobs.postedBy", { name: job.recruiterName })}</p>
                        )}
                        {job.moderationReason && (
                          <p className="jp-queue-moderation">
                            {t("admin.jobs.moderation", {
                              reason: job.moderationReason,
                              date: job.moderatedAt ? formatDate(job.moderatedAt) : t("common.notProvided"),
                            })}
                          </p>
                        )}
                      </div>
                      <span className="jp-cell">
                        <span className="jp-sr">{t("admin.jobs.srStatus")}</span>
                        <StatusMark tone={STATUS_TONE[job.status] ?? "neutral"}>
                          {jobStatusLabel(job.status)}
                        </StatusMark>
                      </span>
                      <span className="jp-cell">
                        <span className="jp-sr">{t("admin.jobs.srCategory")}</span>
                        {categoryLabel(job.category.name)}
                      </span>
                      <span className="jp-cell jp-cell--date">
                        <span className="jp-sr">{t("admin.jobs.srPosted")}</span>
                        {timeAgo(job.createdAt) || t("common.notProvided")}
                      </span>
                      <div className="jp-queue-actions">
                        {!deleted && (
                          <Button
                            variant="secondary"
                            aria-label={t("admin.jobs.editLabel", { title: job.title })}
                            onClick={() => show(job, "edit")}
                          >
                            {t("admin.jobs.edit")}
                          </Button>
                        )}
                        {takenDown && (
                          <Button
                            variant="secondary"
                            aria-label={t("admin.jobs.restoreLabel", { title: job.title })}
                            onClick={() => show(job, "restore")}
                          >
                            {t("admin.jobs.restore")}
                          </Button>
                        )}
                        <ActionMenu
                          label={t("admin.jobs.more", { title: job.title })}
                          items={[
                            { label: t("admin.jobs.showContent"), icon: "file", onSelect: () => show(job, "read") },
                            deleted
                              ? {
                                  label: t("admin.jobs.purge"),
                                  icon: "trash",
                                  tone: "danger",
                                  onSelect: () => show(job, "purge"),
                                }
                              : {
                                  label: t("admin.jobs.takedown"),
                                  icon: "x",
                                  tone: "danger",
                                  onSelect: () => show(job, "takedown"),
                                },
                          ]}
                        />
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
          <Pagination
            page={page}
            totalPages={data.totalPages}
            onPage={(p) => patchQuery({ page: p ? String(p) : "" })}
          />
        </>
      )}

      <Modal
        open={kind === "read" || kind === "edit"}
        size="lg"
        title={kind === "edit" ? t("admin.jobs.editTitle") : (target?.title ?? "")}
        lead={kind === "edit" ? target?.title : target?.company.name}
        onClose={kind === "edit" ? requestCloseEdit : closeDialog}
      >
        {target && kind === "read" && <JobDetail jobId={target.id} />}
        {target && kind === "edit" && (
          <EditJob
            key={target.id}
            job={target}
            onSave={(input) => save(target.id, input)}
            onCancel={requestCloseEdit}
            onDirtyChange={setDirty}
          />
        )}
      </Modal>
      <ConfirmDialog
        open={kind === "edit" && discarding}
        title={t("recruiter.post.discardQuestion")}
        cancelLabel={t("recruiter.post.keepEditing")}
        confirmLabel={t("recruiter.post.discard")}
        onConfirm={closeDialog}
        onClose={() => setDiscarding(false)}
      />

      <ConfirmDialog
        open={kind === "takedown"}
        title={t("admin.jobs.takedownTitle")}
        confirmLabel={t("admin.jobs.takedownConfirm")}
        busyLabel={t("admin.jobs.takedownSubmitting")}
        busy={busy}
        error={actionErr}
        onConfirm={() => target && takedown(target)}
        onClose={closeDialog}
      >
        {kind === "takedown" && target && (
          <>
            <p>
              <strong>{target.title}</strong>
            </p>
            <p>{t("admin.jobs.takedownText")}</p>
            <Field
              id="takedown-reason"
              label={t("admin.jobs.takedownReason")}
              required
              hint={t("admin.jobs.takedownHint", { max: REASON_MAX })}
              error={reasonErr}
            >
              <Textarea
                data-autofocus
                rows={3}
                maxLength={REASON_MAX}
                value={reason}
                placeholder={t("admin.jobs.takedownPlaceholder")}
                onChange={(e) => setReason(e.target.value)}
              />
            </Field>
          </>
        )}
      </ConfirmDialog>
      <ConfirmDialog
        open={kind === "restore"}
        tone="primary"
        title={t("admin.jobs.restoreTitle")}
        confirmLabel={t("admin.jobs.restoreConfirm")}
        busyLabel={t("admin.jobs.restoring")}
        busy={busy}
        error={actionErr}
        onClose={closeDialog}
        onConfirm={() =>
          target &&
          void run(
            target.id,
            "changed",
            async () => {
              await restoreAdminJob(target.id);
              return t("admin.jobs.restored", { title: target.title });
            },
            t("admin.jobs.restoreFailed"),
          )
        }
      >
        <p>
          <strong>{target?.title}</strong>
        </p>
        <p>{t("admin.jobs.restoreText")}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={kind === "purge"}
        title={t("admin.jobs.purgeTitle")}
        confirmLabel={t("admin.jobs.purgeConfirm")}
        busyLabel={t("admin.jobs.deleting")}
        busy={busy}
        error={actionErr}
        onClose={closeDialog}
        onConfirm={() =>
          target &&
          void run(
            target.id,
            "removed",
            async () => {
              await hardDeleteAdminJob(target.id);
              return t("admin.jobs.purged", { title: target.title });
            },
            t("admin.jobs.deleteFailed"),
          )
        }
      >
        <p>
          <strong>{target?.title}</strong>
        </p>
        <p>{t("admin.jobs.purgeText")}</p>
      </ConfirmDialog>
    </AdminShell>
  );
}

/** Full content of a job in any status: the list has no description, and /jobs/:id hides non-active jobs. */
function useAdminJob(jobId: string) {
  return useQuery({
    queryKey: queryKeys.adminJob(jobId),
    queryFn: async () => {
      const job = await fetchAdminJob(jobId);
      if (!job) throw Object.assign(new Error("Job no longer exists."), { status: 404 });
      return job;
    },
    staleTime: 0,
    retry: false,
  });
}

function JobDetail({ jobId }: { jobId: string }) {
  const { t } = useTranslation();
  const detail = useAdminJob(jobId);
  const job = detail.data;
  return (
    <div className="jp-queue-detail">
      {detail.isPending && (
        <p className="jp-muted" role="status">
          {t("admin.jobs.contentLoading")}
        </p>
      )}
      {detail.isError && <Alert tone="error">{loadErrorMessage(detail.error, t("admin.jobs.contentWhat"))}</Alert>}
      {job && (
        <>
          {job.moderationReason && (
            <Alert tone="warning" title={t("admin.jobs.moderationTitle")}>
              {t("admin.jobs.moderationDetail", {
                reason: job.moderationReason,
                date: job.moderatedAt ? formatDate(job.moderatedAt) : t("common.notProvided"),
              })}
            </Alert>
          )}
          <FactStrip job={job} />
          <JobText title={t("jobs.detail.sectionDescription")} text={job.description} />
          <JobText title={t("jobs.detail.sectionRequirements")} text={job.requirements} />
          <JobText title={t("jobs.detail.sectionBenefits")} text={job.benefits} />
        </>
      )}
    </div>
  );
}

function EditJob({
  job,
  onSave,
  onCancel,
  onDirtyChange,
}: {
  job: PendingJob;
  onSave: (input: AdminJobInput) => Promise<void>;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const { t } = useTranslation();
  const detail = useAdminJob(job.id);
  return (
    <div className="jp-queue-edit">
      {detail.isPending && (
        <p className="jp-muted" role="status">
          {t("admin.jobs.contentLoadingEdit")}
        </p>
      )}
      {detail.isError && <Alert tone="error">{loadErrorMessage(detail.error, t("admin.jobs.contentWhat"))}</Alert>}
      {detail.data && (
        <AdminJobForm
          idPrefix={`edit-${job.id}`}
          initial={detail.data}
          submitLabel={t("admin.jobs.saveChanges")}
          busyLabel={t("admin.jobs.savingChanges")}
          onSubmit={onSave}
          onCancel={onCancel}
          onDirtyChange={onDirtyChange}
        />
      )}
    </div>
  );
}

function JobText({ title, text }: { title: string; text: string | null | undefined }) {
  const { t } = useTranslation();
  return (
    <section className="jp-detail-section">
      <h4 className="jp-h3">{title}</h4>
      {text?.trim() ? <p className="jp-prose">{text}</p> : <p className="jp-muted">{t("common.notProvided")}</p>}
    </section>
  );
}

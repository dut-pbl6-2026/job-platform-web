import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, Button, Field, Input, Modal } from "../components/ui";
import { RichTextEditor } from "../components/RichTextEditor";
import { parseCc } from "../lib/cc";
import { fetchApplicationsByJob } from "../lib/applicationsApi";
import { fetchEmailTemplates, sendApplicationEmail, type ApplicationEmailInput } from "../lib/engagementApi";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { newIdempotencyKey } from "../lib/idempotency";
import { fetchRecruiterJobs } from "../lib/jobsApi";
import { isRichTextEmpty, richTextToPlain, sanitizeRichText, templateToRichHtml } from "../lib/richText";

const SUBJECT_MAX = 200;
const BODY_MAX = 8000;
const PLACEHOLDERS = ["{{candidate_name}}", "{{job_title}}", "{{recruiter_name}}"];

/**
 * Starts a new email thread from the inbox: pick a job, then one of its applicants with an email
 * address, optionally Cc colleagues, and write a rich-text message (with saved templates and
 * placeholders). It uses the same send endpoint as the applicant card, so the thread lands in
 * the inbox like any other.
 */
export function InboxComposeDialog({
  open,
  onClose,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  onSent: (threadId: string | null) => void;
}) {
  const { t } = useTranslation();
  const [jobId, setJobId] = useState("");
  const [applicationId, setApplicationId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [ccText, setCcText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const jobs = useQuery({
    queryKey: ["recruiter", "jobs", "inbox-compose"],
    queryFn: () => fetchRecruiterJobs({ page: 1, size: 100 }),
    enabled: open,
    staleTime: 60_000,
  });
  const jobList = useMemo(() => jobs.data?.items ?? [], [jobs.data]);

  // Default to the first job once the list arrives (or when the dialog opens).
  useEffect(() => {
    if (!open) return;
    setJobId("");
    setApplicationId("");
    setTemplateId("");
    setSubject("");
    setBodyHtml("");
    setCcText("");
    setError(null);
  }, [open]);

  useEffect(() => {
    if (!open || jobId || jobList.length === 0) return;
    setJobId(jobList[0].id);
  }, [open, jobId, jobList]);

  const applicants = useQuery({
    queryKey: ["recruiter", "jobs", "inbox-compose", jobId, "applications"],
    queryFn: () => fetchApplicationsByJob(jobId, { page: 1, size: 100 }),
    enabled: open && Boolean(jobId),
    staleTime: 0,
  });
  const withEmail = useMemo(
    () => (applicants.data?.items ?? []).filter((application) => Boolean(application.applicantEmail?.trim())),
    [applicants.data],
  );

  // Pick the first reachable applicant of the chosen job.
  useEffect(() => {
    if (!open) return;
    if (withEmail.some((application) => application.id === applicationId)) return;
    setApplicationId(withEmail[0]?.id ?? "");
  }, [open, withEmail, applicationId]);

  const templates = useQuery({
    queryKey: ["email-templates"],
    queryFn: fetchEmailTemplates,
    enabled: open,
    staleTime: 60_000,
  });

  const selected = withEmail.find((application) => application.id === applicationId) ?? null;
  const plain = richTextToPlain(bodyHtml);

  function pickTemplate(id: string) {
    setTemplateId(id);
    const found = (templates.data ?? []).find((template) => template.id === id);
    if (!found) return;
    setSubject(found.subject);
    setBodyHtml(templateToRichHtml(found.body));
  }

  const draft = useRef({ signature: "", key: "" });
  const send = useMutation({
    mutationFn: ({ id, input }: { id: string; input: ApplicationEmailInput }) => {
      const signature = JSON.stringify([id, input]);
      if (draft.current.signature !== signature) draft.current = { signature, key: newIdempotencyKey() };
      return sendApplicationEmail(id, input, draft.current.key);
    },
    onSuccess: (result) => {
      draft.current = { signature: "", key: "" };
      onSent(result.threadId);
      onClose();
    },
    onError: (ex: unknown) =>
      setError(
        httpStatus(ex) === 502 ? t("recruiter.email.mailDown") : apiErrorMessage(ex, t("recruiter.email.failed")),
      ),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!selected || !subject.trim() || isRichTextEmpty(bodyHtml)) {
      setError(t("emailInbox.composeRequired"));
      return;
    }
    const cc = parseCc(ccText);
    if (cc.invalid !== undefined) {
      setError(t("emailInbox.ccInvalid", { address: cc.invalid }));
      return;
    }
    if (cc.tooMany) {
      setError(t("emailInbox.ccTooMany"));
      return;
    }
    const input: ApplicationEmailInput = {
      subject: subject.trim(),
      body: plain,
      bodyHtml: sanitizeRichText(bodyHtml),
      ...(cc.addresses.length > 0 ? { cc: cc.addresses } : {}),
    };
    send.mutate({ id: selected.id, input });
  }

  return (
    <Modal
      open={open}
      title={t("emailInbox.composeTitle")}
      lead={t("emailInbox.composeLead")}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={send.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="inbox-compose-form" icon="send" loading={send.isPending} disabled={!selected}>
            {t("recruiter.email.send")}
          </Button>
        </>
      }
    >
      <form id="inbox-compose-form" className="jp-modal-form" onSubmit={onSubmit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        {jobs.isError && <Alert tone="error">{apiErrorMessage(jobs.error, t("recruiter.candidates.loadWhat"))}</Alert>}
        {applicants.isError && (
          <Alert tone="error">{apiErrorMessage(applicants.error, t("recruiter.candidates.loadWhat"))}</Alert>
        )}

        <div className="jp-form-row jp-form-row--2">
          <Field id="inbox-compose-job" label={t("emailInbox.composeJob")} required>
            <select
              id="inbox-compose-job"
              className="jp-input"
              value={jobId}
              disabled={jobs.isPending || jobList.length === 0}
              onChange={(event) => {
                setJobId(event.target.value);
                setApplicationId("");
              }}
            >
              {jobList.length === 0 && <option value="">{t("recruiter.candidates.loadingJobs")}</option>}
              {jobList.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}
                </option>
              ))}
            </select>
          </Field>
          <Field
            id="inbox-compose-applicant"
            label={t("emailInbox.composeApplicant")}
            required
            hint={
              applicants.isPending
                ? t("emailInbox.composeLoadingApplicants")
                : !applicants.isPending && withEmail.length === 0
                  ? t("emailInbox.composeNoApplicants")
                  : selected
                    ? selected.applicantEmail
                    : undefined
            }
          >
            <select
              id="inbox-compose-applicant"
              className="jp-input"
              value={selected?.id ?? ""}
              disabled={applicants.isPending || withEmail.length === 0}
              onChange={(event) => setApplicationId(event.target.value)}
            >
              {withEmail.length === 0 && <option value="">{t("emailInbox.composePickApplicant")}</option>}
              {withEmail.map((application) => (
                <option key={application.id} value={application.id}>
                  {application.applicantName || application.applicantEmail}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field id="inbox-compose-template" label={t("recruiter.email.template")} optional>
          <select
            id="inbox-compose-template"
            className="jp-input"
            value={templateId}
            onChange={(event) => pickTemplate(event.target.value)}
          >
            <option value="">{t("recruiter.email.noTemplate")}</option>
            {(templates.data ?? []).map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </Field>

        <Field id="inbox-compose-subject" label={t("recruiter.email.subject")} required>
          <Input
            id="inbox-compose-subject"
            value={subject}
            maxLength={SUBJECT_MAX}
            onChange={(event) => setSubject(event.target.value)}
          />
        </Field>

        <Field id="inbox-compose-cc" label={t("emailInbox.cc")} hint={t("emailInbox.ccHint")} optional>
          <Input
            id="inbox-compose-cc"
            value={ccText}
            placeholder={t("emailInbox.ccPlaceholder")}
            autoComplete="off"
            onChange={(event) => setCcText(event.target.value)}
          />
        </Field>

        <Field
          id="inbox-compose-body"
          label={t("recruiter.email.body")}
          required
          hint={t("recruiter.email.counter", {
            length: plain.length.toLocaleString("vi-VN"),
            max: BODY_MAX.toLocaleString("vi-VN"),
          })}
        >
          <RichTextEditor
            id="inbox-compose-body"
            label={t("recruiter.email.body")}
            value={bodyHtml}
            onChange={(html) => setBodyHtml(html)}
            placeholder={t("richText.paragraph")}
            minHeight={200}
          />
        </Field>

        <p className="jp-muted jp-modal-note">
          {t("recruiter.email.placeholders")}{" "}
          {PLACEHOLDERS.map((placeholder) => (
            <code key={placeholder} className="jp-code">
              {placeholder}
            </code>
          ))}
        </p>
      </form>
    </Modal>
  );
}

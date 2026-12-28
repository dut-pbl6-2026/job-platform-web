import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Field, Input, Modal } from "../components/ui";
import { RichTextEditor } from "../components/RichTextEditor";
import { isValidEmail } from "../lib/cc";
import { inviteCandidate, type CandidateInviteInput } from "../lib/engagementApi";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { newIdempotencyKey } from "../lib/idempotency";
import { isRichTextEmpty, richTextToPlain, sanitizeRichText } from "../lib/richText";
import { showToast } from "../lib/toastBus";

const SUBJECT_MAX = 200;
const NAME_MAX = 200;

/**
 * "Thêm ứng viên": invites someone who has not applied yet to apply for a job of the caller's
 * company. The candidate receives a rich-text email built here (placeholders resolved by the
 * server) with a link to the public job page; no application is created until they apply.
 */
export function CandidateInviteDialog({
  open,
  jobs,
  defaultJobId,
  onClose,
}: {
  open: boolean;
  jobs: { id: string; title: string }[];
  defaultJobId?: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [jobId, setJobId] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [messageHtml, setMessageHtml] = useState("");
  const [error, setError] = useState<string | null>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: open is the reset trigger.
  useEffect(() => {
    if (!open) return;
    setJobId(defaultJobId && jobs.some((job) => job.id === defaultJobId) ? defaultJobId : (jobs[0]?.id ?? ""));
    setEmail("");
    setName("");
    setSubject(t("recruiter.candidates.addDefaultSubject"));
    setMessageHtml(sanitizeRichText(t("recruiter.candidates.addDefaultMessage")));
    setError(null);
  }, [open, defaultJobId]);

  const draft = useRef({ signature: "", key: "" });
  const send = useMutation({
    mutationFn: (input: CandidateInviteInput) => {
      const signature = JSON.stringify([jobId, input]);
      if (draft.current.signature !== signature) draft.current = { signature, key: newIdempotencyKey() };
      return inviteCandidate(jobId, input, draft.current.key);
    },
    onSuccess: (result) => {
      draft.current = { signature: "", key: "" };
      showToast({
        kind: "success",
        title: t("recruiter.candidates.addSent", { email: result.recipient || email.trim() }),
      });
      onClose();
    },
    onError: (ex: unknown) =>
      setError(
        httpStatus(ex) === 502
          ? t("recruiter.email.mailDown")
          : apiErrorMessage(ex, t("recruiter.candidates.addFailed")),
      ),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!jobId) {
      setError(t("recruiter.candidates.addJobRequired"));
      return;
    }
    if (!isValidEmail(email)) {
      setError(t("recruiter.candidates.addInvalidEmail"));
      return;
    }
    if (!subject.trim() || isRichTextEmpty(messageHtml)) {
      setError(t("recruiter.candidates.addRequired"));
      return;
    }
    const input: CandidateInviteInput = {
      email: email.trim(),
      subject: subject.trim(),
      message: richTextToPlain(messageHtml).trim(),
      messageHtml: sanitizeRichText(messageHtml),
      ...(name.trim() ? { name: name.trim() } : {}),
    };
    send.mutate(input);
  }

  return (
    <Modal
      open={open}
      title={t("recruiter.candidates.addTitle")}
      lead={t("recruiter.candidates.addLead")}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={send.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="candidate-invite-form" icon="send" loading={send.isPending}>
            {t("recruiter.candidates.addSend")}
          </Button>
        </>
      }
    >
      <form id="candidate-invite-form" className="jp-modal-form" onSubmit={onSubmit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}

        <div className="jp-form-row jp-form-row--2">
          <Field id="invite-job" label={t("recruiter.candidates.addJob")} required>
            <select
              id="invite-job"
              className="jp-input"
              value={jobId}
              disabled={jobs.length === 0}
              onChange={(event) => setJobId(event.target.value)}
            >
              {jobs.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title}
                </option>
              ))}
            </select>
          </Field>
          <Field id="invite-email" label={t("recruiter.candidates.addEmail")} required>
            <Input
              id="invite-email"
              type="email"
              value={email}
              autoComplete="off"
              placeholder="candidate@example.com"
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
        </div>

        <div className="jp-form-row jp-form-row--2">
          <Field id="invite-name" label={t("recruiter.candidates.addName")} optional>
            <Input
              id="invite-name"
              value={name}
              maxLength={NAME_MAX}
              placeholder={t("recruiter.candidates.addNamePlaceholder")}
              onChange={(event) => setName(event.target.value)}
            />
          </Field>
          <Field id="invite-subject" label={t("recruiter.candidates.addSubject")} required>
            <Input
              id="invite-subject"
              value={subject}
              maxLength={SUBJECT_MAX}
              onChange={(event) => setSubject(event.target.value)}
            />
          </Field>
        </div>

        <Field id="invite-message" label={t("recruiter.candidates.addMessage")} required>
          <RichTextEditor
            id="invite-message"
            label={t("recruiter.candidates.addMessage")}
            value={messageHtml}
            onChange={(html) => setMessageHtml(html)}
            placeholder={t("richText.paragraph")}
            minHeight={180}
          />
        </Field>

        <p className="jp-muted jp-modal-note">
          {t("recruiter.email.placeholders")}{" "}
          {["{{candidate_name}}", "{{job_title}}", "{{company_name}}", "{{recruiter_name}}"].map((placeholder) => (
            <code key={placeholder} className="jp-code">
              {placeholder}
            </code>
          ))}
        </p>
      </form>
    </Modal>
  );
}

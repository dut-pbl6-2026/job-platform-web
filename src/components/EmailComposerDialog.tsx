import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, Button, Field, Input, Modal } from "../components/ui";
import { RichTextEditor } from "../components/RichTextEditor";
import { parseCc } from "../lib/cc";
import { fetchEmailTemplates, sendApplicationEmail, type ApplicationEmailInput } from "../lib/engagementApi";
import { apiErrorMessage, httpStatus } from "../lib/http";
import { newIdempotencyKey } from "../lib/idempotency";
import { isRichTextEmpty, richTextToPlain, sanitizeRichText, templateToRichHtml } from "../lib/richText";
import type { Application } from "../types/application";

const SUBJECT_MAX = 200;
const BODY_MAX = 8000;
const PLACEHOLDERS = ["{{candidate_name}}", "{{job_title}}", "{{recruiter_name}}"];

/**
 * Composes one email to the applicant. A saved template fills the subject and body (rich text or
 * legacy plain text), placeholders are resolved by the server, and the candidate's address is
 * read-only (it comes from the application); extra recipients go in Cc.
 */
export function EmailComposerDialog({
  open,
  application,
  onClose,
  onSent,
}: {
  open: boolean;
  application: Application | null;
  onClose: () => void;
  onSent: (threadId: string | null) => void;
}) {
  const { t } = useTranslation();
  const [templateId, setTemplateId] = useState("");
  const [subject, setSubject] = useState("");
  const [bodyHtml, setBodyHtml] = useState("");
  const [ccText, setCcText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const templates = useQuery({
    queryKey: ["email-templates"],
    queryFn: fetchEmailTemplates,
    enabled: open,
    staleTime: 60_000,
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: open and the application are the reset triggers.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setTemplateId("");
    setSubject("");
    setBodyHtml("");
    setCcText("");
  }, [open, application?.id]);

  function pickTemplate(id: string) {
    setTemplateId(id);
    const found = (templates.data ?? []).find((template) => template.id === id);
    if (!found) return;
    setSubject(found.subject);
    setBodyHtml(templateToRichHtml(found.body));
  }

  // One key per distinct message: retrying the same one must not send it twice.
  const draft = useRef({ signature: "", key: "" });

  const plain = richTextToPlain(bodyHtml);

  const send = useMutation({
    mutationFn: (input: ApplicationEmailInput) => {
      const signature = JSON.stringify([application!.id, input]);
      if (draft.current.signature !== signature) draft.current = { signature, key: newIdempotencyKey() };
      return sendApplicationEmail(application!.id, input, draft.current.key);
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
    if (!subject.trim() || isRichTextEmpty(bodyHtml)) {
      setError(t("recruiter.email.required"));
      return;
    }
    const cc = parseCc(ccText);
    if (cc.invalid !== undefined) {
      setError(t("recruiter.email.ccInvalid", { address: cc.invalid }));
      return;
    }
    if (cc.tooMany) {
      setError(t("recruiter.email.ccTooMany"));
      return;
    }
    const input: ApplicationEmailInput = {
      subject: subject.trim(),
      body: plain,
      bodyHtml: sanitizeRichText(bodyHtml),
      ...(cc.addresses.length > 0 ? { cc: cc.addresses } : {}),
    };
    send.mutate(input);
  }

  return (
    <Modal
      open={open}
      title={t("recruiter.email.title")}
      lead={
        application
          ? t("recruiter.email.lead", {
              name: application.applicantName || t("recruiter.candidates.anonymous"),
              email: application.applicantEmail || "—",
            })
          : undefined
      }
      size="lg"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={send.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="email-form" icon="send" loading={send.isPending}>
            {t("recruiter.email.send")}
          </Button>
        </>
      }
    >
      <form id="email-form" className="jp-modal-form" onSubmit={onSubmit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        {!application?.applicantEmail && <Alert tone="warning">{t("recruiter.email.noEmail")}</Alert>}

        <Field id="email-template" label={t("recruiter.email.template")} optional>
          <select
            id="email-template"
            className="jp-input"
            value={templateId}
            onChange={(e) => pickTemplate(e.target.value)}
          >
            <option value="">{t("recruiter.email.noTemplate")}</option>
            {(templates.data ?? []).map((template) => (
              <option key={template.id} value={template.id}>
                {template.name}
              </option>
            ))}
          </select>
        </Field>

        <Field id="email-subject" label={t("recruiter.email.subject")} required>
          <Input
            id="email-subject"
            value={subject}
            maxLength={SUBJECT_MAX}
            onChange={(e) => setSubject(e.target.value)}
          />
        </Field>

        <Field id="email-cc" label={t("recruiter.email.cc")} hint={t("recruiter.email.ccHint")} optional>
          <Input
            id="email-cc"
            value={ccText}
            placeholder={t("recruiter.email.ccPlaceholder")}
            autoComplete="off"
            onChange={(e) => setCcText(e.target.value)}
          />
        </Field>

        <Field
          id="email-body"
          label={t("recruiter.email.body")}
          required
          hint={t("recruiter.email.counter", {
            length: plain.length.toLocaleString("vi-VN"),
            max: BODY_MAX.toLocaleString("vi-VN"),
          })}
        >
          <RichTextEditor
            id="email-body"
            label={t("recruiter.email.body")}
            value={bodyHtml}
            onChange={(html) => setBodyHtml(html)}
            placeholder={t("richText.paragraph")}
            minHeight={220}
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

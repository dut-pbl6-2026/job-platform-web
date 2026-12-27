import { useEffect, useState, type FormEvent, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Field, Input, Modal, Textarea } from "../components/ui";
import { apiErrorCode, apiErrorMessage, hasFieldError, httpStatus } from "../lib/http";
import { localDateTimeToUtcIso } from "../lib/dates";
import { interviewTimeProblem, type InterviewTimeProblem } from "../lib/interviewTime";
import { newIdempotencyKey } from "../lib/idempotency";
import { createInterview, type InterviewMutation, type InterviewMode } from "../lib/engagementApi";
import type { Application } from "../types/application";
import { showToast } from "../lib/toastBus";

const DURATIONS = [30, 45, 60, 90, 120];
// app-svc's limits.
const LOCATION_MAX = 300;
const NOTES_MAX = 2000;

/** yyyy-mm-dd in the browser's own zone; toISOString would give the UTC date, a day behind after midnight in Vietnam. */
function localDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function defaultDate(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return localDate(date);
}

/**
 * Schedules one interview and asks app-svc to email the invite with its .ics file. A failure to send
 * is reported separately: the interview is still saved and can be shown on the calendar.
 */
export function InterviewDialog({
  open,
  application,
  onClose,
  onCreated,
}: {
  open: boolean;
  application: Application | null;
  onClose: () => void;
  onCreated: (result: InterviewMutation) => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("09:00");
  const [duration, setDuration] = useState("45");
  const [mode, setMode] = useState<InterviewMode>("online");
  const [location, setLocation] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [timeProblem, setTimeProblem] = useState<InterviewTimeProblem | null>(null);
  const [locationTooLong, setLocationTooLong] = useState(false);

  // A different applicant gets a clean form; the dialog stays mounted for the focus handling.
  // biome-ignore lint/correctness/useExhaustiveDependencies: open and the application are the reset triggers.
  useEffect(() => {
    if (!open) return;
    setError(null);
    setTimeProblem(null);
    setLocationTooLong(false);
    setDate(defaultDate());
    setTime("09:00");
    setDuration("45");
    setMode("online");
    setLocation("");
    setNotes("");
  }, [open, application?.id]);

  // One key per distinct request: retrying the same interview must not create it twice.
  const draft = useRef({ signature: "", key: "" });
  function keyFor(signature: string) {
    if (draft.current.signature !== signature) draft.current = { signature, key: newIdempotencyKey() };
    return draft.current.key;
  }

  const create = useMutation({
    mutationFn: () => {
      const input = {
        applicationId: application!.id,
        startsAtUtc: localDateTimeToUtcIso(date, time),
        durationMinutes: Number(duration),
        mode,
        location: location.trim() || null,
        notes: notes.trim() || null,
        // The invite always carries the .ics file; the API sends it after saving.
        sendInvite: true,
      };
      return createInterview(input, keyFor(JSON.stringify(input)));
    },
    onSuccess: (result) => {
      showToast({
        title: result.inviteSent ? t("recruiter.interview.sent") : t("recruiter.interview.savedNoMail"),
        kind: result.inviteSent ? "success" : "warning",
        href: result.threadId ? `/inbox?thread=${result.threadId}` : undefined,
      });
      onCreated(result);
      onClose();
    },
    onError: (ex: unknown) => {
      // app-svc's 409 codes: the English message is not shown.
      const code = apiErrorCode(ex);
      if (code === "INTERVIEW_ALREADY_SCHEDULED") setError(t("recruiter.interview.alreadyScheduled"));
      else if (code === "APPLICATION_NOT_INTERVIEWABLE") setError(t("recruiter.interview.notInterviewable"));
      else if (hasFieldError(ex, "startsAtUtc")) setError(t("interviews.timeRefused"));
      else if (httpStatus(ex) === 502) setError(t("recruiter.email.mailDown"));
      else setError(apiErrorMessage(ex, t("recruiter.interview.failed")));
    },
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!application) return;
    const problem = interviewTimeProblem(date, time);
    setTimeProblem(problem);
    if (problem) {
      document.getElementById(`interview-${problem.field}`)?.focus();
      return;
    }
    // Reported, not cut by maxLength: a pasted link without its end does not open.
    if (location.trim().length > LOCATION_MAX) {
      setLocationTooLong(true);
      document.getElementById("interview-location")?.focus();
      return;
    }
    create.mutate();
  }

  return (
    <Modal
      open={open}
      title={t("recruiter.interview.title")}
      lead={
        application
          ? t("recruiter.interview.lead", {
              name: application.applicantName || application.applicantEmail || t("recruiter.candidates.anonymous"),
            })
          : undefined
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={create.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="interview-form" icon="calendar" loading={create.isPending}>
            {t("recruiter.interview.schedule")}
          </Button>
        </>
      }
    >
      <form id="interview-form" className="jp-modal-form" onSubmit={onSubmit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        {application && !application.applicantEmail && <Alert tone="warning">{t("recruiter.interview.noEmail")}</Alert>}

        <div className="jp-form-row">
          <Field
            id="interview-date"
            label={t("recruiter.interview.date")}
            required
            error={timeProblem?.field === "date" ? t(timeProblem.key) : undefined}
          >
            <Input
              id="interview-date"
              type="date"
              value={date}
              min={localDate(new Date())}
              onChange={(e) => {
                setDate(e.target.value);
                setTimeProblem(null);
              }}
            />
          </Field>
          <Field
            id="interview-time"
            label={t("recruiter.interview.time")}
            required
            error={timeProblem?.field === "time" ? t(timeProblem.key) : undefined}
          >
            <Input
              id="interview-time"
              type="time"
              value={time}
              onChange={(e) => {
                setTime(e.target.value);
                setTimeProblem(null);
              }}
            />
          </Field>
          <Field id="interview-duration" label={t("recruiter.interview.duration")} required>
            <select
              id="interview-duration"
              className="jp-input"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            >
              {DURATIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t("recruiter.interview.minutes", { count: minutes })}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field id="interview-mode" label={t("recruiter.interview.mode")} required>
          <select
            id="interview-mode"
            className="jp-input"
            value={mode}
            onChange={(e) => setMode(e.target.value as InterviewMode)}
          >
            <option value="online">{t("recruiter.interview.modeOnline")}</option>
            <option value="onsite">{t("recruiter.interview.modeOnsite")}</option>
            <option value="phone">{t("recruiter.interview.modePhone")}</option>
          </select>
        </Field>

        <Field
          id="interview-location"
          label={mode === "online" ? t("recruiter.interview.link") : t("recruiter.interview.location")}
          hint={mode === "online" ? t("recruiter.interview.linkHint") : undefined}
          error={locationTooLong ? t("recruiter.interview.locationTooLong", { max: LOCATION_MAX }) : undefined}
        >
          <Input
            id="interview-location"
            value={location}
            placeholder={mode === "online" ? "https://meet.google.com/…" : t("recruiter.interview.locationPlaceholder")}
            onChange={(e) => {
              setLocation(e.target.value);
              setLocationTooLong(false);
            }}
          />
        </Field>

        <Field id="interview-notes" label={t("recruiter.interview.notes")} optional>
          <Textarea
            id="interview-notes"
            rows={3}
            maxLength={NOTES_MAX}
            value={notes}
            placeholder={t("recruiter.interview.notesPlaceholder")}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

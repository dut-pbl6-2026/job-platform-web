import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Field, Input, Modal } from "../components/ui";
import { apiErrorMessage } from "../lib/http";
import { rescheduleInterview, type Interview, type InterviewMutation } from "../lib/engagementApi";

const DURATIONS = [30, 45, 60, 90, 120];

const pad = (n: number) => String(n).padStart(2, "0");

/** The date input's value in the browser's own zone (toISOString would give the UTC date). */
function localDate(value: Date): string {
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

function localTime(value: Date): string {
  return `${pad(value.getHours())}:${pad(value.getMinutes())}`;
}

function toUtcIso(date: string, time: string): string {
  const local = new Date(`${date}T${time}:00`);
  return Number.isNaN(local.getTime()) ? "" : local.toISOString();
}

/**
 * Moves a scheduled interview to a new time. app-svc keeps the calendar UID, raises the .ics SEQUENCE
 * and mails the candidate a change notice, so the calendar entry moves instead of doubling.
 */
export function RescheduleInterviewDialog({
  interview,
  onClose,
  onSaved,
}: {
  interview: Interview | null;
  onClose: () => void;
  onSaved: (result: InterviewMutation) => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState("45");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!interview) return;
    const start = new Date(interview.startsAtUtc);
    setDate(localDate(start));
    setTime(localTime(start));
    setDuration(String(interview.durationMinutes));
    setError(null);
  }, [interview]);

  const save = useMutation({
    mutationFn: () =>
      rescheduleInterview(interview!.id, {
        startsAtUtc: toUtcIso(date, time),
        durationMinutes: Number(duration),
        sendUpdate: true,
      }),
    onSuccess: (result) => {
      onSaved(result);
      onClose();
    },
    onError: (ex: unknown) => setError(apiErrorMessage(ex, t("recruiter.interview.rescheduleFailed"))),
  });

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!interview || !toUtcIso(date, time)) {
      setError(t("recruiter.interview.invalidTime"));
      return;
    }
    save.mutate();
  }

  const durations =
    interview && !DURATIONS.includes(interview.durationMinutes)
      ? [...DURATIONS, interview.durationMinutes].sort((a, b) => a - b)
      : DURATIONS;

  return (
    <Modal
      open={Boolean(interview)}
      title={t("recruiter.interview.rescheduleTitle")}
      lead={
        interview
          ? t("recruiter.interview.rescheduleLead", {
              job: interview.jobTitle,
              name: interview.applicantName || interview.applicantEmail,
            })
          : undefined
      }
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={save.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="reschedule-form" icon="send" loading={save.isPending}>
            {t("recruiter.interview.rescheduleConfirm")}
          </Button>
        </>
      }
    >
      <form id="reschedule-form" className="jp-modal-form" onSubmit={onSubmit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}
        <div className="jp-form-row">
          <Field id="reschedule-date" label={t("recruiter.interview.date")} required>
            <Input
              id="reschedule-date"
              type="date"
              value={date}
              min={localDate(new Date())}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          <Field id="reschedule-time" label={t("recruiter.interview.time")} required>
            <Input id="reschedule-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
          </Field>
          <Field id="reschedule-duration" label={t("recruiter.interview.duration")} required>
            <select
              id="reschedule-duration"
              className="jp-input"
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
            >
              {durations.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t("recruiter.interview.minutes", { count: minutes })}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <p className="jp-muted jp-modal-note">{t("recruiter.interview.rescheduleNote")}</p>
      </form>
    </Modal>
  );
}

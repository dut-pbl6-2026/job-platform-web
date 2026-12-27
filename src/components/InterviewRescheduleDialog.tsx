import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useMutation } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Field, Input, Modal } from "./ui";
import { localDateTimeToUtcIso } from "../lib/dates";
import { apiErrorCode, apiErrorMessage, hasFieldError } from "../lib/http";
import { interviewTimeProblem, type InterviewTimeProblem } from "../lib/interviewTime";
import { rescheduleInterview, type Interview } from "../lib/engagementApi";
import { showToast } from "../lib/toastBus";

const DURATIONS = [30, 45, 60, 90, 120];

/** yyyy-mm-dd of today in the browser's own zone, the earliest date the picker offers. */
function today(): string {
  return parts(new Date().toISOString()).date;
}

function parts(iso: string): { date: string; time: string } {
  const value = new Date(iso);
  const date = `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  const time = `${String(value.getHours()).padStart(2, "0")}:${String(value.getMinutes()).padStart(2, "0")}`;
  return { date, time };
}

export function InterviewRescheduleDialog({
  interview,
  onClose,
  onDone,
}: {
  interview: Interview | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [duration, setDuration] = useState("45");
  const [sendUpdate, setSendUpdate] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [timeProblem, setTimeProblem] = useState<InterviewTimeProblem | null>(null);

  useEffect(() => {
    if (!interview) return;
    const { date: nextDate, time: nextTime } = parts(interview.startsAtUtc);
    setDate(nextDate);
    setTime(nextTime);
    setDuration(String(interview.durationMinutes));
    setSendUpdate(true);
    setError(null);
    setTimeProblem(null);
  }, [interview]);

  const reschedule = useMutation({
    mutationFn: () =>
      rescheduleInterview(interview!.id, {
        startsAtUtc: localDateTimeToUtcIso(date, time),
        durationMinutes: Number(duration),
        sendUpdate,
      }),
    onSuccess: (result) => {
      showToast({
        title: result.inviteSent ? t("interviews.rescheduled") : t("interviews.rescheduledNoMail"),
        kind: result.inviteSent ? "success" : "warning",
      });
      onDone();
      onClose();
    },
    onError: (e: unknown) => {
      if (apiErrorCode(e) === "INTERVIEW_ALREADY_SCHEDULED") setError(t("recruiter.interview.alreadyScheduled"));
      else if (hasFieldError(e, "startsAtUtc")) setError(t("interviews.timeRefused"));
      else setError(apiErrorMessage(e, t("interviews.rescheduleFailed")));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!interview) return;
    const problem = interviewTimeProblem(date, time);
    setTimeProblem(problem);
    if (problem) {
      document.getElementById(`reschedule-${problem.field}`)?.focus();
      return;
    }
    reschedule.mutate();
  }

  // An interview booked with another length keeps it unless the recruiter picks a new one.
  const durations =
    interview && !DURATIONS.includes(interview.durationMinutes)
      ? [...DURATIONS, interview.durationMinutes].sort((a, b) => a - b)
      : DURATIONS;

  return (
    <Modal
      open={interview !== null}
      title={t("interviews.rescheduleTitle")}
      lead={interview ? t("interviews.rescheduleLead", { job: interview.jobTitle }) : undefined}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" type="button" onClick={onClose} disabled={reschedule.isPending}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form="reschedule-form" icon="calendar" loading={reschedule.isPending}>
            {t("interviews.rescheduleSubmit")}
          </Button>
        </>
      }
    >
      <form id="reschedule-form" className="jp-modal-form" onSubmit={submit} noValidate>
        {error && <Alert tone="error">{error}</Alert>}

        <div className="jp-form-row">
          <Field
            id="reschedule-date"
            label={t("interviews.rescheduleDate")}
            required
            error={timeProblem?.field === "date" ? t(timeProblem.key) : undefined}
          >
            <Input
              id="reschedule-date"
              type="date"
              value={date}
              min={today()}
              onChange={(event) => {
                setDate(event.target.value);
                setTimeProblem(null);
              }}
            />
          </Field>
          <Field
            id="reschedule-time"
            label={t("interviews.rescheduleTime")}
            required
            error={timeProblem?.field === "time" ? t(timeProblem.key) : undefined}
          >
            <Input
              id="reschedule-time"
              type="time"
              value={time}
              onChange={(event) => {
                setTime(event.target.value);
                setTimeProblem(null);
              }}
            />
          </Field>
          <Field id="reschedule-duration" label={t("interviews.rescheduleDuration")} required>
            <select
              id="reschedule-duration"
              className="jp-input"
              value={duration}
              onChange={(event) => setDuration(event.target.value)}
            >
              {durations.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {t("interviews.minutes", { count: minutes })}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Checkbox
          label={t("interviews.rescheduleSend")}
          checked={sendUpdate}
          onChange={(event) => setSendUpdate(event.target.checked)}
        />
      </form>
    </Modal>
  );
}

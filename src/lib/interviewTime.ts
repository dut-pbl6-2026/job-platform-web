import { localDateTimeToUtcIso } from "./dates";

/** What is wrong with a chosen interview time: the field to correct and the copy for it. */
export interface InterviewTimeProblem {
  field: "date" | "time";
  key: "interviews.invalidTime" | "interviews.pastDate" | "interviews.pastTime" | "interviews.tooFar";
}

/** app-svc books at most this far ahead (EngagementEndpoints.ValidateSchedule). */
const MAX_YEARS_AHEAD = 2;

/** Checks a date and time in the browser's own zone. Null when the interview can be booked. */
export function interviewTimeProblem(date: string, time: string): InterviewTimeProblem | null {
  const iso = localDateTimeToUtcIso(date, time);
  if (!iso) return { field: localDateTimeToUtcIso(date, "00:00") ? "time" : "date", key: "interviews.invalidTime" };

  const start = new Date(iso);
  const now = new Date();
  if (start <= now) {
    const today = start.toDateString() === now.toDateString();
    return today ? { field: "time", key: "interviews.pastTime" } : { field: "date", key: "interviews.pastDate" };
  }

  const latest = new Date(now);
  latest.setFullYear(latest.getFullYear() + MAX_YEARS_AHEAD);
  return start > latest ? { field: "date", key: "interviews.tooFar" } : null;
}

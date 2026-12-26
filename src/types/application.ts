import i18n from "../i18n";
/** `cancelled` is set by app-svc only, when the job is deleted while the application is still open. */
export type ApplicationStatus = "pending" | "reviewed" | "shortlisted" | "accepted" | "rejected" | "cancelled";

export interface StatusHistoryEntry {
  id: string;
  applicationId: string;
  status: ApplicationStatus;
  note?: string | null;
  changedBy?: string | null;
  changedAt: string;
}

import type { ResumeScore } from "./resumeScore";

export interface Application {
  id: string;
  jobId: string;
  jobTitle?: string;
  companyName?: string;
  location?: string;
  applicantId: string;
  /** Snapshot from the access token when the application was submitted; null on older rows. */
  applicantName?: string | null;
  applicantEmail?: string | null;
  coverLetter?: string | null;
  cvUrl?: string | null;
  cvFileName?: string | null;
  status: ApplicationStatus;
  recruiterNotes?: string | null;
  score?: number | null;
  /** Only present on the recruiter detail response: the ai-svc report behind the score. */
  scoreDetail?: ResumeScore | null;
  scoringStatus?: string | null;
  createdAt: string;
  updatedAt: string;
  statusHistory?: StatusHistoryEntry[];
  /** Recruiter responses only: where the applicant sits in the job's own pipeline. */
  pipelineStageId?: string | null;
}

export interface PaginatedApplications {
  items: Application[];
  total: number;
  page: number;
  size: number;
  totalPages: number;
}

/** The recruiter workflow, in order: filters, pipeline columns and charts. `cancelled` is not a step in it. */
export const APPLICATION_STATUSES: ApplicationStatus[] = ["pending", "reviewed", "shortlisted", "accepted", "rejected"];

/** Every status app-svc can return. */
export const KNOWN_APPLICATION_STATUSES: ApplicationStatus[] = [...APPLICATION_STATUSES, "cancelled"];

/** app-svc invites only applications still in the recruiter's hands (APPLICATION_NOT_INTERVIEWABLE otherwise). */
export function canScheduleInterview(status: ApplicationStatus): boolean {
  return status === "pending" || status === "reviewed" || status === "shortlisted";
}

// Getters, not values: each label is read through i18n when it is used, so the callers below
// (and the recruiter and admin screens) keep their `STATUS_LABEL[status]` form unchanged.
export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  get pending() {
    return i18n.t("applications.status.pending");
  },
  get reviewed() {
    return i18n.t("applications.status.reviewed");
  },
  get shortlisted() {
    return i18n.t("applications.status.shortlisted");
  },
  get accepted() {
    return i18n.t("applications.status.accepted");
  },
  get rejected() {
    return i18n.t("applications.status.rejected");
  },
  get cancelled() {
    return i18n.t("applications.status.cancelled");
  },
};

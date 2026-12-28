import { api } from "./api";
import { pickNum, pickStr, unwrap } from "./http";

/** Recruiter-saved email template. Private to the recruiter who created it. */
export type EmailTemplate = {
  id: string;
  name: string;
  subject: string;
  body: string;
  createdAt: string;
  updatedAt: string;
};

export type EmailTemplateInput = {
  name: string;
  subject: string;
  body: string;
};

function normalizeTemplate(raw: unknown): EmailTemplate {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    id: pickStr(o, "id") ?? "",
    name: pickStr(o, "name") ?? "",
    subject: pickStr(o, "subject") ?? "",
    body: pickStr(o, "body") ?? "",
    createdAt: pickStr(o, "createdAt", "created_at") ?? new Date().toISOString(),
    updatedAt: pickStr(o, "updatedAt", "updated_at") ?? new Date().toISOString(),
  };
}

export async function fetchEmailTemplates(): Promise<EmailTemplate[]> {
  const { data } = await api.get("/email-templates");
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return list.map(normalizeTemplate);
}

export async function createEmailTemplate(input: EmailTemplateInput): Promise<EmailTemplate> {
  const { data } = await api.post("/email-templates", input);
  return normalizeTemplate(unwrap(data));
}

export async function updateEmailTemplate(id: string, input: EmailTemplateInput): Promise<EmailTemplate> {
  const { data } = await api.put(`/email-templates/${encodeURIComponent(id)}`, input);
  return normalizeTemplate(unwrap(data));
}

export async function deleteEmailTemplate(id: string): Promise<void> {
  await api.delete(`/email-templates/${encodeURIComponent(id)}`);
}

/**
 * POST /api/applications/{id}/email. The backend resolves {{candidate_name}}, {{job_title}} and
 * {{recruiter_name}} in both subject and body before sending.
 */
export type ApplicationEmailInput = {
  subject: string;
  /** Plain-text part (derived from bodyHtml when the editor is used). */
  body: string;
  /** Sanitized rich-text body. */
  bodyHtml?: string;
  cc?: string[];
};

export async function sendApplicationEmail(
  applicationId: string,
  input: ApplicationEmailInput,
  idempotencyKey: string,
): Promise<{ recipient: string; threadId: string | null }> {
  const { data } = await api.post(`/applications/${encodeURIComponent(applicationId)}/email`, input, {
    headers: { "Idempotency-Key": idempotencyKey },
  });
  const o = (data ?? {}) as Record<string, unknown>;
  return {
    recipient: pickStr(o, "recipient") ?? "",
    threadId: pickStr(o, "emailThreadId", "threadId") ?? null,
  };
}

export type CandidateInviteInput = {
  email: string;
  name?: string;
  subject: string;
  message: string;
  messageHtml?: string;
};

/** Invites someone who has not applied yet to apply for a job of the caller's company. */
export async function inviteCandidate(
  jobId: string,
  input: CandidateInviteInput,
  idempotencyKey: string,
): Promise<{ sent: boolean; recipient: string }> {
  const { data } = await api.post(`/jobs/${encodeURIComponent(jobId)}/candidate-invites`, input, {
    headers: { "Idempotency-Key": idempotencyKey },
  });
  const o = (data ?? {}) as Record<string, unknown>;
  return { sent: o.sent === true, recipient: pickStr(o, "recipient") ?? "" };
}

export type InterviewMode = "online" | "onsite" | "phone";
export type InterviewStatus = "scheduled" | "cancelled";

export type Interview = {
  id: string;
  applicationId: string;
  jobId: string;
  jobTitle: string;
  companyId: string;
  applicantId: string;
  applicantName: string | null;
  applicantEmail: string;
  recruiterId: string;
  recruiterName: string | null;
  recruiterEmail: string;
  /** UTC instant, ISO string. */
  startsAtUtc: string;
  endsAtUtc: string;
  durationMinutes: number;
  mode: InterviewMode;
  location: string | null;
  notes: string | null;
  status: InterviewStatus;
  calendarUid: string;
  createdAt: string;
  /** When the latest invite or update reached the mail service; null if never sent or not recorded. */
  inviteSentAt: string | null;
  /** The latest invite or update could not be sent. False for interviews from before app-svc recorded it. */
  inviteFailed: boolean;
  /** Moves on every change, a cancellation included. Falls back to createdAt for older app-svc builds. */
  updatedAt: string;
};

function asMode(raw: unknown): InterviewMode {
  const value = String(raw ?? "online").toLowerCase();
  return value === "onsite" || value === "phone" ? value : "online";
}

function normalizeInterview(raw: unknown): Interview {
  const o = (raw ?? {}) as Record<string, unknown>;
  return {
    id: pickStr(o, "id") ?? "",
    applicationId: pickStr(o, "applicationId", "application_id") ?? "",
    jobId: pickStr(o, "jobId", "job_id") ?? "",
    jobTitle: pickStr(o, "jobTitle", "job_title") ?? "",
    companyId: pickStr(o, "companyId", "company_id") ?? "",
    applicantId: pickStr(o, "applicantId", "applicant_id") ?? "",
    applicantName: pickStr(o, "applicantName", "applicant_name") ?? null,
    applicantEmail: pickStr(o, "applicantEmail", "applicant_email") ?? "",
    recruiterId: pickStr(o, "recruiterId", "recruiter_id") ?? "",
    recruiterName: pickStr(o, "recruiterName", "recruiter_name") ?? null,
    recruiterEmail: pickStr(o, "recruiterEmail", "recruiter_email") ?? "",
    startsAtUtc: pickStr(o, "startsAtUtc", "starts_at_utc") ?? new Date().toISOString(),
    endsAtUtc: pickStr(o, "endsAtUtc", "ends_at_utc") ?? new Date().toISOString(),
    durationMinutes: pickNum(o, "durationMinutes", "duration_minutes") ?? 45,
    mode: asMode(o.mode),
    location: pickStr(o, "location") ?? null,
    notes: pickStr(o, "notes") ?? null,
    status: String(o.status ?? "scheduled").toLowerCase() === "cancelled" ? "cancelled" : "scheduled",
    calendarUid: pickStr(o, "calendarUid", "calendar_uid") ?? "",
    createdAt: pickStr(o, "createdAt", "created_at") ?? new Date().toISOString(),
    updatedAt:
      pickStr(o, "updatedAt", "updated_at") ?? pickStr(o, "createdAt", "created_at") ?? new Date().toISOString(),
    inviteSentAt: pickStr(o, "inviteSentAt", "invite_sent_at") ?? null,
    inviteFailed: Boolean(o.inviteFailed ?? o.invite_failed),
  };
}

export async function listInterviews(
  params: { from?: string; to?: string; jobId?: string } = {},
): Promise<Interview[]> {
  const { data } = await api.get("/interviews", {
    params: { from: params.from, to: params.to, jobId: params.jobId },
  });
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  return list.map(normalizeInterview);
}

export type CreateInterviewInput = {
  applicationId: string;
  /** ISO instant (UTC or with an offset); the backend stores UTC. */
  startsAtUtc: string;
  durationMinutes: number;
  mode: InterviewMode;
  location?: string | null;
  notes?: string | null;
  sendInvite: boolean;
};

export type InterviewMutation = {
  interview: Interview;
  inviteSent: boolean;
  inviteError: string | null;
  /** The inbox conversation the invite was sent in. */
  threadId: string | null;
};

function normalizeMutation(data: unknown): InterviewMutation {
  const o = (data ?? {}) as Record<string, unknown>;
  return {
    interview: normalizeInterview(o.interview),
    inviteSent: Boolean(o.inviteSent ?? o.invite_sent),
    inviteError: pickStr(o, "inviteError", "invite_error") ?? null,
    threadId: pickStr(o, "emailThreadId", "threadId") ?? null,
  };
}

export async function createInterview(input: CreateInterviewInput, idempotencyKey: string): Promise<InterviewMutation> {
  const { data } = await api.post("/interviews", input, { headers: { "Idempotency-Key": idempotencyKey } });
  return normalizeMutation(unwrap(data));
}

export async function rescheduleInterview(
  id: string,
  input: { startsAtUtc: string; durationMinutes: number; sendUpdate: boolean },
): Promise<InterviewMutation> {
  const { data } = await api.put(`/interviews/${encodeURIComponent(id)}`, input);
  return normalizeMutation(unwrap(data));
}

export async function cancelInterview(id: string, sendUpdate = true): Promise<InterviewMutation> {
  const { data } = await api.post(`/interviews/${encodeURIComponent(id)}/cancel`, { sendUpdate });
  return normalizeMutation(unwrap(data));
}

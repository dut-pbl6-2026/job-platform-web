import { api } from "./api";
import type { EmailPage, EmailReplyResult, EmailThread } from "../types/email";

/** notif-svc pages from 1; the UI pages from 0 and converts at this boundary. */
export async function fetchEmailThreads(page1: number, size: number): Promise<EmailPage> {
  const { data } = await api.get("/notifications/email/threads", { params: { page: page1, size } });
  return data as EmailPage;
}

export async function fetchEmailThread(id: string): Promise<EmailThread> {
  const { data } = await api.get(`/notifications/email/threads/${id}`);
  return data as EmailThread;
}

/**
 * The same idempotencyKey on a retry keeps the service from sending the reply twice. `html` is the
 * rich-text version of `text`; without it the service builds a plain paragraph.
 */
export async function replyToEmailThread(
  id: string,
  text: string,
  idempotencyKey: string,
  html?: string,
): Promise<EmailReplyResult> {
  const { data } = await api.post(`/notifications/email/threads/${id}/reply`, {
    text,
    idempotencyKey,
    html: html ?? null,
  });
  return data as EmailReplyResult;
}

/** Attachments need the bearer header, so they are fetched rather than linked. */
export async function fetchEmailAttachment(threadId: string, attachmentId: string): Promise<Blob> {
  const { data } = await api.get(`/notifications/email/threads/${threadId}/attachments/${attachmentId}`, {
    responseType: "blob",
  });
  return data as Blob;
}

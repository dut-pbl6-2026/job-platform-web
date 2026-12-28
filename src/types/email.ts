export interface EmailLastMessage {
  fromAddress: string;
  /** Friendly sender name for app-sent mail (e.g. the configured SMTP display name); null otherwise. */
  fromName?: string | null;
  toAddress: string;
  toAddresses?: string[];
  ccAddresses?: string[];
  body: string;
  sentAtUtc: string;
}

export interface EmailThreadSummary {
  id: string;
  applicationId: string;
  companyId?: string;
  subject: string;
  lastMessageAt: string;
  messageCount: number;
  lastMessage: EmailLastMessage | null;
}

export interface EmailPage {
  items: EmailThreadSummary[];
  total: number;
  page: number;
  size: number;
}

export interface EmailAttachment {
  id: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
}

export interface EmailMessage {
  id: string;
  direction: "Inbound" | "Outbound";
  fromAddress: string;
  /** Friendly sender name for app-sent mail (e.g. the configured SMTP display name); null otherwise. */
  fromName?: string | null;
  toAddress: string;
  toAddresses?: string[];
  ccAddresses?: string[];
  subject: string;
  /** Plain-text part; `[redacted]` once the retention policy has passed. */
  body: string;
  /** Rich-text part written in the editor; null for plain-only or redacted messages. */
  bodyHtml?: string | null;
  sentAtUtc: string;
  attachments: EmailAttachment[];
}

export interface EmailThread {
  id: string;
  applicationId: string;
  companyId?: string;
  subject: string;
  replyAlias: string;
  messages: EmailMessage[];
}

export interface EmailReplyResult {
  queued: number;
  messageId: string;
}

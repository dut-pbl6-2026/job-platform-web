export interface EmailLastMessage {
  fromAddress: string;
  toAddress: string;
  toAddresses?: string[];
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
  toAddress: string;
  toAddresses?: string[];
  subject: string;
  body: string;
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

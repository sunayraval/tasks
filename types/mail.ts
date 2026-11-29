export type MailProvider = "gmail" | "outlook";

export interface MailConnectionPublic {
  id: string;
  provider: MailProvider;
  email: string;
  displayName?: string;
  connectedAt: string;
  lastSyncedAt?: string;
  labelFilter?: string;
  active: boolean;
}

export interface MailConnectionRecord extends MailConnectionPublic {
  accessToken: string;
  refreshToken: string;
  expiresAt: number; // epoch ms
}

export interface MailMessageSummary {
  id: string;
  threadId?: string;
  provider: MailProvider;
  accountEmail: string;
  from: string;
  subject: string;
  snippet: string;
  date: string; // ISO string
  isUnread: boolean;
  labels?: string[];
  hasAttachments?: boolean;
}

export interface MailMessageDetail extends MailMessageSummary {
  to?: string;
  bodyText: string;
}

export interface MailExtractedActionItem {
  id: string;
  title: string;
  priority: "Urgent" | "High" | "Medium" | "Low";
  type: string;
  dueDate?: string | null;
  estimatedMinutes: number;
  notes: string;
  sourceSubject: string;
  sourceFrom: string;
  sourceProvider: MailProvider;
}

export interface MailSiftResult {
  summary: string;
  urgentCount: number;
  highlights: Array<{
    provider: MailProvider;
    from: string;
    subject: string;
    whyItMatters: string;
    urgency: "high" | "medium" | "low";
  }>;
  actionItems: MailExtractedActionItem[];
  scannedCount: number;
  skippedSensitiveCount: number;
  generatedAt: string;
}

export interface MailProviderConfigStatus {
  gmailConfigured: boolean;
  outlookConfigured: boolean;
}

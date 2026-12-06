import { MailMessageSummary } from "@/types/taskit";

export interface EmailActionTriage {
  badgeLabel: "Hidden Deadline" | "Course / Prof" | "Action Ask" | "Event Invite";
  suggestedTitle: string;
  dueDate: string | null;
  priority: "Urgent" | "High" | "Medium";
  estimatedMinutes: number;
  taskType: string;
  reason: string;
}

const MONTH_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

function toLocalYmd(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function extractIsoDateFromText(text: string): string | null {
  const now = new Date();

  const isoMatch = /\b(20\d{2}-\d{2}-\d{2})\b/.exec(text);
  if (isoMatch) return isoMatch[1];

  const monthMatch =
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t|tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/i.exec(
      text
    );
  if (monthMatch) {
    const mon = MONTH_MAP[monthMatch[1].toLowerCase()];
    const day = parseInt(monthMatch[2], 10);
    const yr = monthMatch[3] ? parseInt(monthMatch[3], 10) : now.getFullYear();
    if (mon !== undefined && day >= 1 && day <= 31) {
      const candidate = new Date(yr, mon, day);
      if (!monthMatch[3] && candidate.getTime() < now.getTime() - 14 * 86400000) {
        candidate.setFullYear(yr + 1);
      }
      return toLocalYmd(candidate);
    }
  }

  if (/\btomorrow\b/i.test(text)) {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    return toLocalYmd(d);
  }
  if (/\btonight\b|\btoday\b/i.test(text)) {
    return toLocalYmd(now);
  }

  return null;
}

/**
 * Deterministically detects hidden deadlines, professor/course updates, project asks,
 * and meeting invites in an email without requiring an extra AI round-trip.
 */
export function detectEmailActionTriage(
  msg: MailMessageSummary,
  bodyText?: string
): EmailActionTriage | null {
  const hay = `${msg.from} ${msg.subject} ${msg.snippet} ${(bodyText || "").slice(0, 1500)}`.toLowerCase();

  // Filter out purely automated security codes or bulk promos without academic/deadline signals
  const hasAcademicSignal =
    /\.edu\b|\b(canvas|blackboard|gradescope|piazza|syllabus|professor|instructor|ta\b|midterm|final exam|quiz|homework|assignment|lab report|lecture)\b/i.test(
      hay
    );
  const hasDeadlineSignal =
    /\b(due|deadline|by midnight|submit by|closes at|last day to|turns in|extended to|rescheduled)\b/i.test(
      hay
    );
  const hasActionAsk =
    /\b(please review|can you|could you|action required|action needed|need your|follow up|waiting on|sign and return|complete the form|submit your)\b/i.test(
      hay
    );
  const hasInviteSignal =
    /\b(calendar invite|meeting invite|zoom link|google meet|rsvp|join us at|office hours|1:1|interview)\b/i.test(
      hay
    );

  const isBulkNoise =
    /\b(unsubscribe|verification code|one-time password|otp|receipt for your order|your package|view in browser)\b/i.test(
      hay
    ) && !hasAcademicSignal && !hasDeadlineSignal;

  if (isBulkNoise) return null;
  if (!hasAcademicSignal && !hasDeadlineSignal && !hasActionAsk && !hasInviteSignal) {
    return null;
  }

  const dueDate = extractIsoDateFromText(
    `${msg.subject} ${msg.snippet} ${(bodyText || "").slice(0, 1000)}`
  );

  let badgeLabel: EmailActionTriage["badgeLabel"] = "Action Ask";
  let reason = "Contains a direct request or follow-up item.";
  let priority: EmailActionTriage["priority"] = "Medium";
  let estimatedMinutes = 30;
  let taskType = hasAcademicSignal ? "School" : "General";

  if (hasDeadlineSignal) {
    badgeLabel = "Hidden Deadline";
    priority = dueDate ? "Urgent" : "High";
    estimatedMinutes = 45;
    reason = dueDate
      ? `Detected a deadline around ${dueDate}.`
      : "Mentions a submission deadline or due date.";
  } else if (hasAcademicSignal) {
    badgeLabel = "Course / Prof";
    priority = "High";
    estimatedMinutes = 45;
    reason = "Course or instructor update with coursework context.";
  } else if (hasInviteSignal) {
    badgeLabel = "Event Invite";
    priority = "Medium";
    estimatedMinutes = 30;
    taskType = "Personal";
    reason = "Meeting, office hours, or RSVP event details detected.";
  }

  const cleanSubj = (msg.subject || "Follow up on email")
    .replace(/^(re|fwd?):\s*/i, "")
    .trim();
  const suggestedTitle =
    cleanSubj.length > 72 ? `${cleanSubj.slice(0, 69)}…` : cleanSubj;

  return {
    badgeLabel,
    suggestedTitle,
    dueDate,
    priority,
    estimatedMinutes,
    taskType,
    reason,
  };
}

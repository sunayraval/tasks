import { NtfyBriefSettings, TaskItem, WorkspaceConfig } from "@/types/taskit";
import { getDecayRadarQueue } from "@/utils/decayRadar";
import { formatTime12h, isTaskDoneStatus } from "@/utils/myDayUtils";

export function getTodayYmdInTimezone(timeZone: string, now = new Date()): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(now);
    const y = parts.find((p) => p.type === "year")?.value || String(now.getFullYear());
    const m = parts.find((p) => p.type === "month")?.value || String(now.getMonth() + 1).padStart(2, "0");
    const d = parts.find((p) => p.type === "day")?.value || String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  } catch {
    return now.toISOString().slice(0, 10);
  }
}

export function getMinutesInTimezone(timeZone: string, now = new Date()): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value || 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value || 0);
    return h * 60 + m;
  } catch {
    return now.getHours() * 60 + now.getMinutes();
  }
}

export function buildMorningBriefPayload(params: {
  tasks: TaskItem[];
  workspaceConfig: WorkspaceConfig;
  settings?: Partial<NtfyBriefSettings>;
  now?: Date;
}): { title: string; message: string; priority: "default" | "high" } {
  const { tasks, workspaceConfig, settings, now = new Date() } = params;
  const tz = settings?.timezone || workspaceConfig.ntfySettings?.timezone || "America/New_York";
  const todayYmd = getTodayYmdInTimezone(tz, now);

  const includeTasks = settings?.includeTasks ?? true;
  const includeCalendar = settings?.includeCalendar ?? true;
  const includeDecayRadar = settings?.includeDecayRadar ?? true;
  const includeBottleneck = settings?.includeBottleneck ?? true;

  const activeTasks = tasks.filter(
    (t) => !t.custom_properties?.is_header && !isTaskDoneStatus(t)
  );

  const dueTodayOrOverdue = activeTasks.filter((t) => {
    if (t.section_group === "TODAY") return true;
    if (t.due_date) return t.due_date.slice(0, 10) <= todayYmd;
    return false;
  });

  const lines: string[] = [];

  // 1. Bottleneck / Top Priority
  if (includeBottleneck && activeTasks.length > 0) {
    const sorted = [...activeTasks].sort((a, b) => {
      const rank = (p?: string) =>
        p === "Urgent" ? 4 : p === "High" ? 3 : p === "Medium" ? 2 : 1;
      const diff = rank(b.priority) - rank(a.priority);
      if (diff !== 0) return diff;
      if (a.due_date && b.due_date) return a.due_date.localeCompare(b.due_date);
      return a.due_date ? -1 : b.due_date ? 1 : 0;
    });
    const top = sorted[0];
    lines.push(`🎯 Top Focus: ${top.title}${top.due_date ? ` (Due ${top.due_date.slice(0, 10)})` : ""}`);
  }

  // 2. Tasks due today / overdue
  if (includeTasks) {
    if (dueTodayOrOverdue.length > 0) {
      const preview = dueTodayOrOverdue
        .slice(0, 3)
        .map((t) => t.title)
        .join(", ");
      const extra =
        dueTodayOrOverdue.length > 3
          ? ` (+${dueTodayOrOverdue.length - 3} more)`
          : "";
      lines.push(`✅ Today (${dueTodayOrOverdue.length}): ${preview}${extra}`);
    } else {
      lines.push(`✅ Today: Clear board (${activeTasks.length} active total)`);
    }
  }

  // 3. My Day / Calendar blocks
  if (includeCalendar) {
    const sched = workspaceConfig.myDaySchedule;
    if (sched && sched.date === todayYmd && sched.blocks.length > 0) {
      const upcoming = sched.blocks.filter((b) => !b.completed && !b.isBreak);
      const calCount = upcoming.filter((b) => b.isCalendarEvent).length;
      const first = upcoming[0];
      lines.push(
        `📅 Schedule: ${upcoming.length} block${upcoming.length === 1 ? "" : "s"}${
          calCount > 0 ? ` (${calCount} cal)` : ""
        }${first ? ` · Next ${formatTime12h(first.startTime)}: ${first.title}` : ""}`
      );
    } else {
      lines.push(`📅 Schedule: Open — tap Kite to Auto-Block My Day`);
    }
  }

  // 4. Recent Canvas Professor Announcements (last 48h)
  const recentAnnouncements = (workspaceConfig.canvasApi?.announcements || []).filter(
    (a) => {
      const t = new Date(a.postedAt).getTime();
      return Number.isFinite(t) && now.getTime() - t <= 48 * 3600_000;
    }
  );
  if (recentAnnouncements.length > 0) {
    const latest = recentAnnouncements[0];
    lines.push(`📣 ${latest.courseCode}: ${latest.title}`);
  }

  // 5. Decay Radar fading concepts
  if (includeDecayRadar) {
    const decaying = getDecayRadarQueue(workspaceConfig, 3).filter(
      (d) => d.retentionPct < 78 || d.needsReview
    );
    if (decaying.length > 0) {
      const list = decaying
        .slice(0, 2)
        .map((d) => `${d.subtopicTitle} (${d.retentionPct}%)`)
        .join(", ");
      lines.push(`🧠 Decay Radar: ${list}`);
    }
  }

  const readableDate = (() => {
    try {
      return new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        weekday: "short",
        month: "short",
        day: "numeric",
      }).format(now);
    } catch {
      return todayYmd;
    }
  })();

  const hasUrgent = dueTodayOrOverdue.some((t) => t.priority === "Urgent");

  return {
    title: `Kite Morning Brief · ${readableDate}`,
    message:
      lines.length > 0
        ? lines.join("\n")
        : "Your Kite workspace is clear. Open My Day to plan your focus blocks!",
    priority: hasUrgent ? "high" : "default",
  };
}

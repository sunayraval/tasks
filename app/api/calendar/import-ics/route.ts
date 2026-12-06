import { NextResponse } from "next/server";
import ical, { type CalendarComponent } from "node-ical";

const DEADLINE_RE =
  /\b(due|deadline|exam|midterm|final|quiz|test|homework|hw|assignment|project|lab|paper|essay|submit|submission|presentation|interview)\b/i;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const rawUrl = String(body.icsUrl || "").trim();
    const days = Math.min(60, Math.max(1, Number(body.days || 21)));
    const tzOffsetMin = Number(body.tzOffsetMin || 0);

    if (!rawUrl) {
      return NextResponse.json(
        { error: "Provide an .ics / webcal calendar feed URL." },
        { status: 400 }
      );
    }

    const normalizedUrl = rawUrl.replace(/^webcal:\/\//i, "https://");
    const parsed = await ical.async.fromURL(normalizedUrl);

    const now = new Date();
    const minMs = now.getTime() - 12 * 3600000;
    const maxMs = now.getTime() + days * 86400000;

    // Today's local window for My Day busy slots
    const localNow = new Date(now.getTime() - tzOffsetMin * 60000);
    const y = localNow.getUTCFullYear();
    const m = localNow.getUTCMonth();
    const d = localNow.getUTCDate();
    const todayStartUtc = Date.UTC(y, m, d, 0, 0, 0) + tzOffsetMin * 60000;
    const todayEndUtc = todayStartUtc + 24 * 3600000 - 1000;

    const deadlines: Array<{
      externalId: string;
      title: string;
      dueDate: string;
      description: string;
      priority: "Urgent" | "High" | "Medium";
      type: "School" | "Work" | "Personal";
      estimatedMinutes: number;
    }> = [];

    const todayEvents: Array<{
      id: string;
      title: string;
      startTime: string;
      endTime: string;
      durationMinutes: number;
    }> = [];

    for (const key of Object.keys(parsed)) {
      const comp = parsed[key] as CalendarComponent | undefined;
      if (!comp || comp.type !== "VEVENT") continue;

      const summary = String(comp.summary || "").trim();
      if (!summary || summary.startsWith("[kite •")) continue;
      const desc = String(comp.description || "").trim();

      const startDt = comp.start ? new Date(comp.start) : null;
      const endDt = comp.end ? new Date(comp.end) : startDt;
      if (!startDt || Number.isNaN(startDt.getTime())) continue;

      const startMs = startDt.getTime();
      const endMs = endDt && !Number.isNaN(endDt.getTime()) ? endDt.getTime() : startMs + 3600000;

      // Collect today's timed busy events for My Day Auto-Block
      if (endMs > todayStartUtc && startMs < todayEndUtc && endMs - startMs < 23 * 3600000) {
        const startLocalMs = startMs - tzOffsetMin * 60000;
        const endLocalMs = endMs - tzOffsetMin * 60000;
        const dayStart = Date.UTC(y, m, d, 0, 0, 0);
        const startMin = Math.max(0, Math.min(1435, Math.round((startLocalMs - dayStart) / 60000)));
        const endMin = Math.max(startMin + 15, Math.min(1439, Math.round((endLocalMs - dayStart) / 60000)));
        const fmt = (mins: number) =>
          `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;

        todayEvents.push({
          id: `ics-${String(comp.uid || key)}`,
          title: summary,
          startTime: fmt(startMin),
          endTime: fmt(endMin),
          durationMinutes: Math.max(15, endMin - startMin),
        });
      }

      // Collect upcoming deadlines
      if (startMs < minMs || startMs > maxMs) continue;
      const isAllDay = Boolean((comp as unknown as { datetype?: string }).datetype === "date");
      const matchesDeadline = DEADLINE_RE.test(`${summary} ${desc}`);
      if (!matchesDeadline && !isAllDay) continue;
      if (isAllDay && /\b(birthday|holiday|vacation|ooo)\b/i.test(summary)) continue;

      const isUrgent = /\b(exam|midterm|final|interview|urgent)\b/i.test(summary);
      const isSchool = /\b(exam|midterm|final|quiz|hw|homework|assignment|lab|paper|essay|class|lecture|math|cs|bio)\b/i.test(
        `${summary} ${desc}`
      );

      deadlines.push({
        externalId: `ics:${String(comp.uid || key)}`,
        title: summary,
        dueDate: startDt.toISOString(),
        description: desc.slice(0, 500),
        priority: isUrgent ? "Urgent" : matchesDeadline ? "High" : "Medium",
        type: isSchool ? "School" : "Personal",
        estimatedMinutes: isUrgent ? 60 : 45,
      });
    }

    return NextResponse.json({
      success: true,
      deadlines,
      todayEvents,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Failed to parse .ics feed: ${err.message}`
            : "Failed to parse .ics feed.",
      },
      { status: 500 }
    );
  }
}

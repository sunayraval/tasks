import { NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";
import { isSupabaseConfigured } from "@/utils/supabase/client";

export interface GoogleCalendarBusySlot {
  id: string;
  title: string;
  startTime: string; // "HH:mm"
  endTime: string; // "HH:mm"
  durationMinutes: number;
  allDay?: boolean;
}

export interface GoogleCalendarDeadlineItem {
  externalId: string;
  title: string;
  dueDate: string; // ISO
  description: string;
  priority: "Urgent" | "High" | "Medium";
  type: "School" | "Work" | "Personal";
  estimatedMinutes: number;
}

const DEADLINE_RE =
  /\b(due|deadline|exam|midterm|final|quiz|test|homework|hw|assignment|project|lab|paper|essay|submit|submission|presentation|interview)\b/i;

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const mode = url.searchParams.get("mode") || "busy";
    const days = Math.min(60, Math.max(1, Number(url.searchParams.get("days") || 21)));
    const dateParam =
      url.searchParams.get("date") || new Date().toISOString().slice(0, 10);
    const tzOffsetMin = Number(url.searchParams.get("tzOffsetMin") || 0);

    let providerToken: string | null = null;
    if (isSupabaseConfigured()) {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.provider_token) {
          providerToken = session.provider_token;
        }
      } catch {
        // Ignore session errors
      }
    }

    if (!providerToken) {
      return NextResponse.json({
        connected: false,
        events: [],
        deadlines: [],
      });
    }

    if (mode === "deadlines") {
      const now = new Date();
      const timeMin = new Date(now.getTime() - 12 * 3600000).toISOString();
      const timeMax = new Date(now.getTime() + days * 86400000).toISOString();

      const calUrl = new URL(
        "https://www.googleapis.com/calendar/v3/calendars/primary/events"
      );
      calUrl.searchParams.set("singleEvents", "true");
      calUrl.searchParams.set("orderBy", "startTime");
      calUrl.searchParams.set("timeMin", timeMin);
      calUrl.searchParams.set("timeMax", timeMax);
      calUrl.searchParams.set("maxResults", "80");

      const res = await fetch(calUrl.toString(), {
        headers: { Authorization: `Bearer ${providerToken}` },
        cache: "no-store",
      });
      if (!res.ok) {
        return NextResponse.json({ connected: false, deadlines: [] });
      }
      const json = await res.json();
      const rawItems = Array.isArray(json.items) ? json.items : [];
      const deadlines: GoogleCalendarDeadlineItem[] = [];

      for (const ev of rawItems) {
        if (!ev || ev.status === "cancelled") continue;
        const summary = String(ev.summary || "").trim();
        if (!summary || summary.startsWith("[kite •")) continue;
        const desc = String(ev.description || "").trim();
        const isAllDay = Boolean(ev.start?.date && !ev.start?.dateTime);
        const matchesDeadline = DEADLINE_RE.test(`${summary} ${desc}`);
        if (!matchesDeadline && !isAllDay) continue;
        if (isAllDay && /\b(birthday|holiday|ooo|out of office|vacation)\b/i.test(summary)) {
          continue;
        }

        const rawDate = ev.end?.dateTime || ev.start?.dateTime || ev.start?.date;
        if (!rawDate) continue;
        const dueIso = rawDate.length === 10 ? `${rawDate}T23:59:00.000Z` : new Date(rawDate).toISOString();
        const isUrgent = /\b(exam|midterm|final|interview|urgent)\b/i.test(summary);
        const isSchool = /\b(exam|midterm|final|quiz|hw|homework|assignment|lab|paper|essay|class|lecture|math|cs|bio)\b/i.test(
          `${summary} ${desc}`
        );

        deadlines.push({
          externalId: String(ev.id || `${summary}-${dueIso}`),
          title: summary,
          dueDate: dueIso,
          description: desc.slice(0, 500),
          priority: isUrgent ? "Urgent" : matchesDeadline ? "High" : "Medium",
          type: isSchool ? "School" : "Personal",
          estimatedMinutes: isUrgent ? 60 : 45,
        });
      }

      return NextResponse.json({ connected: true, deadlines });
    }

    const [y, m, d] = dateParam.split("-").map(Number);
    if (!y || !m || !d) {
      return NextResponse.json({ connected: true, events: [] });
    }

    // Compute UTC bounds corresponding to the user's local midnight..23:59
    const localStartUtcMs = Date.UTC(y, m - 1, d, 0, 0, 0) + tzOffsetMin * 60000;
    const localEndUtcMs = localStartUtcMs + 24 * 60 * 60 * 1000 - 1000;

    const calUrl = new URL(
      "https://www.googleapis.com/calendar/v3/calendars/primary/events"
    );
    calUrl.searchParams.set("singleEvents", "true");
    calUrl.searchParams.set("orderBy", "startTime");
    calUrl.searchParams.set("timeMin", new Date(localStartUtcMs).toISOString());
    calUrl.searchParams.set("timeMax", new Date(localEndUtcMs).toISOString());
    calUrl.searchParams.set("maxResults", "30");

    const res = await fetch(calUrl.toString(), {
      headers: { Authorization: `Bearer ${providerToken}` },
      cache: "no-store",
    });

    if (!res.ok) {
      return NextResponse.json({ connected: false, events: [] });
    }

    const json = await res.json();
    const rawItems = Array.isArray(json.items) ? json.items : [];
    const events: GoogleCalendarBusySlot[] = [];

    for (const ev of rawItems) {
      if (!ev || ev.status === "cancelled") continue;
      const summary = String(ev.summary || "Calendar Event").trim();
      // Skip events synced out from Kite to avoid self-blocking loops
      if (summary.startsWith("[kite •")) continue;

      if (!ev.start?.dateTime || !ev.end?.dateTime) continue;

      const startLocalMs = new Date(ev.start.dateTime).getTime() - tzOffsetMin * 60000;
      const endLocalMs = new Date(ev.end.dateTime).getTime() - tzOffsetMin * 60000;
      if (!Number.isFinite(startLocalMs) || !Number.isFinite(endLocalMs)) continue;

      const startDayStart = Date.UTC(y, m - 1, d, 0, 0, 0);
      const startMin = Math.max(
        0,
        Math.min(1435, Math.round((startLocalMs - startDayStart) / 60000))
      );
      const endMin = Math.max(
        startMin + 15,
        Math.min(1439, Math.round((endLocalMs - startDayStart) / 60000))
      );

      const fmt = (mins: number) =>
        `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(
          mins % 60
        ).padStart(2, "0")}`;

      events.push({
        id: String(ev.id || `gcal-${events.length}`),
        title: summary,
        startTime: fmt(startMin),
        endTime: fmt(endMin),
        durationMinutes: Math.max(15, endMin - startMin),
      });
    }

    return NextResponse.json({ connected: true, events });
  } catch {
    return NextResponse.json({ connected: false, events: [] });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const tasks = Array.isArray(body.tasks) ? body.tasks : [];

    // Check if user has an active Google OAuth provider token via Supabase session
    let providerToken: string | null = body.accessToken || null;

    if (!providerToken && isSupabaseConfigured()) {
      try {
        const supabase = createClient();
        const {
          data: { session },
        } = await supabase.auth.getSession();
        if (session?.provider_token) {
          providerToken = session.provider_token;
        }
      } catch {
        // Ignore session read error
      }
    }

    const tasksWithDueDates = tasks.filter((t: { due_date?: string }) =>
      Boolean(t.due_date)
    );

    if (providerToken) {
      let syncedCount = 0;
      for (const task of tasksWithDueDates.slice(0, 15)) {
        const end = new Date(task.due_date);
        const start = new Date(
          end.getTime() - (task.estimated_minutes || 30) * 60 * 1000
        );

        const res = await fetch(
          "https://www.googleapis.com/calendar/v3/calendars/primary/events",
          {
            method: "POST",
            headers: {
              Authorization: `Bearer ${providerToken}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              summary: `[kite • ${task.priority}] ${task.title}`,
              description: `${task.notes || ""}\nTags: ${(
                task.tags || []
              ).join(", ")}`,
              start: { dateTime: start.toISOString() },
              end: { dateTime: end.toISOString() },
            }),
          }
        );
        if (res.ok) syncedCount++;
      }

      return NextResponse.json({
        success: true,
        mode: "google_api_live",
        syncedCount,
        message: `Synced ${syncedCount} task deadlines to your primary Google Calendar.`,
      });
    }

    // If OAuth token isn't active yet, return structured preview ready for Google Calendar
    return NextResponse.json({
      success: true,
      mode: "ready_preview",
      syncedCount: tasksWithDueDates.length,
      message: `Prepared ${tasksWithDueDates.length} task deadlines for Google Calendar sync. Sign in with Google OAuth (calendar.events scope) to push live events.`,
    });
  } catch (error: unknown) {
    const message =
      error instanceof Error ? error.message : "Google Calendar sync error";
    return NextResponse.json({ success: false, error: message }, { status: 400 });
  }
}


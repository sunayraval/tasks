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

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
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
      return NextResponse.json({ connected: false, events: [] });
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


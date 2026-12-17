import { NextResponse } from "next/server";
import { createClient as createSupabaseAdmin, SupabaseClient } from "@supabase/supabase-js";
import { createClient as createSupabaseServerClient } from "@/utils/supabase/server";
import {
  DEFAULT_WORKSPACE_CONFIG,
  TaskItem,
  WorkspaceConfig,
  computeJourneyProgress,
  computeSyllabusProgress,
} from "@/types/taskit";
import {
  getLocalDateYMD,
  isTaskDoneStatus,
  parseTimeToMinutes,
} from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!supabaseUrl || !serviceKey) return null;
  return createSupabaseAdmin(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

async function resolveWidgetContext(token: string): Promise<
  | {
      client: SupabaseClient;
      profile: {
        id: string;
        full_name: string | null;
        custom_theme_json: unknown;
      };
    }
  | { error: string; status: number; needsSignIn?: boolean }
> {
  // 1. Try authenticated Supabase session cookie first (works without SUPABASE_SERVICE_ROLE_KEY!)
  try {
    const sessionClient = createSupabaseServerClient();
    const {
      data: { user },
    } = await sessionClient.auth.getUser();
    if (user) {
      const { data: prof } = await sessionClient
        .from("profiles")
        .select("id, full_name, custom_theme_json")
        .eq("id", user.id)
        .single();
      if (prof) {
        return {
          client: sessionClient as unknown as SupabaseClient,
          profile: prof,
        };
      }
    }
  } catch {
    // Fall through to widget token auth
  }

  // 2. Fallback to headless widget token auth (requires SUPABASE_SERVICE_ROLE_KEY)
  if (!token || token.length < 8) {
    return {
      error: "Sign in to Kite in this widget window (or pass a widget token).",
      status: 401,
      needsSignIn: true,
    };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      error:
        "Sign in once inside this widget window (or add SUPABASE_SERVICE_ROLE_KEY in Vercel to use headless tokens).",
      status: 401,
      needsSignIn: true,
    };
  }

  const { data: profiles, error } = await admin
    .from("profiles")
    .select("id, full_name, custom_theme_json");

  if (error) {
    return { error: error.message, status: 500 };
  }

  const match = (profiles || []).find((p) => {
    const raw = (p.custom_theme_json || {}) as Partial<WorkspaceConfig>;
    return (
      typeof raw.widgetToken === "string" && raw.widgetToken.trim() === token
    );
  });

  if (!match) {
    return {
      error: "Invalid widget token or not signed in.",
      status: 401,
      needsSignIn: true,
    };
  }

  return { client: admin, profile: match };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const token = (
      url.searchParams.get("token") ||
      request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
      ""
    ).trim();

    const resolved = await resolveWidgetContext(token);
    if ("error" in resolved) {
      return NextResponse.json(
        { error: resolved.error, needsSignIn: Boolean(resolved.needsSignIn) },
        { status: resolved.status, headers: CORS_HEADERS }
      );
    }

    const { client, profile } = resolved;
    const rawTheme = (profile.custom_theme_json || {}) as Partial<WorkspaceConfig>;
    const config: WorkspaceConfig = {
      ...DEFAULT_WORKSPACE_CONFIG,
      ...rawTheme,
    };

    const { data: rawTasks } = await client
      .from("tasks")
      .select("*")
      .eq("user_id", profile.id)
      .order("order_index", { ascending: true });

    const allTasks = ((rawTasks || []) as TaskItem[]).filter(
      (t) =>
        t.type !== "header" &&
        !t.custom_properties?.is_header &&
        !/^[—\-=\s]+.*[—\-=\s]+$/.test((t.title || "").trim())
    );

    const now = new Date();
    const todayYmd = getLocalDateYMD(now);
    const nowMins = now.getHours() * 60 + now.getMinutes();

    const todayPool = allTasks.filter((t) => {
      const ymd = t.due_date ? t.due_date.slice(0, 10) : null;
      if (t.is_canvas_assignment && ymd && ymd < todayYmd) return false;
      if ((t.section_group || "").toUpperCase() === "TODAY") return true;
      if (ymd) return ymd <= todayYmd;
      return false;
    });
    const listPool = todayPool.length > 0 ? todayPool : allTasks;
    const todayDone = listPool.filter((t) => isTaskDoneStatus(t)).length;

    const topTasks = listPool
      .slice()
      .sort((a, b) => {
        const aDone = isTaskDoneStatus(a) ? 1 : 0;
        const bDone = isTaskDoneStatus(b) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return (a.due_date || "9999-99-99").localeCompare(
          b.due_date || "9999-99-99"
        );
      })
      .slice(0, 6)
      .map((t) => ({
        id: t.id,
        title: t.title,
        done: isTaskDoneStatus(t),
        priority: t.priority,
        dueDate: t.due_date ? t.due_date.slice(0, 10) : null,
        courseCode: t.canvas_course_code || null,
      }));

    // My Day blocks
    const myDaySchedule = config.myDaySchedule;
    const isTodaySchedule = myDaySchedule?.date === todayYmd;
    const rawBlocks = isTodaySchedule ? myDaySchedule?.blocks || [] : [];
    const taskById = new Map(allTasks.map((t) => [t.id, t]));
    const myDayBlocks = rawBlocks
      .slice()
      .sort(
        (a, b) =>
          parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)
      )
      .map((b) => {
        const startMin = parseTimeToMinutes(b.startTime);
        const endMin = parseTimeToMinutes(b.endTime);
        const linked = b.taskId ? taskById.get(b.taskId) : null;
        return {
          id: b.id,
          title: b.title || linked?.title || "Focus Block",
          startTime: b.startTime,
          endTime: b.endTime,
          completed: Boolean(b.completed || (linked && isTaskDoneStatus(linked))),
          isCurrent: nowMins >= startMin && nowMins < endMin,
          isUpcoming: startMin >= nowMins,
        };
      });

    // Active Journey + Active Milestone & Sub-milestones
    const journeyState = config.journeyState;
    const activeJourney =
      journeyState?.journeys?.find(
        (j) => j.id === journeyState.activeJourneyId
      ) ||
      journeyState?.journeys?.[0] ||
      null;

    let journeySummary = null;
    if (activeJourney) {
      const prog = computeJourneyProgress(activeJourney);
      const activeMilestone =
        activeJourney.milestones.find((m) => m.status === "in_progress") ||
        activeJourney.milestones.find((m) => m.status === "upcoming") ||
        activeJourney.milestones[activeJourney.milestones.length - 1] ||
        null;
      const subs = activeMilestone?.subMilestones || [];
      journeySummary = {
        title: activeJourney.title,
        percentage: prog.percentage,
        completed: prog.completed,
        total: prog.total,
        activeMilestone: activeMilestone
          ? {
              title: activeMilestone.title,
              timeframe: activeMilestone.timeframe,
              status: activeMilestone.status,
              subDone: subs.filter((s) => s.status === "completed").length,
              subTotal: subs.length,
            }
          : null,
      };
    }

    // Active Flo Study progress
    const syllabus = config.studySession?.syllabus || null;
    const studyProg = computeSyllabusProgress(syllabus);
    const studySummary =
      syllabus && studyProg.totalActive > 0
        ? {
            title: syllabus.title,
            activeSubtopic: studyProg.activeSubtopic?.title || null,
            percentage: studyProg.percentage,
            completed: studyProg.completedCount,
            total: studyProg.totalActive,
          }
        : null;

    // Live Canvas Grades
    const grades = (config.canvasApi?.courses || [])
      .filter((c) => c.currentScore != null)
      .slice(0, 6)
      .map((c) => ({
        courseCode: c.courseCode,
        name: c.name,
        score: c.currentScore,
        grade: c.currentGrade || null,
      }));

    // Active Focus Flight
    const flight = config.activeFlight || null;

    // 7-Day Daily Velocity (completed tasks per day over last 7 days)
    const dayLabels = ["S", "M", "T", "W", "T", "F", "S"];
    const velocityDays: Array<{ label: string; ymd: string; count: number; isToday: boolean }> = [];
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
      const ymd = getLocalDateYMD(d);
      const count = allTasks.filter((t) => {
        if (!isTaskDoneStatus(t)) return false;
        const stamp = (t.completed_at || t.updated_at || t.due_date || "").slice(0, 10);
        return stamp === ymd;
      }).length;
      velocityDays.push({
        label: dayLabels[d.getDay()],
        ymd,
        count,
        isToday: offset === 0,
      });
    }
    const focusMinutesToday = myDayBlocks
      .filter((b) => b.completed || b.isCurrent)
      .reduce((acc, b) => {
        const dur = Math.max(0, parseTimeToMinutes(b.endTime) - parseTimeToMinutes(b.startTime));
        return acc + dur;
      }, 0);

    // Flo Quick Recall cards from active study syllabus / lessons
    const floCards: Array<{ topic: string; prompt: string; answer: string }> = [];
    if (syllabus && Array.isArray(syllabus.modules)) {
      for (const mod of syllabus.modules) {
        for (const sub of mod.subtopics || []) {
          if (floCards.length >= 6) break;
          const desc = (sub.description || "").trim();
          floCards.push({
            topic: mod.title,
            prompt: `Explain: ${sub.title}`,
            answer:
              desc ||
              `Key concept inside ${mod.title} — review worked steps in my flo.`,
          });
        }
        if (floCards.length >= 6) break;
      }
    }

    return NextResponse.json(
      {
        ok: true,
        generatedAt: now.toISOString(),
        todayYmd,
        nowMins,
        tasks: {
          done: todayDone,
          total: listPool.length,
          items: topTasks,
        },
        myDay: {
          blocks: myDayBlocks.slice(0, 6),
        },
        journey: journeySummary,
        study: studySummary,
        floCards,
        velocity: {
          todayDone,
          focusHours: Number(((focusMinutesToday || todayDone * 35) / 60).toFixed(1)),
          days: velocityDays,
        },
        grades,
        flight,
      },
      { headers: CORS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Widget summary failed." },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      token?: string;
      action?: string;
      taskId?: string;
      title?: string;
      minutes?: number;
      objective?: string;
    };
    const token = String(body.token || "").trim();

    const resolved = await resolveWidgetContext(token);
    if ("error" in resolved) {
      return NextResponse.json(
        { error: resolved.error, needsSignIn: Boolean(resolved.needsSignIn) },
        { status: resolved.status, headers: CORS_HEADERS }
      );
    }

    const { client, profile } = resolved;

    if (body.action === "quick_add_task" && body.title?.trim()) {
      const cleanTitle = body.title.trim().slice(0, 180);
      const todayYmd = getLocalDateYMD(new Date());
      const nowIso = new Date().toISOString();
      const { data: inserted, error: insErr } = await client
        .from("tasks")
        .insert({
          user_id: profile.id,
          title: cleanTitle,
          status: "To Do",
          type: "Study",
          priority: "Medium",
          due_date: todayYmd,
          estimated_minutes: 30,
          section_group: "TODAY",
          order_index: 0,
          tags: [],
          notes: "",
          content: "",
          custom_properties: {},
          created_at: nowIso,
          updated_at: nowIso,
        })
        .select("id, title")
        .single();

      if (insErr) {
        return NextResponse.json(
          { error: insErr.message },
          { status: 500, headers: CORS_HEADERS }
        );
      }

      return NextResponse.json(
        { ok: true, task: inserted },
        { headers: CORS_HEADERS }
      );
    }

    if (body.action === "start_quick_flight") {
      const mins = Math.max(10, Math.min(180, Number(body.minutes) || 25));
      const totalSeconds = mins * 60;
      const deadlineMs = Date.now() + totalSeconds * 1000;
      const rawTheme = (profile.custom_theme_json || {}) as Partial<WorkspaceConfig>;
      const nextFlight = {
        phase: "airborne" as const,
        originCode: "JFK",
        originCity: "New York",
        destCode: mins >= 45 ? "LHR" : "BOS",
        destCity: mins >= 45 ? "London" : "Boston",
        totalSeconds,
        deadlineMs,
        isPaused: false,
        pausedRemainingMs: totalSeconds * 1000,
        objective: (body.objective || "").trim() || `${mins}m Deep Focus`,
      };
      const { error: flErr } = await client
        .from("profiles")
        .update({
          custom_theme_json: {
            ...rawTheme,
            activeFlight: nextFlight,
          },
        })
        .eq("id", profile.id);

      if (flErr) {
        return NextResponse.json(
          { error: flErr.message },
          { status: 500, headers: CORS_HEADERS }
        );
      }
      return NextResponse.json(
        { ok: true, flight: nextFlight },
        { headers: CORS_HEADERS }
      );
    }

    if (body.action === "toggle_flight_pause") {
      const rawTheme = (profile.custom_theme_json || {}) as Partial<WorkspaceConfig>;
      const cur = rawTheme.activeFlight;
      if (!cur || cur.phase !== "airborne") {
        return NextResponse.json(
          { error: "No active flight to toggle." },
          { status: 400, headers: CORS_HEADERS }
        );
      }
      const nowMs = Date.now();
      const nextFlight = cur.isPaused
        ? {
            ...cur,
            isPaused: false,
            deadlineMs: nowMs + Math.max(1000, cur.pausedRemainingMs || 0),
          }
        : {
            ...cur,
            isPaused: true,
            pausedRemainingMs: Math.max(0, cur.deadlineMs - nowMs),
          };
      const { error: flErr } = await client
        .from("profiles")
        .update({
          custom_theme_json: {
            ...rawTheme,
            activeFlight: nextFlight,
          },
        })
        .eq("id", profile.id);
      if (flErr) {
        return NextResponse.json(
          { error: flErr.message },
          { status: 500, headers: CORS_HEADERS }
        );
      }
      return NextResponse.json(
        { ok: true, flight: nextFlight },
        { headers: CORS_HEADERS }
      );
    }

    if (body.action === "toggle_task" && body.taskId) {
      const { data: taskRow } = await client
        .from("tasks")
        .select("*")
        .eq("id", body.taskId)
        .eq("user_id", profile.id)
        .single();

      if (!taskRow) {
        return NextResponse.json(
          { error: "Task not found." },
          { status: 404, headers: CORS_HEADERS }
        );
      }

      const currentlyDone = isTaskDoneStatus(taskRow as TaskItem);
      const nextStatus = currentlyDone ? "To Do" : "Done";
      const { error: updErr } = await client
        .from("tasks")
        .update({
          status: nextStatus,
          completed_at: currentlyDone ? null : new Date().toISOString(),
        })
        .eq("id", body.taskId)
        .eq("user_id", profile.id);

      if (updErr) {
        return NextResponse.json(
          { error: updErr.message },
          { status: 500, headers: CORS_HEADERS }
        );
      }

      return NextResponse.json(
        { ok: true, taskId: body.taskId, done: !currentlyDone },
        { headers: CORS_HEADERS }
      );
    }

    return NextResponse.json(
      { error: "Unsupported widget action." },
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Widget action failed." },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}

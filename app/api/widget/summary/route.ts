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
      (t) => t.type !== "header"
    );

    const now = new Date();
    const todayYmd = getLocalDateYMD(now);
    const nowMins = now.getHours() * 60 + now.getMinutes();

    const todayPool = allTasks.filter((t) => {
      const ymd = t.due_date ? t.due_date.slice(0, 10) : null;
      if (t.is_canvas_assignment && ymd && ymd < todayYmd) return false;
      if (t.section_group === "TODAY") return true;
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

    return NextResponse.json(
      {
        ok: true,
        generatedAt: now.toISOString(),
        todayYmd,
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

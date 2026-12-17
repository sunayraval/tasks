import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  createClient as createSupabaseAdmin,
  SupabaseClient,
} from "@supabase/supabase-js";
import {
  ExamAutopilotItem,
  McpActivityEntry,
  MemoryNoteCategory,
  MyDayBlock,
  MyDaySchedule,
  RecurringClassBlock,
  StudyMistakeItem,
  SubTask,
  TaskItem,
  TaskPriority,
  WorkspaceConfig,
  computeJourneyProgress,
  computeSyllabusProgress,
} from "@/types/taskit";
import {
  computeProWriteWordCount,
  getEffectiveDocumentText,
  makeProWriteId,
} from "@/types/prowrite";
import {
  KITE_STUDIO_HTML,
  KITE_STUDIO_MIME_TYPE,
  KITE_STUDIO_RESOURCE_URI,
} from "@/utils/kiteMcpAppHtml";
import { isTaskDoneStatus } from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MCP_PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "kite-mcp",
  version: "3.0.0",
};

const CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, x-kite-mcp-key, Mcp-Session-Id, MCP-Protocol-Version",
  "Access-Control-Expose-Headers": "Mcp-Session-Id",
};

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!supabaseUrl || !serviceKey) return null;
  return createSupabaseAdmin(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function timingSafeMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractMcpKey(request: Request): string {
  const authHeader = (request.headers.get("authorization") || "").trim();
  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }
  const customHeader = (request.headers.get("x-kite-mcp-key") || "").trim();
  if (customHeader) return customHeader;

  try {
    const url = new URL(request.url);
    const qKey = (
      url.searchParams.get("key") ||
      url.searchParams.get("token") ||
      ""
    ).trim();
    if (qKey) return qKey;
  } catch {
    // ignore malformed url
  }
  return "";
}

function getTodayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(d.getDate()).padStart(2, "0")}`;
}

function addDaysYmd(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(d.getDate()).padStart(2, "0")}`;
}

function parseMinutes(hhmm: string): number {
  const [h, m] = String(hhmm || "09:00").split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return 540;
  return h * 60 + m;
}

function formatMinutes(total: number): string {
  const clamped = ((total % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function calcDurationMinutes(startTime: string, endTime: string): number {
  const diff = parseMinutes(endTime) - parseMinutes(startTime);
  return diff > 0 ? diff : 60;
}

interface AuthenticatedKiteUser {
  client: SupabaseClient;
  userId: string;
  fullName: string | null;
  config: Partial<WorkspaceConfig>;
  allowWrites: boolean;
}

type StudioViewTab =
  | "overview"
  | "my_day"
  | "tasks"
  | "academics"
  | "flo"
  | "prowrite";

/**
 * STRICT SECURITY GATE:
 * Verifies the caller's cryptographic MCP key (kt_mcp_...) using constant-time
 * comparison BEFORE any tasks, schedule, essays, or study data are ever fetched.
 */
async function authenticateMcpRequest(
  request: Request
): Promise<
  | { ok: true; user: AuthenticatedKiteUser }
  | { ok: false; status: number; error: string }
> {
  const providedKey = extractMcpKey(request);
  if (!providedKey || providedKey.length < 24 || !providedKey.startsWith("kt_mcp_")) {
    return {
      ok: false,
      status: 401,
      error:
        "Missing or invalid Kite MCP key. Pass Authorization: Bearer kt_mcp_... or ?key=kt_mcp_... (generate your key in Kite Settings → Sync & Alerts).",
    };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return {
      ok: false,
      status: 503,
      error:
        "Kite MCP server requires SUPABASE_SERVICE_ROLE_KEY in your server environment for headless key authentication.",
    };
  }

  const { data: profiles, error } = await admin
    .from("profiles")
    .select("id, full_name, custom_theme_json");

  if (error || !Array.isArray(profiles)) {
    return {
      ok: false,
      status: 500,
      error: "Failed to verify Kite MCP key against profiles.",
    };
  }

  const matched = profiles.find((p) => {
    const cfg = (p.custom_theme_json || {}) as Partial<WorkspaceConfig>;
    return (
      typeof cfg.mcpToken === "string" &&
      cfg.mcpToken.length >= 24 &&
      timingSafeMatch(cfg.mcpToken, providedKey)
    );
  });

  if (!matched) {
    return {
      ok: false,
      status: 401,
      error: "Unauthorized: Kite MCP key is invalid or has been revoked.",
    };
  }

  const config = (matched.custom_theme_json || {}) as Partial<WorkspaceConfig>;
  return {
    ok: true,
    user: {
      client: admin,
      userId: String(matched.id),
      fullName: matched.full_name || null,
      config,
      allowWrites: Boolean(config.mcpAllowWrites),
    },
  };
}

function jsonRpcResult(id: unknown, result: unknown) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: id ?? null, result },
    { headers: CORS_HEADERS }
  );
}

function jsonRpcError(
  id: unknown,
  code: number,
  message: string,
  httpStatus = 200
) {
  return NextResponse.json(
    { jsonrpc: "2.0", id: id ?? null, error: { code, message } },
    { status: httpStatus, headers: CORS_HEADERS }
  );
}

function mcpText(payload: unknown) {
  const text =
    typeof payload === "string" ? payload : JSON.stringify(payload, null, 2);
  return { content: [{ type: "text", text }] };
}

async function fetchUserTasks(user: AuthenticatedKiteUser): Promise<TaskItem[]> {
  const { data, error } = await user.client
    .from("tasks")
    .select("*")
    .eq("user_id", user.userId)
    .order("order_index", { ascending: true });
  if (error || !Array.isArray(data)) return [];
  return (data as TaskItem[]).filter(
    (t) =>
      !t.custom_properties?.is_header &&
      !(t.title || "").trim().startsWith("———")
  );
}

async function saveUserConfig(
  user: AuthenticatedKiteUser,
  nextConfig: Partial<WorkspaceConfig>
): Promise<boolean> {
  user.config = nextConfig;
  const { error } = await user.client
    .from("profiles")
    .update({ custom_theme_json: nextConfig })
    .eq("id", user.userId);
  return !error;
}

async function recordMcpActivity(
  user: AuthenticatedKiteUser,
  tool: string,
  summary: string,
  ok: boolean
) {
  try {
    const existing = Array.isArray(user.config.mcpActivityLog)
      ? user.config.mcpActivityLog
      : [];
    const entry: McpActivityEntry = {
      id: `mcp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      tool,
      summary: summary.slice(0, 180),
      ok,
      timestamp: new Date().toISOString(),
    };
    const nextConfig: Partial<WorkspaceConfig> = {
      ...user.config,
      mcpActivityLog: [entry, ...existing].slice(0, 15),
    };
    await saveUserConfig(user, nextConfig);
  } catch {
    // non-fatal audit log write
  }
}

/**
 * Builds the compact, <100 KB structured snapshot consumed by the SEP-1865
 * interactive Kite Studio MCP App (`ui://kite/studio.html`).
 */
async function buildStudioSnapshot(
  user: AuthenticatedKiteUser,
  preloadedTasks?: TaskItem[]
) {
  const tasks = preloadedTasks ?? (await fetchUserTasks(user));
  const cfg = user.config;
  const today = getTodayYmd();

  const openTasks = tasks.filter((t) => !isTaskDoneStatus(t));
  const completedCount = tasks.length - openTasks.length;
  const overdueCount = openTasks.filter(
    (t) => Boolean(t.due_date && t.due_date < today)
  ).length;
  const urgentCount = openTasks.filter(
    (t) => t.priority === "Urgent" || t.priority === "High"
  ).length;

  const blocks = cfg.myDaySchedule?.blocks || [];
  const doneBlocks = blocks.filter((b) => Boolean(b.completed)).length;
  const myDayDonePct =
    blocks.length > 0 ? Math.round((doneBlocks / blocks.length) * 100) : 0;

  const gradedCourses = (cfg.canvasApi?.courses || []).filter(
    (c) => c.currentScore != null
  );
  const gpaAvgPct =
    gradedCourses.length > 0
      ? gradedCourses.reduce((sum, c) => sum + Number(c.currentScore || 0), 0) /
        gradedCourses.length
      : null;

  const mistakes = cfg.studyMistakes || [];
  const dueMistakesCount = mistakes.filter(
    (m) => !m.nextReviewYmd || m.nextReviewYmd <= today
  ).length;

  const syl = cfg.studySession?.syllabus || null;
  const floProg = syl ? computeSyllabusProgress(syl) : null;

  const activeJ =
    cfg.journeyState?.journeys?.find(
      (j) => j.id === cfg.journeyState?.activeJourneyId
    ) || cfg.journeyState?.journeys?.[0];
  const jProg = activeJ ? computeJourneyProgress(activeJ) : 0;

  const pwDocs = cfg.prowriteState?.documents || [];
  const pm = cfg.prowriteState?.personalMemory;
  const bragRaw = (pm?.condensedBank || pm?.rawBragSheet || "").trim();

  const priorityOrder: Record<string, number> = {
    Urgent: 0,
    High: 1,
    Medium: 2,
    Low: 3,
  };
  const sortedTasks = [...tasks].sort((a, b) => {
    const aDone = isTaskDoneStatus(a) ? 1 : 0;
    const bDone = isTaskDoneStatus(b) ? 1 : 0;
    if (aDone !== bDone) return aDone - bDone;
    const pDiff = (priorityOrder[a.priority] ?? 4) - (priorityOrder[b.priority] ?? 4);
    if (pDiff !== 0) return pDiff;
    return (a.due_date || "9999-99-99").localeCompare(b.due_date || "9999-99-99");
  });

  return {
    user: user.fullName || "Kite User",
    today,
    allowWrites: user.allowWrites,
    tasks: sortedTasks.slice(0, 65).map((t) => ({
      id: t.id,
      title: t.title,
      status: t.status,
      priority: t.priority,
      due_date: t.due_date,
      estimated_minutes: t.estimated_minutes,
      section: t.section_group,
      course: t.canvas_course_code || null,
      is_canvas: Boolean(t.is_canvas_assignment),
      notes: (t.notes || "").slice(0, 400),
      subtasks: (t.subtasks || []).slice(0, 15).map((s) => ({
        id: s.id,
        title: s.title,
        completed: Boolean(s.completed),
      })),
    })),
    myDay: {
      date: cfg.myDaySchedule?.date || today,
      blocks: blocks.map((b) => ({
        id: b.id,
        title: b.title || "Focus Block",
        startTime: b.startTime,
        endTime: b.endTime,
        durationMinutes: b.durationMinutes,
        notes: (b.notes || "").slice(0, 200),
        completed: Boolean(b.completed),
      })),
    },
    activeFlight: cfg.activeFlight || null,
    academics: {
      courses: (cfg.canvasApi?.courses || []).slice(0, 12).map((c) => ({
        courseCode: c.courseCode || c.name || "Course",
        name: c.name,
        currentScore: c.currentScore ?? null,
        currentGrade: c.currentGrade ?? null,
      })),
      exams: (cfg.customExams || [])
        .filter((e) => e.examDateYmd >= today)
        .sort((a, b) => a.examDateYmd.localeCompare(b.examDateYmd))
        .slice(0, 12),
      recurringClasses: (cfg.recurringClasses || []).slice(0, 15),
    },
    flo: {
      title: syl?.title || null,
      progressPct: floProg?.percentage ?? 0,
      activeSubtopic: floProg?.activeSubtopic?.title || null,
      modules: (syl?.modules || []).slice(0, 8).map((m) => ({
        title: m.title,
        subtopics: m.subtopics.map((s) => ({
          title: s.title,
          state: s.state,
        })),
      })),
      notesheetPreview: (syl?.notesheetMd || "").slice(0, 600),
      mistakes: mistakes.slice(0, 25).map((m) => ({
        id: m.id,
        topic: m.topic,
        subtopic: m.subtopic,
        question: m.question.slice(0, 360),
        wrongAnswer: (m.wrongAnswer || "").slice(0, 180),
        correctAnswer: m.correctAnswer.slice(0, 260),
        explanation: (m.explanation || "").slice(0, 360),
        intervalDays: m.intervalDays,
        nextReviewYmd: m.nextReviewYmd,
      })),
    },
    journey: activeJ
      ? {
          title: activeJ.title,
          progressPct: typeof jProg === "number" ? jProg : jProg?.percentage ?? 0,
          milestones: activeJ.milestones.slice(0, 10).map((m) => ({
            id: m.id,
            title: m.title,
            timeframe: m.timeframe,
            status: m.status,
            checkpoints: (m.checkpoints || []).slice(0, 10),
          })),
        }
      : null,
    prowrite: {
      hasBragSheet: Boolean(bragRaw),
      bragPreview: bragRaw.slice(0, 450),
      documents: pwDocs.slice(0, 10).map((d) => ({
        id: d.id,
        title: d.title,
        stage: d.stage,
        promptText: (d.promptText || "").slice(0, 220),
        wordCount: computeProWriteWordCount(d),
        targetWordCount: d.targetWordCount || null,
        previewText: getEffectiveDocumentText(d).trim().slice(0, 800),
      })),
    },
    stats: {
      openCount: openTasks.length,
      completedCount,
      overdueCount,
      urgentCount,
      myDayDonePct,
      gpaAvgPct,
      dueMistakesCount,
    },
  };
}

async function mcpUiResult(
  user: AuthenticatedKiteUser,
  view: StudioViewTab,
  modelPayload: unknown,
  preloadedTasks?: TaskItem[]
) {
  const workspace = await buildStudioSnapshot(user, preloadedTasks);
  const text =
    typeof modelPayload === "string"
      ? modelPayload
      : JSON.stringify(modelPayload, null, 2);
  return {
    content: [{ type: "text", text }],
    structuredContent: {
      view,
      workspace,
      result: modelPayload,
    },
    _meta: {
      ui: {
        resourceUri: KITE_STUDIO_RESOURCE_URI,
      },
      "ui/resourceUri": KITE_STUDIO_RESOURCE_URI,
    },
  };
}

const READ_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const WRITE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
};

const DESTRUCTIVE_ANNOTATIONS = {
  readOnlyHint: false,
  destructiveHint: true,
  idempotentHint: false,
  openWorldHint: false,
};

const INLINE_UI_META = {
  ui: {
    resourceUri: KITE_STUDIO_RESOURCE_URI,
    visibility: ["model", "app"],
  },
  "ui/resourceUri": KITE_STUDIO_RESOURCE_URI,
  "openai/outputTemplate": KITE_STUDIO_RESOURCE_URI,
};

const STUDIO_ENTRYPOINT_META = {
  ui: {
    resourceUri: KITE_STUDIO_RESOURCE_URI,
    visibility: ["model", "app"],
  },
  "ui/resourceUri": KITE_STUDIO_RESOURCE_URI,
  "openai/outputTemplate": KITE_STUDIO_RESOURCE_URI,
  "com.google.antigravity/ui": {
    entrypoints: [
      { type: "aux_pane", title: "Kite Studio" },
      { type: "global", title: "Kite Studio" },
    ],
  },
};

const APP_CALLABLE_META = {
  ui: {
    visibility: ["model", "app"],
  },
};

function buildToolCatalog(allowWrites: boolean) {
  const readTools = [
    {
      name: "list_ui_blocks",
      title: "List Available Kite UI Blocks",
      description:
        "Returns all modular interactive Kite UI blocks you can embed inline anywhere in your reply using the exact marker format ❖🪁[block_name]🪁❖ (or with optional params like ❖🪁[tasks|filter=urgent]🪁❖). Call this whenever you want to show a localized interactive widget.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: APP_CALLABLE_META,
    },
    {
      name: "open_kite_studio",
      title: "Open Kite Studio",
      description:
        "Fetch and render the user's Kite Studio dashboard (Overview, My Day timeline, Tasks, Canvas Academics, my flo Study Studio, ProWrite & Journeys). Returns both an interactive MCP App UI (ui://kite/studio.html) for UI-capable hosts and a clean visual Markdown dashboard in content — present the dashboard cleanly to the user.",
      inputSchema: {
        type: "object",
        properties: {
          tab: {
            type: "string",
            enum: ["overview", "my_day", "tasks", "academics", "flo", "prowrite"],
            description: "Which tab to focus on (default 'overview')",
          },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: STUDIO_ENTRYPOINT_META,
    },
    {
      name: "get_kite_overview",
      title: "Kite Workspace Overview",
      description:
        "Get a complete snapshot and interactive dashboard of the user's Kite workspace: open tasks, today's My Day schedule, Focus Flight, Canvas grades, recurring classes, upcoming exams, active my journey milestone, my flo study track, active ProWrite essays, and memory/skills status.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "list_tasks",
      title: "Kite Tasks",
      description:
        "List tasks from Kite my tasks with optional filtering by status, priority, section, or search keyword, rendered with an interactive task manager card.",
      inputSchema: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: ["open", "completed", "all"],
            description: "Defaults to 'open'",
          },
          priority: { type: "string", description: "Optional priority filter" },
          section: { type: "string", description: "Optional section_group filter" },
          search: { type: "string", description: "Optional title/notes keyword" },
          limit: { type: "number", description: "Max tasks to return (default 40)" },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_my_day",
      title: "My Day Schedule & Focus Flight",
      description:
        "Retrieve today's time-blocked My Day schedule, completion progress, locked recurring classes, and live Focus Flight status with an interactive timeline UI.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_academics",
      title: "Canvas Grades & Exams",
      description:
        "Retrieve live Canvas LMS grades, open Canvas assignments, upcoming tracked exams, and recurring class schedule with an interactive What-If grade calculator UI.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "calculate_grade_what_if",
      title: "Final Exam What-If Calculator",
      description:
        "Calculate the exact final exam score needed to achieve a target course percentage (e.g. 90% or 93%) across one or all synced Canvas courses.",
      inputSchema: {
        type: "object",
        properties: {
          courseMatch: {
            type: "string",
            description: "Optional course code/name filter (omit to compute for all courses)",
          },
          targetGradePct: {
            type: "number",
            description: "Target overall course percentage (default 90)",
          },
          finalExamWeightPct: {
            type: "number",
            description: "Final exam weight as percentage of course grade (default 20)",
          },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_productivity_stats",
      title: "Kite Productivity Intelligence",
      description:
        "Compute productivity analytics: completion rate, overdue task radar, priority breakdown, My Day block completion %, Canvas average, due Mistake Vault count, and 7-day completion velocity.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_my_journey",
      title: "My Journey Roadmap",
      description:
        "Retrieve the user's my journey goals, milestones, checkpoints/subtasks, and overall progress.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_my_flo",
      title: "My Flo Study Studio & Mistake Vault",
      description:
        "Retrieve the user's active my flo study syllabus, mastery percentage, Mistake Vault due items, highlights, and notesheet Markdown with interactive flashcards.",
      inputSchema: {
        type: "object",
        properties: {
          includeNotesheet: {
            type: "boolean",
            description: "Include full notesheet Markdown (default true)",
          },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_prowrite",
      title: "ProWrite Writing Studio",
      description:
        "Retrieve saved ProWrite writings (essays, supplementals, drafts, prompts) and the user's Personal Brag Sheet / Coach Memory.",
      inputSchema: {
        type: "object",
        properties: {
          titleOrId: {
            type: "string",
            description:
              "Optional writing ID or title substring to fetch full text & outline of one piece",
          },
          includeBragSheet: {
            type: "boolean",
            description: "Include Personal Brag Sheet / Coach Memory (default true)",
          },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_memory_and_skills",
      title: "Memory Notes & skills.md",
      description:
        "Retrieve the user's Kite Life Context memory notes and personal agent rules (skills.md). Always check this before building schedules or making personal recommendations.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: APP_CALLABLE_META,
    },
  ];

  const writeTools = allowWrites
    ? [
        {
          name: "create_task",
          title: "Create Kite Task",
          description: "Create a new task in Kite my tasks.",
          inputSchema: {
            type: "object",
            required: ["title"],
            properties: {
              title: { type: "string", description: "Task title" },
              priority: {
                type: "string",
                enum: ["Low", "Medium", "High", "Urgent"],
              },
              dueDate: {
                type: "string",
                description: "Optional ISO date YYYY-MM-DD",
              },
              estimatedMinutes: { type: "number" },
              section: {
                type: "string",
                description: "Section group id (e.g. today, this_week, upcoming)",
              },
              notes: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "complete_task",
          title: "Complete Kite Task",
          description: "Mark an open Kite task as Done by taskId or title match.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              titleMatch: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "update_task",
          title: "Update Kite Task",
          description:
            "Update an existing Kite task's title, priority, status, due date, estimated minutes, section, or notes.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              titleMatch: { type: "string", description: "Substring match if taskId is not known" },
              title: { type: "string" },
              priority: { type: "string", enum: ["Low", "Medium", "High", "Urgent"] },
              status: { type: "string" },
              dueDate: { type: "string", description: "YYYY-MM-DD or empty string to clear" },
              estimatedMinutes: { type: "number" },
              section: { type: "string" },
              notes: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "delete_task",
          title: "Delete Kite Task",
          description: "Permanently delete a Kite task by taskId or title match.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              titleMatch: { type: "string" },
            },
          },
          annotations: DESTRUCTIVE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "batch_tasks",
          title: "Batch Update Tasks",
          description:
            "Perform bulk operations on multiple Kite tasks in a single call: complete_many, reschedule_overdue_to_today, move_section, or set_priority.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "complete_many",
                  "reschedule_overdue_to_today",
                  "move_section",
                  "set_priority",
                ],
              },
              taskIds: { type: "array", items: { type: "string" } },
              titleMatches: { type: "array", items: { type: "string" } },
              section: { type: "string" },
              priority: { type: "string", enum: ["Low", "Medium", "High", "Urgent"] },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_subtasks",
          title: "Manage Subtasks",
          description: "Add, toggle completion, or delete a subtask on a Kite task.",
          inputSchema: {
            type: "object",
            required: ["action", "subtaskTitle"],
            properties: {
              taskId: { type: "string" },
              taskTitleMatch: { type: "string" },
              action: { type: "string", enum: ["add", "toggle", "delete"] },
              subtaskTitle: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "auto_plan_my_day",
          title: "Smart Auto-Plan My Day",
          description:
            "Automatically build a balanced, time-blocked My Day schedule around today's locked recurring classes using overdue and highest-priority open tasks plus focus breaks.",
          inputSchema: {
            type: "object",
            properties: {
              startTime: {
                type: "string",
                description: "Optional 24h HH:mm start time (defaults to next 15-min slot or 09:00)",
              },
              endTime: {
                type: "string",
                description: "Optional 24h HH:mm end time (default 21:30)",
              },
              maxFocusMinutes: {
                type: "number",
                description: "Max minutes per focus block before a break (default 50)",
              },
              breakMinutes: {
                type: "number",
                description: "Break length between focus blocks (default 10)",
              },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: INLINE_UI_META,
        },
        {
          name: "schedule_my_day",
          title: "Edit My Day Schedule",
          description:
            "Modify today's My Day time-blocked schedule: add a block, replace all blocks, shift blocks by +/- minutes, or mark a block complete.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: ["add_block", "replace_blocks", "shift_blocks", "complete_block"],
              },
              title: { type: "string", description: "Block title (for add_block or complete_block)" },
              startTime: { type: "string", description: "24h HH:mm (e.g. 15:00)" },
              endTime: { type: "string", description: "24h HH:mm (e.g. 16:30)" },
              notes: { type: "string" },
              shiftMinutes: {
                type: "number",
                description: "Minutes to shift blocks forward (+) or backward (-) for shift_blocks",
              },
              afterTime: {
                type: "string",
                description: "Optional HH:mm threshold — only shift blocks starting at or after this time",
              },
              blocks: {
                type: "array",
                description: "Full array of blocks for replace_blocks",
                items: {
                  type: "object",
                  required: ["title", "startTime", "endTime"],
                  properties: {
                    title: { type: "string" },
                    startTime: { type: "string" },
                    endTime: { type: "string" },
                    notes: { type: "string" },
                  },
                },
              },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: INLINE_UI_META,
        },
        {
          name: "start_focus_flight",
          title: "Start Focus Flight",
          description:
            "Start a live Focus Flight Pomodoro session in Kite (mirrors to the macOS Flight Menu Bar & desktop widget).",
          inputSchema: {
            type: "object",
            required: ["durationMinutes", "objective"],
            properties: {
              durationMinutes: { type: "number", description: "Flight length in minutes (e.g. 45)" },
              objective: { type: "string", description: "What the user is focusing on" },
              originCode: { type: "string", description: "3-letter airport code (default JFK)" },
              destCode: { type: "string", description: "3-letter airport code (default LHR)" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: INLINE_UI_META,
        },
        {
          name: "control_focus_flight",
          title: "Control Active Focus Flight",
          description: "Pause, resume, extend (+minutes), or land (complete) the active Focus Flight.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: ["pause", "resume", "extend", "land"],
              },
              extraMinutes: {
                type: "number",
                description: "Minutes to add when action is 'extend' (default 15)",
              },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_exams_and_classes",
          title: "Manage Tracked Exams & Classes",
          description: "Add or remove tracked upcoming exams or locked recurring weekly class blocks.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "add_exam",
                  "remove_exam",
                  "add_recurring_class",
                  "remove_recurring_class",
                ],
              },
              title: { type: "string" },
              courseCode: { type: "string" },
              examDateYmd: { type: "string", description: "YYYY-MM-DD for add_exam" },
              targetGrade: { type: "number" },
              days: {
                type: "array",
                items: { type: "number" },
                description: "Days of week 0=Sun..6=Sat for add_recurring_class",
              },
              startTime: { type: "string", description: "24h HH:mm" },
              endTime: { type: "string", description: "24h HH:mm" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_journey",
          title: "Manage Journey Milestones",
          description:
            "Add a milestone, complete a milestone, or add/toggle a checkpoint inside a my journey roadmap.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              journeyTitleMatch: { type: "string", description: "Optional journey title substring (defaults to active journey)" },
              action: {
                type: "string",
                enum: ["add_milestone", "complete_milestone", "add_checkpoint", "toggle_checkpoint"],
              },
              milestoneTitle: { type: "string" },
              timeframe: { type: "string", description: "e.g. 'Jan 2027' (for add_milestone)" },
              checkpointTitle: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "save_prowrite_update",
          title: "Update ProWrite & Brag Sheet",
          description:
            "Save updates to ProWrite: add an Idea Card to a writing project, update a section draft, or append an experience to the Personal Brag Sheet.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: ["add_idea", "append_brag_sheet", "update_section"],
              },
              documentTitleOrId: { type: "string", description: "Target essay (defaults to active document)" },
              ideaTitle: { type: "string" },
              ideaAngle: { type: "string" },
              ideaHook: { type: "string" },
              sectionTitleMatch: { type: "string" },
              sectionContent: { type: "string" },
              bragSheetEntry: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "append_study_notes",
          title: "Append my flo Study Notes",
          description: "Append Markdown notes or bullet points to the user's active my flo study notesheet.",
          inputSchema: {
            type: "object",
            required: ["markdown"],
            properties: {
              markdown: { type: "string", description: "Markdown content to append" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "log_mistake",
          title: "Log Mistake Vault Item",
          description: "Add a missed question or concept to the user's my flo Mistake Vault for spaced repetition review.",
          inputSchema: {
            type: "object",
            required: ["topic", "question", "correctAnswer"],
            properties: {
              topic: { type: "string" },
              subtopic: { type: "string" },
              question: { type: "string" },
              wrongAnswer: { type: "string" },
              correctAnswer: { type: "string" },
              explanation: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "review_mistake_vault",
          title: "Review Spaced-Repetition Flashcard",
          description:
            "Grade a Mistake Vault flashcard ('again' resets to 1d, 'good' doubles interval up to 30d, 'easy' triples up to 45d).",
          inputSchema: {
            type: "object",
            required: ["mistakeId", "rating"],
            properties: {
              mistakeId: { type: "string" },
              rating: { type: "string", enum: ["again", "good", "easy"] },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "save_memory_note",
          title: "Save Memory Note or skills.md Rule",
          description:
            "Save a persistent Life Context memory note or append a rule to the user's personal skills.md in Kite.",
          inputSchema: {
            type: "object",
            required: ["content"],
            properties: {
              target: {
                type: "string",
                enum: ["memory_note", "skills_md"],
                description: "Defaults to 'memory_note'",
              },
              category: {
                type: "string",
                enum: ["academics", "ongoing_goal", "life_event", "preference", "general"],
              },
              content: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
      ]
    : [];

  return [...readTools, ...writeTools];
}

const MCP_PROMPTS = [
  {
    name: "morning_brief",
    description: "Interactive Kite Studio morning briefing: today's My Day blocks, urgent tasks, Canvas grades, and first Focus Flight.",
    arguments: [],
  },
  {
    name: "plan_my_day",
    description: "Auto-build an optimal time-blocked My Day schedule around locked classes, deadlines, and skills.md rules.",
    arguments: [
      {
        name: "start_time",
        description: "Optional 24h or 12h start time (e.g. '15:00')",
        required: false,
      },
    ],
  },
  {
    name: "exam_triage",
    description: "Analyze upcoming exams, What-If final exam targets, Canvas grades, and Mistake Vault due flashcards.",
    arguments: [],
  },
  {
    name: "essay_coach",
    description: "Open ProWrite Studio with your active essay and Personal Brag Sheet for concrete coaching and edits.",
    arguments: [
      {
        name: "essay_title",
        description: "Optional essay title to focus on",
        required: false,
      },
    ],
  },
];

async function executeTool(
  user: AuthenticatedKiteUser,
  name: string,
  args: Record<string, unknown>
) {
  const cfg = user.config;

  // --- READ + INTERACTIVE STUDIO TOOLS ---

  if (name === "list_ui_blocks") {
    await recordMcpActivity(user, name, "Returned modular UI block catalog", true);
    return mcpText({
      markerFormat: "❖🪁[block_name]🪁❖",
      markerWithParamsFormat: "❖🪁[block_name|key=value]🪁❖",
      usageRule:
        "Place a marker on its own line anywhere in your reply (no code fences needed!) to render a compact, localized interactive Kite widget right at that spot. You may include multiple different blocks in one reply.",
      blocks: [
        {
          id: "flight",
          marker: "❖🪁[flight]🪁❖",
          description: "Live Apple-style JFK→LHR Focus Flight timer with Pause/Resume/+15m/Land or quick Take Off launcher.",
        },
        {
          id: "tasks",
          marker: "❖🪁[tasks]🪁❖",
          params: "filter=open|urgent|canvas|done (e.g. ❖🪁[tasks|filter=urgent]🪁❖)",
          description: "Interactive task checklist with checkboxes, quick add, subtasks, and overdue batch move.",
        },
        {
          id: "my_day",
          marker: "❖🪁[my_day]🪁❖",
          description: "Today's visual time-blocked schedule with live NOW badge, Smart Auto-Plan, ±15m shift, and block checkboxes.",
        },
        {
          id: "grades",
          marker: "❖🪁[grades]🪁❖",
          params: "course=<code_substring> (e.g. ❖🪁[grades|course=Calc]🪁❖)",
          description: "Live Canvas course grade cards + interactive What-If Final Exam sliders.",
        },
        {
          id: "exams",
          marker: "❖🪁[exams]🪁❖",
          description: "Upcoming tracked exams countdown card with inline + Track Exam.",
        },
        {
          id: "flashcards",
          marker: "❖🪁[flashcards]🪁❖",
          description: "Interactive my flo Mistake Vault spaced-repetition flashcard reviewer + quick study note input.",
        },
        {
          id: "prowrite",
          marker: "❖🪁[prowrite]🪁❖",
          description: "ProWrite essay cards with word counts, draft preview, and inline + Brag Sheet input.",
        },
        {
          id: "journey",
          marker: "❖🪁[journey]🪁❖",
          description: "Active my journey roadmap progress bar with clickable milestone toggles.",
        },
        {
          id: "stats",
          marker: "❖🪁[stats]🪁❖",
          description: "Compact 4-tile Bento KPI strip (Open Tasks, My Day %, Canvas Avg, Study Mastery).",
        },
        // Standalone Everyday Interactive Widgets (work in ANY Gemini chat — recipes, workouts, studying, decisions!)
        {
          id: "timer",
          marker: "❖🪁[timer|minutes=10|label=Simmer sauce]🪁❖",
          params: "minutes=<n>, seconds=<n>, label=<text>",
          description: "Interactive countdown / recipe timer with Start/Pause/+1m/+5m/Reset and soft completion chime.",
        },
        {
          id: "stopwatch",
          marker: "❖🪁[stopwatch|label=Practice Run]🪁❖",
          params: "label=<text>",
          description: "Interactive stopwatch with live milliseconds and lap splits.",
        },
        {
          id: "checklist",
          marker: "❖🪁[checklist|title=Ingredients|items=Pasta;Garlic;Olive Oil;Parmesan]🪁❖",
          params: "title=<text>, items=<semicolon-separated list>",
          description: "Interactive ad-hoc checklist with progress bar and add-item input (great for recipes, packing, steps).",
        },
        {
          id: "counter",
          marker: "❖🪁[counter|label=Reps|target=50|step=5]🪁❖",
          params: "label=<text>, target=<n>, step=<n>",
          description: "Interactive tally/habit/rep counter with +/- buttons and target progress bar.",
        },
        {
          id: "unit",
          marker: "❖🪁[unit|from=cups|to=ml|value=2]🪁❖",
          params: "from=<cups|ml|tbsp|tsp|floz|f|c|lb|kg|g|oz|mi|km|ft|m>, to=<unit>, value=<n>",
          description: "Interactive live cooking, temperature, weight, and distance unit converter.",
        },
        {
          id: "quiz",
          marker: "❖🪁[quiz|q=What is d/dx sin(x)?|options=cos(x);-cos(x);tan(x)|answer=cos(x)|exp=The derivative of sin(x) is cos(x).]🪁❖",
          params: "q=<question>, options=<semicolon-separated>, answer=<exact option>, exp=<explanation>",
          description: "Interactive instant multiple-choice quiz card with immediate right/wrong feedback.",
        },
        {
          id: "breathe",
          marker: "❖🪁[breathe|seconds=4]🪁❖",
          params: "seconds=<3..8>",
          description: "Guided animated Box Breathing focus/calm reset widget.",
        },
        {
          id: "decision",
          marker: "❖🪁[decision|title=Option A vs Option B|a=Option A|b=Option B]🪁❖",
          params: "title=<text>, a=<label>, b=<label>",
          description: "Interactive side-by-side weighted decision scorer with sliders.",
        },
      ],
    });
  }

  if (name === "open_kite_studio") {
    const rawTab = String(args.tab || "overview") as StudioViewTab;
    const validTabs: StudioViewTab[] = [
      "overview",
      "my_day",
      "tasks",
      "academics",
      "flo",
      "prowrite",
    ];
    const view: StudioViewTab = validTabs.includes(rawTab) ? rawTab : "overview";
    const tasks = await fetchUserTasks(user);
    const snap = await buildStudioSnapshot(user, tasks);
    await recordMcpActivity(user, name, `Opened Kite Studio (${view})`, true);

    const makeBar = (pct: number) => {
      const filled = Math.round(Math.min(100, Math.max(0, pct)) / 10);
      return `${"█".repeat(filled)}${"░".repeat(10 - filled)} ${Math.round(pct)}%`;
    };

    const mdLines: string[] = [
      `### 🪁 Kite Studio — ${snap.user} (${snap.today})`,
      "",
      `| Metric | Status |`,
      `| :--- | :--- |`,
      `| **Open Tasks** | ${snap.stats.openCount} open (${snap.stats.urgentCount} high/urgent${snap.stats.overdueCount > 0 ? `, ${snap.stats.overdueCount} overdue` : ""}) |`,
      `| **My Day** | ${snap.myDay.blocks.length > 0 ? `${makeBar(snap.stats.myDayDonePct)} (${snap.myDay.blocks.length} blocks)` : "Not scheduled yet"} |`,
      `| **Canvas Avg** | ${snap.stats.gpaAvgPct !== null ? `${snap.stats.gpaAvgPct.toFixed(1)}% across ${snap.academics.courses.length} courses` : "Not synced"} |`,
      `| **my flo Study** | ${snap.flo.title ? `${snap.flo.title} · ${makeBar(snap.flo.progressPct)}` : "No active track"} (${snap.stats.dueMistakesCount} mistakes due) |`,
    ];

    if (snap.activeFlight && snap.activeFlight.phase === "airborne") {
      mdLines.push(
        "",
        `**✈ Active Focus Flight:** \`${snap.activeFlight.originCode} ━━✈︎━━ ${snap.activeFlight.destCode}\` — ${snap.activeFlight.objective}`
      );
    }

    if (snap.myDay.blocks.length > 0) {
      mdLines.push("", "#### Today's Schedule");
      for (const b of snap.myDay.blocks.slice(0, 8)) {
        mdLines.push(
          `- ${b.completed ? "[x]" : "[ ]"} \`${b.startTime}–${b.endTime}\` **${b.title}**`
        );
      }
    }

    const openTop = snap.tasks
      .filter((t) => t.status.toLowerCase() !== "done" && t.status.toLowerCase() !== "completed")
      .slice(0, 8);
    if (openTop.length > 0) {
      mdLines.push("", "#### Top Open Tasks");
      for (const t of openTop) {
        const meta = [t.priority, t.course, t.due_date ? `due ${t.due_date}` : null]
          .filter(Boolean)
          .join(" · ");
        mdLines.push(`- [ ] **${t.title}** *(${meta})*`);
      }
    }

    if (snap.academics.courses.some((c) => c.currentScore !== null)) {
      mdLines.push("", "#### Live Canvas Grades");
      for (const c of snap.academics.courses.filter((x) => x.currentScore !== null).slice(0, 6)) {
        mdLines.push(
          `- **${c.courseCode}**: ${Number(c.currentScore).toFixed(1)}%${c.currentGrade ? ` (${c.currentGrade})` : ""} \`${makeBar(Number(c.currentScore))}\``
        );
      }
    }

    mdLines.push("", `[Open Full Kite Workspace ↗](https://kite.sunayraval.com)`);

    return {
      content: [{ type: "text", text: mdLines.join("\n") }],
      structuredContent: {
        view,
        workspace: snap,
        result: { studioOpened: true, activeTab: view },
      },
      _meta: {
        ui: { resourceUri: KITE_STUDIO_RESOURCE_URI },
        "ui/resourceUri": KITE_STUDIO_RESOURCE_URI,
      },
    };
  }

  if (name === "get_kite_overview") {
    const tasks = await fetchUserTasks(user);
    const openTasks = tasks.filter((t) => !isTaskDoneStatus(t));
    const blocks = cfg.myDaySchedule?.blocks || [];
    const activeJ =
      cfg.journeyState?.journeys?.find(
        (j) => j.id === cfg.journeyState?.activeJourneyId
      ) || cfg.journeyState?.journeys?.[0];
    const jProg = computeJourneyProgress(activeJ);
    const syl = cfg.studySession?.syllabus;
    const floProg = syl ? computeSyllabusProgress(syl) : null;
    const pwDocs = cfg.prowriteState?.documents || [];

    await recordMcpActivity(user, name, `Returned overview (${openTasks.length} open tasks)`, true);
    const modelPayload = {
      user: user.fullName || "Kite User",
      today: getTodayYmd(),
      tasks: {
        openCount: openTasks.length,
        completedCount: tasks.length - openTasks.length,
        topOpen: openTasks.slice(0, 15).map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          due_date: t.due_date,
          estimated_minutes: t.estimated_minutes,
          section: t.section_group,
          course: t.canvas_course_code || null,
        })),
      },
      myDay: {
        date: cfg.myDaySchedule?.date || null,
        blockCount: blocks.length,
        blocks: blocks.map((b) => ({
          title: b.title || b.taskId || "Focus Block",
          start: b.startTime,
          end: b.endTime,
          completed: Boolean(b.completed),
        })),
        activeFlight: cfg.activeFlight || null,
      },
      academics: {
        canvasGrades: (cfg.canvasApi?.courses || [])
          .filter((c) => c.currentScore != null)
          .map((c) => ({
            course: c.courseCode,
            score: c.currentScore,
            grade: c.currentGrade,
          })),
        recurringClasses: cfg.recurringClasses || [],
        upcomingExams: cfg.customExams || [],
      },
      myJourney: activeJ
        ? {
            title: activeJ.title,
            progress: jProg,
            milestones: activeJ.milestones.map((m) => ({
              title: m.title,
              status: m.status,
            })),
          }
        : null,
      myFlo: syl
        ? {
            title: syl.title,
            progressPct: floProg?.percentage ?? 0,
            activeSubtopic: floProg?.activeSubtopic?.title || null,
            mistakesCount: (cfg.studyMistakes || []).length,
          }
        : null,
      proWrite: {
        documentCount: pwDocs.length,
        hasBragSheet: Boolean(
          cfg.prowriteState?.personalMemory?.condensedBank ||
            cfg.prowriteState?.personalMemory?.rawBragSheet
        ),
        recentWritings: pwDocs.slice(0, 6).map((d) => ({
          id: d.id,
          title: d.title,
          stage: d.stage,
          words: computeProWriteWordCount(d),
          targetWords: d.targetWordCount || null,
        })),
      },
      memoryAndSkills: {
        memoryNotesCount: (cfg.memoryNotes || []).length,
        hasPersonalSkillsMd: Boolean(cfg.personalSkillsMd?.trim()),
      },
    };
    return mcpUiResult(user, "overview", modelPayload, tasks);
  }

  if (name === "list_tasks") {
    const tasks = await fetchUserTasks(user);
    const status = String(args.status || "open");
    const priority = args.priority ? String(args.priority).toLowerCase() : "";
    const section = args.section ? String(args.section).toLowerCase() : "";
    const search = args.search ? String(args.search).toLowerCase() : "";
    const limit = Math.min(100, Math.max(1, Number(args.limit) || 40));

    const filtered = tasks
      .filter((t) => {
        const done = isTaskDoneStatus(t);
        if (status === "open" && done) return false;
        if (status === "completed" && !done) return false;
        if (priority && (t.priority || "").toLowerCase() !== priority)
          return false;
        if (section && (t.section_group || "").toLowerCase() !== section)
          return false;
        if (
          search &&
          !(t.title || "").toLowerCase().includes(search) &&
          !(t.notes || "").toLowerCase().includes(search)
        ) {
          return false;
        }
        return true;
      })
      .slice(0, limit)
      .map((t) => ({
        id: t.id,
        title: t.title,
        status: t.status,
        priority: t.priority,
        due_date: t.due_date,
        estimated_minutes: t.estimated_minutes,
        section: t.section_group,
        course: t.canvas_course_code || null,
        notes: t.notes || "",
        subtasks: t.subtasks || [],
      }));

    await recordMcpActivity(user, name, `Listed ${filtered.length} tasks (${status})`, true);
    return mcpUiResult(user, "tasks", { count: filtered.length, tasks: filtered }, tasks);
  }

  if (name === "get_my_day") {
    await recordMcpActivity(user, name, "Fetched My Day schedule & Flight status", true);
    return mcpUiResult(user, "my_day", {
      today: getTodayYmd(),
      schedule: cfg.myDaySchedule || null,
      activeFlight: cfg.activeFlight || null,
      recurringClasses: cfg.recurringClasses || [],
    });
  }

  if (name === "get_academics") {
    const tasks = await fetchUserTasks(user);
    const canvasTasks = tasks
      .filter((t) => t.is_canvas_assignment && !isTaskDoneStatus(t))
      .slice(0, 25)
      .map((t) => ({
        id: t.id,
        title: t.title,
        course: t.canvas_course_code,
        due_date: t.due_date,
        priority: t.priority,
      }));
    await recordMcpActivity(user, name, "Fetched Canvas grades, exams & classes", true);
    return mcpUiResult(
      user,
      "academics",
      {
        today: getTodayYmd(),
        courses: (cfg.canvasApi?.courses || []).map((c) => ({
          courseCode: c.courseCode,
          name: c.name,
          currentScore: c.currentScore,
          currentGrade: c.currentGrade,
        })),
        openCanvasAssignments: canvasTasks,
        upcomingExams: (cfg.customExams || []).filter(
          (e) => e.examDateYmd >= getTodayYmd()
        ),
        recurringClasses: cfg.recurringClasses || [],
      },
      tasks
    );
  }

  if (name === "calculate_grade_what_if") {
    const targetPct = Number(args.targetGradePct) || 90;
    const weightPct = Math.min(95, Math.max(1, Number(args.finalExamWeightPct) || 20));
    const match = String(args.courseMatch || "").trim().toLowerCase();
    const w = weightPct / 100;

    const courses = (cfg.canvasApi?.courses || []).filter(
      (c) =>
        c.currentScore != null &&
        (!match ||
          (c.courseCode || "").toLowerCase().includes(match) ||
          (c.name || "").toLowerCase().includes(match))
    );

    const calculations = courses.map((c) => {
      const current = Number(c.currentScore || 0);
      const requiredOnFinal = Number(
        ((targetPct - current * (1 - w)) / w).toFixed(1)
      );
      return {
        course: c.courseCode || c.name,
        currentScorePct: current,
        targetGradePct: targetPct,
        finalExamWeightPct: weightPct,
        requiredFinalExamPct: requiredOnFinal,
        feasibility:
          requiredOnFinal <= 0
            ? "already_clinched"
            : requiredOnFinal <= 100
            ? "achievable"
            : "requires_extra_credit",
      };
    });

    await recordMcpActivity(user, name, `Computed What-If (${targetPct}% target)`, true);
    return mcpUiResult(user, "academics", {
      targetGradePct: targetPct,
      finalExamWeightPct: weightPct,
      calculations,
    });
  }

  if (name === "get_productivity_stats") {
    const tasks = await fetchUserTasks(user);
    const today = getTodayYmd();
    const sevenDaysAgoIso = new Date(Date.now() - 7 * 86400000).toISOString();
    const open = tasks.filter((t) => !isTaskDoneStatus(t));
    const done = tasks.filter((t) => isTaskDoneStatus(t));
    const doneLast7d = done.filter(
      (t) => (t.completed_at || t.updated_at || "") >= sevenDaysAgoIso
    );
    const overdue = open.filter((t) => Boolean(t.due_date && t.due_date < today));
    const byPriority = {
      Urgent: open.filter((t) => t.priority === "Urgent").length,
      High: open.filter((t) => t.priority === "High").length,
      Medium: open.filter((t) => t.priority === "Medium").length,
      Low: open.filter((t) => t.priority === "Low").length,
    };

    await recordMcpActivity(user, name, "Computed 7-day productivity stats", true);
    return mcpUiResult(
      user,
      "overview",
      {
        today,
        totalTasks: tasks.length,
        openCount: open.length,
        completedCount: done.length,
        completionRatePct:
          tasks.length > 0 ? Math.round((done.length / tasks.length) * 100) : 0,
        completedLast7Days: doneLast7d.length,
        overdueCount: overdue.length,
        overdueTasks: overdue.slice(0, 10).map((t) => ({
          id: t.id,
          title: t.title,
          due_date: t.due_date,
          priority: t.priority,
        })),
        openByPriority: byPriority,
        totalEstimatedOpenHours: Number(
          (
            open.reduce((s, t) => s + (Number(t.estimated_minutes) || 30), 0) / 60
          ).toFixed(1)
        ),
      },
      tasks
    );
  }

  if (name === "get_my_journey") {
    const journeys = cfg.journeyState?.journeys || [];
    await recordMcpActivity(user, name, `Fetched ${journeys.length} journeys`, true);
    return mcpUiResult(user, "prowrite", {
      activeJourneyId: cfg.journeyState?.activeJourneyId || null,
      journeys: journeys.map((j) => ({
        id: j.id,
        title: j.title,
        progress: computeJourneyProgress(j),
        milestones: j.milestones,
      })),
    });
  }

  if (name === "get_my_flo") {
    const syl = cfg.studySession?.syllabus || null;
    const includeNotesheet = args.includeNotesheet !== false;
    await recordMcpActivity(user, name, "Fetched my flo study track & Mistake Vault", true);
    return mcpUiResult(user, "flo", {
      activeSyllabus: syl
        ? {
            id: syl.id,
            title: syl.title,
            overview: syl.overview,
            progress: computeSyllabusProgress(syl),
            modules: syl.modules.map((m) => ({
              title: m.title,
              subtopics: m.subtopics.map((s) => ({
                title: s.title,
                state: s.state,
              })),
            })),
            highlights: syl.highlights || [],
            ...(includeNotesheet ? { notesheetMd: syl.notesheetMd || "" } : {}),
          }
        : null,
      mistakeVault: cfg.studyMistakes || [],
    });
  }

  if (name === "get_prowrite") {
    const pw = cfg.prowriteState;
    const docs = pw?.documents || [];
    const query = String(args.titleOrId || "").trim().toLowerCase();
    const includeBrag = args.includeBragSheet !== false;

    const matchedDoc = query
      ? docs.find(
          (d) =>
            d.id.toLowerCase() === query ||
            d.title.toLowerCase().includes(query)
        )
      : null;

    await recordMcpActivity(
      user,
      name,
      matchedDoc ? `Fetched essay "${matchedDoc.title}"` : `Listed ${docs.length} ProWrite docs`,
      true
    );
    return mcpUiResult(user, "prowrite", {
      ...(includeBrag && pw?.personalMemory
        ? {
            personalMemory: {
              condensedBank: pw.personalMemory.condensedBank || null,
              rawBragSheet: pw.personalMemory.rawBragSheet || "",
              voiceNotes: pw.personalMemory.voiceNotes || null,
            },
          }
        : {}),
      ...(matchedDoc
        ? {
            document: {
              id: matchedDoc.id,
              title: matchedDoc.title,
              category: matchedDoc.category,
              stage: matchedDoc.stage,
              promptText: matchedDoc.promptText,
              targetWordCount: matchedDoc.targetWordCount || null,
              wordCount: computeProWriteWordCount(matchedDoc),
              ideas: matchedDoc.ideas,
              sections: matchedDoc.sections.map((s) => ({
                title: s.title,
                goal: s.goal,
                beats: s.beats,
                content: s.content,
              })),
              fullText: getEffectiveDocumentText(matchedDoc),
            },
          }
        : {
            documents: docs.map((d) => ({
              id: d.id,
              title: d.title,
              category: d.category,
              stage: d.stage,
              promptText: d.promptText,
              wordCount: computeProWriteWordCount(d),
              targetWordCount: d.targetWordCount || null,
              updatedAt: d.updatedAt,
            })),
          }),
    });
  }

  if (name === "get_memory_and_skills") {
    await recordMcpActivity(user, name, "Fetched Life Context memory & skills.md", true);
    return mcpText({
      memoryNotes: cfg.memoryNotes || [],
      personalSkillsMd: cfg.personalSkillsMd || "",
      installedSkillIds: cfg.installedSkillIds || [],
    });
  }

  // --- WRITE TOOLS (strictly gated by allowWrites) ---

  const requireWrites = async () => {
    if (!user.allowWrites) {
      await recordMcpActivity(user, name, "Blocked: Write access disabled", false);
      return {
        isError: true,
        ...mcpText(
          "Write access is disabled. Enable 'Allow Full Two-Way MCP Write Tools' in Kite Settings → Sync & Alerts."
        ),
      };
    }
    return null;
  };

  if (name === "create_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const title = String(args.title || "").trim();
    if (!title) return { isError: true, ...mcpText("Task title is required.") };

    const nowIso = new Date().toISOString();
    const { data, error } = await user.client
      .from("tasks")
      .insert({
        user_id: user.userId,
        title,
        content: "",
        status: "To Do",
        type: "General",
        priority:
          args.priority === "Low" ||
          args.priority === "Medium" ||
          args.priority === "High" ||
          args.priority === "Urgent"
            ? args.priority
            : "Medium",
        due_date: args.dueDate ? String(args.dueDate) : null,
        estimated_minutes: Number(args.estimatedMinutes) || 30,
        tags: [],
        notes: args.notes ? String(args.notes) : "",
        is_canvas_assignment: false,
        section_group: args.section ? String(args.section) : "today",
        order_index: 999,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select("id, title, priority, due_date, section_group")
      .single();

    if (error) {
      await recordMcpActivity(user, name, `Failed: ${error.message}`, false);
      return { isError: true, ...mcpText(`Failed to create task: ${error.message}`) };
    }
    await recordMcpActivity(user, name, `Created "${title}"`, true);
    return mcpUiResult(user, "tasks", { created: data });
  }

  if (name === "complete_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const taskId = args.taskId ? String(args.taskId).trim() : "";
    const titleMatch = args.titleMatch ? String(args.titleMatch).trim().toLowerCase() : "";
    const target = tasks.find(
      (t) =>
        (taskId && t.id === taskId) ||
        (titleMatch && !isTaskDoneStatus(t) && t.title.toLowerCase().includes(titleMatch))
    );
    if (!target) return { isError: true, ...mcpText("Matching open task not found.") };

    const nowIso = new Date().toISOString();
    const { error } = await user.client
      .from("tasks")
      .update({ status: "Done", completed_at: nowIso, updated_at: nowIso })
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) return { isError: true, ...mcpText(`Failed to complete task: ${error.message}`) };
    await recordMcpActivity(user, name, `Completed "${target.title}"`, true);
    return mcpUiResult(user, "tasks", { completed: { id: target.id, title: target.title } });
  }

  if (name === "update_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const taskId = args.taskId ? String(args.taskId).trim() : "";
    const titleMatch = args.titleMatch ? String(args.titleMatch).trim().toLowerCase() : "";
    const target = tasks.find(
      (t) =>
        (taskId && t.id === taskId) ||
        (titleMatch && t.title.toLowerCase().includes(titleMatch))
    );
    if (!target) return { isError: true, ...mcpText("Matching task not found.") };

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (typeof args.title === "string" && args.title.trim()) patch.title = args.title.trim();
    if (typeof args.priority === "string") patch.priority = args.priority;
    if (typeof args.status === "string") {
      patch.status = args.status;
      if (args.status.toLowerCase() !== "done") patch.completed_at = null;
    }
    if (typeof args.dueDate === "string") patch.due_date = args.dueDate.trim() || null;
    if (typeof args.estimatedMinutes === "number") patch.estimated_minutes = args.estimatedMinutes;
    if (typeof args.section === "string") patch.section_group = args.section;
    if (typeof args.notes === "string") patch.notes = args.notes;

    const { error } = await user.client
      .from("tasks")
      .update(patch)
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) return { isError: true, ...mcpText(`Failed to update task: ${error.message}`) };
    await recordMcpActivity(user, name, `Updated "${target.title}"`, true);
    return mcpUiResult(user, "tasks", {
      updated: { id: target.id, title: patch.title || target.title, patch },
    });
  }

  if (name === "delete_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const taskId = args.taskId ? String(args.taskId).trim() : "";
    const titleMatch = args.titleMatch ? String(args.titleMatch).trim().toLowerCase() : "";
    const target = tasks.find(
      (t) =>
        (taskId && t.id === taskId) ||
        (titleMatch && t.title.toLowerCase().includes(titleMatch))
    );
    if (!target) return { isError: true, ...mcpText("Matching task not found.") };

    const { error } = await user.client
      .from("tasks")
      .delete()
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) return { isError: true, ...mcpText(`Failed to delete task: ${error.message}`) };
    await recordMcpActivity(user, name, `Deleted "${target.title}"`, true);
    return mcpUiResult(user, "tasks", { deleted: { id: target.id, title: target.title } });
  }

  if (name === "batch_tasks") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const action = String(args.action || "");
    const today = getTodayYmd();
    const nowIso = new Date().toISOString();
    const ids = Array.isArray(args.taskIds) ? args.taskIds.map(String) : [];
    const matches = Array.isArray(args.titleMatches)
      ? args.titleMatches.map((s) => String(s).toLowerCase())
      : [];

    let targets: TaskItem[] = [];
    if (action === "reschedule_overdue_to_today") {
      targets = tasks.filter(
        (t) => !isTaskDoneStatus(t) && Boolean(t.due_date && t.due_date < today)
      );
      for (const t of targets) {
        await user.client
          .from("tasks")
          .update({ due_date: today, section_group: "today", updated_at: nowIso })
          .eq("id", t.id)
          .eq("user_id", user.userId);
      }
    } else {
      targets = tasks.filter(
        (t) =>
          ids.includes(t.id) ||
          matches.some((m) => m && t.title.toLowerCase().includes(m))
      );
      for (const t of targets) {
        const patch: Record<string, unknown> = { updated_at: nowIso };
        if (action === "complete_many") {
          patch.status = "Done";
          patch.completed_at = nowIso;
        } else if (action === "move_section" && typeof args.section === "string") {
          patch.section_group = args.section;
        } else if (action === "set_priority" && typeof args.priority === "string") {
          patch.priority = args.priority as TaskPriority;
        }
        await user.client
          .from("tasks")
          .update(patch)
          .eq("id", t.id)
          .eq("user_id", user.userId);
      }
    }

    const summary = `Batch ${action} applied to ${targets.length} tasks`;
    await recordMcpActivity(user, name, summary, true);
    return mcpUiResult(user, "tasks", {
      ok: true,
      action,
      affectedCount: targets.length,
      affectedTitles: targets.map((t) => t.title),
    });
  }

  if (name === "manage_subtasks") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const taskId = args.taskId ? String(args.taskId).trim() : "";
    const taskMatch = args.taskTitleMatch ? String(args.taskTitleMatch).trim().toLowerCase() : "";
    const target = tasks.find(
      (t) =>
        (taskId && t.id === taskId) ||
        (taskMatch && t.title.toLowerCase().includes(taskMatch))
    );
    if (!target) return { isError: true, ...mcpText("Matching parent task not found.") };

    const action = String(args.action || "add");
    const subTitle = String(args.subtaskTitle || "").trim();
    if (!subTitle) return { isError: true, ...mcpText("subtaskTitle is required.") };

    let nextSubs: SubTask[] = Array.isArray(target.subtasks) ? [...target.subtasks] : [];
    const nowIso = new Date().toISOString();
    if (action === "add") {
      nextSubs.push({
        id: `sub-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title: subTitle,
        completed: false,
        created_at: nowIso,
      });
    } else if (action === "toggle") {
      nextSubs = nextSubs.map((s) =>
        s.title.toLowerCase().includes(subTitle.toLowerCase())
          ? { ...s, completed: !s.completed }
          : s
      );
    } else if (action === "delete") {
      nextSubs = nextSubs.filter(
        (s) => !s.title.toLowerCase().includes(subTitle.toLowerCase())
      );
    }

    const { error } = await user.client
      .from("tasks")
      .update({ subtasks: nextSubs, updated_at: nowIso })
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) return { isError: true, ...mcpText(`Failed to update subtasks: ${error.message}`) };
    await recordMcpActivity(user, name, `${action} subtask "${subTitle}" on "${target.title}"`, true);
    return mcpUiResult(user, "tasks", { taskId: target.id, subtasks: nextSubs });
  }

  if (name === "auto_plan_my_day") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const today = getTodayYmd();
    const dow = new Date().getDay();
    const now = new Date();
    const defaultStartMin = Math.max(
      9 * 60,
      Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15
    );
    const startMin =
      typeof args.startTime === "string" && args.startTime.includes(":")
        ? parseMinutes(args.startTime)
        : Math.min(defaultStartMin, 20 * 60);
    const endMin =
      typeof args.endTime === "string" && args.endTime.includes(":")
        ? parseMinutes(args.endTime)
        : 21 * 60 + 30;
    const maxFocus = Math.min(120, Math.max(25, Number(args.maxFocusMinutes) || 50));
    const breakMins = Math.min(30, Math.max(5, Number(args.breakMinutes) || 10));

    // Locked recurring classes today
    const lockedBlocks: MyDayBlock[] = (cfg.recurringClasses || [])
      .filter((c) => Array.isArray(c.days) && c.days.includes(dow))
      .map((c, idx) => ({
        id: `mdb-cls-${idx}-${Date.now().toString(36)}`,
        taskId: null,
        title: `🎓 ${c.title}`,
        startTime: c.startTime,
        endTime: c.endTime,
        durationMinutes: calcDurationMinutes(c.startTime, c.endTime),
        notes: c.location ? `Locked class · ${c.location}` : "Locked class",
        completed: parseMinutes(c.endTime) <= startMin,
        isCalendarEvent: true,
      }))
      .sort((a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime));

    const priorityScore: Record<string, number> = {
      Urgent: 0,
      High: 1,
      Medium: 2,
      Low: 3,
    };
    const candidates = tasks
      .filter((t) => !isTaskDoneStatus(t))
      .sort((a, b) => {
        const aOver = a.due_date && a.due_date <= today ? 0 : 1;
        const bOver = b.due_date && b.due_date <= today ? 0 : 1;
        if (aOver !== bOver) return aOver - bOver;
        const pDiff =
          (priorityScore[a.priority] ?? 4) - (priorityScore[b.priority] ?? 4);
        if (pDiff !== 0) return pDiff;
        return (a.due_date || "9999-99-99").localeCompare(
          b.due_date || "9999-99-99"
        );
      })
      .slice(0, 10);

    const planned: MyDayBlock[] = [...lockedBlocks];
    let cursor = startMin;
    let taskIdx = 0;

    const overlapsLocked = (s: number, e: number) =>
      lockedBlocks.find((lb) => {
        const ls = parseMinutes(lb.startTime);
        const le = parseMinutes(lb.endTime);
        return s < le && e > ls;
      });

    while (cursor + 25 <= endMin && taskIdx < candidates.length) {
      const t = candidates[taskIdx];
      const dur = Math.min(
        maxFocus,
        Math.max(25, Number(t.estimated_minutes) || 45)
      );
      const conflict = overlapsLocked(cursor, cursor + dur);
      if (conflict) {
        cursor = parseMinutes(conflict.endTime) + breakMins;
        continue;
      }
      planned.push({
        id: `mdb-${Date.now().toString(36)}-${taskIdx}`,
        taskId: t.id,
        title: t.title,
        startTime: formatMinutes(cursor),
        endTime: formatMinutes(cursor + dur),
        durationMinutes: dur,
        priority: t.priority,
        notes: t.due_date ? `Due ${t.due_date}` : "",
        completed: false,
      });
      cursor += dur + breakMins;
      taskIdx += 1;
    }

    planned.sort((a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime));
    const nextSchedule: MyDaySchedule = {
      date: today,
      dayStartTime: formatMinutes(startMin),
      dayEndTime: formatMinutes(endMin),
      blocks: planned,
      aiSummary: `Auto-planned ${planned.length} blocks around locked classes.`,
      updatedAt: new Date().toISOString(),
    };

    await saveUserConfig(user, { ...cfg, myDaySchedule: nextSchedule });
    await recordMcpActivity(user, name, `Auto-planned ${planned.length} blocks`, true);
    return mcpUiResult(
      user,
      "my_day",
      { ok: true, blockCount: planned.length, schedule: nextSchedule },
      tasks
    );
  }

  if (name === "schedule_my_day") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    const todayYmd = getTodayYmd();
    const nowIso = new Date().toISOString();
    const current: MyDaySchedule = cfg.myDaySchedule || {
      date: todayYmd,
      dayStartTime: "08:00",
      dayEndTime: "22:00",
      blocks: [],
      updatedAt: nowIso,
    };
    let nextBlocks: MyDayBlock[] = [...current.blocks];
    let summary = "Updated My Day schedule";

    if (action === "add_block") {
      const title = String(args.title || "").trim();
      const startTime = String(args.startTime || "09:00");
      const endTime = String(args.endTime || "10:00");
      if (!title) return { isError: true, ...mcpText("Block title is required.") };
      nextBlocks.push({
        id: `mdb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        taskId: null,
        title,
        startTime,
        endTime,
        durationMinutes: calcDurationMinutes(startTime, endTime),
        notes: typeof args.notes === "string" ? args.notes : "",
        completed: false,
      });
      nextBlocks.sort((a, b) => a.startTime.localeCompare(b.startTime));
      summary = `Added "${title}" (${startTime}–${endTime})`;
    } else if (action === "replace_blocks" && Array.isArray(args.blocks)) {
      nextBlocks = (args.blocks as Array<Record<string, unknown>>).map((b, i) => {
        const st = String(b.startTime || "09:00");
        const et = String(b.endTime || "10:00");
        return {
          id: `mdb-${Date.now().toString(36)}-${i}`,
          taskId: null,
          title: String(b.title || "Focus Block").trim(),
          startTime: st,
          endTime: et,
          durationMinutes: calcDurationMinutes(st, et),
          notes: typeof b.notes === "string" ? b.notes : "",
          completed: false,
        };
      });
      summary = `Replaced My Day with ${nextBlocks.length} blocks`;
    } else if (action === "shift_blocks") {
      const delta = Number(args.shiftMinutes) || 0;
      const threshold = typeof args.afterTime === "string" ? parseMinutes(args.afterTime) : -1;
      nextBlocks = nextBlocks.map((b) => {
        const st = parseMinutes(b.startTime);
        if (b.completed || (threshold >= 0 && st < threshold)) return b;
        return {
          ...b,
          startTime: formatMinutes(st + delta),
          endTime: formatMinutes(parseMinutes(b.endTime) + delta),
        };
      });
      summary = `Shifted My Day blocks by ${delta >= 0 ? "+" : ""}${delta} min`;
    } else if (action === "complete_block") {
      const needle = String(args.title || "").trim().toLowerCase();
      nextBlocks = nextBlocks.map((b) =>
        b.title.toLowerCase().includes(needle)
          ? { ...b, completed: !b.completed }
          : b
      );
      summary = `Toggled block matching "${args.title}"`;
    } else {
      return { isError: true, ...mcpText(`Unsupported schedule_my_day action: ${action}`) };
    }

    const nextSchedule: MyDaySchedule = {
      ...current,
      date: todayYmd,
      blocks: nextBlocks,
      updatedAt: nowIso,
    };
    await saveUserConfig(user, { ...cfg, myDaySchedule: nextSchedule });
    await recordMcpActivity(user, name, summary, true);
    return mcpUiResult(user, "my_day", { ok: true, summary, schedule: nextSchedule });
  }

  if (name === "start_focus_flight") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const mins = Math.min(240, Math.max(5, Number(args.durationMinutes) || 45));
    const objective = String(args.objective || "Deep Focus").trim();
    const originCode = String(args.originCode || "JFK").toUpperCase().slice(0, 4);
    const destCode = String(args.destCode || "LHR").toUpperCase().slice(0, 4);
    const totalSeconds = mins * 60;
    const nowMs = Date.now();
    const flight = {
      phase: "airborne" as const,
      originCode,
      originCity: originCode,
      destCode,
      destCity: destCode,
      totalSeconds,
      deadlineMs: nowMs + totalSeconds * 1000,
      isPaused: false,
      pausedRemainingMs: 0,
      objective,
      updatedAt: new Date(nowMs).toISOString(),
    };

    await saveUserConfig(user, { ...cfg, activeFlight: flight });
    await recordMcpActivity(user, name, `Started ${mins}m flight ${originCode}→${destCode}: ${objective}`, true);
    return mcpUiResult(user, "my_day", { ok: true, activeFlight: flight });
  }

  if (name === "control_focus_flight") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const cur = cfg.activeFlight;
    if (!cur) return { isError: true, ...mcpText("No active Focus Flight to control.") };

    const action = String(args.action || "");
    const nowMs = Date.now();
    let nextFlight = { ...cur, updatedAt: new Date(nowMs).toISOString() };

    if (action === "pause" && !cur.isPaused) {
      nextFlight.isPaused = true;
      nextFlight.pausedRemainingMs = Math.max(0, cur.deadlineMs - nowMs);
    } else if (action === "resume" && cur.isPaused) {
      nextFlight.isPaused = false;
      nextFlight.deadlineMs = nowMs + Math.max(0, cur.pausedRemainingMs);
      nextFlight.pausedRemainingMs = 0;
    } else if (action === "extend") {
      const extraSec = Math.max(1, Number(args.extraMinutes) || 15) * 60;
      nextFlight.totalSeconds += extraSec;
      if (nextFlight.isPaused) {
        nextFlight.pausedRemainingMs += extraSec * 1000;
      } else {
        nextFlight.deadlineMs += extraSec * 1000;
      }
    } else if (action === "land") {
      nextFlight.phase = "landed";
      nextFlight.isPaused = false;
      nextFlight.pausedRemainingMs = 0;
      nextFlight.deadlineMs = nowMs;
    } else {
      return { isError: true, ...mcpText(`Invalid flight action: ${action}`) };
    }

    await saveUserConfig(user, { ...cfg, activeFlight: nextFlight });
    await recordMcpActivity(user, name, `Flight ${action}: ${cur.objective}`, true);
    return mcpUiResult(user, "my_day", { ok: true, action, activeFlight: nextFlight });
  }

  if (name === "manage_exams_and_classes") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    const title = String(args.title || "").trim();
    let exams: ExamAutopilotItem[] = [...(cfg.customExams || [])];
    let classes: RecurringClassBlock[] = [...(cfg.recurringClasses || [])];

    if (action === "add_exam") {
      if (!title) return { isError: true, ...mcpText("Exam title is required.") };
      exams.push({
        id: `ex-${Date.now().toString(36)}`,
        title,
        courseCode: typeof args.courseCode === "string" ? args.courseCode : undefined,
        examDateYmd: String(args.examDateYmd || getTodayYmd()),
        targetGrade: typeof args.targetGrade === "number" ? args.targetGrade : undefined,
      });
    } else if (action === "remove_exam") {
      exams = exams.filter((e) => !e.title.toLowerCase().includes(title.toLowerCase()));
    } else if (action === "add_recurring_class") {
      if (!title) return { isError: true, ...mcpText("Class title is required.") };
      classes.push({
        id: `cls-${Date.now().toString(36)}`,
        title,
        courseCode: typeof args.courseCode === "string" ? args.courseCode : undefined,
        days: Array.isArray(args.days) ? args.days.map(Number) : [1, 3, 5],
        startTime: String(args.startTime || "09:00"),
        endTime: String(args.endTime || "10:00"),
      });
    } else if (action === "remove_recurring_class") {
      classes = classes.filter((c) => !c.title.toLowerCase().includes(title.toLowerCase()));
    } else {
      return { isError: true, ...mcpText(`Unknown action: ${action}`) };
    }

    await saveUserConfig(user, {
      ...cfg,
      customExams: exams,
      recurringClasses: classes,
    });
    await recordMcpActivity(user, name, `${action}: ${title}`, true);
    return mcpUiResult(user, "academics", {
      ok: true,
      action,
      upcomingExamsCount: exams.length,
      recurringClassesCount: classes.length,
    });
  }

  if (name === "manage_journey") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const jState = cfg.journeyState;
    if (!jState || !Array.isArray(jState.journeys) || jState.journeys.length === 0) {
      return { isError: true, ...mcpText("No journeys found in Kite.") };
    }
    const matchTitle = String(args.journeyTitleMatch || "").trim().toLowerCase();
    const targetIdx = matchTitle
      ? jState.journeys.findIndex((j) => j.title.toLowerCase().includes(matchTitle))
      : jState.journeys.findIndex((j) => j.id === jState.activeJourneyId);
    const idx = targetIdx >= 0 ? targetIdx : 0;

    const action = String(args.action || "");
    const mTitle = String(args.milestoneTitle || "").trim();
    const cpTitle = String(args.checkpointTitle || "").trim();
    const nowIso = new Date().toISOString();

    const journeys = jState.journeys.map((j, i) => {
      if (i !== idx) return j;
      let milestones = [...j.milestones];

      if (action === "add_milestone" && mTitle) {
        milestones.push({
          id: `ms-${Date.now().toString(36)}`,
          title: mTitle,
          timeframe: String(args.timeframe || "Upcoming"),
          category: "custom",
          status: "upcoming",
          checkpoints: [],
          orderIndex: milestones.length,
          createdAt: nowIso,
        });
      } else if (action === "complete_milestone" && mTitle) {
        milestones = milestones.map((m) =>
          m.title.toLowerCase().includes(mTitle.toLowerCase())
            ? {
                ...m,
                status: m.status === "completed" ? "in_progress" : "completed",
                completedAt: m.status === "completed" ? null : nowIso,
              }
            : m
        );
      } else if (action === "add_checkpoint" && mTitle && cpTitle) {
        milestones = milestones.map((m) =>
          m.title.toLowerCase().includes(mTitle.toLowerCase())
            ? {
                ...m,
                checkpoints: [
                  ...(m.checkpoints || []),
                  { id: `cp-${Date.now().toString(36)}`, title: cpTitle, completed: false },
                ],
              }
            : m
        );
      } else if (action === "toggle_checkpoint" && cpTitle) {
        milestones = milestones.map((m) => ({
          ...m,
          checkpoints: (m.checkpoints || []).map((cp) =>
            cp.title.toLowerCase().includes(cpTitle.toLowerCase())
              ? { ...cp, completed: !cp.completed }
              : cp
          ),
        }));
      }

      return { ...j, milestones, updatedAt: nowIso };
    });

    await saveUserConfig(user, {
      ...cfg,
      journeyState: { ...jState, journeys },
    });
    const summary = `${action} on journey "${journeys[idx].title}"`;
    await recordMcpActivity(user, name, summary, true);
    return mcpUiResult(user, "prowrite", { ok: true, summary, journey: journeys[idx].title });
  }

  if (name === "save_prowrite_update") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const nowIso = new Date().toISOString();
    const pw = cfg.prowriteState || {
      activeDocId: null,
      documents: [],
      personalMemory: null,
      updatedAt: nowIso,
    };
    const action = String(args.action || "");

    if (action === "append_brag_sheet") {
      const entry = String(args.bragSheetEntry || "").trim();
      if (!entry) return { isError: true, ...mcpText("bragSheetEntry is required.") };
      const existingRaw = pw.personalMemory?.rawBragSheet || "";
      const nextRaw = existingRaw ? `${existingRaw}\n- ${entry}` : `- ${entry}`;
      const nextPw = {
        ...pw,
        personalMemory: {
          rawBragSheet: nextRaw,
          condensedBank: pw.personalMemory?.condensedBank || "",
          voiceNotes: pw.personalMemory?.voiceNotes || "",
          updatedAt: nowIso,
        },
        updatedAt: nowIso,
      };
      await saveUserConfig(user, { ...cfg, prowriteState: nextPw });
      await recordMcpActivity(user, name, `Added Brag Sheet entry`, true);
      return mcpUiResult(user, "prowrite", { ok: true, addedToBragSheet: entry });
    }

    const docs = [...pw.documents];
    const q = String(args.documentTitleOrId || "").trim().toLowerCase();
    const docIdx = q
      ? docs.findIndex(
          (d) => d.id.toLowerCase() === q || d.title.toLowerCase().includes(q)
        )
      : docs.findIndex((d) => d.id === pw.activeDocId);
    const idx = docIdx >= 0 ? docIdx : 0;
    if (!docs[idx]) return { isError: true, ...mcpText("No ProWrite document found.") };

    if (action === "add_idea") {
      const ideaTitle = String(args.ideaTitle || "").trim();
      if (!ideaTitle) return { isError: true, ...mcpText("ideaTitle is required.") };
      docs[idx] = {
        ...docs[idx],
        ideas: [
          ...docs[idx].ideas,
          {
            id: makeProWriteId("idea"),
            title: ideaTitle,
            angle: String(args.ideaAngle || ""),
            personalHook: String(args.ideaHook || ""),
            status: "proposed",
          },
        ],
        updatedAt: nowIso,
      };
    } else if (action === "update_section") {
      const secMatch = String(args.sectionTitleMatch || "").trim().toLowerCase();
      const content = String(args.sectionContent || "");
      docs[idx] = {
        ...docs[idx],
        sections: docs[idx].sections.map((s) =>
          !secMatch || s.title.toLowerCase().includes(secMatch)
            ? { ...s, content, status: "writing" as const }
            : s
        ),
        updatedAt: nowIso,
      };
    } else {
      return { isError: true, ...mcpText(`Unsupported save_prowrite_update action: ${action}`) };
    }

    await saveUserConfig(user, {
      ...cfg,
      prowriteState: { ...pw, documents: docs, updatedAt: nowIso },
    });
    await recordMcpActivity(user, name, `${action} on "${docs[idx].title}"`, true);
    return mcpUiResult(user, "prowrite", { ok: true, document: docs[idx].title, action });
  }

  if (name === "append_study_notes") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const md = String(args.markdown || "").trim();
    if (!md) return { isError: true, ...mcpText("markdown content is required.") };
    if (!cfg.studySession?.syllabus) {
      return { isError: true, ...mcpText("No active my flo study track found.") };
    }

    const existing = cfg.studySession.syllabus.notesheetMd || "";
    const nextMd = existing ? `${existing}\n\n${md}` : md;
    await saveUserConfig(user, {
      ...cfg,
      studySession: {
        ...cfg.studySession,
        syllabus: {
          ...cfg.studySession.syllabus,
          notesheetMd: nextMd,
        },
      },
    });
    await recordMcpActivity(user, name, `Appended ${md.length} chars to my flo notesheet`, true);
    return mcpUiResult(user, "flo", {
      ok: true,
      syllabus: cfg.studySession.syllabus.title,
      totalLength: nextMd.length,
    });
  }

  if (name === "log_mistake") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const topic = String(args.topic || "").trim();
    const question = String(args.question || "").trim();
    const correctAnswer = String(args.correctAnswer || "").trim();
    if (!topic || !question || !correctAnswer) {
      return { isError: true, ...mcpText("topic, question, and correctAnswer are required.") };
    }

    const item: StudyMistakeItem = {
      id: `mst-${Date.now().toString(36)}`,
      topic,
      subtopic: String(args.subtopic || topic),
      question,
      wrongAnswer: String(args.wrongAnswer || ""),
      correctAnswer,
      explanation: String(args.explanation || ""),
      intervalDays: 1,
      nextReviewYmd: addDaysYmd(1),
      reviewCount: 0,
      createdAt: new Date().toISOString(),
    };
    const nextMistakes = [item, ...(cfg.studyMistakes || [])];
    await saveUserConfig(user, { ...cfg, studyMistakes: nextMistakes });
    await recordMcpActivity(user, name, `Logged Mistake Vault item: ${topic}`, true);
    return mcpUiResult(user, "flo", { ok: true, logged: item });
  }

  if (name === "review_mistake_vault") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const mistakeId = String(args.mistakeId || "").trim();
    const rating = String(args.rating || "good");
    const list = cfg.studyMistakes || [];
    const target = list.find((m) => m.id === mistakeId);
    if (!target) return { isError: true, ...mcpText("Mistake Vault item not found.") };

    const nextInterval =
      rating === "again"
        ? 1
        : rating === "easy"
        ? Math.min(45, Math.max(4, Math.round((target.intervalDays || 1) * 3)))
        : Math.min(30, Math.max(3, Math.round((target.intervalDays || 1) * 2)));

    const nextReviewYmd = addDaysYmd(nextInterval);
    const updatedList = list.map((m) =>
      m.id === mistakeId
        ? {
            ...m,
            intervalDays: nextInterval,
            nextReviewYmd,
            reviewCount: (m.reviewCount || 0) + 1,
          }
        : m
    );

    await saveUserConfig(user, { ...cfg, studyMistakes: updatedList });
    await recordMcpActivity(
      user,
      name,
      `Reviewed "${target.topic}" (${rating} → +${nextInterval}d)`,
      true
    );
    return mcpUiResult(user, "flo", {
      ok: true,
      mistakeId,
      nextIntervalDays: nextInterval,
      nextReviewYmd,
    });
  }

  if (name === "save_memory_note") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const content = String(args.content || "").trim();
    if (!content) return { isError: true, ...mcpText("content is required.") };
    const target = String(args.target || "memory_note");

    if (target === "skills_md") {
      const existing = (cfg.personalSkillsMd || "").trim();
      const nextSkills = existing ? `${existing}\n- ${content}` : `- ${content}`;
      await saveUserConfig(user, { ...cfg, personalSkillsMd: nextSkills });
      await recordMcpActivity(user, name, `Appended rule to skills.md`, true);
      return mcpText({ ok: true, target: "skills_md", rule: content });
    }

    const category = (args.category as MemoryNoteCategory) || "general";
    const note = {
      id: `mem-${Date.now().toString(36)}`,
      category,
      content,
      createdAt: new Date().toISOString(),
    };
    const nextNotes = [note, ...(cfg.memoryNotes || [])];
    await saveUserConfig(user, { ...cfg, memoryNotes: nextNotes });
    await recordMcpActivity(user, name, `Saved memory note (${category})`, true);
    return mcpText({ ok: true, saved: note });
  }

  return { isError: true, ...mcpText(`Unknown tool: ${name}`) };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function DELETE() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(request: Request) {
  const accept = (request.headers.get("accept") || "").toLowerCase();
  // Per MCP StreamableHTTP spec: stateless servers that don't open a GET SSE stream
  // must return 405 when a client (like ChatGPT) probes GET with Accept: text/event-stream.
  if (accept.includes("text/event-stream")) {
    return new NextResponse("Method Not Allowed", {
      status: 405,
      headers: {
        ...CORS_HEADERS,
        Allow: "POST, DELETE, OPTIONS",
      },
    });
  }

  return NextResponse.json(
    {
      name: SERVER_INFO.name,
      version: SERVER_INFO.version,
      transport: "streamable-http",
      mcpApps: true,
      uiResource: KITE_STUDIO_RESOURCE_URI,
      auth: "Bearer kt_mcp_<token> or ?key=kt_mcp_<token> (required on POST before any data is accessed)",
    },
    { headers: CORS_HEADERS }
  );
}

const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
]);

interface JsonRpcReq {
  jsonrpc?: string;
  id?: unknown;
  method?: string;
  params?: Record<string, unknown>;
}

async function handleSingleRpc(
  authUser: AuthenticatedKiteUser,
  msg: JsonRpcReq
): Promise<{ isNotification: boolean; payload: unknown }> {
  const { id, method, params = {} } = msg;
  const hasId = id !== undefined && id !== null;

  if (!method || typeof method !== "string") {
    return {
      isNotification: false,
      payload: {
        jsonrpc: "2.0",
        id: id ?? null,
        error: { code: -32600, message: "Invalid Request: missing method" },
      },
    };
  }

  if (method.startsWith("notifications/") || !hasId) {
    return { isNotification: true, payload: null };
  }

  if (method === "initialize") {
    const reqVer =
      typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.has(reqVer)
      ? reqVer
      : MCP_PROTOCOL_VERSION;
    return {
      isNotification: false,
      payload: {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiatedVersion,
          capabilities: {
            tools: { listChanged: false },
            resources: { listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
          instructions:
            "Kite is the user's personal student & productivity workspace (tasks, My Day schedule, Focus Flight, Canvas grades/exams, my flo study studio, ProWrite essays & Brag Sheet, and my journey). Call get_memory_and_skills before scheduling. To embed localized interactive UI widgets anywhere in your reply, call list_ui_blocks and place markers like ❖🪁[tasks]🪁❖ or ❖🪁[my_day]🪁❖ directly on their own line (no code block needed).",
        },
      },
    };
  }

  if (method === "ping") {
    return { isNotification: false, payload: { jsonrpc: "2.0", id, result: {} } };
  }

  if (method === "roots/list") {
    return {
      isNotification: false,
      payload: { jsonrpc: "2.0", id, result: { roots: [] } },
    };
  }

  if (method === "logging/setLevel") {
    return { isNotification: false, payload: { jsonrpc: "2.0", id, result: {} } };
  }

  if (method === "tools/list") {
    return {
      isNotification: false,
      payload: {
        jsonrpc: "2.0",
        id,
        result: { tools: buildToolCatalog(authUser.allowWrites) },
      },
    };
  }

  if (method === "tools/call") {
    const toolName = String(params.name || "").trim();
    const toolArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};
    const result = await executeTool(authUser, toolName, toolArgs);
    return { isNotification: false, payload: { jsonrpc: "2.0", id, result } };
  }

  if (method === "prompts/list") {
    return {
      isNotification: false,
      payload: { jsonrpc: "2.0", id, result: { prompts: MCP_PROMPTS } },
    };
  }

  if (method === "prompts/get") {
    const promptName = String(params.name || "").trim();
    const pArgs = (params.arguments || {}) as Record<string, string>;

    if (promptName === "morning_brief") {
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          result: {
            description: "Interactive Kite Studio morning briefing",
            messages: [
              {
                role: "user",
                content: {
                  type: "text",
                  text: "Call `open_kite_studio` (tab: 'overview') and `get_memory_and_skills`, then give me a sharp morning brief alongside the interactive Kite Studio card.",
                },
              },
            ],
          },
        },
      };
    }
    if (promptName === "plan_my_day") {
      const startHint = pArgs.start_time ? ` starting at ${pArgs.start_time}` : "";
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          result: {
            description: "Smart Auto-Plan My Day schedule",
            messages: [
              {
                role: "user",
                content: {
                  type: "text",
                  text: `Check \`get_memory_and_skills\`, then build a balanced My Day schedule${startHint} using \`auto_plan_my_day\` (or \`schedule_my_day\`) so I can interact with the timeline card.`,
                },
              },
            ],
          },
        },
      };
    }
    if (promptName === "exam_triage") {
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          result: {
            description: "Exam, What-If calculator & Mistake Vault triage",
            messages: [
              {
                role: "user",
                content: {
                  type: "text",
                  text: "Call `calculate_grade_what_if` and `get_my_flo`, then give me a prioritized study plan based on my Canvas grades, upcoming exams, and Mistake Vault.",
                },
              },
            ],
          },
        },
      };
    }
    if (promptName === "essay_coach") {
      const essayHint = pArgs.essay_title ? ` focusing on "${pArgs.essay_title}"` : "";
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          result: {
            description: "ProWrite essay coaching session",
            messages: [
              {
                role: "user",
                content: {
                  type: "text",
                  text: `Call \`get_prowrite\` (with includeBragSheet: true)${essayHint}, review my draft and Personal Brag Sheet, and suggest high-impact edits.`,
                },
              },
            ],
          },
        },
      };
    }
    return {
      isNotification: false,
      payload: {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown prompt: ${promptName}` },
      },
    };
  }

  if (method === "resources/list") {
    return {
      isNotification: false,
      payload: {
        jsonrpc: "2.0",
        id,
        result: {
          resources: [
            {
              uri: KITE_STUDIO_RESOURCE_URI,
              name: "Kite Studio Interactive MCP App",
              description:
                "Interactive 6-tab Kite workspace UI (Overview, My Day, Tasks, Academics What-If, Study Flo Flashcards, ProWrite & Journeys)",
              mimeType: KITE_STUDIO_MIME_TYPE,
              _meta: {
                ui: {
                  prefersBorder: false,
                  csp: {
                    connectDomains: [],
                    resourceDomains: [],
                  },
                },
              },
            },
            {
              uri: "kite://daily-brief",
              name: "Kite Daily Overview",
              description: "Full snapshot of tasks, my day, Canvas, Journey, Flo, and ProWrite",
              mimeType: "application/json",
            },
            {
              uri: "kite://tasks",
              name: "Open Kite Tasks",
              description: "All open tasks in Kite my tasks",
              mimeType: "application/json",
            },
            {
              uri: "kite://my-day",
              name: "Today's my day Schedule",
              description: "Time-blocked schedule and active Focus Flight",
              mimeType: "application/json",
            },
            {
              uri: "kite://prowrite-memory",
              name: "ProWrite Brag Sheet & Writings",
              description: "Personal Brag Sheet, voice notes, and saved essays",
              mimeType: "application/json",
            },
            {
              uri: "kite://skills-and-memory",
              name: "Personal Agent Rules (skills.md) & Memory",
              description: "User's Kite personal rules and Life Context memory notes",
              mimeType: "application/json",
            },
          ],
        },
      },
    };
  }

  if (method === "resources/read") {
    const uri = String(params.uri || "").trim();
    if (uri === KITE_STUDIO_RESOURCE_URI) {
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          result: {
            contents: [
              {
                uri: KITE_STUDIO_RESOURCE_URI,
                mimeType: KITE_STUDIO_MIME_TYPE,
                text: KITE_STUDIO_HTML,
                _meta: {
                  ui: {
                    prefersBorder: false,
                    csp: {
                      connectDomains: [],
                      resourceDomains: [],
                    },
                  },
                },
              },
            ],
          },
        },
      };
    }

    let resText = "{}";
    if (uri === "kite://daily-brief") {
      const r = await executeTool(authUser, "get_kite_overview", {});
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://tasks") {
      const r = await executeTool(authUser, "list_tasks", { status: "open" });
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://my-day") {
      const r = await executeTool(authUser, "get_my_day", {});
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://prowrite-memory") {
      const r = await executeTool(authUser, "get_prowrite", { includeBragSheet: true });
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://skills-and-memory") {
      const r = await executeTool(authUser, "get_memory_and_skills", {});
      resText = r.content[0]?.text || "{}";
    } else {
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        },
      };
    }
    return {
      isNotification: false,
      payload: {
        jsonrpc: "2.0",
        id,
        result: { contents: [{ uri, mimeType: "application/json", text: resText }] },
      },
    };
  }

  return {
    isNotification: false,
    payload: {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    },
  };
}

export async function POST(request: Request) {
  // 1. ALWAYS enforce cryptographic key check BEFORE touching any user data!
  const auth = await authenticateMcpRequest(request);
  if (!auth.ok) {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32001, message: auth.error },
      },
      {
        status: auth.status,
        headers: {
          ...CORS_HEADERS,
          "WWW-Authenticate": 'Bearer realm="kite-mcp"',
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON body", 400);
  }

  const accept = (request.headers.get("accept") || "").toLowerCase();
  const wantsSseOnly =
    accept.includes("text/event-stream") && !accept.includes("application/json");
  const responseHeaders: Record<string, string> = {
    ...CORS_HEADERS,
  };

  const respondPayload = (payload: unknown) => {
    if (wantsSseOnly) {
      const sseBody = `event: message\ndata: ${JSON.stringify(payload)}\n\n`;
      return new NextResponse(sseBody, {
        status: 200,
        headers: {
          ...responseHeaders,
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
        },
      });
    }
    return NextResponse.json(payload, { headers: responseHeaders });
  };

  if (Array.isArray(body)) {
    const results = [];
    for (const item of body) {
      if (item && typeof item === "object") {
        const res = await handleSingleRpc(auth.user, item as JsonRpcReq);
        if (!res.isNotification && res.payload !== null) {
          results.push(res.payload);
        }
      }
    }
    if (results.length === 0) {
      return new NextResponse(null, { status: 202, headers: responseHeaders });
    }
    return respondPayload(results);
  }

  if (!body || typeof body !== "object") {
    return jsonRpcError(null, -32600, "Invalid JSON-RPC request", 400);
  }

  const res = await handleSingleRpc(auth.user, body as JsonRpcReq);
  if (res.isNotification || res.payload === null) {
    return new NextResponse(null, { status: 202, headers: responseHeaders });
  }
  return respondPayload(res.payload);
}

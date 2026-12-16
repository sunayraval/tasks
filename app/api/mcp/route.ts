import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  createClient as createSupabaseAdmin,
  SupabaseClient,
} from "@supabase/supabase-js";
import {
  McpActivityEntry,
  MemoryNoteCategory,
  MyDayBlock,
  MyDaySchedule,
  StudyMistakeItem,
  SubTask,
  TaskItem,
  WorkspaceConfig,
  computeJourneyProgress,
  computeSyllabusProgress,
} from "@/types/taskit";
import {
  computeProWriteWordCount,
  getEffectiveDocumentText,
  makeProWriteId,
} from "@/types/prowrite";
import { isTaskDoneStatus } from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MCP_PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "kite-mcp",
  version: "2.0.0",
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

function buildToolCatalog(allowWrites: boolean) {
  const readTools = [
    {
      name: "get_kite_overview",
      description:
        "Get a complete snapshot of the user's Kite workspace: open tasks, today's my day schedule, Focus Flight, Canvas grades, recurring classes, upcoming exams, active my journey milestone, my flo study track, active ProWrite essays, and memory/skills status.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
    },
    {
      name: "list_tasks",
      description:
        "List tasks from Kite my tasks with optional filtering by status, priority, section, or search keyword.",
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
    },
    {
      name: "get_my_day",
      description:
        "Retrieve today's time-blocked my day schedule, completion progress, locked recurring classes, and active Focus Flight status.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
    },
    {
      name: "get_academics",
      description:
        "Retrieve live Canvas LMS grades, open Canvas assignments, upcoming tracked exams, and recurring class schedule.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
    },
    {
      name: "get_my_journey",
      description:
        "Retrieve the user's my journey goals, milestones, checkpoints/subtasks, and overall progress.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
    },
    {
      name: "get_my_flo",
      description:
        "Retrieve the user's active my flo study syllabus, mastery percentage, Mistake Vault due items, highlights, and notesheet Markdown.",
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
    },
    {
      name: "get_prowrite",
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
    },
    {
      name: "get_memory_and_skills",
      description:
        "Retrieve the user's Kite Life Context memory notes and personal agent rules (skills.md). Always check this before building schedules or making personal recommendations so you follow their rules.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
    },
  ];

  const writeTools = allowWrites
    ? [
        {
          name: "create_task",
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
        },
        {
          name: "complete_task",
          description: "Mark an open Kite task as Done by taskId or title match.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              titleMatch: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
        },
        {
          name: "update_task",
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
        },
        {
          name: "delete_task",
          description: "Permanently delete a Kite task by taskId or title match.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              titleMatch: { type: "string" },
            },
          },
          annotations: DESTRUCTIVE_ANNOTATIONS,
        },
        {
          name: "manage_subtasks",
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
        },
        {
          name: "schedule_my_day",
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
        },
        {
          name: "start_focus_flight",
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
        },
        {
          name: "manage_journey",
          description:
            "Add a milestone, toggle/complete a milestone, or add/toggle a checkpoint inside the active my journey roadmap.",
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
        },
        {
          name: "save_prowrite_update",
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
        },
        {
          name: "append_study_notes",
          description: "Append Markdown notes or bullet points to the user's active my flo study notesheet.",
          inputSchema: {
            type: "object",
            required: ["markdown"],
            properties: {
              markdown: { type: "string", description: "Markdown content to append" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
        },
        {
          name: "log_mistake",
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
        },
        {
          name: "save_memory_note",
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
        },
      ]
    : [];

  return [...readTools, ...writeTools];
}

const MCP_PROMPTS = [
  {
    name: "morning_brief",
    description: "Get a crisp morning briefing of today's My Day schedule, urgent tasks, Canvas grades, and upcoming exams.",
    arguments: [],
  },
  {
    name: "plan_my_day",
    description: "Build an optimal time-blocked My Day schedule around locked classes, deadlines, and your personal skills.md rules.",
    arguments: [
      {
        name: "start_time",
        description: "Optional start time (e.g. '3:00 PM')",
        required: false,
      },
    ],
  },
  {
    name: "exam_triage",
    description: "Analyze upcoming exams, Canvas grades, and Mistake Vault due items to create a prioritized study plan.",
    arguments: [],
  },
  {
    name: "essay_coach",
    description: "Pull your active ProWrite essay and Personal Brag Sheet to coach your next draft or outline.",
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

  // --- READ TOOLS ---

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
    return mcpText({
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
    });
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
    return mcpText({ count: filtered.length, tasks: filtered });
  }

  if (name === "get_my_day") {
    await recordMcpActivity(user, name, "Fetched My Day schedule & Flight status", true);
    return mcpText({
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
    return mcpText({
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
    });
  }

  if (name === "get_my_journey") {
    const journeys = cfg.journeyState?.journeys || [];
    await recordMcpActivity(user, name, `Fetched ${journeys.length} journeys`, true);
    return mcpText({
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
    return mcpText({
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
    return mcpText({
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
          "Write access is disabled. Enable 'Allow MCP Write Tools' in Kite Settings → Sync & Alerts."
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
    return mcpText({ created: data });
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
    return mcpText({ completed: { id: target.id, title: target.title } });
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
    if (typeof args.status === "string") patch.status = args.status;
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
    return mcpText({ updated: { id: target.id, title: patch.title || target.title, patch } });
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
    return mcpText({ deleted: { id: target.id, title: target.title } });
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
    return mcpText({ taskId: target.id, subtasks: nextSubs });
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
        b.title.toLowerCase().includes(needle) ? { ...b, completed: true } : b
      );
      summary = `Marked block matching "${args.title}" complete`;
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
    return mcpText({ ok: true, summary, schedule: nextSchedule });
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
    return mcpText({ ok: true, activeFlight: flight });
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
            ? { ...m, status: "completed", completedAt: nowIso }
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
    return mcpText({ ok: true, summary, journey: journeys[idx].title });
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
      return mcpText({ ok: true, addedToBragSheet: entry });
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
    return mcpText({ ok: true, document: docs[idx].title, action });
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
    return mcpText({ ok: true, syllabus: cfg.studySession.syllabus.title, totalLength: nextMd.length });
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
    return mcpText({ ok: true, logged: item });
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

export async function GET() {
  return NextResponse.json(
    {
      name: SERVER_INFO.name,
      version: SERVER_INFO.version,
      transport: "streamable-http",
      auth: "Bearer kt_mcp_<token> or ?key=kt_mcp_<token> (required on POST before any data is accessed)",
    },
    { headers: CORS_HEADERS }
  );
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

  let body: {
    jsonrpc?: string;
    id?: unknown;
    method?: string;
    params?: Record<string, unknown>;
  };
  try {
    body = await request.json();
  } catch {
    return jsonRpcError(null, -32700, "Parse error: invalid JSON body", 400);
  }

  const { id, method, params = {} } = body;

  if (method === "initialize") {
    return jsonRpcResult(id, {
      protocolVersion: MCP_PROTOCOL_VERSION,
      capabilities: {
        tools: { listChanged: false },
        resources: { listChanged: false },
        prompts: { listChanged: false },
      },
      serverInfo: SERVER_INFO,
    });
  }

  if (method === "notifications/initialized") {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }

  if (method === "ping") {
    return jsonRpcResult(id, {});
  }

  if (method === "tools/list") {
    return jsonRpcResult(id, {
      tools: buildToolCatalog(auth.user.allowWrites),
    });
  }

  if (method === "tools/call") {
    const toolName = String(params.name || "").trim();
    const toolArgs =
      params.arguments && typeof params.arguments === "object"
        ? (params.arguments as Record<string, unknown>)
        : {};
    const result = await executeTool(auth.user, toolName, toolArgs);
    return jsonRpcResult(id, result);
  }

  if (method === "prompts/list") {
    return jsonRpcResult(id, { prompts: MCP_PROMPTS });
  }

  if (method === "prompts/get") {
    const promptName = String(params.name || "").trim();
    const pArgs = (params.arguments || {}) as Record<string, string>;

    if (promptName === "morning_brief") {
      return jsonRpcResult(id, {
        description: "Morning briefing from Kite",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Call `get_kite_overview` and `get_memory_and_skills`, then give me a sharp, concise morning brief: today's My Day blocks, top 3 urgent tasks, any upcoming exams/grades to watch, and one recommended first Focus Flight.",
            },
          },
        ],
      });
    }
    if (promptName === "plan_my_day") {
      const startHint = pArgs.start_time ? ` starting at ${pArgs.start_time}` : "";
      return jsonRpcResult(id, {
        description: "Build an optimal My Day schedule",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Call \`get_kite_overview\`, \`get_my_day\`, and \`get_memory_and_skills\`. Respecting my locked recurring classes and personal skills.md rules, build a realistic time-blocked My Day schedule${startHint} and save it using \`schedule_my_day\`.`,
            },
          },
        ],
      });
    }
    if (promptName === "exam_triage") {
      return jsonRpcResult(id, {
        description: "Exam & Canvas grade triage",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: "Call `get_academics` and `get_my_flo`, then tell me which class or upcoming exam needs attention first, what Mistake Vault items are due, and give me a concrete 45-minute study plan.",
            },
          },
        ],
      });
    }
    if (promptName === "essay_coach") {
      const essayHint = pArgs.essay_title ? ` focusing on "${pArgs.essay_title}"` : "";
      return jsonRpcResult(id, {
        description: "ProWrite essay coaching session",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `Call \`get_prowrite\` (with includeBragSheet: true)${essayHint}, review my current draft and Personal Brag Sheet, and give me specific, high-impact feedback and concrete next-step edits.`,
            },
          },
        ],
      });
    }
    return jsonRpcError(id, -32602, `Unknown prompt: ${promptName}`);
  }

  if (method === "resources/list") {
    return jsonRpcResult(id, {
      resources: [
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
    });
  }

  if (method === "resources/read") {
    const uri = String(params.uri || "").trim();
    let resText = "{}";
    if (uri === "kite://daily-brief") {
      const r = await executeTool(auth.user, "get_kite_overview", {});
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://tasks") {
      const r = await executeTool(auth.user, "list_tasks", { status: "open" });
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://my-day") {
      const r = await executeTool(auth.user, "get_my_day", {});
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://prowrite-memory") {
      const r = await executeTool(auth.user, "get_prowrite", {
        includeBragSheet: true,
      });
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://skills-and-memory") {
      const r = await executeTool(auth.user, "get_memory_and_skills", {});
      resText = r.content[0]?.text || "{}";
    } else {
      return jsonRpcError(id, -32602, `Unknown resource URI: ${uri}`);
    }
    return jsonRpcResult(id, {
      contents: [{ uri, mimeType: "application/json", text: resText }],
    });
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

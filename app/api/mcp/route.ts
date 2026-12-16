import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  createClient as createSupabaseAdmin,
  SupabaseClient,
} from "@supabase/supabase-js";
import {
  TaskItem,
  WorkspaceConfig,
  computeJourneyProgress,
  computeSyllabusProgress,
} from "@/types/taskit";
import {
  computeProWriteWordCount,
  getEffectiveDocumentText,
} from "@/types/prowrite";
import { isTaskDoneStatus } from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MCP_PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "kite-mcp",
  version: "1.0.0",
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
        "Missing or invalid Kite MCP key. Pass Authorization: Bearer kt_mcp_... (generate your key in Kite Settings → Sync & Alerts).",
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

function buildToolCatalog(allowWrites: boolean) {
  const readTools = [
    {
      name: "get_kite_overview",
      description:
        "Get a complete snapshot of the user's Kite workspace: open tasks, today's my day schedule, Canvas grades, recurring classes, upcoming exams, active my journey milestone, my flo study track, and active ProWrite essays.",
      inputSchema: { type: "object", properties: {} },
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
    },
    {
      name: "get_my_day",
      description:
        "Retrieve today's time-blocked my day schedule, completion progress, and active Focus Flight status.",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "get_my_journey",
      description:
        "Retrieve the user's my journey goals, milestones, subtasks, and overall progress.",
      inputSchema: { type: "object", properties: {} },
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
    },
  ];

  const writeTools = allowWrites
    ? [
        {
          name: "create_task",
          description:
            "Create a new task in Kite my tasks (only enabled when MCP Write Access is turned on in Kite Settings).",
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
        },
      ]
    : [];

  return [...readTools, ...writeTools];
}

async function executeTool(
  user: AuthenticatedKiteUser,
  name: string,
  args: Record<string, unknown>
) {
  const cfg = user.config;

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

    return mcpText({
      user: user.fullName || "Kite User",
      tasks: {
        openCount: openTasks.length,
        completedCount: tasks.length - openTasks.length,
        topOpen: openTasks.slice(0, 12).map((t) => ({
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
      }));

    return mcpText({ count: filtered.length, tasks: filtered });
  }

  if (name === "get_my_day") {
    return mcpText({
      schedule: cfg.myDaySchedule || null,
      activeFlight: cfg.activeFlight || null,
      recurringClasses: cfg.recurringClasses || [],
    });
  }

  if (name === "get_my_journey") {
    const journeys = cfg.journeyState?.journeys || [];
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

  if (name === "create_task") {
    if (!user.allowWrites) {
      return {
        isError: true,
        ...mcpText(
          "Write access is disabled. Enable 'Allow MCP Write Tools' in Kite Settings → Sync & Alerts."
        ),
      };
    }
    const title = String(args.title || "").trim();
    if (!title) {
      return { isError: true, ...mcpText("Task title is required.") };
    }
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
      return { isError: true, ...mcpText(`Failed to create task: ${error.message}`) };
    }
    return mcpText({ created: data });
  }

  if (name === "complete_task") {
    if (!user.allowWrites) {
      return {
        isError: true,
        ...mcpText(
          "Write access is disabled. Enable 'Allow MCP Write Tools' in Kite Settings → Sync & Alerts."
        ),
      };
    }
    const tasks = await fetchUserTasks(user);
    const taskId = args.taskId ? String(args.taskId).trim() : "";
    const titleMatch = args.titleMatch
      ? String(args.titleMatch).trim().toLowerCase()
      : "";
    const target = tasks.find(
      (t) =>
        (taskId && t.id === taskId) ||
        (titleMatch &&
          !isTaskDoneStatus(t) &&
          t.title.toLowerCase().includes(titleMatch))
    );
    if (!target) {
      return { isError: true, ...mcpText("Matching open task not found.") };
    }
    const nowIso = new Date().toISOString();
    const { error } = await user.client
      .from("tasks")
      .update({ status: "Done", completed_at: nowIso, updated_at: nowIso })
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) {
      return { isError: true, ...mcpText(`Failed to complete task: ${error.message}`) };
    }
    return mcpText({ completed: { id: target.id, title: target.title } });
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
      auth: "Bearer kt_mcp_<token> (required on POST before any data is accessed)",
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
    } else {
      return jsonRpcError(id, -32602, `Unknown resource URI: ${uri}`);
    }
    return jsonRpcResult(id, {
      contents: [{ uri, mimeType: "application/json", text: resText }],
    });
  }

  return jsonRpcError(id, -32601, `Method not found: ${method}`);
}

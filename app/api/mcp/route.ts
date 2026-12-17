import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  createClient as createSupabaseAdmin,
  SupabaseClient,
} from "@supabase/supabase-js";
import {
  BadgeColorKey,
  CanvasUpcomingAssignmentSummary,
  ExamAutopilotItem,
  JourneyCheckpoint,
  JourneyMilestone,
  JourneyRoadmap,
  JourneySubMilestone,
  McpActivityEntry,
  MemoryNoteCategory,
  MyDayBlock,
  MyDaySchedule,
  RecurringClassBlock,
  StudyMistakeItem,
  StudySubtopicState,
  SubTask,
  TaskItem,
  TaskPriority,
  WorkspaceConfig,
  computeJourneyProgress,
  computeSyllabusProgress,
  normalizeJourneyCategory,
  normalizeJourneyStatus,
} from "@/types/taskit";
import {
  ProWriteAnnotationType,
  ProWriteCategory,
  ProWriteStage,
  computeProWriteWordCount,
  getEffectiveDocumentText,
  makeProWriteId,
} from "@/types/prowrite";
import {
  KITE_STUDIO_HTML,
  KITE_STUDIO_MIME_TYPE,
  KITE_STUDIO_RESOURCE_URI,
} from "@/utils/kiteMcpAppHtml";
import { fetchCanvasLiveSnapshot } from "@/utils/canvasServerSync";
import { isTaskDoneStatus } from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MCP_PROTOCOL_VERSION = "2025-03-26";
const SERVER_INFO = {
  name: "kite-mcp",
  version: "4.0.0",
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

function makeShortId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 6)}`;
}

function normalizeSubtasksInput(
  raw: unknown,
  nowIso: string
): SubTask[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: SubTask[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      out.push({
        id: makeShortId("sub"),
        title: item.trim(),
        completed: false,
        due_date: null,
        created_at: nowIso,
      });
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const title = String(obj.title || "").trim();
      if (!title) continue;
      const rawDue = obj.dueDate ?? obj.due_date;
      out.push({
        id:
          typeof obj.id === "string" && obj.id.trim()
            ? obj.id.trim()
            : makeShortId("sub"),
        title,
        completed: Boolean(obj.completed),
        due_date:
          typeof rawDue === "string" && rawDue.trim() ? rawDue.trim() : null,
        created_at:
          typeof obj.created_at === "string" ? obj.created_at : nowIso,
      });
    }
  }
  return out;
}

function normalizeCheckpointsInput(raw: unknown): JourneyCheckpoint[] {
  if (!Array.isArray(raw)) return [];
  const out: JourneyCheckpoint[] = [];
  for (const item of raw) {
    if (typeof item === "string" && item.trim()) {
      out.push({
        id: makeShortId("cp"),
        title: item.trim(),
        completed: false,
      });
    } else if (item && typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const title = String(obj.title || "").trim();
      if (!title) continue;
      out.push({
        id:
          typeof obj.id === "string" && obj.id.trim()
            ? obj.id.trim()
            : makeShortId("cp"),
        title,
        completed: Boolean(obj.completed),
      });
    }
  }
  return out;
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
  if (
    !providedKey ||
    providedKey.length < 24 ||
    !providedKey.startsWith("kt_mcp_")
  ) {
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

function findMatchingTask(
  tasks: TaskItem[],
  taskId?: unknown,
  titleMatch?: unknown,
  preferOpen = false
): TaskItem | undefined {
  const idStr = typeof taskId === "string" ? taskId.trim() : "";
  if (idStr) {
    const exact = tasks.find((t) => t.id === idStr);
    if (exact) return exact;
  }
  const q = typeof titleMatch === "string" ? titleMatch.trim().toLowerCase() : "";
  if (!q) return undefined;
  if (preferOpen) {
    const openExact = tasks.find(
      (t) => !isTaskDoneStatus(t) && t.title.trim().toLowerCase() === q
    );
    if (openExact) return openExact;
    const openSub = tasks.find(
      (t) => !isTaskDoneStatus(t) && t.title.toLowerCase().includes(q)
    );
    if (openSub) return openSub;
  }
  return (
    tasks.find((t) => t.title.trim().toLowerCase() === q) ||
    tasks.find((t) => t.title.toLowerCase().includes(q))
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
      id: makeShortId("mcp"),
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
 * Builds the compact, <100 KB structured snapshot consumed by Kite Studio
 * and Widgets for Gemini — including rich due dates, Canvas assignments,
 * full task/subtask properties, and Journey sub-journeys.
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
  const dueTodayCount = openTasks.filter((t) => t.due_date === today).length;
  const dueSoonCount = openTasks.filter(
    (t) => Boolean(t.due_date && t.due_date <= addDaysYmd(3))
  ).length;
  const urgentCount = openTasks.filter(
    (t) => t.priority === "Urgent" || t.priority === "High"
  ).length;

  const taskById = new Map(tasks.map((t) => [t.id, t]));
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

  const allJourneys = cfg.journeyState?.journeys || [];
  const activeJ =
    allJourneys.find((j) => j.id === cfg.journeyState?.activeJourneyId) ||
    allJourneys[0];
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
    // Sort overdue & due-soon right to the top within open tasks
    const aDueKey = a.due_date || "9999-99-99";
    const bDueKey = b.due_date || "9999-99-99";
    const aIsImminent = a.due_date && a.due_date <= addDaysYmd(1) ? 0 : 1;
    const bIsImminent = b.due_date && b.due_date <= addDaysYmd(1) ? 0 : 1;
    if (aIsImminent !== bIsImminent) return aIsImminent - bIsImminent;
    const pDiff =
      (priorityOrder[a.priority] ?? 4) - (priorityOrder[b.priority] ?? 4);
    if (pDiff !== 0) return pDiff;
    return aDueKey.localeCompare(bDueKey);
  });

  // Merge cached live Canvas upcomingAssignments with open Canvas tasks in Kite
  const cachedCanvasAssignments = cfg.canvasApi?.upcomingAssignments || [];
  const taskCanvasIds = new Set<string>();
  for (const t of tasks) {
    const cid = t.custom_properties?.canvasAssignmentId;
    if (typeof cid === "string") taskCanvasIds.add(cid);
  }

  const canvasAssignmentsView: Array<{
    canvasAssignmentId: string;
    taskId: string | null;
    inTasks: boolean;
    courseCode: string;
    title: string;
    dueDate: string | null;
    dueAt: string | null;
    pointsPossible: number | null;
    score: number | null;
    isSubmitted: boolean;
    isMissing: boolean;
    priority: string;
    htmlUrl: string | null;
  }> = [];

  for (const ca of cachedCanvasAssignments) {
    const matchedTask = tasks.find(
      (t) =>
        t.custom_properties?.canvasAssignmentId === ca.canvasAssignmentId ||
        t.title.trim().toLowerCase() === ca.title.trim().toLowerCase()
    );
    canvasAssignmentsView.push({
      canvasAssignmentId: ca.canvasAssignmentId,
      taskId: matchedTask?.id || null,
      inTasks: Boolean(matchedTask) || taskCanvasIds.has(ca.canvasAssignmentId),
      courseCode: ca.courseCode || "Canvas",
      title: ca.title,
      dueDate: ca.dueDate,
      dueAt: ca.dueAt || null,
      pointsPossible: ca.pointsPossible ?? null,
      score: ca.score ?? null,
      isSubmitted: Boolean(
        ca.isSubmitted || (matchedTask && isTaskDoneStatus(matchedTask))
      ),
      isMissing: Boolean(ca.isMissing),
      priority: ca.priority || "Medium",
      htmlUrl: ca.htmlUrl || null,
    });
  }

  // Also include any open Canvas tasks in Kite that weren't in cachedCanvasAssignments
  for (const t of openTasks) {
    if (!t.is_canvas_assignment && !t.canvas_course_code) continue;
    const cid = String(t.custom_properties?.canvasAssignmentId || `task-${t.id}`);
    if (
      canvasAssignmentsView.some(
        (x) =>
          x.canvasAssignmentId === cid ||
          x.title.trim().toLowerCase() === t.title.trim().toLowerCase()
      )
    ) {
      continue;
    }
    canvasAssignmentsView.push({
      canvasAssignmentId: cid,
      taskId: t.id,
      inTasks: true,
      courseCode: t.canvas_course_code || "Canvas",
      title: t.title,
      dueDate: t.due_date,
      dueAt: null,
      pointsPossible:
        typeof t.custom_properties?.canvasPointsPossible === "number"
          ? t.custom_properties.canvasPointsPossible
          : null,
      score:
        typeof t.custom_properties?.canvasScore === "number"
          ? t.custom_properties.canvasScore
          : null,
      isSubmitted: false,
      isMissing: Boolean(t.due_date && t.due_date < today),
      priority: t.priority || "Medium",
      htmlUrl:
        typeof t.custom_properties?.canvasUrl === "string"
          ? t.custom_properties.canvasUrl
          : null,
    });
  }

  canvasAssignmentsView.sort((a, b) => {
    if (a.isSubmitted !== b.isSubmitted) return a.isSubmitted ? 1 : -1;
    return (a.dueDate || "9999-99-99").localeCompare(b.dueDate || "9999-99-99");
  });

  return {
    user: user.fullName || "Kite User",
    today,
    allowWrites: user.allowWrites,
    schema: {
      sections: (cfg.sections || []).map((s) => ({
        id: s.id,
        label: s.label,
        badge: s.badge,
      })),
      statuses: (cfg.statuses || []).map((s) => s.label),
      types: (cfg.types || []).map((t) => t.label),
      priorities: (cfg.priorities || []).map((p) => p.label),
      tags: (cfg.tags || []).map((t) => t.label),
    },
    tasks: sortedTasks.slice(0, 75).map((t) => ({
      id: t.id,
      title: t.title,
      content: (t.content || "").slice(0, 500),
      status: t.status,
      type: t.type || "General",
      priority: t.priority,
      due_date: t.due_date,
      estimated_minutes: t.estimated_minutes,
      tags: Array.isArray(t.tags) ? t.tags : [],
      section: t.section_group,
      course: t.canvas_course_code || null,
      is_canvas: Boolean(t.is_canvas_assignment),
      notes: (t.notes || "").slice(0, 500),
      subtasks: (t.subtasks || []).slice(0, 20).map((s) => ({
        id: s.id,
        title: s.title,
        completed: Boolean(s.completed),
        due_date: s.due_date || null,
      })),
    })),
    myDay: {
      date: cfg.myDaySchedule?.date || today,
      blocks: blocks.map((b) => {
        const linked = b.taskId ? taskById.get(b.taskId) : undefined;
        return {
          id: b.id,
          taskId: b.taskId || null,
          title: b.title || "Focus Block",
          startTime: b.startTime,
          endTime: b.endTime,
          durationMinutes: b.durationMinutes,
          category: b.category || null,
          priority: b.priority || linked?.priority || null,
          dueDate: linked?.due_date || null,
          course: linked?.canvas_course_code || null,
          notes: (b.notes || "").slice(0, 220),
          completed: Boolean(b.completed),
          isCalendarEvent: Boolean(b.isCalendarEvent),
        };
      }),
    },
    activeFlight: cfg.activeFlight || null,
    academics: {
      canvasConfigured: Boolean(
        cfg.canvasApi?.baseUrl && cfg.canvasApi?.accessToken
      ),
      lastSyncedAt: cfg.canvasApi?.lastSyncedAt || null,
      courses: (cfg.canvasApi?.courses || []).slice(0, 20).map((c) => ({
        id: c.id,
        courseCode: c.courseCode || c.name || "Course",
        name: c.name,
        currentScore: c.currentScore ?? null,
        currentGrade: c.currentGrade ?? null,
      })),
      canvasAssignments: canvasAssignmentsView.slice(0, 30),
      announcements: (cfg.canvasApi?.announcements || []).slice(0, 6),
      exams: (cfg.customExams || [])
        .filter((e) => e.examDateYmd >= today)
        .sort((a, b) => a.examDateYmd.localeCompare(b.examDateYmd))
        .slice(0, 14),
      recurringClasses: (cfg.recurringClasses || []).slice(0, 15),
    },
    flo: {
      title: syl?.title || null,
      courseCode: syl?.courseCode || null,
      dueDate: syl?.dueDate || null,
      examDate: syl?.examDate || null,
      progressPct: floProg?.percentage ?? 0,
      activeSubtopic: floProg?.activeSubtopic?.title || null,
      modules: (syl?.modules || []).slice(0, 10).map((m) => ({
        title: m.title,
        subtopics: m.subtopics.map((s) => ({
          id: s.id,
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
          id: activeJ.id,
          title: activeJ.title,
          vision: activeJ.vision || "",
          progressPct:
            typeof jProg === "number" ? jProg : jProg?.percentage ?? 0,
          allJourneys: allJourneys.map((j) => ({
            id: j.id,
            title: j.title,
            active: j.id === activeJ.id,
          })),
          milestones: activeJ.milestones.slice(0, 14).map((m) => ({
            id: m.id,
            title: m.title,
            description: m.description || "",
            timeframe: m.timeframe,
            category: m.category,
            status: m.status,
            checkpoints: (m.checkpoints || []).slice(0, 14),
            subMilestones: (m.subMilestones || []).slice(0, 12).map((sm) => ({
              id: sm.id,
              title: sm.title,
              timeframe: sm.timeframe || "",
              description: sm.description || "",
              status: sm.status,
              checkpoints: (sm.checkpoints || []).slice(0, 12),
            })),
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
        category: d.category,
        promptText: (d.promptText || "").slice(0, 240),
        wordCount: computeProWriteWordCount(d),
        targetWordCount: d.targetWordCount || null,
        previewText: getEffectiveDocumentText(d).trim().slice(0, 800),
      })),
    },
    stats: {
      openCount: openTasks.length,
      completedCount,
      overdueCount,
      dueTodayCount,
      dueSoonCount,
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
        "Returns all modular interactive Kite UI blocks you can embed inline anywhere in your reply using the exact marker format ❖🪁[block_name]🪁❖ (or with params like ❖🪁[tasks|filter=due_soon]🪁❖ or ❖🪁[canvas]🪁❖). Call this whenever you want to show a localized interactive widget.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: APP_CALLABLE_META,
    },
    {
      name: "open_kite_studio",
      title: "Open Kite Studio",
      description:
        "Fetch and render the user's Kite Studio dashboard (Overview, My Day timeline, Tasks with due countdowns, Canvas Grades & Assignments, my flo Study Studio, ProWrite & Journeys with sub-journeys).",
      inputSchema: {
        type: "object",
        properties: {
          tab: {
            type: "string",
            enum: [
              "overview",
              "my_day",
              "tasks",
              "academics",
              "flo",
              "prowrite",
            ],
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
        "Get a complete snapshot of the user's Kite workspace: open tasks & exact due dates, today's My Day schedule, Focus Flight, Canvas grades & upcoming Canvas assignments, recurring classes, upcoming exams, active my journey & sub-journeys, my flo study track, active ProWrite essays, workspace schema, and memory/skills status.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "check_canvas",
      title: "Check Live Canvas LMS (Grades, Assignments, Modules & Announcements)",
      description:
        "Deeply inspect the user's Canvas LMS directly: live course grades (grading-period aware), upcoming/missing/overdue/submitted Canvas assignments with exact due dates & timestamps, points possible, scores, rubrics, assignment group weights, course modules, and recent Canvas announcements.",
      inputSchema: {
        type: "object",
        properties: {
          refreshLive: {
            type: "boolean",
            description:
              "When true (default if cache is >10m old), queries Canvas REST API live right now for fresh grades, submissions, and due dates.",
          },
          courseMatch: {
            type: "string",
            description: "Optional course code or name filter (e.g. 'Calc', 'BIO')",
          },
          assignmentFilter: {
            type: "string",
            enum: ["upcoming", "unsubmitted", "missing", "submitted", "all"],
            description: "Filter Canvas assignments (default 'upcoming')",
          },
          includeOverdue: {
            type: "boolean",
            description: "Include overdue/missing items from the past 14 days (default true)",
          },
          includeModules: {
            type: "boolean",
            description: "Include Canvas course modules and module items (default false)",
          },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "list_tasks",
      title: "List & Inspect Kite Tasks",
      description:
        "List tasks from Kite my tasks with ALL properties (title, content, notes, status, type, priority, due_date, estimated_minutes, tags, section_group, canvas_course_code, custom_properties, subtasks & subtask due dates) and optional filtering.",
      inputSchema: {
        type: "object",
        properties: {
          status: {
            type: "string",
            enum: ["open", "completed", "overdue", "due_today", "due_soon", "all"],
            description: "Defaults to 'open'",
          },
          priority: { type: "string", description: "Optional priority filter" },
          section: { type: "string", description: "Optional section_group filter" },
          type: { type: "string", description: "Optional task type filter" },
          tag: { type: "string", description: "Optional tag filter" },
          course: { type: "string", description: "Optional Canvas course code filter" },
          dueBefore: { type: "string", description: "Optional YYYY-MM-DD upper bound" },
          search: { type: "string", description: "Optional title/content/notes keyword" },
          limit: { type: "number", description: "Max tasks to return (default 50)" },
        },
      },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_my_day",
      title: "My Day Schedule & Focus Flight",
      description:
        "Retrieve today's time-blocked My Day schedule, linked task due dates, completion progress, locked recurring classes, and live Focus Flight status.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_academics",
      title: "Canvas Grades, Assignments & Exams",
      description:
        "Retrieve synced Canvas LMS grades, upcoming Canvas assignments with due dates, tracked exams,announcements, and recurring class schedule.",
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
            description: "Optional course code/name filter (omit for all courses)",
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
        "Compute productivity analytics: completion rate, due-today & overdue task radar, priority breakdown, My Day block completion %, Canvas average, due Mistake Vault count, and 7-day velocity.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_my_journey",
      title: "My Journey Roadmaps, Milestones & Sub-Journeys",
      description:
        "Retrieve all my journey roadmaps, vision/descriptions, milestones, sub-journeys (subMilestones with descriptions/timeframes/checkpoints), checkpoints, categories, and overall progress.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: INLINE_UI_META,
    },
    {
      name: "get_my_flo",
      title: "My Flo Study Studio & Mistake Vault",
      description:
        "Retrieve the user's active my flo study syllabus, exam/due dates, mastery percentage, Mistake Vault due items, flashcards, highlights, and notesheet Markdown.",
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
        "Retrieve saved ProWrite writings (essays, supplementals, drafts, sections, annotations, prompts) and the user's Personal Brag Sheet / Coach Memory.",
      inputSchema: {
        type: "object",
        properties: {
          titleOrId: {
            type: "string",
            description:
              "Optional writing ID or title substring to fetch full text, sections, ideas & annotations of one piece",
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
        "Retrieve the user's Kite Life Context memory notes, personal agent rules (skills.md), and workspace schema (sections/statuses/types/tags). Always check this before building schedules or making personal recommendations.",
      inputSchema: { type: "object", properties: {} },
      annotations: READ_ANNOTATIONS,
      _meta: APP_CALLABLE_META,
    },
  ];

  const writeTools = allowWrites
    ? [
        {
          name: "sync_canvas",
          title: "Live Sync Canvas LMS & Optional Assignment Import",
          description:
            "Trigger a live Canvas REST API sync right now: refreshes all Canvas course grades (with Grading Periods), updates announcements & upcoming assignment due dates, auto-completes submitted Canvas tasks in Kite, syncs scores/rubrics onto matching tasks, and optionally imports upcoming unsubmitted Canvas assignments directly into Kite my tasks.",
          inputSchema: {
            type: "object",
            properties: {
              importUnsubmitted: {
                type: "boolean",
                description:
                  "When true, imports unsubmitted upcoming Canvas assignments into Kite my tasks (skipping duplicates).",
              },
              importAssignmentIds: {
                type: "array",
                items: { type: "string" },
                description:
                  "Optional specific canvasAssignmentIds (e.g. ['12345-67890']) to import into Kite my tasks.",
              },
              courseMatch: {
                type: "string",
                description:
                  "Optional course filter when importing assignments (e.g. 'Calc', 'CHEM').",
              },
              importDaysAhead: {
                type: "number",
                description:
                  "Only import assignments due within N days from today (default 21 when importUnsubmitted is true).",
              },
              includeOverdue: {
                type: "boolean",
                description:
                  "Include overdue assignments from the past 7 days during sync (default false).",
              },
              targetSection: {
                type: "string",
                description:
                  "Section group for newly imported tasks (defaults to 'today' if due within 2 days, else 'this_week' or first section).",
              },
              baseUrl: {
                type: "string",
                description:
                  "Optional Canvas URL override if configuring Canvas for the first time.",
              },
              accessToken: {
                type: "string",
                description:
                  "Optional Canvas Personal Access Token override if configuring/updating Canvas token.",
              },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: INLINE_UI_META,
        },
        {
          name: "create_task",
          title: "Create Kite Task (All Properties + Subtasks)",
          description:
            "Create a new task in Kite my tasks with full support for every task property and initial subtasks.",
          inputSchema: {
            type: "object",
            required: ["title"],
            properties: {
              title: { type: "string", description: "Task title" },
              content: {
                type: "string",
                description: "Detailed task description / body content",
              },
              notes: { type: "string", description: "Task notes / context" },
              status: {
                type: "string",
                description: "Task status (e.g. 'To Do', 'In Progress', 'Done')",
              },
              type: {
                type: "string",
                description:
                  "Task type (e.g. 'General', 'Assignment', 'Exam', 'Project', 'Reading')",
              },
              priority: {
                type: "string",
                description: "Priority ('Urgent', 'High', 'Medium', 'Low', or custom)",
              },
              dueDate: {
                type: "string",
                description: "Due date in YYYY-MM-DD format",
              },
              estimatedMinutes: {
                type: "number",
                description: "Estimated duration in minutes (default 30)",
              },
              tags: {
                type: "array",
                items: { type: "string" },
                description: "Array of tag labels",
              },
              section: {
                type: "string",
                description: "Section group id (e.g. 'today', 'soon', 'this_week', 'college')",
              },
              isCanvasAssignment: { type: "boolean" },
              canvasCourseCode: {
                type: "string",
                description: "Optional course code badge (e.g. 'CALC BC', 'CS 101')",
              },
              orderIndex: { type: "number" },
              customProperties: {
                type: "object",
                description: "Arbitrary key-value metadata object stored on custom_properties",
              },
              subtasks: {
                type: "array",
                description:
                  "Optional initial subtasks (strings or objects { title, dueDate?, completed? })",
                items: {
                  anyOf: [
                    { type: "string" },
                    {
                      type: "object",
                      required: ["title"],
                      properties: {
                        title: { type: "string" },
                        dueDate: { type: "string", description: "YYYY-MM-DD" },
                        completed: { type: "boolean" },
                      },
                    },
                  ],
                },
              },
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
          title: "Update Any Property on a Kite Task",
          description:
            "Modify ANY property of an existing Kite task (matched by taskId or titleMatch): title, content/description, notes, appendNotes, status, type, priority, dueDate (or clear), estimatedMinutes, tags/addTags/removeTags, section, canvasCourseCode, isCanvasAssignment, orderIndex, customProperties, or full subtasks replacement.",
          inputSchema: {
            type: "object",
            properties: {
              taskId: { type: "string" },
              titleMatch: {
                type: "string",
                description: "Case-insensitive title substring if taskId is not provided",
              },
              title: { type: "string", description: "New title" },
              content: {
                type: "string",
                description: "New rich description / body content",
              },
              notes: { type: "string", description: "Replace notes string" },
              appendNotes: {
                type: "string",
                description: "Append additional text onto existing notes",
              },
              status: {
                type: "string",
                description: "New status (e.g. 'To Do', 'In Progress', 'Blocked', 'Done')",
              },
              type: {
                type: "string",
                description: "New task type (e.g. 'Assignment', 'Exam', 'Project', 'General')",
              },
              priority: {
                type: "string",
                description: "New priority ('Low', 'Medium', 'High', 'Urgent', or custom)",
              },
              dueDate: {
                type: "string",
                description: "YYYY-MM-DD, or empty string '' / 'clear' to clear due date",
              },
              estimatedMinutes: { type: "number" },
              tags: {
                type: "array",
                items: { type: "string" },
                description: "Replace all tags with this array",
              },
              addTags: {
                type: "array",
                items: { type: "string" },
                description: "Add tags without removing existing ones",
              },
              removeTags: {
                type: "array",
                items: { type: "string" },
                description: "Remove specific tags",
              },
              section: {
                type: "string",
                description: "Move to section_group (e.g. 'today', 'soon', 'this_week', 'college')",
              },
              isCanvasAssignment: { type: "boolean" },
              canvasCourseCode: {
                type: "string",
                description: "Set course code badge (or '' to clear)",
              },
              orderIndex: { type: "number", description: "New sort order index" },
              customProperties: {
                type: "object",
                description:
                  "Key-value pairs merged into custom_properties (pass null for a key to remove it)",
              },
              subtasks: {
                type: "array",
                description: "Optional full replacement array of subtasks",
                items: {
                  anyOf: [
                    { type: "string" },
                    {
                      type: "object",
                      required: ["title"],
                      properties: {
                        id: { type: "string" },
                        title: { type: "string" },
                        completed: { type: "boolean" },
                        dueDate: { type: "string" },
                      },
                    },
                  ],
                },
              },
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
          title: "Batch Create, Update, Reorder, or Delete Tasks",
          description:
            "Perform bulk operations across multiple Kite tasks in one call: create_many, update_many, complete_many, reopen_many, delete_many, reschedule_overdue_to_today, move_section, set_priority, or reorder.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "create_many",
                  "update_many",
                  "complete_many",
                  "reopen_many",
                  "delete_many",
                  "reschedule_overdue_to_today",
                  "move_section",
                  "set_priority",
                  "reorder",
                ],
              },
              taskIds: {
                type: "array",
                items: { type: "string" },
                description: "Target task IDs (for update/complete/reopen/delete/reorder)",
              },
              titleMatches: {
                type: "array",
                items: { type: "string" },
                description: "Target task title substrings",
              },
              filterSection: {
                type: "string",
                description: "Optional filter: target all open tasks in this section",
              },
              filterCourse: {
                type: "string",
                description: "Optional filter: target all open tasks matching this course code",
              },
              section: { type: "string" },
              priority: { type: "string" },
              status: { type: "string" },
              type: { type: "string" },
              dueDate: {
                type: "string",
                description: "Bulk due date YYYY-MM-DD (or '' to clear) for update_many",
              },
              estimatedMinutes: { type: "number" },
              canvasCourseCode: { type: "string" },
              addTags: { type: "array", items: { type: "string" } },
              removeTags: { type: "array", items: { type: "string" } },
              tasksToCreate: {
                type: "array",
                description: "Array of task objects when action is 'create_many'",
                items: {
                  type: "object",
                  required: ["title"],
                  properties: {
                    title: { type: "string" },
                    content: { type: "string" },
                    notes: { type: "string" },
                    priority: { type: "string" },
                    type: { type: "string" },
                    status: { type: "string" },
                    dueDate: { type: "string" },
                    estimatedMinutes: { type: "number" },
                    section: { type: "string" },
                    tags: { type: "array", items: { type: "string" } },
                    canvasCourseCode: { type: "string" },
                    subtasks: { type: "array", items: { type: "string" } },
                  },
                },
              },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_subtasks",
          title: "Manage Subtasks (Add, Update Properties, Due Dates, Reorder, Delete)",
          description:
            "Full CRUD on subtasks of any Kite task: add, add_many, update (rename, set dueDate, set completed), toggle, complete, uncomplete, delete, reorder, replace_all, or clear_completed.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              taskId: { type: "string" },
              taskTitleMatch: {
                type: "string",
                description: "Parent task title substring if taskId is omitted",
              },
              action: {
                type: "string",
                enum: [
                  "add",
                  "add_many",
                  "update",
                  "toggle",
                  "complete",
                  "uncomplete",
                  "delete",
                  "reorder",
                  "replace_all",
                  "clear_completed",
                ],
              },
              subtaskId: { type: "string", description: "Target subtask ID" },
              subtaskTitle: {
                type: "string",
                description: "Subtask title (for add, or substring match for update/toggle/delete)",
              },
              newTitle: {
                type: "string",
                description: "New subtask title when action is 'update'",
              },
              dueDate: {
                type: "string",
                description: "Subtask due date YYYY-MM-DD (or '' to clear) for add/update",
              },
              completed: {
                type: "boolean",
                description: "Explicit completion boolean for add/update",
              },
              subtasks: {
                type: "array",
                description:
                  "List of subtasks for add_many, replace_all, or reorder (strings or { id?, title, dueDate?, completed? })",
                items: {
                  anyOf: [
                    { type: "string" },
                    {
                      type: "object",
                      required: ["title"],
                      properties: {
                        id: { type: "string" },
                        title: { type: "string" },
                        dueDate: { type: "string" },
                        completed: { type: "boolean" },
                      },
                    },
                  ],
                },
              },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_journey",
          title: "Full Journey, Milestone, Sub-Journey & Checkpoint Manager",
          description:
            "Complete control over my journey roadmaps, milestones, sub-journeys (subMilestones), descriptions, visions, categories, timeframes, statuses, and checkpoints.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "create_journey",
                  "update_journey",
                  "switch_active_journey",
                  "delete_journey",
                  "add_milestone",
                  "update_milestone",
                  "complete_milestone",
                  "delete_milestone",
                  "reorder_milestones",
                  "add_subjourney",
                  "update_subjourney",
                  "delete_subjourney",
                  "add_checkpoint",
                  "update_checkpoint",
                  "toggle_checkpoint",
                  "delete_checkpoint",
                ],
              },
              journeyId: { type: "string" },
              journeyTitleMatch: {
                type: "string",
                description: "Target journey title substring (defaults to active journey)",
              },
              title: {
                type: "string",
                description: "Title when creating a new journey",
              },
              newTitle: {
                type: "string",
                description:
                  "Renamed title for update_journey, update_milestone, update_subjourney, or update_checkpoint",
              },
              vision: {
                type: "string",
                description:
                  "Overarching journey vision / description (for create_journey or update_journey)",
              },
              setActive: {
                type: "boolean",
                description: "Set this journey as active",
              },
              milestoneId: { type: "string" },
              milestoneTitle: {
                type: "string",
                description:
                  "Milestone title (for add_milestone, or substring match for milestone/subjourney/checkpoint operations)",
              },
              description: {
                type: "string",
                description:
                  "Detailed description for a milestone or sub-journey (add_milestone, update_milestone, add_subjourney, update_subjourney)",
              },
              timeframe: {
                type: "string",
                description:
                  "Timeframe / target date label (e.g. 'Dec 2026', 'Q1 2027', 'Week 3') for milestone or sub-journey",
              },
              category: {
                type: "string",
                enum: [
                  "career",
                  "academics",
                  "startup",
                  "health",
                  "creative",
                  "finance",
                  "personal",
                  "custom",
                ],
                description: "Milestone category",
              },
              status: {
                type: "string",
                enum: ["upcoming", "in_progress", "completed"],
                description: "Status for milestone or sub-journey",
              },
              insertAtIndex: {
                type: "number",
                description: "Optional 0-based position when adding a milestone",
              },
              subId: { type: "string", description: "Target sub-journey ID" },
              subTitle: {
                type: "string",
                description:
                  "Sub-journey title (for add_subjourney, or substring match for update_subjourney / delete_subjourney / sub-journey checkpoints)",
              },
              checkpointTitle: {
                type: "string",
                description: "Checkpoint title (for add/update/toggle/delete_checkpoint)",
              },
              completed: {
                type: "boolean",
                description: "Explicit completed state for update_checkpoint",
              },
              checkpoints: {
                type: "array",
                description:
                  "Initial or replacement checkpoints array (strings or { title, completed? })",
                items: {
                  anyOf: [
                    { type: "string" },
                    {
                      type: "object",
                      required: ["title"],
                      properties: {
                        title: { type: "string" },
                        completed: { type: "boolean" },
                      },
                    },
                  ],
                },
              },
              subMilestones: {
                type: "array",
                description:
                  "Optional initial sub-journeys when calling add_milestone",
                items: {
                  type: "object",
                  required: ["title"],
                  properties: {
                    title: { type: "string" },
                    timeframe: { type: "string" },
                    description: { type: "string" },
                    status: {
                      type: "string",
                      enum: ["upcoming", "in_progress", "completed"],
                    },
                    checkpoints: { type: "array", items: { type: "string" } },
                  },
                },
              },
              orderedTitlesOrIds: {
                type: "array",
                items: { type: "string" },
                description: "Ordered milestone IDs or titles for reorder_milestones",
              },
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
                description: "Optional 24h HH:mm start time",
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
            "Modify today's My Day time-blocked schedule: add_block, update_block (any property), delete_block, replace_blocks, shift_blocks, complete_block, or clear_day.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "add_block",
                  "update_block",
                  "delete_block",
                  "replace_blocks",
                  "shift_blocks",
                  "complete_block",
                  "clear_day",
                ],
              },
              blockId: { type: "string" },
              title: {
                type: "string",
                description: "Block title (for add_block, or match target for update/delete/complete)",
              },
              newTitle: { type: "string", description: "New title for update_block" },
              taskId: { type: "string", description: "Optional linked taskId" },
              startTime: { type: "string", description: "24h HH:mm (e.g. 15:00)" },
              endTime: { type: "string", description: "24h HH:mm (e.g. 16:30)" },
              category: { type: "string" },
              priority: { type: "string" },
              notes: { type: "string" },
              completed: { type: "boolean" },
              shiftMinutes: {
                type: "number",
                description: "Minutes to shift blocks forward (+) or backward (-)",
              },
              afterTime: {
                type: "string",
                description: "Optional HH:mm threshold for shift_blocks",
              },
              blocks: {
                type: "array",
                description: "Full array of blocks for replace_blocks",
                items: {
                  type: "object",
                  required: ["title", "startTime", "endTime"],
                  properties: {
                    title: { type: "string" },
                    taskId: { type: "string" },
                    startTime: { type: "string" },
                    endTime: { type: "string" },
                    category: { type: "string" },
                    priority: { type: "string" },
                    notes: { type: "string" },
                    completed: { type: "boolean" },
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
              durationMinutes: { type: "number" },
              objective: { type: "string" },
              originCode: { type: "string" },
              destCode: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: INLINE_UI_META,
        },
        {
          name: "control_focus_flight",
          title: "Control Active Focus Flight",
          description:
            "Pause, resume, extend (+minutes), or land (complete) the active Focus Flight.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: ["pause", "resume", "extend", "land"],
              },
              extraMinutes: { type: "number" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_exams_and_classes",
          title: "Manage Tracked Exams & Recurring Classes",
          description:
            "Add, update, or remove tracked upcoming exams or locked recurring weekly class blocks.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "add_exam",
                  "update_exam",
                  "remove_exam",
                  "add_recurring_class",
                  "update_recurring_class",
                  "remove_recurring_class",
                ],
              },
              id: { type: "string" },
              title: { type: "string" },
              newTitle: { type: "string" },
              courseCode: { type: "string" },
              location: { type: "string" },
              examDateYmd: { type: "string", description: "YYYY-MM-DD" },
              targetGrade: { type: "number" },
              days: {
                type: "array",
                items: { type: "number" },
                description: "Days of week 0=Sun..6=Sat",
              },
              startTime: { type: "string", description: "24h HH:mm" },
              endTime: { type: "string", description: "24h HH:mm" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "save_prowrite_update",
          title: "Full ProWrite Document, Section, Annotation & Brag Sheet Manager",
          description:
            "Create or modify ProWrite documents, metadata/stages, Idea Cards, outline/draft sections, inline coaching annotations, full draft prose, or the Personal Brag Sheet.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "create_document",
                  "update_document",
                  "delete_document",
                  "add_idea",
                  "update_idea",
                  "add_section",
                  "update_section",
                  "delete_section",
                  "add_annotation",
                  "append_brag_sheet",
                  "update_personal_memory",
                ],
              },
              documentTitleOrId: {
                type: "string",
                description: "Target essay ID or title substring (defaults to active document)",
              },
              title: { type: "string", description: "Title for create_document" },
              newTitle: { type: "string", description: "New title for update_document or update_section" },
              category: {
                type: "string",
                enum: [
                  "college_essay",
                  "academic",
                  "creative",
                  "professional",
                  "freeform",
                ],
              },
              stage: {
                type: "string",
                enum: [
                  "setup",
                  "ideation",
                  "outline",
                  "drafting",
                  "revising",
                  "final",
                ],
              },
              promptText: { type: "string" },
              targetWordCount: { type: "number" },
              fullDraftOverride: { type: "string" },
              setActive: { type: "boolean" },
              ideaTitle: { type: "string" },
              ideaAngle: { type: "string" },
              ideaHook: { type: "string" },
              ideaStatus: {
                type: "string",
                enum: ["proposed", "selected", "rejected"],
              },
              sectionTitleMatch: { type: "string" },
              sectionGoal: { type: "string" },
              sectionBeats: { type: "array", items: { type: "string" } },
              sectionTargetWords: { type: "number" },
              sectionContent: { type: "string" },
              sectionStatus: {
                type: "string",
                enum: ["todo", "writing", "done"],
              },
              coachFeedback: { type: "string" },
              quote: { type: "string", description: "Verbatim quote for add_annotation" },
              annotationType: {
                type: "string",
                enum: [
                  "cliche_vague",
                  "wordiness",
                  "flow_clarity",
                  "word_choice",
                  "strength",
                  "user_note",
                ],
              },
              issue: { type: "string" },
              guidance: { type: "string" },
              replacements: { type: "array", items: { type: "string" } },
              bragSheetEntry: { type: "string" },
              rawBragSheet: { type: "string" },
              condensedBank: { type: "string" },
              voiceNotes: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_flo_study",
          title: "Manage my flo Study Track, Mastery, Flashcards & Notesheet",
          description:
            "Update active my flo syllabus metadata (title, overview, courseCode, dueDate, examDate), set subtopic mastery state, replace notesheet Markdown, add study flashcards, or delete Mistake Vault items.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "update_syllabus_meta",
                  "set_subtopic_state",
                  "replace_notesheet",
                  "add_flashcard",
                  "delete_mistake",
                ],
              },
              title: { type: "string" },
              overview: { type: "string" },
              courseCode: { type: "string" },
              dueDate: { type: "string", description: "YYYY-MM-DD" },
              examDate: { type: "string", description: "YYYY-MM-DD" },
              subtopicTitleMatch: { type: "string" },
              state: {
                type: "string",
                enum: ["locked", "in_progress", "mastered", "skipped_known"],
              },
              markdown: { type: "string" },
              front: { type: "string" },
              back: { type: "string" },
              hint: { type: "string" },
              mistakeId: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "append_study_notes",
          title: "Append my flo Study Notes",
          description:
            "Append Markdown notes or bullet points to the user's active my flo study notesheet.",
          inputSchema: {
            type: "object",
            required: ["markdown"],
            properties: {
              markdown: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "log_mistake",
          title: "Log Mistake Vault Item",
          description:
            "Add a missed question or concept to the user's my flo Mistake Vault for spaced repetition review.",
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
          title: "Manage Memory Notes & skills.md Rules",
          description:
            "Add, update, or delete Life Context memory notes, or append/replace the user's personal skills.md agent rules.",
          inputSchema: {
            type: "object",
            properties: {
              action: {
                type: "string",
                enum: [
                  "add",
                  "update",
                  "delete",
                  "append_skills_md",
                  "replace_skills_md",
                ],
                description: "Defaults to 'add' (or 'append_skills_md' if target='skills_md')",
              },
              target: {
                type: "string",
                enum: ["memory_note", "skills_md"],
              },
              noteId: { type: "string" },
              contentMatch: { type: "string" },
              category: {
                type: "string",
                enum: [
                  "academics",
                  "ongoing_goal",
                  "life_event",
                  "preference",
                  "general",
                ],
              },
              content: { type: "string" },
            },
          },
          annotations: WRITE_ANNOTATIONS,
          _meta: APP_CALLABLE_META,
        },
        {
          name: "manage_workspace_schema",
          title: "Manage Workspace Sections, Statuses, Types, Priorities & Tags",
          description:
            "Customize Kite workspace schema & view preferences: add, rename, recolor, or remove custom task sections, statuses, types, priorities, tags, or column headers.",
          inputSchema: {
            type: "object",
            required: ["action"],
            properties: {
              action: {
                type: "string",
                enum: [
                  "add_section",
                  "update_section",
                  "remove_section",
                  "add_option",
                  "update_option",
                  "remove_option",
                  "update_preferences",
                ],
              },
              collection: {
                type: "string",
                enum: ["statuses", "types", "priorities", "tags"],
                description: "Target option collection for *_option actions",
              },
              id: { type: "string" },
              label: { type: "string" },
              newLabel: { type: "string" },
              badge: { type: "string", description: "Short badge for sections" },
              color: {
                type: "string",
                description:
                  "Badge color (slate, zinc, red, orange, amber, emerald, teal, cyan, sky, blue, indigo, violet, purple, fuchsia, pink, rose)",
              },
              workspaceTitle: { type: "string" },
              workspaceSubtitle: { type: "string" },
              showCompletedTasks: { type: "boolean" },
              tasksViewMode: { type: "string", enum: ["table", "checklist"] },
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
    description:
      "Interactive Kite Studio morning briefing: today's My Day blocks, due-today & urgent tasks, live Canvas check, and first Focus Flight.",
    arguments: [],
  },
  {
    name: "plan_my_day",
    description:
      "Auto-build an optimal time-blocked My Day schedule around locked classes, deadlines, and skills.md rules.",
    arguments: [
      {
        name: "start_time",
        description: "Optional 24h or 12h start time (e.g. '15:00')",
        required: false,
      },
    ],
  },
  {
    name: "canvas_sync_and_triage",
    description:
      "Live sync Canvas LMS grades & due dates, check unsubmitted assignments, and import or prioritize upcoming coursework.",
    arguments: [],
  },
  {
    name: "exam_triage",
    description:
      "Analyze upcoming exams, What-If final exam targets, Canvas grades, and Mistake Vault due flashcards.",
    arguments: [],
  },
  {
    name: "essay_coach",
    description:
      "Open ProWrite Studio with your active essay and Personal Brag Sheet for concrete coaching and edits.",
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
    await recordMcpActivity(
      user,
      name,
      "Returned modular UI block catalog",
      true
    );
    return mcpText({
      markerFormat: "❖🪁[block_name]🪁❖",
      markerWithParamsFormat: "❖🪁[block_name|key=value]🪁❖",
      usageRule:
        "Place a marker on its own line anywhere in your reply (no code fences needed!) to render a compact, localized interactive Kite widget right at that spot. You may include multiple different blocks in one reply.",
      blocks: [
        {
          id: "tasks",
          marker: "❖🪁[tasks]🪁❖",
          params:
            "filter=open|due_soon|urgent|canvas|done (e.g. ❖🪁[tasks|filter=due_soon]🪁❖)",
          description:
            "Interactive task manager showing exact due date countdowns ('Due Today', 'Tomorrow', 'Overdue · Dec 11'), course badges, durations, subtasks, inline property editor, and quick add.",
        },
        {
          id: "canvas",
          marker: "❖🪁[canvas]🪁❖",
          params: "course=<code_substring> (e.g. ❖🪁[canvas|course=Calc]🪁❖)",
          description:
            "Live Canvas LMS Assignments & Due Dates card with 1-click '↻ Sync Canvas', due countdowns, points, missing/submitted badges, and '+ Import to Tasks'.",
        },
        {
          id: "grades",
          marker: "❖🪁[grades]🪁❖",
          params: "course=<code_substring> (e.g. ❖🪁[grades|course=Calc]🪁❖)",
          description:
            "Live Canvas course grade cards + 1-click '↻ Sync Canvas' + interactive What-If Final Exam sliders.",
        },
        {
          id: "my_day",
          marker: "❖🪁[my_day]🪁❖",
          description:
            "Today's visual time-blocked schedule with live NOW badge, linked task due dates, Smart Auto-Plan, ±15m shift, and block checkboxes.",
        },
        {
          id: "flight",
          marker: "❖🪁[flight]🪁❖",
          description:
            "Live Apple-style JFK→LHR Focus Flight timer with Pause/Resume/+15m/Land or quick Take Off launcher.",
        },
        {
          id: "exams",
          marker: "❖🪁[exams]🪁❖",
          description:
            "Upcoming tracked exams countdown card with exact days left and inline + Track Exam.",
        },
        {
          id: "journey",
          marker: "❖🪁[journey]🪁❖",
          description:
            "Active my journey roadmap with vision, progress bar, milestone descriptions, expandable sub-journeys, and clickable checkpoints.",
        },
        {
          id: "flashcards",
          marker: "❖🪁[flashcards]🪁❖",
          description:
            "Interactive my flo Mistake Vault spaced-repetition flashcard reviewer with due badges + quick study note input.",
        },
        {
          id: "prowrite",
          marker: "❖🪁[prowrite]🪁❖",
          description:
            "ProWrite essay cards with word counts, draft preview, and inline + Brag Sheet input.",
        },
        {
          id: "stats",
          marker: "❖🪁[stats]🪁❖",
          description:
            "Compact 4-tile Bento KPI strip (Open/Due Today Tasks, My Day %, Canvas Avg, Study Mastery).",
        },
        {
          id: "timer",
          marker: "❖🪁[timer|minutes=10|label=Simmer sauce]🪁❖",
          params: "minutes=<n>, seconds=<n>, label=<text>",
          description:
            "Interactive countdown / recipe timer with Start/Pause/+1m/+5m/Reset and completion chime.",
        },
        {
          id: "stopwatch",
          marker: "❖🪁[stopwatch|label=Practice Run]🪁❖",
          params: "label=<text>",
          description:
            "Interactive stopwatch with live milliseconds and lap splits.",
        },
        {
          id: "checklist",
          marker:
            "❖🪁[checklist|title=Ingredients|items=Pasta;Garlic;Olive Oil;Parmesan]🪁❖",
          params: "title=<text>, items=<semicolon-separated list>",
          description:
            "Interactive ad-hoc checklist with progress bar and add-item input.",
        },
        {
          id: "counter",
          marker: "❖🪁[counter|label=Reps|target=50|step=5]🪁❖",
          params: "label=<text>, target=<n>, step=<n>",
          description:
            "Interactive tally/habit/rep counter with +/- buttons and target progress bar.",
        },
        {
          id: "unit",
          marker: "❖🪁[unit|from=cups|to=ml|value=2]🪁❖",
          params:
            "from=<cups|ml|tbsp|tsp|floz|f|c|lb|kg|g|oz|mi|km|ft|m>, to=<unit>, value=<n>",
          description:
            "Interactive live cooking, temperature, weight, and distance unit converter.",
        },
        {
          id: "quiz",
          marker:
            "❖🪁[quiz|q=What is d/dx sin(x)?|options=cos(x);-cos(x);tan(x)|answer=cos(x)|exp=The derivative of sin(x) is cos(x).]🪁❖",
          params:
            "q=<question>, options=<semicolon-separated>, answer=<exact option>, exp=<explanation>",
          description:
            "Interactive instant multiple-choice quiz card with immediate right/wrong feedback.",
        },
        {
          id: "breathe",
          marker: "❖🪁[breathe|seconds=4]🪁❖",
          params: "seconds=<3..8>",
          description:
            "Guided animated Box Breathing focus/calm reset widget.",
        },
        {
          id: "decision",
          marker: "❖🪁[decision|title=Option A vs Option B|a=Option A|b=Option B]🪁❖",
          params: "title=<text>, a=<label>, b=<label>",
          description:
            "Interactive side-by-side weighted decision scorer with sliders.",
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
    const view: StudioViewTab = validTabs.includes(rawTab)
      ? rawTab
      : "overview";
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
      `| **Open Tasks** | ${snap.stats.openCount} open (${snap.stats.dueTodayCount} due today${snap.stats.overdueCount > 0 ? `, ${snap.stats.overdueCount} overdue` : ""}, ${snap.stats.urgentCount} high/urgent) |`,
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
          `- ${b.completed ? "[x]" : "[ ]"} \`${b.startTime}–${b.endTime}\` **${b.title}**${b.dueDate ? ` *(due ${b.dueDate})*` : ""}`
        );
      }
    }

    const openTop = snap.tasks
      .filter(
        (t) =>
          t.status.toLowerCase() !== "done" &&
          t.status.toLowerCase() !== "completed"
      )
      .slice(0, 8);
    if (openTop.length > 0) {
      mdLines.push("", "#### Top Open Tasks");
      for (const t of openTop) {
        const meta = [
          t.due_date ? `due ${t.due_date}` : "no due date",
          t.priority,
          t.course,
          t.estimated_minutes ? `~${t.estimated_minutes}m` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        mdLines.push(`- [ ] **${t.title}** *(${meta})*`);
      }
    }

    if (snap.academics.courses.some((c) => c.currentScore !== null)) {
      mdLines.push("", "#### Live Canvas Grades");
      for (const c of snap.academics.courses
        .filter((x) => x.currentScore !== null)
        .slice(0, 6)) {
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
    const today = getTodayYmd();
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

    await recordMcpActivity(
      user,
      name,
      `Returned overview (${openTasks.length} open tasks)`,
      true
    );
    const modelPayload = {
      user: user.fullName || "Kite User",
      today,
      tasks: {
        openCount: openTasks.length,
        dueTodayCount: openTasks.filter((t) => t.due_date === today).length,
        overdueCount: openTasks.filter(
          (t) => Boolean(t.due_date && t.due_date < today)
        ).length,
        completedCount: tasks.length - openTasks.length,
        topOpen: openTasks.slice(0, 18).map((t) => ({
          id: t.id,
          title: t.title,
          status: t.status,
          type: t.type,
          priority: t.priority,
          due_date: t.due_date,
          estimated_minutes: t.estimated_minutes,
          tags: t.tags || [],
          section: t.section_group,
          course: t.canvas_course_code || null,
          subtasksCount: (t.subtasks || []).length,
        })),
      },
      myDay: {
        date: cfg.myDaySchedule?.date || null,
        blockCount: blocks.length,
        blocks: blocks.map((b) => ({
          id: b.id,
          title: b.title || b.taskId || "Focus Block",
          start: b.startTime,
          end: b.endTime,
          completed: Boolean(b.completed),
        })),
        activeFlight: cfg.activeFlight || null,
      },
      academics: {
        canvasConfigured: Boolean(
          cfg.canvasApi?.baseUrl && cfg.canvasApi?.accessToken
        ),
        lastSyncedAt: cfg.canvasApi?.lastSyncedAt || null,
        canvasGrades: (cfg.canvasApi?.courses || [])
          .filter((c) => c.currentScore != null)
          .map((c) => ({
            course: c.courseCode,
            name: c.name,
            score: c.currentScore,
            grade: c.currentGrade,
          })),
        upcomingCanvasAssignments: (
          cfg.canvasApi?.upcomingAssignments || []
        )
          .filter((a) => !a.isSubmitted)
          .slice(0, 12),
        recurringClasses: cfg.recurringClasses || [],
        upcomingExams: cfg.customExams || [],
      },
      myJourney: activeJ
        ? {
            id: activeJ.id,
            title: activeJ.title,
            vision: activeJ.vision,
            progress: jProg,
            milestones: activeJ.milestones.map((m) => ({
              id: m.id,
              title: m.title,
              timeframe: m.timeframe,
              status: m.status,
              subJourneysCount: (m.subMilestones || []).length,
            })),
          }
        : null,
      myFlo: syl
        ? {
            title: syl.title,
            examDate: syl.examDate || null,
            dueDate: syl.dueDate || null,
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

  if (name === "check_canvas") {
    const canvasCfg = cfg.canvasApi;
    if (!canvasCfg?.baseUrl || !canvasCfg?.accessToken) {
      await recordMcpActivity(user, name, "Canvas not configured", false);
      return {
        isError: true,
        ...mcpText(
          "Canvas API is not configured in Kite yet. Add your Canvas URL & Personal Access Token in Kite Settings → Sync & Alerts (or call sync_canvas with baseUrl and accessToken)."
        ),
      };
    }

    const lastMs = canvasCfg.lastSyncedAt
      ? new Date(canvasCfg.lastSyncedAt).getTime()
      : 0;
    const isStale =
      !lastMs ||
      isNaN(lastMs) ||
      Date.now() - lastMs > 10 * 60 * 1000 ||
      !Array.isArray(canvasCfg.upcomingAssignments);
    const shouldRefreshLive =
      args.refreshLive !== undefined ? Boolean(args.refreshLive) : isStale;
    const includeOverdue =
      args.includeOverdue !== undefined ? Boolean(args.includeOverdue) : true;
    const includeModules = Boolean(args.includeModules);
    const courseMatch = String(args.courseMatch || "")
      .trim()
      .toLowerCase();
    const assignmentFilter = String(args.assignmentFilter || "upcoming");

    let liveCourses = canvasCfg.courses || [];
    let liveAnnouncements = canvasCfg.announcements || [];
    let liveAssignments: CanvasUpcomingAssignmentSummary[] =
      canvasCfg.upcomingAssignments || [];
    let syncedAt = canvasCfg.lastSyncedAt || null;
    let liveFetched = false;
    let liveError: string | null = null;

    if (shouldRefreshLive) {
      const snap = await fetchCanvasLiveSnapshot({
        baseUrl: canvasCfg.baseUrl,
        accessToken: canvasCfg.accessToken,
        includeOverdue,
        pastDays: includeOverdue ? 14 : 0,
        futureDays: 60,
      });
      if (snap.ok) {
        liveFetched = true;
        liveCourses = snap.courses;
        liveAnnouncements = snap.announcements;
        syncedAt = snap.syncedAt;
        liveAssignments = snap.assignments.map((a) => ({
          canvasAssignmentId: a.canvasAssignmentId,
          courseId: a.courseId,
          courseCode: a.courseCode,
          courseName: a.courseName,
          title: a.title,
          dueDate: a.dueDate,
          dueAt: a.dueAt,
          pointsPossible: a.pointsPossible,
          score: a.score,
          submissionState: a.submissionState,
          isSubmitted: a.isSubmitted,
          isMissing: a.isMissing,
          isQuizOrExam: a.isQuizOrExam,
          groupWeight: a.groupWeight,
          estimatedMinutes: a.estimatedMinutes,
          priority: a.priority,
          htmlUrl: a.htmlUrl,
        }));
        if (user.allowWrites) {
          await saveUserConfig(user, {
            ...cfg,
            canvasApi: {
              ...canvasCfg,
              lastSyncedAt: snap.syncedAt,
              courses: snap.courses,
              announcements: snap.announcements,
              upcomingAssignments: liveAssignments.slice(0, 45),
            },
          });
        }
      } else {
        liveError = snap.error;
      }
    }

    const today = getTodayYmd();
    const filteredCourses = liveCourses
      .filter(
        (c) =>
          !courseMatch ||
          (c.courseCode || "").toLowerCase().includes(courseMatch) ||
          (c.name || "").toLowerCase().includes(courseMatch)
      )
      .map((c) => ({
        id: c.id,
        courseCode: c.courseCode,
        name: c.name,
        currentScore: c.currentScore ?? null,
        currentGrade: c.currentGrade ?? null,
        assignmentGroups: c.assignmentGroups || [],
        ...(includeModules ? { modules: c.modules || [] } : {}),
      }));

    const filteredAssignments = liveAssignments.filter((a) => {
      if (
        courseMatch &&
        !(a.courseCode || "").toLowerCase().includes(courseMatch) &&
        !(a.courseName || "").toLowerCase().includes(courseMatch)
      ) {
        return false;
      }
      if (assignmentFilter === "unsubmitted") return !a.isSubmitted;
      if (assignmentFilter === "missing") {
        return (
          Boolean(a.isMissing) ||
          (!a.isSubmitted && Boolean(a.dueDate && a.dueDate < today))
        );
      }
      if (assignmentFilter === "submitted") return Boolean(a.isSubmitted);
      if (assignmentFilter === "upcoming") {
        return !a.isSubmitted || Boolean(a.dueDate && a.dueDate >= today);
      }
      return true;
    });

    await recordMcpActivity(
      user,
      name,
      `Checked Canvas (${liveFetched ? "live" : "cached"}: ${filteredCourses.length} courses, ${filteredAssignments.length} assignments)`,
      true
    );
    return mcpUiResult(user, "academics", {
      today,
      source: liveFetched ? "live_canvas_api" : "cached_snapshot",
      syncedAt,
      ...(liveError ? { liveRefreshWarning: liveError } : {}),
      courses: filteredCourses,
      assignmentsCount: filteredAssignments.length,
      assignments: filteredAssignments,
      announcements: liveAnnouncements,
    });
  }

  if (name === "list_tasks") {
    const tasks = await fetchUserTasks(user);
    const today = getTodayYmd();
    const soonYmd = addDaysYmd(3);
    const status = String(args.status || "open");
    const priority = args.priority ? String(args.priority).toLowerCase() : "";
    const section = args.section ? String(args.section).toLowerCase() : "";
    const typeFilter = args.type ? String(args.type).toLowerCase() : "";
    const tagFilter = args.tag ? String(args.tag).toLowerCase() : "";
    const courseFilter = args.course ? String(args.course).toLowerCase() : "";
    const dueBefore = args.dueBefore ? String(args.dueBefore).trim() : "";
    const search = args.search ? String(args.search).toLowerCase() : "";
    const limit = Math.min(120, Math.max(1, Number(args.limit) || 50));

    const filtered = tasks
      .filter((t) => {
        const done = isTaskDoneStatus(t);
        if (status === "open" && done) return false;
        if (status === "completed" && !done) return false;
        if (status === "overdue" && (done || !t.due_date || t.due_date >= today))
          return false;
        if (status === "due_today" && (done || t.due_date !== today))
          return false;
        if (status === "due_soon" && (done || !t.due_date || t.due_date > soonYmd))
          return false;
        if (priority && (t.priority || "").toLowerCase() !== priority)
          return false;
        if (section && (t.section_group || "").toLowerCase() !== section)
          return false;
        if (typeFilter && (t.type || "").toLowerCase() !== typeFilter)
          return false;
        if (
          tagFilter &&
          !(t.tags || []).some((tg) => tg.toLowerCase().includes(tagFilter))
        ) {
          return false;
        }
        if (
          courseFilter &&
          !(t.canvas_course_code || "").toLowerCase().includes(courseFilter)
        ) {
          return false;
        }
        if (dueBefore && (!t.due_date || t.due_date > dueBefore)) return false;
        if (
          search &&
          !(t.title || "").toLowerCase().includes(search) &&
          !(t.content || "").toLowerCase().includes(search) &&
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
        content: t.content || "",
        notes: t.notes || "",
        status: t.status,
        type: t.type || "General",
        priority: t.priority,
        due_date: t.due_date,
        estimated_minutes: t.estimated_minutes,
        tags: t.tags || [],
        section: t.section_group,
        is_canvas_assignment: Boolean(t.is_canvas_assignment),
        course: t.canvas_course_code || null,
        order_index: t.order_index,
        custom_properties: t.custom_properties || {},
        subtasks: t.subtasks || [],
        completed_at: t.completed_at,
        updated_at: t.updated_at,
      }));

    await recordMcpActivity(
      user,
      name,
      `Listed ${filtered.length} tasks (${status})`,
      true
    );
    return mcpUiResult(
      user,
      "tasks",
      { today, count: filtered.length, tasks: filtered },
      tasks
    );
  }

  if (name === "get_my_day") {
    await recordMcpActivity(
      user,
      name,
      "Fetched My Day schedule & Flight status",
      true
    );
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
      .filter((t) => (t.is_canvas_assignment || t.canvas_course_code) && !isTaskDoneStatus(t))
      .slice(0, 30)
      .map((t) => ({
        id: t.id,
        title: t.title,
        course: t.canvas_course_code,
        due_date: t.due_date,
        priority: t.priority,
        estimated_minutes: t.estimated_minutes,
      }));
    await recordMcpActivity(
      user,
      name,
      "Fetched Canvas grades, assignments, exams & classes",
      true
    );
    return mcpUiResult(
      user,
      "academics",
      {
        today: getTodayYmd(),
        lastSyncedAt: cfg.canvasApi?.lastSyncedAt || null,
        courses: (cfg.canvasApi?.courses || []).map((c) => ({
          id: c.id,
          courseCode: c.courseCode,
          name: c.name,
          currentScore: c.currentScore,
          currentGrade: c.currentGrade,
        })),
        upcomingCanvasAssignments: cfg.canvasApi?.upcomingAssignments || [],
        openCanvasTasksInKite: canvasTasks,
        announcements: cfg.canvasApi?.announcements || [],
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
    const weightPct = Math.min(
      95,
      Math.max(1, Number(args.finalExamWeightPct) || 20)
    );
    const match = String(args.courseMatch || "")
      .trim()
      .toLowerCase();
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

    await recordMcpActivity(
      user,
      name,
      `Computed What-If (${targetPct}% target)`,
      true
    );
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
    const overdue = open.filter((t) =>
      Boolean(t.due_date && t.due_date < today)
    );
    const dueToday = open.filter((t) => t.due_date === today);
    const byPriority = {
      Urgent: open.filter((t) => t.priority === "Urgent").length,
      High: open.filter((t) => t.priority === "High").length,
      Medium: open.filter((t) => t.priority === "Medium").length,
      Low: open.filter((t) => t.priority === "Low").length,
    };

    await recordMcpActivity(
      user,
      name,
      "Computed 7-day productivity stats",
      true
    );
    return mcpUiResult(
      user,
      "overview",
      {
        today,
        totalTasks: tasks.length,
        openCount: open.length,
        dueTodayCount: dueToday.length,
        dueTodayTasks: dueToday.map((t) => ({
          id: t.id,
          title: t.title,
          priority: t.priority,
          course: t.canvas_course_code,
        })),
        completedCount: done.length,
        completionRatePct:
          tasks.length > 0 ? Math.round((done.length / tasks.length) * 100) : 0,
        completedLast7Days: doneLast7d.length,
        overdueCount: overdue.length,
        overdueTasks: overdue.slice(0, 12).map((t) => ({
          id: t.id,
          title: t.title,
          due_date: t.due_date,
          priority: t.priority,
        })),
        openByPriority: byPriority,
        totalEstimatedOpenHours: Number(
          (
            open.reduce((s, t) => s + (Number(t.estimated_minutes) || 30), 0) /
            60
          ).toFixed(1)
        ),
      },
      tasks
    );
  }

  if (name === "get_my_journey") {
    const journeys = cfg.journeyState?.journeys || [];
    await recordMcpActivity(
      user,
      name,
      `Fetched ${journeys.length} journeys`,
      true
    );
    return mcpUiResult(user, "prowrite", {
      activeJourneyId: cfg.journeyState?.activeJourneyId || null,
      journeys: journeys.map((j) => ({
        id: j.id,
        title: j.title,
        vision: j.vision,
        progress: computeJourneyProgress(j),
        milestones: j.milestones,
        updatedAt: j.updatedAt,
      })),
    });
  }

  if (name === "get_my_flo") {
    const syl = cfg.studySession?.syllabus || null;
    const includeNotesheet = args.includeNotesheet !== false;
    await recordMcpActivity(
      user,
      name,
      "Fetched my flo study track & Mistake Vault",
      true
    );
    return mcpUiResult(user, "flo", {
      activeSyllabus: syl
        ? {
            id: syl.id,
            title: syl.title,
            overview: syl.overview,
            courseCode: syl.courseCode || null,
            dueDate: syl.dueDate || null,
            examDate: syl.examDate || null,
            progress: computeSyllabusProgress(syl),
            modules: syl.modules.map((m) => ({
              id: m.id,
              title: m.title,
              description: m.description,
              subtopics: m.subtopics.map((s) => ({
                id: s.id,
                title: s.title,
                description: s.description,
                estimatedMinutes: s.estimatedMinutes,
                state: s.state,
                masteryScore: s.masteryScore,
              })),
            })),
            flashcardsCount: (syl.flashcards || []).length,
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
    const query = String(args.titleOrId || "")
      .trim()
      .toLowerCase();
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
      matchedDoc
        ? `Fetched essay "${matchedDoc.title}"`
        : `Listed ${docs.length} ProWrite docs`,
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
              sections: matchedDoc.sections,
              annotations: matchedDoc.annotations || [],
              fullText: getEffectiveDocumentText(matchedDoc),
            },
          }
        : {
            activeDocId: pw?.activeDocId || null,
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
    await recordMcpActivity(
      user,
      name,
      "Fetched Life Context memory, skills.md & schema",
      true
    );
    return mcpText({
      memoryNotes: cfg.memoryNotes || [],
      personalSkillsMd: cfg.personalSkillsMd || "",
      installedSkillIds: cfg.installedSkillIds || [],
      workspaceSchema: {
        sections: cfg.sections || [],
        statuses: cfg.statuses || [],
        types: cfg.types || [],
        priorities: cfg.priorities || [],
        tags: cfg.tags || [],
      },
    });
  }

  // --- WRITE TOOLS (strictly gated by allowWrites) ---

  const requireWrites = async () => {
    if (!user.allowWrites) {
      await recordMcpActivity(
        user,
        name,
        "Blocked: Write access disabled",
        false
      );
      return {
        isError: true,
        ...mcpText(
          "Write access is disabled. Enable 'Allow Full Two-Way MCP Write Tools' in Kite Settings → Sync & Alerts."
        ),
      };
    }
    return null;
  };

  if (name === "sync_canvas") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const baseUrl = String(
      args.baseUrl || cfg.canvasApi?.baseUrl || ""
    ).trim();
    const accessToken = String(
      args.accessToken || cfg.canvasApi?.accessToken || ""
    ).trim();
    if (!baseUrl || !accessToken) {
      return {
        isError: true,
        ...mcpText(
          "Canvas URL and Personal Access Token are not configured in Kite. Pass baseUrl and accessToken (or configure Canvas in Kite Settings → Sync & Alerts)."
        ),
      };
    }

    const includeOverdue = Boolean(args.includeOverdue);
    const snap = await fetchCanvasLiveSnapshot({
      baseUrl,
      accessToken,
      includeOverdue,
      pastDays: includeOverdue ? 7 : 0,
      futureDays: 45,
    });

    if (!snap.ok) {
      await recordMcpActivity(user, name, `Canvas sync failed: ${snap.error}`, false);
      return { isError: true, ...mcpText(snap.error) };
    }

    const tasks = await fetchUserTasks(user);
    const autoComplete = cfg.canvasApi?.autoCompleteSubmitted ?? true;
    const doneStatus =
      (cfg.statuses || []).find((s) => /done|complete/i.test(s.label))?.label ||
      "Done";
    const defaultStatus = cfg.statuses?.[0]?.label || "To Do";

    const existingByCanvasId = new Map<string, TaskItem>();
    const existingByTitle = new Map<string, TaskItem>();
    for (const t of tasks) {
      const cid = t.custom_properties?.canvasAssignmentId;
      if (typeof cid === "string") existingByCanvasId.set(cid, t);
      existingByTitle.set(t.title.trim().toLowerCase(), t);
    }

    const importUnsubmitted = Boolean(args.importUnsubmitted);
    const importIds = new Set(
      Array.isArray(args.importAssignmentIds)
        ? args.importAssignmentIds.map((x) => String(x).trim())
        : []
    );
    const courseMatch = String(args.courseMatch || "")
      .trim()
      .toLowerCase();
    const importDaysAhead =
      typeof args.importDaysAhead === "number"
        ? Math.max(1, args.importDaysAhead)
        : 21;
    const maxImportDueYmd = addDaysYmd(importDaysAhead);
    const today = getTodayYmd();
    const twoDaysYmd = addDaysYmd(2);
    const nowIso = new Date().toISOString();

    let autoCompleted = 0;
    let updatedExisting = 0;
    let importedCount = 0;
    const importedTitles: string[] = [];

    for (const item of snap.assignments) {
      const existing =
        existingByCanvasId.get(item.canvasAssignmentId) ||
        existingByTitle.get(item.title.trim().toLowerCase());

      const richProps: Record<string, unknown> = {
        canvasAssignmentId: item.canvasAssignmentId,
        canvasSubmissionState: item.submissionState,
        ...(item.pointsPossible != null
          ? { canvasPointsPossible: item.pointsPossible }
          : {}),
        ...(item.score != null ? { canvasScore: item.score } : {}),
        ...(item.groupWeight != null
          ? { canvasGroupWeight: item.groupWeight }
          : {}),
        ...(item.rubricSummary ? { canvasRubric: item.rubricSummary } : {}),
        ...(item.htmlUrl ? { canvasUrl: item.htmlUrl } : {}),
      };

      if (existing) {
        const shouldComplete =
          autoComplete && item.isSubmitted && !isTaskDoneStatus(existing);
        await user.client
          .from("tasks")
          .update({
            ...(shouldComplete
              ? { status: doneStatus, completed_at: nowIso }
              : {}),
            ...(item.dueDate && !existing.due_date
              ? { due_date: item.dueDate }
              : {}),
            is_canvas_assignment: true,
            canvas_course_code: existing.canvas_course_code || item.courseCode,
            custom_properties: {
              ...(existing.custom_properties || {}),
              ...richProps,
            },
            updated_at: nowIso,
          })
          .eq("id", existing.id)
          .eq("user_id", user.userId);
        updatedExisting++;
        if (shouldComplete) autoCompleted++;
      } else {
        const explicitlySelected = importIds.has(item.canvasAssignmentId);
        const matchesAutoImport =
          importUnsubmitted &&
          !item.isSubmitted &&
          (!courseMatch ||
            item.courseCode.toLowerCase().includes(courseMatch) ||
            item.courseName.toLowerCase().includes(courseMatch)) &&
          (!item.dueDate || item.dueDate <= maxImportDueYmd);

        if (explicitlySelected || matchesAutoImport) {
          const sectionGroup =
            typeof args.targetSection === "string" && args.targetSection.trim()
              ? args.targetSection.trim()
              : item.dueDate && item.dueDate <= twoDaysYmd
                ? "today"
                : cfg.sections?.find((s) => /week|soon|upcoming/i.test(s.id))
                      ?.id ||
                  cfg.sections?.[0]?.id ||
                  "today";

          const { error: insErr } = await user.client.from("tasks").insert({
            user_id: user.userId,
            title: item.title,
            content: item.description || "",
            status: item.isSubmitted ? doneStatus : defaultStatus,
            type: item.isQuizOrExam ? "Exam" : "Assignment",
            priority: item.priority,
            due_date: item.dueDate,
            estimated_minutes: item.estimatedMinutes,
            tags: [item.courseCode],
            notes: [
              item.pointsPossible != null ? `${item.pointsPossible} pts` : null,
              item.groupName ? `Group: ${item.groupName}` : null,
              item.htmlUrl || null,
            ]
              .filter(Boolean)
              .join(" · "),
            is_canvas_assignment: true,
            canvas_course_code: item.courseCode,
            custom_properties: richProps,
            section_group: sectionGroup,
            order_index: 999 + importedCount,
            completed_at: item.isSubmitted ? nowIso : null,
            created_at: nowIso,
            updated_at: nowIso,
          });
          if (!insErr) {
            importedCount++;
            importedTitles.push(`${item.courseCode}: ${item.title}`);
          }
        }
      }
    }

    const upcomingAssignments: CanvasUpcomingAssignmentSummary[] =
      snap.assignments.slice(0, 45).map((a) => ({
        canvasAssignmentId: a.canvasAssignmentId,
        courseId: a.courseId,
        courseCode: a.courseCode,
        courseName: a.courseName,
        title: a.title,
        dueDate: a.dueDate,
        dueAt: a.dueAt,
        pointsPossible: a.pointsPossible,
        score: a.score,
        submissionState: a.submissionState,
        isSubmitted: a.isSubmitted,
        isMissing: a.isMissing,
        isQuizOrExam: a.isQuizOrExam,
        groupWeight: a.groupWeight,
        estimatedMinutes: a.estimatedMinutes,
        priority: a.priority,
        htmlUrl: a.htmlUrl,
      }));

    await saveUserConfig(user, {
      ...cfg,
      canvasApi: {
        baseUrl: snap.baseUrl,
        accessToken,
        autoCompleteSubmitted: autoComplete,
        lastSyncedAt: snap.syncedAt,
        courses: snap.courses,
        announcements: snap.announcements,
        upcomingAssignments,
      },
    });

    const unsubmittedUpcoming = snap.assignments.filter(
      (a) => !a.isSubmitted && (!a.dueDate || a.dueDate >= today)
    );
    const summary = `Synced Canvas: ${snap.courses.length} courses, ${autoCompleted} auto-completed, ${importedCount} imported`;
    await recordMcpActivity(user, name, summary, true);

    return mcpUiResult(user, "academics", {
      ok: true,
      syncedAt: snap.syncedAt,
      coursesCount: snap.courses.length,
      courses: snap.courses.map((c) => ({
        courseCode: c.courseCode,
        name: c.name,
        currentScore: c.currentScore,
        currentGrade: c.currentGrade,
      })),
      updatedExistingTasks: updatedExisting,
      autoCompletedTasks: autoCompleted,
      importedTasksCount: importedCount,
      importedTitles,
      unsubmittedUpcomingCount: unsubmittedUpcoming.length,
      unsubmittedUpcoming: unsubmittedUpcoming.slice(0, 20).map((a) => ({
        canvasAssignmentId: a.canvasAssignmentId,
        courseCode: a.courseCode,
        title: a.title,
        dueDate: a.dueDate,
        dueAt: a.dueAt,
        pointsPossible: a.pointsPossible,
        priority: a.priority,
      })),
      announcementsCount: snap.announcements.length,
    });
  }

  if (name === "create_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const title = String(args.title || "").trim();
    if (!title) return { isError: true, ...mcpText("Task title is required.") };

    const nowIso = new Date().toISOString();
    const statusStr =
      typeof args.status === "string" && args.status.trim()
        ? args.status.trim()
        : cfg.statuses?.[0]?.label || "To Do";
    const isDone = /done|complete/i.test(statusStr);
    const subtasks = normalizeSubtasksInput(args.subtasks, nowIso);
    const customProps =
      args.customProperties && typeof args.customProperties === "object"
        ? (args.customProperties as Record<string, unknown>)
        : {};

    const insertRow: Record<string, unknown> = {
      user_id: user.userId,
      title,
      content: typeof args.content === "string" ? args.content : "",
      status: statusStr,
      type:
        typeof args.type === "string" && args.type.trim()
          ? args.type.trim()
          : "General",
      priority:
        typeof args.priority === "string" && args.priority.trim()
          ? args.priority.trim()
          : "Medium",
      due_date:
        typeof args.dueDate === "string" && args.dueDate.trim()
          ? args.dueDate.trim()
          : null,
      estimated_minutes: Math.max(5, Number(args.estimatedMinutes) || 30),
      tags: Array.isArray(args.tags)
        ? args.tags.map((t) => String(t).trim()).filter(Boolean)
        : [],
      notes: typeof args.notes === "string" ? args.notes : "",
      is_canvas_assignment: Boolean(args.isCanvasAssignment),
      canvas_course_code:
        typeof args.canvasCourseCode === "string" &&
        args.canvasCourseCode.trim()
          ? args.canvasCourseCode.trim()
          : null,
      custom_properties: customProps,
      section_group:
        typeof args.section === "string" && args.section.trim()
          ? args.section.trim()
          : "today",
      order_index:
        typeof args.orderIndex === "number" ? args.orderIndex : 999,
      completed_at: isDone ? nowIso : null,
      created_at: nowIso,
      updated_at: nowIso,
      ...(subtasks ? { subtasks } : {}),
    };

    const { data, error } = await user.client
      .from("tasks")
      .insert(insertRow)
      .select("*")
      .single();

    if (error) {
      await recordMcpActivity(user, name, `Failed: ${error.message}`, false);
      return {
        isError: true,
        ...mcpText(`Failed to create task: ${error.message}`),
      };
    }
    await recordMcpActivity(user, name, `Created "${title}"`, true);
    return mcpUiResult(user, "tasks", { created: data });
  }

  if (name === "complete_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const target = findMatchingTask(tasks, args.taskId, args.titleMatch, true);
    if (!target) {
      return { isError: true, ...mcpText("Matching open task not found.") };
    }

    const doneStatus =
      (cfg.statuses || []).find((s) => /done|complete/i.test(s.label))?.label ||
      "Done";
    const nowIso = new Date().toISOString();
    const { error } = await user.client
      .from("tasks")
      .update({ status: doneStatus, completed_at: nowIso, updated_at: nowIso })
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) {
      return {
        isError: true,
        ...mcpText(`Failed to complete task: ${error.message}`),
      };
    }
    await recordMcpActivity(user, name, `Completed "${target.title}"`, true);
    return mcpUiResult(user, "tasks", {
      completed: { id: target.id, title: target.title },
    });
  }

  if (name === "update_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const target = findMatchingTask(tasks, args.taskId, args.titleMatch, false);
    if (!target) {
      return { isError: true, ...mcpText("Matching task not found.") };
    }

    const nowIso = new Date().toISOString();
    const patch: Record<string, unknown> = { updated_at: nowIso };

    if (typeof args.title === "string" && args.title.trim()) {
      patch.title = args.title.trim();
    }
    if (typeof args.content === "string") {
      patch.content = args.content;
    }
    if (typeof args.notes === "string") {
      patch.notes = args.notes;
    } else if (typeof args.appendNotes === "string" && args.appendNotes.trim()) {
      patch.notes = target.notes
        ? `${target.notes}\n${args.appendNotes.trim()}`
        : args.appendNotes.trim();
    }
    if (typeof args.priority === "string" && args.priority.trim()) {
      patch.priority = args.priority.trim();
    }
    if (typeof args.type === "string" && args.type.trim()) {
      patch.type = args.type.trim();
    }
    if (typeof args.status === "string" && args.status.trim()) {
      const nextStatus = args.status.trim();
      patch.status = nextStatus;
      patch.completed_at = /done|complete/i.test(nextStatus) ? nowIso : null;
    }
    if (args.dueDate !== undefined) {
      const rawDue = String(args.dueDate ?? "").trim();
      patch.due_date =
        !rawDue || rawDue.toLowerCase() === "clear" || rawDue === "null"
          ? null
          : rawDue;
    }
    if (typeof args.estimatedMinutes === "number") {
      patch.estimated_minutes = Math.max(1, args.estimatedMinutes);
    }
    if (typeof args.section === "string" && args.section.trim()) {
      patch.section_group = args.section.trim();
    }
    if (typeof args.isCanvasAssignment === "boolean") {
      patch.is_canvas_assignment = args.isCanvasAssignment;
    }
    if (args.canvasCourseCode !== undefined) {
      const code = String(args.canvasCourseCode ?? "").trim();
      patch.canvas_course_code = code || null;
    }
    if (typeof args.orderIndex === "number") {
      patch.order_index = args.orderIndex;
    }

    // Tags: replace, addTags, removeTags
    if (Array.isArray(args.tags)) {
      patch.tags = args.tags.map((t) => String(t).trim()).filter(Boolean);
    } else if (Array.isArray(args.addTags) || Array.isArray(args.removeTags)) {
      const tagSet = new Set(Array.isArray(target.tags) ? target.tags : []);
      if (Array.isArray(args.addTags)) {
        for (const t of args.addTags) {
          const clean = String(t).trim();
          if (clean) tagSet.add(clean);
        }
      }
      if (Array.isArray(args.removeTags)) {
        const remLower = new Set(
          args.removeTags.map((t) => String(t).trim().toLowerCase())
        );
        for (const existingTag of Array.from(tagSet)) {
          if (remLower.has(existingTag.toLowerCase())) tagSet.delete(existingTag);
        }
      }
      patch.tags = Array.from(tagSet);
    }

    // Custom properties merge / key deletion
    if (args.customProperties && typeof args.customProperties === "object") {
      const merged: Record<string, unknown> = {
        ...(target.custom_properties || {}),
      };
      for (const [k, val] of Object.entries(
        args.customProperties as Record<string, unknown>
      )) {
        if (val === null) {
          delete merged[k];
        } else {
          merged[k] = val;
        }
      }
      patch.custom_properties = merged;
    }

    // Full subtasks replacement if provided
    const nextSubs = normalizeSubtasksInput(args.subtasks, nowIso);
    if (nextSubs !== undefined) {
      patch.subtasks = nextSubs;
    }

    const { error } = await user.client
      .from("tasks")
      .update(patch)
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) {
      return {
        isError: true,
        ...mcpText(`Failed to update task: ${error.message}`),
      };
    }
    await recordMcpActivity(user, name, `Updated "${target.title}"`, true);
    return mcpUiResult(user, "tasks", {
      updated: {
        id: target.id,
        title: (patch.title as string) || target.title,
        patch,
      },
    });
  }

  if (name === "delete_task") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const tasks = await fetchUserTasks(user);
    const target = findMatchingTask(tasks, args.taskId, args.titleMatch, false);
    if (!target) {
      return { isError: true, ...mcpText("Matching task not found.") };
    }

    const { error } = await user.client
      .from("tasks")
      .delete()
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) {
      return {
        isError: true,
        ...mcpText(`Failed to delete task: ${error.message}`),
      };
    }
    await recordMcpActivity(user, name, `Deleted "${target.title}"`, true);
    return mcpUiResult(user, "tasks", {
      deleted: { id: target.id, title: target.title },
    });
  }

  if (name === "batch_tasks") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    const today = getTodayYmd();
    const nowIso = new Date().toISOString();

    if (action === "create_many") {
      const list = Array.isArray(args.tasksToCreate) ? args.tasksToCreate : [];
      if (list.length === 0) {
        return {
          isError: true,
          ...mcpText("Provide tasksToCreate array for create_many."),
        };
      }
      const rows = list
        .map((raw, idx) => {
          const item = (raw || {}) as Record<string, unknown>;
          const title = String(item.title || "").trim();
          if (!title) return null;
          const statusStr =
            typeof item.status === "string" && item.status.trim()
              ? item.status.trim()
              : "To Do";
          const subs = normalizeSubtasksInput(item.subtasks, nowIso);
          return {
            user_id: user.userId,
            title,
            content: typeof item.content === "string" ? item.content : "",
            notes: typeof item.notes === "string" ? item.notes : "",
            status: statusStr,
            type:
              typeof item.type === "string" && item.type.trim()
                ? item.type.trim()
                : "General",
            priority:
              typeof item.priority === "string" && item.priority.trim()
                ? item.priority.trim()
                : "Medium",
            due_date:
              typeof item.dueDate === "string" && item.dueDate.trim()
                ? item.dueDate.trim()
                : null,
            estimated_minutes: Math.max(5, Number(item.estimatedMinutes) || 30),
            tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
            is_canvas_assignment: Boolean(item.canvasCourseCode),
            canvas_course_code:
              typeof item.canvasCourseCode === "string"
                ? item.canvasCourseCode
                : null,
            custom_properties: {},
            section_group:
              typeof item.section === "string" && item.section.trim()
                ? item.section.trim()
                : "today",
            order_index: 999 + idx,
            completed_at: /done|complete/i.test(statusStr) ? nowIso : null,
            created_at: nowIso,
            updated_at: nowIso,
            ...(subs ? { subtasks: subs } : {}),
          };
        })
        .filter((r): r is NonNullable<typeof r> => r !== null);

      const { data, error } = await user.client
        .from("tasks")
        .insert(rows)
        .select("id, title, due_date, priority, section_group");
      if (error) {
        return {
          isError: true,
          ...mcpText(`Batch create failed: ${error.message}`),
        };
      }
      await recordMcpActivity(
        user,
        name,
        `Batch created ${data?.length || 0} tasks`,
        true
      );
      return mcpUiResult(user, "tasks", {
        ok: true,
        action,
        createdCount: data?.length || 0,
        created: data || [],
      });
    }

    const tasks = await fetchUserTasks(user);
    const ids = Array.isArray(args.taskIds) ? args.taskIds.map(String) : [];
    const matches = Array.isArray(args.titleMatches)
      ? args.titleMatches.map((s) => String(s).toLowerCase())
      : [];
    const filterSection =
      typeof args.filterSection === "string"
        ? args.filterSection.trim().toLowerCase()
        : "";
    const filterCourse =
      typeof args.filterCourse === "string"
        ? args.filterCourse.trim().toLowerCase()
        : "";

    if (action === "reorder") {
      const ordered = ids.length > 0 ? ids : matches;
      let reorderedCount = 0;
      for (let i = 0; i < ordered.length; i++) {
        const key = ordered[i];
        const t =
          tasks.find((x) => x.id === key) ||
          tasks.find((x) => x.title.toLowerCase().includes(key.toLowerCase()));
        if (t) {
          await user.client
            .from("tasks")
            .update({ order_index: i, updated_at: nowIso })
            .eq("id", t.id)
            .eq("user_id", user.userId);
          reorderedCount++;
        }
      }
      await recordMcpActivity(
        user,
        name,
        `Reordered ${reorderedCount} tasks`,
        true
      );
      return mcpUiResult(user, "tasks", {
        ok: true,
        action,
        reorderedCount,
      });
    }

    let targets: TaskItem[] = [];
    if (action === "reschedule_overdue_to_today") {
      targets = tasks.filter(
        (t) =>
          !isTaskDoneStatus(t) && Boolean(t.due_date && t.due_date < today)
      );
      for (const t of targets) {
        await user.client
          .from("tasks")
          .update({
            due_date: today,
            section_group: "today",
            updated_at: nowIso,
          })
          .eq("id", t.id)
          .eq("user_id", user.userId);
      }
    } else {
      targets = tasks.filter((t) => {
        if (ids.includes(t.id)) return true;
        if (matches.some((m) => m && t.title.toLowerCase().includes(m)))
          return true;
        if (
          filterSection &&
          !isTaskDoneStatus(t) &&
          (t.section_group || "").toLowerCase() === filterSection
        ) {
          return true;
        }
        if (
          filterCourse &&
          !isTaskDoneStatus(t) &&
          (t.canvas_course_code || "").toLowerCase().includes(filterCourse)
        ) {
          return true;
        }
        return false;
      });

      if (action === "delete_many") {
        for (const t of targets) {
          await user.client
            .from("tasks")
            .delete()
            .eq("id", t.id)
            .eq("user_id", user.userId);
        }
      } else {
        const doneStatus =
          (cfg.statuses || []).find((s) => /done|complete/i.test(s.label))
            ?.label || "Done";
        const todoStatus = cfg.statuses?.[0]?.label || "To Do";

        for (const t of targets) {
          const patch: Record<string, unknown> = { updated_at: nowIso };
          if (action === "complete_many") {
            patch.status = doneStatus;
            patch.completed_at = nowIso;
          } else if (action === "reopen_many") {
            patch.status = todoStatus;
            patch.completed_at = null;
          } else if (
            action === "move_section" &&
            typeof args.section === "string"
          ) {
            patch.section_group = args.section;
          } else if (
            action === "set_priority" &&
            typeof args.priority === "string"
          ) {
            patch.priority = args.priority as TaskPriority;
          } else if (action === "update_many") {
            if (typeof args.section === "string" && args.section.trim())
              patch.section_group = args.section.trim();
            if (typeof args.priority === "string" && args.priority.trim())
              patch.priority = args.priority.trim();
            if (typeof args.status === "string" && args.status.trim()) {
              patch.status = args.status.trim();
              patch.completed_at = /done|complete/i.test(args.status)
                ? nowIso
                : null;
            }
            if (typeof args.type === "string" && args.type.trim())
              patch.type = args.type.trim();
            if (args.dueDate !== undefined) {
              const rawDue = String(args.dueDate ?? "").trim();
              patch.due_date =
                !rawDue || rawDue.toLowerCase() === "clear" ? null : rawDue;
            }
            if (typeof args.estimatedMinutes === "number") {
              patch.estimated_minutes = Math.max(1, args.estimatedMinutes);
            }
            if (args.canvasCourseCode !== undefined) {
              patch.canvas_course_code =
                String(args.canvasCourseCode || "").trim() || null;
            }
            if (
              Array.isArray(args.addTags) ||
              Array.isArray(args.removeTags)
            ) {
              const tagSet = new Set(Array.isArray(t.tags) ? t.tags : []);
              for (const add of Array.isArray(args.addTags)
                ? args.addTags
                : []) {
                const clean = String(add).trim();
                if (clean) tagSet.add(clean);
              }
              const remLower = new Set(
                (Array.isArray(args.removeTags) ? args.removeTags : []).map(
                  (x) => String(x).trim().toLowerCase()
                )
              );
              for (const ex of Array.from(tagSet)) {
                if (remLower.has(ex.toLowerCase())) tagSet.delete(ex);
              }
              patch.tags = Array.from(tagSet);
            }
          }
          await user.client
            .from("tasks")
            .update(patch)
            .eq("id", t.id)
            .eq("user_id", user.userId);
        }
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
    const target = findMatchingTask(
      tasks,
      args.taskId,
      args.taskTitleMatch,
      false
    );
    if (!target) {
      return {
        isError: true,
        ...mcpText("Matching parent task not found."),
      };
    }

    const action = String(args.action || "add");
    const subId = typeof args.subtaskId === "string" ? args.subtaskId.trim() : "";
    const subTitle =
      typeof args.subtaskTitle === "string" ? args.subtaskTitle.trim() : "";
    const nowIso = new Date().toISOString();

    let nextSubs: SubTask[] = Array.isArray(target.subtasks)
      ? [...target.subtasks]
      : [];

    const matchesSub = (s: SubTask) =>
      (subId && s.id === subId) ||
      (subTitle && s.title.toLowerCase().includes(subTitle.toLowerCase()));

    if (action === "add") {
      if (!subTitle) {
        return { isError: true, ...mcpText("subtaskTitle is required for add.") };
      }
      const rawDue = typeof args.dueDate === "string" ? args.dueDate.trim() : "";
      nextSubs.push({
        id: makeShortId("sub"),
        title: subTitle,
        completed: Boolean(args.completed),
        due_date: rawDue || null,
        created_at: nowIso,
      });
    } else if (action === "add_many") {
      const added = normalizeSubtasksInput(args.subtasks, nowIso) || [];
      nextSubs.push(...added);
    } else if (action === "replace_all") {
      nextSubs = normalizeSubtasksInput(args.subtasks, nowIso) || [];
    } else if (action === "clear_completed") {
      nextSubs = nextSubs.filter((s) => !s.completed);
    } else if (action === "reorder") {
      const orderInput = normalizeSubtasksInput(args.subtasks, nowIso) || [];
      const reordered: SubTask[] = [];
      const used = new Set<string>();
      for (const item of orderInput) {
        const found = nextSubs.find(
          (s) =>
            !used.has(s.id) &&
            (s.id === item.id ||
              s.title.toLowerCase().includes(item.title.toLowerCase()))
        );
        if (found) {
          used.add(found.id);
          reordered.push(found);
        }
      }
      for (const s of nextSubs) {
        if (!used.has(s.id)) reordered.push(s);
      }
      nextSubs = reordered;
    } else if (
      action === "update" ||
      action === "toggle" ||
      action === "complete" ||
      action === "uncomplete"
    ) {
      if (!subId && !subTitle) {
        return {
          isError: true,
          ...mcpText("Provide subtaskId or subtaskTitle to match."),
        };
      }
      nextSubs = nextSubs.map((s) => {
        if (!matchesSub(s)) return s;
        const updated: SubTask = { ...s };
        if (action === "toggle") updated.completed = !s.completed;
        if (action === "complete") updated.completed = true;
        if (action === "uncomplete") updated.completed = false;
        if (action === "update") {
          if (typeof args.newTitle === "string" && args.newTitle.trim()) {
            updated.title = args.newTitle.trim();
          }
          if (typeof args.completed === "boolean") {
            updated.completed = args.completed;
          }
          if (args.dueDate !== undefined) {
            const rawDue = String(args.dueDate ?? "").trim();
            updated.due_date =
              !rawDue || rawDue.toLowerCase() === "clear" ? null : rawDue;
          }
        }
        return updated;
      });
    } else if (action === "delete") {
      nextSubs = nextSubs.filter((s) => !matchesSub(s));
    } else {
      return {
        isError: true,
        ...mcpText(`Unknown manage_subtasks action: ${action}`),
      };
    }

    const { error } = await user.client
      .from("tasks")
      .update({ subtasks: nextSubs, updated_at: nowIso })
      .eq("id", target.id)
      .eq("user_id", user.userId);

    if (error) {
      return {
        isError: true,
        ...mcpText(`Failed to update subtasks: ${error.message}`),
      };
    }
    await recordMcpActivity(
      user,
      name,
      `Subtasks (${action}) on "${target.title}"`,
      true
    );
    return mcpUiResult(user, "tasks", {
      taskId: target.id,
      taskTitle: target.title,
      action,
      subtasks: nextSubs,
    });
  }

  if (name === "manage_journey") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const nowIso = new Date().toISOString();
    const action = String(args.action || "");
    const jState = cfg.journeyState || {
      activeJourneyId: "",
      journeys: [],
      updatedAt: nowIso,
    };
    let journeys: JourneyRoadmap[] = [...(jState.journeys || [])];
    let activeJourneyId = jState.activeJourneyId || journeys[0]?.id || "";

    if (action === "create_journey") {
      const title = String(args.title || args.newTitle || "").trim();
      if (!title) {
        return {
          isError: true,
          ...mcpText("title is required for create_journey."),
        };
      }
      const newJ: JourneyRoadmap = {
        id: makeShortId("jrn"),
        title,
        vision: String(args.vision || args.description || "").trim(),
        milestones: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      journeys.push(newJ);
      if (args.setActive !== false || !activeJourneyId) {
        activeJourneyId = newJ.id;
      }
      await saveUserConfig(user, {
        ...cfg,
        journeyState: {
          ...jState,
          activeJourneyId,
          journeys,
          updatedAt: nowIso,
        },
      });
      await recordMcpActivity(user, name, `Created journey "${title}"`, true);
      return mcpUiResult(user, "prowrite", { ok: true, createdJourney: newJ });
    }

    if (journeys.length === 0) {
      return {
        isError: true,
        ...mcpText(
          "No journeys found in Kite. Call manage_journey with action='create_journey' first."
        ),
      };
    }

    const jId = typeof args.journeyId === "string" ? args.journeyId.trim() : "";
    const matchTitle = String(args.journeyTitleMatch || "")
      .trim()
      .toLowerCase();
    let targetIdx = jId
      ? journeys.findIndex((j) => j.id === jId)
      : matchTitle
        ? journeys.findIndex((j) => j.title.toLowerCase().includes(matchTitle))
        : journeys.findIndex((j) => j.id === activeJourneyId);
    if (targetIdx < 0) targetIdx = 0;

    if (action === "switch_active_journey") {
      activeJourneyId = journeys[targetIdx].id;
      await saveUserConfig(user, {
        ...cfg,
        journeyState: {
          ...jState,
          activeJourneyId,
          journeys,
          updatedAt: nowIso,
        },
      });
      await recordMcpActivity(
        user,
        name,
        `Switched active journey to "${journeys[targetIdx].title}"`,
        true
      );
      return mcpUiResult(user, "prowrite", {
        ok: true,
        activeJourney: journeys[targetIdx].title,
      });
    }

    if (action === "update_journey") {
      const curJ = journeys[targetIdx];
      journeys[targetIdx] = {
        ...curJ,
        title:
          typeof args.newTitle === "string" && args.newTitle.trim()
            ? args.newTitle.trim()
            : curJ.title,
        vision:
          typeof args.vision === "string"
            ? args.vision
            : typeof args.description === "string"
              ? args.description
              : curJ.vision,
        updatedAt: nowIso,
      };
      if (args.setActive) activeJourneyId = curJ.id;
      await saveUserConfig(user, {
        ...cfg,
        journeyState: {
          ...jState,
          activeJourneyId,
          journeys,
          updatedAt: nowIso,
        },
      });
      await recordMcpActivity(
        user,
        name,
        `Updated journey "${journeys[targetIdx].title}"`,
        true
      );
      return mcpUiResult(user, "prowrite", {
        ok: true,
        journey: journeys[targetIdx],
      });
    }

    if (action === "delete_journey") {
      const removed = journeys[targetIdx];
      journeys = journeys.filter((_, i) => i !== targetIdx);
      if (activeJourneyId === removed.id) {
        activeJourneyId = journeys[0]?.id || "";
      }
      await saveUserConfig(user, {
        ...cfg,
        journeyState: {
          ...jState,
          activeJourneyId,
          journeys,
          updatedAt: nowIso,
        },
      });
      await recordMcpActivity(
        user,
        name,
        `Deleted journey "${removed.title}"`,
        true
      );
      return mcpUiResult(user, "prowrite", {
        ok: true,
        deletedJourney: removed.title,
      });
    }

    const mId =
      typeof args.milestoneId === "string" ? args.milestoneId.trim() : "";
    const mTitle = String(args.milestoneTitle || "").trim();
    const subId = typeof args.subId === "string" ? args.subId.trim() : "";
    const subTitle = String(args.subTitle || "").trim();
    const cpTitle = String(args.checkpointTitle || "").trim();

    const matchesMilestone = (m: JourneyMilestone) =>
      (mId && m.id === mId) ||
      (mTitle && m.title.toLowerCase().includes(mTitle.toLowerCase()));

    const matchesSub = (sm: JourneySubMilestone) =>
      (subId && sm.id === subId) ||
      (subTitle && sm.title.toLowerCase().includes(subTitle.toLowerCase()));

    journeys = journeys.map((j, i) => {
      if (i !== targetIdx) return j;
      let milestones: JourneyMilestone[] = [...j.milestones];

      if (action === "add_milestone") {
        if (!mTitle) return j;
        const subList: JourneySubMilestone[] = Array.isArray(args.subMilestones)
          ? args.subMilestones
              .map((raw) => {
                const sm = (raw || {}) as Record<string, unknown>;
                const st = String(sm.title || "").trim();
                if (!st) return null;
                return {
                  id: makeShortId("subms"),
                  title: st,
                  timeframe:
                    typeof sm.timeframe === "string" ? sm.timeframe : undefined,
                  description:
                    typeof sm.description === "string"
                      ? sm.description
                      : undefined,
                  status: normalizeJourneyStatus(
                    typeof sm.status === "string" ? sm.status : "upcoming"
                  ),
                  checkpoints: normalizeCheckpointsInput(sm.checkpoints),
                } as JourneySubMilestone;
              })
              .filter((x): x is JourneySubMilestone => Boolean(x))
          : [];

        const newMs: JourneyMilestone = {
          id: makeShortId("ms"),
          title: mTitle,
          description:
            typeof args.description === "string" ? args.description : undefined,
          timeframe: String(args.timeframe || "Upcoming"),
          category: normalizeJourneyCategory(
            typeof args.category === "string" ? args.category : "custom"
          ),
          status: normalizeJourneyStatus(
            typeof args.status === "string" ? args.status : "upcoming"
          ),
          checkpoints: normalizeCheckpointsInput(args.checkpoints),
          subMilestones: subList,
          orderIndex: milestones.length,
          createdAt: nowIso,
          completedAt:
            args.status === "completed" ? nowIso : null,
        };
        if (
          typeof args.insertAtIndex === "number" &&
          args.insertAtIndex >= 0 &&
          args.insertAtIndex <= milestones.length
        ) {
          milestones.splice(args.insertAtIndex, 0, newMs);
          milestones = milestones.map((m, idx2) => ({
            ...m,
            orderIndex: idx2,
          }));
        } else {
          milestones.push(newMs);
        }
      } else if (action === "update_milestone") {
        milestones = milestones.map((m) => {
          if (!matchesMilestone(m)) return m;
          const nextStatus =
            typeof args.status === "string"
              ? normalizeJourneyStatus(args.status)
              : m.status;
          return {
            ...m,
            title:
              typeof args.newTitle === "string" && args.newTitle.trim()
                ? args.newTitle.trim()
                : m.title,
            description:
              typeof args.description === "string"
                ? args.description
                : m.description,
            timeframe:
              typeof args.timeframe === "string" && args.timeframe.trim()
                ? args.timeframe.trim()
                : m.timeframe,
            category:
              typeof args.category === "string"
                ? normalizeJourneyCategory(args.category)
                : m.category,
            status: nextStatus,
            completedAt:
              nextStatus === "completed"
                ? m.completedAt || nowIso
                : null,
            checkpoints: Array.isArray(args.checkpoints)
              ? normalizeCheckpointsInput(args.checkpoints)
              : m.checkpoints,
          };
        });
      } else if (action === "complete_milestone") {
        milestones = milestones.map((m) =>
          matchesMilestone(m)
            ? {
                ...m,
                status: m.status === "completed" ? "in_progress" : "completed",
                completedAt: m.status === "completed" ? null : nowIso,
              }
            : m
        );
      } else if (action === "delete_milestone") {
        milestones = milestones
          .filter((m) => !matchesMilestone(m))
          .map((m, idx2) => ({ ...m, orderIndex: idx2 }));
      } else if (action === "reorder_milestones") {
        const orderKeys = Array.isArray(args.orderedTitlesOrIds)
          ? args.orderedTitlesOrIds.map((x) => String(x).trim())
          : [];
        const reordered: JourneyMilestone[] = [];
        const used = new Set<string>();
        for (const k of orderKeys) {
          const found = milestones.find(
            (m) =>
              !used.has(m.id) &&
              (m.id === k || m.title.toLowerCase().includes(k.toLowerCase()))
          );
          if (found) {
            used.add(found.id);
            reordered.push(found);
          }
        }
        for (const m of milestones) {
          if (!used.has(m.id)) reordered.push(m);
        }
        milestones = reordered.map((m, idx2) => ({ ...m, orderIndex: idx2 }));
      } else if (action === "add_subjourney") {
        if (subTitle) {
          milestones = milestones.map((m) =>
            matchesMilestone(m)
              ? {
                  ...m,
                  subMilestones: [
                    ...(m.subMilestones || []),
                    {
                      id: makeShortId("subms"),
                      title: subTitle,
                      timeframe:
                        typeof args.timeframe === "string"
                          ? args.timeframe
                          : undefined,
                      description:
                        typeof args.description === "string"
                          ? args.description
                          : undefined,
                      status: normalizeJourneyStatus(
                        typeof args.status === "string"
                          ? args.status
                          : "upcoming"
                      ),
                      checkpoints: normalizeCheckpointsInput(args.checkpoints),
                    },
                  ],
                }
              : m
          );
        }
      } else if (action === "update_subjourney") {
        milestones = milestones.map((m) => {
          if (mId || mTitle ? !matchesMilestone(m) : false) return m;
          return {
            ...m,
            subMilestones: (m.subMilestones || []).map((sm) => {
              if (!matchesSub(sm)) return sm;
              return {
                ...sm,
                title:
                  typeof args.newTitle === "string" && args.newTitle.trim()
                    ? args.newTitle.trim()
                    : sm.title,
                description:
                  typeof args.description === "string"
                    ? args.description
                    : sm.description,
                timeframe:
                  typeof args.timeframe === "string"
                    ? args.timeframe
                    : sm.timeframe,
                status:
                  typeof args.status === "string"
                    ? normalizeJourneyStatus(args.status)
                    : sm.status,
                checkpoints: Array.isArray(args.checkpoints)
                  ? normalizeCheckpointsInput(args.checkpoints)
                  : sm.checkpoints,
              };
            }),
          };
        });
      } else if (action === "delete_subjourney") {
        milestones = milestones.map((m) => {
          if (mId || mTitle ? !matchesMilestone(m) : false) return m;
          return {
            ...m,
            subMilestones: (m.subMilestones || []).filter(
              (sm) => !matchesSub(sm)
            ),
          };
        });
      } else if (
        action === "add_checkpoint" ||
        action === "update_checkpoint" ||
        action === "toggle_checkpoint" ||
        action === "delete_checkpoint"
      ) {
        const mutateCps = (cps: JourneyCheckpoint[]): JourneyCheckpoint[] => {
          if (action === "add_checkpoint") {
            const extra = Array.isArray(args.checkpoints)
              ? normalizeCheckpointsInput(args.checkpoints)
              : cpTitle
                ? [
                    {
                      id: makeShortId("cp"),
                      title: cpTitle,
                      completed: Boolean(args.completed),
                    },
                  ]
                : [];
            return [...cps, ...extra];
          }
          if (action === "toggle_checkpoint" && cpTitle) {
            return cps.map((cp) =>
              cp.title.toLowerCase().includes(cpTitle.toLowerCase())
                ? { ...cp, completed: !cp.completed }
                : cp
            );
          }
          if (action === "update_checkpoint" && cpTitle) {
            return cps.map((cp) =>
              cp.title.toLowerCase().includes(cpTitle.toLowerCase())
                ? {
                    ...cp,
                    title:
                      typeof args.newTitle === "string" && args.newTitle.trim()
                        ? args.newTitle.trim()
                        : cp.title,
                    completed:
                      typeof args.completed === "boolean"
                        ? args.completed
                        : cp.completed,
                  }
                : cp
            );
          }
          if (action === "delete_checkpoint" && cpTitle) {
            return cps.filter(
              (cp) => !cp.title.toLowerCase().includes(cpTitle.toLowerCase())
            );
          }
          return cps;
        };

        milestones = milestones.map((m) => {
          if (mId || mTitle ? !matchesMilestone(m) : false) return m;
          if (subId || subTitle) {
            return {
              ...m,
              subMilestones: (m.subMilestones || []).map((sm) =>
                matchesSub(sm)
                  ? { ...sm, checkpoints: mutateCps(sm.checkpoints || []) }
                  : sm
              ),
            };
          }
          return {
            ...m,
            checkpoints: mutateCps(m.checkpoints || []),
          };
        });
      }

      return { ...j, milestones, updatedAt: nowIso };
    });

    await saveUserConfig(user, {
      ...cfg,
      journeyState: {
        ...jState,
        activeJourneyId,
        journeys,
        updatedAt: nowIso,
      },
    });
    const summary = `${action} on journey "${journeys[targetIdx].title}"`;
    await recordMcpActivity(user, name, summary, true);
    return mcpUiResult(user, "prowrite", {
      ok: true,
      summary,
      journey: journeys[targetIdx],
    });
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
    const maxFocus = Math.min(
      120,
      Math.max(25, Number(args.maxFocusMinutes) || 50)
    );
    const breakMins = Math.min(
      30,
      Math.max(5, Number(args.breakMinutes) || 10)
    );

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

    planned.sort(
      (a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime)
    );
    const nextSchedule: MyDaySchedule = {
      date: today,
      dayStartTime: formatMinutes(startMin),
      dayEndTime: formatMinutes(endMin),
      blocks: planned,
      aiSummary: `Auto-planned ${planned.length} blocks around locked classes.`,
      updatedAt: new Date().toISOString(),
    };

    await saveUserConfig(user, { ...cfg, myDaySchedule: nextSchedule });
    await recordMcpActivity(
      user,
      name,
      `Auto-planned ${planned.length} blocks`,
      true
    );
    return mcpUiResult(
      user,
      "my_day",
      { ok: true, schedule: nextSchedule },
      tasks
    );
  }

  if (name === "schedule_my_day") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    const today = getTodayYmd();
    const cur: MyDaySchedule = cfg.myDaySchedule || {
      date: today,
      dayStartTime: "08:00",
      dayEndTime: "22:00",
      blocks: [],
      updatedAt: new Date().toISOString(),
    };
    let nextBlocks: MyDayBlock[] = [...(cur.blocks || [])];
    const blockId = typeof args.blockId === "string" ? args.blockId.trim() : "";
    const qTitle = String(args.title || "")
      .trim()
      .toLowerCase();

    const matchesBlock = (b: MyDayBlock) =>
      (blockId && b.id === blockId) ||
      (qTitle && (b.title || "").toLowerCase().includes(qTitle));

    if (action === "add_block") {
      const title = String(args.title || "Focus Block").trim();
      const startTime = String(args.startTime || "09:00");
      const endTime = String(args.endTime || "10:00");
      nextBlocks.push({
        id: makeShortId("mdb"),
        taskId: typeof args.taskId === "string" ? args.taskId : null,
        title,
        startTime,
        endTime,
        durationMinutes: calcDurationMinutes(startTime, endTime),
        category: typeof args.category === "string" ? args.category : undefined,
        priority: typeof args.priority === "string" ? args.priority : undefined,
        notes: args.notes ? String(args.notes) : "",
        completed: Boolean(args.completed),
      });
      nextBlocks.sort(
        (a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime)
      );
    } else if (action === "update_block") {
      nextBlocks = nextBlocks.map((b) => {
        if (!matchesBlock(b)) return b;
        const nextStart =
          typeof args.startTime === "string" && args.startTime
            ? args.startTime
            : b.startTime;
        const nextEnd =
          typeof args.endTime === "string" && args.endTime
            ? args.endTime
            : b.endTime;
        return {
          ...b,
          title:
            typeof args.newTitle === "string" && args.newTitle.trim()
              ? args.newTitle.trim()
              : b.title,
          taskId:
            typeof args.taskId === "string" ? args.taskId || null : b.taskId,
          startTime: nextStart,
          endTime: nextEnd,
          durationMinutes: calcDurationMinutes(nextStart, nextEnd),
          category:
            typeof args.category === "string" ? args.category : b.category,
          priority:
            typeof args.priority === "string" ? args.priority : b.priority,
          notes: typeof args.notes === "string" ? args.notes : b.notes,
          completed:
            typeof args.completed === "boolean" ? args.completed : b.completed,
        };
      });
      nextBlocks.sort(
        (a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime)
      );
    } else if (action === "delete_block") {
      nextBlocks = nextBlocks.filter((b) => !matchesBlock(b));
    } else if (action === "clear_day") {
      nextBlocks = [];
    } else if (action === "replace_blocks" && Array.isArray(args.blocks)) {
      nextBlocks = (args.blocks as Array<Record<string, unknown>>).map(
        (b, i) => {
          const st = String(b.startTime || "09:00");
          const et = String(b.endTime || "10:00");
          return {
            id: `mdb-${Date.now().toString(36)}-${i}`,
            taskId: typeof b.taskId === "string" ? b.taskId : null,
            title: String(b.title || "Focus Block"),
            startTime: st,
            endTime: et,
            durationMinutes: calcDurationMinutes(st, et),
            category: typeof b.category === "string" ? b.category : undefined,
            priority: typeof b.priority === "string" ? b.priority : undefined,
            notes: b.notes ? String(b.notes) : "",
            completed: Boolean(b.completed),
          };
        }
      );
      nextBlocks.sort(
        (a, b) => parseMinutes(a.startTime) - parseMinutes(b.startTime)
      );
    } else if (action === "shift_blocks") {
      const delta = Number(args.shiftMinutes) || 0;
      const threshold = args.afterTime ? parseMinutes(String(args.afterTime)) : 0;
      nextBlocks = nextBlocks.map((b) => {
        const s = parseMinutes(b.startTime);
        const e = parseMinutes(b.endTime);
        if (s < threshold) return b;
        return {
          ...b,
          startTime: formatMinutes(s + delta),
          endTime: formatMinutes(e + delta),
        };
      });
    } else if (action === "complete_block") {
      nextBlocks = nextBlocks.map((b) =>
        matchesBlock(b) ? { ...b, completed: !b.completed } : b
      );
    } else {
      return {
        isError: true,
        ...mcpText(`Invalid schedule_my_day action: ${action}`),
      };
    }

    const nextSchedule: MyDaySchedule = {
      ...cur,
      date: today,
      blocks: nextBlocks,
      updatedAt: new Date().toISOString(),
    };
    await saveUserConfig(user, { ...cfg, myDaySchedule: nextSchedule });
    await recordMcpActivity(
      user,
      name,
      `My Day (${action}) — ${nextBlocks.length} blocks`,
      true
    );
    return mcpUiResult(user, "my_day", { ok: true, schedule: nextSchedule });
  }

  if (name === "start_focus_flight") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const mins = Math.min(240, Math.max(5, Number(args.durationMinutes) || 45));
    const objective = String(args.objective || "Deep Work").trim();
    const originCode = String(args.originCode || "JFK")
      .toUpperCase()
      .slice(0, 3);
    const destCode = String(args.destCode || "LHR")
      .toUpperCase()
      .slice(0, 3);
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
    await recordMcpActivity(
      user,
      name,
      `Started ${mins}m flight ${originCode}→${destCode}: ${objective}`,
      true
    );
    return mcpUiResult(user, "my_day", { ok: true, activeFlight: flight });
  }

  if (name === "control_focus_flight") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const cur = cfg.activeFlight;
    if (!cur) {
      return {
        isError: true,
        ...mcpText("No active Focus Flight to control."),
      };
    }

    const action = String(args.action || "");
    const nowMs = Date.now();
    const nextFlight = { ...cur, updatedAt: new Date(nowMs).toISOString() };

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
      return {
        isError: true,
        ...mcpText(`Invalid flight action: ${action}`),
      };
    }

    await saveUserConfig(user, { ...cfg, activeFlight: nextFlight });
    await recordMcpActivity(
      user,
      name,
      `Flight ${action}: ${cur.objective}`,
      true
    );
    return mcpUiResult(user, "my_day", {
      ok: true,
      action,
      activeFlight: nextFlight,
    });
  }

  if (name === "manage_exams_and_classes") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    const idStr = typeof args.id === "string" ? args.id.trim() : "";
    const title = String(args.title || "").trim();
    let exams: ExamAutopilotItem[] = [...(cfg.customExams || [])];
    let classes: RecurringClassBlock[] = [...(cfg.recurringClasses || [])];

    if (action === "add_exam") {
      if (!title)
        return { isError: true, ...mcpText("Exam title is required.") };
      exams.push({
        id: makeShortId("ex"),
        title,
        courseCode:
          typeof args.courseCode === "string" ? args.courseCode : undefined,
        examDateYmd: String(args.examDateYmd || getTodayYmd()),
        targetGrade:
          typeof args.targetGrade === "number" ? args.targetGrade : undefined,
      });
    } else if (action === "update_exam") {
      exams = exams.map((e) =>
        (idStr && e.id === idStr) ||
        (title && e.title.toLowerCase().includes(title.toLowerCase()))
          ? {
              ...e,
              title:
                typeof args.newTitle === "string" && args.newTitle.trim()
                  ? args.newTitle.trim()
                  : e.title,
              courseCode:
                typeof args.courseCode === "string"
                  ? args.courseCode
                  : e.courseCode,
              examDateYmd:
                typeof args.examDateYmd === "string" && args.examDateYmd
                  ? args.examDateYmd
                  : e.examDateYmd,
              targetGrade:
                typeof args.targetGrade === "number"
                  ? args.targetGrade
                  : e.targetGrade,
            }
          : e
      );
    } else if (action === "remove_exam") {
      exams = exams.filter(
        (e) =>
          !(
            (idStr && e.id === idStr) ||
            (title && e.title.toLowerCase().includes(title.toLowerCase()))
          )
      );
    } else if (action === "add_recurring_class") {
      if (!title)
        return { isError: true, ...mcpText("Class title is required.") };
      classes.push({
        id: makeShortId("cls"),
        title,
        courseCode:
          typeof args.courseCode === "string" ? args.courseCode : undefined,
        location: typeof args.location === "string" ? args.location : undefined,
        days: Array.isArray(args.days) ? args.days.map(Number) : [1, 3, 5],
        startTime: String(args.startTime || "09:00"),
        endTime: String(args.endTime || "10:00"),
      });
    } else if (action === "update_recurring_class") {
      classes = classes.map((c) =>
        (idStr && c.id === idStr) ||
        (title && c.title.toLowerCase().includes(title.toLowerCase()))
          ? {
              ...c,
              title:
                typeof args.newTitle === "string" && args.newTitle.trim()
                  ? args.newTitle.trim()
                  : c.title,
              courseCode:
                typeof args.courseCode === "string"
                  ? args.courseCode
                  : c.courseCode,
              location:
                typeof args.location === "string" ? args.location : c.location,
              days: Array.isArray(args.days) ? args.days.map(Number) : c.days,
              startTime:
                typeof args.startTime === "string"
                  ? args.startTime
                  : c.startTime,
              endTime:
                typeof args.endTime === "string" ? args.endTime : c.endTime,
            }
          : c
      );
    } else if (action === "remove_recurring_class") {
      classes = classes.filter(
        (c) =>
          !(
            (idStr && c.id === idStr) ||
            (title && c.title.toLowerCase().includes(title.toLowerCase()))
          )
      );
    } else {
      return { isError: true, ...mcpText(`Unknown action: ${action}`) };
    }

    await saveUserConfig(user, {
      ...cfg,
      customExams: exams,
      recurringClasses: classes,
    });
    await recordMcpActivity(user, name, `${action}: ${title || idStr}`, true);
    return mcpUiResult(user, "academics", {
      ok: true,
      action,
      upcomingExamsCount: exams.length,
      recurringClassesCount: classes.length,
    });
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

    if (action === "append_brag_sheet" || action === "update_personal_memory") {
      const existingRaw = pw.personalMemory?.rawBragSheet || "";
      const entry = String(args.bragSheetEntry || "").trim();
      const nextRaw =
        typeof args.rawBragSheet === "string"
          ? args.rawBragSheet
          : entry
            ? existingRaw
              ? `${existingRaw}\n- ${entry}`
              : `- ${entry}`
            : existingRaw;
      const nextPw = {
        ...pw,
        personalMemory: {
          rawBragSheet: nextRaw,
          condensedBank:
            typeof args.condensedBank === "string"
              ? args.condensedBank
              : pw.personalMemory?.condensedBank || "",
          voiceNotes:
            typeof args.voiceNotes === "string"
              ? args.voiceNotes
              : pw.personalMemory?.voiceNotes || "",
          updatedAt: nowIso,
        },
        updatedAt: nowIso,
      };
      await saveUserConfig(user, { ...cfg, prowriteState: nextPw });
      await recordMcpActivity(user, name, `Updated ProWrite Coach Memory`, true);
      return mcpUiResult(user, "prowrite", {
        ok: true,
        action,
        personalMemoryUpdated: true,
      });
    }

    let docs = [...pw.documents];
    let activeDocId = pw.activeDocId;

    if (action === "create_document") {
      const docTitle = String(args.title || args.newTitle || "Untitled Writing").trim();
      const newDoc = {
        id: makeProWriteId("doc"),
        title: docTitle,
        category: (args.category as ProWriteCategory) || "college_essay",
        promptText: String(args.promptText || ""),
        targetWordCount:
          typeof args.targetWordCount === "number" ? args.targetWordCount : 250,
        stage: (args.stage as ProWriteStage) || "ideation",
        ideas: [],
        sections: [
          {
            id: makeProWriteId("sec"),
            title: "Opening Hook",
            goal: "Ground the reader in a concrete scene or question.",
            beats: [],
            content: "",
            status: "todo" as const,
          },
        ],
        activeSectionId: null,
        drafts: [],
        annotations: [],
        coachMessages: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      docs = [newDoc, ...docs];
      if (args.setActive !== false || !activeDocId) activeDocId = newDoc.id;
      await saveUserConfig(user, {
        ...cfg,
        prowriteState: {
          ...pw,
          activeDocId,
          documents: docs,
          updatedAt: nowIso,
        },
      });
      await recordMcpActivity(
        user,
        name,
        `Created ProWrite doc "${docTitle}"`,
        true
      );
      return mcpUiResult(user, "prowrite", { ok: true, created: newDoc.title });
    }

    const q = String(args.documentTitleOrId || "")
      .trim()
      .toLowerCase();
    const docIdx = q
      ? docs.findIndex(
          (d) => d.id.toLowerCase() === q || d.title.toLowerCase().includes(q)
        )
      : docs.findIndex((d) => d.id === pw.activeDocId);
    const idx = docIdx >= 0 ? docIdx : 0;
    if (!docs[idx]) {
      return { isError: true, ...mcpText("No ProWrite document found.") };
    }

    if (action === "delete_document") {
      const removed = docs[idx];
      docs = docs.filter((_, i) => i !== idx);
      if (activeDocId === removed.id) activeDocId = docs[0]?.id || null;
      await saveUserConfig(user, {
        ...cfg,
        prowriteState: {
          ...pw,
          activeDocId,
          documents: docs,
          updatedAt: nowIso,
        },
      });
      await recordMcpActivity(
        user,
        name,
        `Deleted ProWrite doc "${removed.title}"`,
        true
      );
      return mcpUiResult(user, "prowrite", {
        ok: true,
        deleted: removed.title,
      });
    }

    if (action === "update_document") {
      const d = docs[idx];
      docs[idx] = {
        ...d,
        title:
          typeof args.newTitle === "string" && args.newTitle.trim()
            ? args.newTitle.trim()
            : d.title,
        category: (args.category as ProWriteCategory) || d.category,
        stage: (args.stage as ProWriteStage) || d.stage,
        promptText:
          typeof args.promptText === "string" ? args.promptText : d.promptText,
        targetWordCount:
          typeof args.targetWordCount === "number"
            ? args.targetWordCount
            : d.targetWordCount,
        fullDraftOverride:
          typeof args.fullDraftOverride === "string"
            ? args.fullDraftOverride
            : d.fullDraftOverride,
        updatedAt: nowIso,
      };
      if (args.setActive) activeDocId = d.id;
    } else if (action === "add_idea") {
      const ideaTitle = String(args.ideaTitle || "").trim();
      if (!ideaTitle)
        return { isError: true, ...mcpText("ideaTitle is required.") };
      docs[idx] = {
        ...docs[idx],
        ideas: [
          ...docs[idx].ideas,
          {
            id: makeProWriteId("idea"),
            title: ideaTitle,
            angle: String(args.ideaAngle || ""),
            personalHook: String(args.ideaHook || ""),
            status:
              (args.ideaStatus as "proposed" | "selected" | "rejected") ||
              "proposed",
          },
        ],
        updatedAt: nowIso,
      };
    } else if (action === "update_idea") {
      const qIdea = String(args.ideaTitle || "")
        .trim()
        .toLowerCase();
      docs[idx] = {
        ...docs[idx],
        ideas: docs[idx].ideas.map((idObj) =>
          idObj.title.toLowerCase().includes(qIdea)
            ? {
                ...idObj,
                title:
                  typeof args.newTitle === "string" && args.newTitle.trim()
                    ? args.newTitle.trim()
                    : idObj.title,
                angle:
                  typeof args.ideaAngle === "string"
                    ? args.ideaAngle
                    : idObj.angle,
                personalHook:
                  typeof args.ideaHook === "string"
                    ? args.ideaHook
                    : idObj.personalHook,
                status:
                  (args.ideaStatus as "proposed" | "selected" | "rejected") ||
                  idObj.status,
              }
            : idObj
        ),
        updatedAt: nowIso,
      };
    } else if (action === "add_section") {
      const secTitle = String(
        args.newTitle || args.sectionTitleMatch || "New Section"
      ).trim();
      docs[idx] = {
        ...docs[idx],
        sections: [
          ...docs[idx].sections,
          {
            id: makeProWriteId("sec"),
            title: secTitle,
            goal: String(args.sectionGoal || ""),
            beats: Array.isArray(args.sectionBeats)
              ? args.sectionBeats.map(String)
              : [],
            targetWords:
              typeof args.sectionTargetWords === "number"
                ? args.sectionTargetWords
                : undefined,
            content: String(args.sectionContent || ""),
            status:
              (args.sectionStatus as "todo" | "writing" | "done") || "todo",
          },
        ],
        updatedAt: nowIso,
      };
    } else if (action === "update_section") {
      const secMatch = String(args.sectionTitleMatch || "")
        .trim()
        .toLowerCase();
      docs[idx] = {
        ...docs[idx],
        sections: docs[idx].sections.map((s) =>
          !secMatch || s.title.toLowerCase().includes(secMatch)
            ? {
                ...s,
                title:
                  typeof args.newTitle === "string" && args.newTitle.trim()
                    ? args.newTitle.trim()
                    : s.title,
                goal:
                  typeof args.sectionGoal === "string"
                    ? args.sectionGoal
                    : s.goal,
                beats: Array.isArray(args.sectionBeats)
                  ? args.sectionBeats.map(String)
                  : s.beats,
                targetWords:
                  typeof args.sectionTargetWords === "number"
                    ? args.sectionTargetWords
                    : s.targetWords,
                content:
                  typeof args.sectionContent === "string"
                    ? args.sectionContent
                    : s.content,
                status:
                  (args.sectionStatus as "todo" | "writing" | "done") ||
                  "writing",
                coachFeedback:
                  typeof args.coachFeedback === "string"
                    ? args.coachFeedback
                    : s.coachFeedback,
              }
            : s
        ),
        updatedAt: nowIso,
      };
    } else if (action === "delete_section") {
      const secMatch = String(args.sectionTitleMatch || "")
        .trim()
        .toLowerCase();
      docs[idx] = {
        ...docs[idx],
        sections: docs[idx].sections.filter(
          (s) => !s.title.toLowerCase().includes(secMatch)
        ),
        updatedAt: nowIso,
      };
    } else if (action === "add_annotation") {
      const quote = String(args.quote || "").trim();
      if (!quote)
        return {
          isError: true,
          ...mcpText("quote is required for add_annotation."),
        };
      docs[idx] = {
        ...docs[idx],
        annotations: [
          ...(docs[idx].annotations || []),
          {
            id: makeProWriteId("ann"),
            quote,
            type:
              (args.annotationType as ProWriteAnnotationType) || "flow_clarity",
            issue: String(args.issue || "Coach note"),
            guidance:
              typeof args.guidance === "string" ? args.guidance : undefined,
            replacements: Array.isArray(args.replacements)
              ? args.replacements.map(String)
              : undefined,
            createdAt: nowIso,
          },
        ],
        updatedAt: nowIso,
      };
    } else {
      return {
        isError: true,
        ...mcpText(`Unsupported save_prowrite_update action: ${action}`),
      };
    }

    await saveUserConfig(user, {
      ...cfg,
      prowriteState: {
        ...pw,
        activeDocId,
        documents: docs,
        updatedAt: nowIso,
      },
    });
    await recordMcpActivity(
      user,
      name,
      `${action} on "${docs[idx].title}"`,
      true
    );
    return mcpUiResult(user, "prowrite", {
      ok: true,
      document: docs[idx].title,
      action,
    });
  }

  if (name === "manage_flo_study") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    if (action === "delete_mistake") {
      const mId = String(args.mistakeId || "").trim();
      const nextMistakes = (cfg.studyMistakes || []).filter(
        (m) => m.id !== mId
      );
      await saveUserConfig(user, { ...cfg, studyMistakes: nextMistakes });
      await recordMcpActivity(user, name, `Deleted Mistake Vault item`, true);
      return mcpUiResult(user, "flo", {
        ok: true,
        remainingMistakes: nextMistakes.length,
      });
    }

    if (!cfg.studySession?.syllabus) {
      return {
        isError: true,
        ...mcpText("No active my flo study track found."),
      };
    }

    let syl = { ...cfg.studySession.syllabus };
    if (action === "update_syllabus_meta") {
      if (typeof args.title === "string" && args.title.trim())
        syl.title = args.title.trim();
      if (typeof args.overview === "string") syl.overview = args.overview;
      if (args.courseCode !== undefined)
        syl.courseCode = String(args.courseCode || "").trim() || null;
      if (args.dueDate !== undefined)
        syl.dueDate = String(args.dueDate || "").trim() || null;
      if (args.examDate !== undefined)
        syl.examDate = String(args.examDate || "").trim() || null;
    } else if (action === "set_subtopic_state") {
      const qSub = String(args.subtopicTitleMatch || "")
        .trim()
        .toLowerCase();
      const nextState = (args.state as StudySubtopicState) || "mastered";
      syl = {
        ...syl,
        modules: syl.modules.map((m) => ({
          ...m,
          subtopics: m.subtopics.map((s) =>
            s.title.toLowerCase().includes(qSub)
              ? { ...s, state: nextState }
              : s
          ),
        })),
      };
    } else if (action === "replace_notesheet") {
      syl.notesheetMd = String(args.markdown || "");
    } else if (action === "add_flashcard") {
      const front = String(args.front || "").trim();
      const back = String(args.back || "").trim();
      if (!front || !back) {
        return {
          isError: true,
          ...mcpText("front and back are required for add_flashcard."),
        };
      }
      syl.flashcards = [
        ...(syl.flashcards || []),
        {
          id: makeShortId("fc"),
          front,
          back,
          hint: typeof args.hint === "string" ? args.hint : undefined,
          box: 1,
          reviewCount: 0,
        },
      ];
    } else {
      return {
        isError: true,
        ...mcpText(`Unknown manage_flo_study action: ${action}`),
      };
    }

    await saveUserConfig(user, {
      ...cfg,
      studySession: { ...cfg.studySession, syllabus: syl },
    });
    await recordMcpActivity(user, name, `Flo (${action}) on "${syl.title}"`, true);
    return mcpUiResult(user, "flo", { ok: true, action, syllabus: syl.title });
  }

  if (name === "append_study_notes") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const md = String(args.markdown || "").trim();
    if (!md)
      return { isError: true, ...mcpText("markdown content is required.") };
    if (!cfg.studySession?.syllabus) {
      return {
        isError: true,
        ...mcpText("No active my flo study track found."),
      };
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
    await recordMcpActivity(
      user,
      name,
      `Appended ${md.length} chars to my flo notesheet`,
      true
    );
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
      return {
        isError: true,
        ...mcpText("topic, question, and correctAnswer are required."),
      };
    }

    const item: StudyMistakeItem = {
      id: makeShortId("mst"),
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
    await recordMcpActivity(
      user,
      name,
      `Logged Mistake Vault item: ${topic}`,
      true
    );
    return mcpUiResult(user, "flo", { ok: true, logged: item });
  }

  if (name === "review_mistake_vault") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const mistakeId = String(args.mistakeId || "").trim();
    const rating = String(args.rating || "good");
    const list = cfg.studyMistakes || [];
    const target = list.find((m) => m.id === mistakeId);
    if (!target)
      return { isError: true, ...mcpText("Mistake Vault item not found.") };

    const nextInterval =
      rating === "again"
        ? 1
        : rating === "easy"
          ? Math.min(
              45,
              Math.max(4, Math.round((target.intervalDays || 1) * 3))
            )
          : Math.min(
              30,
              Math.max(3, Math.round((target.intervalDays || 1) * 2))
            );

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

    const target = String(args.target || "memory_note");
    const action = String(
      args.action || (target === "skills_md" ? "append_skills_md" : "add")
    );
    const content = String(args.content || "").trim();

    if (action === "replace_skills_md") {
      await saveUserConfig(user, { ...cfg, personalSkillsMd: content });
      await recordMcpActivity(user, name, `Replaced skills.md`, true);
      return mcpText({ ok: true, target: "skills_md", length: content.length });
    }

    if (action === "append_skills_md" || target === "skills_md") {
      if (!content)
        return { isError: true, ...mcpText("content is required.") };
      const existing = (cfg.personalSkillsMd || "").trim();
      const nextSkills = existing ? `${existing}\n- ${content}` : `- ${content}`;
      await saveUserConfig(user, { ...cfg, personalSkillsMd: nextSkills });
      await recordMcpActivity(user, name, `Appended rule to skills.md`, true);
      return mcpText({ ok: true, target: "skills_md", rule: content });
    }

    const noteId = typeof args.noteId === "string" ? args.noteId.trim() : "";
    const contentMatch = String(args.contentMatch || "")
      .trim()
      .toLowerCase();
    let notes = [...(cfg.memoryNotes || [])];

    if (action === "delete") {
      notes = notes.filter(
        (n) =>
          !(
            (noteId && n.id === noteId) ||
            (contentMatch && n.content.toLowerCase().includes(contentMatch))
          )
      );
      await saveUserConfig(user, { ...cfg, memoryNotes: notes });
      await recordMcpActivity(user, name, `Deleted memory note`, true);
      return mcpText({ ok: true, remainingNotes: notes.length });
    }

    if (action === "update") {
      notes = notes.map((n) =>
        (noteId && n.id === noteId) ||
        (contentMatch && n.content.toLowerCase().includes(contentMatch))
          ? {
              ...n,
              content: content || n.content,
              category:
                (args.category as MemoryNoteCategory) || n.category,
              updatedAt: new Date().toISOString(),
            }
          : n
      );
      await saveUserConfig(user, { ...cfg, memoryNotes: notes });
      await recordMcpActivity(user, name, `Updated memory note`, true);
      return mcpText({ ok: true, notesCount: notes.length });
    }

    if (!content) return { isError: true, ...mcpText("content is required.") };
    const category = (args.category as MemoryNoteCategory) || "general";
    const note = {
      id: makeShortId("mem"),
      category,
      content,
      createdAt: new Date().toISOString(),
    };
    await saveUserConfig(user, { ...cfg, memoryNotes: [note, ...notes] });
    await recordMcpActivity(
      user,
      name,
      `Saved memory note (${category})`,
      true
    );
    return mcpText({ ok: true, saved: note });
  }

  if (name === "manage_workspace_schema") {
    const blocked = await requireWrites();
    if (blocked) return blocked;

    const action = String(args.action || "");
    const idStr = typeof args.id === "string" ? args.id.trim() : "";
    const label = String(args.label || "").trim();
    const nextCfg: Partial<WorkspaceConfig> = { ...cfg };

    if (action === "add_section") {
      if (!label)
        return { isError: true, ...mcpText("label is required for add_section.") };
      const secId =
        idStr ||
        label
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "_")
          .replace(/^_|_$/g, "") ||
        makeShortId("sec");
      const sections = [...(cfg.sections || [])];
      if (!sections.some((s) => s.id === secId)) {
        sections.push({
          id: secId,
          label,
          badge: String(args.badge || label.slice(0, 8).toUpperCase()),
        });
      }
      nextCfg.sections = sections;
    } else if (action === "update_section") {
      nextCfg.sections = (cfg.sections || []).map((s) =>
        s.id === idStr || s.label.toLowerCase() === label.toLowerCase()
          ? {
              ...s,
              label:
                typeof args.newLabel === "string" && args.newLabel.trim()
                  ? args.newLabel.trim()
                  : s.label,
              badge:
                typeof args.badge === "string" && args.badge.trim()
                  ? args.badge.trim()
                  : s.badge,
            }
          : s
      );
    } else if (action === "remove_section") {
      nextCfg.sections = (cfg.sections || []).filter(
        (s) =>
          !(s.id === idStr || (label && s.label.toLowerCase() === label.toLowerCase()))
      );
    } else if (
      action === "add_option" ||
      action === "update_option" ||
      action === "remove_option"
    ) {
      const col = args.collection as
        | "statuses"
        | "types"
        | "priorities"
        | "tags";
      if (!["statuses", "types", "priorities", "tags"].includes(col)) {
        return {
          isError: true,
          ...mcpText("collection must be statuses, types, priorities, or tags."),
        };
      }
      let list = [...(cfg[col] || [])];
      const color = ((args.color as BadgeColorKey) || "sky") as BadgeColorKey;
      if (action === "add_option" && label) {
        list.push({
          id: idStr || makeShortId("opt"),
          label,
          color,
        });
      } else if (action === "update_option") {
        list = list.map((o) =>
          o.id === idStr || o.label.toLowerCase() === label.toLowerCase()
            ? {
                ...o,
                label:
                  typeof args.newLabel === "string" && args.newLabel.trim()
                    ? args.newLabel.trim()
                    : o.label,
                color: args.color ? color : o.color,
              }
            : o
        );
      } else if (action === "remove_option") {
        list = list.filter(
          (o) =>
            !(
              o.id === idStr ||
              (label && o.label.toLowerCase() === label.toLowerCase())
            )
        );
      }
      nextCfg[col] = list;
    } else if (action === "update_preferences") {
      if (typeof args.workspaceTitle === "string")
        nextCfg.workspaceTitle = args.workspaceTitle;
      if (typeof args.workspaceSubtitle === "string")
        nextCfg.workspaceSubtitle = args.workspaceSubtitle;
      if (typeof args.showCompletedTasks === "boolean")
        nextCfg.showCompletedTasks = args.showCompletedTasks;
      if (args.tasksViewMode === "table" || args.tasksViewMode === "checklist")
        nextCfg.tasksViewMode = args.tasksViewMode;
    } else {
      return {
        isError: true,
        ...mcpText(`Unknown manage_workspace_schema action: ${action}`),
      };
    }

    await saveUserConfig(user, nextCfg);
    await recordMcpActivity(user, name, `Schema (${action})`, true);
    return mcpUiResult(user, "tasks", { ok: true, action });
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
            "Kite MCP v4.0 gives you a full two-way handshake with the user's Kite workspace: live Canvas LMS sync & inspection (`check_canvas`, `sync_canvas`), complete task & subtask CRUD across every property (`create_task`, `update_task`, `batch_tasks`, `manage_subtasks`), full Journey + Milestone + Sub-Journey + description CRUD (`manage_journey`), My Day scheduling (`auto_plan_my_day`, `schedule_my_day`), Focus Flight (`start_focus_flight`, `control_focus_flight`), my flo study studio (`manage_flo_study`, `append_study_notes`, `log_mistake`, `review_mistake_vault`), ProWrite essays & Brag Sheet (`save_prowrite_update`), memory/skills (`get_memory_and_skills`, `save_memory_note`), and workspace schema (`manage_workspace_schema`). To embed localized interactive widgets inline in your reply, call `list_ui_blocks` and place markers like ❖🪁[tasks]🪁❖, ❖🪁[canvas]🪁❖, or ❖🪁[my_day]🪁❖ on their own line.",
        },
      },
    };
  }

  if (method === "ping") {
    return {
      isNotification: false,
      payload: { jsonrpc: "2.0", id, result: {} },
    };
  }

  if (method === "roots/list") {
    return {
      isNotification: false,
      payload: { jsonrpc: "2.0", id, result: { roots: [] } },
    };
  }

  if (method === "logging/setLevel") {
    return {
      isNotification: false,
      payload: { jsonrpc: "2.0", id, result: {} },
    };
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
                  text: "Call `open_kite_studio` (tab: 'overview'), `check_canvas`, and `get_memory_and_skills`, then give me a sharp morning brief with exact due dates alongside the interactive Kite widgets.",
                },
              },
            ],
          },
        },
      };
    }
    if (promptName === "plan_my_day") {
      const startHint = pArgs.start_time
        ? ` starting at ${pArgs.start_time}`
        : "";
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
    if (promptName === "canvas_sync_and_triage") {
      return {
        isNotification: false,
        payload: {
          jsonrpc: "2.0",
          id,
          result: {
            description: "Live Canvas sync & due-date triage",
            messages: [
              {
                role: "user",
                content: {
                  type: "text",
                  text: "Call `sync_canvas` to pull my latest Canvas grades and assignment due dates, then summarize any unsubmitted or due-soon Canvas items and show ❖🪁[canvas]🪁❖ and ❖🪁[grades]🪁❖.",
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
      const essayHint = pArgs.essay_title
        ? ` focusing on "${pArgs.essay_title}"`
        : "";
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
                "Interactive 6-tab Kite workspace UI (Overview, My Day, Tasks, Academics What-If & Canvas Due Dates, Study Flo Flashcards, ProWrite & Journeys)",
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
              description:
                "Full snapshot of tasks, my day, Canvas, Journey, Flo, and ProWrite",
              mimeType: "application/json",
            },
            {
              uri: "kite://tasks",
              name: "Open Kite Tasks",
              description: "All open tasks in Kite my tasks",
              mimeType: "application/json",
            },
            {
              uri: "kite://canvas",
              name: "Live Canvas Grades & Due Assignments",
              description: "Synced Canvas courses, grades, upcoming assignments, and announcements",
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
              description:
                "User's Kite personal rules and Life Context memory notes",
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
    } else if (uri === "kite://canvas") {
      const r = await executeTool(authUser, "check_canvas", {
        refreshLive: false,
      });
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://my-day") {
      const r = await executeTool(authUser, "get_my_day", {});
      resText = r.content[0]?.text || "{}";
    } else if (uri === "kite://prowrite-memory") {
      const r = await executeTool(authUser, "get_prowrite", {
        includeBragSheet: true,
      });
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
        result: {
          contents: [{ uri, mimeType: "application/json", text: resText }],
        },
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

  let parsedBody: unknown;
  try {
    parsedBody = await request.json();
  } catch {
    return NextResponse.json(
      {
        jsonrpc: "2.0",
        id: null,
        error: { code: -32700, message: "Parse error: invalid JSON body" },
      },
      { status: 400, headers: CORS_HEADERS }
    );
  }

  if (Array.isArray(parsedBody)) {
    if (parsedBody.length === 0) {
      return NextResponse.json(
        {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32600, message: "Invalid Request: empty batch" },
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const responses: unknown[] = [];
    for (const item of parsedBody) {
      const out = await handleSingleRpc(
        auth.user,
        (item || {}) as JsonRpcReq
      );
      if (!out.isNotification) responses.push(out.payload);
    }
    if (responses.length === 0) {
      return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
    }
    return NextResponse.json(responses, { headers: CORS_HEADERS });
  }

  const single = await handleSingleRpc(
    auth.user,
    (parsedBody || {}) as JsonRpcReq
  );
  if (single.isNotification) {
    return new NextResponse(null, { status: 202, headers: CORS_HEADERS });
  }
  return NextResponse.json(single.payload, { headers: CORS_HEADERS });
}

import crypto from "crypto";
import { NextResponse } from "next/server";
import {
  createClient as createSupabaseAdmin,
  SupabaseClient,
} from "@supabase/supabase-js";
import {
  DEFAULT_WORKSPACE_CONFIG,
  MemoryNoteCategory,
  MyDayBlock,
  MyDaySchedule,
  TaskItem,
  WorkspaceConfig,
} from "@/types/taskit";
import { buildKiteLiveContextDocument } from "@/utils/geminiDocSync";
import { isTaskDoneStatus } from "@/utils/myDayUtils";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function getSupabaseAdmin(): SupabaseClient | null {
  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || "").trim();
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
  if (!supabaseUrl || !serviceKey) return null;
  return createSupabaseAdmin(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function timingSafeMatch(a: string, b: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getTodayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(d.getDate()).padStart(2, "0")}`;
}

interface CommandOp {
  op:
    | "create_task"
    | "complete_task"
    | "update_task"
    | "delete_task"
    | "add_my_day_block"
    | "replace_my_day_blocks"
    | "complete_my_day_block"
    | "add_memory_note";
  title?: string;
  taskId?: string;
  matchTitle?: string;
  priority?: "Low" | "Medium" | "High" | "Urgent";
  status?: string;
  dueDate?: string | null;
  estimatedMinutes?: number;
  notes?: string;
  section?: string;
  startTime?: string;
  endTime?: string;
  blocks?: Array<{
    title: string;
    startTime: string;
    endTime: string;
    notes?: string;
  }>;
  category?: MemoryNoteCategory;
  content?: string;
}

function calcDurationMinutes(startTime: string, endTime: string): number {
  const [sh, sm] = startTime.split(":").map(Number);
  const [eh, em] = endTime.split(":").map(Number);
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return 60;
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : 60;
}

async function planKiteOperations(opts: {
  command: string;
  tasks: TaskItem[];
  config: WorkspaceConfig;
  profileApiKey?: string | null;
}): Promise<{ summary: string; operations: CommandOp[] }> {
  const { command, tasks, config, profileApiKey } = opts;
  const todayYmd = getTodayYmd();

  const openTasksBrief = tasks
    .filter((t) => !isTaskDoneStatus(t))
    .slice(0, 40)
    .map(
      (t) =>
        `[${t.id}] "${t.title}" (${t.priority}, ${t.status}, due: ${t.due_date || "none"})`
    )
    .join("\n");

  const myDayBrief = (config.myDaySchedule?.blocks || [])
    .map(
      (b) =>
        `- ${b.completed ? "[x]" : "[ ]"} ${b.startTime}-${b.endTime}: ${b.title}`
    )
    .join("\n");

  const systemPrompt = `You are the Kite Backend Command Executor. Today is ${todayYmd}.
Convert the user's command (sent from Gemini Web via Google Tasks) into exact JSON operations to update their Kite workspace.

Return ONLY valid JSON with this exact shape:
{
  "summary": "Short 1-sentence confirmation of what you changed",
  "operations": [
    // Supported ops:
    // { "op": "create_task", "title": "...", "priority": "Low|Medium|High|Urgent", "dueDate": "YYYY-MM-DD" | null, "estimatedMinutes": 30, "notes": "...", "section": "today" }
    // { "op": "complete_task", "taskId": "..." , "matchTitle": "..." }
    // { "op": "update_task", "taskId": "...", "matchTitle": "...", "title": "...", "priority": "...", "status": "...", "dueDate": "YYYY-MM-DD", "notes": "..." }
    // { "op": "delete_task", "taskId": "...", "matchTitle": "..." }
    // { "op": "add_my_day_block", "title": "...", "startTime": "HH:mm", "endTime": "HH:mm", "notes": "..." }
    // { "op": "replace_my_day_blocks", "blocks": [{ "title": "...", "startTime": "HH:mm", "endTime": "HH:mm", "notes": "..." }] }
    // { "op": "complete_my_day_block", "matchTitle": "..." }
    // { "op": "add_memory_note", "category": "academics|ongoing_goal|life_event|preference|general", "content": "..." }
  ]
}

Use 24-hour "HH:mm" times (e.g. "15:00", "16:30") for My Day blocks.

CURRENT OPEN TASKS:
${openTasksBrief || "(none)"}

CURRENT MY DAY SCHEDULE (${config.myDaySchedule?.date || todayYmd}):
${myDayBrief || "(empty)"}`;

  const geminiKey = (
    config.geminiApiKey ||
    (profileApiKey && profileApiKey.startsWith("AIza") ? profileApiKey : "") ||
    process.env.GEMINI_API_KEY ||
    ""
  ).trim();

  const nvidiaKey = (
    config.nvidiaApiKey ||
    (profileApiKey && !profileApiKey.startsWith("AIza") ? profileApiKey : "") ||
    ""
  ).trim();

  let rawText = "";

  if (geminiKey) {
    const model = "gemini-2.5-flash";
    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
        geminiKey
      )}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: command }] }],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: "application/json",
          },
        }),
      }
    );
    const data = await resp.json().catch(() => null);
    rawText =
      data?.candidates?.[0]?.content?.parts
        ?.map((p: { text?: string }) => p.text || "")
        .join("") || "";
  } else if (nvidiaKey) {
    const model = config.nvidiaModel || "meta/llama-3.3-70b-instruct";
    const resp = await fetch(
      "https://integrate.api.nvidia.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${nvidiaKey}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: command },
          ],
        }),
      }
    );
    const data = await resp.json().catch(() => null);
    rawText = data?.choices?.[0]?.message?.content || "";
  } else {
    // Fallback without AI key: treat command directly as a new task
    return {
      summary: `Created task "${command.slice(0, 80)}"`,
      operations: [{ op: "create_task", title: command.slice(0, 140), priority: "Medium" }],
    };
  }

  // Extract JSON block cleanly
  const trimmed = rawText.trim();
  const jsonStart = trimmed.indexOf("{");
  const jsonEnd = trimmed.lastIndexOf("}");
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart, jsonEnd + 1));
      if (Array.isArray(parsed.operations)) {
        return {
          summary: String(parsed.summary || "Executed Kite command."),
          operations: parsed.operations as CommandOp[],
        };
      }
    } catch {
      // fall through to safe fallback
    }
  }

  return {
    summary: `Added "${command.slice(0, 80)}" as a Kite task.`,
    operations: [{ op: "create_task", title: command.slice(0, 140), priority: "Medium" }],
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const authHeader = (request.headers.get("authorization") || "").trim();
    const bearer = authHeader.toLowerCase().startsWith("bearer ")
      ? authHeader.slice(7).trim()
      : "";
    const providedSecret = String(body?.secret || bearer || "").trim();
    const command = String(body?.command || "").trim();

    if (!providedSecret || providedSecret.length < 16) {
      return NextResponse.json(
        { ok: false, error: "Missing or invalid Kite sync secret." },
        { status: 401 }
      );
    }
    if (!command) {
      return NextResponse.json(
        { ok: false, error: "Command text is required." },
        { status: 400 }
      );
    }

    const admin = getSupabaseAdmin();
    if (!admin) {
      return NextResponse.json(
        {
          ok: false,
          error: "Server is missing SUPABASE_SERVICE_ROLE_KEY.",
        },
        { status: 503 }
      );
    }

    const { data: profiles, error: profErr } = await admin
      .from("profiles")
      .select("id, full_name, custom_ai_api_key, custom_theme_json");

    if (profErr || !Array.isArray(profiles)) {
      return NextResponse.json(
        { ok: false, error: "Failed to load user profiles." },
        { status: 500 }
      );
    }

    const matchedProfile = profiles.find((p) => {
      const theme = (p.custom_theme_json || {}) as Record<string, unknown>;
      const gdoc = theme.geminiDocSync as { secret?: string } | undefined;
      const gdocSecret = typeof gdoc?.secret === "string" ? gdoc.secret.trim() : "";
      const mcpToken =
        typeof theme.mcpToken === "string" ? theme.mcpToken.trim() : "";
      return (
        (gdocSecret && timingSafeMatch(providedSecret, gdocSecret)) ||
        (mcpToken && timingSafeMatch(providedSecret, mcpToken))
      );
    });

    if (!matchedProfile) {
      return NextResponse.json(
        { ok: false, error: "Invalid Kite sync secret." },
        { status: 401 }
      );
    }

    const userId = String(matchedProfile.id);
    const config: WorkspaceConfig = {
      ...DEFAULT_WORKSPACE_CONFIG,
      ...((matchedProfile.custom_theme_json || {}) as Partial<WorkspaceConfig>),
    };

    const { data: taskRows } = await admin
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .order("order_index", { ascending: true });

    const tasks = (taskRows || []) as TaskItem[];

    const plan = await planKiteOperations({
      command,
      tasks,
      config,
      profileApiKey: matchedProfile.custom_ai_api_key,
    });

    const nowIso = new Date().toISOString();
    const todayYmd = getTodayYmd();
    let configDirty = false;
    const nextConfig: WorkspaceConfig = { ...config };
    const appliedNotes: string[] = [];

    for (const op of plan.operations) {
      if (op.op === "create_task" && op.title?.trim()) {
        const { error } = await admin.from("tasks").insert({
          user_id: userId,
          title: op.title.trim(),
          content: "",
          status: "To Do",
          type: "General",
          priority: op.priority || "Medium",
          due_date: op.dueDate || null,
          estimated_minutes: Number(op.estimatedMinutes) || 30,
          tags: [],
          notes: op.notes || "",
          is_canvas_assignment: false,
          section_group: op.section || "today",
          order_index: 999,
          created_at: nowIso,
          updated_at: nowIso,
        });
        if (!error) appliedNotes.push(`Created task "${op.title.trim()}"`);
      } else if (op.op === "complete_task") {
        const target = tasks.find(
          (t) =>
            (op.taskId && t.id === op.taskId) ||
            (op.matchTitle &&
              !isTaskDoneStatus(t) &&
              t.title.toLowerCase().includes(op.matchTitle.toLowerCase()))
        );
        if (target) {
          const { error } = await admin
            .from("tasks")
            .update({ status: "Done", completed_at: nowIso, updated_at: nowIso })
            .eq("id", target.id)
            .eq("user_id", userId);
          if (!error) appliedNotes.push(`Completed "${target.title}"`);
        }
      } else if (op.op === "update_task") {
        const target = tasks.find(
          (t) =>
            (op.taskId && t.id === op.taskId) ||
            (op.matchTitle &&
              t.title.toLowerCase().includes(op.matchTitle.toLowerCase()))
        );
        if (target) {
          const patch: Record<string, unknown> = { updated_at: nowIso };
          if (op.title) patch.title = op.title.trim();
          if (op.priority) patch.priority = op.priority;
          if (op.status) patch.status = op.status;
          if (op.dueDate !== undefined) patch.due_date = op.dueDate;
          if (op.notes !== undefined) patch.notes = op.notes;
          if (op.estimatedMinutes) patch.estimated_minutes = op.estimatedMinutes;
          const { error } = await admin
            .from("tasks")
            .update(patch)
            .eq("id", target.id)
            .eq("user_id", userId);
          if (!error) appliedNotes.push(`Updated "${target.title}"`);
        }
      } else if (op.op === "delete_task") {
        const target = tasks.find(
          (t) =>
            (op.taskId && t.id === op.taskId) ||
            (op.matchTitle &&
              t.title.toLowerCase().includes(op.matchTitle.toLowerCase()))
        );
        if (target) {
          const { error } = await admin
            .from("tasks")
            .delete()
            .eq("id", target.id)
            .eq("user_id", userId);
          if (!error) appliedNotes.push(`Deleted "${target.title}"`);
        }
      } else if (op.op === "add_my_day_block" && op.title && op.startTime && op.endTime) {
        const currentSched: MyDaySchedule = nextConfig.myDaySchedule || {
          date: todayYmd,
          dayStartTime: "08:00",
          dayEndTime: "22:00",
          blocks: [],
          updatedAt: nowIso,
        };
        const newBlock: MyDayBlock = {
          id: `mdb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          taskId: null,
          title: op.title.trim(),
          startTime: op.startTime,
          endTime: op.endTime,
          durationMinutes: calcDurationMinutes(op.startTime, op.endTime),
          completed: false,
          notes: op.notes || "",
        };
        nextConfig.myDaySchedule = {
          ...currentSched,
          date: todayYmd,
          blocks: [...currentSched.blocks, newBlock],
          updatedAt: nowIso,
        };
        configDirty = true;
        appliedNotes.push(
          `Scheduled "${newBlock.title}" (${newBlock.startTime}–${newBlock.endTime})`
        );
      } else if (op.op === "replace_my_day_blocks" && Array.isArray(op.blocks)) {
        const mappedBlocks: MyDayBlock[] = op.blocks.map((b, i) => {
          const st = String(b.startTime || "09:00");
          const et = String(b.endTime || "10:00");
          return {
            id: `mdb-${Date.now().toString(36)}-${i}`,
            taskId: null,
            title: String(b.title || "Focus Block").trim(),
            startTime: st,
            endTime: et,
            durationMinutes: calcDurationMinutes(st, et),
            completed: false,
            notes: b.notes || "",
          };
        });
        nextConfig.myDaySchedule = {
          date: todayYmd,
          dayStartTime: mappedBlocks[0]?.startTime || "08:00",
          dayEndTime: mappedBlocks[mappedBlocks.length - 1]?.endTime || "22:00",
          blocks: mappedBlocks,
          updatedAt: nowIso,
        };
        configDirty = true;
        appliedNotes.push(`Updated My Day schedule (${mappedBlocks.length} blocks)`);
      } else if (op.op === "complete_my_day_block" && op.matchTitle && nextConfig.myDaySchedule) {
        const needle = op.matchTitle.toLowerCase();
        nextConfig.myDaySchedule = {
          ...nextConfig.myDaySchedule,
          blocks: nextConfig.myDaySchedule.blocks.map((b) =>
            b.title.toLowerCase().includes(needle) ? { ...b, completed: true } : b
          ),
          updatedAt: nowIso,
        };
        configDirty = true;
        appliedNotes.push(`Completed schedule block matching "${op.matchTitle}"`);
      } else if (op.op === "add_memory_note" && op.content?.trim()) {
        const existingNotes = Array.isArray(nextConfig.memoryNotes)
          ? nextConfig.memoryNotes
          : [];
        nextConfig.memoryNotes = [
          {
            id: `mem-${Date.now().toString(36)}`,
            content: op.content.trim(),
            category: op.category || "general",
            createdAt: nowIso,
          },
          ...existingNotes,
        ];
        configDirty = true;
        appliedNotes.push(`Saved memory note`);
      }
    }

    if (configDirty) {
      await admin
        .from("profiles")
        .update({ custom_theme_json: nextConfig })
        .eq("id", userId);
    }

    // Re-fetch fresh tasks so the returned Google Doc snapshot is 100% up to date!
    const { data: freshTasks } = await admin
      .from("tasks")
      .select("*")
      .eq("user_id", userId)
      .order("order_index", { ascending: true });

    const updatedDocContent = buildKiteLiveContextDocument({
      tasks: (freshTasks || tasks) as TaskItem[],
      workspaceConfig: nextConfig,
      userName: matchedProfile.full_name || null,
    });

    return NextResponse.json({
      ok: true,
      summary:
        appliedNotes.length > 0
          ? `${plan.summary} (${appliedNotes.join("; ")})`
          : plan.summary,
      actionsApplied: appliedNotes.length,
      updatedDocContent,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Failed to execute Kite command.",
      },
      { status: 500 }
    );
  }
}

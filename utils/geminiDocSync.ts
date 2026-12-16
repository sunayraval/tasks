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

export function generateGeminiDocSyncSecret(): string {
  const bytes = new Uint8Array(18);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return (
    "kt_gdoc_" +
    Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
  );
}

/**
 * Ready-to-paste instructions for a custom Gem / Skill in gemini.google.com
 * paired with the live "Kite Live Context" Google Doc and "Kite Commands" Google Tasks list.
 */
export const KITE_GEM_INSTRUCTIONS = `You are connected to my personal Kite workspace in two ways:
1. READ LIVE CONTEXT: Always check my attached "Kite Live Context" Google Doc (or @Google Drive Kite Live Context) for my current open tasks, My Day schedule, Canvas grades, upcoming exams, Journeys, ProWrite essays, Personal Brag Sheet, and my flo study notes.
2. TWO-WAY ACTIONS: Whenever I ask you to add, complete, edit, or delete a task, schedule/shift My Day blocks, or save a memory note in Kite, use @Google Tasks to add a clear single-line command to my Google Tasks list named "Kite Commands". Tell me you queued it for Kite — Kite automatically runs it within ~60 seconds, marks that Google Task complete with the verified result in its notes, and updates "Kite Live Context". If I ask whether Kite finished it, check @Google Tasks ("Kite Commands") or @Google Drive ("Kite Live Context").`;

/**
 * Generates a ready-to-paste Google Apps Script bound to any Google Doc
 * (e.g. "Kite Live Context").
 * - doPost(e): receives live context pushes from Kite and updates the Doc.
 * - checkKiteCommands(): runs on a 1-minute trigger to execute two-way commands
 *   written by gemini.google.com into the "Kite Commands" Google Tasks list,
 *   marks them complete with the verified result, and refreshes the Doc.
 */
export function generateGoogleAppsScript(
  secret: string,
  kiteOrigin = "https://kite.sunayraval.com"
): string {
  const safeSecret = (secret || "PASTE_SECRET_HERE").replace(/"/g, '\\"');
  const safeOrigin = kiteOrigin.replace(/\/+$/, "").replace(/"/g, '\\"');
  return `const KITE_SECRET = "${safeSecret}";
const KITE_COMMAND_URL = "${safeOrigin}/api/gemini-command";
const KITE_TASKS_LIST_NAME = "Kite Commands";

// 1) Receives live context updates pushed from Kite -> updates this Google Doc
function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents || "{}");
    if (payload.secret !== KITE_SECRET) {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: "Unauthorized secret" })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    const doc = DocumentApp.getActiveDocument();
    const content = String(payload.content || "");
    doc.getBody().setText(content);
    doc.saveAndClose();

    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        docTitle: doc.getName(),
        updatedAt: new Date().toISOString(),
        charCount: content.length,
      })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

// 2) Two-Way Bridge: polls your "Kite Commands" Google Tasks list every minute
//    (Enable Services -> + -> Google Tasks API, then add a 1-minute trigger for checkKiteCommands)
function checkKiteCommands() {
  if (typeof Tasks === "undefined") {
    throw new Error("Enable Services -> + -> Google Tasks API in Apps Script first.");
  }

  // Find or create the "Kite Commands" task list
  const lists = (Tasks.Tasklists.list().items || []);
  let kiteList = lists.find(function (l) {
    return l.title === KITE_TASKS_LIST_NAME;
  });
  if (!kiteList) {
    kiteList = Tasks.Tasklists.insert({ title: KITE_TASKS_LIST_NAME });
  }

  const pending = (Tasks.Tasks.list(kiteList.id, { showCompleted: false }).items || [])
    .filter(function (t) {
      return t.status !== "completed" && t.title && t.title.trim().length > 0;
    });

  if (pending.length === 0) return;

  let latestDocContent = null;

  pending.forEach(function (task) {
    const commandText = [task.title, task.notes || ""].filter(Boolean).join("\\n").trim();
    const res = UrlFetchApp.fetch(KITE_COMMAND_URL, {
      method: "post",
      contentType: "application/json",
      muteHttpExceptions: true,
      payload: JSON.stringify({
        secret: KITE_SECRET,
        command: commandText,
      }),
    });

    let data = {};
    try {
      data = JSON.parse(res.getContentText() || "{}");
    } catch (e) {}

    if (data.ok) {
      const stamp = new Date().toLocaleTimeString();
      task.status = "completed";
      task.notes = "✅ Kite Verified (" + stamp + "): " + (data.summary || "Done");
      Tasks.Tasks.update(task, kiteList.id, task.id);
      if (data.updatedDocContent) {
        latestDocContent = data.updatedDocContent;
      }
    } else {
      task.notes = "⚠️ Kite Error: " + (data.error || "HTTP " + res.getResponseCode());
      Tasks.Tasks.update(task, kiteList.id, task.id);
    }
  });

  if (latestDocContent) {
    const doc = DocumentApp.getActiveDocument();
    doc.getBody().setText(latestDocContent);
    doc.saveAndClose();
  }
}`;
}

function getTodayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
    2,
    "0"
  )}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDayNames(days: number[] | undefined): string {
  const map = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  if (!Array.isArray(days) || days.length === 0) return "";
  return days.map((d) => map[d] || "").filter(Boolean).join("/");
}

/**
 * Compiles a clean, comprehensive, human- and Gemini-readable snapshot of the
 * user's live Kite workspace for syncing into their "Kite Live Context" Google Doc.
 */
export function buildKiteLiveContextDocument(opts: {
  tasks: TaskItem[];
  workspaceConfig: Partial<WorkspaceConfig>;
  userName?: string | null;
}): string {
  const { tasks, workspaceConfig: cfg, userName } = opts;
  const now = new Date();
  const todayYmd = getTodayYmd();
  const sections: string[] = [];

  sections.push(
    [
      `# KITE LIVE CONTEXT${userName ? ` — ${userName}` : ""}`,
      `Last synced: ${now.toLocaleString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })} (${todayYmd})`,
      `This document is automatically updated by Kite. Use it as the source of truth for the user's tasks, today's schedule, Canvas grades, exams, journeys, ProWrite essays, brag sheet, and study notes.`,
    ].join("\n")
  );

  // 1. Today's My Day Schedule
  const myDay = cfg.myDaySchedule;
  if (myDay && Array.isArray(myDay.blocks) && myDay.blocks.length > 0) {
    const sortedBlocks = [...myDay.blocks].sort((a, b) =>
      String(a.startTime || "").localeCompare(String(b.startTime || ""))
    );
    const lines = sortedBlocks.map((b) => {
      const doneMark = b.completed ? "[x]" : "[ ]";
      const timeRange =
        b.startTime && b.endTime ? `${b.startTime}–${b.endTime}` : b.startTime || "Unscheduled";
      return `- ${doneMark} ${timeRange} · ${b.title}${b.notes ? ` — ${b.notes.slice(0, 120)}` : ""}`;
    });
    sections.push(
      `## MY DAY SCHEDULE (${myDay.date || todayYmd})\n${lines.join("\n")}`
    );
  }

  // 2. Open Tasks (grouped cleanly)
  const openTasks = (tasks || []).filter((t) => !isTaskDoneStatus(t));
  const priorityOrder: Record<string, number> = {
    Urgent: 0,
    High: 1,
    Medium: 2,
    Low: 3,
  };
  const sortedOpen = [...openTasks].sort((a, b) => {
    const pA = priorityOrder[a.priority] ?? 4;
    const pB = priorityOrder[b.priority] ?? 4;
    if (pA !== pB) return pA - pB;
    const dA = a.due_date || "9999-99-99";
    const dB = b.due_date || "9999-99-99";
    return dA.localeCompare(dB);
  });

  if (sortedOpen.length > 0) {
    const taskLines = sortedOpen.slice(0, 60).map((t) => {
      const meta: string[] = [];
      if (t.priority) meta.push(t.priority);
      if (t.status) meta.push(t.status);
      if (t.due_date) meta.push(`due ${t.due_date}`);
      if (t.type) meta.push(t.type);
      if (t.canvas_course_code) meta.push(t.canvas_course_code);
      if (t.tags?.length) meta.push(t.tags.join(" "));
      const noteSnippet = t.notes
        ? ` | Notes: ${t.notes.replace(/\s+/g, " ").trim().slice(0, 160)}`
        : "";
      return `- [ ] ${t.title} (${meta.join(" · ")})${noteSnippet}`;
    });
    sections.push(
      `## OPEN TASKS (${openTasks.length} total)\n${taskLines.join("\n")}`
    );
  } else {
    sections.push(`## OPEN TASKS\n- All tasks completed.`);
  }

  // 3. Live Canvas Grades & Upcoming Exams
  const courses = (cfg.canvasApi?.courses || []).filter(
    (c) => c.currentScore != null || c.currentGrade
  );
  const exams = (cfg.customExams || []).filter((e) => e.examDateYmd >= todayYmd);
  const recurring = cfg.recurringClasses || [];

  if (courses.length > 0 || exams.length > 0 || recurring.length > 0) {
    const acadLines: string[] = [];
    if (courses.length > 0) {
      acadLines.push(
        `### Canvas Grades\n` +
          courses
            .map(
              (c) =>
                `- ${c.courseCode || c.name}: ${
                  c.currentScore != null ? `${Number(c.currentScore).toFixed(1)}%` : ""
                }${c.currentGrade ? ` (${c.currentGrade})` : ""}`
            )
            .join("\n")
      );
    }
    if (exams.length > 0) {
      acadLines.push(
        `### Upcoming Exams\n` +
          exams
            .map(
              (e) =>
                `- ${e.title} — ${e.examDateYmd}${e.courseCode ? ` (${e.courseCode})` : ""}`
            )
            .join("\n")
      );
    }
    if (recurring.length > 0) {
      acadLines.push(
        `### Recurring Classes\n` +
          recurring
            .map(
              (c) =>
                `- ${c.title}: ${formatDayNames(c.days)} ${c.startTime}–${c.endTime}`
            )
            .join("\n")
      );
    }
    sections.push(`## ACADEMICS & CLASSES\n${acadLines.join("\n\n")}`);
  }

  // 4. Journeys & Milestones
  const journeys = cfg.journeyState?.journeys || [];
  if (journeys.length > 0) {
    const jLines = journeys.slice(0, 6).map((j) => {
      const pct = computeJourneyProgress(j);
      const msLines = (j.milestones || []).slice(0, 8).map((m) => {
        const mark = m.status === "completed" ? "[x]" : m.status === "in_progress" ? "[~]" : "[ ]";
        return `  - ${mark} ${m.title}`;
      });
      return `### ${j.title} (${pct}% complete)\n${msLines.join("\n")}`;
    });
    sections.push(`## MY JOURNEYS\n${jLines.join("\n\n")}`);
  }

  // 5. ProWrite Essays & Personal Brag Sheet / Coach Memory
  const pw = cfg.prowriteState;
  if (pw) {
    const pwParts: string[] = [];
    const pm = pw.personalMemory;
    if (pm) {
      const bragText = (pm.condensedBank || pm.rawBragSheet || "").trim();
      if (bragText) {
        pwParts.push(
          `### Personal Brag Sheet & Background Memory\n${bragText.slice(0, 5000)}`
        );
      }
      if (pm.voiceNotes && pm.voiceNotes.trim()) {
        pwParts.push(
          `### Writing Voice Notes\n${pm.voiceNotes.trim().slice(0, 1000)}`
        );
      }
    }
    const docs = (pw.documents || []).filter(
      (d) =>
        d.title !== "Untitled Writing" ||
        d.promptText.trim().length > 0 ||
        computeProWriteWordCount(d) > 0
    );
    if (docs.length > 0) {
      const docSummaries = docs.slice(0, 8).map((d) => {
        const wc = computeProWriteWordCount(d);
        const text = getEffectiveDocumentText(d).trim();
        const preview = text ? `\n${text.slice(0, 1200)}${text.length > 1200 ? "…" : ""}` : "";
        return `#### ${d.title} (${d.stage} · ${wc}${
          d.targetWordCount ? `/${d.targetWordCount}` : ""
        } words)${d.promptText ? `\nPrompt: ${d.promptText.trim().slice(0, 240)}` : ""}${preview}`;
      });
      pwParts.push(`### ProWrite Drafts\n${docSummaries.join("\n\n")}`);
    }
    if (pwParts.length > 0) {
      sections.push(`## PROWRITE & PERSONAL MEMORY\n${pwParts.join("\n\n")}`);
    }
  }

  // 6. my flo Study Track & Mistake Vault
  const studyParts: string[] = [];
  if (cfg.studySession?.syllabus) {
    const syl = cfg.studySession.syllabus;
    const pct = computeSyllabusProgress(syl);
    studyParts.push(`- Active Study Track: "${syl.title}" (${pct}% mastered)`);
  }
  const dueMistakes = (cfg.studyMistakes || []).filter(
    (m) => !m.nextReviewYmd || m.nextReviewYmd <= todayYmd
  );
  if (dueMistakes.length > 0) {
    studyParts.push(
      `- Mistake Vault (${dueMistakes.length} due): ` +
        dueMistakes
          .slice(0, 10)
          .map((m) => `${m.topic}${m.subtopic ? ` (${m.subtopic})` : ""}`)
          .join(", ")
    );
  }
  if (studyParts.length > 0) {
    sections.push(`## MY FLO STUDY STATUS\n${studyParts.join("\n")}`);
  }

  // 7. Life Context / Memory Notes / Agent Rules
  const memParts: string[] = [];
  if (Array.isArray(cfg.memoryNotes) && cfg.memoryNotes.length > 0) {
    const noteLines = cfg.memoryNotes
      .slice(0, 40)
      .map((n) => `- [${n.category}] ${n.content}`);
    memParts.push(`### Life Context & Memory Notes\n${noteLines.join("\n")}`);
  }
  if (cfg.personalSkillsMd && cfg.personalSkillsMd.trim()) {
    memParts.push(`### Personal Agent Rules (skills.md)\n${cfg.personalSkillsMd.trim().slice(0, 2000)}`);
  }
  if (memParts.length > 0) {
    sections.push(`## PERSONAL CONTEXT & RULES\n${memParts.join("\n\n")}`);
  }

  return sections.join("\n\n---\n\n");
}

export async function pushKiteContextToGoogleDoc(opts: {
  webhookUrl: string;
  secret: string;
  content: string;
}): Promise<{
  ok: boolean;
  docTitle?: string;
  updatedAt?: string;
  charCount?: number;
  error?: string;
}> {
  try {
    const res = await fetch("/api/gemini-doc-sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(opts),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      return {
        ok: false,
        error: data?.error || `Sync failed (HTTP ${res.status})`,
      };
    }
    return {
      ok: true,
      docTitle: data.docTitle,
      updatedAt: data.updatedAt,
      charCount: data.charCount,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error during sync",
    };
  }
}

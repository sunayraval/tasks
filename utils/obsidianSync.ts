import { get as idbGet, set as idbSet, del as idbDel } from "idb-keyval";
import {
  SavedStudyCourse,
  StudyLessonTurn,
  StudySubtopic,
  StudySyllabus,
  resolveEffectiveMasteryTier,
} from "@/types/taskit";
import { computeSubtopicRetention } from "@/utils/decayRadar";

const VAULT_HANDLE_IDB_KEY = "kite_obsidian_vault_handle_v1";

export interface ObsidianExportFile {
  relativePath: string; // e.g. "Kite Flo/Linear Algebra/00 - Linear Algebra (MOC).md"
  content: string;
}

export interface ObsidianSyncOptions {
  rootFolderName?: string;
  includeCramSheet?: boolean;
  includeMistakes?: boolean;
  includeFlashcards?: boolean;
  includeCrossLinks?: boolean;
}

function sanitizeFileName(raw: string): string {
  return raw
    .replace(/[\\/:*?"<>|#^\[\]]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 72) || "Untitled";
}

function toTagSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 36);
}

const STOP_WORDS = new Set([
  "about", "basic", "basics", "chapter", "class", "concept", "concepts",
  "course", "intro", "introduction", "lesson", "module", "notes", "overview",
  "part", "practice", "problems", "quiz", "review", "section", "study",
  "topic", "topics", "unit", "using", "with",
]);

function extractStems(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 5 && !STOP_WORDS.has(w))
    )
  );
}

function escapeYaml(val: string): string {
  return `"${val.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, " ")}"`;
}

/**
 * Generates an organized, Obsidian-native folder of Markdown files with YAML frontmatter,
 * Map of Content (MOC), callouts, LaTeX math, and [[wikilinks]] between prerequisite & related lessons.
 */
export function buildObsidianFilesForCourse(
  course: SavedStudyCourse,
  options?: ObsidianSyncOptions
): ObsidianExportFile[] {
  const syl: StudySyllabus = course.syllabus;
  const turns: StudyLessonTurn[] = course.turns || [];
  const root = sanitizeFileName(options?.rootFolderName || "Kite Flo");
  const courseFolder = sanitizeFileName(syl.title);
  const baseDir = `${root}/${courseFolder}`;
  const courseTag = toTagSlug(syl.courseCode || syl.title) || "study";
  const mocName = `00 - ${courseFolder} (MOC)`;

  const includeCram = options?.includeCramSheet !== false;
  const includeMistakes = options?.includeMistakes !== false;
  const includeFlashcards = options?.includeFlashcards !== false;
  const includeCrossLinks = options?.includeCrossLinks !== false;

  const unresolvedMistakeIds = new Set(
    (syl.mistakes || [])
      .filter((m) => !m.resolved && m.subtopicId)
      .map((m) => m.subtopicId!)
  );

  // Flatten lesson subtopics with clean numbered Obsidian filenames
  interface LessonMeta {
    index: number;
    moduleTitle: string;
    subtopic: StudySubtopic;
    noteName: string; // without .md, for [[wikilink]]
    stems: string[];
    retentionPct: number;
    tier: string;
    turn: StudyLessonTurn | null;
  }

  const lessons: LessonMeta[] = [];
  let lessonCounter = 0;

  for (const mod of syl.modules || []) {
    for (const sub of mod.subtopics || []) {
      if (sub.nodeType === "quiz" || sub.nodeType === "unit_test") continue;
      lessonCounter++;
      const num = String(lessonCounter).padStart(2, "0");
      const cleanTitle = sanitizeFileName(sub.title);
      const noteName = `${num} - ${cleanTitle}`;
      const ret = computeSubtopicRetention(
        sub,
        syl.updatedAt || course.updatedAt,
        unresolvedMistakeIds
      );
      const matchingTurn =
        [...turns]
          .reverse()
          .find(
            (t) =>
              t.role === "assistant" &&
              t.subtopicId === sub.id &&
              Boolean(t.content?.trim())
          ) || null;

      lessons.push({
        index: lessonCounter - 1,
        moduleTitle: mod.title,
        subtopic: sub,
        noteName,
        stems: extractStems(`${sub.title} ${sub.description || ""}`),
        retentionPct: ret.touched ? ret.retentionPct : 0,
        tier: resolveEffectiveMasteryTier(sub),
        turn: matchingTurn,
      });
    }
  }

  const lessonBySubId = new Map<string, LessonMeta>();
  for (const l of lessons) lessonBySubId.set(l.subtopic.id, l);

  const files: ObsidianExportFile[] = [];

  // 1. Map of Content (MOC) Index Note
  const mocLines: string[] = [
    "---",
    "type: kite-flo-moc",
    `course: ${escapeYaml(syl.title)}`,
    ...(syl.courseCode ? [`course_code: ${escapeYaml(syl.courseCode)}`] : []),
    ...(syl.examDate ? [`exam_date: ${syl.examDate.slice(0, 10)}`] : []),
    `updated: ${(syl.updatedAt || new Date().toISOString()).slice(0, 10)}`,
    "tags:",
    "  - kite-flo",
    "  - moc",
    `  - ${courseTag}`,
    "---",
    "",
    `# ${syl.title}`,
    "",
    syl.overview ? `> [!abstract] Course Overview\n> ${syl.overview}\n` : "",
    "## Study Hub",
    ...(includeCram && syl.cramSheet ? [`- [[01 - Cram Sheet|Cram Sheet & Formulas]]`] : []),
    ...(includeMistakes && (syl.mistakes?.length || 0) > 0
      ? [`- [[02 - Mistake Notebook|Mistake Notebook (${syl.mistakes?.length})]]`]
      : []),
    ...(includeFlashcards && (syl.flashcards?.length || 0) > 0
      ? [`- [[03 - Flashcards|Flashcards (${syl.flashcards?.length})]]`]
      : []),
    "",
    "## Syllabus & Learning Path",
  ];

  for (const mod of syl.modules || []) {
    mocLines.push("", `### ${mod.title}`);
    if (mod.description) {
      mocLines.push(`*${mod.description}*`);
    }
    for (const sub of mod.subtopics || []) {
      if (sub.nodeType === "quiz" || sub.nodeType === "unit_test") continue;
      const meta = lessonBySubId.get(sub.id);
      if (!meta) continue;
      const check = sub.state === "mastered" || sub.state === "skipped_known" ? "x" : " ";
      const badge = meta.retentionPct > 0 ? ` — *${meta.tier} · ${meta.retentionPct}% retention*` : "";
      mocLines.push(`- [${check}] [[${meta.noteName}|${sub.title}]]${badge}`);
    }
  }

  files.push({
    relativePath: `${baseDir}/${mocName}.md`,
    content: mocLines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
  });

  // 2. Individual Lesson Notes
  for (let i = 0; i < lessons.length; i++) {
    const l = lessons[i];
    const prev = i > 0 ? lessons[i - 1] : null;
    const next = i < lessons.length - 1 ? lessons[i + 1] : null;

    // Cross-concept related links within the course
    const related = includeCrossLinks
      ? lessons
          .filter(
            (other) =>
              other.subtopic.id !== l.subtopic.id &&
              other.index !== i - 1 &&
              other.index !== i + 1 &&
              other.stems.some((st) => l.stems.includes(st))
          )
          .slice(0, 3)
      : [];

    const subMistakes = (syl.mistakes || []).filter(
      (m) => m.subtopicId === l.subtopic.id
    );

    const lines: string[] = [
      "---",
      "type: kite-flo-lesson",
      `course: ${escapeYaml(syl.title)}`,
      `module: ${escapeYaml(l.moduleTitle)}`,
      `mastery_tier: ${l.tier}`,
      `retention_pct: ${l.retentionPct}`,
      `needs_review: ${Boolean(l.subtopic.needsReview)}`,
      ...(l.subtopic.lastReviewedAt
        ? [`last_reviewed: ${l.subtopic.lastReviewedAt.slice(0, 10)}`]
        : []),
      "tags:",
      "  - kite-flo",
      `  - ${courseTag}`,
      ...(l.subtopic.needsReview ? ["  - needs-review"] : []),
      "---",
      "",
      `# ${l.subtopic.title}`,
      "",
      "> [!info] Navigation & Prerequisites",
      `> - **Course Hub:** [[${mocName}|${syl.title}]]`,
      ...(prev ? [`> - **Prerequisite:** [[${prev.noteName}|${prev.subtopic.title}]]`] : []),
      ...(next ? [`> - **Next Up:** [[${next.noteName}|${next.subtopic.title}]]`] : []),
      ...(related.length > 0
        ? [
            `> - **Related Concepts:** ${related
              .map((r) => `[[${r.noteName}|${r.subtopic.title}]]`)
              .join(", ")}`,
          ]
        : []),
      "",
    ];

    if (l.subtopic.description) {
      lines.push(`*${l.subtopic.description}*`, "");
    }

    if (l.turn?.content) {
      lines.push(l.turn.content.trim(), "");
    } else {
      lines.push(
        "> [!note] Lesson Not Generated Yet",
        "> Open this topic in **Kite Flo** to generate the full worked examples and checkpoint, then re-sync to populate this note automatically.",
        ""
      );
    }

    if (l.turn?.workedSteps && l.turn.workedSteps.length > 0) {
      lines.push("> [!example] Step-by-Step Walkthrough");
      l.turn.workedSteps.forEach((ws, idx) => {
        lines.push(`> ${idx + 1}. **${ws.title}:** ${ws.detail}`);
      });
      lines.push("");
    }

    if (l.turn?.keyTakeaways && l.turn.keyTakeaways.length > 0) {
      lines.push("> [!tip] Key Takeaways");
      for (const kt of l.turn.keyTakeaways) {
        lines.push(`> - ${kt}`);
      }
      lines.push("");
    }

    if (subMistakes.length > 0) {
      lines.push("## Mistake Log for This Topic");
      for (const mk of subMistakes) {
        lines.push(
          `> [!warning] ${mk.resolved ? "Resolved" : "Active Mistake"}`,
          `> **Q:** ${mk.question}`,
          `> **Correct:** ${mk.correctAnswer}`,
          ...(mk.whyMissed ? [`> **Why:** ${mk.whyMissed}`] : []),
          ""
        );
      }
    }

    files.push({
      relativePath: `${baseDir}/Lessons/${l.noteName}.md`,
      content: lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
    });
  }

  // 3. Cram Sheet (if present)
  if (includeCram && syl.cramSheet) {
    const cs = syl.cramSheet;
    const csLines: string[] = [
      "---",
      "type: kite-flo-cram",
      `course: ${escapeYaml(syl.title)}`,
      "tags:",
      "  - kite-flo",
      "  - cram-sheet",
      `  - ${courseTag}`,
      "---",
      "",
      `# Cram Sheet — [[${mocName}|${syl.title}]]`,
      "",
      `> [!abstract] 1-Minute Summary\n> ${cs.oneMinuteSummary}`,
      "",
    ];
    if (cs.formulasAndLaws?.length) {
      csLines.push("## Formulas & Laws");
      for (const f of cs.formulasAndLaws) {
        csLines.push(`- **${f.label}:** ${f.formula} — *${f.whenToUse}*`);
      }
      csLines.push("");
    }
    if (cs.keyTerms?.length) {
      csLines.push("## Key Terms");
      for (const t of cs.keyTerms) {
        csLines.push(`- **${t.term}:** ${t.definition}`);
      }
      csLines.push("");
    }
    if (cs.examTraps?.length) {
      csLines.push("## Common Exam Traps");
      for (const tr of cs.examTraps) {
        csLines.push(`> [!warning] ${tr.trap}\n> **How to avoid:** ${tr.howToAvoid}\n`);
      }
    }
    files.push({
      relativePath: `${baseDir}/01 - Cram Sheet.md`,
      content: csLines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
    });
  }

  // 4. Mistake Notebook (if any)
  if (includeMistakes && syl.mistakes && syl.mistakes.length > 0) {
    const mkLines: string[] = [
      "---",
      "type: kite-flo-mistakes",
      `course: ${escapeYaml(syl.title)}`,
      "tags:",
      "  - kite-flo",
      "  - mistakes",
      `  - ${courseTag}`,
      "---",
      "",
      `# Mistake Notebook — [[${mocName}|${syl.title}]]`,
      "",
    ];
    for (const mk of syl.mistakes) {
      const linked = mk.subtopicId ? lessonBySubId.get(mk.subtopicId) : null;
      const linkStr = linked
        ? `[[${linked.noteName}|${linked.subtopic.title}]]`
        : mk.subtopicTitle || syl.title;
      mkLines.push(
        `### ${mk.resolved ? "✅" : "⚠️"} ${linkStr}`,
        `- **Question:** ${mk.question}`,
        `- **Your Answer:** ${mk.yourAnswer}`,
        `- **Correct Answer:** ${mk.correctAnswer}`,
        ...(mk.whyMissed ? [`- **Takeaway:** ${mk.whyMissed}`] : []),
        ""
      );
    }
    files.push({
      relativePath: `${baseDir}/02 - Mistake Notebook.md`,
      content: mkLines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
    });
  }

  // 5. Flashcards (compatible with Obsidian Spaced Repetition `Q::A` format)
  if (includeFlashcards && syl.flashcards && syl.flashcards.length > 0) {
    const fcLines: string[] = [
      "---",
      "type: kite-flo-flashcards",
      `course: ${escapeYaml(syl.title)}`,
      "tags:",
      "  - kite-flo",
      "  - flashcards",
      `  - ${courseTag}`,
      "---",
      "",
      `# Flashcards — [[${mocName}|${syl.title}]]`,
      "",
    ];
    for (const fc of syl.flashcards) {
      const linked = fc.subtopicId ? lessonBySubId.get(fc.subtopicId) : null;
      const q = fc.front.replace(/\n+/g, " ").trim();
      const a = fc.back.replace(/\n+/g, " ").trim();
      fcLines.push(
        `${q} :: ${a}${linked ? ` *(see [[${linked.noteName}]])*` : ""}`,
        ""
      );
    }
    files.push({
      relativePath: `${baseDir}/03 - Flashcards.md`,
      content: fcLines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n",
    });
  }

  return files;
}

// ============================================================================
// Browser File System Access API (Direct Local Obsidian Vault Sync)
// ============================================================================

export interface DirectoryHandleLike {
  name: string;
  queryPermission?: (opts?: { mode?: "read" | "readwrite" }) => Promise<string>;
  requestPermission?: (opts?: { mode?: "read" | "readwrite" }) => Promise<string>;
  getDirectoryHandle: (
    name: string,
    opts?: { create?: boolean }
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (
    name: string,
    opts?: { create?: boolean }
  ) => Promise<{
    createWritable: () => Promise<{
      write: (data: string) => Promise<void>;
      close: () => Promise<void>;
    }>;
  }>;
}

export function supportsDirectVaultSync(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof (window as unknown as { showDirectoryPicker?: unknown })
      .showDirectoryPicker === "function"
  );
}

export async function getSavedVaultHandle(): Promise<DirectoryHandleLike | null> {
  try {
    const h = await idbGet<DirectoryHandleLike>(VAULT_HANDLE_IDB_KEY);
    return h || null;
  } catch {
    return null;
  }
}

export async function clearSavedVaultHandle(): Promise<void> {
  try {
    await idbDel(VAULT_HANDLE_IDB_KEY);
  } catch {}
}

export async function pickAndSaveObsidianVault(): Promise<DirectoryHandleLike | null> {
  if (!supportsDirectVaultSync()) return null;
  const picker = (
    window as unknown as {
      showDirectoryPicker: (opts?: {
        id?: string;
        mode?: "read" | "readwrite";
      }) => Promise<DirectoryHandleLike>;
    }
  ).showDirectoryPicker;
  const handle = await picker({ id: "kite-obsidian-vault", mode: "readwrite" });
  try {
    await idbSet(VAULT_HANDLE_IDB_KEY, handle);
  } catch {}
  return handle;
}

export async function writeFilesToVaultHandle(
  vaultHandle: DirectoryHandleLike,
  files: ObsidianExportFile[]
): Promise<{ writtenCount: number }> {
  if (vaultHandle.queryPermission) {
    const perm = await vaultHandle.queryPermission({ mode: "readwrite" });
    if (perm !== "granted" && vaultHandle.requestPermission) {
      const req = await vaultHandle.requestPermission({ mode: "readwrite" });
      if (req !== "granted") {
        throw new Error("Write permission to your Obsidian vault folder was declined.");
      }
    }
  }

  let writtenCount = 0;
  for (const file of files) {
    const segments = file.relativePath.split("/").filter(Boolean);
    const fileName = segments.pop();
    if (!fileName) continue;

    let currDir = vaultHandle;
    for (const seg of segments) {
      currDir = await currDir.getDirectoryHandle(seg, { create: true });
    }
    const fh = await currDir.getFileHandle(fileName, { create: true });
    const writable = await fh.createWritable();
    await writable.write(file.content);
    await writable.close();
    writtenCount++;
  }

  return { writtenCount };
}

/**
 * Fallback download for browsers without File System Access API (e.g. Safari/Firefox):
 * exports a single clean combined Obsidian Markdown file with headings & wikilinks.
 */
export function downloadCombinedObsidianMarkdown(
  courseTitle: string,
  files: ObsidianExportFile[]
): void {
  const combined = files
    .map((f) => `<!-- FILE: ${f.relativePath} -->\n\n${f.content}`)
    .join("\n---\n\n");
  const blob = new Blob([combined], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${sanitizeFileName(courseTitle)} - Obsidian Bundle.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

import { WorkspaceConfig } from "@/types/taskit";
import { computeProWriteWordCount } from "@/types/prowrite";
import { resolveInstalledSkillsForPrompt } from "@/utils/skillsLibrary";

export interface UnifiedContextResult {
  matchedSkillIds: string[];
  contextBlock: string;
  skillsPromptBlock: string;
}

/**
 * Shared cross-pillar context builder consumed by my chat, my flo, and my journey.
 * Keeps every AI model across Kite aware of Canvas grades, locked classes,
 * upcoming exams, Mistake Vault due items, active Journey milestone, and installed skills.
 */
export function buildUnifiedKiteContext(opts: {
  queryText: string;
  workspaceConfig?: Partial<WorkspaceConfig> | null;
  todayYmd?: string;
  todayDow?: number;
}): UnifiedContextResult {
  const cfg = opts.workspaceConfig || {};
  const todayYmd =
    opts.todayYmd ||
    (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(d.getDate()).padStart(2, "0")}`;
    })();
  const todayDow =
    typeof opts.todayDow === "number" ? opts.todayDow : new Date().getDay();

  const lines: string[] = [];

  // 1. Live Canvas Grades
  const grades = (cfg.canvasApi?.courses || [])
    .filter((c) => c.currentScore != null)
    .slice(0, 6)
    .map((c) => `${c.courseCode}: ${Number(c.currentScore).toFixed(1)}%`);
  if (grades.length > 0) {
    lines.push(`- Live Canvas Grades: ${grades.join(" · ")}`);
  }

  // 2. Locked Recurring Classes Today
  const todayClasses = (cfg.recurringClasses || [])
    .filter((c) => Array.isArray(c.days) && c.days.includes(todayDow))
    .map((c) => `${c.title} (${c.startTime}–${c.endTime})`);
  if (todayClasses.length > 0) {
    lines.push(`- Locked Classes Today: ${todayClasses.join(", ")}`);
  }

  // 3. Upcoming Tracked Exams
  const exams = (cfg.customExams || [])
    .filter((e) => e.examDateYmd >= todayYmd)
    .slice(0, 5)
    .map((e) => `${e.title} (${e.examDateYmd})`);
  if (exams.length > 0) {
    lines.push(`- Upcoming Tracked Exams: ${exams.join(", ")}`);
  }

  // 4. my flo Mistake Vault due count & active topic
  const dueMistakes = (cfg.studyMistakes || []).filter(
    (m) => !m.nextReviewYmd || m.nextReviewYmd <= todayYmd
  );
  if (dueMistakes.length > 0) {
    const sampleTopics = Array.from(
      new Set(dueMistakes.map((m) => m.subtopic || m.topic))
    )
      .slice(0, 3)
      .join(", ");
    lines.push(
      `- my flo Mistake Vault: ${dueMistakes.length} due today (${sampleTopics})`
    );
  }
  const activeFloTitle = cfg.studySession?.syllabus?.title;
  if (activeFloTitle) {
    lines.push(`- Active my flo Study Track: "${activeFloTitle}"`);
  }

  // 5. Active Journey Milestone
  const activeJ =
    cfg.journeyState?.journeys?.find(
      (j) => j.id === cfg.journeyState?.activeJourneyId
    ) || cfg.journeyState?.journeys?.[0];
  if (activeJ) {
    const activeMs =
      activeJ.milestones.find((m) => m.status === "in_progress") ||
      activeJ.milestones.find((m) => m.status !== "completed");
    lines.push(
      `- Active my journey: "${activeJ.title}"${
        activeMs ? ` (current milestone: "${activeMs.title}")` : ""
      }`
    );
  }

  // 5b. Active ProWrite Writing Project
  const activePw =
    cfg.prowriteState?.documents?.find(
      (d) => d.id === cfg.prowriteState?.activeDocId
    ) || cfg.prowriteState?.documents?.[0];
  if (activePw && (activePw.promptText.trim() || activePw.title !== "Untitled Writing")) {
    const wc = computeProWriteWordCount(activePw);
    lines.push(
      `- Active ProWrite Project: "${activePw.title}" (stage: ${activePw.stage}, ${wc}${
        activePw.targetWordCount ? `/${activePw.targetWordCount}` : ""
      } words)`
    );
  }

  // 6. Installed Skills Library Packs matched to current query/subject
  const { matchedSkills, promptBlock } = resolveInstalledSkillsForPrompt(
    `${opts.queryText} ${activeFloTitle || ""} ${grades.join(" ")}`,
    cfg.installedSkillIds
  );

  const contextBlock =
    lines.length > 0
      ? `\n\nUNIFIED KITE CROSS-PILLAR CONTEXT:\n${lines.join("\n")}`
      : "";

  return {
    matchedSkillIds: matchedSkills.map((s) => s.id),
    contextBlock,
    skillsPromptBlock: promptBlock,
  };
}

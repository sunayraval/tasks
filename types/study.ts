export type StudySubtopicState =
  | "locked"
  | "in_progress"
  | "mastered"
  | "skipped_known";

export type StudyModeStyle =
  | "syllabus"
  | "full_course"
  | "textbook"
  | "practice_quiz";

export type StudyAcademicLevel =
  | "College level"
  | "High School / AP"
  | "Graduate level"
  | "Beginner friendly";

export type StudyLessonGranularity = "micro" | "standard" | "deep";

export type StudyContentDensity = "less" | "medium" | "more" | "dense";

export type StudyLanguageStyle =
  | "default"
  | "easy"
  | "balanced"
  | "scholarly"
  | "concise"
  | "intuitive";

export type StudyWorkspaceMode =
  | "learn"
  | "chat"
  | "cram"
  | "flashcards"
  | "drill"
  | "mock_exam"
  | "mistakes"
  | "feynman"
  | "voice_quiz";

export type StudyNodeType = "lesson" | "quiz" | "unit_test";

export type StudyMasteryTier =
  | "unstarted"
  | "attempted"
  | "familiar"
  | "proficient"
  | "mastered";

export interface StudyAdaptiveQuizQuestion {
  id: string;
  subtopicId: string;
  subtopicTitle: string;
  questionType: "mcq" | "short_answer";
  difficulty: "core" | "exam" | "synthesis";
  question: string;
  hint?: string;
  options?: StudyMCQOption[];
  stepByStepSolution: string[];
  finalAnswer: string;
  isSpiralRedemption?: boolean;
  linkedMistakeId?: string;
  redemptionConcept?: string;
  userSelectedOptionId?: string | null;
  userShortAnswer?: string | null;
  isSubmitted?: boolean;
  isCorrect?: boolean | null;
  scorePct?: number;
  aiFeedback?: string | null;
}

export interface StudyCourseStats {
  totalQuestionsAnswered: number;
  totalCorrectAnswers: number;
  currentStreak: number;
  bestStreak: number;
  quizzesCompleted: number;
  unitTestsCompleted: number;
  redemptionsResolved: number;
}

export interface StudyAttachment {
  id: string;
  name: string;
  mimeType: string;
  base64Data?: string;
  textContent?: string;
  sizeBytes: number;
}

export interface StudyAttachmentMeta {
  name: string;
  mimeType: string;
  sizeBytes: number;
}

export interface StudyCramSheet {
  generatedAt: string;
  oneMinuteSummary: string;
  formulasAndLaws: Array<{ label: string; formula: string; whenToUse: string }>;
  keyTerms: Array<{ term: string; definition: string }>;
  examTraps: Array<{ trap: string; howToAvoid: string }>;
  mnemonics: string[];
}

export type FlashcardRating = "again" | "hard" | "good" | "easy";

export interface StudyFlashcard {
  id: string;
  subtopicId?: string;
  tag?: string;
  front: string;
  back: string;
  hint?: string;
  box: number;
  lastRated?: FlashcardRating;
  nextReviewAt?: string;
  reviewCount: number;
}

export interface StudyDrillQuestion {
  id: string;
  subtopicId?: string;
  subtopicTitle?: string;
  questionType: "mcq" | "short_answer";
  difficulty: "core" | "exam" | "challenge";
  question: string;
  hint?: string;
  options?: StudyMCQOption[];
  stepByStepSolution: string[];
  finalAnswer: string;
  userSelectedOptionId?: string | null;
  userShortAnswer?: string | null;
  isSubmitted?: boolean;
  isCorrect?: boolean | null;
  scorePct?: number;
  aiFeedback?: string | null;
}

export interface StudyFeynmanEvaluation {
  clarityScore: number;
  verdict: "mastered" | "solid_with_gaps" | "needs_work";
  whatYouNailed: string[];
  gapsOrMistakes: string[];
  socraticFollowUp: string;
  modelExplanation?: string;
}

export interface StudyDiagnosticQuestion {
  id: string;
  subtopicIds: string[];
  moduleTitle: string;
  question: string;
  options: StudyMCQOption[];
}

export interface StudyMistakeEntry {
  id: string;
  subtopicId?: string;
  subtopicTitle?: string;
  source:
    | "checkpoint"
    | "quiz"
    | "unit_test"
    | "drill"
    | "mock_exam"
    | "solver";
  question: string;
  yourAnswer: string;
  correctAnswer: string;
  whyMissed: string;
  createdAt: string;
  resolved?: boolean;
}

export interface StudyAudioBrief {
  generatedAt: string;
  title: string;
  segments: Array<{ speaker: "Host" | "Tutor"; text: string }>;
}

export interface StudySolverTurn {
  id: string;
  role: "user" | "assistant";
  content: string;
  stepCheck?: "correct" | "nudge" | "solved" | null;
  suggestedFlashcard?: { front: string; back: string } | null;
}

export interface StudySubtopic {
  id: string;
  title: string;
  description?: string;
  estimatedMinutes?: number;
  state: StudySubtopicState;
  nodeType?: StudyNodeType;
  coveredLessonIds?: string[];
  masteryTier?: StudyMasteryTier;
  needsReview?: boolean;
  masteryScore?: number;
  quizAttempts?: number;
  lastQuizScorePct?: number;
  lastReviewedAt?: string;
  reviewCount?: number;
}

export interface StudyModule {
  id: string;
  title: string;
  description?: string;
  subtopics: StudySubtopic[];
}

export type StudyHighlightColor = "yellow" | "sky" | "emerald" | "rose";

export interface StudyHighlightNote {
  id: string;
  subtopicId?: string;
  subtopicTitle?: string;
  quote: string;
  annotation?: string;
  color: StudyHighlightColor;
  createdAt: string;
}

export interface StudySyllabus {
  id: string;
  topicQuery: string;
  title: string;
  overview: string;
  academicLevel?: StudyAcademicLevel;
  studyStyle?: StudyModeStyle;
  lessonGranularity?: StudyLessonGranularity;
  contentDensity?: StudyContentDensity;
  languageStyle?: StudyLanguageStyle;
  referenceNotes?: string;
  sourceTaskId?: string;
  courseCode?: string | null;
  dueDate?: string | null;
  examDate?: string | null;
  attachmentsMeta?: StudyAttachmentMeta[];
  cramSheet?: StudyCramSheet | null;
  flashcards?: StudyFlashcard[];
  lastDrillQuestions?: StudyDrillQuestion[];
  adaptiveQuizzes?: Record<string, StudyAdaptiveQuizQuestion[]>;
  mistakes?: StudyMistakeEntry[];
  highlights?: StudyHighlightNote[];
  notesheetMd?: string;
  obsidianVault?: string;
  audioBrief?: StudyAudioBrief | null;
  stats?: StudyCourseStats;
  diagnosticCompleted?: boolean;
  modules: StudyModule[];
  createdAt: string;
  updatedAt: string;
}

export type StudyVisualType =
  | "mermaid"
  | "svg"
  | "comparison_table"
  | "visual_cards"
  | "interactive_html"
  | "linear_transform"
  | "span_subspace"
  | "row_reduction"
  | "commons_diagram";

export interface StudyVisualCardItem {
  title: string;
  badge?: string;
  points: string[];
  highlight?: string;
}

export interface StudyLinearTransformConfig {
  matrix: [[number, number], [number, number]];
  vector?: [number, number];
  label?: string;
}

export interface StudySpanSubspaceConfig {
  v1: [number, number];
  v2?: [number, number];
  target?: [number, number];
  preset?: "subspace_line" | "shifted_line" | "quadrant" | "span_2d" | "collinear";
}

export interface StudyRowReductionStep {
  operation: string;
  explanation?: string;
  matrix: number[][];
  highlightRow?: number;
  pivot?: [number, number];
}

export interface StudyRowReductionConfig {
  initialMatrix: number[][];
  augmented?: boolean;
  steps?: StudyRowReductionStep[];
}

export interface StudyVisualPayload {
  type: StudyVisualType;
  title: string;
  caption?: string;
  mermaidCode?: string;
  svgCode?: string;
  htmlCode?: string;
  tableHeaders?: string[];
  tableRows?: string[][];
  cards?: StudyVisualCardItem[];
  linearTransform?: StudyLinearTransformConfig;
  spanSubspace?: StudySpanSubspaceConfig;
  rowReduction?: StudyRowReductionConfig;
  diagramQuery?: string;
}

export interface StudyMCQOption {
  id: string;
  label: string;
  text: string;
  isCorrect: boolean;
  explanation: string;
}

export interface StudyCheckpoint {
  id: string;
  subtopicId: string;
  questionType: "mcq" | "short_answer";
  question: string;
  hint?: string;
  options?: StudyMCQOption[];
  expectedKeyConcepts?: string[];
  sampleAnswer?: string;
  userSelectedOptionId?: string | null;
  userShortAnswer?: string | null;
  isAnswered?: boolean;
  isCorrect?: boolean | null;
  aiFeedback?: string | null;
}

export interface StudySyllabusMutation {
  action:
    | "skip_known"
    | "remove_subtopic"
    | "remove_module"
    | "add_subtopic"
    | "add_module"
    | "rename_subtopic"
    | "rename_module"
    | "mark_mastered";
  targetId?: string;
  targetTitle?: string;
  newTitle?: string;
  parentModuleId?: string;
  parentModuleTitle?: string;
  description?: string;
}

export interface StudyLessonTurn {
  id: string;
  role: "user" | "assistant";
  timestamp: string;
  subtopicId?: string | null;
  subtopicTitle?: string | null;
  moduleTitle?: string | null;
  content: string;
  prerequisiteBridge?: string[];
  keyTakeaways?: string[];
  visual?: StudyVisualPayload | null;
  checkpoint?: StudyCheckpoint | null;
  workedSteps?: Array<{ title: string; detail: string }>;
  syllabusMutationsApplied?: string[];
  isRemediation?: boolean;
  evaluationResult?: {
    passed: boolean;
    feedback: string;
  } | null;
  modelUsed?: string;
}

export interface SavedStudyCourse {
  id: string;
  syllabus: StudySyllabus;
  turns: StudyLessonTurn[];
  sessionStarted: boolean;
  updatedAt: string;
}

export interface StudyChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  topicPivot?: string;
  toolMode?: "auto" | "recall" | "visual" | "socratic" | "practice";
  modelUsed?: string;
  contextSavedPct?: number;
}

export interface SavedStudyChat {
  id: string;
  title: string;
  pinned?: boolean;
  linkedCourseId?: string | null;
  linkedCourseTitle?: string | null;
  messages: StudyChatMessage[];
  rollingSummary?: string;
  summarizedUpToIdx?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StudySessionState {
  syllabus: StudySyllabus | null;
  turns: StudyLessonTurn[];
  sessionStarted: boolean;
  savedCourses?: SavedStudyCourse[];
  savedChats?: SavedStudyChat[];
  updatedAt: string;
}

export interface SyllabusProgressMetrics {
  totalActive: number;
  masteredCount: number;
  skippedKnownCount: number;
  completedCount: number;
  lockedCount: number;
  inProgressCount: number;
  needsReviewCount: number;
  percentage: number;
  activeSubtopic: StudySubtopic | null;
  activeModule: StudyModule | null;
  activeSubtopicIndexGlobal: number;
  isComplete: boolean;
}

/**
 * Ensures exactly one uncompleted subtopic is marked `in_progress` (the first uncompleted one in syllabus order,
 * or `preferredSubtopicId` if provided and uncompleted), while all other uncompleted subtopics are `locked`.
 * Preserves `mastered` and `skipped_known` states.
 */
export function normalizeSyllabusStates(
  syllabus: StudySyllabus,
  preferredSubtopicId?: string | null
): StudySyllabus {
  const safeModules = Array.isArray(syllabus?.modules) ? syllabus.modules : [];
  let assignedInProgress = false;

  let canUsePreferred = false;
  if (preferredSubtopicId) {
    for (const mod of safeModules) {
      const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
      for (const sub of subs) {
        if (
          sub.id === preferredSubtopicId &&
          sub.state !== "mastered" &&
          sub.state !== "skipped_known"
        ) {
          canUsePreferred = true;
          break;
        }
      }
    }
  }

  let existingInProgressId: string | null = null;
  if (!canUsePreferred) {
    for (const mod of safeModules) {
      const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
      for (const sub of subs) {
        if (sub.state === "in_progress") {
          existingInProgressId = sub.id;
          break;
        }
      }
      if (existingInProgressId) break;
    }
  }

  const targetActiveId = canUsePreferred
    ? preferredSubtopicId
    : existingInProgressId;

  const updatedModules: StudyModule[] = safeModules.map((mod) => {
    const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
    return {
      ...mod,
      subtopics: subs.map((sub) => {
        if (sub.state === "mastered" || sub.state === "skipped_known") {
          return sub;
        }
        if (!assignedInProgress) {
          if (targetActiveId ? sub.id === targetActiveId : true) {
            assignedInProgress = true;
            return { ...sub, state: "in_progress" as StudySubtopicState };
          }
        }
        return { ...sub, state: "locked" as StudySubtopicState };
      }),
    };
  });

  if (!assignedInProgress) {
    for (const mod of updatedModules) {
      for (let i = 0; i < mod.subtopics.length; i++) {
        const s = mod.subtopics[i];
        if (s.state === "locked") {
          mod.subtopics[i] = { ...s, state: "in_progress" };
          assignedInProgress = true;
          break;
        }
      }
      if (assignedInProgress) break;
    }
  }

  return {
    ...syllabus,
    modules: updatedModules,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Calculates real-time curriculum metrics:
 * progress = (mastered + skipped_known) / total_active_subtopics
 */
export function computeSyllabusProgress(
  syllabus: StudySyllabus | null
): SyllabusProgressMetrics {
  if (!syllabus) {
    return {
      totalActive: 0,
      masteredCount: 0,
      skippedKnownCount: 0,
      completedCount: 0,
      lockedCount: 0,
      inProgressCount: 0,
      needsReviewCount: 0,
      percentage: 0,
      activeSubtopic: null,
      activeModule: null,
      activeSubtopicIndexGlobal: -1,
      isComplete: false,
    };
  }

  let totalActive = 0;
  let masteredCount = 0;
  let skippedKnownCount = 0;
  let lockedCount = 0;
  let inProgressCount = 0;
  let needsReviewCount = 0;
  let activeSubtopic: StudySubtopic | null = null;
  let activeModule: StudyModule | null = null;
  let activeSubtopicIndexGlobal = -1;
  let globalIdx = 0;

  const safeModules = Array.isArray(syllabus?.modules) ? syllabus.modules : [];
  for (const mod of safeModules) {
    const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
    for (const sub of subs) {
      totalActive++;
      if (sub.needsReview && sub.state !== "mastered") {
        needsReviewCount++;
      }
      if (sub.state === "mastered") {
        masteredCount++;
      } else if (sub.state === "skipped_known") {
        skippedKnownCount++;
      } else if (sub.state === "in_progress") {
        inProgressCount++;
        if (!activeSubtopic) {
          activeSubtopic = sub;
          activeModule = mod;
          activeSubtopicIndexGlobal = globalIdx;
        }
      } else {
        lockedCount++;
      }
      globalIdx++;
    }
  }

  if (!activeSubtopic && lockedCount > 0) {
    let fallbackIdx = 0;
    for (const mod of safeModules) {
      const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
      for (const sub of subs) {
        if (sub.state === "locked") {
          activeSubtopic = sub;
          activeModule = mod;
          activeSubtopicIndexGlobal = fallbackIdx;
          break;
        }
        fallbackIdx++;
      }
      if (activeSubtopic) break;
    }
  }

  const completedCount = masteredCount + skippedKnownCount;
  const percentage =
    totalActive > 0 ? Math.round((completedCount / totalActive) * 100) : 0;
  const isComplete = totalActive > 0 && completedCount === totalActive;

  return {
    totalActive,
    masteredCount,
    skippedKnownCount,
    completedCount,
    lockedCount,
    inProgressCount,
    needsReviewCount,
    percentage,
    activeSubtopic,
    activeModule,
    activeSubtopicIndexGlobal,
    isComplete,
  };
}

export function getMasteryTierPoints(
  tier?: StudyMasteryTier,
  state?: StudySubtopicState
): number {
  if (tier === "mastered") return 100;
  if (tier === "proficient") return 80;
  if (tier === "familiar") return 50;
  if (tier === "attempted") return 25;
  if (tier === "unstarted") return 0;
  if (state === "skipped_known") return 100;
  if (state === "mastered") return 80;
  return 0;
}

export function resolveEffectiveMasteryTier(
  sub: StudySubtopic
): StudyMasteryTier {
  if (sub.masteryTier) return sub.masteryTier;
  if (sub.state === "skipped_known") return "mastered";
  if (sub.state === "mastered") return "proficient";
  if (sub.needsReview) return "attempted";
  return "unstarted";
}

function compactLessonLabel(title: string): string {
  const clean = (typeof title === "string" ? title : "")
    .replace(/^Module\s*\d+\s*:\s*/i, "")
    .trim();
  if (!clean) return "Topic";
  // Tokenize keeping math ($...$, \(...\)) and bold (**...**) atomic so LaTeX is never sliced in half
  const tokens =
    clean.match(/(\$[^$\n]+\$|\\\([\s\S]+?\\\)|\*\*[^*]+\*\*|\S+)/g) || [];
  let out = "";
  let visibleLen = 0;
  let truncated = false;
  for (const tok of tokens) {
    const vis = tok.startsWith("$")
      ? tok.replace(/[^a-zA-Z0-9]/g, "").slice(0, 6) || "eq"
      : tok.replace(/\*\*/g, "");
    if (out && visibleLen + vis.length + 1 > 44) {
      truncated = true;
      break;
    }
    out = out ? `${out} ${tok}` : tok;
    visibleLen += vis.length + (out ? 1 : 0);
  }
  return truncated ? `${out}…` : out;
}

/**
 * Interleaves each module into a Khan Academy progression:
 * Lesson 1 -> Quiz 1 -> Lesson 2 -> Quiz 2 (+ Spiral Review) -> ... -> Unit Mastery Test.
 * Idempotent: modules that already contain quiz or unit_test nodes are returned unchanged.
 */
export function interleaveKhanAcademyNodes(
  modules: StudyModule[]
): StudyModule[] {
  const safeMods = Array.isArray(modules) ? modules : [];
  return safeMods.map((mod, mIdx) => {
    const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
    const alreadyInterleaved = subs.some(
      (s) => s.nodeType === "quiz" || s.nodeType === "unit_test"
    );
    if (alreadyInterleaved) return mod;

    const lessons: StudySubtopic[] = subs.map((s) => ({
      ...s,
      nodeType: "lesson",
    }));
    const interleaved: StudySubtopic[] = [];

    for (let i = 0; i < lessons.length; i++) {
      const lesson = lessons[i];
      interleaved.push(lesson);

      const coveredIds = lessons
        .slice(0, i + 1)
        .map((l) => l.id)
        .reverse();
      const shortName = compactLessonLabel(lesson.title);
      interleaved.push({
        id: `${lesson.id}-quiz`,
        nodeType: "quiz",
        title:
          i === 0
            ? `Quiz 1: ${shortName}`
            : `Quiz ${i + 1}: ${shortName} + Spiral Review`,
        description:
          i === 0
            ? `Active recall quiz covering ${lesson.title}.`
            : `Covers ${lesson.title} plus adapted redemption questions on any earlier missed concepts.`,
        estimatedMinutes: 5,
        coveredLessonIds: coveredIds,
        state: lesson.state === "skipped_known" ? "skipped_known" : "locked",
      });
    }

    if (lessons.length >= 2) {
      const unitShort =
        mod.title.replace(/^Module\s*\d+\s*:\s*/i, "").trim() ||
        `Unit ${mIdx + 1}`;
      interleaved.push({
        id: `${mod.id}-unit-test`,
        nodeType: "unit_test",
        title: `Unit Test: ${unitShort}`,
        description: `Comprehensive mastery test across all lessons in ${mod.title} + weak-spot redemption.`,
        estimatedMinutes: 9,
        coveredLessonIds: lessons.map((l) => l.id),
        state: lessons.every((l) => l.state === "skipped_known")
          ? "skipped_known"
          : "locked",
      });
    }

    return {
      ...mod,
      subtopics: interleaved,
    };
  });
}

export interface StudyMasteryAnalytics {
  earnedPoints: number;
  maxPoints: number;
  masteryPct: number;
  lessonCount: number;
  tiers: {
    mastered: number;
    proficient: number;
    familiar: number;
    attempted: number;
    unstarted: number;
  };
  completedQuizzes: number;
  totalQuizzes: number;
  completedUnitTests: number;
  totalUnitTests: number;
  unresolvedMistakesCount: number;
  weakLessonsCount: number;
  hasKhanPath: boolean;
  stats: StudyCourseStats;
  accuracyPct: number;
}

export function computeMasteryAnalytics(
  syllabus: StudySyllabus | null
): StudyMasteryAnalytics {
  const emptyStats: StudyCourseStats = {
    totalQuestionsAnswered: 0,
    totalCorrectAnswers: 0,
    currentStreak: 0,
    bestStreak: 0,
    quizzesCompleted: 0,
    unitTestsCompleted: 0,
    redemptionsResolved: 0,
  };

  if (!syllabus) {
    return {
      earnedPoints: 0,
      maxPoints: 0,
      masteryPct: 0,
      lessonCount: 0,
      tiers: {
        mastered: 0,
        proficient: 0,
        familiar: 0,
        attempted: 0,
        unstarted: 0,
      },
      completedQuizzes: 0,
      totalQuizzes: 0,
      completedUnitTests: 0,
      totalUnitTests: 0,
      unresolvedMistakesCount: 0,
      weakLessonsCount: 0,
      hasKhanPath: false,
      stats: emptyStats,
      accuracyPct: 0,
    };
  }

  let earnedPoints = 0;
  let lessonCount = 0;
  let completedQuizzes = 0;
  let totalQuizzes = 0;
  let completedUnitTests = 0;
  let totalUnitTests = 0;
  let weakLessonsCount = 0;
  const tiers = {
    mastered: 0,
    proficient: 0,
    familiar: 0,
    attempted: 0,
    unstarted: 0,
  };

  const safeMods = Array.isArray(syllabus?.modules) ? syllabus.modules : [];
  for (const mod of safeMods) {
    const subs = Array.isArray(mod?.subtopics) ? mod.subtopics : [];
    for (const sub of subs) {
      if (sub.nodeType === "quiz") {
        totalQuizzes++;
        if (sub.state === "mastered" || sub.state === "skipped_known") {
          completedQuizzes++;
        }
        continue;
      }
      if (sub.nodeType === "unit_test") {
        totalUnitTests++;
        if (sub.state === "mastered" || sub.state === "skipped_known") {
          completedUnitTests++;
        }
        continue;
      }

      lessonCount++;
      const tier = resolveEffectiveMasteryTier(sub);
      tiers[tier]++;
      earnedPoints += getMasteryTierPoints(sub.masteryTier, sub.state);
      if (sub.needsReview && tier !== "mastered") {
        weakLessonsCount++;
      }
    }
  }

  const maxPoints = lessonCount * 100;
  const masteryPct =
    maxPoints > 0 ? Math.round((earnedPoints / maxPoints) * 100) : 0;
  const stats: StudyCourseStats = {
    ...emptyStats,
    ...(syllabus.stats || {}),
  };
  const accuracyPct =
    stats.totalQuestionsAnswered > 0
      ? Math.round(
          (stats.totalCorrectAnswers / stats.totalQuestionsAnswered) * 100
        )
      : 0;
  const unresolvedMistakesCount = (syllabus.mistakes || []).filter(
    (m) => !m.resolved
  ).length;

  return {
    earnedPoints,
    maxPoints,
    masteryPct,
    lessonCount,
    tiers,
    completedQuizzes,
    totalQuizzes,
    completedUnitTests,
    totalUnitTests,
    unresolvedMistakesCount,
    weakLessonsCount,
    hasKhanPath: totalQuizzes > 0 || totalUnitTests > 0,
    stats,
    accuracyPct,
  };
}

export interface QueuedStudyJump {
  courseId: string;
  subtopicId?: string;
  mode?: StudyWorkspaceMode;
  nonce: number;
}

import {
  SavedStudyCourse,
  StudyMasteryTier,
  StudySessionState,
  StudySubtopic,
  StudySyllabus,
  WorkspaceConfig,
  resolveEffectiveMasteryTier,
} from "@/types/taskit";

export interface DecayRadarQuestion {
  prompt: string;
  answer: string;
  hint?: string;
  source: "mistake" | "flashcard" | "quiz" | "recall";
}

export interface DecayRadarItem {
  courseId: string;
  courseTitle: string;
  moduleId: string;
  moduleTitle: string;
  subtopicId: string;
  subtopicTitle: string;
  description?: string;
  retentionPct: number;
  status: "critical" | "decaying" | "fresh";
  tier: StudyMasteryTier;
  daysSinceReview: number;
  needsReview: boolean;
  question: DecayRadarQuestion;
}

const LOCAL_STUDY_SESSION_KEY = "flo_study_session_v1";

/**
 * Merges saved Study courses from WorkspaceConfig and client localStorage into a deduplicated list.
 */
export function extractAllSavedStudyCourses(
  workspaceConfig: WorkspaceConfig
): SavedStudyCourse[] {
  const byId = new Map<string, SavedStudyCourse>();

  const ingestCourse = (c: SavedStudyCourse | null | undefined) => {
    if (!c?.id || !c?.syllabus) return;
    const prev = byId.get(c.id);
    if (!prev) {
      byId.set(c.id, c);
      return;
    }
    const prevTs = new Date(prev.updatedAt || prev.syllabus.updatedAt || 0).getTime();
    const nextTs = new Date(c.updatedAt || c.syllabus.updatedAt || 0).getTime();
    if (nextTs >= prevTs) {
      byId.set(c.id, c);
    }
  };

  const session = workspaceConfig.studySession;
  if (session?.savedCourses) {
    for (const c of session.savedCourses) ingestCourse(c);
  }
  if (session?.syllabus) {
    ingestCourse({
      id: session.syllabus.id,
      syllabus: session.syllabus,
      turns: session.turns || [],
      sessionStarted: session.sessionStarted ?? true,
      updatedAt: session.syllabus.updatedAt || session.updatedAt,
    });
  }

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LOCAL_STUDY_SESSION_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StudySessionState>;
        if (Array.isArray(parsed?.savedCourses)) {
          for (const c of parsed.savedCourses) ingestCourse(c);
        }
        if (parsed?.syllabus) {
          ingestCourse({
            id: parsed.syllabus.id,
            syllabus: parsed.syllabus,
            turns: parsed.turns || [],
            sessionStarted: parsed.sessionStarted ?? true,
            updatedAt: parsed.syllabus.updatedAt || parsed.updatedAt || new Date().toISOString(),
          });
        }
      }
    } catch {
      // ignore localStorage parse issues
    }
  }

  return Array.from(byId.values()).sort(
    (a, b) =>
      new Date(b.updatedAt || b.syllabus.updatedAt || 0).getTime() -
      new Date(a.updatedAt || a.syllabus.updatedAt || 0).getTime()
  );
}

/**
 * Computes Ebbinghaus exponential memory retention (0..100) for a touched lesson subtopic.
 */
export function computeSubtopicRetention(
  subtopic: StudySubtopic,
  courseUpdatedAt: string,
  unresolvedMistakeSubtopicIds: Set<string>,
  nowMs = Date.now()
): {
  touched: boolean;
  retentionPct: number;
  status: "critical" | "decaying" | "fresh";
  tier: StudyMasteryTier;
  daysSinceReview: number;
} {
  const tier = resolveEffectiveMasteryTier(subtopic);
  const hasMistake =
    Boolean(subtopic.needsReview) || unresolvedMistakeSubtopicIds.has(subtopic.id);
  const touched =
    subtopic.state === "mastered" ||
    subtopic.state === "in_progress" ||
    tier !== "unstarted" ||
    hasMistake;

  if (!touched || subtopic.nodeType === "quiz" || subtopic.nodeType === "unit_test") {
    return {
      touched: false,
      retentionPct: 0,
      status: "fresh",
      tier,
      daysSinceReview: 0,
    };
  }

  const anchorStr = subtopic.lastReviewedAt || courseUpdatedAt;
  const anchorMs = anchorStr ? new Date(anchorStr).getTime() : nowMs;
  const elapsedDays = Number.isFinite(anchorMs)
    ? Math.max(0, (nowMs - anchorMs) / 86400000)
    : 0;

  let stabilityDays = 2.0;
  if (hasMistake) {
    stabilityDays = 1.1;
  } else if (tier === "attempted") {
    stabilityDays = 1.5;
  } else if (tier === "familiar") {
    stabilityDays = 3.0;
  } else if (tier === "proficient") {
    stabilityDays = 6.0;
  } else if (tier === "mastered") {
    stabilityDays = 12.0 * (1 + 0.35 * (subtopic.reviewCount || 0));
  }

  let retention = Math.round(100 * Math.exp(-elapsedDays / stabilityDays));
  if (hasMistake) {
    retention = Math.min(retention, 48);
  }
  retention = Math.max(5, Math.min(100, retention));

  const status: "critical" | "decaying" | "fresh" =
    hasMistake || retention < 50
      ? "critical"
      : retention < 78
      ? "decaying"
      : "fresh";

  return {
    touched: true,
    retentionPct: retention,
    status,
    tier,
    daysSinceReview: Math.round(elapsedDays * 10) / 10,
  };
}

function buildRefreshQuestion(
  syllabus: StudySyllabus,
  moduleTitle: string,
  subtopic: StudySubtopic
): DecayRadarQuestion {
  const mistake = (syllabus.mistakes || []).find(
    (m) => !m.resolved && m.subtopicId === subtopic.id
  );
  if (mistake) {
    return {
      prompt: mistake.question,
      answer: `${mistake.correctAnswer}${mistake.whyMissed ? ` — ${mistake.whyMissed}` : ""}`,
      source: "mistake",
    };
  }

  const card = (syllabus.flashcards || []).find(
    (c) => c.subtopicId === subtopic.id
  );
  if (card) {
    return {
      prompt: card.front,
      answer: card.back,
      hint: card.hint,
      source: "flashcard",
    };
  }

  const quizQs = Object.values(syllabus.adaptiveQuizzes || {}).flat();
  const quizMatch =
    quizQs.find((q) => q.subtopicId === subtopic.id) ||
    (syllabus.lastDrillQuestions || []).find((q) => q.subtopicId === subtopic.id);
  if (quizMatch) {
    return {
      prompt: quizMatch.question,
      answer: `${quizMatch.finalAnswer}${
        quizMatch.stepByStepSolution?.length
          ? ` (${quizMatch.stepByStepSolution[0]})`
          : ""
      }`,
      hint: quizMatch.hint,
      source: "quiz",
    };
  }

  return {
    prompt: `Active Recall: Explain the key formula, rule, or core mechanism of "${subtopic.title}" (${moduleTitle}) and one common mistake to avoid.`,
    answer:
      subtopic.description ||
      `Core concept in ${syllabus.title}: state the formal definition/formula for ${subtopic.title} and verify it on a concrete example.`,
    source: "recall",
  };
}

/**
 * Returns top Study concepts sorted by lowest Ebbinghaus retention / highest need for review.
 */
export function getDecayRadarQueue(
  workspaceConfig: WorkspaceConfig,
  limit = 3
): DecayRadarItem[] {
  const courses = extractAllSavedStudyCourses(workspaceConfig);
  const nowMs = Date.now();
  const items: DecayRadarItem[] = [];

  for (const course of courses) {
    const syl = course.syllabus;
    const unresolvedMistakeSubtopicIds = new Set(
      (syl.mistakes || [])
        .filter((m) => !m.resolved && m.subtopicId)
        .map((m) => m.subtopicId!)
    );

    for (const mod of syl.modules || []) {
      for (const sub of mod.subtopics || []) {
        if (sub.state === "skipped_known") continue;
        const stats = computeSubtopicRetention(
          sub,
          syl.updatedAt || course.updatedAt,
          unresolvedMistakeSubtopicIds,
          nowMs
        );
        if (!stats.touched) continue;

        items.push({
          courseId: syl.id,
          courseTitle: syl.title,
          moduleId: mod.id,
          moduleTitle: mod.title,
          subtopicId: sub.id,
          subtopicTitle: sub.title,
          description: sub.description,
          retentionPct: stats.retentionPct,
          status: stats.status,
          tier: stats.tier,
          daysSinceReview: stats.daysSinceReview,
          needsReview:
            Boolean(sub.needsReview) ||
            unresolvedMistakeSubtopicIds.has(sub.id),
          question: buildRefreshQuestion(syl, mod.title, sub),
        });
      }
    }
  }

  items.sort((a, b) => {
    if (a.needsReview !== b.needsReview) return a.needsReview ? -1 : 1;
    return a.retentionPct - b.retentionPct;
  });

  return items.slice(0, limit);
}

const TIER_PROMOTION: Record<StudyMasteryTier, StudyMasteryTier> = {
  unstarted: "familiar",
  attempted: "familiar",
  familiar: "proficient",
  proficient: "mastered",
  mastered: "mastered",
};

/**
 * Applies a Decay Radar refresh outcome back onto WorkspaceConfig.studySession and localStorage.
 */
export function applyDecayRefreshResult(
  workspaceConfig: WorkspaceConfig,
  item: DecayRadarItem,
  remembered: boolean
): Partial<WorkspaceConfig> {
  const nowIso = new Date().toISOString();

  const patchSyllabus = (syl: StudySyllabus): StudySyllabus => {
    if (syl.id !== item.courseId) return syl;
    return {
      ...syl,
      modules: (syl.modules || []).map((mod) => ({
        ...mod,
        subtopics: (mod.subtopics || []).map((sub) => {
          if (sub.id !== item.subtopicId) return sub;
          const prevTier = resolveEffectiveMasteryTier(sub);
          return {
            ...sub,
            lastReviewedAt: nowIso,
            reviewCount: (sub.reviewCount || 0) + 1,
            needsReview: remembered ? false : true,
            masteryTier: remembered ? TIER_PROMOTION[prevTier] : "attempted",
            state: remembered && prevTier === "proficient" ? "mastered" : sub.state,
          };
        }),
      })),
      mistakes: remembered
        ? (syl.mistakes || []).map((m) =>
            m.subtopicId === item.subtopicId ? { ...m, resolved: true } : m
          )
        : syl.mistakes,
      updatedAt: nowIso,
    };
  };

  const prevSession = workspaceConfig.studySession;
  const mergedCourses = extractAllSavedStudyCourses(workspaceConfig).map((c) => ({
    ...c,
    syllabus: patchSyllabus(c.syllabus),
    updatedAt: c.id === item.courseId ? nowIso : c.updatedAt,
  }));

  const nextActiveSyllabus = prevSession?.syllabus
    ? patchSyllabus(prevSession.syllabus)
    : mergedCourses.find((c) => c.id === item.courseId)?.syllabus || null;

  const nextSession: StudySessionState = {
    syllabus: nextActiveSyllabus,
    turns: prevSession?.turns || [],
    sessionStarted: prevSession?.sessionStarted ?? true,
    updatedAt: nowIso,
    savedCourses: mergedCourses,
  };

  if (typeof window !== "undefined") {
    try {
      const raw = localStorage.getItem(LOCAL_STUDY_SESSION_KEY);
      const parsed = raw ? (JSON.parse(raw) as Partial<StudySessionState>) : {};
      localStorage.setItem(
        LOCAL_STUDY_SESSION_KEY,
        JSON.stringify({
          ...parsed,
          ...nextSession,
        })
      );
    } catch {
      // ignore localStorage write errors
    }
  }

  return { studySession: nextSession };
}

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AIProvider,
  StudyAdaptiveQuizQuestion,
  StudyAttachment,
  StudyFlashcard,
  StudyMCQOption,
  StudySubtopic,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  renderStudyInline,
  renderStudyTitle,
} from "@/components/study/StudyMarkdown";
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crown,
  Flame,
  Layers,
  Lightbulb,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  XCircle,
  Zap,
} from "lucide-react";

export interface StudyAdaptiveQuizCardProps {
  syllabus: StudySyllabus;
  quizNode: StudySubtopic;
  moduleTitle: string;
  attachments: StudyAttachment[];
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onSaveQuizProgress: (
    quizNodeId: string,
    questions: StudyAdaptiveQuizQuestion[]
  ) => void;
  onFinishQuiz: (result: {
    quizNodeId: string;
    questions: StudyAdaptiveQuizQuestion[];
    scorePct: number;
    passed: boolean;
  }) => void;
  onAdvanceAfterQuiz: () => void;
  onJumpToLesson: (lessonId: string) => void;
  onAddFlashcard: (card: StudyFlashcard) => void;
  onShowToast: (msg: string) => void;
}

export const StudyAdaptiveQuizCard: React.FC<StudyAdaptiveQuizCardProps> = ({
  syllabus,
  quizNode,
  moduleTitle,
  attachments,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onSaveQuizProgress,
  onFinishQuiz,
  onAdvanceAfterQuiz,
  onJumpToLesson,
  onAddFlashcard,
  onShowToast,
}) => {
  const cachedQuestions = useMemo(
    () => syllabus.adaptiveQuizzes?.[quizNode.id] || [],
    [syllabus.adaptiveQuizzes, quizNode.id]
  );

  const [questions, setQuestions] = useState<StudyAdaptiveQuizQuestion[]>(
    cachedQuestions
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeIdx, setActiveIdx] = useState(0);
  const [selectedMcqDraft, setSelectedMcqDraft] = useState<string | null>(null);
  const [shortDraft, setShortDraft] = useState("");
  const [gradingShort, setGradingShort] = useState(false);
  const [showHint, setShowHint] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [showSummary, setShowSummary] = useState(false);

  const finishedQuizRef = useRef<string | null>(null);
  const requestedNodeRef = useRef<string | null>(null);

  const generateAdaptiveQuiz = useCallback(
    async (forceFresh = false) => {
      if (loading) return;
      setLoading(true);
      setError(null);
      setShowSummary(false);
      setActiveIdx(0);
      setSelectedMcqDraft(null);
      setShortDraft("");
      setShowHint(false);
      setShowSolution(false);
      if (forceFresh) {
        finishedQuizRef.current = null;
      }

      try {
        // Send a lightweight syllabus & text-only attachments so quiz generation never hits 413 payload bloat
        const slimSyllabus = {
          id: syllabus.id,
          topicQuery: syllabus.topicQuery,
          title: syllabus.title,
          overview: syllabus.overview,
          academicLevel: syllabus.academicLevel,
          studyStyle: syllabus.studyStyle,
          referenceNotes: (syllabus.referenceNotes || "").slice(0, 8000),
          mistakes: (syllabus.mistakes || []).slice(-12),
          modules: syllabus.modules,
        };
        const slimAttachments = attachments.map((a) => ({
          id: a.id,
          name: a.name,
          mimeType: a.mimeType,
          sizeBytes: a.sizeBytes,
          textContent: a.textContent ? a.textContent.slice(0, 3000) : undefined,
        }));

        const res = await fetch("/api/study", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "generate_adaptive_quiz",
            syllabus: slimSyllabus,
            quizNodeId: quizNode.id,
            attachments: slimAttachments,
            aiProvider,
            nvidiaModel,
            geminiModel: geminiTier,
            workspaceConfig,
            customApiKey: effectiveApiKey,
          }),
        });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data.questions) || data.questions.length === 0) {
          setError(data.error || "Could not build adaptive quiz.");
          return;
        }
        const generated: StudyAdaptiveQuizQuestion[] = data.questions;
        setQuestions(generated);
        onSaveQuizProgress(quizNode.id, generated);
      } catch {
        setError("Network error while building adaptive quiz.");
      } finally {
        setLoading(false);
      }
    },
    [
      loading,
      syllabus,
      quizNode.id,
      attachments,
      aiProvider,
      nvidiaModel,
      geminiTier,
      workspaceConfig,
      effectiveApiKey,
      onSaveQuizProgress,
    ]
  );

  // Sync when switching to a different Quiz / Unit Test node
  useEffect(() => {
    setQuestions(cachedQuestions);
    setError(null);
    setActiveIdx(0);
    setSelectedMcqDraft(null);
    setShortDraft("");
    setShowHint(false);
    setShowSolution(false);
    finishedQuizRef.current = null;

    if (cachedQuestions.length > 0) {
      const allDone = cachedQuestions.every((q) => q.isSubmitted);
      setShowSummary(allDone);
    } else {
      setShowSummary(false);
      if (requestedNodeRef.current !== quizNode.id) {
        requestedNodeRef.current = quizNode.id;
        void generateAdaptiveQuiz(false);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quizNode.id]);

  const activeQ = questions[activeIdx] || null;
  const allSubmitted =
    questions.length > 0 && questions.every((q) => Boolean(q.isSubmitted));
  const correctCount = questions.filter((q) => q.isCorrect === true).length;
  const scorePct =
    questions.length > 0 ? Math.round((correctCount / questions.length) * 100) : 0;
  const passed = scorePct >= 70;
  const spiralCount = questions.filter((q) => q.isSpiralRedemption).length;
  const isUnitTest = quizNode.nodeType === "unit_test";

  const commitQuestions = (next: StudyAdaptiveQuizQuestion[]) => {
    setQuestions(next);
    onSaveQuizProgress(quizNode.id, next);
  };

  const handleCheckMcq = () => {
    if (!activeQ || activeQ.isSubmitted || !selectedMcqDraft || !activeQ.options) {
      return;
    }
    const picked: StudyMCQOption | undefined = activeQ.options.find(
      (o) => o.id === selectedMcqDraft
    );
    if (!picked) return;

    const next = questions.map((q) =>
      q.id === activeQ.id
        ? {
            ...q,
            userSelectedOptionId: picked.id,
            isSubmitted: true,
            isCorrect: picked.isCorrect,
            scorePct: picked.isCorrect ? 100 : 0,
          }
        : q
    );
    commitQuestions(next);
    setSelectedMcqDraft(null);
  };

  const handleCheckShortAnswer = async () => {
    if (!activeQ || activeQ.isSubmitted || !shortDraft.trim() || gradingShort) {
      return;
    }
    setGradingShort(true);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "grade_drill_short_answer",
          question: activeQ.question,
          expectedFinalAnswer: activeQ.finalAnswer,
          stepByStepSolution: activeQ.stepByStepSolution,
          userAnswer: shortDraft.trim(),
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      const isOk = Boolean(data.isCorrect);
      const next = questions.map((q) =>
        q.id === activeQ.id
          ? {
              ...q,
              userShortAnswer: shortDraft.trim(),
              isSubmitted: true,
              isCorrect: isOk,
              scorePct:
                typeof data.scorePct === "number"
                  ? data.scorePct
                  : isOk
                  ? 100
                  : 0,
              aiFeedback: String(
                data.feedback ||
                  (isOk ? "Correct!" : "Review the worked steps below.")
              ),
            }
          : q
      );
      commitQuestions(next);
      setShortDraft("");
    } catch {
      onShowToast("Failed to grade short answer.");
    } finally {
      setGradingShort(false);
    }
  };

  const handleOpenResults = () => {
    setShowSummary(true);
    if (finishedQuizRef.current !== quizNode.id) {
      finishedQuizRef.current = quizNode.id;
      onFinishQuiz({
        quizNodeId: quizNode.id,
        questions,
        scorePct,
        passed,
      });
    }
  };

  const handleSaveMistakeFlashcard = (q: StudyAdaptiveQuizQuestion) => {
    onAddFlashcard({
      id: `fc-quiz-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subtopicId: q.subtopicId,
      tag: q.redemptionConcept || q.subtopicTitle,
      front: q.question,
      back: `${q.finalAnswer}${
        q.stepByStepSolution.length > 0
          ? `\n\nSteps: ${q.stepByStepSolution.join(" -> ")}`
          : ""
      }`,
      box: 1,
      reviewCount: 0,
    });
    onShowToast("Saved missed concept as flashcard!");
  };

  const goToIndex = (nextIdx: number) => {
    if (nextIdx < 0 || nextIdx >= questions.length) return;
    setActiveIdx(nextIdx);
    setSelectedMcqDraft(null);
    setShortDraft("");
    setShowHint(false);
    setShowSolution(false);
  };

  if (loading) {
    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-8 text-center space-y-3 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8),inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <Loader2 className="h-7 w-7 animate-spin text-primary mx-auto" />
        <h3 className="text-sm font-bold text-white">
          Building your {isUnitTest ? "Unit Mastery Test" : "Adaptive Quiz"}…
        </h3>
        <p className="text-xs text-white/60 max-w-md mx-auto">
          Crafting fresh active-recall questions on{" "}
          <span className="text-white font-medium">
            {renderStudyTitle(quizNode.title)}
          </span>{" "}
          and adapting any earlier missed concepts into new variations.
        </p>
      </div>
    );
  }

  if (error || questions.length === 0) {
    return (
      <div className="rounded-2xl border border-rose-400/35 bg-rose-950/20 p-6 text-center space-y-3">
        <p className="text-xs sm:text-sm text-rose-200">
          {error || "No quiz questions generated yet."}
        </p>
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void generateAdaptiveQuiz(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Generate Quiz</span>
          </button>
          {quizNode.coveredLessonIds?.[0] && (
            <button
              type="button"
              onClick={() => onJumpToLesson(quizNode.coveredLessonIds![0])}
              className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/80 hover:text-white"
            >
              Review Lesson
            </button>
          )}
        </div>
      </div>
    );
  }

  // END-OF-QUIZ MASTERY RESULTS SCREEN
  if (showSummary) {
    const redeemedQuestions = questions.filter(
      (q) => q.isSpiralRedemption && q.isCorrect
    );
    const missedQuestions = questions.filter((q) => q.isCorrect === false);

    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 sm:p-8 space-y-5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8),inset_0_1px_0_0_rgba(255,255,255,0.06)]">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.08] pb-5">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-14 h-14 rounded-2xl border flex items-center justify-center ${
                passed
                  ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-300"
                  : "border-amber-400/50 bg-amber-500/20 text-amber-300"
              }`}
            >
              {passed ? (
                scorePct === 100 || isUnitTest ? (
                  <Crown className="h-7 w-7" />
                ) : (
                  <Trophy className="h-7 w-7" />
                )
              ) : (
                <Flame className="h-7 w-7" />
              )}
            </div>
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-highlight">
                {isUnitTest ? "Unit Mastery Test Complete" : "Adaptive Quiz Results"}
              </div>
              <h3 className="text-xl font-bold text-white">
                {scorePct}% ({correctCount}/{questions.length} Correct){" "}
                <span
                  className={
                    passed ? "text-emerald-300" : "text-amber-300"
                  }
                >
                  {passed ? "— Level Up!" : "— Need 70% to Unlock"}
                </span>
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowSummary(false);
              setActiveIdx(0);
            }}
            className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:text-white"
          >
            Inspect Answers
          </button>
        </div>

        {/* Redeemed Spiral Mistakes */}
        {redeemedQuestions.length > 0 && (
          <div className="rounded-xl border border-violet-400/35 bg-violet-500/15 p-3.5 space-y-1.5">
            <div className="text-xs font-bold text-violet-200 flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-violet-300" />
              Spiral Redemptions Unlocked ({redeemedQuestions.length})
            </div>
            <div className="flex flex-wrap gap-1.5">
              {redeemedQuestions.map((rq) => (
                <span
                  key={rq.id}
                  className="rounded-full border border-violet-300/30 bg-black/30 px-2.5 py-0.5 text-[11px] text-violet-100"
                >
                  ✓ {renderStudyTitle(rq.redemptionConcept || rq.subtopicTitle)} (Mastered 100 MP)
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Queued for Next Spiral Quiz */}
        {missedQuestions.length > 0 && (
          <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3.5 space-y-2">
            <div className="text-xs font-bold text-rose-200">
              Adapted for Your Next Quiz ({missedQuestions.length})
            </div>
            <p className="text-[11px] text-rose-100/80">
              Missed concepts were logged to your Mistake Notebook and will reappear as brand-new question formats in your next quiz.
            </p>
            <div className="space-y-1.5">
              {missedQuestions.map((mq) => (
                <div
                  key={mq.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/35 px-3 py-1.5 text-xs"
                >
                  <span className="truncate text-white/85">
                    {renderStudyTitle(mq.subtopicTitle)}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleSaveMistakeFlashcard(mq)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline shrink-0"
                  >
                    <Layers className="h-3 w-3" />
                    + Flashcard
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Primary Action CTAs */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2">
          {passed ? (
            <>
              <button
                type="button"
                onClick={onAdvanceAfterQuiz}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 hover:bg-emerald-300 px-5 py-2.5 text-xs font-bold text-black shadow-lg transition-colors"
              >
                <span>Continue Path</span>
                <ArrowRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void generateAdaptiveQuiz(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-xs font-semibold text-white/85"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Practice Fresh Set</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void generateAdaptiveQuiz(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-primary hover:brightness-110 px-5 py-2.5 text-xs font-bold text-black shadow-lg"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retry with Fresh Adapted Questions</span>
              </button>
              {quizNode.coveredLessonIds?.[0] && (
                <button
                  type="button"
                  onClick={() => onJumpToLesson(quizNode.coveredLessonIds![0])}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-4 py-2.5 text-xs font-semibold text-white/85"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  <span>Review Lesson First</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 sm:p-8 space-y-6 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8),inset_0_1px_0_0_rgba(255,255,255,0.06)]">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider ${
                isUnitTest
                  ? "border-amber-400/30 bg-amber-500/[0.09] text-amber-200"
                  : "border-white/[0.1] bg-white/[0.06] text-highlight"
              }`}
            >
              {isUnitTest ? (
                <Trophy className="h-3 w-3" />
              ) : (
                <Zap className="h-3 w-3 text-primary" />
              )}
              {isUnitTest ? "Unit Mastery Test" : "Adaptive Mastery Quiz"}
            </span>
            <span className="text-[11px] font-mono text-white/50">
              {renderStudyTitle(moduleTitle)}
            </span>
          </div>
          <h3 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
            {renderStudyTitle(quizNode.title)}
          </h3>
        </div>

        <button
          type="button"
          onClick={() => void generateAdaptiveQuiz(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1.5 text-[11px] font-medium text-white/80 transition-colors"
          title="Generate a fresh variation of this quiz"
        >
          <RefreshCw className="h-3 w-3 text-primary" />
          <span>New Set</span>
        </button>
      </div>

      {/* Spiral Recall Alert Pill */}
      {spiralCount > 0 && (
        <div className="flex items-center gap-2.5 rounded-2xl border border-violet-400/20 bg-violet-500/[0.07] px-4 py-2.5 text-xs text-violet-100">
          <Sparkles className="h-4 w-4 text-violet-300 shrink-0" />
          <span>
            Includes{" "}
            <strong>{spiralCount} adapted Spiral Recall question(s)</strong>{" "}
            generated from concepts you missed earlier.
          </span>
        </div>
      )}

      {/* Question Progress Dots */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 flex-wrap">
          {questions.map((q, idx) => {
            const isCurr = idx === activeIdx;
            const ring =
              q.isCorrect === true
                ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                : q.isCorrect === false
                ? "border-rose-400/45 bg-rose-500/15 text-rose-200"
                : isCurr
                ? "border-primary bg-primary text-black font-semibold"
                : "border-white/[0.08] bg-white/[0.03] text-white/60 hover:bg-white/[0.07]";
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => goToIndex(idx)}
                className={`h-7 min-w-7 px-2 rounded-xl border text-xs font-mono tabular-nums transition-all ${ring} ${
                  isCurr ? "ring-2 ring-primary/30" : ""
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
        <span className="text-[11px] font-mono tabular-nums text-white/50">
          Question {activeIdx + 1} of {questions.length}
        </span>
      </div>

      {/* Active Question Body */}
      {activeQ && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {activeQ.isSpiralRedemption ? (
                <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/45 bg-violet-500/20 px-2.5 py-0.5 text-[10.5px] font-bold text-violet-100">
                  <Sparkles className="h-3 w-3 text-violet-300" />
                  Spiral Redemption ·{" "}
                  {renderStudyTitle(
                    activeQ.redemptionConcept || activeQ.subtopicTitle
                  )}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-0.5 text-[10.5px] font-semibold text-white/80">
                  {renderStudyTitle(activeQ.subtopicTitle)}
                </span>
              )}
              <span className="rounded-full bg-white/5 px-2 py-0.5 text-[10px] font-mono uppercase text-white/50">
                {activeQ.difficulty}
              </span>
            </div>

            {activeQ.hint && (
              <button
                type="button"
                onClick={() => setShowHint((h) => !h)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200"
              >
                <Lightbulb className="h-3.5 w-3.5" />
                <span>{showHint ? "Hide Hint" : "Hint"}</span>
              </button>
            )}
          </div>

          <div className="text-sm sm:text-base text-white font-medium leading-relaxed">
            {renderStudyInline(activeQ.question)}
          </div>

          {showHint && activeQ.hint && (
            <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-100">
              <strong className="text-amber-300">Hint:</strong>{" "}
              {renderStudyInline(activeQ.hint)}
            </div>
          )}

          {/* MCQ Options */}
          {activeQ.questionType === "mcq" && activeQ.options && (
            <div className="space-y-2.5">
              {activeQ.options.map((opt) => {
                const isSelected = activeQ.isSubmitted
                  ? activeQ.userSelectedOptionId === opt.id
                  : selectedMcqDraft === opt.id;
                let borderCls =
                  "border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05] text-zinc-100";
                if (activeQ.isSubmitted) {
                  if (opt.isCorrect) {
                    borderCls =
                      "border-emerald-400/50 bg-emerald-500/[0.12] text-emerald-100";
                  } else if (isSelected && !opt.isCorrect) {
                    borderCls =
                      "border-rose-400/50 bg-rose-500/[0.12] text-rose-100";
                  } else {
                    borderCls = "border-white/[0.06] bg-white/[0.01] text-white/45";
                  }
                } else if (isSelected) {
                  borderCls =
                    "border-primary/60 bg-primary/[0.12] text-white shadow-sm";
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(activeQ.isSubmitted)}
                    onClick={() => setSelectedMcqDraft(opt.id)}
                    className={`w-full text-left rounded-2xl border px-4 py-3.5 text-sm transition-all flex items-start gap-3.5 ${borderCls}`}
                  >
                    <span className="font-mono font-bold shrink-0 mt-0.5">
                      {opt.label}.
                    </span>
                    <div className="flex-1 space-y-1">
                      <div>{renderStudyInline(opt.text)}</div>
                      {activeQ.isSubmitted &&
                        opt.explanation &&
                        (opt.isCorrect || isSelected) && (
                          <div className="text-[11px] opacity-85 pt-0.5">
                            {renderStudyInline(opt.explanation)}
                          </div>
                        )}
                    </div>
                    {activeQ.isSubmitted && opt.isCorrect && (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0 mt-0.5" />
                    )}
                    {activeQ.isSubmitted && isSelected && !opt.isCorrect && (
                      <XCircle className="h-4 w-4 text-rose-400 shrink-0 mt-0.5" />
                    )}
                  </button>
                );
              })}

              {!activeQ.isSubmitted && (
                <button
                  type="button"
                  disabled={!selectedMcqDraft}
                  onClick={handleCheckMcq}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Check Answer</span>
                </button>
              )}
            </div>
          )}

          {/* Short Answer Input */}
          {activeQ.questionType === "short_answer" && (
            <div className="space-y-2.5">
              {activeQ.isSubmitted ? (
                <div
                  className={`rounded-xl border p-3.5 text-xs space-y-2 ${
                    activeQ.isCorrect
                      ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                      : "border-rose-400/50 bg-rose-500/15 text-rose-100"
                  }`}
                >
                  <div className="font-bold flex items-center gap-1.5">
                    {activeQ.isCorrect ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-300" />
                    )}
                    <span>
                      {activeQ.isCorrect ? "Correct!" : "Needs Review"} (
                      {activeQ.scorePct ?? 0}%)
                    </span>
                  </div>
                  <p className="text-white/85">
                    Your answer: <strong>{activeQ.userShortAnswer}</strong>
                  </p>
                  {activeQ.aiFeedback && (
                    <p>{renderStudyInline(activeQ.aiFeedback)}</p>
                  )}
                  <p className="text-white/80">
                    Reference: {renderStudyInline(activeQ.finalAnswer)}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={shortDraft}
                    onChange={(e) => setShortDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void handleCheckShortAnswer();
                      }
                    }}
                    placeholder="Type your exact answer or reasoning…"
                    className="flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-xs sm:text-sm text-white focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={!shortDraft.trim() || gradingShort}
                    onClick={() => void handleCheckShortAnswer()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-black hover:brightness-110 disabled:opacity-45"
                  >
                    {gradingShort ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>Check with AI</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Post-Check Explanation + Flashcard Save */}
          {activeQ.isSubmitted && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowSolution((s) => !s)}
                  className="text-xs font-semibold text-primary hover:underline"
                >
                  {showSolution
                    ? "Hide Step-by-Step Solution"
                    : "Show Step-by-Step Solution"}
                </button>
                {activeQ.isCorrect === false && (
                  <button
                    type="button"
                    onClick={() => handleSaveMistakeFlashcard(activeQ)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:text-amber-200"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>+ Make Flashcard</span>
                  </button>
                )}
              </div>

              {showSolution && (
                <div className="rounded-xl border border-white/10 bg-black/40 p-3.5 space-y-1.5 text-xs text-zinc-200">
                  {(activeQ.stepByStepSolution || []).map((step, sIdx) => (
                    <div key={sIdx}>
                      {renderStudyInline(step)}
                    </div>
                  ))}
                  {activeQ.finalAnswer && (
                    <div className="pt-1 font-semibold text-emerald-300">
                      Final Answer: {renderStudyInline(activeQ.finalAnswer)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Prev / Next / Results Navigation */}
          <div className="flex items-center justify-between pt-3 border-t border-white/10">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={() => goToIndex(activeIdx - 1)}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span>Previous</span>
            </button>

            {activeIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() => goToIndex(activeIdx + 1)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/10 hover:bg-white/20 px-3.5 py-1.5 text-xs font-bold text-white"
              >
                <span>Next Question</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!allSubmitted}
                onClick={handleOpenResults}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 hover:bg-emerald-300 px-4 py-1.5 text-xs font-bold text-black disabled:opacity-35"
              >
                <span>See Mastery Results</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

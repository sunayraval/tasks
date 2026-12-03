"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AIProvider,
  StudyAttachment,
  StudyDrillQuestion,
  StudyMCQOption,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  CheckCircle2,
  Eye,
  Flame,
  Lightbulb,
  Loader2,
  RefreshCw,
  Send,
  Target,
  Timer,
  XCircle,
} from "lucide-react";

interface StudyPracticeDrillViewProps {
  syllabus: StudySyllabus;
  attachments: StudyAttachment[];
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onSaveDrillQuestions: (
    questions: StudyDrillQuestion[],
    subtopicImpact?: { subtopicId: string; isCorrect: boolean }
  ) => void;
}

export const StudyPracticeDrillView: React.FC<StudyPracticeDrillViewProps> = ({
  syllabus,
  attachments,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onSaveDrillQuestions,
}) => {
  const [loading, setLoading] = useState(false);
  const [gradingId, setGradingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [questionCount, setQuestionCount] = useState<number>(6);
  const [timerEnabled, setTimerEnabled] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(600);
  const [revealedStepsByQ, setRevealedStepsByQ] = useState<
    Record<string, number>
  >({});
  const [showFinalByQ, setShowFinalByQ] = useState<Record<string, boolean>>({});
  const [showHintByQ, setShowHintByQ] = useState<Record<string, boolean>>({});
  const [shortDrafts, setShortDrafts] = useState<Record<string, string>>({});

  const questions = useMemo(
    () => syllabus.lastDrillQuestions || [],
    [syllabus.lastDrillQuestions]
  );

  const weakSpotIds = useMemo(
    () =>
      syllabus.modules
        .flatMap((m) => m.subtopics)
        .filter((s) => s.needsReview && s.state !== "mastered")
        .map((s) => s.id),
    [syllabus.modules]
  );

  useEffect(() => {
    if (!timerEnabled) return;
    const t = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [timerEnabled]);

  const generateDrill = async (focusSubtopicIds?: string[]) => {
    if (loading) return;
    setLoading(true);
    setError(null);
    setRevealedStepsByQ({});
    setShowFinalByQ({});
    setShowHintByQ({});
    setShortDrafts({});
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_drill",
          syllabus,
          attachments,
          count: questionCount,
          focusSubtopicIds,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.questions)) {
        setError(data.error || data.message || "Could not generate drill.");
        return;
      }
      onSaveDrillQuestions(data.questions as StudyDrillQuestion[]);
      if (timerEnabled) setSecondsLeft(questionCount * 90);
    } catch {
      setError("Network error while creating practice drill.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (questions.length === 0 && !loading && !error) {
      generateDrill();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syllabus.id]);

  const handleSelectMcq = (q: StudyDrillQuestion, opt: StudyMCQOption) => {
    if (q.isSubmitted) return;
    const next = questions.map((item) =>
      item.id === q.id
        ? {
            ...item,
            userSelectedOptionId: opt.id,
            isSubmitted: true,
            isCorrect: opt.isCorrect,
            scorePct: opt.isCorrect ? 100 : 0,
          }
        : item
    );
    onSaveDrillQuestions(
      next,
      q.subtopicId ? { subtopicId: q.subtopicId, isCorrect: opt.isCorrect } : undefined
    );
  };

  const handleGradeShortAnswer = async (q: StudyDrillQuestion) => {
    const answer = (shortDrafts[q.id] || "").trim();
    if (!answer || gradingId) return;
    setGradingId(q.id);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "grade_drill_short_answer",
          question: q.question,
          expectedFinalAnswer: q.finalAnswer,
          stepByStepSolution: q.stepByStepSolution,
          userAnswer: answer,
          attachments,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      const isCorrect = Boolean(data.isCorrect);
      const next = questions.map((item) =>
        item.id === q.id
          ? {
              ...item,
              userShortAnswer: answer,
              isSubmitted: true,
              isCorrect,
              scorePct: Number(data.scorePct ?? (isCorrect ? 100 : 0)),
              aiFeedback: String(data.feedback || ""),
            }
          : item
      );
      onSaveDrillQuestions(
        next,
        q.subtopicId ? { subtopicId: q.subtopicId, isCorrect } : undefined
      );
    } finally {
      setGradingId(null);
    }
  };

  const submittedList = questions.filter((q) => q.isSubmitted);
  const correctList = submittedList.filter((q) => q.isCorrect);
  const missedQuestions = submittedList.filter((q) => q.isCorrect === false);
  const missedSubtopicIds = Array.from(
    new Set(
      missedQuestions
        .map((q) => q.subtopicId)
        .filter((id): id is string => Boolean(id))
    )
  );

  const fmtTimer = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  return (
    <div className="space-y-4">
      {/* Top Drill Bar */}
      <div className="rounded-2xl border theme-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
            <Target className="h-4 w-4 text-primary" />
            <span>Practice Drill</span>
          </div>

          <div className="inline-flex items-center rounded-lg border border-white/12 bg-black/40 p-0.5 text-[11px]">
            {[5, 8].map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => setQuestionCount(cnt)}
                className={`rounded-md px-2 py-0.5 font-mono transition-colors ${
                  questionCount === cnt
                    ? "bg-primary text-black font-bold"
                    : "text-white/65 hover:text-white"
                }`}
              >
                {cnt}Q
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              const next = !timerEnabled;
              setTimerEnabled(next);
              if (next) setSecondsLeft(questionCount * 90);
            }}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-mono transition-colors ${
              timerEnabled
                ? "border-primary/50 bg-primary/15 text-highlight"
                : "border-white/12 bg-white/5 text-white/65 hover:text-white"
            }`}
          >
            <Timer className="h-3.5 w-3.5" />
            <span>{timerEnabled ? fmtTimer(secondsLeft) : "Timer"}</span>
          </button>

          {submittedList.length > 0 && (
            <span className="rounded-full border border-white/15 bg-black/40 px-2.5 py-0.5 text-[11px] font-mono text-highlight">
              Score: {correctList.length}/{submittedList.length}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {missedQuestions.length > 0 && (
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                generateDrill(
                  missedSubtopicIds.length > 0 ? missedSubtopicIds : undefined
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/50 bg-rose-500/20 px-3 py-1.5 text-xs font-bold text-rose-200 hover:bg-rose-500/30 transition-colors disabled:opacity-50"
            >
              <Flame className="h-3.5 w-3.5 text-rose-400" />
              <span>Drill My Mistakes ({missedQuestions.length})</span>
            </button>
          )}

          {weakSpotIds.length > 0 && missedQuestions.length === 0 && (
            <button
              type="button"
              disabled={loading}
              onClick={() => generateDrill(weakSpotIds)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
            >
              <Flame className="h-3.5 w-3.5 text-amber-400" />
              <span>Drill Weak Spots ({weakSpotIds.length})</span>
            </button>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={() => generateDrill()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-black hover:brightness-110 transition-all disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            <span>New Set</span>
          </button>
        </div>
      </div>

      {loading && questions.length === 0 && (
        <div className="rounded-2xl border theme-panel p-8 text-center space-y-3">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
          <div className="text-sm font-bold text-white">
            Generating Exam-Realistic Problems...
          </div>
        </div>
      )}

      {error && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Drill Question Cards */}
      <div className="space-y-4">
        {questions.map((q, qIdx) => {
          const revealedSteps = revealedStepsByQ[q.id] || 0;
          const totalSteps = q.stepByStepSolution?.length || 0;
          const showFinal = Boolean(showFinalByQ[q.id]);
          const showHint = Boolean(showHintByQ[q.id]);

          return (
            <div
              key={q.id}
              className={`rounded-2xl border p-5 space-y-3.5 transition-colors ${
                q.isSubmitted
                  ? q.isCorrect
                    ? "theme-panel border-emerald-400/35"
                    : "theme-panel border-rose-400/35"
                  : "theme-panel"
              }`}
            >
              {/* Meta */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-mono font-bold text-highlight">
                    Problem {qIdx + 1}
                  </span>
                  {q.subtopicTitle && (
                    <span className="rounded-full border border-white/12 bg-white/5 px-2.5 py-0.5 text-white/75">
                      {q.subtopicTitle}
                    </span>
                  )}
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-mono uppercase ${
                      q.difficulty === "challenge"
                        ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                        : q.difficulty === "exam"
                        ? "border-amber-400/40 bg-amber-500/15 text-amber-200"
                        : "border-sky-400/40 bg-sky-500/15 text-sky-200"
                    }`}
                  >
                    {q.difficulty}
                  </span>
                </div>

                {q.hint && (
                  <button
                    type="button"
                    onClick={() =>
                      setShowHintByQ((p) => ({ ...p, [q.id]: !p[q.id] }))
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-200"
                  >
                    <Lightbulb className="h-3 w-3 text-amber-400" />
                    <span>{showHint ? "Hide Hint" : "Hint"}</span>
                  </button>
                )}
              </div>

              {/* Question Prompt */}
              <div className="text-xs sm:text-sm font-semibold text-white leading-relaxed">
                {renderStudyInline(q.question)}
              </div>

              {showHint && q.hint && (
                <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                  {renderStudyInline(q.hint)}
                </div>
              )}

              {/* MCQ Options */}
              {q.questionType === "mcq" && q.options && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {q.options.map((opt) => {
                    const selected = q.userSelectedOptionId === opt.id;
                    const revealCorrect = q.isSubmitted && opt.isCorrect;
                    const revealWrong = selected && !opt.isCorrect;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(q.isSubmitted)}
                        onClick={() => handleSelectMcq(q, opt)}
                        className={`flex items-start gap-2.5 rounded-xl border p-3 text-left text-xs transition-all ${
                          revealCorrect
                            ? "border-emerald-400/60 bg-emerald-500/15 text-white"
                            : revealWrong
                            ? "border-rose-400/60 bg-rose-500/15 text-white"
                            : "border-white/12 bg-white/[0.03] text-zinc-200 hover:border-primary/50 hover:bg-white/[0.07]"
                        }`}
                      >
                        <span className="font-mono font-bold text-highlight shrink-0">
                          {opt.label}.
                        </span>
                        <span className="flex-1 leading-relaxed">
                          {renderStudyInline(opt.text)}
                        </span>
                        {revealCorrect && (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                        )}
                        {revealWrong && (
                          <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Short Answer / Numeric Problem */}
              {q.questionType === "short_answer" && (
                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={q.isSubmitted ? q.userShortAnswer || "" : shortDrafts[q.id] || ""}
                      disabled={Boolean(q.isSubmitted) || gradingId === q.id}
                      onChange={(e) =>
                        setShortDrafts((p) => ({ ...p, [q.id]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleGradeShortAnswer(q);
                        }
                      }}
                      placeholder="Type your answer or final result..."
                      className="flex-1 rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-xs sm:text-sm text-white placeholder:text-white/35 focus:border-primary focus:outline-none"
                    />
                    {!q.isSubmitted && (
                      <button
                        type="button"
                        disabled={!(shortDrafts[q.id] || "").trim() || gradingId === q.id}
                        onClick={() => handleGradeShortAnswer(q)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black disabled:opacity-40"
                      >
                        {gradingId === q.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Send className="h-3.5 w-3.5" />
                        )}
                        <span>Check</span>
                      </button>
                    )}
                  </div>

                  {q.aiFeedback && (
                    <div
                      className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                        q.isCorrect
                          ? "border-emerald-400/35 bg-emerald-950/30 text-emerald-200"
                          : "border-amber-400/35 bg-amber-950/30 text-amber-200"
                      }`}
                    >
                      <span className="font-bold">
                        {q.scorePct !== undefined ? `${q.scorePct}% — ` : ""}
                      </span>
                      {renderStudyInline(q.aiFeedback)}
                    </div>
                  )}
                </div>
              )}

              {/* Progressive Step-by-Step Solution Stepper */}
              {(totalSteps > 0 || q.finalAnswer) && (
                <div className="pt-2 border-t border-white/10 space-y-2">
                  {revealedSteps > 0 && (
                    <div className="space-y-1.5">
                      {q.stepByStepSolution
                        .slice(0, revealedSteps)
                        .map((step, sIdx) => (
                          <div
                            key={sIdx}
                            className="rounded-xl border border-white/10 bg-black/35 px-3 py-2 text-xs text-zinc-200"
                          >
                            <span className="font-mono font-bold text-primary mr-1.5">
                              Step {sIdx + 1}:
                            </span>
                            {renderStudyInline(step)}
                          </div>
                        ))}
                    </div>
                  )}

                  {showFinal && q.finalAnswer && (
                    <div className="rounded-xl border border-emerald-400/35 bg-emerald-950/25 px-3 py-2 text-xs text-emerald-200">
                      <span className="font-bold mr-1.5">Final Answer:</span>
                      {renderStudyInline(q.finalAnswer)}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {revealedSteps < totalSteps && (
                      <button
                        type="button"
                        onClick={() =>
                          setRevealedStepsByQ((p) => ({
                            ...p,
                            [q.id]: (p[q.id] || 0) + 1,
                          }))
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-highlight hover:bg-primary/20"
                      >
                        <Eye className="h-3 w-3" />
                        <span>
                          Reveal Step {revealedSteps + 1} of {totalSteps}
                        </span>
                      </button>
                    )}
                    {!showFinal && q.finalAnswer && (
                      <button
                        type="button"
                        onClick={() => {
                          setRevealedStepsByQ((p) => ({
                            ...p,
                            [q.id]: totalSteps,
                          }));
                          setShowFinalByQ((p) => ({ ...p, [q.id]: true }));
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/70 hover:text-white"
                      >
                        Show Full Solution
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

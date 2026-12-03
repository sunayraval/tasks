"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AIProvider,
  StudyAttachment,
  StudyDrillQuestion,
  StudyFlashcard,
  StudyMCQOption,
  StudyMistakeEntry,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  Award,
  CheckCircle2,
  ClipboardCheck,
  Flag,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Timer,
  XCircle,
} from "lucide-react";

interface StudyMockExamViewProps {
  syllabus: StudySyllabus;
  attachments: StudyAttachment[];
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onShowToast: (msg: string) => void;
  onRecordMistakes: (
    entries: StudyMistakeEntry[],
    subtopicResults: Array<{ subtopicId: string; isCorrect: boolean }>
  ) => void;
  onAddFlashcards: (cards: StudyFlashcard[]) => void;
}

function getLetterGrade(pct: number): string {
  if (pct >= 93) return "A";
  if (pct >= 90) return "A-";
  if (pct >= 87) return "B+";
  if (pct >= 83) return "B";
  if (pct >= 80) return "B-";
  if (pct >= 77) return "C+";
  if (pct >= 73) return "C";
  if (pct >= 70) return "C-";
  if (pct >= 60) return "D";
  return "F";
}

export const StudyMockExamView: React.FC<StudyMockExamViewProps> = ({
  syllabus,
  attachments,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onShowToast,
  onRecordMistakes,
  onAddFlashcards,
}) => {
  const [preset, setPreset] = useState<"10q" | "15q">("10q");
  const [phase, setPhase] = useState<"setup" | "active" | "submitted">("setup");
  const [loading, setLoading] = useState(false);
  const [questions, setQuestions] = useState<StudyDrillQuestion[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [flaggedIds, setFlaggedIds] = useState<Set<string>>(new Set());
  const [mcqSelections, setMcqSelections] = useState<
    Record<string, StudyMCQOption>
  >({});
  const [shortAnswers, setShortAnswers] = useState<Record<string, string>>({});
  const [secondsLeft, setSecondsLeft] = useState(900);
  const [gradingShort, setGradingShort] = useState(false);
  const [convertedCards, setConvertedCards] = useState(false);

  useEffect(() => {
    if (phase !== "active") return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(t);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(t);
  }, [phase]);

  // Auto-submit when timer hits 0
  useEffect(() => {
    if (phase === "active" && secondsLeft === 0 && questions.length > 0 && !gradingShort) {
      handleSubmitExam();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, phase]);

  const startMockExam = async () => {
    if (loading) return;
    setLoading(true);
    setConvertedCards(false);
    const count = preset === "15q" ? 15 : 10;
    const durationSec = preset === "15q" ? 25 * 60 : 15 * 60;
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_drill",
          syllabus,
          attachments,
          count,
          questionMix: "mcq",
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.questions)) {
        onShowToast(data.error || "Could not build mock exam.");
        return;
      }
      setQuestions(data.questions as StudyDrillQuestion[]);
      setMcqSelections({});
      setShortAnswers({});
      setFlaggedIds(new Set());
      setActiveIdx(0);
      setSecondsLeft(durationSec);
      setPhase("active");
    } catch {
      onShowToast("Network error generating mock exam.");
    } finally {
      setLoading(false);
    }
  };

  const handleSubmitExam = async () => {
    if (gradingShort || questions.length === 0) return;
    setGradingShort(true);
    try {
      const evaluated = await Promise.all(
        questions.map(async (q) => {
          if (q.questionType === "mcq") {
            const picked = mcqSelections[q.id];
            return {
              ...q,
              userSelectedOptionId: picked?.id || null,
              isSubmitted: true,
              isCorrect: Boolean(picked?.isCorrect),
              scorePct: picked?.isCorrect ? 100 : 0,
            };
          }
          const ans = (shortAnswers[q.id] || "").trim();
          if (!ans) {
            return {
              ...q,
              userShortAnswer: "",
              isSubmitted: true,
              isCorrect: false,
              scorePct: 0,
              aiFeedback: "No answer submitted.",
            };
          }
          try {
            const res = await fetch("/api/study", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                mode: "grade_drill_short_answer",
                question: q.question,
                expectedFinalAnswer: q.finalAnswer,
                stepByStepSolution: q.stepByStepSolution,
                userAnswer: ans,
                aiProvider,
                nvidiaModel,
                geminiModel: geminiTier,
                workspaceConfig,
                customApiKey: effectiveApiKey,
              }),
            });
            const data = await res.json();
            return {
              ...q,
              userShortAnswer: ans,
              isSubmitted: true,
              isCorrect: Boolean(data.isCorrect),
              scorePct: Number(data.scorePct ?? (data.isCorrect ? 100 : 0)),
              aiFeedback: String(data.feedback || ""),
            };
          } catch {
            return {
              ...q,
              userShortAnswer: ans,
              isSubmitted: true,
              isCorrect: false,
              scorePct: 0,
            };
          }
        })
      );

      setQuestions(evaluated);
      setPhase("submitted");

      const nowISO = new Date().toISOString();
      const mistakeEntries: StudyMistakeEntry[] = evaluated
        .filter((q) => !q.isCorrect)
        .map((q) => {
          const pickedOpt = q.options?.find(
            (o) => o.id === q.userSelectedOptionId
          );
          const correctOpt = q.options?.find((o) => o.isCorrect);
          return {
            id: `mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            subtopicId: q.subtopicId,
            subtopicTitle: q.subtopicTitle,
            source: "mock_exam" as const,
            question: q.question,
            yourAnswer: pickedOpt
              ? `${pickedOpt.label}. ${pickedOpt.text}`
              : q.userShortAnswer || "(Unanswered)",
            correctAnswer: correctOpt
              ? `${correctOpt.label}. ${correctOpt.text}`
              : q.finalAnswer,
            whyMissed:
              correctOpt?.explanation ||
              q.aiFeedback ||
              q.stepByStepSolution?.[0] ||
              "Review step-by-step solution.",
            createdAt: nowISO,
          };
        });

      const subtopicResults = evaluated
        .filter((q) => Boolean(q.subtopicId))
        .map((q) => ({
          subtopicId: q.subtopicId!,
          isCorrect: Boolean(q.isCorrect),
        }));

      onRecordMistakes(mistakeEntries, subtopicResults);
    } finally {
      setGradingShort(false);
    }
  };

  const correctCount = questions.filter((q) => q.isCorrect).length;
  const pct =
    questions.length > 0
      ? Math.round((correctCount / questions.length) * 100)
      : 0;
  const missedQuestions = questions.filter((q) => !q.isCorrect);

  const topicBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { label: string; correct: number; total: number }
    >();
    for (const q of questions) {
      const label = q.subtopicTitle || "General";
      const curr = map.get(label) || { label, correct: 0, total: 0 };
      curr.total++;
      if (q.isCorrect) curr.correct++;
      map.set(label, curr);
    }
    return Array.from(map.values());
  }, [questions]);

  const handleTurnMissedIntoFlashcards = () => {
    if (missedQuestions.length === 0 || convertedCards) return;
    const newCards: StudyFlashcard[] = missedQuestions.map((q) => {
      const correctOpt = q.options?.find((o) => o.isCorrect);
      return {
        id: `fc-mk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        subtopicId: q.subtopicId,
        tag: q.subtopicTitle || "Mock Exam Review",
        front: q.question,
        back: correctOpt
          ? `${correctOpt.text}\n\nWhy: ${correctOpt.explanation}`
          : q.finalAnswer || q.stepByStepSolution.join(" → "),
        hint: q.hint,
        box: 1,
        reviewCount: 0,
      };
    });
    onAddFlashcards(newCards);
    setConvertedCards(true);
    onShowToast(`Added ${newCards.length} missed questions to Flashcards!`);
  };

  const fmtTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m}:${String(s).padStart(2, "0")}`;
  };

  if (phase === "setup") {
    return (
      <div className="rounded-3xl border theme-panel p-6 sm:p-8 text-center space-y-5 shadow-2xl">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/40 bg-primary/15">
          <ClipboardCheck className="h-6 w-6 text-primary" />
        </div>
        <div className="space-y-1.5 max-w-lg mx-auto">
          <h3 className="text-lg sm:text-xl font-bold text-white">
            Timed Mock Exam Simulator
          </h3>
          <p className="text-xs sm:text-sm text-white/60 leading-relaxed">
            No hints or immediate answers until you submit. Includes a question navigator, flag-for-review, grade report, and 1-click conversion of missed questions into flashcards.
          </p>
        </div>

        <div className="flex items-center justify-center gap-2.5">
          {(
            [
              { id: "10q", label: "10 Questions · 15 min" },
              { id: "15q", label: "15 Questions · 25 min" },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setPreset(opt.id)}
              className={`rounded-xl border px-4 py-2 text-xs font-semibold transition-all ${
                preset === opt.id
                  ? "border-primary bg-primary/20 text-highlight"
                  : "border-white/15 bg-white/5 text-white/70 hover:text-white"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={loading}
          onClick={startMockExam}
          className="inline-flex items-center gap-2 rounded-xl bg-primary px-6 py-2.5 text-xs sm:text-sm font-bold text-black hover:brightness-110 shadow-neon disabled:opacity-50"
        >
          {loading ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Generating Mock Exam...</span>
            </>
          ) : (
            <>
              <Play className="h-4 w-4 fill-current" />
              <span>Start Timed Exam</span>
            </>
          )}
        </button>
      </div>
    );
  }

  if (phase === "submitted") {
    const grade = getLetterGrade(pct);
    return (
      <div className="space-y-4">
        {/* Grade Report Card */}
        <div className="rounded-3xl border theme-panel p-6 space-y-5 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3.5">
              <div
                className={`flex h-14 w-14 items-center justify-center rounded-2xl border text-xl font-extrabold font-mono ${
                  pct >= 80
                    ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-300"
                    : pct >= 65
                    ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                    : "border-rose-400/60 bg-rose-500/20 text-rose-200"
                }`}
              >
                {grade}
              </div>
              <div>
                <div className="text-xs font-mono uppercase tracking-wider text-white/55 flex items-center gap-1.5">
                  <Award className="h-3.5 w-3.5 text-primary" />
                  Mock Exam Grade Report
                </div>
                <div className="text-xl font-bold text-white">
                  {pct}% ({correctCount} / {questions.length} correct)
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {missedQuestions.length > 0 && (
                <button
                  type="button"
                  disabled={convertedCards}
                  onClick={handleTurnMissedIntoFlashcards}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-60"
                >
                  <Layers className="h-3.5 w-3.5" />
                  <span>
                    {convertedCards
                      ? "Missed Questions Saved to Deck!"
                      : `Turn ${missedQuestions.length} Missed into Flashcards`}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setPhase("setup")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/80 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Retake</span>
              </button>
            </div>
          </div>

          {/* Topic Breakdown Bars */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {topicBreakdown.map((tb) => {
              const tPct = Math.round((tb.correct / tb.total) * 100);
              return (
                <div
                  key={tb.label}
                  className="rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white truncate">
                      {tb.label}
                    </span>
                    <span className="font-mono text-highlight shrink-0">
                      {tb.correct}/{tb.total} ({tPct}%)
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${tPct}%`,
                        backgroundColor:
                          tPct >= 80
                            ? "#34d399"
                            : tPct >= 50
                            ? "#fbbf24"
                            : "#fb7185",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Question-by-Question Review */}
        <div className="space-y-3">
          {questions.map((q, idx) => {
            const picked = q.options?.find(
              (o) => o.id === q.userSelectedOptionId
            );
            const right = q.options?.find((o) => o.isCorrect);
            return (
              <div
                key={q.id}
                className={`rounded-2xl border p-4 space-y-2.5 ${
                  q.isCorrect
                    ? "theme-panel border-emerald-400/35"
                    : "theme-panel border-rose-400/40"
                }`}
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-highlight">
                    Question {idx + 1}{" "}
                    {q.subtopicTitle ? `· ${q.subtopicTitle}` : ""}
                  </span>
                  {q.isCorrect ? (
                    <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                      <CheckCircle2 className="h-4 w-4" />
                      Correct
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-300 font-semibold">
                      <XCircle className="h-4 w-4" />
                      Missed
                    </span>
                  )}
                </div>
                <div className="text-xs sm:text-sm font-semibold text-white">
                  {renderStudyInline(q.question)}
                </div>
                <div className="text-xs space-y-1 pt-1">
                  <div className="text-white/70">
                    <span className="font-semibold">Your answer: </span>
                    {picked
                      ? `${picked.label}. ${picked.text}`
                      : q.userShortAnswer || "(Unanswered)"}
                  </div>
                  {!q.isCorrect && right && (
                    <div className="text-emerald-300">
                      <span className="font-semibold">Correct answer: </span>
                      {right.label}. {renderStudyInline(right.text)} —{" "}
                      {renderStudyInline(right.explanation)}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Active Timed Exam View
  const activeQ = questions[activeIdx];
  const answeredCount = questions.filter((q) =>
    q.questionType === "mcq"
      ? Boolean(mcqSelections[q.id])
      : Boolean((shortAnswers[q.id] || "").trim())
  ).length;

  return (
    <div className="space-y-4">
      {/* Top Exam Control Bar */}
      <div className="rounded-2xl border theme-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-mono font-bold ${
              secondsLeft < 120
                ? "border-rose-400/50 bg-rose-500/20 text-rose-200 animate-pulse"
                : "border-primary/40 bg-primary/15 text-highlight"
            }`}
          >
            <Timer className="h-3.5 w-3.5" />
            {fmtTime(secondsLeft)}
          </span>
          <span className="text-xs text-white/65 font-mono">
            {answeredCount}/{questions.length} answered
          </span>
        </div>

        <button
          type="button"
          disabled={gradingShort}
          onClick={handleSubmitExam}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 shadow-neon disabled:opacity-50"
        >
          {gradingShort ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Grading...</span>
            </>
          ) : (
            <>
              <ClipboardCheck className="h-3.5 w-3.5" />
              <span>Submit Exam</span>
            </>
          )}
        </button>
      </div>

      {/* Question Number Grid */}
      <div className="flex flex-wrap gap-1.5 rounded-2xl border theme-panel p-3">
        {questions.map((q, idx) => {
          const isAnswered =
            q.questionType === "mcq"
              ? Boolean(mcqSelections[q.id])
              : Boolean((shortAnswers[q.id] || "").trim());
          const isFlagged = flaggedIds.has(q.id);
          const isCurr = idx === activeIdx;
          return (
            <button
              key={q.id}
              type="button"
              onClick={() => setActiveIdx(idx)}
              className={`relative h-8 w-8 rounded-lg border text-xs font-mono font-bold transition-all ${
                isCurr
                  ? "border-primary bg-primary text-black"
                  : isAnswered
                  ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                  : "border-white/15 bg-black/40 text-white/65 hover:text-white"
              }`}
            >
              {idx + 1}
              {isFlagged && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-400" />
              )}
            </button>
          );
        })}
      </div>

      {/* Current Exam Question */}
      {activeQ && (
        <div className="rounded-3xl border theme-panel p-5 sm:p-6 space-y-4 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-mono font-bold text-primary">
              Question {activeIdx + 1} of {questions.length}
            </span>
            <button
              type="button"
              onClick={() =>
                setFlaggedIds((prev) => {
                  const next = new Set(prev);
                  if (next.has(activeQ.id)) next.delete(activeQ.id);
                  else next.add(activeQ.id);
                  return next;
                })
              }
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                flaggedIds.has(activeQ.id)
                  ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                  : "border-white/15 bg-white/5 text-white/65 hover:text-white"
              }`}
            >
              <Flag className="h-3 w-3" />
              <span>
                {flaggedIds.has(activeQ.id) ? "Flagged" : "Flag for Review"}
              </span>
            </button>
          </div>

          <div className="text-sm sm:text-base font-semibold text-white leading-relaxed">
            {renderStudyInline(activeQ.question)}
          </div>

          {activeQ.questionType === "mcq" && activeQ.options ? (
            <div className="space-y-2">
              {activeQ.options.map((opt) => {
                const selected = mcqSelections[activeQ.id]?.id === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      setMcqSelections((prev) => ({
                        ...prev,
                        [activeQ.id]: opt,
                      }))
                    }
                    className={`w-full flex items-start gap-3 rounded-xl border p-3.5 text-left text-xs sm:text-sm transition-all ${
                      selected
                        ? "border-primary bg-primary/20 text-white"
                        : "border-white/12 bg-white/[0.03] text-zinc-200 hover:border-primary/45"
                    }`}
                  >
                    <span className="font-mono font-bold text-highlight">
                      {opt.label}.
                    </span>
                    <span className="flex-1">
                      {renderStudyInline(opt.text)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : (
            <textarea
              value={shortAnswers[activeQ.id] || ""}
              onChange={(e) =>
                setShortAnswers((prev) => ({
                  ...prev,
                  [activeQ.id]: e.target.value,
                }))
              }
              rows={3}
              placeholder="Write your exam response..."
              className="w-full rounded-xl border border-white/15 bg-black/45 p-3 text-xs sm:text-sm text-white placeholder:text-white/35 focus:border-primary focus:outline-none"
            />
          )}

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              disabled={activeIdx === 0}
              onClick={() => setActiveIdx((i) => Math.max(0, i - 1))}
              className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs font-semibold text-white/75 disabled:opacity-35"
            >
              Previous
            </button>
            {activeIdx < questions.length - 1 ? (
              <button
                type="button"
                onClick={() =>
                  setActiveIdx((i) => Math.min(questions.length - 1, i + 1))
                }
                className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black"
              >
                Next Question
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubmitExam}
                className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-black"
              >
                Finish & Grade Exam
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

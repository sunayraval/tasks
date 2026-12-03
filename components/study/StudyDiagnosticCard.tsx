"use client";

import React, { useEffect, useState } from "react";
import {
  AIProvider,
  StudyDiagnosticQuestion,
  StudyMCQOption,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  CheckCircle2,
  FastForward,
  Loader2,
  Sparkles,
  X,
  XCircle,
} from "lucide-react";

interface StudyDiagnosticCardProps {
  syllabus: StudySyllabus;
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onClose: () => void;
  onApplyDiagnosticResults: (
    passedSubtopicIds: string[],
    missedSubtopicIds: string[]
  ) => void;
}

export const StudyDiagnosticCard: React.FC<StudyDiagnosticCardProps> = ({
  syllabus,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onClose,
  onApplyDiagnosticResults,
}) => {
  const [loading, setLoading] = useState(true);
  const [questions, setQuestions] = useState<StudyDiagnosticQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, StudyMCQOption>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/study", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "generate_diagnostic",
            syllabus,
            aiProvider,
            nvidiaModel,
            geminiModel: geminiTier,
            workspaceConfig,
            customApiKey: effectiveApiKey,
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok || !Array.isArray(data.questions)) {
          setError(data.error || "Could not load diagnostic.");
          return;
        }
        setQuestions(data.questions as StudyDiagnosticQuestion[]);
      } catch {
        if (!cancelled) setError("Network error loading diagnostic.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syllabus.id]);

  const allAnswered =
    questions.length > 0 && questions.every((q) => Boolean(answers[q.id]));

  const handleFinish = () => {
    const passedIds: string[] = [];
    const missedIds: string[] = [];
    for (const q of questions) {
      const picked = answers[q.id];
      if (picked?.isCorrect) {
        passedIds.push(...q.subtopicIds);
      } else {
        missedIds.push(...q.subtopicIds);
      }
    }
    onApplyDiagnosticResults(
      Array.from(new Set(passedIds)),
      Array.from(new Set(missedIds))
    );
  };

  return (
    <div className="rounded-2xl border border-primary/45 theme-panel p-5 shadow-2xl space-y-4">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-3">
        <div className="flex items-center gap-2">
          <FastForward className="h-4 w-4 text-primary" />
          <div>
            <h4 className="text-sm font-bold text-white">
              3-Question Test-Out Diagnostic
            </h4>
            <p className="text-[11px] text-white/55">
              Answer these 3 quick checks — Flo will skip topics you already know and flag weak spots.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-white/50 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {loading ? (
        <div className="py-6 flex items-center justify-center gap-2 text-xs text-white/70">
          <Loader2 className="h-4 w-4 animate-spin text-primary" />
          <span>Generating 3-question diagnostic...</span>
        </div>
      ) : error ? (
        <div className="text-xs text-rose-300">{error}</div>
      ) : (
        <div className="space-y-4">
          {questions.map((q, idx) => {
            const picked = answers[q.id];
            return (
              <div
                key={q.id}
                className="rounded-xl border border-white/10 bg-black/40 p-3.5 space-y-2.5"
              >
                <div className="text-[11px] font-mono text-primary">
                  Q{idx + 1} · {q.moduleTitle}
                </div>
                <div className="text-xs sm:text-sm font-semibold text-white">
                  {renderStudyInline(q.question)}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {q.options.map((opt) => {
                    const isPicked = picked?.id === opt.id;
                    const showRight = picked && opt.isCorrect;
                    const showWrong = isPicked && !opt.isCorrect;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(picked)}
                        onClick={() =>
                          setAnswers((prev) => ({ ...prev, [q.id]: opt }))
                        }
                        className={`flex items-start gap-2 rounded-lg border p-2.5 text-left text-xs transition-colors ${
                          showRight
                            ? "border-emerald-400/60 bg-emerald-500/15 text-white"
                            : showWrong
                            ? "border-rose-400/60 bg-rose-500/15 text-white"
                            : "border-white/12 bg-white/[0.03] text-zinc-200 hover:border-primary/50"
                        }`}
                      >
                        <span className="font-mono font-bold text-highlight">
                          {opt.label}.
                        </span>
                        <span className="flex-1">
                          {renderStudyInline(opt.text)}
                        </span>
                        {showRight && (
                          <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                        )}
                        {showWrong && (
                          <XCircle className="h-4 w-4 text-rose-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-white/15 bg-white/5 px-3.5 py-2 text-xs text-white/75"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!allAnswered}
              onClick={handleFinish}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black disabled:opacity-40"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Apply to My Syllabus</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

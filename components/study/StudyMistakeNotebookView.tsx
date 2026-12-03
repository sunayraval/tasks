"use client";

import React, { useState } from "react";
import {
  StudyFlashcard,
  StudySyllabus,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  AlertTriangle,
  Check,
  Flame,
  Layers,
  Trash2,
} from "lucide-react";

interface StudyMistakeNotebookViewProps {
  syllabus: StudySyllabus;
  onToggleResolved: (mistakeId: string) => void;
  onDeleteMistake: (mistakeId: string) => void;
  onAddFlashcard: (card: StudyFlashcard) => void;
  onDrillWeakSpots: () => void;
  onShowToast: (msg: string) => void;
}

export const StudyMistakeNotebookView: React.FC<
  StudyMistakeNotebookViewProps
> = ({
  syllabus,
  onToggleResolved,
  onDeleteMistake,
  onAddFlashcard,
  onDrillWeakSpots,
  onShowToast,
}) => {
  const [filter, setFilter] = useState<"unresolved" | "all">("unresolved");
  const allMistakes = syllabus.mistakes || [];
  const unresolvedCount = allMistakes.filter((m) => !m.resolved).length;
  const visible =
    filter === "unresolved"
      ? allMistakes.filter((m) => !m.resolved)
      : allMistakes;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border theme-panel p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            <span>Mistake Notebook ({unresolvedCount} active)</span>
          </div>

          <div className="inline-flex items-center rounded-lg border border-white/12 bg-black/40 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setFilter("unresolved")}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                filter === "unresolved"
                  ? "bg-rose-400 text-black font-bold"
                  : "text-white/65 hover:text-white"
              }`}
            >
              Unresolved ({unresolvedCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter("all")}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                filter === "all"
                  ? "bg-primary text-black font-bold"
                  : "text-white/65 hover:text-white"
              }`}
            >
              All ({allMistakes.length})
            </button>
          </div>
        </div>

        {unresolvedCount > 0 && (
          <button
            type="button"
            onClick={onDrillWeakSpots}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-black hover:brightness-110 shadow-neon"
          >
            <Flame className="h-3.5 w-3.5" />
            <span>Drill Weak Spots</span>
          </button>
        )}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border theme-panel p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-white/80">
            {allMistakes.length === 0
              ? "No mistakes logged yet."
              : "All logged mistakes are resolved!"}
          </p>
          <p className="text-xs text-white/50">
            Any missed question from Checkpoints, Practice Drills, Mock Exams, or the Guided Solver is automatically saved here.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {visible.map((m) => (
            <div
              key={m.id}
              className={`rounded-2xl border p-4 space-y-2.5 ${
                m.resolved
                  ? "theme-panel border-emerald-400/25 opacity-70"
                  : "theme-panel border-rose-400/35"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[10.5px]">
                  <span className="rounded-full border border-white/15 bg-white/5 px-2 py-0.5 font-mono uppercase text-highlight">
                    {m.source.replace("_", " ")}
                  </span>
                  {m.subtopicTitle && (
                    <span className="text-white/65 font-medium">
                      {m.subtopicTitle}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onAddFlashcard({
                        id: `fc-mk-${Date.now()}-${Math.random()
                          .toString(36)
                          .slice(2, 6)}`,
                        subtopicId: m.subtopicId,
                        tag: m.subtopicTitle || "Mistake Review",
                        front: m.question,
                        back: `${m.correctAnswer}\n\nWhy: ${m.whyMissed}`,
                        box: 1,
                        reviewCount: 0,
                      });
                      onShowToast("Turned mistake into a Flashcard!");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-primary/15 px-2 py-1 text-[11px] font-semibold text-highlight hover:bg-primary/25"
                  >
                    <Layers className="h-3 w-3" />
                    <span>Flashcard</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onToggleResolved(m.id)}
                    className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors ${
                      m.resolved
                        ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
                        : "border-white/15 bg-white/5 text-white/75 hover:text-white"
                    }`}
                  >
                    <Check className="h-3 w-3" />
                    <span>{m.resolved ? "Resolved" : "Mark Fixed"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteMistake(m.id)}
                    className="rounded-lg p-1 text-white/40 hover:text-rose-400"
                    title="Delete entry"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="text-xs sm:text-sm font-semibold text-white">
                {renderStudyInline(m.question)}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <div className="rounded-xl border border-rose-400/25 bg-rose-950/20 px-3 py-2 text-rose-200">
                  <span className="font-bold">Your Answer: </span>
                  {renderStudyInline(m.yourAnswer)}
                </div>
                <div className="rounded-xl border border-emerald-400/25 bg-emerald-950/20 px-3 py-2 text-emerald-200">
                  <span className="font-bold">Correct: </span>
                  {renderStudyInline(m.correctAnswer)}
                </div>
              </div>

              {m.whyMissed && (
                <div className="text-xs text-white/75 leading-relaxed">
                  <span className="font-semibold text-amber-300">Takeaway: </span>
                  {renderStudyInline(m.whyMissed)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

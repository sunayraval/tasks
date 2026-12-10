"use client";

import React, { useMemo, useState } from "react";
import { Brain, Check, RotateCcw, Trash2, X } from "lucide-react";
import { StudyMistakeItem } from "@/types/taskit";
import { getLocalDateYMD } from "@/utils/myDayUtils";

const SPACED_INTERVALS = [1, 3, 7, 14, 30];

function addDaysYmd(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return getLocalDateYMD(d);
}

interface StudyMistakeVaultProps {
  mistakes: StudyMistakeItem[];
  onUpdateMistakes: (next: StudyMistakeItem[]) => void;
}

export const StudyMistakeVault: React.FC<StudyMistakeVaultProps> = ({
  mistakes,
  onUpdateMistakes,
}) => {
  const [open, setOpen] = useState(false);
  const [revealed, setRevealed] = useState(false);

  const todayYmd = getLocalDateYMD(new Date());
  const dueMistakes = useMemo(
    () =>
      mistakes.filter((m) => !m.nextReviewYmd || m.nextReviewYmd <= todayYmd),
    [mistakes, todayYmd]
  );

  const activeCard = dueMistakes[0] || mistakes[0] || null;

  const handleGrade = (passed: boolean) => {
    if (!activeCard) return;
    const curIdx = SPACED_INTERVALS.indexOf(activeCard.intervalDays);
    const nextInterval = passed
      ? SPACED_INTERVALS[
          Math.min(SPACED_INTERVALS.length - 1, curIdx === -1 ? 1 : curIdx + 1)
        ]
      : 1;
    const updated = mistakes.map((m) =>
      m.id === activeCard.id
        ? {
            ...m,
            intervalDays: nextInterval,
            nextReviewYmd: addDaysYmd(nextInterval),
            reviewCount: (m.reviewCount || 0) + 1,
          }
        : m
    );
    onUpdateMistakes(updated);
    setRevealed(false);
  };

  const handleDelete = (id: string) => {
    onUpdateMistakes(mistakes.filter((m) => m.id !== id));
    setRevealed(false);
  };

  if (mistakes.length === 0) return null;

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          setRevealed(false);
        }}
        className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
          dueMistakes.length > 0
            ? "border-rose-400/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/25"
            : "border-white/12 bg-white/[0.04] text-white/70 hover:bg-white/[0.08]"
        }`}
      >
        <Brain className="w-3.5 h-3.5" />
        <span>
          Mistake Vault ({dueMistakes.length} due · {mistakes.length} saved)
        </span>
      </button>

      {open && activeCard && (
        <div className="rounded-2xl border border-white/12 bg-[#12141b]/95 p-4 space-y-3 text-xs shadow-xl">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-rose-300">
                Spaced Repetition · {activeCard.topic}
              </span>
              <div className="text-[11px] text-white/45 truncate">
                {activeCard.subtopic} · interval {activeCard.intervalDays}d
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleDelete(activeCard.id)}
                className="rounded-lg p-1.5 text-white/40 hover:text-rose-400 hover:bg-rose-500/10"
                title="Remove from vault"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg p-1.5 text-white/45 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-black/35 p-3 space-y-2">
            <p className="text-sm font-medium text-white leading-relaxed">
              {activeCard.question}
            </p>

            {revealed ? (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                <div className="text-emerald-300 font-semibold">
                  Correct: {activeCard.correctAnswer}
                </div>
                {activeCard.explanation && (
                  <p className="text-white/65 leading-relaxed">
                    {activeCard.explanation}
                  </p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setRevealed(true)}
                className="mt-1 rounded-lg bg-white/[0.09] hover:bg-white/[0.16] px-3 py-1.5 text-[11.5px] font-semibold text-white transition-colors"
              >
                Reveal Answer
              </button>
            )}
          </div>

          {revealed && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleGrade(false)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/15 hover:bg-rose-500/25 py-2 font-semibold text-rose-200 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Still shaky (1d)</span>
              </button>
              <button
                type="button"
                onClick={() => handleGrade(true)}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/15 hover:bg-emerald-500/25 py-2 font-semibold text-emerald-200 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Got it! (advance)</span>
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

"use client";

import React, { useState } from "react";
import { CheckCircle2, HelpCircle, RotateCcw, Sparkles, XCircle } from "lucide-react";

export interface MiniRecallPayload {
  question: string;
  options?: string[];
  correctIndex?: number;
  answer?: string;
  explanation?: string;
  hint?: string;
}

interface StudyMiniRecallCardProps {
  payload: MiniRecallPayload;
  renderInline: (text: unknown) => React.ReactNode[];
}

const OPTION_LETTERS = ["A", "B", "C", "D"];

export function parseMiniRecallJson(raw: string): MiniRecallPayload | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  if (!cleaned) return null;

  const tryParse = (str: string): MiniRecallPayload | null => {
    try {
      const obj = JSON.parse(str);
      if (!obj || typeof obj !== "object") return null;
      const question = String(obj.question || obj.q || "").trim();
      if (!question) return null;

      const rawOptions = Array.isArray(obj.options)
        ? obj.options.map((o: unknown) => String(o ?? "").trim()).filter(Boolean)
        : undefined;

      let correctIndex: number | undefined;
      if (typeof obj.correctIndex === "number" && Number.isFinite(obj.correctIndex)) {
        correctIndex = obj.correctIndex;
      } else if (typeof obj.answerIndex === "number" && Number.isFinite(obj.answerIndex)) {
        correctIndex = obj.answerIndex;
      } else if (typeof obj.answer === "number" && Number.isFinite(obj.answer)) {
        correctIndex = obj.answer;
      }

      if (rawOptions && rawOptions.length >= 2) {
        if (
          correctIndex === undefined ||
          correctIndex < 0 ||
          correctIndex >= rawOptions.length
        ) {
          correctIndex = 0;
        }
      }

      return {
        question,
        options: rawOptions && rawOptions.length >= 2 ? rawOptions.slice(0, 4) : undefined,
        correctIndex,
        answer: typeof obj.answer === "string" ? obj.answer.trim() : undefined,
        explanation: String(obj.explanation || obj.explain || "").trim() || undefined,
        hint: String(obj.hint || "").trim() || undefined,
      };
    } catch {
      return null;
    }
  };

  // Attempt 1: direct parse
  const direct = tryParse(cleaned);
  if (direct) return direct;

  // Attempt 2: escape unescaped LaTeX backslashes (e.g. \frac -> \\frac) inside JSON strings
  const fixedBackslashes = cleaned.replace(
    /\\(?!["\\/bfnrtu])/g,
    "\\\\"
  );
  return tryParse(fixedBackslashes);
}

export const StudyMiniRecallCard: React.FC<StudyMiniRecallCardProps> = ({
  payload,
  renderInline,
}) => {
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [typedGuess, setTypedGuess] = useState("");
  const [revealedOpen, setRevealedOpen] = useState(false);

  const hasOptions = Boolean(payload.options && payload.options.length >= 2);
  const isAnswered = hasOptions ? selectedIdx !== null : revealedOpen;
  const isCorrect = hasOptions
    ? selectedIdx !== null && selectedIdx === (payload.correctIndex ?? 0)
    : false;

  const handleReset = () => {
    setSelectedIdx(null);
    setRevealedOpen(false);
    setTypedGuess("");
    setShowHint(false);
  };

  return (
    <div className="my-4 rounded-2xl border border-violet-400/20 bg-violet-500/[0.045] px-4 py-3.5 space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-violet-300/90">
          <Sparkles className="w-3 h-3" />
          <span>Active Recall Check</span>
        </div>
        <div className="flex items-center gap-2">
          {payload.hint && !isAnswered && (
            <button
              type="button"
              onClick={() => setShowHint((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/80 transition-colors"
            >
              <HelpCircle className="w-3 h-3" />
              <span>{showHint ? "Hide hint" : "Hint"}</span>
            </button>
          )}
          {isAnswered && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/80 transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Retry</span>
            </button>
          )}
        </div>
      </div>

      {/* Question */}
      <div className="text-[13.5px] sm:text-[14px] font-medium text-white leading-relaxed">
        {renderInline(payload.question)}
      </div>

      {/* Optional Hint */}
      {showHint && payload.hint && !isAnswered && (
        <div className="rounded-xl border border-amber-400/20 bg-amber-500/[0.06] px-3 py-2 text-xs text-amber-200/90">
          <span className="font-semibold text-amber-300 mr-1">Hint:</span>
          {renderInline(payload.hint)}
        </div>
      )}

      {/* MCQ Options */}
      {hasOptions && payload.options ? (
        <div className="grid grid-cols-1 gap-1.5 pt-0.5">
          {payload.options.map((opt, idx) => {
            const isPicked = selectedIdx === idx;
            const isRightOpt = idx === (payload.correctIndex ?? 0);

            let btnStyle =
              "border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.08] hover:border-white/20 text-zinc-200";
            if (isAnswered) {
              if (isRightOpt) {
                btnStyle =
                  "border-emerald-400/45 bg-emerald-500/[0.14] text-emerald-100";
              } else if (isPicked && !isRightOpt) {
                btnStyle =
                  "border-rose-400/45 bg-rose-500/[0.14] text-rose-100";
              } else {
                btnStyle =
                  "border-white/[0.05] bg-white/[0.015] text-white/45";
              }
            }

            return (
              <button
                key={idx}
                type="button"
                disabled={isAnswered}
                onClick={() => setSelectedIdx(idx)}
                className={`w-full text-left rounded-xl border px-3 py-2 text-[13px] transition-all flex items-start gap-2.5 ${btnStyle}`}
              >
                <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md bg-white/[0.08] text-[10px] font-semibold">
                  {OPTION_LETTERS[idx] || idx + 1}
                </span>
                <span className="flex-1 leading-snug">{renderInline(opt)}</span>
                {isAnswered && isRightOpt && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                )}
                {isAnswered && isPicked && !isRightOpt && (
                  <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                )}
              </button>
            );
          })}
        </div>
      ) : (
        /* Open-ended quick recall */
        <div className="flex items-center gap-2 pt-0.5">
          <input
            type="text"
            value={typedGuess}
            onChange={(e) => setTypedGuess(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") setRevealedOpen(true);
            }}
            placeholder="Think or type your answer…"
            className="flex-1 rounded-xl border border-white/10 bg-black/35 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-violet-400/50"
          />
          {!revealedOpen && (
            <button
              type="button"
              onClick={() => setRevealedOpen(true)}
              className="rounded-xl bg-violet-500/80 hover:bg-violet-500 px-3 py-1.5 text-xs font-semibold text-white transition-colors shrink-0"
            >
              Reveal
            </button>
          )}
        </div>
      )}

      {/* Feedback / Explanation */}
      {isAnswered && (payload.explanation || payload.answer) && (
        <div
          className={`rounded-xl border px-3 py-2 text-xs leading-relaxed ${
            hasOptions
              ? isCorrect
                ? "border-emerald-400/25 bg-emerald-500/[0.08] text-emerald-100/90"
                : "border-rose-400/25 bg-rose-500/[0.08] text-rose-100/90"
              : "border-violet-400/25 bg-violet-500/[0.08] text-zinc-100"
          }`}
        >
          {hasOptions && (
            <span className="font-semibold mr-1.5">
              {isCorrect ? "Spot on!" : "Not quite —"}
            </span>
          )}
          {!hasOptions && payload.answer && (
            <div className="font-semibold text-white mb-1">
              Answer: {renderInline(payload.answer)}
            </div>
          )}
          {payload.explanation && renderInline(payload.explanation)}
        </div>
      )}
    </div>
  );
};

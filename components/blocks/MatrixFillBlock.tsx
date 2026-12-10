"use client";

import React, { useState } from "react";
import { Check, HelpCircle, RotateCcw, Sparkles } from "lucide-react";
import type { MatrixFillBlockConfig } from "@/types/skills";

function parseNumericEntry(raw: string): number | null {
  const cleaned = raw.trim().replace(/\s+/g, "");
  if (!cleaned) return null;
  if (cleaned.includes("/")) {
    const [numStr, denStr] = cleaned.split("/");
    const n = Number(numStr);
    const d = Number(denStr);
    if (!Number.isNaN(n) && !Number.isNaN(d) && d !== 0) return n / d;
    return null;
  }
  const n = Number(cleaned);
  return Number.isNaN(n) ? null : n;
}

export const MatrixFillBlock: React.FC<{
  config: MatrixFillBlockConfig;
  mode: "info" | "question";
}> = ({ config, mode }) => {
  const steps = Array.isArray(config.steps) && config.steps.length > 0 ? config.steps : [];
  const [stepIdx, setStepIdx] = useState(0);
  const [values, setValues] = useState<Record<string, string>>({});
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({});
  const [showHint, setShowHint] = useState(false);

  const step = steps[stepIdx];
  if (!step || !Array.isArray(step.solution) || step.solution.length === 0) {
    return null;
  }

  const numCols = step.solution[0]?.length || 0;
  const isChecked = Boolean(checkedSteps[stepIdx]);

  const cellKey = (r: number, c: number) => `${stepIdx}:${r}:${c}`;

  const isCellCorrect = (r: number, c: number): boolean => {
    const expected = step.solution[r]?.[c];
    const parsed = parseNumericEntry(values[cellKey(r, c)] || "");
    if (parsed === null || typeof expected !== "number") return false;
    return Math.abs(parsed - expected) <= 0.02;
  };

  let blankCount = 0;
  let correctCount = 0;
  step.solution.forEach((row, r) => {
    row.forEach((_, c) => {
      if (step.blanks?.[r]?.[c]) {
        blankCount++;
        if (isCellCorrect(r, c)) correctCount++;
      }
    });
  });

  const allCorrect = blankCount > 0 && correctCount === blankCount;

  const handleRevealStep = () => {
    const next = { ...values };
    step.solution.forEach((row, r) => {
      row.forEach((val, c) => {
        if (step.blanks?.[r]?.[c]) {
          next[cellKey(r, c)] = String(val);
        }
      });
    });
    setValues(next);
    setCheckedSteps((prev) => ({ ...prev, [stepIdx]: true }));
  };

  const handleResetStep = () => {
    const next = { ...values };
    step.solution.forEach((row, r) => {
      row.forEach((_, c) => {
        delete next[cellKey(r, c)];
      });
    });
    setValues(next);
    setCheckedSteps((prev) => ({ ...prev, [stepIdx]: false }));
  };

  return (
    <div className="my-4 rounded-2xl border border-white/[0.10] bg-[#0c0e14]/90 p-4 space-y-3.5 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/35 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-sky-300">
            <Sparkles className="w-2.5 h-2.5" />
            {mode === "question" ? "Fill Matrix" : "Matrix Step"}
          </span>
          <h4 className="text-xs sm:text-sm font-semibold text-white truncate">
            {config.title || "Step-by-Step Matrix"}
          </h4>
        </div>

        {steps.length > 1 && (
          <div className="flex items-center gap-1 rounded-full bg-white/[0.06] p-0.5 text-[10.5px]">
            {steps.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => {
                  setStepIdx(idx);
                  setShowHint(false);
                }}
                className={`rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                  idx === stepIdx
                    ? "bg-white/[0.16] text-white"
                    : "text-white/50 hover:text-white/80"
                }`}
              >
                Step {idx + 1}
              </button>
            ))}
          </div>
        )}
      </div>

      {(config.prompt || step.instruction) && (
        <div className="space-y-0.5 text-xs text-white/75">
          {config.prompt && <p className="text-white/90 font-medium">{config.prompt}</p>}
          <p className="text-white/55">
            <span className="text-sky-300 font-semibold">{step.label}:</span>{" "}
            {step.instruction}
          </p>
        </div>
      )}

      {/* Matrix Grid with Authentic Brackets */}
      <div className="flex justify-center py-2 overflow-x-auto">
        <div className="inline-flex items-stretch px-3 py-2.5 rounded-xl border-l-2 border-r-2 border-white/55 bg-white/[0.025]">
          <div className="space-y-2">
            {step.solution.map((row, r) => (
              <div key={r} className="flex items-center gap-2">
                {row.map((val, c) => {
                  const isBlank = Boolean(step.blanks?.[r]?.[c]) && mode === "question";
                  const showAugDivider =
                    Boolean(config.augmented) && numCols > 1 && c === numCols - 1;
                  const key = cellKey(r, c);
                  const ok = isChecked && isBlank ? isCellCorrect(r, c) : null;

                  return (
                    <React.Fragment key={c}>
                      {showAugDivider && (
                        <div className="h-8 w-[1.5px] border-l border-dashed border-white/30 mx-0.5" />
                      )}
                      {isBlank ? (
                        <input
                          type="text"
                          inputMode="decimal"
                          value={values[key] ?? ""}
                          onChange={(e) => {
                            setValues((prev) => ({ ...prev, [key]: e.target.value }));
                            if (isChecked) {
                              setCheckedSteps((prev) => ({ ...prev, [stepIdx]: false }));
                            }
                          }}
                          placeholder="?"
                          className={`w-12 h-9 rounded-lg border text-center font-mono text-sm font-semibold focus:outline-none transition-colors ${
                            ok === true
                              ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                              : ok === false
                              ? "border-rose-400/70 bg-rose-500/15 text-rose-200"
                              : "border-sky-400/40 bg-black/50 text-white focus:border-sky-400"
                          }`}
                        />
                      ) : (
                        <div className="w-12 h-9 flex items-center justify-center font-mono text-sm font-medium text-white/85">
                          {val}
                        </div>
                      )}
                    </React.Fragment>
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Controls */}
      {mode === "question" && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                setCheckedSteps((prev) => ({ ...prev, [stepIdx]: true }))
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-3.5 py-1.5 text-xs font-semibold text-black hover:brightness-110 transition-all"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Check Matrix</span>
            </button>
            {step.hint && (
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-xs text-white/75"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Hint</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleRevealStep}
              className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-xs text-white/65"
            >
              Reveal
            </button>
            <button
              type="button"
              onClick={handleResetStep}
              className="rounded-xl p-1.5 text-white/45 hover:text-white hover:bg-white/[0.06]"
              title="Reset"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {isChecked && (
            <span
              className={`text-xs font-semibold ${
                allCorrect ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {allCorrect
                ? stepIdx < steps.length - 1
                  ? "Exact match! Ready for next step →"
                  : "All entries correct ✓"
                : `${correctCount}/${blankCount} correct — check red cells`}
            </span>
          )}
        </div>
      )}

      {showHint && step.hint && (
        <p className="rounded-xl border border-sky-400/20 bg-sky-500/10 px-3 py-2 text-xs text-sky-100/90">
          {step.hint}
        </p>
      )}
    </div>
  );
};

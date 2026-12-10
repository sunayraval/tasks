"use client";

import React, { useState } from "react";
import { Check, HelpCircle, RotateCcw, Table2 } from "lucide-react";
import type { StepTableBlockConfig } from "@/types/skills";

function cellsMatch(userVal: string, expected: string): boolean {
  const u = userVal.trim().toLowerCase();
  const e = expected.trim().toLowerCase();
  if (!u) return false;
  if (u === e) return true;
  const uNum = Number(u);
  const eNum = Number(e);
  if (!Number.isNaN(uNum) && !Number.isNaN(eNum)) {
    return Math.abs(uNum - eNum) <= 0.05;
  }
  return false;
}

export const StepTableBlock: React.FC<{
  config: StepTableBlockConfig;
  mode: "info" | "question";
}> = ({ config, mode }) => {
  const [inputs, setInputs] = useState<Record<string, string>>({});
  const [checked, setChecked] = useState(false);
  const [showHint, setShowHint] = useState(false);

  if (!Array.isArray(config.headers) || !Array.isArray(config.rows)) {
    return null;
  }

  let blankCount = 0;
  let correctCount = 0;
  config.rows.forEach((row, r) => {
    row.forEach((cell, c) => {
      if (cell.blank && mode === "question") {
        blankCount++;
        if (cellsMatch(inputs[`${r}:${c}`] || "", cell.value)) {
          correctCount++;
        }
      }
    });
  });

  const handleReveal = () => {
    const next: Record<string, string> = {};
    config.rows.forEach((row, r) => {
      row.forEach((cell, c) => {
        if (cell.blank) next[`${r}:${c}`] = cell.value;
      });
    });
    setInputs(next);
    setChecked(true);
  };

  return (
    <div className="my-4 rounded-2xl border border-white/[0.10] bg-[#0c0e14]/90 p-4 space-y-3 text-white">
      <div className="flex items-center gap-2">
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
          <Table2 className="w-2.5 h-2.5" />
          {mode === "question" ? "Step Table" : "Reference Table"}
        </span>
        <h4 className="text-xs sm:text-sm font-semibold text-white truncate">
          {config.title}
        </h4>
      </div>

      {config.prompt && (
        <p className="text-xs text-white/70">{config.prompt}</p>
      )}

      <div className="overflow-x-auto rounded-xl border border-white/[0.08]">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-white/[0.08] bg-white/[0.04]">
              {config.headers.map((h, i) => (
                <th key={i} className="px-3 py-2 font-semibold text-white/80">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.06]">
            {config.rows.map((row, r) => (
              <tr key={r} className="hover:bg-white/[0.02]">
                {row.map((cell, c) => {
                  const key = `${r}:${c}`;
                  const isBlank = Boolean(cell.blank) && mode === "question";
                  const ok = checked && isBlank ? cellsMatch(inputs[key] || "", cell.value) : null;
                  return (
                    <td key={c} className="px-3 py-2 font-mono text-white/85">
                      {isBlank ? (
                        <input
                          type="text"
                          value={inputs[key] ?? ""}
                          onChange={(e) => {
                            setInputs((prev) => ({ ...prev, [key]: e.target.value }));
                            if (checked) setChecked(false);
                          }}
                          placeholder="?"
                          className={`w-24 rounded-lg border px-2 py-1 text-xs font-mono focus:outline-none ${
                            ok === true
                              ? "border-emerald-400/70 bg-emerald-500/15 text-emerald-200"
                              : ok === false
                              ? "border-rose-400/70 bg-rose-500/15 text-rose-200"
                              : "border-sky-400/40 bg-black/50 text-white focus:border-sky-400"
                          }`}
                        />
                      ) : (
                        cell.value
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {mode === "question" && blankCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setChecked(true)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Check Table</span>
            </button>
            {config.hint && (
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs text-white/70"
              >
                <HelpCircle className="w-3.5 h-3.5" />
                <span>Hint</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleReveal}
              className="rounded-xl border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs text-white/65"
            >
              Reveal
            </button>
            <button
              type="button"
              onClick={() => {
                setInputs({});
                setChecked(false);
              }}
              className="rounded-xl p-1.5 text-white/45 hover:text-white"
              title="Reset"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {checked && (
            <span
              className={`text-xs font-semibold ${
                correctCount === blankCount ? "text-emerald-300" : "text-rose-300"
              }`}
            >
              {correctCount === blankCount
                ? "All steps correct ✓"
                : `${correctCount}/${blankCount} correct`}
            </span>
          )}
        </div>
      )}

      {showHint && config.hint && (
        <p className="rounded-xl border border-emerald-400/20 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100/90">
          {config.hint}
        </p>
      )}
    </div>
  );
};

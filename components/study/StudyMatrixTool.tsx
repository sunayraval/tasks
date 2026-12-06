"use client";

import React, { useMemo, useState } from "react";
import katex from "katex";
import {
  Check,
  Copy,
  Grid3X3,
  Send,
  Sparkles,
  X,
} from "lucide-react";

type MatrixBracket = "bmatrix" | "pmatrix" | "vmatrix" | "augmented";

interface StudyMatrixToolProps {
  open: boolean;
  onClose: () => void;
  onAskFlo?: (latexPrompt: string) => void;
}

function parseRawMatrixInput(raw: string): string[][] | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;

  // Support Python/JS style [[1, 2], [3, 4]]
  if (cleaned.startsWith("[") && cleaned.endsWith("]")) {
    const inner = cleaned.slice(1, -1).trim();
    const rowMatches = inner.match(/\[([^\]]+)\]/g);
    if (rowMatches && rowMatches.length > 0) {
      const parsed = rowMatches.map((r) =>
        r
          .slice(1, -1)
          .split(/[\s,]+/)
          .map((c) => c.trim())
          .filter(Boolean)
      );
      if (parsed.every((r) => r.length > 0)) return parsed;
    }
  }

  // Support semicolon or newline separated rows
  const rowStrings = cleaned
    .split(/[;\n]+/)
    .map((r) => r.trim())
    .filter(Boolean);
  if (rowStrings.length === 0) return null;

  const parsed = rowStrings.map((r) =>
    r
      .replace(/^\[|\]$/g, "")
      .replace(/\|/g, " ")
      .split(/[\s,\t&]+/)
      .map((c) => c.trim())
      .filter(Boolean)
  );
  if (parsed.some((r) => r.length === 0)) return null;

  const maxCols = Math.max(...parsed.map((r) => r.length));
  return parsed.map((r) => {
    const copy = [...r];
    while (copy.length < maxCols) copy.push("0");
    return copy;
  });
}

function toNumericGrid(grid: string[][]): number[][] | null {
  const out: number[][] = [];
  for (const row of grid) {
    const numRow: number[] = [];
    for (const cell of row) {
      const s = cell.trim();
      if (!s) return null;
      if (/^-?\d+(\.\d+)?\/-?\d+(\.\d+)?$/.test(s)) {
        const [a, b] = s.split("/").map(Number);
        if (!Number.isFinite(a) || !Number.isFinite(b) || b === 0) return null;
        numRow.push(a / b);
      } else {
        const v = Number(s);
        if (!Number.isFinite(v)) return null;
        numRow.push(v);
      }
    }
    out.push(numRow);
  }
  return out;
}

function fmtNum(n: number): string {
  if (Math.abs(n) < 1e-10) return "0";
  const rounded = Math.round(n * 1000) / 1000;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function computeRref(mat: number[][]): { result: number[][]; steps: string[] } {
  const m = mat.length;
  const n = mat[0]?.length || 0;
  const A = mat.map((r) => [...r]);
  const steps: string[] = [];
  let lead = 0;

  for (let r = 0; r < m; r++) {
    if (lead >= n) break;
    let i = r;
    while (Math.abs(A[i][lead]) < 1e-10) {
      i++;
      if (i === m) {
        i = r;
        lead++;
        if (lead === n) return { result: A, steps };
      }
    }
    if (i !== r) {
      [A[i], A[r]] = [A[r], A[i]];
      steps.push(`R_${r + 1} \\leftrightarrow R_${i + 1}`);
    }
    const lv = A[r][lead];
    if (Math.abs(lv - 1) > 1e-10 && Math.abs(lv) > 1e-10) {
      A[r] = A[r].map((v) => v / lv);
      steps.push(`R_${r + 1} \\leftarrow \\frac{1}{${fmtNum(lv)}} R_${r + 1}`);
    }
    for (let j = 0; j < m; j++) {
      if (j !== r && Math.abs(A[j][lead]) > 1e-10) {
        const factor = A[j][lead];
        A[j] = A[j].map((v, k) => v - factor * A[r][k]);
        steps.push(
          `R_${j + 1} \\leftarrow R_${j + 1} ${factor > 0 ? "-" : "+"} ${fmtNum(
            Math.abs(factor)
          )} R_${r + 1}`
        );
      }
    }
    lead++;
  }
  return { result: A, steps };
}

function computeDeterminant(mat: number[][]): number | null {
  const n = mat.length;
  if (n === 0 || mat.some((r) => r.length !== n) || n > 5) return null;
  if (n === 1) return mat[0][0];
  if (n === 2) return mat[0][0] * mat[1][1] - mat[0][1] * mat[1][0];
  let det = 0;
  for (let c = 0; c < n; c++) {
    const sub = mat.slice(1).map((r) => r.filter((_, idx) => idx !== c));
    const subDet = computeDeterminant(sub);
    if (subDet === null) return null;
    det += (c % 2 === 0 ? 1 : -1) * mat[0][c] * subDet;
  }
  return det;
}

function buildMatrixLatex(grid: string[][], style: MatrixBracket): string {
  const rows = grid.map((r) => r.map((c) => c.trim() || "0").join(" & ")).join(" \\\\ ");
  if (style === "augmented" && (grid[0]?.length || 0) >= 2) {
    const cols = grid[0].length;
    const spec = `${"c".repeat(cols - 1)}|c`;
    return `\\left[\\begin{array}{${spec}} ${rows} \\end{array}\\right]`;
  }
  const env = style === "augmented" ? "bmatrix" : style;
  return `\\begin{${env}} ${rows} \\end{${env}}`;
}

export const StudyMatrixTool: React.FC<StudyMatrixToolProps> = ({
  open,
  onClose,
  onAskFlo,
}) => {
  const [rows, setRows] = useState(3);
  const [cols, setCols] = useState(3);
  const [bracket, setBracket] = useState<MatrixBracket>("bmatrix");
  const [grid, setGrid] = useState<string[][]>([
    ["1", "2", "3"],
    ["0", "1", "4"],
    ["5", "6", "0"],
  ]);
  const [quickPaste, setQuickPaste] = useState("");
  const [copied, setCopied] = useState(false);
  const [analysisNote, setAnalysisNote] = useState<{
    title: string;
    latex: string;
    steps?: string[];
  } | null>(null);

  const resizeGrid = (nextR: number, nextC: number) => {
    const clampedR = Math.max(1, Math.min(5, nextR));
    const clampedC = Math.max(1, Math.min(5, nextC));
    setRows(clampedR);
    setCols(clampedC);
    setGrid((prev) =>
      Array.from({ length: clampedR }, (_, r) =>
        Array.from({ length: clampedC }, (_, c) => prev[r]?.[c] ?? "0")
      )
    );
    setAnalysisNote(null);
  };

  const latex = useMemo(() => buildMatrixLatex(grid, bracket), [grid, bracket]);

  const previewHtml = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return latex;
    }
  }, [latex]);

  const analysisHtml = useMemo(() => {
    if (!analysisNote) return "";
    try {
      return katex.renderToString(analysisNote.latex, {
        displayMode: true,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return analysisNote.latex;
    }
  }, [analysisNote]);

  if (!open) return null;

  const handleApplyPaste = () => {
    const parsed = parseRawMatrixInput(quickPaste);
    if (!parsed) return;
    const r = Math.min(5, parsed.length);
    const c = Math.min(5, parsed[0]?.length || 1);
    setRows(r);
    setCols(c);
    setGrid(parsed.slice(0, r).map((row) => row.slice(0, c)));
    setAnalysisNote(null);
  };

  const handleCopyLatex = async () => {
    try {
      await navigator.clipboard.writeText(`$$\n${latex}\n$$`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  };

  const handleRref = () => {
    const num = toNumericGrid(grid);
    if (!num) {
      setAnalysisNote({
        title: "RREF requires numeric entries",
        latex: "\\text{Use numbers or fractions like } 1/2",
      });
      return;
    }
    const { result, steps } = computeRref(num);
    const rrefGrid = result.map((r) => r.map(fmtNum));
    setAnalysisNote({
      title: "Reduced Row Echelon Form (RREF)",
      latex: buildMatrixLatex(rrefGrid, bracket),
      steps: steps.slice(0, 8),
    });
  };

  const handleTranspose = () => {
    const tGrid = Array.from({ length: cols }, (_, c) =>
      Array.from({ length: rows }, (_, r) => grid[r]?.[c] ?? "0")
    );
    setAnalysisNote({
      title: "Transpose (A^T)",
      latex: buildMatrixLatex(tGrid, bracket === "augmented" ? "bmatrix" : bracket),
    });
  };

  const handleDeterminant = () => {
    const num = toNumericGrid(grid);
    if (!num || rows !== cols) {
      setAnalysisNote({
        title: "Determinant requires a square numeric matrix",
        latex: "\\det(A) \\text{ undefined for } " + `${rows}\\times${cols}`,
      });
      return;
    }
    const det = computeDeterminant(num);
    setAnalysisNote({
      title: "Determinant",
      latex: `\\det(A) = ${det !== null ? fmtNum(det) : "\\text{N/A}"}`,
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="w-full max-w-2xl rounded-3xl border border-white/[0.12] bg-[#0e1016]/95 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 border border-primary/35">
              <Grid3X3 className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                Linear Algebra Matrix Tool
              </h3>
              <p className="text-xs text-white/50">
                Format matrices cleanly in LaTeX, compute RREF/det, or send to Flo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-white/50 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Paste Row */}
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={quickPaste}
            onChange={(e) => setQuickPaste(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleApplyPaste();
            }}
            placeholder="Quick paste: e.g. 1 2 3; 4 5 6  or  [[1,2],[3,4]]"
            className="flex-1 min-w-[220px] rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2 text-xs text-white placeholder:text-white/35 focus:border-primary/50 focus:outline-none"
          />
          <button
            type="button"
            onClick={handleApplyPaste}
            className="rounded-xl border border-white/12 bg-white/[0.05] px-3.5 py-2 text-xs font-medium text-white hover:bg-white/10 transition-colors"
          >
            Parse Matrix
          </button>
        </div>

        {/* Dimensions & Bracket Style */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-white/70">
            <span>Rows</span>
            <select
              value={rows}
              onChange={(e) => resizeGrid(Number(e.target.value), cols)}
              className="rounded-lg border border-white/12 bg-black/50 px-2 py-1 text-xs text-white"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <span>× Cols</span>
            <select
              value={cols}
              onChange={(e) => resizeGrid(rows, Number(e.target.value))}
              className="rounded-lg border border-white/12 bg-black/50 px-2 py-1 text-xs text-white"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1">
            {(
              [
                { id: "bmatrix", label: "[ A ]" },
                { id: "pmatrix", label: "( A )" },
                { id: "vmatrix", label: "| A |" },
                { id: "augmented", label: "[ A | b ]" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBracket(opt.id)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-mono transition-colors ${
                  bracket === opt.id
                    ? "bg-primary text-black font-semibold"
                    : "text-white/60 hover:text-white"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Editable Grid */}
        <div className="flex justify-center overflow-x-auto py-1">
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(52px, 68px))` }}
          >
            {grid.map((row, rIdx) =>
              row.map((val, cIdx) => (
                <input
                  key={`${rIdx}-${cIdx}`}
                  type="text"
                  value={val}
                  onChange={(e) => {
                    const nextVal = e.target.value;
                    setGrid((prev) =>
                      prev.map((r, ri) =>
                        ri === rIdx
                          ? r.map((c, ci) => (ci === cIdx ? nextVal : c))
                          : r
                      )
                    );
                    setAnalysisNote(null);
                  }}
                  className={`rounded-xl border bg-white/[0.04] px-2 py-2 text-center font-mono text-xs text-white focus:border-primary focus:outline-none ${
                    bracket === "augmented" && cIdx === cols - 1
                      ? "border-primary/40"
                      : "border-white/12"
                  }`}
                />
              ))
            )}
          </div>
        </div>

        {/* Live KaTeX Preview */}
        <div
          className="overflow-x-auto rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-4 text-center text-highlight"
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />

        {/* Quick Linear Algebra Operations */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRref}
              className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/85 hover:border-primary/45 hover:text-white transition-colors"
            >
              Compute RREF
            </button>
            <button
              type="button"
              onClick={handleTranspose}
              className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/85 hover:border-primary/45 hover:text-white transition-colors"
            >
              Transpose
            </button>
            <button
              type="button"
              onClick={handleDeterminant}
              className="rounded-xl border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/85 hover:border-primary/45 hover:text-white transition-colors"
            >
              Determinant
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyLatex}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white hover:bg-white/10 transition-colors"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span>Copied LaTeX</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-primary" />
                  <span>Copy LaTeX</span>
                </>
              )}
            </button>

            {onAskFlo && (
              <button
                type="button"
                onClick={() => {
                  onAskFlo(
                    `Help me analyze and solve with this matrix:\n$$\n${latex}\n$$`
                  );
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-semibold text-black hover:brightness-110 transition-all"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Ask Flo</span>
                <Send className="h-3 w-3" />
              </button>
            )}
          </div>
        </div>

        {/* Computed Output */}
        {analysisNote && (
          <div className="rounded-2xl border border-primary/25 bg-primary/[0.05] p-4 space-y-2.5">
            <div className="text-xs font-semibold text-highlight">
              {analysisNote.title}
            </div>
            <div
              className="overflow-x-auto text-center text-white"
              dangerouslySetInnerHTML={{ __html: analysisHtml }}
            />
            {analysisNote.steps && analysisNote.steps.length > 0 && (
              <div className="pt-2 border-t border-white/10 space-y-1">
                <div className="text-[11px] font-mono uppercase tracking-wider text-white/50">
                  Row Operations
                </div>
                <div className="flex flex-wrap gap-2">
                  {analysisNote.steps.map((st, idx) => (
                    <span
                      key={idx}
                      className="rounded-lg bg-black/40 border border-white/10 px-2.5 py-1 text-xs text-zinc-200"
                      dangerouslySetInnerHTML={{
                        __html: katex.renderToString(st, {
                          displayMode: false,
                          throwOnError: false,
                        }),
                      }}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

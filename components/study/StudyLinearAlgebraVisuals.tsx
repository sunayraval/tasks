"use client";

import React, { useMemo, useState } from "react";
import type {
  StudyLinearTransformConfig,
  StudyRowReductionConfig,
  StudySpanSubspaceConfig,
} from "@/types/study";
import { ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";

// =============================================================================
// Helper: Clean fraction / number display for Linear Algebra
// =============================================================================
function formatCleanNum(val: number): string {
  if (Math.abs(val) < 1e-9) return "0";
  const rounded = Math.round(val * 1000) / 1000;
  if (Math.abs(rounded - Math.round(rounded)) < 1e-6) {
    return String(Math.round(rounded));
  }
  for (let den = 2; den <= 12; den++) {
    const num = Math.round(val * den);
    if (Math.abs(val - num / den) < 1e-4) {
      return `${num}/${den}`;
    }
  }
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

// =============================================================================
// 1. INTERACTIVE 2x2 LINEAR TRANSFORMATION PLAYGROUND
// =============================================================================
const TRANSFORM_PRESETS: Array<{
  label: string;
  matrix: [[number, number], [number, number]];
}> = [
  { label: "Stretch", matrix: [[2, 0], [0, 1.5]] },
  { label: "Shear", matrix: [[1, 1], [0, 1]] },
  { label: "Rotate 90°", matrix: [[0, -1], [1, 0]] },
  { label: "Squash (det=0)", matrix: [[2, 1], [2, 1]] },
  { label: "Reflect", matrix: [[1, 0], [0, -1]] },
];

export const LinearTransformPlayground: React.FC<{
  config: StudyLinearTransformConfig;
}> = ({ config }) => {
  const [mat, setMat] = useState<[[number, number], [number, number]]>(
    config.matrix
  );
  const [vec, setVec] = useState<[number, number]>(config.vector || [1, 1]);

  const [[a, b], [c, d]] = mat;
  const det = a * d - b * c;
  const trace = a + d;
  const disc = trace * trace - 4 * det;
  const realEigens =
    disc >= -1e-9
      ? [
          (trace + Math.sqrt(Math.max(0, disc))) / 2,
          (trace - Math.sqrt(Math.max(0, disc))) / 2,
        ]
      : null;

  const av: [number, number] = [a * vec[0] + b * vec[1], c * vec[0] + d * vec[1]];

  const W = 360;
  const H = 260;
  const cx = W / 2;
  const cy = H / 2;
  const scale = 32;
  const toSvg = (x: number, y: number): [number, number] => [
    cx + x * scale,
    cy - y * scale,
  ];
  const tx = (x: number, y: number): [number, number] =>
    toSvg(a * x + b * y, c * x + d * y);

  const gridRange = [-3, -2, -1, 0, 1, 2, 3];

  const [oX, oY] = toSvg(0, 0);
  const [iX, iY] = toSvg(a, c);
  const [jX, jY] = toSvg(b, d);
  const [ijX, ijY] = toSvg(a + b, c + d);
  const [vX, vY] = toSvg(vec[0], vec[1]);
  const [avX, avY] = toSvg(av[0], av[1]);

  const updateCell = (r: 0 | 1, col: 0 | 1, raw: string) => {
    const n = parseFloat(raw);
    if (!Number.isFinite(n)) return;
    setMat((prev) => {
      const next: [[number, number], [number, number]] = [
        [...prev[0]] as [number, number],
        [...prev[1]] as [number, number],
      ];
      next[r][col] = Math.max(-4, Math.min(4, n));
      return next;
    });
  };

  const intuitionNote =
    Math.abs(det) < 1e-6
      ? "det = 0: Space collapses onto a 1D line (or point) — matrix is NOT invertible."
      : det < 0
        ? `det = ${formatCleanNum(det)}: Flips orientation and scales area by ${formatCleanNum(Math.abs(det))}×.`
        : `det = ${formatCleanNum(det)}: Preserves orientation and scales area by ${formatCleanNum(det)}×.`;

  return (
    <div className="space-y-3">
      {/* Presets */}
      <div className="flex flex-wrap items-center gap-1.5">
        {TRANSFORM_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            onClick={() => setMat(p.matrix)}
            className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-white/70 hover:text-white hover:border-primary/40 transition-colors"
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setMat(config.matrix);
            setVec(config.vector || [1, 1]);
          }}
          className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-white/45 hover:text-white transition-colors"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_205px] gap-4 items-center">
        {/* Interactive 2D Grid SVG */}
        <div className="rounded-xl border border-white/[0.08] bg-[#07090e] overflow-hidden">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto block select-none"
          >
            {/* Original faint grid */}
            {gridRange.map((g) => {
              const [x1, y1] = toSvg(g, -4);
              const [x2, y2] = toSvg(g, 4);
              const [hx1, hy1] = toSvg(-6, g);
              const [hx2, hy2] = toSvg(6, g);
              return (
                <g key={`orig-${g}`} opacity={g === 0 ? 0.28 : 0.1}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#94a3b8" strokeWidth={g === 0 ? 1.2 : 0.7} />
                  <line x1={hx1} y1={hy1} x2={hx2} y2={hy2} stroke="#94a3b8" strokeWidth={g === 0 ? 1.2 : 0.7} />
                </g>
              );
            })}

            {/* Transformed grid lines */}
            {gridRange.map((g) => {
              const [x1, y1] = tx(g, -4);
              const [x2, y2] = tx(g, 4);
              const [hx1, hy1] = tx(-4, g);
              const [hx2, hy2] = tx(4, g);
              return (
                <g key={`tx-${g}`} opacity={g === 0 ? 0.55 : 0.22}>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#38bdf8" strokeWidth={g === 0 ? 1.3 : 0.8} />
                  <line x1={hx1} y1={hy1} x2={hx2} y2={hy2} stroke="#38bdf8" strokeWidth={g === 0 ? 1.3 : 0.8} />
                </g>
              );
            })}

            {/* Unit square area parallelogram */}
            <polygon
              points={`${oX},${oY} ${iX},${iY} ${ijX},${ijY} ${jX},${jY}`}
              fill={Math.abs(det) < 1e-6 ? "rgba(244,63,94,0.22)" : "rgba(56,189,248,0.16)"}
              stroke={Math.abs(det) < 1e-6 ? "#f43f5e" : "#38bdf8"}
              strokeWidth="1"
              strokeDasharray="3 2"
            />

            {/* Basis vector i-hat (first column) */}
            <line x1={oX} y1={oY} x2={iX} y2={iY} stroke="#34d399" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx={iX} cy={iY} r="3.5" fill="#34d399" />
            <text x={iX + 6} y={iY - 5} fill="#34d399" fontSize="10" fontFamily="monospace">
              î({formatCleanNum(a)},{formatCleanNum(c)})
            </text>

            {/* Basis vector j-hat (second column) */}
            <line x1={oX} y1={oY} x2={jX} y2={jY} stroke="#facc15" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx={jX} cy={jY} r="3.5" fill="#facc15" />
            <text x={jX + 6} y={jY - 5} fill="#facc15" fontSize="10" fontFamily="monospace">
              ĵ({formatCleanNum(b)},{formatCleanNum(d)})
            </text>

            {/* Input vector v (dashed) */}
            <line x1={oX} y1={oY} x2={vX} y2={vY} stroke="#e2e8f0" strokeWidth="1.5" strokeDasharray="4 3" opacity="0.65" />
            <circle cx={vX} cy={vY} r="2.8" fill="#e2e8f0" opacity="0.7" />
            <text x={vX + 5} y={vY + 12} fill="#cbd5e1" fontSize="9.5" fontFamily="monospace">
              v
            </text>

            {/* Output vector Av */}
            <line x1={oX} y1={oY} x2={avX} y2={avY} stroke="#f472b6" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx={avX} cy={avY} r="4" fill="#f472b6" />
            <text x={avX + 6} y={avY + 4} fill="#f9a8d4" fontSize="10" fontFamily="monospace" fontWeight="bold">
              Av({formatCleanNum(av[0])},{formatCleanNum(av[1])})
            </text>

            {/* Origin */}
            <circle cx={oX} cy={oY} r="3" fill="#ffffff" />
          </svg>
        </div>

        {/* Matrix Controls & Live Telemetry */}
        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 space-y-2">
            <div className="text-[11px] font-medium text-white/55">
              Matrix A (columns = where î, ĵ land)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                step="0.5"
                value={a}
                onChange={(e) => updateCell(0, 0, e.target.value)}
                aria-label="a11"
                className="w-full rounded-lg border border-emerald-400/30 bg-black/50 px-2 py-1 text-center font-mono text-emerald-200 focus:border-emerald-400 focus:outline-none"
              />
              <input
                type="number"
                step="0.5"
                value={b}
                onChange={(e) => updateCell(0, 1, e.target.value)}
                aria-label="a12"
                className="w-full rounded-lg border border-amber-400/30 bg-black/50 px-2 py-1 text-center font-mono text-amber-200 focus:border-amber-400 focus:outline-none"
              />
              <input
                type="number"
                step="0.5"
                value={c}
                onChange={(e) => updateCell(1, 0, e.target.value)}
                aria-label="a21"
                className="w-full rounded-lg border border-emerald-400/30 bg-black/50 px-2 py-1 text-center font-mono text-emerald-200 focus:border-emerald-400 focus:outline-none"
              />
              <input
                type="number"
                step="0.5"
                value={d}
                onChange={(e) => updateCell(1, 1, e.target.value)}
                aria-label="a22"
                className="w-full rounded-lg border border-amber-400/30 bg-black/50 px-2 py-1 text-center font-mono text-amber-200 focus:border-amber-400 focus:outline-none"
              />
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 space-y-1.5 font-mono text-[11px]">
            <div className="flex justify-between">
              <span className="text-white/50">det(A)</span>
              <span className={Math.abs(det) < 1e-6 ? "text-rose-300 font-semibold" : "text-sky-300 font-semibold"}>
                {formatCleanNum(det)}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/50">λ (real)</span>
              <span className="text-white/85">
                {realEigens
                  ? `${formatCleanNum(realEigens[0])}, ${formatCleanNum(realEigens[1])}`
                  : "complex (rotation)"}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-white/50">Av</span>
              <span className="text-pink-300">
                [{formatCleanNum(av[0])}, {formatCleanNum(av[1])}]
              </span>
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-white/60">
            {intuitionNote}
          </p>
        </div>
      </div>
    </div>
  );
};

// =============================================================================
// 2. INTERACTIVE SPAN & SUBSPACE EXPLORER
// =============================================================================
type SubspacePresetKey =
  | "subspace_line"
  | "shifted_line"
  | "quadrant"
  | "span_2d"
  | "collinear";

const SUBSPACE_PRESETS: Record<
  SubspacePresetKey,
  {
    label: string;
    v1: [number, number];
    v2: [number, number];
    hasOrigin: boolean;
    closedAdd: boolean;
    closedScalar: boolean;
    note: string;
  }
> = {
  subspace_line: {
    label: "x + y = 0 (Valid)",
    v1: [1, -1],
    v2: [-1, 1],
    hasOrigin: true,
    closedAdd: true,
    closedScalar: true,
    note: "Passes through (0,0), adding any two points on the line stays on the line, and scaling by any negative or positive number stays on the line.",
  },
  shifted_line: {
    label: "x + y = 2 (Shifted)",
    v1: [2, 0],
    v2: [0, 2],
    hasOrigin: false,
    closedAdd: false,
    closedScalar: false,
    note: "NOT a subspace: misses the origin (0,0) because 0 + 0 ≠ 2.",
  },
  quadrant: {
    label: "x≥0, y≥0 (Quadrant)",
    v1: [2, 1],
    v2: [1, 2],
    hasOrigin: true,
    closedAdd: true,
    closedScalar: false,
    note: "NOT a subspace: contains (0,0) and is closed under addition, but multiplying by c = -1 flips vectors outside the first quadrant!",
  },
  span_2d: {
    label: "Independent (Span = ℝ²)",
    v1: [2, 1],
    v2: [-1, 2],
    hasOrigin: true,
    closedAdd: true,
    closedScalar: true,
    note: "v₁ and v₂ point in different directions, so c₁v₁ + c₂v₂ can reach EVERY point in ℝ².",
  },
  collinear: {
    label: "Dependent (1D Line)",
    v1: [2, 1],
    v2: [-2, -1],
    hasOrigin: true,
    closedAdd: true,
    closedScalar: true,
    note: "v₂ = -1·v₁ is redundant! Their span collapses to a single 1D line through the origin.",
  },
};

export const SpanSubspacePlayground: React.FC<{
  config: StudySpanSubspaceConfig;
}> = ({ config }) => {
  const [preset, setPreset] = useState<SubspacePresetKey>(
    config.preset || "subspace_line"
  );
  const [c1, setC1] = useState<number>(1);
  const [c2, setC2] = useState<number>(0.5);

  const active = SUBSPACE_PRESETS[preset];
  const v1 = active.v1;
  const v2 = active.v2;
  const combo: [number, number] = [
    c1 * v1[0] + c2 * v2[0],
    c1 * v1[1] + c2 * v2[1],
  ];

  const W = 360;
  const H = 250;
  const cx = W / 2;
  const cy = H / 2;
  const scale = 30;
  const toSvg = (x: number, y: number): [number, number] => [
    cx + x * scale,
    cy - y * scale,
  ];
  const [oX, oY] = toSvg(0, 0);
  const [v1X, v1Y] = toSvg(v1[0], v1[1]);
  const [v2X, v2Y] = toSvg(v2[0], v2[1]);
  const [combX, combY] = toSvg(combo[0], combo[1]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(SUBSPACE_PRESETS) as SubspacePresetKey[]).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => {
              setPreset(key);
              setC1(1);
              setC2(key === "quadrant" ? -1 : 0.5);
            }}
            className={`rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
              preset === key
                ? "border-primary/50 bg-primary/15 text-highlight font-medium"
                : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white"
            }`}
          >
            {SUBSPACE_PRESETS[key].label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_215px] gap-4 items-center">
        <div className="rounded-xl border border-white/[0.08] bg-[#07090e] overflow-hidden">
          <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block select-none">
            {/* Axes */}
            <line x1={0} y1={cy} x2={W} y2={cy} stroke="#94a3b8" strokeOpacity="0.25" strokeWidth="1" />
            <line x1={cx} y1={0} x2={cx} y2={H} stroke="#94a3b8" strokeOpacity="0.25" strokeWidth="1" />

            {/* Region visualization per preset */}
            {preset === "quadrant" && (
              <rect
                x={cx}
                y={0}
                width={W - cx}
                height={cy}
                fill="rgba(56,189,248,0.14)"
              />
            )}
            {preset === "span_2d" && (
              <rect
                x={0}
                y={0}
                width={W}
                height={H}
                fill="rgba(52,211,153,0.06)"
              />
            )}
            {preset === "subspace_line" && (
              <line
                x1={toSvg(-5, 5)[0]}
                y1={toSvg(-5, 5)[1]}
                x2={toSvg(5, -5)[0]}
                y2={toSvg(5, -5)[1]}
                stroke="#34d399"
                strokeWidth="2.5"
                strokeOpacity="0.55"
              />
            )}
            {preset === "shifted_line" && (
              <line
                x1={toSvg(-4, 6)[0]}
                y1={toSvg(-4, 6)[1]}
                x2={toSvg(6, -4)[0]}
                y2={toSvg(6, -4)[1]}
                stroke="#f43f5e"
                strokeWidth="2.5"
                strokeOpacity="0.7"
              />
            )}
            {preset === "collinear" && (
              <line
                x1={toSvg(-6, -3)[0]}
                y1={toSvg(-6, -3)[1]}
                x2={toSvg(6, 3)[0]}
                y2={toSvg(6, 3)[1]}
                stroke="#38bdf8"
                strokeWidth="2.5"
                strokeOpacity="0.55"
              />
            )}

            {/* Vectors v1 and v2 */}
            <line x1={oX} y1={oY} x2={v1X} y2={v1Y} stroke="#38bdf8" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx={v1X} cy={v1Y} r="3.5" fill="#38bdf8" />
            <text x={v1X + 5} y={v1Y - 5} fill="#7dd3fc" fontSize="10" fontFamily="monospace">
              v₁
            </text>

            <line x1={oX} y1={oY} x2={v2X} y2={v2Y} stroke="#facc15" strokeWidth="2.2" strokeLinecap="round" />
            <circle cx={v2X} cy={v2Y} r="3.5" fill="#facc15" />
            <text x={v2X + 5} y={v2Y - 5} fill="#fde047" fontSize="10" fontFamily="monospace">
              v₂
            </text>

            {/* Linear combination c1*v1 + c2*v2 */}
            <line x1={oX} y1={oY} x2={combX} y2={combY} stroke="#f472b6" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx={combX} cy={combY} r="4.2" fill="#f472b6" />
            <text x={combX + 6} y={combY + 4} fill="#f9a8d4" fontSize="10" fontFamily="monospace" fontWeight="bold">
              ({formatCleanNum(combo[0])},{formatCleanNum(combo[1])})
            </text>

            {/* Origin highlight */}
            <circle
              cx={oX}
              cy={oY}
              r="4"
              fill={active.hasOrigin ? "#34d399" : "#f43f5e"}
              stroke="#07090e"
              strokeWidth="1.5"
            />
          </svg>
        </div>

        <div className="space-y-3 text-xs">
          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3 space-y-2.5">
            <label className="block space-y-1">
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-sky-300">c₁</span>
                <span className="text-white/80">{formatCleanNum(c1)}</span>
              </div>
              <input
                type="range"
                min="-2"
                max="2"
                step="0.25"
                value={c1}
                onChange={(e) => setC1(parseFloat(e.target.value))}
                className="w-full accent-sky-400"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between font-mono text-[11px]">
                <span className="text-amber-300">c₂</span>
                <span className="text-white/80">{formatCleanNum(c2)}</span>
              </div>
              <input
                type="range"
                min="-2"
                max="2"
                step="0.25"
                value={c2}
                onChange={(e) => setC2(parseFloat(e.target.value))}
                className="w-full accent-amber-400"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5 text-[10.5px]">
            <span
              className={`rounded-md px-2 py-0.5 border ${
                active.hasOrigin
                  ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-400/30 bg-rose-500/10 text-rose-200"
              }`}
            >
              {active.hasOrigin ? "✓" : "✗"} Contains 0
            </span>
            <span
              className={`rounded-md px-2 py-0.5 border ${
                active.closedAdd
                  ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-400/30 bg-rose-500/10 text-rose-200"
              }`}
            >
              {active.closedAdd ? "✓" : "✗"} Closed +
            </span>
            <span
              className={`rounded-md px-2 py-0.5 border ${
                active.closedScalar
                  ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                  : "border-rose-400/30 bg-rose-500/10 text-rose-200"
              }`}
            >
              {active.closedScalar ? "✓" : "✗"} Closed c·v
            </span>
          </div>

          <p className="text-[11px] leading-relaxed text-white/60">
            {active.note}
          </p>
        </div>
      </div>
    </div>
  );
};

// =============================================================================
// 3. STEP-BY-STEP ROW REDUCTION (RREF) STEPPER
// =============================================================================
interface ComputedRrefStep {
  operation: string;
  explanation: string;
  matrix: number[][];
  highlightRow?: number;
  pivot?: [number, number];
}

function computeRrefSteps(initial: number[][]): ComputedRrefStep[] {
  const m = initial.map((r) => [...r]);
  const rows = m.length;
  const cols = m[0]?.length || 0;
  const steps: ComputedRrefStep[] = [
    {
      operation: "Start",
      explanation: "Initial matrix before row operations.",
      matrix: m.map((r) => [...r]),
    },
  ];

  let lead = 0;
  for (let r = 0; r < rows && lead < cols; r++) {
    let i = r;
    while (i < rows && Math.abs(m[i][lead]) < 1e-9) {
      i++;
    }
    if (i === rows) {
      lead++;
      r--;
      continue;
    }

    if (i !== r) {
      [m[i], m[r]] = [m[r], m[i]];
      steps.push({
        operation: `R${r + 1} ↔ R${i + 1}`,
        explanation: `Swap rows ${r + 1} and ${i + 1} to bring a non-zero pivot into position (${r + 1},${lead + 1}).`,
        matrix: m.map((row) => [...row]),
        highlightRow: r,
        pivot: [r, lead],
      });
    }

    const lv = m[r][lead];
    if (Math.abs(lv - 1) > 1e-9) {
      for (let j = 0; j < cols; j++) {
        m[r][j] = m[r][j] / lv;
      }
      steps.push({
        operation: `R${r + 1} ← (${formatCleanNum(1 / lv)})·R${r + 1}`,
        explanation: `Scale row ${r + 1} so the pivot becomes 1.`,
        matrix: m.map((row) => [...row]),
        highlightRow: r,
        pivot: [r, lead],
      });
    }

    for (let k = 0; k < rows; k++) {
      if (k === r) continue;
      const factor = m[k][lead];
      if (Math.abs(factor) < 1e-9) continue;
      for (let j = 0; j < cols; j++) {
        m[k][j] = m[k][j] - factor * m[r][j];
      }
      const sign = factor > 0 ? "-" : "+";
      const absFac = formatCleanNum(Math.abs(factor));
      steps.push({
        operation: `R${k + 1} ← R${k + 1} ${sign} ${absFac === "1" ? "" : `${absFac}·`}R${r + 1}`,
        explanation: `Eliminate entry in row ${k + 1}, col ${lead + 1} using pivot in row ${r + 1}.`,
        matrix: m.map((row) => [...row]),
        highlightRow: k,
        pivot: [r, lead],
      });
    }
    lead++;
  }

  return steps;
}

export const RowReductionStepper: React.FC<{
  config: StudyRowReductionConfig;
}> = ({ config }) => {
  const steps = useMemo(
    () => computeRrefSteps(config.initialMatrix),
    [config.initialMatrix]
  );
  const [stepIdx, setStepIdx] = useState(0);
  const current = steps[Math.min(stepIdx, steps.length - 1)] || steps[0];
  const cols = current.matrix[0]?.length || 0;
  const isAugmented = config.augmented !== false && cols >= 3;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="rounded-lg border border-primary/35 bg-primary/12 px-2.5 py-1 font-mono text-xs font-semibold text-highlight">
            {current.operation}
          </span>
          <span className="text-[11px] font-mono text-white/45">
            Step {stepIdx + 1} / {steps.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs text-white/75 hover:text-white disabled:opacity-30 transition-colors"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            Prev
          </button>
          <button
            type="button"
            disabled={stepIdx >= steps.length - 1}
            onClick={() => setStepIdx((i) => Math.min(steps.length - 1, i + 1))}
            className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-black hover:brightness-110 disabled:opacity-30 transition-all"
          >
            Next Row Op
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Clean Matrix Display */}
      <div className="flex justify-center py-3 rounded-xl border border-white/[0.08] bg-[#07090e] overflow-x-auto">
        <div className="inline-flex items-stretch px-4">
          <div className="w-2 border-l-2 border-t-2 border-b-2 border-white/40 rounded-l-sm" />
          <div className="px-3 py-1 space-y-1.5">
            {current.matrix.map((row, rIdx) => {
              const isHighlighted = current.highlightRow === rIdx;
              return (
                <div
                  key={rIdx}
                  className={`flex items-center gap-2 rounded-lg px-2 py-1 transition-colors ${
                    isHighlighted ? "bg-primary/12" : ""
                  }`}
                >
                  {row.map((val, cIdx) => {
                    const isPivot =
                      current.pivot &&
                      current.pivot[0] === rIdx &&
                      current.pivot[1] === cIdx;
                    const showDivider = isAugmented && cIdx === cols - 1;
                    return (
                      <React.Fragment key={cIdx}>
                        {showDivider && (
                          <div className="h-5 w-px bg-white/25 mx-0.5" />
                        )}
                        <span
                          className={`min-w-[38px] text-center font-mono text-sm tabular-nums rounded-md px-1.5 py-0.5 ${
                            isPivot
                              ? "bg-sky-400/20 text-sky-200 font-bold border border-sky-400/40"
                              : isHighlighted
                                ? "text-highlight font-medium"
                                : "text-white/85"
                          }`}
                        >
                          {formatCleanNum(val)}
                        </span>
                      </React.Fragment>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <div className="w-2 border-r-2 border-t-2 border-b-2 border-white/40 rounded-r-sm" />
        </div>
      </div>

      <p className="text-xs text-white/60 leading-relaxed">
        {current.explanation}
      </p>
    </div>
  );
};

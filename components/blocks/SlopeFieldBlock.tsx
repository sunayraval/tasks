"use client";

import React, { useMemo, useState } from "react";
import { Check, RotateCcw, Sparkles } from "lucide-react";
import type { SlopeFieldBlockConfig } from "@/types/skills";

/**
 * Safe math expression compiler for dy/dx = f(x, y).
 * Strict whitelist prevents arbitrary JS execution.
 */
function compileSlopeFn(expr: string): (x: number, y: number) => number {
  const sanitized = (expr || "x - y")
    .toLowerCase()
    .replace(/\s+/g, "")
    .replace(/\^/g, "**")
    .replace(/(\d)([xy(])/g, "$1*$2")
    .replace(/([xy)])(\d)/g, "$1*$2")
    .replace(/([xy])([xy])/g, "$1*$2");

  // Allow ONLY numbers, x, y, operators, parens, and safe Math identifiers
  const stripped = sanitized.replace(
    /\b(sin|cos|tan|exp|sqrt|abs|log|ln|pi|e)\b/g,
    ""
  );
  if (/[^0-9xy+\-*/().,]/.test(stripped)) {
    return (x, y) => x - y;
  }

  const jsExpr = sanitized
    .replace(/\bsin\b/g, "Math.sin")
    .replace(/\bcos\b/g, "Math.cos")
    .replace(/\btan\b/g, "Math.tan")
    .replace(/\bexp\b/g, "Math.exp")
    .replace(/\bsqrt\b/g, "Math.sqrt")
    .replace(/\babs\b/g, "Math.abs")
    .replace(/\bln\b/g, "Math.log")
    .replace(/\blog\b/g, "Math.log10")
    .replace(/\bpi\b/g, "Math.PI")
    .replace(/\be\b/g, "Math.E");

  try {
    // eslint-disable-next-line no-new-func
    const fn = new Function("x", "y", `return (${jsExpr});`) as (
      x: number,
      y: number
    ) => number;
    // Smoke test
    fn(1, 1);
    return (x, y) => {
      try {
        const v = fn(x, y);
        return Number.isFinite(v) ? Math.max(-25, Math.min(25, v)) : NaN;
      } catch {
        return NaN;
      }
    };
  } catch {
    return (x, y) => x - y;
  }
}

function traceRK4Curve(
  fn: (x: number, y: number) => number,
  x0: number,
  y0: number,
  bound = 4.2
): Array<[number, number]> {
  const step = 0.08;
  const integrate = (dir: 1 | -1) => {
    const pts: Array<[number, number]> = [];
    let x = x0;
    let y = y0;
    const h = step * dir;
    for (let i = 0; i < 120; i++) {
      const k1 = fn(x, y);
      const k2 = fn(x + h / 2, y + (h * k1) / 2);
      const k3 = fn(x + h / 2, y + (h * k2) / 2);
      const k4 = fn(x + h, y + h * k3);
      if (![k1, k2, k3, k4].every(Number.isFinite)) break;
      x += h;
      y += (h / 6) * (k1 + 2 * k2 + 2 * k3 + k4);
      if (Math.abs(x) > bound || Math.abs(y) > bound) break;
      pts.push([x, y]);
    }
    return pts;
  };
  const back = integrate(-1).reverse();
  const fwd = integrate(1);
  return [...back, [x0, y0], ...fwd];
}

export const SlopeFieldBlock: React.FC<{
  config: SlopeFieldBlockConfig;
  mode: "info" | "question";
}> = ({ config, mode }) => {
  const slopeFn = useMemo(
    () => compileSlopeFn(config.equation || "x - y"),
    [config.equation]
  );

  const [seedPoints, setSeedPoints] = useState<Array<[number, number]>>(
    Array.isArray(config.initialPoints) ? config.initialPoints : [[0, 1]]
  );
  const [selectedOptIdx, setSelectedOptIdx] = useState<number | null>(null);
  const [hoverInfo, setHoverInfo] = useState<{
    x: number;
    y: number;
    slope: number;
  } | null>(null);

  const size = 280;
  const pad = 26;
  const domain = 4; // -4 to 4
  const toSvgX = (x: number) =>
    pad + ((x + domain) / (2 * domain)) * (size - pad * 2);
  const toSvgY = (y: number) =>
    size - pad - ((y + domain) / (2 * domain)) * (size - pad * 2);
  const fromSvgX = (sx: number) =>
    ((sx - pad) / (size - pad * 2)) * (2 * domain) - domain;
  const fromSvgY = (sy: number) =>
    ((size - pad - sy) / (size - pad * 2)) * (2 * domain) - domain;

  const segments = useMemo(() => {
    const out: Array<{
      x1: number;
      y1: number;
      x2: number;
      y2: number;
      slope: number;
    }> = [];
    const halfLen = 7.5;
    for (let gx = -3.5; gx <= 3.5; gx += 0.7) {
      for (let gy = -3.5; gy <= 3.5; gy += 0.7) {
        const m = slopeFn(gx, gy);
        if (!Number.isFinite(m)) continue;
        const angle = Math.atan(m);
        const cx = toSvgX(gx);
        const cy = toSvgY(gy);
        const dx = Math.cos(angle) * halfLen;
        const dy = -Math.sin(angle) * halfLen;
        out.push({
          x1: cx - dx,
          y1: cy - dy,
          x2: cx + dx,
          y2: cy + dy,
          slope: m,
        });
      }
    }
    return out;
  }, [slopeFn]);

  const curves = useMemo(
    () =>
      seedPoints.map(([sx, sy]) => {
        const pts = traceRK4Curve(slopeFn, sx, sy);
        const d = pts
          .map(
            ([x, y], i) =>
              `${i === 0 ? "M" : "L"}${toSvgX(x).toFixed(1)},${toSvgY(y).toFixed(
                1
              )}`
          )
          .join(" ");
        return { sx, sy, d };
      }),
    [seedPoints, slopeFn]
  );

  const handleSvgClick = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * size;
    const sy = ((e.clientY - rect.top) / rect.height) * size;
    const x = Number(fromSvgX(sx).toFixed(2));
    const y = Number(fromSvgY(sy).toFixed(2));
    if (Math.abs(x) <= domain && Math.abs(y) <= domain) {
      setSeedPoints((prev) => [...prev.slice(-3), [x, y]]);
    }
  };

  const handleSvgMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * size;
    const sy = ((e.clientY - rect.top) / rect.height) * size;
    const x = fromSvgX(sx);
    const y = fromSvgY(sy);
    if (Math.abs(x) <= domain && Math.abs(y) <= domain) {
      setHoverInfo({ x, y, slope: slopeFn(x, y) });
    } else {
      setHoverInfo(null);
    }
  };

  const hasOptions =
    mode === "question" && Array.isArray(config.options) && config.options.length > 0;
  const chosenOpt =
    selectedOptIdx !== null && config.options ? config.options[selectedOptIdx] : null;

  return (
    <div className="my-4 rounded-2xl border border-white/[0.10] bg-[#0c0e14]/90 p-4 space-y-3 text-white">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/35 bg-violet-500/15 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-violet-300">
            <Sparkles className="w-2.5 h-2.5" />
            {mode === "question" ? "Slope Field Check" : "Slope Field Lab"}
          </span>
          <h4 className="text-xs sm:text-sm font-semibold text-white truncate">
            {config.title || "Differential Equation Slope Field"}
          </h4>
        </div>

        <button
          type="button"
          onClick={() => setSeedPoints([])}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] px-2 py-1 text-[10.5px] text-white/60 hover:text-white"
          title="Clear traced solution curves"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Clear Curves</span>
        </button>
      </div>

      {config.prompt && (
        <p className="text-xs text-white/70">{config.prompt}</p>
      )}

      <div className="flex flex-col sm:flex-row items-center gap-4">
        <div className="relative shrink-0">
          <svg
            viewBox={`0 0 ${size} ${size}`}
            onClick={handleSvgClick}
            onMouseMove={handleSvgMove}
            onMouseLeave={() => setHoverInfo(null)}
            className="w-[260px] h-[260px] rounded-xl border border-white/[0.09] bg-[#07090e] cursor-crosshair select-none"
          >
            {/* Grid axes */}
            <line
              x1={pad}
              y1={toSvgY(0)}
              x2={size - pad}
              y2={toSvgY(0)}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />
            <line
              x1={toSvgX(0)}
              y1={pad}
              x2={toSvgX(0)}
              y2={size - pad}
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1"
            />

            {/* Axis ticks */}
            {[-3, -2, -1, 1, 2, 3].map((v) => (
              <g key={v}>
                <text
                  x={toSvgX(v)}
                  y={toSvgY(0) + 12}
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.35)"
                  fontSize="8.5"
                >
                  {v}
                </text>
                <text
                  x={toSvgX(0) - 9}
                  y={toSvgY(v) + 3}
                  textAnchor="end"
                  fill="rgba(255,255,255,0.35)"
                  fontSize="8.5"
                >
                  {v}
                </text>
              </g>
            ))}

            {/* Slope field segments */}
            {segments.map((seg, idx) => (
              <line
                key={idx}
                x1={seg.x1}
                y1={seg.y1}
                x2={seg.x2}
                y2={seg.y2}
                stroke={
                  Math.abs(seg.slope) < 0.08
                    ? "rgba(52,211,153,0.75)"
                    : seg.slope > 0
                    ? "rgba(56,189,248,0.62)"
                    : "rgba(192,132,252,0.62)"
                }
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            ))}

            {/* Traced RK4 Solution Curves */}
            {curves.map((c, idx) => (
              <g key={idx}>
                <path
                  d={c.d}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="2"
                  strokeLinecap="round"
                  opacity="0.92"
                />
                <circle
                  cx={toSvgX(c.sx)}
                  cy={toSvgY(c.sy)}
                  r="3.2"
                  fill="#ffffff"
                  stroke="#38bdf8"
                  strokeWidth="1.5"
                />
              </g>
            ))}
          </svg>

          <div className="mt-1.5 flex items-center justify-between text-[10.5px] font-mono text-white/45 px-1">
            <span>
              {hoverInfo && Number.isFinite(hoverInfo.slope)
                ? `(${hoverInfo.x.toFixed(1)}, ${hoverInfo.y.toFixed(1)}) → dy/dx = ${hoverInfo.slope.toFixed(2)}`
                : "Click grid to trace a solution curve"}
            </span>
          </div>
        </div>

        {/* Right Side: Either Equation Info OR Question Matching Options */}
        <div className="flex-1 w-full space-y-2">
          {hasOptions && config.options ? (
            <>
              <div className="text-[11px] font-semibold text-white/60">
                Choose the matching differential equation:
              </div>
              <div className="space-y-1.5">
                {config.options.map((opt, idx) => {
                  const isPicked = selectedOptIdx === idx;
                  const stateCls =
                    selectedOptIdx === null
                      ? "border-white/12 bg-white/[0.04] hover:bg-white/[0.09] text-white/90"
                      : opt.isCorrect
                      ? "border-emerald-400/60 bg-emerald-500/15 text-emerald-200"
                      : isPicked
                      ? "border-rose-400/60 bg-rose-500/15 text-rose-200"
                      : "border-white/[0.06] bg-white/[0.02] text-white/40";
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => setSelectedOptIdx(idx)}
                      className={`w-full flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition-colors ${stateCls}`}
                    >
                      <span className="font-mono font-bold shrink-0">
                        {opt.label}.
                      </span>
                      <span className="font-mono">{opt.text}</span>
                      {selectedOptIdx !== null && opt.isCorrect && (
                        <Check className="w-3.5 h-3.5 ml-auto text-emerald-300 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
              {chosenOpt && (
                <p
                  className={`text-xs pt-1 ${
                    chosenOpt.isCorrect ? "text-emerald-300" : "text-rose-300"
                  }`}
                >
                  {chosenOpt.isCorrect ? "Correct! " : "Not quite — "}
                  {chosenOpt.explanation ||
                    `Check the slope along the x-axis, y-axis, and where dy/dx = 0.`}
                </p>
              )}
            </>
          ) : (
            <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3.5 space-y-2 text-xs">
              <div className="text-[10.5px] uppercase tracking-wider text-white/45 font-semibold">
                Differential Equation
              </div>
              <div className="font-mono text-sm font-semibold text-sky-300">
                {config.equationDisplay || `dy/dx = ${config.equation}`}
              </div>
              <p className="text-[11px] text-white/55 leading-relaxed">
                Blue segments = positive slope · Purple = negative slope · Green = horizontal tangent (equilibrium). Click anywhere on the field to plot an RK4 solution curve through that initial condition.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

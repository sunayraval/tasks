"use client";

import React, { useEffect, useRef, useState } from "react";
import { TaskItem } from "@/types/taskit";
import { Check, Minus, Pause, Play, Plus, RotateCcw, Snowflake, X } from "lucide-react";

export interface IceCubeTimerProps {
  pinnedTask: TaskItem | null;
  onClearPinnedTask: () => void;
  onCompletePinnedTask: (task: TaskItem) => void;
  onShowToast: (msg: string) => void;
  onTimerSnapshotEvent?: (state: {
    remainingSeconds: number;
    totalSeconds: number;
    reason: "pause" | "complete" | "break";
  }) => void;
}

const PRESETS = [
  { label: "15m", minutes: 15, kind: "Sprint" },
  { label: "25m", minutes: 25, kind: "Focus" },
  { label: "50m", minutes: 50, kind: "Deep" },
  { label: "5m", minutes: 5, kind: "Break" },
] as const;

function formatTimerClock(totalSec: number): string {
  const clean = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function playCrystallineChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, ctx.currentTime + i * 0.14);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, ctx.currentTime + i * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.14 + 1.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + i * 0.14);
      osc.stop(ctx.currentTime + i * 0.14 + 1.2);
    });
    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 2200);
  } catch {
    // ignore Web Audio failures
  }
}

export const IceCubeTimer: React.FC<IceCubeTimerProps> = React.memo(
  ({
    pinnedTask,
    onClearPinnedTask,
    onCompletePinnedTask,
    onShowToast,
    onTimerSnapshotEvent,
  }) => {
    const [totalSeconds, setTotalSeconds] = useState(25 * 60);
    const [remainingSeconds, setRemainingSeconds] = useState(25 * 60);
    const [isRunning, setIsRunning] = useState(false);
    const [isRefreezing, setIsRefreezing] = useState(false);
    const [completedFocusBlocks, setCompletedFocusBlocks] = useState(0);
    const completedNotifiedRef = useRef(false);
    const onTimerSnapshotEventRef = useRef(onTimerSnapshotEvent);
    onTimerSnapshotEventRef.current = onTimerSnapshotEvent;

    useEffect(() => {
      if (!isRunning) return;
      const id = window.setInterval(() => {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            setIsRunning(false);
            if (!completedNotifiedRef.current) {
              completedNotifiedRef.current = true;
              playCrystallineChime();
              if (totalSeconds >= 10 * 60) {
                setCompletedFocusBlocks((c) => {
                  const next = c + 1;
                  if (next % 3 === 0) {
                    onShowToast("3 focus blocks down! Long break + Decay Radar refresh ready.");
                  } else {
                    onShowToast("Ice melted — focus block complete!");
                  }
                  return next;
                });
              } else {
                onShowToast("Break complete — ready to freeze next focus block!");
              }
              onTimerSnapshotEventRef.current?.({
                remainingSeconds: 0,
                totalSeconds,
                reason: "complete",
              });
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => window.clearInterval(id);
    }, [isRunning, onShowToast, totalSeconds]);

    const selectPreset = (minutes: number) => {
      const sec = minutes * 60;
      setIsRunning(false);
      completedNotifiedRef.current = false;
      setIsRefreezing(true);
      setTotalSeconds(sec);
      setRemainingSeconds(sec);
      setTimeout(() => setIsRefreezing(false), 600);
    };

    const adjustMinutes = (deltaMin: number) => {
      if (isRunning) return;
      const next = Math.max(60, Math.min(90 * 60, totalSeconds + deltaMin * 60));
      completedNotifiedRef.current = false;
      setTotalSeconds(next);
      setRemainingSeconds(next);
    };

    const refreezeCube = () => {
      setIsRunning(false);
      completedNotifiedRef.current = false;
      setIsRefreezing(true);
      setRemainingSeconds(totalSeconds);
      setTimeout(() => setIsRefreezing(false), 650);
    };

    const toggleRun = () => {
      if (remainingSeconds <= 0) {
        completedNotifiedRef.current = false;
        setRemainingSeconds(totalSeconds);
        setIsRunning(true);
        return;
      }
      if (isRunning) {
        setIsRunning(false);
        onTimerSnapshotEvent?.({
          remainingSeconds,
          totalSeconds,
          reason: "pause",
        });
      } else {
        setIsRunning(true);
      }
    };

    const meltProgress =
      totalSeconds > 0
        ? Math.min(1, Math.max(0, 1 - remainingSeconds / totalSeconds))
        : 0;
    const icePct = Math.round((1 - meltProgress) * 100);
    const isMelted = remainingSeconds === 0;

    // Physical melt geometry anchored cleanly at bottom edge (130, 180)
    const scaleX = 1 + meltProgress * 0.1;
    const scaleY = Math.max(0.04, 1 - meltProgress * 0.94);
    const cubeOpacity =
      meltProgress > 0.94 ? Math.max(0.1, (1 - meltProgress) * 15) : 0.96;

    const puddleRx = 30 + meltProgress * 84;
    const puddleRy = 6 + meltProgress * 13;
    const puddleOpacity = 0.32 + meltProgress * 0.58;

    return (
      <div className="flex flex-col items-center justify-between gap-3 rounded-2xl border border-sky-300/15 bg-gradient-to-b from-sky-950/30 via-slate-950/40 to-black/50 p-4 w-full">
        <style>{`
          @keyframes myViewIceDrip {
            0% { transform: translateY(0px) scale(0.85); opacity: 0; }
            18% { opacity: 0.95; }
            85% { opacity: 0.9; }
            100% { transform: translateY(42px) scale(1.05); opacity: 0; }
          }
          @keyframes myViewPuddleRipple {
            0% { transform: scale(0.82); opacity: 0.65; }
            100% { transform: scale(1.28); opacity: 0; }
          }
        `}</style>

        {/* Top status badge & pinned task */}
        <div className="flex items-center justify-between w-full gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-sky-200">
            <Snowflake
              className={`w-3 h-3 ${isRunning ? "animate-spin" : ""}`}
              style={{ animationDuration: "8s" }}
            />
            {isMelted
              ? "Melted!"
              : isRunning
              ? `Melting · ${icePct}% ice`
              : meltProgress > 0
              ? `Paused · ${icePct}% ice`
              : "Solid · 100%"}
          </span>

          {pinnedTask && (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] pl-2.5 pr-1 py-0.5 text-[11px] text-white/85 max-w-[195px]">
              <span className="truncate font-medium">
                {pinnedTask.title}
              </span>
              <button
                type="button"
                onClick={() => onCompletePinnedTask(pinnedTask)}
                className="rounded-full p-0.5 text-emerald-300 hover:bg-emerald-500/25 transition-colors shrink-0"
                title="Complete pinned task"
              >
                <Check className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={onClearPinnedTask}
                className="rounded-full p-0.5 text-white/45 hover:text-white hover:bg-white/10 transition-colors shrink-0"
                title="Unpin task"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* SVG Melting Ice Cube + Puddle */}
        <div className="relative w-full max-w-[235px] flex flex-col items-center">
          <svg
            viewBox="0 0 260 205"
            className="w-full h-auto drop-shadow-[0_12px_28px_rgba(56,189,248,0.22)]"
            aria-label={`Ice cube focus timer (${icePct}% remaining)`}
          >
            <defs>
              <radialGradient id="icePuddleGrad" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.88" />
                <stop offset="45%" stopColor="#38bdf8" stopOpacity="0.62" />
                <stop offset="100%" stopColor="#0284c7" stopOpacity="0.12" />
              </radialGradient>
              <linearGradient id="iceTopFace" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#f0f9ff" stopOpacity="0.95" />
                <stop offset="100%" stopColor="#bae6fd" stopOpacity="0.82" />
              </linearGradient>
              <linearGradient id="iceLeftFace" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#bae6fd" stopOpacity="0.88" />
                <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.72" />
              </linearGradient>
              <linearGradient id="iceRightFace" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.82" />
                <stop offset="100%" stopColor="#0369a1" stopOpacity="0.88" />
              </linearGradient>
              <linearGradient id="iceDropGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#e0f2fe" />
                <stop offset="100%" stopColor="#38bdf8" />
              </linearGradient>
            </defs>

            {/* Expanding Water Puddle */}
            <ellipse
              cx="130"
              cy="182"
              rx={puddleRx}
              ry={puddleRy}
              fill="url(#icePuddleGrad)"
              opacity={puddleOpacity}
              className="transition-all duration-700 ease-out"
            />
            <ellipse
              cx="130"
              cy="181"
              rx={Math.max(18, puddleRx * 0.62)}
              ry={Math.max(3, puddleRy * 0.5)}
              fill="none"
              stroke="rgba(224,242,254,0.45)"
              strokeWidth="1.2"
              className="transition-all duration-700 ease-out"
            />

            {/* Animated Ripple Ring while melting */}
            {isRunning && !isMelted && (
              <ellipse
                cx="130"
                cy="182"
                rx={Math.max(22, puddleRx * 0.72)}
                ry={Math.max(4, puddleRy * 0.7)}
                fill="none"
                stroke="#7dd3fc"
                strokeWidth="1.3"
                style={{
                  transformOrigin: "130px 182px",
                  animation: "myViewPuddleRipple 2.4s ease-out infinite",
                }}
              />
            )}

            {/* Crystalline 3D Ice Cube scaled from bottom anchor (130, 180) */}
            <g
              style={{
                transform: `translate(130px, 180px) scale(${scaleX}, ${scaleY}) translate(-130px, -180px)`,
                opacity: cubeOpacity,
                transition: isRefreezing
                  ? "transform 0.55s cubic-bezier(0.34, 1.56, 0.64, 1), opacity 0.4s ease"
                  : "transform 0.85s ease-out, opacity 0.6s ease",
              }}
            >
              {/* Top Isometric Bevel Face */}
              <path
                d="M130 34 Q134 32 138 34 L190 62 Q194 64 190 67 L138 95 Q130 98 122 95 L70 67 Q66 64 70 62 Z"
                fill="url(#iceTopFace)"
                stroke="rgba(255,255,255,0.75)"
                strokeWidth="1.5"
              />
              {/* Left Sunlit Face */}
              <path
                d="M68 66 Q66 69 66 74 L68 144 Q69 151 76 155 L124 179 Q128 181 130 180 L130 96 Q125 97 120 94 Z"
                fill="url(#iceLeftFace)"
                stroke="rgba(224,242,254,0.65)"
                strokeWidth="1.4"
              />
              {/* Right Glacier Face */}
              <path
                d="M192 66 Q194 69 194 74 L192 144 Q191 151 184 155 L136 179 Q132 181 130 180 L130 96 Q135 97 140 94 Z"
                fill="url(#iceRightFace)"
                stroke="rgba(186,230,253,0.55)"
                strokeWidth="1.4"
              />

              {/* Internal Frost Reflections & Specular Streaks */}
              <path
                d="M84 82 L114 98 L108 146 L82 132 Z"
                fill="rgba(255,255,255,0.22)"
              />
              <path
                d="M142 106 L176 86 L174 114 L142 134 Z"
                fill="rgba(255,255,255,0.14)"
              />
              <line
                x1="98"
                y1="56"
                x2="156"
                y2="68"
                stroke="rgba(255,255,255,0.55)"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="105" cy="118" r="2.2" fill="rgba(255,255,255,0.55)" />
              <circle cx="158" cy="128" r="1.6" fill="rgba(255,255,255,0.4)" />
            </g>

            {/* Staggered Melting Droplets when running */}
            {isRunning && meltProgress < 0.96 && (
              <g>
                {[
                  { cx: 108, y: 138, delay: "0s" },
                  { cx: 130, y: 142, delay: "0.75s" },
                  { cx: 152, y: 138, delay: "1.45s" },
                ].map((drop, i) => (
                  <path
                    key={i}
                    d={`M ${drop.cx} ${drop.y - 7} C ${drop.cx + 3.5} ${drop.y - 1}, ${drop.cx + 4} ${drop.y + 3}, ${drop.cx} ${drop.y + 4} C ${drop.cx - 4} ${drop.y + 3}, ${drop.cx - 3.5} ${drop.y - 1}, ${drop.cx} ${drop.y - 7} Z`}
                    fill="url(#iceDropGrad)"
                    style={{
                      animation: `myViewIceDrip 2.1s ease-in infinite`,
                      animationDelay: drop.delay,
                    }}
                  />
                ))}
              </g>
            )}
          </svg>
        </div>

        {/* Countdown Display & +-5m Trim */}
        <div className="flex items-center justify-center gap-3">
          {!isRunning && (
            <button
              type="button"
              onClick={() => adjustMinutes(-5)}
              className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 p-1.5 text-white/60 hover:text-white transition-colors"
              title="Subtract 5 minutes"
              aria-label="Subtract 5 minutes"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
          )}
          <div className="font-mono text-3xl sm:text-4xl font-extrabold tracking-tight text-white tabular-nums">
            {formatTimerClock(remainingSeconds)}
          </div>
          {!isRunning && (
            <button
              type="button"
              onClick={() => adjustMinutes(5)}
              className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 p-1.5 text-white/60 hover:text-white transition-colors"
              title="Add 5 minutes"
              aria-label="Add 5 minutes"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Preset Selector + Start / Refreeze Controls */}
        <div className="w-full space-y-2.5">
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-black/40 border border-white/10 p-1">
            {PRESETS.map((p) => {
              const active = totalSeconds === p.minutes * 60;
              return (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => selectPreset(p.minutes)}
                  className={`rounded-lg py-1 text-[11px] font-semibold transition-colors ${
                    active
                      ? "bg-sky-400 text-zinc-950 shadow-sm"
                      : "text-white/60 hover:text-white"
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          {isMelted ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  const breakMins =
                    completedFocusBlocks > 0 && completedFocusBlocks % 3 === 0
                      ? 15
                      : 5;
                  selectPreset(breakMins);
                  setIsRunning(true);
                  onTimerSnapshotEvent?.({
                    remainingSeconds: breakMins * 60,
                    totalSeconds: breakMins * 60,
                    reason: "break",
                  });
                }}
                className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs py-2 transition-colors"
              >
                {completedFocusBlocks > 0 && completedFocusBlocks % 3 === 0
                  ? "Long Break (15m)"
                  : "Start 5m Break"}
              </button>
              <button
                type="button"
                onClick={refreezeCube}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/20 hover:bg-sky-500/30 text-sky-100 font-bold text-xs py-2 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Refreeze
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={toggleRun}
                className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl font-bold text-xs py-2 transition-colors ${
                  isRunning
                    ? "border border-white/20 bg-white/10 hover:bg-white/15 text-white"
                    : "bg-sky-400 hover:bg-sky-300 text-zinc-950 shadow-lg"
                }`}
              >
                {isRunning ? (
                  <>
                    <Pause className="w-3.5 h-3.5 fill-current" />
                    Pause
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    {meltProgress > 0 ? "Resume" : "Start Melt"}
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={refreezeCube}
                className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.04] hover:bg-white/10 text-white/75 hover:text-white px-3 py-2 text-xs font-semibold transition-colors"
                title="Refreeze ice cube"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Refreeze
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }
);

IceCubeTimer.displayName = "IceCubeTimer";

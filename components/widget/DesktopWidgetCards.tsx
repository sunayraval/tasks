"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Mail,
  Pause,
  Plane,
  Play,
  Plus,
  RotateCw,
  Send,
  Sparkles,
} from "lucide-react";

export type DesktopWidgetType =
  | "overview"
  | "flight"
  | "next_up"
  | "grades"
  | "journey"
  | "velocity"
  | "today"
  | "my_day"
  | "flo_recall"
  | "mail"
  | "now_playing"
  | "quick_capture";

export const WIDGET_DIMENSIONS: Record<
  DesktopWidgetType,
  { width: number; height: number; isPill?: boolean }
> = {
  overview: { width: 300, height: 245 },
  flight: { width: 172, height: 172 },
  next_up: { width: 172, height: 172 },
  grades: { width: 172, height: 172 },
  journey: { width: 172, height: 172 },
  velocity: { width: 172, height: 172 },
  today: { width: 316, height: 168 },
  my_day: { width: 336, height: 152 },
  flo_recall: { width: 304, height: 166 },
  mail: { width: 304, height: 158 },
  now_playing: { width: 280, height: 52, isPill: true },
  quick_capture: { width: 332, height: 52, isPill: true },
};

export interface WidgetSummaryData {
  ok?: boolean;
  todayYmd?: string;
  nowMins?: number;
  tasks?: {
    done: number;
    total: number;
    items: Array<{
      id: string;
      title: string;
      done: boolean;
      priority: string;
      dueDate: string | null;
      courseCode: string | null;
    }>;
  };
  myDay?: {
    blocks: Array<{
      id: string;
      title: string;
      startTime: string;
      endTime: string;
      completed: boolean;
      isCurrent: boolean;
      isUpcoming: boolean;
    }>;
  };
  journey?: {
    title: string;
    percentage: number;
    completed: number;
    total: number;
    activeMilestone: {
      title: string;
      timeframe: string;
      status: string;
      subDone: number;
      subTotal: number;
    } | null;
  } | null;
  study?: {
    title: string;
    activeSubtopic: string | null;
    percentage: number;
    completed: number;
    total: number;
  } | null;
  floCards?: Array<{
    topic: string;
    prompt: string;
    answer: string;
  }>;
  velocity?: {
    todayDone: number;
    focusHours: number;
    days: Array<{
      label: string;
      ymd: string;
      count: number;
      isToday: boolean;
    }>;
  };
  grades?: Array<{
    courseCode: string;
    name: string;
    score: number;
    grade: string | null;
  }>;
  flight?: {
    phase: "preflight" | "airborne" | "landed";
    originCode: string;
    originCity: string;
    destCode: string;
    destCity: string;
    totalSeconds: number;
    deadlineMs: number;
    isPaused: boolean;
    pausedRemainingMs: number;
    objective: string;
  } | null;
}

interface DesktopWidgetCardProps {
  type: Exclude<DesktopWidgetType, "overview">;
  data: WidgetSummaryData | null;
  glassSurfaceClass: string;
  isSpotlight?: boolean;
  optimisticDone: Record<string, boolean>;
  flightMetrics: { remainingSec: number; pct: number };
  onToggleTask: (taskId: string, currentDone: boolean) => void;
  onQuickAddTask: (title: string) => Promise<boolean>;
  onStartQuickFlight: (minutes: number, objective?: string) => Promise<void>;
  onToggleFlightPause: () => Promise<void>;
  onStartNativeDrag: (e: React.MouseEvent) => void;
  rootRef: React.RefObject<HTMLDivElement>;
}

function formatMMSS(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(m).padStart(2, "0")}:${String(rem).padStart(2, "0")}`;
}

function format12h(hhmm: string): string {
  if (!hhmm || !hhmm.includes(":")) return hhmm || "";
  const [hStr, mStr] = hhmm.split(":");
  const h = Number(hStr);
  const ampm = h >= 12 ? "p" : "a";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr}${ampm}`;
}

function parseHHMMToMins(hhmm: string): number {
  if (!hhmm || !hhmm.includes(":")) return 0;
  const [h, m] = hhmm.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
}

function formatCompactDue(
  dueYmd: string | null | undefined,
  todayYmd: string | undefined,
  isDone: boolean
): { label: string; tone: "overdue" | "today" | "soon" | "muted" } | null {
  if (!dueYmd) return null;
  const clean = dueYmd.slice(0, 10);
  const d = new Date(`${clean}T00:00:00`);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const shortCal = Number.isNaN(d.getTime())
    ? clean
    : `${months[d.getMonth()]} ${d.getDate()}`;
  if (isDone || !todayYmd) return { label: shortCal, tone: "muted" };
  const base = new Date(`${todayYmd.slice(0, 10)}T00:00:00`);
  const diff = Math.round((d.getTime() - base.getTime()) / 86400000);
  if (diff < 0) return { label: `${Math.abs(diff)}d late`, tone: "overdue" };
  if (diff === 0) return { label: "Today", tone: "today" };
  if (diff === 1) return { label: "Tmrw", tone: "soon" };
  if (diff <= 5) return { label: `${diff}d`, tone: "soon" };
  return { label: shortCal, tone: "muted" };
}

const RIM_SHADOW =
  "border border-white/[0.18] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.34),inset_0_-0.5px_0_0_rgba(255,255,255,0.10)]";

export const DesktopWidgetCard: React.FC<DesktopWidgetCardProps> = ({
  type,
  data,
  glassSurfaceClass,
  isSpotlight = false,
  optimisticDone,
  flightMetrics,
  onToggleTask,
  onQuickAddTask,
  onStartQuickFlight,
  onToggleFlightPause,
  onStartNativeDrag,
  rootRef,
}) => {
  const [captureDraft, setCaptureDraft] = useState("");
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureFlash, setCaptureFlash] = useState<string | null>(null);
  const [flightBusy, setFlightBusy] = useState(false);
  const [recallIdx, setRecallIdx] = useState(0);
  const [recallRevealed, setRecallRevealed] = useState(false);
  const spotlightInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isSpotlight) return;
    const focusNow = () => spotlightInputRef.current?.focus();
    focusNow();
    (window as unknown as { __kiteFocusSpotlight?: () => void }).__kiteFocusSpotlight = focusNow;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        (window as unknown as {
          webkit?: { messageHandlers?: { kiteSpotlightClose?: { postMessage: (v: null) => void } } };
        }).webkit?.messageHandlers?.kiteSpotlightClose?.postMessage(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
    };
  }, [isSpotlight]);

  const tasks = data?.tasks?.items || [];
  const tasksDoneLive = tasks.reduce((acc, item) => {
    const d =
      optimisticDone[item.id] !== undefined
        ? optimisticDone[item.id]
        : item.done;
    return acc + (d ? 1 : 0);
  }, 0);
  const tasksTotal = data?.tasks?.total || tasks.length;
  const tasksRemaining = Math.max(0, tasksTotal - tasksDoneLive);
  const blocks = data?.myDay?.blocks || [];
  const grades = data?.grades || [];
  const journey = data?.journey || null;
  const velocity = data?.velocity || null;
  const floCards = data?.floCards || [];
  const flight = data?.flight || null;
  const isFlightActive =
    flight && (flight.phase === "airborne" || flight.phase === "landed");

  // 1. SQUARE 1x1: FOCUS FLIGHT
  if (type === "flight") {
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[172px] h-[172px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 flex flex-col justify-between text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/55">
          <span>Focus Flight</span>
          {isFlightActive && flight && (
            <span className="tabular-nums text-white/45">{flightMetrics.pct}%</span>
          )}
        </div>

        {isFlightActive && flight ? (
          <>
            <div className="text-[32px] font-extralight tracking-[-0.04em] leading-none tabular-nums text-white/95">
              {flight.phase === "landed"
                ? "Landed"
                : formatMMSS(flightMetrics.remainingSec)}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold text-white/80">
                  {flight.originCode}
                </span>
                <div className="relative flex-1 h-3.5 flex items-center">
                  <div className="w-full border-t-[1.5px] border-dashed border-white/25" />
                  <div
                    className="absolute left-0 h-[1.5px] rounded-full bg-white/90"
                    style={{
                      width: `${Math.max(5, Math.min(95, flightMetrics.pct))}%`,
                    }}
                  />
                  <span
                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-sky-400/20 text-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.65)]"
                    style={{
                      left: `${Math.max(8, Math.min(92, flightMetrics.pct))}%`,
                    }}
                  >
                    <Plane className="w-2 h-2 rotate-45 fill-current" />
                  </span>
                </div>
                <span className="text-[10px] font-semibold text-white/80">
                  {flight.destCode}
                </span>
              </div>
              <p className="text-[10px] text-white/45 truncate">
                {flight.objective || `${flight.originCity} → ${flight.destCity}`}
              </p>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-0.5">
              <div className="text-[28px] font-extralight tracking-[-0.04em] leading-none text-white/90">
                Ready
              </div>
              <div className="text-[10.5px] text-white/45">Quick takeoff</div>
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              {[25, 45].map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={flightBusy}
                  onClick={async () => {
                    setFlightBusy(true);
                    await onStartQuickFlight(m);
                    setFlightBusy(false);
                  }}
                  className="rounded-xl bg-white/[0.09] hover:bg-white/[0.17] py-1.5 text-[11px] font-semibold text-white/90 tabular-nums transition-colors disabled:opacity-40"
                >
                  {m}m ✈
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  }

  // 2. SQUARE 1x1: NEXT UP COUNTDOWN
  if (type === "next_up") {
    const nowMins =
      typeof data?.nowMins === "number"
        ? data.nowMins
        : new Date().getHours() * 60 + new Date().getMinutes();
    const currentBlock = blocks.find((b) => b.isCurrent) || null;
    const upcomingBlock =
      blocks.find((b) => !b.completed && !b.isCurrent && b.isUpcoming) || null;
    const target = currentBlock || upcomingBlock;
    const minsUntil = target
      ? Math.max(0, parseHHMMToMins(target.startTime) - nowMins)
      : 0;
    const minsLeftInCurrent = currentBlock
      ? Math.max(0, parseHHMMToMins(currentBlock.endTime) - nowMins)
      : 0;

    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[172px] h-[172px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 flex flex-col justify-between text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/55">
          <span>{currentBlock ? "Now" : "Next Up"}</span>
          {currentBlock && (
            <span className="h-2 w-2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
          )}
        </div>

        {target ? (
          <>
            <div className="flex items-baseline gap-1">
              <span className="text-[36px] font-extralight tracking-[-0.04em] leading-none tabular-nums text-white/95">
                {currentBlock ? `${minsLeftInCurrent}m` : `${minsUntil}m`}
              </span>
              <span className="text-[10.5px] text-white/45">
                {currentBlock ? "left" : "away"}
              </span>
            </div>

            <div className="space-y-0.5">
              <div className="text-[12px] font-semibold text-white/90 truncate">
                {target.title}
              </div>
              <div className="text-[10.5px] text-white/45 tabular-nums">
                {format12h(target.startTime)} – {format12h(target.endTime)}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="text-[30px] font-extralight tracking-tight leading-none text-white/85">
              Free
            </div>
            <div className="text-[11px] text-white/45">
              No blocks left today
            </div>
          </>
        )}
      </div>
    );
  }

  // 3. SQUARE 1x1: GRADES SNAPSHOT
  if (type === "grades") {
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[172px] h-[172px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-3.5 flex flex-col justify-between text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between text-[11px] font-semibold text-white/55 px-0.5">
          <span>Grades</span>
          <span className="tabular-nums text-white/40">{grades.length}</span>
        </div>

        {grades.length === 0 ? (
          <div className="flex-1 flex items-center justify-center text-[11px] text-white/40 text-center">
            Sync Canvas in Kite
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-1.5">
            {grades.slice(0, 4).map((g) => (
              <div
                key={g.courseCode}
                className="rounded-xl bg-white/[0.06] px-2 py-2 flex flex-col justify-between"
              >
                <span className="text-[9.5px] font-medium text-white/50 truncate">
                  {g.courseCode.slice(0, 8)}
                </span>
                <span className="text-[14px] font-semibold tabular-nums text-white/95 leading-tight mt-0.5">
                  {Number(g.score).toFixed(1)}%
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // 4. SQUARE 1x1: JOURNEY RING
  if (type === "journey") {
    const pct = journey?.percentage ?? 0;
    const r = 24;
    const circ = 2 * Math.PI * r;
    const dashOffset = circ - (pct / 100) * circ;

    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[172px] h-[172px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 flex flex-col justify-between text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold text-white/55">Journey</span>
          <div className="relative h-14 w-14 flex items-center justify-center">
            <svg className="h-14 w-14 -rotate-90" viewBox="0 0 60 60">
              <circle
                cx="30"
                cy="30"
                r={r}
                fill="none"
                stroke="rgba(255,255,255,0.12)"
                strokeWidth="4.5"
              />
              <circle
                cx="30"
                cy="30"
                r={r}
                fill="none"
                stroke="rgba(255,255,255,0.9)"
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <span className="absolute text-[12px] font-semibold tabular-nums text-white/95">
              {pct}%
            </span>
          </div>
        </div>

        <div className="space-y-0.5">
          <div className="text-[12px] font-semibold text-white/90 line-clamp-2 leading-tight">
            {journey?.activeMilestone?.title || journey?.title || "No journey yet"}
          </div>
          {journey?.activeMilestone && journey.activeMilestone.subTotal > 0 && (
            <div className="text-[10.5px] text-white/45 tabular-nums">
              {journey.activeMilestone.subDone} of {journey.activeMilestone.subTotal} done
            </div>
          )}
        </div>
      </div>
    );
  }

  // 5. SQUARE 1x1: DAILY VELOCITY SPARKLINE
  if (type === "velocity") {
    const days = velocity?.days || [];
    const maxCount = Math.max(1, ...days.map((d) => d.count));
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[172px] h-[172px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 flex flex-col justify-between text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="text-[11px] font-semibold text-white/55">Velocity</div>

        <div className="flex items-baseline gap-1">
          <span className="text-[32px] font-extralight tracking-[-0.04em] leading-none tabular-nums text-white/95">
            {velocity?.focusHours ?? 0}h
          </span>
          <span className="text-[10.5px] text-white/45">today</span>
        </div>

        <div className="flex items-end justify-between gap-1.5 h-11 pt-1">
          {days.map((d) => {
            const hPct = Math.max(14, Math.round((d.count / maxCount) * 100));
            return (
              <div
                key={d.ymd}
                className="flex-1 flex flex-col items-center gap-1 h-full justify-end"
              >
                <div
                  className={`w-full rounded-full transition-all ${
                    d.isToday ? "bg-sky-400" : "bg-white/30"
                  }`}
                  style={{ height: `${hPct}%` }}
                />
                <span
                  className={`text-[8.5px] font-medium ${
                    d.isToday ? "text-white/90" : "text-white/40"
                  }`}
                >
                  {d.label}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // 6. MEDIUM 2x1: TODAY REMINDERS
  if (type === "today") {
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[316px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 flex gap-3.5 text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="w-[84px] shrink-0 flex flex-col justify-between border-r border-white/[0.08] pr-3">
          <span className="text-[11px] font-semibold text-white/55">Today</span>
          <div>
            <div className="text-[34px] font-extralight tracking-[-0.04em] leading-none tabular-nums text-white/95">
              {tasksRemaining}
            </div>
            <div className="text-[10.5px] text-white/45 mt-1">
              {tasksRemaining === 0 ? "all clear" : "remaining"}
            </div>
          </div>
        </div>

        <div className="flex-1 min-w-0 space-y-1">
          {tasks.length === 0 ? (
            <div className="h-full flex items-center text-[11.5px] text-white/40">
              All clear today.
            </div>
          ) : (
            tasks.slice(0, 4).map((t) => {
              const isDone =
                optimisticDone[t.id] !== undefined ? optimisticDone[t.id] : t.done;
              const dueMeta = formatCompactDue(t.dueDate, data?.todayYmd, isDone);
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onToggleTask(t.id, isDone)}
                  className="w-full flex items-center gap-2 rounded-lg px-1 py-1 text-left text-[11.5px] hover:bg-white/[0.07] transition-colors"
                >
                  <span
                    className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ${
                      isDone
                        ? "border-white/80 bg-white/85 text-black"
                        : "border-white/30 text-transparent"
                    }`}
                  >
                    <Check className="w-2 h-2" strokeWidth={3.2} />
                  </span>
                  <span
                    className={`flex-1 truncate ${
                      isDone ? "line-through text-white/35" : "text-white/85"
                    }`}
                  >
                    {t.title}
                  </span>
                  {dueMeta && (
                    <span
                      className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-medium tabular-nums ${
                        dueMeta.tone === "overdue"
                          ? "bg-rose-500/20 text-rose-300"
                          : dueMeta.tone === "today"
                            ? "bg-amber-500/20 text-amber-200"
                            : dueMeta.tone === "soon"
                              ? "bg-sky-500/15 text-sky-300"
                              : "text-white/40"
                      }`}
                    >
                      {dueMeta.label}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // 7. MEDIUM WIDE: MY DAY STRIP
  if (type === "my_day") {
    const doneBlocks = blocks.filter((b) => b.completed).length;
    const pct =
      blocks.length > 0 ? Math.round((doneBlocks / blocks.length) * 100) : 0;
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[336px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 space-y-2.5 text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between text-[11px]">
          <span className="font-semibold text-white/60">My Day</span>
          <span className="tabular-nums text-white/45">
            {doneBlocks}/{blocks.length} blocks
          </span>
        </div>

        {/* Horizontal Apple Progress Track */}
        <div className="relative h-2 flex items-center">
          <div className="w-full border-t-[1.5px] border-dashed border-white/25" />
          <div
            className="absolute left-0 h-[2px] rounded-full bg-white/85"
            style={{ width: `${Math.max(4, pct)}%` }}
          />
          <span
            className="absolute h-2 w-2 -translate-x-1/2 rounded-full bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.85)]"
            style={{ left: `${Math.max(4, Math.min(96, pct))}%` }}
          />
        </div>

        <div className="space-y-1">
          {blocks.length === 0 ? (
            <p className="text-[11.5px] text-white/40">No blocks scheduled today.</p>
          ) : (
            blocks.slice(0, 3).map((b) => (
              <div
                key={b.id}
                className={`flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[11.5px] ${
                  b.isCurrent ? "bg-white/[0.10] text-white font-medium" : "text-white/75"
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      b.isCurrent
                        ? "bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.85)]"
                        : b.completed
                        ? "bg-white/20"
                        : "bg-white/40"
                    }`}
                  />
                  <span className={`truncate ${b.completed ? "line-through text-white/35" : ""}`}>
                    {b.title}
                  </span>
                </span>
                <span className="text-[10.5px] tabular-nums text-white/45 shrink-0">
                  {format12h(b.startTime)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  // 8. MEDIUM: FLO QUICK RECALL CARD
  if (type === "flo_recall") {
    const card = floCards.length > 0 ? floCards[recallIdx % floCards.length] : null;
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[304px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 space-y-2.5 text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white/60">
            <Sparkles className="w-3 h-3 text-sky-400" />
            <span>Flo Recall</span>
          </span>
          {floCards.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setRecallRevealed(false);
                setRecallIdx((i) => (i + 1) % floCards.length);
              }}
              className="rounded-full p-1 text-white/50 hover:text-white hover:bg-white/[0.10] transition-colors"
              title="Next concept"
            >
              <RotateCw className="w-3 h-3" />
            </button>
          )}
        </div>

        {card ? (
          <button
            type="button"
            onClick={() => setRecallRevealed((v) => !v)}
            className="w-full text-left space-y-1.5 rounded-2xl bg-white/[0.05] hover:bg-white/[0.08] p-3 transition-colors"
          >
            <div className="text-[10px] font-medium uppercase tracking-wider text-white/40 truncate">
              {card.topic}
            </div>
            <div className="text-[12.5px] font-medium text-white/95 leading-snug line-clamp-2">
              {recallRevealed ? card.answer : card.prompt}
            </div>
            <div className="text-[10px] text-sky-400/80">
              {recallRevealed ? "Tap to hide" : "Tap to reveal"}
            </div>
          </button>
        ) : (
          <p className="text-[11.5px] text-white/45 py-2">
            Start a topic in my flo to study quick recall cards here.
          </p>
        )}
      </div>
    );
  }

  // 9. MEDIUM: INBOX TRIAGE MINI
  if (type === "mail") {
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[304px] rounded-[28px] ${RIM_SHADOW} ${glassSurfaceClass} p-4 space-y-2.5 text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center justify-between text-[11px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-white/60">
            <Mail className="w-3 h-3 text-white/70" />
            <span>Inbox Triage</span>
          </span>
          <a
            href="/"
            target="_blank"
            rel="noreferrer"
            className="text-[10.5px] text-sky-400 hover:underline"
          >
            Open Mail
          </a>
        </div>

        <div className="rounded-2xl bg-white/[0.05] p-3 space-y-1.5">
          <div className="text-[12px] font-medium text-white/85">
            Sift Gmail &amp; Outlook in Kite
          </div>
          <p className="text-[10.5px] text-white/45 leading-relaxed">
            Turn important emails into Today tasks with 1 click inside my mail.
          </p>
        </div>
      </div>
    );
  }

  // 10. MICRO PILL: AMBIENT / FOCUS FLIGHT AUDIO PILL
  if (type === "now_playing") {
    return (
      <div
        ref={rootRef}
        onMouseDown={onStartNativeDrag}
        className={`w-[280px] h-[52px] rounded-full ${RIM_SHADOW} ${glassSurfaceClass} px-4 flex items-center justify-between gap-2.5 text-white/90 cursor-grab active:cursor-grabbing`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.10] text-sky-400">
            <Plane className="w-3.5 h-3.5 rotate-45 fill-current" />
          </span>
          <div className="min-w-0">
            <div className="text-[11.5px] font-semibold text-white/90 truncate leading-tight">
              {isFlightActive && flight
                ? `${flight.originCode} → ${flight.destCode} · ${formatMMSS(
                    flightMetrics.remainingSec
                  )}`
                : "Cabin Focus"}
            </div>
            <div className="text-[10px] text-white/45 truncate leading-tight">
              {isFlightActive && flight
                ? flight.isPaused
                  ? "Paused"
                  : flight.objective || "Airborne"
                : "Tap ▶ for 25m flight"}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={async () => {
            if (isFlightActive && flight?.phase === "airborne") {
              await onToggleFlightPause();
            } else {
              await onStartQuickFlight(25);
            }
          }}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white/[0.14] hover:bg-white/[0.24] text-white transition-colors"
          title={isFlightActive && !flight?.isPaused ? "Pause flight" : "Start / Resume"}
        >
          {isFlightActive && !flight?.isPaused ? (
            <Pause className="w-3 h-3 fill-current" />
          ) : (
            <Play className="w-3 h-3 fill-current ml-0.5" />
          )}
        </button>
      </div>
    );
  }

  // 11. MICRO PILL: QUICK CAPTURE BAR (also powers global ⌘⇧K Spotlight)
  return (
    <form
      ref={rootRef as unknown as React.RefObject<HTMLFormElement>}
      onMouseDown={isSpotlight ? undefined : onStartNativeDrag}
      onSubmit={async (e) => {
        e.preventDefault();
        const trimmed = captureDraft.trim();
        if (!trimmed || captureBusy) return;
        setCaptureBusy(true);

        // Quick flight command: e.g. "flight 45m Calc" or "fly 25m"
        const flightMatch = /^(?:flight|fly)\s+(\d{1,3})m?(?:\s+(.*))?$/i.exec(trimmed);
        if (flightMatch) {
          const mins = Math.max(10, Math.min(180, Number(flightMatch[1]) || 25));
          const obj = (flightMatch[2] || "").trim() || `${mins}m Focus Flight`;
          await onStartQuickFlight(mins, obj);
          setCaptureBusy(false);
          setCaptureDraft("");
          setCaptureFlash(`Flight ${mins}m started ✈`);
          if (isSpotlight) {
            setTimeout(() => {
              (window as unknown as {
                webkit?: { messageHandlers?: { kiteSpotlightClose?: { postMessage: (v: null) => void } } };
              }).webkit?.messageHandlers?.kiteSpotlightClose?.postMessage(null);
            }, 350);
          } else {
            setTimeout(() => setCaptureFlash(null), 1600);
          }
          return;
        }

        const ok = await onQuickAddTask(trimmed);
        setCaptureBusy(false);
        if (ok) {
          setCaptureDraft("");
          setCaptureFlash("Added to Today ✓");
          if (isSpotlight) {
            setTimeout(() => {
              (window as unknown as {
                webkit?: { messageHandlers?: { kiteSpotlightClose?: { postMessage: (v: null) => void } } };
              }).webkit?.messageHandlers?.kiteSpotlightClose?.postMessage(null);
            }, 350);
          } else {
            setTimeout(() => setCaptureFlash(null), 1600);
          }
        }
      }}
      className={`${
        isSpotlight ? "w-[440px] h-[56px]" : "w-[332px] h-[52px] cursor-grab active:cursor-grabbing"
      } rounded-full ${RIM_SHADOW} ${glassSurfaceClass} pl-4 pr-2 flex items-center gap-2.5 text-white/90`}
    >
      <Plus className="w-4 h-4 text-sky-400 shrink-0" />
      <input
        ref={spotlightInputRef}
        type="text"
        value={captureDraft}
        onChange={(e) => setCaptureDraft(e.target.value)}
        placeholder={
          captureFlash ||
          (isSpotlight
            ? "Add task to Today, or 'flight 45m Bio'… (Esc to close)"
            : "Quick add task to Today…")
        }
        className="flex-1 bg-transparent text-[13px] text-white placeholder:text-white/45 focus:outline-none min-w-0"
      />
      <button
        type="submit"
        disabled={captureBusy || !captureDraft.trim()}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-white/[0.14] hover:bg-white/[0.24] text-white disabled:opacity-35 transition-colors"
        title="Add task"
      >
        <Send className="w-3.5 h-3.5" />
      </button>
    </form>
  );
};

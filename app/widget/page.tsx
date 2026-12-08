"use client";

import React, {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import {
  Check,
  ExternalLink,
  LogIn,
  Minus,
  Plane,
  Plus,
  RefreshCw,
} from "lucide-react";

interface WidgetSummaryPayload {
  ok?: boolean;
  error?: string;
  needsSignIn?: boolean;
  todayYmd?: string;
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

declare global {
  interface Window {
    webkit?: {
      messageHandlers?: {
        kiteStatus?: { postMessage: (msg: string) => void };
        kiteResize?: {
          postMessage: (dims: { width: number; height: number }) => void;
        };
      };
    };
  }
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

// Battery-friendly poll interval: 60s when visible, 0 when hidden/occluded
const POLL_INTERVAL_MS = 60_000;

function KiteWidgetInner() {
  const searchParams = useSearchParams();
  const token = (searchParams.get("token") || "").trim();
  const isTransparent = searchParams.get("transparent") === "1";

  const [data, setData] = useState<WidgetSummaryPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [optimisticDone, setOptimisticDone] = useState<Record<string, boolean>>(
    {}
  );

  // Inline lightweight sign-in state (only used inside standalone WKWebView if not signed in)
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const lastFetchedAtRef = useRef<number>(0);

  // Make document transparent when embedded in desktop/floating Mac app
  useEffect(() => {
    if (!isTransparent) return;
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlBg = html.style.background;
    const prevBodyBg = body.style.background;
    html.style.background = "transparent";
    body.style.background = "transparent";
    return () => {
      html.style.background = prevHtmlBg;
      body.style.background = prevBodyBg;
    };
  }, [isTransparent]);

  const fetchSummary = useCallback(async () => {
    // Skip network work completely when window is hidden/occluded (saves battery)
    if (
      typeof document !== "undefined" &&
      document.visibilityState === "hidden"
    ) {
      return;
    }
    try {
      const qs = token ? `?token=${encodeURIComponent(token)}` : "";
      const res = await fetch(`/api/widget/summary${qs}`, {
        cache: "no-store",
      });
      const json = (await res.json()) as WidgetSummaryPayload;
      setData(json);
      setOptimisticDone({});
      lastFetchedAtRef.current = Date.now();
    } catch {
      setData((prev) =>
        prev || { error: "Offline — waiting for Kite connection." }
      );
    } finally {
      setLoading(false);
    }
  }, [token]);

  // Adaptive 60s polling — pauses completely when hidden/occluded
  useEffect(() => {
    void fetchSummary();
    const id = window.setInterval(() => {
      void fetchSummary();
    }, POLL_INTERVAL_MS);

    const onVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastFetchedAtRef.current > 45_000
      ) {
        setNowMs(Date.now());
        void fetchSummary();
      }
    };
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchSummary]);

  const flight = data?.flight || null;
  const isFlightActive = Boolean(
    flight && (flight.phase === "airborne" || flight.phase === "landed")
  );

  // 1-second timer ONLY runs while actively airborne, unpaused, and visible!
  // Zero CPU wakeups when grounded or occluded.
  useEffect(() => {
    if (!flight || flight.phase !== "airborne" || flight.isPaused) return;
    const tick = () => {
      if (document.visibilityState === "visible") {
        setNowMs(Date.now());
      }
    };
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [flight]);

  const flightMetrics = useMemo(() => {
    if (!flight || !isFlightActive) {
      return { remainingSec: 0, pct: 0 };
    }
    if (flight.phase === "landed") {
      return { remainingSec: 0, pct: 100 };
    }
    const remMs = flight.isPaused
      ? flight.pausedRemainingMs || 0
      : Math.max(0, (flight.deadlineMs || 0) - nowMs);
    const remainingSec = Math.ceil(remMs / 1000);
    const totalMs = Math.max(1, (flight.totalSeconds || 1500) * 1000);
    const pct = Math.min(
      100,
      Math.max(2, Math.round(((totalMs - remMs) / totalMs) * 100))
    );
    return { remainingSec, pct };
  }, [flight, isFlightActive, nowMs]);

  // Sync compact status string to native macOS Menu Bar (icon is drawn natively in Swift)
  const menuBarTitle = useMemo(() => {
    if (isFlightActive && flight) {
      if (flight.phase === "landed") {
        return ` ${flight.originCode}→${flight.destCode} LANDED`;
      }
      return ` ${flight.originCode}→${flight.destCode} ${formatMMSS(
        flightMetrics.remainingSec
      )}`;
    }
    if (data?.tasks) {
      return ` ${data.tasks.done}/${data.tasks.total}`;
    }
    return " Kite";
  }, [isFlightActive, flight, flightMetrics.remainingSec, data?.tasks]);

  const lastPostedStatusRef = useRef<string>("");
  useEffect(() => {
    if (lastPostedStatusRef.current === menuBarTitle) return;
    lastPostedStatusRef.current = menuBarTitle;
    try {
      window.webkit?.messageHandlers?.kiteStatus?.postMessage(menuBarTitle);
    } catch {
      // Not inside native macOS wrapper
    }
  }, [menuBarTitle]);

  // Notify native macOS window when height changes (collapse / expand / content update)
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const reportSize = () => {
      const rect = el.getBoundingClientRect();
      try {
        window.webkit?.messageHandlers?.kiteResize?.postMessage({
          width: collapsed ? Math.ceil(rect.width) + 8 : 348,
          height: Math.ceil(rect.height) + 8,
        });
      } catch {
        // Ignore outside native wrapper
      }
    };
    reportSize();
    if (typeof ResizeObserver !== "undefined") {
      const ro = new ResizeObserver(reportSize);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [collapsed, data]);

  const handleToggleTask = async (taskId: string, currentDone: boolean) => {
    setOptimisticDone((prev) => ({ ...prev, [taskId]: !currentDone }));
    try {
      const res = await fetch("/api/widget/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          action: "toggle_task",
          taskId,
        }),
      });
      if (!res.ok) {
        throw new Error("Failed");
      }
    } catch {
      setOptimisticDone((prev) => ({ ...prev, [taskId]: currentDone }));
    }
  };

  const handleInlineSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setAuthBusy(true);
    setAuthError(null);
    try {
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (error) {
        setAuthError(error.message);
      } else {
        await fetchSummary();
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const supabase = createClient();
      await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: window.location.href,
        },
      });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "OAuth failed.");
      setAuthBusy(false);
    }
  };

  const tasks = data?.tasks?.items || [];
  const tasksDone = data?.tasks?.done || 0;
  const tasksTotal = data?.tasks?.total || 0;
  const blocks = data?.myDay?.blocks || [];
  const grades = data?.grades || [];
  const journey = data?.journey || null;
  const study = data?.study || null;

  // Quadratic SVG flight arc coordinates
  const t = flightMetrics.pct / 100;
  const px = (1 - t) * (1 - t) * 16 + 2 * (1 - t) * t * 150 + t * t * 284;
  const py = (1 - t) * (1 - t) * 32 + 2 * (1 - t) * t * 4 + t * t * 32;

  return (
    <div
      className={
        isTransparent
          ? "p-1 flex justify-end select-none"
          : "min-h-screen bg-[#06080d] p-4 flex items-start justify-center select-none"
      }
    >
      {collapsed ? (
        <div
          ref={rootRef}
          className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-[#0b0d12]/90 backdrop-blur-xl px-3.5 py-2 text-xs text-zinc-100 shadow-2xl"
        >
          <svg
            viewBox="0 0 24 24"
            className={`h-3.5 w-3.5 shrink-0 ${
              isFlightActive ? "text-sky-400" : "text-emerald-400"
            }`}
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2L20 9.5L12 19L4 9.5L12 2Z" fill="currentColor" fillOpacity="0.18" />
            <path d="M12 2V19M4 9.5H20" opacity="0.55" />
            <path d="M12 19C12 21 14 21.5 15.5 22.5" />
          </svg>
          <span className="font-bold tracking-widest uppercase text-[11px]">
            kite
          </span>
          {isFlightActive && flight ? (
            <span className="font-mono text-[11.5px] tabular-nums">
              {flight.originCode}→{flight.destCode}{" "}
              <strong className="text-white">
                {flight.phase === "landed"
                  ? "LANDED"
                  : formatMMSS(flightMetrics.remainingSec)}
              </strong>
            </span>
          ) : (
            <span className="text-white/65 font-mono text-[11px]">
              {tasksDone}/{tasksTotal} today
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="rounded-full bg-white/10 hover:bg-white/20 p-1 text-white transition-colors"
            title="Expand widget (+)"
            aria-label="Expand widget"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <div
          ref={rootRef}
          className="w-[340px] rounded-2xl border border-white/[0.12] bg-[#0b0d12]/90 backdrop-blur-2xl p-3.5 text-zinc-100 shadow-[0_24px_60px_-16px_rgba(0,0,0,0.78),inset_0_1px_0_0_rgba(255,255,255,0.08)] space-y-3"
        >
          {/* Header Bar */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <svg
                viewBox="0 0 24 24"
                className={`h-4 w-4 shrink-0 ${
                  isFlightActive ? "text-sky-400" : "text-emerald-400"
                }`}
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2L20 9.5L12 19L4 9.5L12 2Z" fill="currentColor" fillOpacity="0.18" />
                <path d="M12 2V19M4 9.5H20" opacity="0.55" />
                <path d="M12 19C12 21 14 21.5 15.5 22.5" />
              </svg>
              <span className="text-xs font-bold tracking-[0.14em] uppercase text-white">
                kite
              </span>
              {data?.todayYmd && (
                <span className="font-mono text-[10.5px] text-white/40">
                  {data.todayYmd}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => void fetchSummary()}
                className="rounded-lg p-1 text-white/45 hover:text-white hover:bg-white/10 transition-colors"
                title="Refresh now"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
              <a
                href="/"
                target="_blank"
                rel="noreferrer"
                className="rounded-lg p-1 text-white/45 hover:text-white hover:bg-white/10 transition-colors"
                title="Open full Kite workspace"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/12 p-1 text-white/75 hover:text-white transition-colors"
                title="Reduce widget (-)"
                aria-label="Reduce widget"
              >
                <Minus className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Loading or Sign-In State */}
          {loading ? (
            <div className="py-6 text-center text-xs text-white/45">
              Syncing Kite...
            </div>
          ) : data?.needsSignIn ? (
            <div className="space-y-2.5 pt-2 border-t border-white/[0.07]">
              <p className="text-xs text-white/70 leading-relaxed">
                Sign in once to link your live Kite workspace to this widget:
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-white text-black font-semibold text-xs py-2 hover:bg-zinc-200 transition-colors disabled:opacity-50"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Continue with Google</span>
              </button>
              <form onSubmit={handleInlineSignIn} className="space-y-1.5">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email"
                  className="w-full rounded-xl border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
                />
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="flex-1 rounded-xl border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
                  />
                  <button
                    type="submit"
                    disabled={authBusy || !email.trim() || !password}
                    className="rounded-xl bg-sky-400 px-3 py-1.5 text-xs font-bold text-black hover:brightness-110 disabled:opacity-40"
                  >
                    Sign in
                  </button>
                </div>
              </form>
              {authError && (
                <p className="text-[11px] text-rose-300">{authError}</p>
              )}
            </div>
          ) : data?.error ? (
            <div className="text-xs text-rose-300/90 pt-2 border-t border-white/[0.07]">
              {data.error}
            </div>
          ) : (
            <>
              {/* 1. LIVE FOCUS FLIGHT HUD */}
              {isFlightActive && flight && (
                <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold tracking-wider">
                      <Plane className="w-3.5 h-3.5 text-sky-400" />
                      {flight.originCode}{" "}
                      <span className="text-white/35">→</span> {flight.destCode}
                    </span>
                    <span
                      className={`font-mono text-sm font-bold tabular-nums ${
                        flight.phase === "landed"
                          ? "text-emerald-300"
                          : "text-white"
                      }`}
                    >
                      {flight.phase === "landed"
                        ? "LANDED"
                        : flight.isPaused
                        ? `HOLD ${formatMMSS(flightMetrics.remainingSec)}`
                        : formatMMSS(flightMetrics.remainingSec)}
                    </span>
                  </div>

                  <svg
                    viewBox="0 0 300 40"
                    className="w-full h-8 overflow-visible"
                  >
                    <path
                      d="M 16 32 Q 150 4 284 32"
                      fill="none"
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="1.5"
                      strokeDasharray="3 3"
                    />
                    <circle
                      cx="16"
                      cy="32"
                      r="2.8"
                      fill="rgba(255,255,255,0.5)"
                    />
                    <circle cx="284" cy="32" r="2.8" fill="#38bdf8" />
                    <g transform={`translate(${px}, ${py})`}>
                      <circle r="5" fill="#38bdf8" opacity="0.22" />
                      <circle r="2.6" fill="#ffffff" />
                    </g>
                  </svg>

                  <div className="flex items-center justify-between text-[10.5px] text-white/50">
                    <span className="truncate max-w-[225px]">
                      {flight.objective ||
                        `${flight.originCity} to ${flight.destCity}`}
                    </span>
                    <span className="font-mono">{flightMetrics.pct}%</span>
                  </div>
                </div>
              )}

              {/* 2. MY DAY TIMELINE */}
              {blocks.length > 0 && (
                <div className="pt-2.5 border-t border-white/[0.07] space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-white/40">
                    <span>My Day</span>
                    <span>{blocks.length} blocks</span>
                  </div>
                  <div className="space-y-1">
                    {blocks.slice(0, 4).map((b) => (
                      <div
                        key={b.id}
                        className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-xs border ${
                          b.isCurrent
                            ? "bg-sky-500/12 border-sky-400/35 text-white"
                            : "bg-white/[0.02] border-white/[0.05] text-zinc-200"
                        }`}
                      >
                        <span
                          className={`truncate ${
                            b.completed ? "line-through text-white/40" : ""
                          }`}
                        >
                          {b.isCurrent ? "● " : ""}
                          {b.title}
                        </span>
                        <span
                          className={`font-mono text-[10.5px] shrink-0 ${
                            b.isCurrent ? "text-sky-300" : "text-white/45"
                          }`}
                        >
                          {format12h(b.startTime)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. INTERACTIVE TODAY TASKS */}
              <div className="pt-2.5 border-t border-white/[0.07] space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-white/40">
                  <span>Today&apos;s Tasks</span>
                  <span>
                    {tasksDone}/{tasksTotal}
                  </span>
                </div>
                {tasks.length === 0 ? (
                  <p className="text-xs text-white/40">All clear for today.</p>
                ) : (
                  <div className="space-y-0.5">
                    {tasks.slice(0, 5).map((taskItem) => {
                      const isDone =
                        optimisticDone[taskItem.id] !== undefined
                          ? optimisticDone[taskItem.id]
                          : taskItem.done;
                      return (
                        <button
                          key={taskItem.id}
                          type="button"
                          onClick={() =>
                            void handleToggleTask(taskItem.id, isDone)
                          }
                          className="w-full flex items-center gap-2 rounded-lg px-1.5 py-1 text-left text-xs hover:bg-white/[0.05] transition-colors"
                        >
                          <span
                            className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border ${
                              isDone
                                ? "border-emerald-400 bg-emerald-500/25 text-emerald-300"
                                : "border-white/25 bg-black/30 text-transparent"
                            }`}
                          >
                            <Check className="w-2.5 h-2.5" strokeWidth={3} />
                          </span>
                          <span
                            className={`flex-1 truncate ${
                              isDone
                                ? "text-white/35 line-through"
                                : "text-zinc-100"
                            }`}
                          >
                            {taskItem.title}
                          </span>
                          {taskItem.courseCode && (
                            <span className="font-mono text-[9.5px] text-white/35 shrink-0">
                              {taskItem.courseCode.slice(0, 10)}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 4. MY JOURNEY + MY FLO */}
              {(journey || study) && (
                <div className="pt-2.5 border-t border-white/[0.07] space-y-2">
                  {journey && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-white/40">
                        <span>My Journey</span>
                        <span>{journey.percentage}%</span>
                      </div>
                      <div className="text-xs font-medium text-zinc-100 truncate">
                        {journey.activeMilestone?.title || journey.title}
                      </div>
                      {journey.activeMilestone &&
                        journey.activeMilestone.subTotal > 0 && (
                          <div className="font-mono text-[10px] text-white/45">
                            Sub-journey: {journey.activeMilestone.subDone}/
                            {journey.activeMilestone.subTotal} reached
                          </div>
                        )}
                      <div className="h-[2.5px] w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-400 to-sky-400"
                          style={{ width: `${journey.percentage}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {study && (
                    <div className="flex items-center justify-between gap-2 text-[11px] text-white/60">
                      <span className="truncate">
                        flo · {study.activeSubtopic || study.title}
                      </span>
                      <span className="font-mono font-semibold text-sky-300 shrink-0">
                        {study.percentage}%
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* 5. LIVE CANVAS GRADES */}
              {grades.length > 0 && (
                <div className="pt-2.5 border-t border-white/[0.07] space-y-1.5">
                  <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-widest text-white/40">
                    <span>Canvas Grades</span>
                    <span>{grades.length} courses</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grades.slice(0, 6).map((g) => (
                      <span
                        key={g.courseCode}
                        className="rounded-lg border border-white/[0.08] bg-white/[0.035] px-2 py-0.5 font-mono text-[10.5px] text-zinc-200"
                      >
                        {g.courseCode.slice(0, 10)}{" "}
                        <strong className="text-sky-300">
                          {Number(g.score).toFixed(1)}%
                        </strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

export default function KiteWidgetPage() {
  return (
    <Suspense fallback={null}>
      <KiteWidgetInner />
    </Suspense>
  );
}

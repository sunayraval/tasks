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
        kiteOpenExternal?: { postMessage: (url: string) => void };
        kiteStartDrag?: { postMessage: (msg: null) => void };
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
  const isBrowserHandoff = searchParams.get("handoff") === "1";

  const [data, setData] = useState<WidgetSummaryPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [handoffSent, setHandoffSent] = useState<boolean>(false);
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

  // Sync structured status to native macOS Menu Bar:
  // - Grounded: sole Kite icon
  // - Airborne / Landed: Apple Live-Activity style [Kite] JFK ━━✈┄┄┄ BOS 18:42
  const menuBarPayload = useMemo(() => {
    if (isFlightActive && flight) {
      const landed = flight.phase === "landed";
      const clock = landed ? "LANDED" : formatMMSS(flightMetrics.remainingSec);
      return {
        isFlight: true,
        origin: flight.originCode,
        dest: flight.destCode,
        progress: landed ? 1 : flightMetrics.pct / 100,
        clock,
        landed,
        tooltip: landed
          ? `Kite Flight · Arrived ${flight.destCity}`
          : `Kite Flight · ${flight.originCode} → ${flight.destCode} (${clock})`,
      };
    }
    if (data?.tasks) {
      return {
        isFlight: false,
        tooltip: `Kite · ${data.tasks.done}/${data.tasks.total} tasks today`,
      };
    }
    return { isFlight: false, tooltip: "Kite Widget" };
  }, [isFlightActive, flight, flightMetrics.remainingSec, flightMetrics.pct, data?.tasks]);

  const lastPostedStatusRef = useRef<string>("");
  useEffect(() => {
    const serialized = JSON.stringify(menuBarPayload);
    if (lastPostedStatusRef.current === serialized) return;
    lastPostedStatusRef.current = serialized;
    try {
      window.webkit?.messageHandlers?.kiteStatus?.postMessage(
        menuBarPayload as unknown as string
      );
    } catch {
      // Not inside native macOS wrapper
    }
  }, [menuBarPayload]);

  // Notify native macOS window when height changes (collapse / expand / content update)
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const reportSize = () => {
      const rect = el.getBoundingClientRect();
      try {
        window.webkit?.messageHandlers?.kiteResize?.postMessage({
          width: collapsed ? Math.ceil(rect.width) : 348,
          height: Math.ceil(rect.height),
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

  // Handle incoming session handoff hash inside KiteWidget.app (#access_token=...&refresh_token=...)
  // OR outgoing handoff (?handoff=1) from the user's real browser back to kitewidget://
  useEffect(() => {
    if (typeof window === "undefined") return;
    const supabase = createClient();

    // 1. Incoming session tokens from browser handoff into native WKWebView
    const rawHash = window.location.hash.replace(/^#/, "");
    if (rawHash.includes("access_token=") && rawHash.includes("refresh_token=")) {
      const hp = new URLSearchParams(rawHash);
      const access_token = hp.get("access_token");
      const refresh_token = hp.get("refresh_token");
      if (access_token && refresh_token) {
        window.history.replaceState(
          null,
          "",
          window.location.pathname + window.location.search
        );
        void supabase.auth
          .setSession({ access_token, refresh_token })
          .then(() => fetchSummary());
        return;
      }
    }

    // 2. Browser handoff mode (?handoff=1): if already signed in, send session straight to KiteWidget.app
    if (isBrowserHandoff) {
      void supabase.auth.getSession().then(({ data: sessionData }) => {
        const s = sessionData.session;
        if (s?.access_token && s?.refresh_token) {
          const deepLink = `kitewidget://auth#access_token=${encodeURIComponent(
            s.access_token
          )}&refresh_token=${encodeURIComponent(s.refresh_token)}`;
          setHandoffSent(true);
          window.location.href = deepLink;
        }
      });
    }
  }, [isBrowserHandoff, fetchSummary]);

  const handleGoogleSignIn = async () => {
    // Inside native WKWebView, Google blocks embedded 2FA/Passkeys — hand off to the user's real browser!
    if (window.webkit?.messageHandlers?.kiteOpenExternal) {
      const handoffUrl = `${window.location.origin}/widget?handoff=1`;
      window.webkit.messageHandlers.kiteOpenExternal.postMessage(handoffUrl);
      return;
    }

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

  const handleStartNativeDrag = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest("button, a, input, select, textarea")) return;
    try {
      window.webkit?.messageHandlers?.kiteStartDrag?.postMessage(null);
    } catch {
      // Not inside native macOS wrapper
    }
  };

  return (
    <div
      style={{
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif',
      }}
      className={
        isTransparent
          ? "flex justify-center select-none"
          : "min-h-screen bg-[#0c0c0e] p-4 flex items-start justify-center select-none"
      }
    >
      {collapsed ? (
        <div
          ref={rootRef}
          onMouseDown={handleStartNativeDrag}
          className="inline-flex items-center gap-2.5 rounded-full border border-white/[0.22] bg-[#1a1a1c]/70 backdrop-blur-2xl px-4 py-2 text-xs text-zinc-200 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.28),inset_0_-1px_0_0_rgba(255,255,255,0.10)] cursor-grab active:cursor-grabbing"
        >
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 text-zinc-300"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M12 2L20 9.5L12 19L4 9.5L12 2Z" fill="currentColor" fillOpacity="0.16" />
            <path d="M12 2V19M4 9.5H20" opacity="0.45" />
            <path d="M12 19C12 21 14 21.5 15.5 22.5" />
          </svg>
          {isFlightActive && flight ? (
            <span className="text-[12px] font-medium tabular-nums text-zinc-200 flex items-center gap-1.5">
              <span>{flight.originCode}</span>
              <span className="text-sky-400">✈</span>
              <span>{flight.destCode}</span>
              <span className="text-zinc-400">
                {flight.phase === "landed"
                  ? "Landed"
                  : formatMMSS(flightMetrics.remainingSec)}
              </span>
            </span>
          ) : (
            <span className="text-zinc-300 text-[12px] font-medium tabular-nums">
              {tasksDone}/{tasksTotal} today
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="rounded-full bg-white/[0.10] hover:bg-white/[0.18] p-1 text-zinc-200 transition-colors"
            title="Expand widget (+)"
            aria-label="Expand widget"
          >
            <Plus className="w-3 h-3" />
          </button>
        </div>
      ) : (
        <div
          ref={rootRef}
          onMouseDown={handleStartNativeDrag}
          className="w-[348px] rounded-[28px] border border-white/[0.22] bg-[#1a1a1c]/68 backdrop-blur-2xl px-5 py-4 text-zinc-200 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.28),inset_0_-1px_0_0_rgba(255,255,255,0.10)] space-y-3.5"
        >
          {/* Apple-Clean Header Bar (drag handle) */}
          <div className="flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing">
            <div className="flex items-center gap-2">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0 text-zinc-300"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 2L20 9.5L12 19L4 9.5L12 2Z" fill="currentColor" fillOpacity="0.16" />
                <path d="M12 2V19M4 9.5H20" opacity="0.45" />
                <path d="M12 19C12 21 14 21.5 15.5 22.5" />
              </svg>
              <span className="text-[13px] font-semibold tracking-tight text-zinc-200">
                Kite
              </span>
              {data?.todayYmd && (
                <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                  {data.todayYmd}
                </span>
              )}
            </div>

            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => void fetchSummary()}
                className="rounded-full p-1.5 text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.08] transition-colors"
                title="Refresh now"
              >
                <RefreshCw className="w-3 h-3" />
              </button>
              <a
                href="/"
                target="_blank"
                rel="noreferrer"
                className="rounded-full p-1.5 text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.08] transition-colors"
                title="Open full Kite workspace"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="rounded-full p-1.5 text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.10] transition-colors"
                title="Reduce widget (-)"
                aria-label="Reduce widget"
              >
                <Minus className="w-3 h-3" />
              </button>
            </div>
          </div>

          {/* Loading or Sign-In State */}
          {handoffSent ? (
            <div className="py-6 text-center space-y-1.5">
              <p className="text-[13px] font-semibold text-zinc-200">
                Connected to Kite Widget
              </p>
              <p className="text-[11.5px] text-zinc-400">
                You can close this browser tab now.
              </p>
            </div>
          ) : loading ? (
            <div className="py-8 text-center text-xs font-medium text-zinc-500">
              Syncing…
            </div>
          ) : data?.needsSignIn ? (
            <div className="space-y-3 pt-2 border-t border-white/[0.08]">
              <p className="text-[12px] text-zinc-400 leading-relaxed">
                Sign in once to connect your live Kite workspace.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-zinc-200 text-zinc-950 font-semibold text-xs py-2.5 hover:bg-white transition-colors disabled:opacity-50"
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
                  className="w-full rounded-xl border border-white/[0.12] bg-black/30 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
                />
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="flex-1 rounded-xl border border-white/[0.12] bg-black/30 px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
                  />
                  <button
                    type="submit"
                    disabled={authBusy || !email.trim() || !password}
                    className="rounded-xl bg-white/[0.14] hover:bg-white/[0.22] px-3 py-1.5 text-xs font-semibold text-zinc-100 disabled:opacity-40"
                  >
                    Sign in
                  </button>
                </div>
              </form>
              {authError && (
                <p className="text-[11px] text-zinc-400">{authError}</p>
              )}
            </div>
          ) : data?.error ? (
            <div className="text-xs text-zinc-400 pt-2 border-t border-white/[0.08]">
              {data.error}
            </div>
          ) : (
            <>
              {/* 1. APPLE LIVE-ACTIVITY FOCUS FLIGHT SECTION */}
              {isFlightActive && flight && (
                <div className="pt-1 space-y-2.5">
                  <div className="flex items-baseline justify-between">
                    <div className="flex items-baseline gap-2">
                      <span className="text-[28px] font-light tracking-tight tabular-nums leading-none text-zinc-100">
                        {flight.phase === "landed"
                          ? "Landed"
                          : formatMMSS(flightMetrics.remainingSec)}
                      </span>
                      {flight.isPaused && flight.phase === "airborne" && (
                        <span className="text-[11px] font-medium text-zinc-400">
                          Holding
                        </span>
                      )}
                    </div>
                    <span className="text-[11.5px] font-medium tabular-nums text-zinc-400">
                      {flightMetrics.pct}%
                    </span>
                  </div>

                  {/* Exact Apple Live-Activity Track: JFK ━━━ (✈ glow) ┄┄┄┄ BOS */}
                  <div className="flex items-center gap-2.5">
                    <span className="text-[12px] font-semibold tracking-wide text-zinc-200 shrink-0">
                      {flight.originCode}
                    </span>

                    <div className="relative flex-1 h-5 flex items-center">
                      {/* Remaining dashed track */}
                      <div
                        className="w-full border-t-[1.5px] border-dashed border-white/25"
                        aria-hidden="true"
                      />
                      {/* Completed solid white track */}
                      <div
                        className="absolute left-0 h-[2px] rounded-full bg-white/90 transition-all duration-500"
                        style={{
                          width: `${Math.max(4, Math.min(96, flightMetrics.pct))}%`,
                        }}
                      />
                      {/* Glowing Apple-blue airplane indicator */}
                      <div
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center justify-center transition-all duration-500"
                        style={{
                          left: `${Math.max(5, Math.min(95, flightMetrics.pct))}%`,
                        }}
                      >
                        <span
                          className={`absolute h-5 w-5 rounded-full blur-[3px] ${
                            flight.phase === "landed"
                              ? "bg-emerald-400/35"
                              : "bg-sky-400/35"
                          }`}
                        />
                        <span
                          className={`relative flex h-4 w-4 items-center justify-center rounded-full ${
                            flight.phase === "landed"
                              ? "bg-emerald-400/20 text-emerald-300"
                              : "bg-sky-400/20 text-sky-400"
                          }`}
                        >
                          <Plane className="w-2.5 h-2.5 rotate-45 fill-current" />
                        </span>
                      </div>
                    </div>

                    <span className="text-[12px] font-semibold tracking-wide text-zinc-200 shrink-0">
                      {flight.destCode}
                    </span>
                  </div>

                  <p className="text-[11.5px] text-zinc-400 truncate">
                    {flight.objective ||
                      `${flight.originCity} to ${flight.destCity}`}
                  </p>
                </div>
              )}

              {/* 2. MY DAY TIMELINE */}
              {blocks.length > 0 && (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                    <span>My Day</span>
                    <span className="font-normal text-zinc-500 tabular-nums">
                      {blocks.length} blocks
                    </span>
                  </div>
                  <div className="space-y-1">
                    {blocks.slice(0, 4).map((b) => (
                      <div
                        key={b.id}
                        className={`flex items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 text-[12px] transition-colors ${
                          b.isCurrent
                            ? "bg-white/[0.09] text-zinc-100 font-medium"
                            : "text-zinc-300"
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span
                            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                              b.isCurrent
                                ? "bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]"
                                : b.completed
                                ? "bg-zinc-600"
                                : "bg-zinc-500/60"
                            }`}
                          />
                          <span
                            className={`truncate ${
                              b.completed ? "line-through text-zinc-500" : ""
                            }`}
                          >
                            {b.title}
                          </span>
                        </span>
                        <span
                          className={`text-[11px] tabular-nums shrink-0 ${
                            b.isCurrent ? "text-zinc-200" : "text-zinc-500"
                          }`}
                        >
                          {format12h(b.startTime)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 3. APPLE REMINDERS-STYLE TODAY TASKS */}
              <div className="pt-3 border-t border-white/[0.08] space-y-2">
                <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                  <span>Today</span>
                  <span className="font-normal text-zinc-500 tabular-nums">
                    {tasksDone} of {tasksTotal}
                  </span>
                </div>
                {tasks.length === 0 ? (
                  <p className="text-[12px] text-zinc-500">All clear today.</p>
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
                          className="w-full flex items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left text-[12.5px] hover:bg-white/[0.06] transition-colors"
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                              isDone
                                ? "border-zinc-300 bg-zinc-300 text-zinc-950"
                                : "border-white/25 bg-transparent text-transparent"
                            }`}
                          >
                            <Check className="w-2.5 h-2.5" strokeWidth={3} />
                          </span>
                          <span
                            className={`flex-1 truncate ${
                              isDone
                                ? "text-zinc-500 line-through"
                                : "text-zinc-200"
                            }`}
                          >
                            {taskItem.title}
                          </span>
                          {taskItem.courseCode && (
                            <span className="text-[10.5px] text-zinc-500 shrink-0">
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
                <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
                  {journey && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                        <span>Journey</span>
                        <span className="font-normal text-zinc-400 tabular-nums">
                          {journey.percentage}%
                        </span>
                      </div>
                      <div className="text-[12.5px] font-medium text-zinc-200 truncate">
                        {journey.activeMilestone?.title || journey.title}
                      </div>
                      {journey.activeMilestone &&
                        journey.activeMilestone.subTotal > 0 && (
                          <div className="text-[11px] text-zinc-500 tabular-nums">
                            {journey.activeMilestone.subDone} of{" "}
                            {journey.activeMilestone.subTotal} sub-milestones
                          </div>
                        )}
                      <div className="h-[3px] w-full rounded-full bg-white/[0.10] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-zinc-200/90"
                          style={{ width: `${journey.percentage}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {study && (
                    <div className="flex items-center justify-between gap-2 text-[11.5px] text-zinc-400">
                      <span className="truncate">
                        {study.activeSubtopic || study.title}
                      </span>
                      <span className="font-medium text-zinc-300 tabular-nums shrink-0">
                        {study.percentage}%
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* 5. LIVE CANVAS GRADES */}
              {grades.length > 0 && (
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                    <span>Grades</span>
                    <span className="font-normal text-zinc-500 tabular-nums">
                      {grades.length}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {grades.slice(0, 6).map((g) => (
                      <span
                        key={g.courseCode}
                        className="rounded-full border border-white/[0.10] bg-white/[0.05] px-2.5 py-0.5 text-[11px] tabular-nums text-zinc-300"
                      >
                        {g.courseCode.slice(0, 10)}{" "}
                        <strong className="font-semibold text-zinc-100">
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

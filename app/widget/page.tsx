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
import {
  DesktopWidgetCard,
  DesktopWidgetType,
  WIDGET_DIMENSIONS,
  WidgetSummaryData,
} from "@/components/widget/DesktopWidgetCards";

interface WidgetSummaryPayload extends WidgetSummaryData {
  error?: string;
  needsSignIn?: boolean;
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

function formatShortDate(ymd?: string): string {
  if (!ymd || !ymd.includes("-")) return "Today";
  const parts = ymd.split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return ymd;
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  return dt.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

// Battery-friendly poll interval: 60s when visible, 0 when hidden/occluded
const POLL_INTERVAL_MS = 60_000;

function KiteWidgetInner() {
  const searchParams = useSearchParams();
  const token = (searchParams.get("token") || "").trim();
  const isTransparent = searchParams.get("transparent") === "1";
  const isBrowserHandoff = searchParams.get("handoff") === "1";
  const isSpotlight = searchParams.get("spotlight") === "1";
  const rawType = (searchParams.get("type") || "overview").trim();
  const widgetType: DesktopWidgetType =
    rawType in WIDGET_DIMENSIONS
      ? (rawType as DesktopWidgetType)
      : "overview";

  const [data, setData] = useState<WidgetSummaryPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [handoffSent, setHandoffSent] = useState<boolean>(false);
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<"today" | "day" | "stats">("today");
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
          width:
            collapsed || widgetType !== "overview"
              ? Math.ceil(rect.width) || WIDGET_DIMENSIONS[widgetType].width
              : 300,
          height:
            Math.ceil(rect.height) || WIDGET_DIMENSIONS[widgetType].height,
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
  }, [collapsed, data, activeTab, widgetType]);

  const handleQuickAddTask = async (title: string): Promise<boolean> => {
    try {
      const res = await fetch("/api/widget/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: "quick_add_task", title }),
      });
      if (!res.ok) return false;
      void fetchSummary();
      return true;
    } catch {
      return false;
    }
  };

  const handleStartQuickFlight = async (
    minutes: number,
    objective?: string
  ): Promise<void> => {
    try {
      const res = await fetch("/api/widget/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token,
          action: "start_quick_flight",
          minutes,
          objective,
        }),
      });
      if (res.ok) {
        void fetchSummary();
      }
    } catch {}
  };

  const handleToggleFlightPause = async (): Promise<void> => {
    try {
      const res = await fetch("/api/widget/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, action: "toggle_flight_pause" }),
      });
      if (res.ok) {
        void fetchSummary();
      }
    } catch {}
  };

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
  const nextBlock =
    blocks.find((b) => b.isCurrent) || blocks.find((b) => !b.completed) || null;
  const grades = data?.grades || [];
  const journey = data?.journey || null;
  const study = data?.study || null;

  const glassSurfaceClass = isTransparent
    ? "bg-black/[0.22]"
    : "bg-[#161618]/88 backdrop-blur-2xl";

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
        WebkitFontSmoothing: "antialiased",
      }}
      className={
        isTransparent
          ? "flex justify-center select-none"
          : "min-h-screen bg-[#0a0a0c] p-4 flex items-start justify-center select-none"
      }
    >
      {widgetType !== "overview" && !loading && !data?.needsSignIn && !handoffSent && !data?.error ? (
        <DesktopWidgetCard
          type={widgetType}
          data={data}
          glassSurfaceClass={glassSurfaceClass}
          isSpotlight={isSpotlight}
          optimisticDone={optimisticDone}
          flightMetrics={flightMetrics}
          onToggleTask={(id, done) => void handleToggleTask(id, done)}
          onQuickAddTask={handleQuickAddTask}
          onStartQuickFlight={handleStartQuickFlight}
          onToggleFlightPause={handleToggleFlightPause}
          onStartNativeDrag={handleStartNativeDrag}
          rootRef={rootRef}
        />
      ) : collapsed ? (
        <div
          ref={rootRef}
          onMouseDown={handleStartNativeDrag}
          className={`inline-flex items-center gap-2 rounded-full border border-white/[0.18] ${glassSurfaceClass} px-3.5 py-1.5 text-[11.5px] text-white/90 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.34),inset_0_-0.5px_0_0_rgba(255,255,255,0.10)] cursor-grab active:cursor-grabbing`}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 shrink-0 text-white/75"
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
            <span className="font-medium tabular-nums text-white/90 flex items-center gap-1.5">
              <span>{flight.originCode}</span>
              <span className="text-sky-400">✈</span>
              <span>{flight.destCode}</span>
              <span className="text-white/55">
                {flight.phase === "landed"
                  ? "Landed"
                  : formatMMSS(flightMetrics.remainingSec)}
              </span>
            </span>
          ) : (
            <span className="text-white/80 font-medium tabular-nums">
              {tasksRemaining === 0 ? "All clear" : `${tasksRemaining} left`}
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            className="rounded-full bg-white/[0.10] hover:bg-white/[0.20] p-0.5 text-white/80 transition-colors"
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
          className={`group w-[300px] rounded-[28px] border border-white/[0.18] ${glassSurfaceClass} px-4 pt-3 pb-3.5 text-white/90 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.34),inset_0_-0.5px_0_0_rgba(255,255,255,0.10)] space-y-2.5`}
        >
          {/* Whisper-Quiet Top Bar (Drag Handle) */}
          <div className="flex items-center justify-between gap-2 cursor-grab active:cursor-grabbing">
            <div className="flex items-center gap-1.5">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5 shrink-0 text-white/65"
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
              <span className="text-[11px] font-semibold tracking-tight text-white/60">
                {formatShortDate(data?.todayYmd)}
              </span>
            </div>

            <div className="flex items-center gap-0.5 opacity-30 group-hover:opacity-100 transition-opacity duration-200">
              <button
                type="button"
                onClick={() => void fetchSummary()}
                className="rounded-full p-1 text-white/70 hover:text-white hover:bg-white/[0.10] transition-colors"
                title="Refresh"
              >
                <RefreshCw className="w-2.5 h-2.5" />
              </button>
              <a
                href="/"
                target="_blank"
                rel="noreferrer"
                className="rounded-full p-1 text-white/70 hover:text-white hover:bg-white/[0.10] transition-colors"
                title="Open Kite"
              >
                <ExternalLink className="w-2.5 h-2.5" />
              </a>
              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="rounded-full p-1 text-white/70 hover:text-white hover:bg-white/[0.10] transition-colors"
                title="Collapse (-)"
                aria-label="Collapse widget"
              >
                <Minus className="w-2.5 h-2.5" />
              </button>
            </div>
          </div>

          {/* Auth / Loading States */}
          {handoffSent ? (
            <div className="py-4 text-center space-y-1">
              <p className="text-[12.5px] font-semibold text-white/90">
                Connected to Kite
              </p>
              <p className="text-[11px] text-white/50">
                You can close this tab now.
              </p>
            </div>
          ) : loading ? (
            <div className="py-6 text-center text-[11.5px] font-medium text-white/40">
              Syncing…
            </div>
          ) : data?.needsSignIn ? (
            <div className="space-y-2.5 pt-1">
              <p className="text-[11.5px] text-white/55">
                Sign in once to connect your live Kite workspace.
              </p>
              <button
                type="button"
                disabled={authBusy}
                onClick={handleGoogleSignIn}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-2xl bg-white/90 text-black font-semibold text-[11.5px] py-2 hover:bg-white transition-colors disabled:opacity-50"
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
                  className="w-full rounded-xl border border-white/[0.12] bg-black/25 px-2.5 py-1.5 text-[11.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
                />
                <div className="flex gap-1.5">
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Password"
                    className="flex-1 rounded-xl border border-white/[0.12] bg-black/25 px-2.5 py-1.5 text-[11.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
                  />
                  <button
                    type="submit"
                    disabled={authBusy || !email.trim() || !password}
                    className="rounded-xl bg-white/[0.14] hover:bg-white/[0.22] px-2.5 py-1.5 text-[11.5px] font-semibold text-white disabled:opacity-40"
                  >
                    Sign in
                  </button>
                </div>
              </form>
              {authError && (
                <p className="text-[10.5px] text-white/50">{authError}</p>
              )}
            </div>
          ) : data?.error ? (
            <div className="text-[11.5px] text-white/50 py-2">{data.error}</div>
          ) : (
            <>
              {/* SCULPTURAL APPLE HERO: Live Activity Flight OR Weather-Style Focus Metric */}
              {isFlightActive && flight ? (
                <div className="space-y-1.5">
                  <div className="flex items-baseline justify-between">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[26px] font-light tracking-[-0.03em] tabular-nums leading-none text-white/95">
                        {flight.phase === "landed"
                          ? "Landed"
                          : formatMMSS(flightMetrics.remainingSec)}
                      </span>
                      {flight.isPaused && flight.phase === "airborne" && (
                        <span className="text-[10.5px] font-medium text-white/45">
                          Holding
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] font-medium tabular-nums text-white/45">
                      {flightMetrics.pct}%
                    </span>
                  </div>

                  {/* Exact Apple Live-Activity Track: JFK ━━━ (✈ glow) ┄┄┄ BOS */}
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold tracking-wide text-white/85 shrink-0">
                      {flight.originCode}
                    </span>
                    <div className="relative flex-1 h-4 flex items-center">
                      <div
                        className="w-full border-t-[1.5px] border-dashed border-white/25"
                        aria-hidden="true"
                      />
                      <div
                        className="absolute left-0 h-[2px] rounded-full bg-white/90 transition-all duration-500"
                        style={{
                          width: `${Math.max(4, Math.min(96, flightMetrics.pct))}%`,
                        }}
                      />
                      <div
                        className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex items-center justify-center transition-all duration-500"
                        style={{
                          left: `${Math.max(5, Math.min(95, flightMetrics.pct))}%`,
                        }}
                      >
                        <span
                          className={`absolute h-4 w-4 rounded-full blur-[3px] ${
                            flight.phase === "landed"
                              ? "bg-emerald-400/40"
                              : "bg-sky-400/40"
                          }`}
                        />
                        <span
                          className={`relative flex h-3.5 w-3.5 items-center justify-center rounded-full ${
                            flight.phase === "landed"
                              ? "bg-emerald-400/20 text-emerald-300"
                              : "bg-sky-400/20 text-sky-400"
                          }`}
                        >
                          <Plane className="w-2 h-2 rotate-45 fill-current" />
                        </span>
                      </div>
                    </div>
                    <span className="text-[11px] font-semibold tracking-wide text-white/85 shrink-0">
                      {flight.destCode}
                    </span>
                  </div>

                  {flight.objective && (
                    <p className="text-[10.5px] text-white/45 truncate leading-tight">
                      {flight.objective}
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex items-end justify-between gap-3">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[34px] font-extralight tracking-[-0.04em] leading-none tabular-nums text-white/92">
                      {tasksRemaining}
                    </span>
                    <span className="text-[11px] font-medium text-white/45">
                      {tasksRemaining === 0
                        ? "all clear"
                        : tasksRemaining === 1
                        ? "task left"
                        : "tasks left"}
                    </span>
                  </div>

                  <div className="text-right min-w-0 space-y-0.5 pb-0.5">
                    {nextBlock && (
                      <div className="flex items-center justify-end gap-1.5 text-[11px] text-white/75 min-w-0">
                        <span
                          className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                            nextBlock.isCurrent
                              ? "bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.85)]"
                              : "bg-white/35"
                          }`}
                        />
                        <span className="truncate max-w-[105px]">
                          {nextBlock.title}
                        </span>
                        <span className="text-white/45 tabular-nums shrink-0">
                          {format12h(nextBlock.startTime)}
                        </span>
                      </div>
                    )}
                    {journey && (
                      <div className="text-[10.5px] text-white/45 tabular-nums">
                        Journey · <span className="text-white/75">{journey.percentage}%</span>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* APPLE SEGMENTED CAPSULE */}
              <div className="grid grid-cols-3 rounded-full bg-white/[0.06] p-[2px] text-[10.5px] font-medium">
                {(
                  [
                    { id: "today", label: "Today" },
                    { id: "day", label: "Schedule" },
                    { id: "stats", label: "Progress" },
                  ] as const
                ).map((tab) => {
                  const active = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`rounded-full py-[3px] transition-all duration-150 ${
                        active
                          ? "bg-white/[0.15] text-white shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
                          : "text-white/45 hover:text-white/75"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {/* ULTRA-COMPACT TAB BODY */}
              {activeTab === "today" && (
                <div className="space-y-2">
                  {tasks.length === 0 ? (
                    <p className="py-2 text-center text-[11.5px] text-white/40">
                      Nothing due today.
                    </p>
                  ) : (
                    <div className="space-y-[1px]">
                      {tasks.slice(0, 4).map((taskItem) => {
                        const isDone =
                          optimisticDone[taskItem.id] !== undefined
                            ? optimisticDone[taskItem.id]
                            : taskItem.done;
                        const dueClean = taskItem.dueDate
                          ? taskItem.dueDate.slice(0, 10)
                          : null;
                        let duePill: { label: string; cls: string } | null = null;
                        if (dueClean && data?.todayYmd) {
                          const d = new Date(`${dueClean}T00:00:00`);
                          const b = new Date(`${data.todayYmd.slice(0, 10)}T00:00:00`);
                          const diff = Math.round(
                            (d.getTime() - b.getTime()) / 86400000
                          );
                          if (!isDone && diff < 0) {
                            duePill = {
                              label: `${Math.abs(diff)}d late`,
                              cls: "text-rose-300 bg-rose-500/20 px-1.5 py-[1px] rounded-full",
                            };
                          } else if (!isDone && diff === 0) {
                            duePill = {
                              label: "Today",
                              cls: "text-amber-200 bg-amber-500/20 px-1.5 py-[1px] rounded-full",
                            };
                          } else if (!isDone && diff === 1) {
                            duePill = {
                              label: "Tmrw",
                              cls: "text-sky-300 bg-sky-500/15 px-1.5 py-[1px] rounded-full",
                            };
                          } else if (!Number.isNaN(d.getTime())) {
                            duePill = {
                              label: d.toLocaleDateString("en-US", {
                                month: "short",
                                day: "numeric",
                              }),
                              cls: "text-white/40",
                            };
                          }
                        }
                        return (
                          <button
                            key={taskItem.id}
                            type="button"
                            onClick={() =>
                              void handleToggleTask(taskItem.id, isDone)
                            }
                            className="w-full flex items-center gap-2 rounded-lg px-1 py-[3.5px] text-left text-[12px] hover:bg-white/[0.06] transition-colors"
                          >
                            <span
                              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border transition-colors ${
                                isDone
                                  ? "border-white/75 bg-white/80 text-black"
                                  : "border-white/30 bg-transparent text-transparent"
                              }`}
                            >
                              <Check className="w-2 h-2" strokeWidth={3.2} />
                            </span>
                            <span
                              className={`flex-1 truncate leading-tight ${
                                isDone
                                  ? "text-white/35 line-through"
                                  : "text-white/85"
                              }`}
                            >
                              {taskItem.title}
                            </span>
                            {taskItem.courseCode && (
                              <span className="text-[10px] text-white/35 shrink-0">
                                {taskItem.courseCode.slice(0, 8)}
                              </span>
                            )}
                            {duePill && (
                              <span
                                className={`text-[9.5px] font-medium tabular-nums shrink-0 ${duePill.cls}`}
                              >
                                {duePill.label}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {journey && (
                    <div className="pt-1.5 border-t border-white/[0.08] space-y-1">
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="truncate text-white/60">
                          {journey.activeMilestone?.title || journey.title}
                        </span>
                        <span className="tabular-nums text-white/45 shrink-0">
                          {journey.percentage}%
                        </span>
                      </div>
                      <div className="h-[2px] w-full rounded-full bg-white/[0.10] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-white/80 transition-all duration-500"
                          style={{ width: `${journey.percentage}%` }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {activeTab === "day" && (
                <div className="space-y-0.5">
                  {blocks.length === 0 ? (
                    <p className="py-2 text-center text-[11.5px] text-white/40">
                      No blocks scheduled.
                    </p>
                  ) : (
                    blocks.slice(0, 5).map((b) => (
                      <div
                        key={b.id}
                        className={`flex items-center justify-between gap-2.5 rounded-lg px-2 py-[4px] text-[11.5px] ${
                          b.isCurrent
                            ? "bg-white/[0.09] text-white font-medium"
                            : "text-white/75"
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
                          <span
                            className={`truncate ${
                              b.completed ? "line-through text-white/35" : ""
                            }`}
                          >
                            {b.title}
                          </span>
                        </span>
                        <span
                          className={`text-[10.5px] tabular-nums shrink-0 ${
                            b.isCurrent ? "text-white/85" : "text-white/40"
                          }`}
                        >
                          {format12h(b.startTime)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}

              {activeTab === "stats" && (
                <div className="space-y-2">
                  {grades.length > 0 && (
                    <div className="grid grid-cols-2 gap-1.5">
                      {grades.slice(0, 6).map((g) => (
                        <div
                          key={g.courseCode}
                          className="flex items-center justify-between rounded-xl bg-white/[0.05] px-2.5 py-1.5 text-[11px] tabular-nums"
                        >
                          <span className="truncate text-white/55 pr-1">
                            {g.courseCode.slice(0, 8)}
                          </span>
                          <span className="font-semibold text-white/90 shrink-0">
                            {Number(g.score).toFixed(1)}%
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(journey || study) && (
                    <div className="space-y-1.5 pt-1 border-t border-white/[0.08]">
                      {journey && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[10.5px]">
                            <span className="truncate text-white/65">
                              {journey.activeMilestone?.title || journey.title}
                            </span>
                            <span className="tabular-nums text-white/50">
                              {journey.percentage}%
                            </span>
                          </div>
                          <div className="h-[2px] w-full rounded-full bg-white/[0.10] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-white/80"
                              style={{ width: `${journey.percentage}%` }}
                            />
                          </div>
                        </div>
                      )}
                      {study && (
                        <div className="flex items-center justify-between text-[10.5px] text-white/50">
                          <span className="truncate pr-2">
                            {study.activeSubtopic || study.title}
                          </span>
                          <span className="tabular-nums text-white/75 shrink-0">
                            {study.percentage}%
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  {grades.length === 0 && !journey && !study && (
                    <p className="py-2 text-center text-[11.5px] text-white/40">
                      No progress data yet.
                    </p>
                  )}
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

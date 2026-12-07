"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  QueuedStudyJump,
  TaskContextSnapshot,
  TaskItem,
  WorkspaceConfig,
  WorkspaceTab,
} from "@/types/taskit";
import { computeSyllabusProgress } from "@/types/study";
import { useSpotify } from "@/components/player/SpotifyProvider";
import { FocusFlightWidget } from "@/components/myview/FocusFlightWidget";
import {
  computeMyDayLiveTelemetry,
  EnrichedMyDayBlock,
  formatTime12h,
  getLocalDateYMD,
  isTaskDoneStatus,
} from "@/utils/myDayUtils";
import {
  AmbientSoundType,
  getAmbientMixer,
} from "@/utils/music/ambientMixer";
import {
  ArrowUpRight,
  Check,
  Disc3,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  Waves,
  X,
} from "lucide-react";

export interface MyViewOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  tasks: TaskItem[];
  workspaceConfig: WorkspaceConfig;
  initialPinnedTaskId?: string | null;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onUpdateTask: (taskId: string, updates: Partial<TaskItem>) => void;
  onToggleMyDayBlockComplete: (block: EnrichedMyDayBlock) => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onJumpToStudy?: (jump: QueuedStudyJump) => void;
  onSyncCanvasApi?: (
    baseUrl: string,
    accessToken: string
  ) => Promise<{
    coursesCount: number;
    assignmentsImported: number;
    autoCompleted: number;
    announcementsCount: number;
  }>;
  onOpenCanvasSync?: () => void;
  onOpenCanvasSettings?: () => void;
  onPurgeOverdueCanvasTasks?: (taskIds: string[]) => Promise<void> | void;
  onShowToast: (msg: string) => void;
}

const CARD_CLASS =
  "rounded-2xl border border-white/[0.08] bg-zinc-900/40 p-5 sm:p-6";

const AMBIENT_CYCLE: Array<{ id: AmbientSoundType; label: string }> = [
  { id: "off", label: "Ambient" },
  { id: "rain", label: "Rain" },
  { id: "brown_noise", label: "Brown" },
  { id: "cafe", label: "Café" },
  { id: "vinyl", label: "Vinyl" },
];

const QUICK_MUSIC_PILLS: Array<{ label: string; prompt: string }> = [
  {
    label: "Daily",
    prompt:
      "Play a balanced Daily Mix of 7 singular studio songs matched to my Taste DNA.",
  },
  {
    label: "Focus",
    prompt:
      "Play 7 steady, low-distraction singular studio tracks suited for deep focus matched to my Taste DNA.",
  },
  {
    label: "Chill",
    prompt:
      "Play a chill, laid-back set of singular studio songs matched to my Taste DNA.",
  },
  {
    label: "Energy",
    prompt:
      "Lift the energy! Play upbeat singular studio tracks matched to my Taste DNA.",
  },
];

function formatDurationMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function getGreeting(hour: number): string {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function scoreToLetter(score: number): string {
  if (score >= 93) return "A";
  if (score >= 90) return "A-";
  if (score >= 87) return "B+";
  if (score >= 83) return "B";
  if (score >= 80) return "B-";
  if (score >= 77) return "C+";
  if (score >= 73) return "C";
  if (score >= 70) return "C-";
  if (score >= 67) return "D+";
  if (score >= 60) return "D";
  return "F";
}

function formatRelativeTime(iso?: string | null): string {
  if (!iso) return "not synced";
  const ts = new Date(iso).getTime();
  if (isNaN(ts)) return "synced";
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60_000));
  if (diffMin < 1) return "just now";
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return `${Math.round(diffHr / 24)}d ago`;
}

function formatDueCountdown(dueYmd: string, todayYmd: string): string {
  const t = new Date(`${todayYmd}T00:00:00`).getTime();
  const d = new Date(`${dueYmd}T00:00:00`).getTime();
  if (isNaN(t) || isNaN(d)) return dueYmd;
  const diff = Math.round((d - t) / 86400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Tomorrow";
  if (diff <= 7) return `${diff}d`;
  return new Date(`${dueYmd}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

export const MyViewOverlay: React.FC<MyViewOverlayProps> = React.memo(
  ({
    isOpen,
    onClose,
    tasks,
    workspaceConfig,
    initialPinnedTaskId,
    onUpdateWorkspaceConfig,
    onUpdateTask,
    onToggleMyDayBlockComplete,
    onSelectTab,
    onSyncCanvasApi,
    onOpenCanvasSync,
    onOpenCanvasSettings,
    onPurgeOverdueCanvasTasks,
    onShowToast,
  }) => {
    const {
      playback,
      likedTrackIds,
      djBusy,
      djSpeaking,
      lastDjMessage,
      voiceSupported,
      voiceStatus,
      triggerVoiceListen,
      togglePlayPause,
      skipNext,
      skipPrev,
      seekTo,
      changeVolume,
      toggleShuffle,
      cycleRepeat,
      loveTrack,
      dislikeAndBlockTrack,
      executeDJCommand,
    } = useSpotify();

    const [now, setNow] = useState<Date>(() => new Date());
    const [use24Hour, setUse24Hour] = useState(false);
    const [zenMode, setZenMode] = useState(false);
    const [pinnedTaskId, setPinnedTaskId] = useState<string | null>(
      initialPinnedTaskId || null
    );
    const [breadcrumbDraft, setBreadcrumbDraft] = useState("");
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [canvasSyncing, setCanvasSyncing] = useState(false);
    const [purgingOverdue, setPurgingOverdue] = useState(false);
    const [academicTab, setAcademicTab] = useState<"upcoming" | "announcements">(
      "upcoming"
    );
    const [chromeIdle, setChromeIdle] = useState(false);
    const [ambientSound, setAmbientSound] = useState<AmbientSoundType>(() =>
      getAmbientMixer().getSound()
    );

    useEffect(() => {
      if (isOpen && initialPinnedTaskId) {
        setPinnedTaskId(initialPinnedTaskId);
      }
    }, [isOpen, initialPinnedTaskId]);

    useEffect(() => {
      if (!isOpen) return;
      setNow(new Date());
      const id = window.setInterval(() => setNow(new Date()), 1000);
      return () => window.clearInterval(id);
    }, [isOpen]);

    useEffect(() => {
      if (!isOpen) return;
      const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
      syncFs();
      document.addEventListener("fullscreenchange", syncFs);
      return () => document.removeEventListener("fullscreenchange", syncFs);
    }, [isOpen]);

    useEffect(() => {
      if (!isOpen || typeof navigator === "undefined") return;
      const nav = navigator as unknown as {
        wakeLock?: {
          request: (
            type: "screen"
          ) => Promise<{ release: () => Promise<void> }>;
        };
      };
      let sentinel: { release: () => Promise<void> } | null = null;
      nav.wakeLock
        ?.request("screen")
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
      return () => {
        sentinel?.release().catch(() => {});
      };
    }, [isOpen]);

    useEffect(() => {
      if (!isOpen) return;
      let timer: number | null = null;
      const bump = () => {
        setChromeIdle(false);
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => setChromeIdle(true), 4500);
      };
      bump();
      window.addEventListener("mousemove", bump);
      window.addEventListener("keydown", bump);
      window.addEventListener("touchstart", bump);
      return () => {
        if (timer !== null) window.clearTimeout(timer);
        window.removeEventListener("mousemove", bump);
        window.removeEventListener("keydown", bump);
        window.removeEventListener("touchstart", bump);
      };
    }, [isOpen]);

    const toggleFullscreen = useCallback(() => {
      if (typeof document === "undefined") return;
      if (document.fullscreenElement) {
        void document.exitFullscreen().catch(() => {});
      } else {
        void document.documentElement.requestFullscreen().catch(() => {});
      }
    }, []);

    useEffect(() => {
      if (!isOpen) return;
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        if (e.key === "Escape") {
          e.preventDefault();
          if (document.fullscreenElement) {
            void document.exitFullscreen().catch(() => {});
          }
          onClose();
        } else if (
          (e.key === "f" || e.key === "F") &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey
        ) {
          e.preventDefault();
          toggleFullscreen();
        } else if (
          (e.key === "z" || e.key === "Z") &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey
        ) {
          e.preventDefault();
          setZenMode((z) => !z);
        } else if (
          e.code === "Space" &&
          !e.metaKey &&
          !e.ctrlKey &&
          !e.altKey
        ) {
          e.preventDefault();
          void togglePlayPause();
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [isOpen, onClose, toggleFullscreen, togglePlayPause]);

    const cycleAmbient = () => {
      const idx = AMBIENT_CYCLE.findIndex((a) => a.id === ambientSound);
      const next = AMBIENT_CYCLE[(idx + 1) % AMBIENT_CYCLE.length];
      setAmbientSound(next.id);
      getAmbientMixer().setSound(next.id);
    };

    const nowMinutesOfDay = now.getHours() * 60 + now.getMinutes();
    const todayYmd = getLocalDateYMD(now);

    const telemetry = useMemo(
      () =>
        computeMyDayLiveTelemetry(
          workspaceConfig.myDaySchedule,
          tasks,
          nowMinutesOfDay
        ),
      [workspaceConfig.myDaySchedule, tasks, nowMinutesOfDay]
    );

    const staleOverdueCanvasTasks = useMemo(() => {
      return tasks.filter((t) => {
        if (t.type === "header" || !t.is_canvas_assignment) return false;
        if (isTaskDoneStatus(t)) return false;
        if (!t.due_date) return false;
        return t.due_date.slice(0, 10) < todayYmd;
      });
    }, [tasks, todayYmd]);

    const todayTasks = useMemo(() => {
      const real = tasks.filter((t) => t.type !== "header");
      const dueOrToday = real.filter((t) => {
        const ymd = t.due_date ? t.due_date.slice(0, 10) : null;
        if (t.is_canvas_assignment && ymd && ymd < todayYmd) {
          return false;
        }
        if (t.section_group === "TODAY") return true;
        if (ymd) return ymd <= todayYmd;
        return false;
      });
      const pool =
        dueOrToday.length > 0
          ? dueOrToday
          : real.filter(
              (t) =>
                !(
                  t.is_canvas_assignment &&
                  t.due_date &&
                  t.due_date.slice(0, 10) < todayYmd
                )
            );
      return [...pool].sort((a, b) => {
        const aDone = isTaskDoneStatus(a);
        const bDone = isTaskDoneStatus(b);
        if (aDone !== bDone) return aDone ? 1 : -1;
        return a.order_index - b.order_index;
      });
    }, [tasks, todayYmd]);

    const doneTodayCount = useMemo(
      () => todayTasks.filter((t) => isTaskDoneStatus(t)).length,
      [todayTasks]
    );

    const canvasApi = workspaceConfig.canvasApi;
    const canvasConnected = Boolean(
      canvasApi?.baseUrl?.trim() && canvasApi?.accessToken?.trim()
    );
    const canvasCourses = useMemo(
      () => (Array.isArray(canvasApi?.courses) ? canvasApi!.courses! : []),
      [canvasApi]
    );
    const canvasAnnouncements = useMemo(
      () =>
        Array.isArray(canvasApi?.announcements)
          ? canvasApi!.announcements!.slice(0, 5)
          : [],
      [canvasApi]
    );

    const avgCanvasScore = useMemo(() => {
      const scored = canvasCourses.filter(
        (c) => typeof c.currentScore === "number" && !isNaN(c.currentScore)
      );
      if (scored.length === 0) return null;
      const sum = scored.reduce((acc, c) => acc + (c.currentScore || 0), 0);
      return Math.round((sum / scored.length) * 10) / 10;
    }, [canvasCourses]);

    const upcomingCanvasTasks = useMemo(() => {
      return tasks
        .filter((t) => {
          if (t.type === "header" || !t.is_canvas_assignment) return false;
          if (isTaskDoneStatus(t)) return false;
          if (!t.due_date) return false;
          return t.due_date.slice(0, 10) >= todayYmd;
        })
        .sort((a, b) =>
          (a.due_date || "9999").localeCompare(b.due_date || "9999")
        )
        .slice(0, 6);
    }, [tasks, todayYmd]);

    const handleRefreshCanvas = useCallback(async () => {
      if (!canvasApi?.baseUrl || !canvasApi?.accessToken || !onSyncCanvasApi) {
        onOpenCanvasSettings?.();
        return;
      }
      setCanvasSyncing(true);
      try {
        await onSyncCanvasApi(canvasApi.baseUrl, canvasApi.accessToken);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Canvas sync failed";
        onShowToast(msg);
      } finally {
        setCanvasSyncing(false);
      }
    }, [canvasApi, onSyncCanvasApi, onOpenCanvasSettings, onShowToast]);

    const handleCleanOverdueCanvas = useCallback(async () => {
      if (!onPurgeOverdueCanvasTasks || staleOverdueCanvasTasks.length === 0) {
        return;
      }
      setPurgingOverdue(true);
      try {
        await onPurgeOverdueCanvasTasks(
          staleOverdueCanvasTasks.map((t) => t.id)
        );
      } finally {
        setPurgingOverdue(false);
      }
    }, [onPurgeOverdueCanvasTasks, staleOverdueCanvasTasks]);

    const pinnedTask = useMemo(
      () =>
        pinnedTaskId
          ? tasks.find((t) => t.id === pinnedTaskId && t.type !== "header") ||
            null
          : null,
      [tasks, pinnedTaskId]
    );

    useEffect(() => {
      if (pinnedTask) {
        setBreadcrumbDraft(
          workspaceConfig.taskSnapshots?.[pinnedTask.id]?.breadcrumb ||
            pinnedTask.title
        );
      } else {
        setBreadcrumbDraft("");
      }
    }, [pinnedTask, workspaceConfig.taskSnapshots]);

    const saveContextSnapshot = useCallback(
      (
        task: TaskItem,
        customBreadcrumb?: string,
        timerInfo?: {
          remainingSeconds: number;
          totalSeconds: number;
          reason: "pause" | "complete" | "break";
        }
      ) => {
        const activeSyl = workspaceConfig.studySession?.syllabus || null;
        const activeSub = activeSyl
          ? computeSyllabusProgress(activeSyl).activeSubtopic
          : null;
        const trackStr = playback.track
          ? `${playback.track.name} — ${playback.track.artists[0] || ""}`.trim()
          : null;

        const parts: string[] = [];
        if (timerInfo) {
          const minsLeft = Math.max(
            1,
            Math.round(timerInfo.remainingSeconds / 60)
          );
          parts.push(
            timerInfo.reason === "complete"
              ? "Completed focus flight"
              : timerInfo.reason === "break"
              ? "Started recharge break"
              : `Held flight with ${minsLeft}m left`
          );
        }
        if (activeSub && activeSyl) {
          parts.push(`Flo: ${activeSub.title}`);
        }
        if (trackStr) {
          parts.push(`Audio: ${trackStr}`);
        }

        const autoBreadcrumb =
          parts.length > 0 ? parts.join(" · ") : `Focused on ${task.title}`;

        const snapshot: TaskContextSnapshot = {
          taskId: task.id,
          breadcrumb: (customBreadcrumb || "").trim() || autoBreadcrumb,
          studyCourseId: activeSyl?.id || null,
          studySubtopicId: activeSub?.id || null,
          studyMode: "learn",
          studyLabel: activeSub
            ? `${activeSyl?.title}: ${activeSub.title}`
            : null,
          timerRemainingSec: timerInfo?.remainingSeconds ?? null,
          timerTotalSec: timerInfo?.totalSeconds ?? null,
          trackSummary: trackStr,
          savedAt: new Date().toISOString(),
        };

        onUpdateWorkspaceConfig({
          taskSnapshots: {
            ...(workspaceConfig.taskSnapshots || {}),
            [task.id]: snapshot,
          },
        });
        setBreadcrumbDraft(snapshot.breadcrumb);
      },
      [
        workspaceConfig.studySession,
        workspaceConfig.taskSnapshots,
        playback.track,
        onUpdateWorkspaceConfig,
      ]
    );

    if (!isOpen) return null;

    const hours24 = now.getHours();
    const minutes = now.getMinutes();
    const seconds = now.getSeconds();
    const hoursDisplay = use24Hour
      ? String(hours24).padStart(2, "0")
      : String(hours24 % 12 || 12);
    const minutesDisplay = String(minutes).padStart(2, "0");
    const secondsDisplay = String(seconds).padStart(2, "0");
    const amPmLabel = hours24 >= 12 ? "PM" : "AM";

    const dateFormatted = new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "short",
      day: "numeric",
    }).format(now);

    const fallbackDayPct = Math.min(
      100,
      Math.max(
        0,
        Math.round(((nowMinutesOfDay - 360) / (23 * 60 - 360)) * 100)
      )
    );
    const dayPct = telemetry.hasSchedule
      ? Math.round(telemetry.dayScheduleProgressPct)
      : fallbackDayPct;

    const isNowLiked = Boolean(
      playback.track?.id && likedTrackIds[playback.track.id]
    );

    return (
      <div className="fixed inset-0 z-[60] bg-zinc-950 text-zinc-100 flex flex-col overflow-y-auto select-none">
        {/* Minimal Auto-Dimming Top Bar */}
        <header
          className={`w-full max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 px-5 sm:px-8 pt-5 pb-3 transition-opacity duration-500 ${
            chromeIdle ? "opacity-25 hover:opacity-100" : "opacity-100"
          }`}
        >
          <div className="flex items-center gap-3">
            <span className="text-xs font-semibold tracking-tight text-zinc-200">
              my view
            </span>
            <span className="text-zinc-800">/</span>
            <button
              type="button"
              onClick={() => setUse24Hour((v) => !v)}
              className="font-mono text-[11px] text-zinc-500 hover:text-zinc-200 transition-colors"
            >
              {use24Hour ? "24h" : "12h"}
            </button>
            <button
              type="button"
              onClick={() => setZenMode((z) => !z)}
              className={`text-xs transition-colors ${
                zenMode
                  ? "text-white font-medium"
                  : "text-zinc-500 hover:text-zinc-200"
              }`}
              title="Toggle Zen Mode (Z)"
            >
              {zenMode ? "zen: on" : "zen"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cycleAmbient}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                ambientSound !== "off"
                  ? "border-white/25 bg-white/10 text-white"
                  : "border-white/[0.07] text-zinc-500 hover:text-zinc-200 hover:border-white/15"
              }`}
              title="Cycle ambient audio"
            >
              <Waves className="w-3 h-3" />
              <span>
                {AMBIENT_CYCLE.find((a) => a.id === ambientSound)?.label}
              </span>
            </button>

            {voiceSupported && (
              <button
                type="button"
                onClick={() => void triggerVoiceListen()}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                  voiceStatus === "awake"
                    ? "border-white/30 bg-white/15 text-white animate-pulse"
                    : "border-white/[0.07] text-zinc-500 hover:text-zinc-200 hover:border-white/15"
                }`}
              >
                <Mic className="w-3 h-3" />
                <span>DJ</span>
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="rounded-lg border border-white/[0.07] hover:border-white/15 p-1.5 text-zinc-500 hover:text-zinc-200 transition-colors"
              title="Toggle fullscreen (F)"
              aria-label="Toggle fullscreen"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] hover:border-white/20 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white transition-colors"
              title="Exit my view (Esc)"
            >
              <X className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </header>

        {/* Main Minimalist Dashboard Grid */}
        <main
          className={`flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 pb-10 pt-2 grid grid-cols-1 lg:grid-cols-12 gap-4 ${
            zenMode ? "items-center" : "items-stretch"
          }`}
        >
          {/* MODULE 1: CLOCK + COMPACT STUDIO AUDIO */}
          <section
            className={`lg:col-span-5 ${CARD_CLASS} flex flex-col justify-between gap-6`}
          >
            {/* Time & Day Progress */}
            <div className="space-y-4">
              <div className="flex items-center justify-between text-xs text-zinc-500">
                <span>{getGreeting(hours24)}</span>
                <span>{dateFormatted}</span>
              </div>

              <div className="flex items-baseline gap-2.5">
                <span className="text-5xl sm:text-6xl font-light tracking-tight text-white tabular-nums leading-none">
                  {hoursDisplay}:{minutesDisplay}
                </span>
                <div className="flex items-baseline gap-1.5 font-mono text-xs text-zinc-500 tabular-nums">
                  <span>{secondsDisplay}</span>
                  {!use24Hour && <span>{amPmLabel}</span>}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[11px] text-zinc-500">
                  <span>
                    {doneTodayCount}/{todayTasks.length} tasks
                    {avgCanvasScore !== null
                      ? ` · ${avgCanvasScore}% (${scoreToLetter(avgCanvasScore)})`
                      : ""}
                  </span>
                  <span>{dayPct}%</span>
                </div>
                <div className="h-[2px] w-full bg-white/[0.07] overflow-hidden rounded-full">
                  <div
                    className="h-full bg-white/75 transition-all duration-700"
                    style={{ width: `${Math.min(100, Math.max(0, dayPct))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Compact Player Strip */}
            <div className="pt-4 border-t border-white/[0.06] space-y-3">
              <div className="flex items-center gap-3">
                {playback.track?.albumArt ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={playback.track.albumArt}
                    alt={playback.track.name}
                    className="w-11 h-11 rounded-lg object-cover border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-lg border border-white/[0.08] bg-zinc-950/60 flex items-center justify-center text-zinc-600 shrink-0">
                    <Disc3 className="w-4 h-4" />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-zinc-100 truncate">
                    {playback.track?.name || "No track playing"}
                  </p>
                  <p className="text-[11px] text-zinc-500 truncate">
                    {playback.track?.artists.join(", ") ||
                      "Pick a quick mix below"}
                  </p>
                </div>

                {playback.track && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        playback.track && loveTrack(playback.track)
                      }
                      className={`rounded-md p-1.5 transition-colors ${
                        isNowLiked
                          ? "text-white bg-white/10"
                          : "text-zinc-500 hover:text-zinc-200"
                      }`}
                      aria-label="Love track"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        playback.track &&
                        void dislikeAndBlockTrack(playback.track, false)
                      }
                      className="rounded-md p-1.5 text-zinc-500 hover:text-zinc-200 transition-colors"
                      aria-label="Dislike track"
                    >
                      <ThumbsDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {/* Scrubber */}
              <div className="flex items-center gap-2">
                <span className="font-mono text-[10px] text-zinc-500 w-7 text-right tabular-nums">
                  {formatDurationMs(playback.positionMs)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, playback.durationMs)}
                  value={Math.min(playback.positionMs, playback.durationMs)}
                  onChange={(e) => void seekTo(Number(e.target.value))}
                  className="flex-1 accent-white h-1 cursor-pointer"
                  aria-label="Track progress"
                />
                <span className="font-mono text-[10px] text-zinc-500 w-7 tabular-nums">
                  {formatDurationMs(playback.durationMs)}
                </span>
              </div>

              {/* Transport + Volume */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleShuffle()}
                    className={`rounded-md p-1 transition-colors ${
                      playback.shuffleState
                        ? "text-white"
                        : "text-zinc-600 hover:text-zinc-300"
                    }`}
                    aria-label="Shuffle"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void cycleRepeat()}
                    className={`rounded-md p-1 transition-colors ${
                      playback.repeatState !== "off"
                        ? "text-white"
                        : "text-zinc-600 hover:text-zinc-300"
                    }`}
                    aria-label="Repeat"
                  >
                    {playback.repeatState === "track" ? (
                      <Repeat1 className="w-3.5 h-3.5" />
                    ) : (
                      <Repeat className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void skipPrev()}
                    className="rounded-md p-1.5 text-zinc-400 hover:text-white transition-colors"
                    aria-label="Previous"
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void togglePlayPause()}
                    className="w-8 h-8 rounded-full bg-white text-zinc-950 hover:bg-zinc-200 flex items-center justify-center transition-colors"
                    aria-label={playback.isPlaying ? "Pause" : "Play"}
                  >
                    {playback.isPlaying ? (
                      <Pause className="w-3.5 h-3.5 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void skipNext()}
                    className="rounded-md p-1.5 text-zinc-400 hover:text-white transition-colors"
                    aria-label="Next"
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 w-20">
                  <Volume2 className="w-3 h-3 text-zinc-500 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={playback.volumePercent}
                    onChange={(e) => void changeVolume(Number(e.target.value))}
                    className="w-full accent-white h-1 cursor-pointer"
                    aria-label="Volume"
                  />
                </div>
              </div>

              {/* Minimal Quick Stations */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex flex-wrap items-center gap-1">
                  {QUICK_MUSIC_PILLS.map((pill) => (
                    <button
                      key={pill.label}
                      type="button"
                      disabled={djBusy}
                      onClick={() => void executeDJCommand(pill.prompt)}
                      className="rounded-md border border-white/[0.07] hover:border-white/20 px-2 py-0.5 text-[11px] text-zinc-400 hover:text-white transition-colors disabled:opacity-40"
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
                {(djBusy || djSpeaking || lastDjMessage) && (
                  <span className="text-[10px] text-zinc-500 truncate max-w-[140px]">
                    {djBusy ? "Curating..." : lastDjMessage}
                  </span>
                )}
              </div>
            </div>
          </section>

          {/* MODULE 2: FOCUS FLIGHT (REPLACES ICE / TARGET WIDGET) */}
          <section className={`lg:col-span-7 ${CARD_CLASS}`}>
            <FocusFlightWidget
              pinnedTask={pinnedTask}
              initialObjective={breadcrumbDraft}
              onClearPinnedTask={() => {
                if (pinnedTask) {
                  saveContextSnapshot(pinnedTask, breadcrumbDraft);
                }
                setPinnedTaskId(null);
              }}
              onCompletePinnedTask={(task) => {
                onUpdateTask(task.id, {
                  status: "Done",
                  completed_at: new Date().toISOString(),
                });
                setPinnedTaskId(null);
                onShowToast(`Completed "${task.title}"`);
              }}
              onSaveObjective={(obj) => {
                setBreadcrumbDraft(obj);
                if (pinnedTask) {
                  saveContextSnapshot(pinnedTask, obj);
                }
              }}
              onTimerSnapshotEvent={(state) => {
                if (pinnedTask) {
                  saveContextSnapshot(pinnedTask, breadcrumbDraft, state);
                }
              }}
              onShowToast={onShowToast}
            />
          </section>

          {/* MODULE 3: SCHEDULE (YOUR DAY) */}
          {!zenMode && (
            <section
              className={`lg:col-span-6 ${CARD_CLASS} flex flex-col gap-3`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-medium text-zinc-400">
                    schedule
                  </h3>
                  {telemetry.hasSchedule && (
                    <span className="font-mono text-[11px] text-zinc-600">
                      {telemetry.completedTaskBlocks}/
                      {telemetry.totalTaskBlocks}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab("my_day");
                    onClose();
                  }}
                  className="text-[11px] text-zinc-500 hover:text-zinc-200 transition-colors"
                >
                  my day →
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-1 max-h-[230px] pr-1">
                {!telemetry.hasSchedule ? (
                  <div className="h-32 flex flex-col items-center justify-center text-center gap-2 text-xs text-zinc-500">
                    <span>No blocks scheduled for today.</span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab("my_day");
                        onClose();
                      }}
                      className="rounded-lg border border-white/10 hover:border-white/25 px-3 py-1 text-xs text-zinc-300 hover:text-white transition-colors"
                    >
                      Plan day
                    </button>
                  </div>
                ) : (
                  telemetry.enrichedBlocks.map((block) => {
                    const isActive = block.timeState === "active";
                    return (
                      <div
                        key={block.id}
                        className={`group flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 transition-colors ${
                          isActive
                            ? "bg-white/[0.05]"
                            : block.isCompleted
                            ? "opacity-45"
                            : "hover:bg-white/[0.03]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => onToggleMyDayBlockComplete(block)}
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors shrink-0 ${
                              block.isCompleted
                                ? "border-white bg-white text-zinc-950"
                                : "border-zinc-600 hover:border-zinc-300"
                            }`}
                            aria-label={`Mark ${block.title} complete`}
                          >
                            {block.isCompleted && (
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            )}
                          </button>
                          <div className="min-w-0 flex-1 flex items-baseline justify-between gap-2">
                            <span
                              className={`text-xs truncate ${
                                block.isCompleted
                                  ? "line-through text-zinc-500"
                                  : "text-zinc-200"
                              }`}
                            >
                              {isActive && (
                                <span className="inline-block w-1.5 h-1.5 rounded-full bg-white mr-2 align-middle" />
                              )}
                              {block.title}
                            </span>
                            <span className="font-mono text-[11px] text-zinc-500 shrink-0">
                              {formatTime12h(block.startTime)}
                            </span>
                          </div>
                        </div>

                        {block.linkedTask && !block.isCompleted && (
                          <button
                            type="button"
                            onClick={() =>
                              setPinnedTaskId(block.linkedTask?.id || null)
                            }
                            className="opacity-0 group-hover:opacity-100 text-[11px] text-zinc-400 hover:text-white transition-opacity shrink-0"
                          >
                            Focus
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}

          {/* MODULE 4: TODAY'S TASKS */}
          {!zenMode && (
            <section
              className={`lg:col-span-6 ${CARD_CLASS} flex flex-col gap-3`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-medium text-zinc-400">tasks</h3>
                  <span className="font-mono text-[11px] text-zinc-600">
                    {doneTodayCount}/{todayTasks.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab("tasks");
                    onClose();
                  }}
                  className="text-[11px] text-zinc-500 hover:text-zinc-200 transition-colors"
                >
                  my tasks →
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-1 max-h-[230px] pr-1">
                {todayTasks.length === 0 ? (
                  <div className="h-32 flex items-center justify-center text-xs text-zinc-500">
                    No pending tasks for today.
                  </div>
                ) : (
                  todayTasks.map((t) => {
                    const done = isTaskDoneStatus(t);
                    const isPinned = pinnedTaskId === t.id;
                    return (
                      <div
                        key={t.id}
                        className={`group flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 transition-colors ${
                          isPinned
                            ? "bg-white/[0.06]"
                            : done
                            ? "opacity-45"
                            : "hover:bg-white/[0.03]"
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateTask(t.id, {
                                status: done ? "To Do" : "Done",
                                completed_at: done
                                  ? null
                                  : new Date().toISOString(),
                              })
                            }
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center transition-colors shrink-0 ${
                              done
                                ? "border-white bg-white text-zinc-950"
                                : "border-zinc-600 hover:border-zinc-300"
                            }`}
                            aria-label={`Toggle ${t.title}`}
                          >
                            {done && (
                              <Check className="w-2.5 h-2.5 stroke-[3]" />
                            )}
                          </button>

                          <span
                            className={`text-xs truncate flex-1 ${
                              done
                                ? "line-through text-zinc-500"
                                : "text-zinc-200"
                            }`}
                          >
                            {t.title}
                          </span>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          {t.canvas_course_code && (
                            <span className="font-mono text-[10px] uppercase text-zinc-500 hidden sm:inline">
                              {t.canvas_course_code}
                            </span>
                          )}
                          {!done && (
                            <button
                              type="button"
                              onClick={() =>
                                setPinnedTaskId(isPinned ? null : t.id)
                              }
                              className={`text-[11px] transition-opacity ${
                                isPinned
                                  ? "text-white font-medium opacity-100"
                                  : "text-zinc-500 hover:text-white opacity-0 group-hover:opacity-100"
                              }`}
                            >
                              {isPinned ? "Active" : "Focus"}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}

          {/* MODULE 5: CANVAS GRADES & ACADEMICS */}
          {!zenMode && (
            <section
              className={`lg:col-span-12 ${CARD_CLASS} flex flex-col gap-4`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <h3 className="text-xs font-medium text-zinc-400">canvas</h3>
                  {avgCanvasScore !== null && (
                    <span className="font-mono text-xs text-zinc-200">
                      {avgCanvasScore}% · {scoreToLetter(avgCanvasScore)}
                    </span>
                  )}
                  {canvasConnected && (
                    <span className="font-mono text-[11px] text-zinc-600">
                      {formatRelativeTime(canvasApi?.lastSyncedAt)}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {staleOverdueCanvasTasks.length > 0 &&
                    onPurgeOverdueCanvasTasks && (
                      <button
                        type="button"
                        disabled={purgingOverdue}
                        onClick={() => void handleCleanOverdueCanvas()}
                        className="rounded-lg border border-white/[0.08] hover:border-white/20 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white transition-colors disabled:opacity-50"
                      >
                        {purgingOverdue
                          ? "Cleaning..."
                          : `Clean ${staleOverdueCanvasTasks.length} overdue`}
                      </button>
                    )}

                  {onOpenCanvasSync && (
                    <button
                      type="button"
                      onClick={() => onOpenCanvasSync()}
                      className="rounded-lg border border-white/[0.08] hover:border-white/20 px-2.5 py-1 text-[11px] text-zinc-400 hover:text-white transition-colors"
                    >
                      Assignments
                    </button>
                  )}

                  {canvasConnected ? (
                    <button
                      type="button"
                      disabled={canvasSyncing}
                      onClick={() => void handleRefreshCanvas()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] hover:border-white/20 px-2.5 py-1 text-[11px] text-zinc-300 hover:text-white transition-colors disabled:opacity-50"
                    >
                      {canvasSyncing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3 h-3" />
                      )}
                      <span>Sync</span>
                    </button>
                  ) : (
                    onOpenCanvasSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenCanvasSettings();
                        }}
                        className="rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/10 px-3 py-1 text-[11px] text-zinc-200 transition-colors"
                      >
                        Connect Canvas
                      </button>
                    )
                  )}
                </div>
              </div>

              {!canvasConnected && canvasCourses.length === 0 ? (
                <div className="flex items-center justify-between gap-4 py-2 text-xs text-zinc-500">
                  <span>
                    Connect your Canvas token in Settings → Integrations to display live course grades and announcements.
                  </span>
                </div>
              ) : (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Course Grades Grid */}
                  <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {canvasCourses.length === 0 ? (
                      <div className="sm:col-span-2 py-6 text-center text-xs text-zinc-500">
                        Click Sync above to pull your active courses and grades.
                      </div>
                    ) : (
                      canvasCourses.map((course) => {
                        const score =
                          typeof course.currentScore === "number" &&
                          !isNaN(course.currentScore)
                            ? Math.round(course.currentScore * 10) / 10
                            : null;
                        const letter =
                          course.currentGrade ||
                          (score !== null ? scoreToLetter(score) : "—");
                        const topGroups = (course.assignmentGroups || [])
                          .filter((g) => g.groupWeight > 0)
                          .sort((a, b) => b.groupWeight - a.groupWeight)
                          .slice(0, 2);

                        return (
                          <div
                            key={course.id}
                            className="rounded-xl border border-white/[0.06] bg-zinc-950/50 p-3.5 flex flex-col justify-between gap-2.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-500 truncate">
                                  {course.courseCode}
                                </div>
                                <div className="text-xs font-medium text-zinc-200 truncate mt-0.5">
                                  {course.name}
                                </div>
                              </div>
                              <div className="text-right font-mono shrink-0">
                                <span className="text-sm font-semibold text-white tabular-nums">
                                  {score !== null ? `${score}%` : "—"}
                                </span>
                                <span className="text-[11px] text-zinc-500 ml-1.5">
                                  {letter}
                                </span>
                              </div>
                            </div>

                            <div className="h-[2px] w-full rounded-full bg-white/[0.07] overflow-hidden">
                              <div
                                className="h-full bg-white/75 transition-all duration-700"
                                style={{
                                  width: `${
                                    score !== null
                                      ? Math.min(100, Math.max(2, score))
                                      : 0
                                  }%`,
                                }}
                              />
                            </div>

                            {topGroups.length > 0 && (
                              <div className="font-mono text-[10px] text-zinc-600 truncate">
                                {topGroups
                                  .map((g) => `${g.name} ${g.groupWeight}%`)
                                  .join(" · ")}
                              </div>
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>

                  {/* Upcoming Deadlines & Announcements Column */}
                  <div className="lg:col-span-4 rounded-xl border border-white/[0.06] bg-zinc-950/50 p-3.5 flex flex-col gap-2.5">
                    <div className="flex items-center gap-3 border-b border-white/[0.06] pb-2 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setAcademicTab("upcoming")}
                        className={`transition-colors ${
                          academicTab === "upcoming"
                            ? "text-white font-medium"
                            : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        Upcoming ({upcomingCanvasTasks.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setAcademicTab("announcements")}
                        className={`transition-colors ${
                          academicTab === "announcements"
                            ? "text-white font-medium"
                            : "text-zinc-500 hover:text-zinc-300"
                        }`}
                      >
                        Announcements ({canvasAnnouncements.length})
                      </button>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[190px] pr-1">
                      {academicTab === "upcoming" ? (
                        upcomingCanvasTasks.length === 0 ? (
                          <div className="py-6 text-center text-xs text-zinc-600">
                            No upcoming Canvas deadlines.
                          </div>
                        ) : (
                          upcomingCanvasTasks.map((t) => {
                            const dueYmd = t.due_date!.slice(0, 10);
                            const isPinned = pinnedTaskId === t.id;
                            return (
                              <div
                                key={t.id}
                                className="group flex items-center justify-between gap-2 py-1.5 text-xs"
                              >
                                <div className="min-w-0 flex-1">
                                  <p className="text-zinc-200 truncate">
                                    {t.title}
                                  </p>
                                  <p className="font-mono text-[10px] text-zinc-500">
                                    {t.canvas_course_code
                                      ? `${t.canvas_course_code} · `
                                      : ""}
                                    {formatDueCountdown(dueYmd, todayYmd)}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPinnedTaskId(isPinned ? null : t.id)
                                  }
                                  className={`text-[11px] shrink-0 transition-opacity ${
                                    isPinned
                                      ? "text-white font-medium opacity-100"
                                      : "text-zinc-500 hover:text-white opacity-0 group-hover:opacity-100"
                                  }`}
                                >
                                  {isPinned ? "Active" : "Focus"}
                                </button>
                              </div>
                            );
                          })
                        )
                      ) : canvasAnnouncements.length === 0 ? (
                        <div className="py-6 text-center text-xs text-zinc-600">
                          No recent announcements.
                        </div>
                      ) : (
                        canvasAnnouncements.map((ann) => (
                          <div
                            key={ann.id}
                            className="py-1.5 space-y-0.5 border-b border-white/[0.04] last:border-b-0"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-[10px] uppercase text-zinc-500 truncate">
                                {ann.courseCode}
                              </span>
                              {ann.url && (
                                <a
                                  href={ann.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-zinc-500 hover:text-white transition-colors shrink-0"
                                  aria-label="Open announcement"
                                >
                                  <ArrowUpRight className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            <p className="text-xs text-zinc-200 truncate">
                              {ann.title}
                            </p>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>
          )}
        </main>
      </div>
    );
  }
);

MyViewOverlay.displayName = "MyViewOverlay";

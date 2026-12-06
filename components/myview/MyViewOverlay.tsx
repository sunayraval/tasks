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
import { IceCubeTimer } from "@/components/myview/IceCubeTimer";
import { DecayRadarCard } from "@/components/study/DecayRadarCard";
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
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Disc3,
  LayoutGrid,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Snowflake,
  Sparkles,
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
  onShowToast: (msg: string) => void;
}

const AMBIENT_CYCLE: Array<{ id: AmbientSoundType; label: string }> = [
  { id: "off", label: "Ambient: Off" },
  { id: "rain", label: "Rain" },
  { id: "brown_noise", label: "Brown Noise" },
  { id: "cafe", label: "Café" },
  { id: "vinyl", label: "Vinyl" },
];

const QUICK_MUSIC_PILLS: Array<{ label: string; prompt: string }> = [
  {
    label: "Daily Mix",
    prompt:
      "Play a balanced Daily Mix of 7 singular studio songs matched to my Taste DNA.",
  },
  {
    label: "Deep Focus",
    prompt:
      "Play 7 steady, low-distraction singular studio tracks suited for deep focus matched to my Taste DNA.",
  },
  {
    label: "More Chill",
    prompt:
      "Play a chill, laid-back set of singular studio songs matched to my Taste DNA.",
  },
  {
    label: "Higher Energy",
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
    onJumpToStudy,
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

    useEffect(() => {
      if (isOpen && initialPinnedTaskId) {
        setPinnedTaskId(initialPinnedTaskId);
      }
    }, [isOpen, initialPinnedTaskId]);
    const [chromeIdle, setChromeIdle] = useState(false);
    const [ambientSound, setAmbientSound] = useState<AmbientSoundType>(() =>
      getAmbientMixer().getSound()
    );

    // Tick live clock once per second while open
    useEffect(() => {
      if (!isOpen) return;
      setNow(new Date());
      const id = window.setInterval(() => setNow(new Date()), 1000);
      return () => window.clearInterval(id);
    }, [isOpen]);

    // Sync fullscreen state with browser
    useEffect(() => {
      if (!isOpen) return;
      const syncFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
      syncFs();
      document.addEventListener("fullscreenchange", syncFs);
      return () => document.removeEventListener("fullscreenchange", syncFs);
    }, [isOpen]);

    // Screen Wake Lock while screensaver mode is active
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

    // Auto-dim top utility bar after 4s of inactivity
    useEffect(() => {
      if (!isOpen) return;
      let timer: number | null = null;
      const bump = () => {
        setChromeIdle(false);
        if (timer !== null) window.clearTimeout(timer);
        timer = window.setTimeout(() => setChromeIdle(true), 4000);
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

    // Keyboard shortcuts: Esc to exit, F fullscreen, Z zen, Space play/pause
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

    const todayTasks = useMemo(() => {
      const real = tasks.filter((t) => t.type !== "header");
      const dueOrToday = real.filter((t) => {
        if (t.section_group === "TODAY") return true;
        if (t.due_date) {
          const ymd = t.due_date.slice(0, 10);
          return ymd <= todayYmd;
        }
        return false;
      });
      const pool = dueOrToday.length > 0 ? dueOrToday : real;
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
          workspaceConfig.taskSnapshots?.[pinnedTask.id]?.breadcrumb || ""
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
          const minsLeft = Math.max(1, Math.round(timerInfo.remainingSeconds / 60));
          parts.push(
            timerInfo.reason === "complete"
              ? "Completed focus block"
              : timerInfo.reason === "break"
              ? "Started recharge break"
              : `Paused with ${minsLeft}m left`
          );
        }
        if (activeSub && activeSyl) {
          parts.push(`Flo: ${activeSub.title}`);
        }
        if (trackStr) {
          parts.push(`Vibe: ${trackStr}`);
        }

        const autoBreadcrumb =
          parts.length > 0
            ? parts.join(" · ")
            : `Focused on ${task.title}`;

        const snapshot: TaskContextSnapshot = {
          taskId: task.id,
          breadcrumb: (customBreadcrumb || "").trim() || autoBreadcrumb,
          studyCourseId: activeSyl?.id || null,
          studySubtopicId: activeSub?.id || null,
          studyMode: "learn",
          studyLabel: activeSub ? `${activeSyl?.title}: ${activeSub.title}` : null,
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
      month: "long",
      day: "numeric",
    }).format(now);

    // Day progress bar (either scheduled day progress or 6am–11pm elapsed)
    const fallbackDayPct = Math.min(
      100,
      Math.max(0, Math.round(((nowMinutesOfDay - 360) / (23 * 60 - 360)) * 100))
    );
    const dayPct = telemetry.hasSchedule
      ? Math.round(telemetry.dayScheduleProgressPct)
      : fallbackDayPct;

    const isNowLiked = Boolean(
      playback.track?.id && likedTrackIds[playback.track.id]
    );

    return (
      <div className="fixed inset-0 z-[60] bg-zinc-950 text-white flex flex-col overflow-y-auto select-none">
        {/* Dynamic Ambient Color-Bleed Backdrop */}
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 overflow-hidden"
        >
          {playback.track?.albumArt ? (
            <div
              className="absolute -inset-24 bg-cover bg-center opacity-25 blur-3xl scale-110 transition-all duration-1000"
              style={{ backgroundImage: `url(${playback.track.albumArt})` }}
            />
          ) : (
            <div
              className="absolute -inset-24 opacity-30 blur-3xl"
              style={{
                background:
                  "radial-gradient(circle at 22% 24%, rgba(56,189,248,0.32), transparent 52%), radial-gradient(circle at 78% 72%, rgba(16,185,129,0.22), transparent 50%)",
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-zinc-950/70 to-black/90" />
        </div>

        {/* Top Auto-Dimming Utility Strip */}
        <header
          className={`relative z-20 flex flex-wrap items-center justify-between gap-2 px-4 sm:px-8 pt-4 pb-2 transition-opacity duration-500 ${
            chromeIdle ? "opacity-25 hover:opacity-100" : "opacity-100"
          }`}
        >
          <div className="flex items-center gap-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] backdrop-blur-md px-3 py-1.5 text-xs font-bold tracking-tight">
              <Snowflake className="w-3.5 h-3.5 text-sky-300" />
              <span>my view</span>
            </div>

            <button
              type="button"
              onClick={() => setUse24Hour((v) => !v)}
              className="rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/75 transition-colors"
            >
              {use24Hour ? "24H" : "12H"}
            </button>

            <button
              type="button"
              onClick={() => setZenMode((z) => !z)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                zenMode
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                  : "border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10"
              }`}
              title="Toggle Zen Mode (Z)"
            >
              <LayoutGrid className="w-3 h-3" />
              {zenMode ? "Zen ON" : "Zen"}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={cycleAmbient}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                ambientSound !== "off"
                  ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
                  : "border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10"
              }`}
              title="Cycle ambient focus sound"
            >
              <Waves className="w-3.5 h-3.5" />
              {AMBIENT_CYCLE.find((a) => a.id === ambientSound)?.label}
            </button>

            {voiceSupported && (
              <button
                type="button"
                onClick={() => void triggerVoiceListen()}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition-colors ${
                  voiceStatus === "awake"
                    ? "border-emerald-400 bg-emerald-500/25 text-emerald-100 animate-pulse"
                    : "border-white/10 bg-white/[0.04] text-white/75 hover:bg-white/10"
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
                DJ
              </button>
            )}

            <button
              type="button"
              onClick={toggleFullscreen}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white/75 transition-colors"
              title="Toggle fullscreen (F)"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isFullscreen ? "Window" : "Fullscreen"}
              </span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 hover:bg-white/20 px-3 py-1 text-[11px] font-bold text-white transition-colors"
              title="Exit my view (Esc)"
            >
              <X className="w-3.5 h-3.5" />
              Exit
            </button>
          </div>
        </header>

        {/* Main Bento Grid */}
        <div
          className={`relative z-10 flex-1 w-full max-w-[1560px] mx-auto px-4 sm:px-8 pb-6 pt-2 grid grid-cols-1 lg:grid-cols-12 gap-4 ${
            zenMode ? "items-center" : "items-stretch"
          }`}
        >
          {/* WIDGET 1: HERO CLOCK + MELTING ICE POMODORO */}
          <section className="lg:col-span-7 rounded-3xl border border-white/12 bg-white/[0.04] backdrop-blur-2xl p-5 sm:p-7 grid grid-cols-1 md:grid-cols-12 gap-6 items-center shadow-2xl">
            {/* Big Editorial Clock */}
            <div className="md:col-span-7 flex flex-col justify-between gap-5">
              <div className="space-y-1">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-sky-300/80">
                  {getGreeting(hours24)}
                </p>
                <p className="text-base sm:text-lg font-medium text-white/70">
                  {dateFormatted}
                </p>
              </div>

              <div className="flex items-baseline gap-2.5">
                <span className="text-6xl sm:text-7xl xl:text-[5.5rem] font-black tracking-tight text-white tabular-nums leading-none">
                  {hoursDisplay}:{minutesDisplay}
                </span>
                <div className="flex flex-col items-start justify-end leading-tight pb-1">
                  <span className="font-mono text-lg sm:text-xl font-bold text-white/45 tabular-nums">
                    {secondsDisplay}
                  </span>
                  {!use24Hour && (
                    <span className="text-xs font-bold tracking-widest text-sky-300/80">
                      {amPmLabel}
                    </span>
                  )}
                </div>
              </div>

              {/* Day Elapsed Progress Bar */}
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-[11px] text-white/55">
                  <span>
                    {telemetry.hasSchedule ? "Scheduled Day Progress" : "Day Progress"}
                  </span>
                  <span className="font-mono font-semibold text-white/75">
                    {dayPct}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-all duration-700"
                    style={{ width: `${Math.min(100, Math.max(0, dayPct))}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Ice Cube Melting Pomodoro */}
            <div className="md:col-span-5 flex flex-col items-center justify-center gap-2.5">
              <IceCubeTimer
                pinnedTask={pinnedTask}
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
                onTimerSnapshotEvent={(state) => {
                  if (pinnedTask) {
                    saveContextSnapshot(pinnedTask, breadcrumbDraft, state);
                    if (state.reason === "pause") {
                      onShowToast("Saved context snapshot for Zero-Friction Resume");
                    }
                  }
                }}
                onShowToast={onShowToast}
              />

              {pinnedTask && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    saveContextSnapshot(pinnedTask, breadcrumbDraft);
                    onShowToast("Saved task context breadcrumb");
                  }}
                  className="w-full flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-black/35 px-2.5 py-1.5"
                >
                  <input
                    type="text"
                    value={breadcrumbDraft}
                    onChange={(e) => setBreadcrumbDraft(e.target.value)}
                    placeholder="Where I left off breadcrumb..."
                    className="flex-1 min-w-0 bg-transparent text-[11px] text-white/85 placeholder:text-white/35 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-lg border border-white/10 bg-white/[0.06] hover:bg-white/15 px-2 py-0.5 text-[10px] font-semibold text-white/80 shrink-0"
                  >
                    Save
                  </button>
                </form>
              )}
            </div>
          </section>

          {/* WIDGET 2: LARGE NOW PLAYING & STUDIO CONTROLS */}
          <section className="lg:col-span-5 rounded-3xl border border-white/12 bg-white/[0.04] backdrop-blur-2xl p-5 sm:p-6 flex flex-col justify-between gap-4 shadow-2xl">
            <div className="flex items-center gap-4">
              {playback.track?.albumArt ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={playback.track.albumArt}
                  alt={playback.track.name}
                  className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl object-cover shadow-2xl border border-white/15 shrink-0"
                />
              ) : (
                <div className="w-28 h-28 sm:w-36 sm:h-36 rounded-2xl bg-black/40 border border-white/10 flex flex-col items-center justify-center gap-1.5 text-white/35 shrink-0">
                  <Disc3 className="w-9 h-9" />
                  <span className="text-[11px]">No Track</span>
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-emerald-300/80">
                  {playback.track
                    ? playback.track.albumName || "Now Playing"
                    : "Kite Dual-Deck"}
                </div>
                <h2 className="text-lg sm:text-2xl font-bold text-white truncate">
                  {playback.track?.name || "Launch a quick vibe below"}
                </h2>
                <p className="text-xs sm:text-sm text-white/65 truncate">
                  {playback.track?.artists.join(", ") || "Single studio audio ready"}
                </p>

                {playback.track && (
                  <div className="flex items-center gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => playback.track && loveTrack(playback.track)}
                      className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                        isNowLiked
                          ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                          : "border-white/15 bg-white/[0.05] text-white/75 hover:text-emerald-200"
                      }`}
                    >
                      <ThumbsUp className="w-3 h-3" />
                      {isNowLiked ? "Loved" : "Love"}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        playback.track &&
                        void dislikeAndBlockTrack(playback.track, false)
                      }
                      className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] hover:border-rose-400/45 hover:bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-white/70 hover:text-rose-200 transition-colors"
                    >
                      <ThumbsDown className="w-3 h-3" />
                      Skip
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Seek Bar + Transport */}
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="text-[11px] font-mono text-white/50 w-9 text-right">
                  {formatDurationMs(playback.positionMs)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={Math.max(1, playback.durationMs)}
                  value={Math.min(playback.positionMs, playback.durationMs)}
                  onChange={(e) => void seekTo(Number(e.target.value))}
                  className="flex-1 accent-emerald-400 h-1.5 cursor-pointer"
                  aria-label="Track progress"
                />
                <span className="text-[11px] font-mono text-white/50 w-9">
                  {formatDurationMs(playback.durationMs)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void toggleShuffle()}
                    className={`rounded-lg p-1.5 transition-colors ${
                      playback.shuffleState
                        ? "text-emerald-300 bg-emerald-500/15"
                        : "text-white/50 hover:text-white"
                    }`}
                    aria-label="Shuffle"
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void cycleRepeat()}
                    className={`rounded-lg p-1.5 transition-colors ${
                      playback.repeatState !== "off"
                        ? "text-emerald-300 bg-emerald-500/15"
                        : "text-white/50 hover:text-white"
                    }`}
                    aria-label="Repeat"
                  >
                    {playback.repeatState === "track" ? (
                      <Repeat1 className="w-4 h-4" />
                    ) : (
                      <Repeat className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void skipPrev()}
                    className="rounded-xl p-2 text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                    aria-label="Previous"
                  >
                    <SkipBack className="w-5 h-5 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void togglePlayPause()}
                    className="w-12 h-12 rounded-full bg-white text-zinc-950 hover:scale-105 active:scale-95 flex items-center justify-center shadow-lg transition-transform"
                    aria-label={playback.isPlaying ? "Pause" : "Play"}
                  >
                    {playback.isPlaying ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => void skipNext()}
                    className="rounded-xl p-2 text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                    aria-label="Next"
                  >
                    <SkipForward className="w-5 h-5 fill-current" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 w-24">
                  <Volume2 className="w-3.5 h-3.5 text-white/55 shrink-0" />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={playback.volumePercent}
                    onChange={(e) => void changeVolume(Number(e.target.value))}
                    className="w-full accent-emerald-400 h-1 cursor-pointer"
                    aria-label="Volume"
                  />
                </div>
              </div>
            </div>

            {/* 1-Click Quick Stations & DJ Caption */}
            <div className="space-y-2 pt-2 border-t border-white/10">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_MUSIC_PILLS.map((pill) => (
                  <button
                    key={pill.label}
                    type="button"
                    disabled={djBusy}
                    onClick={() => void executeDJCommand(pill.prompt)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] hover:border-emerald-400/45 hover:bg-emerald-500/15 hover:text-emerald-200 px-2.5 py-1 text-[11px] font-medium text-white/80 transition-all disabled:opacity-50"
                  >
                    {djBusy ? (
                      <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-2.5 h-2.5 text-emerald-300" />
                    )}
                    {pill.label}
                  </button>
                ))}
              </div>
              {lastDjMessage && (
                <div className="flex items-center gap-1.5 text-[11px] text-white/55 truncate">
                  <Radio
                    className={`w-3 h-3 shrink-0 ${
                      djSpeaking
                        ? "text-emerald-300 animate-pulse"
                        : "text-white/40"
                    }`}
                  />
                  <span className="truncate">{lastDjMessage}</span>
                </div>
              )}
            </div>
          </section>

          {/* WIDGET 3: YOUR DAY TIMELINE */}
          {!zenMode && (
            <section className="lg:col-span-6 rounded-3xl border border-white/12 bg-white/[0.04] backdrop-blur-2xl p-5 flex flex-col gap-3.5 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarClock className="w-4 h-4 text-sky-300" />
                  <h3 className="text-sm font-bold text-white tracking-tight">
                    your day
                  </h3>
                  {telemetry.hasSchedule && (
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-mono text-white/75">
                      {telemetry.completedTaskBlocks}/{telemetry.totalTaskBlocks} done
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab("my_day");
                    onClose();
                  }}
                  className="text-xs font-semibold text-sky-300 hover:text-sky-200 transition-colors"
                >
                  Open my day →
                </button>
              </div>

              {/* Active Current Block Highlight */}
              {telemetry.currentBlock && (
                <div className="rounded-2xl border border-sky-400/35 bg-sky-500/15 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-sky-200">
                      <span className="w-1.5 h-1.5 rounded-full bg-sky-300 animate-pulse" />
                      Happening Now · {telemetry.currentTaskRemainingMinutes}m left
                    </span>
                    <span className="text-[11px] font-mono text-white/70">
                      {formatTime12h(telemetry.currentBlock.startTime)} –{" "}
                      {formatTime12h(telemetry.currentBlock.endTime)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-bold text-white truncate">
                      {telemetry.currentBlock.title}
                    </p>
                    {telemetry.currentBlock.linkedTask && (
                      <button
                        type="button"
                        onClick={() =>
                          setPinnedTaskId(
                            telemetry.currentBlock?.linkedTask?.id || null
                          )
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-300/35 bg-black/30 hover:bg-sky-500/25 px-2 py-1 text-[11px] font-semibold text-sky-200 shrink-0"
                      >
                        <Snowflake className="w-3 h-3" />
                        Melt
                      </button>
                    )}
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-black/35 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-sky-300 transition-all duration-700"
                      style={{
                        width: `${Math.min(100, Math.max(0, telemetry.currentTaskProgressPct))}%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {/* Upcoming / All Day Blocks */}
              <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[220px] pr-1">
                {!telemetry.hasSchedule ? (
                  <div className="h-36 flex flex-col items-center justify-center text-center gap-2 text-xs text-white/50">
                    <Clock className="w-6 h-6 opacity-40" />
                    <span>No schedule blocks planned for today yet.</span>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectTab("my_day");
                        onClose();
                      }}
                      className="rounded-xl border border-white/15 bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      Plan your day
                    </button>
                  </div>
                ) : (
                  telemetry.enrichedBlocks.map((block) => (
                    <div
                      key={block.id}
                      className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 transition-colors ${
                        block.timeState === "active"
                          ? "border-sky-400/35 bg-sky-500/10"
                          : block.isCompleted
                          ? "border-white/5 bg-black/20 opacity-55"
                          : "border-white/10 bg-black/30 hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onToggleMyDayBlockComplete(block)}
                          className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                            block.isCompleted
                              ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                              : "border-white/25 hover:border-sky-300"
                          }`}
                          aria-label={`Mark ${block.title} complete`}
                        >
                          {block.isCompleted && (
                            <Check className="w-3 h-3 stroke-[3]" />
                          )}
                        </button>
                        <div className="min-w-0 flex-1">
                          <p
                            className={`text-xs font-semibold truncate ${
                              block.isCompleted
                                ? "line-through text-white/50"
                                : "text-white"
                            }`}
                          >
                            {block.title}
                          </p>
                          <p className="text-[11px] font-mono text-white/45">
                            {formatTime12h(block.startTime)} –{" "}
                            {formatTime12h(block.endTime)} · {block.durationMinutes}m
                          </p>
                        </div>
                      </div>
                      {block.linkedTask && !block.isCompleted && (
                        <button
                          type="button"
                          onClick={() =>
                            setPinnedTaskId(block.linkedTask?.id || null)
                          }
                          className="rounded-lg p-1.5 text-white/40 hover:text-sky-300 hover:bg-sky-500/15 transition-colors shrink-0"
                          title="Focus with Ice Timer"
                        >
                          <Snowflake className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          )}

          {/* WIDGET 4: TODAY'S TASKS */}
          {!zenMode && (
            <section className="lg:col-span-6 rounded-3xl border border-white/12 bg-white/[0.04] backdrop-blur-2xl p-5 flex flex-col gap-3.5 shadow-2xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-300" />
                  <h3 className="text-sm font-bold text-white tracking-tight">
                    today&apos;s tasks
                  </h3>
                  <span className="rounded-full bg-white/10 px-2 py-0.5 text-[11px] font-mono text-white/75">
                    {doneTodayCount}/{todayTasks.length}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onSelectTab("tasks");
                    onClose();
                  }}
                  className="text-xs font-semibold text-emerald-300 hover:text-emerald-200 transition-colors"
                >
                  Open my tasks →
                </button>
              </div>

              <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[250px] pr-1">
                {todayTasks.length === 0 ? (
                  <div className="h-36 flex flex-col items-center justify-center text-center gap-2 text-xs text-white/50">
                    <CheckCircle2 className="w-6 h-6 opacity-40 text-emerald-300" />
                    <span>All clear! No pending tasks for today.</span>
                  </div>
                ) : (
                  todayTasks.map((t) => {
                    const done = isTaskDoneStatus(t);
                    const isPinned = pinnedTaskId === t.id;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 transition-colors ${
                          isPinned
                            ? "border-sky-400/45 bg-sky-500/15"
                            : done
                            ? "border-white/5 bg-black/20 opacity-55"
                            : "border-white/10 bg-black/30 hover:bg-white/[0.06]"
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
                            className={`w-4 h-4 rounded-md border flex items-center justify-center transition-colors shrink-0 ${
                              done
                                ? "border-emerald-400 bg-emerald-500 text-zinc-950"
                                : "border-white/25 hover:border-emerald-300"
                            }`}
                            aria-label={`Toggle ${t.title}`}
                          >
                            {done && <Check className="w-3 h-3 stroke-[3]" />}
                          </button>

                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-xs font-semibold truncate ${
                                done ? "line-through text-white/50" : "text-white"
                              }`}
                            >
                              {t.title}
                            </p>
                            <div className="flex items-center gap-2 text-[10px] text-white/45">
                              {t.priority && (
                                <span
                                  className={
                                    t.priority === "High"
                                      ? "text-rose-300 font-semibold"
                                      : t.priority === "Medium"
                                      ? "text-amber-300"
                                      : "text-white/45"
                                  }
                                >
                                  {t.priority}
                                </span>
                              )}
                              {t.due_date && (
                                <span>· {t.due_date.slice(0, 10)}</span>
                              )}
                            </div>
                          </div>
                        </div>

                        {!done && (
                          <button
                            type="button"
                            onClick={() =>
                              setPinnedTaskId(isPinned ? null : t.id)
                            }
                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors shrink-0 ${
                              isPinned
                                ? "border-sky-400/50 bg-sky-500/25 text-sky-100"
                                : "border-white/10 bg-white/[0.04] text-white/65 hover:border-sky-400/40 hover:text-sky-200"
                            }`}
                            title="Pin to Ice Cube Timer"
                          >
                            <Snowflake className="w-3 h-3" />
                            {isPinned ? "Pinned" : "Melt"}
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          )}

          {/* WIDGET 5: FORGETTING-CURVE DECAY RADAR (FOR BREAKS & ZERO-CRAM REFRESH) */}
          {!zenMode && (
            <div className="lg:col-span-12">
              <DecayRadarCard
                compact
                title="Break Refresh · Decay Radar"
                workspaceConfig={workspaceConfig}
                onUpdateWorkspaceConfig={onUpdateWorkspaceConfig}
                onJumpToStudy={(jump) => {
                  onJumpToStudy?.(jump);
                  onClose();
                }}
                onShowToast={onShowToast}
              />
            </div>
          )}
        </div>
      </div>
    );
  }
);

MyViewOverlay.displayName = "MyViewOverlay";

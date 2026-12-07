"use client";

import React, { useMemo, useState } from "react";
import { TaskItem, WorkspaceConfig, WorkspaceTab } from "@/types/taskit";
import { computeSyllabusProgress } from "@/types/study";
import { getLocalDateYMD, isTaskDoneStatus } from "@/utils/myDayUtils";
import {
  formatMMSS,
  useFocusFlight,
} from "@/components/myview/FocusFlightProvider";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Pause,
  Plane,
  Play,
  X,
} from "lucide-react";

export interface InFlightStudyWidgetProps {
  activeTab: WorkspaceTab;
  isMyViewOpen: boolean;
  tasks: TaskItem[];
  workspaceConfig: WorkspaceConfig;
  onOpenFullscreenFlight: () => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onCompleteTask: (task: TaskItem) => void;
}

export const InFlightStudyWidget: React.FC<InFlightStudyWidgetProps> =
  React.memo(
    ({
      activeTab,
      isMyViewOpen,
      tasks,
      workspaceConfig,
      onOpenFullscreenFlight,
      onSelectTab,
      onCompleteTask,
    }) => {
      const {
        phase,
        origin,
        destination,
        remainingSeconds,
        isPaused,
        progress,
        distanceRemaining,
        objective,
        pinnedTaskId,
        toggleHold,
        startNewFlight,
        setIsFullscreenFlight,
      } = useFocusFlight();

      const [collapsed, setCollapsed] = useState(false);

      const handleOpenFullscreen = () => {
        setIsFullscreenFlight(true);
        onOpenFullscreenFlight();
      };

      const syllabus = workspaceConfig.studySession?.syllabus || null;
      const syllabusMetrics = useMemo(
        () => computeSyllabusProgress(syllabus),
        [syllabus]
      );

      const pinnedTask = useMemo(
        () =>
          pinnedTaskId
            ? tasks.find((t) => t.id === pinnedTaskId && t.type !== "header") ||
              null
            : null,
        [tasks, pinnedTaskId]
      );

      const todayStats = useMemo(() => {
        const todayYmd = getLocalDateYMD(new Date());
        const real = tasks.filter((t) => t.type !== "header");
        const todayPool = real.filter((t) => {
          const ymd = t.due_date ? t.due_date.slice(0, 10) : null;
          if (t.is_canvas_assignment && ymd && ymd < todayYmd) return false;
          if (t.section_group === "TODAY") return true;
          if (ymd) return ymd <= todayYmd;
          return false;
        });
        const list = todayPool.length > 0 ? todayPool : real;
        const done = list.filter((t) => isTaskDoneStatus(t)).length;
        return {
          done,
          total: list.length,
          pct: list.length > 0 ? Math.round((done / list.length) * 100) : 0,
        };
      }, [tasks]);

      // Only show across the app when actively in flight (or just landed) and my view is closed
      if (isMyViewOpen || phase === "preflight") {
        return null;
      }

      const flightPct = Math.round(progress * 100);
      const hasFloStudy = Boolean(syllabus && syllabusMetrics.totalActive > 0);
      const subtasks = pinnedTask?.subtasks || [];
      const doneSubtasks = subtasks.filter((s) => s.completed).length;

      if (collapsed) {
        return (
          <div className="fixed top-14 right-3 sm:top-auto sm:right-auto sm:bottom-4 sm:left-4 z-40 inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-zinc-950/95 px-3.5 py-2 text-xs text-zinc-100 shadow-2xl">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                phase === "landed"
                  ? "bg-white"
                  : isPaused
                  ? "bg-zinc-500"
                  : "bg-white animate-pulse"
              }`}
            />
            <span className="font-mono text-[11px] text-zinc-200">
              {origin.code} → {destination.code}
            </span>
            <span className="font-mono text-xs font-semibold text-white tabular-nums">
              {phase === "landed" ? "LANDED" : formatMMSS(remainingSeconds)}
            </span>
            {hasFloStudy && (
              <span className="font-mono text-[11px] text-zinc-400">
                · {syllabusMetrics.percentage}% study
              </span>
            )}
            <button
              type="button"
              onClick={handleOpenFullscreen}
              className="text-zinc-400 hover:text-white transition-colors"
              title="Open Fullscreen Flight"
              aria-label="Open Fullscreen Flight"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="text-zinc-400 hover:text-white transition-colors"
              title="Expand flight & study widget"
              aria-label="Expand widget"
            >
              <ChevronUp className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      }

      return (
        <div className="fixed top-14 right-3 sm:top-auto sm:right-auto sm:bottom-4 sm:left-4 z-40 w-[300px] sm:w-[330px] rounded-2xl border border-white/15 bg-zinc-950/95 p-3.5 text-zinc-100 shadow-2xl space-y-2.5">
          {/* Row 1: Flight Route + Timer + Quick Controls */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Plane className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
              <span className="font-mono text-xs font-medium text-zinc-200 tracking-wider">
                {origin.code} <span className="text-zinc-600">→</span>{" "}
                {destination.code}
              </span>
              <span className="font-mono text-xs font-semibold text-white tabular-nums">
                {phase === "landed" ? "LANDED" : formatMMSS(remainingSeconds)}
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {phase === "airborne" && (
                <button
                  type="button"
                  onClick={() => toggleHold()}
                  className="rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/10 p-1 text-zinc-300 hover:text-white transition-colors"
                  title={isPaused ? "Resume flight" : "Hold flight"}
                  aria-label={isPaused ? "Resume flight" : "Hold flight"}
                >
                  {isPaused ? (
                    <Play className="w-3 h-3 fill-current" />
                  ) : (
                    <Pause className="w-3 h-3 fill-current" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenFullscreen}
                className="rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/10 p-1 text-zinc-300 hover:text-white transition-colors"
                title="Open Fullscreen Flight"
                aria-label="Open Fullscreen Flight"
              >
                <Maximize2 className="w-3 h-3" />
              </button>

              <button
                type="button"
                onClick={() => setCollapsed(true)}
                className="rounded-md p-1 text-zinc-500 hover:text-zinc-200 transition-colors"
                title="Minimize widget"
                aria-label="Minimize widget"
              >
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {phase === "landed" && (
                <button
                  type="button"
                  onClick={startNewFlight}
                  className="rounded-md p-1 text-zinc-500 hover:text-zinc-200 transition-colors"
                  title="Dismiss landed flight"
                  aria-label="Dismiss"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Flight Progress Hairline */}
          <div className="space-y-1">
            <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
              <span>
                {phase === "landed"
                  ? `Arrived ${destination.city}`
                  : isPaused
                  ? "Holding pattern"
                  : `${distanceRemaining.toLocaleString()} mi remaining`}
              </span>
              <span>{flightPct}%</span>
            </div>
            <div className="h-[2px] w-full rounded-full bg-white/[0.08] overflow-hidden">
              <div
                className="h-full bg-white transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(2, flightPct))}%` }}
              />
            </div>
          </div>

          {/* Live Study Session Progress Block */}
          <div className="pt-2 border-t border-white/[0.07] space-y-2">
            {hasFloStudy && syllabus ? (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                        Study Session
                      </span>
                      {activeTab !== "study" && (
                        <button
                          type="button"
                          onClick={() => onSelectTab("study")}
                          className="font-mono text-[10px] text-zinc-300 hover:text-white underline underline-offset-2"
                        >
                          open flo →
                        </button>
                      )}
                    </div>
                    <p className="text-xs font-medium text-zinc-200 truncate">
                      {syllabusMetrics.activeSubtopic?.title || syllabus.title}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold text-white tabular-nums shrink-0">
                    {syllabusMetrics.percentage}%
                  </span>
                </div>

                <div className="h-[2px] w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-zinc-300 transition-all duration-500"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.max(2, syllabusMetrics.percentage)
                      )}%`,
                    }}
                  />
                </div>

                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-500">
                  <span>
                    {syllabusMetrics.completedCount}/
                    {syllabusMetrics.totalActive} topics mastered
                  </span>
                  <span>
                    {todayStats.done}/{todayStats.total} tasks today
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] uppercase tracking-wider text-zinc-500">
                    Session Progress
                  </span>
                  <span className="font-mono text-[10px] text-zinc-400">
                    {subtasks.length > 0
                      ? `${doneSubtasks}/${subtasks.length} steps`
                      : `${todayStats.done}/${todayStats.total} tasks today`}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-zinc-200 truncate flex-1">
                    {pinnedTask?.title ||
                      objective.trim() ||
                      "Deep focus study session"}
                  </p>
                  {pinnedTask && !isTaskDoneStatus(pinnedTask) && (
                    <button
                      type="button"
                      onClick={() => onCompleteTask(pinnedTask)}
                      className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.05] hover:bg-white/12 px-2 py-0.5 text-[10px] text-zinc-200 shrink-0 transition-colors"
                    >
                      <Check className="w-2.5 h-2.5" />
                      <span>Done</span>
                    </button>
                  )}
                </div>

                <div className="h-[2px] w-full rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-zinc-300 transition-all duration-500"
                    style={{
                      width: `${
                        subtasks.length > 0
                          ? Math.round((doneSubtasks / subtasks.length) * 100)
                          : todayStats.pct
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      );
    }
  );

InFlightStudyWidget.displayName = "InFlightStudyWidget";

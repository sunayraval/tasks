"use client";

import React, { useMemo, useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  BadgeColorKey,
  BADGE_COLOR_MAP,
  CustomOptionItem,
  getBadgeClasses,
  SubTask,
  TaskItem,
  TaskStatus,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  formatDueDateInputValue,
  isTaskDoneStatus,
  stripSectionHeaderDecorations,
} from "@/utils/myDayUtils";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  Calendar,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Flag,
  GraduationCap,
  Plus,
  Trash2,
  X,
} from "lucide-react";

interface TaskChecklistViewProps {
  visibleRows: TaskItem[];
  allTasks: TaskItem[];
  selectedTaskId: string | null;
  newlyCreatedRowId: string | null;
  workspaceConfig: WorkspaceConfig;
  onClearNewlyCreatedRowId: () => void;
  onSelectTask: (taskId: string | null) => void;
  onUpdateTask: (taskId: string, updates: Partial<TaskItem>) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveRowStep: (rowId: string, dir: -1 | 1) => void;
  onCreateTask: (afterRowId?: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
  onStudyTask?: (task: TaskItem) => void;
}

function isHeaderItem(t: TaskItem): boolean {
  return Boolean(t.custom_properties?.is_header);
}

function isInProgressItem(t: TaskItem): boolean {
  if (isHeaderItem(t)) return false;
  const s = (t.status || "").toLowerCase().trim();
  return (
    s === "in progress" ||
    s === "in_progress" ||
    s === "doing" ||
    s === "working"
  );
}

function getTaskSubtasks(t: TaskItem): SubTask[] {
  if (Array.isArray(t.subtasks)) return t.subtasks;
  if (Array.isArray(t.custom_properties?.subtasks)) {
    return t.custom_properties.subtasks as SubTask[];
  }
  return [];
}

function formatShortTime(minutes: number): string {
  if (!minutes || minutes <= 0) return "30m";
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

function formatDueBadge(
  dueDateISO: string | null,
  isDone: boolean
): { label: string; isOverdue: boolean; isToday: boolean } {
  if (!dueDateISO) {
    return { label: "No due date", isOverdue: false, isToday: false };
  }
  const due = new Date(dueDateISO);
  if (isNaN(due.getTime())) {
    return { label: "No due date", isOverdue: false, isToday: false };
  }
  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const startOfDue = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const diffDays = Math.round(
    (startOfDue.getTime() - startOfToday.getTime()) / (1000 * 60 * 60 * 24)
  );

  if (diffDays === 0) {
    return { label: "Today", isOverdue: false, isToday: true };
  }
  if (diffDays === 1) {
    return { label: "Tomorrow", isOverdue: false, isToday: false };
  }
  if (diffDays === -1) {
    return {
      label: isDone ? "Yesterday" : "Overdue (1d)",
      isOverdue: !isDone,
      isToday: false,
    };
  }
  if (diffDays < -1) {
    return {
      label: isDone
        ? `${Math.abs(diffDays)}d ago`
        : `Overdue (${Math.abs(diffDays)}d)`,
      isOverdue: !isDone,
      isToday: false,
    };
  }
  if (diffDays <= 7) {
    return { label: `In ${diffDays}d`, isOverdue: false, isToday: false };
  }
  return {
    label: due.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
    isOverdue: false,
    isToday: false,
  };
}

function getOptionMeta(
  list: CustomOptionItem[],
  value: string,
  fallback: BadgeColorKey = "slate"
): { color: BadgeColorKey; dot: string } {
  const found = list.find(
    (item) =>
      item.id.toLowerCase() === (value || "").toLowerCase() ||
      item.label.toLowerCase() === (value || "").toLowerCase()
  );
  const key = found?.color || fallback;
  return { color: key, dot: BADGE_COLOR_MAP[key]?.dot || "#94a3b8" };
}

interface ChecklistTaskCardProps {
  task: TaskItem;
  index: number;
  isFirstGlobal: boolean;
  isLastGlobal: boolean;
  isSelected: boolean;
  isNewlyCreated: boolean;
  workspaceConfig: WorkspaceConfig;
  onClearNewlyCreatedRowId: () => void;
  onSelectTask: (taskId: string | null) => void;
  onUpdateTask: (taskId: string, updates: Partial<TaskItem>) => void;
  onDeleteTask: (taskId: string) => void;
  onMoveRowStep: (rowId: string, dir: -1 | 1) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
  onStudyTask?: (task: TaskItem) => void;
}

const ChecklistTaskCard: React.FC<ChecklistTaskCardProps> = React.memo(
  ({
    task,
    index,
    isFirstGlobal,
    isLastGlobal,
    isSelected,
    isNewlyCreated,
    workspaceConfig,
    onClearNewlyCreatedRowId,
    onSelectTask,
    onUpdateTask,
    onDeleteTask,
    onMoveRowStep,
    onToggleSubtask,
    onAddSubtask,
    onDeleteSubtask,
    onStudyTask,
  }) => {
    const subtasks = getTaskSubtasks(task);
    const totalSteps = subtasks.length;
    const completedSteps = subtasks.filter((s) => s.completed).length;
    const stepPct =
      totalSteps > 0 ? Math.round((completedSteps / totalSteps) * 100) : 0;

    const isDone = isTaskDoneStatus(task);
    const isActive = !isDone && isInProgressItem(task);

    const [stepsExpanded, setStepsExpanded] = useState<boolean>(
      totalSteps > 0 && (isActive || totalSteps <= 4)
    );
    const [addingStep, setAddingStep] = useState(false);
    const [newStepText, setNewStepText] = useState("");
    const [editingTitle, setEditingTitle] = useState(isNewlyCreated);
    const [titleDraft, setTitleDraft] = useState(task.title);
    const [editingDate, setEditingDate] = useState(false);
    const titleInputRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => {
      setTitleDraft(task.title);
    }, [task.title]);

    useEffect(() => {
      if (isNewlyCreated) {
        setEditingTitle(true);
      }
    }, [isNewlyCreated]);

    useEffect(() => {
      if (editingTitle && titleInputRef.current) {
        titleInputRef.current.focus();
        titleInputRef.current.select();
      }
    }, [editingTitle]);

    const dueInfo = formatDueBadge(task.due_date, isDone);
    const typeMeta = getOptionMeta(workspaceConfig.types, task.type, "slate");
    const priorityMeta = getOptionMeta(
      workspaceConfig.priorities,
      task.priority,
      "slate"
    );

    const doneLabel =
      workspaceConfig.statuses.find((s) => {
        const l = s.label.toLowerCase().trim();
        return l === "done" || l === "completed";
      })?.label || "Done";

    const todoLabel =
      workspaceConfig.statuses.find((s) => {
        const l = s.label.toLowerCase().trim();
        return l !== "done" && l !== "completed";
      })?.label || "To Do";

    const inProgressLabel =
      workspaceConfig.statuses.find((s) => {
        const l = s.label.toLowerCase().trim();
        return (
          l === "in progress" ||
          l === "in_progress" ||
          l === "doing" ||
          l === "working"
        );
      })?.label || "In Progress";

    const handleToggleTaskDone = () => {
      const nextDone = !isDone;
      const nextSubtasks =
        nextDone && totalSteps > 0
          ? subtasks.map((st) => ({ ...st, completed: true }))
          : subtasks;

      onUpdateTask(task.id, {
        status: nextDone ? doneLabel : todoLabel,
        completed_at: nextDone ? new Date().toISOString() : null,
        ...(nextDone && totalSteps > 0
          ? {
              subtasks: nextSubtasks,
              custom_properties: {
                ...(task.custom_properties || {}),
                subtasks: nextSubtasks,
              },
            }
          : {}),
      });
    };

    const handleCycleStatus = () => {
      let nextStatus: TaskStatus;
      if (isDone) {
        nextStatus = todoLabel;
      } else if (isActive) {
        nextStatus = doneLabel;
      } else {
        nextStatus = inProgressLabel;
      }
      const isNowDone = nextStatus.toLowerCase().trim() === doneLabel.toLowerCase().trim();
      const nextSubtasks =
        isNowDone && totalSteps > 0
          ? subtasks.map((st) => ({ ...st, completed: true }))
          : subtasks;

      onUpdateTask(task.id, {
        status: nextStatus,
        completed_at: isNowDone ? new Date().toISOString() : null,
        ...(isNowDone && totalSteps > 0
          ? {
              subtasks: nextSubtasks,
              custom_properties: {
                ...(task.custom_properties || {}),
                subtasks: nextSubtasks,
              },
            }
          : {}),
      });
    };

    const commitTitle = () => {
      const cleaned = titleDraft.trim() || "Untitled Task";
      if (cleaned !== task.title) {
        onUpdateTask(task.id, { title: cleaned });
      }
      setEditingTitle(false);
      if (isNewlyCreated) {
        onClearNewlyCreatedRowId();
      }
    };

    const handleSubmitStep = (e: React.FormEvent) => {
      e.preventDefault();
      const cleaned = newStepText.trim();
      if (!cleaned) return;
      onAddSubtask(task.id, cleaned);
      setNewStepText("");
      setAddingStep(false);
      setStepsExpanded(true);
    };

    const stepNumber = String(index + 1).padStart(2, "0");

    return (
      <motion.div
        layout="position"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{ duration: 0.18 }}
        className="relative flex items-start gap-3.5 sm:gap-5 group"
      >
        {/* Left Circular Check-off Node (matching My Journey waypoint style) */}
        <div className="relative z-10 flex flex-col items-center pt-4 shrink-0">
          <button
            type="button"
            onClick={handleToggleTaskDone}
            title={
              isDone
                ? "Completed — click to reopen"
                : isActive
                ? "In Progress — click to check off"
                : "Click to check off task"
            }
            aria-label={
              isDone
                ? `Mark "${task.title}" as not done`
                : `Mark "${task.title}" as done`
            }
            className={`relative flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border transition-all duration-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70 ${
              isDone
                ? "border-emerald-400/70 bg-emerald-500 text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.45)]"
                : isActive
                ? "border-primary bg-black/70 text-primary shadow-[0_0_20px_color-mix(in_srgb,var(--primary)_50%,transparent)] hover:bg-emerald-500/20 hover:border-emerald-400 hover:text-emerald-300"
                : "border-white/20 bg-black/60 text-white/75 hover:border-emerald-400/70 hover:text-emerald-300 hover:bg-emerald-500/10"
            }`}
          >
            {isDone ? (
              <Check className="w-5 h-5" strokeWidth={2.8} />
            ) : isActive ? (
              <Flag className="w-4 h-4 fill-current" />
            ) : (
              <span className="font-mono text-xs font-bold tracking-tight">
                {stepNumber}
              </span>
            )}
          </button>
        </div>

        {/* Subtle Horizontal Branch Connector */}
        <div
          className={`hidden sm:block mt-[35px] -ml-4 w-5 h-px shrink-0 transition-colors duration-300 ${
            isDone
              ? "bg-emerald-400/50"
              : isActive || isSelected
              ? "bg-primary/65"
              : "bg-white/15 group-hover:bg-white/30"
          }`}
          aria-hidden="true"
        />

        {/* Semantic Checklist Card */}
        <article
          className={`relative flex-1 min-w-0 rounded-2xl border p-4 sm:p-5 transition-colors duration-200 ${
            isSelected
              ? "theme-panel border-primary/80 shadow-[0_0_28px_-4px_color-mix(in_srgb,var(--primary)_45%,transparent)]"
              : isDone
              ? "theme-panel border-emerald-400/25 opacity-85 hover:opacity-100"
              : isActive
              ? "theme-panel border-primary/45 shadow-[0_12px_32px_-8px_rgba(0,0,0,0.45),0_0_18px_-6px_color-mix(in_srgb,var(--primary)_28%,transparent)]"
              : "theme-panel hover:border-white/25"
          }`}
        >
          {/* Top Metadata & Quick Actions Header */}
          <header className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {/* Due Date Pill (inline editable on click) */}
              {editingDate ? (
                <input
                  type="date"
                  autoFocus
                  value={formatDueDateInputValue(task.due_date)}
                  onBlur={() => setEditingDate(false)}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateTask(task.id, {
                      due_date: val
                        ? new Date(`${val}T23:59:00`).toISOString()
                        : null,
                    });
                    setEditingDate(false);
                  }}
                  className="rounded-full border border-primary/50 bg-black/70 px-2.5 py-0.5 text-[11px] font-mono text-white focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingDate(true)}
                  title="Click to change due date"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-mono font-semibold transition-colors ${
                    dueInfo.isOverdue
                      ? "border-red-400/50 bg-red-500/15 text-red-300 hover:bg-red-500/25"
                      : dueInfo.isToday
                      ? "border-primary/45 bg-primary/15 text-highlight hover:bg-primary/25"
                      : "border-white/15 bg-black/35 text-white/80 hover:border-primary/50 hover:text-white"
                  }`}
                >
                  {dueInfo.isOverdue ? (
                    <AlertCircle className="w-3 h-3 text-red-400 shrink-0" />
                  ) : (
                    <Calendar className="w-3 h-3 text-primary/90 shrink-0" />
                  )}
                  <span>{dueInfo.label}</span>
                </button>
              )}

              {/* Category Pill */}
              {task.type && (
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${getBadgeClasses(
                    typeMeta.color
                  )}`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: typeMeta.dot }}
                  />
                  {task.type}
                </span>
              )}

              {/* Priority Pill */}
              {task.priority && (
                <span
                  className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${getBadgeClasses(
                    priorityMeta.color
                  )}`}
                >
                  {task.priority}
                </span>
              )}

              {/* Clickable Status Pill */}
              <button
                type="button"
                onClick={handleCycleStatus}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider transition-colors ${
                  isDone
                    ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                    : isActive
                    ? "border-primary/50 bg-primary/15 text-highlight hover:bg-primary/25"
                    : "border-white/12 bg-white/5 text-white/60 hover:text-white hover:bg-white/10"
                }`}
                title="Click to cycle task status"
              >
                {task.status || "To Do"}
              </button>

              {/* Est. Time Pill */}
              {task.estimated_minutes > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-black/30 px-2 py-0.5 text-[10.5px] font-mono text-white/60">
                  <Clock className="w-2.5 h-2.5 opacity-70" />
                  {formatShortTime(task.estimated_minutes)}
                </span>
              )}

              {/* Canvas Course Code */}
              {task.is_canvas_assignment && task.canvas_course_code && (
                <span className="rounded-full border border-orange-500/40 bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold text-orange-300">
                  {task.canvas_course_code}
                </span>
              )}

              {/* Tags */}
              {task.tags?.map((tag) => {
                const tagMeta = getOptionMeta(
                  workspaceConfig.tags,
                  tag,
                  "cyan"
                );
                return (
                  <span
                    key={tag}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${getBadgeClasses(
                      tagMeta.color
                    )}`}
                  >
                    {tag}
                  </span>
                );
              })}
            </div>

            {/* Hover-revealed clean action toolbar */}
            <div className="flex items-center gap-0.5 opacity-80 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
              <button
                type="button"
                disabled={isFirstGlobal}
                onClick={() => onMoveRowStep(task.id, -1)}
                title="Move up"
                className="rounded-lg p-1.5 text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition-colors"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={isLastGlobal}
                onClick={() => onMoveRowStep(task.id, 1)}
                title="Move down"
                className="rounded-lg p-1.5 text-white/50 hover:text-white hover:bg-white/10 disabled:opacity-25 disabled:pointer-events-none transition-colors"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              {onStudyTask && (
                <button
                  type="button"
                  onClick={() => onStudyTask(task)}
                  title="Study this task in Flo"
                  className="rounded-lg p-1.5 text-white/50 hover:text-primary hover:bg-white/10 transition-colors"
                >
                  <GraduationCap className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  onSelectTask(isSelected ? null : task.id)
                }
                title="Open rich-text document"
                className="rounded-lg p-1.5 text-white/50 hover:text-primary hover:bg-white/10 transition-colors"
              >
                <FileText className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteTask(task.id)}
                title="Delete task"
                className="rounded-lg p-1.5 text-white/50 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </header>

          {/* Primary Task Title & Notes */}
          <div className="space-y-1">
            {editingTitle ? (
              <input
                ref={titleInputRef}
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitTitle();
                  if (e.key === "Escape") {
                    setTitleDraft(task.title);
                    setEditingTitle(false);
                  }
                }}
                placeholder="Type task title..."
                className="w-full rounded-lg border border-primary/50 bg-black/60 px-2.5 py-1 text-base sm:text-[17px] font-bold text-white focus:outline-none"
              />
            ) : (
              <h3
                onClick={() => setEditingTitle(true)}
                title="Click to edit title"
                className={`cursor-text text-base sm:text-[17px] font-bold tracking-tight leading-snug ${
                  isDone
                    ? "text-white/65 line-through decoration-emerald-400/60"
                    : "text-white"
                }`}
              >
                {task.title || "Untitled Task"}
              </h3>
            )}

            {task.notes && task.notes.trim().length > 0 && (
              <p className="text-xs sm:text-[13px] text-white/65 leading-relaxed">
                {task.notes}
              </p>
            )}
          </div>

          {/* Embedded Subtasks Checklist Section (matching My Journey Key Steps) */}
          {(totalSteps > 0 || addingStep) && (
            <div className="mt-3.5 pt-3 border-t border-white/10">
              <div className="flex items-center justify-between gap-2 mb-2">
                <button
                  type="button"
                  onClick={() => setStepsExpanded((v) => !v)}
                  aria-expanded={stepsExpanded}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-white/65 hover:text-white transition-colors"
                >
                  {stepsExpanded ? (
                    <ChevronUp className="w-3.5 h-3.5 text-white/50" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5 text-white/50" />
                  )}
                  <span>
                    Subtasks ({completedSteps}/{totalSteps})
                  </span>
                </button>

                {totalSteps > 0 && (
                  <div className="flex items-center gap-2">
                    <div className="h-1.5 w-20 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${stepPct}%`,
                          backgroundColor:
                            stepPct === 100 ? "#34d399" : "var(--primary)",
                        }}
                      />
                    </div>
                    <span className="text-[10px] font-mono text-white/55 w-7 text-right">
                      {stepPct}%
                    </span>
                  </div>
                )}
              </div>

              <AnimatePresence initial={false}>
                {stepsExpanded && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.2 }}
                    className="overflow-hidden"
                  >
                    <ul className="space-y-1.5 mt-1.5">
                      {subtasks.map((st) => (
                        <li
                          key={st.id}
                          className="group/step flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-white/[0.05] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => onToggleSubtask(task.id, st.id)}
                            className="flex items-center gap-2.5 text-left flex-1 min-w-0"
                          >
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                                st.completed
                                  ? "border-emerald-400/70 bg-emerald-500/25 text-emerald-300"
                                  : "border-white/25 bg-black/30 text-transparent hover:border-primary/60"
                              }`}
                            >
                              <Check className="w-3 h-3" strokeWidth={3} />
                            </span>
                            <span
                              className={`text-xs sm:text-[13px] leading-snug ${
                                st.completed
                                  ? "text-white/45 line-through"
                                  : "text-white/85"
                              }`}
                            >
                              {st.title}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSubtask(task.id, st.id)}
                            title="Remove subtask"
                            className="opacity-0 group-hover/step:opacity-100 rounded p-0.5 text-white/35 hover:text-rose-400 transition-all"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Compact Inline "+ Add subtask" Trigger / Form */}
          <div className="mt-2.5 flex items-center justify-between">
            {addingStep ? (
              <form
                onSubmit={handleSubmitStep}
                className="flex items-center gap-2 w-full"
              >
                <input
                  type="text"
                  autoFocus
                  value={newStepText}
                  onChange={(e) => setNewStepText(e.target.value)}
                  placeholder="Add a subtask step..."
                  className="flex-1 rounded-lg border theme-input px-2.5 py-1.5 text-xs placeholder:text-white/35 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!newStepText.trim()}
                  className="rounded-lg bg-primary/25 border border-primary/50 px-2.5 py-1.5 text-xs font-semibold text-highlight hover:bg-primary/35 disabled:opacity-40 transition-colors"
                >
                  Add
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAddingStep(false);
                    setNewStepText("");
                  }}
                  className="rounded-lg p-1.5 text-white/45 hover:text-white hover:bg-white/10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setStepsExpanded(true);
                  setAddingStep(true);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-white/40 hover:text-highlight transition-colors"
              >
                <Plus className="w-3 h-3" />
                <span>Add subtask</span>
              </button>
            )}
          </div>
        </article>
      </motion.div>
    );
  }
);

ChecklistTaskCard.displayName = "ChecklistTaskCard";

export const TaskChecklistView: React.FC<TaskChecklistViewProps> = ({
  visibleRows,
  allTasks,
  selectedTaskId,
  newlyCreatedRowId,
  workspaceConfig,
  onClearNewlyCreatedRowId,
  onSelectTask,
  onUpdateTask,
  onDeleteTask,
  onMoveRowStep,
  onCreateTask,
  onToggleSubtask,
  onAddSubtask,
  onDeleteSubtask,
  onStudyTask,
}) => {
  // Group visible rows by section header while preserving exact document order
  const sections = useMemo(() => {
    const groups: Array<{
      id: string;
      header: TaskItem | null;
      tasks: TaskItem[];
    }> = [];

    let currentGroup: {
      id: string;
      header: TaskItem | null;
      tasks: TaskItem[];
    } | null = null;

    for (const row of visibleRows) {
      if (isHeaderItem(row)) {
        currentGroup = { id: row.id, header: row, tasks: [] };
        groups.push(currentGroup);
      } else {
        if (!currentGroup) {
          currentGroup = { id: "__unheaded__", header: null, tasks: [] };
          groups.push(currentGroup);
        }
        currentGroup.tasks.push(row);
      }
    }

    return groups;
  }, [visibleRows]);

  const totalVisibleTasks = useMemo(
    () => visibleRows.filter((r) => !isHeaderItem(r)).length,
    [visibleRows]
  );

  const taskIndexInAll = useMemo(() => {
    const map = new Map<string, number>();
    allTasks.forEach((t, i) => map.set(t.id, i));
    return map;
  }, [allTasks]);

  if (totalVisibleTasks === 0 && sections.length === 0) {
    return (
      <div className="rounded-2xl border theme-panel p-10 text-center space-y-3">
        <p className="text-sm font-semibold text-white/80">
          No tasks match the current filter.
        </p>
        <p className="text-xs text-white/50">
          Try switching filters or add a new task below.
        </p>
        <button
          type="button"
          onClick={() => onCreateTask()}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-zinc-950 hover:opacity-90 transition-all shadow-lg"
        >
          <Plus className="w-4 h-4" strokeWidth={2.5} />
          Add First Task
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-6">
      {sections.map((section) => {
        const cleanHeaderTitle = section.header
          ? stripSectionHeaderDecorations(section.header.title) ||
            section.header.title
          : null;
        const sectionCompletedCount = section.tasks.filter((t) =>
          isTaskDoneStatus(t)
        ).length;

        // Spine fill percentage inside this section
        const sectionSpinePct = (() => {
          const ts = section.tasks;
          if (ts.length === 0) return 0;
          let highestIdx = -1;
          ts.forEach((t, idx) => {
            if (isTaskDoneStatus(t) || isInProgressItem(t)) {
              highestIdx = idx;
            }
          });
          if (highestIdx < 0) return 0;
          if (ts.length === 1) return isTaskDoneStatus(ts[0]) ? 100 : 50;
          return Math.min(100, Math.round((highestIdx / (ts.length - 1)) * 100));
        })();

        return (
          <section key={section.id} className="space-y-3.5">
            {/* Section Header Bar */}
            {section.header && (
              <div className="flex items-center justify-between gap-3 px-1">
                <div className="flex items-center gap-2.5 min-w-0">
                  <h2 className="text-xs sm:text-sm font-bold uppercase tracking-wider text-highlight truncate">
                    {cleanHeaderTitle}
                  </h2>
                  <span className="rounded-full border border-white/12 bg-black/35 px-2 py-0.5 text-[10.5px] font-mono text-white/60 shrink-0">
                    {sectionCompletedCount}/{section.tasks.length}
                  </span>
                </div>

                <div className="flex-1 h-px bg-white/10 hidden sm:block" />

                <button
                  type="button"
                  onClick={() => onCreateTask(section.header!.id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-primary/35 bg-primary/10 px-2.5 py-1 text-[11px] font-semibold text-highlight hover:bg-primary hover:text-zinc-950 transition-all shrink-0"
                  title={`Add task under ${cleanHeaderTitle}`}
                >
                  <Plus className="w-3 h-3" />
                  <span>Add task</span>
                </button>
              </div>
            )}

            {/* Vertical Journey-Style Checklist Cards */}
            {section.tasks.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-black/20 px-4 py-3 text-xs text-white/45 flex items-center justify-between">
                <span>No tasks in this section yet.</span>
                {section.header && (
                  <button
                    type="button"
                    onClick={() => onCreateTask(section.header!.id)}
                    className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                  >
                    <Plus className="w-3 h-3" />
                    Add one
                  </button>
                )}
              </div>
            ) : (
              <div className="relative">
                {/* Vertical Spine Track (aligned to circular node center) */}
                {section.tasks.length > 1 && (
                  <div
                    className="pointer-events-none absolute left-[17px] sm:left-[19px] top-8 bottom-8 w-[2px] rounded-full bg-white/12 overflow-hidden"
                    aria-hidden="true"
                  >
                    <motion.div
                      className="w-full rounded-full"
                      initial={false}
                      animate={{ height: `${sectionSpinePct}%` }}
                      transition={{ duration: 0.45, ease: "easeOut" }}
                      style={{
                        background:
                          "linear-gradient(180deg, #34d399 0%, var(--primary) 75%, transparent 100%)",
                      }}
                    />
                  </div>
                )}

                <div className="space-y-3.5">
                  <AnimatePresence initial={false}>
                    {section.tasks.map((task, idx) => {
                      const globalIdx = taskIndexInAll.get(task.id) ?? 0;
                      return (
                        <ChecklistTaskCard
                          key={task.id}
                          task={task}
                          index={idx}
                          isFirstGlobal={globalIdx <= 0}
                          isLastGlobal={globalIdx >= allTasks.length - 1}
                          isSelected={selectedTaskId === task.id}
                          isNewlyCreated={newlyCreatedRowId === task.id}
                          workspaceConfig={workspaceConfig}
                          onClearNewlyCreatedRowId={onClearNewlyCreatedRowId}
                          onSelectTask={onSelectTask}
                          onUpdateTask={onUpdateTask}
                          onDeleteTask={onDeleteTask}
                          onMoveRowStep={onMoveRowStep}
                          onToggleSubtask={onToggleSubtask}
                          onAddSubtask={onAddSubtask}
                          onDeleteSubtask={onDeleteSubtask}
                          onStudyTask={onStudyTask}
                        />
                      );
                    })}
                  </AnimatePresence>
                </div>
              </div>
            )}
          </section>
        );
      })}

      {/* Bottom Waypoint: "+ Add new task" */}
      <div className="relative pt-1 flex items-center gap-3.5 sm:gap-5">
        <button
          type="button"
          onClick={() => onCreateTask()}
          className="relative z-10 flex h-9 w-9 sm:h-10 sm:w-10 items-center justify-center rounded-full border border-dashed border-white/25 bg-black/45 text-white/60 hover:border-primary hover:text-primary hover:bg-primary/15 transition-all"
          title="Add new task"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => onCreateTask()}
          className="text-xs font-semibold text-white/50 hover:text-highlight transition-colors"
        >
          + Add new task to checklist
        </button>
      </div>
    </div>
  );
};

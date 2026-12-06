"use client";

import React, { useMemo, useState, useRef, useEffect } from "react";
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragEndEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  TaskItem,
  TaskStatus,
  ViewMode,
  WorkspaceConfig,
  ColumnHeadersConfig,
  CustomOptionItem,
  BadgeColorKey,
  BADGE_COLOR_KEYS,
  BADGE_COLOR_MAP,
  getBadgeClasses,
  SubTask,
} from "@/types/taskit";
import {
  ArrowUpDown,
  CheckCircle2,
  Circle,
  FileText,
  GripVertical,
  Plus,
  Search,
  ChevronDown,
  ChevronRight,
  Filter,
  AlertCircle,
  Trash2,
  Pencil,
  Check,
  Tag,
  Settings2,
  Heading,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  CornerDownRight,
  CheckSquare,
  GraduationCap,
  ListChecks,
  Table2,
} from "lucide-react";
import { TaskDocumentEditor } from "@/components/editor/TaskDocumentEditor";
import { TaskChecklistView } from "@/components/tasks/TaskChecklistView";
import {
  computeSubtaskAutoStatusUpdate,
  formatDueDateInputValue,
} from "@/utils/myDayUtils";

interface TaskTableProps {
  tasks: TaskItem[];
  selectedTaskId: string | null;
  viewMode: ViewMode;
  workspaceConfig: WorkspaceConfig;
  onSelectTask: (taskId: string | null) => void;
  onUpdateTask: (taskId: string, updates: Partial<TaskItem>) => void;
  onDeleteTask: (taskId: string) => void;
  onReorderTasks: (newTasks: TaskItem[]) => void;
  onInlineCreateTask: (afterRowId?: string) => string;
  onInlineCreateHeader: (afterRowId?: string, defaultTitle?: string) => string;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onStudyTask?: (task: TaskItem) => void;
  onResumeSnapshot?: (taskId: string) => void;
  onOpenSettingsTab: (
    tab: "appearance" | "customize" | "view" | "ai" | "integrations"
  ) => void;
}

export function isTaskHeaderRow(task: TaskItem): boolean {
  return Boolean(task.custom_properties?.is_header);
}

export function isTaskCompleted(t: TaskItem): boolean {
  if (isTaskHeaderRow(t)) return false;
  const s = (t.status || "").toLowerCase().trim();
  return s === "done" || s === "completed" || Boolean(t.completed_at);
}

export function isTaskInProgress(t: TaskItem): boolean {
  if (isTaskHeaderRow(t)) return false;
  const s = (t.status || "").toLowerCase().trim();
  return (
    s === "in progress" ||
    s === "in_progress" ||
    s === "doing" ||
    s === "working"
  );
}

export function isTaskToDo(t: TaskItem): boolean {
  if (isTaskHeaderRow(t)) return false;
  const s = (t.status || "").toLowerCase().trim();
  return s === "to do" || s === "todo" || s === "backlog";
}

export function formatRelativeDueDate(
  dueDateISO: string | null,
  status: TaskStatus
): {
  label: string;
  isOverdue: boolean;
  isToday: boolean;
} {
  if (!dueDateISO) {
    return { label: "Set Date", isOverdue: false, isToday: false };
  }
  const due = new Date(dueDateISO);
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
      label: status === "Done" ? "Yesterday" : "Overdue (1d)",
      isOverdue: status !== "Done",
      isToday: false,
    };
  }
  if (diffDays < -1) {
    return {
      label: status === "Done" ? `${Math.abs(diffDays)}d ago` : "Overdue",
      isOverdue: status !== "Done",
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

export function formatEstimatedTime(minutes: number): string {
  if (!minutes || minutes <= 0) return "30m";
  if (minutes < 60) return `${minutes}m`;
  const hrs = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`;
}

// Inline Editable Text Input (works like a document line)
const InlineTextCell: React.FC<{
  value: string;
  placeholder: string;
  isDone?: boolean;
  autoFocus?: boolean;
  onCommit: (val: string) => void;
  onEnterKey?: () => void;
  className?: string;
}> = ({
  value,
  placeholder,
  isDone,
  autoFocus,
  onCommit,
  onEnterKey,
  className = "",
}) => {
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  useEffect(() => {
    if (autoFocus && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [autoFocus]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed !== value) {
      onCommit(trimmed);
    }
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur();
          onEnterKey?.();
        }
        if (e.key === "Escape") {
          setDraft(value);
          e.currentTarget.blur();
        }
      }}
      className={`w-full h-7 rounded-md bg-transparent px-1.5 text-xs sm:text-sm leading-none truncate focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-primary/70 transition-all ${
        isDone ? "line-through text-white/40" : "text-white"
      } placeholder-white/30 ${className}`}
    />
  );
};

// Custom Dark-Glass Popover Pill Dropdown (replaces native white <select>)
const PillPopoverDropdown: React.FC<{
  value: string;
  options: CustomOptionItem[];
  onSelect: (val: string) => void;
  onAddNewOption: (label: string, color: BadgeColorKey) => void;
  onOpenManage: () => void;
  placeholder?: string;
}> = ({
  value,
  options,
  onSelect,
  onAddNewOption,
  onOpenManage,
  placeholder = "Add option...",
}) => {
  const [open, setOpen] = useState(false);
  const [newLabel, setNewLabel] = useState("");
  const [newColor, setNewColor] = useState<BadgeColorKey>("cyan");
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const activeOpt = options.find(
    (o) =>
      o.label.toLowerCase() === (value || "").toLowerCase() ||
      o.id.toLowerCase() === (value || "").toLowerCase()
  );
  const badgeClasses = getBadgeClasses(activeOpt?.color || "slate");

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newLabel.trim();
    if (!cleaned) return;
    onAddNewOption(cleaned, newColor);
    onSelect(cleaned);
    setNewLabel("");
    setOpen(false);
  };

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-all hover:brightness-110 ${badgeClasses}`}
      >
        <span>{value || options[0]?.label || "Select"}</span>
        <ChevronDown className="w-3 h-3 opacity-70" />
      </button>

      {open && (
        <div
          className="absolute left-0 top-full mt-1.5 w-56 rounded-xl border theme-popover p-2 z-50 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
            {options.map((opt) => {
              const isSelected =
                opt.label.toLowerCase() === (value || "").toLowerCase();
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    onSelect(opt.label);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between rounded-lg px-2 py-1.5 text-left text-xs transition-colors ${
                    isSelected
                      ? "bg-white/15 text-white font-semibold"
                      : "text-white/80 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span
                    className={`rounded border px-2 py-0.5 text-[11px] font-medium ${getBadgeClasses(
                      opt.color
                    )}`}
                  >
                    {opt.label}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                </button>
              );
            })}
          </div>

          {/* Quick Add New Option Inline */}
          <form
            onSubmit={handleCreate}
            className="border-t border-white/10 pt-2 space-y-1.5"
          >
            <div className="flex items-center gap-1">
              <input
                type="text"
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder={placeholder}
                className="flex-1 rounded-lg border border-white/15 bg-black/75 px-2 py-1 text-[11px] text-white placeholder-white/40 focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-lg bg-primary px-2 py-1 text-[11px] font-bold text-black hover:brightness-110"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-1 pt-0.5">
              {BADGE_COLOR_KEYS.slice(0, 10).map((ck) => (
                <button
                  key={ck}
                  type="button"
                  onClick={() => setNewColor(ck)}
                  className={`h-3.5 w-3.5 rounded-full border ${
                    newColor === ck
                      ? "ring-2 ring-white scale-110"
                      : "opacity-60 hover:opacity-100"
                  }`}
                  style={{ backgroundColor: BADGE_COLOR_MAP[ck].dot }}
                  title={BADGE_COLOR_MAP[ck].label}
                />
              ))}
            </div>
          </form>

          <button
            type="button"
            onClick={() => {
              setOpen(false);
              onOpenManage();
            }}
            className="w-full flex items-center justify-center gap-1 border-t border-white/10 pt-1.5 text-[11px] text-primary hover:underline"
          >
            <Settings2 className="w-3 h-3" />
            <span>Edit Options in Settings</span>
          </button>
        </div>
      )}
    </div>
  );
};

// Custom Dark-Glass Duration Popover (replaces native white <select>)
const DurationPopoverCell: React.FC<{
  minutes: number;
  onChange: (mins: number) => void;
}> = ({ minutes, onChange }) => {
  const [open, setOpen] = useState(false);
  const [customMins, setCustomMins] = useState(String(minutes || 30));
  const containerRef = useRef<HTMLDivElement | null>(null);
  const presets = [15, 30, 45, 60, 90, 120, 180];

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-7 items-center gap-1 rounded-md border border-white/15 bg-black/40 px-2 text-xs font-mono text-white/90 hover:border-primary/60 transition-colors whitespace-nowrap"
      >
        <span>{formatEstimatedTime(minutes || 30)}</span>
        <ChevronDown className="w-3 h-3 opacity-60" />
      </button>

      {open && (
        <div
          className="absolute left-0 top-full mt-1.5 w-44 rounded-xl border theme-popover p-2 z-50 space-y-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="grid grid-cols-2 gap-1">
            {presets.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  onChange(p);
                  setOpen(false);
                }}
                className={`rounded-lg px-2 py-1 text-xs font-mono text-center transition-colors ${
                  minutes === p
                    ? "bg-primary text-black font-bold"
                    : "bg-white/5 text-white/80 hover:bg-white/15 hover:text-white"
                }`}
              >
                {formatEstimatedTime(p)}
              </button>
            ))}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const val = Math.max(5, parseInt(customMins, 10) || 30);
              onChange(val);
              setOpen(false);
            }}
            className="flex items-center gap-1 border-t border-white/10 pt-1.5"
          >
            <input
              type="number"
              min={5}
              max={600}
              value={customMins}
              onChange={(e) => setCustomMins(e.target.value)}
              placeholder="Mins"
              className="w-full rounded border border-white/15 bg-black/75 px-2 py-1 text-xs text-white font-mono focus:border-primary focus:outline-none"
            />
            <button
              type="submit"
              className="rounded bg-primary px-2 py-1 text-[11px] font-bold text-black"
            >
              Set
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

// Custom Dark-Glass Filter Popover for Top Bar
const FilterDropdown: React.FC<{
  label: string;
  value: string;
  options: CustomOptionItem[];
  onChange: (val: string) => void;
}> = ({ label, value, options, onChange }) => {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-lg border theme-input px-2.5 py-1.5 text-xs text-white/90 hover:border-primary/50 transition-colors"
      >
        <Filter className="w-3 h-3 text-primary" />
        <span>{value === "ALL" ? `All ${label}` : value}</span>
        <ChevronDown className="w-3 h-3 opacity-60" />
      </button>

      {open && (
        <div className="absolute left-0 top-full mt-1.5 w-48 rounded-xl border theme-popover p-1.5 z-50 space-y-1">
          <button
            type="button"
            onClick={() => {
              onChange("ALL");
              setOpen(false);
            }}
            className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
              value === "ALL"
                ? "bg-primary/20 text-highlight font-semibold"
                : "text-white/75 hover:bg-white/10 hover:text-white"
            }`}
          >
            <span>All {label}</span>
            {value === "ALL" && <Check className="w-3.5 h-3.5 text-primary" />}
          </button>
          {options.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                onChange(opt.label);
                setOpen(false);
              }}
              className={`w-full flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                value === opt.label
                  ? "bg-white/15 text-white font-semibold"
                  : "text-white/75 hover:bg-white/10 hover:text-white"
              }`}
            >
              <span
                className={`rounded border px-1.5 py-0.5 text-[10px] ${getBadgeClasses(
                  opt.color
                )}`}
              >
                {opt.label}
              </span>
              {value === opt.label && (
                <Check className="w-3.5 h-3.5 text-primary" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

// Sortable Wrapper for BOTH Header Divider Rows AND Task Rows
const SortableDocumentRow: React.FC<{
  item: TaskItem;
  isHeader: boolean;
  isSelected: boolean;
  children: (dragProps: {
    attributes: Record<string, any>;
    listeners: Record<string, any> | undefined;
  }) => React.ReactNode;
}> = ({ item, isHeader, isSelected, children }) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: item.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.55 : 1,
    zIndex: isDragging ? 30 : undefined,
  };

  return (
    <tr
      ref={setNodeRef}
      style={style}
      className={
        isHeader
          ? "group h-11 border-y theme-section-bg transition-colors"
          : `group h-12 border-b border-white/10 transition-colors ${
              isSelected
                ? "bg-primary/15"
                : item.status === "Done"
                ? "bg-black/25 opacity-60 hover:opacity-95"
                : "theme-row-hover"
            }`
      }
    >
      {children({ attributes, listeners })}
    </tr>
  );
};

export const DEFAULT_COLUMN_WIDTHS: Record<keyof ColumnHeadersConfig, number> = {
  title: 320,
  status: 140,
  type: 140,
  priority: 130,
  due_date: 140,
  estimated_minutes: 110,
  tags: 180,
  notes: 220,
};

export const MIN_COLUMN_WIDTHS: Record<keyof ColumnHeadersConfig, number> = {
  title: 180,
  status: 110,
  type: 110,
  priority: 100,
  due_date: 110,
  estimated_minutes: 90,
  tags: 120,
  notes: 130,
};

export const MAX_COLUMN_WIDTH = 1200;

class SmartPointerSensor extends PointerSensor {
  static activators = [
    {
      eventName: "onPointerDown" as const,
      handler: ({ nativeEvent: event }: { nativeEvent: PointerEvent }) => {
        let cur = event.target as HTMLElement | null;
        while (cur) {
          if (
            cur.getAttribute?.("data-no-dnd") === "true" ||
            cur.classList?.contains("cursor-col-resize") ||
            cur.tagName === "INPUT" ||
            cur.tagName === "TEXTAREA" ||
            cur.tagName === "SELECT" ||
            cur.tagName === "TH"
          ) {
            return false;
          }
          cur = cur.parentElement;
        }
        return true;
      },
    },
  ];
}

export const TaskTable: React.FC<TaskTableProps> = ({
  tasks,
  selectedTaskId,
  viewMode,
  workspaceConfig,
  onSelectTask,
  onUpdateTask,
  onDeleteTask,
  onReorderTasks,
  onInlineCreateTask,
  onInlineCreateHeader,
  onUpdateWorkspaceConfig,
  onStudyTask,
  onResumeSnapshot,
  onOpenSettingsTab,
}) => {
  const [globalFilter, setGlobalFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [typeFilter, setTypeFilter] = useState<string>("ALL");
  const [sortField, setSortField] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState<boolean>(true);
  const [newlyCreatedRowId, setNewlyCreatedRowId] = useState<string | null>(
    null
  );

  // Column resizing state (persisted to localStorage)
  const [colWidths, setColWidths] = useState<
    Record<keyof ColumnHeadersConfig, number>
  >(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("taskit_column_widths_v1");
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && typeof parsed === "object") {
            return { ...DEFAULT_COLUMN_WIDTHS, ...parsed };
          }
        }
      } catch {}
    }
    return DEFAULT_COLUMN_WIDTHS;
  });

  const [activeResizingCol, setActiveResizingCol] = useState<
    keyof ColumnHeadersConfig | null
  >(null);

  const startResize = (
    colKey: keyof ColumnHeadersConfig,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startWidth =
      colWidths[colKey] || DEFAULT_COLUMN_WIDTHS[colKey] || 140;
    const minW = MIN_COLUMN_WIDTHS[colKey] || 90;
    const maxW = MAX_COLUMN_WIDTH;

    setActiveResizingCol(colKey);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    let rafId: number | null = null;
    let latestWidth = startWidth;

    const onPointerMove = (moveEvent: PointerEvent) => {
      moveEvent.preventDefault();
      moveEvent.stopPropagation();
      const delta = moveEvent.clientX - startX;
      latestWidth = Math.min(
        maxW,
        Math.max(minW, Math.round(startWidth + delta))
      );

      if (rafId === null) {
        rafId = window.requestAnimationFrame(() => {
          setColWidths((prev) => ({
            ...prev,
            [colKey]: latestWidth,
          }));
          rafId = null;
        });
      }
    };

    const cleanup = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerUp, true);
      setActiveResizingCol(null);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    const onPointerUp = (upEvent: PointerEvent) => {
      upEvent.preventDefault();
      upEvent.stopPropagation();
      cleanup();

      setColWidths((prev) => {
        const next = {
          ...prev,
          [colKey]: latestWidth,
        };
        try {
          localStorage.setItem(
            "taskit_column_widths_v1",
            JSON.stringify(next)
          );
        } catch {}
        return next;
      });
    };

    window.addEventListener("pointermove", onPointerMove, {
      capture: true,
      passive: false,
    });
    window.addEventListener("pointerup", onPointerUp, { capture: true });
    window.addEventListener("pointercancel", onPointerUp, { capture: true });
  };

  const resetColumnWidth = (colKey: keyof ColumnHeadersConfig) => {
    setColWidths((prev) => {
      const next = { ...prev, [colKey]: DEFAULT_COLUMN_WIDTHS[colKey] };
      try {
        localStorage.setItem(
          "taskit_column_widths_v1",
          JSON.stringify(next)
        );
      } catch {}
      return next;
    });
  };

  const resetAllColumnWidths = () => {
    setColWidths(DEFAULT_COLUMN_WIDTHS);
    try {
      localStorage.removeItem("taskit_column_widths_v1");
    } catch {}
  };

  const isAnyColumnResized = useMemo(() => {
    return (
      Object.keys(DEFAULT_COLUMN_WIDTHS) as Array<keyof ColumnHeadersConfig>
    ).some((k) => colWidths[k] !== DEFAULT_COLUMN_WIDTHS[k]);
  }, [colWidths]);

  // Column header inline editing
  const [editingColKey, setEditingColKey] = useState<
    keyof ColumnHeadersConfig | null
  >(null);
  const [colHeaderDraft, setColHeaderDraft] = useState("");

  // Tags popover state
  const [openTagDropdownTaskId, setOpenTagDropdownTaskId] = useState<
    string | null
  >(null);
  const [newTagName, setNewTagName] = useState("");
  const [newTagColor, setNewTagColor] = useState<BadgeColorKey>("cyan");

  // Subtasks dropdown expand state & inline drafts
  const [expandedSubtaskTaskIds, setExpandedSubtaskTaskIds] = useState<
    Set<string>
  >(new Set());
  const [newSubtaskTitles, setNewSubtaskTitles] = useState<
    Record<string, string>
  >({});

  const toggleSubtasksExpanded = (taskId: string) => {
    setExpandedSubtaskTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) {
        next.delete(taskId);
      } else {
        next.add(taskId);
      }
      return next;
    });
  };

  const handleAddSubtask = (taskId: string, title?: string) => {
    const rawTitle = (
      title !== undefined ? title : newSubtaskTitles[taskId] || ""
    ).trim();
    if (!rawTitle) return;

    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;

    const existingSubtasks: SubTask[] =
      (target.subtasks && Array.isArray(target.subtasks)
        ? target.subtasks
        : (Array.isArray(target.custom_properties?.subtasks)
            ? (target.custom_properties.subtasks as SubTask[])
            : [])) || [];

    const newSubtask: SubTask = {
      id:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `sub-${Date.now()}-${Math.random().toString(36).substring(2, 8)}`,
      title: rawTitle,
      completed: false,
      created_at: new Date().toISOString(),
    };

    const nextSubtasks = [...existingSubtasks, newSubtask];
    const autoStatus = computeSubtaskAutoStatusUpdate(
      target,
      nextSubtasks,
      workspaceConfig.statuses
    );

    onUpdateTask(taskId, {
      ...autoStatus,
      subtasks: nextSubtasks,
      custom_properties: {
        ...(target.custom_properties || {}),
        subtasks: nextSubtasks,
      },
    });

    setNewSubtaskTitles((prev) => ({ ...prev, [taskId]: "" }));
    setExpandedSubtaskTaskIds((prev) => new Set(prev).add(taskId));
  };

  const handleToggleSubtask = (taskId: string, subtaskId: string) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;

    const existingSubtasks: SubTask[] =
      (target.subtasks && Array.isArray(target.subtasks)
        ? target.subtasks
        : (Array.isArray(target.custom_properties?.subtasks)
            ? (target.custom_properties.subtasks as SubTask[])
            : [])) || [];

    const nextSubtasks = existingSubtasks.map((st) =>
      st.id === subtaskId ? { ...st, completed: !st.completed } : st
    );
    const autoStatus = computeSubtaskAutoStatusUpdate(
      target,
      nextSubtasks,
      workspaceConfig.statuses
    );

    onUpdateTask(taskId, {
      ...autoStatus,
      subtasks: nextSubtasks,
      custom_properties: {
        ...(target.custom_properties || {}),
        subtasks: nextSubtasks,
      },
    });
  };

  const handleUpdateSubtaskTitle = (
    taskId: string,
    subtaskId: string,
    nextTitle: string
  ) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;

    const existingSubtasks: SubTask[] =
      (target.subtasks && Array.isArray(target.subtasks)
        ? target.subtasks
        : (Array.isArray(target.custom_properties?.subtasks)
            ? (target.custom_properties.subtasks as SubTask[])
            : [])) || [];

    const cleanTitle = nextTitle.trim();
    if (!cleanTitle) return;

    const nextSubtasks = existingSubtasks.map((st) =>
      st.id === subtaskId ? { ...st, title: cleanTitle } : st
    );

    onUpdateTask(taskId, {
      subtasks: nextSubtasks,
      custom_properties: {
        ...(target.custom_properties || {}),
        subtasks: nextSubtasks,
      },
    });
  };

  const handleDeleteSubtask = (taskId: string, subtaskId: string) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;

    const existingSubtasks: SubTask[] =
      (target.subtasks && Array.isArray(target.subtasks)
        ? target.subtasks
        : (Array.isArray(target.custom_properties?.subtasks)
            ? (target.custom_properties.subtasks as SubTask[])
            : [])) || [];

    const nextSubtasks = existingSubtasks.filter((st) => st.id !== subtaskId);
    const autoStatus = computeSubtaskAutoStatusUpdate(
      target,
      nextSubtasks,
      workspaceConfig.statuses
    );

    onUpdateTask(taskId, {
      ...autoStatus,
      subtasks: nextSubtasks,
      custom_properties: {
        ...(target.custom_properties || {}),
        subtasks: nextSubtasks,
      },
    });
  };

  const sensors = useSensors(
    useSensor(SmartPointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  // Calculate task counts for segmented status filter bar
  const counts = useMemo(() => {
    let totalActive = 0;
    let totalTodo = 0;
    let totalInProgress = 0;
    let totalCompleted = 0;

    for (const t of tasks) {
      if (isTaskHeaderRow(t)) continue;
      if (isTaskCompleted(t)) {
        totalCompleted++;
      } else {
        totalActive++;
        if (isTaskInProgress(t)) {
          totalInProgress++;
        } else if (isTaskToDo(t)) {
          totalTodo++;
        }
      }
    }

    return {
      all: tasks.filter((t) => !isTaskHeaderRow(t)).length,
      active: totalActive,
      todo: totalTodo,
      inProgress: totalInProgress,
      completed: totalCompleted,
    };
  }, [tasks]);

  // Filter rows: Header rows stay visible unless searching/filtering hides them
  // Note: Uncompleted past-due tasks are intentionally preserved so tasks never silently vanish overnight at midnight.
  const visibleRows = useMemo(() => {
    let list = [...tasks];

    list = list.filter((t) => {
      if (isTaskHeaderRow(t)) return true;

      // Status filtering logic
      if (statusFilter === "ALL") {
        if (!workspaceConfig.showCompletedTasks && isTaskCompleted(t)) {
          return false;
        }
      } else if (statusFilter === "TODO") {
        if (!isTaskToDo(t)) return false;
      } else if (statusFilter === "IN_PROGRESS") {
        if (!isTaskInProgress(t)) return false;
      } else if (statusFilter === "COMPLETED") {
        if (!isTaskCompleted(t)) return false;
      } else {
        if (t.status.toLowerCase() !== statusFilter.toLowerCase()) return false;
      }

      // Category / Type filter
      if (typeFilter !== "ALL" && t.type !== typeFilter) return false;

      // Global text search
      if (globalFilter.trim()) {
        const q = globalFilter.toLowerCase();
        const matchTitle = t.title.toLowerCase().includes(q);
        const matchNotes = (t.notes || "").toLowerCase().includes(q);
        const matchTags = t.tags.some((tag) =>
          tag.toLowerCase().includes(q)
        );
        return matchTitle || matchNotes || matchTags;
      }

      return true;
    });

    // When filtering by status, category, or search, prune empty headers
    if (
      statusFilter !== "ALL" ||
      typeFilter !== "ALL" ||
      globalFilter.trim() !== ""
    ) {
      const pruned: TaskItem[] = [];
      let pendingHeader: TaskItem | null = null;

      for (const item of list) {
        if (isTaskHeaderRow(item)) {
          if (
            globalFilter.trim() &&
            item.title.toLowerCase().includes(globalFilter.trim().toLowerCase())
          ) {
            pruned.push(item);
            pendingHeader = null;
          } else {
            pendingHeader = item;
          }
        } else {
          if (pendingHeader) {
            pruned.push(pendingHeader);
            pendingHeader = null;
          }
          pruned.push(item);
        }
      }
      list = pruned;
    }

    if (sortField) {
      list.sort((a, b) => {
        if (isTaskHeaderRow(a) || isTaskHeaderRow(b)) return 0;
        const valA = String((a as any)[sortField] || "");
        const valB = String((b as any)[sortField] || "");
        return sortAsc
          ? valA.localeCompare(valB)
          : valB.localeCompare(valA);
      });
    }

    return list;
  }, [
    tasks,
    statusFilter,
    typeFilter,
    globalFilter,
    sortField,
    sortAsc,
    workspaceConfig.showCompletedTasks,
  ]);

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = tasks.findIndex((t) => t.id === active.id);
    const newIndex = tasks.findIndex((t) => t.id === over.id);

    if (oldIndex !== -1 && newIndex !== -1) {
      const moved = arrayMove(tasks, oldIndex, newIndex).map((item, idx) => ({
        ...item,
        order_index: idx,
      }));
      onReorderTasks(moved);
    }
  };

  const moveRowStep = (rowId: string, dir: -1 | 1) => {
    const idx = tasks.findIndex((t) => t.id === rowId);
    const targetIdx = idx + dir;
    if (idx === -1 || targetIdx < 0 || targetIdx >= tasks.length) return;
    const moved = arrayMove(tasks, idx, targetIdx).map((item, i) => ({
      ...item,
      order_index: i,
    }));
    onReorderTasks(moved);
  };

  const handleCreateTaskClick = (afterRowId?: string) => {
    const newId = onInlineCreateTask(afterRowId);
    setNewlyCreatedRowId(newId);
  };

  const handleCreateHeaderClick = (afterRowId?: string) => {
    const newId = onInlineCreateHeader(afterRowId);
    setNewlyCreatedRowId(newId);
  };

  const commitColumnHeader = (colKey: keyof ColumnHeadersConfig) => {
    setEditingColKey(null);
    const cleaned =
      colHeaderDraft.trim() || workspaceConfig.columnHeaders[colKey];
    if (cleaned !== workspaceConfig.columnHeaders[colKey]) {
      onUpdateWorkspaceConfig({
        columnHeaders: {
          ...workspaceConfig.columnHeaders,
          [colKey]: cleaned,
        },
      });
    }
  };

  const getOptionColor = (
    list: CustomOptionItem[],
    value: string,
    fallback: BadgeColorKey = "slate"
  ): BadgeColorKey => {
    const found = list.find(
      (item) =>
        item.id.toLowerCase() === value.toLowerCase() ||
        item.label.toLowerCase() === value.toLowerCase()
    );
    return found ? found.color : fallback;
  };

  const selectedTaskObj = useMemo(
    () =>
      tasks.find((t) => t.id === selectedTaskId && !isTaskHeaderRow(t)) || null,
    [tasks, selectedTaskId]
  );

  const columnDefs: Array<{
    key: keyof ColumnHeadersConfig;
    sortable?: boolean;
  }> = [
    { key: "title", sortable: true },
    { key: "status", sortable: true },
    { key: "type", sortable: true },
    { key: "priority", sortable: true },
    { key: "due_date", sortable: true },
    { key: "estimated_minutes", sortable: false },
    { key: "tags", sortable: false },
    { key: "notes", sortable: false },
  ];

  const totalTableWidth = useMemo(() => {
    const sumCols = columnDefs.reduce((acc, col) => {
      const w = colWidths[col.key] || DEFAULT_COLUMN_WIDTHS[col.key] || 120;
      return acc + w;
    }, 0);
    // 44px drag handle + 96px actions column + sum of user-stretched columns
    return 44 + 96 + sumCols;
  }, [colWidths, columnDefs]);

  const tasksLayout: "table" | "checklist" =
    workspaceConfig.tasksViewMode === "checklist" ? "checklist" : "table";

  return (
    <div className="space-y-4">
      {/* Top Filter & Quick Actions Bar */}
      <div className="flex flex-col gap-3 rounded-xl border theme-panel p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            {/* View Mode Toggle: Table | Checklist */}
            <div
              role="group"
              aria-label="Tasks view format"
              className="flex items-center gap-0.5 p-0.5 rounded-lg border border-white/15 bg-black/45 shrink-0"
            >
              <button
                type="button"
                aria-pressed={tasksLayout === "table"}
                onClick={() =>
                  onUpdateWorkspaceConfig({ tasksViewMode: "table" })
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all ${
                  tasksLayout === "table"
                    ? "bg-primary text-black font-bold shadow-sm"
                    : "text-white/65 hover:text-white hover:bg-white/5"
                }`}
                title="Table view"
              >
                <Table2 className="w-3.5 h-3.5" />
                <span>Table</span>
              </button>
              <button
                type="button"
                aria-pressed={tasksLayout === "checklist"}
                onClick={() =>
                  onUpdateWorkspaceConfig({ tasksViewMode: "checklist" })
                }
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all ${
                  tasksLayout === "checklist"
                    ? "bg-primary text-black font-bold shadow-sm"
                    : "text-white/65 hover:text-white hover:bg-white/5"
                }`}
                title="Checklist view (My Journey style)"
              >
                <ListChecks className="w-3.5 h-3.5" />
                <span>Checklist</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative flex-1 min-w-[140px] sm:min-w-[180px] max-w-xs">
              <Search className="w-4 h-4 text-white/45 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={globalFilter}
                onChange={(e) => setGlobalFilter(e.target.value)}
                placeholder="Search tasks, #tags, notes..."
                className="w-full rounded-lg border theme-input pl-9 pr-3 py-1.5 text-xs text-white placeholder-white/40 focus:outline-none"
              />
            </div>

            {/* Quick Status Segmented Filter Bar: All/Active | To Do | In Progress | Completed */}
            <div className="flex items-center gap-1 p-0.5 rounded-lg border border-white/10 bg-black/40 overflow-x-auto no-scrollbar max-w-full shrink-0">
              <button
                type="button"
                onClick={() => setStatusFilter("ALL")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all ${
                  statusFilter === "ALL"
                    ? "bg-primary text-black font-bold shadow-sm"
                    : "text-white/65 hover:text-white hover:bg-white/5"
                }`}
              >
                <span>
                  {workspaceConfig.showCompletedTasks ? "All" : "Active"}
                </span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    statusFilter === "ALL"
                      ? "bg-black/20 text-black font-bold"
                      : "bg-white/10 text-white/50"
                  }`}
                >
                  {workspaceConfig.showCompletedTasks
                    ? counts.all
                    : counts.active}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("TODO")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all ${
                  statusFilter === "TODO"
                    ? "bg-slate-200 text-slate-900 font-bold shadow-sm"
                    : "text-white/65 hover:text-white hover:bg-white/5"
                }`}
              >
                <span>To Do</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    statusFilter === "TODO"
                      ? "bg-slate-900/20 text-slate-900 font-bold"
                      : "bg-white/10 text-white/50"
                  }`}
                >
                  {counts.todo}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("IN_PROGRESS")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all ${
                  statusFilter === "IN_PROGRESS"
                    ? "bg-sky-400 text-sky-950 font-bold shadow-sm"
                    : "text-white/65 hover:text-white hover:bg-white/5"
                }`}
              >
                <span>In Progress</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    statusFilter === "IN_PROGRESS"
                      ? "bg-sky-950/20 text-sky-950 font-bold"
                      : "bg-white/10 text-white/50"
                  }`}
                >
                  {counts.inProgress}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setStatusFilter("COMPLETED")}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs transition-all ${
                  statusFilter === "COMPLETED"
                    ? "bg-emerald-400 text-emerald-950 font-bold shadow-sm"
                    : "text-white/65 hover:text-white hover:bg-white/5"
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                <span>Completed</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] ${
                    statusFilter === "COMPLETED"
                      ? "bg-emerald-950/20 text-emerald-950 font-bold"
                      : "bg-emerald-400/15 text-emerald-300"
                  }`}
                >
                  {counts.completed}
                </span>
              </button>
            </div>

            {/* Show Completed Tasks Setting Toggle Button */}
            <button
              type="button"
              onClick={() =>
                onUpdateWorkspaceConfig({
                  showCompletedTasks: !workspaceConfig.showCompletedTasks,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-all ${
                workspaceConfig.showCompletedTasks
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/10 bg-white/5 text-white/55 hover:text-white hover:bg-white/10"
              }`}
              title={
                workspaceConfig.showCompletedTasks
                  ? "Show completed tasks: ON (completed tasks stay visible in the table). Click to hide."
                  : "Show completed tasks: OFF (checked off tasks disappear into Completed). Click to show."
              }
            >
              <CheckCircle2
                className={`w-3.5 h-3.5 ${
                  workspaceConfig.showCompletedTasks
                    ? "text-emerald-400"
                    : "text-white/40"
                }`}
              />
              <span className="hidden sm:inline">Show completed</span>
              <span
                className={`rounded-full px-1.5 py-0.2 text-[10px] font-bold ${
                  workspaceConfig.showCompletedTasks
                    ? "bg-emerald-400/20 text-emerald-200"
                    : "bg-white/10 text-white/45"
                }`}
              >
                {counts.completed}
              </span>
            </button>

            {/* Custom Dark-Glass Category Filter */}
            <FilterDropdown
              label={workspaceConfig.columnHeaders.type}
              value={typeFilter}
              options={workspaceConfig.types}
              onChange={setTypeFilter}
            />

            <button
              type="button"
              onClick={() => onOpenSettingsTab("customize")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-highlight hover:border-primary/50 hover:bg-primary/10 transition-colors"
              title="Edit tags, statuses, categories & colors in Settings"
            >
              <Settings2 className="w-3.5 h-3.5 text-primary" />
              <span>Customize</span>
            </button>

            {tasksLayout === "table" && isAnyColumnResized && (
              <button
                type="button"
                onClick={resetAllColumnWidths}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                title="Reset all column widths to default"
              >
                <RotateCcw className="w-3.5 h-3.5 text-primary" />
                <span>Reset Widths</span>
              </button>
            )}
          </div>

        {/* Right: Quick Add Task or Header Buttons */}
        <div className="flex items-center gap-2 self-end md:self-center shrink-0">
          <button
            type="button"
            onClick={() => handleCreateHeaderClick()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/40 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-highlight hover:bg-primary/25 transition-all"
            title="Insert a movable header divider row"
          >
            <Heading className="w-3.5 h-3.5 text-primary" />
            <span>+ New Header</span>
          </button>

          <button
            type="button"
            onClick={() => handleCreateTaskClick()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-1.5 text-xs font-bold text-black shadow-neon hover:brightness-110 transition-all"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>+ New Task</span>
          </button>
        </div>
      </div>
    </div>

      {/* Main Tasks View: Journey-Style Checklist OR Document-Style Resizable Table */}
      {tasksLayout === "checklist" ? (
        <TaskChecklistView
          visibleRows={visibleRows}
          allTasks={tasks}
          selectedTaskId={selectedTaskId}
          newlyCreatedRowId={newlyCreatedRowId}
          workspaceConfig={workspaceConfig}
          onClearNewlyCreatedRowId={() => setNewlyCreatedRowId(null)}
          onSelectTask={onSelectTask}
          onUpdateTask={onUpdateTask}
          onDeleteTask={onDeleteTask}
          onMoveRowStep={moveRowStep}
          onCreateTask={handleCreateTaskClick}
          onToggleSubtask={handleToggleSubtask}
          onAddSubtask={handleAddSubtask}
          onDeleteSubtask={handleDeleteSubtask}
          onStudyTask={onStudyTask}
        />
      ) : (
      <div className="rounded-xl border theme-panel overflow-hidden shadow-2xl">
        <div
          tabIndex={0}
          role="region"
          aria-label="Tasks document table"
          className="w-full overflow-x-auto overflow-y-visible custom-scrollbar focus:outline-none focus:ring-1 focus:ring-primary/40"
        >
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
              <table
                className="text-left border-collapse"
                style={{
                  width: `${totalTableWidth}px`,
                  minWidth: "100%",
                  tableLayout: "fixed",
                }}
              >
                {/* Fixed column definitions matching user-stretched widths */}
                <colgroup>
                  <col style={{ width: 44, minWidth: 44, maxWidth: 44 }} />
                  {columnDefs.map(({ key }) => (
                    <col
                      key={key}
                      style={{
                        width: colWidths[key] || DEFAULT_COLUMN_WIDTHS[key],
                        minWidth:
                          colWidths[key] || DEFAULT_COLUMN_WIDTHS[key],
                      }}
                    />
                  ))}
                  <col style={{ width: 96, minWidth: 96, maxWidth: 96 }} />
                </colgroup>

                {/* Editable & Resizable Column Headers */}
                <thead>
                  <tr className="border-b theme-header-bg text-[11px] font-semibold uppercase tracking-wider text-highlight/90">
                    <th
                      className="w-10 pl-3 pr-1 py-3"
                      style={{ width: 44, minWidth: 44 }}
                    />
                    {columnDefs.map(({ key: colKey, sortable }) => {
                      const isEditingThisCol = editingColKey === colKey;
                      const currentW =
                        colWidths[colKey] || DEFAULT_COLUMN_WIDTHS[colKey];
                      return (
                        <th
                          key={colKey}
                          style={{ width: currentW, minWidth: currentW }}
                          className={`relative px-3 py-3 select-none group/th overflow-visible ${
                            activeResizingCol === colKey ? "bg-white/10" : ""
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1.5 pr-2">
                            <div className="inline-flex items-center gap-1.5 group/col min-w-0">
                              {isEditingThisCol ? (
                                <input
                                  type="text"
                                  autoFocus
                                  value={colHeaderDraft}
                                  onChange={(e) =>
                                    setColHeaderDraft(e.target.value)
                                  }
                                  onBlur={() => commitColumnHeader(colKey)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter")
                                      commitColumnHeader(colKey);
                                    if (e.key === "Escape")
                                      setEditingColKey(null);
                                  }}
                                  className="w-24 rounded border border-primary bg-black/85 px-1.5 py-0.5 text-[11px] font-bold text-white focus:outline-none"
                                />
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setColHeaderDraft(
                                      workspaceConfig.columnHeaders[colKey]
                                    );
                                    setEditingColKey(colKey);
                                  }}
                                  className="inline-flex items-center gap-1 hover:text-white transition-colors truncate"
                                  title="Click to rename column header"
                                >
                                  <span className="truncate">
                                    {workspaceConfig.columnHeaders[colKey]}
                                  </span>
                                  <Pencil className="w-2.5 h-2.5 opacity-0 group-hover/col:opacity-80 text-primary transition-opacity shrink-0" />
                                </button>
                              )}

                              {sortable && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (sortField === colKey) {
                                      if (!sortAsc) {
                                        setSortField(null);
                                      } else {
                                        setSortAsc(false);
                                      }
                                    } else {
                                      setSortField(colKey);
                                      setSortAsc(true);
                                    }
                                  }}
                                  className={`p-0.5 rounded hover:bg-white/10 transition-colors shrink-0 ${
                                    sortField === colKey
                                      ? "text-primary"
                                      : "text-white/35 hover:text-white"
                                  }`}
                                  title="Sort by column"
                                >
                                  <ArrowUpDown className="w-3 h-3" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Interactive Column Stretch Resizer Handle */}
                          <div
                            data-no-dnd="true"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              startResize(colKey, e);
                            }}
                            onMouseDown={(e) => {
                              e.stopPropagation();
                            }}
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              resetColumnWidth(colKey);
                            }}
                            className="absolute right-0 top-0 bottom-0 w-3.5 cursor-col-resize select-none touch-none flex items-center justify-center z-20 group/handle hover:bg-primary/25 transition-colors"
                            title="Drag right edge to stretch or shrink column (Double-click to reset)"
                          >
                            <div
                              className={`w-[2px] transition-all rounded-full ${
                                activeResizingCol === colKey
                                  ? "bg-primary h-full shadow-neon scale-x-125"
                                  : "h-3.5 bg-white/20 group-hover/handle:bg-primary group-hover/handle:h-full"
                              }`}
                            />
                          </div>
                        </th>
                      );
                    })}
                    <th
                      className="px-3 py-3 text-right"
                      style={{ width: 96, minWidth: 96 }}
                    >
                      Actions
                    </th>
                  </tr>
                </thead>

                {/* Unified Document Body: Both Movable Headers & Task Rows */}
                <SortableContext
                  items={visibleRows.map((t) => t.id)}
                  strategy={verticalListSortingStrategy}
                >
                  <tbody>
                  {visibleRows.map((rowItem, rowIndex) => {
                    const isHeader = isTaskHeaderRow(rowItem);

                    if (isHeader) {
                      return (
                        <SortableDocumentRow
                          key={rowItem.id}
                          item={rowItem}
                          isHeader={true}
                          isSelected={false}
                        >
                          {({ attributes, listeners }) => (
                            <>
                              {/* Drag Handle for Header Row */}
                              <td className="w-10 pl-3 pr-1 py-2.5 align-middle">
                                <button
                                  type="button"
                                  {...attributes}
                                  {...listeners}
                                  className="cursor-grab active:cursor-grabbing text-primary/70 hover:text-white p-1 rounded"
                                  title="Drag header up or down anywhere in the table"
                                >
                                  <GripVertical className="w-4 h-4" />
                                </button>
                              </td>

                              {/* Inline Editable Header Title spanning across the table */}
                              <td colSpan={8} className="px-3 py-2 align-middle">
                                <div className="flex items-center gap-3">
                                  <div className="flex-1 max-w-xl">
                                    <InlineTextCell
                                      value={rowItem.title}
                                      placeholder="Type header title (e.g. ——— 📅 TODAY 📅 ———)..."
                                      autoFocus={
                                        newlyCreatedRowId === rowItem.id
                                      }
                                      onCommit={(val) => {
                                        onUpdateTask(rowItem.id, {
                                          title:
                                            val || "——— NEW HEADER ———",
                                        });
                                        if (newlyCreatedRowId === rowItem.id) {
                                          setNewlyCreatedRowId(null);
                                        }
                                      }}
                                      className="font-bold tracking-wider text-highlight text-xs sm:text-sm"
                                    />
                                  </div>

                                  <div className="flex items-center gap-1.5 opacity-80 group-hover:opacity-100 transition-opacity">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCreateTaskClick(rowItem.id)
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-primary/40 bg-primary/15 px-2 py-0.5 text-[11px] font-semibold text-highlight hover:bg-primary hover:text-black transition-all"
                                      title="Insert task directly below this header"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Task Below</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleCreateHeaderClick(rowItem.id)
                                      }
                                      className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[11px] text-white/75 hover:text-white hover:border-primary/50 transition-all"
                                      title="Insert another header below"
                                    >
                                      <Plus className="w-3 h-3" />
                                      <span>Header</span>
                                    </button>
                                  </div>
                                </div>
                              </td>

                              {/* Move Up / Move Down / Delete Controls for Header Row */}
                              <td className="px-3 py-2 align-middle text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={rowIndex === 0}
                                    onClick={() =>
                                      moveRowStep(rowItem.id, -1)
                                    }
                                    className="p-1 rounded text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-20"
                                    title="Move header up"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      rowIndex === visibleRows.length - 1
                                    }
                                    onClick={() =>
                                      moveRowStep(rowItem.id, 1)
                                    }
                                    className="p-1 rounded text-white/55 hover:text-white hover:bg-white/10 disabled:opacity-20"
                                    title="Move header down"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteTask(rowItem.id)}
                                    className="p-1 rounded text-white/45 hover:text-red-400 hover:bg-red-950/30 transition-colors"
                                    title="Delete header row"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </>
                          )}
                        </SortableDocumentRow>
                      );
                    }

                    // Normal Task Row
                    const t = rowItem;
                    const isDone = isTaskCompleted(t);
                    const taskSubtasks: SubTask[] =
                      (t.subtasks && Array.isArray(t.subtasks)
                        ? t.subtasks
                        : (Array.isArray(t.custom_properties?.subtasks)
                            ? (t.custom_properties.subtasks as SubTask[])
                            : [])) || [];
                    const hasSubtasks = taskSubtasks.length > 0;
                    const completedSubtasksCount = taskSubtasks.filter(
                      (st) => st.completed
                    ).length;
                    const isSubtasksExpanded = expandedSubtaskTaskIds.has(t.id);
                    const isTagMenuOpen = openTagDropdownTaskId === t.id;
                    const {
                      label: dueLabel,
                      isOverdue,
                      isToday,
                    } = formatRelativeDueDate(t.due_date, t.status);
                    const dateVal = formatDueDateInputValue(t.due_date);

                    const toggleTagOnTask = (tagLabel: string) => {
                      const exists = t.tags.includes(tagLabel);
                      const nextTags = exists
                        ? t.tags.filter((tg) => tg !== tagLabel)
                        : [...t.tags, tagLabel];
                      onUpdateTask(t.id, { tags: nextTags });
                    };

                    const handleCreateNewTagInline = (e: React.FormEvent) => {
                      e.preventDefault();
                      const raw = newTagName.trim();
                      if (!raw) return;
                      const formatted = raw.startsWith("#") ? raw : `#${raw}`;
                      if (
                        !workspaceConfig.tags.some(
                          (tg) =>
                            tg.label.toLowerCase() === formatted.toLowerCase()
                        )
                      ) {
                        onUpdateWorkspaceConfig({
                          tags: [
                            ...workspaceConfig.tags,
                            {
                              id: formatted,
                              label: formatted,
                              color: newTagColor,
                            },
                          ],
                        });
                      }
                      if (!t.tags.includes(formatted)) {
                        onUpdateTask(t.id, { tags: [...t.tags, formatted] });
                      }
                      setNewTagName("");
                    };

                    return (
                      <React.Fragment key={t.id}>
                        <SortableDocumentRow
                          item={t}
                          isHeader={false}
                          isSelected={selectedTaskId === t.id}
                        >
                          {({ attributes, listeners }) => (
                            <>
                              {/* 0. Drag Handle */}
                              <td className="w-10 pl-3 pr-1 py-1.5 align-middle">
                                <button
                                  type="button"
                                  {...attributes}
                                  {...listeners}
                                  className="cursor-grab active:cursor-grabbing text-white/35 hover:text-white p-1 rounded"
                                  title="Drag row up or down"
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </button>
                              </td>

                              {/* 1. Task Title + Subtasks Arrow + Complete Toggle + Doc Drawer Button */}
                              <td className="px-3 py-1.5 align-middle">
                                <div className="flex h-8 items-center gap-1.5 w-full min-w-0 flex-nowrap">
                                  {/* Dropdown Arrow for Subtasks */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleSubtasksExpanded(t.id);
                                    }}
                                    className={`shrink-0 p-1 -ml-1 rounded transition-all ${
                                      isSubtasksExpanded
                                        ? "text-primary bg-primary/15"
                                        : hasSubtasks
                                        ? "text-primary hover:text-primary hover:bg-white/10"
                                        : "text-white/35 hover:text-white hover:bg-white/10 opacity-60 group-hover:opacity-100"
                                    }`}
                                    title={
                                      isSubtasksExpanded
                                        ? "Collapse subtasks dropdown"
                                        : hasSubtasks
                                        ? `Expand subtasks (${completedSubtasksCount}/${taskSubtasks.length} done)`
                                        : "Add / show subtasks dropdown"
                                    }
                                  >
                                    <ChevronRight
                                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                                        isSubtasksExpanded
                                          ? "rotate-90 text-primary"
                                          : ""
                                      }`}
                                    />
                                  </button>

                                  {/* Complete Checkbox */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      const isCompleted = isTaskCompleted(t);
                                      const nextStatus: TaskStatus = isCompleted
                                        ? workspaceConfig.statuses[0]?.label ||
                                          "To Do"
                                        : "Done";
                                      onUpdateTask(t.id, {
                                        status: nextStatus,
                                        completed_at:
                                          nextStatus === "Done"
                                            ? new Date().toISOString()
                                            : null,
                                      });
                                    }}
                                    className="shrink-0 text-white/45 hover:text-primary transition-colors"
                                    title={
                                      isDone ? "Mark as To Do" : "Complete Task"
                                    }
                                  >
                                    {isDone ? (
                                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                    ) : (
                                      <Circle className="w-4 h-4 hover:text-primary" />
                                    )}
                                  </button>

                                  <div className="flex-1 min-w-0">
                                    <InlineTextCell
                                      value={t.title}
                                      placeholder="Type task title..."
                                      isDone={isDone}
                                      autoFocus={newlyCreatedRowId === t.id}
                                      onCommit={(val) => {
                                        onUpdateTask(t.id, {
                                          title: val || "Untitled Task",
                                        });
                                        if (newlyCreatedRowId === t.id) {
                                          setNewlyCreatedRowId(null);
                                        }
                                      }}
                                      className="font-medium"
                                    />
                                  </div>

                                  {/* Subtasks Count Badge (if subtasks exist) */}
                                  {hasSubtasks && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        toggleSubtasksExpanded(t.id);
                                      }}
                                      className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold transition-colors shrink-0 ${
                                        completedSubtasksCount ===
                                        taskSubtasks.length
                                          ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                                          : "bg-primary/15 text-primary border border-primary/30 hover:bg-primary/25"
                                      }`}
                                      title={`${completedSubtasksCount} of ${taskSubtasks.length} subtasks completed (Click to toggle)`}
                                    >
                                      <CheckSquare className="w-2.5 h-2.5" />
                                      <span>
                                        {completedSubtasksCount}/
                                        {taskSubtasks.length}
                                      </span>
                                    </button>
                                  )}

                                  {/* Quick Add Subtask Button */}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (!isSubtasksExpanded) {
                                        toggleSubtasksExpanded(t.id);
                                      }
                                      setTimeout(() => {
                                        const el = document.getElementById(
                                          `new-subtask-input-${t.id}`
                                        );
                                        el?.focus();
                                      }, 60);
                                    }}
                                    className="inline-flex items-center gap-0.5 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-white/60 hover:border-primary/60 hover:text-highlight transition-all shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                    title="Add subtask"
                                  >
                                    <Plus className="w-3 h-3 text-primary" />
                                    <span className="hidden xl:inline">
                                      Subtask
                                    </span>
                                  </button>

                                  {onStudyTask && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onStudyTask(t);
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-white/60 hover:border-primary/60 hover:text-highlight transition-all shrink-0 opacity-0 group-hover:opacity-100 focus:opacity-100"
                                      title="Study this task in Flo"
                                    >
                                      <GraduationCap className="w-3 h-3 text-primary" />
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectTask(
                                        selectedTaskId === t.id ? null : t.id
                                      )
                                    }
                                    className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/5 px-1.5 py-0.5 text-[10px] text-white/60 hover:border-primary/60 hover:text-highlight transition-all shrink-0"
                                    title="Open rich-text document"
                                  >
                                    <FileText className="w-3 h-3" />
                                    <span className="hidden sm:inline">
                                      Doc
                                    </span>
                                  </button>
                                </div>
                              </td>

                              {/* 2. Status Custom Dark Popover Dropdown */}
                              <td className="px-3 py-1.5 align-middle">
                                <PillPopoverDropdown
                                  value={t.status}
                                  options={workspaceConfig.statuses}
                                  placeholder="New status..."
                                  onSelect={(nextStatus) => {
                                    const isNowDone =
                                      nextStatus.toLowerCase() === "done" ||
                                      nextStatus.toLowerCase() === "completed";
                                    onUpdateTask(t.id, {
                                      status: nextStatus,
                                      completed_at: isNowDone
                                        ? new Date().toISOString()
                                        : null,
                                    });
                                  }}
                                  onAddNewOption={(label, color) =>
                                    onUpdateWorkspaceConfig({
                                      statuses: [
                                        ...workspaceConfig.statuses,
                                        { id: label, label, color },
                                      ],
                                    })
                                  }
                                  onOpenManage={() =>
                                    onOpenSettingsTab("customize")
                                  }
                                />
                              </td>

                              {/* 3. Category / Type Custom Dark Popover Dropdown */}
                              <td className="px-3 py-1.5 align-middle">
                                <PillPopoverDropdown
                                  value={t.type}
                                  options={workspaceConfig.types}
                                  placeholder="New category..."
                                  onSelect={(nextType) =>
                                    onUpdateTask(t.id, { type: nextType })
                                  }
                                  onAddNewOption={(label, color) =>
                                    onUpdateWorkspaceConfig({
                                      types: [
                                        ...workspaceConfig.types,
                                        { id: label, label, color },
                                      ],
                                    })
                                  }
                                  onOpenManage={() =>
                                    onOpenSettingsTab("customize")
                                  }
                                />
                              </td>

                              {/* 4. Priority Custom Dark Popover Dropdown */}
                              <td className="px-3 py-1.5 align-middle">
                                <PillPopoverDropdown
                                  value={t.priority}
                                  options={workspaceConfig.priorities}
                                  placeholder="New priority..."
                                  onSelect={(nextPriority) =>
                                    onUpdateTask(t.id, {
                                      priority: nextPriority,
                                    })
                                  }
                                  onAddNewOption={(label, color) =>
                                    onUpdateWorkspaceConfig({
                                      priorities: [
                                        ...workspaceConfig.priorities,
                                        { id: label, label, color },
                                      ],
                                    })
                                  }
                                  onOpenManage={() =>
                                    onOpenSettingsTab("customize")
                                  }
                                />
                              </td>

                              {/* 5. Due Date Inline Picker */}
                              <td className="px-3 py-1.5 align-middle">
                                <div className="flex h-7 items-center gap-1.5 flex-nowrap min-w-0">
                                  <input
                                    type="date"
                                    value={dateVal}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      onUpdateTask(t.id, {
                                        due_date: val
                                          ? new Date(
                                              `${val}T23:59:00`
                                            ).toISOString()
                                          : null,
                                      });
                                    }}
                                    className="h-7 min-w-0 max-w-full cursor-pointer rounded-md border border-white/15 bg-black/45 px-2 text-xs text-white/90 hover:border-primary/50 focus:border-primary focus:outline-none"
                                    title={dueLabel}
                                  />
                                  {isOverdue && (
                                    <span title={dueLabel} className="shrink-0">
                                      <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                                    </span>
                                  )}
                                  {isToday && !isOverdue && (
                                    <span className="shrink-0 whitespace-nowrap rounded bg-primary/20 border border-primary/40 px-1.5 py-0.5 text-[10px] font-semibold text-highlight">
                                      Today
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* 6. Est. Time Custom Dark Popover */}
                              <td className="px-3 py-1.5 align-middle">
                                <DurationPopoverCell
                                  minutes={t.estimated_minutes || 30}
                                  onChange={(mins) =>
                                    onUpdateTask(t.id, {
                                      estimated_minutes: mins,
                                    })
                                  }
                                />
                              </td>

                              {/* 7. Tags Custom Dark Multi-Select Popover (single-line for uniform row height) */}
                              <td className="px-3 py-1.5 align-middle">
                                <div className="relative w-full min-w-0">
                                  <div
                                    onClick={() =>
                                      setOpenTagDropdownTaskId(
                                        isTagMenuOpen ? null : t.id
                                      )
                                    }
                                    className="cursor-pointer flex flex-nowrap items-center gap-1 overflow-hidden h-7 rounded-md border border-transparent hover:border-white/20 hover:bg-black/35 px-1.5 transition-colors"
                                    title={
                                      t.tags.length > 0
                                        ? `${t.tags.join(", ")} — click to edit tags`
                                        : "Click to select or add tags"
                                    }
                                  >
                                    {t.is_canvas_assignment &&
                                      t.canvas_course_code && (
                                        <span className="shrink-0 whitespace-nowrap rounded border border-orange-500/40 bg-orange-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-orange-300">
                                          {t.canvas_course_code}
                                        </span>
                                      )}
                                    {t.tags.slice(0, 2).map((tag) => {
                                      const tagColor = getOptionColor(
                                        workspaceConfig.tags,
                                        tag,
                                        "cyan"
                                      );
                                      return (
                                        <span
                                          key={tag}
                                          className={`shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium ${getBadgeClasses(
                                            tagColor
                                          )}`}
                                        >
                                          {tag}
                                        </span>
                                      );
                                    })}
                                    {t.tags.length > 2 && (
                                      <span className="shrink-0 whitespace-nowrap rounded border border-white/15 bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-white/75">
                                        +{t.tags.length - 2}
                                      </span>
                                    )}
                                    <span className="shrink-0 whitespace-nowrap inline-flex items-center gap-0.5 rounded border border-dashed border-white/20 px-1.5 py-0.5 text-[10px] text-white/50 hover:text-white hover:border-primary/60">
                                      <Plus className="w-2.5 h-2.5" />
                                      {t.tags.length === 0 ? "Tags" : ""}
                                    </span>
                                  </div>

                                  {isTagMenuOpen && (
                                    <div
                                      className="absolute left-0 top-full mt-1.5 w-64 rounded-xl border theme-popover p-2.5 z-50 space-y-2.5"
                                      onClick={(e) => e.stopPropagation()}
                                    >
                                      <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
                                        <span className="text-[11px] font-bold text-white flex items-center gap-1">
                                          <Tag className="w-3 h-3 text-primary" />
                                          Select or Create Tags
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setOpenTagDropdownTaskId(null)
                                          }
                                          className="text-[10px] text-white/60 hover:text-white"
                                        >
                                          Done
                                        </button>
                                      </div>

                                      <div className="max-h-40 overflow-y-auto space-y-1 pr-1">
                                        {workspaceConfig.tags.map((tagOpt) => {
                                          const active = t.tags.includes(
                                            tagOpt.label
                                          );
                                          return (
                                            <button
                                              key={tagOpt.id}
                                              type="button"
                                              onClick={() =>
                                                toggleTagOnTask(tagOpt.label)
                                              }
                                              className={`w-full flex items-center justify-between rounded-lg px-2 py-1.5 text-xs transition-colors ${
                                                active
                                                  ? "bg-white/15 text-white font-semibold"
                                                  : "text-white/75 hover:bg-white/10 hover:text-white"
                                              }`}
                                            >
                                              <span
                                                className={`rounded border px-1.5 py-0.5 text-[10px] ${getBadgeClasses(
                                                  tagOpt.color
                                                )}`}
                                              >
                                                {tagOpt.label}
                                              </span>
                                              {active && (
                                                <Check className="w-3.5 h-3.5 text-primary" />
                                              )}
                                            </button>
                                          );
                                        })}
                                      </div>

                                      <form
                                        onSubmit={handleCreateNewTagInline}
                                        className="border-t border-white/10 pt-2 space-y-1.5"
                                      >
                                        <div className="flex items-center gap-1">
                                          <input
                                            type="text"
                                            value={newTagName}
                                            onChange={(e) =>
                                              setNewTagName(e.target.value)
                                            }
                                            placeholder="New #tag name..."
                                            className="flex-1 rounded-lg border border-white/15 bg-black/75 px-2 py-1 text-[11px] text-white placeholder-white/40 focus:border-primary focus:outline-none"
                                          />
                                          <button
                                            type="submit"
                                            className="rounded-lg bg-primary px-2 py-1 text-[11px] font-bold text-black hover:brightness-110"
                                          >
                                            Add
                                          </button>
                                        </div>
                                        <div className="flex flex-wrap gap-1 pt-0.5">
                                          {BADGE_COLOR_KEYS.slice(0, 10).map(
                                            (ck) => (
                                              <button
                                                key={ck}
                                                type="button"
                                                onClick={() =>
                                                  setNewTagColor(ck)
                                                }
                                                className={`h-3.5 w-3.5 rounded-full border ${
                                                  newTagColor === ck
                                                    ? "ring-2 ring-white scale-110"
                                                    : "opacity-60 hover:opacity-100"
                                                }`}
                                                style={{
                                                  backgroundColor:
                                                    BADGE_COLOR_MAP[ck].dot,
                                                }}
                                                title={
                                                  BADGE_COLOR_MAP[ck].label
                                                }
                                              />
                                            )
                                          )}
                                        </div>
                                      </form>

                                      <button
                                        type="button"
                                        onClick={() => {
                                          setOpenTagDropdownTaskId(null);
                                          onOpenSettingsTab("customize");
                                        }}
                                        className="w-full flex items-center justify-center gap-1 border-t border-white/10 pt-1.5 text-[11px] text-primary hover:underline"
                                      >
                                        <Settings2 className="w-3 h-3" />
                                        <span>Manage All Tags in Settings</span>
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </td>

                              {/* 8. Notes Inline Text Cell */}
                              <td className="px-3 py-1.5 align-middle">
                                <div className="w-full min-w-0">
                                  <InlineTextCell
                                    value={t.notes || ""}
                                    placeholder="Add quick note..."
                                    onCommit={(val) =>
                                      onUpdateTask(t.id, { notes: val })
                                    }
                                    className="text-white/80"
                                  />
                                </div>
                              </td>

                              {/* 9. Row Actions: Move Up / Move Down / Insert Below / Delete */}
                              <td className="px-3 py-1.5 align-middle text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-0.5">
                                  <button
                                    type="button"
                                    disabled={rowIndex === 0}
                                    onClick={() => moveRowStep(t.id, -1)}
                                    className="p-1 rounded text-white/35 hover:text-white hover:bg-white/10 disabled:opacity-15"
                                    title="Move row up"
                                  >
                                    <ArrowUp className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    disabled={
                                      rowIndex === visibleRows.length - 1
                                    }
                                    onClick={() => moveRowStep(t.id, 1)}
                                    className="p-1 rounded text-white/35 hover:text-white hover:bg-white/10 disabled:opacity-15"
                                    title="Move row down"
                                  >
                                    <ArrowDown className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onDeleteTask(t.id);
                                    }}
                                    className="p-1 rounded text-white/40 hover:text-red-400 hover:bg-red-950/30 transition-colors"
                                    title="Delete Task"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            </>
                          )}
                        </SortableDocumentRow>

                        {/* Subtasks dropdown expanded row */}
                        {isSubtasksExpanded && (
                          <tr className="bg-black/45 border-b border-primary/20 transition-all animate-in fade-in duration-150">
                            <td className="w-10 pl-3 pr-1 py-2.5 align-top text-center">
                              <div className="flex justify-center pt-2 text-primary/60">
                                <CornerDownRight className="w-4 h-4" />
                              </div>
                            </td>
                            <td colSpan={9} className="px-3 py-3 align-top">
                              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 shadow-inner">
                                {/* Subtask Header Bar */}
                                <div className="flex items-center justify-between gap-3 mb-2.5 pb-2 border-b border-white/10">
                                  <div className="flex items-center gap-2">
                                    <span className="text-[11px] font-bold uppercase tracking-wider text-highlight/90 flex items-center gap-1.5">
                                      <CheckSquare className="w-3.5 h-3.5 text-primary" />
                                      Subtasks
                                    </span>
                                    {taskSubtasks.length > 0 && (
                                      <span className="text-[11px] text-white/60 font-medium">
                                        ({completedSubtasksCount} of{" "}
                                        {taskSubtasks.length} completed)
                                      </span>
                                    )}
                                  </div>

                                  {taskSubtasks.length > 0 && (
                                    <div className="flex items-center gap-2 w-32 sm:w-44">
                                      <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
                                        <div
                                          className="h-full bg-primary transition-all duration-300"
                                          style={{
                                            width: `${Math.round(
                                              (completedSubtasksCount /
                                                taskSubtasks.length) *
                                                100
                                            )}%`,
                                          }}
                                        />
                                      </div>
                                      <span className="text-[10px] text-white/50 shrink-0 font-mono">
                                        {Math.round(
                                          (completedSubtasksCount /
                                            taskSubtasks.length) *
                                            100
                                        )}
                                        %
                                      </span>
                                    </div>
                                  )}
                                </div>

                                {/* List of Existing Subtasks */}
                                {taskSubtasks.length > 0 ? (
                                  <div className="space-y-1.5 mb-2.5">
                                    {taskSubtasks.map((st, sIdx) => {
                                      return (
                                        <div
                                          key={st.id || `st-${sIdx}`}
                                          className="group/st flex items-center gap-2.5 rounded-lg bg-black/35 border border-white/5 px-2.5 py-1.5 hover:border-white/15 transition-all"
                                        >
                                          {/* Subtask Checkbox */}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleToggleSubtask(t.id, st.id)
                                            }
                                            className="shrink-0 text-white/45 hover:text-primary transition-colors"
                                            title={
                                              st.completed
                                                ? "Mark subtask incomplete"
                                                : "Mark subtask complete"
                                            }
                                          >
                                            {st.completed ? (
                                              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                                            ) : (
                                              <Circle className="w-4 h-4 hover:text-primary" />
                                            )}
                                          </button>

                                          {/* Inline editable subtask title */}
                                          <div className="flex-1 min-w-0">
                                            <input
                                              type="text"
                                              defaultValue={st.title}
                                              key={
                                                st.id +
                                                "_" +
                                                st.title +
                                                "_" +
                                                st.completed
                                              }
                                              onBlur={(e) =>
                                                handleUpdateSubtaskTitle(
                                                  t.id,
                                                  st.id,
                                                  e.target.value
                                                )
                                              }
                                              onKeyDown={(e) => {
                                                if (e.key === "Enter") {
                                                  e.currentTarget.blur();
                                                }
                                              }}
                                              className={`w-full rounded bg-transparent px-1.5 py-0.5 text-xs text-white placeholder-white/30 focus:bg-black/60 focus:outline-none focus:ring-1 focus:ring-primary/60 transition-all ${
                                                st.completed
                                                  ? "line-through text-white/40"
                                                  : "text-white/90"
                                              }`}
                                              placeholder="Subtask description..."
                                            />
                                          </div>

                                          {/* Delete Subtask Button */}
                                          <button
                                            type="button"
                                            onClick={() =>
                                              handleDeleteSubtask(t.id, st.id)
                                            }
                                            className="opacity-0 group-hover/st:opacity-100 p-1 rounded text-white/30 hover:text-red-400 hover:bg-red-950/30 transition-all shrink-0"
                                            title="Delete subtask"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      );
                                    })}
                                  </div>
                                ) : (
                                  <div className="text-[11px] text-white/40 italic py-1 px-1">
                                    No subtasks yet. Type a subtask below and
                                    press Enter to add.
                                  </div>
                                )}

                                {/* Add Subtask Quick Input Form */}
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    handleAddSubtask(t.id);
                                  }}
                                  className="flex items-center gap-2 mt-2 pt-2 border-t border-white/5"
                                >
                                  <div className="relative flex-1">
                                    <input
                                      id={`new-subtask-input-${t.id}`}
                                      type="text"
                                      value={newSubtaskTitles[t.id] || ""}
                                      onChange={(e) =>
                                        setNewSubtaskTitles((prev) => ({
                                          ...prev,
                                          [t.id]: e.target.value,
                                        }))
                                      }
                                      placeholder="Add a subtask (press Enter)..."
                                      className="w-full rounded-lg bg-black/50 border border-white/10 px-3 py-1.5 text-xs text-white placeholder-white/35 focus:border-primary/70 focus:outline-none focus:ring-1 focus:ring-primary/50 transition-all"
                                    />
                                  </div>
                                  <button
                                    type="submit"
                                    disabled={
                                      !(newSubtaskTitles[t.id] || "").trim()
                                    }
                                    className="inline-flex items-center gap-1 rounded-lg bg-primary/20 border border-primary/40 px-3 py-1.5 text-xs font-semibold text-highlight hover:bg-primary/30 disabled:opacity-40 disabled:cursor-not-allowed transition-all shrink-0"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>Add Subtask</span>
                                  </button>
                                </form>
                              </div>
                            </td>
                          </tr>
                        )}

                        {/* Inline Rich-Text Editor if viewMode === inline */}
                        {viewMode === "inline" &&
                          selectedTaskId === t.id &&
                          selectedTaskObj && (
                            <tr>
                              <td colSpan={10} className="px-4 py-2">
                                <TaskDocumentEditor
                                  task={selectedTaskObj}
                                  viewMode="inline"
                                  workspaceConfig={workspaceConfig}
                                  onClose={() => onSelectTask(null)}
                                  onUpdateTask={onUpdateTask}
                                  onDeleteTask={onDeleteTask}
                                  onStudyTask={onStudyTask}
                                  onUpdateWorkspaceConfig={onUpdateWorkspaceConfig}
                                  onResumeSnapshot={onResumeSnapshot}
                                />
                              </td>
                            </tr>
                          )}
                      </React.Fragment>
                    );
                  })}

                  {/* Empty Filter State */}
                  {visibleRows.length === 0 && (
                    <tr>
                      <td colSpan={10} className="py-12 text-center">
                        <div className="flex flex-col items-center justify-center gap-2 text-white/50">
                          <CheckCircle2 className="w-8 h-8 text-white/20" />
                          <p className="text-xs font-medium">
                            {statusFilter === "COMPLETED"
                              ? "No completed tasks yet. Check off a task to move it here!"
                              : statusFilter === "IN_PROGRESS"
                              ? "No tasks currently in progress."
                              : statusFilter === "TODO"
                              ? "No tasks in To Do."
                              : "No tasks found matching your filter."}
                          </p>
                        </div>
                      </td>
                    </tr>
                  )}

                  {/* Bottom of Document Table: Click to Add New Task Row or New Header Row */}
                  <tr className="border-t border-white/15 bg-black/35">
                    <td colSpan={10} className="p-2.5">
                      <div className="flex flex-wrap items-center gap-2.5 px-2">
                        <button
                          type="button"
                          onClick={() => handleCreateTaskClick()}
                          className="flex-1 min-w-[200px] flex items-center gap-2 rounded-lg border border-dashed border-primary/50 bg-primary/10 hover:bg-primary/20 px-4 py-2.5 text-xs font-bold text-highlight transition-all text-left"
                        >
                          <Plus className="w-4 h-4 text-primary stroke-[2.5]" />
                          <span>
                            New Task — Click to add a row and start typing
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCreateHeaderClick()}
                          className="inline-flex items-center gap-2 rounded-lg border border-dashed border-white/25 bg-white/5 hover:bg-white/10 hover:border-primary/50 px-4 py-2.5 text-xs font-semibold text-white/85 hover:text-white transition-all"
                        >
                          <Heading className="w-4 h-4 text-primary" />
                          <span>+ Add Movable Header Row</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </SortableContext>
            </table>
          </DndContext>
        </div>
      </div>
      )}

      {/* Slide Drawer or Center Modal */}
      {(viewMode !== "inline" || tasksLayout === "checklist") &&
        selectedTaskObj && (
          <TaskDocumentEditor
            task={selectedTaskObj}
            viewMode={
              tasksLayout === "checklist" && viewMode === "inline"
                ? "slide_drawer"
                : viewMode
            }
            workspaceConfig={workspaceConfig}
            onClose={() => onSelectTask(null)}
            onUpdateTask={onUpdateTask}
            onDeleteTask={onDeleteTask}
            onStudyTask={onStudyTask}
            onUpdateWorkspaceConfig={onUpdateWorkspaceConfig}
            onResumeSnapshot={onResumeSnapshot}
          />
        )}
    </div>
  );
};

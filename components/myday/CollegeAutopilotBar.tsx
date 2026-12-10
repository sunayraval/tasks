"use client";

import React, { useMemo, useState } from "react";
import {
  BookOpen,
  CalendarPlus,
  Clock,
  GraduationCap,
  Lock,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  ExamAutopilotItem,
  MyDayBlock,
  RecurringClassBlock,
  TaskItem,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  addMinutesToTime,
  computeDurationMinutes,
  formatTime12h,
  getLocalDateYMD,
  makeBlockId,
  parseTimeToMinutes,
} from "@/utils/myDayUtils";

const DAY_LABELS = ["S", "M", "T", "W", "T", "F", "S"];

interface CollegeAutopilotBarProps {
  tasks: TaskItem[];
  blocks: MyDayBlock[];
  workspaceConfig: WorkspaceConfig;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onInsertBlocks: (newBlocks: MyDayBlock[], toastMsg: string) => void;
}

export const CollegeAutopilotBar: React.FC<CollegeAutopilotBarProps> = ({
  tasks,
  blocks,
  workspaceConfig,
  onUpdateWorkspaceConfig,
  onInsertBlocks,
}) => {
  const [classesOpen, setClassesOpen] = useState(false);
  const [examModalOpen, setExamModalOpen] = useState(false);

  // Class form state
  const [classTitle, setClassTitle] = useState("");
  const [classLocation, setClassLocation] = useState("");
  const [classDays, setClassDays] = useState<number[]>([1, 3, 5]);
  const [classStart, setClassStart] = useState("10:00");
  const [classEnd, setClassEnd] = useState("10:50");

  // Custom exam form state
  const [examTitle, setExamTitle] = useState("");
  const [examCourse, setExamCourse] = useState("");
  const [examDate, setExamDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 5);
    return getLocalDateYMD(d);
  });

  const recurringClasses = useMemo(
    () => workspaceConfig.recurringClasses || [],
    [workspaceConfig.recurringClasses]
  );
  const customExams = useMemo(
    () => workspaceConfig.customExams || [],
    [workspaceConfig.customExams]
  );

  const todayDow = new Date().getDay();
  const todayClasses = useMemo(
    () =>
      recurringClasses
        .filter((c) => c.days.includes(todayDow))
        .sort(
          (a, b) =>
            parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)
        ),
    [recurringClasses, todayDow]
  );

  const unscheduledTodayClasses = useMemo(() => {
    const existingKeys = new Set(
      blocks.map((b) => `${b.title.trim().toLowerCase()}|${b.startTime}`)
    );
    return todayClasses.filter(
      (c) => !existingKeys.has(`${c.title.trim().toLowerCase()}|${c.startTime}`)
    );
  }, [todayClasses, blocks]);

  // Scan Canvas/Tasks + Custom Exams for upcoming exams within 14 days
  const upcomingExams = useMemo(() => {
    const todayYmd = getLocalDateYMD(new Date());
    const nowMs = new Date(`${todayYmd}T00:00:00`).getTime();
    const courseGrades = new Map(
      (workspaceConfig.canvasApi?.courses || []).map((c) => [
        c.courseCode.toLowerCase(),
        c.currentScore,
      ])
    );

    const list: Array<{
      id: string;
      title: string;
      courseCode?: string;
      daysAway: number;
      grade?: number | null;
      isCustom?: boolean;
    }> = [];

    for (const ex of customExams) {
      const targetMs = new Date(`${ex.examDateYmd}T00:00:00`).getTime();
      const daysAway = Math.round((targetMs - nowMs) / 86_400_000);
      if (daysAway >= 0 && daysAway <= 14) {
        list.push({
          id: ex.id,
          title: ex.title,
          courseCode: ex.courseCode,
          daysAway,
          grade: ex.courseCode
            ? courseGrades.get(ex.courseCode.toLowerCase())
            : null,
          isCustom: true,
        });
      }
    }

    const examRe = /\b(exam|midterm|final|quiz|test)\b/i;
    for (const t of tasks) {
      if (t.custom_properties?.is_header) continue;
      if (!examRe.test(t.title || "")) continue;
      const ymd = t.due_date ? t.due_date.slice(0, 10) : "";
      if (!ymd) continue;
      const targetMs = new Date(`${ymd}T00:00:00`).getTime();
      const daysAway = Math.round((targetMs - nowMs) / 86_400_000);
      if (daysAway >= 0 && daysAway <= 14) {
        list.push({
          id: t.id,
          title: t.title,
          courseCode: t.canvas_course_code || undefined,
          daysAway,
          grade: t.canvas_course_code
            ? courseGrades.get(t.canvas_course_code.toLowerCase())
            : null,
        });
      }
    }

    return list.sort((a, b) => a.daysAway - b.daysAway).slice(0, 3);
  }, [tasks, customExams, workspaceConfig.canvasApi?.courses]);

  const handleLockTodayClasses = () => {
    if (unscheduledTodayClasses.length === 0) return;
    const newBlocks: MyDayBlock[] = unscheduledTodayClasses.map((c) => ({
      id: makeBlockId(),
      taskId: null,
      title: c.title,
      startTime: c.startTime,
      endTime: c.endTime,
      durationMinutes: computeDurationMinutes(c.startTime, c.endTime),
      category: "Class",
      priority: "High",
      notes: c.location ? `Locked class · ${c.location}` : "Locked recurring class",
      completed: false,
      isBreak: false,
    }));
    onInsertBlocks(
      newBlocks,
      `Locked ${newBlocks.length} class${newBlocks.length === 1 ? "" : "es"} into My Day`
    );
  };

  const handleAddClass = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = classTitle.trim();
    if (!clean || classDays.length === 0) return;
    const next: RecurringClassBlock = {
      id: `cls-${Date.now()}`,
      title: clean,
      location: classLocation.trim() || undefined,
      days: [...classDays].sort((a, b) => a - b),
      startTime: classStart,
      endTime: classEnd,
    };
    onUpdateWorkspaceConfig({
      recurringClasses: [...recurringClasses, next],
    });
    setClassTitle("");
    setClassLocation("");
  };

  const handleDeleteClass = (id: string) => {
    onUpdateWorkspaceConfig({
      recurringClasses: recurringClasses.filter((c) => c.id !== id),
    });
  };

  const handleAddExam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim() || !examDate) return;
    const next: ExamAutopilotItem = {
      id: `exam-${Date.now()}`,
      title: examTitle.trim(),
      courseCode: examCourse.trim() || undefined,
      examDateYmd: examDate,
    };
    onUpdateWorkspaceConfig({
      customExams: [...customExams, next],
    });
    setExamTitle("");
    setExamCourse("");
    setExamModalOpen(false);
  };

  const handleScheduleExamPrep = (exam: (typeof upcomingExams)[number]) => {
    // Weight duration by urgency + Canvas grade (lower grade or closer exam -> 60m, otherwise 45m)
    const needsExtra =
      exam.daysAway <= 3 || (typeof exam.grade === "number" && exam.grade < 90);
    const dur = needsExtra ? 60 : 45;
    const lastEnd =
      blocks.length > 0
        ? blocks[blocks.length - 1].endTime
        : (() => {
            const now = new Date();
            const mins = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 15) * 15;
            const h = Math.floor(mins / 60) % 24;
            const m = mins % 60;
            return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
          })();
    const block: MyDayBlock = {
      id: makeBlockId(),
      taskId: null,
      title: `Flo Prep: ${exam.title}`,
      startTime: lastEnd,
      endTime: addMinutesToTime(lastEnd, dur),
      durationMinutes: dur,
      category: "Study",
      priority: "High",
      notes: `Exam Autopilot · ${
        exam.daysAway === 0 ? "Today" : `in ${exam.daysAway}d`
      }${typeof exam.grade === "number" ? ` · Current ${exam.grade.toFixed(1)}%` : ""}`,
      completed: false,
      isBreak: false,
    };
    onInsertBlocks([block], `Scheduled ${dur}m Flo prep for ${exam.title}`);
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Top Control Strip */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setClassesOpen((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
            classesOpen
              ? "border-primary/50 bg-primary/15 text-white"
              : "border-white/12 bg-white/[0.04] text-white/80 hover:bg-white/[0.08]"
          }`}
        >
          <Lock className="w-3 h-3 text-primary" />
          <span>
            Classes ({todayClasses.length} today)
          </span>
        </button>

        {unscheduledTodayClasses.length > 0 && (
          <button
            type="button"
            onClick={handleLockTodayClasses}
            className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 hover:bg-sky-500/25 px-3 py-1 text-xs font-semibold text-sky-200 transition-colors"
          >
            <CalendarPlus className="w-3 h-3" />
            <span>Lock {unscheduledTodayClasses.length} into Today</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setExamModalOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1 text-xs font-medium text-white/75 transition-colors"
        >
          <GraduationCap className="w-3.5 h-3.5 text-amber-300" />
          <span>+ Exam Date</span>
        </button>
      </div>

      {/* Exam Autopilot Countdown Strip (auto-detected from Canvas + custom exams) */}
      {upcomingExams.length > 0 && (
        <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] px-3.5 py-2.5 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-semibold text-amber-200/90">
            <span className="inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-amber-300" />
              Exam Autopilot (Next 14 Days)
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {upcomingExams.map((ex) => (
              <div
                key={ex.id}
                className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/35 px-2.5 py-1.5 text-xs"
              >
                <BookOpen className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <div className="min-w-0">
                  <span className="font-medium text-white">{ex.title}</span>
                  <span className="ml-1.5 text-[11px] text-amber-200/80 tabular-nums">
                    {ex.daysAway === 0
                      ? "Today"
                      : ex.daysAway === 1
                      ? "Tomorrow"
                      : `in ${ex.daysAway}d`}
                  </span>
                  {typeof ex.grade === "number" && (
                    <span className="ml-1.5 text-[10.5px] text-white/45 tabular-nums">
                      ({ex.grade.toFixed(1)}%)
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => handleScheduleExamPrep(ex)}
                  className="rounded-lg bg-amber-400/20 hover:bg-amber-400/35 px-2 py-0.5 text-[10.5px] font-semibold text-amber-100 transition-colors shrink-0"
                >
                  + Prep Block
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Custom Exam Quick-Add Form */}
      {examModalOpen && (
        <form
          onSubmit={handleAddExam}
          className="rounded-2xl border border-white/12 bg-[#14161d]/90 p-3 flex flex-wrap items-center gap-2 text-xs"
        >
          <input
            type="text"
            value={examTitle}
            onChange={(e) => setExamTitle(e.target.value)}
            placeholder="Exam name (e.g. Linear Algebra Midterm)"
            className="flex-1 min-w-[180px] rounded-xl border border-white/12 bg-black/35 px-2.5 py-1.5 text-white placeholder:text-white/40 focus:outline-none focus:border-primary/50"
          />
          <input
            type="text"
            value={examCourse}
            onChange={(e) => setExamCourse(e.target.value)}
            placeholder="Course (optional)"
            className="w-28 rounded-xl border border-white/12 bg-black/35 px-2.5 py-1.5 text-white placeholder:text-white/40 focus:outline-none"
          />
          <input
            type="date"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
            className="rounded-xl border border-white/12 bg-black/35 px-2.5 py-1.5 text-white focus:outline-none"
          />
          <button
            type="submit"
            disabled={!examTitle.trim()}
            className="rounded-xl bg-primary px-3 py-1.5 font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            Track Exam
          </button>
          <button
            type="button"
            onClick={() => setExamModalOpen(false)}
            className="p-1 text-white/50 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </form>
      )}

      {/* Recurring Weekly Class Schedule Drawer */}
      {classesOpen && (
        <div className="rounded-2xl border border-white/12 bg-[#14161d]/90 p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div>
              <h4 className="font-semibold text-white">
                Recurring Class Schedule
              </h4>
              <p className="text-[11px] text-white/45">
                Auto-locked into My Day every morning and respected whenever Kite builds your day.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setClassesOpen(false)}
              className="rounded-lg p-1 text-white/50 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {recurringClasses.length > 0 && (
            <div className="space-y-1.5">
              {recurringClasses.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-black/30 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-white truncate">
                      {c.title}
                      {c.location && (
                        <span className="ml-1.5 text-[11px] text-white/45">
                          · {c.location}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 text-[10.5px] text-white/50 mt-0.5 tabular-nums">
                      <span>
                        {c.days.map((d) => DAY_LABELS[d]).join(" ")}
                      </span>
                      <span>•</span>
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-2.5 h-2.5" />
                        {formatTime12h(c.startTime)} – {formatTime12h(c.endTime)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteClass(c.id)}
                    className="rounded-lg p-1.5 text-white/40 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    title="Remove class"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleAddClass} className="space-y-2 pt-1 border-t border-white/[0.08]">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                value={classTitle}
                onChange={(e) => setClassTitle(e.target.value)}
                placeholder="Class (e.g. MATH 241 Lecture)"
                className="flex-1 min-w-[160px] rounded-xl border border-white/12 bg-black/35 px-2.5 py-1.5 text-white placeholder:text-white/40 focus:outline-none focus:border-primary/50"
              />
              <input
                type="text"
                value={classLocation}
                onChange={(e) => setClassLocation(e.target.value)}
                placeholder="Room (optional)"
                className="w-28 rounded-xl border border-white/12 bg-black/35 px-2.5 py-1.5 text-white placeholder:text-white/40 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {DAY_LABELS.map((lbl, dow) => {
                  const active = classDays.includes(dow);
                  return (
                    <button
                      key={dow}
                      type="button"
                      onClick={() =>
                        setClassDays((prev) =>
                          prev.includes(dow)
                            ? prev.filter((d) => d !== dow)
                            : [...prev, dow]
                        )
                      }
                      className={`h-6 w-6 rounded-full text-[10.5px] font-semibold transition-colors ${
                        active
                          ? "bg-primary text-black"
                          : "bg-white/[0.07] text-white/55 hover:text-white"
                      }`}
                    >
                      {lbl}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  type="time"
                  value={classStart}
                  onChange={(e) => setClassStart(e.target.value)}
                  className="rounded-lg border border-white/12 bg-black/35 px-2 py-1 text-white text-[11px]"
                />
                <span className="text-white/40">–</span>
                <input
                  type="time"
                  value={classEnd}
                  onChange={(e) => setClassEnd(e.target.value)}
                  className="rounded-lg border border-white/12 bg-black/35 px-2 py-1 text-white text-[11px]"
                />
                <button
                  type="submit"
                  disabled={!classTitle.trim() || classDays.length === 0}
                  className="inline-flex items-center gap-1 rounded-xl bg-primary px-3 py-1 font-semibold text-black hover:brightness-110 disabled:opacity-40"
                >
                  <Plus className="w-3 h-3" />
                  <span>Add</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

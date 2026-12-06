import { MyDayBlock, MyDaySchedule, TaskItem } from "@/types/taskit";
import { DecayRadarItem } from "@/utils/decayRadar";
import {
  computeDurationMinutes,
  formatTime12h,
  getLocalDateYMD,
  getRoundedNowTime,
  isTaskDoneStatus,
  makeBlockId,
  minutesToTimeString,
  parseTimeToMinutes,
  recommendTaskMinutes,
} from "@/utils/myDayUtils";

export interface CalendarBusySlot {
  id: string;
  title: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
}

export interface PeakWindowResult {
  label: string;
  startMin: number;
  endMin: number;
  confidence: "stats" | "default";
}

const PRIORITY_WEIGHT: Record<string, number> = {
  Urgent: 40,
  High: 28,
  Medium: 16,
  Low: 6,
};

/**
 * Inspects historical task `completed_at` timestamps to learn which hours the user completes the most work.
 */
export function detectPeakProductivityWindow(
  tasks: TaskItem[]
): PeakWindowResult {
  const buckets = {
    morning: { label: "Morning Deep Focus (9am–12pm)", startMin: 9 * 60, endMin: 12 * 60, count: 0 },
    afternoon: { label: "Afternoon Flow (1pm–4pm)", startMin: 13 * 60, endMin: 16 * 60, count: 0 },
    evening: { label: "Evening Sprint (6pm–9pm)", startMin: 18 * 60, endMin: 21 * 60, count: 0 },
  };

  let totalDated = 0;
  for (const t of tasks) {
    if (!t.completed_at) continue;
    const dt = new Date(t.completed_at);
    if (Number.isNaN(dt.getTime())) continue;
    const hr = dt.getHours();
    totalDated++;
    if (hr >= 6 && hr < 12) buckets.morning.count++;
    else if (hr >= 12 && hr < 17) buckets.afternoon.count++;
    else if (hr >= 17 && hr <= 23) buckets.evening.count++;
  }

  if (totalDated < 3) {
    return {
      label: "Default Peak (10am–1pm)",
      startMin: 10 * 60,
      endMin: 13 * 60,
      confidence: "default",
    };
  }

  const best = [buckets.morning, buckets.afternoon, buckets.evening].sort(
    (a, b) => b.count - a.count
  )[0];
  return {
    label: best.label,
    startMin: best.startMin,
    endMin: best.endMin,
    confidence: "stats",
  };
}

function mergeIntervals(
  intervals: Array<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const out: Array<{ start: number; end: number }> = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const prev = out[out.length - 1];
    if (sorted[i].start <= prev.end) {
      prev.end = Math.max(prev.end, sorted[i].end);
    } else {
      out.push({ ...sorted[i] });
    }
  }
  return out;
}

function computeFreeGaps(
  winStart: number,
  winEnd: number,
  busy: Array<{ start: number; end: number }>
): Array<{ start: number; end: number }> {
  const merged = mergeIntervals(
    busy
      .map((b) => ({
        start: Math.max(winStart, b.start),
        end: Math.min(winEnd, b.end),
      }))
      .filter((b) => b.end > b.start)
  );

  const gaps: Array<{ start: number; end: number }> = [];
  let cursor = winStart;
  for (const b of merged) {
    if (b.start > cursor) {
      gaps.push({ start: cursor, end: b.start });
    }
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < winEnd) {
    gaps.push({ start: cursor, end: winEnd });
  }
  return gaps.filter((g) => g.end - g.start >= 15);
}

/**
 * Builds an intelligent time-blocked schedule around Calendar events, Canvas due dates, and Peak Focus hours,
 * or re-flows unfinished blocks from `now` onward.
 */
export function buildAutoBlockedSchedule(params: {
  tasks: TaskItem[];
  existingSchedule: MyDaySchedule | null | undefined;
  calendarEvents: CalendarBusySlot[];
  mode: "full_day" | "reflow_remaining";
  dayStartTime: string;
  dayEndTime: string;
  decayingItems?: DecayRadarItem[];
}): {
  blocks: MyDayBlock[];
  summary: string;
  peakWindowLabel: string;
  calendarBlocksCount: number;
} {
  const {
    tasks,
    existingSchedule,
    calendarEvents,
    mode,
    dayStartTime,
    dayEndTime,
    decayingItems = [],
  } = params;

  const todayYMD = getLocalDateYMD();
  const peak = detectPeakProductivityWindow(tasks);
  const nowRoundedMin = parseTimeToMinutes(getRoundedNowTime());
  const rawDayStartMin = parseTimeToMinutes(dayStartTime);
  const rawDayEndMin = Math.max(
    rawDayStartMin + 60,
    parseTimeToMinutes(dayEndTime)
  );

  const effectiveStartMin =
    mode === "reflow_remaining"
      ? Math.min(rawDayEndMin - 30, Math.max(rawDayStartMin, nowRoundedMin))
      : Math.min(rawDayEndMin - 60, Math.max(rawDayStartMin, nowRoundedMin));

  const existingBlocks =
    existingSchedule && existingSchedule.date === todayYMD
      ? existingSchedule.blocks
      : [];

  // Preserve completed blocks & already-placed calendar blocks
  const keptBlocks: MyDayBlock[] = existingBlocks.filter((b) => {
    if (b.isCalendarEvent) return false; // freshly re-synced from calendarEvents below
    if (b.completed) return true;
    if (mode === "full_day") return false;
    // In reflow mode, keep unfinished blocks only if they haven't slipped yet? No—reflow pulls all unfinished blocks!
    return false;
  });

  // Convert today's Google Calendar events into fixed busy blocks inside the day window
  const calendarBlocks: MyDayBlock[] = calendarEvents
    .filter((ev) => {
      const s = parseTimeToMinutes(ev.startTime);
      const e = parseTimeToMinutes(ev.endTime);
      return e > rawDayStartMin && s < rawDayEndMin;
    })
    .map((ev) => ({
      id: `gcal-${ev.id}`,
      taskId: null,
      title: ev.title,
      startTime: ev.startTime,
      endTime: ev.endTime,
      durationMinutes: Math.max(15, computeDurationMinutes(ev.startTime, ev.endTime)),
      category: "Calendar",
      priority: "Medium",
      notes: "Google Calendar event",
      completed: parseTimeToMinutes(ev.endTime) <= nowRoundedMin,
      isBreak: false,
      isCalendarEvent: true,
    }));

  const busyIntervals: Array<{ start: number; end: number }> = [
    ...keptBlocks.map((b) => ({
      start: parseTimeToMinutes(b.startTime),
      end: parseTimeToMinutes(b.endTime),
    })),
    ...calendarBlocks.map((b) => ({
      start: parseTimeToMinutes(b.startTime),
      end: parseTimeToMinutes(b.endTime),
    })),
  ];

  const completedTaskIds = new Set(
    keptBlocks.map((b) => b.taskId).filter((id): id is string => Boolean(id))
  );

  // Gather active incomplete tasks (excluding section headers)
  const activeTasks = tasks.filter(
    (t) =>
      !t.custom_properties?.is_header &&
      !isTaskDoneStatus(t) &&
      !completedTaskIds.has(t.id)
  );

  const todayEndMs = new Date(`${todayYMD}T23:59:59`).getTime();
  const scoreTask = (t: TaskItem): number => {
    let score = PRIORITY_WEIGHT[t.priority] || 14;
    if (t.is_canvas_assignment) score += 12;
    if (t.section_group === "TODAY") score += 10;
    if (t.due_date) {
      const dueMs = new Date(t.due_date).getTime();
      if (!Number.isNaN(dueMs)) {
        if (dueMs <= todayEndMs) score += 28;
        else if (dueMs <= todayEndMs + 2 * 86400000) score += 14;
      }
    }
    return score;
  };

  // Prioritize slipped blocks in reflow mode so previously planned items stay top-of-mind
  const slippedTaskIds = new Set(
    existingBlocks
      .filter((b) => !b.completed && !b.isBreak && !b.isCalendarEvent && b.taskId)
      .map((b) => b.taskId!)
  );

  const orderedTasks = [...activeTasks].sort((a, b) => {
    const aSlipped = mode === "reflow_remaining" && slippedTaskIds.has(a.id) ? 15 : 0;
    const bSlipped = mode === "reflow_remaining" && slippedTaskIds.has(b.id) ? 15 : 0;
    return scoreTask(b) + bSlipped - (scoreTask(a) + aSlipped);
  });

  // Build queue of work items (including optional 20m Decay Radar Refresh if concepts are fading)
  interface QueueWorkItem {
    taskId: string | null;
    title: string;
    durationMinutes: number;
    category: string;
    priority: string;
    notes: string;
    cognitiveHigh: boolean;
  }

  const queue: QueueWorkItem[] = orderedTasks.slice(0, 8).map((t) => {
    const dur = recommendTaskMinutes(t);
    return {
      taskId: t.id,
      title: t.title,
      durationMinutes: dur,
      category: t.is_canvas_assignment ? t.canvas_course_code || "Canvas" : t.type || "General",
      priority: t.priority || "Medium",
      notes: t.notes || "",
      cognitiveHigh:
        t.priority === "Urgent" || t.priority === "High" || Boolean(t.is_canvas_assignment),
    };
  });

  const hasDecayAlready = keptBlocks.some((b) =>
    b.title.toLowerCase().includes("decay radar")
  );
  const urgentDecay = decayingItems.filter((d) => d.retentionPct < 78 || d.needsReview);
  if (urgentDecay.length > 0 && !hasDecayAlready && queue.length > 0) {
    queue.splice(Math.min(2, queue.length), 0, {
      taskId: null,
      title: `Decay Radar Refresh (${urgentDecay[0].subtopicTitle})`,
      durationMinutes: 20,
      category: "Study",
      priority: "High",
      notes: `Forgetting-curve refresh across ${urgentDecay.length} fading concepts`,
      cognitiveHigh: false,
    });
  }

  let gaps = computeFreeGaps(effectiveStartMin, rawDayEndMin, busyIntervals);
  const placedBlocks: MyDayBlock[] = [];
  let continuousWork = 0;

  const tryPlaceItem = (item: QueueWorkItem, preferPeak: boolean): boolean => {
    const sortedGapIndices = gaps
      .map((g, idx) => {
        const overlapsPeak =
          preferPeak && g.start < peak.endMin && g.end > peak.startMin ? 0 : 1;
        return { idx, overlapsPeak, start: g.start };
      })
      .sort((a, b) => a.overlapsPeak - b.overlapsPeak || a.start - b.start);

    for (const { idx } of sortedGapIndices) {
      const gap = gaps[idx];
      const available = gap.end - gap.start;
      if (available < 15) continue;

      const desired = item.durationMinutes;
      const takeDur =
        available >= desired ? desired : Math.max(15, Math.floor(available / 5) * 5);

      let slotStart = gap.start;
      if (preferPeak && gap.start < peak.startMin && gap.end - peak.startMin >= takeDur) {
        slotStart = peak.startMin;
      }
      const slotEnd = slotStart + takeDur;

      placedBlocks.push({
        id: makeBlockId(),
        taskId: item.taskId,
        title: item.title,
        startTime: minutesToTimeString(slotStart),
        endTime: minutesToTimeString(slotEnd),
        durationMinutes: takeDur,
        category: item.category,
        priority: item.priority,
        notes: item.notes,
        completed: false,
        isBreak: false,
      });

      continuousWork += takeDur;
      busyIntervals.push({ start: slotStart, end: slotEnd });

      // Insert a 10m recharge break right after if >= 85m continuous and gap allows
      if (continuousWork >= 85 && gap.end - slotEnd >= 25) {
        placedBlocks.push({
          id: makeBlockId(),
          taskId: null,
          title: "Recharge Break",
          startTime: minutesToTimeString(slotEnd),
          endTime: minutesToTimeString(slotEnd + 10),
          durationMinutes: 10,
          category: "Break",
          priority: "Low",
          notes: "Step away, hydrate, reset focus",
          completed: false,
          isBreak: true,
        });
        busyIntervals.push({ start: slotEnd, end: slotEnd + 10 });
        continuousWork = 0;
      }

      gaps = computeFreeGaps(effectiveStartMin, rawDayEndMin, busyIntervals);
      return true;
    }
    return false;
  };

  for (const item of queue) {
    tryPlaceItem(item, item.cognitiveHigh);
  }

  const allBlocks = [...keptBlocks, ...calendarBlocks, ...placedBlocks].sort(
    (a, b) => parseTimeToMinutes(a.startTime) - parseTimeToMinutes(b.startTime)
  );

  const taskPlacedCount = placedBlocks.filter((b) => !b.isBreak).length;
  const calNote =
    calendarBlocks.length > 0
      ? ` around ${calendarBlocks.length} Calendar event${calendarBlocks.length === 1 ? "" : "s"}`
      : "";
  const summary =
    mode === "reflow_remaining"
      ? `Re-flowed ${taskPlacedCount} remaining block${taskPlacedCount === 1 ? "" : "s"} from ${formatTime12h(minutesToTimeString(effectiveStartMin))}${calNote}.`
      : `Auto-blocked ${taskPlacedCount} priority block${taskPlacedCount === 1 ? "" : "s"}${calNote} weighted toward ${peak.label}.`;

  return {
    blocks: allBlocks,
    summary,
    peakWindowLabel: peak.label,
    calendarBlocksCount: calendarBlocks.length,
  };
}

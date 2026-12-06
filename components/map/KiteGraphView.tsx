"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  JourneyMilestone,
  QueuedStudyJump,
  TaskItem,
  WorkspaceConfig,
  WorkspaceTab,
} from "@/types/taskit";
import {
  computeSubtopicRetention,
  extractAllSavedStudyCourses,
} from "@/utils/decayRadar";
import { getLocalDateYMD, isTaskDoneStatus } from "@/utils/myDayUtils";
import {
  computeBlastRadius,
  computeForceIslandLayout,
  getNeighborhoodSet,
} from "@/utils/mapLayout";
import { renderStudyTitle } from "@/components/study/StudyMarkdown";
import {
  Activity,
  ArrowRight,
  BookOpen,
  CalendarPlus,
  CheckCircle2,
  Compass,
  Crosshair,
  FileText,
  Flame,
  GraduationCap,
  Link2,
  Maximize2,
  Network,
  Play,
  Search,
  Snowflake,
  Sparkles,
  Target,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

type GraphMode = "concepts" | "blast_radius" | "critical_path";
type SemanticZoom = "today" | "week" | "all";
type ConceptFilter = "all" | "weak" | "mastered" | "notes";
type CriticalFilter = "all" | "bottlenecks" | "urgent";

interface GraphNode {
  id: string;
  label: string;
  subtitle?: string;
  clusterId: string;
  clusterLabel: string;
  tier?: 0 | 1 | 2;
  kind: "course" | "concept" | "note" | "journey" | "milestone" | "task";
  status:
    | "mastered"
    | "decaying"
    | "weak"
    | "unstarted"
    | "note"
    | "bottleneck"
    | "milestone"
    | "done";
  x: number;
  y: number;
  radius: number;
  retentionPct?: number;
  reviewCount?: number;
  estimatedMinutes?: number;
  dueDate?: string | null;
  inToday?: boolean;
  inWeek?: boolean;
  courseId?: string;
  subtopicId?: string;
  taskId?: string;
  milestoneId?: string;
  bottleneckScore?: number;
  unlocksCount?: number;
  detailText?: string;
}

interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: "prereq" | "bridge" | "note_link" | "milestone" | "blocker";
}

export interface KiteGraphViewProps {
  tasks: TaskItem[];
  workspaceConfig: WorkspaceConfig;
  onUpdateTask: (taskId: string, updates: Partial<TaskItem>) => void;
  onJumpToStudy: (jump: QueuedStudyJump) => void;
  onScheduleBlock: (
    title: string,
    durationMinutes?: number,
    taskId?: string
  ) => void;
  onOpenTaskNote: (taskId: string) => void;
  onOpenMyViewForTask: (taskId: string) => void;
  onResumeSnapshot?: (taskId: string) => void;
  onSelectTab: (tab: WorkspaceTab) => void;
  onShowToast: (msg: string) => void;
}

const STOP_WORDS = new Set([
  "about", "after", "basic", "basics", "chapter", "class", "concept",
  "concepts", "course", "intro", "introduction", "lesson", "module",
  "notes", "overview", "part", "practice", "problems", "quiz", "review",
  "section", "study", "their", "these", "topic", "topics", "unit", "using",
  "with", "lecture", "homework", "assignment",
]);

function extractKeywordStems(text: string): string[] {
  return Array.from(
    new Set(
      text
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length >= 5 && !STOP_WORDS.has(w))
    )
  );
}

function stripHtmlPlain(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function buildCurvedEdgePath(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  curvature = 0.14
): string {
  const dx = bx - ax;
  const dy = by - ay;
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const cx = mx - dy * curvature;
  const cy = my + dx * curvature;
  return `M ${ax} ${ay} Q ${cx} ${cy} ${bx} ${by}`;
}

const STATUS_STYLE: Record<
  GraphNode["status"],
  { fill: string; stroke: string; glow: string; badge: string; text: string }
> = {
  mastered: {
    fill: "rgba(16, 185, 129, 0.16)",
    stroke: "#34d399",
    glow: "rgba(52, 211, 153, 0.35)",
    badge: "Mastered",
    text: "text-emerald-300",
  },
  decaying: {
    fill: "rgba(245, 158, 11, 0.16)",
    stroke: "#fbbf24",
    glow: "rgba(251, 191, 36, 0.34)",
    badge: "Decaying",
    text: "text-amber-200",
  },
  weak: {
    fill: "rgba(244, 63, 94, 0.18)",
    stroke: "#fb7185",
    glow: "rgba(251, 113, 133, 0.45)",
    badge: "Weak / Missed",
    text: "text-rose-300",
  },
  unstarted: {
    fill: "rgba(148, 163, 184, 0.10)",
    stroke: "rgba(255, 255, 255, 0.25)",
    glow: "rgba(255, 255, 255, 0.12)",
    badge: "Queued",
    text: "text-white/60",
  },
  note: {
    fill: "rgba(56, 189, 248, 0.14)",
    stroke: "#38bdf8",
    glow: "rgba(56, 189, 248, 0.3)",
    badge: "Flo Note",
    text: "text-sky-300",
  },
  bottleneck: {
    fill: "rgba(249, 115, 22, 0.2)",
    stroke: "#fb923c",
    glow: "rgba(251, 146, 60, 0.48)",
    badge: "Bottleneck Blocker",
    text: "text-orange-200",
  },
  milestone: {
    fill: "rgba(167, 139, 250, 0.16)",
    stroke: "#a78bfa",
    glow: "rgba(167, 139, 250, 0.35)",
    badge: "Journey Milestone",
    text: "text-violet-200",
  },
  done: {
    fill: "rgba(16, 185, 129, 0.1)",
    stroke: "rgba(52, 211, 153, 0.55)",
    glow: "rgba(52, 211, 153, 0.15)",
    badge: "Completed",
    text: "text-emerald-300/80",
  },
};

export const KiteGraphView: React.FC<KiteGraphViewProps> = React.memo(
  ({
    tasks,
    workspaceConfig,
    onUpdateTask,
    onJumpToStudy,
    onScheduleBlock,
    onOpenTaskNote,
    onOpenMyViewForTask,
    onResumeSnapshot,
    onSelectTab,
    onShowToast,
  }) => {
    const [mode, setMode] = useState<GraphMode>("concepts");
    const [semanticZoom, setSemanticZoom] = useState<SemanticZoom>("all");
    const [timeOverlay, setTimeOverlay] = useState<boolean>(false);
    const [conceptFilter, setConceptFilter] = useState<ConceptFilter>("all");
    const [criticalFilter, setCriticalFilter] = useState<CriticalFilter>("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
    const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
    const [blastTargetId, setBlastTargetId] = useState<string>("");

    const [zoom, setZoom] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [dragPositions, setDragPositions] = useState<
      Record<string, { x: number; y: number }>
    >({});
    const dragRef = useRef<{
      kind: "pan" | "node";
      nodeId?: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
    } | null>(null);

    const savedCourses = useMemo(
      () => extractAllSavedStudyCourses(workspaceConfig),
      [workspaceConfig]
    );

    const realTasks = useMemo(
      () => tasks.filter((t) => !t.custom_properties?.is_header),
      [tasks]
    );

    const activeJourney = useMemo(() => {
      const js = workspaceConfig.journeyState;
      return (
        js?.journeys?.find((j) => j.id === js.activeJourneyId) ||
        js?.journeys?.[0] ||
        null
      );
    }, [workspaceConfig.journeyState]);

    const todayYmd = getLocalDateYMD();
    const scheduledTodayTaskIds = useMemo(() => {
      const sched = workspaceConfig.myDaySchedule;
      if (!sched || sched.date !== todayYmd) return new Set<string>();
      return new Set(
        sched.blocks.map((b) => b.taskId).filter((id): id is string => Boolean(id))
      );
    }, [workspaceConfig.myDaySchedule, todayYmd]);

    // Build Mode A & Blast Radius Universe: Concept & Mastery Graph
    const conceptGraphRaw = useMemo(() => {
      const nodes: GraphNode[] = [];
      const edges: GraphEdge[] = [];
      const nowMs = Date.now();
      const weekEndMs = nowMs + 7 * 86400000;
      const keywordsByNode = new Map<string, string[]>();

      savedCourses.forEach((course) => {
        const syl = course.syllabus;
        const courseNodeId = `course:${syl.id}`;
        const clusterId = `cluster:${syl.id}`;
        const clusterLabel = (syl.courseCode || syl.title).slice(0, 26);

        const dueMs = syl.examDate || syl.dueDate ? new Date(syl.examDate || syl.dueDate!).getTime() : NaN;
        const courseInWeek = Number.isFinite(dueMs) && dueMs <= weekEndMs;

        nodes.push({
          id: courseNodeId,
          label: syl.title,
          subtitle: syl.examDate
            ? `Exam ${syl.examDate.slice(0, 10)}`
            : syl.courseCode || "Study Course",
          clusterId,
          clusterLabel,
          kind: "course",
          status: "note",
          x: 500,
          y: 320,
          radius: 25,
          dueDate: syl.examDate || syl.dueDate || null,
          inToday: true,
          inWeek: true,
          courseId: syl.id,
          detailText: syl.overview,
        });
        keywordsByNode.set(courseNodeId, extractKeywordStems(syl.title));

        const unresolvedMistakeIds = new Set(
          (syl.mistakes || [])
            .filter((m) => !m.resolved && m.subtopicId)
            .map((m) => m.subtopicId!)
        );

        const lessonSubs = (syl.modules || []).flatMap((m) =>
          (m.subtopics || [])
            .filter((s) => s.nodeType !== "quiz" && s.nodeType !== "unit_test")
            .map((s) => ({ mod: m, sub: s }))
        );

        let prevSubNodeId: string | null = null;
        lessonSubs.forEach(({ mod, sub }) => {
          const nodeId = `concept:${syl.id}:${sub.id}`;
          const ret = computeSubtopicRetention(
            sub,
            syl.updatedAt || course.updatedAt,
            unresolvedMistakeIds,
            nowMs
          );
          const status: GraphNode["status"] = !ret.touched
            ? "unstarted"
            : ret.status === "critical"
            ? "weak"
            : ret.status === "decaying"
            ? "decaying"
            : "mastered";

          nodes.push({
            id: nodeId,
            label: sub.title,
            subtitle: `${syl.title} · ${mod.title}`,
            clusterId,
            clusterLabel,
            kind: "concept",
            status,
            x: 500,
            y: 320,
            radius: status === "weak" ? 19 : 16,
            retentionPct: ret.touched ? ret.retentionPct : undefined,
            reviewCount: sub.reviewCount || 0,
            estimatedMinutes: sub.estimatedMinutes || 15,
            inToday:
              sub.state === "in_progress" ||
              status === "weak" ||
              (status === "decaying" && ret.retentionPct < 65),
            inWeek:
              courseInWeek ||
              status === "weak" ||
              status === "decaying" ||
              sub.state === "in_progress",
            courseId: syl.id,
            subtopicId: sub.id,
            detailText: sub.description || `Part of ${mod.title}`,
          });

          keywordsByNode.set(
            nodeId,
            extractKeywordStems(`${sub.title} ${sub.description || ""}`)
          );

          if (prevSubNodeId) {
            edges.push({
              id: `e-seq-${prevSubNodeId}-${nodeId}`,
              from: prevSubNodeId,
              to: nodeId,
              kind: "prereq",
            });
          } else {
            edges.push({
              id: `e-hub-${courseNodeId}-${nodeId}`,
              from: courseNodeId,
              to: nodeId,
              kind: "prereq",
            });
          }
          prevSubNodeId = nodeId;
        });

        if (syl.sourceTaskId) {
          edges.push({
            id: `e-src-${syl.sourceTaskId}-${courseNodeId}`,
            from: `note:${syl.sourceTaskId}`,
            to: courseNodeId,
            kind: "note_link",
          });
        }
      });

      const noteTasks = realTasks
        .filter((t) => {
          const plain = stripHtmlPlain(t.content || "");
          return (
            Boolean(t.notes?.trim()) ||
            plain.length > 10 ||
            t.is_canvas_assignment ||
            Boolean(workspaceConfig.taskSnapshots?.[t.id])
          );
        })
        .slice(0, 16);

      noteTasks.forEach((t) => {
        const noteId = `note:${t.id}`;
        const plain = stripHtmlPlain(t.content || "");
        const done = isTaskDoneStatus(t);
        const dueMs = t.due_date ? new Date(t.due_date).getTime() : NaN;
        const inToday =
          scheduledTodayTaskIds.has(t.id) ||
          t.section_group === "TODAY" ||
          (t.due_date ? t.due_date.slice(0, 10) <= todayYmd : false);
        const inWeek =
          inToday || (Number.isFinite(dueMs) && dueMs <= weekEndMs);

        const clusterKey = t.canvas_course_code || t.type || "Flo Notes";
        nodes.push({
          id: noteId,
          label: t.title,
          subtitle: t.canvas_course_code || t.type || "Task Note",
          clusterId: `notes:${clusterKey.toLowerCase()}`,
          clusterLabel: clusterKey,
          kind: "note",
          status: done ? "done" : "note",
          x: 500,
          y: 320,
          radius: 15,
          estimatedMinutes: t.estimated_minutes || 30,
          dueDate: t.due_date,
          inToday,
          inWeek,
          taskId: t.id,
          detailText:
            t.notes?.trim() ||
            plain.slice(0, 160) ||
            (t.due_date ? `Due ${t.due_date.slice(0, 10)}` : "Flo task note"),
        });
        keywordsByNode.set(
          noteId,
          extractKeywordStems(`${t.title} ${t.notes || ""} ${t.canvas_course_code || ""}`)
        );
      });

      const allIds = Array.from(keywordsByNode.keys());
      for (let i = 0; i < allIds.length; i++) {
        for (let j = i + 1; j < allIds.length; j++) {
          const idA = allIds[i];
          const idB = allIds[j];
          const courseA = idA.startsWith("concept:") ? idA.split(":")[1] : idA;
          const courseB = idB.startsWith("concept:") ? idB.split(":")[1] : idB;
          if (courseA === courseB) continue;

          const kwA = keywordsByNode.get(idA) || [];
          const kwB = keywordsByNode.get(idB) || [];
          const shared = kwA.filter((w) => kwB.includes(w));
          if (shared.length >= 1) {
            edges.push({
              id: `e-bridge-${idA}-${idB}`,
              from: idA,
              to: idB,
              kind: "bridge",
            });
          }
        }
      }

      const nodeSet = new Set(nodes.map((n) => n.id));
      return {
        nodes,
        edges: edges.filter((e) => nodeSet.has(e.from) && nodeSet.has(e.to)),
      };
    }, [savedCourses, realTasks, workspaceConfig.taskSnapshots, scheduledTodayTaskIds, todayYmd]);

    // Build Mode C: Critical-Path Dependency Map
    const criticalGraphRaw = useMemo(() => {
      const nodes: GraphNode[] = [];
      const edges: GraphEdge[] = [];
      const milestones: JourneyMilestone[] = activeJourney?.milestones || [];
      const activeTasks = realTasks.slice(0, 22);
      const nowMs = Date.now();
      const weekEndMs = nowMs + 7 * 86400000;

      const unlocksMap = new Map<string, number>();
      const incUnlock = (id: string) =>
        unlocksMap.set(id, (unlocksMap.get(id) || 0) + 1);

      const milestoneByTask = new Map<string, string>();
      for (const t of activeTasks) {
        const explicitMs = t.custom_properties?.linkedMilestoneId;
        if (typeof explicitMs === "string" && milestones.some((m) => m.id === explicitMs)) {
          milestoneByTask.set(t.id, explicitMs);
          if (!isTaskDoneStatus(t)) incUnlock(t.id);
        } else if (milestones.length > 0) {
          const tStems = extractKeywordStems(`${t.title} ${t.notes || ""} ${t.type}`);
          const matchedMs = milestones.find((m) => {
            if (m.status === "completed") return false;
            const mStems = extractKeywordStems(`${m.title} ${m.description || ""} ${m.category}`);
            return (
              tStems.some((w) => mStems.includes(w)) ||
              (m.category === "academics" && (t.type === "School" || t.type === "College")) ||
              ((m.category === "career" || m.category === "startup") && t.type === "Work")
            );
          });
          if (matchedMs) {
            milestoneByTask.set(t.id, matchedMs.id);
            if (!isTaskDoneStatus(t)) incUnlock(t.id);
          }
        }

        const blockers = Array.isArray(t.custom_properties?.blockedByTaskIds)
          ? (t.custom_properties.blockedByTaskIds as string[])
          : [];
        for (const bId of blockers) incUnlock(bId);
      }

      const scoreBottleneck = (t: TaskItem): number => {
        if (isTaskDoneStatus(t)) return 0;
        let s = (unlocksMap.get(t.id) || 0) * 35;
        if (t.priority === "Urgent") s += 30;
        else if (t.priority === "High") s += 20;
        else if (t.priority === "Medium") s += 8;
        if (t.is_canvas_assignment) s += 10;
        if (t.due_date) {
          const days = (new Date(t.due_date).getTime() - nowMs) / 86400000;
          if (days <= 1) s += 25;
          else if (days <= 3) s += 12;
        }
        return s;
      };

      const topBottleneckIds = new Set(
        [...activeTasks]
          .filter((t) => !isTaskDoneStatus(t))
          .sort((a, b) => scoreBottleneck(b) - scoreBottleneck(a))
          .slice(0, 2)
          .filter((t) => scoreBottleneck(t) >= 25)
          .map((t) => t.id)
      );

      if (activeJourney) {
        nodes.push({
          id: `journey:${activeJourney.id}`,
          label: activeJourney.title,
          subtitle: "Active Journey Goal",
          clusterId: "journey-root",
          clusterLabel: "Journey Vision",
          tier: 0,
          kind: "journey",
          status: "milestone",
          x: 500,
          y: 90,
          radius: 26,
          inToday: true,
          inWeek: true,
          detailText: activeJourney.vision,
        });
      }

      milestones.forEach((m) => {
        const msId = `ms:${m.id}`;
        nodes.push({
          id: msId,
          label: m.title,
          subtitle: m.timeframe,
          clusterId: `ms-cluster:${m.id}`,
          clusterLabel: m.title,
          tier: 1,
          kind: "milestone",
          status: m.status === "completed" ? "done" : "milestone",
          x: 500,
          y: 225,
          radius: 20,
          inToday: m.status === "in_progress",
          inWeek: m.status !== "completed",
          milestoneId: m.id,
          detailText:
            m.description ||
            `${m.checkpoints.filter((c) => c.completed).length}/${m.checkpoints.length} checkpoints`,
        });
        if (activeJourney) {
          edges.push({
            id: `e-jm-${m.id}`,
            from: msId,
            to: `journey:${activeJourney.id}`,
            kind: "milestone",
          });
        }
      });

      activeTasks.forEach((t) => {
        const done = isTaskDoneStatus(t);
        const isBn = topBottleneckIds.has(t.id);
        const bScore = scoreBottleneck(t);
        const dueMs = t.due_date ? new Date(t.due_date).getTime() : NaN;
        const inToday =
          scheduledTodayTaskIds.has(t.id) ||
          t.section_group === "TODAY" ||
          isBn ||
          (t.due_date ? t.due_date.slice(0, 10) <= todayYmd : false);
        const inWeek =
          inToday || (Number.isFinite(dueMs) && dueMs <= weekEndMs);

        nodes.push({
          id: `task:${t.id}`,
          label: t.title,
          subtitle: t.is_canvas_assignment
            ? t.canvas_course_code || "Canvas"
            : t.priority || "Task",
          clusterId: milestoneByTask.get(t.id)
            ? `ms-cluster:${milestoneByTask.get(t.id)}`
            : `task-type:${t.type || "general"}`,
          clusterLabel: t.type || "Tasks",
          tier: 2,
          kind: "task",
          status: done
            ? "done"
            : isBn
            ? "bottleneck"
            : t.priority === "Urgent"
            ? "weak"
            : t.priority === "High"
            ? "decaying"
            : "unstarted",
          x: 500,
          y: 440,
          radius: isBn ? 21 : 16,
          estimatedMinutes: t.estimated_minutes || 30,
          dueDate: t.due_date,
          inToday,
          inWeek,
          taskId: t.id,
          bottleneckScore: bScore,
          unlocksCount: unlocksMap.get(t.id) || 0,
          detailText:
            t.notes ||
            (t.due_date ? `Due ${t.due_date.slice(0, 10)}` : "Active workspace task"),
        });

        const linkedMs = milestoneByTask.get(t.id);
        if (linkedMs) {
          edges.push({
            id: `e-tms-${t.id}-${linkedMs}`,
            from: `task:${t.id}`,
            to: `ms:${linkedMs}`,
            kind: "milestone",
          });
        }

        const blockers = Array.isArray(t.custom_properties?.blockedByTaskIds)
          ? (t.custom_properties.blockedByTaskIds as string[])
          : [];
        for (const bId of blockers) {
          edges.push({
            id: `e-blk-${bId}-${t.id}`,
            from: `task:${bId}`,
            to: `task:${t.id}`,
            kind: "blocker",
          });
        }
      });

      const nodeSet = new Set(nodes.map((n) => n.id));
      return {
        nodes,
        edges: edges.filter((e) => nodeSet.has(e.from) && nodeSet.has(e.to)),
        topBottlenecks: nodes.filter((n) => topBottleneckIds.has(n.taskId || "")),
      };
    }, [activeJourney, realTasks, scheduledTodayTaskIds, todayYmd]);

    const activeRawGraph =
      mode === "critical_path" ? criticalGraphRaw : conceptGraphRaw;

    // Candidate targets for Exam Blast Radius mode
    const blastTargets = useMemo(() => {
      return conceptGraphRaw.nodes.filter(
        (n) =>
          n.kind === "course" ||
          (n.kind === "note" && Boolean(n.dueDate)) ||
          n.status === "weak"
      );
    }, [conceptGraphRaw.nodes]);

    const resolvedBlastTargetId =
      blastTargetId && conceptGraphRaw.nodes.some((n) => n.id === blastTargetId)
        ? blastTargetId
        : blastTargets[0]?.id || "";

    const blastAnalysis = useMemo(() => {
      if (mode !== "blast_radius" || !resolvedBlastTargetId) return null;
      return computeBlastRadius(
        resolvedBlastTargetId,
        conceptGraphRaw.nodes,
        conceptGraphRaw.edges
      );
    }, [mode, resolvedBlastTargetId, conceptGraphRaw.nodes, conceptGraphRaw.edges]);

    // Filter nodes by Semantic Zoom + Search + Mode Filter
    const filteredNodes = useMemo(() => {
      const q = searchQuery.trim().toLowerCase();
      return activeRawGraph.nodes.filter((n) => {
        if (semanticZoom === "today" && !n.inToday) return false;
        if (semanticZoom === "week" && !n.inWeek) return false;
        if (q) {
          const hay = `${n.label} ${n.subtitle || ""} ${n.detailText || ""}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (mode === "concepts") {
          if (conceptFilter === "weak") {
            return n.status === "weak" || n.status === "decaying";
          }
          if (conceptFilter === "mastered") return n.status === "mastered";
          if (conceptFilter === "notes") return n.kind === "note" || n.kind === "course";
        } else if (mode === "critical_path") {
          if (criticalFilter === "bottlenecks") {
            return n.status === "bottleneck" || n.kind === "milestone" || n.kind === "journey";
          }
          if (criticalFilter === "urgent") {
            return (
              n.status === "bottleneck" ||
              n.status === "weak" ||
              n.status === "decaying" ||
              n.kind === "milestone"
            );
          }
        }
        return true;
      });
    }, [
      activeRawGraph.nodes,
      semanticZoom,
      searchQuery,
      mode,
      conceptFilter,
      criticalFilter,
    ]);

    const filteredEdges = useMemo(() => {
      const idSet = new Set(filteredNodes.map((n) => n.id));
      return activeRawGraph.edges.filter((e) => idSet.has(e.from) && idSet.has(e.to));
    }, [activeRawGraph.edges, filteredNodes]);

    // Run deterministic Force-Directed Domain Island Layout
    const layoutResult = useMemo(
      () =>
        computeForceIslandLayout(filteredNodes, filteredEdges, {
          width: 1000,
          height: 640,
          tierLayout: mode === "critical_path",
        }),
      [filteredNodes, filteredEdges, mode]
    );

    const positionedNodes = useMemo(
      () =>
        filteredNodes.map((n) => {
          const ov = dragPositions[n.id];
          const computed = layoutResult.positions[n.id];
          return {
            ...n,
            x: ov?.x ?? computed?.x ?? n.x,
            y: ov?.y ?? computed?.y ?? n.y,
          };
        }),
      [filteredNodes, dragPositions, layoutResult.positions]
    );

    const nodeById = useMemo(() => {
      const map = new Map<string, GraphNode>();
      for (const n of positionedNodes) map.set(n.id, n);
      return map;
    }, [positionedNodes]);

    const selectedNode = selectedNodeId ? nodeById.get(selectedNodeId) || null : null;

    // 1-Hop Focus Halo on hover or selection
    const activeFocusId = hoveredNodeId || selectedNodeId;
    const focusHalo = useMemo(
      () => getNeighborhoodSet(activeFocusId, filteredEdges),
      [activeFocusId, filteredEdges]
    );

    useEffect(() => {
      if (selectedNodeId && !nodeById.has(selectedNodeId)) {
        setSelectedNodeId(null);
      }
    }, [mode, nodeById, selectedNodeId]);

    const handleResetView = () => {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setDragPositions({});
    };

    const handleWheelZoom = (e: React.WheelEvent<SVGSVGElement>) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.1 : -0.1;
      setZoom((z) => Math.max(0.55, Math.min(2.2, Math.round((z + delta) * 100) / 100)));
    };

    const handleSvgPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = (e.clientX - d.startX) / zoom;
      const dy = (e.clientY - d.startY) / zoom;
      if (d.kind === "pan") {
        setPan({
          x: d.origX + (e.clientX - d.startX),
          y: d.origY + (e.clientY - d.startY),
        });
      } else if (d.kind === "node" && d.nodeId) {
        const nid = d.nodeId;
        setDragPositions((prev) => ({
          ...prev,
          [nid]: { x: d.origX + dx, y: d.origY + dy },
        }));
      }
    };

    const handleSvgPointerUp = () => {
      dragRef.current = null;
    };

    const selectedTask =
      selectedNode?.taskId
        ? realTasks.find((t) => t.id === selectedNode.taskId) || null
        : null;

    const hasAnyData =
      mode === "critical_path"
        ? realTasks.length > 0 || Boolean(activeJourney)
        : savedCourses.length > 0 || realTasks.length > 0;

    return (
      <div className="mx-auto w-full max-w-7xl py-3 sm:py-5 space-y-4">
        <style>{`
          @keyframes kiteEdgeFlow {
            from { stroke-dashoffset: 24; }
            to { stroke-dashoffset: 0; }
          }
          .kite-edge-flow {
            animation: kiteEdgeFlow 1.4s linear infinite;
          }
        `}</style>

        {/* Top Command Header */}
        <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl px-5 py-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.04]">
              <Network className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
                {mode === "concepts"
                  ? "Living Mastery & Concept Graph"
                  : mode === "blast_radius"
                  ? "Exam Blast Radius"
                  : "Critical-Path Dependency Map"}
              </h1>
              <p className="text-xs text-white/50">
                {mode === "concepts"
                  ? "Force-clustered Domain Islands with live forgetting-curve retention & cross-course bridges"
                  : mode === "blast_radius"
                  ? "Pick an exam or course to expose the exact weak prerequisites unlocking the most points"
                  : "Journey milestones & tasks mapped to highlight bottlenecks that unlock everything else"}
              </p>
            </div>
          </div>

          {/* 3-Mode Switcher */}
          <div className="inline-flex flex-wrap items-center gap-1 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-1">
            {(
              [
                { id: "concepts", label: "Concept Islands", icon: GraduationCap },
                { id: "blast_radius", label: "Blast Radius", icon: Crosshair },
                { id: "critical_path", label: "Critical Path", icon: Compass },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setMode(m.id);
                    setDragPositions({});
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium transition-all ${
                    active
                      ? "bg-primary text-black font-semibold shadow-sm"
                      : "text-white/65 hover:text-white"
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Exam Blast Radius Target Selector Bar */}
        {mode === "blast_radius" && blastTargets.length > 0 && (
          <div className="rounded-2xl border border-rose-400/25 bg-rose-500/[0.06] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <Crosshair className="w-4 h-4 text-rose-300 shrink-0" />
              <span className="font-semibold text-rose-100">
                Blast Radius Target:
              </span>
              <select
                value={resolvedBlastTargetId}
                onChange={(e) => {
                  setBlastTargetId(e.target.value);
                  setSelectedNodeId(e.target.value);
                }}
                className="rounded-xl border border-white/15 bg-black/60 px-3 py-1 text-xs font-medium text-white focus:border-rose-400 focus:outline-none"
              >
                {blastTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label} {t.dueDate ? `(Due ${t.dueDate.slice(0, 10)})` : ""}
                  </option>
                ))}
              </select>
            </div>
            {blastAnalysis && blastAnalysis.topLeverageFixes[0] && (
              <div className="text-xs text-rose-100/90 flex items-center gap-2">
                <span>
                  #1 Fix:{" "}
                  <strong>{blastAnalysis.topLeverageFixes[0].label}</strong> (
                  {blastAnalysis.topLeverageFixes[0].retentionPct}% ·{" "}
                  {blastAnalysis.topLeverageFixes[0].reason})
                </span>
              </div>
            )}
          </div>
        )}

        {/* Critical-Path Bottleneck Spotlight Banner */}
        {mode === "critical_path" && criticalGraphRaw.topBottlenecks.length > 0 && (
          <div className="rounded-2xl border border-orange-400/25 bg-orange-500/[0.07] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs">
              <Flame className="w-4 h-4 text-orange-300 shrink-0" />
              <span className="text-orange-100">
                <strong className="font-semibold">Top Bottleneck Focus:</strong>{" "}
                {criticalGraphRaw.topBottlenecks.map((b) => b.label).join(" · ")}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {criticalGraphRaw.topBottlenecks.map((bn) => (
                <button
                  key={bn.id}
                  type="button"
                  onClick={() => setSelectedNodeId(bn.id)}
                  className="rounded-xl border border-orange-300/30 bg-black/35 hover:bg-orange-500/20 px-2.5 py-1 text-[11px] font-medium text-orange-100 transition-colors"
                >
                  Inspect &ldquo;{bn.label.slice(0, 24)}&rdquo;
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Semantic Zoom + Filter + Overlay + Search Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex flex-wrap items-center gap-2">
            {/* 3-Level Semantic Zoom */}
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-white/[0.09] bg-[#0b0d12]/80 p-1">
              {(
                [
                  { id: "today", label: "Today" },
                  { id: "week", label: "This Week" },
                  { id: "all", label: "All" },
                ] as const
              ).map((z) => (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setSemanticZoom(z.id)}
                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    semanticZoom === z.id
                      ? "bg-white/[0.13] text-white font-semibold"
                      : "text-white/50 hover:text-white"
                  }`}
                >
                  {z.label}
                </button>
              ))}
            </div>

            {/* Mode-Specific Filters */}
            {mode === "concepts" &&
              (
                [
                  { id: "all", label: "All" },
                  { id: "weak", label: "Weak / Decaying" },
                  { id: "mastered", label: "Mastered" },
                  { id: "notes", label: "Notes" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setConceptFilter(f.id)}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    conceptFilter === f.id
                      ? "border-white/20 bg-white/[0.1] text-white"
                      : "border-white/[0.07] bg-white/[0.02] text-white/55 hover:text-white"
                  }`}
                >
                  {f.label}
                </button>
              ))}

            {mode === "critical_path" &&
              (
                [
                  { id: "all", label: "All" },
                  { id: "bottlenecks", label: "Bottlenecks" },
                  { id: "urgent", label: "Urgent" },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setCriticalFilter(f.id)}
                  className={`rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    criticalFilter === f.id
                      ? "border-white/20 bg-white/[0.1] text-white"
                      : "border-white/[0.07] bg-white/[0.02] text-white/55 hover:text-white"
                  }`}
                >
                  {f.label}
                </button>
              ))}

            {/* Time vs Mastery Overlay */}
            <button
              type="button"
              onClick={() => setTimeOverlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                timeOverlay
                  ? "border-sky-400/45 bg-sky-500/15 text-sky-200"
                  : "border-white/[0.07] bg-white/[0.02] text-white/55 hover:text-white"
              }`}
              title="Highlight neglected weak nodes vs over-reviewed green nodes"
            >
              <Activity className="w-3 h-3" />
              <span>Time vs. Mastery</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <div className="flex items-center gap-2 rounded-xl border border-white/[0.09] bg-[#0b0d12]/80 px-3 py-1.5">
              <Search className="w-3.5 h-3.5 text-white/40" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter nodes..."
                className="w-36 bg-transparent text-xs text-white placeholder:text-white/35 focus:outline-none"
              />
            </div>

            <div className="inline-flex items-center gap-1 rounded-xl border border-white/[0.09] bg-[#0b0d12]/80 p-1">
              <button
                type="button"
                onClick={() => setZoom((z) => Math.max(0.55, z - 0.15))}
                className="rounded-lg p-1 text-white/65 hover:bg-white/10 hover:text-white"
                title="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-[11px] font-mono tabular-nums text-white/60 px-1">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={() => setZoom((z) => Math.min(2.2, z + 0.15))}
                className="rounded-lg p-1 text-white/65 hover:bg-white/10 hover:text-white"
                title="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleResetView}
                className="rounded-lg p-1 text-white/65 hover:bg-white/10 hover:text-white"
                title="Reset view"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* Main Graph Canvas + Right Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          <div className="lg:col-span-8 relative rounded-3xl border border-white/[0.08] bg-[#080a0f]/95 overflow-hidden min-h-[560px] shadow-[0_24px_64px_-24px_rgba(0,0,0,0.85),inset_0_1px_0_0_rgba(255,255,255,0.05)]">
            {!hasAnyData || positionedNodes.length === 0 ? (
              <div className="h-[560px] flex flex-col items-center justify-center text-center p-8 space-y-4">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
                  <Network className="w-6 h-6 text-primary" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-base font-semibold text-white">
                    {semanticZoom !== "all"
                      ? `No nodes match the "${semanticZoom}" horizon`
                      : "Your Interactive Knowledge Map builds automatically"}
                  </h3>
                  <p className="text-xs text-white/50 leading-relaxed">
                    {semanticZoom !== "all"
                      ? "Switch Semantic Zoom back to All to see your entire course & milestone universe."
                      : "Start a syllabus in my flo, add task notes, or build a Journey roadmap to see Domain Islands and Blast Radius paths here."}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {semanticZoom !== "all" ? (
                    <button
                      type="button"
                      onClick={() => setSemanticZoom("all")}
                      className="rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-black"
                    >
                      Show All Nodes
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onSelectTab("study")}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-black hover:brightness-110"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Open my flo</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelectTab("journey")}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2 text-xs font-medium text-white hover:bg-white/10"
                      >
                        <Compass className="w-3.5 h-3.5 text-primary" />
                        <span>Open my journey</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            ) : (
              <>
                <svg
                  viewBox="0 0 1000 640"
                  className="w-full h-[560px] cursor-grab active:cursor-grabbing select-none"
                  onWheel={handleWheelZoom}
                  onPointerDown={(e) => {
                    if (e.target === e.currentTarget) {
                      setSelectedNodeId(null);
                      dragRef.current = {
                        kind: "pan",
                        startX: e.clientX,
                        startY: e.clientY,
                        origX: pan.x,
                        origY: pan.y,
                      };
                    }
                  }}
                  onPointerMove={handleSvgPointerMove}
                  onPointerUp={handleSvgPointerUp}
                  onPointerLeave={() => {
                    handleSvgPointerUp();
                    setHoveredNodeId(null);
                  }}
                >
                  <defs>
                    <pattern
                      id="kite-graph-grid-v2"
                      width="28"
                      height="28"
                      patternUnits="userSpaceOnUse"
                    >
                      <circle cx="1.5" cy="1.5" r="1" fill="rgba(255,255,255,0.055)" />
                    </pattern>
                    <marker
                      id="kite-arrow-v2"
                      viewBox="0 0 10 10"
                      refX="8"
                      refY="5"
                      markerWidth="5.5"
                      markerHeight="5.5"
                      orient="auto-start-reverse"
                    >
                      <path d="M 0 1.5 L 8 5 L 0 8.5 z" fill="rgba(255,255,255,0.38)" />
                    </marker>
                  </defs>

                  <rect width="1000" height="640" fill="url(#kite-graph-grid-v2)" />

                  <g
                    transform={`translate(${pan.x + 500 * (1 - zoom)}, ${
                      pan.y + 320 * (1 - zoom)
                    }) scale(${zoom})`}
                  >
                    {/* Soft Domain Island Hulls */}
                    {layoutResult.hulls.map((hull) => (
                      <g key={hull.clusterId}>
                        <ellipse
                          cx={hull.cx}
                          cy={hull.cy}
                          rx={hull.rx}
                          ry={hull.ry}
                          fill="rgba(255, 255, 255, 0.018)"
                          stroke="rgba(255, 255, 255, 0.075)"
                          strokeWidth="1"
                          strokeDasharray="4 6"
                        />
                        <text
                          x={hull.cx}
                          y={hull.cy - hull.ry + 16}
                          textAnchor="middle"
                          fill="rgba(255,255,255,0.32)"
                          fontSize="9"
                          fontFamily="monospace"
                          letterSpacing="1.6"
                        >
                          {hull.label.toUpperCase()}
                        </text>
                      </g>
                    ))}

                    {/* Curved Bezier Edges */}
                    {filteredEdges.map((edge) => {
                      const a = nodeById.get(edge.from);
                      const b = nodeById.get(edge.to);
                      if (!a || !b) return null;

                      const inBlast = Boolean(blastAnalysis?.affectedEdgeIds.has(edge.id));
                      const inHalo = !activeFocusId || focusHalo.edgeIds.has(edge.id);
                      const isFlow = inBlast || edge.kind === "blocker";

                      const stroke = inBlast
                        ? "#fb7185"
                        : edge.kind === "blocker"
                        ? "#fb923c"
                        : edge.kind === "bridge"
                        ? "rgba(56, 189, 248, 0.45)"
                        : inHalo && activeFocusId
                        ? "rgba(255,255,255,0.62)"
                        : "rgba(255,255,255,0.17)";

                      const opacity =
                        mode === "blast_radius" && blastAnalysis
                          ? inBlast
                            ? 0.95
                            : 0.1
                          : activeFocusId
                          ? inHalo
                            ? 0.92
                            : 0.12
                          : 0.85;

                      const dPath = buildCurvedEdgePath(
                        a.x,
                        a.y,
                        b.x,
                        b.y,
                        edge.kind === "bridge" ? 0.18 : 0.11
                      );

                      return (
                        <path
                          key={edge.id}
                          d={dPath}
                          fill="none"
                          stroke={stroke}
                          strokeOpacity={opacity}
                          strokeWidth={isFlow ? 2.2 : inHalo && activeFocusId ? 1.8 : 1.15}
                          strokeDasharray={
                            isFlow ? "6 4" : edge.kind === "bridge" ? "4 4" : undefined
                          }
                          className={isFlow ? "kite-edge-flow transition-opacity duration-200" : "transition-opacity duration-200"}
                          markerEnd={
                            edge.kind === "prereq" ||
                            edge.kind === "blocker" ||
                            edge.kind === "milestone"
                              ? "url(#kite-arrow-v2)"
                              : undefined
                          }
                        />
                      );
                    })}

                    {/* Nodes */}
                    {positionedNodes.map((node) => {
                      const st = STATUS_STYLE[node.status];
                      const isSelected = selectedNodeId === node.id;
                      const inBlast = Boolean(blastAnalysis?.affectedNodeIds.has(node.id));
                      const isBlastTarget = blastAnalysis?.targetId === node.id;
                      const inHalo = !activeFocusId || focusHalo.nodeIds.has(node.id);

                      const opacity =
                        mode === "blast_radius" && blastAnalysis
                          ? inBlast
                            ? 1
                            : 0.18
                          : activeFocusId
                          ? inHalo
                            ? 1
                            : 0.2
                          : 1;

                      const isNeglectedHighImpact =
                        timeOverlay &&
                        (node.status === "weak" || node.status === "bottleneck") &&
                        (node.reviewCount || 0) <= 1;

                      const shortLabel =
                        node.label.length > 22
                          ? `${node.label.slice(0, 20)}…`
                          : node.label;

                      return (
                        <g
                          key={node.id}
                          transform={`translate(${node.x}, ${node.y})`}
                          style={{ opacity, transition: "opacity 180ms ease" }}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredNodeId(node.id)}
                          onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.id ? null : prev))}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setSelectedNodeId(node.id);
                            dragRef.current = {
                              kind: "node",
                              nodeId: node.id,
                              startX: e.clientX,
                              startY: e.clientY,
                              origX: node.x,
                              origY: node.y,
                            };
                          }}
                        >
                          {(isSelected ||
                            isBlastTarget ||
                            isNeglectedHighImpact ||
                            node.status === "bottleneck" ||
                            node.status === "weak") && (
                            <circle
                              r={node.radius + (isBlastTarget || isNeglectedHighImpact ? 10 : 7)}
                              fill="transparent"
                              stroke={
                                isBlastTarget
                                  ? "#fb7185"
                                  : isNeglectedHighImpact
                                  ? "#38bdf8"
                                  : st.glow
                              }
                              strokeWidth={isSelected || isBlastTarget ? 2.4 : 1.5}
                              strokeDasharray={isNeglectedHighImpact ? "3 3" : undefined}
                            />
                          )}
                          <circle
                            r={node.radius}
                            fill={st.fill}
                            stroke={isBlastTarget ? "#fb7185" : st.stroke}
                            strokeWidth={isSelected || isBlastTarget ? 2.5 : 1.5}
                          />
                          {typeof node.retentionPct === "number" && (
                            <text
                              textAnchor="middle"
                              dy="0.35em"
                              fill="#ffffff"
                              fontSize="9.5"
                              fontFamily="monospace"
                              fontWeight="600"
                            >
                              {node.retentionPct}%
                            </text>
                          )}
                          {node.kind === "task" &&
                          node.unlocksCount &&
                          node.unlocksCount > 0 ? (
                            <text
                              textAnchor="middle"
                              dy="0.35em"
                              fill="#ffffff"
                              fontSize="10"
                              fontFamily="monospace"
                              fontWeight="700"
                            >
                              +{node.unlocksCount}
                            </text>
                          ) : null}
                          <text
                            y={node.radius + 14}
                            textAnchor="middle"
                            fill={isSelected ? "#ffffff" : "rgba(255,255,255,0.82)"}
                            fontSize="10.5"
                            fontWeight={isSelected ? "600" : "500"}
                          >
                            {shortLabel}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                </svg>

                {/* Floating Bottom-Left Mini-Map */}
                <div className="hidden sm:block absolute bottom-12 left-3.5 w-[148px] h-[94px] rounded-2xl border border-white/[0.1] bg-[#0b0d12]/85 backdrop-blur-xl p-1.5 shadow-xl pointer-events-none">
                  <svg viewBox="0 0 1000 640" className="w-full h-full">
                    {filteredEdges.map((edge) => {
                      const a = nodeById.get(edge.from);
                      const b = nodeById.get(edge.to);
                      if (!a || !b) return null;
                      return (
                        <line
                          key={`mm-${edge.id}`}
                          x1={a.x}
                          y1={a.y}
                          x2={b.x}
                          y2={b.y}
                          stroke="rgba(255,255,255,0.16)"
                          strokeWidth="6"
                        />
                      );
                    })}
                    {positionedNodes.map((n) => (
                      <circle
                        key={`mmn-${n.id}`}
                        cx={n.x}
                        cy={n.y}
                        r={selectedNodeId === n.id ? 26 : 16}
                        fill={
                          selectedNodeId === n.id
                            ? "#ffffff"
                            : STATUS_STYLE[n.status].stroke
                        }
                      />
                    ))}
                  </svg>
                </div>
              </>
            )}

            {/* Legend */}
            <div className="border-t border-white/[0.06] bg-black/40 px-4 py-2.5 flex flex-wrap items-center gap-4 text-[11px] text-white/60">
              {mode !== "critical_path" ? (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                    Mastered
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
                    Decaying
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
                    Weak / Missed
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-sky-400" />
                    Flo Note
                  </span>
                </>
              ) : (
                <>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-orange-400" />
                    Bottleneck
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
                    Milestone
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                    Completed
                  </span>
                </>
              )}
              <span className="ml-auto text-white/35 hidden sm:inline">
                Scroll to zoom · Hover for 1-hop Focus Halo · Drag nodes
              </span>
            </div>
          </div>

          {/* Right Inspector Panel */}
          <aside className="lg:col-span-4 rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-5 sm:p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] flex flex-col justify-between gap-5">
            {mode === "blast_radius" && blastAnalysis && !selectedNode ? (
              <div className="space-y-4">
                <div className="border-b border-white/[0.07] pb-3 space-y-1">
                  <div className="text-[10.5px] font-mono uppercase tracking-[0.14em] text-rose-300">
                    Highest-Leverage Study Order
                  </div>
                  <h3 className="text-base font-semibold text-white">
                    Impact × Weakness Ranking
                  </h3>
                  <p className="text-xs text-white/50">
                    Fix these upstream concepts first to unlock the biggest score jump on your target.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {blastAnalysis.topLeverageFixes.length === 0 ? (
                    <p className="text-xs text-white/50">
                      All upstream prerequisites for this target look solid!
                    </p>
                  ) : (
                    blastAnalysis.topLeverageFixes.map((fix, idx) => {
                      const fixNode = nodeById.get(fix.nodeId);
                      return (
                        <div
                          key={fix.nodeId}
                          className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white truncate">
                                {idx + 1}. {renderStudyTitle(fix.label)}
                              </div>
                              <div className="text-[11px] text-white/50">
                                {fix.reason}
                              </div>
                            </div>
                            <span className="font-mono tabular-nums text-[11px] font-semibold text-rose-300 shrink-0">
                              {fix.retentionPct}%
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            {fixNode?.courseId && (
                              <button
                                type="button"
                                onClick={() =>
                                  onJumpToStudy({
                                    courseId: fixNode.courseId!,
                                    subtopicId: fixNode.subtopicId,
                                    mode: "learn",
                                    nonce: Date.now(),
                                  })
                                }
                                className="inline-flex items-center gap-1 rounded-lg bg-primary px-2.5 py-1 text-[11px] font-semibold text-black hover:brightness-110"
                              >
                                <Zap className="w-3 h-3" />
                                <span>Drill Now</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onScheduleBlock(
                                  `Blast Fix: ${fix.label}`,
                                  20,
                                  fixNode?.taskId
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1 text-[11px] text-white/80"
                            >
                              <CalendarPlus className="w-3 h-3 text-primary" />
                              <span>+20m My Day</span>
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            ) : !selectedNode ? (
              <div className="my-auto text-center py-10 space-y-3">
                <Target className="w-8 h-8 text-primary/70 mx-auto" />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-white">
                    Click any node to take action
                  </h3>
                  <p className="text-xs text-white/50 leading-relaxed">
                    Hover any node for an Obsidian-style 1-hop Focus Halo, or click to drill weak concepts, open task notes, or link blockers.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="space-y-2 border-b border-white/[0.07] pb-4">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider ${
                        STATUS_STYLE[selectedNode.status].text
                      }`}
                    >
                      {STATUS_STYLE[selectedNode.status].badge}
                    </span>
                    {typeof selectedNode.retentionPct === "number" && (
                      <span className="font-mono tabular-nums text-xs font-semibold text-white">
                        {selectedNode.retentionPct}% Retention
                      </span>
                    )}
                  </div>

                  <h2 className="text-base sm:text-lg font-semibold text-white leading-snug">
                    {renderStudyTitle(selectedNode.label)}
                  </h2>
                  {selectedNode.subtitle && (
                    <p className="text-xs text-white/50">
                      {renderStudyTitle(selectedNode.subtitle)}
                    </p>
                  )}
                </div>

                {selectedNode.detailText && (
                  <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3.5 text-xs text-zinc-200 leading-relaxed">
                    {selectedNode.detailText}
                  </div>
                )}

                {selectedTask &&
                  workspaceConfig.taskSnapshots?.[selectedTask.id] && (
                    <div className="rounded-2xl border border-primary/25 bg-primary/[0.06] p-3.5 space-y-2">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-primary">
                        Saved Context Snapshot
                      </div>
                      <p className="text-xs text-white/85">
                        {workspaceConfig.taskSnapshots[selectedTask.id].breadcrumb}
                      </p>
                      {onResumeSnapshot && (
                        <button
                          type="button"
                          onClick={() => onResumeSnapshot(selectedTask.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110"
                        >
                          <Play className="w-3 h-3" />
                          <span>Zero-Friction Resume</span>
                        </button>
                      )}
                    </div>
                  )}

                <div className="space-y-2">
                  {selectedNode.courseId && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToStudy({
                            courseId: selectedNode.courseId!,
                            subtopicId: selectedNode.subtopicId,
                            mode: "learn",
                            nonce: Date.now(),
                          })
                        }
                        className="w-full flex items-center justify-between rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-black hover:brightness-110 transition-all"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Zap className="w-3.5 h-3.5" />
                          <span>
                            {selectedNode.status === "weak" ||
                            selectedNode.status === "decaying"
                              ? "Drill This Concept in Flo"
                              : "Open Lesson in Flo"}
                          </span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onScheduleBlock(
                            `Review: ${selectedNode.label}`,
                            20,
                            selectedNode.taskId
                          )
                        }
                        className="w-full flex items-center justify-between rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-white transition-colors"
                      >
                        <span className="inline-flex items-center gap-2">
                          <CalendarPlus className="w-3.5 h-3.5 text-primary" />
                          <span>Add 20-min Review to My Day</span>
                        </span>
                      </button>
                    </>
                  )}

                  {selectedTask && (
                    <>
                      <button
                        type="button"
                        onClick={() => onOpenMyViewForTask(selectedTask.id)}
                        className="w-full flex items-center justify-between rounded-xl bg-primary px-4 py-2.5 text-xs font-semibold text-black hover:brightness-110 transition-all"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Snowflake className="w-3.5 h-3.5" />
                          <span>Focus in My View (Ice Timer)</span>
                        </span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenTaskNote(selectedTask.id)}
                        className="w-full flex items-center justify-between rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-white transition-colors"
                      >
                        <span className="inline-flex items-center gap-2">
                          <FileText className="w-3.5 h-3.5 text-sky-300" />
                          <span>Open Flo Task Note</span>
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onScheduleBlock(
                            selectedTask.title,
                            selectedTask.estimated_minutes || 30,
                            selectedTask.id
                          )
                        }
                        className="w-full flex items-center justify-between rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-white transition-colors"
                      >
                        <span className="inline-flex items-center gap-2">
                          <CalendarPlus className="w-3.5 h-3.5 text-primary" />
                          <span>Schedule Block in My Day</span>
                        </span>
                      </button>

                      {!isTaskDoneStatus(selectedTask) && (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdateTask(selectedTask.id, {
                              status: "Done",
                              completed_at: new Date().toISOString(),
                            });
                            onShowToast(`Completed "${selectedTask.title}"`);
                          }}
                          className="w-full flex items-center justify-between rounded-xl border border-emerald-400/30 bg-emerald-500/10 hover:bg-emerald-500/20 px-4 py-2.5 text-xs font-medium text-emerald-200 transition-colors"
                        >
                          <span className="inline-flex items-center gap-2">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Mark Complete</span>
                          </span>
                        </button>
                      )}

                      <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
                        <div className="text-[10.5px] font-mono uppercase tracking-wider text-white/45 flex items-center gap-1.5">
                          <Link2 className="w-3 h-3 text-primary" />
                          <span>Dependency Links</span>
                        </div>

                        {activeJourney && activeJourney.milestones.length > 0 && (
                          <div className="space-y-1">
                            <label className="text-[11px] text-white/55 block">
                              Links to Journey Milestone
                            </label>
                            <select
                              value={
                                typeof selectedTask.custom_properties
                                  ?.linkedMilestoneId === "string"
                                  ? selectedTask.custom_properties
                                      .linkedMilestoneId
                                  : ""
                              }
                              onChange={(e) => {
                                onUpdateTask(selectedTask.id, {
                                  custom_properties: {
                                    ...(selectedTask.custom_properties || {}),
                                    linkedMilestoneId: e.target.value || null,
                                  },
                                });
                                onShowToast("Updated milestone link");
                              }}
                              className="w-full rounded-xl border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white focus:outline-none"
                            >
                              <option value="">Auto-inferred</option>
                              {activeJourney.milestones.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.title}
                                </option>
                              ))}
                            </select>
                          </div>
                        )}

                        <div className="space-y-1">
                          <label className="text-[11px] text-white/55 block">
                            Blocked By Task
                          </label>
                          <select
                            value={
                              Array.isArray(
                                selectedTask.custom_properties?.blockedByTaskIds
                              )
                                ? String(
                                    selectedTask.custom_properties
                                      .blockedByTaskIds[0] || ""
                                  )
                                : ""
                            }
                            onChange={(e) => {
                              const val = e.target.value;
                              onUpdateTask(selectedTask.id, {
                                custom_properties: {
                                  ...(selectedTask.custom_properties || {}),
                                  blockedByTaskIds: val ? [val] : [],
                                },
                              });
                              onShowToast("Updated task dependency");
                            }}
                            className="w-full rounded-xl border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white focus:outline-none"
                          >
                            <option value="">No blocker</option>
                            {realTasks
                              .filter((other) => other.id !== selectedTask.id)
                              .map((other) => (
                                <option key={other.id} value={other.id}>
                                  {other.title}
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                    </>
                  )}

                  {selectedNode.kind === "milestone" && (
                    <button
                      type="button"
                      onClick={() => onSelectTab("journey")}
                      className="w-full flex items-center justify-between rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] px-4 py-2.5 text-xs font-medium text-white transition-colors"
                    >
                      <span className="inline-flex items-center gap-2">
                        <BookOpen className="w-3.5 h-3.5 text-primary" />
                        <span>Open in my journey</span>
                      </span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}

            <div className="border-t border-white/[0.06] pt-3 flex items-center justify-between text-[11px] text-white/40 font-mono tabular-nums">
              <span>{positionedNodes.length} nodes</span>
              <span>{filteredEdges.length} connections</span>
            </div>
          </aside>
        </div>
      </div>
    );
  }
);

KiteGraphView.displayName = "KiteGraphView";

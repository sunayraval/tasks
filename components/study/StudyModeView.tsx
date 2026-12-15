"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import {
  AIProvider,
  DEFAULT_NVIDIA_MODEL,
  NVIDIA_MODEL_OPTIONS,
  SavedStudyCourse,
  StudyAcademicLevel,
  StudyAdaptiveQuizQuestion,
  StudyAttachment,
  StudyAudioBrief,
  StudyCheckpoint,
  StudyCourseStats,
  StudyCramSheet,
  StudyDrillQuestion,
  StudyFlashcard,
  StudyLessonTurn,
  StudyMCQOption,
  StudyMistakeEntry,
  StudySessionState,
  StudySyllabus,
  StudyWorkspaceMode,
  TaskItem,
  UserProfile,
  WorkspaceConfig,
  computeMasteryAnalytics,
  computeSyllabusProgress,
  interleaveKhanAcademyNodes,
  normalizeSyllabusStates,
} from "@/types/taskit";
import type {
  QueuedStudyJump,
  StudyContentDensity,
  StudyLanguageStyle,
  StudyLessonGranularity,
} from "@/types/study";
import { StudyObsidianSyncModal } from "@/components/study/StudyObsidianSyncModal";
import { isTaskDoneStatus } from "@/utils/myDayUtils";
import { StudySyllabusSidebar } from "@/components/study/StudySyllabusSidebar";
import {
  StudyMarkdown,
  renderStudyInline,
  renderStudyTitle,
} from "@/components/study/StudyMarkdown";
import { StudyVisualRenderer } from "@/components/study/StudyVisualRenderer";
import { StudyMistakeVault } from "@/components/study/StudyMistakeVault";
import { StudyNotesPanel } from "@/components/study/StudyNotesPanel";
import { StudyCommonsDiagramCard } from "@/components/study/StudyCommonsDiagramCard";
import { StudyCheckpointCard } from "@/components/study/StudyCheckpointCard";
import { StudyAdaptiveQuizCard } from "@/components/study/StudyAdaptiveQuizCard";
import { StudyCramView } from "@/components/study/StudyCramView";
import { StudyFlashcardsView } from "@/components/study/StudyFlashcardsView";
import { StudyPracticeDrillView } from "@/components/study/StudyPracticeDrillView";
import { StudyFeynmanView } from "@/components/study/StudyFeynmanView";
import { StudyVoiceQuizView } from "@/components/study/StudyVoiceQuizView";
import { StudyDiagnosticCard } from "@/components/study/StudyDiagnosticCard";
import { StudyHighlightPopover } from "@/components/study/StudyHighlightPopover";
import { StudyProblemSolverView } from "@/components/study/StudyProblemSolverView";
import { StudyChatView } from "@/components/study/StudyChatView";
import { StudyMockExamView } from "@/components/study/StudyMockExamView";
import { StudyMistakeNotebookView } from "@/components/study/StudyMistakeNotebookView";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Brain,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Cpu,
  Crown,
  Eye,
  FastForward,
  FileText,
  FileUp,
  Flame,
  FolderSync,
  GraduationCap,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Loader2,
  ChevronLeft,
  ChevronRight,
  Menu,
  MessageSquare,
  Mic,
  RotateCcw,
  RotateCw,
  Send,
  SlidersHorizontal,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  X,
  Zap,
} from "lucide-react";

const LOCAL_STUDY_SESSION_KEY = "flo_study_session_v1";

function makeLocalId(prefix = "id"): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const QUICK_TOPICS = [
  {
    label: "Limits & Derivatives",
    prompt:
      "Calculus: Limit notation and graphical interpretation, one-sided limits, algebraic limit evaluation (factoring & conjugates), continuity, and the derivative power rule",
  },
  {
    label: "Cellular respiration",
    prompt:
      "Cellular Respiration: Glycolysis, pyruvate oxidation, Citric Acid (Krebs) cycle, electron transport chain, and chemiosmosis",
  },
  {
    label: "Microeconomics",
    prompt:
      "Principles of Microeconomics: Supply and demand equilibrium, price elasticity, consumer & producer surplus, and market structures",
  },
  {
    label: "Organic chemistry",
    prompt:
      "Organic Chemistry: Functional groups, hybridization, stereochemistry, and SN1/SN2 substitution mechanisms",
  },
];

function stripHtmlForStudy(raw: string): string {
  return (raw || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractLiveLessonStreamPreview(rawText: string): string {
  const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const lessonStart = cleaned.search(/<LESSON>/i);
  if (lessonStart === -1) return "";
  let body = cleaned.slice(lessonStart + "<LESSON>".length);
  const lessonEnd = body.search(/<\/LESSON>|<WORKED_STEPS>|<TAKEAWAYS>|<VISUAL|<CHECKPOINT>/i);
  if (lessonEnd !== -1) {
    body = body.slice(0, lessonEnd);
  }
  return body.trim();
}

const ACADEMIC_LEVELS: StudyAcademicLevel[] = [
  "College level",
  "High School / AP",
  "Graduate level",
  "Beginner friendly",
];

interface StudyModeViewProps {
  profile: UserProfile;
  workspaceConfig: WorkspaceConfig;
  hasApiKey: boolean;
  effectiveApiKey: string;
  tasks?: TaskItem[];
  queuedStudyTask?: TaskItem | null;
  onConsumeQueuedStudyTask?: () => void;
  queuedStudyJump?: QueuedStudyJump | null;
  onConsumeQueuedStudyJump?: () => void;
  onScheduleStudyBlock?: (
    title: string,
    durationMinutes?: number,
    taskId?: string
  ) => void;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onOpenApiKeySetup: () => void;
  onShowToast: (msg: string) => void;
}

export const StudyModeView: React.FC<StudyModeViewProps> = ({
  profile,
  workspaceConfig,
  hasApiKey,
  effectiveApiKey,
  tasks = [],
  queuedStudyTask,
  onConsumeQueuedStudyTask,
  queuedStudyJump,
  onConsumeQueuedStudyJump,
  onScheduleStudyBlock,
  onUpdateWorkspaceConfig,
  onOpenApiKeySetup,
  onShowToast,
}) => {
  const [floSubView, setFloSubView] = useState<"home" | "lesson">("home");
  const [homeSection, setHomeSection] = useState<"courses" | "chat" | "solver">(
    "courses"
  );
  const [workspaceMode, setWorkspaceMode] =
    useState<StudyWorkspaceMode>("learn");
  const [topicInput, setTopicInput] = useState<string>("");
  const [academicLevel, setAcademicLevel] =
    useState<StudyAcademicLevel>("College level");
  const [lessonGranularity, setLessonGranularity] =
    useState<StudyLessonGranularity>("standard");
  const [contentDensity, setContentDensity] =
    useState<StudyContentDensity>("medium");
  const [languageStyle, setLanguageStyle] =
    useState<StudyLanguageStyle>("default");
  const [customizeOpen, setCustomizeOpen] = useState<boolean>(false);
  const [lessonStyleOpen, setLessonStyleOpen] = useState<boolean>(false);
  const [obsidianSyncOpen, setObsidianSyncOpen] = useState<boolean>(false);
  const [notesPanelOpen, setNotesPanelOpen] = useState<boolean>(false);
  const [syllabusCollapsed, setSyllabusCollapsed] = useState<boolean>(false);
  const [attachments, setAttachments] = useState<StudyAttachment[]>([]);
  const [isDraggingFiles, setIsDraggingFiles] = useState<boolean>(false);
  const [streamingLessonText, setStreamingLessonText] = useState<string>("");
  const [revealedWorkedSteps, setRevealedWorkedSteps] = useState<number>(0);
  const [activeRecallBlur, setActiveRecallBlur] = useState<boolean>(false);
  const [commonsDiagramOpen, setCommonsDiagramOpen] = useState<boolean>(false);
  const [studentStepDraft, setStudentStepDraft] = useState<string>("");
  const [checkingStep, setCheckingStep] = useState<boolean>(false);
  const [stepCheckFeedback, setStepCheckFeedback] = useState<{
    status: "correct" | "nudge";
    feedback: string;
  } | null>(null);
  const [showDiagnostic, setShowDiagnostic] = useState<boolean>(false);
  const [isLaunchingLab, setIsLaunchingLab] = useState<boolean>(false);
  const [editingExamDate, setEditingExamDate] = useState<boolean>(false);
  const [showAllStudyTasks, setShowAllStudyTasks] = useState<boolean>(false);

  const [syllabus, setSyllabus] = useState<StudySyllabus | null>(null);
  const [turns, setTurns] = useState<StudyLessonTurn[]>([]);
  const [sessionStarted, setSessionStarted] = useState<boolean>(false);
  const [savedCourses, setSavedCourses] = useState<SavedStudyCourse[]>([]);

  const [isGeneratingSyllabus, setIsGeneratingSyllabus] =
    useState<boolean>(false);
  const [isTutorThinking, setIsTutorThinking] = useState<boolean>(false);
  const [lastTutorError, setLastTutorError] = useState<string | null>(null);
  const [chatInput, setChatInput] = useState<string>("");
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState<boolean>(false);
  const [modelDropdownOpen, setModelDropdownOpen] = useState<boolean>(false);
  const [priorTopicsOpen, setPriorTopicsOpen] = useState<boolean>(false);
  const [geminiTier, setGeminiTier] = useState<"lite" | "flash" | "pro">(
    workspaceConfig.geminiModel || "flash"
  );

  const hydratedRef = useRef<boolean>(false);
  const streamEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const lastTurnParamsRef = useRef<{
    currentSyllabus: StudySyllabus;
    actionType:
      | "start_or_continue"
      | "answer_checkpoint"
      | "chat_message"
      | "remediate";
    userMessage?: string;
    targetSubtopicId?: string;
    checkpointSubmission?: {
      checkpointId: string;
      subtopicId: string;
      questionType: "mcq" | "short_answer";
      question: string;
      selectedOptionId?: string;
      selectedOptionText?: string;
      isMcqCorrect?: boolean;
      shortAnswerText?: string;
    };
  } | null>(null);

  const activeProvider: AIProvider = workspaceConfig.aiProvider || "nvidia";
  const activeNvidiaModel =
    NVIDIA_MODEL_OPTIONS.find((m) => m.id === workspaceConfig.nvidiaModel)
      ?.id || DEFAULT_NVIDIA_MODEL;
  const activeModelMeta =
    NVIDIA_MODEL_OPTIONS.find((m) => m.id === activeNvidiaModel) ||
    NVIDIA_MODEL_OPTIONS[0];

  const activeModelLabel =
    activeProvider === "nvidia"
      ? activeModelMeta.shortName
      : geminiTier === "pro"
      ? "Gemini 2.5 Pro"
      : geminiTier === "lite"
      ? "Gemini 2.5 Flash-Lite"
      : "Gemini 2.5 Flash";

  // 1. Hydrate & Merge from both WorkspaceConfig (Supabase) and localStorage
  useEffect(() => {
    const mergeCourses = (
      a: SavedStudyCourse[],
      b: SavedStudyCourse[]
    ): SavedStudyCourse[] => {
      const map = new Map<string, SavedStudyCourse>();
      for (const item of [...a, ...b]) {
        if (!item?.id || !item?.syllabus) continue;
        const existing = map.get(item.id);
        if (
          !existing ||
          new Date(item.updatedAt || 0).getTime() >=
            new Date(existing.updatedAt || 0).getTime()
        ) {
          map.set(item.id, item);
        }
      }
      return Array.from(map.values())
        .sort(
          (x, y) =>
            new Date(y.updatedAt || 0).getTime() -
            new Date(x.updatedAt || 0).getTime()
        )
        .slice(0, 15);
    };

    let localParsed: StudySessionState | null = null;
    if (typeof window !== "undefined") {
      try {
        const raw = localStorage.getItem(LOCAL_STUDY_SESSION_KEY);
        if (raw) {
          localParsed = JSON.parse(raw) as StudySessionState;
        }
      } catch {}
    }

    const remoteSession = workspaceConfig.studySession || null;
    const remoteCourses: SavedStudyCourse[] = Array.isArray(
      remoteSession?.savedCourses
    )
      ? remoteSession!.savedCourses!
      : remoteSession?.syllabus
      ? [
          {
            id: remoteSession.syllabus.id,
            syllabus: remoteSession.syllabus,
            turns: remoteSession.turns || [],
            sessionStarted: Boolean(remoteSession.sessionStarted),
            updatedAt: remoteSession.updatedAt || new Date().toISOString(),
          },
        ]
      : [];

    const localCourses: SavedStudyCourse[] = Array.isArray(
      localParsed?.savedCourses
    )
      ? localParsed!.savedCourses!
      : localParsed?.syllabus
      ? [
          {
            id: localParsed.syllabus.id,
            syllabus: localParsed.syllabus,
            turns: localParsed.turns || [],
            sessionStarted: Boolean(localParsed.sessionStarted),
            updatedAt: localParsed.updatedAt || new Date().toISOString(),
          },
        ]
      : [];

    const merged = mergeCourses(localCourses, remoteCourses);
    if (merged.length > 0) {
      setSavedCourses((prev) => mergeCourses(prev, merged));
    }

    if (!hydratedRef.current) {
      hydratedRef.current = true;
      const initialActive = remoteSession?.syllabus
        ? remoteSession
        : localParsed;
      if (initialActive?.syllabus) {
        setSyllabus(initialActive.syllabus);
        setTurns(initialActive.turns || []);
        setSessionStarted(Boolean(initialActive.sessionStarted));
      }
    }
  }, [workspaceConfig.studySession]);

  // 2. Persist state
  const persistSession = useCallback(
    (
      nextSyllabus: StudySyllabus | null,
      nextTurns: StudyLessonTurn[],
      nextStarted: boolean,
      overrideCourses?: SavedStudyCourse[]
    ) => {
      const nowISO = new Date().toISOString();
      let updatedCourses = overrideCourses
        ? [...overrideCourses]
        : [...savedCourses];

      if (nextSyllabus) {
        const entry: SavedStudyCourse = {
          id: nextSyllabus.id,
          syllabus: nextSyllabus,
          turns: nextTurns.slice(-25),
          sessionStarted: nextStarted,
          updatedAt: nowISO,
        };
        const existingIdx = updatedCourses.findIndex(
          (c) => c.id === nextSyllabus.id
        );
        if (existingIdx !== -1) {
          updatedCourses[existingIdx] = entry;
        } else {
          updatedCourses = [entry, ...updatedCourses].slice(0, 9);
        }
        setSavedCourses(updatedCourses);
      }

      const stateToSave: StudySessionState = {
        syllabus: nextSyllabus,
        turns: nextTurns.slice(-25),
        sessionStarted: nextStarted,
        savedCourses: updatedCourses,
        updatedAt: nowISO,
      };

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(
            LOCAL_STUDY_SESSION_KEY,
            JSON.stringify(stateToSave)
          );
        } catch {}
      }

      onUpdateWorkspaceConfig({
        studySession: stateToSave,
      });
    },
    [savedCourses, onUpdateWorkspaceConfig]
  );

  const progress = computeSyllabusProgress(syllabus);
  const masteryAnalytics = computeMasteryAnalytics(syllabus);

  // ===========================================================================
  // Core AI Tutor Turn Request
  // ===========================================================================
  const requestTutorTurn = useCallback(
    async (params: {
      currentSyllabus: StudySyllabus;
      actionType:
        | "start_or_continue"
        | "answer_checkpoint"
        | "chat_message"
        | "remediate";
      userMessage?: string;
      targetSubtopicId?: string;
      checkpointSubmission?: {
        checkpointId: string;
        subtopicId: string;
        questionType: "mcq" | "short_answer";
        question: string;
        selectedOptionId?: string;
        selectedOptionText?: string;
        isMcqCorrect?: boolean;
        shortAnswerText?: string;
      };
      appendUserBubble?: boolean;
      overrideProvider?: AIProvider;
      overrideNvidiaModel?: string;
      overrideGeminiTier?: "lite" | "flash" | "pro";
      baseTurns?: StudyLessonTurn[];
    }) => {
      const {
        currentSyllabus,
        actionType,
        userMessage,
        targetSubtopicId,
        checkpointSubmission,
        appendUserBubble,
        overrideProvider,
        overrideNvidiaModel,
        overrideGeminiTier,
        baseTurns,
      } = params;

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      lastTurnParamsRef.current = {
        currentSyllabus,
        actionType,
        userMessage,
        targetSubtopicId,
        checkpointSubmission,
      };

      setIsTutorThinking(true);
      setLastTutorError(null);
      setStreamingLessonText("");
      setRevealedWorkedSteps(0);

      let updatedTurns = baseTurns !== undefined ? [...baseTurns] : [...turns];
      if (appendUserBubble && userMessage?.trim()) {
        const userTurn: StudyLessonTurn = {
          id: makeLocalId("u"),
          role: "user",
          timestamp: new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          }),
          content: userMessage.trim(),
        };
        updatedTurns = [...updatedTurns, userTurn];
        setTurns(updatedTurns);
      }

      try {
        const providerToUse = overrideProvider || activeProvider;
        const nvidiaModelToUse = overrideNvidiaModel || activeNvidiaModel;
        const geminiModelToUse = overrideGeminiTier || geminiTier;

        const res = await fetch("/api/study", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            mode: "tutor_turn",
            stream: true,
            syllabus: currentSyllabus,
            attachments,
            actionType,
            userMessage,
            targetSubtopicId,
            checkpointSubmission,
            contentDensity,
            languageStyle,
            tone: profile.ai_tone,
            aiProvider: providerToUse,
            nvidiaModel: nvidiaModelToUse,
            geminiModel: geminiModelToUse,
            workspaceConfig: {
              ...workspaceConfig,
              aiProvider: providerToUse,
              nvidiaModel: nvidiaModelToUse,
            },
            customApiKey: effectiveApiKey,
          }),
        });

        const contentType = res.headers.get("content-type") || "";
        let data: {
          syllabus?: StudySyllabus;
          turn?: StudyLessonTurn;
          error?: string;
          message?: string;
        } = {};

        if (res.body && contentType.includes("ndjson")) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          let rawAcc = "";

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split("\n");
            buffer = lines.pop() || "";
            for (const rawLine of lines) {
              const trimmed = rawLine.trim();
              if (!trimmed) continue;
              try {
                const evt = JSON.parse(trimmed);
                if (evt.type === "delta" && typeof evt.text === "string") {
                  rawAcc += evt.text;
                  const preview = extractLiveLessonStreamPreview(rawAcc);
                  if (preview) {
                    setStreamingLessonText(preview);
                  }
                } else if (evt.type === "done") {
                  data = { syllabus: evt.syllabus, turn: evt.turn };
                } else if (evt.type === "error") {
                  data = { error: evt.message, message: evt.message };
                }
              } catch {}
            }
          }
        } else {
          data = await res.json();
        }

        if (!data.turn) {
          const errMsg =
            data.message ||
            data.error ||
            "Could not load lesson. Try switching models in the top right.";
          setLastTutorError(errMsg);
          return;
        }

        let returnedSyllabus: StudySyllabus =
          data.syllabus || currentSyllabus;
        const assistantTurn: StudyLessonTurn = data.turn;

        if (
          actionType === "answer_checkpoint" &&
          checkpointSubmission &&
          assistantTurn.evaluationResult
        ) {
          if (assistantTurn.evaluationResult.passed) {
            const nowIso = new Date().toISOString();
            returnedSyllabus = {
              ...returnedSyllabus,
              modules: returnedSyllabus.modules.map((m) => ({
                ...m,
                subtopics: m.subtopics.map((s) =>
                  s.id === checkpointSubmission.subtopicId
                    ? {
                        ...s,
                        lastReviewedAt: nowIso,
                        reviewCount: (s.reviewCount || 0) + 1,
                      }
                    : s
                ),
              })),
            };
          }
          updatedTurns = updatedTurns.map((t) => {
            if (
              t.checkpoint &&
              t.checkpoint.id === checkpointSubmission.checkpointId
            ) {
              return {
                ...t,
                checkpoint: {
                  ...t.checkpoint,
                  userShortAnswer: checkpointSubmission.shortAnswerText || "",
                  isAnswered: true,
                  isCorrect: assistantTurn.evaluationResult?.passed ?? false,
                  aiFeedback: assistantTurn.evaluationResult?.feedback || null,
                },
              };
            }
            return t;
          });
        }

        const finalTurns = [...updatedTurns, assistantTurn];
        setSyllabus(returnedSyllabus);
        setTurns(finalTurns);
        setSessionStarted(true);
        persistSession(returnedSyllabus, finalTurns, true);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === "AbortError") {
          return;
        }
        setLastTutorError(
          "Model timed out. Pick another model from the selector to retry immediately."
        );
      } finally {
        if (abortControllerRef.current === controller) {
          setIsTutorThinking(false);
          setStreamingLessonText("");
        }
      }
    },
    [
      turns,
      attachments,
      activeProvider,
      activeNvidiaModel,
      geminiTier,
      profile.ai_tone,
      workspaceConfig,
      effectiveApiKey,
      persistSession,
    ]
  );

  // Switch model and automatically retry if currently loading or errored
  const handleSelectModel = (
    provider: AIProvider,
    nvidiaModelId?: string,
    gemTier?: "lite" | "flash" | "pro",
    retryNow = false
  ) => {
    const nextNvidia = nvidiaModelId || activeNvidiaModel;
    const nextGem = gemTier || geminiTier;
    if (gemTier) setGeminiTier(gemTier);

    onUpdateWorkspaceConfig({
      aiProvider: provider,
      nvidiaModel: nextNvidia,
      ...(gemTier ? { geminiModel: gemTier } : {}),
    });
    setModelDropdownOpen(false);

    const label =
      provider === "nvidia"
        ? NVIDIA_MODEL_OPTIONS.find((m) => m.id === nextNvidia)?.shortName ||
          nextNvidia
        : nextGem === "pro"
        ? "Gemini 2.5 Pro"
        : nextGem === "lite"
        ? "Gemini 2.5 Flash-Lite"
        : "Gemini 2.5 Flash";

    onShowToast(`Model set to ${label}`);

    if ((isTutorThinking || retryNow || lastTutorError) && syllabus) {
      const retryParams = lastTurnParamsRef.current || {
        currentSyllabus: syllabus,
        actionType: "start_or_continue" as const,
      };
      requestTutorTurn({
        ...retryParams,
        overrideProvider: provider,
        overrideNvidiaModel: nextNvidia,
        overrideGeminiTier: nextGem,
        appendUserBubble: false,
      });
    }
  };

  const handleUploadFiles = (files: FileList | File[]) => {
    const list = Array.from(files);
    if (list.length === 0) return;

    list.slice(0, 4).forEach((file) => {
      if (file.size > 10 * 1024 * 1024) {
        onShowToast(`${file.name} exceeds 10MB limit.`);
        return;
      }
      const isTextLike =
        file.type.startsWith("text/") ||
        /\.(txt|md|csv|json)$/i.test(file.name);

      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        if (isTextLike) {
          setAttachments((prev) => [
            ...prev.slice(0, 3),
            {
              id: makeLocalId("att"),
              name: file.name,
              mimeType: file.type || "text/plain",
              textContent: result.slice(0, 12000),
              sizeBytes: file.size,
            },
          ]);
        } else {
          const base64 = result.includes(",") ? result.split(",")[1] : result;
          setAttachments((prev) => [
            ...prev.slice(0, 3),
            {
              id: makeLocalId("att"),
              name: file.name,
              mimeType: file.type || "application/pdf",
              base64Data: base64,
              sizeBytes: file.size,
            },
          ]);
        }
      };
      if (isTextLike) {
        reader.readAsText(file);
      } else {
        reader.readAsDataURL(file);
      }
    });
  };

  // ===========================================================================
  // Generate Syllabus & Start Learning
  // ===========================================================================
  const handleGenerateSyllabus = async (
    overrideTopic?: string,
    meta?: {
      sourceTaskId?: string;
      courseCode?: string | null;
      dueDate?: string | null;
      referenceNotes?: string;
    }
  ) => {
    const query = (overrideTopic ?? topicInput).trim();
    if ((!query && attachments.length === 0) || isGeneratingSyllabus) return;

    setIsGeneratingSyllabus(true);
    setLastTutorError(null);
    setShowDiagnostic(false);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_syllabus",
          topicInput: query,
          academicLevel,
          lessonGranularity,
          contentDensity,
          languageStyle,
          attachments,
          sourceTaskId: meta?.sourceTaskId,
          courseCode: meta?.courseCode,
          dueDate: meta?.dueDate,
          referenceNotes: meta?.referenceNotes,
          tone: profile.ai_tone,
          aiProvider: activeProvider,
          nvidiaModel: activeNvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.syllabus) {
        onShowToast(data.error || "Could not generate syllabus.");
        return;
      }

      const generatedSyllabus: StudySyllabus = data.syllabus;
      setSyllabus(generatedSyllabus);
      setTurns([]);
      setSessionStarted(true);
      setWorkspaceMode("learn");
      setFloSubView("lesson");
      setTopicInput("");
      persistSession(generatedSyllabus, [], true);
      setIsGeneratingSyllabus(false);

      await requestTutorTurn({
        currentSyllabus: generatedSyllabus,
        actionType: "start_or_continue",
        baseTurns: [],
      });
    } catch {
      onShowToast("Failed to generate syllabus.");
    } finally {
      setIsGeneratingSyllabus(false);
    }
  };

  const handleStudyFromTask = useCallback(
    (task: TaskItem) => {
      const existingCourse = savedCourses.find(
        (c) => c.syllabus.sourceTaskId === task.id
      );
      if (existingCourse) {
        setSyllabus(existingCourse.syllabus);
        setTurns(existingCourse.turns || []);
        setSessionStarted(true);
        setWorkspaceMode("learn");
        setFloSubView("lesson");
        if (!existingCourse.turns || existingCourse.turns.length === 0) {
          requestTutorTurn({
            currentSyllabus: existingCourse.syllabus,
            actionType: "start_or_continue",
            baseTurns: [],
          });
        }
        return;
      }

      const subtasksText = (task.subtasks || [])
        .map((st) => `- ${st.title}${st.completed ? " (done)" : ""}`)
        .join("\n");
      const contentText = stripHtmlForStudy(task.content || "");
      const rubricNote =
        typeof task.custom_properties?.canvasRubric === "string" &&
        task.custom_properties.canvasRubric.trim()
          ? `Grading Rubric: ${task.custom_properties.canvasRubric}`
          : "";
      const combinedNotes = [
        task.canvas_course_code ? `Course: ${task.canvas_course_code}` : "",
        task.due_date ? `Due: ${task.due_date.slice(0, 10)}` : "",
        rubricNote,
        task.notes ? `Task Notes: ${task.notes}` : "",
        subtasksText ? `Subtasks:\n${subtasksText}` : "",
        contentText ? `Details:\n${contentText}` : "",
      ]
        .filter(Boolean)
        .join("\n");

      const promptTitle = task.canvas_course_code
        ? `${task.canvas_course_code}: ${task.title}`
        : task.title;

      handleGenerateSyllabus(promptTitle, {
        sourceTaskId: task.id,
        courseCode: task.canvas_course_code,
        dueDate: task.due_date,
        referenceNotes: combinedNotes,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [savedCourses]
  );

  useEffect(() => {
    if (queuedStudyTask) {
      handleStudyFromTask(queuedStudyTask);
      onConsumeQueuedStudyTask?.();
    }
  }, [queuedStudyTask, handleStudyFromTask, onConsumeQueuedStudyTask]);

  useEffect(() => {
    if (!queuedStudyJump) return;
    const matchCourse =
      savedCourses.find((c) => c.id === queuedStudyJump.courseId) ||
      (syllabus?.id === queuedStudyJump.courseId
        ? {
            id: syllabus.id,
            syllabus,
            turns,
            sessionStarted,
            updatedAt: syllabus.updatedAt,
          }
        : null);

    if (matchCourse) {
      let targetSyl = matchCourse.syllabus;
      const targetSubId = queuedStudyJump.subtopicId;
      if (targetSubId) {
        const reopened: StudySyllabus = {
          ...targetSyl,
          modules: targetSyl.modules.map((m) => ({
            ...m,
            subtopics: m.subtopics.map((s) => {
              if (s.id === targetSubId) return { ...s, state: "in_progress" };
              if (s.state === "in_progress") return { ...s, state: "locked" };
              return s;
            }),
          })),
        };
        targetSyl = normalizeSyllabusStates(reopened, targetSubId);
      }

      const targetSubNode = targetSubId
        ? targetSyl.modules.flatMap((m) => m.subtopics).find((s) => s.id === targetSubId)
        : null;
      const isQuizTarget =
        targetSubNode?.nodeType === "quiz" ||
        targetSubNode?.nodeType === "unit_test";

      setSyllabus(targetSyl);
      setTurns(matchCourse.turns || []);
      setSessionStarted(true);
      setWorkspaceMode(queuedStudyJump.mode || "learn");
      setFloSubView("lesson");
      persistSession(targetSyl, matchCourse.turns || [], true);

      if (targetSubId && !isQuizTarget && (!queuedStudyJump.mode || queuedStudyJump.mode === "learn")) {
        const hasTurn = (matchCourse.turns || []).some(
          (t) => t.role === "assistant" && t.subtopicId === targetSubId && t.content
        );
        if (!hasTurn) {
          requestTutorTurn({
            currentSyllabus: targetSyl,
            actionType: "start_or_continue",
            targetSubtopicId: targetSubId,
            baseTurns: matchCourse.turns || [],
          });
        }
      }
    }
    onConsumeQueuedStudyJump?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queuedStudyJump]);

  const studyReadyTasks = React.useMemo(() => {
    const active = tasks.filter(
      (t) => !t.custom_properties?.is_header && !isTaskDoneStatus(t)
    );
    const score = (t: TaskItem) => {
      let s = 0;
      if (t.is_canvas_assignment) s += 4;
      const typeLower = (t.type || "").toLowerCase();
      if (typeLower === "school" || typeLower === "college") s += 3;
      const hay = `${t.title} ${(t.tags || []).join(" ")}`.toLowerCase();
      if (/(exam|midterm|final|quiz|homework|lab|essay|study|project)/.test(hay)) {
        s += 2;
      }
      return s;
    };
    return [...active].sort((a, b) => score(b) - score(a)).slice(0, 6);
  }, [tasks]);

  const handleOpenSavedCourse = (course: SavedStudyCourse) => {
    setSyllabus(course.syllabus);
    setTurns(course.turns || []);
    setSessionStarted(true);
    setFloSubView("lesson");

    if (!course.turns || course.turns.length === 0) {
      requestTutorTurn({
        currentSyllabus: course.syllabus,
        actionType: "start_or_continue",
        baseTurns: [],
      });
    }
  };

  const handleDeleteSavedCourse = (courseId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const nextCourses = savedCourses.filter((c) => c.id !== courseId);
    setSavedCourses(nextCourses);
    const nextActive =
      syllabus?.id === courseId ? nextCourses[0]?.syllabus || null : syllabus;
    const nextTurns =
      syllabus?.id === courseId ? nextCourses[0]?.turns || [] : turns;
    setSyllabus(nextActive);
    setTurns(nextTurns);
    persistSession(nextActive, nextTurns, Boolean(nextActive), nextCourses);
  };

  // ===========================================================================
  // Syllabus Edits
  // ===========================================================================
  const updateSyllabusState = (
    mutator: (prev: StudySyllabus) => StudySyllabus,
    toastText?: string,
    autoTeachIfActiveChanged = false
  ) => {
    if (!syllabus) return;
    const prevActiveId = computeSyllabusProgress(syllabus).activeSubtopic?.id;
    const rawNext = mutator(syllabus);
    const normalized = normalizeSyllabusStates(rawNext);
    const nextProgress = computeSyllabusProgress(normalized);

    setSyllabus(normalized);
    persistSession(normalized, turns, sessionStarted);
    if (toastText) onShowToast(toastText);

    if (
      autoTeachIfActiveChanged &&
      sessionStarted &&
      nextProgress.activeSubtopic &&
      nextProgress.activeSubtopic.id !== prevActiveId
    ) {
      requestTutorTurn({
        currentSyllabus: normalized,
        actionType: "start_or_continue",
        targetSubtopicId: nextProgress.activeSubtopic.id,
      });
    }
  };

  const handleToggleSkipKnown = (subtopicId: string) => {
    if (!syllabus) return;
    const prevActiveId = computeSyllabusProgress(syllabus).activeSubtopic?.id;
    let markedKnown = false;

    const updated: StudySyllabus = {
      ...syllabus,
      modules: syllabus.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) => {
          if (s.id !== subtopicId) return s;
          if (s.state === "skipped_known") {
            return { ...s, state: "locked" };
          }
          markedKnown = true;
          return { ...s, state: "skipped_known" };
        }),
      })),
    };

    const normalized = normalizeSyllabusStates(updated);
    const nextProgress = computeSyllabusProgress(normalized);
    setSyllabus(normalized);
    persistSession(normalized, turns, sessionStarted);

    if (
      markedKnown &&
      sessionStarted &&
      subtopicId === prevActiveId &&
      nextProgress.activeSubtopic
    ) {
      const nextIsQuiz =
        nextProgress.activeSubtopic.nodeType === "quiz" ||
        nextProgress.activeSubtopic.nodeType === "unit_test";
      if (!nextIsQuiz) {
        requestTutorTurn({
          currentSyllabus: normalized,
          actionType: "start_or_continue",
          targetSubtopicId: nextProgress.activeSubtopic.id,
        });
      }
    }
  };

  const handleSelectActiveSubtopic = (subtopicId: string) => {
    if (!syllabus) return;
    const targetNode = syllabus.modules
      .flatMap((m) => m.subtopics)
      .find((s) => s.id === subtopicId);
    const isQuizTarget =
      targetNode?.nodeType === "quiz" || targetNode?.nodeType === "unit_test";

    const reopened: StudySyllabus = {
      ...syllabus,
      modules: syllabus.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) => {
          if (s.id === subtopicId) return { ...s, state: "in_progress" };
          if (s.state === "in_progress") return { ...s, state: "locked" };
          return s;
        }),
      })),
    };
    const normalized = normalizeSyllabusStates(reopened, subtopicId);
    setSyllabus(normalized);
    setSessionStarted(true);
    setWorkspaceMode("learn");
    setMobileDrawerOpen(false);
    persistSession(normalized, turns, true);

    if (!isQuizTarget) {
      const existingTurn = turns.some(
        (t) => t.role === "assistant" && t.subtopicId === subtopicId && t.content
      );
      if (!existingTurn) {
        requestTutorTurn({
          currentSyllabus: normalized,
          actionType: "start_or_continue",
          targetSubtopicId: subtopicId,
        });
      }
    }
  };

  const recordStatsOnSyllabus = (
    syl: StudySyllabus,
    isCorrect: boolean,
    extra?: {
      quizCompleted?: boolean;
      unitTestCompleted?: boolean;
      redemptionsResolved?: number;
    }
  ): StudySyllabus => {
    const prev: StudyCourseStats = syl.stats || {
      totalQuestionsAnswered: 0,
      totalCorrectAnswers: 0,
      currentStreak: 0,
      bestStreak: 0,
      quizzesCompleted: 0,
      unitTestsCompleted: 0,
      redemptionsResolved: 0,
    };
    const nextStreak = isCorrect ? prev.currentStreak + 1 : 0;
    return {
      ...syl,
      stats: {
        totalQuestionsAnswered: prev.totalQuestionsAnswered + 1,
        totalCorrectAnswers: prev.totalCorrectAnswers + (isCorrect ? 1 : 0),
        currentStreak: nextStreak,
        bestStreak: Math.max(prev.bestStreak, nextStreak),
        quizzesCompleted:
          prev.quizzesCompleted + (extra?.quizCompleted ? 1 : 0),
        unitTestsCompleted:
          prev.unitTestsCompleted + (extra?.unitTestCompleted ? 1 : 0),
        redemptionsResolved:
          prev.redemptionsResolved + (extra?.redemptionsResolved || 0),
      },
      updatedAt: new Date().toISOString(),
    };
  };

  // ===========================================================================
  // Checkpoint & Chat Handlers
  // ===========================================================================
  const handleSelectMcqOption = (
    checkpoint: StudyCheckpoint,
    option: StudyMCQOption
  ) => {
    if (!syllabus || isTutorThinking) return;

    const nextTurns = turns.map((t) => {
      if (t.checkpoint && t.checkpoint.id === checkpoint.id) {
        return {
          ...t,
          checkpoint: {
            ...t.checkpoint,
            userSelectedOptionId: option.id,
            isAnswered: true,
            isCorrect: option.isCorrect,
          },
        };
      }
      return t;
    });
    setTurns(nextTurns);

    if (option.isCorrect) {
      const nowIso = new Date().toISOString();
      const withStat = recordStatsOnSyllabus(syllabus, true);
      const updatedSyllabus = normalizeSyllabusStates({
        ...withStat,
        modules: withStat.modules.map((m) => ({
          ...m,
          subtopics: m.subtopics.map((s) =>
            s.id === checkpoint.subtopicId
              ? {
                  ...s,
                  state: "mastered",
                  needsReview: false,
                  masteryTier:
                    s.masteryTier === "mastered" ||
                    s.masteryTier === "proficient"
                      ? s.masteryTier
                      : ("familiar" as const),
                  masteryScore: Math.max(s.masteryScore || 0, 50),
                  lastReviewedAt: nowIso,
                  reviewCount: (s.reviewCount || 0) + 1,
                }
              : s
          ),
        })),
      });
      setSyllabus(updatedSyllabus);
      persistSession(updatedSyllabus, nextTurns, true);

      const nextProg = computeSyllabusProgress(updatedSyllabus);
      const nextIsQuiz =
        nextProg.activeSubtopic?.nodeType === "quiz" ||
        nextProg.activeSubtopic?.nodeType === "unit_test";
      if (nextProg.activeSubtopic && !nextProg.isComplete && !nextIsQuiz) {
        requestTutorTurn({
          currentSyllabus: updatedSyllabus,
          actionType: "start_or_continue",
          targetSubtopicId: nextProg.activeSubtopic.id,
          baseTurns: nextTurns,
        });
      }
    } else {
      const rightOpt = checkpoint.options?.find((o) => o.isCorrect);
      const mkEntry: StudyMistakeEntry = {
        id: makeLocalId("mk"),
        subtopicId: checkpoint.subtopicId,
        subtopicTitle:
          syllabus.modules
            .flatMap((m) => m.subtopics)
            .find((s) => s.id === checkpoint.subtopicId)?.title || undefined,
        source: "checkpoint",
        question: checkpoint.question,
        yourAnswer: `${option.label}. ${option.text}`,
        correctAnswer: rightOpt
          ? `${rightOpt.label}. ${rightOpt.text}`
          : "See lesson explanation",
        whyMissed: option.explanation || "Incorrect checkpoint selection.",
        createdAt: new Date().toISOString(),
      };
      const withMistake = appendMistakesToSyllabus(
        recordStatsOnSyllabus(syllabus, false),
        [mkEntry]
      );
      // Also persist into global Spaced Repetition Mistake Vault across all Flo topics
      const prevVault = workspaceConfig.studyMistakes || [];
      if (!prevVault.some((v) => v.question === mkEntry.question)) {
        const d = new Date();
        const todayStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(
          2,
          "0"
        )}-${String(d.getDate()).padStart(2, "0")}`;
        onUpdateWorkspaceConfig({
          studyMistakes: [
            {
              id: mkEntry.id,
              topic: syllabus.title,
              subtopic: mkEntry.subtopicTitle || "Concept Check",
              question: mkEntry.question,
              wrongAnswer: mkEntry.yourAnswer,
              correctAnswer: mkEntry.correctAnswer,
              explanation: mkEntry.whyMissed,
              intervalDays: 1,
              nextReviewYmd: todayStr,
              reviewCount: 0,
              createdAt: mkEntry.createdAt,
            },
            ...prevVault,
          ].slice(0, 60),
        });
      }
      const updatedSyl: StudySyllabus = {
        ...withMistake,
        modules: withMistake.modules.map((m) => ({
          ...m,
          subtopics: m.subtopics.map((s) =>
            s.id === checkpoint.subtopicId
              ? {
                  ...s,
                  needsReview: true,
                  masteryTier: "attempted" as const,
                  masteryScore: Math.max(s.masteryScore || 0, 25),
                }
              : s
          ),
        })),
      };
      setSyllabus(updatedSyl);
      persistSession(updatedSyl, nextTurns, true);
      requestTutorTurn({
        currentSyllabus: updatedSyl,
        actionType: "remediate",
        checkpointSubmission: {
          checkpointId: checkpoint.id,
          subtopicId: checkpoint.subtopicId,
          questionType: "mcq",
          question: checkpoint.question,
          selectedOptionId: option.id,
          selectedOptionText: option.text,
          isMcqCorrect: false,
        },
        baseTurns: nextTurns,
      });
    }
  };

  const handleSubmitShortAnswer = (
    checkpoint: StudyCheckpoint,
    answerText: string
  ) => {
    if (!syllabus || isTutorThinking) return;
    requestTutorTurn({
      currentSyllabus: syllabus,
      actionType: "answer_checkpoint",
      userMessage: answerText,
      checkpointSubmission: {
        checkpointId: checkpoint.id,
        subtopicId: checkpoint.subtopicId,
        questionType: "short_answer",
        question: checkpoint.question,
        shortAnswerText: answerText,
      },
      appendUserBubble: true,
    });
  };

  const handleSendChatMessage = (overrideText?: string) => {
    const text = (overrideText ?? chatInput).trim();
    if (!text || !syllabus || isTutorThinking) return;
    if (overrideText === undefined) setChatInput("");
    requestTutorTurn({
      currentSyllabus: syllabus,
      actionType: "chat_message",
      userMessage: text,
      appendUserBubble: true,
    });
  };

  const handleCheckNextWorkedStep = async (
    subtopicTitle: string,
    workedSteps: Array<{ title: string; detail: string }>
  ) => {
    const attempt = studentStepDraft.trim();
    if (!attempt || checkingStep) return;
    setCheckingStep(true);
    setStepCheckFeedback(null);
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
      };
      if (effectiveApiKey) {
        if (activeProvider === "nvidia") {
          headers["x-nvidia-api-key"] = effectiveApiKey;
        } else {
          headers["x-gemini-api-key"] = effectiveApiKey;
        }
      }
      const res = await fetch("/api/study", {
        method: "POST",
        headers,
        body: JSON.stringify({
          mode: "check_worked_step",
          subtopicTitle,
          studentStep: attempt,
          previousSteps: workedSteps.slice(0, revealedWorkedSteps),
          expectedNextStep: workedSteps[revealedWorkedSteps] || null,
          aiProvider: activeProvider,
          nvidiaModel: activeNvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig: {
            ...workspaceConfig,
            aiProvider: activeProvider,
            nvidiaModel: activeNvidiaModel,
          },
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onShowToast?.(data.error || "Could not check step right now.");
        return;
      }
      setStepCheckFeedback({
        status: data.status === "correct" ? "correct" : "nudge",
        feedback: String(data.feedback || ""),
      });
      if (data.status === "correct") {
        setStudentStepDraft("");
      }
    } catch {
      onShowToast?.("Network error checking your step.");
    } finally {
      setCheckingStep(false);
    }
  };

  // ===========================================================================
  // Clean Model Selector Dropdown
  // ===========================================================================
  const ModelSelectorDropdown = (
    <div className="relative">
      <button
        type="button"
        onClick={() => setModelDropdownOpen((v) => !v)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] px-3 py-1.5 text-xs font-semibold text-white/90 hover:border-primary/50 hover:text-white transition-all"
        title="Switch AI Model"
      >
        <Cpu className="h-3.5 w-3.5 text-primary" />
        <span className="truncate max-w-[140px]">{activeModelLabel}</span>
        <ChevronDown className="h-3 w-3 text-white/55" />
      </button>

      {modelDropdownOpen && (
        <div
          className="absolute right-0 mt-1.5 w-72 max-h-80 overflow-y-auto rounded-2xl border border-white/20 bg-[#14161c]/95 p-2 shadow-2xl z-50 space-y-1"
          onMouseLeave={() => setModelDropdownOpen(false)}
        >
          <div className="px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-white/45">
            Select AI Model
          </div>
          {NVIDIA_MODEL_OPTIONS.map((m) => {
            const isSelected =
              activeProvider === "nvidia" && activeNvidiaModel === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() =>
                  handleSelectModel("nvidia", m.id, undefined, true)
                }
                className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                  isSelected
                    ? "bg-primary/20 text-white font-bold"
                    : "text-zinc-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <div className="truncate">
                  <span>{m.name}</span>
                  <span className="ml-1.5 rounded bg-white/10 px-1.5 py-0.5 text-[9px] font-mono text-highlight">
                    {m.badge}
                  </span>
                </div>
                {isSelected && (
                  <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                )}
              </button>
            );
          })}

          <div className="border-t border-white/10 pt-1 mt-1">
            {(["lite", "flash", "pro"] as const).map((tier) => {
              const isSelected =
                activeProvider === "gemini" && geminiTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() =>
                    handleSelectModel("gemini", undefined, tier, true)
                  }
                  className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                    isSelected
                      ? "bg-primary/20 text-white font-bold"
                      : "text-zinc-300 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <span>
                    {tier === "lite"
                      ? "Gemini 2.5 Flash-Lite"
                      : tier === "flash"
                      ? "Gemini 2.5 Flash"
                      : "Gemini 2.5 Pro"}
                  </span>
                  {isSelected && (
                    <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );

  const appendMistakesToSyllabus = (
    syl: StudySyllabus,
    entries: StudyMistakeEntry[]
  ): StudySyllabus => {
    if (entries.length === 0) return syl;
    const existing = syl.mistakes || [];
    const seen = new Set(
      existing.map((e) => e.question.trim().toLowerCase())
    );
    const fresh = entries.filter(
      (e) => !seen.has(e.question.trim().toLowerCase())
    );
    const merged = [...fresh, ...existing].slice(0, 40);
    return {
      ...syl,
      mistakes: merged,
      updatedAt: new Date().toISOString(),
    };
  };

  const handleSaveCramSheet = (sheet: StudyCramSheet) => {
    if (!syllabus) return;
    const nextSyl: StudySyllabus = {
      ...syllabus,
      cramSheet: sheet,
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleSaveAudioBrief = (brief: StudyAudioBrief) => {
    if (!syllabus) return;
    const nextSyl: StudySyllabus = {
      ...syllabus,
      audioBrief: brief,
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleAddFlashcardsBatch = (newCards: StudyFlashcard[]) => {
    if (!syllabus || newCards.length === 0) return;
    const existing = syllabus.flashcards || [];
    const nextSyl: StudySyllabus = {
      ...syllabus,
      flashcards: [...newCards, ...existing],
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleUpdateFlashcards = (
    cards: StudyFlashcard[],
    impact?: { subtopicId: string; needsReview: boolean; mastered?: boolean }
  ) => {
    if (!syllabus) return;
    let nextSyl: StudySyllabus = {
      ...syllabus,
      flashcards: cards,
      updatedAt: new Date().toISOString(),
    };
    if (impact?.subtopicId) {
      nextSyl = normalizeSyllabusStates({
        ...nextSyl,
        modules: nextSyl.modules.map((m) => ({
          ...m,
          subtopics: m.subtopics.map((s) =>
            s.id === impact.subtopicId
              ? {
                  ...s,
                  needsReview: impact.needsReview,
                  ...(impact.mastered ? { state: "mastered" as const } : {}),
                }
              : s
          ),
        })),
      });
    }
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleSaveDrillQuestions = (
    questions: StudyDrillQuestion[],
    impact?: { subtopicId: string; isCorrect: boolean }
  ) => {
    if (!syllabus) return;
    let nextSyl: StudySyllabus = {
      ...syllabus,
      lastDrillQuestions: questions,
      updatedAt: new Date().toISOString(),
    };
    if (impact && !impact.isCorrect) {
      const missedQ = questions.find(
        (q) => q.subtopicId === impact.subtopicId && q.isCorrect === false
      );
      if (missedQ) {
        const pickedOpt = missedQ.options?.find(
          (o) => o.id === missedQ.userSelectedOptionId
        );
        const rightOpt = missedQ.options?.find((o) => o.isCorrect);
        nextSyl = appendMistakesToSyllabus(nextSyl, [
          {
            id: makeLocalId("mk"),
            subtopicId: missedQ.subtopicId,
            subtopicTitle: missedQ.subtopicTitle,
            source: "drill",
            question: missedQ.question,
            yourAnswer: pickedOpt
              ? `${pickedOpt.label}. ${pickedOpt.text}`
              : missedQ.userShortAnswer || "(No answer)",
            correctAnswer: rightOpt
              ? `${rightOpt.label}. ${rightOpt.text}`
              : missedQ.finalAnswer,
            whyMissed:
              rightOpt?.explanation ||
              missedQ.aiFeedback ||
              missedQ.stepByStepSolution?.[0] ||
              "Missed in Practice Drill.",
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    }
    if (impact?.subtopicId) {
      nextSyl = normalizeSyllabusStates({
        ...nextSyl,
        modules: nextSyl.modules.map((m) => ({
          ...m,
          subtopics: m.subtopics.map((s) =>
            s.id === impact.subtopicId
              ? {
                  ...s,
                  needsReview: !impact.isCorrect,
                  ...(impact.isCorrect && s.state !== "skipped_known"
                    ? { state: "mastered" as const }
                    : {}),
                }
              : s
          ),
        })),
      });
    }
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleRecordMockExamMistakes = (
    entries: StudyMistakeEntry[],
    subtopicResults: Array<{ subtopicId: string; isCorrect: boolean }>
  ) => {
    if (!syllabus) return;
    let nextSyl = appendMistakesToSyllabus(syllabus, entries);
    const resultMap = new Map<string, boolean>();
    for (const r of subtopicResults) {
      const prev = resultMap.get(r.subtopicId);
      resultMap.set(r.subtopicId, prev === false ? false : r.isCorrect);
    }
    nextSyl = normalizeSyllabusStates({
      ...nextSyl,
      modules: nextSyl.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) => {
          const res = resultMap.get(s.id);
          if (res === undefined) return s;
          return {
            ...s,
            needsReview: !res,
            ...(res && s.state !== "skipped_known"
              ? { state: "mastered" as const }
              : {}),
          };
        }),
      })),
    });
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleToggleMistakeResolved = (mistakeId: string) => {
    if (!syllabus) return;
    const nextSyl: StudySyllabus = {
      ...syllabus,
      mistakes: (syllabus.mistakes || []).map((m) =>
        m.id === mistakeId ? { ...m, resolved: !m.resolved } : m
      ),
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleDeleteMistake = (mistakeId: string) => {
    if (!syllabus) return;
    const nextSyl: StudySyllabus = {
      ...syllabus,
      mistakes: (syllabus.mistakes || []).filter((m) => m.id !== mistakeId),
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleSetExamDate = (dateYmd: string | null) => {
    if (!syllabus) return;
    const nextSyl: StudySyllabus = {
      ...syllabus,
      examDate: dateYmd,
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
    setEditingExamDate(false);
  };

  const examCountdownDays = React.useMemo(() => {
    const raw = syllabus?.examDate || syllabus?.dueDate;
    if (!raw) return null;
    const datePart = raw.slice(0, 10);
    const target = new Date(`${datePart}T23:59:00`);
    if (isNaN(target.getTime())) return null;
    const now = new Date();
    const startToday = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate()
    );
    const startTarget = new Date(
      target.getFullYear(),
      target.getMonth(),
      target.getDate()
    );
    return Math.round(
      (startTarget.getTime() - startToday.getTime()) / (1000 * 60 * 60 * 24)
    );
  }, [syllabus?.examDate, syllabus?.dueDate]);

  const handleAutoPlanToMyDay = () => {
    if (!syllabus || !onScheduleStudyBlock) return;
    let phaseLabel = "Learn + Flashcards";
    if (examCountdownDays !== null) {
      if (examCountdownDays <= 1) phaseLabel = "Cram Sheet + Mistake Review";
      else if (examCountdownDays <= 3)
        phaseLabel = "Timed Mock Exam + Weak Spots";
    }
    onScheduleStudyBlock(
      `${syllabus.title} (${phaseLabel})`,
      45,
      syllabus.sourceTaskId
    );
  };

  const handleLaunchInteractiveLab = async () => {
    if (!syllabus || !activeLessonTurn || isLaunchingLab) return;
    const subTitle =
      activeLessonTurn.subtopicTitle ||
      progress.activeSubtopic?.title ||
      syllabus.title;
    setIsLaunchingLab(true);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_interactive_lab",
          syllabus,
          subtopicTitle: subTitle,
          aiProvider: activeProvider,
          nvidiaModel: activeNvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.visual) {
        onShowToast(data.error || "Could not launch interactive lab.");
        return;
      }
      const nextTurns = turns.map((t) =>
        t.id === activeLessonTurn.id ? { ...t, visual: data.visual } : t
      );
      setTurns(nextTurns);
      persistSession(syllabus, nextTurns, sessionStarted);
      onShowToast("Interactive Lab launched!");
    } catch {
      onShowToast("Network error creating interactive lab.");
    } finally {
      setIsLaunchingLab(false);
    }
  };

  const handleSubtopicResult = (subtopicId: string, passed: boolean) => {
    if (!syllabus || !subtopicId) return;
    const nextSyl = normalizeSyllabusStates({
      ...syllabus,
      modules: syllabus.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) =>
          s.id === subtopicId
            ? {
                ...s,
                needsReview: !passed,
                ...(passed ? { state: "mastered" as const } : {}),
              }
            : s
        ),
      })),
      updatedAt: new Date().toISOString(),
    });
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleApplyDiagnosticResults = (
    passedIds: string[],
    missedIds: string[]
  ) => {
    if (!syllabus) return;
    const passedSet = new Set(passedIds);
    const missedSet = new Set(missedIds);
    const nextSyl = normalizeSyllabusStates({
      ...syllabus,
      diagnosticCompleted: true,
      modules: syllabus.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) => {
          if (missedSet.has(s.id)) {
            return { ...s, needsReview: true };
          }
          if (passedSet.has(s.id) && s.state !== "mastered") {
            return { ...s, state: "skipped_known" as const, needsReview: false };
          }
          return s;
        }),
      })),
      updatedAt: new Date().toISOString(),
    });
    setSyllabus(nextSyl);
    setShowDiagnostic(false);
    persistSession(nextSyl, turns, true);
    onShowToast(
      `Diagnostic applied: skipped ${passedIds.length} known topic${
        passedIds.length === 1 ? "" : "s"
      } & flagged ${missedIds.length} for review!`
    );
  };

  const handleSaveAdaptiveQuizProgress = (
    quizNodeId: string,
    questions: StudyAdaptiveQuizQuestion[]
  ) => {
    if (!syllabus) return;
    const nextSyl: StudySyllabus = {
      ...syllabus,
      adaptiveQuizzes: {
        ...(syllabus.adaptiveQuizzes || {}),
        [quizNodeId]: questions,
      },
      updatedAt: new Date().toISOString(),
    };
    setSyllabus(nextSyl);
    persistSession(nextSyl, turns, sessionStarted);
  };

  const handleFinishAdaptiveQuiz = (result: {
    quizNodeId: string;
    questions: StudyAdaptiveQuizQuestion[];
    scorePct: number;
    passed: boolean;
  }) => {
    if (!syllabus) return;
    const quizNode = syllabus.modules
      .flatMap((m) => m.subtopics)
      .find((s) => s.id === result.quizNodeId);
    const isUnitTest = quizNode?.nodeType === "unit_test";

    let working: StudySyllabus = {
      ...syllabus,
      adaptiveQuizzes: {
        ...(syllabus.adaptiveQuizzes || {}),
        [result.quizNodeId]: result.questions,
      },
    };

    const newMistakes: StudyMistakeEntry[] = [];
    const redeemedIds = new Set<string>();
    const passedSubIds = new Set<string>();
    const crownSubIds = new Set<string>();
    const missedSubIds = new Set<string>();

    for (const q of result.questions) {
      const ok = q.isCorrect === true;
      working = recordStatsOnSyllabus(working, ok);
      if (ok) {
        if (q.subtopicId) {
          passedSubIds.add(q.subtopicId);
          if (isUnitTest || result.scorePct === 100 || q.isSpiralRedemption) {
            crownSubIds.add(q.subtopicId);
          }
        }
        if (q.isSpiralRedemption && q.linkedMistakeId) {
          redeemedIds.add(q.linkedMistakeId);
        }
      } else {
        if (q.subtopicId) missedSubIds.add(q.subtopicId);
        const pickedOpt = q.options?.find(
          (o) => o.id === q.userSelectedOptionId
        );
        const rightOpt = q.options?.find((o) => o.isCorrect);
        newMistakes.push({
          id: makeLocalId("mk"),
          subtopicId: q.subtopicId,
          subtopicTitle: q.subtopicTitle,
          source: isUnitTest ? "unit_test" : "quiz",
          question: q.question,
          yourAnswer: pickedOpt
            ? `${pickedOpt.label}. ${pickedOpt.text}`
            : q.userShortAnswer || "(No answer)",
          correctAnswer: rightOpt
            ? `${rightOpt.label}. ${rightOpt.text}`
            : q.finalAnswer || "See step-by-step solution",
          whyMissed:
            pickedOpt?.explanation ||
            q.aiFeedback ||
            "Missed during adaptive mastery quiz.",
          createdAt: new Date().toISOString(),
        });
      }
    }

    const prevStats: StudyCourseStats = working.stats || {
      totalQuestionsAnswered: 0,
      totalCorrectAnswers: 0,
      currentStreak: 0,
      bestStreak: 0,
      quizzesCompleted: 0,
      unitTestsCompleted: 0,
      redemptionsResolved: 0,
    };

    working = {
      ...working,
      stats: {
        ...prevStats,
        quizzesCompleted:
          prevStats.quizzesCompleted + (!isUnitTest && result.passed ? 1 : 0),
        unitTestsCompleted:
          prevStats.unitTestsCompleted + (isUnitTest && result.passed ? 1 : 0),
        redemptionsResolved:
          prevStats.redemptionsResolved + redeemedIds.size,
      },
      mistakes: (working.mistakes || []).map((m) =>
        redeemedIds.has(m.id) ? { ...m, resolved: true } : m
      ),
      modules: working.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) => {
          if (s.id === result.quizNodeId) {
            return {
              ...s,
              quizAttempts: (s.quizAttempts || 0) + 1,
              lastQuizScorePct: result.scorePct,
              needsReview: !result.passed,
              masteryScore: result.scorePct,
            };
          }
          if (!s.nodeType || s.nodeType === "lesson") {
            const nowIso = new Date().toISOString();
            if (missedSubIds.has(s.id)) {
              return {
                ...s,
                needsReview: true,
                masteryTier: "attempted" as const,
                masteryScore: Math.max(s.masteryScore || 0, 25),
                lastReviewedAt: nowIso,
              };
            }
            if (crownSubIds.has(s.id)) {
              return {
                ...s,
                needsReview: false,
                masteryTier: "mastered" as const,
                masteryScore: 100,
                lastReviewedAt: nowIso,
                reviewCount: (s.reviewCount || 0) + 1,
              };
            }
            if (passedSubIds.has(s.id)) {
              const keepMastered = s.masteryTier === "mastered";
              return {
                ...s,
                needsReview: false,
                masteryTier: keepMastered
                  ? ("mastered" as const)
                  : ("proficient" as const),
                masteryScore: keepMastered ? 100 : 80,
                lastReviewedAt: nowIso,
                reviewCount: (s.reviewCount || 0) + 1,
              };
            }
          }
          return s;
        }),
      })),
    };

    working = appendMistakesToSyllabus(working, newMistakes);
    setSyllabus(working);
    persistSession(working, turns, sessionStarted);
    onShowToast(
      result.passed
        ? `Quiz passed (${result.scorePct}%)! Mastery updated.`
        : `Scored ${result.scorePct}% — missed concepts queued for spiral review.`
    );
  };

  const handleAdvanceAfterQuiz = () => {
    if (!syllabus || !progress.activeSubtopic) return;
    const quizId = progress.activeSubtopic.id;
    const advanced = normalizeSyllabusStates({
      ...syllabus,
      modules: syllabus.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) =>
          s.id === quizId ? { ...s, state: "mastered" as const } : s
        ),
      })),
    });
    setSyllabus(advanced);
    persistSession(advanced, turns, true);

    const nextProg = computeSyllabusProgress(advanced);
    if (
      nextProg.activeSubtopic &&
      !nextProg.isComplete &&
      (!nextProg.activeSubtopic.nodeType ||
        nextProg.activeSubtopic.nodeType === "lesson")
    ) {
      requestTutorTurn({
        currentSyllabus: advanced,
        actionType: "start_or_continue",
        targetSubtopicId: nextProg.activeSubtopic.id,
      });
    }
  };

  const handleUpgradeLegacySyllabusToKhanPath = () => {
    if (!syllabus) return;
    const upgraded = normalizeSyllabusStates({
      ...syllabus,
      modules: interleaveKhanAcademyNodes(syllabus.modules),
      updatedAt: new Date().toISOString(),
    });
    setSyllabus(upgraded);
    persistSession(upgraded, turns, sessionStarted);
    onShowToast("Upgraded course to Khan Path (Quizzes + Unit Tests added)!");
  };

  // Match the latest assistant turn for the active lesson subtopic safely
  const safeTurns = Array.isArray(turns) ? turns : [];
  const activeSubId = progress.activeSubtopic?.id;
  const activeLessonTurn = (() => {
    if (activeSubId) {
      for (let i = safeTurns.length - 1; i >= 0; i--) {
        const t = safeTurns[i];
        if (t && t.role === "assistant" && t.subtopicId === activeSubId) {
          return t;
        }
      }
      // If active node is a lesson that hasn't been generated yet, return null so "Start Lesson" shows cleanly
      if (
        !progress.activeSubtopic?.nodeType ||
        progress.activeSubtopic.nodeType === "lesson"
      ) {
        return null;
      }
    }
    for (let i = safeTurns.length - 1; i >= 0; i--) {
      const t = safeTurns[i];
      if (t && t.role === "assistant") return t;
    }
    return null;
  })();
  const isQuizNodeActive =
    progress.activeSubtopic?.nodeType === "quiz" ||
    progress.activeSubtopic?.nodeType === "unit_test";

  const hasCustomOptions =
    academicLevel !== "College level" ||
    lessonGranularity !== "standard" ||
    contentDensity !== "medium" ||
    languageStyle !== "default";

  const visibleStudyTasks = showAllStudyTasks
    ? studyReadyTasks
    : studyReadyTasks.slice(0, 4);

  return (
    <div className="mx-auto w-full max-w-6xl py-3 sm:py-6 px-1 sm:px-2">
      {/* =====================================================================
          VIEW 1: MINIMALIST "What do you want to learn?" HOME VIEW
         ===================================================================== */}
      {floSubView === "home" || !syllabus ? (
        <div
          className={`mx-auto space-y-8 ${
            homeSection === "chat" ? "max-w-6xl" : "max-w-3xl"
          }`}
        >
          {/* Quiet Top Bar: Mode Switcher + Subtle Utilities */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 rounded-xl bg-white/[0.03] p-1 border border-white/[0.06]">
              <button
                type="button"
                onClick={() => setHomeSection("courses")}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  homeSection === "courses"
                    ? "bg-white/[0.10] text-white"
                    : "text-white/50 hover:text-white/85"
                }`}
              >
                Learn
              </button>
              <button
                type="button"
                onClick={() => setHomeSection("chat")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  homeSection === "chat"
                    ? "bg-white/[0.10] text-white"
                    : "text-white/50 hover:text-white/85"
                }`}
              >
                <MessageSquare className="w-3 h-3" />
                <span>Study Chat</span>
              </button>
              <button
                type="button"
                onClick={() => setHomeSection("solver")}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  homeSection === "solver"
                    ? "bg-white/[0.10] text-white"
                    : "text-white/50 hover:text-white/85"
                }`}
              >
                Problem Solver
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {homeSection === "courses" && (
                <button
                  type="button"
                  onClick={() => setObsidianSyncOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-white/45 hover:text-violet-200 hover:bg-white/[0.04] transition-colors"
                  title="Sync study notes to Obsidian vault"
                >
                  <FolderSync className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Obsidian</span>
                </button>
              )}
              {ModelSelectorDropdown}
            </div>
          </div>

          {homeSection === "chat" ? (
            <StudyChatView
              activeSyllabus={syllabus}
              aiProvider={activeProvider}
              nvidiaModel={activeNvidiaModel}
              geminiTier={geminiTier}
              workspaceConfig={workspaceConfig}
              effectiveApiKey={effectiveApiKey}
              onShowToast={onShowToast}
            />
          ) : homeSection === "solver" ? (
            <StudyProblemSolverView
              aiProvider={activeProvider}
              nvidiaModel={activeNvidiaModel}
              geminiTier={geminiTier}
              workspaceConfig={workspaceConfig}
              effectiveApiKey={effectiveApiKey}
              onShowToast={onShowToast}
            />
          ) : (
            <>
              {/* Centered Prompt-First Hero */}
              <div className="space-y-4 pt-2 sm:pt-6">
                <h1 className="text-center text-2xl sm:text-3xl font-medium tracking-tight text-white">
                  What do you want to learn?
                </h1>

                {!hasApiKey && (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-4 py-2 text-xs text-amber-200/90">
                    <div className="flex items-center gap-2">
                      <KeyRound className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                      <span>Connect a Gemini or NVIDIA NIM key to start.</span>
                    </div>
                    <button
                      type="button"
                      onClick={onOpenApiKeySetup}
                      className="rounded-lg bg-amber-400 px-2.5 py-1 font-semibold text-black hover:brightness-110 shrink-0"
                    >
                      Setup
                    </button>
                  </div>
                )}

                {/* Single Unified Minimalist Composer */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDraggingFiles(true);
                  }}
                  onDragLeave={() => setIsDraggingFiles(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDraggingFiles(false);
                    if (e.dataTransfer.files?.length) {
                      handleUploadFiles(e.dataTransfer.files);
                    }
                  }}
                  className={`rounded-2xl border p-4 sm:p-5 transition-colors space-y-3 bg-[#0b0d12]/80 backdrop-blur-xl ${
                    isDraggingFiles
                      ? "border-primary/70 bg-primary/[0.06]"
                      : "border-white/[0.08] focus-within:border-white/[0.20]"
                  }`}
                >
                  <textarea
                    id="flo-study-topic-input"
                    value={topicInput}
                    onChange={(e) => setTopicInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleGenerateSyllabus();
                      }
                    }}
                    rows={3}
                    placeholder="Topic, lecture notes, or drop a PDF..."
                    className="w-full resize-none bg-transparent text-[15px] text-white placeholder:text-white/30 focus:outline-none leading-relaxed"
                  />

                  {/* Attached Materials */}
                  {attachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {attachments.map((att) => (
                        <span
                          key={att.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.10] bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-white/80"
                        >
                          <FileText className="h-3 w-3 text-primary shrink-0" />
                          <span className="truncate max-w-[160px]">
                            {att.name}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((p) =>
                                p.filter((x) => x.id !== att.id)
                              )
                            }
                            className="text-white/45 hover:text-white"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Slim Inline Composer Footer */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                    <div className="flex items-center gap-1">
                      <input
                        ref={fileInputRef}
                        type="file"
                        multiple
                        accept=".pdf,image/*,.txt,.md"
                        onChange={(e) => {
                          if (e.target.files?.length) {
                            handleUploadFiles(e.target.files);
                          }
                          e.target.value = "";
                        }}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs text-white/55 hover:text-white hover:bg-white/[0.05] transition-colors"
                      >
                        <FileUp className="h-3.5 w-3.5" />
                        <span>Attach</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCustomizeOpen((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                          customizeOpen || hasCustomOptions
                            ? "text-highlight bg-primary/10"
                            : "text-white/55 hover:text-white hover:bg-white/[0.05]"
                        }`}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>Options</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={
                        (!topicInput.trim() && attachments.length === 0) ||
                        isGeneratingSyllabus
                      }
                      onClick={() => handleGenerateSyllabus()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-semibold text-black hover:brightness-110 transition-all disabled:opacity-35 shrink-0"
                    >
                      {isGeneratingSyllabus ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Building...</span>
                        </>
                      ) : (
                        <>
                          <span>Start</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </>
                      )}
                    </button>
                  </div>

                  {/* Collapsible Options Drawer (Level + Granularity + Density + Style) */}
                  {customizeOpen && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-white/[0.06]">
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-white/45">Level</div>
                        <div className="flex flex-wrap gap-1">
                          {ACADEMIC_LEVELS.map((lvl) => (
                            <button
                              key={lvl}
                              type="button"
                              onClick={() => setAcademicLevel(lvl)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                academicLevel === lvl
                                  ? "bg-primary text-black font-semibold"
                                  : "bg-white/[0.04] text-white/60 hover:text-white"
                              }`}
                            >
                              {lvl.replace(" level", "")}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-white/45">
                          Sub-lesson Size
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(
                            [
                              { id: "micro", label: "Micro" },
                              { id: "standard", label: "Standard" },
                              { id: "deep", label: "Deep-dive" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setLessonGranularity(opt.id)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                lessonGranularity === opt.id
                                  ? "bg-primary text-black font-semibold"
                                  : "bg-white/[0.04] text-white/60 hover:text-white"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-white/45">
                          Content Amount
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {(
                            [
                              { id: "less", label: "Less" },
                              { id: "medium", label: "Medium" },
                              { id: "more", label: "More" },
                              { id: "dense", label: "Dense" },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => setContentDensity(opt.id)}
                              className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                contentDensity === opt.id
                                  ? "bg-primary text-black font-semibold"
                                  : "bg-white/[0.04] text-white/60 hover:text-white"
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="text-[11px] text-white/45">
                          Language Style
                        </div>
                        <select
                          value={languageStyle}
                          onChange={(e) =>
                            setLanguageStyle(
                              e.target.value as StudyLanguageStyle
                            )
                          }
                          className="w-full rounded-lg border border-white/[0.08] bg-black/50 px-2.5 py-1.5 text-xs text-white/85 focus:border-white/25 focus:outline-none"
                        >
                          <option value="default">Default (Auto)</option>
                          <option value="easy">Easy / Everyday</option>
                          <option value="balanced">Balanced Tutor</option>
                          <option value="scholarly">Scholarly / Formal</option>
                          <option value="concise">Concise / High-Signal</option>
                          <option value="intuitive">
                            Intuitive / Visual-First
                          </option>
                        </select>
                      </div>
                    </div>
                  )}
                </div>

                {/* Borderless Quiet Prompt Suggestions */}
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-0.5">
                  {QUICK_TOPICS.map((chip, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setTopicInput(chip.prompt)}
                      className="text-xs text-white/35 hover:text-white/80 transition-colors"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Prior Study Topics — Clean Minimal Grid */}
              {savedCourses.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-0.5">
                    <h2 className="text-xs font-medium text-white/45">
                      Continue{" "}
                      <span className="text-white/25 tabular-nums">
                        ({savedCourses.length})
                      </span>
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {savedCourses.map((course) => {
                      const prog = computeSyllabusProgress(course.syllabus);
                      return (
                        <div
                          key={course.id}
                          onClick={() => handleOpenSavedCourse(course)}
                          className="group cursor-pointer rounded-xl border border-white/[0.06] bg-white/[0.015] hover:border-white/[0.14] hover:bg-white/[0.04] px-4 py-3.5 transition-all space-y-2.5"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <h3 className="text-sm font-medium text-white/90 group-hover:text-white transition-colors line-clamp-1">
                              {renderStudyTitle(course.syllabus.title)}
                            </h3>
                            <button
                              type="button"
                              onClick={(e) =>
                                handleDeleteSavedCourse(course.id, e)
                              }
                              className="rounded-md p-1 -mr-1 -mt-0.5 text-white/25 opacity-0 group-hover:opacity-100 hover:bg-rose-500/15 hover:text-rose-300 transition-all shrink-0"
                              title="Delete course"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-xs text-white/40">
                            <span className="truncate">
                              {prog.activeSubtopic?.title || "Completed"}
                            </span>
                            <span className="font-mono tabular-nums text-[11px] text-white/50 shrink-0">
                              {prog.percentage}%
                            </span>
                          </div>

                          <div className="h-0.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                            <div
                              className="h-full rounded-full transition-all"
                              style={{
                                width: `${prog.percentage}%`,
                                backgroundColor: "var(--primary)",
                              }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* From Tasks & Canvas — Compact Minimal Rows */}
              {studyReadyTasks.length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-0.5">
                    <h2 className="text-xs font-medium text-white/45">
                      From tasks &amp; Canvas
                    </h2>
                    {studyReadyTasks.length > 4 && (
                      <button
                        type="button"
                        onClick={() => setShowAllStudyTasks((v) => !v)}
                        className="text-xs text-white/35 hover:text-white/75 transition-colors"
                      >
                        {showAllStudyTasks
                          ? "Show less"
                          : `Show all (${studyReadyTasks.length})`}
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {visibleStudyTasks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        disabled={isGeneratingSyllabus}
                        onClick={() => handleStudyFromTask(t)}
                        className="group text-left rounded-xl border border-white/[0.06] bg-white/[0.015] hover:border-white/[0.14] hover:bg-white/[0.04] px-4 py-3 transition-all flex items-center justify-between gap-3 disabled:opacity-50"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="text-sm font-medium text-white/85 group-hover:text-white truncate">
                            {t.title}
                          </div>
                          <div className="text-[11px] text-white/40 truncate">
                            {t.canvas_course_code || t.type || "Task"}
                            {t.due_date ? ` · Due ${t.due_date.slice(0, 10)}` : ""}
                          </div>
                        </div>
                        <ArrowRight className="h-3.5 w-3.5 text-white/25 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Direct Canvas API Courses — 1-Click Module Import */}
              {(workspaceConfig.canvasApi?.courses || []).length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between px-0.5">
                    <h2 className="text-xs font-medium text-white/45">
                      Canvas courses
                    </h2>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {(workspaceConfig.canvasApi?.courses || []).map((course) => {
                      const modCount = course.modules?.length || 0;
                      return (
                        <button
                          key={course.id}
                          type="button"
                          disabled={isGeneratingSyllabus}
                          onClick={() => {
                            const moduleOutline = (course.modules || [])
                              .map((m) => {
                                const items = (m.items || [])
                                  .slice(0, 6)
                                  .map((it) => `  - ${it.title}`)
                                  .join("\n");
                                return `${m.name}${items ? `\n${items}` : ""}`;
                              })
                              .join("\n");
                            const prompt = moduleOutline
                              ? `Course: ${course.name} (${course.courseCode})\n\nCanvas Modules:\n${moduleOutline}`
                              : `${course.name} (${course.courseCode})`;
                            setTopicInput(prompt);
                            handleGenerateSyllabus(prompt, {
                              courseCode: course.courseCode,
                              referenceNotes: moduleOutline || undefined,
                            });
                          }}
                          className="group text-left rounded-xl border border-white/[0.06] bg-white/[0.015] hover:border-white/[0.14] hover:bg-white/[0.04] px-4 py-3 transition-all flex items-center justify-between gap-3 disabled:opacity-50"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-sm font-medium text-white/85 group-hover:text-white truncate">
                              {course.name}
                            </div>
                            <div className="text-[11px] text-white/40 truncate">
                              {course.courseCode}
                              {course.currentScore != null
                                ? ` · ${course.currentScore.toFixed(1)}%`
                                : ""}
                              {modCount > 0
                                ? ` · ${modCount} module${modCount === 1 ? "" : "s"}`
                                : ""}
                            </div>
                          </div>
                          <ArrowRight className="h-3.5 w-3.5 text-white/25 group-hover:text-primary group-hover:translate-x-0.5 transition-all shrink-0" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* ===================================================================
           VIEW 2: CLEAN, FOCUSED LESSON WORKSPACE
           =================================================================== */
        <div className="space-y-5">
          {/* Single Compact Top Bar */}
          <div className="relative z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0b0d12]/80 backdrop-blur-2xl px-4 py-3 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setFloSubView("home")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white transition-colors shrink-0"
              >
                <ArrowLeft className="h-3.5 w-3.5 text-primary" />
                <span>New / All Topics</span>
              </button>

              {savedCourses.length > 0 && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => setPriorTopicsOpen((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs font-semibold text-white/80 hover:text-white hover:border-primary/40 transition-colors shrink-0"
                    title="Switch to a prior study topic"
                  >
                    <span>Prior ({savedCourses.length})</span>
                    <ChevronDown className="h-3 w-3 text-white/55" />
                  </button>

                  {priorTopicsOpen && (
                    <div
                      className="absolute left-0 mt-1.5 w-72 max-h-72 overflow-y-auto rounded-2xl border border-white/20 bg-[#14161c]/95 p-2 shadow-2xl z-50 space-y-1"
                      onMouseLeave={() => setPriorTopicsOpen(false)}
                    >
                      <div className="px-2 py-1 text-[10px] font-mono font-bold uppercase tracking-wider text-white/45">
                        Switch Study Topic
                      </div>
                      {savedCourses.map((course) => {
                        const prog = computeSyllabusProgress(course.syllabus);
                        const isCurrent = course.id === syllabus.id;
                        return (
                          <button
                            key={course.id}
                            type="button"
                            onClick={() => {
                              setPriorTopicsOpen(false);
                              handleOpenSavedCourse(course);
                            }}
                            className={`w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors ${
                              isCurrent
                                ? "bg-primary/20 text-white font-bold"
                                : "text-zinc-300 hover:bg-white/10 hover:text-white"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate">
                                {renderStudyTitle(course.syllabus.title)}
                              </div>
                              <div className="text-[10px] text-white/50 truncate">
                                {prog.completedCount}/{prog.totalActive} done •{" "}
                                {prog.percentage}%
                              </div>
                            </div>
                            {isCurrent && (
                              <Check className="h-3.5 w-3.5 text-primary shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                onClick={() => setMobileDrawerOpen((v) => !v)}
                className="lg:hidden inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white/80"
              >
                <Menu className="h-3.5 w-3.5 text-primary" />
                <span>Syllabus</span>
              </button>

              <h2 className="text-sm font-bold text-white truncate">
                {renderStudyTitle(syllabus.title)}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Exam Countdown + Auto-Planner */}
              {editingExamDate ? (
                <input
                  type="date"
                  autoFocus
                  value={(syllabus.examDate || syllabus.dueDate || "").slice(0, 10)}
                  onBlur={() => setEditingExamDate(false)}
                  onChange={(e) => handleSetExamDate(e.target.value || null)}
                  className="rounded-xl border border-primary/50 bg-black/70 px-2.5 py-1 text-[11px] font-mono text-white focus:outline-none"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setEditingExamDate(true)}
                  className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-mono font-semibold transition-colors ${
                    examCountdownDays !== null && examCountdownDays <= 2
                      ? "border-rose-400/50 bg-rose-500/15 text-rose-200"
                      : "border-white/15 bg-white/5 text-white/75 hover:border-primary/45 hover:text-white"
                  }`}
                  title="Set exam date for countdown & smart My Day auto-plan"
                >
                  <Calendar className="h-3.5 w-3.5 text-primary" />
                  <span>
                    {examCountdownDays === null
                      ? "Exam Date"
                      : examCountdownDays <= 0
                      ? "Exam Today"
                      : `Exam in ${examCountdownDays}d`}
                  </span>
                </button>
              )}

              {onScheduleStudyBlock && (
                <button
                  type="button"
                  onClick={handleAutoPlanToMyDay}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] font-semibold text-white/80 hover:border-primary/45 hover:text-white transition-colors"
                  title="Auto-plan a smart 45m study block into My Day"
                >
                  <CalendarPlus className="h-3.5 w-3.5 text-primary" />
                  <span className="hidden sm:inline">
                    {examCountdownDays !== null ? "Auto-Plan" : "+ 45m My Day"}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowDiagnostic((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                  showDiagnostic
                    ? "border-primary/60 bg-primary/20 text-highlight"
                    : "border-white/15 bg-white/5 text-white/80 hover:border-primary/45 hover:text-white"
                }`}
                title="Take a 3-question diagnostic to skip topics you already know"
              >
                <FastForward className="h-3.5 w-3.5 text-primary" />
                <span>Test Out</span>
              </button>

              {/* Simple Progress Pill */}
              <div className="flex items-center gap-2">
                <div className="w-20 sm:w-28 h-2 overflow-hidden rounded-full bg-white/10">
                  <progress
                    aria-label="Study progress"
                    value={progress.completedCount}
                    max={Math.max(1, progress.totalActive)}
                    className="sr-only"
                  />
                  <div
                    className="h-full rounded-full transition-all duration-500"
                    style={{
                      width: `${progress.percentage}%`,
                      backgroundColor: "var(--primary)",
                    }}
                  />
                </div>
                <span className="font-mono text-xs font-bold text-highlight">
                  {progress.percentage}%
                </span>
              </div>

              {ModelSelectorDropdown}
            </div>
          </div>

          {/* 8-Mode Study Workspace Switcher */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar rounded-2xl border border-white/[0.08] bg-[#0b0d12]/75 backdrop-blur-2xl p-1.5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
            {(
              [
                { id: "learn", label: "Learn", icon: BookOpen },
                { id: "chat", label: "Study Chat", icon: MessageSquare },
                { id: "cram", label: "Cram Sheet", icon: FileText },
                {
                  id: "flashcards",
                  label: syllabus.flashcards?.length
                    ? `Flashcards (${syllabus.flashcards.length})`
                    : "Flashcards",
                  icon: Layers,
                },
                { id: "drill", label: "Practice Drill", icon: Target },
                { id: "mock_exam", label: "Mock Exam", icon: ClipboardCheck },
                {
                  id: "mistakes",
                  label: (() => {
                    const activeMk = (syllabus.mistakes || []).filter(
                      (m) => !m.resolved
                    ).length;
                    return activeMk > 0 ? `Mistakes (${activeMk})` : "Mistakes";
                  })(),
                  icon: AlertTriangle,
                },
                { id: "feynman", label: "Feynman", icon: Brain },
                { id: "voice_quiz", label: "Voice Quiz", icon: Mic },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = workspaceMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setWorkspaceMode(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition-all ${
                    active
                      ? "bg-white/[0.11] text-white border border-white/[0.14] shadow-sm font-semibold"
                      : "border border-transparent text-white/55 hover:text-white hover:bg-white/[0.05]"
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${active ? "text-primary" : ""}`} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Khan Academy Mastery Telemetry Strip */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#0b0d12]/70 backdrop-blur-2xl px-4 py-3 space-y-2 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)]">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3.5">
                <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                  <Crown className="h-3.5 w-3.5 text-amber-300/90" />
                  Mastery:{" "}
                  <span className="font-mono tabular-nums text-highlight">
                    {masteryAnalytics.earnedPoints}/{masteryAnalytics.maxPoints} MP ({masteryAnalytics.masteryPct}%)
                  </span>
                </span>
                <span className="inline-flex items-center gap-1 text-white/60 font-mono tabular-nums text-[11px]">
                  <Target className="h-3 w-3 text-emerald-400/90" />
                  Acc: {masteryAnalytics.accuracyPct}% (
                  {masteryAnalytics.stats.totalCorrectAnswers}/
                  {masteryAnalytics.stats.totalQuestionsAnswered})
                </span>
                <span className="inline-flex items-center gap-1 text-white/60 font-mono tabular-nums text-[11px]">
                  <Flame className="h-3 w-3 text-amber-400/90" />
                  Streak: {masteryAnalytics.stats.currentStreak} (Best{" "}
                  {masteryAnalytics.stats.bestStreak})
                </span>
                {masteryAnalytics.hasKhanPath && (
                  <span className="inline-flex items-center gap-1 text-white/60 font-mono tabular-nums text-[11px]">
                    <Zap className="h-3 w-3 text-violet-300/90" />
                    Quizzes: {masteryAnalytics.completedQuizzes}/
                    {masteryAnalytics.totalQuizzes}
                    {masteryAnalytics.totalUnitTests > 0
                      ? ` · Units: ${masteryAnalytics.completedUnitTests}/${masteryAnalytics.totalUnitTests}`
                      : ""}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {masteryAnalytics.stats.redemptionsResolved > 0 && (
                  <span className="rounded-full border border-violet-400/35 bg-violet-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-violet-200">
                    🔄 {masteryAnalytics.stats.redemptionsResolved} redeemed
                  </span>
                )}
                {masteryAnalytics.unresolvedMistakesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setWorkspaceMode("mistakes")}
                    className="rounded-full border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 px-2 py-0.5 text-[10.5px] font-semibold text-rose-200 transition-colors"
                  >
                    ⚠️ {masteryAnalytics.unresolvedMistakesCount} queued for Spiral Recall
                  </button>
                )}
              </div>
            </div>

            {masteryAnalytics.lessonCount > 0 && (
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden flex">
                {masteryAnalytics.tiers.mastered > 0 && (
                  <div
                    className="h-full bg-amber-300 transition-all duration-500"
                    style={{
                      width: `${(masteryAnalytics.tiers.mastered / masteryAnalytics.lessonCount) * 100}%`,
                    }}
                    title={`Mastered Crown (100 MP): ${masteryAnalytics.tiers.mastered}`}
                  />
                )}
                {masteryAnalytics.tiers.proficient > 0 && (
                  <div
                    className="h-full bg-emerald-400 transition-all duration-500"
                    style={{
                      width: `${(masteryAnalytics.tiers.proficient / masteryAnalytics.lessonCount) * 100}%`,
                    }}
                    title={`Proficient (80 MP): ${masteryAnalytics.tiers.proficient}`}
                  />
                )}
                {masteryAnalytics.tiers.familiar > 0 && (
                  <div
                    className="h-full bg-sky-400 transition-all duration-500"
                    style={{
                      width: `${(masteryAnalytics.tiers.familiar / masteryAnalytics.lessonCount) * 100}%`,
                    }}
                    title={`Familiar (50 MP): ${masteryAnalytics.tiers.familiar}`}
                  />
                )}
                {masteryAnalytics.tiers.attempted > 0 && (
                  <div
                    className="h-full bg-rose-400 transition-all duration-500"
                    style={{
                      width: `${(masteryAnalytics.tiers.attempted / masteryAnalytics.lessonCount) * 100}%`,
                    }}
                    title={`Attempted / Review (25 MP): ${masteryAnalytics.tiers.attempted}`}
                  />
                )}
              </div>
            )}
          </div>

          {showDiagnostic && (
            <StudyDiagnosticCard
              syllabus={syllabus}
              aiProvider={activeProvider}
              nvidiaModel={activeNvidiaModel}
              geminiTier={geminiTier}
              workspaceConfig={workspaceConfig}
              effectiveApiKey={effectiveApiKey}
              onClose={() => setShowDiagnostic(false)}
              onApplyDiagnosticResults={handleApplyDiagnosticResults}
            />
          )}

          {/* 2-Column Workspace: Collapsible Left Syllabus + Right Active Lesson */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left 4 Cols: Collapsible Mastery Syllabus */}
            {!syllabusCollapsed && (
              <div className="hidden lg:block lg:col-span-4 sticky top-20 space-y-2">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setSyllabusCollapsed(true)}
                    className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.10] px-2.5 py-1 text-[10.5px] font-medium text-white/60 hover:text-white transition-colors"
                    title="Collapse Mastery Syllabus for full-width reading"
                  >
                    <ChevronLeft className="h-3 w-3" />
                    <span>Collapse Syllabus</span>
                  </button>
                </div>
              <StudySyllabusSidebar
                syllabus={syllabus}
                isBusy={isTutorThinking}
                onRenameModule={(modId, title) =>
                  updateSyllabusState((prev) => ({
                    ...prev,
                    modules: prev.modules.map((m) =>
                      m.id === modId ? { ...m, title } : m
                    ),
                  }))
                }
                onDeleteModule={(modId) =>
                  updateSyllabusState(
                    (prev) => ({
                      ...prev,
                      modules: prev.modules.filter((m) => m.id !== modId),
                    }),
                    "Removed section",
                    true
                  )
                }
                onMoveModule={() => {}}
                onAddModule={(title) =>
                  updateSyllabusState((prev) => ({
                    ...prev,
                    modules: [
                      ...prev.modules,
                      {
                        id: makeLocalId("mod"),
                        title,
                        subtopics: [
                          {
                            id: makeLocalId("sub"),
                            title: `${title} — Core Concepts`,
                            state: "locked",
                          },
                        ],
                      },
                    ],
                  }))
                }
                onRenameSubtopic={(modId, subId, title) =>
                  updateSyllabusState((prev) => ({
                    ...prev,
                    modules: prev.modules.map((m) =>
                      m.id === modId
                        ? {
                            ...m,
                            subtopics: m.subtopics.map((s) =>
                              s.id === subId ? { ...s, title } : s
                            ),
                          }
                        : m
                    ),
                  }))
                }
                onDeleteSubtopic={(modId, subId) =>
                  updateSyllabusState(
                    (prev) => ({
                      ...prev,
                      modules: prev.modules
                        .map((m) =>
                          m.id === modId
                            ? {
                                ...m,
                                subtopics: m.subtopics.filter(
                                  (s) => s.id !== subId
                                ),
                              }
                            : m
                        )
                        .filter((m) => m.subtopics.length > 0),
                    }),
                    "Removed topic",
                    true
                  )
                }
                onMoveSubtopic={(modId, subId, dir) =>
                  updateSyllabusState((prev) => ({
                    ...prev,
                    modules: prev.modules.map((m) => {
                      if (m.id !== modId) return m;
                      const idx = m.subtopics.findIndex((s) => s.id === subId);
                      if (idx === -1) return m;
                      const tIdx = dir === "up" ? idx - 1 : idx + 1;
                      if (tIdx < 0 || tIdx >= m.subtopics.length) return m;
                      const copy = [...m.subtopics];
                      const [moved] = copy.splice(idx, 1);
                      copy.splice(tIdx, 0, moved);
                      return { ...m, subtopics: copy };
                    }),
                  }))
                }
                onReorderSubtopicDrag={() => {}}
                onAddSubtopic={(modId, title) =>
                  updateSyllabusState((prev) => ({
                    ...prev,
                    modules: prev.modules.map((m) =>
                      m.id === modId
                        ? {
                            ...m,
                            subtopics: [
                              ...m.subtopics,
                              {
                                id: makeLocalId("sub"),
                                title,
                                state: "locked",
                              },
                            ],
                          }
                        : m
                    ),
                  }))
                }
                onToggleSkipKnown={handleToggleSkipKnown}
                onSelectActiveSubtopic={handleSelectActiveSubtopic}
                onUpgradeToKhanPath={handleUpgradeLegacySyllabusToKhanPath}
              />
            </div>
            )}

            {/* Mobile Drawer */}
            {mobileDrawerOpen && (
              <div className="fixed inset-0 z-50 lg:hidden flex">
                <div
                  className="fixed inset-0 bg-black/70"
                  onClick={() => setMobileDrawerOpen(false)}
                />
                <div className="relative z-10 w-full max-w-sm h-full p-3">
                  <div className="mb-2 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setMobileDrawerOpen(false)}
                      className="inline-flex items-center gap-1 rounded-xl border border-white/20 bg-black/80 px-3 py-1.5 text-xs font-semibold text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                      <span>Close</span>
                    </button>
                  </div>
                  <StudySyllabusSidebar
                    syllabus={syllabus}
                    isBusy={isTutorThinking}
                    onRenameModule={(modId, title) =>
                      updateSyllabusState((prev) => ({
                        ...prev,
                        modules: prev.modules.map((m) =>
                          m.id === modId ? { ...m, title } : m
                        ),
                      }))
                    }
                    onDeleteModule={(modId) =>
                      updateSyllabusState(
                        (prev) => ({
                          ...prev,
                          modules: prev.modules.filter((m) => m.id !== modId),
                        }),
                        "Removed section",
                        true
                      )
                    }
                    onMoveModule={() => {}}
                    onAddModule={(title) =>
                      updateSyllabusState((prev) => ({
                        ...prev,
                        modules: [
                          ...prev.modules,
                          {
                            id: makeLocalId("mod"),
                            title,
                            subtopics: [
                              {
                                id: makeLocalId("sub"),
                                title: `${title} — Core Concepts`,
                                state: "locked",
                              },
                            ],
                          },
                        ],
                      }))
                    }
                    onRenameSubtopic={(modId, subId, title) =>
                      updateSyllabusState((prev) => ({
                        ...prev,
                        modules: prev.modules.map((m) =>
                          m.id === modId
                            ? {
                                ...m,
                                subtopics: m.subtopics.map((s) =>
                                  s.id === subId ? { ...s, title } : s
                                ),
                              }
                            : m
                        ),
                      }))
                    }
                    onDeleteSubtopic={(modId, subId) =>
                      updateSyllabusState(
                        (prev) => ({
                          ...prev,
                          modules: prev.modules
                            .map((m) =>
                              m.id === modId
                                ? {
                                    ...m,
                                    subtopics: m.subtopics.filter(
                                      (s) => s.id !== subId
                                    ),
                                  }
                                : m
                            )
                            .filter((m) => m.subtopics.length > 0),
                        }),
                        "Removed topic",
                        true
                      )
                    }
                    onMoveSubtopic={() => {}}
                    onReorderSubtopicDrag={() => {}}
                    onAddSubtopic={(modId, title) =>
                      updateSyllabusState((prev) => ({
                        ...prev,
                        modules: prev.modules.map((m) =>
                          m.id === modId
                            ? {
                                ...m,
                                subtopics: [
                                  ...m.subtopics,
                                  {
                                    id: makeLocalId("sub"),
                                    title,
                                    state: "locked",
                                  },
                                ],
                              }
                            : m
                        ),
                      }))
                    }
                    onToggleSkipKnown={handleToggleSkipKnown}
                    onSelectActiveSubtopic={handleSelectActiveSubtopic}
                    onUpgradeToKhanPath={handleUpgradeLegacySyllabusToKhanPath}
                  />
                </div>
              </div>
            )}

            {/* Right Cols: Active Study Mode Workspace (expands to full width when Syllabus is collapsed) */}
            <div
              className={`${
                syllabusCollapsed ? "lg:col-span-12" : "lg:col-span-8"
              } space-y-4`}
            >
              {workspaceMode === "chat" ? (
                <StudyChatView
                  activeSyllabus={syllabus}
                  activeSubtopicTitle={progress?.activeSubtopic?.title || null}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onAppendToNotesheet={(snippet) => {
                    const existing = syllabus.notesheetMd || "";
                    const nextMd = `${existing.trimEnd()}${existing ? "\n\n" : ""}${snippet}`.trimStart();
                    updateSyllabusState((prev) => ({
                      ...prev,
                      notesheetMd: nextMd,
                    }));
                  }}
                  onAddFlashcard={(front, back) => {
                    handleAddFlashcardsBatch([
                      {
                        id: `fc-chat-${Date.now()}`,
                        front,
                        back,
                        box: 1,
                        reviewCount: 0,
                      },
                    ]);
                  }}
                  onShowToast={onShowToast}
                />
              ) : workspaceMode === "cram" ? (
                <StudyHighlightPopover
                  syllabusTitle={syllabus.title}
                  subtopicTitle="Cram Cheat Sheet"
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onAddFlashcard={(card) => handleAddFlashcardsBatch([card])}
                >
                  <StudyCramView
                    syllabus={syllabus}
                    attachments={attachments}
                    aiProvider={activeProvider}
                    nvidiaModel={activeNvidiaModel}
                    geminiTier={geminiTier}
                    workspaceConfig={workspaceConfig}
                    effectiveApiKey={effectiveApiKey}
                    onSaveCramSheet={handleSaveCramSheet}
                    onSaveAudioBrief={handleSaveAudioBrief}
                  />
                </StudyHighlightPopover>
              ) : workspaceMode === "flashcards" ? (
                <StudyFlashcardsView
                  syllabus={syllabus}
                  attachments={attachments}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onUpdateFlashcards={handleUpdateFlashcards}
                />
              ) : workspaceMode === "drill" ? (
                <StudyPracticeDrillView
                  syllabus={syllabus}
                  attachments={attachments}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onSaveDrillQuestions={handleSaveDrillQuestions}
                />
              ) : workspaceMode === "mock_exam" ? (
                <StudyMockExamView
                  syllabus={syllabus}
                  attachments={attachments}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onShowToast={onShowToast}
                  onRecordMistakes={handleRecordMockExamMistakes}
                  onAddFlashcards={handleAddFlashcardsBatch}
                />
              ) : workspaceMode === "mistakes" ? (
                <StudyMistakeNotebookView
                  syllabus={syllabus}
                  onToggleResolved={handleToggleMistakeResolved}
                  onDeleteMistake={handleDeleteMistake}
                  onAddFlashcard={(card) => handleAddFlashcardsBatch([card])}
                  onDrillWeakSpots={() => setWorkspaceMode("drill")}
                  onShowToast={onShowToast}
                />
              ) : workspaceMode === "feynman" ? (
                <StudyFeynmanView
                  syllabus={syllabus}
                  activeSubtopicId={progress.activeSubtopic?.id}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onShowToast={onShowToast}
                  onSubtopicResult={handleSubtopicResult}
                />
              ) : workspaceMode === "voice_quiz" ? (
                <StudyVoiceQuizView
                  syllabus={syllabus}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onSubtopicResult={handleSubtopicResult}
                />
              ) : (
                <>
                  <StudyMistakeVault
                    mistakes={workspaceConfig.studyMistakes || []}
                    onUpdateMistakes={(next) =>
                      onUpdateWorkspaceConfig({ studyMistakes: next })
                    }
                  />
              {isTutorThinking ? (
                /* Live Streaming / Loading State with Model Switcher */
                <div className="rounded-2xl border theme-panel p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <Loader2 className="h-5 w-5 animate-spin text-primary shrink-0" />
                      <div>
                        <div className="text-sm font-bold text-white">
                          {streamingLessonText
                            ? `Streaming lesson: ${
                                progress.activeSubtopic?.title || "Next topic"
                              }`
                            : `Preparing lesson: ${
                                progress.activeSubtopic?.title || "Next topic"
                              }...`}
                        </div>
                        <div className="text-xs text-white/55">
                          Using {activeModelLabel} • Switch models in the top bar
                          if it takes more than a few seconds
                        </div>
                      </div>
                    </div>
                  </div>
                  {streamingLessonText && (
                    <div className="pt-3 border-t border-white/10">
                      <StudyMarkdown content={streamingLessonText} />
                    </div>
                  )}
                </div>
              ) : lastTutorError ? (
                /* Simple Retry Card */
                <div className="rounded-2xl border border-rose-400/40 bg-rose-950/30 p-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs sm:text-sm text-rose-200">
                    {lastTutorError}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        handleSelectModel(
                          activeProvider,
                          activeNvidiaModel,
                          geminiTier,
                          true
                        )
                      }
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-black"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Retry</span>
                    </button>
                  </div>
                </div>
              ) : progress.isComplete ? (
                /* 100% Complete Card */
                <div className="rounded-2xl border border-emerald-400/50 bg-emerald-950/30 p-8 text-center space-y-3">
                  <Trophy className="mx-auto h-8 w-8 text-emerald-300" />
                  <h3 className="text-xl font-bold text-white">
                    100% Mastery Path Completed!
                  </h3>
                  <p className="text-xs sm:text-sm text-emerald-100/80">
                    You finished all {progress.totalActive} milestones in{" "}
                    <strong>{syllabus.title}</strong> ({masteryAnalytics.earnedPoints}/
                    {masteryAnalytics.maxPoints} MP · {masteryAnalytics.accuracyPct}% accuracy).
                  </p>
                  <button
                    type="button"
                    onClick={() => setFloSubView("home")}
                    className="inline-flex items-center gap-2 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-bold text-black"
                  >
                    <span>Study Another Topic</span>
                  </button>
                </div>
              ) : isQuizNodeActive && progress.activeSubtopic ? (
                <StudyAdaptiveQuizCard
                  syllabus={syllabus}
                  quizNode={progress.activeSubtopic}
                  moduleTitle={progress.activeModule?.title || syllabus.title}
                  attachments={attachments}
                  aiProvider={activeProvider}
                  nvidiaModel={activeNvidiaModel}
                  geminiTier={geminiTier}
                  workspaceConfig={workspaceConfig}
                  effectiveApiKey={effectiveApiKey}
                  onSaveQuizProgress={handleSaveAdaptiveQuizProgress}
                  onFinishQuiz={handleFinishAdaptiveQuiz}
                  onAdvanceAfterQuiz={handleAdvanceAfterQuiz}
                  onJumpToLesson={handleSelectActiveSubtopic}
                  onAddFlashcard={(card) => handleAddFlashcardsBatch([card])}
                  onShowToast={onShowToast}
                />
              ) : !activeLessonTurn && progress.activeSubtopic ? (
                <div className="rounded-2xl border theme-panel p-6 text-center space-y-3">
                  <h3 className="text-base font-bold text-white">
                    {renderStudyTitle(progress.activeSubtopic.title)}
                  </h3>
                  <p className="text-xs text-white/60">
                    Ready to start this micro-lesson and its interactive checkpoint.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      requestTutorTurn({
                        currentSyllabus: syllabus,
                        actionType: "start_or_continue",
                        targetSubtopicId: progress.activeSubtopic?.id,
                      })
                    }
                    className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110"
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Start Lesson</span>
                  </button>
                </div>
              ) : activeLessonTurn ? (
                /* Side-by-Side Split: Active Micro-Lesson Card + Sticky Study Notes & Highlights Panel */
                <div className="flex flex-col lg:flex-row items-start gap-5">
                <article className="flex-1 min-w-0 w-full rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-7 sm:p-10 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.8),inset_0_1px_0_0_rgba(255,255,255,0.06)] space-y-6">
                  {/* Clean Header: Topic Title + Matrix/Style/Lab/Skip Controls */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-5">
                    <div className="space-y-1">
                      <div className="text-[11px] font-mono text-primary/90 uppercase tracking-widest">
                        {renderStudyTitle(
                          activeLessonTurn.moduleTitle || syllabus.title
                        )}
                      </div>
                      <h3 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
                        {renderStudyTitle(
                          activeLessonTurn.subtopicTitle ||
                            progress.activeSubtopic?.title
                        )}
                      </h3>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 relative">
                      {syllabusCollapsed && (
                        <button
                          type="button"
                          onClick={() => setSyllabusCollapsed(false)}
                          className="hidden lg:inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] px-3 py-1.5 text-xs font-medium text-white/80 hover:text-white transition-colors"
                          title="Show Mastery Syllabus"
                        >
                          <ChevronRight className="h-3.5 w-3.5 text-primary" />
                          <span>Syllabus</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setNotesPanelOpen((v) => {
                            const next = !v;
                            if (next) setSyllabusCollapsed(true);
                            return next;
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                          notesPanelOpen
                            ? "border-primary/45 bg-primary/15 text-highlight"
                            : "border-white/12 bg-white/[0.04] text-white/80 hover:bg-white/[0.09] hover:text-white"
                        }`}
                        title="Open side-by-side Notesheet, Highlights & Obsidian Export"
                      >
                        <BookOpen className="h-3.5 w-3.5 text-primary" />
                        <span>
                          Notes
                          {(syllabus.highlights?.length || 0) > 0
                            ? ` (${syllabus.highlights!.length})`
                            : ""}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setObsidianSyncOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-violet-400/25 bg-violet-500/[0.08] px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/15 hover:text-white transition-colors"
                        title="Sync this course directly to your Obsidian vault with [[wikilinks]]"
                      >
                        <FolderSync className="h-3.5 w-3.5 text-violet-300" />
                        <span>Obsidian</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setCommonsDiagramOpen((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                          commonsDiagramOpen
                            ? "border-primary/45 bg-primary/15 text-highlight"
                            : "border-white/10 bg-white/[0.04] text-white/80 hover:border-primary/45 hover:text-white"
                        }`}
                        title="Browse real labeled diagrams from Wikimedia Commons for this topic"
                      >
                        <ImageIcon className="h-3.5 w-3.5 text-primary" />
                        <span>Diagrams</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setActiveRecallBlur((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                          activeRecallBlur
                            ? "border-primary/45 bg-primary/15 text-highlight"
                            : "border-white/10 bg-white/[0.04] text-white/80 hover:border-primary/45 hover:text-white"
                        }`}
                        title="Blur formulas & key terms inline — hover to peek for active recall"
                      >
                        <Eye className="h-3.5 w-3.5 text-primary" />
                        <span>{activeRecallBlur ? "Unblur Terms" : "Recall Blur"}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setLessonStyleOpen((v) => !v)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                          lessonStyleOpen
                            ? "border-primary/45 bg-primary/15 text-highlight"
                            : "border-white/10 bg-white/[0.04] text-white/80 hover:border-primary/45 hover:text-white"
                        }`}
                        title="Adjust content amount & language style"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
                        <span>Style</span>
                      </button>

                      <button
                        type="button"
                        disabled={isLaunchingLab}
                        onClick={handleLaunchInteractiveLab}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/35 bg-primary/12 px-3 py-1.5 text-xs font-medium text-highlight hover:bg-primary/20 transition-colors disabled:opacity-50"
                        title="Generate a live interactive sandbox widget for this concept"
                      >
                        {isLaunchingLab ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-primary" />
                        )}
                        <span>
                          {isLaunchingLab ? "Building Lab..." : "Interactive Lab"}
                        </span>
                      </button>

                      {progress.activeSubtopic && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleSkipKnown(progress.activeSubtopic!.id)
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-200 hover:bg-amber-500/20 transition-colors"
                        >
                          <FastForward className="h-3.5 w-3.5" />
                          <span>Skip</span>
                        </button>
                      )}

                      {lessonStyleOpen && (
                        <div className="absolute right-0 top-10 z-40 w-72 rounded-2xl border border-white/15 bg-[#12151d]/95 backdrop-blur-xl p-4 shadow-2xl space-y-3">
                          <div className="text-xs font-semibold text-white">
                            Lesson Format Preferences
                          </div>
                          <div className="space-y-1.5">
                            <div className="text-[11px] text-white/55">
                              Content Amount (next lesson / ask)
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {(
                                [
                                  { id: "less", label: "Less" },
                                  { id: "medium", label: "Medium" },
                                  { id: "more", label: "More" },
                                  { id: "dense", label: "Dense" },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setContentDensity(opt.id)}
                                  className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                                    contentDensity === opt.id
                                      ? "bg-primary text-black font-semibold"
                                      : "bg-white/[0.06] text-white/70 hover:text-white"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <div className="text-[11px] text-white/55">
                              Language Style
                            </div>
                            <select
                              value={languageStyle}
                              onChange={(e) =>
                                setLanguageStyle(
                                  e.target.value as StudyLanguageStyle
                                )
                              }
                              className="w-full rounded-xl border border-white/12 bg-black/50 px-2.5 py-1.5 text-xs text-white focus:outline-none"
                            >
                              <option value="default">Default (Auto)</option>
                              <option value="easy">Easy / Everyday</option>
                              <option value="balanced">Balanced Tutor</option>
                              <option value="scholarly">Scholarly / Formal</option>
                              <option value="concise">Concise / High-Signal</option>
                              <option value="intuitive">Intuitive / Visual</option>
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Short-Answer Evaluation Feedback (if any) */}
                  {activeLessonTurn.evaluationResult && (
                    <div
                      className={`rounded-xl border px-4 py-3 text-xs sm:text-sm ${
                        activeLessonTurn.evaluationResult.passed
                          ? "border-emerald-500/40 bg-emerald-950/35 text-emerald-200"
                          : "border-amber-500/40 bg-amber-950/35 text-amber-200"
                      }`}
                    >
                      {activeLessonTurn.evaluationResult.feedback}
                    </div>
                  )}

                  {/* On-Demand Wikimedia Commons Diagram Viewer */}
                  {commonsDiagramOpen && (
                    <StudyCommonsDiagramCard
                      initialQuery={
                        activeLessonTurn.subtopicTitle ||
                        progress.activeSubtopic?.title ||
                        syllabus.title
                      }
                      onClose={() => setCommonsDiagramOpen(false)}
                    />
                  )}

                  {/* 30-Second Prerequisite Bridge */}
                  {activeLessonTurn.prerequisiteBridge &&
                    activeLessonTurn.prerequisiteBridge.length > 0 && (
                      <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] px-4 py-3.5 space-y-2">
                        <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-white/45">
                          Before we start · quick refresher
                        </div>
                        <ul className="space-y-1.5">
                          {activeLessonTurn.prerequisiteBridge.map((item, idx) => (
                            <li
                              key={idx}
                              className="flex items-start gap-2 text-xs sm:text-[13px] text-white/75 leading-relaxed"
                            >
                              <span className="mt-1.5 h-1 w-1 rounded-full bg-primary shrink-0" />
                              <span>{renderStudyInline(item)}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                  {/* Lesson Content, Worked Examples & Key Takeaways wrapped with Highlight-to-Ask Popover */}
                  <StudyHighlightPopover
                    syllabusTitle={syllabus.title}
                    subtopicTitle={
                      activeLessonTurn.subtopicTitle ||
                      progress.activeSubtopic?.title
                    }
                    subtopicId={
                      activeLessonTurn.subtopicId ||
                      progress.activeSubtopic?.id
                    }
                    lessonContext={(activeLessonTurn.content || "").slice(0, 1800)}
                    aiProvider={activeProvider}
                    nvidiaModel={activeNvidiaModel}
                    geminiTier={geminiTier}
                    workspaceConfig={workspaceConfig}
                    effectiveApiKey={effectiveApiKey}
                    onAddFlashcard={(card) => handleAddFlashcardsBatch([card])}
                    highlights={syllabus.highlights || []}
                    onUpdateHighlightAnnotation={(hlId, annotation) =>
                      updateSyllabusState((prev) => ({
                        ...prev,
                        highlights: (prev.highlights || []).map((h) =>
                          h.id === hlId ? { ...h, annotation } : h
                        ),
                      }))
                    }
                    onDeleteHighlight={(hlId) =>
                      updateSyllabusState((prev) => ({
                        ...prev,
                        highlights: (prev.highlights || []).filter(
                          (h) => h.id !== hlId
                        ),
                      }))
                    }
                    onSaveHighlight={(quote, color) => {
                      updateSyllabusState(
                        (prev) => ({
                          ...prev,
                          highlights: [
                            {
                              id: `hl-${Date.now()}-${Math.random()
                                .toString(36)
                                .slice(2, 6)}`,
                              subtopicId:
                                activeLessonTurn.subtopicId ||
                                progress.activeSubtopic?.id ||
                                undefined,
                              subtopicTitle:
                                activeLessonTurn.subtopicTitle ||
                                progress.activeSubtopic?.title ||
                                undefined,
                              quote,
                              annotation: "",
                              color,
                              createdAt: new Date().toISOString(),
                            },
                            ...(prev.highlights || []),
                          ],
                        }),
                        "Saved highlight to Notes!"
                      );
                      setNotesPanelOpen(true);
                    }}
                  >
                    <div
                      className={
                        activeRecallBlur
                          ? "[&_strong]:blur-[5px] [&_strong]:hover:blur-none [&_strong]:transition-all [&_strong]:cursor-pointer [&_.katex]:blur-[5px] [&_.katex]:hover:blur-none [&_.katex]:transition-all [&_.katex]:cursor-pointer"
                          : ""
                      }
                    >
                      <StudyMarkdown content={activeLessonTurn.content} />
                    </div>

                    {/* Interactive Step-Through Worked Example Stepper + Check My Next Step */}
                    {activeLessonTurn.workedSteps &&
                      activeLessonTurn.workedSteps.length > 0 && (
                        <div className="mt-6 rounded-2xl border border-white/[0.07] bg-white/[0.02] p-5 space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-mono font-semibold uppercase tracking-[0.12em] text-white/60">
                              Interactive Step-Through Walkthrough (
                              {Math.min(
                                revealedWorkedSteps,
                                activeLessonTurn.workedSteps.length
                              )}
                              /{activeLessonTurn.workedSteps.length})
                            </span>
                            {revealedWorkedSteps <
                              activeLessonTurn.workedSteps.length && (
                              <button
                                type="button"
                                onClick={() => {
                                  setRevealedWorkedSteps((c) => c + 1);
                                  setStepCheckFeedback(null);
                                }}
                                className="inline-flex items-center gap-1 rounded-xl border border-white/[0.12] bg-white/[0.05] px-3 py-1 text-[11px] font-medium text-white hover:border-primary/45 transition-colors"
                              >
                                <Eye className="h-3 w-3 text-primary" />
                                <span>
                                  Reveal Step {revealedWorkedSteps + 1}
                                </span>
                              </button>
                            )}
                          </div>
                          {revealedWorkedSteps > 0 ? (
                            <div className="space-y-2.5">
                              {activeLessonTurn.workedSteps
                                .slice(0, revealedWorkedSteps)
                                .map((ws, wsIdx) => (
                                  <div
                                    key={wsIdx}
                                    className="rounded-xl border border-white/[0.06] bg-white/[0.02] px-4 py-3 text-sm space-y-1"
                                  >
                                    <div className="font-semibold text-primary">
                                      {renderStudyInline(ws.title)}
                                    </div>
                                    <div className="text-zinc-200/95 leading-relaxed">
                                      {renderStudyInline(ws.detail)}
                                    </div>
                                  </div>
                                ))}
                            </div>
                          ) : (
                            <p className="text-xs text-white/45">
                              Try Step 1 yourself below, or click &ldquo;Reveal Step 1&rdquo; to see how it starts.
                            </p>
                          )}

                          {/* Check My Next Step Input */}
                          {revealedWorkedSteps <
                            activeLessonTurn.workedSteps.length && (
                            <div className="pt-2 border-t border-white/[0.06] space-y-2">
                              <form
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  handleCheckNextWorkedStep(
                                    activeLessonTurn.subtopicTitle ||
                                      progress.activeSubtopic?.title ||
                                      syllabus.title,
                                    activeLessonTurn.workedSteps || []
                                  );
                                }}
                                className="flex items-center gap-2"
                              >
                                <input
                                  type="text"
                                  value={studentStepDraft}
                                  onChange={(e) =>
                                    setStudentStepDraft(e.target.value)
                                  }
                                  placeholder={`Try Step ${revealedWorkedSteps + 1} yourself...`}
                                  className="flex-1 rounded-xl border border-white/[0.08] bg-black/40 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/25 focus:outline-none"
                                />
                                <button
                                  type="submit"
                                  disabled={
                                    checkingStep || !studentStepDraft.trim()
                                  }
                                  className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] px-3 py-1.5 text-xs font-medium text-white disabled:opacity-35 transition-colors shrink-0"
                                >
                                  {checkingStep ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Check className="h-3.5 w-3.5 text-primary" />
                                  )}
                                  <span>Check step</span>
                                </button>
                              </form>

                              {stepCheckFeedback && (
                                <div
                                  className={`rounded-xl border px-3.5 py-2.5 text-xs leading-relaxed flex items-start justify-between gap-3 ${
                                    stepCheckFeedback.status === "correct"
                                      ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200"
                                      : "border-amber-400/30 bg-amber-500/10 text-amber-200"
                                  }`}
                                >
                                  <div>
                                    {renderStudyInline(
                                      stepCheckFeedback.feedback
                                    )}
                                  </div>
                                  {stepCheckFeedback.status === "correct" && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRevealedWorkedSteps((c) => c + 1);
                                        setStepCheckFeedback(null);
                                      }}
                                      className="rounded-lg bg-emerald-400/20 hover:bg-emerald-400/30 px-2.5 py-1 text-[11px] font-semibold text-emerald-100 shrink-0"
                                    >
                                      Reveal Step {revealedWorkedSteps + 1}
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                    {/* Key Takeaways */}
                    {activeLessonTurn.keyTakeaways &&
                      activeLessonTurn.keyTakeaways.length > 0 && (
                        <div className="mt-6 rounded-2xl border border-white/[0.08] bg-gradient-to-b from-white/[0.03] to-transparent p-5 space-y-2.5">
                          <div className="text-[11px] font-mono font-semibold uppercase tracking-[0.14em] text-white/60">
                            Key Takeaways
                          </div>
                          <ul className="space-y-2">
                            {activeLessonTurn.keyTakeaways.map((kt, kIdx) => (
                              <li
                                key={kIdx}
                                className="flex items-start gap-2.5 text-sm text-zinc-200"
                              >
                                <CheckCircle2 className="h-4 w-4 text-primary/90 shrink-0 mt-0.5" />
                                <span className="leading-relaxed">
                                  {renderStudyInline(kt)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                  </StudyHighlightPopover>

                  {/* Visual Diagram */}
                  {activeLessonTurn.visual && (
                    <StudyVisualRenderer visual={activeLessonTurn.visual} />
                  )}

                  {/* One-Click "I'm Lost" Confusion Rescue Pills */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] text-white/35 mr-1">
                      Stuck?
                    </span>
                    <button
                      type="button"
                      disabled={isTutorThinking}
                      onClick={() =>
                        handleSendChatMessage(
                          "I'm still confused on this subtopic. Please re-explain it in super plain English with zero jargon and a simple everyday analogy."
                        )
                      }
                      className="rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1 text-xs text-white/65 hover:text-white hover:border-white/20 hover:bg-white/[0.05] transition-colors disabled:opacity-40"
                    >
                      Explain simpler
                    </button>
                    <button
                      type="button"
                      disabled={isTutorThinking}
                      onClick={() =>
                        handleSendChatMessage(
                          "Walk through this exact concept using tiny concrete 2x2 or 2D numbers (like 1, 2, 3) step by step instead of abstract notation."
                        )
                      }
                      className="rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1 text-xs text-white/65 hover:text-white hover:border-white/20 hover:bg-white/[0.05] transition-colors disabled:opacity-40"
                    >
                      Show with tiny numbers
                    </button>
                    <button
                      type="button"
                      disabled={isTutorThinking}
                      onClick={() =>
                        handleSendChatMessage(
                          "What's the point of this concept? Give me the visual/geometric intuition and how it connects to the rest of this course."
                        )
                      }
                      className="rounded-full border border-white/[0.08] bg-white/[0.02] px-3 py-1 text-xs text-white/65 hover:text-white hover:border-white/20 hover:bg-white/[0.05] transition-colors disabled:opacity-40"
                    >
                      What&apos;s the point?
                    </button>
                  </div>

                  {/* Interactive Question Checkpoint */}
                  {activeLessonTurn.checkpoint && (
                    <StudyCheckpointCard
                      checkpoint={activeLessonTurn.checkpoint}
                      subtopicTitle={
                        activeLessonTurn.subtopicTitle ||
                        progress.activeSubtopic?.title ||
                        "Current Topic"
                      }
                      isLatestTurn={true}
                      isBusy={isTutorThinking}
                      onSelectMcqOption={handleSelectMcqOption}
                      onSubmitShortAnswer={handleSubmitShortAnswer}
                      onSkipKnown={handleToggleSkipKnown}
                      onRequestNextLesson={
                        progress.activeSubtopic && !progress.isComplete
                          ? () =>
                              requestTutorTurn({
                                currentSyllabus: syllabus,
                                actionType: "start_or_continue",
                                targetSubtopicId: progress.activeSubtopic!.id,
                              })
                          : undefined
                      }
                    />
                  )}
                </article>
                {notesPanelOpen && (
                  <StudyNotesPanel
                    syllabus={syllabus}
                    activeTurn={activeLessonTurn}
                    onUpdateSyllabus={(updates) =>
                      updateSyllabusState((prev) => ({ ...prev, ...updates }))
                    }
                    onClose={() => setNotesPanelOpen(false)}
                    onShowToast={onShowToast}
                  />
                )}
                </div>
              ) : null}

              <div ref={streamEndRef} />

              {/* Single Clean Bottom Chat Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSendChatMessage();
                }}
                className="flex items-center gap-2 rounded-2xl border border-white/[0.09] bg-[#0c0e14]/90 backdrop-blur-xl p-2 shadow-2xl focus-within:border-white/20 transition-colors"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  disabled={isTutorThinking}
                  placeholder='Ask a question, ask for more examples, or type "skip"...'
                  className="flex-1 rounded-xl bg-transparent px-3 py-1.5 text-xs sm:text-sm text-white placeholder:text-white/40 focus:outline-none disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim() || isTutorThinking}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 transition-all disabled:opacity-40 shrink-0"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>Ask</span>
                </button>
              </form>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      <StudyObsidianSyncModal
        open={obsidianSyncOpen}
        onClose={() => setObsidianSyncOpen(false)}
        activeSyllabus={syllabus}
        activeTurns={turns}
        savedCourses={savedCourses}
        onShowToast={onShowToast}
      />
    </div>
  );
};

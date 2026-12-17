"use client";

import React, { useEffect, useState, useCallback, useMemo, useRef } from "react";
import dynamic from "next/dynamic";
import {
  AIProvider,
  AgentUndoSnapshot,
  AgentWorkspaceMutationPayload,
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_WORKSPACE_CONFIG,
  getWorkspaceConfig,
  HeroChatMessage,
  JourneyMilestone,
  normalizeVideoPreset,
  SectionGroup,
  SubTask,
  TaskItem,
  UserProfile,
  WorkspaceConfig,
  WorkspaceTab,
} from "@/types/taskit";
import { DEFAULT_PROFILE, INITIAL_SEED_TASKS } from "@/utils/seedData";
import { createClient, isSupabaseConfigured } from "@/utils/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { VideoBackground } from "@/components/background/VideoBackground";
import { TopNavBar } from "@/components/dashboard/TopNavBar";
import { LeftSidebarNav } from "@/components/dashboard/LeftSidebarNav";
import { GeminiHeroChat } from "@/components/ai/GeminiHeroChat";
import {
  addMinutesToTime,
  EnrichedMyDayBlock,
  getLocalDateYMD,
  getRoundedNowTime,
  isTaskDoneStatus,
  makeBlockId,
  parseTimeToMinutes,
  pruneAndSyncMyDaySchedule,
  syncTasksWithHeadersAndFilter,
} from "@/utils/myDayUtils";
import {
  buildMorningBriefPayload,
  getMinutesInTimezone,
  getTodayYmdInTimezone,
} from "@/utils/dailyBrief";
import { KiteFlyingLoader } from "@/components/ui/KiteBrand";
import { SpotifyProvider } from "@/components/player/SpotifyProvider";
import { MiniPlayerBar } from "@/components/player/MiniPlayerBar";
import { FocusFlightProvider } from "@/components/myview/FocusFlightProvider";
import { InFlightStudyWidget } from "@/components/myview/InFlightStudyWidget";
import type { SettingsTabId } from "@/components/settings/SettingsModal";
import { CheckCircle2 } from "lucide-react";

const TabLoader = () => (
  <div className="flex-1 flex items-center justify-center py-20">
    <KiteFlyingLoader label="loading view" compact />
  </div>
);

const CircularProgress = dynamic(
  () =>
    import("@/components/dashboard/CircularProgress").then(
      (m) => m.CircularProgress
    ),
  { ssr: false }
);

const TaskTable = dynamic(
  () => import("@/components/tasks/TaskTable").then((m) => m.TaskTable),
  { ssr: false, loading: TabLoader }
);

const MyDayView = dynamic(
  () => import("@/components/myday/MyDayView").then((m) => m.MyDayView),
  { ssr: false, loading: TabLoader }
);

const MyJourneyView = dynamic(
  () =>
    import("@/components/journey/MyJourneyView").then((m) => m.MyJourneyView),
  { ssr: false, loading: TabLoader }
);

const MyStatsView = dynamic(
  () => import("@/components/stats/MyStatsView").then((m) => m.MyStatsView),
  { ssr: false, loading: TabLoader }
);

const MyMailView = dynamic(
  () => import("@/components/mail/MyMailView").then((m) => m.MyMailView),
  { ssr: false, loading: TabLoader }
);

const MyPlayerView = dynamic(
  () => import("@/components/player/MyPlayerView").then((m) => m.MyPlayerView),
  { ssr: false, loading: TabLoader }
);

const StudyModeView = dynamic(
  () =>
    import("@/components/study/StudyModeView").then((m) => m.StudyModeView),
  { ssr: false, loading: TabLoader }
);

const ProWriteView = dynamic(
  () =>
    import("@/components/prowrite/ProWriteView").then((m) => m.ProWriteView),
  { ssr: false, loading: TabLoader }
);

const MyViewOverlay = dynamic(
  () =>
    import("@/components/myview/MyViewOverlay").then((m) => m.MyViewOverlay),
  { ssr: false }
);

const KiteMarketingPage = dynamic(
  () =>
    import("@/components/marketing/KiteMarketingPage").then(
      (m) => m.KiteMarketingPage
    ),
  { ssr: false, loading: TabLoader }
);

const GeminiSetupModal = dynamic(
  () =>
    import("@/components/ai/GeminiSetupModal").then((m) => m.GeminiSetupModal),
  { ssr: false }
);

const SettingsModal = dynamic(
  () =>
    import("@/components/settings/SettingsModal").then((m) => m.SettingsModal),
  { ssr: false }
);

const QuickCreateTaskModal = dynamic(
  () =>
    import("@/components/tasks/QuickCreateTaskModal").then(
      (m) => m.QuickCreateTaskModal
    ),
  { ssr: false }
);

const CanvasSyncModal = dynamic(
  () =>
    import("@/components/canvas/CanvasSyncModal").then(
      (m) => m.CanvasSyncModal
    ),
  { ssr: false }
);

const LOCAL_STORAGE_CONFIG_KEY = "taskit_workspace_config_v1";
const LOCAL_STORAGE_PROFILE_PREFS_KEY = "kite_profile_prefs_v1";
const HEADERS_SEEDED_STORAGE_KEY = "taskit_doc_headers_seeded_v1";
const GEMINI_API_KEY_STORAGE_KEY = "taskit_gemini_api_key_v1";
const AI_TEMP_DISABLED_SESSION_KEY = "taskit_ai_temp_disabled_v1";
const HERO_CHAT_MESSAGES_SESSION_KEY = "taskit_hero_chat_msgs_v1";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function generateUUID(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function buildDefaultHeaderRowsForTasks(
  userId: string,
  existingTasks: TaskItem[],
  sections = DEFAULT_WORKSPACE_CONFIG.sections
): { combined: TaskItem[]; createdHeaders: TaskItem[] } {
  const nowISO = new Date().toISOString();
  const combined: TaskItem[] = [];
  const createdHeaders: TaskItem[] = [];
  const placedTaskIds = new Set<string>();

  sections.forEach((sec) => {
    const headerItem: TaskItem = {
      id: generateUUID(),
      user_id: userId,
      title: `——— ${sec.label} ———`,
      content: "",
      status: "To Do",
      type: "General",
      priority: "Medium",
      due_date: null,
      estimated_minutes: 0,
      tags: [],
      notes: "",
      is_canvas_assignment: false,
      canvas_course_code: null,
      custom_properties: { is_header: true },
      section_group: sec.id,
      order_index: 0,
      completed_at: null,
      created_at: nowISO,
      updated_at: nowISO,
    };
    createdHeaders.push(headerItem);
    combined.push(headerItem);

    for (const t of existingTasks) {
      if (!placedTaskIds.has(t.id) && t.section_group === sec.id) {
        combined.push(t);
        placedTaskIds.add(t.id);
      }
    }
  });

  for (const t of existingTasks) {
    if (!placedTaskIds.has(t.id)) {
      combined.push(t);
      placedTaskIds.add(t.id);
    }
  }

  const indexed = combined.map((item, i) => ({
    ...item,
    order_index: i,
  }));

  const indexedHeaders = indexed.filter((item) =>
    Boolean(item.custom_properties?.is_header)
  );

  return { combined: indexed, createdHeaders: indexedHeaders };
}

export default function KiteWorkspacePage() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [tasks, setTasks] = useState<TaskItem[]>(INITIAL_SEED_TASKS);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("chat");
  const [myViewOpen, setMyViewOpen] = useState<boolean>(false);
  const [heroResetNonce, setHeroResetNonce] = useState<number>(0);
  const [queuedChatPrompt, setQueuedChatPrompt] = useState<{
    nonce: number;
    text: string;
  } | null>(null);
  const [queuedStudyTask, setQueuedStudyTask] = useState<TaskItem | null>(null);
  const [queuedStudyJump, setQueuedStudyJump] = useState<
    import("@/types/study").QueuedStudyJump | null
  >(null);
  const [pinnedMyViewTaskId, setPinnedMyViewTaskId] = useState<string | null>(
    null
  );
  const [localApiKey, setLocalApiKey] = useState<string>("");
  const [aiTemporarilyDisabled, setAiTemporarilyDisabled] =
    useState<boolean>(false);
  const [isGeminiSetupOpen, setIsGeminiSetupOpen] = useState<boolean>(false);
  const [heroMessages, setHeroMessages] = useState<HeroChatMessage[]>([]);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTabId>("customize");
  const [isNewTaskModalOpen, setIsNewTaskModalOpen] = useState<boolean>(false);
  const [newTaskDefaultSection] = useState<SectionGroup>("TODAY");
  const [customVideoVersion, setCustomVideoVersion] = useState<number>(0);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(false);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [isSyncingCanvas, setIsSyncingCanvas] = useState<boolean>(false);
  const [isCanvasSyncModalOpen, setIsCanvasSyncModalOpen] =
    useState<boolean>(false);
  const [isCommittingCanvas, setIsCommittingCanvas] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Persistent tracking of deleted task IDs to eliminate any re-query flicker
  const deletedTaskIdsRef = useRef<Set<string>>(new Set());
  // Tracks newly created or edited tasks whose Supabase write is still in-flight or retrying
  const pendingLocalTasksRef = useRef<Map<string, TaskItem>>(new Map());
  const hasAutoPromptedSetupRef = useRef<boolean>(false);
  const chatHydratedRef = useRef<boolean>(false);
  const lastLocalProfileWriteRef = useRef<number>(0);
  const authUserIdRef = useRef<string | null>(null);
  const authUserEmailRef = useRef<string>("");
  const profileRef = useRef<UserProfile>(profile);
  profileRef.current = profile;
  const tasksRef = useRef<TaskItem[]>(tasks);
  tasksRef.current = tasks;
  const workspaceConfigSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const pendingWorkspaceConfigJsonRef = useRef<Record<string, unknown> | null>(
    null
  );

  const workspaceConfig = useMemo(() => getWorkspaceConfig(profile), [profile]);

  const supabaseEnabled = isSupabaseConfigured();
  const canAccessWorkspace = isAuthenticated || !supabaseEnabled;

  const effectiveApiKey = useMemo(() => {
    const isNvKey = (k?: string | null): k is string =>
      Boolean(k && k.trim().startsWith("nvapi-") && k.trim().length >= 15);
    const isGemKey = (k?: string | null): k is string =>
      Boolean(k && k.trim().startsWith("AIza") && k.trim().length >= 15);

    const provider: AIProvider = workspaceConfig.aiProvider || "nvidia";
    const nvKey =
      (isNvKey(workspaceConfig.nvidiaApiKey)
        ? workspaceConfig.nvidiaApiKey
        : null) ||
      (profile.custom_ai_api_key?.startsWith("nvapi-")
        ? profile.custom_ai_api_key
        : null) ||
      (localApiKey?.startsWith("nvapi-") ? localApiKey : null) ||
      "";

    const gemKey =
      (isGemKey(workspaceConfig.geminiApiKey)
        ? workspaceConfig.geminiApiKey
        : null) ||
      (profile.custom_ai_api_key?.startsWith("AIza")
        ? profile.custom_ai_api_key
        : null) ||
      (localApiKey?.startsWith("AIza") ? localApiKey : null) ||
      "";

    if (provider === "nvidia") {
      return nvKey.trim();
    }
    return gemKey.trim();
  }, [
    workspaceConfig.aiProvider,
    workspaceConfig.nvidiaApiKey,
    workspaceConfig.geminiApiKey,
    profile.custom_ai_api_key,
    localApiKey,
  ]);

  const hasGeminiApiKey = effectiveApiKey.length >= 15;

  // Master synced task list: filters out stale past-due uncompleted tasks (matching TaskTable)
  // and recomputes section_group from the movable header rows above each task
  const syncedTasks = useMemo(
    () =>
      syncTasksWithHeadersAndFilter(tasks, {
        filterPastDue: false,
        hideCompleted: false,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      }),
    [tasks, workspaceConfig.sections]
  );

  // Exact visible task list on the active board (passed to AI Chat & MyDayView so they 100% match the Task Table)
  const visibleBoardTasks = useMemo(
    () =>
      syncTasksWithHeadersAndFilter(tasks, {
        filterPastDue: false,
        hideCompleted: !workspaceConfig.showCompletedTasks,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      }),
    [tasks, workspaceConfig.showCompletedTasks, workspaceConfig.sections]
  );

  const activeTaskCount = useMemo(
    () =>
      syncedTasks.filter((t) => {
        if (t.custom_properties?.is_header) return false;
        return !isTaskDoneStatus(t);
      }).length,
    [syncedTasks]
  );

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    const timer = setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 3500);
    return () => clearTimeout(timer);
  }, []);

  // Persist chat conversation in sessionStorage across tab switches & reloads
  useEffect(() => {
    if (!chatHydratedRef.current || typeof window === "undefined") return;
    try {
      const compact = heroMessages.slice(-40).map((m) => ({
        ...m,
        undoSnapshot: undefined,
      }));
      sessionStorage.setItem(
        HERO_CHAT_MESSAGES_SESSION_KEY,
        JSON.stringify(compact)
      );
    } catch {}
  }, [heroMessages]);

  // Auto-open Google AI API key setup prompt if user doesn't have a key set up and hasn't opted out
  useEffect(() => {
    if (!authChecked || !canAccessWorkspace) return;
    if (hasAutoPromptedSetupRef.current) return;
    hasAutoPromptedSetupRef.current = true;

    if (!hasGeminiApiKey && !aiTemporarilyDisabled) {
      setIsGeminiSetupOpen(true);
    }
  }, [authChecked, canAccessWorkspace, hasGeminiApiKey, aiTemporarilyDisabled]);

  // 1. Check Supabase session & fetch user data
  useEffect(() => {
    if (typeof window !== "undefined") {
      const urlParams = new URLSearchParams(window.location.search);
      const authError = urlParams.get("auth_error");
      const tabParam = urlParams.get("tab");
      const mailConnected = urlParams.get("mail_connected");
      const mailError = urlParams.get("mail_error");
      const isSpotifyCallback = urlParams.get("spotify_callback") === "1";
      let shouldCleanUrl = false;

      if (authError) {
        showToast(`Sign in error: ${authError}`);
        shouldCleanUrl = true;
      }
      if (tabParam === "mail") {
        setActiveTab("mail");
        shouldCleanUrl = true;
      }
      if (tabParam === "player") {
        setActiveTab("player");
        if (!isSpotifyCallback) {
          shouldCleanUrl = true;
        }
      }
      if (mailConnected) {
        showToast(`Connected mail account: ${mailConnected.replace(":", " — ")}`);
        setActiveTab("mail");
        shouldCleanUrl = true;
      }
      if (mailError) {
        showToast(`Mail connect error: ${mailError}`);
        setActiveTab("mail");
        shouldCleanUrl = true;
      }
      if (shouldCleanUrl && !isSpotifyCallback) {
        window.history.replaceState(
          {},
          document.title,
          window.location.pathname
        );
      }

      // Hydrate API key, temporary AI opt-out, and session chat history
      try {
        const savedKey = localStorage.getItem(GEMINI_API_KEY_STORAGE_KEY);
        if (savedKey) {
          setLocalApiKey(savedKey);
        }
      } catch {}

      try {
        const tempDisabled =
          sessionStorage.getItem(AI_TEMP_DISABLED_SESSION_KEY) === "true";
        if (tempDisabled) {
          setAiTemporarilyDisabled(true);
          setActiveTab("tasks");
        }
      } catch {}

      try {
        const savedMsgs = sessionStorage.getItem(HERO_CHAT_MESSAGES_SESSION_KEY);
        if (savedMsgs) {
          const parsedMsgs = JSON.parse(savedMsgs);
          if (Array.isArray(parsedMsgs)) {
            setHeroMessages(parsedMsgs);
          }
        }
      } catch {}
      chatHydratedRef.current = true;

      // Load cached customization & theme prefs from localStorage as immediate fallback
      try {
        const cached = localStorage.getItem(LOCAL_STORAGE_CONFIG_KEY);
        const cachedPrefsRaw = localStorage.getItem(LOCAL_STORAGE_PROFILE_PREFS_KEY);
        const cachedPrefs = cachedPrefsRaw ? JSON.parse(cachedPrefsRaw) : null;
        if (cached || cachedPrefs) {
          const parsedConfig = cached ? JSON.parse(cached) : {};
          setProfile((prev) => ({
            ...prev,
            ...(cachedPrefs || {}),
            custom_theme_json: {
              ...(prev.custom_theme_json || {}),
              ...parsedConfig,
            },
          }));
        }
      } catch {}
    }

    if (!isSupabaseConfigured()) {
      setAuthChecked(true);
      return;
    }

    const supabase = createClient();
    let realtimeChannel: RealtimeChannel | null = null;
    let lastRefetchTimestamp = 0;

    async function initSession(isRefetch = false) {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          authUserIdRef.current = user.id;
          authUserEmailRef.current = user.email || "";
          setIsAuthenticated(true);

          // 1. Fetch Profile
          const { data: dbProfile } = await supabase
            .from("profiles")
            .select("*")
            .eq("id", user.id)
            .maybeSingle();

          const hasRecentLocalWrite =
            Date.now() - lastLocalProfileWriteRef.current < 4000;

          if (dbProfile && !hasRecentLocalWrite) {
            setProfile((prev) => ({
              ...prev,
              ...dbProfile,
              video_bg_preset: normalizeVideoPreset(dbProfile.video_bg_preset),
              custom_theme_json:
                dbProfile.custom_theme_json || prev.custom_theme_json,
            }));
            if (typeof window !== "undefined") {
              try {
                if (dbProfile.custom_theme_json) {
                  localStorage.setItem(
                    LOCAL_STORAGE_CONFIG_KEY,
                    JSON.stringify(dbProfile.custom_theme_json)
                  );
                }
                localStorage.setItem(
                  LOCAL_STORAGE_PROFILE_PREFS_KEY,
                  JSON.stringify({
                    theme: dbProfile.theme,
                    ai_tone: dbProfile.ai_tone,
                    video_bg_preset: normalizeVideoPreset(dbProfile.video_bg_preset),
                    video_bg_dim: dbProfile.video_bg_dim,
                    video_bg_blur: dbProfile.video_bg_blur,
                    view_mode: dbProfile.view_mode,
                  })
                );
              } catch {}
            }
          } else if (!dbProfile) {
            const initialProfile = {
              id: user.id,
              email: user.email || "",
              full_name:
                user.user_metadata?.full_name ||
                user.user_metadata?.name ||
                null,
              avatar_url: user.user_metadata?.avatar_url || null,
              custom_theme_json:
                DEFAULT_WORKSPACE_CONFIG as unknown as Record<string, unknown>,
            };
            supabase.from("profiles").upsert(initialProfile).then();
            setProfile((prev) => ({
              ...prev,
              ...initialProfile,
            }));
          }

          // 2. Fetch Tasks & synchronize with movable section headers (NEVER wipe tasks on transient DB error)
          const { data: dbTasks, error: dbTasksError } = await supabase
            .from("tasks")
            .select("*")
            .eq("user_id", user.id)
            .order("order_index", { ascending: true });

          if (dbTasksError) {
            console.warn("Tasks fetch failed (preserving local list):", dbTasksError.message);
            return;
          }

          const dbTaskList = ((dbTasks || []) as TaskItem[])
            .map((t) => ({
              ...t,
              subtasks: Array.isArray(t.subtasks)
                ? t.subtasks
                : Array.isArray(t.custom_properties?.subtasks)
                ? (t.custom_properties.subtasks as SubTask[])
                : [],
            }))
            .filter((t) => !deletedTaskIdsRef.current.has(t.id));

          // Merge any still-pending local creates/edits so a tab-wake refetch NEVER drops unsaved work
          const mergedById = new Map<string, TaskItem>();
          for (const t of dbTaskList) {
            mergedById.set(t.id, t);
          }
          const pendingEntries = Array.from(pendingLocalTasksRef.current.values());
          for (const pending of pendingEntries) {
            if (deletedTaskIdsRef.current.has(pending.id)) {
              pendingLocalTasksRef.current.delete(pending.id);
              continue;
            }
            mergedById.set(pending.id, pending);
            // Retry flushing this pending task to Supabase in the background
            supabase
              .from("tasks")
              .upsert(
                {
                  id: pending.id,
                  user_id: user.id,
                  title: pending.title,
                  content: pending.content,
                  status: pending.status,
                  type: pending.type,
                  priority: pending.priority,
                  due_date: pending.due_date,
                  estimated_minutes: pending.estimated_minutes,
                  tags: pending.tags,
                  notes: pending.notes,
                  is_canvas_assignment: pending.is_canvas_assignment,
                  canvas_course_code: pending.canvas_course_code,
                  custom_properties: {
                    ...(pending.custom_properties || {}),
                    ...(pending.subtasks?.length
                      ? { subtasks: pending.subtasks }
                      : {}),
                  },
                  section_group: pending.section_group,
                  order_index: pending.order_index,
                  completed_at: pending.completed_at,
                  updated_at: pending.updated_at,
                },
                { onConflict: "id" }
              )
              .then(({ error }) => {
                if (!error) {
                  const latest = pendingLocalTasksRef.current.get(pending.id);
                  if (latest && latest.updated_at === pending.updated_at) {
                    pendingLocalTasksRef.current.delete(pending.id);
                  }
                }
              });
          }

          const rawLoadedTasks = Array.from(mergedById.values()).sort(
            (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)
          );

          const activeSections =
            getWorkspaceConfig(dbProfile || DEFAULT_PROFILE).sections ||
            DEFAULT_WORKSPACE_CONFIG.sections;

          const loadedTasks = syncTasksWithHeadersAndFilter(rawLoadedTasks, {
            filterPastDue: false,
            hideCompleted: false,
            defaultSectionGroup: activeSections[0]?.id || "TODAY",
          });

          const hasAnyHeaderRow = loadedTasks.some((t) =>
            Boolean(t.custom_properties?.is_header)
          );
          const alreadySeeded =
            typeof window !== "undefined" &&
            localStorage.getItem(`${HEADERS_SEEDED_STORAGE_KEY}_${user.id}`) ===
              "true";

          if (!hasAnyHeaderRow && !alreadySeeded && !isRefetch) {
            if (typeof window !== "undefined") {
              localStorage.setItem(
                `${HEADERS_SEEDED_STORAGE_KEY}_${user.id}`,
                "true"
              );
            }

            const { combined, createdHeaders } = buildDefaultHeaderRowsForTasks(
              user.id,
              loadedTasks,
              activeSections
            );
            setTasks(combined);

            if (createdHeaders.length > 0) {
              const payload = createdHeaders.map((h) => ({
                id: h.id,
                user_id: user.id,
                title: h.title,
                content: "",
                status: h.status,
                type: h.type,
                priority: h.priority,
                due_date: null,
                estimated_minutes: 0,
                tags: [],
                notes: "",
                is_canvas_assignment: false,
                canvas_course_code: null,
                custom_properties: { is_header: true },
                section_group: h.section_group,
                order_index: h.order_index,
              }));

              await supabase.from("tasks").insert(payload);

              for (const item of combined) {
                if (!createdHeaders.some((h) => h.id === item.id)) {
                  supabase
                    .from("tasks")
                    .update({
                      order_index: item.order_index,
                      section_group: item.section_group,
                    })
                    .eq("id", item.id)
                    .then();
                }
              }
            }
          } else {
            setTasks(loadedTasks);
            if (hasAnyHeaderRow && typeof window !== "undefined") {
              localStorage.setItem(
                `${HEADERS_SEEDED_STORAGE_KEY}_${user.id}`,
                "true"
              );
            }
          }

          // 3. Setup Supabase Realtime Multi-Device Sync Channel
          if (!realtimeChannel) {
            realtimeChannel = supabase
              .channel(`kite-cross-device-${user.id}`)
              .on(
                "postgres_changes",
                {
                  event: "*",
                  schema: "public",
                  table: "tasks",
                  filter: `user_id=eq.${user.id}`,
                },
                (payload) => {
                  if (payload.eventType === "INSERT") {
                    const rawNew = payload.new as TaskItem;
                    if (deletedTaskIdsRef.current.has(rawNew.id)) return;
                    if (pendingLocalTasksRef.current.has(rawNew.id)) return;
                    const newTask: TaskItem = {
                      ...rawNew,
                      subtasks: Array.isArray(rawNew.subtasks)
                        ? rawNew.subtasks
                        : Array.isArray(rawNew.custom_properties?.subtasks)
                        ? (rawNew.custom_properties.subtasks as SubTask[])
                        : [],
                    };
                    setTasks((prev) => {
                      if (prev.some((t) => t.id === newTask.id)) return prev;
                      const next = [...prev, newTask];
                      return next.sort(
                        (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)
                      );
                    });
                  } else if (payload.eventType === "UPDATE") {
                    const rawUpdated = payload.new as TaskItem;
                    if (deletedTaskIdsRef.current.has(rawUpdated.id)) return;
                    if (pendingLocalTasksRef.current.has(rawUpdated.id)) return;
                    const normalizedSubtasks = Array.isArray(rawUpdated.subtasks)
                      ? rawUpdated.subtasks
                      : Array.isArray(rawUpdated.custom_properties?.subtasks)
                      ? (rawUpdated.custom_properties.subtasks as SubTask[])
                      : undefined;
                    setTasks((prev) => {
                      const exists = prev.some((t) => t.id === rawUpdated.id);
                      if (!exists) {
                        return [
                          ...prev,
                          {
                            ...rawUpdated,
                            subtasks: normalizedSubtasks ?? [],
                          },
                        ].sort(
                          (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0)
                        );
                      }
                      return prev.map((t) =>
                        t.id === rawUpdated.id
                          ? {
                              ...t,
                              ...rawUpdated,
                              subtasks:
                                normalizedSubtasks !== undefined
                                  ? normalizedSubtasks
                                  : t.subtasks || [],
                            }
                          : t
                      );
                    });
                  } else if (payload.eventType === "DELETE") {
                    const delId = (payload.old as { id?: string })?.id;
                    if (delId) {
                      deletedTaskIdsRef.current.add(delId);
                      pendingLocalTasksRef.current.delete(delId);
                      setTasks((prev) => prev.filter((t) => t.id !== delId));
                    }
                  }
                }
              )
              .on(
                "postgres_changes",
                {
                  event: "UPDATE",
                  schema: "public",
                  table: "profiles",
                  filter: `id=eq.${user.id}`,
                },
                (payload) => {
                  const updatedProfile = payload.new as UserProfile;
                  if (updatedProfile) {
                    setProfile((prev) => ({
                      ...prev,
                      ...updatedProfile,
                      video_bg_preset: normalizeVideoPreset(
                        updatedProfile.video_bg_preset
                      ),
                      custom_theme_json:
                        updatedProfile.custom_theme_json ||
                        prev.custom_theme_json,
                    }));
                    if (
                      updatedProfile.custom_theme_json &&
                      typeof window !== "undefined"
                    ) {
                      try {
                        localStorage.setItem(
                          LOCAL_STORAGE_CONFIG_KEY,
                          JSON.stringify(updatedProfile.custom_theme_json)
                        );
                      } catch {}
                    }
                  }
                }
              )
              .subscribe();
          }
        } else {
          setIsAuthenticated(false);
          setTasks([]);
        }
      } catch (err) {
        console.error("Auth init / sync error:", err);
      } finally {
        setAuthChecked(true);
      }
    }

    initSession(false);

    // 4. Tab Visibility & Window Focus Auto-Resync (fallback behind Supabase Realtime)
    const handleVisibilityOrFocus = () => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      const now = Date.now();
      // Throttle full DB re-queries to at most once every 60 seconds (Realtime handles live sync)
      if (now - lastRefetchTimestamp < 60000) return;
      lastRefetchTimestamp = now;
      initSession(true);
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleVisibilityOrFocus);
      document.addEventListener("visibilitychange", handleVisibilityOrFocus);
    }

    // 5. Auth State Listener
    const {
      data: { subscription: authListener },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        setIsAuthenticated(true);
        if (event === "SIGNED_IN" || event === "USER_UPDATED") {
          initSession(true);
        }
      } else {
        setIsAuthenticated(false);
        setTasks([]);
      }
    });

    return () => {
      authListener.unsubscribe();
      if (realtimeChannel) {
        supabase.removeChannel(realtimeChannel);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleVisibilityOrFocus);
        document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
      }
    };
  }, []);

  // 2. Apply theme & custom colors to html element
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", profile.theme);

    const customColors = workspaceConfig.customThemeColors;
    if (customColors) {
      root.style.setProperty("--bg-base", customColors.bgBase);
      root.style.setProperty("--surface", customColors.surface);
      root.style.setProperty("--accent", customColors.accent);
      root.style.setProperty("--primary", customColors.primary);
      root.style.setProperty("--highlight", customColors.highlight);
    } else {
      root.style.removeProperty("--bg-base");
      root.style.removeProperty("--surface");
      root.style.removeProperty("--accent");
      root.style.removeProperty("--primary");
      root.style.removeProperty("--highlight");
    }
  }, [profile.theme, workspaceConfig.customThemeColors]);

  // 3. Update Profile
  const handleUpdateProfile = useCallback(
    async (updates: Partial<UserProfile>) => {
      const finalUpdates: Partial<UserProfile> = { ...updates };
      if (finalUpdates.theme === "sharingan" && !finalUpdates.ai_tone) {
        finalUpdates.ai_tone = "killer_bee";
      }

      lastLocalProfileWriteRef.current = Date.now();

      setProfile((prev) => {
        const nextProfile = { ...prev, ...finalUpdates };
        if (typeof window !== "undefined") {
          try {
            localStorage.setItem(
              LOCAL_STORAGE_PROFILE_PREFS_KEY,
              JSON.stringify({
                theme: nextProfile.theme,
                ai_tone: nextProfile.ai_tone,
                video_bg_preset: normalizeVideoPreset(
                  nextProfile.video_bg_preset
                ),
                video_bg_dim: nextProfile.video_bg_dim,
                video_bg_blur: nextProfile.video_bg_blur,
                view_mode: nextProfile.view_mode,
              })
            );
          } catch {}
        }
        return nextProfile;
      });

      if (isSupabaseConfigured() && isAuthenticated) {
        try {
          const supabase = createClient();
          const {
            data: { user },
          } = await supabase.auth.getUser();
          const targetId =
            user?.id || (profile.id !== "user-default" ? profile.id : null);
          if (targetId) {
            const { data: updatedRows, error: updateErr } = await supabase
              .from("profiles")
              .update(finalUpdates)
              .eq("id", targetId)
              .select("id");

            if (updateErr || !updatedRows || updatedRows.length === 0) {
              await supabase.from("profiles").upsert({
                id: targetId,
                email: user?.email || profile.email || "",
                ...finalUpdates,
              });
            }
          }
        } catch (err) {
          console.warn("Profile update error:", err);
        }
      }

      if (updates.theme === "sharingan") {
        showToast(
          "Switched to Sharingan Eye — Killer Bee has entered the chat! Bakayaro! Konoyaro!"
        );
      }
    },
    [isAuthenticated, profile.id, profile.email, showToast]
  );

  // 4. Update Workspace Customization Config (persisted in localStorage + debounced Supabase write)
  const handleUpdateWorkspaceConfig = useCallback(
    async (updates: Partial<WorkspaceConfig>) => {
      lastLocalProfileWriteRef.current = Date.now();
      const prevProfile = profileRef.current;
      const currentConfig = getWorkspaceConfig(prevProfile);
      const mergedConfig: WorkspaceConfig = {
        ...currentConfig,
        ...updates,
        columnHeaders: {
          ...currentConfig.columnHeaders,
          ...(updates.columnHeaders || {}),
        },
      };

      const nextJsonSnapshot = mergedConfig as unknown as Record<string, unknown>;
      const fallbackProfileId =
        prevProfile.id !== "user-default" ? prevProfile.id : null;
      const fallbackEmail = prevProfile.email || "";

      const nextProfile: UserProfile = {
        ...prevProfile,
        custom_theme_json: nextJsonSnapshot,
      };
      profileRef.current = nextProfile;
      setProfile(nextProfile);

      pendingWorkspaceConfigJsonRef.current = nextJsonSnapshot;

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(
            LOCAL_STORAGE_CONFIG_KEY,
            JSON.stringify(nextJsonSnapshot)
          );
        } catch {}
      }

      if (isSupabaseConfigured() && isAuthenticated) {
        if (workspaceConfigSaveTimerRef.current) {
          clearTimeout(workspaceConfigSaveTimerRef.current);
        }
        workspaceConfigSaveTimerRef.current = setTimeout(async () => {
          const payloadJson = pendingWorkspaceConfigJsonRef.current;
          if (!payloadJson) return;
          try {
            const supabase = createClient();
            let targetId = authUserIdRef.current || fallbackProfileId;
            let email = authUserEmailRef.current || fallbackEmail;
            if (!targetId) {
              const {
                data: { user },
              } = await supabase.auth.getUser();
              if (user) {
                authUserIdRef.current = user.id;
                authUserEmailRef.current = user.email || "";
                targetId = user.id;
                email = user.email || email;
              }
            }
            if (targetId) {
              const { data: updatedRows, error: updateErr } = await supabase
                .from("profiles")
                .update({ custom_theme_json: payloadJson })
                .eq("id", targetId)
                .select("id");

              if (updateErr || !updatedRows || updatedRows.length === 0) {
                await supabase.from("profiles").upsert({
                  id: targetId,
                  email,
                  custom_theme_json: payloadJson,
                });
              }
            }
          } catch (err) {
            console.warn("Debounced workspace config save error:", err);
          }
        }, 800);
      }
    },
    [isAuthenticated]
  );

  // Atomic, race-free Supabase persistence helper for any created or edited task/header row.
  // Uses upsert(onConflict: "id") so rapid inline edits right after "+ New Task" NEVER race and hit 0 rows,
  // and keeps the task in pendingLocalTasksRef until Supabase confirms the write!
  const persistTaskRowToSupabase = useCallback(
    async (task: TaskItem, attempt = 0): Promise<void> => {
      if (!isSupabaseConfigured() || !isAuthenticated) return;
      if (deletedTaskIdsRef.current.has(task.id)) {
        pendingLocalTasksRef.current.delete(task.id);
        return;
      }
      pendingLocalTasksRef.current.set(task.id, task);

      try {
        const supabase = createClient();
        let targetUserId =
          authUserIdRef.current ||
          (profileRef.current.id !== "user-default"
            ? profileRef.current.id
            : null);
        if (!targetUserId) {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          targetUserId = user?.id || null;
          if (targetUserId) authUserIdRef.current = targetUserId;
        }
        if (!targetUserId) return;

        // Always persist the LATEST local version of this task in case another edit arrived while awaiting auth
        const latest = pendingLocalTasksRef.current.get(task.id) || task;
        if (deletedTaskIdsRef.current.has(latest.id)) {
          pendingLocalTasksRef.current.delete(latest.id);
          return;
        }

        const mergedCustomProps: Record<string, unknown> = {
          ...(latest.custom_properties || {}),
          ...(latest.subtasks?.length ? { subtasks: latest.subtasks } : {}),
        };

        const { error } = await supabase.from("tasks").upsert(
          {
            id: latest.id,
            user_id: targetUserId,
            title: latest.title,
            content: latest.content,
            status: latest.status,
            type: latest.type,
            priority: latest.priority,
            due_date: latest.due_date,
            estimated_minutes: latest.estimated_minutes,
            tags: latest.tags,
            notes: latest.notes,
            is_canvas_assignment: latest.is_canvas_assignment,
            canvas_course_code: latest.canvas_course_code,
            custom_properties: mergedCustomProps,
            section_group: latest.section_group,
            order_index: latest.order_index,
            completed_at: latest.completed_at,
            updated_at: latest.updated_at,
          },
          { onConflict: "id" }
        );

        if (error) {
          console.warn(
            `Task upsert error (attempt ${attempt + 1}):`,
            error.message
          );
          if (attempt < 2) {
            setTimeout(() => {
              const curr = pendingLocalTasksRef.current.get(latest.id);
              if (curr && !deletedTaskIdsRef.current.has(latest.id)) {
                persistTaskRowToSupabase(curr, attempt + 1);
              }
            }, 1500 * (attempt + 1));
          }
          return;
        }

        // Only clear pending status if no newer edit has arrived while this request was in flight
        const after = pendingLocalTasksRef.current.get(latest.id);
        if (after && after.updated_at === latest.updated_at) {
          pendingLocalTasksRef.current.delete(latest.id);
        }
      } catch (err) {
        console.warn("Task upsert exception:", err);
        if (attempt < 2) {
          setTimeout(() => {
            const curr = pendingLocalTasksRef.current.get(task.id);
            if (curr && !deletedTaskIdsRef.current.has(task.id)) {
              persistTaskRowToSupabase(curr, attempt + 1);
            }
          }, 1500 * (attempt + 1));
        }
      }
    },
    [isAuthenticated]
  );

  // 5. Create Task (from Modal, Journey, or Copilot) with real UUID
  const handleCreateTask = useCallback(
    async (newTaskInput: Omit<TaskItem, "id" | "created_at" | "updated_at">) => {
      const nowISO = new Date().toISOString();
      const newUuid = generateUUID();
      const created: TaskItem = {
        ...newTaskInput,
        id: newUuid,
        created_at: nowISO,
        updated_at: nowISO,
      };

      const targetSection = (created.section_group || "TODAY").toUpperCase();
      const copy = [...tasksRef.current];
      const headerIdx = copy.findIndex(
        (t) =>
          Boolean(t.custom_properties?.is_header) &&
          (t.section_group || "").toUpperCase() === targetSection
      );
      if (headerIdx !== -1) {
        let insertIdx = copy.length;
        for (let i = headerIdx + 1; i < copy.length; i++) {
          if (copy[i].custom_properties?.is_header) {
            insertIdx = i;
            break;
          }
        }
        copy.splice(insertIdx, 0, created);
      } else {
        copy.push(created);
      }

      const insertedList = syncTasksWithHeadersAndFilter(copy, {
        filterPastDue: false,
        hideCompleted: false,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      });
      const syncedCreated =
        insertedList.find((t) => t.id === newUuid) || created;

      tasksRef.current = insertedList;
      setTasks(insertedList);
      showToast(`Added to my tasks: "${syncedCreated.title}"`);

      await persistTaskRowToSupabase(syncedCreated);
    },
    [showToast, workspaceConfig.sections, persistTaskRowToSupabase]
  );

  // 6a. Inline Create Task Row directly in Table (at bottom or right after a specific row/header)
  const handleInlineCreateTask = useCallback(
    (afterRowId?: string): string => {
      const nowISO = new Date().toISOString();
      const newUuid = generateUUID();
      const defaultStatus = workspaceConfig.statuses[0]?.label || "To Do";
      const defaultType = workspaceConfig.types[0]?.label || "General";
      const defaultPriority = workspaceConfig.priorities[2]?.label || "Medium";

      const currentList = tasksRef.current;
      let insertOrderIndex = currentList.length;
      const afterIdx = afterRowId
        ? currentList.findIndex((t) => t.id === afterRowId)
        : -1;
      if (afterIdx !== -1) {
        insertOrderIndex = afterIdx + 1;
      }

      const created: TaskItem = {
        id: newUuid,
        user_id: authUserIdRef.current || profile.id,
        title: "New Task",
        content: "",
        status: defaultStatus,
        type: defaultType,
        priority: defaultPriority,
        due_date: nowISO,
        estimated_minutes: 30,
        tags: [],
        notes: "",
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {},
        section_group: "TODAY",
        order_index: insertOrderIndex,
        completed_at: null,
        created_at: nowISO,
        updated_at: nowISO,
        subtasks: [],
      };

      const rawCopy = [...currentList];
      if (afterIdx !== -1) {
        rawCopy.splice(afterIdx + 1, 0, created);
      } else {
        rawCopy.push(created);
      }

      const nextList = syncTasksWithHeadersAndFilter(rawCopy, {
        filterPastDue: false,
        hideCompleted: false,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      });

      const syncedCreated =
        nextList.find((item) => item.id === newUuid) || created;

      tasksRef.current = nextList;
      setTasks(nextList);
      persistTaskRowToSupabase(syncedCreated);

      return newUuid;
    },
    [workspaceConfig, profile.id, persistTaskRowToSupabase]
  );

  // 6b. Inline Create Movable Header Row directly in Table
  const handleInlineCreateHeader = useCallback(
    (afterRowId?: string, defaultTitle?: string): string => {
      const nowISO = new Date().toISOString();
      const newUuid = generateUUID();
      const headerTitle = defaultTitle || "——— ✨ NEW HEADER ✨ ———";

      const currentList = tasksRef.current;
      let insertOrderIndex = currentList.length;
      const afterIdx = afterRowId
        ? currentList.findIndex((t) => t.id === afterRowId)
        : -1;
      if (afterIdx !== -1) {
        insertOrderIndex = afterIdx + 1;
      }

      const createdHeader: TaskItem = {
        id: newUuid,
        user_id: authUserIdRef.current || profile.id,
        title: headerTitle,
        content: "",
        status: "To Do",
        type: "General",
        priority: "Medium",
        due_date: null,
        estimated_minutes: 0,
        tags: [],
        notes: "",
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: { is_header: true },
        section_group: "TODAY",
        order_index: insertOrderIndex,
        completed_at: null,
        created_at: nowISO,
        updated_at: nowISO,
        subtasks: [],
      };

      const rawCopy = [...currentList];
      if (afterIdx !== -1) {
        rawCopy.splice(afterIdx + 1, 0, createdHeader);
      } else {
        rawCopy.push(createdHeader);
      }

      const nextList = syncTasksWithHeadersAndFilter(rawCopy, {
        filterPastDue: false,
        hideCompleted: false,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      });

      const syncedHeader =
        nextList.find((item) => item.id === newUuid) || createdHeader;

      tasksRef.current = nextList;
      setTasks(nextList);
      persistTaskRowToSupabase(syncedHeader);

      return newUuid;
    },
    [profile.id, workspaceConfig.sections, persistTaskRowToSupabase]
  );

  // 7. Update Task or Header Row (and keep myDaySchedule synced!)
  const handleUpdateTask = useCallback(
    async (taskId: string, updates: Partial<TaskItem>) => {
      // Do not update or resurrect a deleted row
      if (deletedTaskIdsRef.current.has(taskId)) return;

      const nowISO = new Date().toISOString();
      const mapped = tasksRef.current.map((t) =>
        t.id === taskId ? { ...t, ...updates, updated_at: nowISO } : t
      );
      const updatedSnapshot = syncTasksWithHeadersAndFilter(mapped, {
        filterPastDue: false,
        hideCompleted: false,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      });
      tasksRef.current = updatedSnapshot;
      setTasks(updatedSnapshot);

      // Keep myDaySchedule blocks synchronized whenever a task's title, priority, type, or status changes
      if (workspaceConfig.myDaySchedule?.blocks?.length) {
        const activeVisible = updatedSnapshot.filter(
          (t) =>
            !t.custom_properties?.is_header &&
            (workspaceConfig.showCompletedTasks || !isTaskDoneStatus(t))
        );
        const syncedSched = pruneAndSyncMyDaySchedule(
          workspaceConfig.myDaySchedule,
          activeVisible,
          getLocalDateYMD()
        );
        if (syncedSched) {
          handleUpdateWorkspaceConfig({
            myDaySchedule: {
              ...syncedSched,
              updatedAt: nowISO,
            },
          });
        }
      }

      const updatedTask = updatedSnapshot.find((t) => t.id === taskId);
      if (updatedTask) {
        await persistTaskRowToSupabase(updatedTask);
      }
    },
    [
      workspaceConfig.sections,
      workspaceConfig.myDaySchedule,
      workspaceConfig.showCompletedTasks,
      handleUpdateWorkspaceConfig,
      persistTaskRowToSupabase,
    ]
  );

  // 8. Delete Task or Header Row - exact ID delete only (NEVER deletes other tasks with the same title!)
  const handleDeleteTask = useCallback(
    async (taskId: string) => {
      // Instantly track in deleted set so no real-time or sync payload brings it back
      deletedTaskIdsRef.current.add(taskId);
      pendingLocalTasksRef.current.delete(taskId);

      const target = tasksRef.current.find((t) => t.id === taskId);
      const remaining = syncTasksWithHeadersAndFilter(
        tasksRef.current.filter((t) => t.id !== taskId),
        {
          filterPastDue: false,
          hideCompleted: false,
          defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
        }
      );
      tasksRef.current = remaining;
      setTasks(remaining);

      if (selectedTaskId === taskId) {
        setSelectedTaskId(null);
      }
      if (target) {
        showToast(`Deleted "${target.title}"`);
      }

      // Immediately prune deleted task from myDaySchedule so it never lingers
      if (workspaceConfig.myDaySchedule?.blocks?.length) {
        const activeRemaining = remaining.filter(
          (t) =>
            !t.custom_properties?.is_header &&
            (workspaceConfig.showCompletedTasks || !isTaskDoneStatus(t))
        );
        const syncedSched = pruneAndSyncMyDaySchedule(
          workspaceConfig.myDaySchedule,
          activeRemaining,
          getLocalDateYMD()
        );
        if (
          syncedSched &&
          syncedSched.blocks.length !==
            workspaceConfig.myDaySchedule.blocks.length
        ) {
          handleUpdateWorkspaceConfig({
            myDaySchedule: {
              ...syncedSched,
              updatedAt: new Date().toISOString(),
            },
          });
        }
      }

      if (isSupabaseConfigured() && isAuthenticated) {
        try {
          const supabase = createClient();
          if (UUID_REGEX.test(taskId)) {
            await supabase.from("tasks").delete().eq("id", taskId);
          }
        } catch (err) {
          console.error("Delete task error:", err);
        }
      }
    },
    [
      selectedTaskId,
      showToast,
      isAuthenticated,
      workspaceConfig.sections,
      workspaceConfig.myDaySchedule,
      workspaceConfig.showCompletedTasks,
      handleUpdateWorkspaceConfig,
    ]
  );

  // 9. Reorder Tasks & Movable Headers (persists ONLY changed rows to Supabase)
  const handleReorderTasks = useCallback(
    (newTasks: TaskItem[]) => {
      const prevById = new Map(tasksRef.current.map((t) => [t.id, t]));
      const indexed = syncTasksWithHeadersAndFilter(newTasks, {
        filterPastDue: false,
        hideCompleted: false,
        defaultSectionGroup: workspaceConfig.sections[0]?.id || "TODAY",
      });
      setTasks(indexed);

      if (isSupabaseConfigured() && isAuthenticated) {
        const supabase = createClient();
        for (const item of indexed) {
          const prev = prevById.get(item.id);
          if (
            prev &&
            prev.order_index === item.order_index &&
            prev.section_group === item.section_group
          ) {
            continue;
          }
          if (UUID_REGEX.test(item.id)) {
            supabase
              .from("tasks")
              .update({
                order_index: item.order_index,
                section_group: item.section_group,
              })
              .eq("id", item.id)
              .then();
          }
        }
      }
    },
    [isAuthenticated, workspaceConfig.sections]
  );

  // 10. Canvas Assignment Sync with User Selection Modal
  const handleOpenCanvasSyncModal = useCallback(() => {
    setIsCanvasSyncModalOpen(true);
  }, []);

  const handleCloseCanvasSyncModal = useCallback(() => {
    setIsCanvasSyncModalOpen(false);
  }, []);

  const handleCommitCanvasSelected = useCallback(
    async (selectedTasks: TaskItem[]) => {
      if (!selectedTasks || selectedTasks.length === 0) return;
      setIsCommittingCanvas(true);
      try {
        const clientDate = new Date().toISOString();

        // 1. Commit to Supabase / Backend via /api/sync/canvas
        const res = await fetch("/api/sync/canvas", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "commit",
            canvasFeedUrl: profile.canvas_feed_url || "",
            selectedTasks,
            clientDate,
          }),
        });
        const data = await res.json();
        if (!data.success) {
          throw new Error(data.error || "Failed to commit Canvas assignments");
        }

        const savedTasks: TaskItem[] =
          Array.isArray(data.tasks) && data.tasks.length > 0
            ? data.tasks
            : selectedTasks;

        // 2. Update React tasks state (add new or update existing in place)
        setTasks((prev) => {
          const toUpdateMap = new Map<string, TaskItem>();
          const toAdd: TaskItem[] = [];

          for (const item of savedTasks) {
            const itemUid = item.custom_properties?.canvas_uid;
            const normTitle = item.title.trim().toLowerCase();

            const existing = prev.find(
              (t) =>
                t.id === item.id ||
                (itemUid && t.custom_properties?.canvas_uid === itemUid) ||
                t.title.trim().toLowerCase() === normTitle
            );

            if (existing) {
              toUpdateMap.set(existing.id, {
                ...existing,
                ...item,
                id: existing.id,
              });
            } else {
              toAdd.push(item);
            }
          }

          const updated = prev.map((t) =>
            toUpdateMap.has(t.id) ? toUpdateMap.get(t.id)! : t
          );
          return [...updated, ...toAdd];
        });

        showToast(
          `Added ${selectedTasks.length} Canvas assignment${
            selectedTasks.length > 1 ? "s" : ""
          } to your board!`
        );
        setIsCanvasSyncModalOpen(false);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Sync error";
        showToast(`Canvas commit error: ${msg}`);
      } finally {
        setIsCommittingCanvas(false);
      }
    },
    [profile.canvas_feed_url, showToast]
  );

  const handleSyncCanvasTasks = useCallback(
    async (_feedUrl?: string) => {
      handleOpenCanvasSyncModal();
      return { count: 0, usedDemoFeed: false };
    },
    [handleOpenCanvasSyncModal]
  );

  const handlePurgeOverdueCanvasTasks = useCallback(
    async (taskIds: string[]) => {
      if (!taskIds || taskIds.length === 0) return;
      for (const id of taskIds) {
        await handleDeleteTask(id);
      }
      showToast(
        `Removed ${taskIds.length} old overdue Canvas task${
          taskIds.length === 1 ? "" : "s"
        }`
      );
    },
    [handleDeleteTask, showToast]
  );

  // 11a. Toggle temporary session-scoped AI opt-out (always switchable in Settings -> AI)
  const handleSetAiTemporarilyDisabled = useCallback(
    (disabled: boolean) => {
      setAiTemporarilyDisabled(disabled);
      if (typeof window !== "undefined") {
        try {
          if (disabled) {
            sessionStorage.setItem(AI_TEMP_DISABLED_SESSION_KEY, "true");
          } else {
            sessionStorage.removeItem(AI_TEMP_DISABLED_SESSION_KEY);
          }
        } catch {}
      }

      if (disabled) {
        setIsGeminiSetupOpen(false);
        setActiveTab((prev) => (prev === "chat" ? "tasks" : prev));
        showToast(
          "AI features hidden for this session. Switch back anytime in Customize → AI."
        );
      } else {
        setActiveTab("chat");
        showToast("Gemini AI Workspace Agent enabled!");
      }
    },
    [showToast]
  );

  // 11b. Save or clear AI API key across localStorage, profile, and workspaceConfig
  const handleSaveApiKey = useCallback(
    (key: string | null, provider?: AIProvider, nvidiaModel?: string) => {
      const cleaned = key ? key.trim() : null;
      setLocalApiKey(cleaned || "");

      if (typeof window !== "undefined") {
        try {
          if (cleaned) {
            localStorage.setItem(GEMINI_API_KEY_STORAGE_KEY, cleaned);
          } else {
            localStorage.removeItem(GEMINI_API_KEY_STORAGE_KEY);
          }
        } catch {}
      }

      const detectedProvider: AIProvider =
        provider ||
        (cleaned?.startsWith("nvapi-")
          ? "nvidia"
          : cleaned?.startsWith("AIza")
          ? "gemini"
          : workspaceConfig.aiProvider || "nvidia");

      handleUpdateProfile({ custom_ai_api_key: cleaned });
      handleUpdateWorkspaceConfig({
        aiProvider: detectedProvider,
        ...(nvidiaModel ? { nvidiaModel } : {}),
        ...(detectedProvider === "nvidia"
          ? { nvidiaApiKey: cleaned }
          : { geminiApiKey: cleaned }),
      });

      if (cleaned) {
        setAiTemporarilyDisabled(false);
        if (typeof window !== "undefined") {
          try {
            sessionStorage.removeItem(AI_TEMP_DISABLED_SESSION_KEY);
          } catch {}
        }
        setIsGeminiSetupOpen(false);
        setActiveTab("chat");
        showToast(
          detectedProvider === "nvidia"
            ? "NVIDIA NIM connected (Free Inference on Leading Models)!"
            : "Google Gemini connected!"
        );
      } else {
        showToast("Removed saved AI API key.");
      }
    },
    [
      handleUpdateProfile,
      handleUpdateWorkspaceConfig,
      showToast,
      workspaceConfig.aiProvider,
    ]
  );

  // 11c. Apply live mutations executed by the Gemini Workspace Agent & persist to Supabase
  const handleApplyAgentMutation = useCallback(
    (mutation: AgentWorkspaceMutationPayload): AgentUndoSnapshot => {
      const tm = mutation.tasksMutation;
      const currentTasks = tasksRef.current;

      const snapshotTasks = currentTasks.map((t) => ({
        ...t,
        tags: [...(t.tags || [])],
        custom_properties: { ...(t.custom_properties || {}) },
      }));
      const snapshotConfig: WorkspaceConfig = JSON.parse(
        JSON.stringify(workspaceConfig)
      );
      const snapshotProfile: UserProfile = {
        ...profile,
        custom_theme_json: snapshotConfig as unknown as Record<string, unknown>,
      };

      const deletedSet = new Set(tm?.deletedTaskIds || []);
      const modifiedById = new Map(
        (tm?.modifiedTasks || []).map((m) => [m.id, m])
      );
      const addedById = new Map((tm?.addedTasks || []).map((a) => [a.id, a]));
      const updatedOrderById = new Map(
        (tm?.updatedTasks || []).map((u) => [u.id, u])
      );

      const undoSnapshot: AgentUndoSnapshot = {
        tasks: snapshotTasks,
        profile: snapshotProfile,
        workspaceConfig: snapshotConfig,
        addedTaskIds: (tm?.addedTasks || []).map((a) => a.id),
        deletedTasks: snapshotTasks.filter((t) => deletedSet.has(t.id)),
        modifiedBefore: snapshotTasks.filter((t) => modifiedById.has(t.id)),
      };

      if (tm) {
        for (const delId of tm.deletedTaskIds) {
          deletedTaskIdsRef.current.add(delId);
          if (selectedTaskId === delId) {
            setSelectedTaskId(null);
          }
        }

        // Non-destructive merge: apply deletions, modifications, additions, and order updates
        // while preserving any completed/hidden tasks that weren't in the filtered chat view.
        setTasks((prev) => {
          const merged: TaskItem[] = [];
          const seenIds = new Set<string>();

          for (const existing of prev) {
            if (deletedSet.has(existing.id)) continue;
            const mod = modifiedById.get(existing.id);
            const ord = updatedOrderById.get(existing.id);
            if (mod) {
              merged.push({
                ...existing,
                ...mod,
                subtasks: mod.subtasks ?? existing.subtasks ?? [],
                custom_properties: {
                  ...(existing.custom_properties || {}),
                  ...(mod.custom_properties || {}),
                  ...((mod.subtasks ?? existing.subtasks)
                    ? { subtasks: mod.subtasks ?? existing.subtasks }
                    : {}),
                },
              });
            } else if (ord) {
              merged.push({
                ...existing,
                order_index: ord.order_index,
                section_group: ord.section_group,
              });
            } else {
              merged.push(existing);
            }
            seenIds.add(existing.id);
          }

          for (const added of tm.addedTasks) {
            if (!seenIds.has(added.id) && !deletedSet.has(added.id)) {
              merged.push(added);
              seenIds.add(added.id);
            }
          }

          merged.sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0));
          return merged;
        });

        if (isSupabaseConfigured() && isAuthenticated) {
          const supabase = createClient();

          // 1) Persist deletions
          if (tm.deletedTaskIds.length > 0) {
            const uuidDeletes = tm.deletedTaskIds.filter((id) =>
              UUID_REGEX.test(id)
            );
            if (uuidDeletes.length > 0) {
              supabase
                .from("tasks")
                .delete()
                .in("id", uuidDeletes)
                .then(({ error }) => {
                  if (error) console.warn("Agent delete error:", error.message);
                });
            }
          }

          // 2) Persist newly added tasks & headers
          if (tm.addedTasks.length > 0) {
            for (const created of tm.addedTasks) {
              persistTaskRowToSupabase(created);
            }
          }

          // 3) Persist modified tasks & headers
          const updatedOrderHandled = new Set<string>();
          for (const mod of tm.modifiedTasks) {
            if (UUID_REGEX.test(mod.id)) {
              updatedOrderHandled.add(mod.id);
              const existing = currentTasks.find((t) => t.id === mod.id);
              const mergedCustomProps = {
                ...(existing?.custom_properties || {}),
                ...(mod.custom_properties || {}),
                ...((mod.subtasks ?? existing?.subtasks)
                  ? { subtasks: mod.subtasks ?? existing?.subtasks }
                  : {}),
              };
              supabase
                .from("tasks")
                .update({
                  title: mod.title,
                  content: mod.content,
                  status: mod.status,
                  type: mod.type,
                  priority: mod.priority,
                  due_date: mod.due_date,
                  estimated_minutes: mod.estimated_minutes,
                  tags: mod.tags,
                  notes: mod.notes,
                  custom_properties: mergedCustomProps,
                  section_group: mod.section_group,
                  order_index: mod.order_index,
                  completed_at: mod.completed_at,
                  updated_at: mod.updated_at,
                })
                .eq("id", mod.id)
                .then(({ error }) => {
                  if (error) console.warn("Agent update error:", error.message);
                });
            }
          }

          // 4) Persist order_index changes from move/reorder operations
          if (tm.reordered) {
            for (const item of tm.updatedTasks) {
              if (
                UUID_REGEX.test(item.id) &&
                !addedById.has(item.id) &&
                !updatedOrderHandled.has(item.id)
              ) {
                supabase
                  .from("tasks")
                  .update({
                    order_index: item.order_index,
                    section_group: item.section_group,
                  })
                  .eq("id", item.id)
                  .then();
              }
            }
          }
        }
      }

      if (mutation.profileUpdates) {
        handleUpdateProfile(mutation.profileUpdates);
      }

      if (mutation.workspaceConfigUpdates) {
        handleUpdateWorkspaceConfig(mutation.workspaceConfigUpdates);
      }

      if (mutation.triggerCanvasSync) {
        handleSyncCanvasTasks(profile.canvas_feed_url || "").catch(() => {});
      }

      if (mutation.switchTab && !aiTemporarilyDisabled) {
        setActiveTab(mutation.switchTab);
      }

      if (mutation.executedActions.length > 0) {
        showToast(
          mutation.executedActions.length === 1
            ? mutation.executedActions[0].summary
            : `Agent completed ${mutation.executedActions.length} workspace actions`
        );
      }

      return undoSnapshot;
    },
    [
      tasks,
      workspaceConfig,
      profile,
      selectedTaskId,
      isAuthenticated,
      aiTemporarilyDisabled,
      handleUpdateProfile,
      handleUpdateWorkspaceConfig,
      handleSyncCanvasTasks,
      persistTaskRowToSupabase,
      showToast,
    ]
  );

  // 11d. One-click Undo for any Gemini Agent turn
  const handleUndoAgentMessage = useCallback(
    (messageId: string) => {
      const targetMsg = heroMessages.find((m) => m.id === messageId);
      if (!targetMsg?.undoSnapshot || targetMsg.undone) return;

      const snap = targetMsg.undoSnapshot;

      for (const restored of snap.deletedTasks) {
        deletedTaskIdsRef.current.delete(restored.id);
      }
      for (const addedId of snap.addedTaskIds) {
        deletedTaskIdsRef.current.add(addedId);
      }

      setTasks(snap.tasks);
      setProfile(snap.profile);

      if (typeof window !== "undefined") {
        try {
          localStorage.setItem(
            LOCAL_STORAGE_CONFIG_KEY,
            JSON.stringify(snap.workspaceConfig)
          );
        } catch {}
      }

      if (isSupabaseConfigured() && isAuthenticated) {
        const supabase = createClient();

        const uuidAdded = snap.addedTaskIds.filter((id) =>
          UUID_REGEX.test(id)
        );
        if (uuidAdded.length > 0) {
          supabase.from("tasks").delete().in("id", uuidAdded).then();
        }

        if (snap.deletedTasks.length > 0) {
          const restorePayload = snap.deletedTasks
            .filter((t) => UUID_REGEX.test(t.id))
            .map((t) => ({
              id: t.id,
              user_id: profile.id,
              title: t.title,
              content: t.content,
              status: t.status,
              type: t.type,
              priority: t.priority,
              due_date: t.due_date,
              estimated_minutes: t.estimated_minutes,
              tags: t.tags,
              notes: t.notes,
              is_canvas_assignment: t.is_canvas_assignment,
              canvas_course_code: t.canvas_course_code,
              custom_properties: t.custom_properties || {},
              section_group: t.section_group,
              order_index: t.order_index,
            }));
          if (restorePayload.length > 0) {
            supabase.from("tasks").insert(restorePayload).then();
          }
        }

        for (const prevItem of snap.tasks) {
          if (UUID_REGEX.test(prevItem.id)) {
            supabase
              .from("tasks")
              .update({
                title: prevItem.title,
                content: prevItem.content,
                status: prevItem.status,
                type: prevItem.type,
                priority: prevItem.priority,
                due_date: prevItem.due_date,
                estimated_minutes: prevItem.estimated_minutes,
                tags: prevItem.tags,
                notes: prevItem.notes,
                custom_properties: prevItem.custom_properties || {},
                section_group: prevItem.section_group,
                order_index: prevItem.order_index,
                completed_at: prevItem.completed_at,
              })
              .eq("id", prevItem.id)
              .then();
          }
        }

        supabase
          .from("profiles")
          .update({
            theme: snap.profile.theme,
            video_bg_preset: snap.profile.video_bg_preset,
            video_bg_dim: snap.profile.video_bg_dim,
            video_bg_blur: snap.profile.video_bg_blur,
            ai_tone: snap.profile.ai_tone,
            view_mode: snap.profile.view_mode,
            custom_theme_json:
              snap.workspaceConfig as unknown as Record<string, unknown>,
          })
          .eq("id", profile.id)
          .then();
      }

      setHeroMessages((prev) =>
        prev.map((m) => (m.id === messageId ? { ...m, undone: true } : m))
      );
      showToast("Reverted agent changes.");
    },
    [heroMessages, isAuthenticated, profile.id, showToast]
  );

  // Google OAuth Sign In
  const handleGoogleSignIn = async () => {
    if (!isSupabaseConfigured()) {
      showToast("Supabase is not configured yet.");
      return;
    }
    const supabase = createClient();
    const origin = window.location.origin;
    await supabase.auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: `${origin}/auth/callback`,
        queryParams: {
          access_type: "offline",
          prompt: "consent",
        },
      },
    });
  };

  const handleSignOut = async () => {
    if (isSupabaseConfigured()) {
      const supabase = createClient();
      await supabase.auth.signOut();
    }
    setIsAuthenticated(false);
    setTasks([]);
    showToast("Signed out.");
  };

  const handleToggleMyDayBlockComplete = useCallback(
    (block: EnrichedMyDayBlock) => {
      const nextDone = !block.isCompleted;
      if (block.taskId) {
        handleUpdateTask(block.taskId, {
          status: nextDone ? "Done" : "To Do",
          completed_at: nextDone ? new Date().toISOString() : null,
        });
      }
      const currentSchedule = workspaceConfig.myDaySchedule;
      if (currentSchedule) {
        const nextBlocks = currentSchedule.blocks.map((b) =>
          b.id === block.id ? { ...b, completed: nextDone } : b
        );
        handleUpdateWorkspaceConfig({
          myDaySchedule: {
            ...currentSchedule,
            blocks: nextBlocks,
            updatedAt: new Date().toISOString(),
          },
        });
      }
    },
    [
      workspaceConfig.myDaySchedule,
      handleUpdateTask,
      handleUpdateWorkspaceConfig,
    ]
  );

  const handlePushMilestoneToTasks = useCallback(
    (milestone: JourneyMilestone) => {
      const nextStep = milestone.checkpoints.find((c) => !c.completed);
      const taskTitle = nextStep
        ? `${milestone.title}: ${nextStep.title}`
        : milestone.title;
      const nowISO = new Date().toISOString();

      handleCreateTask({
        user_id: profile.id,
        title: taskTitle,
        content: milestone.description ? `<p>${milestone.description}</p>` : "",
        status: workspaceConfig.statuses[0]?.label || "To Do",
        type:
          milestone.category === "academics"
            ? "School"
            : milestone.category === "career" || milestone.category === "startup"
            ? "Work"
            : "Personal",
        priority: milestone.status === "in_progress" ? "High" : "Medium",
        due_date: nowISO,
        estimated_minutes: 45,
        tags: ["#Journey"],
        notes: `Milestone (${milestone.timeframe})`,
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {},
        section_group: "TODAY",
        order_index: tasks.length,
        completed_at: null,
      });
    },
    [handleCreateTask, profile.id, workspaceConfig.statuses, tasks.length]
  );

  const handleResetChatToHero = useCallback(() => {
    setHeroResetNonce((n) => n + 1);
  }, []);

  const handleOpenCustomizeSettings = useCallback(() => {
    setSettingsTab("view");
    setActiveTab("settings");
  }, []);

  const handleOpenApiKeySetup = useCallback(() => {
    setIsGeminiSetupOpen(true);
  }, []);

  const handleOpenPlayerTab = useCallback(() => {
    setActiveTab("player");
  }, []);

  const handleStudyTaskInFlo = useCallback((task: TaskItem) => {
    setQueuedStudyTask(task);
    setActiveTab("study");
  }, []);

  const handleScheduleStudyBlock = useCallback(
    (title: string, durationMinutes = 45, linkedTaskId?: string) => {
      const todayYMD = getLocalDateYMD();
      const existing = workspaceConfig.myDaySchedule;
      const baseBlocks =
        existing && existing.date === todayYMD ? [...existing.blocks] : [];
      const lastEnd =
        baseBlocks.length > 0
          ? baseBlocks[baseBlocks.length - 1].endTime
          : getRoundedNowTime();
      const startTime = lastEnd;
      const endTime = addMinutesToTime(startTime, durationMinutes);

      const newBlock = {
        id: makeBlockId(),
        taskId: linkedTaskId || null,
        title,
        startTime,
        endTime,
        durationMinutes,
        category: "School",
        priority: "High",
        notes: "Scheduled from Flo Study Mode",
        completed: false,
        isBreak: false,
      };

      handleUpdateWorkspaceConfig({
        myDaySchedule: {
          date: todayYMD,
          dayStartTime: existing?.dayStartTime || "09:00",
          dayEndTime: existing?.dayEndTime || "21:00",
          blocks: [...baseBlocks, newBlock],
          autoCascadeTimes: existing?.autoCascadeTimes ?? true,
          aiSummary: existing?.aiSummary ?? null,
          updatedAt: new Date().toISOString(),
        },
      });
      showToast(`Added ${durationMinutes}m study block to My Day!`);
    },
    [workspaceConfig.myDaySchedule, handleUpdateWorkspaceConfig, showToast]
  );

  const handleJumpToStudy = useCallback(
    (jump: import("@/types/study").QueuedStudyJump) => {
      setQueuedStudyJump(jump);
      setActiveTab("study");
    },
    []
  );

  const handleOpenTaskNote = useCallback((taskId: string) => {
    setSelectedTaskId(taskId);
    setActiveTab("tasks");
  }, []);

  const handleOpenMyViewForTask = useCallback((taskId: string) => {
    setPinnedMyViewTaskId(taskId);
    setMyViewOpen(true);
  }, []);

  const handleResumeTaskSnapshot = useCallback(
    (taskId: string) => {
      const snap = workspaceConfig.taskSnapshots?.[taskId];
      if (!snap) {
        setSelectedTaskId(taskId);
        setActiveTab("tasks");
        return;
      }
      if (snap.studyCourseId) {
        setQueuedStudyJump({
          courseId: snap.studyCourseId,
          subtopicId: snap.studySubtopicId || undefined,
          mode: snap.studyMode || "learn",
          nonce: Date.now(),
        });
        setActiveTab("study");
      } else if (snap.timerRemainingSec && snap.timerRemainingSec > 0) {
        setPinnedMyViewTaskId(taskId);
        setMyViewOpen(true);
      } else {
        setSelectedTaskId(taskId);
        setActiveTab("tasks");
      }
      showToast(`Resumed: ${snap.breadcrumb}`);
    },
    [workspaceConfig.taskSnapshots, showToast]
  );

  const handleAddAndScheduleTaskFromMail = useCallback(
    (
      taskInput: Omit<TaskItem, "id" | "created_at" | "updated_at">,
      durationMinutes = 30
    ) => {
      handleCreateTask(taskInput);
      const todayYMD = getLocalDateYMD();
      const existing = workspaceConfig.myDaySchedule;
      const baseBlocks =
        existing && existing.date === todayYMD ? [...existing.blocks] : [];
      const lastEnd =
        baseBlocks.length > 0
          ? baseBlocks[baseBlocks.length - 1].endTime
          : getRoundedNowTime();
      const startTime = lastEnd;
      const endTime = addMinutesToTime(startTime, durationMinutes);

      handleUpdateWorkspaceConfig({
        myDaySchedule: {
          date: todayYMD,
          dayStartTime: existing?.dayStartTime || "09:00",
          dayEndTime: existing?.dayEndTime || "21:00",
          blocks: [
            ...baseBlocks,
            {
              id: makeBlockId(),
              taskId: null,
              title: taskInput.title,
              startTime,
              endTime,
              durationMinutes,
              category: taskInput.type || "Mail",
              priority: taskInput.priority || "Medium",
              notes: taskInput.notes || "Triaged from Mail",
              completed: false,
              isBreak: false,
            },
          ],
          autoCascadeTimes: existing?.autoCascadeTimes ?? true,
          aiSummary: existing?.aiSummary ?? null,
          updatedAt: new Date().toISOString(),
        },
      });
      showToast(`Added "${taskInput.title}" to Tasks & My Day!`);
    },
    [
      handleCreateTask,
      workspaceConfig.myDaySchedule,
      handleUpdateWorkspaceConfig,
      showToast,
    ]
  );

  const handleImportCalendarDeadlines = useCallback(async (): Promise<{
    imported: number;
    skipped: number;
  }> => {
    type CalDeadline = {
      externalId: string;
      title: string;
      dueDate: string;
      description: string;
      priority: "Urgent" | "High" | "Medium";
      type: string;
      estimatedMinutes: number;
    };

    const collected: CalDeadline[] = [];

    try {
      const gRes = await fetch("/api/calendar/google?mode=deadlines&days=21");
      if (gRes.ok) {
        const gData = await gRes.json();
        if (Array.isArray(gData.deadlines)) {
          collected.push(...gData.deadlines);
        }
      }
    } catch {}

    if (workspaceConfig.calendarIcsUrl) {
      try {
        const icsRes = await fetch("/api/calendar/import-ics", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            icsUrl: workspaceConfig.calendarIcsUrl,
            days: 21,
            tzOffsetMin: new Date().getTimezoneOffset(),
          }),
        });
        if (icsRes.ok) {
          const icsData = await icsRes.json();
          if (Array.isArray(icsData.deadlines)) {
            collected.push(...icsData.deadlines);
          }
        }
      } catch {}
    }

    const existingExternalIds = new Set(
      tasks
        .map((t) => t.custom_properties?.calendarEventId)
        .filter((id): id is string => typeof id === "string")
    );
    const existingTitles = new Set(
      tasks.map((t) => t.title.trim().toLowerCase())
    );

    let imported = 0;
    let skipped = 0;
    const defaultStatus = workspaceConfig.statuses[0]?.label || "To Do";

    for (const item of collected) {
      if (
        existingExternalIds.has(item.externalId) ||
        existingTitles.has(item.title.trim().toLowerCase())
      ) {
        skipped++;
        continue;
      }

      handleCreateTask({
        user_id: profile.id,
        title: item.title,
        content: item.description ? `<p>${item.description}</p>` : "",
        status: defaultStatus,
        type: item.type || "Personal",
        priority: item.priority || "High",
        due_date: item.dueDate,
        estimated_minutes: item.estimatedMinutes || 45,
        tags: ["#Calendar"],
        notes: item.description || "Imported from Calendar",
        subtasks: [],
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {
          calendarEventId: item.externalId,
        },
        section_group: "TODAY",
        order_index: tasks.length + imported,
        completed_at: null,
      });
      existingExternalIds.add(item.externalId);
      imported++;
    }

    return { imported, skipped };
  }, [
    workspaceConfig.calendarIcsUrl,
    workspaceConfig.statuses,
    tasks,
    handleCreateTask,
    profile.id,
  ]);

  const canvasSyncInFlightRef = useRef(false);

  const handleSyncCanvasApi = useCallback(
    async (
      baseUrl: string,
      accessToken: string,
      options?: { silent?: boolean }
    ): Promise<{
      coursesCount: number;
      assignmentsImported: number;
      autoCompleted: number;
      announcementsCount: number;
    }> => {
      const silent = Boolean(options?.silent);
      if (canvasSyncInFlightRef.current) {
        return {
          coursesCount: workspaceConfig.canvasApi?.courses?.length || 0,
          assignmentsImported: 0,
          autoCompleted: 0,
          announcementsCount:
            workspaceConfig.canvasApi?.announcements?.length || 0,
        };
      }

      canvasSyncInFlightRef.current = true;
      try {
        const res = await fetch("/api/canvas", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "sync_all",
            baseUrl: baseUrl.trim(),
            accessToken: accessToken.trim(),
            clientDate: new Date().toISOString(),
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Canvas API sync failed.");
        }

        const autoComplete =
          workspaceConfig.canvasApi?.autoCompleteSubmitted ?? true;
        const doneStatus =
          workspaceConfig.statuses.find((s) => /done|complete/i.test(s.label))
            ?.label || "Done";

        const existingByCanvasId = new Map<string, TaskItem>();
        const existingByTitle = new Map<string, TaskItem>();
        for (const t of tasks) {
          const cid = t.custom_properties?.canvasAssignmentId;
          if (typeof cid === "string") existingByCanvasId.set(cid, t);
          existingByTitle.set(t.title.trim().toLowerCase(), t);
        }

        let assignmentsImported = 0;
        let autoCompleted = 0;

        const syncedList = Array.isArray(data.assignments)
          ? (data.assignments as Array<{
              canvasAssignmentId: string;
              courseCode: string;
              title: string;
              description: string;
              dueDate: string | null;
              pointsPossible: number | null;
              score: number | null;
              submissionState: string;
              isSubmitted: boolean;
              isQuizOrExam: boolean;
              groupWeight: number | null;
              rubricSummary: string | null;
              estimatedMinutes: number;
              priority: "Urgent" | "High" | "Medium" | "Low";
              htmlUrl: string | null;
            }>)
          : [];

        for (const item of syncedList) {
          const existing =
            existingByCanvasId.get(item.canvasAssignmentId) ||
            existingByTitle.get(item.title.trim().toLowerCase());

          const richProps: Record<string, string | number | boolean | null> = {
            canvasAssignmentId: item.canvasAssignmentId,
            canvasSubmissionState: item.submissionState,
            ...(item.pointsPossible != null
              ? { canvasPointsPossible: item.pointsPossible }
              : {}),
            ...(item.score != null ? { canvasScore: item.score } : {}),
            ...(item.groupWeight != null
              ? { canvasGroupWeight: item.groupWeight }
              : {}),
            ...(item.rubricSummary ? { canvasRubric: item.rubricSummary } : {}),
            ...(item.htmlUrl ? { canvasUrl: item.htmlUrl } : {}),
          };

          if (existing) {
            const shouldComplete =
              autoComplete && item.isSubmitted && !isTaskDoneStatus(existing);
            handleUpdateTask(existing.id, {
              ...(shouldComplete
                ? {
                    status: doneStatus,
                    completed_at: new Date().toISOString(),
                  }
                : {}),
              ...(item.dueDate && !existing.due_date
                ? { due_date: item.dueDate }
                : {}),
              custom_properties: {
                ...(existing.custom_properties || {}),
                ...richProps,
              },
            });
            if (shouldComplete) autoCompleted++;
          } else if (!item.isSubmitted) {
            // Do NOT auto-add new assignments — let the user pick them via Canvas Sync Modal
            assignmentsImported++;
          }
        }

        handleUpdateWorkspaceConfig({
          canvasApi: {
            baseUrl: baseUrl.trim(),
            accessToken: accessToken.trim(),
            autoCompleteSubmitted: autoComplete,
            lastSyncedAt: data.syncedAt || new Date().toISOString(),
            courses: Array.isArray(data.courses) ? data.courses : [],
            announcements: Array.isArray(data.announcements)
              ? data.announcements
              : [],
            upcomingAssignments: syncedList.slice(0, 40).map((a) => ({
              canvasAssignmentId: a.canvasAssignmentId,
              courseId: Number(String(a.canvasAssignmentId).split("-")[0]) || 0,
              courseCode: a.courseCode,
              title: a.title,
              dueDate: a.dueDate,
              pointsPossible: a.pointsPossible,
              score: a.score,
              submissionState: a.submissionState,
              isSubmitted: a.isSubmitted,
              isQuizOrExam: a.isQuizOrExam,
              groupWeight: a.groupWeight,
              estimatedMinutes: a.estimatedMinutes,
              priority: a.priority,
              htmlUrl: a.htmlUrl,
            })),
          },
        });

        const coursesCount = Array.isArray(data.courses)
          ? data.courses.length
          : 0;
        const announcementsCount = Array.isArray(data.announcements)
          ? data.announcements.length
          : 0;
        if (!silent) {
          showToast(
            `Canvas synced: ${coursesCount} courses & grades${
              autoCompleted > 0 ? ` · ${autoCompleted} auto-completed` : ""
            }${assignmentsImported > 0 ? ` · ${assignmentsImported} ready to pick` : ""}`
          );
        } else if (autoCompleted > 0) {
          showToast(
            `Canvas auto-synced · ${autoCompleted} submitted task${
              autoCompleted === 1 ? "" : "s"
            } completed`
          );
        }
        return {
          coursesCount,
          assignmentsImported,
          autoCompleted,
          announcementsCount,
        };
      } catch (err) {
        if (silent) {
          console.warn("Canvas background auto-sync skipped:", err);
          return {
            coursesCount: workspaceConfig.canvasApi?.courses?.length || 0,
            assignmentsImported: 0,
            autoCompleted: 0,
            announcementsCount:
              workspaceConfig.canvasApi?.announcements?.length || 0,
          };
        }
        throw err;
      } finally {
        canvasSyncInFlightRef.current = false;
      }
    },
    [
      workspaceConfig.canvasApi?.autoCompleteSubmitted,
      workspaceConfig.canvasApi?.courses?.length,
      workspaceConfig.canvasApi?.announcements?.length,
      workspaceConfig.statuses,
      tasks,
      handleUpdateTask,
      handleUpdateWorkspaceConfig,
      showToast,
    ]
  );

  // Automatic background Canvas sync (on load if stale > 15m, every 30m, and on tab return if stale > 15m)
  const handleSyncCanvasApiRef = useRef(handleSyncCanvasApi);
  handleSyncCanvasApiRef.current = handleSyncCanvasApi;
  const canvasLastSyncedAtRef = useRef(workspaceConfig.canvasApi?.lastSyncedAt);
  canvasLastSyncedAtRef.current = workspaceConfig.canvasApi?.lastSyncedAt;

  useEffect(() => {
    if (!canAccessWorkspace) return;
    const baseUrl = workspaceConfig.canvasApi?.baseUrl?.trim();
    const accessToken = workspaceConfig.canvasApi?.accessToken?.trim();
    if (!baseUrl || !accessToken) return;

    const STALE_MS = 15 * 60 * 1000;
    const INTERVAL_MS = 30 * 60 * 1000;

    const isStale = () => {
      const last = canvasLastSyncedAtRef.current;
      if (!last) return true;
      const lastMs = new Date(last).getTime();
      return isNaN(lastMs) || Date.now() - lastMs >= STALE_MS;
    };

    const runSilentSyncIfStale = (force = false) => {
      if (canvasSyncInFlightRef.current) return;
      if (!force && !isStale()) return;
      void handleSyncCanvasApiRef.current(baseUrl, accessToken, {
        silent: true,
      });
    };

    // Short settle delay so Supabase tasks & workspace config finish hydrating first
    const initTimer = window.setTimeout(() => runSilentSyncIfStale(false), 2500);
    const interval = window.setInterval(
      () => runSilentSyncIfStale(true),
      INTERVAL_MS
    );
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        runSilentSyncIfStale(false);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [
    canAccessWorkspace,
    workspaceConfig.canvasApi?.baseUrl,
    workspaceConfig.canvasApi?.accessToken,
  ]);

  const effectiveTab: WorkspaceTab =
    aiTemporarilyDisabled && activeTab === "chat" ? "tasks" : activeTab;

  // Built-in automatic daily brief scheduler (sends on its own while Kite is open)
  const autoBriefSendingRef = useRef(false);
  useEffect(() => {
    if (!canAccessWorkspace) return;

    const checkAndSendDailyBrief = async () => {
      const ntfy = workspaceConfig.ntfySettings;
      if (!ntfy?.enabled || !ntfy.topic?.trim()) return;
      if (autoBriefSendingRef.current) return;

      const now = new Date();
      const tz =
        ntfy.timezone ||
        (typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "") ||
        "America/New_York";
      const todayLocal = getTodayYmdInTimezone(tz, now);

      if (ntfy.lastSentDate === todayLocal) return;

      const nowMin = getMinutesInTimezone(tz, now);
      const targetMin = parseTimeToMinutes(ntfy.briefTime || "08:00");
      if (nowMin < targetMin) return;

      autoBriefSendingRef.current = true;
      try {
        const payload = buildMorningBriefPayload({
          tasks: visibleBoardTasks,
          workspaceConfig,
          settings: ntfy,
          now,
        });

        const res = await fetch("/api/notifications/ntfy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: ntfy.topic.trim(),
            serverUrl: ntfy.serverUrl || "https://ntfy.sh",
            title: payload.title,
            message: payload.message,
            priority: payload.priority,
            clickUrl:
              typeof window !== "undefined" ? window.location.origin : "",
          }),
        });

        if (res.ok) {
          handleUpdateWorkspaceConfig({
            ntfySettings: {
              ...ntfy,
              lastSentDate: todayLocal,
            },
          });
        }
      } catch {
        // Ignore transient network errors; next tick will retry
      } finally {
        autoBriefSendingRef.current = false;
      }
    };

    void checkAndSendDailyBrief();
    const intervalId = window.setInterval(checkAndSendDailyBrief, 60_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void checkAndSendDailyBrief();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [
    canAccessWorkspace,
    workspaceConfig,
    visibleBoardTasks,
    handleUpdateWorkspaceConfig,
  ]);

  // Toggle "my view" screensaver dashboard with Shift+V
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!canAccessWorkspace) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (
        e.shiftKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        (e.key === "V" || e.key === "v")
      ) {
        e.preventDefault();
        setMyViewOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canAccessWorkspace]);

  return (
    <div className="relative min-h-screen flex flex-col text-zinc-100">
      {/* Ambient Theme & Video Background */}
      <VideoBackground
        preset={profile.video_bg_preset}
        theme={profile.theme}
        dim={profile.video_bg_dim}
        blur={profile.video_bg_blur}
        customVideoVersion={customVideoVersion}
      />

      {/* Foreground Content Layer */}
      <div className="relative z-10 flex flex-col min-h-screen">
        {supabaseEnabled && !authChecked ? (
          <div className="flex-1 flex items-center justify-center py-24">
            <KiteFlyingLoader label="launching kite" compact />
          </div>
        ) : supabaseEnabled && !isAuthenticated ? (
          /* Immersive Animated Marketing Landing Page for Unauthenticated Visitors */
          <KiteMarketingPage
            profile={profile}
            onUpdateProfile={handleUpdateProfile}
            onGoogleSignIn={handleGoogleSignIn}
          />
        ) : (
          <SpotifyProvider
            workspaceConfig={workspaceConfig}
            tasks={visibleBoardTasks}
            userName={profile.full_name || ""}
            effectiveApiKey={effectiveApiKey}
            onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
            onShowToast={showToast}
            onSpotifyConnectedNavigate={handleOpenPlayerTab}
          >
            <FocusFlightProvider
              onShowToast={showToast}
              onSyncFlightSnapshot={(activeFlight) =>
                handleUpdateWorkspaceConfig({ activeFlight })
              }
            >
            <div
              className={`flex flex-1 min-h-screen w-full ${
                (workspaceConfig.navPosition || "left") === "left"
                  ? "flex-col lg:flex-row"
                  : "flex-col"
              }`}
            >
              {(workspaceConfig.navPosition || "left") === "left" ? (
                <LeftSidebarNav
                  profile={profile}
                  workspaceConfig={workspaceConfig}
                  isAuthenticated={isAuthenticated}
                  canAccessWorkspace={canAccessWorkspace}
                  activeTab={effectiveTab}
                  aiTemporarilyDisabled={aiTemporarilyDisabled}
                  hasGeminiApiKey={hasGeminiApiKey}
                  activeTaskCount={activeTaskCount}
                  isSyncingCanvas={isSyncingCanvas}
                  onSelectTab={setActiveTab}
                  onOpenMyView={() => setMyViewOpen(true)}
                  onResetChatToHero={handleResetChatToHero}
                  onUpdateProfile={handleUpdateProfile}
                  onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                  onOpenSettings={handleOpenCustomizeSettings}
                  onQuickSyncCanvas={handleOpenCanvasSyncModal}
                  onGoogleSignIn={handleGoogleSignIn}
                  onSignOut={handleSignOut}
                />
              ) : (
                <TopNavBar
                  profile={profile}
                  workspaceConfig={workspaceConfig}
                  isAuthenticated={isAuthenticated}
                  canAccessWorkspace={canAccessWorkspace}
                  activeTab={effectiveTab}
                  aiTemporarilyDisabled={aiTemporarilyDisabled}
                  hasGeminiApiKey={hasGeminiApiKey}
                  activeTaskCount={activeTaskCount}
                  isSyncingCanvas={isSyncingCanvas}
                  onSelectTab={setActiveTab}
                  onOpenMyView={() => setMyViewOpen(true)}
                  onResetChatToHero={handleResetChatToHero}
                  onUpdateProfile={handleUpdateProfile}
                  onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                  onOpenSettings={handleOpenCustomizeSettings}
                  onQuickSyncCanvas={handleOpenCanvasSyncModal}
                  onGoogleSignIn={handleGoogleSignIn}
                  onSignOut={handleSignOut}
                />
              )}

              {/* Main Content Area */}
              <main className="flex-1 min-w-0 flex flex-col mx-auto w-full max-w-[1600px] px-2.5 sm:px-6 lg:px-8 py-3.5 sm:py-6">
                {effectiveTab === "chat" ? (
                  /* my chat: Hero Homepage + Autonomous Workspace Agent */
                  <GeminiHeroChat
                    tasks={visibleBoardTasks}
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    messages={heroMessages}
                    setMessages={setHeroMessages}
                    hasApiKey={hasGeminiApiKey}
                    effectiveApiKey={effectiveApiKey}
                    activeTab={effectiveTab}
                    heroResetNonce={heroResetNonce}
                    queuedPrompt={queuedChatPrompt}
                    onConsumeQueuedPrompt={() => setQueuedChatPrompt(null)}
                    onSelectTab={setActiveTab}
                    onSaveApiKey={(key, provider, nvidiaModel) =>
                      handleSaveApiKey(key, provider, nvidiaModel)
                    }
                    onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                    onOpenApiKeySetup={handleOpenApiKeySetup}
                    onOptOutTemporary={() => handleSetAiTemporarilyDisabled(true)}
                    onChangeTone={(tone) => handleUpdateProfile({ ai_tone: tone })}
                    onOpenSettings={() => {
                      setSettingsTab("ai");
                      setActiveTab("settings");
                    }}
                    onQuickSyncCanvas={handleOpenCanvasSyncModal}
                    onApplyAgentMutation={handleApplyAgentMutation}
                    onUndoAgentMessage={handleUndoAgentMessage}
                    onToggleMyDayBlockComplete={handleToggleMyDayBlockComplete}
                  />
                ) : effectiveTab === "my_day" ? (
                  /* my day: Live Centered Clock + Dual Status Bars + Manual & AI Auto-Arrange Builder */
                  <MyDayView
                    tasks={visibleBoardTasks}
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    hasApiKey={hasGeminiApiKey}
                    effectiveApiKey={effectiveApiKey}
                    aiTemporarilyDisabled={aiTemporarilyDisabled}
                    onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                    onUpdateTask={handleUpdateTask}
                    onOpenApiKeySetup={handleOpenApiKeySetup}
                    onShowToast={showToast}
                    onJumpToStudy={handleJumpToStudy}
                    onResumeTaskSnapshot={handleResumeTaskSnapshot}
                    onLaunchGuidedDayPlan={() => {
                      setActiveTab("chat");
                      setQueuedChatPrompt({
                        nonce: Date.now(),
                        text: "Help me plan my day",
                      });
                    }}
                  />
                ) : effectiveTab === "journey" ? (
                  /* my journey: Visual Milestone Roadmap + Sequential Journey AI Agent */
                  <MyJourneyView
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    hasApiKey={hasGeminiApiKey}
                    effectiveApiKey={effectiveApiKey}
                    onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                    onOpenApiKeySetup={handleOpenApiKeySetup}
                    onShowToast={showToast}
                    onPushMilestoneToTasks={handlePushMilestoneToTasks}
                  />
                ) : effectiveTab === "mail" ? (
                  /* my mail: Unified Gmail & Hotmail Inbox + Read-Only AI Mail Sifter */
                  <MyMailView
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    hasApiKey={hasGeminiApiKey}
                    effectiveApiKey={effectiveApiKey}
                    onOpenApiKeySetup={handleOpenApiKeySetup}
                    onShowToast={showToast}
                    onAddTaskFromMail={handleCreateTask}
                    onAddAndScheduleTaskFromMail={
                      handleAddAndScheduleTaskFromMail
                    }
                    onLaunchDailyBrief={() => {
                      setActiveTab("chat");
                      setQueuedChatPrompt({
                        nonce: Date.now(),
                        text: "Give me my full daily brief across my tasks, my day, my journey, and my mail",
                      });
                    }}
                  />
                ) : effectiveTab === "player" ? (
                  /* my player: Spotify Web Playback SDK + AI DJ + Hands-Free Wake Word */
                  <MyPlayerView
                    workspaceConfig={workspaceConfig}
                    onShowToast={showToast}
                  />
                ) : effectiveTab === "stats" ? (
                  /* my stats: Full Progress, Growth & Productivity Intelligence Dashboard */
                  <MyStatsView
                    tasks={tasks}
                    workspaceConfig={workspaceConfig}
                    onSelectTab={setActiveTab}
                  />
                ) : effectiveTab === "settings" ? (
                  <SettingsModal
                    isOpen={true}
                    embedded
                    initialTab={settingsTab}
                    onClose={() => setActiveTab("chat")}
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    tasks={syncedTasks}
                    aiTemporarilyDisabled={aiTemporarilyDisabled}
                    effectiveApiKey={effectiveApiKey}
                    onSetAiTemporarilyDisabled={handleSetAiTemporarilyDisabled}
                    onSaveApiKey={handleSaveApiKey}
                    onUpdateProfile={handleUpdateProfile}
                    onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                    onCustomVideoUploaded={() => setCustomVideoVersion((v) => v + 1)}
                    onOpenCanvasSync={handleOpenCanvasSyncModal}
                    onSyncCanvasTasks={handleSyncCanvasTasks}
                    onSyncCanvasApi={handleSyncCanvasApi}
                    onImportCalendarDeadlines={handleImportCalendarDeadlines}
                    onShowToast={showToast}
                  />
                ) : effectiveTab === "prowrite" ? (
                  /* prowrite: Milestone-Driven Guided Human Writing Studio + Editorial Coach */
                  <ProWriteView
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    hasApiKey={hasGeminiApiKey}
                    effectiveApiKey={effectiveApiKey}
                    onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                    onOpenApiKeySetup={handleOpenApiKeySetup}
                    onShowToast={showToast}
                  />
                ) : effectiveTab === "study" ? (
                  /* my flo: Multimodal 6-Mode Study Workspace */
                  <StudyModeView
                    profile={profile}
                    workspaceConfig={workspaceConfig}
                    hasApiKey={hasGeminiApiKey}
                    effectiveApiKey={effectiveApiKey}
                    tasks={visibleBoardTasks}
                    queuedStudyTask={queuedStudyTask}
                    onConsumeQueuedStudyTask={() => setQueuedStudyTask(null)}
                    queuedStudyJump={queuedStudyJump}
                    onConsumeQueuedStudyJump={() => setQueuedStudyJump(null)}
                    onScheduleStudyBlock={handleScheduleStudyBlock}
                    onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                    onOpenApiKeySetup={handleOpenApiKeySetup}
                    onShowToast={showToast}
                  />
                ) : (
                  /* my tasks: Telemetry Header + Document-Style Resizable Task Table */
                  <div className="space-y-5">
                    <CircularProgress
                      tasks={syncedTasks}
                      workspaceConfig={workspaceConfig}
                      onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                      streakDays={1}
                    />

                    <TaskTable
                      tasks={syncedTasks}
                      selectedTaskId={selectedTaskId}
                      viewMode={profile.view_mode}
                      workspaceConfig={workspaceConfig}
                      onSelectTask={setSelectedTaskId}
                      onUpdateTask={handleUpdateTask}
                      onDeleteTask={handleDeleteTask}
                      onReorderTasks={handleReorderTasks}
                      onInlineCreateTask={handleInlineCreateTask}
                      onInlineCreateHeader={handleInlineCreateHeader}
                      onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                      onStudyTask={handleStudyTaskInFlo}
                      onResumeSnapshot={handleResumeTaskSnapshot}
                      onOpenSettingsTab={(tab) => {
                        setSettingsTab(tab);
                        setActiveTab("settings");
                      }}
                    />
                  </div>
                )}
              </main>
            </div>
            <InFlightStudyWidget
              activeTab={effectiveTab}
              isMyViewOpen={myViewOpen}
              tasks={visibleBoardTasks}
              workspaceConfig={workspaceConfig}
              onOpenFullscreenFlight={() => setMyViewOpen(true)}
              onOpenPlayer={handleOpenPlayerTab}
              onSelectTab={setActiveTab}
              onCompleteTask={(task) => {
                handleUpdateTask(task.id, {
                  status: "Done",
                  completed_at: new Date().toISOString(),
                });
                showToast(`Completed "${task.title}"`);
              }}
            />
            <MiniPlayerBar
              activeTab={effectiveTab}
              isMyViewOpen={myViewOpen}
              onOpenPlayer={handleOpenPlayerTab}
              onOpenMyView={() => setMyViewOpen(true)}
            />
            {myViewOpen && (
              <MyViewOverlay
                isOpen={myViewOpen}
                onClose={() => setMyViewOpen(false)}
                tasks={visibleBoardTasks}
                workspaceConfig={workspaceConfig}
                initialPinnedTaskId={pinnedMyViewTaskId}
                onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
                onUpdateTask={handleUpdateTask}
                onToggleMyDayBlockComplete={handleToggleMyDayBlockComplete}
                onSelectTab={setActiveTab}
                onJumpToStudy={handleJumpToStudy}
                onSyncCanvasApi={handleSyncCanvasApi}
                onOpenCanvasSync={handleOpenCanvasSyncModal}
                onOpenCanvasSettings={() => {
                  setSettingsTab("integrations");
                  setMyViewOpen(false);
                  setActiveTab("settings");
                }}
                onPurgeOverdueCanvasTasks={handlePurgeOverdueCanvasTasks}
                onShowToast={showToast}
              />
            )}
            </FocusFlightProvider>
          </SpotifyProvider>
        )}
      </div>

      {/* Lazily mounted modals — chunks only load when actually opened */}
      {canAccessWorkspace && isGeminiSetupOpen && (
        <GeminiSetupModal
          isOpen={isGeminiSetupOpen}
          initialKey={effectiveApiKey}
          initialProvider={workspaceConfig.aiProvider || "nvidia"}
          initialNvidiaModel={
            workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL
          }
          onSaveApiKey={(key, provider, nvidiaModel) =>
            handleSaveApiKey(key, provider, nvidiaModel)
          }
          onOptOutTemporary={() => handleSetAiTemporarilyDisabled(true)}
          onClose={() => setIsGeminiSetupOpen(false)}
        />
      )}

      {canAccessWorkspace && isSettingsOpen && (
        <SettingsModal
          isOpen={isSettingsOpen}
          initialTab={settingsTab}
          onClose={() => setIsSettingsOpen(false)}
          profile={profile}
          workspaceConfig={workspaceConfig}
          tasks={syncedTasks}
          aiTemporarilyDisabled={aiTemporarilyDisabled}
          effectiveApiKey={effectiveApiKey}
          onSetAiTemporarilyDisabled={handleSetAiTemporarilyDisabled}
          onSaveApiKey={handleSaveApiKey}
          onUpdateProfile={handleUpdateProfile}
          onUpdateWorkspaceConfig={handleUpdateWorkspaceConfig}
          onCustomVideoUploaded={() => setCustomVideoVersion((v) => v + 1)}
          onOpenCanvasSync={handleOpenCanvasSyncModal}
          onSyncCanvasTasks={handleSyncCanvasTasks}
          onSyncCanvasApi={handleSyncCanvasApi}
          onImportCalendarDeadlines={handleImportCalendarDeadlines}
          onShowToast={showToast}
        />
      )}

      {isCanvasSyncModalOpen && (
        <CanvasSyncModal
          isOpen={isCanvasSyncModalOpen}
          onClose={handleCloseCanvasSyncModal}
          feedUrl={profile.canvas_feed_url || ""}
          canvasApi={
            workspaceConfig.canvasApi?.baseUrl &&
            workspaceConfig.canvasApi?.accessToken
              ? {
                  baseUrl: workspaceConfig.canvasApi.baseUrl,
                  accessToken: workspaceConfig.canvasApi.accessToken,
                }
              : null
          }
          existingTasks={syncedTasks}
          onCommitSelected={handleCommitCanvasSelected}
          onPurgeOverdueCanvasTasks={handlePurgeOverdueCanvasTasks}
          isCommitting={isCommittingCanvas}
        />
      )}

      {canAccessWorkspace && isNewTaskModalOpen && (
        <QuickCreateTaskModal
          isOpen={isNewTaskModalOpen}
          defaultSection={newTaskDefaultSection}
          onClose={() => setIsNewTaskModalOpen(false)}
          onCreateTask={handleCreateTask}
          userId={profile.id}
        />
      )}

      {/* Toast Notification */}
      {toastMessage && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 rounded-xl border border-primary/40 theme-panel px-4 py-2 text-xs font-medium text-white shadow-2xl">
          <CheckCircle2 className="w-4 h-4 text-primary" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
}

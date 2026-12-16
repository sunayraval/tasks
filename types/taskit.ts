import type { ProWriteState } from "@/types/prowrite";

export type ThemeName =
  | "monochrome"
  | "cyber_ocean"
  | "warm_slate"
  | "electric_lavender"
  | "alpine_forest"
  | "mint_sunray"
  | "rose_nebula"
  | "sharingan"
  | "sakura"
  | "sky_ocean"
  | "custom";

export type VideoPresetName =
  | "aurora"
  | "cyber"
  | "lofi"
  | "particles"
  | "custom";

export function normalizeVideoPreset(raw: unknown): VideoPresetName {
  if (
    raw === "aurora" ||
    raw === "cyber" ||
    raw === "lofi" ||
    raw === "particles" ||
    raw === "custom"
  ) {
    return raw;
  }
  return "aurora";
}

export type AITone =
  | "locked_in"
  | "chill_coach"
  | "hyper_drive"
  | "executive"
  | "killer_bee"
  | "naruto";

export type ViewMode = "slide_drawer" | "center_modal" | "inline";

export type TaskStatus = string;

export type TaskType = string;

export type TaskPriority = string;

export type SectionGroup = string;

export type BadgeColorKey =
  | "slate"
  | "zinc"
  | "red"
  | "orange"
  | "amber"
  | "emerald"
  | "teal"
  | "cyan"
  | "sky"
  | "blue"
  | "indigo"
  | "violet"
  | "purple"
  | "fuchsia"
  | "pink"
  | "rose";

export interface CustomOptionItem {
  id: string;
  label: string;
  color: BadgeColorKey;
}

export interface CustomSectionItem {
  id: string;
  label: string;
  badge: string;
}

export interface ColumnHeadersConfig {
  title: string;
  status: string;
  type: string;
  priority: string;
  due_date: string;
  estimated_minutes: string;
  tags: string;
  notes: string;
}

export interface ThemeColors {
  bgBase: string;
  surface: string;
  accent: string;
  primary: string;
  highlight: string;
}

export interface MyDayBlock {
  id: string;
  taskId: string | null;
  title: string;
  startTime: string; // "HH:mm" (24h format, e.g. "09:00", "14:30")
  endTime: string; // "HH:mm" (24h format)
  durationMinutes: number;
  category?: string;
  priority?: string;
  notes?: string;
  completed?: boolean;
  isBreak?: boolean;
  isCalendarEvent?: boolean;
}

export interface MyDaySchedule {
  date: string; // YYYY-MM-DD
  dayStartTime: string; // "HH:mm"
  dayEndTime: string; // "HH:mm"
  blocks: MyDayBlock[];
  autoCascadeTimes?: boolean;
  aiSummary?: string | null;
  updatedAt: string;
}

export type AIProvider = "nvidia" | "gemini";

export interface NvidiaModelOption {
  id: string;
  name: string;
  shortName: string;
  badge: string;
  desc: string;
  provider: string;
}

export const NVIDIA_MODEL_OPTIONS: NvidiaModelOption[] = [
  {
    id: "nvidia/nemotron-3.5-lightning-30b-a3b",
    name: "Nemotron 3.5 Lightning 30B",
    shortName: "Nemotron Lightning",
    badge: "Fastest",
    desc: "Ultra-low latency 30B-A3B MoE for fast lessons & task execution",
    provider: "NVIDIA",
  },
  {
    id: "google/gemma-4-31b-it",
    name: "Gemma 4 31B Instruct",
    shortName: "Gemma 4 31B",
    badge: "Best for Study",
    desc: "Instant non-blocking instruction following, math & worked examples",
    provider: "Google",
  },
  {
    id: "google/gemma-3-12b-it",
    name: "Gemma 3 12B Instruct",
    shortName: "Gemma 3 12B",
    badge: "Ultra Fast",
    desc: "Sub-3-second response speed for rapid interactive tutoring",
    provider: "Google",
  },
  {
    id: "nvidia/nemotron-3.5-bolt-e4b",
    name: "Nemotron 3.5 Bolt",
    shortName: "Nemotron Bolt",
    badge: "Instant",
    desc: "High-velocity lightweight model for instant syllabus & checks",
    provider: "NVIDIA",
  },
  {
    id: "mistralai/mistral-large-4-1t-a52b",
    name: "Mistral Large 4 (1T MoE)",
    shortName: "Mistral Large 4",
    badge: "1T MoE",
    desc: "Frontier 1-trillion parameter MoE with deep academic mastery",
    provider: "Mistral AI",
  },
  {
    id: "nvidia/nemotron-3.5-super-vl-120b-a12b",
    name: "Nemotron 3.5 Super 120B",
    shortName: "Nemotron 3.5 Super",
    badge: "120B MoE",
    desc: "Flagship agentic MoE built for deep reasoning & tool calling",
    provider: "NVIDIA",
  },
  {
    id: "openai/gpt-oss-20b",
    name: "OpenAI GPT-OSS 20B",
    shortName: "GPT-OSS 20B",
    badge: "OpenAI",
    desc: "Crisp explanations, step-by-step math & structured output",
    provider: "OpenAI",
  },
  {
    id: "minimaxai/minimax-m3.1-flash",
    name: "MiniMax M3.1 Flash",
    shortName: "MiniMax M3.1",
    badge: "Fast",
    desc: "Agile conversational tutoring & quick workspace updates",
    provider: "MiniMax",
  },
  {
    id: "z-ai/glm-5.3-flash",
    name: "GLM 5.3 Flash",
    shortName: "GLM 5.3 Flash",
    badge: "Fast",
    desc: "Fast structured generation & curriculum organization",
    provider: "Z-AI",
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b",
    name: "Nemotron 3 Ultra 550B",
    shortName: "Nemotron Ultra 550B",
    badge: "550B",
    desc: "Maximum accuracy & heavy reasoning for advanced STEM topics",
    provider: "NVIDIA",
  },
];

export const DEFAULT_NVIDIA_MODEL = "google/gemma-4-31b-it";

export type MemoryNoteCategory =
  | "life_event"
  | "ongoing_goal"
  | "preference"
  | "academics"
  | "general";

export interface UserMemoryNote {
  id: string;
  category: MemoryNoteCategory;
  content: string;
  createdAt: string;
  updatedAt?: string;
  source?: "agent" | "user";
}

import type { StudySessionState } from "@/types/study";
import type { JourneyWorkspaceState } from "@/types/journey";
export * from "@/types/study";
export * from "@/types/journey";
export * from "@/types/mail";
export * from "@/types/spotify";

export interface TaskContextSnapshot {
  taskId: string;
  breadcrumb: string;
  studyCourseId?: string | null;
  studySubtopicId?: string | null;
  studyMode?: import("./study").StudyWorkspaceMode | null;
  studyLabel?: string | null;
  timerRemainingSec?: number | null;
  timerTotalSec?: number | null;
  djVibePrompt?: string | null;
  trackSummary?: string | null;
  savedAt: string;
}

export interface CanvasAssignmentGroup {
  id: number;
  name: string;
  groupWeight: number;
}

export interface CanvasModuleItemSummary {
  id: number;
  title: string;
  type: string;
  htmlUrl?: string;
}

export interface CanvasModuleSummary {
  id: number;
  name: string;
  items: CanvasModuleItemSummary[];
}

export interface CanvasCourseSummary {
  id: number;
  name: string;
  courseCode: string;
  currentScore?: number | null;
  currentGrade?: string | null;
  assignmentGroups?: CanvasAssignmentGroup[];
  modules?: CanvasModuleSummary[];
}

export interface CanvasAnnouncementItem {
  id: number;
  courseId: number;
  courseCode: string;
  title: string;
  message: string;
  postedAt: string;
  url?: string;
}

export interface ActiveFlightSnapshot {
  phase: "preflight" | "airborne" | "landed";
  originCode: string;
  originCity: string;
  destCode: string;
  destCity: string;
  totalSeconds: number;
  deadlineMs: number;
  isPaused: boolean;
  pausedRemainingMs: number;
  objective: string;
  updatedAt: string;
}

export interface CanvasApiSettings {
  baseUrl: string;
  accessToken: string;
  autoCompleteSubmitted?: boolean;
  lastSyncedAt?: string | null;
  courses?: CanvasCourseSummary[];
  announcements?: CanvasAnnouncementItem[];
}

export interface NtfyBriefSettings {
  enabled: boolean;
  topic: string;
  serverUrl: string;
  briefTime: string; // "HH:mm" 24h
  timezone: string;
  includeTasks: boolean;
  includeCalendar: boolean;
  includeDecayRadar: boolean;
  includeBottleneck: boolean;
  lastSentDate?: string | null; // YYYY-MM-DD in user's timezone
}

export interface RecurringClassBlock {
  id: string;
  title: string;
  courseCode?: string;
  location?: string;
  /** Days of week: 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat */
  days: number[];
  /** 24h HH:mm */
  startTime: string;
  /** 24h HH:mm */
  endTime: string;
}

export interface StudyMistakeItem {
  id: string;
  topic: string;
  subtopic: string;
  question: string;
  wrongAnswer: string;
  correctAnswer: string;
  explanation: string;
  /** Spaced repetition interval in days: 1 -> 3 -> 7 -> 14 -> 30 */
  intervalDays: number;
  /** Next due review date YYYY-MM-DD */
  nextReviewYmd: string;
  reviewCount: number;
  createdAt: string;
}

export interface ExamAutopilotItem {
  id: string;
  title: string;
  courseCode?: string;
  examDateYmd: string;
  targetGrade?: number;
}

export interface WorkspaceConfig {
  workspaceTitle: string;
  workspaceSubtitle: string;
  brandName: string;
  brandBadge: string;
  showCompletedTasks?: boolean;
  tasksViewMode?: "table" | "checklist";
  aiProvider?: AIProvider;
  nvidiaApiKey?: string | null;
  geminiApiKey?: string | null;
  nvidiaModel?: string;
  geminiModel?: AIModelChoice;
  columnHeaders: ColumnHeadersConfig;
  sections: CustomSectionItem[];
  statuses: CustomOptionItem[];
  types: CustomOptionItem[];
  priorities: CustomOptionItem[];
  tags: CustomOptionItem[];
  customThemeColors?: ThemeColors | null;
  myDaySchedule?: MyDaySchedule | null;
  memoryNotes?: UserMemoryNote[];
  studySession?: StudySessionState | null;
  journeyState?: JourneyWorkspaceState | null;
  cursingMode?: boolean;
  navPosition?: NavPosition;
  spotifyClientId?: string | null;
  spotifyDjPrefs?: import("./spotify").SpotifyDJPreferences;
  taskSnapshots?: Record<string, TaskContextSnapshot>;
  calendarIcsUrl?: string | null;
  ntfySettings?: NtfyBriefSettings;
  canvasApi?: CanvasApiSettings;
  widgetToken?: string | null;
  activeFlight?: ActiveFlightSnapshot | null;
  recurringClasses?: RecurringClassBlock[];
  studyMistakes?: StudyMistakeItem[];
  customExams?: ExamAutopilotItem[];
  personalSkillsMd?: string;
  installedSkillIds?: string[];
  prowriteState?: ProWriteState | null;
  /** Cryptographic Bearer key gating remote MCP clients (/api/mcp) */
  mcpToken?: string | null;
  /** When false (default), /api/mcp is strictly read-only; when true, allows create_task / complete_task */
  mcpAllowWrites?: boolean;
  /** Auto-sync live Kite context to a Google Doc for native @Google Drive / Gem access in gemini.google.com */
  geminiDocSync?: {
    enabled: boolean;
    webhookUrl: string;
    secret: string;
    lastSyncedAt?: string | null;
    lastSyncChars?: number;
    lastDocTitle?: string | null;
  } | null;
}

export type NavPosition = "left" | "top";

export type WorkspaceTab =
  | "chat"
  | "tasks"
  | "my_day"
  | "journey"
  | "mail"
  | "player"
  | "stats"
  | "study"
  | "prowrite"
  | "settings";

export type AIModelChoice = "lite" | "flash" | "pro";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string | null;
  avatar_url: string | null;
  theme: ThemeName;
  custom_theme_json: Record<string, unknown> | null;
  video_bg_preset: VideoPresetName;
  video_bg_dim: number;
  video_bg_blur: number;
  ai_tone: AITone;
  custom_ai_api_key: string | null;
  view_mode: ViewMode;
  canvas_feed_url: string | null;
  created_at?: string;
}

export interface SubTask {
  id: string;
  title: string;
  completed: boolean;
  due_date?: string | null;
  created_at?: string;
}

export interface TaskItem {
  id: string;
  user_id: string;
  title: string;
  content: string;
  status: TaskStatus;
  type: TaskType;
  priority: TaskPriority;
  due_date: string | null;
  estimated_minutes: number;
  tags: string[];
  notes: string;
  is_canvas_assignment: boolean;
  canvas_course_code: string | null;
  custom_properties: Record<string, unknown>;
  section_group: SectionGroup;
  order_index: number;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  subtasks?: SubTask[];
}

export interface ActionChangeItem {
  id?: string;
  title: string;
  from?: string;
  to: string;
  priority?: TaskPriority;
  type?: TaskType;
  section_group?: SectionGroup;
  estimated_minutes?: number;
}

export interface ActionProposalPayload {
  actionType: "BATCH_RESCHEDULE" | "BATCH_CREATE" | "PRIORITIZE_AND_TAG";
  description: string;
  changes: ActionChangeItem[];
  newDueDate?: string;
}

export interface AgentExecutedAction {
  id: string;
  category:
    | "create"
    | "update"
    | "delete"
    | "move"
    | "header"
    | "theme"
    | "settings"
    | "sync"
    | "schedule"
    | "memory";
  summary: string;
  detail?: string;
}

export interface AgentTasksMutation {
  updatedTasks: TaskItem[];
  addedTasks: TaskItem[];
  modifiedTasks: TaskItem[];
  deletedTaskIds: string[];
  reordered: boolean;
}

export type QAQuestionInputType =
  | "textarea"
  | "text"
  | "single_choice"
  | "multi_choice"
  | "timeframe";

export interface QAQuestionItem {
  id: string;
  question: string;
  helperText?: string;
  inputType: QAQuestionInputType;
  options?: string[];
  placeholder?: string;
  quickChips?: string[];
  required?: boolean;
  defaultStartTime?: string;
  defaultEndTime?: string;
}

export type QAPromptPurpose =
  | "plan_day"
  | "project_breakdown"
  | "workspace_setup"
  | "general";

export type QAPromptStatus =
  | "consent"
  | "answering"
  | "submitted"
  | "dismissed";

export interface QASubmissionAnswer {
  questionId: string;
  question: string;
  answer: string;
}

export interface QASubmissionPayload {
  promptId: string;
  purpose: QAPromptPurpose;
  originalRequest: string;
  answers: QASubmissionAnswer[];
  startTime?: string;
  endTime?: string;
}

export interface AgentQAPrompt {
  id: string;
  purpose: QAPromptPurpose;
  originalRequest: string;
  consentTitle: string;
  consentSubtitle: string;
  submitLabel?: string;
  questions: QAQuestionItem[];
  status?: QAPromptStatus;
  submittedAnswers?: QASubmissionAnswer[];
}

export interface AgentWorkspaceMutationPayload {
  executedActions: AgentExecutedAction[];
  tasksMutation?: AgentTasksMutation | null;
  profileUpdates?: Partial<UserProfile> | null;
  workspaceConfigUpdates?: Partial<WorkspaceConfig> | null;
  triggerCanvasSync?: boolean;
  switchTab?: WorkspaceTab | null;
  showMyDayCard?: boolean;
  qaPrompt?: AgentQAPrompt | null;
}

export interface AgentUndoSnapshot {
  tasks: TaskItem[];
  profile: UserProfile;
  workspaceConfig: WorkspaceConfig;
  addedTaskIds: string[];
  deletedTasks: TaskItem[];
  modifiedBefore: TaskItem[];
}

export interface AgentStepItem {
  id: string;
  label: string;
  detail?: string;
  status: "running" | "done" | "error";
  startedAt?: number;
  finishedAt?: number;
}

export interface HeroChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  modelUsed?: string;
  latencyMs?: number;
  agentSteps?: AgentStepItem[];
  executedActions?: AgentExecutedAction[];
  undoSnapshot?: AgentUndoSnapshot | null;
  undone?: boolean;
  isError?: boolean;
  showMyDayCard?: boolean;
  qaPrompt?: AgentQAPrompt | null;
  triggerCanvasSync?: boolean;
}

export const BADGE_COLOR_MAP: Record<
  BadgeColorKey,
  { bg: string; text: string; border: string; dot: string; label: string }
> = {
  slate: {
    bg: "bg-slate-500/20",
    text: "text-slate-200",
    border: "border-slate-400/40",
    dot: "#94a3b8",
    label: "Slate",
  },
  zinc: {
    bg: "bg-zinc-500/20",
    text: "text-zinc-200",
    border: "border-zinc-400/40",
    dot: "#a1a1aa",
    label: "Zinc",
  },
  red: {
    bg: "bg-red-500/20",
    text: "text-red-300",
    border: "border-red-400/45",
    dot: "#f87171",
    label: "Red",
  },
  orange: {
    bg: "bg-orange-500/20",
    text: "text-orange-300",
    border: "border-orange-400/45",
    dot: "#fb923c",
    label: "Orange",
  },
  amber: {
    bg: "bg-amber-500/20",
    text: "text-amber-200",
    border: "border-amber-400/45",
    dot: "#fbbf24",
    label: "Amber",
  },
  emerald: {
    bg: "bg-emerald-500/20",
    text: "text-emerald-300",
    border: "border-emerald-400/45",
    dot: "#34d399",
    label: "Emerald",
  },
  teal: {
    bg: "bg-teal-500/20",
    text: "text-teal-200",
    border: "border-teal-400/45",
    dot: "#2dd4bf",
    label: "Teal",
  },
  cyan: {
    bg: "bg-cyan-500/20",
    text: "text-cyan-200",
    border: "border-cyan-400/45",
    dot: "#22d3ee",
    label: "Cyan",
  },
  sky: {
    bg: "bg-sky-500/20",
    text: "text-sky-200",
    border: "border-sky-400/45",
    dot: "#38bdf8",
    label: "Sky",
  },
  blue: {
    bg: "bg-blue-500/20",
    text: "text-blue-200",
    border: "border-blue-400/45",
    dot: "#60a5fa",
    label: "Blue",
  },
  indigo: {
    bg: "bg-indigo-500/20",
    text: "text-indigo-200",
    border: "border-indigo-400/45",
    dot: "#818cf8",
    label: "Indigo",
  },
  violet: {
    bg: "bg-violet-500/20",
    text: "text-violet-200",
    border: "border-violet-400/45",
    dot: "#a78bfa",
    label: "Violet",
  },
  purple: {
    bg: "bg-purple-500/20",
    text: "text-purple-200",
    border: "border-purple-400/45",
    dot: "#c084fc",
    label: "Purple",
  },
  fuchsia: {
    bg: "bg-fuchsia-500/20",
    text: "text-fuchsia-200",
    border: "border-fuchsia-400/45",
    dot: "#e879f9",
    label: "Fuchsia",
  },
  pink: {
    bg: "bg-pink-500/20",
    text: "text-pink-200",
    border: "border-pink-400/45",
    dot: "#f472b6",
    label: "Pink",
  },
  rose: {
    bg: "bg-rose-500/20",
    text: "text-rose-200",
    border: "border-rose-400/45",
    dot: "#fb7185",
    label: "Rose",
  },
};

export const BADGE_COLOR_KEYS = Object.keys(BADGE_COLOR_MAP) as BadgeColorKey[];

export function getBadgeClasses(color?: BadgeColorKey): string {
  const c = color && BADGE_COLOR_MAP[color] ? BADGE_COLOR_MAP[color] : BADGE_COLOR_MAP.slate;
  return `${c.bg} ${c.text} ${c.border}`;
}

export const THEME_OPTIONS: Array<{
  id: ThemeName;
  name: string;
  subtitle: string;
  colors: ThemeColors;
}> = [
  {
    id: "cyber_ocean",
    name: "Cyber Ocean",
    subtitle: "Deep abyssal teal, bioluminescent cyan & coral accents",
    colors: {
      bgBase: "#041f24",
      surface: "#0a3c44",
      accent: "#136f7a",
      primary: "#00e5ff",
      highlight: "#a8f9ff",
    },
  },
  {
    id: "electric_lavender",
    name: "Electric Lavender",
    subtitle: "Midnight cosmic indigo, neon violet & electric sky",
    colors: {
      bgBase: "#120e29",
      surface: "#241b4b",
      accent: "#4a358c",
      primary: "#a855f7",
      highlight: "#e9d5ff",
    },
  },
  {
    id: "warm_slate",
    name: "Terracotta Ember",
    subtitle: "Warm espresso slate, sunset terracotta & golden amber",
    colors: {
      bgBase: "#1f1410",
      surface: "#38241d",
      accent: "#6e4230",
      primary: "#f97316",
      highlight: "#fed7aa",
    },
  },
  {
    id: "alpine_forest",
    name: "Alpine Emerald",
    subtitle: "Nordic pine forest, lush emerald & crisp glacial mint",
    colors: {
      bgBase: "#071f18",
      surface: "#103b2e",
      accent: "#1d634d",
      primary: "#10b981",
      highlight: "#a7f3d0",
    },
  },
  {
    id: "mint_sunray",
    name: "Solaris Gold & Teal",
    subtitle: "Rich oceanic emerald with solar gold & sunlit mint",
    colors: {
      bgBase: "#072227",
      surface: "#11464f",
      accent: "#246a73",
      primary: "#facc15",
      highlight: "#fef08a",
    },
  },
  {
    id: "rose_nebula",
    name: "Crimson Nebula",
    subtitle: "Deep velvet plum with neon rose & magenta glow",
    colors: {
      bgBase: "#210918",
      surface: "#3d122d",
      accent: "#701d51",
      primary: "#f43f5e",
      highlight: "#fecdd3",
    },
  },
  {
    id: "sharingan",
    name: "Sharingan Eye",
    subtitle: "Crimson genjutsu, obsidian shadows & spinning tomoe aura",
    colors: {
      bgBase: "#090304",
      surface: "#180608",
      accent: "#4a080f",
      primary: "#ff1f38",
      highlight: "#ff8c9b",
    },
  },
  {
    id: "sakura",
    name: "Sakura Blossom",
    subtitle: "Animated cherry blossom tree, drifting petals & twilight sakura glow",
    colors: {
      bgBase: "#12070d",
      surface: "#28111d",
      accent: "#59213c",
      primary: "#ff7eb6",
      highlight: "#ffd6e7",
    },
  },
  {
    id: "sky_ocean",
    name: "Sky Blue Ocean",
    subtitle: "Animated pastel sky blue clouds, rolling ocean waves & seafoam glow",
    colors: {
      bgBase: "#7cc8ff",
      surface: "#52b2f8",
      accent: "#9ad8ff",
      primary: "#bae6fd",
      highlight: "#ffffff",
    },
  },
  {
    id: "monochrome",
    name: "Minimal Monochrome",
    subtitle: "High contrast pure obsidian & crisp white",
    colors: {
      bgBase: "#09090b",
      surface: "#18181b",
      accent: "#27272a",
      primary: "#ffffff",
      highlight: "#f4f4f5",
    },
  },
];

export const SECTION_DIVIDERS: CustomSectionItem[] = [
  { id: "COLLEGE", label: "COLLEGE", badge: "Applications & Deadlines" },
  { id: "TODAY", label: "📅 TODAY", badge: "Immediate Focus" },
  { id: "TMR", label: "📅 TOMORROW", badge: "Tomorrow" },
  { id: "SOON", label: "⏰ SOON", badge: "Upcoming" },
  { id: "REMEMBER", label: "🔔 REMEMBER", badge: "Notes & Reminders" },
];

export const DEFAULT_WORKSPACE_CONFIG: WorkspaceConfig = {
  workspaceTitle: "Daily Workspace",
  workspaceSubtitle:
    "Lock in. You can’t change others, but you can change yourself. Work hard, play hard, and enjoy life.",
  brandName: "kite",
  brandBadge: "Workspace",
  columnHeaders: {
    title: "Task",
    status: "Status",
    type: "Category",
    priority: "Priority",
    due_date: "Due Date",
    estimated_minutes: "Est. Time",
    tags: "Tags",
    notes: "Notes",
  },
  sections: SECTION_DIVIDERS,
  statuses: [
    { id: "To Do", label: "To Do", color: "slate" },
    { id: "In Progress", label: "In Progress", color: "sky" },
    { id: "Blocked", label: "Blocked", color: "red" },
    { id: "Done", label: "Done", color: "emerald" },
  ],
  types: [
    { id: "College", label: "College", color: "violet" },
    { id: "School", label: "School", color: "blue" },
    { id: "Personal", label: "Personal", color: "emerald" },
    { id: "Club", label: "Club", color: "amber" },
    { id: "Work", label: "Work", color: "cyan" },
    { id: "General", label: "General", color: "slate" },
  ],
  priorities: [
    { id: "Urgent", label: "Urgent", color: "red" },
    { id: "High", label: "High", color: "orange" },
    { id: "Medium", label: "Medium", color: "amber" },
    { id: "Low", label: "Low", color: "slate" },
  ],
  tags: [
    { id: "#Focus", label: "#Focus", color: "cyan" },
    { id: "#Urgent", label: "#Urgent", color: "red" },
    { id: "#Exam", label: "#Exam", color: "rose" },
    { id: "#Project", label: "#Project", color: "violet" },
    { id: "#Homework", label: "#Homework", color: "blue" },
    { id: "#Essay", label: "#Essay", color: "amber" },
    { id: "#Lab", label: "#Lab", color: "emerald" },
  ],
  showCompletedTasks: false,
  tasksViewMode: "table",
  aiProvider: "nvidia",
  nvidiaApiKey: null,
  geminiApiKey: null,
  nvidiaModel: DEFAULT_NVIDIA_MODEL,
  geminiModel: "flash",
  customThemeColors: null,
  myDaySchedule: null,
  memoryNotes: [],
  studySession: null,
  journeyState: null,
  cursingMode: false,
  taskSnapshots: {},
  calendarIcsUrl: null,
  ntfySettings: {
    enabled: false,
    topic: "",
    serverUrl: "https://ntfy.sh",
    briefTime: "08:00",
    timezone: "America/New_York",
    includeTasks: true,
    includeCalendar: true,
    includeDecayRadar: true,
    includeBottleneck: true,
    lastSentDate: null,
  },
};

export function getWorkspaceConfig(profile: UserProfile): WorkspaceConfig {
  const raw = (profile.custom_theme_json || {}) as Partial<WorkspaceConfig>;
  const rawBrand =
    typeof raw.brandName === "string" ? raw.brandName.trim() : "";
  const normalizedBrand =
    !rawBrand || rawBrand.toLowerCase() === "taskit" ? "kite" : rawBrand;

  const nvidiaApiKey =
    typeof raw.nvidiaApiKey === "string"
      ? raw.nvidiaApiKey
      : profile.custom_ai_api_key?.startsWith("nvapi-")
      ? profile.custom_ai_api_key
      : null;

  const geminiApiKey =
    typeof raw.geminiApiKey === "string"
      ? raw.geminiApiKey
      : profile.custom_ai_api_key?.startsWith("AIza")
      ? profile.custom_ai_api_key
      : null;

  const resolvedProvider: AIProvider =
    raw.aiProvider === "gemini"
      ? "gemini"
      : raw.aiProvider === "nvidia"
      ? "nvidia"
      : nvidiaApiKey
      ? "nvidia"
      : geminiApiKey
      ? "gemini"
      : "nvidia";

  const resolvedGeminiModel: AIModelChoice =
    raw.geminiModel === "lite" ||
    raw.geminiModel === "flash" ||
    raw.geminiModel === "pro"
      ? raw.geminiModel
      : "flash";

  return {
    workspaceTitle:
      typeof raw.workspaceTitle === "string"
        ? raw.workspaceTitle
        : DEFAULT_WORKSPACE_CONFIG.workspaceTitle,
    workspaceSubtitle:
      typeof raw.workspaceSubtitle === "string"
        ? raw.workspaceSubtitle
        : DEFAULT_WORKSPACE_CONFIG.workspaceSubtitle,
    brandName: normalizedBrand,
    brandBadge:
      typeof raw.brandBadge === "string"
        ? raw.brandBadge
        : DEFAULT_WORKSPACE_CONFIG.brandBadge,
    showCompletedTasks:
      typeof raw.showCompletedTasks === "boolean"
        ? raw.showCompletedTasks
        : false,
    tasksViewMode: raw.tasksViewMode === "checklist" ? "checklist" : "table",
    aiProvider: resolvedProvider,
    nvidiaApiKey,
    geminiApiKey,
    nvidiaModel:
      typeof raw.nvidiaModel === "string" && raw.nvidiaModel.trim()
        ? raw.nvidiaModel.trim()
        : DEFAULT_NVIDIA_MODEL,
    geminiModel: resolvedGeminiModel,
    columnHeaders: {
      ...DEFAULT_WORKSPACE_CONFIG.columnHeaders,
      ...(raw.columnHeaders || {}),
    },
    sections:
      Array.isArray(raw.sections) && raw.sections.length > 0
        ? raw.sections
        : DEFAULT_WORKSPACE_CONFIG.sections,
    statuses:
      Array.isArray(raw.statuses) && raw.statuses.length > 0
        ? raw.statuses
        : DEFAULT_WORKSPACE_CONFIG.statuses,
    types:
      Array.isArray(raw.types) && raw.types.length > 0
        ? raw.types
        : DEFAULT_WORKSPACE_CONFIG.types,
    priorities:
      Array.isArray(raw.priorities) && raw.priorities.length > 0
        ? raw.priorities
        : DEFAULT_WORKSPACE_CONFIG.priorities,
    tags:
      Array.isArray(raw.tags) && raw.tags.length > 0
        ? raw.tags
        : DEFAULT_WORKSPACE_CONFIG.tags,
    customThemeColors: raw.customThemeColors || null,
    myDaySchedule:
      raw.myDaySchedule && Array.isArray(raw.myDaySchedule.blocks)
        ? raw.myDaySchedule
        : null,
    memoryNotes: Array.isArray(raw.memoryNotes) ? raw.memoryNotes : [],
    studySession: raw.studySession || null,
    journeyState: raw.journeyState || null,
    prowriteState: raw.prowriteState || null,
    cursingMode: Boolean(raw.cursingMode),
    navPosition: raw.navPosition === "top" ? "top" : "left",
    taskSnapshots:
      raw.taskSnapshots && typeof raw.taskSnapshots === "object"
        ? (raw.taskSnapshots as Record<string, TaskContextSnapshot>)
        : {},
    calendarIcsUrl:
      typeof raw.calendarIcsUrl === "string" ? raw.calendarIcsUrl : null,
    ntfySettings:
      raw.ntfySettings && typeof raw.ntfySettings === "object"
        ? {
            ...DEFAULT_WORKSPACE_CONFIG.ntfySettings!,
            ...(raw.ntfySettings as Partial<NtfyBriefSettings>),
          }
        : DEFAULT_WORKSPACE_CONFIG.ntfySettings,
    canvasApi:
      raw.canvasApi && typeof raw.canvasApi === "object"
        ? {
            baseUrl:
              typeof raw.canvasApi.baseUrl === "string"
                ? raw.canvasApi.baseUrl
                : "",
            accessToken:
              typeof raw.canvasApi.accessToken === "string"
                ? raw.canvasApi.accessToken
                : "",
            autoCompleteSubmitted:
              raw.canvasApi.autoCompleteSubmitted !== false,
            lastSyncedAt:
              typeof raw.canvasApi.lastSyncedAt === "string"
                ? raw.canvasApi.lastSyncedAt
                : null,
            courses: Array.isArray(raw.canvasApi.courses)
              ? raw.canvasApi.courses
              : [],
            announcements: Array.isArray(raw.canvasApi.announcements)
              ? raw.canvasApi.announcements
              : [],
          }
        : undefined,
    widgetToken:
      typeof raw.widgetToken === "string" ? raw.widgetToken : null,
    mcpToken:
      typeof raw.mcpToken === "string" ? raw.mcpToken : null,
    mcpAllowWrites: Boolean(raw.mcpAllowWrites),
    geminiDocSync:
      raw.geminiDocSync && typeof raw.geminiDocSync === "object"
        ? {
            enabled: Boolean(raw.geminiDocSync.enabled),
            webhookUrl:
              typeof raw.geminiDocSync.webhookUrl === "string"
                ? raw.geminiDocSync.webhookUrl
                : "",
            secret:
              typeof raw.geminiDocSync.secret === "string"
                ? raw.geminiDocSync.secret
                : "",
            lastSyncedAt:
              typeof raw.geminiDocSync.lastSyncedAt === "string"
                ? raw.geminiDocSync.lastSyncedAt
                : null,
            lastSyncChars:
              typeof raw.geminiDocSync.lastSyncChars === "number"
                ? raw.geminiDocSync.lastSyncChars
                : undefined,
            lastDocTitle:
              typeof raw.geminiDocSync.lastDocTitle === "string"
                ? raw.geminiDocSync.lastDocTitle
                : null,
          }
        : null,
    activeFlight:
      raw.activeFlight && typeof raw.activeFlight === "object"
        ? {
            phase:
              raw.activeFlight.phase === "airborne" ||
              raw.activeFlight.phase === "landed"
                ? raw.activeFlight.phase
                : "preflight",
            originCode: String(raw.activeFlight.originCode || ""),
            originCity: String(raw.activeFlight.originCity || ""),
            destCode: String(raw.activeFlight.destCode || ""),
            destCity: String(raw.activeFlight.destCity || ""),
            totalSeconds: Number(raw.activeFlight.totalSeconds || 0),
            deadlineMs: Number(raw.activeFlight.deadlineMs || 0),
            isPaused: Boolean(raw.activeFlight.isPaused),
            pausedRemainingMs: Number(raw.activeFlight.pausedRemainingMs || 0),
            objective: String(raw.activeFlight.objective || ""),
            updatedAt: String(raw.activeFlight.updatedAt || ""),
          }
        : null,
    recurringClasses: Array.isArray(raw.recurringClasses)
      ? raw.recurringClasses
      : [],
    studyMistakes: Array.isArray(raw.studyMistakes) ? raw.studyMistakes : [],
    customExams: Array.isArray(raw.customExams) ? raw.customExams : [],
    personalSkillsMd:
      typeof raw.personalSkillsMd === "string" ? raw.personalSkillsMd : "",
    installedSkillIds: Array.isArray(raw.installedSkillIds)
      ? raw.installedSkillIds.filter((s): s is string => typeof s === "string")
      : undefined,
    spotifyClientId:
      typeof raw.spotifyClientId === "string" ? raw.spotifyClientId : null,
    spotifyDjPrefs:
      raw.spotifyDjPrefs && typeof raw.spotifyDjPrefs === "object"
        ? {
            discoveryRatio:
              raw.spotifyDjPrefs.discoveryRatio === "familiar" ||
              raw.spotifyDjPrefs.discoveryRatio === "explorer"
                ? raw.spotifyDjPrefs.discoveryRatio
                : "balanced",
            energyArc:
              raw.spotifyDjPrefs.energyArc === "steady_focus" ||
              raw.spotifyDjPrefs.energyArc === "build_up" ||
              raw.spotifyDjPrefs.energyArc === "peak_hype" ||
              raw.spotifyDjPrefs.energyArc === "wind_down"
                ? raw.spotifyDjPrefs.energyArc
                : "auto",
            antiRecencyEnabled: raw.spotifyDjPrefs.antiRecencyEnabled !== false,
            includeThrowbacks: raw.spotifyDjPrefs.includeThrowbacks !== false,
            useKiteContext: raw.spotifyDjPrefs.useKiteContext !== false,
            useSkipFeedback: raw.spotifyDjPrefs.useSkipFeedback !== false,
            radioBreakInterval:
              typeof raw.spotifyDjPrefs.radioBreakInterval === "number" &&
              raw.spotifyDjPrefs.radioBreakInterval >= 2 &&
              raw.spotifyDjPrefs.radioBreakInterval <= 6
                ? Math.round(raw.spotifyDjPrefs.radioBreakInterval)
                : 3,
            deepProgressBreakEnabled:
              raw.spotifyDjPrefs.deepProgressBreakEnabled !== false,
            deepProgressBreakEvery:
              typeof raw.spotifyDjPrefs.deepProgressBreakEvery === "number" &&
              raw.spotifyDjPrefs.deepProgressBreakEvery >= 2 &&
              raw.spotifyDjPrefs.deepProgressBreakEvery <= 6
                ? Math.round(raw.spotifyDjPrefs.deepProgressBreakEvery)
                : 3,
            lastFmApiKey:
              typeof raw.spotifyDjPrefs.lastFmApiKey === "string"
                ? raw.spotifyDjPrefs.lastFmApiKey
                : "",
            customPersonaNote:
              typeof raw.spotifyDjPrefs.customPersonaNote === "string"
                ? raw.spotifyDjPrefs.customPersonaNote
                : "",
          }
        : undefined,
  };
}

"use client";

import React, { useState, useEffect } from "react";
import {
  AIProvider,
  AITone,
  BADGE_COLOR_KEYS,
  BADGE_COLOR_MAP,
  BadgeColorKey,
  ColumnHeadersConfig,
  CustomOptionItem,
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_WORKSPACE_CONFIG,
  getBadgeClasses,
  NVIDIA_MODEL_OPTIONS,
  THEME_OPTIONS,
  ThemeName,
  UserProfile,
  VideoPresetName,
  ViewMode,
  TaskItem,
  WorkspaceConfig,
  UserMemoryNote,
  MemoryNoteCategory,
} from "@/types/taskit";
import {
  saveCustomVideoToIDB,
  clearCustomVideoFromIDB,
} from "@/components/background/VideoBackground";
import { SharinganIcon } from "@/components/ui/SharinganIcon";
import { SakuraIcon } from "@/components/ui/SakuraIcon";
import { NotificationsView } from "@/components/notifications/NotificationsView";
import { SkillsLibraryPanel } from "@/components/settings/SkillsLibraryPanel";
import {
  KITE_GEM_INSTRUCTIONS,
  buildKiteLiveContextDocument,
  generateGeminiDocSyncSecret,
  generateGoogleAppsScript,
  pushKiteContextToGoogleDoc,
} from "@/utils/geminiDocSync";
import {
  AlertCircle,
  Bell,
  Bot,
  Brain,
  Calendar,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LayoutPanelLeft,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
  Search,
  Sliders,
  Sparkles,
  Tags,
  Trash2,
  Upload,
  User,
  Video,
  X,
  ExternalLink,
  RotateCcw,
  CheckCircle2,
} from "lucide-react";

export type SettingsTabId =
  | "customize"
  | "appearance"
  | "view"
  | "ai"
  | "memory"
  | "integrations"
  | "alerts";

interface SettingsModalProps {
  isOpen: boolean;
  embedded?: boolean;
  initialTab?: SettingsTabId;
  onClose: () => void;
  profile: UserProfile;
  workspaceConfig: WorkspaceConfig;
  tasks: TaskItem[];
  aiTemporarilyDisabled: boolean;
  effectiveApiKey: string;
  onSetAiTemporarilyDisabled: (disabled: boolean) => void;
  onSaveApiKey: (
    key: string | null,
    provider?: AIProvider,
    nvidiaModel?: string
  ) => void;
  onUpdateProfile: (updates: Partial<UserProfile>) => void;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onCustomVideoUploaded: () => void;
  onOpenCanvasSync?: () => void;
  onSyncCanvasTasks?: (feedUrl: string) => Promise<{
    count: number;
    usedDemoFeed: boolean;
  }>;
  onSyncCanvasApi?: (
    baseUrl: string,
    accessToken: string
  ) => Promise<{
    coursesCount: number;
    assignmentsImported: number;
    autoCompleted: number;
    announcementsCount: number;
  }>;
  onImportCalendarDeadlines?: () => Promise<{
    imported: number;
    skipped: number;
  }>;
  onShowToast?: (msg: string) => void;
}

// Reusable Option List Editor for Tags, Categories, Statuses, Priorities
const OptionGroupEditor: React.FC<{
  title: string;
  subtitle: string;
  items: CustomOptionItem[];
  prefixHash?: boolean;
  onChange: (nextItems: CustomOptionItem[]) => void;
}> = ({ title, subtitle, items, prefixHash = false, onChange }) => {
  const [newLabel, setNewLabel] = useState("");
  const [newColor, setNewColor] = useState<BadgeColorKey>("cyan");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const raw = newLabel.trim();
    if (!raw) return;
    const formatted =
      prefixHash && !raw.startsWith("#") ? `#${raw}` : raw;
    if (
      items.some(
        (i) => i.label.toLowerCase() === formatted.toLowerCase()
      )
    ) {
      setNewLabel("");
      return;
    }
    onChange([
      ...items,
      { id: formatted, label: formatted, color: newColor },
    ]);
    setNewLabel("");
  };

  const handleUpdateItem = (
    idx: number,
    updates: Partial<CustomOptionItem>
  ) => {
    const next = items.map((item, i) =>
      i === idx
        ? {
            ...item,
            ...updates,
            id: updates.label ? updates.label : item.id,
          }
        : item
    );
    onChange(next);
  };

  const handleDeleteItem = (idx: number) => {
    if (items.length <= 1) return;
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="rounded-xl border border-white/15 bg-black/30 p-4 space-y-3">
      <div>
        <h4 className="text-xs font-bold text-white">{title}</h4>
        <p className="text-[11px] text-white/55">{subtitle}</p>
      </div>

      {/* Existing items */}
      <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
        {items.map((item, idx) => (
          <div
            key={`${item.id}-${idx}`}
            className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5"
          >
            {/* Preview Badge */}
            <span
              className={`rounded border px-1.5 sm:px-2 py-0.5 text-[10px] sm:text-[11px] font-medium shrink-0 min-w-[56px] sm:min-w-[70px] text-center ${getBadgeClasses(
                item.color
              )}`}
            >
              {item.label}
            </span>

            {/* Editable Label Input */}
            <input
              type="text"
              value={item.label}
              onChange={(e) =>
                handleUpdateItem(idx, { label: e.target.value })
              }
              className="flex-1 min-w-0 rounded border border-white/10 bg-black/50 px-2 py-1 text-xs text-white focus:border-primary focus:outline-none"
            />

            {/* Color Selector */}
            <select
              value={item.color}
              onChange={(e) =>
                handleUpdateItem(idx, {
                  color: e.target.value as BadgeColorKey,
                })
              }
              className="rounded border border-white/15 bg-black/70 px-1.5 sm:px-2 py-1 text-[11px] sm:text-xs text-white focus:border-primary focus:outline-none shrink-0 w-20 sm:w-auto"
            >
              {BADGE_COLOR_KEYS.map((ck) => (
                <option key={ck} value={ck} className="bg-zinc-900 text-white">
                  {BADGE_COLOR_MAP[ck].label}
                </option>
              ))}
            </select>

            {/* Delete */}
            <button
              type="button"
              disabled={items.length <= 1}
              onClick={() => handleDeleteItem(idx)}
              className="p-1 rounded text-white/40 hover:text-red-400 disabled:opacity-20 transition-colors shrink-0"
              title="Delete option"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>

      {/* Add new item form */}
      <form
        onSubmit={handleAdd}
        className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/10"
      >
        <input
          type="text"
          value={newLabel}
          onChange={(e) => setNewLabel(e.target.value)}
          placeholder={
            prefixHash ? "Add new #tag..." : "Add new option..."
          }
          className="flex-1 min-w-[120px] rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white placeholder-white/35 focus:border-primary focus:outline-none"
        />
        <select
          value={newColor}
          onChange={(e) => setNewColor(e.target.value as BadgeColorKey)}
          className="rounded-lg border border-white/15 bg-black/70 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none shrink-0"
        >
          {BADGE_COLOR_KEYS.map((ck) => (
            <option key={ck} value={ck} className="bg-zinc-900 text-white">
              {BADGE_COLOR_MAP[ck].label}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-black hover:brightness-110 transition-all shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </form>
    </div>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  embedded = false,
  initialTab = "customize",
  onClose,
  profile,
  workspaceConfig,
  tasks,
  aiTemporarilyDisabled,
  effectiveApiKey,
  onSetAiTemporarilyDisabled,
  onSaveApiKey,
  onUpdateProfile,
  onUpdateWorkspaceConfig,
  onCustomVideoUploaded,
  onOpenCanvasSync,
  onSyncCanvasTasks,
  onSyncCanvasApi,
  onImportCalendarDeadlines,
  onShowToast,
}) => {
  const toUnifiedTab = (
    tab: SettingsTabId
  ): "general" | "ai" | "connections" | "customize" => {
    if (tab === "view" || tab === "appearance") return "general";
    if (tab === "ai" || tab === "memory") return "ai";
    if (tab === "integrations" || tab === "alerts") return "connections";
    return "customize";
  };

  const [activeGroup, setActiveGroup] = useState<
    "general" | "ai" | "connections" | "customize"
  >(() => toUnifiedTab(initialTab));
  const [settingsSearch, setSettingsSearch] = useState("");
  const [uploadStatus, setUploadStatus] = useState<string>("");
  const [canvasSyncLoading, setCanvasSyncLoading] = useState(false);
  const [canvasSyncMessage, setCanvasSyncMessage] = useState<string>("");
  const [canvasApiLoading, setCanvasApiLoading] = useState(false);
  const [canvasApiMessage, setCanvasApiMessage] = useState<string>("");
  const [showCanvasToken, setShowCanvasToken] = useState(false);
  const [gradeTargetPct, setGradeTargetPct] = useState<number>(90);
  const [finalWeightPct, setFinalWeightPct] = useState<number>(20);
  const [selectedGradeCourseId, setSelectedGradeCourseId] = useState<number | null>(null);
  const [gcalSyncLoading, setGcalSyncLoading] = useState(false);
  const [gcalMessage, setGcalMessage] = useState<string>("");
  const [geminiDocSyncLoading, setGeminiDocSyncLoading] = useState(false);
  const [geminiDocSyncStatus, setGeminiDocSyncStatus] = useState<string>("");
  const [showGeminiDocGuide, setShowGeminiDocGuide] = useState(false);
  const [copiedIcs, setCopiedIcs] = useState(false);
  const [newSectionTitle, setNewSectionTitle] = useState("");
  const [aiProvider, setAiProvider] = useState<AIProvider>(
    workspaceConfig.aiProvider ||
      (effectiveApiKey.startsWith("AIza") ? "gemini" : "nvidia")
  );
  const [apiKeyDraft, setApiKeyDraft] = useState<string>(effectiveApiKey || "");
  const [showApiKey, setShowApiKey] = useState<boolean>(false);
  const [verifyingApiKey, setVerifyingApiKey] = useState<boolean>(false);
  const [apiKeyStatus, setApiKeyStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [newMemoryContent, setNewMemoryContent] = useState("");
  const [newMemoryCategory, setNewMemoryCategory] =
    useState<MemoryNoteCategory>("life_event");
  const [editingMemoryId, setEditingMemoryId] = useState<string | null>(null);
  const [editingMemoryContent, setEditingMemoryContent] = useState("");

  const handleAddMemoryNote = (e: React.FormEvent) => {
    e.preventDefault();
    const text = newMemoryContent.trim();
    if (!text) return;
    const currentNotes = workspaceConfig.memoryNotes || [];
    const newNote: UserMemoryNote = {
      id:
        "mem_" +
        Date.now().toString(36) +
        Math.random().toString(36).slice(2, 6),
      category: newMemoryCategory,
      content: text,
      createdAt: new Date().toISOString(),
      source: "user",
    };
    onUpdateWorkspaceConfig({
      memoryNotes: [newNote, ...currentNotes],
    });
    setNewMemoryContent("");
  };

  const handleDeleteMemoryNote = (id: string) => {
    const currentNotes = workspaceConfig.memoryNotes || [];
    onUpdateWorkspaceConfig({
      memoryNotes: currentNotes.filter((n) => n.id !== id),
    });
  };

  const handleUpdateMemoryNote = (id: string) => {
    const text = editingMemoryContent.trim();
    if (!text) return;
    const currentNotes = workspaceConfig.memoryNotes || [];
    onUpdateWorkspaceConfig({
      memoryNotes: currentNotes.map((n) =>
        n.id === id
          ? { ...n, content: text, updatedAt: new Date().toISOString() }
          : n
      ),
    });
    setEditingMemoryId(null);
    setEditingMemoryContent("");
  };

  const handleClearAllMemory = () => {
    if (
      confirm(
        "Clear all AI memory notes? The agent will forget previously recorded life context."
      )
    ) {
      onUpdateWorkspaceConfig({ memoryNotes: [] });
    }
  };

  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveGroup(toUnifiedTab(initialTab));
      setSettingsSearch("");
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (isOpen) {
      const nextProvider: AIProvider =
        workspaceConfig.aiProvider ||
        (effectiveApiKey.startsWith("AIza") ? "gemini" : "nvidia");
      setAiProvider(nextProvider);
      const providerKey =
        nextProvider === "nvidia"
          ? workspaceConfig.nvidiaApiKey ||
            (effectiveApiKey.startsWith("nvapi-") ? effectiveApiKey : "")
          : workspaceConfig.geminiApiKey ||
            (effectiveApiKey.startsWith("AIza") ? effectiveApiKey : "");
      setApiKeyDraft(providerKey || effectiveApiKey || "");
      setApiKeyStatus(null);
    }
  }, [
    isOpen,
    effectiveApiKey,
    workspaceConfig.aiProvider,
    workspaceConfig.nvidiaApiKey,
    workspaceConfig.geminiApiKey,
  ]);

  if (!isOpen) return null;

  const hasSavedKey = effectiveApiKey.trim().length >= 15;

  const handleVerifyAndSaveKey = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = apiKeyDraft.trim();
    if (!trimmed) {
      setApiKeyStatus({
        type: "error",
        text:
          aiProvider === "nvidia"
            ? "Please paste your NVIDIA NIM API key (nvapi-...) first."
            : "Please paste your Google Gemini API key (AIza...) first.",
      });
      return;
    }

    setVerifyingApiKey(true);
    setApiKeyStatus(null);
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "verify",
          customApiKey: trimmed,
          aiProvider,
          nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.valid) {
        setApiKeyStatus({
          type: "error",
          text:
            data.error ||
            (aiProvider === "nvidia"
              ? "NVIDIA NIM rejected this API key (starts with nvapi-...)."
              : "Google AI rejected this API key (starts with AIza...)."),
        });
        return;
      }

      onSaveApiKey(
        trimmed,
        aiProvider,
        workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL
      );
      onSetAiTemporarilyDisabled(false);
      setApiKeyStatus({
        type: "success",
        text: `Verified & connected! Your ${
          aiProvider === "nvidia" ? "NVIDIA NIM" : "Google Gemini"
        } Agent is active.`,
      });
    } catch {
      setApiKeyStatus({
        type: "error",
        text: "Network error while verifying key. Please try again.",
      });
    } finally {
      setVerifyingApiKey(false);
    }
  };

  const origin =
    typeof window !== "undefined"
      ? window.location.origin
      : "https://tasks.sunayraval.com";
  const appleCalUrl = `${origin}/api/calendar/export?token=tk_${profile.id.slice(
    0,
    12
  )}`;

  const handleVideoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setUploadStatus("Saving video blob to IndexedDB...");
      await saveCustomVideoToIDB(file);
      onUpdateProfile({ video_bg_preset: "custom" });
      onCustomVideoUploaded();
      setUploadStatus(`Saved "${file.name}" locally (0 bandwidth)!`);
    } catch (err) {
      console.error(err);
      setUploadStatus("Failed to store video in IndexedDB.");
    }
  };

  const handleCanvasSyncClick = async () => {
    if (onOpenCanvasSync) {
      onOpenCanvasSync();
      return;
    }
    if (!onSyncCanvasTasks) return;
    setCanvasSyncLoading(true);
    setCanvasSyncMessage("");
    try {
      const res = await onSyncCanvasTasks(profile.canvas_feed_url || "");
      setCanvasSyncMessage(
        res.usedDemoFeed
          ? `Synced ${res.count} assignments from built-in HCPSS Canvas sample feed!`
          : `Synced ${res.count} live assignments from HCPSS Canvas iCal!`
      );
    } catch {
      setCanvasSyncMessage("Error syncing Canvas feed. Verify your .ics URL.");
    } finally {
      setCanvasSyncLoading(false);
    }
  };

  const handleGoogleCalendarSync = async () => {
    setGcalSyncLoading(true);
    setGcalMessage("");
    try {
      const res = await fetch("/api/calendar/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tasks }),
      });
      const data = await res.json();
      setGcalMessage(data.message || "Synced with Google Calendar.");
    } catch {
      setGcalMessage("Unable to reach Google Calendar sync endpoint.");
    } finally {
      setGcalSyncLoading(false);
    }
  };

  const handleCopyIcs = () => {
    navigator.clipboard.writeText(appleCalUrl);
    setCopiedIcs(true);
    setTimeout(() => setCopiedIcs(false), 2500);
  };

  const activeThemeColors =
    workspaceConfig.customThemeColors ||
    THEME_OPTIONS.find((t) => t.id === profile.theme)?.colors ||
    THEME_OPTIONS[0].colors;

  const UNIFIED_TABS: Array<{
    id: "general" | "ai" | "connections" | "customize";
    label: string;
    shortLabel: string;
    desc: string;
    keywords: string;
    icon: typeof Tags;
  }> = [
    {
      id: "general",
      label: "General & Look",
      shortLabel: "General",
      desc: "Layout, sidebar, themes & background",
      keywords: "layout sidebar view theme color palette background video blur dim completed",
      icon: Palette,
    },
    {
      id: "ai",
      label: "AI & Memory",
      shortLabel: "AI",
      desc: "Models, API keys, personal rules & memory notes",
      keywords: "ai model gemini nvidia api key tone coaching cursing rules skills memory context",
      icon: Bot,
    },
    {
      id: "connections",
      label: "Sync & Alerts",
      shortLabel: "Sync",
      desc: "Canvas LMS, calendars, desktop widget & ntfy briefs",
      keywords: "canvas lms grades calendar google apple ics widget token ntfy alerts notifications brief",
      icon: Calendar,
    },
    {
      id: "customize",
      label: "Board & Labels",
      shortLabel: "Board",
      desc: "Tags, categories, statuses, priorities & headers",
      keywords: "tags categories types statuses priorities columns sections headers dividers",
      icon: Tags,
    },
  ];

  const SEARCH_SHORTCUTS: Array<{
    label: string;
    hint: string;
    tab: "general" | "ai" | "connections" | "customize";
    keywords: string;
  }> = [
    { label: "Themes & Background", hint: "General & Look", tab: "general", keywords: "theme color palette aurora background video blur dim" },
    { label: "Sidebar & Layout", hint: "General & Look", tab: "general", keywords: "layout nav sidebar position view mode completed" },
    { label: "API Keys & Models", hint: "AI & Memory", tab: "ai", keywords: "api key nvidia gemini model provider" },
    { label: "Personal Agent Rules (skills.md)", hint: "AI & Memory", tab: "ai", keywords: "skills rules prompt preferences behavior" },
    { label: "AI Tone & Cursing Mode", hint: "AI & Memory", tab: "ai", keywords: "tone personality killer bee naruto cursing" },
    { label: "Life Context & Memory Notes", hint: "AI & Memory", tab: "ai", keywords: "memory notes context exams classes" },
    { label: "Canvas LMS & Live Grades", hint: "Sync & Alerts", tab: "connections", keywords: "canvas lms token grades assignments sync" },
    { label: "Google & Apple Calendar", hint: "Sync & Alerts", tab: "connections", keywords: "calendar google apple ics feed sync" },
    { label: "Desktop Widget Token", hint: "Sync & Alerts", tab: "connections", keywords: "widget mac desktop token" },
    { label: "Gemini Web Live Sync (Google Doc)", hint: "Sync & Alerts", tab: "connections", keywords: "gemini web google drive doc gem sync apps script live context" },
    { label: "Kite MCP Server & Access Key", hint: "Sync & Alerts", tab: "connections", keywords: "mcp gemini agent claude duet connector api key bearer" },
    { label: "ntfy Daily Briefs & Alerts", hint: "Sync & Alerts", tab: "connections", keywords: "ntfy alerts push notifications brief schedule" },
    { label: "Tags, Statuses & Priorities", hint: "Board & Labels", tab: "customize", keywords: "tags statuses priorities types categories columns headers" },
  ];

  const trimmedQuery = settingsSearch.trim().toLowerCase();
  const matchingShortcuts = trimmedQuery
    ? SEARCH_SHORTCUTS.filter(
        (s) =>
          s.label.toLowerCase().includes(trimmedQuery) ||
          s.keywords.includes(trimmedQuery)
      )
    : [];

  const currentTabMeta =
    UNIFIED_TABS.find((item) => item.id === activeGroup) || UNIFIED_TABS[0];
  const CurrentTabIcon = currentTabMeta.icon;

  const cardShell = (
      <div
        className={
          embedded
            ? "relative w-full max-w-5xl mx-auto min-h-[calc(100vh-7.5rem)] rounded-3xl border border-white/[0.10] bg-[#0e1015]/85 backdrop-blur-2xl shadow-xl flex flex-col md:flex-row overflow-hidden"
            : "relative w-full max-w-4xl h-[90vh] sm:h-[82vh] max-h-[780px] rounded-3xl border border-white/[0.12] bg-[#0e1015]/95 backdrop-blur-2xl shadow-[0_24px_80px_rgba(0,0,0,0.65)] flex flex-col md:flex-row overflow-hidden animate-in fade-in zoom-in-95 duration-150"
        }
        onClick={(e) => e.stopPropagation()}
      >
        {/* Minimalist Apple System Settings Sidebar */}
        <aside className="hidden md:flex w-52 shrink-0 flex-col border-r border-white/[0.08] bg-white/[0.02] select-none">
          <div className="px-4 pt-4 pb-3 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-semibold tracking-tight text-white/90">
                Settings
              </h2>
              <a
                href="/docs"
                target="_blank"
                rel="noreferrer"
                className="text-[10.5px] font-medium text-white/45 hover:text-white transition-colors"
              >
                Docs ↗
              </a>
            </div>

            {/* Instant Search */}
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/35 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={settingsSearch}
                onChange={(e) => setSettingsSearch(e.target.value)}
                placeholder="Search…"
                className="w-full rounded-xl border border-white/[0.08] bg-white/[0.05] pl-8 pr-2.5 py-1.5 text-[11.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
              />
            </div>
          </div>

          <nav
            aria-label="Settings Sections"
            className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-1"
          >
            {trimmedQuery ? (
              matchingShortcuts.length === 0 ? (
                <p className="px-2.5 py-3 text-[11px] text-white/40">
                  No matching settings.
                </p>
              ) : (
                matchingShortcuts.map((s) => (
                  <button
                    key={s.label}
                    type="button"
                    onClick={() => {
                      setActiveGroup(s.tab);
                      setSettingsSearch("");
                    }}
                    className="w-full rounded-xl px-2.5 py-2 text-left hover:bg-white/[0.08] transition-colors"
                  >
                    <div className="text-[11.5px] font-medium text-white">
                      {s.label}
                    </div>
                    <div className="text-[10px] text-white/40">{s.hint}</div>
                  </button>
                ))
              )
            ) : (
              UNIFIED_TABS.map((item) => {
                const Icon = item.icon;
                const isActive = activeGroup === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveGroup(item.id)}
                    className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-[12.5px] transition-colors ${
                      isActive
                        ? "bg-white/[0.11] text-white font-semibold"
                        : "text-white/60 hover:text-white hover:bg-white/[0.05] font-medium"
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        isActive ? "text-primary" : "text-white/45"
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })
            )}
          </nav>
        </aside>

        {/* Mobile Header + Clean Compact Pill Strip */}
        <div className="md:hidden shrink-0 border-b border-white/[0.08] bg-white/[0.02]">
          <div className="flex items-center justify-between px-4 py-3">
            <h2 className="text-sm font-semibold text-white">Settings</h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-white/55 hover:bg-white/10 hover:text-white transition-colors"
              aria-label="Close settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex items-center gap-1.5 px-3 pb-2.5 overflow-x-auto no-scrollbar">
            {UNIFIED_TABS.map((item) => {
              const Icon = item.icon;
              const isActive = activeGroup === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveGroup(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                    isActive
                      ? "bg-white/[0.14] text-white"
                      : "bg-white/[0.04] text-white/55 hover:text-white"
                  }`}
                >
                  <Icon className={`w-3.5 h-3.5 ${isActive ? "text-primary" : "text-white/45"}`} />
                  <span>{item.shortLabel}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Content Pane */}
        <div className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Minimalist Desktop Section Header */}
          <div className="hidden md:flex items-center justify-between border-b border-white/[0.08] px-6 py-3.5 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <CurrentTabIcon className="w-4 h-4 text-primary shrink-0" />
              <div className="min-w-0">
                <h3 className="text-[13.5px] font-semibold text-white leading-tight">
                  {currentTabMeta.label}
                </h3>
                <p className="text-[11px] text-white/45 truncate">
                  {currentTabMeta.desc}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-1.5 text-white/50 hover:bg-white/10 hover:text-white transition-colors shrink-0"
              aria-label="Close settings"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Tab Content Body */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-6 text-white">
          {/* TAB 1: BOARD & LABELS */}
          {activeGroup === "customize" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Customize Tags, Categories, Statuses &amp; Table Headers
                  </h3>
                  <p className="text-xs text-white/55">
                    Add, rename, recolor, or remove any option. Changes apply
                    instantly across your table dropdowns.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateWorkspaceConfig({
                      ...DEFAULT_WORKSPACE_CONFIG,
                      geminiApiKey: workspaceConfig.geminiApiKey,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/70 hover:text-white hover:border-white/30 transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset to Defaults</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Tags Editor */}
                <OptionGroupEditor
                  title="Tags (#Tags Dropdown)"
                  subtitle="Manage tags and their badge colors for the Tags dropdown."
                  items={workspaceConfig.tags}
                  prefixHash={true}
                  onChange={(tags) => onUpdateWorkspaceConfig({ tags })}
                />

                {/* Categories / Types Editor */}
                <OptionGroupEditor
                  title={`${workspaceConfig.columnHeaders.type} Options`}
                  subtitle="Manage task categories/types (e.g. College, School, Work, Club)."
                  items={workspaceConfig.types}
                  onChange={(types) => onUpdateWorkspaceConfig({ types })}
                />

                {/* Statuses Editor */}
                <OptionGroupEditor
                  title={`${workspaceConfig.columnHeaders.status} Options`}
                  subtitle="Manage workflow statuses (keep 'Done' for completion tracking)."
                  items={workspaceConfig.statuses}
                  onChange={(statuses) =>
                    onUpdateWorkspaceConfig({ statuses })
                  }
                />

                {/* Priorities Editor */}
                <OptionGroupEditor
                  title={`${workspaceConfig.columnHeaders.priority} Levels`}
                  subtitle="Manage priority levels and their badge colors."
                  items={workspaceConfig.priorities}
                  onChange={(priorities) =>
                    onUpdateWorkspaceConfig({ priorities })
                  }
                />
              </div>

              {/* Section Dividers Editor */}
              <div className="rounded-xl border border-white/15 bg-black/30 p-4 space-y-3">
                <div>
                  <h4 className="text-xs font-bold text-white">
                    Section Divider Headers
                  </h4>
                  <p className="text-[11px] text-white/55">
                    Rename, reorder, add, or remove table section groups (you
                    can also click any section header directly in the table).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {workspaceConfig.sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5"
                    >
                      <span className="text-[10px] font-mono text-white/40 w-5">
                        #{idx + 1}
                      </span>
                      <input
                        type="text"
                        value={sec.label}
                        onChange={(e) => {
                          const next = workspaceConfig.sections.map((s, i) =>
                            i === idx ? { ...s, label: e.target.value } : s
                          );
                          onUpdateWorkspaceConfig({ sections: next });
                        }}
                        className="flex-1 rounded border border-white/10 bg-black/50 px-2 py-1 text-xs text-white focus:border-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={workspaceConfig.sections.length <= 1}
                        onClick={() =>
                          onUpdateWorkspaceConfig({
                            sections: workspaceConfig.sections.filter(
                              (_, i) => i !== idx
                            ),
                          })
                        }
                        className="p-1 text-white/40 hover:text-red-400 disabled:opacity-20"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const cleaned = newSectionTitle.trim();
                    if (!cleaned) return;
                    const id = cleaned.toUpperCase().replace(/\s+/g, "_");
                    if (
                      !workspaceConfig.sections.some((s) => s.id === id)
                    ) {
                      onUpdateWorkspaceConfig({
                        sections: [
                          ...workspaceConfig.sections,
                          { id, label: cleaned, badge: "Custom" },
                        ],
                      });
                    }
                    setNewSectionTitle("");
                  }}
                  className="flex items-center gap-2 pt-2 border-t border-white/10"
                >
                  <input
                    type="text"
                    value={newSectionTitle}
                    onChange={(e) => setNewSectionTitle(e.target.value)}
                    placeholder="New section header title (e.g. 🚀 PROJECTS)..."
                    className="flex-1 rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white placeholder-white/35 focus:border-primary focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-black hover:brightness-110"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Section</span>
                  </button>
                </form>
              </div>

              {/* Column Headers & Workspace Titles Editor */}
              <div className="rounded-xl border border-white/15 bg-black/30 p-4 space-y-4">
                <div>
                  <h4 className="text-xs font-bold text-white">
                    Table Column Headers &amp; Workspace Titles
                  </h4>
                  <p className="text-[11px] text-white/55">
                    Edit any header label below, or simply click directly on any
                    header in the app to rename it inline.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-white/50 mb-1">
                      Workspace Main Title
                    </label>
                    <input
                      type="text"
                      value={workspaceConfig.workspaceTitle}
                      onChange={(e) =>
                        onUpdateWorkspaceConfig({
                          workspaceTitle: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-white/50 mb-1">
                      Top Navbar Brand Name
                    </label>
                    <input
                      type="text"
                      value={workspaceConfig.brandName}
                      onChange={(e) =>
                        onUpdateWorkspaceConfig({ brandName: e.target.value })
                      }
                      className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] text-white/50 mb-1">
                      Workspace Subtitle / Motto
                    </label>
                    <input
                      type="text"
                      value={workspaceConfig.workspaceSubtitle}
                      onChange={(e) =>
                        onUpdateWorkspaceConfig({
                          workspaceSubtitle: e.target.value,
                        })
                      }
                      className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-white/10">
                  {(
                    Object.keys(
                      workspaceConfig.columnHeaders
                    ) as Array<keyof ColumnHeadersConfig>
                  ).map((colKey) => (
                    <div key={colKey}>
                      <label className="block text-[10px] uppercase tracking-wider text-white/45 mb-1">
                        {colKey.replace("_", " ")} Column
                      </label>
                      <input
                        type="text"
                        value={workspaceConfig.columnHeaders[colKey]}
                        onChange={(e) =>
                          onUpdateWorkspaceConfig({
                            columnHeaders: {
                              ...workspaceConfig.columnHeaders,
                              [colKey]: e.target.value,
                            },
                          })
                        }
                        className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: APPEARANCE & VIDEO ENGINE */}
          {activeGroup === "general" && (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-bold text-white mb-1">
                  Full-Atmosphere Theme Palettes
                </h3>
                <p className="text-xs text-white/55 mb-3">
                  Themes transform the entire background aurora, glass panels,
                  table headers, section dividers, and accents.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {THEME_OPTIONS.map((t) => {
                    const selected =
                      profile.theme === t.id &&
                      !workspaceConfig.customThemeColors;
                    const isSharingan = t.id === "sharingan";
                    const isSakura = t.id === "sakura";
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          onUpdateWorkspaceConfig({ customThemeColors: null });
                          onUpdateProfile({
                            theme: t.id as ThemeName,
                            ...(t.id === "sharingan" ? { ai_tone: "killer_bee" } : {}),
                          });
                        }}
                        className={`flex items-center justify-between rounded-xl border p-3.5 text-left transition-all ${
                          selected
                            ? isSharingan
                              ? "border-red-500 bg-red-950/25 shadow-[0_0_24px_rgba(255,31,56,0.35)]"
                              : isSakura
                              ? "border-pink-400 bg-pink-950/25 shadow-[0_0_24px_rgba(255,126,182,0.35)]"
                              : "border-primary bg-primary/15 shadow-neon"
                            : isSharingan
                            ? "border-red-500/30 bg-red-950/10 hover:bg-red-950/20 hover:border-red-500/50"
                            : isSakura
                            ? "border-pink-400/30 bg-pink-950/10 hover:bg-pink-950/20 hover:border-pink-400/50"
                            : "border-white/10 bg-white/[0.03] hover:bg-white/[0.07]"
                        }`}
                      >
                        <div className="pr-2 min-w-0">
                          <div className="text-xs font-bold text-white flex items-center gap-1.5 flex-wrap">
                            <span>{t.name}</span>
                            {isSharingan && (
                              <span className="rounded bg-red-500/25 border border-red-500/40 px-1.5 py-0.2 text-[9px] font-bold text-red-300 uppercase tracking-wider">
                                Animated
                              </span>
                            )}
                            {isSakura && (
                              <span className="rounded bg-pink-500/25 border border-pink-400/40 px-1.5 py-0.2 text-[9px] font-bold text-pink-200 uppercase tracking-wider">
                                Animated
                              </span>
                            )}
                            {selected && (
                              <Check className="w-3.5 h-3.5 text-primary" />
                            )}
                          </div>
                          <div className="text-[11px] text-white/50 mt-0.5 line-clamp-1">
                            {t.subtitle}
                          </div>
                        </div>

                        {/* Swatches / Sharingan Eye / Sakura Blossom */}
                        <div className="flex items-center gap-2 shrink-0">
                          {isSharingan && (
                            <SharinganIcon
                              size={28}
                              animate
                              speed="normal"
                              glow={selected}
                              interactive
                            />
                          )}
                          {isSakura && (
                            <SakuraIcon size={28} animate glow={selected} />
                          )}
                          <div className="flex items-center -space-x-1.5 shrink-0">
                            {Object.values(t.colors).map((hex, i) => (
                              <span
                                key={i}
                                className="h-5 w-5 rounded-full border border-black/60"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Color Palette Picker */}
              <div className="rounded-xl border border-white/15 bg-black/30 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Custom Color Palette Studio
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Fine-tune individual colors for Background, Surface,
                      Accent, Primary &amp; Highlight.
                    </p>
                  </div>
                  {workspaceConfig.customThemeColors && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateWorkspaceConfig({ customThemeColors: null })
                      }
                      className="text-xs text-primary hover:underline"
                    >
                      Reset to Preset Theme
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {(
                    [
                      { key: "bgBase", label: "Background" },
                      { key: "surface", label: "Surface / Panel" },
                      { key: "accent", label: "Aurora Accent" },
                      { key: "primary", label: "Primary Glow" },
                      { key: "highlight", label: "Text Highlight" },
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.key}
                      className="flex flex-col gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] p-2.5 cursor-pointer hover:border-primary/50"
                    >
                      <span className="text-[10px] font-semibold text-white/70">
                        {item.label}
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={activeThemeColors[item.key]}
                          onChange={(e) => {
                            onUpdateWorkspaceConfig({
                              customThemeColors: {
                                ...activeThemeColors,
                                [item.key]: e.target.value,
                              },
                            });
                          }}
                          className="h-7 w-9 cursor-pointer rounded border-0 bg-transparent"
                        />
                        <span className="text-[11px] font-mono text-white/80">
                          {activeThemeColors[item.key]}
                        </span>
                      </div>
                    </label>
                  ))}
                </div>
              </div>

              {/* Video Background Preset & IndexedDB Custom Upload */}
              <div className="border-t border-white/10 pt-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Video className="w-4 h-4 text-primary" />
                      Ambient Video &amp; Particle Background Engine
                    </h3>
                    <p className="text-xs text-white/55">
                      Lower the Overlay Dimming slider below to make the
                      background colors and animations even more vivid!
                    </p>
                  </div>
                </div>

                {/* 4 Presets + Custom */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {(
                    [
                      { id: "aurora", label: "🌅 Clean Aurora" },
                      { id: "cyber", label: "🕸️ Neural Grid" },
                      { id: "lofi", label: "✨ Lofi Bokeh" },
                      { id: "particles", label: "🌌 Deep Particles" },
                      { id: "custom", label: "📁 Custom IDB" },
                    ] as Array<{ id: VideoPresetName; label: string }>
                  ).map((presetItem) => (
                    <button
                      key={presetItem.id}
                      type="button"
                      onClick={() =>
                        onUpdateProfile({ video_bg_preset: presetItem.id })
                      }
                      className={`rounded-xl border px-3 py-2.5 text-xs font-semibold transition-all ${
                        profile.video_bg_preset === presetItem.id
                          ? "border-primary bg-primary/20 text-highlight shadow-neon"
                          : "border-white/10 bg-white/5 text-white/70 hover:text-white"
                      }`}
                    >
                      {presetItem.label}
                    </button>
                  ))}
                </div>

                {/* Local IndexedDB Upload Box */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-dashed border-white/20 bg-white/[0.02] p-4">
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-white">
                      Upload Custom Loop Video (MP4 / WebM)
                    </div>
                    <div className="text-[11px] text-white/50">
                      Stored in local browser IndexedDB — zero cloud bandwidth.
                    </div>
                    {uploadStatus && (
                      <div className="text-[11px] text-emerald-400 font-medium pt-1">
                        {uploadStatus}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 transition-all">
                      <Upload className="w-3.5 h-3.5" />
                      <span>Choose Video</span>
                      <input
                        type="file"
                        accept="video/mp4,video/webm"
                        onChange={handleVideoFileChange}
                        className="hidden"
                      />
                    </label>
                    {profile.video_bg_preset === "custom" && (
                      <button
                        type="button"
                        onClick={async () => {
                          await clearCustomVideoFromIDB();
                          onUpdateProfile({ video_bg_preset: "aurora" });
                          setUploadStatus(
                            "Cleared custom video from IndexedDB."
                          );
                        }}
                        className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-white/70 hover:text-white"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>

                {/* Dim & Glass Blur Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-white/80">
                        Overlay Dimming (10% – 85%)
                      </span>
                      <span className="font-mono text-highlight">
                        {Math.round(profile.video_bg_dim * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={0.85}
                      step={0.05}
                      value={profile.video_bg_dim}
                      onChange={(e) =>
                        onUpdateProfile({
                          video_bg_dim: parseFloat(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--primary)] cursor-pointer"
                    />
                  </div>

                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-2">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-white/80">
                        Frosted Glass Blur (0px – 24px)
                      </span>
                      <span className="font-mono text-highlight">
                        {profile.video_bg_blur}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={2}
                      value={profile.video_bg_blur}
                      onChange={(e) =>
                        onUpdateProfile({
                          video_bg_blur: parseInt(e.target.value, 10),
                        })
                      }
                      className="w-full accent-[var(--primary)] cursor-pointer"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: LAYOUT & TASK DOCUMENT VIEW PREFERENCE */}
          {activeGroup === "general" && (
            <div className="space-y-6">
              {/* Navigation Bar Position (Left Sidebar vs Top Bar) */}
              <div className="space-y-3">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">
                    Navigation Bar Position
                  </h3>
                  <p className="text-xs text-white/55">
                    Switch between the organized Claude-style left sidebar or
                    the classic horizontal top navigation bar.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: "left",
                        title: "Left Sidebar (Claude Style)",
                        desc: "Organized vertical sidebar on the left with collapsible rail, grouped workspace sections, and bottom utility dock.",
                      },
                      {
                        id: "top",
                        title: "Top Navigation Bar",
                        desc: "Classic horizontal pill bar pinned at the top of your workspace.",
                      },
                    ] as Array<{
                      id: "left" | "top";
                      title: string;
                      desc: string;
                    }>
                  ).map((pos) => {
                    const currentPos = workspaceConfig.navPosition || "left";
                    const active = currentPos === pos.id;
                    return (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() =>
                          onUpdateWorkspaceConfig({ navPosition: pos.id })
                        }
                        className={`flex flex-col gap-3 rounded-xl border p-4 text-left transition-all ${
                          active
                            ? "border-primary bg-primary/15 shadow-neon"
                            : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                        }`}
                      >
                        {/* Mini Layout Wireframe Preview */}
                        <div className="w-full h-14 rounded-lg border border-white/15 bg-black/40 overflow-hidden flex">
                          {pos.id === "left" ? (
                            <>
                              <div className="w-10 h-full border-r border-white/15 bg-primary/20 p-1.5 flex flex-col justify-between">
                                <div className="space-y-1">
                                  <div className="h-1.5 w-full rounded bg-primary/70" />
                                  <div className="h-1 w-4/5 rounded bg-white/30" />
                                  <div className="h-1 w-3/4 rounded bg-white/20" />
                                </div>
                                <div className="h-1.5 w-5 rounded bg-white/25" />
                              </div>
                              <div className="flex-1 p-2 flex flex-col gap-1.5">
                                <div className="h-2 w-1/3 rounded bg-white/20" />
                                <div className="h-2 w-2/3 rounded bg-white/10" />
                              </div>
                            </>
                          ) : (
                            <div className="flex flex-col w-full h-full">
                              <div className="h-4 w-full border-b border-white/15 bg-primary/20 px-2 flex items-center justify-between">
                                <div className="h-1.5 w-6 rounded bg-primary/70" />
                                <div className="flex gap-1">
                                  <div className="h-1.5 w-5 rounded bg-white/35" />
                                  <div className="h-1.5 w-5 rounded bg-white/25" />
                                  <div className="h-1.5 w-5 rounded bg-white/25" />
                                </div>
                                <div className="h-1.5 w-4 rounded bg-white/25" />
                              </div>
                              <div className="flex-1 p-2 flex flex-col gap-1.5">
                                <div className="h-2 w-1/3 rounded bg-white/20" />
                                <div className="h-2 w-2/3 rounded bg-white/10" />
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white">
                              {pos.title}
                            </span>
                            {active && (
                              <Check className="w-4 h-4 text-primary shrink-0" />
                            )}
                          </div>
                          <p className="text-[11px] text-white/55 leading-relaxed">
                            {pos.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-white/10 pt-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-white mb-1">
                    Task Document Opening Behavior
                  </h3>
                  <p className="text-xs text-white/55">
                    Choose how the TipTap rich-text document editor opens when you
                    click the &ldquo;Doc&rdquo; button on a task row.
                  </p>
                </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {(
                  [
                    {
                      id: "slide_drawer",
                      title: "Slide Drawer (Default)",
                      desc: "Notion-style right-hand sliding sheet that keeps your table visible on the left.",
                    },
                    {
                      id: "center_modal",
                      title: "Center Glass Modal",
                      desc: "Focused distraction-free modal dialog in the center of your viewport.",
                    },
                    {
                      id: "inline",
                      title: "Inline Row Expansion",
                      desc: "Expands the rich-text editor directly underneath the active table row.",
                    },
                  ] as Array<{ id: ViewMode; title: string; desc: string }>
                ).map((mode) => {
                  const active = profile.view_mode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => onUpdateProfile({ view_mode: mode.id })}
                      className={`flex flex-col justify-between rounded-xl border p-4 text-left transition-all ${
                        active
                          ? "border-primary bg-primary/15 shadow-neon"
                          : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                      }`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-white">
                            {mode.title}
                          </span>
                          {active && (
                            <Check className="w-4 h-4 text-primary shrink-0" />
                          )}
                        </div>
                        <p className="text-[11px] text-white/55 leading-relaxed">
                          {mode.desc}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
              </div>

              {/* Show Completed Tasks Preference */}
              <div className="rounded-xl border border-white/15 bg-black/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-0.5">
                    <h4 className="text-xs font-bold text-white flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      Show completed tasks
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Display finished and checked-off tasks directly in the document table. When turned off, checking off a task automatically moves it to the Completed list.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateWorkspaceConfig({
                        showCompletedTasks: !workspaceConfig.showCompletedTasks,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      workspaceConfig.showCompletedTasks
                        ? "bg-primary"
                        : "bg-white/20"
                    }`}
                    role="switch"
                    aria-checked={Boolean(workspaceConfig.showCompletedTasks)}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow ring-0 transition duration-200 ease-in-out ${
                        workspaceConfig.showCompletedTasks
                          ? "translate-x-5 bg-black"
                          : "translate-x-0 bg-white"
                      }`}
                    />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: AI AGENT & API KEY */}
          {activeGroup === "ai" && (
            <div className="space-y-6">
              {/* 1. Enable / Hide AI Workspace Agent Toggle */}
              <div className="rounded-xl border border-white/15 bg-black/40 p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-primary" />
                      <h4 className="text-xs font-bold text-white">
                        Enable Gemini AI Workspace Agent
                      </h4>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          !aiTemporarilyDisabled
                            ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
                            : "border-zinc-400/30 bg-zinc-500/15 text-zinc-300"
                        }`}
                      >
                        {!aiTemporarilyDisabled ? "Enabled" : "Hidden for Session"}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/55 leading-relaxed">
                      When enabled, the hero homepage opens to your Gemini-styled AI Agent with a{" "}
                      <span className="text-white/80 font-medium">Chat / Tasks</span> tab switcher.
                      Turn off temporarily if you prefer a pure task-table workspace with all AI chats hidden.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onSetAiTemporarilyDisabled(!aiTemporarilyDisabled)
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      !aiTemporarilyDisabled ? "bg-primary" : "bg-white/20"
                    }`}
                    role="switch"
                    aria-checked={!aiTemporarilyDisabled}
                    aria-label="Enable Gemini AI Workspace Agent"
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow ring-0 transition duration-200 ease-in-out ${
                        !aiTemporarilyDisabled
                          ? "translate-x-5 bg-black"
                          : "translate-x-0 bg-white"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* 1b. Cursing Mode (Unfiltered Comedy) Toggle */}
              <div className="rounded-xl border border-rose-500/30 bg-rose-950/20 p-4 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm">🤬</span>
                      <h4 className="text-xs font-bold text-white">
                        Cursing Mode (Unfiltered Comedy)
                      </h4>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                          workspaceConfig.cursingMode
                            ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
                            : "border-zinc-400/30 bg-zinc-500/15 text-zinc-300"
                        }`}
                      >
                        {workspaceConfig.cursingMode ? "UNFILTERED ON" : "Off"}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/60 leading-relaxed">
                      All fun and games! When enabled, all AI models (Chat &amp;{" "}
                      <strong className="text-white">flo</strong> Study Tutor) openly
                      curse, roast, and drop hilarious vulgar profanity while still
                      organizing your tasks and teaching you accurately.
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateWorkspaceConfig({
                        cursingMode: !workspaceConfig.cursingMode,
                      })
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      workspaceConfig.cursingMode ? "bg-rose-500" : "bg-white/20"
                    }`}
                    role="switch"
                    aria-checked={Boolean(workspaceConfig.cursingMode)}
                    aria-label="Toggle Cursing Mode"
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow ring-0 transition duration-200 ease-in-out ${
                        workspaceConfig.cursingMode
                          ? "translate-x-5 bg-white"
                          : "translate-x-0 bg-white"
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* 1B. Modular Skills Library */}
              <SkillsLibraryPanel
                installedSkillIds={workspaceConfig.installedSkillIds}
                onChangeInstalled={(installedSkillIds) =>
                  onUpdateWorkspaceConfig({ installedSkillIds })
                }
              />

              {/* 1C. Personal Agent Skills (skills.md) */}
              <div className="rounded-xl border border-white/15 bg-black/35 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-primary" />
                      Personal Agent Rules (skills.md)
                    </h4>
                    <p className="text-[11px] text-white/55 mt-0.5">
                      Custom Markdown rules injected automatically into Kite alongside built-in playbooks (Day Planner, Exam Crunch, Sunday Reset, Syllabus Intake).
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    "- Never schedule deep work or study blocks after 9:30 PM.",
                    "- Always include a 10m break after every 60m study block.",
                    "- Keep chat replies ultra-concise (3–5 bullets max).",
                    "- Prioritize classes below 92% when scheduling exam prep.",
                  ].map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        const cur = (workspaceConfig.personalSkillsMd || "").trim();
                        if (cur.includes(chip)) return;
                        onUpdateWorkspaceConfig({
                          personalSkillsMd: cur ? `${cur}\n${chip}` : chip,
                        });
                      }}
                      className="rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.10] px-2.5 py-1 text-[10.5px] text-white/75 transition-colors"
                    >
                      + {chip.replace(/^- /, "").slice(0, 38)}…
                    </button>
                  ))}
                </div>

                <textarea
                  rows={4}
                  value={workspaceConfig.personalSkillsMd || ""}
                  onChange={(e) =>
                    onUpdateWorkspaceConfig({
                      personalSkillsMd: e.target.value,
                    })
                  }
                  placeholder="- Never schedule study blocks after 9:30 PM&#10;- Put hardest STEM tasks in the morning&#10;- Keep responses short and tactical"
                  className="w-full rounded-xl border border-white/12 bg-black/45 px-3 py-2 font-mono text-[11.5px] text-white/90 placeholder:text-white/30 focus:outline-none focus:border-primary/50 leading-relaxed"
                />
              </div>

              {/* 2. AI Provider & API Key Setup */}
              <div className="rounded-xl border border-white/15 bg-black/35 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-primary" />
                      AI Provider &amp; Model Setup (NVIDIA NIM + Google Gemini)
                    </h4>
                    <p className="text-[11px] text-white/55 mt-0.5">
                      Pair NVIDIA NIM (free inference on leading models at build.nvidia.com) with Google Gemini for automatic failover.
                    </p>
                  </div>

                  {hasSavedKey ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Connected (
                      {aiProvider === "nvidia" ? "NVIDIA NIM" : "Google Gemini"}{" "}
                      • {effectiveApiKey.slice(0, 6)}••••
                      {effectiveApiKey.slice(-4)})
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-semibold text-amber-200">
                      <AlertCircle className="w-3.5 h-3.5" />
                      No API Key Set
                    </span>
                  )}
                </div>

                {/* Provider Selector Tabs */}
                <div className="grid grid-cols-2 gap-2 rounded-xl bg-white/[0.04] p-1 border border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      setAiProvider("nvidia");
                      onUpdateWorkspaceConfig({ aiProvider: "nvidia" });
                      setApiKeyDraft(
                        workspaceConfig.nvidiaApiKey ||
                          (effectiveApiKey.startsWith("nvapi-") ? effectiveApiKey : "")
                      );
                      if (apiKeyStatus) setApiKeyStatus(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-bold transition-all ${
                      aiProvider === "nvidia"
                        ? "bg-primary text-black shadow-neon"
                        : "text-white/70 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <span>NVIDIA NIM</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold uppercase tracking-wider ${
                        aiProvider === "nvidia"
                          ? "bg-black/20 text-black"
                          : "bg-emerald-500/20 text-emerald-300"
                      }`}
                    >
                      Free Inference
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAiProvider("gemini");
                      onUpdateWorkspaceConfig({ aiProvider: "gemini" });
                      setApiKeyDraft(
                        workspaceConfig.geminiApiKey ||
                          (effectiveApiKey.startsWith("AIza") ? effectiveApiKey : "")
                      );
                      if (apiKeyStatus) setApiKeyStatus(null);
                    }}
                    className={`flex items-center justify-center gap-1.5 rounded-lg py-2 px-2 text-xs font-bold transition-all ${
                      aiProvider === "gemini"
                        ? "bg-primary text-black shadow-neon"
                        : "text-white/70 hover:text-white hover:bg-white/5"
                    }`}
                  >
                    <span>Google Gemini</span>
                    <span
                      className={`text-[9px] px-1.5 py-0.2 rounded-full font-bold uppercase tracking-wider ${
                        aiProvider === "gemini"
                          ? "bg-black/20 text-black"
                          : "bg-white/10 text-white/60"
                      }`}
                    >
                      Paired
                    </span>
                  </button>
                </div>

                {/* NVIDIA NIM Model Selector */}
                {aiProvider === "nvidia" && (
                  <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-white/90">
                        Active NVIDIA NIM Model
                      </label>
                      <span className="text-[10px] text-white/45">
                        Also switchable anytime in the chat bar
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {NVIDIA_MODEL_OPTIONS.map((m) => {
                        const isSelected =
                          (workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL) ===
                          m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateWorkspaceConfig({
                                nvidiaModel: m.id,
                                aiProvider: "nvidia",
                              })
                            }
                            className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-all ${
                              isSelected
                                ? "border-primary/60 bg-primary/15 text-white"
                                : "border-white/10 bg-black/30 text-white/70 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold truncate">
                                {m.name}
                              </span>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                  isSelected
                                    ? "bg-primary text-black"
                                    : "bg-white/10 text-white/65"
                                }`}
                              >
                                {m.badge}
                              </span>
                            </div>
                            <span className="text-[10px] text-white/45 truncate w-full mt-0.5">
                              {m.provider} • {m.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Google Gemini Model Selector */}
                {aiProvider === "gemini" && (
                  <div className="space-y-2 rounded-xl border border-white/10 bg-white/[0.02] p-3">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-white/90">
                        Active Google Gemini Model
                      </label>
                      <span className="text-[10px] text-white/45">
                        Also switchable anytime in the chat bar
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                      {(
                        [
                          {
                            id: "lite",
                            name: "Gemini 2.5 Flash-Lite",
                            badge: "Fastest",
                            desc: "Ultra-fast & high free-tier quota",
                          },
                          {
                            id: "flash",
                            name: "Gemini 2.0 Flash",
                            badge: "Balanced",
                            desc: "Fast, agile task & board actions",
                          },
                          {
                            id: "pro",
                            name: "Gemini 1.5 Pro",
                            badge: "Deep",
                            desc: "Deep planning & complex schedules",
                          },
                        ] as const
                      ).map((m) => {
                        const isSelected =
                          (workspaceConfig.geminiModel || "flash") === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateWorkspaceConfig({
                                geminiModel: m.id,
                                aiProvider: "gemini",
                              })
                            }
                            className={`flex flex-col items-start rounded-lg border px-2.5 py-2 text-left transition-all ${
                              isSelected
                                ? "border-primary/60 bg-primary/15 text-white"
                                : "border-white/10 bg-black/30 text-white/70 hover:border-white/25 hover:text-white"
                            }`}
                          >
                            <div className="flex w-full items-center justify-between gap-1.5">
                              <span className="text-[11px] font-bold truncate">
                                {m.name}
                              </span>
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                                  isSelected
                                    ? "bg-primary text-black"
                                    : "bg-white/10 text-white/65"
                                }`}
                              >
                                {m.badge}
                              </span>
                            </div>
                            <span className="text-[10px] text-white/45 truncate w-full mt-0.5">
                              {m.desc}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Dynamic 3-Step Instructions */}
                {aiProvider === "nvidia" ? (
                  <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3.5 space-y-2 text-[11px] text-white/75">
                    <div className="font-semibold text-white/90">
                      How to get a free NVIDIA NIM API key (~30 seconds):
                    </div>
                    <ol className="list-decimal pl-4 space-y-1 text-white/65">
                      <li>
                        Open{" "}
                        <a
                          href="https://build.nvidia.com/models"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-highlight underline underline-offset-2 hover:brightness-110 font-medium"
                        >
                          build.nvidia.com/models
                          <ExternalLink className="w-3 h-3" />
                        </a>{" "}
                        and sign in with your email, Google, or NVIDIA account.
                      </li>
                      <li>
                        Click any model and click{" "}
                        <strong className="text-white/90">&ldquo;Get API Key&rdquo;</strong>{" "}
                        (or <strong className="text-white/90">&ldquo;Generate Key&rdquo;</strong>) in the top right.
                      </li>
                      <li>
                        Copy the key (starts with <code className="text-highlight">nvapi-...</code>),
                        paste it below, and click <strong className="text-white/90">Verify &amp; Save Key</strong>.
                      </li>
                    </ol>
                  </div>
                ) : (
                  <div className="rounded-lg border border-white/10 bg-white/[0.025] p-3.5 space-y-2 text-[11px] text-white/75">
                    <div className="font-semibold text-white/90">
                      How to get a free Google Gemini API key (~30 seconds):
                    </div>
                    <ol className="list-decimal pl-4 space-y-1 text-white/65">
                      <li>
                        Open{" "}
                        <a
                          href="https://aistudio.google.com/app/apikey"
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-highlight underline underline-offset-2 hover:brightness-110 font-medium"
                        >
                          Google AI Studio (aistudio.google.com/app/apikey)
                          <ExternalLink className="w-3 h-3" />
                        </a>{" "}
                        and sign in with your Google account.
                      </li>
                      <li>
                        Click <strong className="text-white/90">&ldquo;Create API key&rdquo;</strong>{" "}
                        (free tier includes generous Gemini 3.8 Flash &amp; Pro usage).
                      </li>
                      <li>
                        Copy the key (starts with <code className="text-highlight">AIzaSy...</code>),
                        paste it below, and click <strong className="text-white/90">Verify &amp; Save Key</strong>.
                      </li>
                    </ol>
                  </div>
                )}

                {/* API Key Input & Verify Form */}
                <form onSubmit={handleVerifyAndSaveKey} className="space-y-2.5">
                  <label
                    htmlFor="settings-gemini-api-key"
                    className="sr-only"
                  >
                    AI API Key
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <input
                        id="settings-gemini-api-key"
                        type={showApiKey ? "text" : "password"}
                        value={apiKeyDraft}
                        onChange={(e) => {
                          const val = e.target.value;
                          setApiKeyDraft(val);
                          if (val.startsWith("nvapi-")) setAiProvider("nvidia");
                          if (val.startsWith("AIza")) setAiProvider("gemini");
                          if (apiKeyStatus) setApiKeyStatus(null);
                        }}
                        placeholder={
                          aiProvider === "nvidia"
                            ? "Paste NVIDIA NIM API key (nvapi-...)"
                            : "Paste Google AI API key (AIzaSy...)"
                        }
                        autoComplete="off"
                        spellCheck={false}
                        className="w-full rounded-xl border border-white/15 bg-black/60 pl-3.5 pr-10 py-2.5 text-xs text-white placeholder-white/30 focus:border-primary focus:outline-none font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => setShowApiKey((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-white/45 hover:text-white transition-colors"
                        title={showApiKey ? "Hide key" : "Show key"}
                      >
                        {showApiKey ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>

                    <button
                      type="submit"
                      disabled={verifyingApiKey}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-xs font-bold text-black hover:brightness-110 disabled:opacity-50 transition-all shrink-0 shadow-neon"
                    >
                      {verifyingApiKey ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          <span>Verifying...</span>
                        </>
                      ) : (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Verify &amp; Save Key</span>
                        </>
                      )}
                    </button>

                    {apiKeyDraft.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setApiKeyDraft("");
                          onSaveApiKey(null, aiProvider);
                          setApiKeyStatus({
                            type: "success",
                            text: `Removed saved ${
                              aiProvider === "nvidia"
                                ? "NVIDIA NIM"
                                : "Google Gemini"
                            } API key.`,
                          });
                        }}
                        className="inline-flex items-center justify-center gap-1 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-2.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 transition-colors shrink-0"
                        title="Remove saved API key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>

                  {apiKeyStatus && (
                    <div
                      className={`flex items-center gap-1.5 text-xs font-medium ${
                        apiKeyStatus.type === "success"
                          ? "text-emerald-400"
                          : "text-rose-400"
                      }`}
                    >
                      {apiKeyStatus.type === "success" ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{apiKeyStatus.text}</span>
                    </div>
                  )}
                </form>
              </div>

              {/* 3. Agent Coaching Personality */}
              <div>
                <h3 className="text-sm font-bold text-white mb-1">
                  Gemini Agent Personality &amp; Coaching Tone
                </h3>
                <p className="text-xs text-white/55 mb-3">
                  Configures how your workspace agent communicates, prioritizes, and coaches you.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(
                    [
                      {
                        id: "locked_in",
                        name: "🎯 Locked In",
                        desc: "Direct, disciplined, high-focus productivity coach.",
                      },
                      {
                        id: "chill_coach",
                        name: "🌿 Chill Coach",
                        desc: "Empathetic, steady, mindful pacing with zero burnout.",
                      },
                      {
                        id: "hyper_drive",
                        name: "⚡ Hyper Drive",
                        desc: "High-energy, intense, deadline-driven execution.",
                      },
                      {
                        id: "executive",
                        name: "📊 Executive",
                        desc: "Analytical, strategic, prioritizing high-ROI deliverables.",
                      },
                      {
                        id: "killer_bee",
                        name: "🎤 Killer Bee",
                        desc: "Eight-Tails rap flow & rhymes. Bakayaro! Konoyaro!",
                      },
                      {
                        id: "naruto",
                        name: "🍥 Naruto Uzumaki",
                        desc: "Believe it! Dattebayo! Relentless Hokage spirit & fiery focus.",
                      },
                    ] as Array<{ id: AITone; name: string; desc: string }>
                  ).map((t) => {
                    const active = profile.ai_tone === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onUpdateProfile({ ai_tone: t.id })}
                        className={`rounded-xl border p-3.5 text-left transition-all ${
                          active
                            ? "border-primary bg-primary/15 shadow-neon"
                            : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-bold text-white">
                          <span>{t.name}</span>
                          {active && <Check className="w-4 h-4 text-primary" />}
                        </div>
                        <p className="text-[11px] text-white/55 mt-1">
                          {t.desc}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: LIFE CONTEXT & MEMORY */}
          {activeGroup === "ai" && (
            <div className="space-y-6">
              {/* Header card */}
              <div className="rounded-xl border border-white/15 bg-white/[0.03] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Brain className="w-4 h-4 text-primary" />
                    <h3 className="text-sm font-bold text-white">
                      Life Context &amp; Agent Memory
                    </h3>
                    <span className="rounded-full bg-primary/20 border border-primary/40 px-2 py-0.5 text-[10px] font-bold text-primary">
                      {(workspaceConfig.memoryNotes || []).length} Saved
                    </span>
                  </div>
                  <p className="text-xs text-white/60">
                    Important milestones, recurring exams, commitments, and personal preferences remembered by your AI assistant across sessions. The agent automatically learns these from conversation or you can manually manage them below.
                  </p>
                </div>
                {(workspaceConfig.memoryNotes || []).length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearAllMemory}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 transition-all shrink-0 self-start sm:self-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Clear All</span>
                  </button>
                )}
              </div>

              {/* Add New Memory Note Form */}
              <form
                onSubmit={handleAddMemoryNote}
                className="rounded-xl border border-white/15 bg-white/[0.03] p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-white flex items-center gap-1.5">
                    <Plus className="w-3.5 h-3.5 text-primary" />
                    <span>Add New Context Note</span>
                  </span>
                  <span className="text-[11px] text-white/40">
                    Helps the agent plan your schedule realistically
                  </span>
                </div>

                <textarea
                  value={newMemoryContent}
                  onChange={(e) => setNewMemoryContent(e.target.value)}
                  placeholder="e.g. Taking Linear Algebra and FBLA this semester; prefer high-focus math blocks in the early afternoon; exams on Nov 18..."
                  rows={2}
                  className="w-full rounded-xl border border-white/15 bg-black/60 px-3.5 py-2.5 text-xs text-white placeholder-white/30 focus:border-primary focus:outline-none resize-none"
                />

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-white/50 shrink-0">Category:</span>
                    <select
                      value={newMemoryCategory}
                      onChange={(e) =>
                        setNewMemoryCategory(e.target.value as MemoryNoteCategory)
                      }
                      className="rounded-lg border border-white/15 bg-black/70 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none"
                    >
                      <option value="life_event" className="bg-zinc-900 text-white">
                        🗓️ Life Event / Milestone
                      </option>
                      <option value="academics" className="bg-zinc-900 text-white">
                        📚 Academics &amp; Classes
                      </option>
                      <option value="ongoing_goal" className="bg-zinc-900 text-white">
                        🎯 Ongoing Goal / Project
                      </option>
                      <option value="preference" className="bg-zinc-900 text-white">
                        ⚡ Preference &amp; Habit
                      </option>
                      <option value="general" className="bg-zinc-900 text-white">
                        💡 General Context
                      </option>
                    </select>
                  </div>

                  <button
                    type="submit"
                    disabled={!newMemoryContent.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-40 transition-all"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Save Note</span>
                  </button>
                </div>
              </form>

              {/* Notes List */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-semibold text-white/70">
                    Active Context Memory Notes ({(workspaceConfig.memoryNotes || []).length})
                  </span>
                  <span className="text-[10px] text-white/40">
                    Auto-injected into AI conversation context
                  </span>
                </div>

                {(workspaceConfig.memoryNotes || []).length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] p-8 text-center space-y-2">
                    <Brain className="w-8 h-8 text-white/20 mx-auto" />
                    <p className="text-xs font-semibold text-white/60">
                      No memory notes recorded yet
                    </p>
                    <p className="text-[11px] text-white/40 max-w-md mx-auto">
                      As you chat, the agent will automatically remember milestones, course schedules, and life context. You can also add notes above anytime!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                    {(workspaceConfig.memoryNotes || []).map((note) => {
                      const isEditing = editingMemoryId === note.id;
                      const categoryBadgeColor =
                        note.category === "life_event"
                          ? "bg-purple-500/20 text-purple-300 border-purple-500/30"
                          : note.category === "academics"
                          ? "bg-blue-500/20 text-blue-300 border-blue-500/30"
                          : note.category === "ongoing_goal"
                          ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/30"
                          : note.category === "preference"
                          ? "bg-amber-500/20 text-amber-300 border-amber-500/30"
                          : "bg-zinc-500/20 text-zinc-300 border-zinc-500/30";

                      const categoryLabel =
                        note.category === "life_event"
                          ? "Life Event"
                          : note.category === "academics"
                          ? "Academics"
                          : note.category === "ongoing_goal"
                          ? "Goal"
                          : note.category === "preference"
                          ? "Preference"
                          : "General";

                      return (
                        <div
                          key={note.id}
                          className="rounded-xl border border-white/10 bg-white/[0.03] p-3 hover:border-white/20 transition-all space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span
                                className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${categoryBadgeColor}`}
                              >
                                {categoryLabel}
                              </span>
                              <span className="flex items-center gap-1 text-[10px] text-white/40">
                                {note.source === "agent" ? (
                                  <>
                                    <Bot className="w-3 h-3 text-primary" />
                                    <span>Agent Memory</span>
                                  </>
                                ) : (
                                  <>
                                    <User className="w-3 h-3 text-white/60" />
                                    <span>You</span>
                                  </>
                                )}
                              </span>
                              {note.createdAt && (
                                <span className="text-[10px] text-white/30">
                                  {new Date(note.createdAt).toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                  })}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1">
                              {!isEditing ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingMemoryId(note.id);
                                      setEditingMemoryContent(note.content);
                                    }}
                                    className="p-1 rounded text-white/40 hover:text-white transition-colors"
                                    title="Edit note"
                                  >
                                    <Sliders className="w-3.5 h-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteMemoryNote(note.id)}
                                    className="p-1 rounded text-white/40 hover:text-red-400 transition-colors"
                                    title="Delete note"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setEditingMemoryId(null)}
                                  className="text-[11px] text-white/50 hover:text-white px-2 py-0.5"
                                >
                                  Cancel
                                </button>
                              )}
                            </div>
                          </div>

                          {isEditing ? (
                            <div className="space-y-2 pt-1">
                              <textarea
                                value={editingMemoryContent}
                                onChange={(e) => setEditingMemoryContent(e.target.value)}
                                rows={2}
                                className="w-full rounded-lg border border-white/20 bg-black/60 px-2.5 py-1.5 text-xs text-white focus:border-primary focus:outline-none resize-none"
                              />
                              <div className="flex justify-end gap-2">
                                <button
                                  type="button"
                                  onClick={() => handleUpdateMemoryNote(note.id)}
                                  className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1 text-xs font-bold text-black hover:brightness-110"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Save</span>
                                </button>
                              </div>
                            </div>
                          ) : (
                            <p className="text-xs text-white/85 leading-relaxed select-text">
                              {note.content}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: INTEGRATIONS */}
          {activeGroup === "connections" && (
            <div className="space-y-6">
              {/* 0. Direct Canvas REST API (Live Grades, Auto-Complete & Flo Modules) */}
              <div className="rounded-xl border border-primary/25 bg-white/[0.03] p-4 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Canvas REST API (Direct Integration)
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Syncs live grades, auto-completes submitted tasks, pulls rubrics, announcements &amp; course modules for my flo.
                    </p>
                  </div>
                  <span className="rounded-full bg-primary/15 border border-primary/35 px-2.5 py-0.5 text-[10px] font-semibold text-highlight">
                    Recommended
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <label className="text-[10.5px] text-white/50">
                      Canvas Instance URL
                    </label>
                    <input
                      type="url"
                      value={workspaceConfig.canvasApi?.baseUrl || ""}
                      onChange={(e) =>
                        onUpdateWorkspaceConfig({
                          canvasApi: {
                            baseUrl: e.target.value,
                            accessToken:
                              workspaceConfig.canvasApi?.accessToken || "",
                            autoCompleteSubmitted:
                              workspaceConfig.canvasApi?.autoCompleteSubmitted ??
                              true,
                            lastSyncedAt: workspaceConfig.canvasApi?.lastSyncedAt,
                            courses: workspaceConfig.canvasApi?.courses,
                            announcements:
                              workspaceConfig.canvasApi?.announcements,
                          },
                        })
                      }
                      placeholder="https://school.instructure.com"
                      className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white placeholder-white/30 focus:border-primary focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10.5px] text-white/50">
                      Personal Access Token
                    </label>
                    <div className="relative flex items-center">
                      <input
                        type={showCanvasToken ? "text" : "password"}
                        value={workspaceConfig.canvasApi?.accessToken || ""}
                        onChange={(e) =>
                          onUpdateWorkspaceConfig({
                            canvasApi: {
                              baseUrl: workspaceConfig.canvasApi?.baseUrl || "",
                              accessToken: e.target.value,
                              autoCompleteSubmitted:
                                workspaceConfig.canvasApi
                                  ?.autoCompleteSubmitted ?? true,
                              lastSyncedAt:
                                workspaceConfig.canvasApi?.lastSyncedAt,
                              courses: workspaceConfig.canvasApi?.courses,
                              announcements:
                                workspaceConfig.canvasApi?.announcements,
                            },
                          })
                        }
                        placeholder="Paste token from Canvas → Settings"
                        className="w-full rounded-xl border border-white/15 bg-black/60 pl-3 pr-9 py-2 text-xs text-white placeholder-white/30 focus:border-primary focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCanvasToken((v) => !v)}
                        className="absolute right-2.5 text-white/45 hover:text-white"
                        title={showCanvasToken ? "Hide token" : "Show token"}
                      >
                        {showCanvasToken ? (
                          <EyeOff className="w-3.5 h-3.5" />
                        ) : (
                          <Eye className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="inline-flex items-center gap-2 text-[11px] text-white/70 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={
                        workspaceConfig.canvasApi?.autoCompleteSubmitted ?? true
                      }
                      onChange={(e) =>
                        onUpdateWorkspaceConfig({
                          canvasApi: {
                            baseUrl: workspaceConfig.canvasApi?.baseUrl || "",
                            accessToken:
                              workspaceConfig.canvasApi?.accessToken || "",
                            autoCompleteSubmitted: e.target.checked,
                            lastSyncedAt: workspaceConfig.canvasApi?.lastSyncedAt,
                            courses: workspaceConfig.canvasApi?.courses,
                            announcements:
                              workspaceConfig.canvasApi?.announcements,
                          },
                        })
                      }
                      className="rounded border-white/25 bg-black/50 accent-primary"
                    />
                    <span>Auto-complete tasks when submitted on Canvas</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {onOpenCanvasSync && (
                      <button
                        type="button"
                        disabled={
                          !workspaceConfig.canvasApi?.baseUrl?.trim() ||
                          !workspaceConfig.canvasApi?.accessToken?.trim()
                        }
                        onClick={() => {
                          onClose();
                          onOpenCanvasSync();
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/[0.10] px-3.5 py-2 text-xs font-semibold text-white disabled:opacity-40 transition-all"
                      >
                        <span>Pick Assignments</span>
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={
                        canvasApiLoading ||
                        !workspaceConfig.canvasApi?.baseUrl?.trim() ||
                        !workspaceConfig.canvasApi?.accessToken?.trim()
                      }
                      onClick={async () => {
                        if (!onSyncCanvasApi) return;
                        setCanvasApiLoading(true);
                        setCanvasApiMessage("");
                        try {
                          const res = await onSyncCanvasApi(
                            workspaceConfig.canvasApi?.baseUrl || "",
                            workspaceConfig.canvasApi?.accessToken || ""
                          );
                          setCanvasApiMessage(
                            `Synced ${res.coursesCount} courses & grades · ${res.autoCompleted} auto-completed · ${res.assignmentsImported} assignments available to pick`
                          );
                        } catch (err) {
                          setCanvasApiMessage(
                            err instanceof Error
                              ? err.message
                              : "Canvas API sync failed."
                          );
                        } finally {
                          setCanvasApiLoading(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-45 transition-all"
                    >
                      {canvasApiLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>Sync Grades &amp; Modules</span>
                    </button>
                  </div>
                </div>

                {canvasApiMessage && (
                  <p className="text-xs text-emerald-300 font-medium">
                    {canvasApiMessage}
                  </p>
                )}

                {/* Live Synced Courses & Grade Calculator */}
                {(workspaceConfig.canvasApi?.courses || []).length > 0 && (
                  <div className="pt-3 border-t border-white/10 space-y-3">
                    <div className="flex items-center justify-between text-[11px] text-white/50">
                      <span>Live Course Grades</span>
                      {workspaceConfig.canvasApi?.lastSyncedAt && (
                        <span className="font-mono text-[10px]">
                          Synced{" "}
                          {new Date(
                            workspaceConfig.canvasApi.lastSyncedAt
                          ).toLocaleTimeString([], {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {(workspaceConfig.canvasApi?.courses || []).map((c) => {
                        const isSelected = selectedGradeCourseId === c.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() =>
                              setSelectedGradeCourseId(isSelected ? null : c.id)
                            }
                            className={`text-left rounded-xl border px-3 py-2 transition-colors ${
                              isSelected
                                ? "border-primary/45 bg-primary/10"
                                : "border-white/10 bg-black/35 hover:border-white/20"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-white truncate">
                                {c.courseCode}
                              </span>
                              <span className="font-mono text-xs font-bold text-highlight shrink-0">
                                {c.currentScore != null
                                  ? `${c.currentScore.toFixed(1)}%${
                                      c.currentGrade ? ` (${c.currentGrade})` : ""
                                    }`
                                  : "N/A"}
                              </span>
                            </div>
                            <div className="text-[10.5px] text-white/45 truncate mt-0.5">
                              {c.name}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* "What do I need on the final?" Quick Calculator */}
                    {(() => {
                      const courseList = workspaceConfig.canvasApi?.courses || [];
                      const targetCourse =
                        courseList.find((c) => c.id === selectedGradeCourseId) ||
                        courseList.find((c) => c.currentScore != null);
                      if (!targetCourse || targetCourse.currentScore == null) {
                        return null;
                      }
                      const w = Math.max(1, Math.min(99, finalWeightPct)) / 100;
                      const needed =
                        (gradeTargetPct - targetCourse.currentScore * (1 - w)) /
                        w;
                      return (
                        <div className="rounded-xl border border-white/10 bg-black/45 p-3 space-y-2 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-white/75 font-medium">
                              Final Exam Calculator ·{" "}
                              <span className="text-white">
                                {targetCourse.courseCode}
                              </span>
                            </span>
                            <span
                              className={`font-mono font-bold ${
                                needed <= 85
                                  ? "text-emerald-300"
                                  : needed <= 100
                                    ? "text-amber-300"
                                    : "text-rose-300"
                              }`}
                            >
                              Need {needed.toFixed(1)}%
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-3 text-[11px] text-white/55">
                            <label className="inline-flex items-center gap-1.5">
                              <span>Target %</span>
                              <input
                                type="number"
                                min={50}
                                max={100}
                                value={gradeTargetPct}
                                onChange={(e) =>
                                  setGradeTargetPct(Number(e.target.value) || 90)
                                }
                                className="w-14 rounded-lg border border-white/15 bg-black/60 px-2 py-0.5 text-center font-mono text-white"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1.5">
                              <span>Final Weight %</span>
                              <input
                                type="number"
                                min={5}
                                max={80}
                                value={finalWeightPct}
                                onChange={(e) =>
                                  setFinalWeightPct(Number(e.target.value) || 20)
                                }
                                className="w-14 rounded-lg border border-white/15 bg-black/60 px-2 py-0.5 text-center font-mono text-white"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* 1. HCPSS Canvas iCal Feed */}
              <div className="rounded-xl border border-white/15 bg-white/[0.03] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      HCPSS Canvas LMS iCal Feed Sync
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Paste your private Canvas Calendar Feed URL (or leave
                      blank to test with the built-in sample feed).
                    </p>
                  </div>
                  <span className="rounded-full bg-orange-500/20 border border-orange-400/40 px-2.5 py-0.5 text-[10px] font-semibold text-orange-300">
                    node-ical
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="url"
                    value={profile.canvas_feed_url || ""}
                    onChange={(e) =>
                      onUpdateProfile({ canvas_feed_url: e.target.value })
                    }
                    placeholder="https://hcpss.instructure.com/feeds/calendars/user_xxxx.ics"
                    className="flex-1 rounded-xl border border-white/15 bg-black/60 px-3.5 py-2 text-xs text-white placeholder-white/30 focus:border-primary focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={canvasSyncLoading}
                    onClick={handleCanvasSyncClick}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-50 transition-all shrink-0"
                  >
                    {canvasSyncLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>Sync Now</span>
                  </button>
                </div>

                {canvasSyncMessage && (
                  <p className="text-xs text-emerald-400 font-medium">
                    {canvasSyncMessage}
                  </p>
                )}
              </div>

              {/* 2. Google Calendar Sync */}
              <div className="rounded-xl border border-white/15 bg-white/[0.03] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <h4 className="text-xs font-bold text-white">
                    Google Calendar Two-Way Deadline Sync
                  </h4>
                  <p className="text-[11px] text-white/55">
                    Push task due dates and time blocks directly to your primary
                    Google Calendar.
                  </p>
                  {gcalMessage && (
                    <p className="text-xs text-highlight font-medium pt-1">
                      {gcalMessage}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={gcalSyncLoading}
                  onClick={handleGoogleCalendarSync}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2 text-xs font-semibold text-white hover:bg-white/15 transition-colors shrink-0"
                >
                  {gcalSyncLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Calendar className="w-3.5 h-3.5 text-primary" />
                  )}
                  <span>Sync Google Calendar</span>
                </button>
              </div>

              {/* 3. Apple Calendar / iOS .ics Subscription Feed */}
              <div className="rounded-xl border border-white/15 bg-white/[0.03] p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Apple Calendar &amp; iOS Reminders Live .ics Feed
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Subscribe in Apple Calendar (File → New Calendar
                      Subscription) using your authenticated token URL.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={appleCalUrl}
                    className="flex-1 rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white/80 font-mono focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCopyIcs}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors"
                  >
                    {copiedIcs ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                  <a
                    href={appleCalUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-xl bg-primary/20 border border-primary/40 px-3 py-2 text-xs font-semibold text-highlight hover:bg-primary/30 transition-colors"
                    title="Download / Preview .ics Feed"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>.ics</span>
                  </a>
                </div>
              </div>

              {/* 4. macOS Live Widget + Native Menu Bar & Desktop HUD */}
              <div className="rounded-xl border border-white/15 bg-white/[0.03] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      macOS Widget (`/widget` + Native Menu Bar &amp; Desktop HUD)
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Ultra-low-battery live `/widget` page + native Apple Silicon Mac app (`KiteWidget.app`) with Menu Bar status, Pin-to-Desktop, and Floating HUD modes.
                    </p>
                  </div>
                  <a
                    href={
                      workspaceConfig.widgetToken
                        ? `/widget?token=${encodeURIComponent(
                            workspaceConfig.widgetToken
                          )}`
                        : "/widget"
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-full border border-primary/35 bg-primary/15 px-2.5 py-0.5 text-[10px] font-semibold text-highlight hover:bg-primary/25"
                  >
                    <span>Preview /widget</span>
                    <ExternalLink className="w-2.5 h-2.5" />
                  </a>
                </div>

                {(() => {
                  const token = workspaceConfig.widgetToken || "";
                  const origin =
                    typeof window !== "undefined"
                      ? window.location.origin
                      : "https://kite.sunayraval.com";
                  const widgetUrl = token
                    ? `${origin}/widget?token=${encodeURIComponent(token)}&transparent=1`
                    : `${origin}/widget?transparent=1`;
                  const nativeAppCmd = `bash macos-app/build-and-run.sh "${origin}" "${token}"`;
                  return (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          readOnly
                          value={widgetUrl}
                          className="flex-1 min-w-[200px] rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white/80 font-mono focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(widgetUrl);
                            onShowToast?.("Copied /widget URL!");
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy URL</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const bytes = new Uint8Array(18);
                            if (
                              typeof crypto !== "undefined" &&
                              crypto.getRandomValues
                            ) {
                              crypto.getRandomValues(bytes);
                            }
                            const nextToken =
                              "kite_w_" +
                              Array.from(bytes, (b) =>
                                b.toString(16).padStart(2, "0")
                              ).join("");
                            onUpdateWorkspaceConfig({ widgetToken: nextToken });
                            onShowToast?.("Generated widget token");
                          }}
                          className="rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 transition-all shrink-0"
                        >
                          {token ? "New Token" : "Generate Token"}
                        </button>
                      </div>

                      <div className="rounded-xl border border-white/10 bg-black/50 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[10.5px] text-white/45">
                          <span>
                            Launch Native macOS Menu Bar + Desktop HUD (`0%` idle CPU):
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(nativeAppCmd);
                              onShowToast?.("Copied native Mac app launch command!");
                            }}
                            className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy command</span>
                          </button>
                        </div>
                        <code className="block text-[11px] font-mono text-highlight break-all">
                          {nativeAppCmd}
                        </code>
                      </div>
                    </div>
                  );
                })()}
              </div>

              {/* Gemini Web Live Sync (Google Doc → @Google Drive / Gem in gemini.google.com) */}
              <div className="rounded-2xl border border-white/10 bg-black/40 p-4 space-y-3">
                {(() => {
                  const gdoc = workspaceConfig.geminiDocSync;
                  const webhookUrl = gdoc?.webhookUrl || "";
                  const secret = gdoc?.secret || "";
                  const enabled = Boolean(gdoc?.enabled);

                  const ensureSecret = () => {
                    if (secret) return secret;
                    const nextSecret = generateGeminiDocSyncSecret();
                    onUpdateWorkspaceConfig({
                      geminiDocSync: {
                        enabled: gdoc?.enabled ?? true,
                        webhookUrl,
                        secret: nextSecret,
                        lastSyncedAt: gdoc?.lastSyncedAt || null,
                        lastSyncChars: gdoc?.lastSyncChars,
                        lastDocTitle: gdoc?.lastDocTitle || null,
                      },
                    });
                    return nextSecret;
                  };

                  const handleCopyAppsScript = () => {
                    const activeSecret = ensureSecret();
                    const origin =
                      typeof window !== "undefined"
                        ? window.location.origin
                        : "https://kite.sunayraval.com";
                    const script = generateGoogleAppsScript(activeSecret, origin);
                    navigator.clipboard?.writeText(script);
                    onShowToast?.("Copied Two-Way Google Apps Script (with secret + Kite URL)!");
                  };

                  const handleCopyGemInstructions = () => {
                    navigator.clipboard?.writeText(KITE_GEM_INSTRUCTIONS);
                    onShowToast?.("Copied Kite Gem instructions for gemini.google.com!");
                  };

                  const handleManualSync = async () => {
                    const url = webhookUrl.trim();
                    if (!url) {
                      setGeminiDocSyncStatus("Paste your Apps Script Web App URL first.");
                      return;
                    }
                    const activeSecret = ensureSecret();
                    setGeminiDocSyncLoading(true);
                    setGeminiDocSyncStatus("");
                    const docText = buildKiteLiveContextDocument({
                      tasks,
                      workspaceConfig,
                      userName: profile.full_name || null,
                    });
                    const res = await pushKiteContextToGoogleDoc({
                      webhookUrl: url,
                      secret: activeSecret,
                      content: docText,
                    });
                    setGeminiDocSyncLoading(false);
                    if (res.ok) {
                      onUpdateWorkspaceConfig({
                        geminiDocSync: {
                          enabled: true,
                          webhookUrl: url,
                          secret: activeSecret,
                          lastSyncedAt: res.updatedAt || new Date().toISOString(),
                          lastSyncChars: res.charCount ?? docText.length,
                          lastDocTitle: res.docTitle || "Kite Live Context",
                        },
                      });
                      setGeminiDocSyncStatus(
                        `Synced ${(res.charCount ?? docText.length).toLocaleString()} chars to "${res.docTitle || "Kite Live Context"}"`
                      );
                      onShowToast?.("Synced live Kite context to Google Doc!");
                    } else {
                      setGeminiDocSyncStatus(res.error || "Sync failed.");
                    }
                  };

                  return (
                    <>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h4 className="text-xs font-bold text-white">
                            Gemini Web Live Sync (`gemini.google.com` via `@Google Drive`)
                          </h4>
                          <p className="text-[11px] text-white/55">
                            Auto-updates a live Google Doc with your tasks, My Day, grades, ProWrite essays, brag sheet &amp; study notes so Gemini Web and Gemini mobile always stay in sync.
                          </p>
                        </div>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                            enabled && webhookUrl
                              ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                              : "border-white/15 bg-white/5 text-white/45"
                          }`}
                        >
                          {enabled && webhookUrl ? "Auto-Sync On" : "Not Connected"}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="url"
                          value={webhookUrl}
                          onChange={(e) =>
                            onUpdateWorkspaceConfig({
                              geminiDocSync: {
                                enabled: gdoc?.enabled ?? true,
                                webhookUrl: e.target.value,
                                secret: secret || generateGeminiDocSyncSecret(),
                                lastSyncedAt: gdoc?.lastSyncedAt || null,
                                lastSyncChars: gdoc?.lastSyncChars,
                                lastDocTitle: gdoc?.lastDocTitle || null,
                              },
                            })
                          }
                          placeholder="https://script.google.com/macros/s/.../exec"
                          className="flex-1 min-w-[220px] rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white/85 font-mono placeholder:text-white/30 focus:outline-none focus:border-white/35"
                        />
                        <button
                          type="button"
                          onClick={handleCopyAppsScript}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Apps Script</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyGemInstructions}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/85 hover:bg-white/15 transition-colors shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy Gem Prompt</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleManualSync}
                          disabled={geminiDocSyncLoading || !webhookUrl.trim()}
                          className="rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-black hover:bg-white/90 disabled:opacity-40 transition-all shrink-0"
                        >
                          {geminiDocSyncLoading ? "Syncing…" : "Sync Now"}
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/45 px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-medium text-white">
                            Auto-sync on changes (debounced 15s)
                          </div>
                          <div className="text-[10.5px] text-white/45">
                            {gdoc?.lastSyncedAt
                              ? `Last synced ${new Date(gdoc.lastSyncedAt).toLocaleTimeString([], {
                                  hour: "numeric",
                                  minute: "2-digit",
                                })}${gdoc.lastSyncChars ? ` · ${gdoc.lastSyncChars.toLocaleString()} chars` : ""}${
                                  gdoc.lastDocTitle ? ` · ${gdoc.lastDocTitle}` : ""
                                }`
                              : "Silently refreshes your Google Doc whenever tasks, schedule, essays, or grades change."}
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          onClick={() =>
                            onUpdateWorkspaceConfig({
                              geminiDocSync: {
                                enabled: !enabled,
                                webhookUrl,
                                secret: secret || generateGeminiDocSyncSecret(),
                                lastSyncedAt: gdoc?.lastSyncedAt || null,
                                lastSyncChars: gdoc?.lastSyncChars,
                                lastDocTitle: gdoc?.lastDocTitle || null,
                              },
                            })
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
                            enabled
                              ? "border-emerald-400/50 bg-emerald-500/80"
                              : "border-white/15 bg-white/10"
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                              enabled ? "translate-x-4" : "translate-x-0.5"
                            }`}
                          />
                        </button>
                      </div>

                      {geminiDocSyncStatus && (
                        <div
                          className={`text-[11px] px-3 py-2 rounded-xl border ${
                            geminiDocSyncStatus.startsWith("Synced")
                              ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-200"
                              : "border-rose-400/25 bg-rose-500/10 text-rose-200"
                          }`}
                        >
                          {geminiDocSyncStatus}
                        </div>
                      )}

                      <div className="pt-0.5">
                        <button
                          type="button"
                          onClick={() => setShowGeminiDocGuide((v) => !v)}
                          className="text-[11px] font-medium text-white/60 hover:text-white transition-colors"
                        >
                          {showGeminiDocGuide
                            ? "Hide 2-minute setup steps ▴"
                            : "How to set up in 2 minutes (100% free, works on gemini.google.com) ▾"}
                        </button>
                        {showGeminiDocGuide && (
                          <ol className="mt-2 space-y-1.5 rounded-xl border border-white/10 bg-black/50 p-3 text-[11px] text-white/70 list-decimal list-inside">
                            <li>
                              Create a blank Google Doc in Google Drive named{" "}
                              <span className="font-semibold text-white">Kite Live Context</span>.
                            </li>
                            <li>
                              Click <span className="font-semibold text-white">Extensions → Apps Script</span>, delete the default code, click{" "}
                              <span className="font-semibold text-white">Copy Apps Script</span> above, and paste it in.
                            </li>
                            <li>
                              Click <span className="font-semibold text-white">Deploy → New deployment → Web app</span>, set{" "}
                              <span className="font-semibold text-white">Execute as: Me</span> and{" "}
                              <span className="font-semibold text-white">Who has access: Anyone</span> (your embedded secret blocks unauthorized writes), authorize once, and copy the{" "}
                              <span className="font-mono text-white/90">/exec</span> URL.
                            </li>
                            <li>
                              Paste that URL above and click <span className="font-semibold text-white">Sync Now</span>.
                            </li>
                            <li>
                              <span className="font-semibold text-white">Enable Two-Way Commands (Optional, 30 sec):</span>{" "}
                              In Apps Script, click <span className="font-semibold text-white">Services → + → Google Tasks API → Add</span>, then click the{" "}
                              <span className="font-semibold text-white">Triggers (clock icon) → Add Trigger</span> → Function:{" "}
                              <span className="font-mono text-white/90">checkKiteCommands</span>, Time-driven →{" "}
                              <span className="font-semibold text-white">Minutes timer → Every minute</span>.
                            </li>
                            <li>
                              In <span className="font-semibold text-white">gemini.google.com</span>, enable{" "}
                              <span className="font-semibold text-white">Google Workspace</span> in Settings → Apps, create a{" "}
                              <span className="font-semibold text-white">Kite Gem</span>, attach your{" "}
                              <span className="font-semibold text-white">Kite Live Context</span> Doc, and paste the{" "}
                              <span className="font-semibold text-white">Copy Gem Prompt</span> instructions!
                            </li>
                          </ol>
                        )}
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Secure Kite MCP Server (/api/mcp) for Gemini Agent / Claude Duet / CLI */}
              <div className="rounded-2xl border border-white/10 bg-black/40 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold text-white">
                      Kite MCP Server (`/api/mcp` · Gemini Agent &amp; Claude Connector)
                    </h4>
                    <p className="text-[11px] text-white/55">
                      Secure StreamableHTTP MCP endpoint gated by a 256-bit Bearer key before any tasks, schedule, study, or ProWrite data is fetched.
                    </p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                      workspaceConfig.mcpToken
                        ? workspaceConfig.mcpAllowWrites
                          ? "border-amber-400/35 bg-amber-500/15 text-amber-200"
                          : "border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                        : "border-white/15 bg-white/5 text-white/45"
                    }`}
                  >
                    {workspaceConfig.mcpToken
                      ? workspaceConfig.mcpAllowWrites
                        ? "Protected · Read + Write"
                        : "Protected · Read-Only"
                      : "Disabled (no key)"}
                  </span>
                </div>

                {(() => {
                  const mcpKey = workspaceConfig.mcpToken || "";
                  const origin =
                    typeof window !== "undefined"
                      ? window.location.origin
                      : "https://kite.sunayraval.com";
                  const mcpUrl = `${origin}/api/mcp`;
                  const mcpConfigJson = JSON.stringify(
                    {
                      mcpServers: {
                        kite: {
                          url: mcpUrl,
                          headers: {
                            Authorization: `Bearer ${mcpKey || "kt_mcp_GENERATE_KEY_FIRST"}`,
                          },
                        },
                      },
                    },
                    null,
                    2
                  );

                  const handleGenerateMcpKey = () => {
                    const bytes = new Uint8Array(24);
                    if (
                      typeof crypto !== "undefined" &&
                      crypto.getRandomValues
                    ) {
                      crypto.getRandomValues(bytes);
                    }
                    const nextKey =
                      "kt_mcp_" +
                      Array.from(bytes, (b) =>
                        b.toString(16).padStart(2, "0")
                      ).join("");
                    onUpdateWorkspaceConfig({ mcpToken: nextKey });
                    onShowToast?.("Generated new 256-bit Kite MCP key");
                  };

                  return (
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="password"
                          readOnly
                          value={mcpKey}
                          placeholder="Click Generate Key to enable /api/mcp…"
                          className="flex-1 min-w-[200px] rounded-xl border border-white/15 bg-black/60 px-3 py-2 text-xs text-white/85 font-mono placeholder:text-white/30 focus:outline-none"
                        />
                        {mcpKey && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(mcpKey);
                              onShowToast?.("Copied Kite MCP key!");
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Key</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleGenerateMcpKey}
                          className="rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 transition-all shrink-0"
                        >
                          {mcpKey ? "Rotate Key" : "Generate Key"}
                        </button>
                        {mcpKey && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateWorkspaceConfig({ mcpToken: null });
                              onShowToast?.("Revoked Kite MCP key — endpoint locked");
                            }}
                            className="rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-2 text-xs font-semibold text-rose-200 transition-colors shrink-0"
                          >
                            Revoke
                          </button>
                        )}
                      </div>

                      {/* Read-Only vs Read+Write Permission Toggle */}
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-black/45 px-3 py-2">
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-medium text-white">
                            Allow MCP Write Tools (`create_task`, `complete_task`)
                          </div>
                          <div className="text-[10.5px] text-white/45">
                            Off by default so external agents can only read your Kite workspace.
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={Boolean(workspaceConfig.mcpAllowWrites)}
                          onClick={() =>
                            onUpdateWorkspaceConfig({
                              mcpAllowWrites: !workspaceConfig.mcpAllowWrites,
                            })
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                            workspaceConfig.mcpAllowWrites
                              ? "bg-amber-400"
                              : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-black transition-transform ${
                              workspaceConfig.mcpAllowWrites
                                ? "translate-x-4"
                                : "translate-x-1"
                            }`}
                          />
                        </button>
                      </div>

                      {mcpKey && (
                        <div className="rounded-xl border border-white/10 bg-black/55 p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-white/50">
                            <span>
                              MCP Client Config (Gemini CLI / Enterprise, Claude, Cursor, Antigravity):
                            </span>
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(
                                    `${mcpUrl}?key=${encodeURIComponent(mcpKey)}`
                                  );
                                  onShowToast?.("Copied MCP URL with key!");
                                }}
                                className="inline-flex items-center gap-1 text-white/70 hover:text-white font-medium"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy URL w/ Key</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard?.writeText(mcpConfigJson);
                                  onShowToast?.("Copied MCP JSON config!");
                                }}
                                className="inline-flex items-center gap-1 text-primary hover:underline font-medium"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy JSON</span>
                              </button>
                            </div>
                          </div>
                          <pre className="text-[10.5px] font-mono text-white/75 overflow-x-auto leading-relaxed">
                            {`{\n  "mcpServers": {\n    "kite": {\n      "url": "${mcpUrl}",\n      "headers": { "Authorization": "Bearer kt_mcp_••••••••" }\n    }\n  }\n}`}
                          </pre>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}

          {activeGroup === "connections" && (
            <NotificationsView
              profile={profile}
              tasks={tasks}
              workspaceConfig={workspaceConfig}
              onUpdateWorkspaceConfig={onUpdateWorkspaceConfig}
              onImportCalendarDeadlines={
                onImportCalendarDeadlines ||
                (async () => ({ imported: 0, skipped: 0 }))
              }
              onShowToast={onShowToast || (() => {})}
            />
          )}
        </div>

        {/* Footer (hidden in embedded full-tab mode since settings auto-save) */}
        {!embedded && (
          <div className="flex items-center justify-between border-t border-white/[0.08] px-5 sm:px-6 py-3 text-xs text-white/50 shrink-0">
            <span className="truncate">Changes auto-save &amp; sync</span>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-primary px-4 py-1.5 font-semibold text-black hover:brightness-110 transition-all shrink-0"
            >
              Done
            </button>
          </div>
        )}
        </div>
      </div>
  );

  if (embedded) {
    return cardShell;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-2 sm:p-4"
      onClick={onClose}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
      }}
    >
      {cardShell}
    </div>
  );
};

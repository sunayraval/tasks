"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_NVIDIA_MODEL,
  MailConnectionPublic,
  MailExtractedActionItem,
  MailMessageDetail,
  MailMessageSummary,
  MailProviderConfigStatus,
  MailSiftResult,
  TaskItem,
  UserProfile,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  AlertCircle,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Inbox,
  Loader2,
  Mail,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Unlink,
  X,
} from "lucide-react";
import { detectEmailActionTriage } from "@/utils/mail/triage";

interface MyMailViewProps {
  profile: UserProfile;
  workspaceConfig: WorkspaceConfig;
  hasApiKey: boolean;
  effectiveApiKey: string;
  onOpenApiKeySetup: () => void;
  onShowToast: (msg: string) => void;
  onAddTaskFromMail: (
    taskInput: Omit<TaskItem, "id" | "created_at" | "updated_at">
  ) => void;
  onAddAndScheduleTaskFromMail?: (
    taskInput: Omit<TaskItem, "id" | "created_at" | "updated_at">,
    durationMinutes: number
  ) => void;
  onLaunchDailyBrief: () => void;
}

function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

function cleanSenderName(rawFrom: string): string {
  const match = /^"?([^"<]+)"?\s*</.exec(rawFrom);
  if (match && match[1].trim()) return match[1].trim();
  return rawFrom.replace(/[<>]/g, "").trim();
}

function extractSenderEmail(rawFrom: string): string {
  const match = /<([^>]+)>/.exec(rawFrom);
  return match ? match[1].trim() : rawFrom.trim();
}

function getInitials(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9\s]/g, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "M";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function buildSandboxedEmailDoc(bodyHtml: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <base target="_blank" />
  <style>
    html, body {
      margin: 0;
      padding: 18px 22px;
      background: #ffffff;
      color: #18181b;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      word-wrap: break-word;
      overflow-wrap: break-word;
    }
    img { max-width: 100% !important; height: auto !important; }
    table { max-width: 100% !important; }
    a { color: #2563eb; }
    pre, code { white-space: pre-wrap; word-break: break-word; }
  </style>
</head>
<body>${bodyHtml}</body>
</html>`;
}

export const MyMailView: React.FC<MyMailViewProps> = React.memo(
  ({
    profile,
    workspaceConfig,
    hasApiKey,
    effectiveApiKey,
    onOpenApiKeySetup,
    onShowToast,
    onAddTaskFromMail,
    onAddAndScheduleTaskFromMail,
    onLaunchDailyBrief,
  }) => {
    const [connections, setConnections] = useState<MailConnectionPublic[]>([]);
    const [configStatus, setConfigStatus] = useState<MailProviderConfigStatus>({
      gmailConfigured: true,
    });
    const [loadingConns, setLoadingConns] = useState(true);
    const [triageTitleDraft, setTriageTitleDraft] = useState("");
    const [triageDuration, setTriageDuration] = useState(30);
    const [triagedIds, setTriagedIds] = useState<Set<string>>(new Set());

    // Search & filter state
    const [messages, setMessages] = useState<MailMessageSummary[]>([]);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [searchDraft, setSearchDraft] = useState("");
    const [activeQuery, setActiveQuery] = useState("");
    const [resolvedQuery, setResolvedQuery] = useState("");
    const [showFilters, setShowFilters] = useState(false);
    const [fromFilter, setFromFilter] = useState("");
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [hasAttachment, setHasAttachment] = useState(false);
    const [daysBack, setDaysBack] = useState<number>(14); // 0 = All Time

    // Reader state
    const [selectedMsg, setSelectedMsg] = useState<MailMessageSummary | null>(
      null
    );
    const [readerDetail, setReaderDetail] = useState<MailMessageDetail | null>(
      null
    );
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [readerMode, setReaderMode] = useState<"formatted" | "plain">(
      "formatted"
    );

    // Collapsible AI Sifter Drawer state
    const [siftOpen, setSiftOpen] = useState(false);
    const [siftFocus, setSiftFocus] = useState("");
    const [isSifting, setIsSifting] = useState(false);
    const [siftResult, setSiftResult] = useState<MailSiftResult | null>(null);
    const [addedActionIds, setAddedActionIds] = useState<Set<string>>(
      new Set()
    );
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "http://localhost:3000";

    const activeFilterCount =
      (fromFilter.trim() ? 1 : 0) +
      (unreadOnly ? 1 : 0) +
      (hasAttachment ? 1 : 0) +
      (daysBack !== 14 ? 1 : 0);

    const loadConnections = useCallback(async () => {
      try {
        setLoadingConns(true);
        const res = await fetch("/api/mail/connections");
        if (res.ok) {
          const data = await res.json();
          setConnections(Array.isArray(data.connections) ? data.connections : []);
          if (data.configStatus) {
            setConfigStatus(data.configStatus);
          }
        }
      } catch (err) {
        console.warn("Failed loading mail connections:", err);
      } finally {
        setLoadingConns(false);
      }
    }, []);

    const handleOpenMessage = useCallback(
      async (msg: MailMessageSummary) => {
        setSelectedMsg(msg);
        setReaderDetail(null);
        setLoadingDetail(true);
        try {
          const res = await fetch("/api/mail/messages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "read",
              messageId: msg.id,
              accountEmail: msg.accountEmail,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.message) setReaderDetail(data.message);
          }
        } catch {
          onShowToast("Could not load full email body.");
        } finally {
          setLoadingDetail(false);
        }
      },
      [onShowToast]
    );

    const loadMessages = useCallback(
      async (overrides?: {
        query?: string;
        fromFilter?: string;
        daysBack?: number;
        unreadOnly?: boolean;
        hasAttachment?: boolean;
      }) => {
        setLoadingMessages(true);
        const q = overrides?.query !== undefined ? overrides.query : activeQuery;
        const fromF =
          overrides?.fromFilter !== undefined
            ? overrides.fromFilter
            : fromFilter;
        const uOnly =
          overrides?.unreadOnly !== undefined
            ? overrides.unreadOnly
            : unreadOnly;
        const hasAtt =
          overrides?.hasAttachment !== undefined
            ? overrides.hasAttachment
            : hasAttachment;
        // When user runs a search query, search All Time (daysBack=0) unless they explicitly changed timeframe
        const dBack =
          overrides?.daysBack !== undefined
            ? overrides.daysBack
            : q.trim() || fromF.trim()
            ? 0
            : daysBack;

        try {
          const res = await fetch("/api/mail/messages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              query: q,
              fromFilter: fromF,
              daysBack: dBack,
              unreadOnly: uOnly,
              hasAttachment: hasAtt,
              maxPerAccount: 25,
              filterSensitive: false,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            const list: MailMessageSummary[] = Array.isArray(data.messages)
              ? data.messages
              : [];
            setMessages(list);
            setResolvedQuery(
              typeof data.resolvedQuery === "string" ? data.resolvedQuery : ""
            );
            // If user asked for "my last message from X", auto-open the latest match!
            if (data.wantsLatest && list.length > 0) {
              handleOpenMessage(list[0]);
            }
          }
        } catch (err) {
          console.warn("Failed loading mail messages:", err);
        } finally {
          setLoadingMessages(false);
        }
      },
      [
        activeQuery,
        fromFilter,
        unreadOnly,
        hasAttachment,
        daysBack,
        handleOpenMessage,
      ]
    );

    useEffect(() => {
      loadConnections();
    }, [loadConnections]);

    useEffect(() => {
      if (connections.length > 0) {
        loadMessages();
      } else {
        setMessages([]);
        setSelectedMsg(null);
        setReaderDetail(null);
      }
    }, [connections.length, loadMessages]);

    const handleSearchSubmit = (e: React.FormEvent) => {
      e.preventDefault();
      const cleaned = searchDraft.trim();
      setActiveQuery(cleaned);
      loadMessages({
        query: cleaned,
        daysBack: cleaned ? 0 : daysBack,
      });
    };

    const handleClearSearch = () => {
      setSearchDraft("");
      setActiveQuery("");
      setResolvedQuery("");
      setFromFilter("");
      setUnreadOnly(false);
      setHasAttachment(false);
      setDaysBack(14);
      loadMessages({
        query: "",
        fromFilter: "",
        unreadOnly: false,
        hasAttachment: false,
        daysBack: 14,
      });
    };

    const handleDisconnect = async (conn: MailConnectionPublic) => {
      try {
        const res = await fetch(
          `/api/mail/connections?id=${encodeURIComponent(conn.id)}`,
          { method: "DELETE" }
        );
        if (res.ok) {
          const data = await res.json();
          setConnections(Array.isArray(data.connections) ? data.connections : []);
          onShowToast(`Disconnected ${conn.email}`);
        }
      } catch {
        onShowToast("Failed to disconnect account.");
      }
    };

    const handleRunAiSift = async () => {
      if (!hasApiKey) {
        onOpenApiKeySetup();
        return;
      }
      if (connections.length === 0) {
        onShowToast("Connect Gmail first to sift your inbox.");
        return;
      }
      setSiftOpen(true);
      setIsSifting(true);
      try {
        const res = await fetch("/api/mail/sift", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customApiKey: effectiveApiKey,
            geminiApiKey: workspaceConfig.geminiApiKey || undefined,
            nvidiaApiKey: workspaceConfig.nvidiaApiKey || undefined,
            aiProvider: workspaceConfig.aiProvider || "nvidia",
            nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
            daysBack: daysBack > 0 ? Math.min(14, daysBack) : 7,
            focusPrompt: siftFocus,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.result) {
          onShowToast(data.error || "AI Mail Sifter failed.");
          return;
        }
        setSiftResult(data.result);
      } catch {
        onShowToast("Network error while sifting inbox.");
      } finally {
        setIsSifting(false);
      }
    };

    const handlePushActionItemToTasks = (item: MailExtractedActionItem) => {
      const defaultStatus = workspaceConfig.statuses[0]?.label || "To Do";
      onAddTaskFromMail({
        user_id: profile.id,
        title: item.title,
        content: `<p><strong>Source Email:</strong> ${item.sourceSubject}</p><p><strong>From:</strong> ${item.sourceFrom}</p><p>${item.notes}</p>`,
        status: defaultStatus,
        type: item.type || "General",
        priority: item.priority || "Medium",
        due_date: item.dueDate
          ? new Date(`${item.dueDate}T17:00:00`).toISOString()
          : null,
        estimated_minutes: item.estimatedMinutes || 30,
        tags: ["#Mail"],
        notes: item.notes || `From ${item.sourceFrom}`,
        subtasks: [],
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {},
        section_group: "TODAY",
        order_index: 0,
        completed_at: null,
      });
      setAddedActionIds((prev) => new Set(prev).add(item.id));
    };

    const handleTurnEmailIntoTask = (
      msg: MailMessageSummary,
      options?: {
        scheduleNow?: boolean;
        overrideTitle?: string;
        overrideDuration?: number;
        dueDate?: string | null;
        priority?: "Urgent" | "High" | "Medium" | "Low";
        type?: string;
      }
    ) => {
      const defaultStatus = workspaceConfig.statuses[0]?.label || "To Do";
      const sender = cleanSenderName(msg.from);
      const duration = options?.overrideDuration || 20;
      const taskPayload: Omit<TaskItem, "id" | "created_at" | "updated_at"> = {
        user_id: profile.id,
        title: (options?.overrideTitle || "").trim() || `Follow up: ${msg.subject}`,
        content: `<p><strong>From:</strong> ${msg.from}</p><p>${
          readerDetail?.bodyText
            ? readerDetail.bodyText.slice(0, 1200).replace(/\n/g, "<br/>")
            : msg.snippet
        }</p>`,
        status: defaultStatus,
        type: options?.type || "General",
        priority: options?.priority || "Medium",
        due_date: options?.dueDate
          ? new Date(`${options.dueDate}T17:00:00`).toISOString()
          : null,
        estimated_minutes: duration,
        tags: ["#Mail"],
        notes: `Email from ${sender}`,
        subtasks: [],
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {},
        section_group: "TODAY",
        order_index: 0,
        completed_at: null,
      };
      if (options?.scheduleNow && onAddAndScheduleTaskFromMail) {
        onAddAndScheduleTaskFromMail(taskPayload, duration);
      } else {
        onAddTaskFromMail(taskPayload);
      }
      setTriagedIds((prev) => new Set(prev).add(msg.id));
    };

    const handlePushAndScheduleActionItem = (item: MailExtractedActionItem) => {
      const defaultStatus = workspaceConfig.statuses[0]?.label || "To Do";
      const duration = item.estimatedMinutes || 30;
      const payload: Omit<TaskItem, "id" | "created_at" | "updated_at"> = {
        user_id: profile.id,
        title: item.title,
        content: `<p><strong>Source Email:</strong> ${item.sourceSubject}</p><p><strong>From:</strong> ${item.sourceFrom}</p><p>${item.notes}</p>`,
        status: defaultStatus,
        type: item.type || "General",
        priority: item.priority || "Medium",
        due_date: item.dueDate
          ? new Date(`${item.dueDate}T17:00:00`).toISOString()
          : null,
        estimated_minutes: duration,
        tags: ["#Mail"],
        notes: item.notes || `From ${item.sourceFrom}`,
        subtasks: [],
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {},
        section_group: "TODAY",
        order_index: 0,
        completed_at: null,
      };
      if (onAddAndScheduleTaskFromMail) {
        onAddAndScheduleTaskFromMail(payload, duration);
      } else {
        onAddTaskFromMail(payload);
      }
      setAddedActionIds((prev) => new Set(prev).add(item.id));
    };

    const sandboxedSrcDoc = useMemo(() => {
      if (!readerDetail?.bodyHtml) return "";
      return buildSandboxedEmailDoc(readerDetail.bodyHtml);
    }, [readerDetail?.bodyHtml]);

    const handleCopy = (key: string, value: string) => {
      navigator.clipboard?.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    };

    return (
      <div className="flex flex-col gap-3.5 pb-6">
        {/* Compact Single-Row Top Command Bar */}
        <div className="rounded-2xl border theme-panel px-4 py-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            {/* Left: Title + Connected Account Pill */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex items-center gap-2 shrink-0">
                <Mail className="w-4 h-4 text-primary" />
                <h1 className="text-sm sm:text-base font-bold text-white tracking-tight">
                  my mail
                </h1>
              </div>

              {loadingConns ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-white/45" />
              ) : (
                connections.map((conn) => (
                  <div
                    key={conn.id}
                    className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] pl-2.5 pr-1 py-0.5 text-[11px]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    <span className="text-white/75 max-w-[160px] truncate">
                      {conn.email}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDisconnect(conn)}
                      className="rounded-full p-0.5 text-white/40 hover:text-rose-300 transition-colors"
                      title={`Disconnect ${conn.email}`}
                    >
                      <Unlink className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}

              <span
                title="Read-Only access · AES-256 encrypted · 2FA & password resets auto-filtered from AI"
                className="hidden xl:inline-flex items-center gap-1 text-[11px] text-emerald-300/80"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
              </span>
            </div>

            {/* Center: Prominent Natural-Language & Advanced Search Bar */}
            {connections.length > 0 && (
              <form
                onSubmit={handleSearchSubmit}
                className="flex items-center gap-1.5 flex-1 min-w-[240px] max-w-xl"
              >
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-white/45 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchDraft}
                    onChange={(e) => setSearchDraft(e.target.value)}
                    placeholder='Search mail or try "find my last message from UMD"…'
                    className="w-full rounded-xl border theme-input pl-9 pr-8 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none"
                  />
                  {(searchDraft || activeQuery || activeFilterCount > 0) && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/45 hover:text-white"
                      title="Clear search & filters"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowFilters((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-medium transition-colors shrink-0 ${
                    showFilters || activeFilterCount > 0
                      ? "border-primary/50 bg-primary/15 text-highlight"
                      : "border-white/12 bg-white/[0.04] text-white/70 hover:text-white"
                  }`}
                  title="Advanced search filters"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Filters</span>
                  {activeFilterCount > 0 && (
                    <span className="rounded-full bg-primary px-1.5 text-[10px] font-bold text-black">
                      {activeFilterCount}
                    </span>
                  )}
                </button>
              </form>
            )}

            {/* Right: Clean Action Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {connections.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (siftResult) {
                        setSiftOpen((v) => !v);
                      } else {
                        handleRunAiSift();
                      }
                    }}
                    disabled={isSifting}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                      siftOpen
                        ? "border-primary/50 bg-primary/20 text-highlight"
                        : "border-white/15 bg-white/[0.05] hover:bg-white/10 text-white/90"
                    }`}
                  >
                    {isSifting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>AI Sift</span>
                  </button>

                  <button
                    type="button"
                    onClick={onLaunchDailyBrief}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-2 text-xs font-bold text-black hover:brightness-110 transition-all shadow-neon"
                  >
                    <span>Daily Brief</span>
                  </button>

                  <button
                    type="button"
                    disabled={loadingMessages}
                    onClick={() => loadMessages()}
                    className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 p-2 text-white/75 hover:text-white disabled:opacity-40 transition-colors"
                    title="Refresh inbox"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        loadingMessages ? "animate-spin" : ""
                      }`}
                    />
                  </button>
                </>
              )}

              <a
                href="/api/mail/connect/gmail"
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  connections.length === 0
                    ? "border-rose-400/40 bg-rose-500/20 hover:bg-rose-500/30 text-rose-100"
                    : "border-white/12 bg-white/[0.04] hover:bg-white/10 text-white/75 hover:text-white"
                }`}
                title="Connect another Gmail account"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{connections.length === 0 ? "Connect Gmail" : "Add"}</span>
              </a>
            </div>
          </div>

          {/* Collapsible Advanced Filters Row */}
          {showFilters && connections.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-white/10 text-xs">
              <div className="flex items-center gap-1.5">
                <span className="text-white/50 text-[11px]">From:</span>
                <input
                  type="text"
                  value={fromFilter}
                  onChange={(e) => setFromFilter(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") loadMessages({ fromFilter });
                  }}
                  placeholder="e.g. umd.edu or Berkeley"
                  className="w-44 rounded-lg border theme-input px-2.5 py-1 text-xs focus:outline-none"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  const next = !unreadOnly;
                  setUnreadOnly(next);
                  loadMessages({ unreadOnly: next });
                }}
                className={`rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                  unreadOnly
                    ? "border-primary/50 bg-primary/20 text-highlight"
                    : "border-white/12 bg-white/[0.04] text-white/65 hover:text-white"
                }`}
              >
                Unread only
              </button>

              <button
                type="button"
                onClick={() => {
                  const next = !hasAttachment;
                  setHasAttachment(next);
                  loadMessages({ hasAttachment: next });
                }}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium border transition-colors ${
                  hasAttachment
                    ? "border-primary/50 bg-primary/20 text-highlight"
                    : "border-white/12 bg-white/[0.04] text-white/65 hover:text-white"
                }`}
              >
                <Paperclip className="w-3 h-3" />
                <span>Has attachment</span>
              </button>

              <select
                value={daysBack}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setDaysBack(val);
                  loadMessages({ daysBack: val });
                }}
                className="rounded-lg border theme-input px-2.5 py-1 text-xs"
                aria-label="Timeframe"
              >
                <option value={0}>All time</option>
                <option value={7}>Last 7 days</option>
                <option value={14}>Last 14 days</option>
                <option value={30}>Last 30 days</option>
                <option value={90}>Last 90 days</option>
              </select>

              <button
                type="button"
                onClick={() => loadMessages()}
                className="rounded-lg bg-primary/20 hover:bg-primary/30 border border-primary/40 px-3 py-1 text-xs font-semibold text-highlight transition-colors"
              >
                Apply
              </button>
            </div>
          )}

          {/* Active Search Status Pill */}
          {(activeQuery || resolvedQuery) && connections.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/60 pt-1">
              <span>
                Showing{" "}
                <strong className="text-white">{messages.length}</strong>{" "}
                {messages.length === 1 ? "result" : "results"} for{" "}
                <span className="text-highlight font-medium">
                  &ldquo;{activeQuery}&rdquo;
                </span>
                {resolvedQuery && resolvedQuery !== activeQuery && (
                  <span className="text-white/40 ml-1.5 font-mono">
                    ({resolvedQuery})
                  </span>
                )}
              </span>
              <button
                type="button"
                onClick={handleClearSearch}
                className="text-primary hover:underline"
              >
                Reset to inbox
              </button>
            </div>
          )}

          {/* Setup Guide Banner (only if server OAuth creds missing) */}
          {!loadingConns &&
            connections.length === 0 &&
            !configStatus.gmailConfigured && (
              <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3.5 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-amber-200">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>Gmail OAuth credentials needed on server</span>
                </div>
                <div className="flex items-center gap-1.5 rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 font-mono text-[10px] text-highlight">
                  <span className="truncate flex-1">
                    {origin}/api/mail/callback/gmail
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        "gmail-uri",
                        `${origin}/api/mail/callback/gmail`
                      )
                    }
                    className="text-white/60 hover:text-white shrink-0"
                  >
                    {copiedKey === "gmail-uri" ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>
            )}
        </div>

        {/* Collapsible AI Sift Drawer (Only Visible When Opened — Keeps Mail View Clean!) */}
        {siftOpen && connections.length > 0 && (
          <section className="rounded-2xl border border-primary/35 theme-panel p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <h2 className="text-sm font-bold text-white">AI Mail Sifter</h2>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={siftFocus}
                  onChange={(e) => setSiftFocus(e.target.value)}
                  placeholder="Optional focus (e.g. UMD, Berkeley, deadlines)"
                  className="w-56 rounded-lg border theme-input px-2.5 py-1 text-xs focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isSifting}
                  onClick={handleRunAiSift}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1 text-xs font-bold text-black hover:brightness-110 disabled:opacity-50"
                >
                  {isSifting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>Re-Sift</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSiftOpen(false)}
                  className="rounded-lg p-1 text-white/50 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {isSifting && !siftResult ? (
              <div className="flex items-center gap-2 py-4 text-xs text-white/65">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                <span>Sifting recent emails for deadlines &amp; action items…</span>
              </div>
            ) : siftResult ? (
              <div className="space-y-3">
                <p className="text-xs sm:text-sm text-white/90 leading-relaxed rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
                  {siftResult.summary}
                </p>

                {siftResult.actionItems.length > 0 && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {siftResult.actionItems.map((item) => {
                      const isAdded = addedActionIds.has(item.id);
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl border border-white/10 bg-white/[0.03] p-3 flex items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-xs font-semibold text-white">
                              {item.title}
                            </p>
                            <p className="text-[11px] text-white/55 truncate">
                              {item.notes || item.sourceSubject}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              disabled={isAdded}
                              onClick={() => handlePushActionItemToTasks(item)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                                isAdded
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-white/[0.06] hover:bg-white/15 text-white/85 border border-white/12"
                              }`}
                            >
                              {isAdded ? (
                                <>
                                  <CheckCircle2 className="w-3 h-3" />
                                  <span>Added</span>
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3 h-3" />
                                  <span>Task</span>
                                </>
                              )}
                            </button>
                            {!isAdded && onAddAndScheduleTaskFromMail && (
                              <button
                                type="button"
                                onClick={() => handlePushAndScheduleActionItem(item)}
                                className="inline-flex items-center gap-1 rounded-lg bg-primary/20 hover:bg-primary/30 text-highlight border border-primary/40 px-2.5 py-1 text-[11px] font-semibold"
                                title="Create task AND schedule it into My Day"
                              >
                                <CalendarPlus className="w-3 h-3" />
                                <span>+ Schedule</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : null}
          </section>
        )}

        {/* Spacious Full-Height 2-Pane Mail Workspace */}
        <section className="rounded-2xl border theme-panel overflow-hidden flex-1">
          {connections.length === 0 ? (
            <div className="py-20 px-6 text-center space-y-3">
              <Inbox className="w-10 h-10 text-primary/70 mx-auto" />
              <p className="text-base font-semibold text-white">
                Your Gmail inbox is ready to connect
              </p>
              <p className="text-xs text-white/55 max-w-md mx-auto">
                Click <strong>Connect Gmail</strong> above to read formatted
                emails, search naturally (e.g. &ldquo;find my last message from
                UMD&rdquo;), and include your inbox in your Daily Brief.
              </p>
            </div>
          ) : (
            <div className="flex flex-col lg:flex-row h-[calc(100vh-155px)] min-h-[560px]">
              {/* Left Pane: Clean Airy Message List */}
              <div className="w-full lg:w-[370px] xl:w-[410px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/10 overflow-y-auto divide-y divide-white/[0.06] max-h-[320px] lg:max-h-none">
                {loadingMessages && messages.length === 0 ? (
                  <div className="flex items-center justify-center py-20 text-xs text-white/60 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Loading emails…</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="p-10 text-center space-y-2">
                    <p className="text-sm font-medium text-white/80">
                      No emails found
                    </p>
                    <p className="text-xs text-white/45">
                      Try a broader keyword or switch timeframe to All time.
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isSelected = selectedMsg?.id === msg.id;
                    const sender = cleanSenderName(msg.from);
                    const triage = detectEmailActionTriage(msg);
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => {
                          handleOpenMessage(msg);
                          const t = detectEmailActionTriage(msg);
                          setTriageTitleDraft(t?.suggestedTitle || msg.subject);
                          setTriageDuration(t?.estimatedMinutes || 30);
                        }}
                        className={`w-full text-left px-4 py-3.5 flex items-start gap-3 transition-colors ${
                          isSelected
                            ? "bg-primary/15 border-l-2 border-l-primary"
                            : "hover:bg-white/[0.04]"
                        }`}
                      >
                        {/* Sender Avatar */}
                        <div
                          className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                            msg.isUnread
                              ? "bg-primary/25 text-highlight border border-primary/40"
                              : "bg-white/[0.07] text-white/65 border border-white/10"
                          }`}
                        >
                          {getInitials(sender)}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className={`text-xs truncate ${
                                msg.isUnread
                                  ? "font-bold text-white"
                                  : "font-medium text-white/75"
                              }`}
                            >
                              {sender}
                            </span>
                            <span className="flex items-center gap-1.5 text-[11px] font-mono text-white/45 shrink-0">
                              {msg.hasAttachments && (
                                <Paperclip className="w-3 h-3 text-white/45" />
                              )}
                              {formatRelativeDate(msg.date)}
                            </span>
                          </div>

                          <p
                            className={`text-[13px] truncate leading-snug ${
                              msg.isUnread
                                ? "font-semibold text-white"
                                : "text-white/85"
                            }`}
                          >
                            {msg.subject}
                          </p>

                          <p className="text-xs text-white/45 line-clamp-1 leading-relaxed">
                            {msg.snippet}
                          </p>
                          {triage && (
                            <div className="pt-0.5 flex items-center gap-1.5">
                              <span
                                className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-medium ${
                                  triage.badgeLabel === "Hidden Deadline"
                                    ? "border-rose-400/35 bg-rose-500/12 text-rose-200"
                                    : triage.badgeLabel === "Course / Prof"
                                    ? "border-amber-400/30 bg-amber-500/10 text-amber-200"
                                    : "border-primary/30 bg-primary/10 text-highlight"
                                }`}
                              >
                                {triage.badgeLabel}
                              </span>
                              {triage.dueDate && (
                                <span className="text-[10px] font-mono text-white/45">
                                  {triage.dueDate}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Right Pane: Spacious Formatted Email Reader */}
              <div className="flex-1 min-w-0 flex flex-col bg-black/15">
                {!selectedMsg ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center p-8 space-y-2.5 text-white/50">
                    <Mail className="w-9 h-9 text-white/20" />
                    <p className="text-sm font-medium text-white/70">
                      Select an email to read
                    </p>
                    <p className="text-xs text-white/45 max-w-xs">
                      Or try searching{" "}
                      <span className="text-white/75">
                        &ldquo;find my last message from UMD&rdquo;
                      </span>{" "}
                      above to jump straight to it.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Reader Header */}
                    <div className="px-6 py-4 border-b border-white/10 flex flex-wrap items-start justify-between gap-4 shrink-0">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <h2 className="text-base sm:text-lg font-bold text-white leading-snug">
                          {selectedMsg.subject}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-white/65">
                          <span className="font-semibold text-white/90">
                            {cleanSenderName(selectedMsg.from)}
                          </span>
                          <span className="text-white/45">
                            &lt;{extractSenderEmail(selectedMsg.from)}&gt;
                          </span>
                          <span className="text-white/25">•</span>
                          <span className="font-mono text-[11px] text-white/55">
                            {new Date(selectedMsg.date).toLocaleString(
                              undefined,
                              {
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                                hour: "numeric",
                                minute: "2-digit",
                              }
                            )}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {readerDetail?.bodyHtml && (
                          <button
                            type="button"
                            onClick={() =>
                              setReaderMode((m) =>
                                m === "formatted" ? "plain" : "formatted"
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white/75 hover:text-white transition-colors"
                            title="Switch between formatted HTML and plain text"
                          >
                            <FileText className="w-3.5 h-3.5" />
                            <span>
                              {readerMode === "formatted"
                                ? "Plain Text"
                                : "Formatted"}
                            </span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleTurnEmailIntoTask(selectedMsg)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 hover:bg-primary/25 px-3 py-1.5 text-xs font-semibold text-highlight transition-colors"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Turn into Task</span>
                        </button>
                      </div>
                    </div>

                    {/* Mail-to-Action Triage Banner */}
                    {(() => {
                      const activeTriage = detectEmailActionTriage(
                        selectedMsg,
                        readerDetail?.bodyText
                      );
                      if (!activeTriage) return null;
                      const alreadyTriaged = triagedIds.has(selectedMsg.id);
                      return (
                        <div className="mx-4 sm:mx-5 mt-4 rounded-2xl border border-white/[0.09] bg-[#0b0d12]/80 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full border border-primary/35 bg-primary/12 px-2.5 py-0.5 text-[10px] font-semibold text-highlight">
                                {activeTriage.badgeLabel}
                              </span>
                              <span className="text-xs text-white/65">
                                {activeTriage.reason}
                              </span>
                            </div>
                            <input
                              type="text"
                              value={triageTitleDraft || activeTriage.suggestedTitle}
                              onChange={(e) => setTriageTitleDraft(e.target.value)}
                              className="w-full rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-xs font-medium text-white focus:border-primary/50 focus:outline-none"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <select
                              value={triageDuration}
                              onChange={(e) => setTriageDuration(Number(e.target.value))}
                              className="rounded-lg border border-white/12 bg-black/50 px-2 py-1.5 text-[11px] text-white"
                            >
                              {[15, 30, 45, 60].map((m) => (
                                <option key={m} value={m}>
                                  {m}m
                                </option>
                              ))}
                            </select>

                            <button
                              type="button"
                              disabled={alreadyTriaged}
                              onClick={() =>
                                handleTurnEmailIntoTask(selectedMsg, {
                                  scheduleNow: true,
                                  overrideTitle: triageTitleDraft || activeTriage.suggestedTitle,
                                  overrideDuration: triageDuration,
                                  dueDate: activeTriage.dueDate,
                                  priority: activeTriage.priority,
                                  type: activeTriage.taskType,
                                })
                              }
                              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-semibold transition-all ${
                                alreadyTriaged
                                  ? "border border-emerald-400/35 bg-emerald-500/15 text-emerald-200"
                                  : "bg-primary text-black hover:brightness-110"
                              }`}
                            >
                              {alreadyTriaged ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>Task + Scheduled</span>
                                </>
                              ) : (
                                <>
                                  <CalendarPlus className="w-3.5 h-3.5" />
                                  <span>Turn into Task + Schedule</span>
                                </>
                              )}
                            </button>

                            {!alreadyTriaged && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleTurnEmailIntoTask(selectedMsg, {
                                    scheduleNow: false,
                                    overrideTitle: triageTitleDraft || activeTriage.suggestedTitle,
                                    overrideDuration: triageDuration,
                                    dueDate: activeTriage.dueDate,
                                    priority: activeTriage.priority,
                                    type: activeTriage.taskType,
                                  })
                                }
                                className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1.5 text-xs text-white/80"
                              >
                                Tasks Only
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })()}

                    {/* Reader Body (Sandboxed Formatted HTML or Clean Plain Text) */}
                    <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5">
                      {loadingDetail ? (
                        <div className="flex items-center justify-center py-20 gap-2 text-xs text-white/60">
                          <Loader2 className="w-4 h-4 animate-spin text-primary" />
                          <span>Loading formatted message…</span>
                        </div>
                      ) : readerDetail?.bodyHtml &&
                        readerMode === "formatted" ? (
                        <iframe
                          title={selectedMsg.subject}
                          srcDoc={sandboxedSrcDoc}
                          sandbox="allow-popups allow-popups-to-escape-sandbox"
                          className="w-full h-full min-h-[440px] rounded-xl border border-white/10 bg-white"
                        />
                      ) : (
                        <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-sm text-white/90 whitespace-pre-wrap leading-7 max-w-3xl">
                          {readerDetail?.bodyText || selectedMsg.snippet}
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }
);

MyMailView.displayName = "MyMailView";

"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  DEFAULT_NVIDIA_MODEL,
  MailConnectionPublic,
  MailExtractedActionItem,
  MailMessageDetail,
  MailMessageSummary,
  MailProvider,
  MailProviderConfigStatus,
  MailSiftResult,
  TaskItem,
  UserProfile,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Inbox,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Unlink,
} from "lucide-react";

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
  onLaunchDailyBrief: () => void;
}

function formatRelativeDate(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days}d ago`;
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

export const MyMailView: React.FC<MyMailViewProps> = React.memo(
  ({
    profile,
    workspaceConfig,
    hasApiKey,
    effectiveApiKey,
    onOpenApiKeySetup,
    onShowToast,
    onAddTaskFromMail,
    onLaunchDailyBrief,
  }) => {
    const [connections, setConnections] = useState<MailConnectionPublic[]>([]);
    const [configStatus, setConfigStatus] = useState<MailProviderConfigStatus>({
      gmailConfigured: false,
      outlookConfigured: false,
    });
    const [loadingConns, setLoadingConns] = useState(true);
    const [showSetupGuide, setShowSetupGuide] = useState(false);

    // Inbox list state
    const [messages, setMessages] = useState<MailMessageSummary[]>([]);
    const [loadingMessages, setLoadingMessages] = useState(false);
    const [providerFilter, setProviderFilter] = useState<MailProvider | "all">(
      "all"
    );
    const [unreadOnly, setUnreadOnly] = useState(false);
    const [daysBack, setDaysBack] = useState<number>(7);
    const [searchDraft, setSearchDraft] = useState("");
    const [activeQuery, setActiveQuery] = useState("");

    // Reader state
    const [selectedMsg, setSelectedMsg] = useState<MailMessageSummary | null>(
      null
    );
    const [readerDetail, setReaderDetail] = useState<MailMessageDetail | null>(
      null
    );
    const [loadingDetail, setLoadingDetail] = useState(false);

    // AI Sifter state
    const [siftFocus, setSiftFocus] = useState("");
    const [isSifting, setIsSifting] = useState(false);
    const [siftResult, setSiftResult] = useState<MailSiftResult | null>(null);
    const [addedActionIds, setAddedActionIds] = useState<Set<string>>(
      new Set()
    );
    const [copiedKey, setCopiedKey] = useState<string | null>(null);

    const origin =
      typeof window !== "undefined" ? window.location.origin : "http://localhost:3000";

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

    const loadMessages = useCallback(
      async (overrideQuery?: string) => {
        setLoadingMessages(true);
        try {
          const res = await fetch("/api/mail/messages", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: providerFilter,
              daysBack,
              unreadOnly,
              query: overrideQuery !== undefined ? overrideQuery : activeQuery,
              maxPerAccount: 18,
              filterSensitive: false,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            setMessages(Array.isArray(data.messages) ? data.messages : []);
          }
        } catch (err) {
          console.warn("Failed loading mail messages:", err);
        } finally {
          setLoadingMessages(false);
        }
      },
      [providerFilter, daysBack, unreadOnly, activeQuery]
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

    const handleOpenMessage = async (msg: MailMessageSummary) => {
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
            provider: msg.provider,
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
    };

    const handleRunAiSift = async () => {
      if (!hasApiKey) {
        onOpenApiKeySetup();
        return;
      }
      if (connections.length === 0) {
        onShowToast("Connect Gmail or Hotmail first to sift your inbox.");
        return;
      }
      setIsSifting(true);
      try {
        const res = await fetch("/api/mail/sift", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customApiKey: effectiveApiKey,
            aiProvider: workspaceConfig.aiProvider || "nvidia",
            nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
            daysBack: Math.min(14, daysBack),
            focusPrompt: siftFocus,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.result) {
          onShowToast(data.error || "AI Mail Sifter failed.");
          return;
        }
        setSiftResult(data.result);
        onShowToast(
          `Sifted ${data.result.scannedCount} emails — found ${data.result.actionItems.length} action item${
            data.result.actionItems.length === 1 ? "" : "s"
          }!`
        );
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
        due_date: item.dueDate ? new Date(`${item.dueDate}T17:00:00`).toISOString() : null,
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

    const handleTurnEmailIntoTask = (msg: MailMessageSummary) => {
      const defaultStatus = workspaceConfig.statuses[0]?.label || "To Do";
      const sender = cleanSenderName(msg.from);
      onAddTaskFromMail({
        user_id: profile.id,
        title: `Follow up: ${msg.subject}`,
        content: `<p><strong>From:</strong> ${msg.from}</p><p>${
          readerDetail?.bodyText
            ? readerDetail.bodyText.slice(0, 1200).replace(/\n/g, "<br/>")
            : msg.snippet
        }</p>`,
        status: defaultStatus,
        type: "General",
        priority: "Medium",
        due_date: null,
        estimated_minutes: 20,
        tags: ["#Mail"],
        notes: `Email from ${sender} (${msg.provider})`,
        subtasks: [],
        is_canvas_assignment: false,
        canvas_course_code: null,
        custom_properties: {},
        section_group: "TODAY",
        order_index: 0,
        completed_at: null,
      });
    };

    const handleCopy = (key: string, value: string) => {
      navigator.clipboard?.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    };

    return (
      <div className="space-y-5 pb-10">
        {/* Top Hero & Connected Mail Providers */}
        <section className="rounded-3xl border theme-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/15 px-2.5 py-0.5 text-[11px] font-semibold text-highlight">
                  <Mail className="w-3 h-3 text-primary" />
                  <span>my mail</span>
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-medium text-emerald-300">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Read-Only · AES-256 Encrypted · 2FA Auto-Filtered</span>
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Unified Inbox &amp; AI Mail Sifter
              </h1>
              <p className="text-xs sm:text-sm text-white/60">
                Attach Gmail &amp; Hotmail/Outlook so Kite can sift important
                emails, extract tasks, and include mail in your Daily Brief.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <a
                href="/api/mail/connect/gmail"
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/15 hover:bg-rose-500/25 px-3.5 py-2 text-xs font-semibold text-rose-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Connect Gmail</span>
              </a>
              <a
                href="/api/mail/connect/outlook"
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 px-3.5 py-2 text-xs font-semibold text-sky-100 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Connect Hotmail / Outlook</span>
              </a>
              <button
                type="button"
                onClick={onLaunchDailyBrief}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 transition-all shadow-neon"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Full Daily Brief</span>
              </button>
            </div>
          </div>

          {/* Connected Accounts Strip + Setup Guide Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              {loadingConns ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-white/55">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Checking connected providers…
                </span>
              ) : connections.length === 0 ? (
                <span className="text-xs text-white/55">
                  No mail providers attached yet. Connect Gmail or Hotmail above
                  to get started.
                </span>
              ) : (
                connections.map((conn) => (
                  <div
                    key={conn.id}
                    className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] pl-2.5 pr-1.5 py-1 text-xs"
                  >
                    <span
                      className={`h-2 w-2 rounded-full ${
                        conn.provider === "gmail"
                          ? "bg-rose-400"
                          : "bg-sky-400"
                      }`}
                    />
                    <span className="font-semibold text-white/90">
                      {conn.provider === "gmail" ? "Gmail" : "Hotmail"}
                    </span>
                    <span className="text-white/60 max-w-[180px] truncate">
                      {conn.email}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleDisconnect(conn)}
                      className="rounded-full p-1 text-white/45 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                      title={`Disconnect ${conn.email}`}
                    >
                      <Unlink className="w-3 h-3" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowSetupGuide((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-white/60 hover:text-white transition-colors"
            >
              <span>OAuth Setup Guide</span>
              {showSetupGuide ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>

          {/* Collapsible OAuth Setup Guide */}
          {(showSetupGuide ||
            (!loadingConns &&
              connections.length === 0 &&
              !configStatus.gmailConfigured &&
              !configStatus.outlookConfigured)) && (
            <div className="rounded-2xl border border-white/12 bg-black/40 p-4 space-y-3 text-xs">
              <div className="flex items-center gap-2 text-white font-semibold">
                <AlertCircle className="w-4 h-4 text-primary shrink-0" />
                <span>Provider OAuth Configuration (.env.local)</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {/* Gmail Config */}
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-rose-200">
                      1. Gmail (Google Cloud Console)
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        configStatus.gmailConfigured
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {configStatus.gmailConfigured ? "Ready" : "Env Needed"}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Enable <strong>Gmail API</strong>, add your Gmail as a Test
                    User on OAuth consent screen, and add this Redirect URI:
                  </p>
                  <div className="flex items-center gap-1.5 rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 font-mono text-[10px] text-highlight">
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
                  <code className="block text-[10px] text-white/55">
                    GOOGLE_MAIL_CLIENT_ID &amp; GOOGLE_MAIL_CLIENT_SECRET
                  </code>
                </div>

                {/* Hotmail / Outlook Config */}
                <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-sky-200">
                      2. Hotmail / Outlook (Azure Entra ID)
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        configStatus.outlookConfigured
                          ? "bg-emerald-500/15 text-emerald-300"
                          : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {configStatus.outlookConfigured ? "Ready" : "Env Needed"}
                    </span>
                  </div>
                  <p className="text-[11px] text-white/60 leading-relaxed">
                    Create a free App Registration with{" "}
                    <strong>Personal Microsoft accounts</strong> enabled and add
                    this Web Redirect URI:
                  </p>
                  <div className="flex items-center gap-1.5 rounded-lg bg-black/50 border border-white/10 px-2.5 py-1.5 font-mono text-[10px] text-highlight">
                    <span className="truncate flex-1">
                      {origin}/api/mail/callback/outlook
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          "outlook-uri",
                          `${origin}/api/mail/callback/outlook`
                        )
                      }
                      className="text-white/60 hover:text-white shrink-0"
                    >
                      {copiedKey === "outlook-uri" ? (
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <code className="block text-[10px] text-white/55">
                    MICROSOFT_MAIL_CLIENT_ID &amp; MICROSOFT_MAIL_CLIENT_SECRET
                  </code>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* AI Mail Sifter Card */}
        <section className="rounded-3xl border theme-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-primary" />
                <span>AI Mail Sifter</span>
              </h2>
              <p className="text-xs text-white/55 mt-0.5">
                Scans your connected inboxes in read-only mode, skips spam &amp;
                2FA codes, and extracts action items you can 1-click add to{" "}
                <strong>my tasks</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={siftFocus}
                onChange={(e) => setSiftFocus(e.target.value)}
                placeholder="Optional focus (e.g. college, deadlines, interviews)"
                className="w-full sm:w-64 rounded-xl border theme-input px-3 py-1.5 text-xs focus:outline-none"
              />
              <button
                type="button"
                disabled={isSifting || connections.length === 0}
                onClick={handleRunAiSift}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-1.5 text-xs font-bold text-black hover:brightness-110 disabled:opacity-45 transition-all shadow-neon shrink-0"
              >
                {isSifting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Sifting…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Sift Inbox ({daysBack}d)</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {siftResult && (
            <div className="space-y-4 pt-3 border-t border-white/10">
              <div className="rounded-2xl border border-primary/30 bg-primary/[0.08] p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/65">
                  <span className="font-semibold text-highlight">
                    Executive Inbox Summary
                  </span>
                  <span>
                    {siftResult.scannedCount} scanned ·{" "}
                    {siftResult.skippedSensitiveCount} sensitive skipped
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-white/90 leading-relaxed">
                  {siftResult.summary}
                </p>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Extracted Action Items */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white/65">
                    Extracted Action Items ({siftResult.actionItems.length})
                  </h3>
                  {siftResult.actionItems.length === 0 ? (
                    <p className="text-xs text-white/50 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                      No concrete action items found in this window.
                    </p>
                  ) : (
                    siftResult.actionItems.map((item) => {
                      const isAdded = addedActionIds.has(item.id);
                      return (
                        <div
                          key={item.id}
                          className="rounded-xl border border-white/12 bg-white/[0.04] p-3 flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-semibold text-white">
                                {item.title}
                              </span>
                              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/75">
                                {item.priority}
                              </span>
                              {item.dueDate && (
                                <span className="text-[10px] font-mono text-amber-300">
                                  Due {item.dueDate}
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-white/60">
                              {item.notes || item.sourceSubject}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={isAdded}
                            onClick={() => handlePushActionItemToTasks(item)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold shrink-0 transition-colors ${
                              isAdded
                                ? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/30"
                                : "bg-primary/20 hover:bg-primary/30 text-highlight border border-primary/40"
                            }`}
                          >
                            {isAdded ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Added</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>Add Task</span>
                              </>
                            )}
                          </button>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Key Highlights */}
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-white/65">
                    Important Highlights ({siftResult.highlights.length})
                  </h3>
                  {siftResult.highlights.length === 0 ? (
                    <p className="text-xs text-white/50 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                      Nothing urgent flagged.
                    </p>
                  ) : (
                    siftResult.highlights.map((h, i) => (
                      <div
                        key={i}
                        className="rounded-xl border border-white/12 bg-white/[0.04] p-3 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {h.subject}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase shrink-0 ${
                              h.urgency === "high"
                                ? "bg-rose-500/20 text-rose-300"
                                : h.urgency === "medium"
                                ? "bg-amber-500/20 text-amber-300"
                                : "bg-white/10 text-white/65"
                            }`}
                          >
                            {h.urgency}
                          </span>
                        </div>
                        <p className="text-[11px] text-white/55">
                          {h.from} · {h.provider}
                        </p>
                        <p className="text-xs text-white/80">{h.whyItMatters}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </section>

        {/* Unified Multi-Inbox Stream & Reader */}
        <section className="rounded-3xl border theme-panel overflow-hidden">
          {/* Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5 border-b border-white/10 theme-header-bg">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: "all", label: "All Inboxes" },
                  { id: "gmail", label: "Gmail" },
                  { id: "outlook", label: "Hotmail / Outlook" },
                ] as Array<{ id: MailProvider | "all"; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setProviderFilter(tab.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                    providerFilter === tab.id
                      ? "bg-primary text-black"
                      : "bg-white/[0.06] text-white/70 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}

              <button
                type="button"
                onClick={() => setUnreadOnly((u) => !u)}
                className={`rounded-full px-3 py-1 text-xs font-semibold border transition-colors ${
                  unreadOnly
                    ? "border-primary/50 bg-primary/20 text-highlight"
                    : "border-white/12 bg-white/[0.04] text-white/65 hover:text-white"
                }`}
              >
                Unread Only
              </button>
            </div>

            <div className="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  setActiveQuery(searchDraft.trim());
                  loadMessages(searchDraft.trim());
                }}
                className="relative flex-1 sm:w-56"
              >
                <Search className="w-3.5 h-3.5 text-white/45 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Search emails…"
                  className="w-full rounded-xl border theme-input pl-8 pr-3 py-1.5 text-xs focus:outline-none"
                />
              </form>

              <select
                value={daysBack}
                onChange={(e) => setDaysBack(Number(e.target.value))}
                className="rounded-xl border theme-input px-2.5 py-1.5 text-xs"
                aria-label="Timeframe"
              >
                <option value={3}>3 days</option>
                <option value={7}>7 days</option>
                <option value={14}>14 days</option>
                <option value={30}>30 days</option>
              </select>

              <button
                type="button"
                disabled={loadingMessages || connections.length === 0}
                onClick={() => loadMessages()}
                className="rounded-xl border border-white/15 bg-white/[0.05] hover:bg-white/10 p-1.5 text-white/80 disabled:opacity-40 transition-colors"
                title="Refresh inbox"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loadingMessages ? "animate-spin" : ""}`}
                />
              </button>
            </div>
          </div>

          {/* Split List + Reader */}
          {connections.length === 0 ? (
            <div className="p-10 text-center space-y-2.5">
              <Inbox className="w-9 h-9 text-primary/70 mx-auto" />
              <p className="text-sm font-semibold text-white">
                Your unified inbox is ready to connect
              </p>
              <p className="text-xs text-white/55 max-w-md mx-auto">
                Attach your Gmail or Hotmail/Outlook account above to read
                emails here, run the AI Mail Sifter, and let{" "}
                <strong>my chat</strong> include your inbox in your Daily Brief.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[420px]">
              {/* Left: Message Stream */}
              <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-white/10 max-h-[540px] overflow-y-auto divide-y divide-white/[0.06]">
                {loadingMessages && messages.length === 0 ? (
                  <div className="flex items-center justify-center py-16 text-xs text-white/60 gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-primary" />
                    <span>Loading emails…</span>
                  </div>
                ) : messages.length === 0 ? (
                  <div className="p-8 text-center text-xs text-white/55">
                    No emails match this filter.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isSelected = selectedMsg?.id === msg.id;
                    return (
                      <button
                        key={`${msg.provider}-${msg.id}`}
                        type="button"
                        onClick={() => handleOpenMessage(msg)}
                        className={`w-full text-left px-4 py-3 space-y-1 transition-colors ${
                          isSelected
                            ? "bg-primary/15 border-l-2 border-l-primary"
                            : "hover:bg-white/[0.04]"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {msg.isUnread && (
                              <span className="h-2 w-2 rounded-full bg-primary shrink-0" />
                            )}
                            <span
                              className={`text-xs truncate ${
                                msg.isUnread
                                  ? "font-bold text-white"
                                  : "font-medium text-white/80"
                              }`}
                            >
                              {cleanSenderName(msg.from)}
                            </span>
                          </div>
                          <span className="text-[10px] font-mono text-white/45 shrink-0">
                            {formatRelativeDate(msg.date)}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.2 text-[9px] font-bold uppercase shrink-0 ${
                              msg.provider === "gmail"
                                ? "bg-rose-500/20 text-rose-200"
                                : "bg-sky-500/20 text-sky-200"
                            }`}
                          >
                            {msg.provider === "gmail" ? "Gmail" : "Hotmail"}
                          </span>
                          <p
                            className={`text-xs truncate ${
                              msg.isUnread
                                ? "font-semibold text-white"
                                : "text-white/80"
                            }`}
                          >
                            {msg.subject}
                          </p>
                        </div>
                        <p className="text-[11px] text-white/50 line-clamp-2">
                          {msg.snippet}
                        </p>
                      </button>
                    );
                  })
                )}
              </div>

              {/* Right: Email Reader */}
              <div className="lg:col-span-7 p-5 max-h-[540px] overflow-y-auto">
                {!selectedMsg ? (
                  <div className="h-full flex flex-col items-center justify-center text-center py-16 text-xs text-white/50 space-y-2">
                    <Mail className="w-7 h-7 text-white/25" />
                    <p>Select an email on the left to read it here.</p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/10">
                      <div className="space-y-1 min-w-0">
                        <h3 className="text-base font-bold text-white leading-snug">
                          {selectedMsg.subject}
                        </h3>
                        <p className="text-xs text-white/65">
                          From:{" "}
                          <span className="text-white/90">
                            {selectedMsg.from}
                          </span>
                        </p>
                        <p className="text-[11px] text-white/45 font-mono">
                          {new Date(selectedMsg.date).toLocaleString()} ·{" "}
                          {selectedMsg.accountEmail}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleTurnEmailIntoTask(selectedMsg)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-primary/40 bg-primary/15 hover:bg-primary/25 px-3 py-1.5 text-xs font-semibold text-highlight shrink-0 transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Turn into Task</span>
                      </button>
                    </div>

                    {loadingDetail ? (
                      <div className="flex items-center gap-2 py-8 text-xs text-white/60">
                        <Loader2 className="w-4 h-4 animate-spin text-primary" />
                        <span>Loading email body…</span>
                      </div>
                    ) : (
                      <div className="text-xs sm:text-sm text-white/85 whitespace-pre-wrap leading-relaxed">
                        {readerDetail?.bodyText || selectedMsg.snippet}
                      </div>
                    )}
                  </div>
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

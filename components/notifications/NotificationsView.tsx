"use client";

import React, { useMemo, useState } from "react";
import {
  DEFAULT_WORKSPACE_CONFIG,
  NtfyBriefSettings,
  TaskItem,
  UserProfile,
  WorkspaceConfig,
} from "@/types/taskit";
import { buildMorningBriefPayload } from "@/utils/dailyBrief";
import {
  Bell,
  Calendar,
  CalendarPlus,
  Check,
  Clock,
  Copy,
  Loader2,
  RefreshCw,
  Send,
  Smartphone,
  Sparkles,
} from "lucide-react";

interface NotificationsViewProps {
  profile: UserProfile;
  tasks: TaskItem[];
  workspaceConfig: WorkspaceConfig;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onImportCalendarDeadlines: () => Promise<{ imported: number; skipped: number }>;
  onShowToast: (msg: string) => void;
}

const COMMON_TIMEZONES = [
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "Europe/London",
  "Europe/Paris",
  "Asia/Tokyo",
  "Asia/Kolkata",
];

export const NotificationsView: React.FC<NotificationsViewProps> = React.memo(
  ({
    workspaceConfig,
    tasks,
    onUpdateWorkspaceConfig,
    onImportCalendarDeadlines,
    onShowToast,
  }) => {
    const detectedTz =
      typeof Intl !== "undefined"
        ? Intl.DateTimeFormat().resolvedOptions().timeZone || "America/New_York"
        : "America/New_York";

    const ntfy: NtfyBriefSettings = {
      ...DEFAULT_WORKSPACE_CONFIG.ntfySettings!,
      ...(workspaceConfig.ntfySettings || {}),
      timezone: workspaceConfig.ntfySettings?.timezone || detectedTz,
    };

    const [icsDraft, setIcsDraft] = useState(workspaceConfig.calendarIcsUrl || "");
    const [sendingTest, setSendingTest] = useState(false);
    const [syncingCal, setSyncingCal] = useState(false);
    const [copiedTopic, setCopiedTopic] = useState(false);

    const updateNtfy = (patch: Partial<NtfyBriefSettings>) => {
      onUpdateWorkspaceConfig({
        ntfySettings: {
          ...ntfy,
          ...patch,
        },
      });
    };

    const generateTopic = () => {
      const rand = Math.random().toString(36).slice(2, 8);
      const clean = `kite-brief-${rand}`;
      updateNtfy({ topic: clean });
      onShowToast(`Generated private ntfy topic: ${clean}`);
    };

    const preview = useMemo(
      () =>
        buildMorningBriefPayload({
          tasks,
          workspaceConfig,
          settings: ntfy,
        }),
      [tasks, workspaceConfig, ntfy]
    );

    const handleSendTest = async () => {
      if (!ntfy.topic.trim()) {
        onShowToast("Enter or generate an ntfy topic name first.");
        return;
      }
      setSendingTest(true);
      try {
        const res = await fetch("/api/notifications/ntfy", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            topic: ntfy.topic.trim(),
            serverUrl: ntfy.serverUrl || "https://ntfy.sh",
            title: preview.title,
            message: preview.message,
            priority: preview.priority,
            appOrigin: typeof window !== "undefined" ? window.location.origin : "",
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          onShowToast(data.error || "Failed to send test ntfy brief.");
          return;
        }
        onShowToast(`Sent test brief to ntfy topic "${ntfy.topic}"!`);
      } catch {
        onShowToast("Network error sending test notification.");
      } finally {
        setSendingTest(false);
      }
    };

    const handleSyncCalendar = async () => {
      setSyncingCal(true);
      try {
        if (icsDraft.trim() !== (workspaceConfig.calendarIcsUrl || "")) {
          onUpdateWorkspaceConfig({ calendarIcsUrl: icsDraft.trim() || null });
        }
        const { imported, skipped } = await onImportCalendarDeadlines();
        if (imported > 0) {
          onShowToast(
            `Imported ${imported} calendar deadline${imported === 1 ? "" : "s"}${
              skipped > 0 ? ` (${skipped} already synced)` : ""
            }!`
          );
        } else if (skipped > 0) {
          onShowToast(`All ${skipped} upcoming calendar deadlines are already in Tasks.`);
        } else {
          onShowToast("No new upcoming deadlines found on your connected calendars.");
        }
      } finally {
        setSyncingCal(false);
      }
    };

    const tzOptions = Array.from(new Set([detectedTz, ...COMMON_TIMEZONES]));

    return (
      <div className="mx-auto w-full max-w-5xl py-3 sm:py-6 space-y-6">
        {/* Header */}
        <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl px-6 py-5 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/[0.1] bg-white/[0.04]">
              <Bell className="w-5 h-5 text-primary" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
                Phone Alerts &amp; Calendar Deadlines
              </h1>
              <p className="text-xs sm:text-sm text-white/50">
                Get daily morning briefs pushed directly to your phone via{" "}
                <span className="text-white/80 font-medium">ntfy</span> and pull deadlines from your calendars.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => updateNtfy({ enabled: !ntfy.enabled })}
            className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition-all ${
              ntfy.enabled
                ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                : "border-white/12 bg-white/[0.04] text-white/70 hover:text-white"
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{ntfy.enabled ? "Daily Briefs: ON" : "Daily Briefs: OFF"}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: ntfy Configuration */}
          <div className="lg:col-span-7 space-y-5">
            <section className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] space-y-5">
              <div className="flex items-center justify-between gap-2 border-b border-white/[0.07] pb-3.5">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    ntfy Push Setup (Free iOS / Android)
                  </h2>
                  <p className="text-xs text-white/45 mt-0.5">
                    Subscribe to your private topic in the free ntfy app — no SMS fees or carrier limits.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={generateTopic}
                  className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] px-3 py-1.5 text-[11px] font-medium text-white/85 shrink-0"
                >
                  <Sparkles className="w-3 h-3 text-primary" />
                  <span>Generate Topic</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/70">
                    ntfy Topic Name
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={ntfy.topic}
                      onChange={(e) => updateNtfy({ topic: e.target.value })}
                      placeholder="e.g. kite-brief-sunay"
                      className="flex-1 rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-primary/50 focus:outline-none"
                    />
                    {ntfy.topic && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(ntfy.topic);
                          setCopiedTopic(true);
                          setTimeout(() => setCopiedTopic(false), 1500);
                        }}
                        className="rounded-xl border border-white/12 bg-white/[0.04] p-2 text-white/70 hover:text-white"
                        title="Copy topic name"
                      >
                        {copiedTopic ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/70">
                    ntfy Server URL
                  </label>
                  <input
                    type="text"
                    value={ntfy.serverUrl}
                    onChange={(e) => updateNtfy({ serverUrl: e.target.value })}
                    placeholder="https://ntfy.sh"
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-primary/50 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/70 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-primary" />
                    <span>Daily Morning Time</span>
                  </label>
                  <input
                    type="time"
                    value={ntfy.briefTime}
                    onChange={(e) => updateNtfy({ briefTime: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs font-mono text-white focus:border-primary/50 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-white/70">
                    Timezone
                  </label>
                  <select
                    value={ntfy.timezone}
                    onChange={(e) => updateNtfy({ timezone: e.target.value })}
                    className="w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white focus:border-primary/50 focus:outline-none"
                  >
                    {tzOptions.map((tz) => (
                      <option key={tz} value={tz}>
                        {tz}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Brief Sections */}
              <div className="space-y-2 pt-2 border-t border-white/[0.07]">
                <div className="text-[11px] font-medium uppercase tracking-wider text-white/45">
                  Included in Your Morning Brief
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { key: "includeBottleneck", label: "Top Bottleneck Focus" },
                      { key: "includeTasks", label: "Tasks Due Today" },
                      { key: "includeCalendar", label: "My Day & Calendar" },
                      { key: "includeDecayRadar", label: "Decay Radar Concepts" },
                    ] as const
                  ).map((item) => {
                    const checked = Boolean(ntfy[item.key]);
                    return (
                      <label
                        key={item.key}
                        className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs text-white/80 cursor-pointer hover:bg-white/[0.04]"
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) =>
                            updateNtfy({ [item.key]: e.target.checked })
                          }
                          className="rounded accent-[var(--primary)]"
                        />
                        <span>{item.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <span className="text-[11px] text-white/45">
                  Install <strong>ntfy</strong> on iOS/Android → tap <strong>+</strong> → subscribe to your topic.
                </span>
                <button
                  type="button"
                  disabled={sendingTest || !ntfy.topic.trim()}
                  onClick={handleSendTest}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-semibold text-black hover:brightness-110 disabled:opacity-40 transition-all"
                >
                  {sendingTest ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Send Test Brief Now</span>
                </button>
              </div>
            </section>

            {/* Inbound Calendar Deadlines */}
            <section className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] space-y-4">
              <div className="flex items-center gap-2.5 border-b border-white/[0.07] pb-3.5">
                <Calendar className="w-4 h-4 text-primary" />
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    Inbound Calendar → Deadlines Sync
                  </h2>
                  <p className="text-xs text-white/45">
                    Pull upcoming exams, due dates, and deliverables from Google Calendar or any Apple/Outlook `.ics` feed into Tasks.
                  </p>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-white/70">
                  Optional `.ics` / `webcal://` Calendar URL (Apple iCloud, Outlook, etc.)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={icsDraft}
                    onChange={(e) => setIcsDraft(e.target.value)}
                    onBlur={() =>
                      onUpdateWorkspaceConfig({
                        calendarIcsUrl: icsDraft.trim() || null,
                      })
                    }
                    placeholder="https://... or webcal://...ics"
                    className="flex-1 min-w-[220px] rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-white/30 focus:border-primary/50 focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={syncingCal}
                    onClick={handleSyncCalendar}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-white/[0.08] border border-white/15 hover:bg-white/[0.14] px-4 py-2 text-xs font-semibold text-white transition-colors disabled:opacity-50"
                  >
                    {syncingCal ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-primary" />
                    )}
                    <span>Sync Calendar Deadlines</span>
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Right: Live Phone Notification Preview + Cron Tip */}
          <div className="lg:col-span-5 space-y-5">
            <section className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-[0.14em] text-white/45">
                  Live Phone Preview
                </span>
                <span className="font-mono text-[11px] text-primary">
                  {ntfy.briefTime} · {ntfy.timezone.split("/").pop()?.replace("_", " ")}
                </span>
              </div>

              <div className="rounded-2xl border border-white/[0.1] bg-black/55 p-4 space-y-2 shadow-xl">
                <div className="flex items-center justify-between text-[11px] text-white/45">
                  <span className="font-semibold text-white/80">ntfy · kite</span>
                  <span>now</span>
                </div>
                <div className="text-xs sm:text-sm font-semibold text-white">
                  {preview.title}
                </div>
                <pre className="whitespace-pre-wrap font-sans text-xs text-zinc-200 leading-relaxed">
                  {preview.message}
                </pre>
                <div className="pt-2 border-t border-white/[0.08] flex items-center gap-2">
                  <span className="rounded-lg border border-primary/30 bg-primary/12 px-2.5 py-1 text-[10.5px] font-medium text-highlight">
                    Open Kite
                  </span>
                </div>
              </div>

              <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 space-y-2 text-xs text-white/60 leading-relaxed">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-semibold text-white/85 flex items-center gap-1.5">
                    <CalendarPlus className="w-3.5 h-3.5 text-primary" />
                    <span>Automatic Delivery</span>
                  </div>
                  {ntfy.lastSentDate && (
                    <span className="font-mono text-[10.5px] text-emerald-300/80">
                      Last sent {ntfy.lastSentDate}
                    </span>
                  )}
                </div>
                <p>
                  <strong className="text-white/85">Built-in:</strong> Sends on its own at{" "}
                  <strong className="text-white">{ntfy.briefTime}</strong> whenever Kite is open (once per day).
                </p>
                <p className="text-[11px] text-white/45">
                  To also send when your browser is closed, point a free cron (e.g.{" "}
                  <strong>cron-job.org</strong>) every 15–20 min to{" "}
                  <code className="text-highlight break-all">
                    {typeof window !== "undefined" ? window.location.origin : ""}/api/cron/daily-brief
                  </code>
                  .
                </p>
              </div>
            </section>
          </div>
        </div>
      </div>
    );
  }
);

NotificationsView.displayName = "NotificationsView";

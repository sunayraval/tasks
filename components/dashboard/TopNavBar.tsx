"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  THEME_OPTIONS,
  ThemeName,
  UserProfile,
  WorkspaceConfig,
  WorkspaceTab,
  computeJourneyProgress,
  computeSyllabusProgress,
} from "@/types/taskit";
import {
  BarChart3,
  CalendarClock,
  Check,
  ChevronDown,
  Compass,
  Feather,
  GraduationCap,
  LogIn,
  LogOut,
  Mail,
  MoreHorizontal,
  Music,
  Palette,
  RefreshCw,
  Settings,
  Snowflake,
  Sparkles,
  Table2,
} from "lucide-react";
import { KiteLogoMark } from "@/components/ui/KiteBrand";
import { SharinganIcon } from "@/components/ui/SharinganIcon";
import { SakuraIcon } from "@/components/ui/SakuraIcon";

interface TopNavBarProps {
  profile: UserProfile;
  workspaceConfig: WorkspaceConfig;
  isAuthenticated: boolean;
  canAccessWorkspace: boolean;
  activeTab: WorkspaceTab;
  aiTemporarilyDisabled: boolean;
  hasGeminiApiKey: boolean;
  activeTaskCount: number;
  isSyncingCanvas: boolean;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenMyView?: () => void;
  onResetChatToHero?: () => void;
  onUpdateProfile: (updates: Partial<UserProfile>) => void;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onOpenSettings: () => void;
  onQuickSyncCanvas: () => void;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
}

export const TopNavBar: React.FC<TopNavBarProps> = React.memo(({
  profile,
  workspaceConfig,
  isAuthenticated,
  canAccessWorkspace,
  activeTab,
  aiTemporarilyDisabled,
  hasGeminiApiKey,
  activeTaskCount,
  isSyncingCanvas,
  onSelectTab,
  onOpenMyView,
  onResetChatToHero,
  onUpdateProfile,
  onUpdateWorkspaceConfig,
  onOpenSettings,
  onQuickSyncCanvas,
  onGoogleSignIn,
  onSignOut,
}) => {
  const [themeDropdownOpen, setThemeDropdownOpen] = useState(false);
  const [otherDropdownOpen, setOtherDropdownOpen] = useState(false);
  const otherMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!otherDropdownOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (
        otherMenuRef.current &&
        !otherMenuRef.current.contains(e.target as Node)
      ) {
        setOtherDropdownOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOtherDropdownOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [otherDropdownOpen]);

  const activeThemeMeta =
    THEME_OPTIONS.find((t) => t.id === profile.theme) || THEME_OPTIONS[0];

  return (
    <header className="sticky top-0 z-30 border-b theme-header-bg transition-colors duration-300">
      <div className="mx-auto max-w-[1600px] px-2.5 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-1.5 sm:gap-3">
        {/* Left: Brand Identity matching user screenshot, strictly non-editable */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0 select-none">
          {profile.theme === "sharingan" ? (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#140305] border border-red-500/50 shadow-[0_0_24px_rgba(255,31,56,0.65)] transition-all cursor-pointer"
              title="Uchiha Clan Sharingan Eye (Spinning 3-Tomoe)"
            >
              <SharinganIcon size={24} animate speed="normal" glow interactive />
            </div>
          ) : profile.theme === "sakura" ? (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#240b18] border border-pink-400/50 shadow-[0_0_24px_rgba(255,126,182,0.55)] transition-all cursor-pointer"
              title="Sakura Blossom"
            >
              <SakuraIcon size={24} animate glow />
            </div>
          ) : (
            <div
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-[0_0_24px_rgba(250,204,21,0.55)] transition-transform"
              style={{
                backgroundColor: "#facc15",
                color: "#09090b",
              }}
            >
              <KiteLogoMark className="w-5 h-5 text-black" strokeWidth={2.4} />
            </div>
          )}
          <span className="text-xl font-extrabold tracking-tight text-white leading-none">
            kite
          </span>
          <a
            href="https://sunayraval.com"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center rounded-full border border-white/25 bg-white/10 hover:bg-white/20 hover:border-white/45 px-2.5 py-0.5 text-xs font-mono font-medium text-white/90 hover:text-white transition-all leading-none"
          >
            by sunayraval
          </a>
        </div>

        {/* Center: Workspace Mode Switcher — consistent "my <feature>" naming */}
        {canAccessWorkspace && (
          <div
            role="tablist"
            aria-label="Workspace View Switcher"
            className="inline-flex items-center rounded-full border border-white/15 bg-black/45 p-1 shadow-inner shrink-0"
          >
            {!aiTemporarilyDisabled && (
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "chat"}
                onClick={() => {
                  onSelectTab("chat");
                  onResetChatToHero?.();
                }}
                className={`relative inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                  activeTab === "chat"
                    ? "bg-white/15 text-white shadow-sm border border-white/15"
                    : "text-white/60 hover:text-white border border-transparent"
                }`}
              >
                <Sparkles
                  className={`w-3.5 h-3.5 ${
                    activeTab === "chat" ? "text-primary" : "text-white/50"
                  }`}
                />
                <span className="whitespace-nowrap">my chat</span>
                {!hasGeminiApiKey && (
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-amber-400"
                    title="AI API key required"
                  />
                )}
              </button>
            )}

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "tasks"}
              onClick={() => onSelectTab("tasks")}
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                activeTab === "tasks"
                  ? "bg-white/15 text-white shadow-sm border border-white/15"
                  : "text-white/60 hover:text-white border border-transparent"
              }`}
            >
              <Table2
                className={`w-3.5 h-3.5 ${
                  activeTab === "tasks" ? "text-primary" : "text-white/50"
                }`}
              />
              <span className="whitespace-nowrap">my tasks</span>
              {activeTaskCount > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                    activeTab === "tasks"
                      ? "bg-primary/25 text-highlight"
                      : "bg-white/10 text-white/65"
                  }`}
                >
                  {activeTaskCount}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "my_day"}
              onClick={() => onSelectTab("my_day")}
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                activeTab === "my_day"
                  ? "bg-white/15 text-white shadow-sm border border-white/15"
                  : "text-white/60 hover:text-white border border-transparent"
              }`}
            >
              <CalendarClock
                className={`w-3.5 h-3.5 ${
                  activeTab === "my_day" ? "text-primary" : "text-white/50"
                }`}
              />
              <span className="whitespace-nowrap">my day</span>
              {(workspaceConfig.myDaySchedule?.blocks.length || 0) > 0 && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                    activeTab === "my_day"
                      ? "bg-primary/25 text-highlight"
                      : "bg-white/10 text-white/65"
                  }`}
                >
                  {workspaceConfig.myDaySchedule?.blocks.length}
                </span>
              )}
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "mail"}
              onClick={() => onSelectTab("mail")}
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                activeTab === "mail"
                  ? "bg-white/15 text-white shadow-sm border border-white/15"
                  : "text-white/60 hover:text-white border border-transparent"
              }`}
            >
              <Mail
                className={`w-3.5 h-3.5 ${
                  activeTab === "mail" ? "text-primary" : "text-white/50"
                }`}
              />
              <span className="whitespace-nowrap">my mail</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "player"}
              onClick={() => onSelectTab("player")}
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                activeTab === "player"
                  ? "bg-white/15 text-white shadow-sm border border-white/15"
                  : "text-white/60 hover:text-white border border-transparent"
              }`}
            >
              <Music
                className={`w-3.5 h-3.5 ${
                  activeTab === "player" ? "text-primary" : "text-white/50"
                }`}
              />
              <span className="whitespace-nowrap">my player</span>
            </button>

            {(() => {
              const jState = workspaceConfig.journeyState;
              const activeJ =
                jState?.journeys?.find((j) => j.id === jState.activeJourneyId) ||
                jState?.journeys?.[0];
              const jProg = computeJourneyProgress(activeJ);
              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === "journey"}
                  onClick={() => onSelectTab("journey")}
                  className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                    activeTab === "journey"
                      ? "bg-white/15 text-white shadow-sm border border-white/15"
                      : "text-white/60 hover:text-white border border-transparent"
                  }`}
                >
                  <Compass
                    className={`w-3.5 h-3.5 ${
                      activeTab === "journey" ? "text-primary" : "text-white/50"
                    }`}
                  />
                  <span className="whitespace-nowrap">my journey</span>
                  {jProg.total > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                        activeTab === "journey"
                          ? "bg-primary/25 text-highlight"
                          : "bg-white/10 text-white/65"
                      }`}
                    >
                      {jProg.completed}/{jProg.total}
                    </span>
                  )}
                </button>
              );
            })()}

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "stats"}
              onClick={() => onSelectTab("stats")}
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                activeTab === "stats"
                  ? "bg-white/15 text-white shadow-sm border border-white/15"
                  : "text-white/60 hover:text-white border border-transparent"
              }`}
            >
              <BarChart3
                className={`w-3.5 h-3.5 ${
                  activeTab === "stats" ? "text-primary" : "text-white/50"
                }`}
              />
              <span className="whitespace-nowrap">my stats</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "study"}
              onClick={() => onSelectTab("study")}
              className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                activeTab === "study"
                  ? "bg-white/15 text-white shadow-sm border border-white/15"
                  : "text-white/60 hover:text-white border border-transparent"
              }`}
            >
              <GraduationCap
                className={`w-3.5 h-3.5 ${
                  activeTab === "study" ? "text-primary" : "text-white/50"
                }`}
              />
              <span className="whitespace-nowrap">my flo</span>
              {workspaceConfig.studySession?.syllabus && (
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-mono ${
                    activeTab === "study"
                      ? "bg-primary/25 text-highlight"
                      : "bg-white/10 text-white/65"
                  }`}
                >
                  {
                    computeSyllabusProgress(
                      workspaceConfig.studySession.syllabus
                    ).percentage
                  }
                  %
                </span>
              )}
            </button>

            {/* "other" Dropdown -> prowrite */}
            <div ref={otherMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="menu"
                aria-expanded={otherDropdownOpen}
                onClick={() => setOtherDropdownOpen((v) => !v)}
                className={`inline-flex items-center gap-1 sm:gap-1.5 rounded-full px-2.5 sm:px-3.5 py-1 text-xs font-semibold transition-colors ${
                  activeTab === "prowrite"
                    ? "bg-white/15 text-white shadow-sm border border-white/15"
                    : "text-white/60 hover:text-white border border-transparent"
                }`}
              >
                <MoreHorizontal
                  className={`w-3.5 h-3.5 ${
                    activeTab === "prowrite" ? "text-primary" : "text-white/50"
                  }`}
                />
                <span className="whitespace-nowrap">
                  {activeTab === "prowrite" ? "other · prowrite" : "other"}
                </span>
                <ChevronDown
                  className={`w-3 h-3 text-white/45 transition-transform duration-200 ${
                    otherDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {otherDropdownOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-2 w-52 rounded-2xl border border-white/15 bg-[#0c0e14]/95 backdrop-blur-2xl p-1.5 shadow-2xl z-50"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSelectTab("prowrite");
                      setOtherDropdownOpen(false);
                    }}
                    className={`w-full flex items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors ${
                      activeTab === "prowrite"
                        ? "bg-white/[0.12] text-white"
                        : "text-white/80 hover:text-white hover:bg-white/[0.07]"
                    }`}
                  >
                    <Feather className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold">prowrite</span>
                        {(workspaceConfig.prowriteState?.documents?.length ||
                          0) > 0 && (
                          <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-white/65">
                            {workspaceConfig.prowriteState?.documents?.length}
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-white/45 leading-snug">
                        Guided human-first writing studio
                      </p>
                    </div>
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Right: Controls */}
        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          {canAccessWorkspace && onOpenMyView && (
            <button
              type="button"
              onClick={onOpenMyView}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 hover:bg-sky-500/25 px-2.5 py-1.5 text-xs font-semibold text-sky-200 transition-colors"
              title="Open my view ambient screensaver (Shift+V)"
            >
              <Snowflake className="w-3.5 h-3.5 text-sky-300" />
              <span className="hidden md:inline">my view</span>
            </button>
          )}

          {/* Theme Switcher */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setThemeDropdownOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 sm:gap-2 rounded-lg border px-2 sm:px-2.5 py-1.5 text-xs transition-all ${
                profile.theme === "sharingan"
                  ? "border-red-500/50 bg-red-950/30 text-red-200 hover:border-red-400 shadow-[0_0_12px_rgba(255,31,56,0.3)]"
                  : profile.theme === "sakura"
                  ? "border-pink-400/50 bg-pink-950/30 text-pink-200 hover:border-pink-300 shadow-[0_0_12px_rgba(255,126,182,0.3)]"
                  : "border-white/15 bg-white/5 text-white/90 hover:text-white hover:border-primary/50"
              }`}
              title="Switch theme"
            >
              {profile.theme === "sharingan" ? (
                <SharinganIcon size={16} animate speed="fast" glow={false} />
              ) : profile.theme === "sakura" ? (
                <SakuraIcon size={16} animate glow={false} />
              ) : (
                <Palette className="w-3.5 h-3.5 text-primary" />
              )}
              <span className="hidden xl:inline font-medium">
                {profile.theme === "custom" ? "Custom Theme" : activeThemeMeta.name}
              </span>
              <div className="flex items-center -space-x-1">
                <span
                  className="h-2.5 w-2.5 rounded-full border border-black/50"
                  style={{ backgroundColor: "var(--primary)" }}
                />
                <span
                  className="h-2.5 w-2.5 rounded-full border border-black/50"
                  style={{ backgroundColor: "var(--surface)" }}
                />
              </div>
              <ChevronDown className="w-3 h-3 text-white/50" />
            </button>

            {themeDropdownOpen && (
              <div
                className="absolute right-0 mt-2 w-64 rounded-xl border theme-panel p-1.5 shadow-2xl z-50"
                onMouseLeave={() => setThemeDropdownOpen(false)}
              >
                {THEME_OPTIONS.map((t) => {
                  const isSelected = profile.theme === t.id;
                  const isSharingan = t.id === "sharingan";
                  const isSakura = t.id === "sakura";
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        onUpdateProfile({
                          theme: t.id as ThemeName,
                          ...(isSharingan ? { ai_tone: "killer_bee" } : {}),
                        });
                        setThemeDropdownOpen(false);
                      }}
                      className={`w-full flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                        isSelected
                          ? "bg-primary/20 text-highlight font-semibold border border-primary/40 shadow-sm"
                          : isSharingan
                          ? "text-red-300 hover:text-white hover:bg-red-500/15"
                          : isSakura
                          ? "text-pink-200 hover:text-white hover:bg-pink-500/15"
                          : "text-white/75 hover:text-white hover:bg-white/10"
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        {isSharingan ? (
                          <SharinganIcon size={18} animate speed="normal" glow={false} />
                        ) : isSakura ? (
                          <SakuraIcon size={18} animate glow={false} />
                        ) : (
                          <div className="flex -space-x-1">
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-black/60"
                              style={{ backgroundColor: t.colors.bgBase }}
                            />
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-black/60"
                              style={{ backgroundColor: t.colors.surface }}
                            />
                            <span
                              className="h-3.5 w-3.5 rounded-full border border-black/60"
                              style={{ backgroundColor: t.colors.primary }}
                            />
                          </div>
                        )}
                        <span className="flex items-center gap-1.5">
                          {t.name}
                          {isSharingan && (
                            <span className="rounded bg-red-500/25 border border-red-500/40 px-1.5 py-0.2 text-[9px] font-bold text-red-300 uppercase tracking-wider">
                              Special
                            </span>
                          )}
                          {isSakura && (
                            <span className="rounded bg-pink-500/25 border border-pink-400/40 px-1.5 py-0.2 text-[9px] font-bold text-pink-200 uppercase tracking-wider">
                              Animated
                            </span>
                          )}
                        </span>
                      </div>
                      {isSelected && <Check className="w-3.5 h-3.5 text-primary" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Sync Canvas */}
          {canAccessWorkspace && (
            <button
              type="button"
              disabled={isSyncingCanvas}
              onClick={onQuickSyncCanvas}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2 sm:px-2.5 py-1.5 text-xs text-white/85 hover:text-white hover:border-primary/50 transition-colors shrink-0"
              title="Sync Canvas Assignments"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  isSyncingCanvas ? "animate-spin text-primary" : "text-primary/80"
                }`}
              />
              <span className="hidden lg:inline">Sync Canvas</span>
            </button>
          )}

          {/* Settings */}
          {canAccessWorkspace && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2 sm:px-2.5 py-1.5 text-xs text-white/85 hover:text-white hover:border-primary/50 transition-colors shrink-0"
              title="Customize Tags, Categories, Themes, AI & Settings"
            >
              <Settings className="w-3.5 h-3.5 text-primary" />
              <span className="hidden lg:inline">Customize</span>
            </button>
          )}

          {/* Google Auth Status */}
          {isAuthenticated ? (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-2 sm:px-2.5 py-1.5 text-xs text-white/85 hover:text-white hover:border-red-400/50 transition-colors shrink-0"
              title="Sign Out"
            >
              <span className="h-2 w-2 rounded-full bg-emerald-400" />
              <span className="hidden sm:inline max-w-[110px] truncate">
                {profile.full_name || profile.email}
              </span>
              <LogOut className="w-3.5 h-3.5 text-white/50" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="inline-flex items-center gap-1 sm:gap-1.5 rounded-lg bg-primary px-2.5 sm:px-3 py-1.5 text-xs font-bold text-black hover:brightness-110 transition-all shadow-neon shrink-0"
            >
              <LogIn className="w-3.5 h-3.5 shrink-0" />
              <span>
                <span className="inline">Sign in</span>
                <span className="hidden sm:inline">&nbsp;with Google</span>
              </span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
});

TopNavBar.displayName = "TopNavBar";

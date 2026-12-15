"use client";

import React, { useEffect, useRef, useState } from "react";
import { UserProfile } from "@/types/taskit";
import { KiteLogoMark } from "@/components/ui/KiteBrand";
import {
  ArrowLeftRight,
  ArrowRight,
  ArrowUp,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  Circle,
  Command,
  ExternalLink,
  Laptop,
  Plane,
  RotateCcw,
  Sparkles,
} from "lucide-react";

interface KiteMarketingPageProps {
  profile: UserProfile;
  onUpdateProfile: (updates: Partial<UserProfile>) => void;
  onGoogleSignIn: () => void;
}

/**
 * Compositor-only scroll reveal honoring prefers-reduced-motion.
 */
const Reveal: React.FC<{
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
}> = ({ children, className = "", delayMs = 0 }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") {
      setVisible(true);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVisible(true);
      return;
    }
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { threshold: 0.1, rootMargin: "0px 0px -32px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      style={{ transitionDelay: `${delayMs}ms` }}
      className={`transition-[opacity,transform] duration-700 ease-out ${
        visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
      } ${className}`}
    >
      {children}
    </div>
  );
};

interface DemoBlock {
  id: string;
  title: string;
  time: string;
  duration: string;
  tag: string;
  done: boolean;
  active?: boolean;
}

const INITIAL_BLOCKS: DemoBlock[] = [
  {
    id: "b1",
    title: "Linear Algebra — Eigenvalues Problem Set",
    time: "4:00 PM",
    duration: "50m",
    tag: "MATH 240",
    done: true,
  },
  {
    id: "b2",
    title: "Calculus BC — Taylor Series Mastery",
    time: "4:50 PM",
    duration: "1h",
    tag: "my flo",
    done: false,
    active: true,
  },
  {
    id: "b3",
    title: "Walk & Espresso Reset",
    time: "5:50 PM",
    duration: "15m",
    tag: "Break",
    done: false,
  },
  {
    id: "b4",
    title: "Ship Landing Page & Mac Widget Sync",
    time: "6:05 PM",
    duration: "45m",
    tag: "Build",
    done: false,
  },
];

const AGENT_DEMOS = [
  {
    id: "day",
    label: "Build my day 4–7pm",
    prompt:
      "Arrange my highest-priority coursework between 4:00 PM and 7:00 PM with a 15-minute reset.",
    steps: [
      "Reading 6 open tasks & recurring classes",
      "Locking 4 blocks into my day (4:00 PM – 6:50 PM)",
    ],
    actions: [
      {
        title: "Scheduled 4 blocks in my day",
        detail: "MATH 240 → Calc BC (my flo) → 15m Reset → Ship Build",
      },
      {
        title: "Synced Focus Flight to Mac Menu Bar",
        detail: "JFK → LHR · 60m deep work window armed",
      },
    ],
    reply:
      "Locked your afternoon from 4:00 PM to 6:50 PM. Heavy problem sets are front-loaded while focus is highest, with a 15-minute break before your evening build block.",
  },
  {
    id: "canvas",
    label: "Sync Canvas & sort",
    prompt:
      "Pull my upcoming Canvas deadlines and organize them under Today and This Week.",
    steps: [
      "Fetching Canvas iCal feed",
      "Categorizing 4 assignments by due date & effort",
    ],
    actions: [
      {
        title: "Imported 4 assignments from Canvas",
        detail: "MATH 240, PHYS 101, CS 210 — tagged with course codes",
      },
      {
        title: "Sorted my journey by urgency",
        detail: "Due within 48h promoted to Today",
      },
    ],
    reply:
      "Pulled 4 upcoming deadlines from Canvas, estimated focus times for each, and promoted two due within 48 hours to Today.",
  },
  {
    id: "flo",
    label: "Prep Taylor Series",
    prompt:
      "Build a quick active-recall study session for Taylor Series convergence and save notes to Obsidian.",
    steps: [
      "Generating adaptive syllabus & recall checks",
      "Attaching Notesheet ready for Obsidian export",
    ],
    actions: [
      {
        title: "Created my flo lesson: Taylor & Maclaurin Series",
        detail: "3 micro-segments · 3 inline active-recall checks · step checker",
      },
      {
        title: "Linked Notesheet to Obsidian Vault",
        detail: "1-click obsidian:// export armed",
      },
    ],
    reply:
      "Your Taylor Series lesson is ready in my flo with inline active-recall checks after each concept and a live notesheet synced for Obsidian.",
  },
];

const RECALL_OPTIONS = [
  "The series always converges for all real x",
  "The ratio test gives |x − c| < R, and endpoints must be checked separately",
  "Only the first two derivatives determine the radius of convergence",
];

export const KiteMarketingPage: React.FC<KiteMarketingPageProps> = ({
  onGoogleSignIn,
}) => {
  const [stageTab, setStageTab] = useState<"agent" | "day" | "flo" | "macos">(
    "agent"
  );
  const [scenarioIdx, setScenarioIdx] = useState<number>(0);
  const [runningStep, setRunningStep] = useState<number | null>(null);
  const [undone, setUndone] = useState(false);

  // Interactive my day state
  const [blocks, setBlocks] = useState<DemoBlock[]>(INITIAL_BLOCKS);
  const [clock, setClock] = useState<Date | null>(null);

  // Interactive my flo recall state
  const [recallChoice, setRecallChoice] = useState<number | null>(null);

  useEffect(() => {
    setClock(new Date());
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const runScenario = (idx: number) => {
    setUndone(false);
    setScenarioIdx(idx);
    setRunningStep(0);
    setTimeout(() => setRunningStep(1), 480);
    setTimeout(() => setRunningStep(null), 1050);
  };

  const toggleBlock = (id: string) => {
    setBlocks((prev) =>
      prev.map((b) => (b.id === id ? { ...b, done: !b.done } : b))
    );
  };

  const swapBlocks = () => {
    setBlocks((prev) => {
      if (prev.length < 4) return prev;
      const next = [...prev];
      const a = next[1];
      const b = next[3];
      next[1] = { ...b, time: a.time, active: true };
      next[3] = { ...a, time: b.time, active: false };
      return next;
    });
  };

  const activeScenario = AGENT_DEMOS[scenarioIdx];
  const doneCount = blocks.filter((b) => b.done).length;
  const formattedTime = clock
    ? clock.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : "4:58 PM";
  const formattedSec = clock
    ? String(clock.getSeconds()).padStart(2, "0")
    : "12";

  return (
    <div
      id="top"
      className="relative min-h-screen w-full bg-[#060608] text-zinc-100 antialiased selection:bg-white selection:text-black overflow-x-clip"
    >
      {/* Subtle architectural top light & masked hairline grid */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          backgroundImage:
            "radial-gradient(ellipse 70% 45% at 50% -10%, color-mix(in oklab, white 7%, transparent), transparent 72%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[620px] z-0 opacity-[0.22]"
        style={{
          backgroundImage:
            "linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)",
          backgroundSize: "64px 64px",
          maskImage:
            "radial-gradient(ellipse 80% 70% at 50% 0%, black 35%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(ellipse 80% 70% at 50% 0%, black 35%, transparent 100%)",
        }}
      />

      {/* =====================================================================
          1. MINIMAL STICKY HEADER
         ===================================================================== */}
      <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-[#060608]/80 backdrop-blur-xl">
        <div className="mx-auto max-w-6xl px-5 sm:px-8 h-14 flex items-center justify-between">
          <a
            href="#top"
            className="inline-flex items-center gap-2.5 text-white focus:outline-none group"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-white/[0.06] text-white transition-colors group-hover:bg-white group-hover:text-black">
              <KiteLogoMark className="w-4 h-4" strokeWidth={2.2} />
            </span>
            <span className="text-[15px] font-semibold tracking-[-0.02em]">
              kite
            </span>
          </a>

          <nav className="hidden md:flex items-center gap-8 text-[13px] text-zinc-400">
            <a href="#preview" className="hover:text-white transition-colors">
              Product
            </a>
            <a href="#pillars" className="hover:text-white transition-colors">
              Architecture
            </a>
            <a href="#workflow" className="hover:text-white transition-colors">
              Workflow
            </a>
          </nav>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="hidden sm:inline-flex text-[13px] font-medium text-zinc-400 hover:text-white transition-colors px-2 py-1"
            >
              Sign in
            </button>
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-black hover:bg-zinc-200 px-4 py-1.5 text-[13px] font-medium transition-colors"
            >
              <span>Get started</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* =====================================================================
          2. MONUMENTAL MINIMAL HERO
         ===================================================================== */}
      <main className="relative z-10">
        <section className="pt-20 sm:pt-28 pb-16 sm:pb-20 px-5 sm:px-8">
          <div className="mx-auto max-w-4xl text-center space-y-7">
            {/* Quiet Eyebrow */}
            <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.03] px-3.5 py-1 text-[12px] text-zinc-400">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              <span>Kite OS · Agentic Planning, Study Flow &amp; macOS Widgets</span>
            </div>

            {/* Editorial Display Headline */}
            <h1 className="text-[42px] sm:text-6xl lg:text-[74px] font-medium tracking-[-0.045em] leading-[1.03] text-white">
              Your day, your studies,
              <span
                className="block mt-1 bg-clip-text text-transparent"
                style={{
                  backgroundImage:
                    "linear-gradient(180deg, #ffffff 0%, #a1a1aa 100%)",
                }}
              >
                one calm workspace.
              </span>
            </h1>

            {/* Crisp Value Proposition */}
            <p className="mx-auto max-w-xl text-[15px] sm:text-[17px] text-zinc-400 leading-relaxed font-normal">
              An AI-native operating system for ambitious students and builders.
              Architect your schedule in one prompt, master courses with active
              recall, and keep focus pinned to your Mac desktop.
            </p>

            {/* Primary & Secondary CTAs */}
            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
              <button
                type="button"
                onClick={onGoogleSignIn}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-white text-black hover:bg-zinc-200 active:scale-[0.99] px-7 py-3 text-[14px] font-medium transition-all"
              >
                <span>Continue with Google</span>
                <ArrowRight className="w-4 h-4" />
              </button>

              <a
                href="#preview"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.02] hover:bg-white/[0.06] px-7 py-3 text-[14px] font-medium text-zinc-200 transition-colors"
              >
                <span>Explore live preview</span>
              </a>
            </div>

            {/* Quiet Trust Line */}
            <p className="pt-1 text-[12px] text-zinc-500">
              Free to start &nbsp;·&nbsp; Bring your own Gemini or NIM key &nbsp;·&nbsp; Syncs with Canvas &amp; Obsidian
            </p>
          </div>

          {/* =================================================================
              3. INTERACTIVE PRODUCT STAGE (4 REAL PILLARS)
             ================================================================= */}
          <Reveal delayMs={80} className="mt-16 sm:mt-20 mx-auto max-w-5xl">
            <div
              id="preview"
              className="scroll-mt-20 rounded-2xl border border-white/[0.09] bg-[#0b0c10] overflow-hidden"
              style={{
                boxShadow:
                  "0 1px 0 rgba(255,255,255,0.06) inset, 0 30px 90px -20px rgba(0,0,0,0.85), 0 0 0 1px rgba(255,255,255,0.03)",
              }}
            >
              {/* Window Chrome & Clean Segmented Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] bg-white/[0.015] px-4 sm:px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                  <span className="h-2.5 w-2.5 rounded-full bg-white/15" />
                  <span className="ml-2 text-[11px] font-mono text-zinc-500 hidden sm:inline">
                    kite.app
                  </span>
                </div>

                {/* Segmented Pill Tabs */}
                <div
                  role="tablist"
                  aria-label="Kite workspace preview tabs"
                  className="inline-flex items-center rounded-full border border-white/[0.08] bg-black/50 p-0.5 text-[12px]"
                >
                  {(
                    [
                      { id: "agent", label: "Agent", icon: Sparkles },
                      { id: "day", label: "my day", icon: CalendarClock },
                      { id: "flo", label: "my flo", icon: BookOpen },
                      { id: "macos", label: "macOS", icon: Laptop },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = stageTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setStageTab(t.id)}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
                          active
                            ? "bg-white text-black"
                            : "text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{t.label}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={onGoogleSignIn}
                  className="hidden sm:inline-flex items-center gap-1 text-[12px] text-zinc-400 hover:text-white transition-colors"
                >
                  <span>Open workspace</span>
                  <ArrowRight className="w-3 h-3" />
                </button>
              </div>

              {/* Stage Canvas */}
              <div className="p-5 sm:p-8 min-h-[400px] flex flex-col justify-center">
                {stageTab === "agent" && (
                  <div className="mx-auto w-full max-w-2xl space-y-5">
                    {/* Command Chips */}
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {AGENT_DEMOS.map((sc, i) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => runScenario(i)}
                          className={`rounded-full border px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                            scenarioIdx === i
                              ? "border-white/25 bg-white/[0.10] text-white"
                              : "border-white/[0.08] bg-white/[0.02] text-zinc-400 hover:text-zinc-200 hover:border-white/15"
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>

                    {/* Simulated Prompt Bubble */}
                    <div className="flex justify-end">
                      <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-white/[0.08] bg-white/[0.05] px-4 py-2.5 text-[13.5px] text-zinc-100">
                        {activeScenario.prompt}
                      </div>
                    </div>

                    {/* Agent Live Status OR Result */}
                    {runningStep !== null ? (
                      <div className="flex items-center gap-3 py-4 px-1">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-white">
                          <KiteLogoMark className="w-3.5 h-3.5" />
                        </span>
                        <span className="text-[13px] font-mono text-zinc-400">
                          {activeScenario.steps[runningStep]}…
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-start gap-3">
                        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-white">
                          <KiteLogoMark className="w-3.5 h-3.5" />
                        </span>
                        <div className="flex-1 space-y-3">
                          <div className="rounded-xl border border-white/[0.08] bg-white/[0.02] p-3.5 space-y-2">
                            <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                              <span>
                                {activeScenario.actions.length} ACTIONS APPLIED
                              </span>
                              <button
                                type="button"
                                onClick={() => setUndone((v) => !v)}
                                className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>{undone ? "Reverted" : "Undo"}</span>
                              </button>
                            </div>
                            <div className="divide-y divide-white/[0.06]">
                              {activeScenario.actions.map((a) => (
                                <div
                                  key={a.title}
                                  className={`py-2 first:pt-1 last:pb-0 transition-opacity ${
                                    undone ? "opacity-40 line-through" : ""
                                  }`}
                                >
                                  <div className="text-[13px] font-medium text-white">
                                    {a.title}
                                  </div>
                                  <div className="text-[12px] text-zinc-500">
                                    {a.detail}
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>

                          <p className="text-[13.5px] text-zinc-300 leading-relaxed">
                            {activeScenario.reply}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Minimal Input Bar */}
                    <div className="flex items-center justify-between rounded-full border border-white/[0.09] bg-black/50 pl-4 pr-2 py-1.5">
                      <span className="text-[13px] text-zinc-500 truncate">
                        Ask Kite to plan your day, sync Canvas, or teach a topic…
                      </span>
                      <button
                        type="button"
                        onClick={onGoogleSignIn}
                        aria-label="Start chatting in Kite"
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors shrink-0"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {stageTab === "day" && (
                  <div className="mx-auto w-full max-w-3xl space-y-6">
                    {/* Clock + Focus Flight Bar */}
                    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-white/[0.07] pb-5">
                      <div>
                        <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                          Active Focus Flight
                        </div>
                        <div className="mt-1 font-mono text-4xl font-medium tracking-tight text-white tabular-nums">
                          {formattedTime}
                          <span className="text-lg text-zinc-600 ml-1">
                            :{formattedSec}
                          </span>
                        </div>
                      </div>

                      <div className="w-full sm:w-72 space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                          <span>JFK</span>
                          <span className="text-zinc-300">68% · 19m left</span>
                          <span>LHR</span>
                        </div>
                        <div className="relative h-1.5 w-full rounded-full bg-white/[0.08] overflow-visible">
                          <div className="h-full w-[68%] rounded-full bg-white" />
                          <span
                            aria-hidden="true"
                            className="absolute top-1/2 left-[68%] -translate-x-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-full bg-white text-black"
                          >
                            <Plane className="w-3 h-3 rotate-45" />
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Interactive Schedule Rows */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[12px] text-zinc-500 pb-1">
                        <span>
                          {doneCount} of {blocks.length} blocks complete · Click to toggle
                        </span>
                        <button
                          type="button"
                          onClick={swapBlocks}
                          className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.03] hover:bg-white/[0.08] px-3 py-1 text-[11.5px] text-zinc-300 transition-colors"
                        >
                          <ArrowLeftRight className="w-3 h-3" />
                          <span>Swap #2 &amp; #4</span>
                        </button>
                      </div>

                      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.015] overflow-hidden">
                        {blocks.map((b) => (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => toggleBlock(b.id)}
                            className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                              b.active
                                ? "bg-white/[0.05]"
                                : "hover:bg-white/[0.03]"
                            }`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              {b.done ? (
                                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                              ) : (
                                <Circle className="w-4 h-4 text-zinc-600 shrink-0" />
                              )}
                              <span
                                className={`text-[13.5px] truncate ${
                                  b.done
                                    ? "line-through text-zinc-500"
                                    : "text-zinc-100 font-medium"
                                }`}
                              >
                                {b.title}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 shrink-0 text-[12px] font-mono text-zinc-500">
                              <span className="hidden sm:inline rounded-md border border-white/[0.08] px-2 py-0.5 text-[11px] text-zinc-400">
                                {b.tag}
                              </span>
                              <span>{b.time}</span>
                              <span className="text-zinc-600">{b.duration}</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {stageTab === "flo" && (
                  <div className="mx-auto w-full max-w-3xl grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
                    {/* Interactive Lesson + Active Recall Mini-Check */}
                    <div className="md:col-span-7 space-y-4">
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-mono uppercase tracking-wider text-zinc-500">
                          AP Calculus BC · Micro-Segment 2
                        </div>
                        <h3 className="text-[16px] font-medium text-white">
                          Interval of Convergence for Power Series
                        </h3>
                        <p className="text-[13px] text-zinc-400 leading-relaxed">
                          Use the Ratio Test to find the open interval where the
                          series converges absolutely, then test both endpoints
                          individually for conditional convergence.
                        </p>
                      </div>

                      {/* Real Clickable Active Recall Card */}
                      <div className="rounded-xl border border-white/[0.09] bg-white/[0.025] p-4 space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] font-mono text-zinc-400">
                          <span>ACTIVE RECALL CHECK</span>
                          {recallChoice !== null && (
                            <button
                              type="button"
                              onClick={() => setRecallChoice(null)}
                              className="text-zinc-500 hover:text-white"
                            >
                              Reset
                            </button>
                          )}
                        </div>
                        <p className="text-[13px] font-medium text-white">
                          After finding radius R with the Ratio Test, what must
                          you still check?
                        </p>
                        <div className="space-y-1.5">
                          {RECALL_OPTIONS.map((opt, idx) => {
                            const picked = recallChoice === idx;
                            const isRight = idx === 1;
                            const answered = recallChoice !== null;
                            return (
                              <button
                                key={opt}
                                type="button"
                                disabled={answered}
                                onClick={() => setRecallChoice(idx)}
                                className={`w-full text-left rounded-lg border px-3 py-2 text-[12.5px] transition-colors flex items-center justify-between gap-2 ${
                                  answered
                                    ? isRight
                                      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
                                      : picked
                                      ? "border-rose-400/40 bg-rose-500/10 text-rose-200"
                                      : "border-white/[0.05] text-zinc-600"
                                    : "border-white/[0.08] bg-black/30 text-zinc-300 hover:border-white/20 hover:text-white"
                                }`}
                              >
                                <span>{opt}</span>
                                {answered && isRight && (
                                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* Side-by-Side Notesheet -> Obsidian */}
                    <div className="md:col-span-5 rounded-xl border border-white/[0.08] bg-black/40 p-4 space-y-3">
                      <div className="flex items-center justify-between border-b border-white/[0.07] pb-2.5">
                        <span className="text-[12px] font-medium text-white">
                          Notesheet
                        </span>
                        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-zinc-400">
                          <ExternalLink className="w-3 h-3" />
                          Obsidian .md
                        </span>
                      </div>
                      <div className="space-y-2 text-[12.5px] text-zinc-300 leading-relaxed">
                        <div className="font-medium text-white">
                          Taylor &amp; Power Series
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-zinc-400">
                          <li>
                            Ratio Test gives open interval
                            <ul className="list-[circle] pl-4 mt-1 space-y-0.5 text-zinc-500">
                              <li>Always test both endpoints</li>
                              <li>Watch for alternating harmonic</li>
                            </ul>
                          </li>
                          <li>Lagrange error bound caps remainder</li>
                        </ul>
                      </div>
                    </div>
                  </div>
                )}

                {stageTab === "macos" && (
                  <div className="mx-auto w-full max-w-3xl space-y-5">
                    {/* Native macOS Menu Bar Preview */}
                    <div className="flex items-center justify-between rounded-xl border border-white/[0.08] bg-black/70 px-4 py-2 text-[11.5px] font-mono text-zinc-300">
                      <span className="text-zinc-500">macOS Menu Bar</span>
                      <div className="flex items-center gap-3">
                        <KiteLogoMark className="w-3.5 h-3.5 text-white" />
                        <span className="flex items-center gap-2 text-zinc-200">
                          <span>JFK</span>
                          <span className="inline-block w-14 h-px bg-white/25 relative">
                            <span className="absolute left-2/3 -top-1.5 text-[10px]">
                              ✈
                            </span>
                          </span>
                          <span>LHR</span>
                        </span>
                        <span className="text-zinc-500">39:51</span>
                      </div>
                    </div>

                    {/* Liquid Glass Desktop Widgets Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                      <div className="rounded-2xl border border-white/[0.1] bg-white/[0.03] p-4 space-y-3">
                        <div className="flex items-center justify-between text-[11px] text-zinc-400">
                          <span>Focus Flight</span>
                          <span className="font-mono">68%</span>
                        </div>
                        <div className="font-mono text-2xl font-medium text-white tabular-nums">
                          39:51
                        </div>
                        <div className="text-[11.5px] text-zinc-500">
                          Deep Focus · Taylor Series
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/[0.1] bg-white/[0.03] p-4 space-y-2.5">
                        <div className="flex items-center justify-between text-[11px] text-zinc-400">
                          <span>Today</span>
                          <span className="font-mono">3 left</span>
                        </div>
                        <div className="space-y-1.5 text-[12px] text-zinc-300">
                          <div className="flex items-center gap-2">
                            <Circle className="w-3 h-3 text-zinc-600" />
                            <span className="truncate">Linear Algebra PSet</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Circle className="w-3 h-3 text-zinc-600" />
                            <span className="truncate">Calc BC Practice</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <Circle className="w-3 h-3 text-zinc-600" />
                            <span className="truncate">Ship Mac Widget</span>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-2xl border border-white/[0.1] bg-white/[0.03] p-4 flex flex-col justify-between space-y-3">
                        <div className="text-[11px] text-zinc-400">
                          Global Quick Capture
                        </div>
                        <div className="inline-flex items-center gap-1.5 font-mono text-xs text-white">
                          <span className="rounded border border-white/15 bg-white/[0.06] px-1.5 py-0.5 inline-flex items-center gap-0.5">
                            <Command className="w-3 h-3" />⇧K
                          </span>
                          <span className="text-zinc-500">from any app</span>
                        </div>
                        <div className="text-[11.5px] text-zinc-500">
                          Native Swift · Auto-snap grid
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Reveal>
        </section>

        {/* =====================================================================
            4. ARCHITECTURAL 3-COLUMN PILLARS (HAIRLINE GRID)
           ===================================================================== */}
        <section
          id="pillars"
          className="scroll-mt-20 py-20 sm:py-28 px-5 sm:px-8 border-t border-white/[0.06]"
        >
          <div className="mx-auto max-w-6xl space-y-14">
            <Reveal className="max-w-2xl space-y-3">
              <p className="text-[12px] font-mono uppercase tracking-wider text-zinc-500">
                Built as one system
              </p>
              <h2 className="text-3xl sm:text-5xl font-medium tracking-[-0.035em] leading-[1.08] text-white">
                Everything connected.{" "}
                <span className="text-zinc-500">Nothing in your way.</span>
              </h2>
            </Reveal>

            <Reveal
              delayMs={60}
              className="grid grid-cols-1 md:grid-cols-3 border-t border-l border-white/[0.07]"
            >
              {[
                {
                  num: "01",
                  title: "Agentic Day Architect",
                  desc: "One natural prompt reads your tasks, recurring classes, and personal skills.md rules to build a complete time-blocked day — with 1-click Undo on every action.",
                  meta: "my day · my journey · Canvas iCal",
                },
                {
                  num: "02",
                  title: "Active Recall Study Engine",
                  desc: "Upload slides or pick a topic. my flo builds an adaptive mastery syllabus with inline active-recall mini-checks, step-by-step problem verification, and Obsidian notesheets.",
                  meta: "my flo · Skills Library · Obsidian",
                },
                {
                  num: "03",
                  title: "Native macOS Presence",
                  desc: "Twelve Liquid Glass desktop widgets that snap cleanly to your wallpaper, a live Menu Bar Focus Flight tracker, and global ⌘⇧K capture from any window.",
                  meta: "Swift · Menu Bar · Zero Electron",
                },
              ].map((item) => (
                <div
                  key={item.num}
                  className="border-r border-b border-white/[0.07] p-7 sm:p-9 flex flex-col justify-between space-y-8 bg-white/[0.01] hover:bg-white/[0.025] transition-colors"
                >
                  <div className="space-y-4">
                    <span className="font-mono text-[11px] text-zinc-500">
                      {item.num}
                    </span>
                    <h3 className="text-[19px] font-medium tracking-[-0.02em] text-white">
                      {item.title}
                    </h3>
                    <p className="text-[14px] text-zinc-400 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                  <div className="pt-2 text-[11.5px] font-mono text-zinc-500">
                    {item.meta}
                  </div>
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        {/* =====================================================================
            5. SIMPLE 3-STEP WORKFLOW STRIP
           ===================================================================== */}
        <section
          id="workflow"
          className="scroll-mt-20 py-20 px-5 sm:px-8 border-t border-white/[0.06]"
        >
          <div className="mx-auto max-w-6xl">
            <Reveal className="grid grid-cols-1 md:grid-cols-3 gap-10">
              {[
                {
                  step: "01",
                  title: "Sign in with Google",
                  desc: "Your private Row-Level Security workspace and cloud sync spin up in seconds.",
                },
                {
                  step: "02",
                  title: "Connect your key or Canvas",
                  desc: "Bring a free Gemini or NVIDIA NIM key, or run manually — zero mandatory subscription.",
                },
                {
                  step: "03",
                  title: "Plan, study, and stay in flow",
                  desc: "Let the agent build your day, drill concepts in my flo, and track progress on your Mac.",
                },
              ].map((s) => (
                <div key={s.step} className="space-y-2.5">
                  <div className="font-mono text-[12px] text-zinc-500">
                    {s.step}
                  </div>
                  <h3 className="text-[16px] font-medium text-white">
                    {s.title}
                  </h3>
                  <p className="text-[14px] text-zinc-400 leading-relaxed">
                    {s.desc}
                  </p>
                </div>
              ))}
            </Reveal>
          </div>
        </section>

        {/* =====================================================================
            6. QUIET CLOSING CTA
           ===================================================================== */}
        <section className="py-24 sm:py-32 px-5 sm:px-8 border-t border-white/[0.06]">
          <Reveal className="mx-auto max-w-2xl text-center space-y-6">
            <h2 className="text-3xl sm:text-5xl font-medium tracking-[-0.04em] text-white">
              Less friction. More flight.
            </h2>
            <p className="text-[15px] text-zinc-400">
              Start your workspace in seconds — free, private, and built for
              deep focus.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={onGoogleSignIn}
                className="inline-flex items-center gap-2 rounded-full bg-white text-black hover:bg-zinc-200 active:scale-[0.99] px-8 py-3.5 text-[14px] font-medium transition-all"
              >
                <span>Continue with Google</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </Reveal>
        </section>
      </main>

      {/* =====================================================================
          7. MINIMAL FOOTER
         ===================================================================== */}
      <footer className="relative z-10 border-t border-white/[0.06] py-8 px-5 sm:px-8">
        <div className="mx-auto max-w-6xl flex flex-col sm:flex-row items-center justify-between gap-4 text-[12.5px] text-zinc-500">
          <div className="flex items-center gap-2">
            <KiteLogoMark className="w-3.5 h-3.5 text-zinc-400" />
            <span className="font-medium text-zinc-300">kite</span>
            <span>· AI Workspace &amp; Study OS</span>
          </div>
          <div className="flex items-center gap-6">
            <a href="#preview" className="hover:text-zinc-200 transition-colors">
              Product
            </a>
            <a href="#pillars" className="hover:text-zinc-200 transition-colors">
              Architecture
            </a>
            <button
              type="button"
              onClick={onGoogleSignIn}
              className="text-zinc-200 hover:text-white font-medium transition-colors"
            >
              Sign in →
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};

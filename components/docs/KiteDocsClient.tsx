"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowUpRight,
  Bell,
  BookOpen,
  Calendar,
  Check,
  CheckSquare,
  Compass,
  Copy,
  Cpu,
  Feather,
  FileText,
  GraduationCap,
  KeyRound,
  LayoutGrid,
  Mail,
  MessageSquare,
  Monitor,
  Music,
  Network,
  Plane,
  Search,
  Sparkles,
  TrendingUp,
  Wand2,
} from "lucide-react";
import { KITE_GEM_INSTRUCTIONS } from "@/utils/geminiDocSync";

interface DocSection {
  id: string;
  group: "Start" | "Core Pillars" | "Study & Writing" | "Integrations & Setup" | "Power Tips";
  title: string;
  shortTitle: string;
  icon: React.ReactNode;
  keywords: string;
  summary: string;
  content: React.ReactNode;
}

function CopySnippet({
  label,
  code,
}: {
  label: string;
  code: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard?.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-black/60 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/10 bg-white/[0.02]">
        <span className="text-[11px] font-mono text-white/55">{label}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/80 hover:bg-white/10 transition-colors"
        >
          {copied ? (
            <>
              <Check className="w-3 h-3 text-emerald-400" />
              <span className="text-emerald-300">Copied</span>
            </>
          ) : (
            <>
              <Copy className="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-4 text-[12px] leading-relaxed font-mono text-white/80 overflow-x-auto whitespace-pre-wrap">
        {code}
      </pre>
    </div>
  );
}

function Callout({
  title,
  children,
  tone = "neutral",
}: {
  title: string;
  children: React.ReactNode;
  tone?: "neutral" | "tip" | "important";
}) {
  const styles =
    tone === "tip"
      ? "border-emerald-400/20 bg-emerald-500/[0.06] text-emerald-100"
      : tone === "important"
      ? "border-sky-400/25 bg-sky-500/[0.07] text-sky-100"
      : "border-white/10 bg-white/[0.03] text-white/85";

  return (
    <div className={`rounded-2xl border p-4 space-y-1.5 ${styles}`}>
      <div className="text-xs font-semibold tracking-wide uppercase opacity-90">
        {title}
      </div>
      <div className="text-[13px] leading-relaxed opacity-85">{children}</div>
    </div>
  );
}

function FeatureGrid({
  items,
}: {
  items: { title: string; desc: string }[];
}) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {items.map((item) => (
        <div
          key={item.title}
          className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 space-y-1.5"
        >
          <div className="text-[13px] font-semibold text-white">
            {item.title}
          </div>
          <p className="text-[12.5px] leading-relaxed text-white/55">
            {item.desc}
          </p>
        </div>
      ))}
    </div>
  );
}

function StepList({ steps }: { steps: { title: string; body: React.ReactNode }[] }) {
  return (
    <ol className="space-y-3">
      {steps.map((step, idx) => (
        <li
          key={step.title}
          className="flex gap-3.5 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4"
        >
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-[11px] font-mono font-semibold text-white">
            {idx + 1}
          </div>
          <div className="space-y-1 min-w-0">
            <div className="text-[13px] font-semibold text-white">
              {step.title}
            </div>
            <div className="text-[12.5px] leading-relaxed text-white/65">
              {step.body}
            </div>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function KiteDocsClient() {
  const [query, setQuery] = useState("");
  const [activeId, setActiveId] = useState("getting-started");

  const sections: DocSection[] = useMemo(
    () => [
      {
        id: "getting-started",
        group: "Start",
        title: "Getting Started & API Key Setup",
        shortTitle: "Quick Start & Keys",
        icon: <KeyRound className="w-3.5 h-3.5" />,
        keywords: "setup start api key gemini nvidia nim free tier model tone theme settings",
        summary:
          "Kite is an all-in-one AI student & productivity OS built around Bring-Your-Own-Key (BYOK). Connect a free Gemini or NVIDIA NIM key in under 60 seconds.",
        content: (
          <div className="space-y-4">
            <StepList
              steps={[
                {
                  title: "Create your account & sign in",
                  body: (
                    <>
                      Open <span className="font-mono text-white/90">kite.sunayraval.com</span> and sign in. Your tasks, schedule, grades, ProWrite essays, and study tracks sync automatically to your encrypted cloud workspace.
                    </>
                  ),
                },
                {
                  title: "Add a free AI API Key",
                  body: (
                    <>
                      Go to <strong className="text-white">Settings → AI &amp; Memory → API Keys &amp; Models</strong>.
                      You can use a free <strong className="text-white">Google Gemini API Key</strong> (<span className="font-mono text-white/85">AIza…</span> from{" "}
                      <a
                        href="https://aistudio.google.com/apikey"
                        target="_blank"
                        rel="noreferrer"
                        className="underline text-sky-300 hover:text-sky-200"
                      >
                        aistudio.google.com/apikey
                      </a>
                      ) or an <strong className="text-white">NVIDIA NIM key</strong> (<span className="font-mono text-white/85">nvapi-…</span>).
                    </>
                  ),
                },
                {
                  title: "Pick your Theme, Layout & Tone",
                  body: (
                    <>
                      In <strong className="text-white">Settings → General &amp; Look</strong>, choose your color palette, ambient video background, blur/dim level, and sidebar vs. top-bar navigation. In <strong className="text-white">AI &amp; Memory</strong>, pick your coaching tone (Minimal, Encouraging, Drill Sergeant, etc.).
                    </>
                  ),
                },
              ]}
            />
            <Callout title="Why BYOK?" tone="tip">
              Your API key is stored in your own profile and sent directly to Google Gemini or NVIDIA NIM only when you run a prompt. Zero subscription markup and full control over which model powers Kite.
            </Callout>
          </div>
        ),
      },
      {
        id: "my-chat",
        group: "Core Pillars",
        title: "my chat — Workspace AI Agent",
        shortTitle: "my chat (Agent)",
        icon: <MessageSquare className="w-3.5 h-3.5" />,
        keywords: "chat agent copilot action cards undo qa skills rules memory context",
        summary:
          "Your command center. Talk naturally to create tasks, build or shift your entire My Day schedule, inspect grades, or get coaching — with live step-by-step updates and 1-click Undo.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Direct Workspace Actions + Undo",
                  desc: "Ask Kite to add tasks, reprioritize deadlines, or rearrange your day. Every change appears in an Action Confirmation Card with an instant Undo button.",
                },
                {
                  title: "Interactive Q&A Clarifier",
                  desc: "When your request is ambiguous (like 'plan my afternoon'), the agent uses structured Q&A cards to ask quick multiple-choice questions before building your schedule.",
                },
                {
                  title: "Cross-Pillar Awareness",
                  desc: "my chat automatically knows your Canvas grades, locked classes, upcoming exams, active Journey milestone, ProWrite drafts, and due my flo Mistake Vault items.",
                },
                {
                  title: "Personal Agent Rules (skills.md)",
                  desc: "Write custom rules in Settings → AI & Memory (e.g., 'Never schedule study blocks after 10 PM' or 'Always ask before moving gym time') and the agent obeys them across Kite.",
                },
              ]}
            />
            <CopySnippet
              label="Example prompts to try in my chat"
              code={`"Build my day starting at 3:30 PM — prioritize anything due tomorrow and leave 60m for gym."
"Push everything after 5 PM back by 45 minutes and add a Bio lab review block."
"What's hurting my Canvas GPA the most right now, and what should I study first?"`}
            />
          </div>
        ),
      },
      {
        id: "my-tasks",
        group: "Core Pillars",
        title: "my tasks — Smart Task Board & Editor",
        shortTitle: "my tasks",
        icon: <CheckSquare className="w-3.5 h-3.5" />,
        keywords: "tasks table checklist subtasks editor sections tags priority status due date",
        summary:
          "Switch seamlessly between a structured Notion-style table and a clean minimal checklist, with rich-text task docs, nested subtasks, and fully customizable columns.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Table & Checklist Modes",
                  desc: "Toggle between a full multi-column table (Status, Priority, Type, Due Date, Est. Time, Tags) and a distraction-free checklist.",
                },
                {
                  title: "Rich Document Editor",
                  desc: "Click any task to open its dedicated notes & subtask workspace — choose between a Notion-style sliding right sheet or inline expansion.",
                },
                {
                  title: "Custom Board & Labels",
                  desc: "Rename sections, customize statuses, priorities, types, tags, and column headers in Settings → Board & Labels.",
                },
                {
                  title: "Canvas Auto-Import",
                  desc: "Assignments imported from Canvas LMS appear automatically with course badges and auto-complete when submitted.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "my-day",
        group: "Core Pillars",
        title: "my day & Focus Flight",
        shortTitle: "my day & Flight",
        icon: <Plane className="w-3.5 h-3.5" />,
        keywords: "my day schedule time blocking autopilot flight pomodoro focus timer cascading classes exams",
        summary:
          "Time-block your day around locked recurring classes and exam countdowns, then launch a distraction-free Focus Flight (JFK → LHR) to lock in.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Auto-Block & Cascading Shifts",
                  desc: "Let Kite auto-schedule your top tasks around locked recurring classes. Running late? Shift one block and cascade the rest of your day automatically.",
                },
                {
                  title: "College Autopilot Bar",
                  desc: "Tracks locked class times, upcoming exam countdowns, and live Canvas workload right above your daily timeline.",
                },
                {
                  title: "Focus Flight Timer",
                  desc: "Turn any deep-work block into a simulated flight route with live progress bar, boarding/airborne/landed phases, and an in-flight study widget.",
                },
                {
                  title: "Synced to macOS Menu Bar",
                  desc: "When Focus Flight is active, your live flight progress and remaining time mirror straight to the native Kite macOS menu bar & desktop widget.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "my-journey",
        group: "Core Pillars",
        title: "my journey — Long-Term Goals & Milestones",
        shortTitle: "my journey",
        icon: <Compass className="w-3.5 h-3.5" />,
        keywords: "journey milestones goals roadmap subtasks sub-subtasks agent",
        summary:
          "Plan multi-week or multi-month goals (college apps, startups, AP prep, research projects) with hierarchical milestones, subtasks, and a dedicated Journey AI Agent.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Full-Hierarchy Agent Control",
                  desc: "The Journey Agent can add, edit, reorder, and delete milestones, subtasks, and sub-subtasks directly as your plan evolves.",
                },
                {
                  title: "Visual Progress Tracking",
                  desc: "Each journey computes live completion percentages across all nested milestones and syncs directly to your macOS desktop widget.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "my-flo",
        group: "Study & Writing",
        title: "my flo — Multimodal Study Studio",
        shortTitle: "my flo (Study)",
        icon: <GraduationCap className="w-3.5 h-3.5" />,
        keywords: "flo study lessons chat flashcards drill cram feynman mock exam voice quiz mistake vault notes highlights obsidian skills library matrix slope field",
        summary:
          "A complete 6+ mode AI study system designed for deep mastery: structured lessons with visuals & mini recall checks, a Gemini-style Study Chat, inline pastel highlighting, Markdown notesheets, and modular subject skills.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Guided Lessons + Auto-Visuals",
                  desc: "Generates structured micro-segments with automatic Wikimedia diagrams, interactive visual blocks, and active-recall mini questions right after each concept.",
                },
                {
                  title: "Study Chat (Saved Topics)",
                  desc: "A clean Gemini-style chat inside my flo with all study visuals & blocks embedded, smart context-window compression, and saved multi-topic chat history.",
                },
                {
                  title: "Inline Pastel Highlights & Notesheet",
                  desc: "Highlight multi-line passages directly over any lesson in pastel colors, hover/click highlights to view annotations, and take Google Docs-style auto-rendering Markdown notes side-by-side (collapse the syllabus for max space).",
                },
                {
                  title: "Practice Modes & Mistake Vault",
                  desc: "Switch between Flashcards, Practice Drills, Cram Mode, Feynman Teaching, Mock Exams, Voice Quiz, and Problem Solver. Missed items enter your spaced-repetition Mistake Vault.",
                },
                {
                  title: "Modular Skills Library",
                  desc: "Install subject-specific interactive packs (e.g., Linear Algebra step-by-step Matrix Fill blocks, Calc BC Slope Field renderers, Step Tables) in Settings → AI & Memory.",
                },
                {
                  title: "1-Click Obsidian Export",
                  desc: "Export your lesson notesheets and highlights straight into your local Obsidian vault as clean Markdown with frontmatter.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "prowrite",
        group: "Study & Writing",
        title: "ProWrite — Guided Human Writing Studio",
        shortTitle: "ProWrite",
        icon: <Feather className="w-3.5 h-3.5" />,
        keywords: "prowrite essays college supplemental writing coach brag sheet memory annotations edits obsidian",
        summary:
          "Write college supplementals, personal statements, and essays in your own voice with a milestone-driven writing coach, inline annotations, suggested edits, and personal brag-sheet memory.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Milestone Workflow",
                  desc: "Move naturally from Prompt → Ideation (selectable Idea Cards) → Outline → Section-by-Section Drafting → Drafts & Polish → Final Piece.",
                },
                {
                  title: "Coach Memory (Brag Sheet)",
                  desc: "Paste your activities, experiences, projects, and voice notes once into Coach Memory so ProWrite grounds every brainstorm and hook in your real life.",
                },
                {
                  title: "Inline Highlights & Suggested Edits",
                  desc: "The coach highlights clichés, wordiness, flow issues, and strengths directly inside your draft and can propose concrete sentence replacements you can accept with one click.",
                },
                {
                  title: "Draft Versioning & Obsidian Sync",
                  desc: "Snapshot drafts as you iterate, track word counts against target limits, and export finished essays directly to Obsidian.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "stats-mail-player",
        group: "Core Pillars",
        title: "my stats, my mail & my player",
        shortTitle: "Stats, Mail & Player",
        icon: <TrendingUp className="w-3.5 h-3.5" />,
        keywords: "stats analytics velocity mail inbox triage player spotify ambient music mixer",
        summary:
          "Track your productivity velocity, triage important emails, and dial in focus audio without leaving Kite.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "my stats",
                  desc: "Visualizes daily focus hours, 7-day completion velocity, task distribution, and Canvas grade performance.",
                },
                {
                  title: "my mail",
                  desc: "Connect your inbox for AI-assisted triage and turning actionable emails directly into Kite tasks.",
                },
                {
                  title: "my player",
                  desc: "Dual-deck focus audio combining Spotify playback with layered ambient soundscapes (rain, café, brown noise) accessible via the persistent mini-player bar.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "gemini-web-sync",
        group: "Integrations & Setup",
        title: "Gemini Web Live Sync & Two-Way Bridge",
        shortTitle: "Gemini Web Sync",
        icon: <Sparkles className="w-3.5 h-3.5" />,
        keywords: "gemini web google drive doc apps script two way tasks bridge gem skill sync",
        summary:
          "Connect Kite directly to personal gemini.google.com (and the Gemini mobile app!) with zero paid servers or CLI. Gemini reads your live Kite context from Google Drive and sends two-way actions back via Google Tasks.",
        content: (
          <div className="space-y-5">
            <Callout title="How the Two-Way Loop Works" tone="important">
              <strong>Kite → Gemini (Read):</strong> Kite auto-syncs your tasks, My Day, grades, exams, Journeys, ProWrite essays, Brag Sheet, and study notes into a single live Google Doc (<span className="font-mono">Kite Live Context</span>) every time your data changes (15s debounce).<br />
              <strong>Gemini → Kite (Write + Verify):</strong> When you ask Gemini Web or Mobile to add/complete tasks or update My Day, Gemini drops the command into your <span className="font-mono">Kite Commands</span> Google Tasks list. Your Apps Script forwards it to Kite within ~60s, Kite executes it in Supabase, marks the Google Task done with a verified summary, and refreshes your live Google Doc!
            </Callout>

            <StepList
              steps={[
                {
                  title: "Create a blank Google Doc",
                  body: (
                    <>
                      In Google Drive, create a new blank Google Doc and title it{" "}
                      <strong className="text-white">Kite Live Context</strong>.
                    </>
                  ),
                },
                {
                  title: "Copy & paste the Apps Script from Kite",
                  body: (
                    <>
                      In Kite, open <strong className="text-white">Settings → Sync &amp; Alerts → Gemini Web Live Sync</strong> and click{" "}
                      <strong className="text-white">Copy Apps Script</strong> (this automatically embeds your private{" "}
                      <span className="font-mono text-white/90">kt_gdoc_…</span> secret and live Kite URL). In your Google Doc, open{" "}
                      <strong className="text-white">Extensions → Apps Script</strong>, replace the default code, and save.
                    </>
                  ),
                },
                {
                  title: "Deploy as a Web App (for Kite → Doc sync)",
                  body: (
                    <>
                      In Apps Script, click <strong className="text-white">Deploy → New deployment → Web app</strong>. Set{" "}
                      <strong className="text-white">Execute as: Me</strong> and{" "}
                      <strong className="text-white">Who has access: Anyone</strong> (your embedded secret blocks unauthorized writes). Authorize once, copy the{" "}
                      <span className="font-mono text-white/90">https://script.google.com/macros/s/…/exec</span> URL, paste it into Kite, and click{" "}
                      <strong className="text-white">Sync Now</strong>.
                    </>
                  ),
                },
                {
                  title: "Enable Two-Way Commands (30 seconds)",
                  body: (
                    <>
                      Still in Apps Script: click <strong className="text-white">Services → + → Google Tasks API → Add</strong>. Then click{" "}
                      <strong className="text-white">Triggers (clock icon on left) → Add Trigger</strong> → Function:{" "}
                      <span className="font-mono text-white/90">checkKiteCommands</span> → Event source:{" "}
                      <strong className="text-white">Time-driven</strong> → Type:{" "}
                      <strong className="text-white">Minutes timer</strong> → Interval:{" "}
                      <strong className="text-white">Every minute</strong> → Save.
                    </>
                  ),
                },
                {
                  title: "Connect inside gemini.google.com",
                  body: (
                    <>
                      Make sure <strong className="text-white">Google Workspace</strong> is toggled on in{" "}
                      <span className="font-mono text-white/90">gemini.google.com</span> → Settings → Apps. Create a custom{" "}
                      <strong className="text-white">Kite Gem</strong>, attach your{" "}
                      <strong className="text-white">Kite Live Context</strong> Google Doc, and paste the Gem Instructions below.
                    </>
                  ),
                },
              ]}
            />

            <CopySnippet
              label="Kite Gem Instructions (paste into gemini.google.com → Gems)"
              code={KITE_GEM_INSTRUCTIONS}
            />
          </div>
        ),
      },
      {
        id: "canvas-calendar",
        group: "Integrations & Setup",
        title: "Canvas LMS & Calendar Sync",
        shortTitle: "Canvas & Calendar",
        icon: <Calendar className="w-3.5 h-3.5" />,
        keywords: "canvas lms grades assignments token ics google calendar apple calendar sync",
        summary:
          "Pull live course grades, announcements, and assignments from Canvas LMS, plus import deadlines and events from Google or Apple Calendar.",
        content: (
          <div className="space-y-4">
            <StepList
              steps={[
                {
                  title: "Canvas LMS Live API (Recommended)",
                  body: (
                    <>
                      In Canvas, go to <strong className="text-white">Account → Settings → + New Access Token</strong>. In Kite, open{" "}
                      <strong className="text-white">Settings → Sync &amp; Alerts → Canvas LMS &amp; Live Grades</strong>, enter your school's Canvas URL (e.g.{" "}
                      <span className="font-mono text-white/85">https://school.instructure.com</span>) and token, then click Sync. Unlocks live GPA/grades, What-If Final Exam calculator, and auto-completed assignments.
                    </>
                  ),
                },
                {
                  title: "Google & Apple Calendar ICS Feed",
                  body: (
                    <>
                      Copy your private <span className="font-mono text-white/85">.ics</span> calendar feed URL from Google Calendar (Settings → Secret address in iCal format) or Apple Calendar and paste it into{" "}
                      <strong className="text-white">Settings → Sync &amp; Alerts → Google &amp; Apple Calendar</strong>.
                    </>
                  ),
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "macos-widgets",
        group: "Integrations & Setup",
        title: "macOS Desktop Widgets & Flight Menu Bar",
        shortTitle: "macOS Widgets",
        icon: <Monitor className="w-3.5 h-3.5" />,
        keywords: "mac macos desktop widget menu bar flight snap grid gallery token",
        summary:
          "Native macOS dark-glass desktop widgets that sit behind your desktop icons, snap cleanly to a compact grid, and show live Focus Flight progress right in your menu bar.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Widget Gallery & Modular Cards",
                  desc: "Choose from Master Dashboard, Today's Tasks, My Day Timeline, Live Grades, Productivity Velocity, and Focus Flight widgets — toggle and arrange any combination from the Kite menu bar icon.",
                },
                {
                  title: "Snap-to-Grid & Compact Packing",
                  desc: "Enable Auto-Snap in the Kite menu bar dropdown to align widgets tightly into the top-left grid with consistent Apple-style padding.",
                },
                {
                  title: "Flight Menu Bar Toggle",
                  desc: "Displays a live plane progress indicator between origin and destination during Focus Flights — can be toggled off anytime in the Kite menu bar if you want more menu bar space.",
                },
                {
                  title: "Connecting Your Widget Token",
                  desc: "Generate your Desktop Widget Token in Settings → Sync & Alerts → Desktop Widget Token so the macOS app stays synced with your live Kite workspace.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "obsidian-ntfy",
        group: "Integrations & Setup",
        title: "Obsidian Sync & ntfy Push Briefs",
        shortTitle: "Obsidian & ntfy",
        icon: <Bell className="w-3.5 h-3.5" />,
        keywords: "obsidian markdown vault export notes ntfy notifications morning brief alerts",
        summary:
          "Export study notes and essays straight into Obsidian, and receive daily morning briefs & schedule reminders on your phone via ntfy.",
        content: (
          <div className="space-y-4">
            <FeatureGrid
              items={[
                {
                  title: "Obsidian Vault Export",
                  desc: "Click 'Upload to Obsidian' in my flo or ProWrite to save clean Markdown (with YAML tags, highlights, and annotations) directly into your vault via Obsidian URI or file download.",
                },
                {
                  title: "ntfy Daily Briefs & Alerts",
                  desc: "In Settings → Sync & Alerts → ntfy Daily Briefs, enter a private topic name (and subscribe to it in the free ntfy iOS/Android app) to get morning summaries of your schedule, urgent tasks, and due exams.",
                },
              ]}
            />
          </div>
        ),
      },
      {
        id: "kite-mcp",
        group: "Integrations & Setup",
        title: "Kite MCP Server (/api/mcp)",
        shortTitle: "MCP Server",
        icon: <Network className="w-3.5 h-3.5" />,
        keywords: "mcp model context protocol bearer key claude desktop cursor gemini cli enterprise",
        summary:
          "Connect Kite directly to gemini.google.com (Connected Apps → Connect to an MCP server), Claude Desktop, Cursor, or Gemini CLI via Kite's StreamableHTTP MCP server gated by a 256-bit Bearer key.",
        content: (
          <div className="space-y-4">
            <StepList
              steps={[
                {
                  title: "Generate a 256-bit Kite MCP Key",
                  body: (
                    <>
                      Go to <strong className="text-white">Settings → Sync &amp; Alerts → Kite MCP Server</strong> and click{" "}
                      <strong className="text-white">Generate Key</strong>. By default, the endpoint is strictly{" "}
                      <strong className="text-white">Read-Only</strong>; toggle{" "}
                      <span className="font-mono text-white/85">Allow MCP Write Tools</span> if you want Gemini to also create or complete tasks directly.
                    </>
                  ),
                },
                {
                  title: "Connect in gemini.google.com (Connected Apps)",
                  body: (
                    <>
                      Open <strong className="text-white">gemini.google.com → Settings → Connected Apps → Connect to an MCP server</strong>.
                      Either paste{" "}
                      <span className="font-mono text-white/90">https://kite.sunayraval.com/api/mcp?key=kt_mcp_YOUR_KEY</span>{" "}
                      as the MCP Server URL, or enter{" "}
                      <span className="font-mono text-white/90">https://kite.sunayraval.com/api/mcp</span> and pass{" "}
                      <span className="font-mono text-white/90">Authorization: Bearer kt_mcp_YOUR_KEY</span> under <strong className="text-white">Additional settings</strong>.
                    </>
                  ),
                },
              ]}
            />
            <CopySnippet
              label="MCP Client JSON Example"
              code={`{
  "mcpServers": {
    "kite": {
      "url": "https://kite.sunayraval.com/api/mcp",
      "headers": {
        "Authorization": "Bearer kt_mcp_YOUR_KEY_HERE"
      }
    }
  }
}`}
            />
          </div>
        ),
      },
      {
        id: "power-tips",
        group: "Power Tips",
        title: "How to Use Kite Properly (Best Workflows)",
        shortTitle: "Best Workflows",
        icon: <Wand2 className="w-3.5 h-3.5" />,
        keywords: "tips workflows best practices skills.md daily routine college exam prep",
        summary:
          "A simple daily rhythm to get the absolute most out of Kite without spending time micromanaging your tools.",
        content: (
          <div className="space-y-4">
            <StepList
              steps={[
                {
                  title: "Morning (30 seconds): Let my chat build My Day",
                  body: (
                    <>
                      Open <strong className="text-white">my chat</strong> and tell Kite when you want to start and any fixed plans. Kite pulls your Canvas deadlines, locked classes, and urgent tasks into a balanced My Day schedule.
                    </>
                  ),
                },
                {
                  title: "Deep Work: Launch Focus Flight + my flo / ProWrite",
                  body: (
                    <>
                      Start a <strong className="text-white">Focus Flight</strong> for your active block. Studying for a test? Open <strong className="text-white">my flo</strong>, collapse the syllabus sidebar, highlight key concepts, and take quick bullet notes in the live Markdown notesheet. Writing an essay? Open <strong className="text-white">ProWrite</strong> with your Brag Sheet loaded.
                    </>
                  ),
                },
                {
                  title: "On the Go: Talk to your Kite Gem on Gemini Mobile",
                  body: (
                    <>
                      With <strong className="text-white">Gemini Web Live Sync</strong> enabled, ask your Kite Gem on your phone what's due tonight or tell it to add a task / shift your evening blocks — Kite executes it automatically in the background.
                    </>
                  ),
                },
                {
                  title: "Teach Kite your preferences once in skills.md",
                  body: (
                    <>
                      Whenever you catch yourself repeating an instruction (e.g., preferred study block length, gym time, how you like flashcards formatted), add a 1-line rule to{" "}
                      <strong className="text-white">Settings → AI &amp; Memory → Personal Agent Rules (skills.md)</strong>.
                    </>
                  ),
                },
              ]}
            />
          </div>
        ),
      },
    ],
    []
  );

  const filteredSections = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.keywords.toLowerCase().includes(q)
    );
  }, [query, sections]);

  const groups: DocSection["group"][] = [
    "Start",
    "Core Pillars",
    "Study & Writing",
    "Integrations & Setup",
    "Power Tips",
  ];

  const scrollToSection = (id: string) => {
    setActiveId(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="min-h-screen bg-[#06070a] text-white selection:bg-white/20">
      {/* Subtle top ambient glow */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[420px] opacity-60"
        style={{
          background:
            "radial-gradient(ellipse 65% 50% at 50% 0%, rgba(255,255,255,0.05), transparent 75%)",
        }}
      />

      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/[0.07] bg-[#06070a]/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/80 hover:bg-white/[0.08] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Open Kite</span>
            </Link>
            <div className="h-4 w-px bg-white/10" />
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-white/80" />
              <span className="text-sm font-semibold tracking-tight text-white">
                kite <span className="text-white/40 font-normal">/ docs</span>
              </span>
            </div>
          </div>

          <div className="relative w-full max-w-xs hidden sm:block">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/35" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search features, Gemini sync, Canvas…"
              className="w-full rounded-full border border-white/10 bg-white/[0.04] pl-8 pr-3.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
            />
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-10 lg:grid lg:grid-cols-[230px_1fr] lg:gap-12">
        {/* Left Sticky Navigation Sidebar */}
        <aside className="hidden lg:block">
          <nav className="sticky top-24 space-y-6">
            {groups.map((grp) => {
              const items = sections.filter((s) => s.group === grp);
              return (
                <div key={grp} className="space-y-1.5">
                  <div className="px-2.5 text-[10px] font-semibold uppercase tracking-widest text-white/35">
                    {grp}
                  </div>
                  <div className="space-y-0.5">
                    {items.map((item) => {
                      const active = activeId === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => scrollToSection(item.id)}
                          className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                            active
                              ? "bg-white/[0.09] text-white font-medium"
                              : "text-white/55 hover:bg-white/[0.04] hover:text-white/85"
                          }`}
                        >
                          <span className="opacity-70">{item.icon}</span>
                          <span className="truncate">{item.shortTitle}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>
        </aside>

        {/* Main Content */}
        <main className="min-w-0 space-y-12 pb-24">
          {/* Hero */}
          <div className="space-y-4 border-b border-white/[0.07] pb-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-white/70">
              <Sparkles className="w-3 h-3 text-sky-300" />
              <span>Complete Feature &amp; Integration Manual</span>
            </div>
            <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-white">
              Kite Documentation
            </h1>
            <p className="max-w-2xl text-[14.5px] leading-relaxed text-white/55">
              Everything Kite can do — from AI workspace scheduling, Focus Flights, my flo study studio, and ProWrite, to two-way{" "}
              <span className="text-white/85">gemini.google.com</span> sync, Canvas LMS, Obsidian, macOS desktop widgets, and MCP.
            </p>

            {/* Mobile search */}
            <div className="relative sm:hidden pt-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-white/35" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search docs…"
                className="w-full rounded-xl border border-white/10 bg-white/[0.04] pl-8 pr-3.5 py-2 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-white/25"
              />
            </div>

            {/* Quick Jump Pills */}
            <div className="flex flex-wrap gap-2 pt-1">
              {[
                { id: "getting-started", label: "Quick Start" },
                { id: "gemini-web-sync", label: "Gemini Web Two-Way Sync" },
                { id: "my-flo", label: "my flo Study Studio" },
                { id: "prowrite", label: "ProWrite" },
                { id: "canvas-calendar", label: "Canvas LMS" },
                { id: "macos-widgets", label: "macOS Widgets" },
              ].map((pill) => (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => scrollToSection(pill.id)}
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-[11.5px] text-white/75 hover:bg-white/[0.08] hover:text-white transition-colors"
                >
                  <span>{pill.label}</span>
                  <ArrowUpRight className="w-3 h-3 opacity-50" />
                </button>
              ))}
            </div>
          </div>

          {/* Doc Sections */}
          {filteredSections.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-8 text-center text-sm text-white/50">
              No documentation sections matched &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filteredSections.map((sec) => (
              <section
                key={sec.id}
                id={sec.id}
                className="scroll-mt-24 space-y-5 border-b border-white/[0.06] pb-12 last:border-b-0"
              >
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-widest text-white/40">
                    {sec.icon}
                    <span>{sec.group}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-white">
                    {sec.title}
                  </h2>
                  <p className="text-[13.5px] leading-relaxed text-white/60">
                    {sec.summary}
                  </p>
                </div>
                {sec.content}
              </section>
            ))
          )}
        </main>
      </div>
    </div>
  );
}

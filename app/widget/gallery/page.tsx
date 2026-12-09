"use client";

import React, { useEffect, useState } from "react";
import {
  Check,
  GripHorizontal,
  Mail,
  Plane,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import type { DesktopWidgetType } from "@/components/widget/DesktopWidgetCards";

declare global {
  interface Window {
    __kiteUpdateEnabledWidgets?: (types: string[]) => void;
  }
}

interface WidgetCatalogItem {
  type: DesktopWidgetType;
  name: string;
  subtitle: string;
  size: "square" | "medium" | "pill";
  sizeLabel: string;
  preview: React.ReactNode;
}

const CATALOG: WidgetCatalogItem[] = [
  {
    type: "overview",
    name: "Kite Hub",
    subtitle: "Compact tabbed Today, Schedule & Progress card",
    size: "medium",
    sizeLabel: "Compact",
    preview: (
      <div className="w-full h-full rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <div className="flex items-end justify-between">
          <span className="text-xl font-extralight leading-none text-white/90">3</span>
          <span className="text-[9px] text-white/45">Today · 68%</span>
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-full bg-white/[0.06] p-0.5 text-[7.5px] text-center text-white/50">
          <span className="rounded-full bg-white/15 text-white py-0.5">Today</span>
          <span className="py-0.5">Day</span>
          <span className="py-0.5">Stats</span>
        </div>
      </div>
    ),
  },
  {
    type: "flight",
    name: "Focus Flight",
    subtitle: "Live countdown & Apple Live Activity plane track",
    size: "square",
    sizeLabel: "1×1 Square",
    preview: (
      <div className="w-24 h-24 mx-auto rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <span className="text-[8.5px] font-semibold text-white/50">Flight</span>
        <span className="text-lg font-extralight tabular-nums text-white/95 leading-none">18:42</span>
        <div className="flex items-center gap-1 text-[8px] text-white/75">
          <span>JFK</span>
          <span className="flex-1 h-[1.5px] bg-white/30 relative">
            <Plane className="w-2.5 h-2.5 text-sky-400 rotate-45 fill-current absolute -top-1 left-1/2 -translate-x-1/2" />
          </span>
          <span>BOS</span>
        </div>
      </div>
    ),
  },
  {
    type: "next_up",
    name: "Next Up",
    subtitle: "Ultralight countdown to your next My Day block",
    size: "square",
    sizeLabel: "1×1 Square",
    preview: (
      <div className="w-24 h-24 mx-auto rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-[8.5px] font-semibold text-white/50">Next Up</span>
          <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
        </div>
        <span className="text-xl font-extralight tabular-nums text-white/95 leading-none">24m</span>
        <span className="text-[8.5px] text-white/60 truncate">Physics · 2:00p</span>
      </div>
    ),
  },
  {
    type: "grades",
    name: "Canvas Grades",
    subtitle: "2×2 live numeric course scores from Canvas",
    size: "square",
    sizeLabel: "1×1 Square",
    preview: (
      <div className="w-24 h-24 mx-auto rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2 grid grid-cols-2 gap-1">
        {[
          ["MATH", "94.2"],
          ["CHEM", "91.8"],
          ["PHYS", "96.0"],
          ["HIST", "93.5"],
        ].map(([c, s]) => (
          <div key={c} className="rounded-lg bg-white/[0.06] p-1 flex flex-col justify-between">
            <span className="text-[7px] text-white/45">{c}</span>
            <span className="text-[9.5px] font-semibold tabular-nums text-white/90">{s}%</span>
          </div>
        ))}
      </div>
    ),
  },
  {
    type: "journey",
    name: "Journey Ring",
    subtitle: "Circular progress ring + active milestone",
    size: "square",
    sizeLabel: "1×1 Square",
    preview: (
      <div className="w-24 h-24 mx-auto rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <div className="flex items-center justify-between">
          <span className="text-[8.5px] font-semibold text-white/50">Journey</span>
          <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white/80 text-[8px] font-semibold text-white">
            68%
          </span>
        </div>
        <span className="text-[8.5px] text-white/75 leading-tight line-clamp-2">
          Ship v2 launch
        </span>
      </div>
    ),
  },
  {
    type: "velocity",
    name: "Daily Velocity",
    subtitle: "Focus hours today + 7-day monochrome sparkline",
    size: "square",
    sizeLabel: "1×1 Square",
    preview: (
      <div className="w-24 h-24 mx-auto rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <span className="text-base font-extralight tabular-nums text-white/95 leading-none">3.4h</span>
        <div className="flex items-end gap-1 h-8">
          {[35, 60, 45, 80, 55, 70, 95].map((h, i) => (
            <span
              key={i}
              className={`flex-1 rounded-full ${i === 6 ? "bg-sky-400" : "bg-white/30"}`}
              style={{ height: `${h}%` }}
            />
          ))}
        </div>
      </div>
    ),
  },
  {
    type: "today",
    name: "Today Reminders",
    subtitle: "Remaining count + interactive circular checkboxes",
    size: "medium",
    sizeLabel: "2×1 Medium",
    preview: (
      <div className="w-full h-full rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex gap-2.5">
        <div className="w-10 border-r border-white/10 pr-2 flex flex-col justify-between">
          <span className="text-[8px] text-white/45">Today</span>
          <span className="text-lg font-extralight text-white/95 leading-none">4</span>
        </div>
        <div className="flex-1 space-y-1.5 text-[8.5px] text-white/75">
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-white/80 text-black flex items-center justify-center">
              <Check className="w-1.5 h-1.5" strokeWidth={3} />
            </span>
            <span className="line-through text-white/35">Calc set</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full border border-white/35" />
            <span>Physics lab</span>
          </div>
        </div>
      </div>
    ),
  },
  {
    type: "my_day",
    name: "My Day Strip",
    subtitle: "Horizontal timeline progress + upcoming blocks",
    size: "medium",
    sizeLabel: "Wide Strip",
    preview: (
      <div className="w-full h-full rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <div className="flex items-center gap-1.5">
          <div className="h-[2px] w-1/2 rounded-full bg-white/85" />
          <span className="h-2 w-2 rounded-full bg-sky-400" />
          <div className="flex-1 border-t border-dashed border-white/25" />
        </div>
        <div className="flex items-center justify-between text-[8.5px] text-white/80">
          <span>Deep Work</span>
          <span className="text-white/45">2:00p</span>
        </div>
      </div>
    ),
  },
  {
    type: "flo_recall",
    name: "Flo Quick Recall",
    subtitle: "Active-recall flashcard from your current study topic",
    size: "medium",
    sizeLabel: "Medium",
    preview: (
      <div className="w-full h-full rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <span className="inline-flex items-center gap-1 text-[8.5px] text-sky-400 font-semibold">
          <Sparkles className="w-2.5 h-2.5" /> Flo Recall
        </span>
        <span className="text-[9px] text-white/85 leading-snug">
          Explain eigenvalues geometrically →
        </span>
      </div>
    ),
  },
  {
    type: "mail",
    name: "Inbox Triage",
    subtitle: "Quick jump to your Gmail & Outlook sift in Kite",
    size: "medium",
    sizeLabel: "Medium",
    preview: (
      <div className="w-full h-full rounded-2xl bg-white/[0.06] border border-white/[0.12] p-2.5 flex flex-col justify-between">
        <span className="inline-flex items-center gap-1 text-[8.5px] text-white/60 font-semibold">
          <Mail className="w-2.5 h-2.5" /> Inbox Triage
        </span>
        <span className="text-[8.5px] text-white/55">Turn emails into Today tasks</span>
      </div>
    ),
  },
  {
    type: "now_playing",
    name: "Cabin Focus Pill",
    subtitle: "Floating micro pill for Focus Flight & quick takeoff",
    size: "pill",
    sizeLabel: "Micro Pill",
    preview: (
      <div className="w-full my-auto rounded-full bg-white/[0.08] border border-white/[0.14] px-3 py-1.5 flex items-center justify-between text-[8.5px]">
        <span className="text-white/85">JFK → BOS · 18:42</span>
        <span className="h-4 w-4 rounded-full bg-white/15 flex items-center justify-center text-[7px]">▶</span>
      </div>
    ),
  },
  {
    type: "quick_capture",
    name: "Quick Capture Bar",
    subtitle: "Spotlight-style pill to dump tasks right from desktop",
    size: "pill",
    sizeLabel: "Micro Pill",
    preview: (
      <div className="w-full my-auto rounded-full bg-white/[0.08] border border-white/[0.14] px-3 py-1.5 flex items-center justify-between text-[8.5px] text-white/50">
        <span className="inline-flex items-center gap-1">
          <Plus className="w-2.5 h-2.5" /> Quick add task…
        </span>
        <span className="h-4 w-4 rounded-full bg-white/15" />
      </div>
    ),
  },
];

export default function KiteWidgetsGalleryPage() {
  const [enabled, setEnabled] = useState<string[]>(["overview"]);
  const [filter, setFilter] = useState<"all" | "square" | "medium" | "pill">("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = (params.get("enabled") || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (initial.length > 0) setEnabled(initial);

    window.__kiteUpdateEnabledWidgets = (types: string[]) => {
      setEnabled(types);
    };
    return () => {
      delete window.__kiteUpdateEnabledWidgets;
    };
  }, []);

  const sendAction = (msg: {
    action: "toggle" | "drag_spawn" | "close" | "reset_positions" | "set_mode";
    type?: string;
    enabled?: boolean;
    floating?: boolean;
  }) => {
    try {
      const w = window as unknown as {
        webkit?: {
          messageHandlers?: {
            kiteGalleryAction?: { postMessage: (payload: unknown) => void };
          };
        };
      };
      w.webkit?.messageHandlers?.kiteGalleryAction?.postMessage(msg);
    } catch {
      // Running in browser preview
    }
  };

  const toggleWidget = (type: DesktopWidgetType) => {
    const isOn = enabled.includes(type);
    const next = isOn ? enabled.filter((t) => t !== type) : [...enabled, type];
    setEnabled(next);
    sendAction({ action: "toggle", type, enabled: !isOn });
  };

  const filtered = CATALOG.filter((item) => {
    if (filter !== "all" && item.size !== filter) return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        item.name.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div
      style={{
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", sans-serif',
        WebkitFontSmoothing: "antialiased",
      }}
      className="h-screen w-screen overflow-hidden flex flex-col bg-[#141416]/40 text-white/90 select-none"
    >
      {/* Apple Sonoma-style Gallery Header */}
      <div className="px-5 pt-4 pb-3 border-b border-white/[0.10] flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[15px] font-semibold tracking-tight text-white">
            Kite Widgets
          </h1>
          <p className="text-[11px] text-white/50">
            Drag any widget onto your desktop or toggle them on/off
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => sendAction({ action: "reset_positions" })}
            className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.14] px-2.5 py-1 text-[11px] font-medium text-white/75 transition-colors"
            title="Reset all widget positions"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={() => sendAction({ action: "close" })}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.08] hover:bg-white/[0.18] text-white/75 transition-colors"
            title="Close gallery"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Search + Category Filter Bar */}
      <div className="px-5 py-2.5 flex items-center gap-2.5 border-b border-white/[0.07]">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-white/40 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search widgets…"
            className="w-full rounded-full bg-white/[0.07] border border-white/[0.10] pl-8 pr-3 py-1 text-[11.5px] text-white placeholder:text-white/40 focus:outline-none focus:border-white/25"
          />
        </div>

        <div className="flex items-center rounded-full bg-white/[0.06] p-0.5 text-[10.5px] font-medium">
          {(
            [
              { id: "all", label: "All" },
              { id: "square", label: "Square" },
              { id: "medium", label: "Medium" },
              { id: "pill", label: "Pills" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-full px-2.5 py-0.5 transition-colors ${
                filter === tab.id
                  ? "bg-white/[0.16] text-white"
                  : "text-white/50 hover:text-white/80"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Widget Cards Grid */}
      <div className="flex-1 overflow-y-auto px-5 py-4 grid grid-cols-2 gap-3">
        {filtered.map((item) => {
          const isOn = enabled.includes(item.type);
          return (
            <div
              key={item.type}
              className={`rounded-[22px] border p-3 flex flex-col justify-between gap-2.5 transition-all ${
                isOn
                  ? "border-sky-400/45 bg-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]"
                  : "border-white/[0.10] bg-white/[0.04] hover:bg-white/[0.07]"
              }`}
            >
              {/* Draggable Preview Area — drag straight onto desktop! */}
              <div
                onMouseDown={(e) => {
                  if (e.button !== 0) return;
                  if (!enabled.includes(item.type)) {
                    setEnabled((prev) => [...prev, item.type]);
                  }
                  sendAction({ action: "drag_spawn", type: item.type });
                }}
                title="Drag straight onto your Mac desktop!"
                className="h-[104px] flex items-center justify-center cursor-grab active:cursor-grabbing relative group"
              >
                {item.preview}
                <span className="pointer-events-none absolute top-1 right-1 opacity-0 group-hover:opacity-100 transition-opacity inline-flex items-center gap-0.5 rounded-full bg-black/60 px-1.5 py-0.5 text-[9px] text-white/80">
                  <GripHorizontal className="w-2.5 h-2.5" />
                  Drag
                </span>
              </div>

              {/* Meta + Toggle Switch */}
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[12px] font-semibold text-white truncate">
                      {item.name}
                    </span>
                    <span className="text-[9.5px] text-white/40 shrink-0">
                      {item.sizeLabel}
                    </span>
                  </div>
                  <p className="text-[10px] text-white/45 truncate">
                    {item.subtitle}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => toggleWidget(item.type)}
                  aria-label={isOn ? `Hide ${item.name}` : `Show ${item.name}`}
                  className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
                    isOn ? "bg-sky-400" : "bg-white/[0.16]"
                  }`}
                >
                  <span
                    className={`block h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      isOn ? "translate-x-[18px]" : "translate-x-[2px]"
                    }`}
                  />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

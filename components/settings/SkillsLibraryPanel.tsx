"use client";

import React, { useState } from "react";
import { Check, Plus, Sparkles } from "lucide-react";
import {
  DEFAULT_INSTALLED_SKILL_IDS,
  KITE_SKILLS_LIBRARY,
} from "@/utils/skillsLibrary";
import type { SkillCategory } from "@/types/skills";

interface SkillsLibraryPanelProps {
  installedSkillIds?: string[];
  onChangeInstalled: (nextIds: string[]) => void;
}

const CATEGORY_FILTERS: Array<{ id: "all" | SkillCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "flo_math", label: "Math" },
  { id: "flo_science", label: "Science" },
  { id: "flo_cs", label: "CS" },
  { id: "productivity", label: "Workflow" },
];

export const SkillsLibraryPanel: React.FC<SkillsLibraryPanelProps> = ({
  installedSkillIds,
  onChangeInstalled,
}) => {
  const [filter, setFilter] = useState<"all" | SkillCategory>("all");

  const activeIds =
    Array.isArray(installedSkillIds) && installedSkillIds.length > 0
      ? installedSkillIds
      : DEFAULT_INSTALLED_SKILL_IDS;

  const toggleSkill = (id: string) => {
    const has = activeIds.includes(id);
    const next = has ? activeIds.filter((x) => x !== id) : [...activeIds, id];
    onChangeInstalled(next);
  };

  const visible = KITE_SKILLS_LIBRARY.filter(
    (s) => filter === "all" || s.category === filter
  );

  return (
    <div className="rounded-2xl border border-white/[0.10] bg-black/35 p-4 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-primary" />
            Kite Skills Library ({activeIds.length} active)
          </h4>
          <p className="text-[11px] text-white/50 mt-0.5">
            Add modular subject &amp; workflow packs — unlocks interactive Fill-the-Matrix, Slope Field, and Step Table blocks across my flo and my chat.
          </p>
        </div>

        <div className="flex items-center rounded-full bg-white/[0.06] p-0.5 text-[10.5px]">
          {CATEGORY_FILTERS.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setFilter(cat.id)}
              className={`rounded-full px-2.5 py-0.5 font-medium transition-colors ${
                filter === cat.id
                  ? "bg-white/[0.15] text-white"
                  : "text-white/50 hover:text-white/80"
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {visible.map((skill) => {
          const isInstalled = activeIds.includes(skill.id);
          return (
            <div
              key={skill.id}
              className={`rounded-2xl border p-3 flex flex-col justify-between gap-2.5 transition-colors ${
                isInstalled
                  ? "border-primary/40 bg-primary/[0.07]"
                  : "border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.05]"
              }`}
            >
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="text-xs font-semibold text-white truncate">
                      {skill.name}
                    </span>
                    <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[9.5px] font-medium text-white/60 shrink-0">
                      {skill.badge}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleSkill(skill.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold shrink-0 transition-colors ${
                      isInstalled
                        ? "bg-primary text-black"
                        : "border border-white/15 bg-white/[0.06] text-white/80 hover:bg-white/[0.14]"
                    }`}
                  >
                    {isInstalled ? (
                      <>
                        <Check className="w-3 h-3" strokeWidth={3} />
                        <span>Active</span>
                      </>
                    ) : (
                      <>
                        <Plus className="w-3 h-3" />
                        <span>Add</span>
                      </>
                    )}
                  </button>
                </div>
                <p className="text-[11px] text-white/55 leading-relaxed">
                  {skill.description}
                </p>
              </div>

              {skill.blockTypes.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {skill.blockTypes.map((bt) => (
                    <span
                      key={bt}
                      className="rounded-md bg-black/35 border border-white/[0.07] px-1.5 py-0.5 font-mono text-[9.5px] text-white/50"
                    >
                      {bt}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

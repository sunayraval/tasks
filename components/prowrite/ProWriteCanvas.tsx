"use client";

import React, { useState } from "react";
import { WorkspaceConfig } from "@/types/taskit";
import { ProWriteAnnotatedEditor } from "@/components/prowrite/ProWriteAnnotatedEditor";
import {
  PROWRITE_CATEGORY_META,
  ProWriteCategory,
  ProWriteDocument,
  ProWriteIdea,
  ProWriteSection,
  ProWriteStage,
  assembleProWriteSectionsText,
  buildProWriteObsidianMarkdown,
  countWords,
  getEffectiveDocumentText,
  makeProWriteId,
} from "@/types/prowrite";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  CheckCircle2,
  Circle,
  Columns,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FileCheck2,
  Layers,
  Lightbulb,
  ListChecks,
  MessageSquarePlus,
  Plus,
  Sparkles,
  Trash2,
  Type,
  X,
} from "lucide-react";

interface ProWriteCanvasProps {
  doc: ProWriteDocument;
  isCoachLoading: boolean;
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  personalMemoryText?: string;
  onUpdateDoc: (updater: (prev: ProWriteDocument) => ProWriteDocument) => void;
  onCoachAction: (prompt: string, intentHint?: string) => void;
  onNavigateStage: (stage: ProWriteStage) => void;
  onShowToast?: (msg: string) => void;
}

const WORD_PRESETS = [150, 250, 350, 500, 650, 1000];

export const ProWriteCanvas: React.FC<ProWriteCanvasProps> = ({
  doc,
  isCoachLoading,
  workspaceConfig,
  effectiveApiKey,
  personalMemoryText = "",
  onUpdateDoc,
  onCoachAction,
  onNavigateStage,
  onShowToast,
}) => {
  const [draftingFullPeek, setDraftingFullPeek] = useState(false);
  const [compareDraftId, setCompareDraftId] = useState<string | null>(null);
  const [vaultConfigOpen, setVaultConfigOpen] = useState(false);
  const [copiedMode, setCopiedMode] = useState<"plain" | "md" | null>(null);
  const [newBeatDrafts, setNewBeatDrafts] = useState<Record<string, string>>({});

  const activeSection =
    doc.sections.find((s) => s.id === doc.activeSectionId) ||
    doc.sections[0] ||
    null;
  const activeSectionIdx = activeSection
    ? doc.sections.findIndex((s) => s.id === activeSection.id)
    : -1;

  const fullText = getEffectiveDocumentText(doc);
  const totalWords = countWords(fullText);
  const totalChars = fullText.trim().length;
  const readMinutes = Math.max(1, Math.ceil(totalWords / 200));

  // ===========================================================================
  // Helpers
  // ===========================================================================
  const updateIdea = (id: string, patch: Partial<ProWriteIdea>) => {
    onUpdateDoc((prev) => ({
      ...prev,
      ideas: prev.ideas.map((i) => (i.id === id ? { ...i, ...patch } : i)),
      updatedAt: new Date().toISOString(),
    }));
  };

  const addBlankIdea = () => {
    const created: ProWriteIdea = {
      id: makeProWriteId("idea"),
      title: "My Angle",
      angle: "",
      personalHook: "",
      status: "selected",
    };
    onUpdateDoc((prev) => ({
      ...prev,
      ideas: [...prev.ideas, created],
      updatedAt: new Date().toISOString(),
    }));
  };

  const updateSection = (id: string, patch: Partial<ProWriteSection>) => {
    onUpdateDoc((prev) => ({
      ...prev,
      sections: prev.sections.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      updatedAt: new Date().toISOString(),
    }));
  };

  const moveSection = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= doc.sections.length) return;
    onUpdateDoc((prev) => {
      const copy = [...prev.sections];
      const [item] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, item);
      return { ...prev, sections: copy, updatedAt: new Date().toISOString() };
    });
  };

  const addBlankSection = () => {
    const created: ProWriteSection = {
      id: makeProWriteId("sec"),
      title: `Section ${doc.sections.length + 1}`,
      goal: "",
      beats: [],
      content: "",
      status: doc.sections.length === 0 ? "writing" : "todo",
    };
    onUpdateDoc((prev) => ({
      ...prev,
      sections: [...prev.sections, created],
      activeSectionId: prev.activeSectionId || created.id,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleSaveDraftSnapshot = (customLabel?: string) => {
    const text = getEffectiveDocumentText(doc).trim();
    if (!text) {
      onShowToast?.("Write some prose first before saving a draft snapshot.");
      return;
    }
    const nextVersion = (doc.drafts.length || 0) + 1;
    const snap = {
      id: makeProWriteId("draft"),
      version: nextVersion,
      label: customLabel || `Draft ${nextVersion}`,
      fullText: text,
      wordCount: countWords(text),
      createdAt: new Date().toISOString(),
    };
    onUpdateDoc((prev) => ({
      ...prev,
      fullDraftOverride: text,
      drafts: [...prev.drafts, snap],
      updatedAt: snap.createdAt,
    }));
    onShowToast?.(
      `Saved ${snap.label} (${snap.wordCount}w) — keep iterating boldly!`
    );
  };

  const handleEnterRevising = () => {
    const assembled = assembleProWriteSectionsText(doc.sections);
    onUpdateDoc((prev) => {
      const currentText = (prev.fullDraftOverride || assembled).trim();
      const hasDraft1 = prev.drafts.length > 0;
      const nextDrafts =
        !hasDraft1 && currentText
          ? [
              {
                id: makeProWriteId("draft"),
                version: 1,
                label: "Draft 1",
                fullText: currentText,
                wordCount: countWords(currentText),
                createdAt: new Date().toISOString(),
              },
            ]
          : prev.drafts;
      return {
        ...prev,
        stage: "revising",
        highestStageIdx: Math.max(prev.highestStageIdx || 0, 4),
        fullDraftOverride: currentText,
        drafts: nextDrafts,
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const handleCopyPlain = async () => {
    await navigator.clipboard.writeText(fullText.trim());
    setCopiedMode("plain");
    setTimeout(() => setCopiedMode(null), 1800);
    onShowToast?.("Copied plain text to clipboard");
  };

  const handleCopyObsidianMd = async () => {
    const md = buildProWriteObsidianMarkdown(doc);
    await navigator.clipboard.writeText(md);
    setCopiedMode("md");
    setTimeout(() => setCopiedMode(null), 1800);
    onShowToast?.("Copied Obsidian Markdown to clipboard");
  };

  const handleDownloadMd = () => {
    const md = buildProWriteObsidianMarkdown(doc);
    const slug = (doc.title || "ProWrite-Piece")
      .replace(/[^a-zA-Z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 60);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug || "ProWrite-Piece"}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.("Downloaded .md file");
  };

  const handleSendToObsidian = () => {
    const md = buildProWriteObsidianMarkdown(doc);
    const fileName = (doc.title || "Kite ProWrite")
      .replace(/[\\/:*?"<>|]/g, "")
      .trim()
      .slice(0, 80);
    const params = new URLSearchParams();
    if (doc.obsidianVault?.trim()) {
      params.set("vault", doc.obsidianVault.trim());
    }
    params.set("name", fileName);
    params.set("content", md);
    window.location.href = `obsidian://new?${params.toString()}`;
    onShowToast?.(
      doc.obsidianVault?.trim()
        ? `Sending to Obsidian vault "${doc.obsidianVault.trim()}"…`
        : "Opening note directly in Obsidian…"
    );
  };

  // ===========================================================================
  // STAGE 1: PROMPT & GOAL SETUP
  // ===========================================================================
  if (doc.stage === "setup") {
    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 sm:p-9 space-y-7 shadow-2xl">
        <div className="space-y-1.5">
          <p className="text-[11px] font-mono uppercase tracking-widest text-white/40">
            Milestone 01 · Prompt &amp; Direction
          </p>
          <h2 className="text-xl sm:text-2xl font-medium tracking-tight text-white">
            What do you want to write?
          </h2>
          <p className="text-xs sm:text-sm text-white/50">
            Paste an essay prompt, topic, or rough idea. You write every word;
            your coach helps you brainstorm angles, structure beats, and polish
            drafts.
          </p>
        </div>

        {/* Category Selector */}
        <div className="space-y-2">
          <label className="text-[11px] font-medium uppercase tracking-wider text-white/45">
            Format
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {(Object.keys(PROWRITE_CATEGORY_META) as ProWriteCategory[]).map(
              (cat) => {
                const meta = PROWRITE_CATEGORY_META[cat];
                const active = doc.category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() =>
                      onUpdateDoc((prev) => ({
                        ...prev,
                        category: cat,
                        targetWordCount:
                          prev.targetWordCount ?? meta.defaultWords ?? null,
                      }))
                    }
                    className={`text-left rounded-2xl border p-3 transition-all ${
                      active
                        ? "border-white/30 bg-white/[0.09] text-white"
                        : "border-white/[0.07] bg-white/[0.02] text-white/65 hover:text-white hover:bg-white/[0.05]"
                    }`}
                  >
                    <div className="text-xs font-semibold">{meta.label}</div>
                    <div className="text-[11px] text-white/45 mt-0.5 line-clamp-1">
                      {meta.hint}
                    </div>
                  </button>
                );
              }
            )}
          </div>
        </div>

        {/* Prompt Textarea */}
        <div className="space-y-2">
          <label
            htmlFor="prowrite-prompt-input"
            className="text-[11px] font-medium uppercase tracking-wider text-white/45"
          >
            Prompt or Topic
          </label>
          <textarea
            id="prowrite-prompt-input"
            rows={4}
            value={doc.promptText}
            onChange={(e) =>
              onUpdateDoc((prev) => ({
                ...prev,
                promptText: e.target.value,
                updatedAt: new Date().toISOString(),
              }))
            }
            placeholder='e.g. "The Stanford community is deeply curious and driven to learn in and out of the classroom. Reflect on an idea or experience that makes you genuinely excited about learning." (250 words)'
            className="w-full rounded-2xl border border-white/[0.10] bg-black/40 p-4 text-sm text-white placeholder:text-white/30 focus:outline-none focus:border-white/25 leading-relaxed resize-y"
          />
        </div>

        {/* Optional Target Word Count */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label
              htmlFor="prowrite-word-target"
              className="text-[11px] font-medium uppercase tracking-wider text-white/45"
            >
              Target Word Limit (Optional)
            </label>
            {doc.targetWordCount && (
              <button
                type="button"
                onClick={() =>
                  onUpdateDoc((prev) => ({ ...prev, targetWordCount: null }))
                }
                className="text-[11px] text-white/40 hover:text-white"
              >
                Clear limit
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {WORD_PRESETS.map((w) => (
              <button
                key={w}
                type="button"
                onClick={() =>
                  onUpdateDoc((prev) => ({ ...prev, targetWordCount: w }))
                }
                className={`rounded-full border px-3 py-1 text-xs font-mono transition-colors ${
                  doc.targetWordCount === w
                    ? "border-white/35 bg-white text-black font-semibold"
                    : "border-white/[0.08] bg-white/[0.03] text-white/60 hover:text-white"
                }`}
              >
                {w}w
              </button>
            ))}
            <input
              id="prowrite-word-target"
              type="number"
              min={20}
              max={20000}
              value={doc.targetWordCount || ""}
              onChange={(e) => {
                const n = parseInt(e.target.value, 10);
                onUpdateDoc((prev) => ({
                  ...prev,
                  targetWordCount: Number.isFinite(n) && n > 0 ? n : null,
                }));
              }}
              placeholder="Custom…"
              className="w-24 rounded-full border border-white/[0.09] bg-black/40 px-3 py-1 text-xs font-mono text-white placeholder:text-white/30 focus:outline-none focus:border-white/25"
            />
          </div>
        </div>

        {/* Launch Actions */}
        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07]">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (doc.sections.length === 0) addBlankSection();
                onNavigateStage("drafting");
              }}
              className="text-xs text-white/50 hover:text-white transition-colors"
            >
              Start writing freehand →
            </button>
            <span className="text-white/20">·</span>
            <button
              type="button"
              onClick={() => {
                onNavigateStage("revising");
              }}
              className="text-xs text-primary hover:text-highlight font-medium transition-colors"
            >
              Paste existing draft to highlight &amp; line-edit →
            </button>
          </div>

          <button
            type="button"
            disabled={!doc.promptText.trim() || isCoachLoading}
            onClick={() => {
              onNavigateStage("ideation");
              onCoachAction(
                `Here is my writing prompt: "${doc.promptText.trim()}". Propose 3 distinct, non-cliché angles I could write about using idea cards, and ask me 1–2 sharp questions about my own experiences so we pick the most authentic story.`,
                "kickoff_ideation"
              );
            }}
            className="inline-flex items-center gap-2 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-30 px-6 py-2.5 text-xs sm:text-sm font-semibold transition-all"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Start Ideation with Coach</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // STAGE 2: IDEATION BOARD
  // ===========================================================================
  if (doc.stage === "ideation") {
    const visibleIdeas = doc.ideas.filter((i) => i.status !== "rejected");
    const selectedCount = visibleIdeas.filter(
      (i) => i.status === "selected"
    ).length;

    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-white/45">
              <Lightbulb className="w-3.5 h-3.5 text-primary" />
              <span>Milestone 02 · Ideation &amp; Angles</span>
            </div>
            <h2 className="text-lg sm:text-xl font-medium text-white">
              Shape the ideas you want to hit
            </h2>
            <p className="text-xs text-white/50 max-w-xl">
              Select or edit the angles that feel genuinely like you, jot down
              specific personal memories, or tell your Coach on the right to
              pivot in a totally different direction.
            </p>
          </div>

          <button
            type="button"
            onClick={addBlankIdea}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3 py-1.5 text-xs font-medium text-white/85 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add my own angle</span>
          </button>
        </div>

        {/* Prompt Banner */}
        {doc.promptText && (
          <div className="rounded-2xl border border-white/[0.06] bg-white/[0.02] px-4 py-2.5 text-xs text-white/60 leading-relaxed">
            <span className="font-semibold text-white/80 mr-1.5">Prompt:</span>
            {doc.promptText}
          </div>
        )}

        {/* Idea Cards */}
        {visibleIdeas.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 py-10 px-4 text-center space-y-3">
            <p className="text-xs text-white/55">
              {isCoachLoading
                ? "Your coach is brainstorming initial story angles…"
                : "No angles on the board yet."}
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={isCoachLoading}
                onClick={() =>
                  onCoachAction(
                    "Propose 3 fresh, authentic angles for my prompt and add them as idea cards."
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-1.5 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-40"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Brainstorm 3 Angles</span>
              </button>
              <button
                type="button"
                onClick={addBlankIdea}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-4 py-1.5 text-xs text-white/80 hover:bg-white/[0.06]"
              >
                <span>Write my own</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3">
            {visibleIdeas.map((idea) => {
              const isSelected = idea.status === "selected";
              return (
                <div
                  key={idea.id}
                  className={`rounded-2xl border p-4 space-y-2.5 transition-all ${
                    isSelected
                      ? "border-emerald-400/40 bg-emerald-500/[0.06]"
                      : "border-white/[0.08] bg-white/[0.02] hover:border-white/15"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        updateIdea(idea.id, {
                          status: isSelected ? "proposed" : "selected",
                        })
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                        isSelected
                          ? "bg-emerald-400/20 text-emerald-200 border border-emerald-400/35"
                          : "bg-white/[0.06] text-white/60 hover:text-white"
                      }`}
                    >
                      {isSelected ? (
                        <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                      ) : (
                        <Circle className="w-3 h-3" />
                      )}
                      <span>{isSelected ? "Selected Angle" : "Select Angle"}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => updateIdea(idea.id, { status: "rejected" })}
                      title="Dismiss this angle"
                      className="rounded-lg p-1 text-white/35 hover:text-rose-400 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <input
                    type="text"
                    value={idea.title}
                    onChange={(e) =>
                      updateIdea(idea.id, { title: e.target.value })
                    }
                    placeholder="Angle title…"
                    className="w-full bg-transparent text-sm font-semibold text-white placeholder:text-white/30 focus:outline-none"
                  />

                  <textarea
                    rows={2}
                    value={idea.angle}
                    onChange={(e) =>
                      updateIdea(idea.id, { angle: e.target.value })
                    }
                    placeholder="Core direction / argument / story arc…"
                    className="w-full bg-black/25 rounded-xl border border-white/[0.06] px-3 py-2 text-xs text-white/85 placeholder:text-white/30 focus:outline-none focus:border-white/20 resize-none leading-relaxed"
                  />

                  <input
                    type="text"
                    value={idea.personalHook}
                    onChange={(e) =>
                      updateIdea(idea.id, { personalHook: e.target.value })
                    }
                    placeholder="Your specific memory, scene, or evidence to anchor this…"
                    className="w-full bg-black/25 rounded-xl border border-white/[0.06] px-3 py-1.5 text-[11.5px] text-white/75 placeholder:text-white/30 focus:outline-none focus:border-white/20"
                  />
                </div>
              );
            })}
          </div>
        )}

        {/* Advance to Outline */}
        <div className="pt-3 border-t border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-white/45">
            {selectedCount > 0
              ? `${selectedCount} angle${selectedCount === 1 ? "" : "s"} locked in`
              : "Tip: Select at least 1 angle (or move ahead with all visible ideas)"}
          </span>

          <button
            type="button"
            disabled={isCoachLoading}
            onClick={() => {
              onNavigateStage("outline");
              if (doc.sections.length === 0) {
                onCoachAction(
                  "Build a clean section-by-section outline from my chosen ideas using set_outline, with specific talking-point beats (questions & details to hit, NOT pre-written prose) and realistic word budgets per section.",
                  "generate_outline"
                );
              }
            }}
            className="inline-flex items-center gap-2 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-40 px-5 py-2 text-xs font-semibold transition-all"
          >
            <span>Generate Section Outline</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // STAGE 3: INTERACTIVE OUTLINE BUILDER
  // ===========================================================================
  if (doc.stage === "outline") {
    const plannedWordsSum = doc.sections.reduce(
      (sum, s) => sum + (s.targetWords || 0),
      0
    );

    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 sm:p-8 space-y-6 shadow-2xl">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-white/45">
              <ListChecks className="w-3.5 h-3.5 text-primary" />
              <span>Milestone 03 · Structural Outline</span>
            </div>
            <h2 className="text-lg sm:text-xl font-medium text-white">
              Your section-by-section roadmap
            </h2>
            <p className="text-xs text-white/50 max-w-xl">
              Tweak section titles, reorder beats, or adjust word budgets before
              you start writing portion by portion.
            </p>
          </div>

          <div className="flex items-center gap-2">
            {plannedWordsSum > 0 && (
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-mono text-white/65">
                Planned: ~{plannedWordsSum}w
                {doc.targetWordCount ? ` / ${doc.targetWordCount}w` : ""}
              </span>
            )}
            <button
              type="button"
              onClick={addBlankSection}
              className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3 py-1.5 text-xs font-medium text-white/85 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Section</span>
            </button>
          </div>
        </div>

        {doc.sections.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/12 py-12 text-center space-y-3">
            <p className="text-xs text-white/55">
              {isCoachLoading
                ? "Architecting your section-by-section outline…"
                : "No outline sections yet."}
            </p>
            <button
              type="button"
              disabled={isCoachLoading}
              onClick={() =>
                onCoachAction(
                  "Create a 4-section outline using set_outline with clear goals, talking-point beats, and word budgets."
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full bg-white text-black px-4 py-1.5 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-40"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Generate Outline with Coach</span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {doc.sections.map((sec, idx) => (
              <div
                key={sec.id}
                className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/[0.08] font-mono text-[10.5px] text-white/75">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={sec.title}
                      onChange={(e) =>
                        updateSection(sec.id, { title: e.target.value })
                      }
                      className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-white focus:outline-none"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      type="number"
                      min={10}
                      max={5000}
                      value={sec.targetWords || ""}
                      onChange={(e) => {
                        const n = parseInt(e.target.value, 10);
                        updateSection(sec.id, {
                          targetWords: Number.isFinite(n) && n > 0 ? n : undefined,
                        });
                      }}
                      placeholder="~words"
                      className="w-16 rounded-lg border border-white/10 bg-black/35 px-2 py-0.5 text-[11px] font-mono text-white/80 placeholder:text-white/30 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveSection(idx, -1)}
                      className="p-1 text-white/40 hover:text-white disabled:opacity-20"
                      title="Move up"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === doc.sections.length - 1}
                      onClick={() => moveSection(idx, 1)}
                      className="p-1 text-white/40 hover:text-white disabled:opacity-20"
                      title="Move down"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    {!sec.content.trim() && doc.sections.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateDoc((prev) => ({
                            ...prev,
                            sections: prev.sections.filter(
                              (s) => s.id !== sec.id
                            ),
                          }))
                        }
                        className="p-1 text-white/35 hover:text-rose-400"
                        title="Remove empty section"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <input
                  type="text"
                  value={sec.goal}
                  onChange={(e) =>
                    updateSection(sec.id, { goal: e.target.value })
                  }
                  placeholder="Section purpose (what this portion accomplishes)…"
                  className="w-full rounded-xl border border-white/[0.06] bg-black/25 px-3 py-1.5 text-xs text-white/80 placeholder:text-white/30 focus:outline-none focus:border-white/20"
                />

                {/* Editable Beats */}
                <div className="space-y-1.5 pl-1">
                  {sec.beats.map((beat, bIdx) => (
                    <div
                      key={`${sec.id}-b-${bIdx}`}
                      className="flex items-center gap-2 group"
                    >
                      <span className="text-white/35 text-xs">•</span>
                      <input
                        type="text"
                        value={beat}
                        onChange={(e) => {
                          const nextBeats = [...sec.beats];
                          nextBeats[bIdx] = e.target.value;
                          updateSection(sec.id, { beats: nextBeats });
                        }}
                        className="flex-1 bg-transparent text-xs text-white/75 focus:text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateSection(sec.id, {
                            beats: sec.beats.filter((_, i) => i !== bIdx),
                          })
                        }
                        className="opacity-0 group-hover:opacity-100 text-white/30 hover:text-rose-400 transition-opacity"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  ))}

                  <div className="flex items-center gap-2 pt-0.5">
                    <Plus className="w-3 h-3 text-white/30" />
                    <input
                      type="text"
                      value={newBeatDrafts[sec.id] || ""}
                      onChange={(e) =>
                        setNewBeatDrafts((prev) => ({
                          ...prev,
                          [sec.id]: e.target.value,
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const val = (newBeatDrafts[sec.id] || "").trim();
                          if (!val) return;
                          updateSection(sec.id, { beats: [...sec.beats, val] });
                          setNewBeatDrafts((prev) => ({
                            ...prev,
                            [sec.id]: "",
                          }));
                        }
                      }}
                      placeholder="Add talking-point beat & press Enter…"
                      className="flex-1 bg-transparent text-[11.5px] text-white/60 placeholder:text-white/25 focus:text-white focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="pt-3 border-t border-white/[0.07] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onNavigateStage("ideation")}
            className="text-xs text-white/45 hover:text-white transition-colors"
          >
            ← Back to Ideation
          </button>

          <button
            type="button"
            disabled={doc.sections.length === 0}
            onClick={() => {
              onUpdateDoc((prev) => ({
                ...prev,
                activeSectionId: prev.sections[0]?.id || null,
              }));
              onNavigateStage("drafting");
            }}
            className="inline-flex items-center gap-2 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-30 px-5 py-2 text-xs font-semibold transition-all"
          >
            <span>Start Portion-by-Portion Writing</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // STAGE 4: GUIDED PORTION-BY-PORTION WRITING STUDIO
  // ===========================================================================
  if (doc.stage === "drafting") {
    const secWords = countWords(activeSection?.content || "");
    const completedSectionsCount = doc.sections.filter(
      (s) => s.status === "done" || countWords(s.content) >= 15
    ).length;

    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-5 sm:p-8 space-y-5 shadow-2xl">
        {/* Top Section Stepper Strip + Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
            {doc.sections.map((sec, idx) => {
              const isCurrent = activeSection?.id === sec.id;
              const w = countWords(sec.content);
              const isDone = sec.status === "done" || (w > 0 && !isCurrent);
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    setDraftingFullPeek(false);
                    onUpdateDoc((prev) => ({
                      ...prev,
                      activeSectionId: sec.id,
                    }));
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium whitespace-nowrap transition-all ${
                    isCurrent && !draftingFullPeek
                      ? "border-white/35 bg-white text-black font-semibold"
                      : isDone
                      ? "border-emerald-400/30 bg-emerald-500/[0.08] text-emerald-200"
                      : "border-white/[0.08] bg-white/[0.03] text-white/55 hover:text-white"
                  }`}
                >
                  {isDone && !isCurrent ? (
                    <Check className="w-3 h-3 text-emerald-400" />
                  ) : (
                    <span className="font-mono text-[10px] opacity-70">
                      {idx + 1}.
                    </span>
                  )}
                  <span className="max-w-[140px] truncate">{sec.title}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setDraftingFullPeek((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                draftingFullPeek
                  ? "border-primary/40 bg-primary/15 text-highlight"
                  : "border-white/10 bg-white/[0.03] text-white/55 hover:text-white"
              }`}
              title="Preview all written portions stitched together"
            >
              <Eye className="w-3 h-3" />
              <span>{draftingFullPeek ? "Back to Section" : "Full Peek"}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateDoc((prev) => ({ ...prev, serifFont: !prev.serifFont }))
              }
              className="rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] p-1.5 text-white/55 hover:text-white transition-colors"
              title="Toggle editorial serif / clean sans typography"
            >
              <Type className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {draftingFullPeek ? (
          /* Stitched Full Read-Through Preview */
          <div className="space-y-4 py-2">
            <div className="flex items-center justify-between text-xs text-white/45">
              <span>
                Assembled Read-Through ({completedSectionsCount}/
                {doc.sections.length} portions drafted)
              </span>
              <span className="font-mono">{totalWords} words total</span>
            </div>
            <div
              className={`rounded-2xl border border-white/[0.07] bg-black/30 p-6 space-y-5 text-[15px] text-zinc-100 leading-[1.8] whitespace-pre-wrap ${
                doc.serifFont ? "font-serif" : "font-sans"
              }`}
            >
              {assembleProWriteSectionsText(doc.sections) || (
                <span className="text-white/30 italic">
                  No sections written yet — click a section pill above to start
                  writing.
                </span>
              )}
            </div>
          </div>
        ) : activeSection ? (
          /* Active Portion Focused Studio */
          <div className="space-y-4">
            {/* Blueprint Guide Card */}
            <div className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-white">
                  {activeSectionIdx + 1}. {activeSection.title}
                </div>
                <span
                  className={`font-mono text-xs ${
                    activeSection.targetWords &&
                    secWords > activeSection.targetWords * 1.15
                      ? "text-amber-300"
                      : "text-white/55"
                  }`}
                >
                  {secWords}
                  {activeSection.targetWords
                    ? ` / ~${activeSection.targetWords} words`
                    : " words"}
                </span>
              </div>

              {activeSection.goal && (
                <p className="text-xs text-white/55">{activeSection.goal}</p>
              )}

              {activeSection.beats.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {activeSection.beats.map((beat, bIdx) => {
                    const checked = (
                      activeSection.completedBeats || []
                    ).includes(bIdx);
                    return (
                      <button
                        key={`${activeSection.id}-chk-${bIdx}`}
                        type="button"
                        onClick={() => {
                          const cur = activeSection.completedBeats || [];
                          const next = cur.includes(bIdx)
                            ? cur.filter((x) => x !== bIdx)
                            : [...cur, bIdx];
                          updateSection(activeSection.id, {
                            completedBeats: next,
                          });
                        }}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 text-[11px] text-left transition-colors ${
                          checked
                            ? "border-emerald-400/30 bg-emerald-500/[0.08] text-emerald-200 line-through opacity-75"
                            : "border-white/[0.08] bg-black/30 text-white/75 hover:border-white/20"
                        }`}
                      >
                        {checked ? (
                          <CheckCircle2 className="w-3 h-3 text-emerald-400 shrink-0" />
                        ) : (
                          <Circle className="w-3 h-3 text-white/35 shrink-0" />
                        )}
                        <span>{beat}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeSection.coachFeedback && (
                <div className="rounded-xl border border-primary/25 bg-primary/[0.06] px-3 py-2 text-xs text-zinc-200">
                  <span className="font-semibold text-highlight mr-1.5">
                    Coach Note:
                  </span>
                  {activeSection.coachFeedback}
                </div>
              )}
            </div>

            {/* Interactive Annotated Manuscript Pad (Highlights + Selection Toolbar + X-Ray) */}
            <ProWriteAnnotatedEditor
              value={activeSection.content}
              onChange={(nextVal) =>
                updateSection(activeSection.id, {
                  content: nextVal,
                  status: nextVal.trim() ? "writing" : "todo",
                })
              }
              annotations={doc.annotations || []}
              onChangeAnnotations={(nextAnns) =>
                onUpdateDoc((prev) => ({
                  ...prev,
                  annotations: nextAnns,
                  updatedAt: new Date().toISOString(),
                }))
              }
              placeholder={`Write "${activeSection.title}" in your own words… (highlight any phrase for instant tightening/replacements, or click "Annotate Draft")`}
              serifFont={doc.serifFont}
              promptText={doc.promptText}
              targetWordCount={activeSection.targetWords || doc.targetWordCount}
              personalMemoryText={personalMemoryText}
              workspaceConfig={workspaceConfig}
              effectiveApiKey={effectiveApiKey}
              minHeightClass="min-h-[280px]"
              onShowToast={onShowToast}
            />

            {/* Bottom Section Progression Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isCoachLoading}
                  onClick={() =>
                    onCoachAction(
                      activeSection.content.trim()
                        ? `Review my draft for "${activeSection.title}" — tell me what feels authentic and 1–2 spots I can sharpen (do not rewrite it for me).`
                        : `I'm staring at a blank page for "${activeSection.title}". Ask me 1 vivid question or give me a structural opening nudge without writing the sentences for me.`,
                      "section_feedback"
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3.5 py-1.5 text-xs font-medium text-white/80 transition-colors"
                >
                  <MessageSquarePlus className="w-3.5 h-3.5 text-primary" />
                  <span>
                    {activeSection.content.trim()
                      ? "Coach check this portion"
                      : "Help me get unstuck"}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                {activeSectionIdx < doc.sections.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => {
                      const nextSec = doc.sections[activeSectionIdx + 1];
                      updateSection(activeSection.id, {
                        status: activeSection.content.trim() ? "done" : "todo",
                      });
                      if (nextSec) {
                        onUpdateDoc((prev) => ({
                          ...prev,
                          activeSectionId: nextSec.id,
                        }));
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white text-black hover:bg-zinc-200 px-4 py-2 text-xs font-semibold transition-colors"
                  >
                    <span>Done · Next Portion</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => {
                    if (activeSection.content.trim()) {
                      updateSection(activeSection.id, { status: "done" });
                    }
                    handleEnterRevising();
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold transition-colors ${
                    activeSectionIdx === doc.sections.length - 1
                      ? "bg-white text-black hover:bg-zinc-200"
                      : "border border-white/15 bg-white/[0.05] text-white hover:bg-white/[0.10]"
                  }`}
                >
                  <span>Assemble Full Draft 1</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  // ===========================================================================
  // STAGE 5: MULTI-DRAFT REVISION & POLISH STUDIO
  // ===========================================================================
  if (doc.stage === "revising") {
    const compareSnap =
      doc.drafts.find((d) => d.id === compareDraftId) || null;

    return (
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-5 sm:p-8 space-y-5 shadow-2xl">
        {/* Drafts Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-white/[0.07]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[11px] font-mono uppercase tracking-wider text-white/45 mr-1">
              <Layers className="w-3.5 h-3.5 text-primary" />
              <span>Drafts:</span>
            </span>

            {doc.drafts.map((d) => {
              const isComparing = compareDraftId === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  onClick={() =>
                    setCompareDraftId((cur) => (cur === d.id ? null : d.id))
                  }
                  title="Click to compare side-by-side with your live draft"
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    isComparing
                      ? "border-primary/45 bg-primary/15 text-highlight"
                      : "border-white/10 bg-white/[0.03] text-white/65 hover:text-white"
                  }`}
                >
                  <Columns className="w-2.5 h-2.5" />
                  <span>{d.label}</span>
                  <span className="font-mono text-[10px] opacity-60">
                    {d.wordCount}w
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() =>
                handleSaveDraftSnapshot(`Draft ${doc.drafts.length + 1}`)
              }
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.05] hover:bg-white/[0.12] px-3 py-1 text-[11px] font-medium text-white transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>Snapshot Draft {doc.drafts.length + 1}</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              onUpdateDoc((prev) => ({ ...prev, serifFont: !prev.serifFont }))
            }
            className="rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] p-1.5 text-white/55 hover:text-white"
            title="Toggle Serif / Sans"
          >
            <Type className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Targeted Coach Critique Bar */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            {
              label: "Voice & Authenticity",
              prompt:
                "Critique my full draft for authentic human voice — tell me which lines hit hardest and which feel generic or stiff.",
            },
            {
              label: "Cliché Check",
              prompt:
                "Scan my draft for clichés, overused admissions/essay tropes, or weak verbs, and tell me where to replace them with concrete details.",
            },
            {
              label: "Trim Word Count",
              prompt: `Help me tighten this draft${
                doc.targetWordCount
                  ? ` toward my ${doc.targetWordCount}-word target`
                  : ""
              } — point out throat-clearing or redundant phrases I can cut.`,
            },
            {
              label: "Check Transitions",
              prompt:
                "Evaluate how smoothly each paragraph transitions into the next and whether my ending earns the opening.",
            },
          ].map((tool) => (
            <button
              key={tool.label}
              type="button"
              disabled={isCoachLoading}
              onClick={() => onCoachAction(tool.prompt, "revision_audit")}
              className="rounded-full border border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.08] px-3 py-1 text-[11px] text-white/70 hover:text-white transition-colors"
            >
              {tool.label}
            </button>
          ))}
        </div>

        {/* Editor (Single or Side-by-Side Draft Comparison) */}
        <div
          className={`grid gap-4 ${
            compareSnap ? "grid-cols-1 xl:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {compareSnap && (
            <div className="rounded-2xl border border-white/[0.08] bg-black/25 p-4 space-y-2 flex flex-col">
              <div className="flex items-center justify-between text-[11px] text-white/45 border-b border-white/[0.06] pb-2">
                <span className="font-semibold text-white/75">
                  Comparing: {compareSnap.label} ({compareSnap.wordCount}w)
                </span>
                <button
                  type="button"
                  onClick={() => setCompareDraftId(null)}
                  className="hover:text-white"
                >
                  Close compare
                </button>
              </div>
              <div
                className={`flex-1 text-sm text-white/60 leading-[1.8] whitespace-pre-wrap overflow-y-auto max-h-[420px] ${
                  doc.serifFont ? "font-serif" : "font-sans"
                }`}
              >
                {compareSnap.fullText}
              </div>
            </div>
          )}

          <ProWriteAnnotatedEditor
            value={fullText}
            onChange={(nextVal) =>
              onUpdateDoc((prev) => ({
                ...prev,
                fullDraftOverride: nextVal,
                updatedAt: new Date().toISOString(),
              }))
            }
            annotations={doc.annotations || []}
            onChangeAnnotations={(nextAnns) =>
              onUpdateDoc((prev) => ({
                ...prev,
                annotations: nextAnns,
                updatedAt: new Date().toISOString(),
              }))
            }
            placeholder="Paste or refine your full draft here — click 'Annotate Draft' above or select any phrase for surgical tightening, diagnosis, and replacements…"
            serifFont={doc.serifFont}
            promptText={doc.promptText}
            targetWordCount={doc.targetWordCount}
            personalMemoryText={personalMemoryText}
            workspaceConfig={workspaceConfig}
            effectiveApiKey={effectiveApiKey}
            minHeightClass="min-h-[380px]"
            onShowToast={onShowToast}
          />
        </div>

        <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07]">
          <span className="text-xs font-mono text-white/45">
            {totalWords} words · {totalChars} chars · ~{readMinutes} min read
          </span>

          <button
            type="button"
            onClick={() => {
              handleSaveDraftSnapshot(`Final Draft`);
              onNavigateStage("final");
            }}
            className="inline-flex items-center gap-2 rounded-full bg-white text-black hover:bg-zinc-200 px-5 py-2 text-xs font-semibold transition-all"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Mark Final &amp; Export</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // ===========================================================================
  // STAGE 6: FINAL MANUSCRIPT & OBSIDIAN EXPORT
  // ===========================================================================
  return (
    <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl p-6 sm:p-9 space-y-6 shadow-2xl">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/[0.07]">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-widest text-emerald-300/90">
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Final Human-Written Piece</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold text-white">
            {doc.title || "Untitled Writing"}
          </h2>
          <p className="text-xs font-mono text-white/45">
            {totalWords} words
            {doc.targetWordCount ? ` / ${doc.targetWordCount} target` : ""} ·{" "}
            {totalChars} characters · {doc.drafts.length || 1} draft{" "}
            {(doc.drafts.length || 1) === 1 ? "iteration" : "iterations"}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateStage("revising")}
          className="rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3.5 py-1.5 text-xs font-medium text-white/80 transition-colors"
        >
          ← Edit in Revision Studio
        </button>
      </div>

      {/* Clean Editorial Manuscript */}
      <article
        className={`rounded-2xl border border-white/[0.07] bg-black/30 p-6 sm:p-8 text-[15.5px] text-zinc-100 leading-[1.9] whitespace-pre-wrap selection:bg-white selection:text-black ${
          doc.serifFont ? "font-serif" : "font-sans"
        }`}
      >
        {fullText.trim() || (
          <span className="text-white/35 italic">
            Your manuscript is currently empty — return to Drafting or Revision
            to write.
          </span>
        )}
      </article>

      {/* Export & Obsidian Upload Bar */}
      <div className="space-y-3 pt-2 border-t border-white/[0.07]">
        {vaultConfigOpen && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={doc.obsidianVault || ""}
              onChange={(e) =>
                onUpdateDoc((prev) => ({
                  ...prev,
                  obsidianVault: e.target.value,
                }))
              }
              placeholder="Target Obsidian Vault name (optional — blank opens default vault)"
              className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-violet-400/50"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleSendToObsidian}
            className="inline-flex items-center gap-1.5 rounded-full bg-violet-500 hover:bg-violet-400 px-4 py-2 text-xs font-semibold text-white transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Send to Obsidian</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyPlain()}
            className="inline-flex items-center gap-1.5 rounded-full bg-white text-black hover:bg-zinc-200 px-4 py-2 text-xs font-semibold transition-colors"
          >
            {copiedMode === "plain" ? (
              <Check className="w-3.5 h-3.5 text-emerald-600" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>
              {copiedMode === "plain" ? "Copied Text" : "Copy Plain Text"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyObsidianMd()}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3.5 py-2 text-xs font-medium text-white/85 transition-colors"
          >
            {copiedMode === "md" ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
            <span>Copy Markdown</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadMd}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3.5 py-2 text-xs font-medium text-white/85 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download .md</span>
          </button>

          <button
            type="button"
            onClick={() => setVaultConfigOpen((v) => !v)}
            className="ml-auto text-[11px] text-white/40 hover:text-white/75 transition-colors"
          >
            {doc.obsidianVault?.trim()
              ? `Vault: "${doc.obsidianVault.trim()}"`
              : "Set Obsidian vault…"}
          </button>
        </div>
      </div>
    </div>
  );
};

"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  ProWriteCoachMessage,
  ProWriteProposedEdit,
  ProWriteStage,
} from "@/types/prowrite";
import { StudyMarkdown } from "@/components/study/StudyMarkdown";
import { KiteLogoMark } from "@/components/ui/KiteBrand";
import {
  ArrowUp,
  Check,
  Feather,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";

interface ProWriteCoachPanelProps {
  stage: ProWriteStage;
  messages: ProWriteCoachMessage[];
  quickReplies: string[];
  isLoading: boolean;
  canUndo: boolean;
  hasApiKey: boolean;
  onSendMessage: (text: string, intentHint?: string) => void;
  onApplyProposedEdit: (messageId: string, edit: ProWriteProposedEdit) => void;
  onUndoLastCoachAction: () => void;
  onOpenApiKeySetup: () => void;
  onClose?: () => void;
}

const STAGE_DEFAULT_CHIPS: Record<ProWriteStage, string[]> = {
  setup: [
    "Help me unpack what this prompt is really testing",
    "Suggest 3 non-cliché angles I could explore",
  ],
  ideation: [
    "Ask me questions to dig up a stronger personal story",
    "Which of my ideas stands out most and why?",
    "Give me 2 fresher, less common angles",
  ],
  outline: [
    "Rebalance word budgets across sections",
    "Make the opening hook beat more vivid",
    "Does this section order flow naturally?",
  ],
  drafting: [
    "Draft 2 strong opening sentences for this section",
    "Give me 'replace X with Y' edits on what I wrote",
    "Draft a smooth transition sentence into the next section",
  ],
  revising: [
    "Give me 'replace X with Y' rewrites for my weakest lines",
    "Trim redundant phrasing to hit my word limit",
    "Rewrite my ending sentence so it lands harder",
  ],
  final: [
    "Any final sentence-level replacements before I export?",
    "Give me one final gut-check on voice & impact",
  ],
};

export const ProWriteCoachPanel: React.FC<ProWriteCoachPanelProps> = ({
  stage,
  messages,
  quickReplies,
  isLoading,
  canUndo,
  hasApiKey,
  onSendMessage,
  onApplyProposedEdit,
  onUndoLastCoachAction,
  onOpenApiKeySetup,
  onClose,
}) => {
  const [draft, setDraft] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, isLoading]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  const handleSubmit = () => {
    const clean = draft.trim();
    if (!clean || isLoading) return;
    setDraft("");
    onSendMessage(clean);
  };

  const activeChips =
    quickReplies.length > 0
      ? quickReplies
      : STAGE_DEFAULT_CHIPS[stage] || STAGE_DEFAULT_CHIPS.ideation;

  return (
    <aside className="w-full lg:w-[360px] xl:w-[395px] shrink-0 lg:sticky lg:top-4 self-start rounded-3xl border border-white/[0.09] bg-[#0b0d12]/90 backdrop-blur-2xl flex flex-col h-[calc(100vh-10.5rem)] min-h-[500px] max-h-[780px] overflow-hidden shadow-2xl">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white shrink-0">
            <Feather className="w-3.5 h-3.5 text-primary" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              Writing Coach &amp; Editor
            </div>
            <div className="inline-flex items-center gap-1 text-[10px] text-emerald-300/80">
              <Wand2 className="w-2.5 h-2.5" />
              <span>1-click edits &amp; sentence drafts · Your voice</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1">
          {canUndo && (
            <button
              type="button"
              onClick={onUndoLastCoachAction}
              title="Undo last coach canvas update"
              className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] hover:bg-white/[0.12] px-2.5 py-1 text-[10.5px] font-medium text-white/80 transition-colors"
            >
              <RotateCcw className="w-2.5 h-2.5" />
              <span>Undo</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              title="Hide coach panel"
              className="rounded-full p-1 text-white/45 hover:text-white hover:bg-white/[0.08] transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Messages Stream */}
      <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-4">
        {!hasApiKey && (
          <div className="rounded-2xl border border-amber-400/25 bg-amber-500/[0.08] p-3 text-xs text-amber-100 space-y-2">
            <p className="leading-relaxed">
              Connect a Gemini or NVIDIA NIM API key to brainstorm, outline, and
              get live coaching feedback (you can still write &amp; export offline).
            </p>
            <button
              type="button"
              onClick={onOpenApiKeySetup}
              className="rounded-full bg-white text-black px-3 py-1 text-[11px] font-semibold hover:bg-zinc-200 transition-colors"
            >
              Configure API Key
            </button>
          </div>
        )}

        {messages.length === 0 ? (
          <div className="py-8 text-center space-y-2.5 px-2">
            <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-2xl border border-white/12 bg-white/[0.04] text-white/80">
              <KiteLogoMark className="w-4 h-4" />
            </div>
            <p className="text-xs font-medium text-white/85">
              Your side-by-side editorial coach
            </p>
            <p className="text-[11.5px] text-white/45 leading-relaxed">
              Ask for angles, outline beats, drafted hooks/transitions, or
              &ldquo;replace X with Y&rdquo; sentence edits you can apply in 1 click.
            </p>
          </div>
        ) : (
          messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-white/[0.09] bg-white/[0.07] px-3.5 py-2 text-xs text-white leading-relaxed">
                  {m.content}
                </div>
              </div>
            ) : (
              <div key={m.id} className="flex items-start gap-2.5">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-white">
                  <KiteLogoMark className="w-3 h-3" />
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  {m.appliedActions && m.appliedActions.length > 0 && (
                    <div className="rounded-xl border border-primary/25 bg-primary/[0.07] px-2.5 py-1.5 space-y-0.5">
                      <div className="flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider text-highlight">
                        <Sparkles className="w-2.5 h-2.5 text-primary" />
                        <span>
                          {m.appliedActions.length} Workspace{" "}
                          {m.appliedActions.length === 1 ? "Update" : "Updates"}
                        </span>
                      </div>
                      {m.appliedActions.map((act, idx) => (
                        <div
                          key={`${m.id}-act-${idx}`}
                          className="text-[11px] text-white/85 truncate"
                        >
                          · {act}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="text-[12.5px] text-zinc-200 leading-relaxed [&_p]:my-1.5 [&_p]:text-[12.5px] [&_li]:text-[12.5px]">
                    <StudyMarkdown content={m.content} />
                  </div>

                  {/* Cursor-Style "Replace X with Y" / Drafted Sentence Cards */}
                  {m.proposedEdits && m.proposedEdits.length > 0 && (
                    <div className="space-y-2 pt-1">
                      {m.proposedEdits.map((ed) => (
                        <div
                          key={ed.id}
                          className="rounded-2xl border border-white/[0.11] bg-black/45 p-3 space-y-2"
                        >
                          {ed.targetQuote ? (
                            <div className="space-y-1 text-xs">
                              <div className="text-[10px] font-mono uppercase tracking-wider text-rose-300/80">
                                Replace:
                              </div>
                              <div className="rounded-lg bg-rose-500/[0.10] border border-rose-400/20 px-2.5 py-1.5 text-rose-100/80 line-through leading-relaxed">
                                {ed.targetQuote}
                              </div>
                            </div>
                          ) : (
                            <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300/80">
                              Drafted Sentence(s) to Insert:
                            </div>
                          )}

                          <div className="space-y-1 text-xs">
                            {ed.targetQuote && (
                              <div className="text-[10px] font-mono uppercase tracking-wider text-emerald-300/80">
                                With:
                              </div>
                            )}
                            <div className="rounded-lg bg-emerald-500/[0.10] border border-emerald-400/25 px-2.5 py-1.5 text-emerald-50 leading-relaxed">
                              {ed.replacement}
                            </div>
                          </div>

                          {ed.reason && (
                            <p className="text-[11px] text-white/50 leading-snug">
                              {ed.reason}
                            </p>
                          )}

                          <div className="flex justify-end pt-0.5">
                            <button
                              type="button"
                              disabled={ed.applied}
                              onClick={() => onApplyProposedEdit(m.id, ed)}
                              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold transition-colors ${
                                ed.applied
                                  ? "border border-emerald-400/30 bg-emerald-500/15 text-emerald-200"
                                  : "bg-white text-black hover:bg-zinc-200"
                              }`}
                            >
                              {ed.applied ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>Applied</span>
                                </>
                              ) : (
                                <span>
                                  {ed.targetQuote
                                    ? "Apply Replacement"
                                    : "Insert into Draft"}
                                </span>
                              )}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )
          )
        )}

        {isLoading && (
          <div className="flex items-center gap-2.5 py-1">
            <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/15 text-primary animate-pulse">
              <KiteLogoMark className="w-3 h-3" />
            </div>
            <span className="text-[11.5px] font-mono text-white/50">
              Reviewing your canvas…
            </span>
          </div>
        )}

        <div ref={endRef} />
      </div>

      {/* Quick Chips + Input Composer */}
      <div className="p-3 border-t border-white/[0.07] bg-black/25 space-y-2 shrink-0">
        {!isLoading && activeChips.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {activeChips.slice(0, 3).map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => onSendMessage(chip)}
                className="text-left rounded-full border border-white/[0.09] bg-white/[0.03] hover:bg-white/[0.09] hover:border-white/20 px-2.5 py-1 text-[10.5px] text-white/70 hover:text-white transition-colors truncate max-w-full"
              >
                {chip}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-end gap-2 rounded-2xl border border-white/[0.11] bg-[#13151c] pl-3 pr-2 py-2 focus-within:border-white/25 transition-colors">
          <textarea
            ref={textareaRef}
            rows={1}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Ask your writing coach…"
            className="flex-1 resize-none bg-transparent text-xs text-white placeholder:text-white/35 focus:outline-none leading-relaxed max-h-[120px]"
          />
          <button
            type="button"
            disabled={!draft.trim() || isLoading}
            onClick={handleSubmit}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-25 transition-all shrink-0"
            title="Send (Enter)"
          >
            <ArrowUp className="w-3.5 h-3.5 stroke-[2.5]" />
          </button>
        </div>
      </div>
    </aside>
  );
};

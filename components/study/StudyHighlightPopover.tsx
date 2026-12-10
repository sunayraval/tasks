"use client";

import React, { useRef, useState } from "react";
import {
  AIProvider,
  StudyFlashcard,
  WorkspaceConfig,
} from "@/types/taskit";
import type { StudyHighlightColor } from "@/types/study";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  Layers,
  Lightbulb,
  Loader2,
  MessageCircle,
  Plus,
  Send,
  Sparkles,
  X,
} from "lucide-react";

interface StudyHighlightPopoverProps {
  syllabusTitle: string;
  subtopicTitle?: string | null;
  subtopicId?: string | null;
  lessonContext?: string;
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onAddFlashcard?: (card: StudyFlashcard) => void;
  onSaveHighlight?: (quote: string, color: StudyHighlightColor) => void;
  children: React.ReactNode;
}

interface HighlightThreadTurn {
  role: "user" | "assistant";
  content: string;
}

export const StudyHighlightPopover: React.FC<StudyHighlightPopoverProps> = ({
  syllabusTitle,
  subtopicTitle,
  subtopicId,
  lessonContext,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onAddFlashcard,
  onSaveHighlight,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const followUpInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedText, setSelectedText] = useState<string>("");
  const [toolbarPos, setToolbarPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [followUpDraft, setFollowUpDraft] = useState("");
  const [resultBox, setResultBox] = useState<{
    snippet: string;
    mode: "simpler" | "analogy" | "flashcard" | "followup";
    explanation?: string;
    flashcard?: { front: string; back: string; hint?: string };
    saved?: boolean;
    savedFollowup?: boolean;
    thread: HighlightThreadTurn[];
  } | null>(null);

  const handleMouseUp = () => {
    if (typeof window === "undefined") return;
    const sel = window.getSelection();
    const raw = (sel?.toString() || "").trim();
    if (raw.length < 4 || raw.length > 500 || !sel || sel.rangeCount === 0) {
      setToolbarPos(null);
      return;
    }
    const container = containerRef.current;
    if (!container) return;
    const range = sel.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      setToolbarPos(null);
      return;
    }

    const rect = range.getBoundingClientRect();
    const hostRect = container.getBoundingClientRect();
    setSelectedText(raw);
    setToolbarPos({
      top: Math.max(4, rect.top - hostRect.top - 44),
      left: Math.min(
        Math.max(8, rect.left - hostRect.left),
        Math.max(8, hostRect.width - 370)
      ),
    });
  };

  const openFollowUpComposer = () => {
    if (!selectedText) return;
    const snippet = selectedText;
    setToolbarPos(null);
    setFollowUpDraft("");
    setResultBox({
      snippet,
      mode: "followup",
      thread: [],
    });
    setTimeout(() => followUpInputRef.current?.focus(), 40);
  };

  const runAction = async (action: "simpler" | "analogy" | "flashcard") => {
    if (!selectedText || loading) return;
    const snippet = selectedText;
    setToolbarPos(null);
    setLoading(true);
    setFollowUpDraft("");
    setResultBox({ snippet, mode: action, thread: [] });
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "highlight_action",
          selectedText: snippet,
          action,
          syllabusTitle,
          subtopicTitle: subtopicTitle || "",
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setResultBox({
          snippet,
          mode: action,
          explanation: data.error || "Could not process highlight.",
          thread: [],
        });
        return;
      }
      if (action === "flashcard" && data.flashcard) {
        setResultBox({
          snippet,
          mode: action,
          flashcard: data.flashcard,
          thread: [],
        });
      } else {
        setResultBox({
          snippet,
          mode: action,
          explanation: String(data.explanation || ""),
          thread: [],
        });
      }
    } catch {
      setResultBox({
        snippet,
        mode: action,
        explanation: "Network error explaining selection.",
        thread: [],
      });
    } finally {
      setLoading(false);
    }
  };

  const submitFollowUp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = followUpDraft.trim();
    if (!q || !resultBox || loading) return;

    const priorThread = resultBox.thread;
    const nextThread: HighlightThreadTurn[] = [
      ...priorThread,
      { role: "user", content: q },
    ];
    setFollowUpDraft("");
    setLoading(true);
    setResultBox((prev) => (prev ? { ...prev, thread: nextThread } : null));

    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "highlight_action",
          action: "followup",
          selectedText: resultBox.snippet,
          followUpQuestion: q,
          lessonContext: (lessonContext || "").slice(0, 1800),
          threadHistory: resultBox.explanation
            ? [
                { role: "assistant", content: resultBox.explanation },
                ...priorThread,
              ]
            : priorThread,
          syllabusTitle,
          subtopicTitle: subtopicTitle || "",
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      const answer = res.ok
        ? String(data.explanation || "No explanation returned.")
        : String(data.error || "Could not answer follow-up.");
      setResultBox((prev) =>
        prev
          ? {
              ...prev,
              thread: [...nextThread, { role: "assistant", content: answer }],
            }
          : null
      );
    } catch {
      setResultBox((prev) =>
        prev
          ? {
              ...prev,
              thread: [
                ...nextThread,
                {
                  role: "assistant",
                  content: "Network error answering your follow-up question.",
                },
              ],
            }
          : null
      );
    } finally {
      setLoading(false);
    }
  };

  const handleSaveCard = () => {
    if (!resultBox?.flashcard || !onAddFlashcard) return;
    onAddFlashcard({
      id: `fc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subtopicId: subtopicId || undefined,
      tag: subtopicTitle || syllabusTitle,
      front: resultBox.flashcard.front,
      back: resultBox.flashcard.back,
      hint: resultBox.flashcard.hint,
      box: 1,
      reviewCount: 0,
    });
    setResultBox((prev) => (prev ? { ...prev, saved: true } : null));
  };

  const handleSaveFollowUpAsFlashcard = () => {
    if (!resultBox || !onAddFlashcard || resultBox.thread.length < 2) return;
    const lastUser = [...resultBox.thread]
      .reverse()
      .find((t) => t.role === "user");
    const lastAssistant = [...resultBox.thread]
      .reverse()
      .find((t) => t.role === "assistant");
    if (!lastAssistant) return;
    onAddFlashcard({
      id: `fc-fu-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      subtopicId: subtopicId || undefined,
      tag: subtopicTitle || syllabusTitle,
      front: lastUser
        ? `${lastUser.content} (${resultBox.snippet.slice(0, 60)})`
        : `Explain: ${resultBox.snippet.slice(0, 80)}`,
      back: lastAssistant.content,
      box: 1,
      reviewCount: 0,
    });
    setResultBox((prev) => (prev ? { ...prev, savedFollowup: true } : null));
  };

  return (
    <div
      ref={containerRef}
      onMouseUp={handleMouseUp}
      className="relative"
    >
      {/* Floating Highlight Action Toolbar */}
      {toolbarPos && (
        <div
          onMouseDown={(e) => e.preventDefault()}
          style={{ top: toolbarPos.top, left: toolbarPos.left }}
          className="absolute z-40 flex flex-wrap items-center gap-1 rounded-xl border border-primary/50 bg-[#11141b]/95 p-1 shadow-2xl backdrop-blur-md"
        >
          {onSaveHighlight && (
            <div className="flex items-center gap-1 px-1.5 py-0.5 border-r border-white/15 mr-0.5">
              {(
                [
                  { color: "yellow", cls: "bg-amber-300", label: "Yellow highlight" },
                  { color: "sky", cls: "bg-sky-400", label: "Blue highlight" },
                  { color: "emerald", cls: "bg-emerald-400", label: "Green highlight" },
                  { color: "rose", cls: "bg-rose-400", label: "Rose highlight" },
                ] as const
              ).map((c) => (
                <button
                  key={c.color}
                  type="button"
                  title={`Save ${c.label}`}
                  onClick={() => {
                    onSaveHighlight(selectedText, c.color);
                    setToolbarPos(null);
                    window.getSelection()?.removeAllRanges();
                  }}
                  className={`h-4 w-4 rounded-full ${c.cls} ring-1 ring-white/30 hover:scale-125 transition-transform`}
                />
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={openFollowUpComposer}
            className="inline-flex items-center gap-1 rounded-lg bg-primary/20 px-2.5 py-1 text-[11px] font-bold text-highlight hover:bg-primary hover:text-black transition-colors"
          >
            <MessageCircle className="h-3 w-3" />
            <span>Ask follow-up</span>
          </button>
          <button
            type="button"
            onClick={() => runAction("simpler")}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary hover:text-black transition-colors"
          >
            <Sparkles className="h-3 w-3 text-primary" />
            <span>Explain simpler</span>
          </button>
          <button
            type="button"
            onClick={() => runAction("analogy")}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary hover:text-black transition-colors"
          >
            <Lightbulb className="h-3 w-3 text-amber-300" />
            <span>Analogy</span>
          </button>
          {onAddFlashcard && (
            <button
              type="button"
              onClick={() => runAction("flashcard")}
              className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-primary hover:text-black transition-colors"
            >
              <Layers className="h-3 w-3 text-emerald-300" />
              <span>Flashcard</span>
            </button>
          )}
        </div>
      )}

      {/* Highlight Result & Follow-Up Card */}
      {resultBox && (
        <div className="mb-4 rounded-2xl border border-primary/45 bg-black/75 p-4 space-y-3 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[11px] font-mono text-highlight line-clamp-2">
              Point highlighted: &ldquo;{renderStudyInline(resultBox.snippet)}&rdquo;
            </div>
            <button
              type="button"
              onClick={() => setResultBox(null)}
              className="rounded p-0.5 text-white/45 hover:text-white shrink-0"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {resultBox.explanation && (
            <div className="text-xs sm:text-sm text-zinc-100 leading-relaxed rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
              {renderStudyInline(resultBox.explanation)}
            </div>
          )}

          {resultBox.flashcard && (
            <div className="space-y-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3 text-xs space-y-1">
                <div>
                  <span className="font-bold text-primary">Front: </span>
                  {renderStudyInline(resultBox.flashcard.front)}
                </div>
                <div>
                  <span className="font-bold text-emerald-300">Back: </span>
                  {renderStudyInline(resultBox.flashcard.back)}
                </div>
              </div>
              {onAddFlashcard && (
                <button
                  type="button"
                  disabled={Boolean(resultBox.saved)}
                  onClick={handleSaveCard}
                  className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-black disabled:opacity-60"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {resultBox.saved ? "Saved to Deck!" : "Save to Flashcards"}
                  </span>
                </button>
              )}
            </div>
          )}

          {/* Multi-turn Follow-Up Thread */}
          {resultBox.thread.length > 0 && (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {resultBox.thread.map((turn, idx) => (
                <div
                  key={idx}
                  className={`rounded-xl px-3.5 py-2 text-xs sm:text-sm leading-relaxed ${
                    turn.role === "user"
                      ? "bg-primary/15 border border-primary/30 text-white ml-6"
                      : "bg-white/[0.04] border border-white/10 text-zinc-100 mr-4"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase tracking-wider text-white/45 mb-0.5">
                    {turn.role === "user" ? "Your Question" : "Flo Tutor"}
                  </div>
                  <div>{renderStudyInline(turn.content)}</div>
                </div>
              ))}
            </div>
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-white/70 py-1">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>Thinking about that exact point...</span>
            </div>
          )}

          {/* Always-Available Follow-Up Composer */}
          {resultBox.mode !== "flashcard" && (
            <form
              onSubmit={submitFollowUp}
              className="flex flex-wrap items-center gap-2 pt-1"
            >
              <input
                ref={followUpInputRef}
                type="text"
                value={followUpDraft}
                onChange={(e) => setFollowUpDraft(e.target.value)}
                placeholder="Ask a follow-up about this highlighted point..."
                className="flex-1 min-w-[200px] rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={loading || !followUpDraft.trim()}
                className="inline-flex items-center gap-1 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-45"
              >
                <Send className="h-3 w-3" />
                <span>Ask</span>
              </button>
              {onAddFlashcard &&
                resultBox.thread.some((t) => t.role === "assistant") && (
                  <button
                    type="button"
                    disabled={Boolean(resultBox.savedFollowup)}
                    onClick={handleSaveFollowUpAsFlashcard}
                    className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-2.5 py-2 text-[11px] font-semibold text-white/85 disabled:opacity-50"
                  >
                    <Layers className="h-3 w-3 text-emerald-300" />
                    <span>
                      {resultBox.savedFollowup ? "Saved!" : "+ Flashcard"}
                    </span>
                  </button>
                )}
            </form>
          )}
        </div>
      )}

      {children}
    </div>
  );
};

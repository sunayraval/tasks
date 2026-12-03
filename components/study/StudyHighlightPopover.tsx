"use client";

import React, { useRef, useState } from "react";
import {
  AIProvider,
  StudyFlashcard,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  Layers,
  Lightbulb,
  Loader2,
  Plus,
  Sparkles,
  X,
} from "lucide-react";

interface StudyHighlightPopoverProps {
  syllabusTitle: string;
  subtopicTitle?: string | null;
  subtopicId?: string | null;
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onAddFlashcard?: (card: StudyFlashcard) => void;
  children: React.ReactNode;
}

export const StudyHighlightPopover: React.FC<StudyHighlightPopoverProps> = ({
  syllabusTitle,
  subtopicTitle,
  subtopicId,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onAddFlashcard,
  children,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [selectedText, setSelectedText] = useState<string>("");
  const [toolbarPos, setToolbarPos] = useState<{
    top: number;
    left: number;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [resultBox, setResultBox] = useState<{
    snippet: string;
    explanation?: string;
    flashcard?: { front: string; back: string; hint?: string };
    saved?: boolean;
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
        Math.max(8, hostRect.width - 290)
      ),
    });
  };

  const runAction = async (action: "simpler" | "analogy" | "flashcard") => {
    if (!selectedText || loading) return;
    const snippet = selectedText;
    setToolbarPos(null);
    setLoading(true);
    setResultBox({ snippet });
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
          explanation: data.error || "Could not process highlight.",
        });
        return;
      }
      if (action === "flashcard" && data.flashcard) {
        setResultBox({ snippet, flashcard: data.flashcard });
      } else {
        setResultBox({
          snippet,
          explanation: String(data.explanation || ""),
        });
      }
    } catch {
      setResultBox({
        snippet,
        explanation: "Network error explaining selection.",
      });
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
          className="absolute z-40 flex items-center gap-1 rounded-xl border border-primary/50 bg-[#11141b]/95 p-1 shadow-2xl backdrop-blur-md"
        >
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

      {/* Highlight Result Card */}
      {resultBox && (
        <div className="mb-4 rounded-2xl border border-primary/45 bg-black/65 p-4 space-y-2.5 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div className="text-[11px] font-mono text-highlight line-clamp-1">
              Highlight: &ldquo;{resultBox.snippet}&rdquo;
            </div>
            <button
              type="button"
              onClick={() => setResultBox(null)}
              className="rounded p-0.5 text-white/45 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {loading ? (
            <div className="flex items-center gap-2 text-xs text-white/70 py-1">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
              <span>Breaking down your selection...</span>
            </div>
          ) : resultBox.explanation ? (
            <div className="text-xs sm:text-sm text-zinc-100 leading-relaxed">
              {renderStudyInline(resultBox.explanation)}
            </div>
          ) : resultBox.flashcard ? (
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
          ) : null}
        </div>
      )}

      {children}
    </div>
  );
};

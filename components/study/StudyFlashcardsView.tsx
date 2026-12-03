"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  AIProvider,
  FlashcardRating,
  StudyAttachment,
  StudyFlashcard,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  ChevronLeft,
  ChevronRight,
  Layers,
  Lightbulb,
  Loader2,
  Plus,
  RefreshCw,
  RotateCw,
  Sparkles,
} from "lucide-react";

interface StudyFlashcardsViewProps {
  syllabus: StudySyllabus;
  attachments: StudyAttachment[];
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onUpdateFlashcards: (
    cards: StudyFlashcard[],
    subtopicRatingImpact?: { subtopicId: string; needsReview: boolean; mastered?: boolean }
  ) => void;
}

export const StudyFlashcardsView: React.FC<StudyFlashcardsViewProps> = ({
  syllabus,
  attachments,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onUpdateFlashcards,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<"all" | "review">("all");
  const [currentIdx, setCurrentIdx] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [showHint, setShowHint] = useState(false);

  const allCards = useMemo(() => syllabus.flashcards || [], [syllabus.flashcards]);
  const deck = useMemo(() => {
    if (filterMode === "review") {
      const reviewOnly = allCards.filter((c) => (c.box || 1) <= 2);
      return reviewOnly.length > 0 ? reviewOnly : allCards;
    }
    return allCards;
  }, [allCards, filterMode]);

  const safeIdx = deck.length > 0 ? Math.min(currentIdx, deck.length - 1) : 0;
  const activeCard = deck[safeIdx] || null;

  const generateCards = async (append = false) => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_flashcards",
          syllabus,
          attachments,
          count: append ? 8 : 12,
          existingFronts: append ? allCards.map((c) => c.front) : [],
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !Array.isArray(data.flashcards)) {
        setError(data.error || data.message || "Could not generate flashcards.");
        return;
      }
      const nextCards = append
        ? [...allCards, ...(data.flashcards as StudyFlashcard[])]
        : (data.flashcards as StudyFlashcard[]);
      onUpdateFlashcards(nextCards);
      setIsFlipped(false);
      setShowHint(false);
      if (!append) setCurrentIdx(0);
    } catch {
      setError("Network error while creating flashcards.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (allCards.length === 0 && !loading && !error) {
      generateCards(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syllabus.id]);

  const handleRateCard = (rating: FlashcardRating) => {
    if (!activeCard) return;
    const nextBox =
      rating === "again"
        ? 1
        : rating === "hard"
        ? 2
        : rating === "good"
        ? Math.min(4, Math.max(3, (activeCard.box || 1) + 1))
        : 4;

    const now = Date.now();
    const delayMs =
      rating === "again"
        ? 60 * 1000
        : rating === "hard"
        ? 10 * 60 * 1000
        : rating === "good"
        ? 24 * 60 * 60 * 1000
        : 3 * 24 * 60 * 60 * 1000;

    const updatedCards = allCards.map((c) =>
      c.id === activeCard.id
        ? {
            ...c,
            box: nextBox,
            lastRated: rating,
            nextReviewAt: new Date(now + delayMs).toISOString(),
            reviewCount: (c.reviewCount || 0) + 1,
          }
        : c
    );

    let impact:
      | { subtopicId: string; needsReview: boolean; mastered?: boolean }
      | undefined;
    if (activeCard.subtopicId) {
      const siblingCards = updatedCards.filter(
        (c) => c.subtopicId === activeCard.subtopicId
      );
      const allHigh =
        siblingCards.length > 0 && siblingCards.every((c) => c.box >= 3);
      if (rating === "again" || rating === "hard") {
        impact = { subtopicId: activeCard.subtopicId, needsReview: true };
      } else if (allHigh) {
        impact = {
          subtopicId: activeCard.subtopicId,
          needsReview: false,
          mastered: true,
        };
      }
    }

    onUpdateFlashcards(updatedCards, impact);
    setIsFlipped(false);
    setShowHint(false);
    if (deck.length > 1) {
      setCurrentIdx((prev) => (prev + 1) % deck.length);
    }
  };

  // Keyboard shortcuts (Space to flip, 1-4 to rate, Left/Right to step)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!activeCard) return;
      if (e.code === "Space") {
        e.preventDefault();
        setIsFlipped((v) => !v);
      } else if (e.key === "ArrowRight") {
        setIsFlipped(false);
        setShowHint(false);
        setCurrentIdx((prev) => (prev + 1) % Math.max(1, deck.length));
      } else if (e.key === "ArrowLeft") {
        setIsFlipped(false);
        setShowHint(false);
        setCurrentIdx(
          (prev) => (prev - 1 + Math.max(1, deck.length)) % Math.max(1, deck.length)
        );
      } else if (isFlipped) {
        if (e.key === "1") handleRateCard("again");
        if (e.key === "2") handleRateCard("hard");
        if (e.key === "3") handleRateCard("good");
        if (e.key === "4") handleRateCard("easy");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeCard?.id, isFlipped, deck.length]);

  const masteredCardsCount = allCards.filter((c) => c.box >= 3).length;
  const dueReviewCount = allCards.filter((c) => c.box <= 2).length;

  if (loading && allCards.length === 0) {
    return (
      <div className="rounded-2xl border theme-panel p-8 text-center space-y-3">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
        <div className="text-sm font-bold text-white">
          Building Active Recall Flashcard Deck...
        </div>
        <p className="text-xs text-white/55">
          Extracting key formulas, edge cases, and recall prompts.
        </p>
      </div>
    );
  }

  if (error && allCards.length === 0) {
    return (
      <div className="rounded-2xl border border-rose-400/40 bg-rose-950/30 p-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs sm:text-sm text-rose-200">{error}</div>
        <button
          type="button"
          onClick={() => generateCards(false)}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Deck
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Deck Controls */}
      <div className="rounded-2xl border theme-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-white">
            <Layers className="h-4 w-4 text-primary" />
            Deck ({masteredCardsCount}/{allCards.length} solid)
          </span>

          <div className="inline-flex items-center rounded-lg border border-white/12 bg-black/40 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => {
                setFilterMode("all");
                setCurrentIdx(0);
                setIsFlipped(false);
              }}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                filterMode === "all"
                  ? "bg-primary text-black font-bold"
                  : "text-white/65 hover:text-white"
              }`}
            >
              All ({allCards.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setFilterMode("review");
                setCurrentIdx(0);
                setIsFlipped(false);
              }}
              className={`rounded-md px-2.5 py-1 transition-colors ${
                filterMode === "review"
                  ? "bg-rose-400 text-black font-bold"
                  : "text-white/65 hover:text-white"
              }`}
            >
              Weak / Due ({dueReviewCount})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => generateCards(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-primary/35 bg-primary/15 px-3 py-1.5 text-xs font-semibold text-highlight hover:bg-primary/25 transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Plus className="h-3.5 w-3.5" />
            )}
            <span>Add 8 Cards</span>
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => generateCards(false)}
            className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-2.5 py-1.5 text-xs text-white/75 hover:text-white transition-colors disabled:opacity-50"
            title="Regenerate fresh deck"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Flashcard Stage */}
      {activeCard && (
        <div className="rounded-3xl border theme-panel p-5 sm:p-8 shadow-2xl space-y-5">
          {/* Card Meta */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-highlight">
                Card {safeIdx + 1} / {deck.length}
              </span>
              {activeCard.tag && (
                <span className="rounded-full border border-primary/35 bg-primary/15 px-2.5 py-0.5 text-[10.5px] font-medium text-highlight">
                  {activeCard.tag}
                </span>
              )}
              <span className="rounded-full border border-white/12 bg-white/5 px-2 py-0.5 text-[10px] font-mono text-white/60">
                Box {activeCard.box}/4
              </span>
            </div>

            {activeCard.hint && !isFlipped && (
              <button
                type="button"
                onClick={() => setShowHint((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-200 hover:bg-amber-500/20"
              >
                <Lightbulb className="h-3 w-3 text-amber-400" />
                <span>{showHint ? "Hide Hint" : "Hint"}</span>
              </button>
            )}
          </div>

          {/* Clickable Flip Surface */}
          <button
            type="button"
            onClick={() => setIsFlipped((v) => !v)}
            className={`w-full min-h-[210px] rounded-2xl border p-6 sm:p-8 text-center flex flex-col items-center justify-center gap-3 transition-all cursor-pointer ${
              isFlipped
                ? "border-emerald-400/45 bg-emerald-950/20"
                : "border-white/15 bg-black/45 hover:border-primary/50"
            }`}
          >
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-white/60">
              {isFlipped ? (
                <>
                  <Sparkles className="h-3 w-3 text-emerald-400" />
                  Answer
                </>
              ) : (
                <>
                  <RotateCw className="h-3 w-3 text-primary" />
                  Prompt — Click or press Space to flip
                </>
              )}
            </span>

            <div className="text-base sm:text-lg font-semibold text-white leading-relaxed max-w-2xl">
              {renderStudyInline(isFlipped ? activeCard.back : activeCard.front)}
            </div>

            {!isFlipped && showHint && activeCard.hint && (
              <div className="mt-2 rounded-xl border border-amber-400/25 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-200">
                Hint: {renderStudyInline(activeCard.hint)}
              </div>
            )}
          </button>

          {/* Spaced Repetition Rating Bar or Navigation */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setIsFlipped(false);
                setShowHint(false);
                setCurrentIdx(
                  (prev) => (prev - 1 + deck.length) % Math.max(1, deck.length)
                );
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/75 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
              Prev
            </button>

            {isFlipped ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => handleRateCard("again")}
                  className="rounded-xl border border-rose-400/45 bg-rose-500/20 px-3.5 py-2 text-xs font-bold text-rose-200 hover:bg-rose-500/30 transition-colors"
                >
                  1 · Again
                </button>
                <button
                  type="button"
                  onClick={() => handleRateCard("hard")}
                  className="rounded-xl border border-amber-400/45 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/30 transition-colors"
                >
                  2 · Hard
                </button>
                <button
                  type="button"
                  onClick={() => handleRateCard("good")}
                  className="rounded-xl border border-sky-400/45 bg-sky-500/20 px-3.5 py-2 text-xs font-bold text-sky-200 hover:bg-sky-500/30 transition-colors"
                >
                  3 · Good
                </button>
                <button
                  type="button"
                  onClick={() => handleRateCard("easy")}
                  className="rounded-xl border border-emerald-400/45 bg-emerald-500/20 px-3.5 py-2 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 transition-colors"
                >
                  4 · Easy
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsFlipped(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-bold text-black hover:brightness-110 shadow-neon"
              >
                <RotateCw className="h-3.5 w-3.5" />
                Show Answer
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIsFlipped(false);
                setShowHint(false);
                setCurrentIdx((prev) => (prev + 1) % Math.max(1, deck.length));
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-white/75 hover:text-white"
            >
              Next
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

"use client";

import React, { useEffect, useState, useCallback } from "react";
import type { CommonsDiagramItem } from "@/app/api/study/diagrams/route";
import {
  ChevronLeft,
  ChevronRight,
  Contrast,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Minimize2,
  Search,
  X,
} from "lucide-react";

interface StudyCommonsDiagramCardProps {
  initialQuery: string;
  caption?: string;
  onClose?: () => void;
  embedded?: boolean;
}

export const StudyCommonsDiagramCard: React.FC<StudyCommonsDiagramCardProps> = ({
  initialQuery,
  caption,
  onClose,
  embedded = false,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [draftQuery, setDraftQuery] = useState(initialQuery);
  const [searchOpen, setSearchOpen] = useState(false);
  const [diagrams, setDiagrams] = useState<CommonsDiagramItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [darkInvert, setDarkInvert] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const fetchDiagrams = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/study/diagrams?q=${encodeURIComponent(trimmed)}&limit=6`
      );
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not load diagrams.");
        setDiagrams([]);
        return;
      }
      const list = Array.isArray(data.diagrams)
        ? (data.diagrams as CommonsDiagramItem[])
        : [];
      setDiagrams(list);
      setActiveIdx(0);
      if (list.length === 0) {
        setError("No labeled diagrams found for this term — try a shorter keyword.");
      }
    } catch {
      setError("Network error fetching Wikimedia Commons diagrams.");
      setDiagrams([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setQuery(initialQuery);
    setDraftQuery(initialQuery);
    void fetchDiagrams(initialQuery);
  }, [initialQuery, fetchDiagrams]);

  const current = diagrams[activeIdx] || null;

  // In embedded auto-visual mode, stay minimalist: if no real image exists for a topic, hide cleanly instead of showing an error box
  if (embedded && !loading && error && diagrams.length === 0 && !searchOpen) {
    return null;
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftQuery.trim()) return;
    setQuery(draftQuery.trim());
    void fetchDiagrams(draftQuery.trim());
  };

  return (
    <div
      className={
        embedded
          ? "space-y-3"
          : "my-4 overflow-hidden rounded-2xl border border-white/[0.10] bg-[#090b10]/90 shadow-lg"
      }
    >
      {/* Header Bar */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${
          embedded
            ? "pb-2 border-b border-white/[0.07]"
            : "px-4 py-2.5 border-b border-white/[0.08] bg-white/[0.025]"
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <ImageIcon className="h-3.5 w-3.5 text-primary shrink-0" />
          <span className="text-xs font-medium text-white/85 truncate">
            {current ? current.title : `Wikimedia Commons · ${query}`}
          </span>
          {diagrams.length > 1 && (
            <span className="font-mono text-[10.5px] text-white/40 shrink-0">
              {activeIdx + 1}/{diagrams.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {diagrams.length > 1 && (
            <>
              <button
                type="button"
                onClick={() =>
                  setActiveIdx((i) => (i - 1 + diagrams.length) % diagrams.length)
                }
                className="rounded-lg p-1 text-white/55 hover:text-white hover:bg-white/[0.06] transition-colors"
                title="Previous diagram"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setActiveIdx((i) => (i + 1) % diagrams.length)}
                className="rounded-lg p-1 text-white/55 hover:text-white hover:bg-white/[0.06] transition-colors"
                title="Next diagram"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setDarkInvert((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] transition-colors ${
              darkInvert
                ? "bg-primary/15 text-highlight"
                : "text-white/55 hover:text-white hover:bg-white/[0.06]"
            }`}
            title="Invert colors for dark mode viewing"
          >
            <Contrast className="h-3 w-3" />
            <span className="hidden sm:inline">
              {darkInvert ? "Light" : "Dark"}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            className={`rounded-lg p-1 transition-colors ${
              searchOpen
                ? "bg-white/10 text-white"
                : "text-white/55 hover:text-white hover:bg-white/[0.06]"
            }`}
            title="Search a different Wikimedia diagram"
          >
            <Search className="h-3.5 w-3.5" />
          </button>

          {!embedded && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              className="rounded-lg p-1 text-white/55 hover:text-white hover:bg-white/[0.06] transition-colors"
              title={expanded ? "Compact view" : "Expand diagram"}
            >
              {expanded ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors"
              title="Close diagram viewer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Optional Custom Search Bar */}
      {searchOpen && (
        <form
          onSubmit={handleSearchSubmit}
          className={`flex items-center gap-2 ${
            embedded ? "" : "px-4 pt-3"
          }`}
        >
          <input
            type="text"
            value={draftQuery}
            onChange={(e) => setDraftQuery(e.target.value)}
            placeholder="Search Wikimedia Commons (e.g. meiosis stages, nephron, synapse)..."
            className="flex-1 rounded-xl border border-white/[0.10] bg-black/50 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-white/25 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !draftQuery.trim()}
            className="rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110 disabled:opacity-40"
          >
            Search
          </button>
        </form>
      )}

      {/* Body */}
      <div className={embedded ? "space-y-2.5" : "p-4 space-y-2.5"}>
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-white/55">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Fetching labeled diagrams from Wikimedia Commons...</span>
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <p className="text-xs text-white/55">{error}</p>
            {!searchOpen && (
              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="text-xs text-primary hover:underline"
              >
                Try another search term
              </button>
            )}
          </div>
        ) : current ? (
          <>
            <div
              className={`flex items-center justify-center rounded-xl overflow-hidden border transition-colors p-3 ${
                darkInvert
                  ? "bg-[#0d1017] border-white/[0.08]"
                  : "bg-[#f8fafc] border-white/15"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={current.imageUrl}
                alt={current.title}
                loading="lazy"
                className={`w-auto max-w-full object-contain transition-all ${
                  expanded ? "max-h-[620px]" : "max-h-[380px]"
                } ${darkInvert ? "invert hue-rotate-180 contrast-95" : ""}`}
              />
            </div>

            {(caption || current.description) && (
              <p className="text-xs text-white/60 leading-relaxed">
                {caption || current.description}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/40 pt-0.5">
              <span className="truncate">
                Source: Wikimedia Commons
                {current.license ? ` · ${current.license}` : ""}
              </span>
              <a
                href={current.pageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-white/55 hover:text-primary transition-colors shrink-0"
              >
                <span>Open full diagram</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
};

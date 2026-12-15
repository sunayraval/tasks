"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  PROWRITE_ANNOTATION_META,
  ProWriteAnnotation,
  ProWriteAnnotationType,
  countWords,
  makeProWriteId,
} from "@/types/prowrite";
import { WorkspaceConfig } from "@/types/taskit";
import {
  Check,
  Eye,
  Highlighter,
  Loader2,
  PencilLine,
  ScanSearch,
  Scissors,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";

const XRAY_WEAK_PHRASES = [
  "in order to",
  "due to the fact that",
  "at the end of the day",
  "was able to",
  "were able to",
  "it is important to note",
  "a wide variety of",
  "played a pivotal role",
  "sparked my passion",
  "fueled my passion",
  "passionate about",
  "rich tapestry",
  "tapestry",
  "testament to",
  "plethora",
  "myriad",
  "delve",
  "really",
  "very",
  "truly",
  "deeply",
  "literally",
  "basically",
  "honestly",
];

interface TextSegment {
  text: string;
  annotation?: ProWriteAnnotation;
  xrayLabel?: string;
}

function segmentManuscript(
  text: string,
  annotations: ProWriteAnnotation[],
  xrayEnabled: boolean
): TextSegment[] {
  if (!text) return [];

  interface MatchSpan {
    start: number;
    end: number;
    annotation?: ProWriteAnnotation;
    xrayLabel?: string;
  }

  const spans: MatchSpan[] = [];
  const activeAnns = annotations.filter((a) => !a.resolved && a.quote.trim());

  // 1. Priority: AI & User Annotations
  for (const ann of activeAnns) {
    const q = ann.quote;
    let idx = text.indexOf(q);
    if (idx === -1) {
      idx = text.toLowerCase().indexOf(q.toLowerCase());
    }
    if (idx !== -1) {
      spans.push({
        start: idx,
        end: idx + q.length,
        annotation: ann,
      });
    }
  }

  // 2. Optional 0ms Client-Side X-Ray Filler / Cliché Scanner
  if (xrayEnabled) {
    const lower = text.toLowerCase();
    for (const phrase of XRAY_WEAK_PHRASES) {
      const re = new RegExp(`\\b${phrase.replace(/\s+/g, "\\s+")}\\b`, "gi");
      let m: RegExpExecArray | null;
      while ((m = re.exec(lower)) !== null) {
        spans.push({
          start: m.index,
          end: m.index + m[0].length,
          xrayLabel: `Filler / Cliché: "${m[0]}" — try cutting or replacing with a concrete verb/detail`,
        });
      }
    }
  }

  if (spans.length === 0) return [{ text }];

  // Sort by start position, preferring explicit annotations over x-ray
  spans.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (Boolean(a.annotation) !== Boolean(b.annotation)) {
      return a.annotation ? -1 : 1;
    }
    return b.end - b.start - (a.end - a.start);
  });

  // Deduplicate overlapping spans
  const nonOverlapping: MatchSpan[] = [];
  let cursor = 0;
  for (const sp of spans) {
    if (sp.start < cursor) continue;
    nonOverlapping.push(sp);
    cursor = sp.end;
  }

  const out: TextSegment[] = [];
  let pos = 0;
  for (const sp of nonOverlapping) {
    if (sp.start > pos) {
      out.push({ text: text.slice(pos, sp.start) });
    }
    out.push({
      text: text.slice(sp.start, sp.end),
      annotation: sp.annotation,
      xrayLabel: sp.xrayLabel,
    });
    pos = sp.end;
  }
  if (pos < text.length) {
    out.push({ text: text.slice(pos) });
  }
  return out;
}

interface SelectionState {
  start: number;
  end: number;
  text: string;
}

interface SelectionAssistResult {
  type: ProWriteAnnotationType;
  issue: string;
  guidance?: string;
  replacements: string[];
}

interface ProWriteAnnotatedEditorProps {
  value: string;
  onChange: (nextText: string) => void;
  annotations: ProWriteAnnotation[];
  onChangeAnnotations: (next: ProWriteAnnotation[]) => void;
  placeholder?: string;
  serifFont?: boolean;
  promptText?: string;
  targetWordCount?: number | null;
  personalMemoryText?: string;
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  minHeightClass?: string;
  onShowToast?: (msg: string) => void;
}

export const ProWriteAnnotatedEditor: React.FC<
  ProWriteAnnotatedEditorProps
> = ({
  value,
  onChange,
  annotations,
  onChangeAnnotations,
  placeholder = "Start writing in your own words…",
  serifFont = false,
  promptText = "",
  targetWordCount = null,
  personalMemoryText = "",
  workspaceConfig,
  effectiveApiKey,
  minHeightClass = "min-h-[340px]",
  onShowToast,
}) => {
  const [editorMode, setEditorMode] = useState<"write" | "inspect">("write");
  const [xrayEnabled, setXrayEnabled] = useState(false);
  const [isAnnotating, setIsAnnotating] = useState(false);
  const [annotatingFocus, setAnnotatingFocus] = useState<string | null>(null);
  const [editorialSummary, setEditorialSummary] = useState<string | null>(null);
  const [focusedAnnId, setFocusedAnnId] = useState<string | null>(null);

  // Cursor selection state (in Write mode)
  const [selection, setSelection] = useState<SelectionState | null>(null);
  const [selAssistLoading, setSelAssistLoading] = useState(false);
  const [selAssistResult, setSelAssistResult] =
    useState<SelectionAssistResult | null>(null);
  const [customSelPromptOpen, setCustomSelPromptOpen] = useState(false);
  const [customSelPrompt, setCustomSelPrompt] = useState("");
  const [noteInputOpen, setNoteInputOpen] = useState(false);
  const [userNoteDraft, setUserNoteDraft] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);

  // Active unresolved annotations that actually match inside `value`
  const matchingAnnotations = useMemo(() => {
    const lowerVal = value.toLowerCase();
    return annotations.filter(
      (a) =>
        !a.resolved &&
        a.quote.trim().length >= 3 &&
        lowerVal.includes(a.quote.trim().toLowerCase())
    );
  }, [annotations, value]);

  const segments = useMemo(
    () => segmentManuscript(value, matchingAnnotations, xrayEnabled),
    [value, matchingAnnotations, xrayEnabled]
  );

  const focusedAnnotation = useMemo(
    () =>
      matchingAnnotations.find((a) => a.id === focusedAnnId) ||
      matchingAnnotations[0] ||
      null,
    [matchingAnnotations, focusedAnnId]
  );

  const xrayHitCount = useMemo(() => {
    if (!value.trim()) return 0;
    let count = 0;
    const lower = value.toLowerCase();
    for (const phrase of XRAY_WEAK_PHRASES) {
      const re = new RegExp(`\\b${phrase.replace(/\s+/g, "\\s+")}\\b`, "gi");
      const matches = lower.match(re);
      if (matches) count += matches.length;
    }
    return count;
  }, [value]);

  const syncBackdropScroll = () => {
    if (textareaRef.current && backdropRef.current) {
      backdropRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  const captureSelection = () => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    const end = el.selectionEnd ?? 0;
    const picked = value.slice(start, end).trim();
    if (end - start >= 3 && picked.length >= 3 && picked.length <= 1800) {
      if (
        !selection ||
        selection.start !== start ||
        selection.end !== end
      ) {
        setSelection({ start, end, text: value.slice(start, end) });
        setSelAssistResult(null);
        setCustomSelPromptOpen(false);
        setNoteInputOpen(false);
      }
    } else if (selection && !selAssistLoading && !selAssistResult && !customSelPromptOpen && !noteInputOpen) {
      setSelection(null);
    }
  };

  // ===========================================================================
  // Run Deep AI Line-Edit Annotations across current text
  // ===========================================================================
  const handleRunLineAnnotations = async (
    focus: "all" | "tighten" | "cliches" | "flow"
  ) => {
    if (countWords(value) < 5) {
      onShowToast?.("Write at least a sentence before running line annotations.");
      return;
    }
    if (isAnnotating) return;
    setIsAnnotating(true);
    setAnnotatingFocus(focus);

    try {
      const res = await fetch("/api/prowrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "annotate_text",
          text: value,
          promptText,
          targetWordCount,
          focus,
          personalMemory: personalMemoryText,
          aiProvider: workspaceConfig.aiProvider,
          nvidiaModel: workspaceConfig.nvidiaModel,
          geminiModel: workspaceConfig.geminiModel,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onShowToast?.(data.error || "Could not annotate manuscript right now.");
        return;
      }

      const rawList = Array.isArray(data.annotations) ? data.annotations : [];
      const created: ProWriteAnnotation[] = rawList.map(
        (a: {
          quote: string;
          type?: ProWriteAnnotationType;
          issue: string;
          guidance?: string;
          replacements?: string[];
        }) => ({
          id: makeProWriteId("ann"),
          quote: a.quote,
          type: a.type || "flow_clarity",
          issue: a.issue,
          guidance: a.guidance,
          replacements: a.replacements,
          createdAt: new Date().toISOString(),
        })
      );

      const userNotes = annotations.filter((a) => a.type === "user_note" && !a.resolved);
      const merged = [...userNotes, ...created];
      onChangeAnnotations(merged);
      setEditorialSummary(data.summary ? String(data.summary) : null);

      if (created.length > 0) {
        setFocusedAnnId(created[0].id);
        setEditorMode("inspect");
        onShowToast?.(
          `Highlighted ${created.length} inline notes — click any highlight to inspect or replace`
        );
      } else {
        onShowToast?.("Clean pass — no obvious line-level issues flagged!");
      }
    } catch {
      onShowToast?.("Network error running line annotations.");
    } finally {
      setIsAnnotating(false);
      setAnnotatingFocus(null);
    }
  };

  // ===========================================================================
  // Run Cursor Selection Assist
  // ===========================================================================
  const handleRunSelectionAssist = async (
    action:
      | "rewrite"
      | "tighten"
      | "punchier"
      | "show_dont_tell"
      | "flow"
      | "custom",
    customQuestion?: string
  ) => {
    if (!selection || selAssistLoading) return;
    setSelAssistLoading(true);
    setSelAssistResult(null);

    const ctxStart = Math.max(0, selection.start - 200);
    const ctxEnd = Math.min(value.length, selection.end + 200);
    const surroundingContext = value.slice(ctxStart, ctxEnd);

    try {
      const res = await fetch("/api/prowrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "selection_assist",
          selectedText: selection.text,
          surroundingContext,
          action,
          customQuestion,
          promptText,
          aiProvider: workspaceConfig.aiProvider,
          nvidiaModel: workspaceConfig.nvidiaModel,
          geminiModel: workspaceConfig.geminiModel,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onShowToast?.(data.error || "Could not analyze selection.");
        return;
      }
      setSelAssistResult({
        type: data.type || "word_choice",
        issue: String(data.issue || ""),
        guidance: data.guidance ? String(data.guidance) : undefined,
        replacements: Array.isArray(data.replacements) ? data.replacements : [],
      });
    } catch {
      onShowToast?.("Network error analyzing selection.");
    } finally {
      setSelAssistLoading(false);
    }
  };

  const handleApplySelectionReplacement = (replacement: string) => {
    if (!selection) return;
    // preserve leading/trailing whitespace if user dragged extra spaces
    const rawSlice = value.slice(selection.start, selection.end);
    const leadMatch = rawSlice.match(/^\s*/)?.[0] || "";
    const trailMatch = rawSlice.match(/\s*$/)?.[0] || "";
    const nextValue =
      value.slice(0, selection.start) +
      leadMatch +
      replacement.trim() +
      trailMatch +
      value.slice(selection.end);
    onChange(nextValue);
    setSelection(null);
    setSelAssistResult(null);
    onShowToast?.("Replaced selected phrase");
  };

  const handleSaveUserHighlightNote = () => {
    if (!selection) return;
    const quote = selection.text.trim();
    if (quote.length < 3) return;
    const created: ProWriteAnnotation = {
      id: makeProWriteId("unote"),
      quote,
      type: "user_note",
      issue: userNoteDraft.trim() || "Highlighted for revision",
      createdAt: new Date().toISOString(),
    };
    onChangeAnnotations([...annotations, created]);
    setFocusedAnnId(created.id);
    setUserNoteDraft("");
    setNoteInputOpen(false);
    setSelection(null);
    onShowToast?.("Pinned highlight & note to manuscript");
  };

  const handleApplyAnnotationReplacement = (
    ann: ProWriteAnnotation,
    replacement: string
  ) => {
    let idx = value.indexOf(ann.quote);
    if (idx === -1) {
      idx = value.toLowerCase().indexOf(ann.quote.toLowerCase());
    }
    if (idx === -1) return;
    const nextValue =
      value.slice(0, idx) + replacement + value.slice(idx + ann.quote.length);
    onChange(nextValue);
    onChangeAnnotations(
      annotations.map((a) =>
        a.id === ann.id ? { ...a, resolved: true } : a
      )
    );
    onShowToast?.("Applied replacement");
  };

  const handleResolveAnnotation = (id: string) => {
    onChangeAnnotations(
      annotations.map((a) => (a.id === id ? { ...a, resolved: true } : a))
    );
  };

  const words = countWords(value);
  const overWords =
    targetWordCount && words > targetWordCount ? words - targetWordCount : 0;

  return (
    <div className="space-y-3">
      {/* =====================================================================
          1. EDITORIAL SUPER-BAR (Line Edit, Trim, Cliché Radar, X-Ray, Mode)
         ===================================================================== */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Primary 1-Click Line Annotate CTA */}
          <button
            type="button"
            disabled={isAnnotating || words < 5}
            onClick={() => void handleRunLineAnnotations("all")}
            className="inline-flex items-center gap-1.5 rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-35 px-3.5 py-1.5 text-xs font-semibold transition-all"
            title="Highlight exact phrases across your draft with diagnosis & surgical replacements"
          >
            {isAnnotating && annotatingFocus === "all" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Wand2 className="w-3.5 h-3.5" />
            )}
            <span>
              {isAnnotating && annotatingFocus === "all"
                ? "Annotating…"
                : "Annotate Draft"}
            </span>
          </button>

          {/* Surgical Word-Count Trimmer */}
          <button
            type="button"
            disabled={isAnnotating || words < 5}
            onClick={() => void handleRunLineAnnotations("tighten")}
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-colors ${
              overWords > 0
                ? "border-amber-400/45 bg-amber-500/[0.15] text-amber-200 hover:bg-amber-500/[0.25]"
                : "border-white/10 bg-white/[0.03] text-white/70 hover:text-white hover:bg-white/[0.08]"
            }`}
            title="Highlight wordy phrases with tighter surgical replacements"
          >
            {isAnnotating && annotatingFocus === "tighten" ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Scissors className="w-3 h-3" />
            )}
            <span>
              {overWords > 0 ? `Trim ${overWords}w Over` : "Tighten"}
            </span>
          </button>

          {/* Show-Don't-Tell / Cliché Scanner */}
          <button
            type="button"
            disabled={isAnnotating || words < 5}
            onClick={() => void handleRunLineAnnotations("cliches")}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.08] px-3 py-1.5 text-[11.5px] font-medium text-white/70 hover:text-white transition-colors"
            title="Spot abstract 'telling' and essay clichés"
          >
            {isAnnotating && annotatingFocus === "cliches" ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : (
              <Sparkles className="w-3 h-3" />
            )}
            <span>Show vs. Tell</span>
          </button>

          {/* 0ms Client-Side X-Ray Filler Radar */}
          <button
            type="button"
            onClick={() => setXrayEnabled((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition-colors ${
              xrayEnabled
                ? "border-rose-400/45 bg-rose-500/[0.15] text-rose-200"
                : "border-white/10 bg-white/[0.03] text-white/60 hover:text-white"
            }`}
            title="Instant 0-token live radar highlighting weak adverbs & clichés"
          >
            <ScanSearch className="w-3 h-3" />
            <span>X-Ray{xrayHitCount > 0 ? ` (${xrayHitCount})` : ""}</span>
          </button>
        </div>

        {/* Right: Write <-> Inspect Highlights Segmented Toggle */}
        <div className="inline-flex items-center rounded-full border border-white/10 bg-black/45 p-0.5 text-[11.5px]">
          <button
            type="button"
            onClick={() => setEditorMode("write")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
              editorMode === "write"
                ? "bg-white text-black font-semibold"
                : "text-white/55 hover:text-white"
            }`}
          >
            <PencilLine className="w-3 h-3" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => setEditorMode("inspect")}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium transition-colors ${
              editorMode === "inspect"
                ? "bg-white text-black font-semibold"
                : "text-white/55 hover:text-white"
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>
              Highlights
              {matchingAnnotations.length > 0
                ? ` (${matchingAnnotations.length})`
                : ""}
            </span>
          </button>
        </div>
      </div>

      {/* =====================================================================
          2. FLOATING CURSOR-SELECTION TOOLBAR (Appears whenever you highlight text)
         ===================================================================== */}
      {selection && editorMode === "write" && (
        <div className="rounded-2xl border border-white/20 bg-[#12151e] p-3 shadow-2xl space-y-2.5 animate-in fade-in duration-150">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <Highlighter className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="text-xs text-white/75 truncate max-w-[260px] sm:max-w-[360px] italic">
                &ldquo;{selection.text.trim()}&rdquo;
              </span>
              <span className="text-[10.5px] font-mono text-white/40 shrink-0">
                {countWords(selection.text)}w
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setSelection(null);
                setSelAssistResult(null);
                setCustomSelPromptOpen(false);
                setNoteInputOpen(false);
              }}
              className="p-1 text-white/40 hover:text-white"
              title="Dismiss selection bar"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Action Pills on Selected Text */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "rewrite", label: "Rewrite Sentence" },
                { id: "tighten", label: "Tighten" },
                { id: "punchier", label: "Punchier" },
                { id: "show_dont_tell", label: "Show, Don't Tell" },
                { id: "flow", label: "Fix Grammar / Flow" },
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                disabled={selAssistLoading}
                onClick={() => void handleRunSelectionAssist(btn.id)}
                className="rounded-full border border-white/12 bg-white/[0.06] hover:bg-white/[0.14] px-3 py-1 text-[11.5px] font-medium text-white transition-colors"
              >
                {btn.label}
              </button>
            ))}

            <button
              type="button"
              onClick={() => {
                setNoteInputOpen((v) => !v);
                setCustomSelPromptOpen(false);
              }}
              className="rounded-full border border-yellow-400/30 bg-yellow-500/10 hover:bg-yellow-500/20 px-3 py-1 text-[11.5px] font-medium text-yellow-100 transition-colors"
            >
              + Highlight &amp; Note
            </button>

            <button
              type="button"
              onClick={() => {
                setCustomSelPromptOpen((v) => !v);
                setNoteInputOpen(false);
              }}
              className="rounded-full border border-white/10 bg-white/[0.03] hover:bg-white/[0.09] px-3 py-1 text-[11.5px] text-white/75 hover:text-white transition-colors"
            >
              Ask Coach…
            </button>
          </div>

          {/* Personal Note Input */}
          {noteInputOpen && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                autoFocus
                value={userNoteDraft}
                onChange={(e) => setUserNoteDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") handleSaveUserHighlightNote();
                }}
                placeholder="Add your own note on this highlighted span…"
                className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-yellow-400/50"
              />
              <button
                type="button"
                onClick={handleSaveUserHighlightNote}
                className="rounded-full bg-yellow-300 text-black px-3.5 py-1.5 text-xs font-semibold hover:bg-yellow-200"
              >
                Pin Highlight
              </button>
            </div>
          )}

          {/* Custom Selection Question Input */}
          {customSelPromptOpen && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                autoFocus
                value={customSelPrompt}
                onChange={(e) => setCustomSelPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && customSelPrompt.trim()) {
                    void handleRunSelectionAssist(
                      "custom",
                      customSelPrompt.trim()
                    );
                  }
                }}
                placeholder="Ask anything about this phrase (e.g. 'Is this opening too dramatic?')…"
                className="flex-1 rounded-xl border border-white/12 bg-black/45 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-white/30"
              />
              <button
                type="button"
                disabled={!customSelPrompt.trim() || selAssistLoading}
                onClick={() =>
                  void handleRunSelectionAssist(
                    "custom",
                    customSelPrompt.trim()
                  )
                }
                className="rounded-full bg-white text-black px-3.5 py-1.5 text-xs font-semibold hover:bg-zinc-200 disabled:opacity-35"
              >
                Ask
              </button>
            </div>
          )}

          {/* Loading or Returned Selection Diagnosis + 1-Click Replacements */}
          {selAssistLoading && (
            <div className="flex items-center gap-2 text-xs text-white/55 pt-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              <span>Analyzing selected span…</span>
            </div>
          )}

          {selAssistResult && (
            <div className="rounded-xl border border-white/10 bg-black/40 p-3 space-y-2">
              <div className="text-xs text-zinc-100 leading-relaxed">
                <span className="font-semibold text-white mr-1.5">
                  Diagnosis:
                </span>
                {selAssistResult.issue}
              </div>
              {selAssistResult.guidance && (
                <div className="text-[11.5px] text-white/60 leading-relaxed">
                  {selAssistResult.guidance}
                </div>
              )}

              {selAssistResult.replacements.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[10.5px] font-mono uppercase tracking-wider text-white/40">
                    Click to replace in text:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {selAssistResult.replacements.map((rep) => {
                      const delta =
                        countWords(rep) - countWords(selection.text);
                      return (
                        <button
                          key={rep}
                          type="button"
                          onClick={() => handleApplySelectionReplacement(rep)}
                          className="text-left inline-flex items-center gap-2 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.10] hover:bg-emerald-500/[0.20] px-3 py-1.5 text-xs text-emerald-100 transition-colors"
                        >
                          <span>{rep}</span>
                          {delta !== 0 && (
                            <span className="font-mono text-[10px] text-emerald-300/80">
                              {delta > 0 ? `+${delta}w` : `${delta}w`}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Editorial Summary Banner when Line-Edit completes */}
      {editorialSummary && matchingAnnotations.length > 0 && (
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-2.5 flex items-start justify-between gap-3 text-xs text-zinc-200">
          <div className="leading-relaxed">
            <span className="font-semibold text-white mr-1.5">
              Line-Edit Verdict:
            </span>
            {editorialSummary}
          </div>
          <button
            type="button"
            onClick={() => setEditorialSummary(null)}
            className="text-white/35 hover:text-white shrink-0 mt-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* =====================================================================
          3. MANUSCRIPT SURFACE + SYNCHRONIZED MARGIN INSPECTOR
         ===================================================================== */}
      <div
        className={`grid gap-4 ${
          matchingAnnotations.length > 0
            ? "grid-cols-1 xl:grid-cols-12"
            : "grid-cols-1"
        }`}
      >
        {/* Main Manuscript Canvas */}
        <div
          className={
            matchingAnnotations.length > 0 ? "xl:col-span-8" : "col-span-1"
          }
        >
          {editorMode === "write" ? (
            /* WRITE MODE: Live Synchronized Pastel Backdrop + Fluid Textarea */
            <div
              className={`relative rounded-2xl border border-white/[0.10] bg-black/40 focus-within:border-white/25 transition-colors overflow-hidden ${minHeightClass}`}
            >
              {/* Synchronized Pastel Highlight Backdrop */}
              {(matchingAnnotations.length > 0 || xrayEnabled) && (
                <div
                  ref={backdropRef}
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-0 p-5 sm:p-6 text-[15.5px] leading-[1.9] whitespace-pre-wrap break-words text-transparent overflow-hidden ${
                    serifFont ? "font-serif" : "font-sans"
                  }`}
                >
                  {segments.map((seg, i) => {
                    if (seg.annotation) {
                      const meta =
                        PROWRITE_ANNOTATION_META[seg.annotation.type] ||
                        PROWRITE_ANNOTATION_META.flow_clarity;
                      const isFocused =
                        focusedAnnotation?.id === seg.annotation.id;
                      return (
                        <mark
                          key={i}
                          style={{
                            backgroundColor: isFocused
                              ? meta.activeBgRgba
                              : meta.bgRgba,
                            borderBottom: `2px solid ${meta.borderRgba}`,
                            color: "transparent",
                            borderRadius: "4px",
                          }}
                        >
                          {seg.text}
                        </mark>
                      );
                    }
                    if (seg.xrayLabel) {
                      return (
                        <mark
                          key={i}
                          style={{
                            backgroundColor: "rgba(244, 63, 94, 0.22)",
                            borderBottom: "1.5px dashed rgba(251, 113, 133, 0.7)",
                            color: "transparent",
                            borderRadius: "3px",
                          }}
                        >
                          {seg.text}
                        </mark>
                      );
                    }
                    return <React.Fragment key={i}>{seg.text}</React.Fragment>;
                  })}
                  {value.endsWith("\n") ? "\n" : ""}
                </div>
              )}

              <textarea
                ref={textareaRef}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                onScroll={syncBackdropScroll}
                onMouseUp={captureSelection}
                onKeyUp={captureSelection}
                placeholder={placeholder}
                className={`relative z-10 w-full h-full ${minHeightClass} bg-transparent p-5 sm:p-6 text-[15.5px] text-zinc-100 placeholder:text-white/25 focus:outline-none leading-[1.9] resize-y selection:bg-white/25 ${
                  serifFont ? "font-serif" : "font-sans"
                }`}
              />
            </div>
          ) : (
            /* INSPECT HIGHLIGHTS MODE: Clickable & Hoverable Inline Marks */
            <div
              onDoubleClick={() => setEditorMode("write")}
              className={`rounded-2xl border border-white/[0.10] bg-black/40 p-5 sm:p-6 text-[15.5px] text-zinc-100 leading-[1.95] whitespace-pre-wrap break-words ${minHeightClass} ${
                serifFont ? "font-serif" : "font-sans"
              }`}
            >
              {!value.trim() ? (
                <span className="text-white/30 italic">
                  Nothing written yet — switch to Write to begin drafting.
                </span>
              ) : (
                segments.map((seg, i) => {
                  if (seg.annotation) {
                    const ann = seg.annotation;
                    const meta =
                      PROWRITE_ANNOTATION_META[ann.type] ||
                      PROWRITE_ANNOTATION_META.flow_clarity;
                    const isFocused = focusedAnnotation?.id === ann.id;
                    return (
                      <mark
                        key={i}
                        onClick={() => setFocusedAnnId(ann.id)}
                        onMouseEnter={() => setFocusedAnnId(ann.id)}
                        style={{
                          backgroundColor: isFocused
                            ? meta.activeBgRgba
                            : meta.bgRgba,
                          borderBottom: `2px solid ${meta.borderRgba}`,
                        }}
                        className="text-white rounded px-0.5 cursor-pointer transition-colors"
                        title={`${meta.label}: ${ann.issue}`}
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  if (seg.xrayLabel) {
                    return (
                      <mark
                        key={i}
                        style={{
                          backgroundColor: "rgba(244, 63, 94, 0.20)",
                          borderBottom: "1.5px dashed rgba(251, 113, 133, 0.75)",
                        }}
                        className="text-rose-100 rounded px-0.5 cursor-help"
                        title={seg.xrayLabel}
                      >
                        {seg.text}
                      </mark>
                    );
                  }
                  return <React.Fragment key={i}>{seg.text}</React.Fragment>;
                })
              )}
              <div className="mt-6 pt-3 border-t border-white/[0.06] flex items-center justify-between text-[11px] font-sans text-white/35">
                <span>
                  Click or hover any highlight to inspect · Double-click anywhere
                  to resume typing
                </span>
                <button
                  type="button"
                  onClick={() => setEditorMode("write")}
                  className="text-white/70 hover:text-white font-medium"
                >
                  Switch to Write →
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Synchronized Margin Annotations Column */}
        {matchingAnnotations.length > 0 && (
          <div className="xl:col-span-4 space-y-2.5 max-h-[520px] overflow-y-auto pr-0.5">
            <div className="flex items-center justify-between px-1 text-[11px] text-white/45">
              <span className="font-mono uppercase tracking-wider">
                Inline Notes ({matchingAnnotations.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  onChangeAnnotations(
                    annotations.filter((a) => a.type === "user_note")
                  )
                }
                className="hover:text-white transition-colors"
              >
                Clear AI notes
              </button>
            </div>

            {matchingAnnotations.map((ann) => {
              const meta =
                PROWRITE_ANNOTATION_META[ann.type] ||
                PROWRITE_ANNOTATION_META.flow_clarity;
              const isFocused = focusedAnnotation?.id === ann.id;
              const quoteWords = countWords(ann.quote);

              return (
                <div
                  key={ann.id}
                  onClick={() => setFocusedAnnId(ann.id)}
                  className={`rounded-2xl border p-3.5 space-y-2 transition-all cursor-pointer ${
                    isFocused
                      ? "border-white/25 bg-white/[0.06] shadow-lg"
                      : "border-white/[0.08] bg-white/[0.02] hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}
                    >
                      <span
                        style={{ backgroundColor: meta.dotHex }}
                        className="h-1.5 w-1.5 rounded-full"
                      />
                      <span>{meta.label}</span>
                    </span>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleResolveAnnotation(ann.id);
                      }}
                      title="Mark resolved / dismiss"
                      className="rounded-full p-1 text-white/35 hover:text-emerald-400 hover:bg-white/[0.06] transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Highlighted Quote */}
                  <div className="text-xs text-white/70 italic border-l-2 border-white/20 pl-2.5 line-clamp-2">
                    &ldquo;{ann.quote}&rdquo;
                  </div>

                  {/* Diagnosis / Issue */}
                  <p className="text-xs text-zinc-100 leading-relaxed">
                    {ann.issue}
                  </p>

                  {ann.guidance && (
                    <p className="text-[11.5px] text-white/55 leading-relaxed">
                      {ann.guidance}
                    </p>
                  )}

                  {/* 1-Click Surgical Replacements */}
                  {ann.replacements && ann.replacements.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-white/35">
                        1-Click Replace:
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ann.replacements.map((rep) => {
                          const delta = countWords(rep) - quoteWords;
                          return (
                            <button
                              key={rep}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleApplyAnnotationReplacement(ann, rep);
                              }}
                              className="text-left inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-500/[0.09] hover:bg-emerald-500/[0.20] px-2.5 py-1 text-[11.5px] text-emerald-100 transition-colors"
                            >
                              <span>{rep}</span>
                              {delta !== 0 && (
                                <span className="font-mono text-[9.5px] text-emerald-300/80">
                                  {delta > 0 ? `+${delta}w` : `${delta}w`}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

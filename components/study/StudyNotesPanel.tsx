"use client";

import React, { useState } from "react";
import {
  BookMarked,
  Check,
  Copy,
  Download,
  ExternalLink,
  Highlighter,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import {
  StudyHighlightColor,
  StudyHighlightNote,
  StudyLessonTurn,
  StudySyllabus,
} from "@/types/study";
import { StudyMarkdown } from "@/components/study/StudyMarkdown";

const HIGHLIGHT_STYLES: Record<
  StudyHighlightColor,
  { border: string; bg: string; dotHex: string; callout: string }
> = {
  yellow: {
    border: "rgba(253, 224, 71, 0.35)",
    bg: "rgba(254, 240, 138, 0.09)",
    dotHex: "#fef08a",
    callout: "quote",
  },
  sky: {
    border: "rgba(125, 211, 252, 0.35)",
    bg: "rgba(186, 230, 253, 0.09)",
    dotHex: "#bae6fd",
    callout: "info",
  },
  emerald: {
    border: "rgba(110, 231, 183, 0.35)",
    bg: "rgba(167, 243, 208, 0.09)",
    dotHex: "#a7f3d0",
    callout: "tip",
  },
  rose: {
    border: "rgba(253, 164, 175, 0.35)",
    bg: "rgba(254, 205, 211, 0.09)",
    dotHex: "#fecdd3",
    callout: "warning",
  },
};

export function buildObsidianMarkdown(syllabus: StudySyllabus): string {
  const today = new Date().toISOString().slice(0, 10);
  const safeTag = syllabus.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const highlights = syllabus.highlights || [];
  const notesheet = (syllabus.notesheetMd || "").trim();

  const lines: string[] = [
    "---",
    `title: "${syllabus.title.replace(/"/g, '\\"')}"`,
    `date: ${today}`,
    `source: kite-flo`,
    `tags: [kite, flo${safeTag ? `, ${safeTag}` : ""}]`,
    "---",
    "",
    `# ${syllabus.title}`,
    "",
  ];

  if (notesheet) {
    lines.push("## Notesheet", "", notesheet, "");
  }

  if (highlights.length > 0) {
    lines.push("## Highlights & Annotations", "");
    for (const h of highlights) {
      const calloutType = HIGHLIGHT_STYLES[h.color]?.callout || "quote";
      const heading = h.subtopicTitle ? ` ${h.subtopicTitle}` : " Highlight";
      lines.push(`> [!${calloutType}]${heading}`);
      for (const qLine of h.quote.split("\n")) {
        lines.push(`> ${qLine}`);
      }
      if (h.annotation?.trim()) {
        lines.push(">");
        lines.push(`> **Note:** ${h.annotation.trim()}`);
      }
      lines.push("");
    }
  }

  return lines.join("\n").trim() + "\n";
}

interface StudyNotesPanelProps {
  syllabus: StudySyllabus;
  activeTurn: StudyLessonTurn | null;
  onUpdateSyllabus: (updates: Partial<StudySyllabus>) => void;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

export const StudyNotesPanel: React.FC<StudyNotesPanelProps> = ({
  syllabus,
  activeTurn,
  onUpdateSyllabus,
  onClose,
  onShowToast,
}) => {
  const [tab, setTab] = useState<"notesheet" | "highlights">("notesheet");
  const [editorMode, setEditorMode] = useState<"live" | "raw">("live");
  const [activeLineIdx, setActiveLineIdx] = useState<number | null>(null);
  const [copied, setCopied] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);

  const highlights = syllabus.highlights || [];
  const notesheet = syllabus.notesheetMd || "";
  const vaultName = syllabus.obsidianVault || "";

  const noteLines = notesheet.length > 0 ? notesheet.split("\n") : [""];

  const commitLines = (nextLines: string[]) => {
    onUpdateSyllabus({ notesheetMd: nextLines.join("\n") });
  };

  const updateLineAt = (idx: number, val: string) => {
    const next = [...noteLines];
    next[idx] = val;
    commitLines(next);
  };

  const handleInsertLessonTakeaways = () => {
    if (!activeTurn) return;
    const subTitle = activeTurn.subtopicTitle || "Current Lesson";
    const takeaways = (activeTurn.keyTakeaways || [])
      .map((t) => `- ${t}`)
      .join("\n");
    const snippet = `\n### ${subTitle}\n${
      takeaways || "- Key intuition:\n- Formula / Rule:\n- Watch out for:"
    }\n`;
    onUpdateSyllabus({
      notesheetMd: `${notesheet.trimEnd()}${notesheet ? "\n" : ""}${snippet}`.trimStart(),
    });
    onShowToast?.(`Inserted "${subTitle}" template into Notesheet`);
  };

  const handleUpdateAnnotation = (id: string, annotation: string) => {
    onUpdateSyllabus({
      highlights: highlights.map((h) =>
        h.id === id ? { ...h, annotation } : h
      ),
    });
  };

  const handleDeleteHighlight = (id: string) => {
    onUpdateSyllabus({
      highlights: highlights.filter((h) => h.id !== id),
    });
  };

  const handleCopyObsidian = async () => {
    const md = buildObsidianMarkdown(syllabus);
    await navigator.clipboard.writeText(md);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    onShowToast?.("Copied Obsidian Markdown to clipboard");
  };

  const handleDownloadMd = () => {
    const md = buildObsidianMarkdown(syllabus);
    const slug = syllabus.title
      .replace(/[^a-zA-Z0-9\s-]/g, "")
      .trim()
      .replace(/\s+/g, " ")
      .slice(0, 60);
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${slug || "Kite-Study-Notes"}.md`;
    a.click();
    URL.revokeObjectURL(url);
    onShowToast?.("Downloaded Obsidian .md note");
  };

  const handleSendToObsidian = () => {
    const md = buildObsidianMarkdown(syllabus);
    const fileName = (syllabus.title || "Kite Flo Notes")
      .replace(/[\\/:*?"<>|]/g, "")
      .trim()
      .slice(0, 80);
    const params = new URLSearchParams();
    if (vaultName.trim()) {
      params.set("vault", vaultName.trim());
    }
    params.set("name", fileName);
    params.set("content", md);
    const uri = `obsidian://new?${params.toString()}`;
    window.location.href = uri;
    onShowToast?.(
      vaultName.trim()
        ? `Opening note in Obsidian vault "${vaultName.trim()}"…`
        : "Opening note directly in Obsidian…"
    );
  };

  return (
    <aside className="w-full lg:w-[360px] xl:w-[390px] shrink-0 lg:sticky lg:top-4 self-start rounded-3xl border border-white/[0.10] bg-[#0c0e14]/90 backdrop-blur-2xl flex flex-col max-h-[calc(100vh-7rem)] overflow-hidden shadow-2xl">
      {/* Header */}
      <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <BookMarked className="w-4 h-4 text-primary shrink-0" />
          <span className="text-xs font-semibold text-white truncate">
            Study Notes &amp; Highlights
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-white/45 hover:text-white hover:bg-white/[0.08] transition-colors"
          title="Close notes panel"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Segmented Tabs */}
      <div className="px-4 pt-3 pb-2 flex items-center justify-between gap-2">
        <div className="grid grid-cols-2 flex-1 rounded-full bg-white/[0.06] p-0.5 text-[11px] font-medium">
          <button
            type="button"
            onClick={() => setTab("notesheet")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1 transition-colors ${
              tab === "notesheet"
                ? "bg-white/[0.14] text-white"
                : "text-white/50 hover:text-white/80"
            }`}
          >
            <StickyNote className="w-3 h-3" />
            <span>Notesheet</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("highlights")}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1 transition-colors ${
              tab === "highlights"
                ? "bg-white/[0.14] text-white"
                : "text-white/50 hover:text-white/80"
            }`}
          >
            <Highlighter className="w-3 h-3" />
            <span>Highlights ({highlights.length})</span>
          </button>
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto px-4 py-2 space-y-3">
        {tab === "notesheet" ? (
          <div className="space-y-2.5 flex flex-col h-full">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-full bg-white/[0.06] p-0.5 text-[10px] font-medium">
                <button
                  type="button"
                  onClick={() => setEditorMode("live")}
                  className={`rounded-full px-2 py-0.5 transition-colors ${
                    editorMode === "live"
                      ? "bg-white/[0.15] text-white"
                      : "text-white/45 hover:text-white/80"
                  }`}
                >
                  Live
                </button>
                <button
                  type="button"
                  onClick={() => setEditorMode("raw")}
                  className={`rounded-full px-2 py-0.5 transition-colors ${
                    editorMode === "raw"
                      ? "bg-white/[0.15] text-white"
                      : "text-white/45 hover:text-white/80"
                  }`}
                >
                  Raw
                </button>
              </div>
              {activeTurn && (
                <button
                  type="button"
                  onClick={handleInsertLessonTakeaways}
                  className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] hover:bg-white/[0.12] px-2.5 py-0.5 text-[10.5px] font-medium text-white/80 transition-colors"
                >
                  <Plus className="w-2.5 h-2.5 text-primary" />
                  <span>Insert Takeaways</span>
                </button>
              )}
            </div>

            {editorMode === "raw" ? (
              <textarea
                rows={14}
                value={notesheet}
                onChange={(e) => onUpdateSyllabus({ notesheetMd: e.target.value })}
                placeholder={`# ${syllabus.title}\n\nWrite Markdown & $LaTeX$ notes here...`}
                className="w-full flex-1 min-h-[280px] rounded-2xl border border-white/[0.09] bg-black/40 p-3 font-mono text-[12px] text-white/90 placeholder:text-white/30 focus:outline-none focus:border-primary/50 leading-relaxed resize-none"
              />
            ) : (
              <div
                onClick={(e) => {
                  if (e.target === e.currentTarget) {
                    const lastIdx = noteLines.length - 1;
                    if (noteLines[lastIdx]?.trim()) {
                      commitLines([...noteLines, ""]);
                      setActiveLineIdx(noteLines.length);
                    } else {
                      setActiveLineIdx(lastIdx);
                    }
                  }
                }}
                className="w-full flex-1 min-h-[280px] rounded-2xl border border-white/[0.09] bg-black/35 p-3.5 space-y-1 cursor-text overflow-y-auto"
              >
                {noteLines.map((line, idx) => {
                  const isEditing = activeLineIdx === idx;
                  if (isEditing) {
                    return (
                      <input
                        key={`edit-${idx}`}
                        type="text"
                        autoFocus
                        value={line}
                        onChange={(e) => updateLineAt(idx, e.target.value)}
                        onBlur={() => setActiveLineIdx(null)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            const next = [...noteLines];
                            next.splice(idx + 1, 0, "");
                            commitLines(next);
                            setActiveLineIdx(idx + 1);
                          } else if (
                            e.key === "Backspace" &&
                            line === "" &&
                            noteLines.length > 1
                          ) {
                            e.preventDefault();
                            const next = noteLines.filter((_, i) => i !== idx);
                            commitLines(next);
                            setActiveLineIdx(Math.max(0, idx - 1));
                          } else if (e.key === "ArrowUp" && idx > 0) {
                            e.preventDefault();
                            setActiveLineIdx(idx - 1);
                          } else if (
                            e.key === "ArrowDown" &&
                            idx < noteLines.length - 1
                          ) {
                            e.preventDefault();
                            setActiveLineIdx(idx + 1);
                          } else if (e.key === "Escape") {
                            setActiveLineIdx(null);
                          }
                        }}
                        placeholder={
                          idx === 0
                            ? "Type Markdown (# Heading, - bullet, **bold**, $x^2$)…"
                            : "Continue typing…"
                        }
                        className="w-full bg-white/[0.06] rounded-lg px-2 py-1 font-mono text-[12px] text-white placeholder:text-white/30 focus:outline-none ring-1 ring-primary/45"
                      />
                    );
                  }

                  if (!line.trim()) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        onClick={() => setActiveLineIdx(idx)}
                        className="min-h-[22px] rounded-lg hover:bg-white/[0.04] px-1.5 flex items-center text-[11.5px] text-white/25 transition-colors"
                      >
                        {idx === 0 && noteLines.length === 1
                          ? "Click here to type live Markdown & $LaTeX$…"
                          : ""}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={`view-${idx}`}
                      onClick={() => setActiveLineIdx(idx)}
                      className="rounded-lg hover:bg-white/[0.05] px-1.5 py-0.5 transition-colors cursor-text [&_.my-4]:my-1.5 [&_h1]:text-base [&_h2]:text-sm [&_h3]:text-[13px] [&_p]:text-[12.5px] [&_li]:text-[12.5px]"
                    >
                      <StudyMarkdown content={line} />
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : highlights.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <Highlighter className="w-5 h-5 text-white/30 mx-auto" />
            <p className="text-xs font-medium text-white/65">
              No highlights yet
            </p>
            <p className="text-[11px] text-white/40 max-w-[240px] mx-auto leading-relaxed">
              Select any sentence or formula in the lesson on the left to highlight and annotate it.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {highlights.map((h) => {
              const st = HIGHLIGHT_STYLES[h.color] || HIGHLIGHT_STYLES.yellow;
              return (
                <div
                  key={h.id}
                  style={{
                    borderColor: st.border,
                    backgroundColor: st.bg,
                  }}
                  className="rounded-2xl border p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        style={{ backgroundColor: st.dotHex }}
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                      />
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-white/55 truncate">
                        {h.subtopicTitle || "Lesson Highlight"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteHighlight(h.id)}
                      className="text-white/35 hover:text-rose-400 transition-colors shrink-0"
                      title="Remove highlight"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                  <blockquote className="text-[11.5px] text-white/90 leading-relaxed border-l-2 border-white/25 pl-2.5 italic">
                    &ldquo;{h.quote}&rdquo;
                  </blockquote>
                  <input
                    type="text"
                    value={h.annotation || ""}
                    onChange={(e) => handleUpdateAnnotation(h.id, e.target.value)}
                    placeholder="Add annotation…"
                    className="w-full rounded-lg border border-white/[0.08] bg-black/35 px-2.5 py-1 text-[11px] text-white/85 placeholder:text-white/35 focus:outline-none focus:border-white/25"
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Obsidian Export Footer */}
      <div className="p-3.5 border-t border-white/[0.08] bg-white/[0.02] space-y-2">
        {vaultOpen && (
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={vaultName}
              onChange={(e) => onUpdateSyllabus({ obsidianVault: e.target.value })}
              placeholder="Obsidian Vault name (optional — blank = default)"
              className="flex-1 rounded-xl border border-white/12 bg-black/45 px-2.5 py-1.5 text-[11px] text-white placeholder:text-white/35 focus:outline-none focus:border-violet-400/50"
            />
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleSendToObsidian}
            className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-xl bg-violet-500 hover:bg-violet-400 px-3 py-2 text-xs font-semibold text-white transition-colors"
            title="Create this note directly inside your Obsidian vault"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Send to Obsidian</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadMd}
            className="rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.12] p-2 text-white/80 transition-colors"
            title="Download .md file"
          >
            <Download className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={handleCopyObsidian}
            className="rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/[0.12] p-2 text-white/80 transition-colors"
            title="Copy Obsidian Markdown"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Copy className="w-3.5 h-3.5" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={() => setVaultOpen((v) => !v)}
          className="w-full text-center text-[10px] text-white/40 hover:text-white/70 transition-colors"
        >
          {vaultName.trim()
            ? `Target vault: "${vaultName.trim()}" (change)`
            : "Set target Obsidian vault name…"}
        </button>
      </div>
    </aside>
  );
};

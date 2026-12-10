"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  BookMarked,
  Check,
  Copy,
  Download,
  ExternalLink,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  List,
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

interface ParsedNoteLine {
  kind: "bullet" | "ordered" | "plain";
  indent: number; // 0..6 (each level = 2 spaces in Markdown)
  marker: string; // "-", "*", "+", or "1."
  text: string;
}

const MAX_INDENT_LEVEL = 6;
const BULLET_GLYPHS = ["•", "◦", "▪"] as const;

function parseNoteLine(raw: string): ParsedNoteLine {
  const expanded = raw.replace(/\t/g, "  ");
  const bulletMatch = expanded.match(/^(\s*)([-*+])(?:\s(.*))?$/);
  if (bulletMatch) {
    // Only treat as bullet if there's a space after the marker OR it's literally just "-" / "  -"
    const hasSpaceAfter = expanded.length > bulletMatch[1].length + 1 && expanded[bulletMatch[1].length + 1] === " ";
    if (hasSpaceAfter) {
      const indent = Math.min(MAX_INDENT_LEVEL, Math.floor(bulletMatch[1].length / 2));
      return {
        kind: "bullet",
        indent,
        marker: bulletMatch[2],
        text: bulletMatch[3] ?? "",
      };
    }
  }

  const orderedMatch = expanded.match(/^(\s*)(\d+\.)\s(.*)$/);
  if (orderedMatch) {
    const indent = Math.min(MAX_INDENT_LEVEL, Math.floor(orderedMatch[1].length / 2));
    return {
      kind: "ordered",
      indent,
      marker: orderedMatch[2],
      text: orderedMatch[3] ?? "",
    };
  }

  return { kind: "plain", indent: 0, marker: "", text: raw };
}

function serializeNoteLine(parsed: ParsedNoteLine): string {
  const pad = "  ".repeat(Math.max(0, Math.min(MAX_INDENT_LEVEL, parsed.indent)));
  if (parsed.kind === "bullet") {
    return `${pad}${parsed.marker || "-"} ${parsed.text}`;
  }
  if (parsed.kind === "ordered") {
    return `${pad}${parsed.marker || "1."} ${parsed.text}`;
  }
  return parsed.text;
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
  const activeInputRef = useRef<HTMLInputElement | null>(null);
  const pendingCaretRef = useRef<number | null>(null);

  const highlights = syllabus.highlights || [];
  const notesheet = syllabus.notesheetMd || "";
  const vaultName = syllabus.obsidianVault || "";

  const noteLines = notesheet.length > 0 ? notesheet.split("\n") : [""];

  useEffect(() => {
    if (activeLineIdx === null) return;
    const el = activeInputRef.current;
    if (!el) return;
    el.focus();
    const pos =
      pendingCaretRef.current !== null
        ? Math.min(pendingCaretRef.current, el.value.length)
        : el.value.length;
    el.setSelectionRange(pos, pos);
    pendingCaretRef.current = null;
  }, [activeLineIdx]);

  const commitLines = (nextLines: string[]) => {
    onUpdateSyllabus({ notesheetMd: nextLines.join("\n") });
  };

  const updateLineAt = (idx: number, val: string) => {
    const next = [...noteLines];
    next[idx] = val;
    commitLines(next);
  };

  const handleToggleBulletAt = (idx: number) => {
    const targetIdx = idx >= 0 && idx < noteLines.length ? idx : noteLines.length - 1;
    const parsed = parseNoteLine(noteLines[targetIdx] ?? "");
    const next = [...noteLines];
    if (parsed.kind === "bullet") {
      next[targetIdx] = parsed.text;
    } else {
      next[targetIdx] = serializeNoteLine({
        kind: "bullet",
        indent: parsed.indent,
        marker: "-",
        text: parsed.text,
      });
    }
    commitLines(next);
    setActiveLineIdx(targetIdx);
  };

  const handleIndentAt = (idx: number, delta: 1 | -1) => {
    const targetIdx = idx >= 0 && idx < noteLines.length ? idx : noteLines.length - 1;
    const parsed = parseNoteLine(noteLines[targetIdx] ?? "");
    const next = [...noteLines];
    if (parsed.kind === "bullet" || parsed.kind === "ordered") {
      const nextIndent = Math.max(0, Math.min(MAX_INDENT_LEVEL, parsed.indent + delta));
      next[targetIdx] = serializeNoteLine({ ...parsed, indent: nextIndent });
    } else if (delta === 1) {
      const prevParsed = targetIdx > 0 ? parseNoteLine(noteLines[targetIdx - 1] ?? "") : null;
      const targetIndent =
        prevParsed && (prevParsed.kind === "bullet" || prevParsed.kind === "ordered")
          ? Math.min(MAX_INDENT_LEVEL, prevParsed.indent + 1)
          : 0;
      next[targetIdx] = serializeNoteLine({
        kind: "bullet",
        indent: targetIndent,
        marker: "-",
        text: parsed.text.trimStart(),
      });
    }
    commitLines(next);
    setActiveLineIdx(targetIdx);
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
              <div className="flex items-center gap-1.5">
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

                {editorMode === "live" && (
                  <div className="inline-flex items-center rounded-full bg-white/[0.05] border border-white/[0.08] p-0.5">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        handleToggleBulletAt(
                          activeLineIdx !== null ? activeLineIdx : noteLines.length - 1
                        )
                      }
                      title="Toggle bullet point (- )"
                      className="rounded-full p-1 text-white/60 hover:text-white hover:bg-white/[0.10] transition-colors"
                    >
                      <List className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        handleIndentAt(
                          activeLineIdx !== null ? activeLineIdx : noteLines.length - 1,
                          -1
                        )
                      }
                      title="Outdent sub-bullet (Shift+Tab)"
                      className="rounded-full p-1 text-white/60 hover:text-white hover:bg-white/[0.10] transition-colors"
                    >
                      <IndentDecrease className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() =>
                        handleIndentAt(
                          activeLineIdx !== null ? activeLineIdx : noteLines.length - 1,
                          1
                        )
                      }
                      title="Indent into sub-bullet (Tab)"
                      className="rounded-full p-1 text-white/60 hover:text-white hover:bg-white/[0.10] transition-colors"
                    >
                      <IndentIncrease className="w-3 h-3" />
                    </button>
                  </div>
                )}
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
                onKeyDown={(e) => {
                  if (e.key === "Tab") {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart;
                    const end = el.selectionEnd;
                    const lineStart = notesheet.lastIndexOf("\n", start - 1) + 1;
                    if (e.shiftKey) {
                      if (notesheet.slice(lineStart, lineStart + 2) === "  ") {
                        const updated =
                          notesheet.slice(0, lineStart) +
                          notesheet.slice(lineStart + 2);
                        onUpdateSyllabus({ notesheetMd: updated });
                        requestAnimationFrame(() => {
                          el.setSelectionRange(
                            Math.max(lineStart, start - 2),
                            Math.max(lineStart, end - 2)
                          );
                        });
                      }
                    } else {
                      const updated =
                        notesheet.slice(0, lineStart) +
                        "  " +
                        notesheet.slice(lineStart);
                      onUpdateSyllabus({ notesheetMd: updated });
                      requestAnimationFrame(() => {
                        el.setSelectionRange(start + 2, end + 2);
                      });
                    }
                  }
                }}
                placeholder={`# ${syllabus.title}\n\n- Main idea\n  - Sub-bullet (press Tab)\n    - Deeper detail`}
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
                className="w-full flex-1 min-h-[280px] rounded-2xl border border-white/[0.09] bg-black/35 p-3.5 space-y-0.5 cursor-text overflow-y-auto"
              >
                {noteLines.map((line, idx) => {
                  const isEditing = activeLineIdx === idx;
                  const parsed = parseNoteLine(line);
                  const isList = parsed.kind === "bullet" || parsed.kind === "ordered";
                  const bulletGlyph =
                    parsed.kind === "bullet"
                      ? BULLET_GLYPHS[parsed.indent % BULLET_GLYPHS.length]
                      : parsed.marker;

                  if (isEditing) {
                    return (
                      <div
                        key={`edit-${idx}`}
                        style={
                          isList
                            ? { paddingLeft: `${parsed.indent * 18}px` }
                            : undefined
                        }
                        className="flex items-center gap-2 rounded-lg bg-white/[0.06] px-2 py-1 ring-1 ring-primary/45"
                      >
                        {isList && (
                          <span
                            className={`select-none shrink-0 text-white/65 ${
                              parsed.kind === "ordered"
                                ? "text-[11px] font-mono min-w-[16px]"
                                : "text-[13px] leading-none w-3 text-center"
                            }`}
                          >
                            {bulletGlyph}
                          </span>
                        )}
                        <input
                          ref={activeInputRef}
                          type="text"
                          autoFocus
                          value={isList ? parsed.text : line}
                          onChange={(e) => {
                            const val = e.target.value;
                            if (isList) {
                              updateLineAt(
                                idx,
                                serializeNoteLine({ ...parsed, text: val })
                              );
                            } else {
                              updateLineAt(idx, val);
                            }
                          }}
                          onBlur={() => setActiveLineIdx(null)}
                          onKeyDown={(e) => {
                            const el = e.currentTarget;
                            const caret = el.selectionStart ?? 0;
                            const selEnd = el.selectionEnd ?? caret;

                            if (e.key === "Tab") {
                              e.preventDefault();
                              handleIndentAt(idx, e.shiftKey ? -1 : 1);
                              return;
                            }

                            if (e.key === "Enter") {
                              e.preventDefault();
                              const next = [...noteLines];

                              if (isList) {
                                // Empty bullet: Google Docs outdents one level, or exits list at level 0
                                if (parsed.text.trim() === "") {
                                  if (parsed.indent > 0) {
                                    next[idx] = serializeNoteLine({
                                      ...parsed,
                                      indent: parsed.indent - 1,
                                    });
                                    commitLines(next);
                                  } else {
                                    next[idx] = "";
                                    commitLines(next);
                                  }
                                  return;
                                }

                                // Non-empty bullet: split at caret and continue same bullet level
                                const before = parsed.text.slice(0, caret);
                                const after = parsed.text.slice(selEnd);
                                next[idx] = serializeNoteLine({
                                  ...parsed,
                                  text: before,
                                });
                                const nextMarker =
                                  parsed.kind === "ordered"
                                    ? `${(parseInt(parsed.marker, 10) || 1) + 1}.`
                                    : parsed.marker;
                                next.splice(
                                  idx + 1,
                                  0,
                                  serializeNoteLine({
                                    ...parsed,
                                    marker: nextMarker,
                                    text: after,
                                  })
                                );
                                commitLines(next);
                                pendingCaretRef.current = 0;
                                setActiveLineIdx(idx + 1);
                                return;
                              }

                              // Plain line: split at caret
                              const before = line.slice(0, caret);
                              const after = line.slice(selEnd);
                              next[idx] = before;
                              next.splice(idx + 1, 0, after);
                              commitLines(next);
                              pendingCaretRef.current = 0;
                              setActiveLineIdx(idx + 1);
                              return;
                            }

                            if (
                              e.key === "Backspace" &&
                              caret === 0 &&
                              selEnd === 0
                            ) {
                              if (isList) {
                                e.preventDefault();
                                const next = [...noteLines];
                                if (parsed.indent > 0) {
                                  // Outdent sub-bullet one level
                                  next[idx] = serializeNoteLine({
                                    ...parsed,
                                    indent: parsed.indent - 1,
                                  });
                                  commitLines(next);
                                  pendingCaretRef.current = 0;
                                } else {
                                  // Convert level-0 bullet into plain text
                                  next[idx] = parsed.text;
                                  commitLines(next);
                                  requestAnimationFrame(() => {
                                    activeInputRef.current?.setSelectionRange(0, 0);
                                  });
                                }
                                return;
                              }

                              if (idx > 0) {
                                e.preventDefault();
                                const next = [...noteLines];
                                const prevParsed = parseNoteLine(next[idx - 1]);
                                const mergePoint =
                                  prevParsed.kind === "bullet" ||
                                  prevParsed.kind === "ordered"
                                    ? prevParsed.text.length
                                    : next[idx - 1].length;
                                if (
                                  prevParsed.kind === "bullet" ||
                                  prevParsed.kind === "ordered"
                                ) {
                                  next[idx - 1] = serializeNoteLine({
                                    ...prevParsed,
                                    text: prevParsed.text + line,
                                  });
                                } else {
                                  next[idx - 1] = next[idx - 1] + line;
                                }
                                next.splice(idx, 1);
                                commitLines(next);
                                pendingCaretRef.current = mergePoint;
                                setActiveLineIdx(idx - 1);
                                return;
                              }
                            }

                            if (e.key === "ArrowUp" && idx > 0) {
                              e.preventDefault();
                              pendingCaretRef.current = caret;
                              setActiveLineIdx(idx - 1);
                            } else if (
                              e.key === "ArrowDown" &&
                              idx < noteLines.length - 1
                            ) {
                              e.preventDefault();
                              pendingCaretRef.current = caret;
                              setActiveLineIdx(idx + 1);
                            } else if (e.key === "Escape") {
                              setActiveLineIdx(null);
                            }
                          }}
                          placeholder={
                            isList
                              ? "Bullet note… (Tab for sub-bullet)"
                              : idx === 0
                                ? 'Type "- " for bullets, # Heading, **bold**, $x^2$…'
                                : "Continue typing…"
                          }
                          className="w-full bg-transparent text-[12.5px] text-white placeholder:text-white/30 focus:outline-none"
                        />
                      </div>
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
                          ? 'Click to type · "- " for bullets · Tab for sub-bullets'
                          : ""}
                      </div>
                    );
                  }

                  if (isList) {
                    return (
                      <div
                        key={`view-${idx}`}
                        onClick={() => setActiveLineIdx(idx)}
                        style={{ paddingLeft: `${parsed.indent * 18 + 6}px` }}
                        className="flex items-start gap-2 rounded-lg hover:bg-white/[0.05] pr-1.5 py-0.5 transition-colors cursor-text"
                      >
                        <span
                          className={`select-none shrink-0 text-white/60 mt-[1px] ${
                            parsed.kind === "ordered"
                              ? "text-[11px] font-mono min-w-[16px]"
                              : "text-[13px] leading-snug w-3 text-center"
                          }`}
                        >
                          {bulletGlyph}
                        </span>
                        <div className="flex-1 min-w-0 [&_p]:my-0 [&_p]:text-[12.5px] [&_p]:leading-snug [&_.my-4]:my-1">
                          {parsed.text.trim() ? (
                            <StudyMarkdown content={parsed.text} />
                          ) : (
                            <span className="text-[12px] text-white/25 italic">
                              Empty bullet
                            </span>
                          )}
                        </div>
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

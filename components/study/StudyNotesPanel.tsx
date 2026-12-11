"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Bold,
  BookMarked,
  Check,
  Copy,
  Download,
  ExternalLink,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Plus,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import {
  StudyHighlightColor,
  StudyLessonTurn,
  StudySyllabus,
} from "@/types/study";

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

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function inlineMarkdownToHtml(text: string): string {
  let html = escapeHtml(text);
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>");
  return html;
}

/**
 * Convert stored Markdown notesheet into clean semantic HTML for the fluid doc editor.
 */
function markdownToHtml(md: string): string {
  const trimmed = md.replace(/\r\n/g, "\n");
  if (!trimmed.trim()) return "";

  const lines = trimmed.split("\n");
  const out: string[] = [];
  const listStack: Array<{ tag: "ul" | "ol"; indent: number }> = [];

  const closeListsTo = (targetIndent: number) => {
    while (
      listStack.length > 0 &&
      listStack[listStack.length - 1].indent > targetIndent
    ) {
      const top = listStack.pop()!;
      out.push(`</${top.tag}>`);
    }
  };

  const closeAllLists = () => {
    while (listStack.length > 0) {
      const top = listStack.pop()!;
      out.push(`</${top.tag}>`);
    }
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\t/g, "  ");
    const ulMatch = line.match(/^(\s*)[-*+]\s(.*)$/);
    const olMatch = line.match(/^(\s*)\d+\.\s(.*)$/);

    if (ulMatch || olMatch) {
      const isUl = Boolean(ulMatch);
      const tag: "ul" | "ol" = isUl ? "ul" : "ol";
      const spaces = (isUl ? ulMatch![1] : olMatch![1]).length;
      const indent = Math.floor(spaces / 2);
      const body = isUl ? ulMatch![2] : olMatch![2];

      closeListsTo(indent);
      if (
        listStack.length > 0 &&
        listStack[listStack.length - 1].indent === indent &&
        listStack[listStack.length - 1].tag !== tag
      ) {
        const prev = listStack.pop()!;
        out.push(`</${prev.tag}>`);
      }
      while (
        listStack.length === 0 ||
        listStack[listStack.length - 1].indent < indent
      ) {
        const nextIndent =
          listStack.length === 0
            ? 0
            : listStack[listStack.length - 1].indent + 1;
        listStack.push({ tag, indent: nextIndent });
        out.push(`<${tag}>`);
      }

      out.push(`<li>${inlineMarkdownToHtml(body) || "<br>"}</li>`);
      continue;
    }

    closeAllLists();

    if (!line.trim()) {
      out.push("<p><br></p>");
      continue;
    }

    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      out.push(`<h3>${inlineMarkdownToHtml(h3[1])}</h3>`);
      continue;
    }
    const h2 = line.match(/^##\s+(.+)$/);
    if (h2) {
      out.push(`<h2>${inlineMarkdownToHtml(h2[1])}</h2>`);
      continue;
    }
    const h1 = line.match(/^#\s+(.+)$/);
    if (h1) {
      out.push(`<h1>${inlineMarkdownToHtml(h1[1])}</h1>`);
      continue;
    }
    const bq = line.match(/^>\s?(.*)$/);
    if (bq) {
      out.push(`<blockquote>${inlineMarkdownToHtml(bq[1])}</blockquote>`);
      continue;
    }

    out.push(`<p>${inlineMarkdownToHtml(line)}</p>`);
  }

  closeAllLists();
  return out.join("");
}

/**
 * Convert the fluid contentEditable DOM back into clean, Obsidian-ready Markdown.
 */
function htmlToMarkdown(root: HTMLElement): string {
  const serializeInline = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent || "").replace(/\u00a0/g, " ");
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return "";
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();
    if (tag === "br") return "";
    if (tag === "ul" || tag === "ol") return "";

    const inner = Array.from(el.childNodes).map(serializeInline).join("");
    if (tag === "strong" || tag === "b") return inner ? `**${inner}**` : "";
    if (tag === "em" || tag === "i") return inner ? `*${inner}*` : "";
    if (tag === "code") return inner ? `\`${inner}\`` : "";
    return inner;
  };

  const lines: string[] = [];

  const walkList = (listEl: HTMLElement, depth: number) => {
    const isOrdered = listEl.tagName.toLowerCase() === "ol";
    let itemNum = 1;

    for (const child of Array.from(listEl.children)) {
      const tag = child.tagName.toLowerCase();
      if (tag === "ul" || tag === "ol") {
        // Browsers often nest <ul> directly inside <ul> on execCommand("indent")
        walkList(child as HTMLElement, depth + 1);
      } else if (tag === "li") {
        const li = child as HTMLElement;
        const textParts: string[] = [];
        const nestedLists: HTMLElement[] = [];

        for (const sub of Array.from(li.childNodes)) {
          if (
            sub.nodeType === Node.ELEMENT_NODE &&
            ((sub as HTMLElement).tagName.toLowerCase() === "ul" ||
              (sub as HTMLElement).tagName.toLowerCase() === "ol")
          ) {
            nestedLists.push(sub as HTMLElement);
          } else {
            textParts.push(serializeInline(sub));
          }
        }

        const pad = "  ".repeat(depth);
        const marker = isOrdered ? `${itemNum++}.` : "-";
        const text = textParts.join("").trim();
        lines.push(`${pad}${marker} ${text}`);

        for (const nested of nestedLists) {
          walkList(nested, depth + 1);
        }
      }
    }
  };

  const walkBlock = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const txt = (node.textContent || "").replace(/\u00a0/g, " ").trim();
      if (txt) lines.push(txt);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.tagName.toLowerCase();

    if (tag === "ul" || tag === "ol") {
      walkList(el, 0);
      return;
    }
    if (tag === "h1") {
      lines.push(`# ${serializeInline(el).trim()}`);
      return;
    }
    if (tag === "h2") {
      lines.push(`## ${serializeInline(el).trim()}`);
      return;
    }
    if (tag === "h3" || tag === "h4") {
      lines.push(`### ${serializeInline(el).trim()}`);
      return;
    }
    if (tag === "blockquote") {
      const txt = serializeInline(el).trim();
      if (txt) lines.push(`> ${txt}`);
      return;
    }
    if (tag === "p" || tag === "div") {
      // Check if div wraps block children
      const hasBlockChild = Array.from(el.children).some((c) =>
        ["p", "div", "ul", "ol", "h1", "h2", "h3", "blockquote"].includes(
          c.tagName.toLowerCase()
        )
      );
      if (hasBlockChild) {
        Array.from(el.childNodes).forEach(walkBlock);
        return;
      }
      const txt = serializeInline(el).trim();
      lines.push(txt);
      return;
    }
    const fallback = serializeInline(el).trim();
    if (fallback) lines.push(fallback);
  };

  Array.from(root.childNodes).forEach(walkBlock);

  // Trim trailing empty lines
  while (lines.length > 0 && lines[lines.length - 1] === "") {
    lines.pop();
  }
  return lines.join("\n");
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
  const [copied, setCopied] = useState(false);
  const [vaultOpen, setVaultOpen] = useState(false);

  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastSyncedMdRef = useRef<string | null>(null);

  const highlights = syllabus.highlights || [];
  const notesheet = syllabus.notesheetMd || "";
  const vaultName = syllabus.obsidianVault || "";

  // Populate the doc editor when switching syllabi, opening the tab, or receiving external inserts
  useEffect(() => {
    if (tab !== "notesheet") return;
    const el = editorRef.current;
    if (!el) return;
    if (lastSyncedMdRef.current === notesheet) return;
    el.innerHTML = markdownToHtml(notesheet);
    lastSyncedMdRef.current = notesheet;
  }, [notesheet, syllabus.id, tab]);

  // Reset sync tracker when switching tabs so returning to Notesheet hydrates the DOM
  useEffect(() => {
    if (tab !== "notesheet") {
      lastSyncedMdRef.current = null;
    }
  }, [tab]);

  const syncFromDom = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const md = htmlToMarkdown(el);
    lastSyncedMdRef.current = md;
    onUpdateSyllabus({ notesheetMd: md });
  }, [onUpdateSyllabus]);

  const runDocCommand = (cmd: string, value?: string) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    document.execCommand(cmd, false, value);
    syncFromDom();
  };

  const handleEditorKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    // Tab / Shift+Tab for nested sub-bullets (Google Docs style)
    if (e.key === "Tab") {
      e.preventDefault();
      document.execCommand(e.shiftKey ? "outdent" : "indent");
      syncFromDom();
      return;
    }

    // Auto-convert "- ", "* ", "1. ", "# ", "## ", "### ", "> " on Space
    if (e.key === " ") {
      const sel = window.getSelection();
      if (!sel || !sel.isCollapsed || !sel.anchorNode) return;
      const anchorNode = sel.anchorNode;
      if (anchorNode.nodeType !== Node.TEXT_NODE) return;

      const offset = sel.anchorOffset;
      const beforeText = (anchorNode.textContent || "").slice(0, offset);

      // Only trigger at the very beginning of a line/block
      const parentEl = anchorNode.parentElement;
      const inList = Boolean(parentEl?.closest("li"));

      const removeTriggerText = () => {
        const range = document.createRange();
        range.setStart(anchorNode, 0);
        range.setEnd(anchorNode, offset);
        range.deleteContents();
      };

      if (!inList && (beforeText === "-" || beforeText === "*" || beforeText === "+")) {
        e.preventDefault();
        removeTriggerText();
        document.execCommand("insertUnorderedList");
        syncFromDom();
        return;
      }

      if (!inList && beforeText === "1.") {
        e.preventDefault();
        removeTriggerText();
        document.execCommand("insertOrderedList");
        syncFromDom();
        return;
      }

      if (!inList && (beforeText === "#" || beforeText === "##" || beforeText === "###")) {
        e.preventDefault();
        const tag = beforeText === "#" ? "h1" : beforeText === "##" ? "h2" : "h3";
        removeTriggerText();
        document.execCommand("formatBlock", false, tag);
        syncFromDom();
        return;
      }

      if (!inList && beforeText === ">") {
        e.preventDefault();
        removeTriggerText();
        document.execCommand("formatBlock", false, "blockquote");
        syncFromDom();
        return;
      }
    }
  };

  const handleEditorPaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const plain = e.clipboardData.getData("text/plain");
    document.execCommand("insertText", false, plain);
    syncFromDom();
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
    const nextMd = `${notesheet.trimEnd()}${notesheet ? "\n" : ""}${snippet}`.trimStart();
    lastSyncedMdRef.current = null;
    onUpdateSyllabus({ notesheetMd: nextMd });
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
      <div className="flex-1 overflow-y-auto px-4 py-2 flex flex-col">
        {tab === "notesheet" ? (
          <div className="flex-1 flex flex-col min-h-[320px]">
            {/* Minimal Google Docs-style formatting bar */}
            <div className="flex items-center justify-between gap-1.5 pb-2 mb-2 border-b border-white/[0.07]">
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runDocCommand("bold")}
                  title="Bold (⌘B)"
                  className="rounded-lg p-1.5 text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <Bold className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runDocCommand("italic")}
                  title="Italic (⌘I)"
                  className="rounded-lg p-1.5 text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <Italic className="w-3.5 h-3.5" />
                </button>
                <span className="mx-1 h-3.5 w-px bg-white/10" />
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runDocCommand("insertUnorderedList")}
                  title="Bulleted list (- )"
                  className="rounded-lg p-1.5 text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runDocCommand("insertOrderedList")}
                  title="Numbered list (1. )"
                  className="rounded-lg p-1.5 text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <ListOrdered className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runDocCommand("outdent")}
                  title="Outdent (Shift+Tab)"
                  className="rounded-lg p-1.5 text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <IndentDecrease className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => runDocCommand("indent")}
                  title="Indent sub-bullet (Tab)"
                  className="rounded-lg p-1.5 text-white/55 hover:text-white hover:bg-white/[0.08] transition-colors"
                >
                  <IndentIncrease className="w-3.5 h-3.5" />
                </button>
              </div>

              {activeTurn && (
                <button
                  type="button"
                  onClick={handleInsertLessonTakeaways}
                  className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.10] px-2.5 py-1 text-[10.5px] font-medium text-white/75 transition-colors shrink-0"
                >
                  <Plus className="w-2.5 h-2.5 text-primary" />
                  <span>Takeaways</span>
                </button>
              )}
            </div>

            {/* Fluid continuous document canvas (no boxed lines) */}
            <div
              ref={editorRef}
              contentEditable
              suppressContentEditableWarning
              spellCheck
              onInput={syncFromDom}
              onKeyDown={handleEditorKeyDown}
              onPaste={handleEditorPaste}
              data-placeholder="Start typing notes… (type - for bullets, Tab for sub-bullets)"
              className="flex-1 min-h-[280px] px-1 py-1 text-[13px] text-white/90 leading-relaxed focus:outline-none cursor-text empty:before:content-[attr(data-placeholder)] empty:before:text-white/30 empty:before:pointer-events-none [&_p]:my-1 [&_h1]:text-base [&_h1]:font-bold [&_h1]:text-white [&_h1]:mt-3 [&_h1]:mb-1 [&_h2]:text-sm [&_h2]:font-semibold [&_h2]:text-white [&_h2]:mt-2.5 [&_h2]:mb-1 [&_h3]:text-[13px] [&_h3]:font-semibold [&_h3]:text-white/95 [&_h3]:mt-2 [&_h3]:mb-0.5 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-1 [&_ul_ul]:list-[circle] [&_ul_ul]:my-0.5 [&_ul_ul_ul]:list-[square] [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-1 [&_li]:my-0.5 [&_strong]:font-semibold [&_strong]:text-white [&_em]:italic [&_code]:bg-white/10 [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_code]:font-mono [&_code]:text-[11.5px] [&_blockquote]:border-l-2 [&_blockquote]:border-white/25 [&_blockquote]:pl-3 [&_blockquote]:italic [&_blockquote]:text-white/75"
            />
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

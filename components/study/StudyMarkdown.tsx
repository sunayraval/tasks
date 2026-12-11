"use client";

import React from "react";
import katex from "katex";
import { StudyCommonsDiagramCard } from "@/components/study/StudyCommonsDiagramCard";
import {
  StudyMiniRecallCard,
  parseMiniRecallJson,
} from "@/components/study/StudyMiniRecallCard";
import {
  UniversalBlockRenderer,
  parseUniversalBlock,
} from "@/components/blocks/UniversalBlockRenderer";

interface StudyMarkdownProps {
  content: string;
  className?: string;
}

function renderLatexToHtml(latex: string, displayMode: boolean): string {
  try {
    return katex.renderToString(latex.trim(), {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return latex;
  }
}

/**
 * Repairs control characters produced when an LLM outputs single-backslash LaTeX
 * inside JSON strings (e.g. "\begin" -> backspace + "egin", "\frac" -> form-feed + "rac").
 */
function repairJsonBrokenLatex(str: string): string {
  return str
    .replace(/\u0008(egin|matrix|ar|eta|ig|inom|oldsymbol|oxed|ullet)\b/g, "\\b$1")
    .replace(/\u000c(rac|orall)\b/g, "\\f$1")
    .replace(/\u000d(ight|ho|angle|ceil|floor)\b/g, "\\r$1")
    .replace(/\u0009(ext|imes|heta|au|an|o|riangle|ilde|op|herefore)\b/g, "\\t$1");
}

const STRONG_LATEX_CMD_RE =
  /\\(?:begin\{|end\{|left[\s\\(\[{|.]|right[\s\\)\]}|.]|middle[\s\\|.]|frac\{|dfrac\{|tfrac\{|sqrt[\[{]|mathbb\{|mathbf\{|mathcal\{|mathrm\{|text\{|vec\{|hat\{|bar\{|overline\{|underline\{|sum\b|prod\b|int\b|lim\b|cdot\b|times\b|leq?\b|geq?\b|neq?\b|approx\b|equiv\b|in\b|notin\b|subset(?:eq)?\b|cup\b|cap\b|emptyset\b|infty\b|partial\b|nabla\b|pm\b|mp\b|rightarrow\b|leftarrow\b|Rightarrow\b|Leftarrow\b|leftrightarrow\b|mapsto\b|alpha\b|beta\b|gamma\b|delta\b|epsilon\b|varepsilon\b|lambda\b|theta\b|mu\b|pi\b|sigma\b|phi\b|omega\b|Delta\b|Sigma\b|Omega\b|det\b|dim\b|ker\b|span\b|perp\b|parallel\b)/;

/**
 * Automatically wraps bare (un-delimited) LaTeX expressions in `$...$` so options like
 * `H = \left\{ \begin{bmatrix} x \\ y \end{bmatrix} \middle| x + y = 0 \right\}`
 * ALWAYS render cleanly via KaTeX even if an LLM omits `$ ... $` delimiters.
 */
function autoWrapBareLatexSegment(segment: string): string {
  if (!segment || !STRONG_LATEX_CMD_RE.test(segment)) return segment;

  const trimmed = segment.trim();

  // Case 1: Whole segment is a math expression (e.g. MCQ option or standalone equation)
  // Check that it doesn't contain long stretches of plain English prose (4+ consecutive 4+ letter words).
  const withoutLatexCmds = trimmed
    .replace(/\\(?:begin|end)\{[^}]+\}/g, " ")
    .replace(/\\[a-zA-Z]+/g, " ");
  const hasProseRun = /\b[A-Za-z]{4,}\s+[A-Za-z]{4,}\s+[A-Za-z]{4,}\s+[A-Za-z]{4,}\b/.test(
    withoutLatexCmds
  );
  if (!hasProseRun && trimmed.length <= 420) {
    const leadWs = segment.slice(0, segment.indexOf(trimmed));
    const trailWs = segment.slice(segment.indexOf(trimmed) + trimmed.length);
    return `${leadWs}$${trimmed}$${trailWs}`;
  }

  // Case 2: Mixed English prose + bare LaTeX fragments
  let out = segment;

  // 2a. Wrap optional LHS + \left ... \right spans (handles nested \begin{...}...\end{...})
  out = out.replace(
    /(?:[A-Za-z](?:_[A-Za-z0-9{}]+)?\s*=\s*)?\\left[\s\\(\[{|.][\s\S]+?\\right[\s\\)\]}|.]/g,
    (m) => `$${m.trim()}$`
  );

  // 2b. Wrap any remaining standalone \begin{env}...\end{env} not already inside $...$
  const protectAndReplace = (
    input: string,
    re: RegExp,
    replacer: (m: string) => string
  ): string => {
    const chunks = input.split(/(\$[^$]+\$)/g);
    return chunks
      .map((chunk, i) => (i % 2 === 1 ? chunk : chunk.replace(re, replacer)))
      .join("");
  };

  out = protectAndReplace(
    out,
    /(?:[A-Za-z](?:_[A-Za-z0-9{}]+)?\s*=\s*)?\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\1\}/g,
    (m) => `$${m.trim()}$`
  );

  // 2c. Wrap common bare inline commands with arguments (e.g. \mathbb{R}^2, \frac{a}{b}, \sqrt{x}, \vec{v}, \lambda_1)
  out = protectAndReplace(
    out,
    /\\(?:(?:d|t)?frac\{[^{}]+\}\{[^{}]+\}|(?:mathbb|mathbf|mathcal|mathrm|vec|hat|bar|sqrt)\{[^{}]+\}(?:[\^_](?:\{[^{}]+\}|[A-Za-z0-9]))*|(?:alpha|beta|gamma|delta|epsilon|varepsilon|lambda|theta|mu|pi|sigma|phi|omega|Delta|Sigma|Omega|infty)(?:[\^_](?:\{[^{}]+\}|[A-Za-z0-9]))*|(?:leq?|geq?|neq?|approx|equiv|in|notin|subset(?:eq)?|rightarrow|leftarrow|Rightarrow|mapsto|cdot|times|pm|mp)\b)/g,
    (m) => `$${m}$`
  );

  return out;
}

function normalizeBareLatex(raw: string): string {
  const repaired = repairJsonBrokenLatex(raw);
  if (!repaired.includes("\\")) return repaired;

  // Split by already-delimited math or code spans so we only inspect plain text segments
  const delimitedRe =
    /(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?:[^$\n]|\n(?!\n))+\$|`[^`]+`)/g;
  const parts = repaired.split(delimitedRe);
  return parts
    .map((part, idx) => (idx % 2 === 1 ? part : autoWrapBareLatexSegment(part)))
    .join("");
}

/**
 * Coerces unknown input cleanly and closes or strips any dangling odd `$` math token
 * (e.g. from older truncated quiz labels like "Quiz 1: $G_1 \ri...").
 */
export function sanitizeBrokenTitleMath(raw: unknown): string {
  const str0 = typeof raw === "string" ? raw : raw == null ? "" : String(raw);
  if (!str0) return "";
  const str = repairJsonBrokenLatex(str0);
  // Count unescaped $ signs (ignoring $$ pairs when counting parity)
  const withoutEscaped = str.replace(/\\\$/g, "  ").replace(/\$\$/g, "  ");
  const dollarMatches = withoutEscaped.match(/\$/g);
  if (dollarMatches && dollarMatches.length % 2 === 1) {
    const lastIdx = str.lastIndexOf("$");
    if (lastIdx !== -1) {
      const tail = str.slice(lastIdx + 1);
      // If it ended in "..." due to truncation, strip the broken unfinished math fragment
      if (tail.endsWith("...") || tail.endsWith("…")) {
        return `${str.slice(0, lastIdx).trim()}…`;
      }
      return `${str.slice(0, lastIdx)}${tail}`;
    }
  }
  return str;
}

/**
 * Renders inline formatting:
 * - $$...$$ or \[...\] block math inside inline lines
 * - $...$ or \(...\) inline math (including multi-line matrices)
 * - Bare unwrapped LaTeX (auto-detected & rendered via KaTeX)
 * - **bold**
 * - *italic*
 * - `code`
 */
export function renderStudyInline(
  text: unknown,
  depth = 0
): React.ReactNode[] {
  const normalizedRaw = sanitizeBrokenTitleMath(text);
  if (!normalizedRaw) return [];
  if (depth > 3) return [normalizedRaw];

  // Normalize stray unmatched leading bold-label like "Common exam pitfall:** ..."
  let normalized = normalizeBareLatex(normalizedRaw);
  const boldMarkerCount = (normalized.match(/\*\*/g) || []).length;
  if (
    boldMarkerCount % 2 === 1 &&
    !/^\s*\*\*/.test(normalized) &&
    /^([^*\n]{2,60}:)\*\*/.test(normalized)
  ) {
    normalized = normalized.replace(/^([^*\n]{2,60}:)\*\*/, "**$1**");
  }
  const parts: React.ReactNode[] = [];
  // Match $$...$$, $...$ (allowing single newlines for matrices), \(...\), \[...\], **...**, `...`, *...*
  const tokenRegex =
    /(\$\$[\s\S]+?\$\$|\$(?:[^$\n]|\n(?!\n))+\$|\\\([\s\S]+?\\\)|\\\[[\s\S]+?\\\]|\*\*[^*]+\*\*|`[^`]+`|\*[^*\n]+\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(normalized)) !== null) {
    if (match.index > lastIndex) {
      parts.push(normalized.slice(lastIndex, match.index));
    }
    const token = match[0];

    if (
      (token.startsWith("$$") && token.endsWith("$$")) ||
      (token.startsWith("\\[") && token.endsWith("\\]"))
    ) {
      const expr = token.slice(2, -2);
      const html = renderLatexToHtml(expr, true);
      parts.push(
        <span
          key={`bmath-${match.index}`}
          className="my-2 block overflow-x-auto rounded-lg bg-black/35 px-3 py-2 text-center text-highlight"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (
      (token.startsWith("$") && token.endsWith("$")) ||
      (token.startsWith("\\(") && token.endsWith("\\)"))
    ) {
      const expr = token.startsWith("$")
        ? token.slice(1, -1)
        : token.slice(2, -2);
      const html = renderLatexToHtml(expr, false);
      parts.push(
        <span
          key={`imath-${match.index}`}
          className="inline-block px-0.5 text-highlight"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    } else if (token.startsWith("**") && token.endsWith("**")) {
      const inner = token.slice(2, -2);
      parts.push(
        <strong
          key={`bold-${match.index}`}
          className="font-semibold text-white"
        >
          {inner.includes("$") || inner.includes("\\(")
            ? renderStudyInline(inner, depth + 1)
            : inner}
        </strong>
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      parts.push(
        <code
          key={`code-${match.index}`}
          className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[12px] text-highlight border border-white/10"
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith("*") && token.endsWith("*")) {
      const inner = token.slice(1, -1);
      parts.push(
        <em key={`em-${match.index}`} className="italic text-zinc-200">
          {inner.includes("$") || inner.includes("\\(")
            ? renderStudyInline(inner, depth + 1)
            : inner}
        </em>
      );
    } else {
      parts.push(token);
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < normalized.length) {
    parts.push(normalized.slice(lastIndex));
  }

  return parts;
}

/**
 * Title-safe inline formatter that converts any accidental `$$...$$` display math to inline `$...$`
 * so titles in sidebars, headers, and cards never wrap onto a block box.
 */
export function renderStudyTitle(raw: unknown): React.ReactNode[] {
  const clean = sanitizeBrokenTitleMath(raw).replace(/\$\$([^$]+)\$\$/g, "$$$1$");
  return renderStudyInline(clean, 0);
}

export const StudyMarkdown: React.FC<StudyMarkdownProps> = ({
  content,
  className = "",
}) => {
  const safeContent =
    typeof content === "string"
      ? content
      : content == null
      ? ""
      : String(content);
  const lines = safeContent.split("\n");
  const blocks: React.ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const line = lines[idx];
    const trimmed = line.trim();

    if (!trimmed) {
      idx++;
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(
        <hr key={`hr-${idx}`} className="my-3 border-t border-white/10" />
      );
      idx++;
      continue;
    }

    // Multi-line $$ or \[ block math
    if (
      (trimmed.startsWith("$$") && !trimmed.slice(2).includes("$$")) ||
      (trimmed.startsWith("\\[") && !trimmed.slice(2).includes("\\]"))
    ) {
      const isBracket = trimmed.startsWith("\\[");
      const endToken = isBracket ? "\\]" : "$$";
      const mathLines: string[] = [trimmed.slice(2)];
      idx++;
      while (idx < lines.length && !lines[idx].trim().includes(endToken)) {
        mathLines.push(lines[idx]);
        idx++;
      }
      if (idx < lines.length) {
        mathLines.push(
          lines[idx]
            .trim()
            .replace(isBracket ? /\\\]$/ : /\$\$$/, "")
        );
        idx++;
      }
      const html = renderLatexToHtml(mathLines.join("\n"), true);
      blocks.push(
        <div
          key={`mathblock-${idx}`}
          className="my-4 overflow-x-auto rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-4 text-center text-highlight shadow-inner"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
      continue;
    }

    // Bare LaTeX environment block (e.g. \begin{bmatrix} ... \end{bmatrix})
    const bareEnvMatch = /^\\begin\{(bmatrix|pmatrix|vmatrix|Bmatrix|Vmatrix|matrix|array|aligned|align\*?|cases)\}/.exec(
      trimmed
    );
    if (bareEnvMatch) {
      const envName = bareEnvMatch[1];
      const endEnv = `\\end{${envName}}`;
      const envLines: string[] = [trimmed];
      if (!trimmed.includes(endEnv)) {
        idx++;
        while (idx < lines.length && !lines[idx].includes(endEnv)) {
          envLines.push(lines[idx]);
          idx++;
        }
        if (idx < lines.length) {
          envLines.push(lines[idx]);
          idx++;
        }
      } else {
        idx++;
      }
      const html = renderLatexToHtml(envLines.join("\n"), true);
      blocks.push(
        <div
          key={`mathenv-${idx}`}
          className="my-4 overflow-x-auto rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-4 text-center text-highlight shadow-inner"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
      continue;
    }

    // Single-line $$...$$ or \[...\] block math
    if (
      ((trimmed.startsWith("$$") && trimmed.endsWith("$$")) ||
        (trimmed.startsWith("\\[") && trimmed.endsWith("\\]"))) &&
      trimmed.length > 4
    ) {
      const html = renderLatexToHtml(trimmed.slice(2, -2), true);
      blocks.push(
        <div
          key={`mathsingle-${idx}`}
          className="my-4 overflow-x-auto rounded-2xl border border-white/[0.08] bg-white/[0.025] px-5 py-4 text-center text-highlight shadow-inner"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
      idx++;
      continue;
    }

    // Inline Active Recall Mini-Check: <RECALL>{...}</RECALL> or :::recall ... :::
    if (/^<RECALL>/i.test(trimmed) || /^:::recall\b/i.test(trimmed)) {
      const isFence = /^:::recall\b/i.test(trimmed);
      const closeRe = isFence ? /^:::\s*$/ : /<\/RECALL>/i;
      const afterOpen = isFence
        ? trimmed.replace(/^:::recall\b/i, "")
        : trimmed.replace(/^<RECALL>/i, "");
      const bodyLines: string[] = [];

      if (!isFence && /<\/RECALL>/i.test(afterOpen)) {
        bodyLines.push(afterOpen.replace(/<\/RECALL>[\s\S]*$/i, ""));
        idx++;
      } else {
        if (afterOpen.trim()) bodyLines.push(afterOpen);
        idx++;
        while (idx < lines.length && !closeRe.test(lines[idx].trim())) {
          bodyLines.push(lines[idx]);
          idx++;
        }
        if (idx < lines.length) {
          if (!isFence) {
            bodyLines.push(lines[idx].replace(/<\/RECALL>[\s\S]*$/i, ""));
          }
          idx++;
        }
      }

      const parsedRecall = parseMiniRecallJson(bodyLines.join("\n"));
      if (parsedRecall) {
        blocks.push(
          <StudyMiniRecallCard
            key={`recall-${idx}`}
            payload={parsedRecall}
            renderInline={renderStudyInline}
          />
        );
      }
      continue;
    }

    // Universal Modular Skill Block: <BLOCK type="matrix_fill|slope_field|step_table" mode="info|question">{...}</BLOCK>
    const blockOpenMatch = /^<BLOCK\s+([^>]+)>/i.exec(trimmed);
    if (blockOpenMatch) {
      const attrs = blockOpenMatch[1] || "";
      const typeMatch = /type=["']([^"']+)["']/i.exec(attrs);
      const modeMatch = /mode=["']([^"']+)["']/i.exec(attrs);
      const afterOpen = trimmed.slice(blockOpenMatch[0].length);
      const bodyLines: string[] = [];

      if (/<\/BLOCK>/i.test(afterOpen)) {
        bodyLines.push(afterOpen.replace(/<\/BLOCK>[\s\S]*$/i, ""));
        idx++;
      } else {
        if (afterOpen.trim()) bodyLines.push(afterOpen);
        idx++;
        while (idx < lines.length && !/<\/BLOCK>/i.test(lines[idx])) {
          bodyLines.push(lines[idx]);
          idx++;
        }
        if (idx < lines.length) {
          bodyLines.push(lines[idx].replace(/<\/BLOCK>[\s\S]*$/i, ""));
          idx++;
        }
      }

      const parsed = parseUniversalBlock(
        typeMatch?.[1] || "",
        modeMatch?.[1],
        bodyLines.join("\n")
      );
      if (parsed) {
        blocks.push(
          <UniversalBlockRenderer key={`ublock-${idx}`} block={parsed} />
        );
      }
      continue;
    }

    // Inline Wikimedia Commons Diagram placed right in context: {{IMAGE: query | caption}} or [IMAGE: query | caption]
    const inlineImgMatch =
      /^(?:\{\{\s*IMAGE\s*:\s*([^}]+)\}\}|\[\s*IMAGE\s*:\s*([^\]]+)\])$/i.exec(
        trimmed
      );
    if (inlineImgMatch) {
      const rawSpec = (inlineImgMatch[1] || inlineImgMatch[2] || "").trim();
      const [rawQuery, ...captionParts] = rawSpec.split("|");
      const query = (rawQuery || "").trim();
      const caption = captionParts.join("|").trim() || undefined;
      if (query.length >= 2) {
        blocks.push(
          <div
            key={`inline-img-${idx}-${query}`}
            className="my-5 rounded-2xl border border-white/[0.08] bg-white/[0.02] p-3.5"
          >
            <StudyCommonsDiagramCard
              initialQuery={query}
              caption={caption}
              embedded
            />
          </div>
        );
      }
      idx++;
      continue;
    }

    // Code block
    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      idx++;
      while (idx < lines.length && !lines[idx].trim().startsWith("```")) {
        codeLines.push(lines[idx]);
        idx++;
      }
      idx++; // skip closing ```
      blocks.push(
        <div
          key={`code-${idx}`}
          className="my-3 overflow-hidden rounded-xl border border-white/10 bg-black/55"
        >
          {lang && (
            <div className="border-b border-white/10 bg-white/5 px-3 py-1 text-[10px] font-mono uppercase tracking-wider text-white/60">
              {lang}
            </div>
          )}
          <pre className="overflow-x-auto p-3.5 font-mono text-xs text-highlight leading-relaxed">
            <code>{codeLines.join("\n")}</code>
          </pre>
        </div>
      );
      continue;
    }

    // Markdown Table
    if (
      trimmed.startsWith("|") &&
      idx + 1 < lines.length &&
      lines[idx + 1].trim().startsWith("|") &&
      lines[idx + 1].includes("---")
    ) {
      const parseRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());

      const headers = parseRow(trimmed);
      idx += 2; // skip header + separator
      const rows: string[][] = [];
      while (idx < lines.length && lines[idx].trim().startsWith("|")) {
        rows.push(parseRow(lines[idx]));
        idx++;
      }

      blocks.push(
        <div
          key={`table-${idx}`}
          className="my-3 overflow-x-auto rounded-xl border border-white/15 bg-black/35"
        >
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-white/15 bg-white/5">
                {headers.map((h, hIdx) => (
                  <th
                    key={hIdx}
                    className="px-3.5 py-2.5 font-semibold text-highlight"
                  >
                    {renderStudyInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {rows.map((row, rIdx) => (
                <tr key={rIdx} className="hover:bg-white/5 transition-colors">
                  {row.map((cell, cIdx) => (
                    <td key={cIdx} className="px-3.5 py-2 text-zinc-200">
                      {renderStudyInline(cell)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    // Headings
    if (trimmed.startsWith("### ")) {
      blocks.push(
        <h4
          key={`h3-${idx}`}
          className="mt-6 mb-2 text-[15px] sm:text-base font-semibold text-white tracking-tight"
        >
          {renderStudyInline(trimmed.slice(4))}
        </h4>
      );
      idx++;
      continue;
    }

    if (trimmed.startsWith("## ") || trimmed.startsWith("# ")) {
      const headingText = trimmed.replace(/^#{1,2}\s+/, "");
      blocks.push(
        <h3
          key={`h2-${idx}`}
          className="mt-7 mb-3 pb-2 border-b border-white/[0.07] text-base sm:text-lg font-semibold text-white tracking-tight"
        >
          {renderStudyInline(headingText)}
        </h3>
      );
      idx++;
      continue;
    }

    // Blockquote / Callout
    if (trimmed.startsWith(">")) {
      const quoteLines: string[] = [];
      while (idx < lines.length && lines[idx].trim().startsWith(">")) {
        quoteLines.push(lines[idx].trim().replace(/^>\s?/, ""));
        idx++;
      }
      blocks.push(
        <blockquote
          key={`quote-${idx}`}
          className="my-4 rounded-2xl border border-primary/25 bg-primary/[0.06] px-4 py-3 text-sm sm:text-[15px] text-zinc-200 leading-[1.7]"
        >
          {renderStudyInline(quoteLines.join(" "))}
        </blockquote>
      );
      continue;
    }

    // Unordered list
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (idx < lines.length && /^[-*•]\s+/.test(lines[idx].trim())) {
        items.push(lines[idx].trim().replace(/^[-*•]\s+/, ""));
        idx++;
      }
      blocks.push(
        <ul key={`ul-${idx}`} className="my-3 space-y-2.5 pl-1">
          {items.map((item, i) => (
            <li
              key={i}
              className="flex items-start gap-3 text-sm sm:text-[15px] leading-[1.7] text-zinc-200/95"
            >
              <span
                className="mt-[10px] h-1.5 w-1.5 shrink-0 rounded-full opacity-85"
                style={{ backgroundColor: "var(--primary)" }}
              />
              <span className="flex-1">{renderStudyInline(item)}</span>
            </li>
          ))}
        </ul>
      );
      continue;
    }

    // Ordered list
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const items: Array<{ num: string; text: string }> = [];
      while (idx < lines.length && /^\d+[.)]\s+/.test(lines[idx].trim())) {
        const lineTrim = lines[idx].trim();
        const m = /^(\d+)[.)]\s+(.*)$/.exec(lineTrim);
        if (m) {
          items.push({ num: m[1], text: m[2] });
        }
        idx++;
      }
      blocks.push(
        <ol key={`ol-${idx}`} className="my-3 space-y-2.5 pl-1">
          {items.map((item, i) => (
            <li
              key={i}
              className="flex items-start gap-3 text-sm sm:text-[15px] leading-[1.7] text-zinc-200/95"
            >
              <span className="mt-1 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white/[0.08] font-mono text-[11px] font-semibold text-highlight">
                {item.num}
              </span>
              <span className="flex-1">{renderStudyInline(item.text)}</span>
            </li>
          ))}
        </ol>
      );
      continue;
    }

    // Standard Paragraph
    blocks.push(
      <p
        key={`p-${idx}`}
        className="my-3 text-sm sm:text-[15px] leading-[1.75] text-zinc-200/95"
      >
        {renderStudyInline(trimmed)}
      </p>
    );
    idx++;
  }

  return <div className={`space-y-1.5 ${className}`}>{blocks}</div>;
};

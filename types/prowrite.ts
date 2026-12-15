export type ProWriteStage =
  | "setup"
  | "ideation"
  | "outline"
  | "drafting"
  | "revising"
  | "final";

export type ProWriteCategory =
  | "college_essay"
  | "academic"
  | "creative"
  | "professional"
  | "freeform";

export const PROWRITE_CATEGORY_META: Record<
  ProWriteCategory,
  { label: string; hint: string; defaultWords?: number }
> = {
  college_essay: {
    label: "College Supplemental / Essay",
    hint: "Common App, Why Us, What matters to you, extracurriculars",
    defaultWords: 250,
  },
  academic: {
    label: "Essay / Research Paper",
    hint: "Thesis-driven humanities, STEM analysis, or AP seminar",
    defaultWords: 800,
  },
  professional: {
    label: "Cold Email / Cover Letter",
    hint: "Fellowship applications, outreach, memos, pitches",
    defaultWords: 200,
  },
  creative: {
    label: "Personal / Creative Piece",
    hint: "Narrative essays, op-eds, blog posts, stories",
    defaultWords: 650,
  },
  freeform: {
    label: "Anything / Freeform",
    hint: "Custom piece at your own pace and structure",
  },
};

export const PROWRITE_STAGE_ORDER: ProWriteStage[] = [
  "setup",
  "ideation",
  "outline",
  "drafting",
  "revising",
  "final",
];

export const PROWRITE_STAGE_META: Record<
  ProWriteStage,
  { label: string; shortLabel: string; subtitle: string }
> = {
  setup: {
    label: "Prompt",
    shortLabel: "Prompt",
    subtitle: "Define your prompt, goal, and word budget",
  },
  ideation: {
    label: "Ideation",
    shortLabel: "Ideation",
    subtitle: "Brainstorm & curate authentic angles with your coach",
  },
  outline: {
    label: "Outline",
    shortLabel: "Outline",
    subtitle: "Map section beats & word budgets before drafting",
  },
  drafting: {
    label: "Guided Writing",
    shortLabel: "Drafting",
    subtitle: "Write section by section in your own voice",
  },
  revising: {
    label: "Drafts & Polish",
    shortLabel: "Revising",
    subtitle: "Iterate across drafts & tighten voice, flow, and clarity",
  },
  final: {
    label: "Final Piece",
    shortLabel: "Final",
    subtitle: "Finished human-written piece ready for submission or Obsidian",
  },
};

export interface ProWriteIdea {
  id: string;
  title: string;
  angle: string;
  personalHook: string;
  status: "proposed" | "selected" | "rejected";
}

export interface ProWriteSection {
  id: string;
  title: string;
  goal: string;
  beats: string[];
  targetWords?: number;
  /** 100% written by the user — never auto-written by AI */
  content: string;
  completedBeats?: number[];
  status: "todo" | "writing" | "done";
  coachFeedback?: string;
}

export interface ProWriteDraftSnapshot {
  id: string;
  version: number;
  label: string;
  fullText: string;
  wordCount: number;
  createdAt: string;
}

export type ProWriteAnnotationType =
  | "cliche_vague"
  | "wordiness"
  | "flow_clarity"
  | "word_choice"
  | "strength"
  | "user_note";

export const PROWRITE_ANNOTATION_META: Record<
  ProWriteAnnotationType,
  {
    label: string;
    bgRgba: string;
    activeBgRgba: string;
    borderRgba: string;
    badgeClass: string;
    dotHex: string;
  }
> = {
  cliche_vague: {
    label: "Show, Don't Tell / Cliché",
    bgRgba: "rgba(251, 113, 133, 0.20)",
    activeBgRgba: "rgba(251, 113, 133, 0.36)",
    borderRgba: "rgba(253, 164, 175, 0.65)",
    badgeClass: "border-rose-400/35 bg-rose-500/15 text-rose-200",
    dotHex: "#fda4af",
  },
  wordiness: {
    label: "Tighten / Trim Words",
    bgRgba: "rgba(251, 191, 36, 0.20)",
    activeBgRgba: "rgba(251, 191, 36, 0.36)",
    borderRgba: "rgba(253, 224, 71, 0.65)",
    badgeClass: "border-amber-400/35 bg-amber-500/15 text-amber-200",
    dotHex: "#fde047",
  },
  flow_clarity: {
    label: "Clarity & Flow",
    bgRgba: "rgba(56, 189, 248, 0.20)",
    activeBgRgba: "rgba(56, 189, 248, 0.36)",
    borderRgba: "rgba(125, 211, 252, 0.65)",
    badgeClass: "border-sky-400/35 bg-sky-500/15 text-sky-200",
    dotHex: "#7dd3fc",
  },
  word_choice: {
    label: "Sharper Word Choice",
    bgRgba: "rgba(167, 139, 250, 0.22)",
    activeBgRgba: "rgba(167, 139, 250, 0.38)",
    borderRgba: "rgba(196, 181, 253, 0.65)",
    badgeClass: "border-violet-400/35 bg-violet-500/15 text-violet-200",
    dotHex: "#c4b5fd",
  },
  strength: {
    label: "Keep · Strongest Line",
    bgRgba: "rgba(52, 211, 153, 0.18)",
    activeBgRgba: "rgba(52, 211, 153, 0.34)",
    borderRgba: "rgba(110, 231, 183, 0.65)",
    badgeClass: "border-emerald-400/35 bg-emerald-500/15 text-emerald-200",
    dotHex: "#6ee7b7",
  },
  user_note: {
    label: "Your Highlight",
    bgRgba: "rgba(250, 204, 21, 0.20)",
    activeBgRgba: "rgba(250, 204, 21, 0.35)",
    borderRgba: "rgba(254, 240, 138, 0.65)",
    badgeClass: "border-yellow-400/35 bg-yellow-500/15 text-yellow-100",
    dotHex: "#fef08a",
  },
};

export interface ProWriteAnnotation {
  id: string;
  /** Exact verbatim substring from the writer's prose */
  quote: string;
  type: ProWriteAnnotationType;
  /** Crisp 1-sentence diagnosis of the issue (or why the line works so well) */
  issue: string;
  /** Optional coaching nudge / question to help the writer rethink it */
  guidance?: string;
  /** 1-3 surgical phrase/word replacement suggestions the writer can 1-click apply */
  replacements?: string[];
  sectionId?: string | null;
  resolved?: boolean;
  createdAt: string;
}

export interface ProWriteProposedEdit {
  id: string;
  /** Existing verbatim text to replace; if empty/omitted, inserts/appends into active section or draft */
  targetQuote?: string;
  /** Newly drafted sentence(s) ready for 1-click insertion */
  replacement: string;
  reason?: string;
  applied?: boolean;
}

export interface ProWriteCoachMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: string;
  appliedActions?: string[];
  proposedEdits?: ProWriteProposedEdit[];
  modelUsed?: string;
}

export interface ProWriteDocument {
  id: string;
  title: string;
  category: ProWriteCategory;
  promptText: string;
  targetWordCount?: number | null;
  stage: ProWriteStage;
  highestStageIdx?: number;
  ideas: ProWriteIdea[];
  sections: ProWriteSection[];
  activeSectionId: string | null;
  /** Continuous document buffer used during Revising & Final stages */
  fullDraftOverride?: string;
  drafts: ProWriteDraftSnapshot[];
  annotations?: ProWriteAnnotation[];
  coachMessages: ProWriteCoachMessage[];
  rollingSummary?: string;
  summarizedUpToIdx?: number;
  obsidianVault?: string;
  pinned?: boolean;
  serifFont?: boolean;
  /** Defaults to true; can be toggled off for impersonal academic papers */
  usePersonalMemory?: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Structured agent operations mirroring JourneyAgentOperation.
 * Intentionally excludes any operation that writes or overwrites user prose (`section.content` / `fullDraftOverride`).
 */
export type ProWriteAgentOperation =
  | {
      op: "add_idea";
      title: string;
      angle: string;
      personalHook?: string;
      selected?: boolean;
    }
  | {
      op: "update_idea";
      ideaId?: string;
      matchTitle?: string;
      title?: string;
      angle?: string;
      personalHook?: string;
      status?: "proposed" | "selected" | "rejected";
    }
  | {
      op: "remove_idea";
      ideaId?: string;
      matchTitle?: string;
    }
  | {
      op: "set_outline";
      sections: Array<{
        title: string;
        goal: string;
        beats: string[];
        targetWords?: number;
      }>;
    }
  | {
      op: "add_section";
      title: string;
      goal: string;
      beats?: string[];
      targetWords?: number;
      afterIndex?: number;
    }
  | {
      op: "update_section_plan";
      sectionId?: string;
      matchTitle?: string;
      title?: string;
      goal?: string;
      beats?: string[];
      targetWords?: number;
    }
  | {
      op: "remove_section";
      sectionId?: string;
      matchTitle?: string;
    }
  | {
      op: "set_section_feedback";
      sectionId?: string;
      matchTitle?: string;
      feedback: string;
    }
  | {
      op: "advance_stage";
      stage: ProWriteStage;
    }
  | {
      op: "set_title";
      title: string;
    }
  | {
      op: "set_annotations";
      clearExisting?: boolean;
      annotations: Array<{
        quote: string;
        type?: ProWriteAnnotationType;
        issue: string;
        guidance?: string;
        replacements?: string[];
      }>;
    }
  | {
      op: "clear_annotations";
    };

export interface ProWritePersonalMemory {
  rawBragSheet: string;
  condensedBank?: string;
  voiceNotes?: string;
  updatedAt: string;
}

export interface ProWriteState {
  activeDocId: string | null;
  documents: ProWriteDocument[];
  personalMemory?: ProWritePersonalMemory | null;
  updatedAt: string;
}

export function makeProWriteId(prefix = "pw"): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}

export function countWords(text: string): number {
  const trimmed = (text || "").trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function assembleProWriteSectionsText(sections: ProWriteSection[]): string {
  return sections
    .map((s) => (s.content || "").trim())
    .filter(Boolean)
    .join("\n\n");
}

export function getEffectiveDocumentText(doc: ProWriteDocument): string {
  if (
    (doc.stage === "revising" || doc.stage === "final") &&
    typeof doc.fullDraftOverride === "string"
  ) {
    return doc.fullDraftOverride;
  }
  if (
    typeof doc.fullDraftOverride === "string" &&
    doc.fullDraftOverride.trim().length > 0 &&
    doc.sections.every((s) => !s.content.trim())
  ) {
    return doc.fullDraftOverride;
  }
  return assembleProWriteSectionsText(doc.sections);
}

export function computeProWriteWordCount(doc: ProWriteDocument): number {
  return countWords(getEffectiveDocumentText(doc));
}

export function applyProWriteOperations(
  doc: ProWriteDocument,
  operations: ProWriteAgentOperation[]
): { doc: ProWriteDocument; appliedSummaries: string[] } {
  let next: ProWriteDocument = {
    ...doc,
    ideas: [...doc.ideas],
    sections: doc.sections.map((s) => ({ ...s, beats: [...s.beats] })),
  };
  const appliedSummaries: string[] = [];

  for (const rawOp of operations) {
    if (!rawOp || typeof rawOp !== "object" || !("op" in rawOp)) continue;

    switch (rawOp.op) {
      case "add_idea": {
        const title = String(rawOp.title || "").trim();
        const angle = String(rawOp.angle || "").trim();
        if (!title && !angle) break;
        next.ideas.push({
          id: makeProWriteId("idea"),
          title: title || "New Angle",
          angle,
          personalHook: String(rawOp.personalHook || "").trim(),
          status: rawOp.selected ? "selected" : "proposed",
        });
        appliedSummaries.push(`Added idea "${title || "New Angle"}"`);
        break;
      }

      case "update_idea": {
        const idx = next.ideas.findIndex(
          (i) =>
            (rawOp.ideaId && i.id === rawOp.ideaId) ||
            (rawOp.matchTitle &&
              i.title.toLowerCase().includes(rawOp.matchTitle.toLowerCase()))
        );
        if (idx === -1) break;
        const prev = next.ideas[idx];
        next.ideas[idx] = {
          ...prev,
          title: rawOp.title ? String(rawOp.title).trim() : prev.title,
          angle: rawOp.angle ? String(rawOp.angle).trim() : prev.angle,
          personalHook:
            rawOp.personalHook !== undefined
              ? String(rawOp.personalHook).trim()
              : prev.personalHook,
          status:
            rawOp.status === "proposed" ||
            rawOp.status === "selected" ||
            rawOp.status === "rejected"
              ? rawOp.status
              : prev.status,
        };
        appliedSummaries.push(`Updated idea "${next.ideas[idx].title}"`);
        break;
      }

      case "remove_idea": {
        const beforeLen = next.ideas.length;
        next.ideas = next.ideas.filter(
          (i) =>
            !(
              (rawOp.ideaId && i.id === rawOp.ideaId) ||
              (rawOp.matchTitle &&
                i.title.toLowerCase().includes(rawOp.matchTitle.toLowerCase()))
            )
        );
        if (next.ideas.length < beforeLen) {
          appliedSummaries.push("Removed rejected idea angle");
        }
        break;
      }

      case "set_outline": {
        if (!Array.isArray(rawOp.sections) || rawOp.sections.length === 0) break;
        const prevByTitle = new Map(
          next.sections.map((s) => [s.title.toLowerCase(), s])
        );
        next.sections = rawOp.sections.slice(0, 10).map((sec, sIdx) => {
          const cleanTitle =
            String(sec.title || "").trim() || `Section ${sIdx + 1}`;
          const existing =
            prevByTitle.get(cleanTitle.toLowerCase()) || next.sections[sIdx];
          // ALWAYS preserve any prose the user already wrote!
          const preservedContent = existing?.content || "";
          return {
            id: existing?.id || makeProWriteId("sec"),
            title: cleanTitle,
            goal: String(sec.goal || "").trim(),
            beats: Array.isArray(sec.beats)
              ? sec.beats.map((b) => String(b).trim()).filter(Boolean)
              : [],
            targetWords:
              typeof sec.targetWords === "number" && sec.targetWords > 0
                ? Math.round(sec.targetWords)
                : undefined,
            content: preservedContent,
            completedBeats: existing?.completedBeats || [],
            status: preservedContent.trim()
              ? existing?.status || "writing"
              : sIdx === 0
              ? "writing"
              : "todo",
            coachFeedback: existing?.coachFeedback,
          };
        });
        if (!next.activeSectionId && next.sections.length > 0) {
          next.activeSectionId = next.sections[0].id;
        }
        appliedSummaries.push(
          `Built ${next.sections.length}-section outline`
        );
        break;
      }

      case "add_section": {
        const title = String(rawOp.title || "").trim();
        if (!title) break;
        const created: ProWriteSection = {
          id: makeProWriteId("sec"),
          title,
          goal: String(rawOp.goal || "").trim(),
          beats: Array.isArray(rawOp.beats)
            ? rawOp.beats.map((b) => String(b).trim()).filter(Boolean)
            : [],
          targetWords:
            typeof rawOp.targetWords === "number" && rawOp.targetWords > 0
              ? Math.round(rawOp.targetWords)
              : undefined,
          content: "",
          status: "todo",
        };
        if (
          typeof rawOp.afterIndex === "number" &&
          rawOp.afterIndex >= 0 &&
          rawOp.afterIndex < next.sections.length
        ) {
          next.sections.splice(rawOp.afterIndex + 1, 0, created);
        } else {
          next.sections.push(created);
        }
        if (!next.activeSectionId) next.activeSectionId = created.id;
        appliedSummaries.push(`Added outline section "${title}"`);
        break;
      }

      case "update_section_plan": {
        const idx = next.sections.findIndex(
          (s) =>
            (rawOp.sectionId && s.id === rawOp.sectionId) ||
            (rawOp.matchTitle &&
              s.title.toLowerCase().includes(rawOp.matchTitle.toLowerCase()))
        );
        if (idx === -1) break;
        const prev = next.sections[idx];
        next.sections[idx] = {
          ...prev,
          title: rawOp.title ? String(rawOp.title).trim() : prev.title,
          goal: rawOp.goal !== undefined ? String(rawOp.goal).trim() : prev.goal,
          beats: Array.isArray(rawOp.beats)
            ? rawOp.beats.map((b) => String(b).trim()).filter(Boolean)
            : prev.beats,
          targetWords:
            typeof rawOp.targetWords === "number" && rawOp.targetWords > 0
              ? Math.round(rawOp.targetWords)
              : prev.targetWords,
        };
        appliedSummaries.push(`Updated plan for "${next.sections[idx].title}"`);
        break;
      }

      case "remove_section": {
        const target = next.sections.find(
          (s) =>
            (rawOp.sectionId && s.id === rawOp.sectionId) ||
            (rawOp.matchTitle &&
              s.title.toLowerCase().includes(rawOp.matchTitle.toLowerCase()))
        );
        // Never let AI delete a section where the user has already written prose
        if (!target || target.content.trim().length > 0) break;
        next.sections = next.sections.filter((s) => s.id !== target.id);
        if (next.activeSectionId === target.id) {
          next.activeSectionId = next.sections[0]?.id || null;
        }
        appliedSummaries.push(`Removed empty section "${target.title}"`);
        break;
      }

      case "set_section_feedback": {
        const idx =
          next.sections.findIndex(
            (s) =>
              (rawOp.sectionId && s.id === rawOp.sectionId) ||
              (rawOp.matchTitle &&
                s.title.toLowerCase().includes(rawOp.matchTitle.toLowerCase()))
          ) !== -1
            ? next.sections.findIndex(
                (s) =>
                  (rawOp.sectionId && s.id === rawOp.sectionId) ||
                  (rawOp.matchTitle &&
                    s.title
                      .toLowerCase()
                      .includes(rawOp.matchTitle.toLowerCase()))
              )
            : next.sections.findIndex((s) => s.id === next.activeSectionId);
        if (idx === -1 || !rawOp.feedback) break;
        next.sections[idx] = {
          ...next.sections[idx],
          coachFeedback: String(rawOp.feedback).trim(),
        };
        appliedSummaries.push(
          `Attached coach note to "${next.sections[idx].title}"`
        );
        break;
      }

      case "advance_stage": {
        if (PROWRITE_STAGE_ORDER.includes(rawOp.stage)) {
          next.stage = rawOp.stage;
          const stageIdx = PROWRITE_STAGE_ORDER.indexOf(rawOp.stage);
          next.highestStageIdx = Math.max(next.highestStageIdx || 0, stageIdx);
          if (
            (rawOp.stage === "revising" || rawOp.stage === "final") &&
            !next.fullDraftOverride?.trim()
          ) {
            next.fullDraftOverride = assembleProWriteSectionsText(next.sections);
          }
          appliedSummaries.push(
            `Moved milestone to ${PROWRITE_STAGE_META[rawOp.stage].label}`
          );
        }
        break;
      }

      case "set_title": {
        const clean = String(rawOp.title || "").trim();
        if (clean) {
          next.title = clean.slice(0, 90);
          appliedSummaries.push(`Titled project "${next.title}"`);
        }
        break;
      }

      case "set_annotations": {
        if (!Array.isArray(rawOp.annotations) || rawOp.annotations.length === 0)
          break;
        const validTypes: ProWriteAnnotationType[] = [
          "cliche_vague",
          "wordiness",
          "flow_clarity",
          "word_choice",
          "strength",
          "user_note",
        ];
        const created: ProWriteAnnotation[] = rawOp.annotations
          .map((a) => {
            const quote = String(a?.quote || "").trim();
            const issue = String(a?.issue || "").trim();
            if (!quote || quote.length < 3 || !issue) return null;
            const t: ProWriteAnnotationType =
              a.type && validTypes.includes(a.type) ? a.type : "flow_clarity";
            const replacements = Array.isArray(a.replacements)
              ? a.replacements
                  .map((r) => String(r || "").trim())
                  .filter((r) => r.length > 0 && r !== quote)
                  .slice(0, 3)
              : undefined;
            return {
              id: makeProWriteId("ann"),
              quote,
              type: t,
              issue,
              guidance: a.guidance ? String(a.guidance).trim() : undefined,
              replacements:
                replacements && replacements.length > 0
                  ? replacements
                  : undefined,
              sectionId: next.activeSectionId,
              createdAt: new Date().toISOString(),
            } as ProWriteAnnotation;
          })
          .filter((x): x is ProWriteAnnotation => Boolean(x));

        if (created.length > 0) {
          const keptExisting = rawOp.clearExisting
            ? (next.annotations || []).filter((a) => a.type === "user_note")
            : next.annotations || [];
          next.annotations = [...keptExisting, ...created];
          appliedSummaries.push(
            `Highlighted ${created.length} inline annotation${
              created.length === 1 ? "" : "s"
            } on your text`
          );
        }
        break;
      }

      case "clear_annotations": {
        next.annotations = (next.annotations || []).filter(
          (a) => a.type === "user_note"
        );
        appliedSummaries.push("Cleared previous inline annotations");
        break;
      }
    }
  }

  next.updatedAt = new Date().toISOString();
  return { doc: next, appliedSummaries };
}

export function buildProWriteObsidianMarkdown(doc: ProWriteDocument): string {
  const today = new Date().toISOString().slice(0, 10);
  const safeTag = (doc.title || "prowrite")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const bodyText = getEffectiveDocumentText(doc).trim();
  const words = countWords(bodyText);

  const lines: string[] = [
    "---",
    `title: "${(doc.title || "Untitled Writing").replace(/"/g, '\\"')}"`,
    `date: ${today}`,
    `source: kite-prowrite`,
    `category: ${doc.category}`,
    `stage: ${doc.stage}`,
    `words: ${words}`,
    ...(doc.targetWordCount ? [`target_words: ${doc.targetWordCount}`] : []),
    `tags: [kite, prowrite${safeTag ? `, ${safeTag}` : ""}]`,
    "---",
    "",
    `# ${doc.title || "Untitled Writing"}`,
    "",
  ];

  if (doc.promptText.trim()) {
    lines.push("> [!question] Writing Prompt", `> ${doc.promptText.trim().replace(/\n/g, "\n> ")}`, "");
  }

  if (bodyText) {
    lines.push(bodyText, "");
  }

  if (doc.sections.length > 0) {
    lines.push("---", "", "## Outline & Section Beats", "");
    doc.sections.forEach((sec, idx) => {
      lines.push(
        `### ${idx + 1}. ${sec.title}${sec.targetWords ? ` (~${sec.targetWords}w)` : ""}`
      );
      if (sec.goal) lines.push(`*Goal:* ${sec.goal}`);
      for (const b of sec.beats) {
        lines.push(`- ${b}`);
      }
      lines.push("");
    });
  }

  return lines.join("\n").trim() + "\n";
}

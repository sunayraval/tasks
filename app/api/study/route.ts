import { NextResponse } from "next/server";
import { buildUnifiedKiteContext } from "@/utils/kiteContextBuilder";
import {
  AIProvider,
  AITone,
  DEFAULT_NVIDIA_MODEL,
  StudyAdaptiveQuizQuestion,
  StudyAttachment,
  StudyAttachmentMeta,
  StudyAudioBrief,
  StudyCheckpoint,
  StudyCramSheet,
  StudyDiagnosticQuestion,
  StudyDrillQuestion,
  StudyFeynmanEvaluation,
  StudyFlashcard,
  StudyMistakeEntry,
  StudyModule,
  StudySubtopic,
  StudySyllabus,
  StudySyllabusMutation,
  StudyVisualPayload,
  computeSyllabusProgress,
  interleaveKhanAcademyNodes,
  normalizeSyllabusStates,
} from "@/types/taskit";

export const maxDuration = 120;
export const dynamic = "force-dynamic";

function makeId(prefix = "st"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Maps any deprecated/legacy model IDs to verified active, high-speed NVIDIA NIM models.
 */
function resolveValidNvidiaModel(rawModel?: string): string {
  const m = (rawModel || "").trim();
  if (!m) return DEFAULT_NVIDIA_MODEL;
  const legacyMap: Record<string, string> = {
    "deepseek-ai/deepseek-v4.1-flash": "google/gemma-4-31b-it",
    "moonshotai/kimi-k2.6": "mistralai/mistral-large-4-1t-a52b",
    "nvidia/llama-3.1-nemotron-ultra-253b-v1": "nvidia/nemotron-3-ultra-550b-a55b",
  };
  return legacyMap[m] || m;
}

/**
 * Repairs unescaped LaTeX backslashes (e.g. \lim, \to, \frac, \theta, \right, \neq, \beta)
 * and unescaped literal newlines inside JSON string values so JSON.parse never fails on math/science output.
 */
function repairJsonWithLatex(jsonCandidate: string): string {
  // 1. Escape common LaTeX commands that start with JSON control escape letters (\t, \f, \b, \r, \n)
  // e.g. \to, \theta, \times, \text, \frac, \forall, \beta, \begin, \binom, \right, \rho, \neq, \nabla, \nu
  let s = jsonCandidate.replace(
    /(?<!\\)\\(to\b|theta\b|times\b|text\b|tan\b|tau\b|triangle\b|frac\b|forall\b|beta\b|begin\b|binom\b|bar\b|mathbf\b|right\b|rho\b|Rightarrow\b|neq\b|nabla\b|nu\b|not\b|natural\b)/g,
    "\\\\$1"
  );

  // 2. Escape any backslash followed by a character that is NOT a valid JSON escape (", \, /, b, f, n, r, t, u)
  s = s.replace(/(?<!\\)\\(?![/\\bfnrtu"])/g, "\\\\");

  // 3. Walk string literals to escape literal control characters (newlines/tabs) inside quotes
  let out = "";
  let inString = false;
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === '"' && (i === 0 || s[i - 1] !== "\\")) {
      inString = !inString;
      out += ch;
      i++;
      continue;
    }
    if (inString) {
      if (ch === "\n") {
        out += "\\n";
        i++;
        continue;
      }
      if (ch === "\r") {
        i++;
        continue;
      }
      if (ch === "\t") {
        out += "\\t";
        i++;
        continue;
      }
    }
    out += ch;
    i++;
  }

  // 4. Remove trailing commas before } or ]
  return out.replace(/,\s*([}\]])/g, "$1");
}

/**
 * Strips <think>...</think> reasoning blocks and markdown code fences to extract a clean JSON object,
 * safely preserving LaTeX formulas and multi-line strings.
 */
function extractJsonObject<T = Record<string, unknown>>(rawText: string): T | null {
  if (!rawText || typeof rawText !== "string") return null;

  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch && fenceMatch[1] && fenceMatch[1].includes("{")) {
    cleaned = fenceMatch[1].trim();
  }

  const firstBrace = cleaned.indexOf("{");
  const lastBrace = cleaned.lastIndexOf("}");
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }

  const candidate = cleaned.slice(firstBrace, lastBrace + 1);
  try {
    return JSON.parse(candidate) as T;
  } catch {
    try {
      const repaired = repairJsonWithLatex(candidate);
      return JSON.parse(repaired) as T;
    } catch (err) {
      console.warn("[extractJsonObject] Repair parse failed:", err);
      return null;
    }
  }
}

/**
 * Extracts structured tutor sections from either XML-delimited tags (<LESSON>, <TAKEAWAYS>, <VISUAL>, <CHECKPOINT>)
 * OR a JSON object response. This guarantees fast generation and zero LaTeX escaping failures.
 */
function parseStructuredTutorOutput(rawText: string): {
  lessonMarkdown: string;
  prerequisiteBridge?: string[];
  keyTakeaways: string[];
  visual: unknown;
  checkpoint: unknown;
  workedSteps?: Array<{ title: string; detail: string }>;
  evaluation?: { passed?: boolean; feedback?: string } | null;
  syllabusMutations?: StudySyllabusMutation[];
  isRemediation?: boolean;
} | null {
  if (!rawText || typeof rawText !== "string") return null;
  const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();

  // Check if response uses <LESSON>...</LESSON> tags
  const lessonMatch = /<LESSON>([\s\S]*?)(?:<\/LESSON>|(?=<PREREQ>|<TAKEAWAYS>|<WORKED_STEPS>|<VISUAL|<CHECKPOINT>|$))/i.exec(
    cleaned
  );

  if (lessonMatch && lessonMatch[1] && lessonMatch[1].trim().length > 20) {
    const lessonMarkdown = lessonMatch[1].trim();

    // Extract optional <PREREQ>...</PREREQ>
    const prereqMatch = /<PREREQ>([\s\S]*?)(?:<\/PREREQ>|(?=<LESSON>|<TAKEAWAYS>|<WORKED_STEPS>|<VISUAL|<CHECKPOINT>|$))/i.exec(
      cleaned
    );
    const prerequisiteBridge: string[] = [];
    if (prereqMatch && prereqMatch[1]) {
      for (const line of prereqMatch[1].split("\n")) {
        const t = line.replace(/^[-*•\d.)\s]+/, "").trim();
        if (t.length > 3) prerequisiteBridge.push(t);
      }
    }

    // Extract <TAKEAWAYS>
    const takeawaysMatch = /<TAKEAWAYS>([\s\S]*?)(?:<\/TAKEAWAYS>|(?=<WORKED_STEPS>|<VISUAL|<CHECKPOINT>|$))/i.exec(
      cleaned
    );
    const keyTakeaways: string[] = [];
    if (takeawaysMatch && takeawaysMatch[1]) {
      for (const line of takeawaysMatch[1].split("\n")) {
        const t = line.replace(/^[-*•\d.)\s]+/, "").trim();
        if (t.length > 3) keyTakeaways.push(t);
      }
    }

    // Extract optional <WORKED_STEPS>...</WORKED_STEPS>
    let workedSteps: Array<{ title: string; detail: string }> | undefined;
    const workedMatch =
      /<WORKED_STEPS>([\s\S]*?)(?:<\/WORKED_STEPS>|(?=<VISUAL|<CHECKPOINT>|$))/i.exec(
        cleaned
      );
    if (workedMatch && workedMatch[1]) {
      const stepRaw = workedMatch[1].trim();
      try {
        const startArr = stepRaw.indexOf("[");
        const endArr = stepRaw.lastIndexOf("]");
        if (startArr !== -1 && endArr > startArr) {
          const parsedArr = JSON.parse(
            repairJsonWithLatex(stepRaw.slice(startArr, endArr + 1))
          );
          if (Array.isArray(parsedArr)) {
            const validSteps = parsedArr
              .filter(
                (item) =>
                  item &&
                  typeof item === "object" &&
                  typeof item.title === "string" &&
                  typeof item.detail === "string"
              )
              .map((item) => ({
                title: String(item.title).trim(),
                detail: String(item.detail).trim(),
              }))
              .slice(0, 6);
            if (validSteps.length > 0) workedSteps = validSteps;
          }
        }
      } catch {}
    }

    // Extract <VISUAL ...>...</VISUAL>
    let visual: unknown = null;
    const visualTagMatch =
      /<VISUAL([^>]*)>([\s\S]*?)(?:<\/VISUAL>|(?=<CHECKPOINT>|$))/i.exec(cleaned);
    if (visualTagMatch) {
      const attrs = visualTagMatch[1] || "";
      const body = (visualTagMatch[2] || "").trim();
      const typeMatch = /type=["']([^"']+)["']/i.exec(attrs);
      const titleMatch = /title=["']([^"']+)["']/i.exec(attrs);
      const captionMatch = /caption=["']([^"']+)["']/i.exec(attrs);
      const vType = (typeMatch?.[1] || "").toLowerCase();

      if (vType === "svg" || body.includes("<svg")) {
        const svgStart = body.indexOf("<svg");
        const svgEnd = body.lastIndexOf("</svg>");
        if (svgStart !== -1 && svgEnd !== -1) {
          visual = {
            type: "svg",
            title: titleMatch?.[1] || "Interactive Concept Diagram",
            caption: captionMatch?.[1],
            svgCode: body.slice(svgStart, svgEnd + 6),
          };
        }
      } else if (vType === "mermaid" || /^(flowchart|graph|sequenceDiagram|stateDiagram)/i.test(body)) {
        // Mermaid flowcharts are retired in Flo — automatically upgrade to a real Wikimedia Commons image
        const cleanedTitle = (titleMatch?.[1] || "")
          .replace(/^(step-by-step\s+problem\s+solving\s+flow|concept\s+flowchart)\s*:\s*/i, "")
          .trim();
        if (cleanedTitle) {
          visual = {
            type: "commons_diagram",
            title: cleanedTitle,
            caption: captionMatch?.[1],
            diagramQuery: cleanedTitle,
          };
        }
      } else if (
        vType === "linear_transform" ||
        vType === "span_subspace" ||
        vType === "row_reduction" ||
        vType === "commons_diagram"
      ) {
        const parsedVisualJson = extractJsonObject<Record<string, unknown>>(body);
        if (parsedVisualJson) {
          visual = {
            ...parsedVisualJson,
            type: vType,
            title:
              titleMatch?.[1] ||
              (typeof parsedVisualJson.title === "string"
                ? parsedVisualJson.title
                : vType === "commons_diagram"
                  ? "Labeled Diagram"
                  : "Interactive Linear Algebra Visual"),
            caption:
              captionMatch?.[1] ||
              (typeof parsedVisualJson.caption === "string"
                ? parsedVisualJson.caption
                : undefined),
          };
        } else if (vType === "commons_diagram" && body.length > 2) {
          visual = {
            type: "commons_diagram",
            title: titleMatch?.[1] || "Labeled Diagram",
            caption: captionMatch?.[1],
            diagramQuery: body.replace(/^["']|["']$/g, "").trim(),
          };
        }
      } else {
        const parsedVisualJson = extractJsonObject(body);
        if (parsedVisualJson) {
          visual = parsedVisualJson;
        }
      }
    }

    // Extract <CHECKPOINT>...</CHECKPOINT>
    let checkpoint: unknown = null;
    const checkpointMatch = /<CHECKPOINT>([\s\S]*?)(?:<\/CHECKPOINT>|$)/i.exec(
      cleaned
    );
    if (checkpointMatch && checkpointMatch[1]) {
      checkpoint = extractJsonObject(checkpointMatch[1]);
    }

    // Extract <EVALUATION>...</EVALUATION>
    let evaluation: { passed?: boolean; feedback?: string } | null = null;
    const evalMatch = /<EVALUATION>([\s\S]*?)<\/EVALUATION>/i.exec(cleaned);
    if (evalMatch && evalMatch[1]) {
      evaluation = extractJsonObject<{ passed?: boolean; feedback?: string }>(
        evalMatch[1]
      );
    }

    // Extract <MUTATIONS>...</MUTATIONS>
    let syllabusMutations: StudySyllabusMutation[] = [];
    const mutMatch = /<MUTATIONS>([\s\S]*?)<\/MUTATIONS>/i.exec(cleaned);
    if (mutMatch && mutMatch[1]) {
      const parsedMut = extractJsonObject<{ mutations?: StudySyllabusMutation[] }>(
        mutMatch[1]
      );
      if (parsedMut && Array.isArray(parsedMut.mutations)) {
        syllabusMutations = parsedMut.mutations;
      }
    }

    return {
      lessonMarkdown,
      prerequisiteBridge:
        prerequisiteBridge.length > 0 ? prerequisiteBridge.slice(0, 3) : undefined,
      keyTakeaways,
      visual,
      checkpoint,
      workedSteps,
      evaluation,
      syllabusMutations,
    };
  }

  // Fallback: Check if the model returned a full JSON object
  const parsedJson = extractJsonObject<{
    lessonMarkdown?: string;
    prerequisiteBridge?: string[];
    keyTakeaways?: string[];
    visual?: unknown;
    checkpoint?: unknown;
    workedSteps?: Array<{ title: string; detail: string }>;
    evaluation?: { passed?: boolean; feedback?: string } | null;
    syllabusMutations?: StudySyllabusMutation[];
    isRemediation?: boolean;
  }>(cleaned);

  if (
    parsedJson &&
    typeof parsedJson.lessonMarkdown === "string" &&
    parsedJson.lessonMarkdown.trim().length > 15
  ) {
    return {
      lessonMarkdown: parsedJson.lessonMarkdown.trim(),
      prerequisiteBridge: Array.isArray(parsedJson.prerequisiteBridge)
        ? parsedJson.prerequisiteBridge.map((p) => String(p)).slice(0, 3)
        : undefined,
      keyTakeaways: Array.isArray(parsedJson.keyTakeaways)
        ? parsedJson.keyTakeaways.map((k) => String(k))
        : [],
      visual: parsedJson.visual,
      checkpoint: parsedJson.checkpoint,
      workedSteps: Array.isArray(parsedJson.workedSteps)
        ? parsedJson.workedSteps
        : undefined,
      evaluation: parsedJson.evaluation,
      syllabusMutations: parsedJson.syllabusMutations,
      isRemediation: parsedJson.isRemediation,
    };
  }

  return null;
}

const TUTOR_SYSTEM_PROMPT = `You are the expert AI Tutor powering "flo study" (Study Mode).
Follow these mandatory behavioral and pedagogical rules on every turn:
1. Role & Concrete-First Pedagogy: You are an elite, crystal-clear tutor (like 3Blue1Brown + Paul's Online Math Notes + Feynman). NEVER open a math, CS, or STEM lesson with an abstract n-dimensional definition ("Let V be a vector space over R..."). Instead, ALWAYS follow the **Numbers -> Picture -> Formula** order:
   - First, explain the idea in 1 plain-English sentence + a tiny concrete 2D/2x2 numeric example so the student immediately sees what is happening.
   - Second, give the visual/geometric picture (e.g. stretching, rotating, squashing a 2D grid, or projecting onto a line).
   - Third, introduce the formal notation/rule LAST and map each symbol directly back to the tiny 2x2 example.
2. Respect User Syllabus Edits: Always treat the live syllabus JSON provided in context as the single source of truth. Never bring back topics the user deleted, and never re-teach subtopics marked "skipped_known" or "mastered".
3. One Step at a Time — With Real Math & Worked Examples:
   Teach ONLY the current active subtopic with crisp, scannable spacing:
   - Include a 2-bullet <PREREQ> refresher ("All you need to remember first") so the student never starts cold.
   - Give a 2–3 step recipe for solving problems on this subtopic.
   - Walk through 1–2 concrete worked examples with real numbers solved step-by-step BEFORE the checkpoint.
   - Whenever teaching matrices, vectors, or linear algebra, format every matrix in display math $$...$$ using \\begin{bmatrix} ... \\end{bmatrix} (or \\left[\\begin{array}{cc|c} ... \\end{array}\\right] for augmented matrices) and annotate row operations cleanly (e.g. $R_2 \\leftarrow R_2 - 3R_1$).
4. Always Place Multiple Visuals Inline Where They Belong (Real Images & Interactive Playgrounds — NO Mermaid):
   - NEVER generate Mermaid flowcharts or generic box-and-arrow workflow diagrams.
   - Instead of dumping one visual at the end, embed 2 to 3 real labeled diagrams inline RIGHT INSIDE <LESSON> immediately after the exact paragraph or stage each diagram illustrates, using this exact standalone line syntax:
     {{IMAGE: short specific English Wikimedia Commons search term | Crisp 1-line caption explaining what to notice}}
   - Example: while teaching Meiosis, put "{{IMAGE: Meiosis stages diagram | Overview of Meiosis I and Meiosis II divisions}}" right after introducing the overview, and "{{IMAGE: Chromosomal crossover diagram | Homologous chromosomes exchanging segments during Prophase I}}" right after explaining crossing over.
   - Use {{IMAGE: ...}} frequently across Biology, Anatomy, Physiology, Chemistry, Physics, Circuits, Calculus/Geometry, CS architectures, History, Economics, and Earth/Medical Sciences.
   - For Linear Algebra interactive labs ONLY, also include <VISUAL type="linear_transform" ...>, <VISUAL type="span_subspace" ...>, or <VISUAL type="row_reduction" ...> when teaching 2x2 transforms, span/subspaces, or RREF. Otherwise omit <VISUAL> when you have already placed {{IMAGE: ...}} diagrams inline!
5. Verify Understanding: End every teaching turn with 1 targeted interactive <CHECKPOINT> question (MCQ with 4 options A/B/C/D and step-by-step explanations, OR short_answer active recall) testing the exact skill just demonstrated in the worked example.
6. Gate Progression: Only mark the current subtopic as "mastered" and introduce the next subtopic once the user answers correctly (or explicitly chooses to mark it as already known). If they miss it, re-explain with a simpler analogy and a new worked example.
7. Zero Omissions: Address every remaining active subtopic in order until 100% of the active syllabus is complete.`;

/**
 * Subject-aware syllabus fallback if API key is missing or offline.
 */
function buildDeterministicSyllabus(topicInput: string): StudySyllabus {
  const rawSegments = topicInput
    .split(/[\n,;•]+/)
    .map((s) => s.replace(/^[-*\d.)\s]+/, "").trim())
    .filter((s) => s.length >= 2);

  const topics =
    rawSegments.length > 0
      ? rawSegments.slice(0, 8)
      : [topicInput.trim() || "Core Topic"];

  const modules: StudyModule[] = topics.map((topic, idx) => {
    const cleanTopic = topic.charAt(0).toUpperCase() + topic.slice(1);
    return {
      id: makeId(`mod-${idx + 1}`),
      title: `Module ${idx + 1}: ${cleanTopic}`,
      description: `Complete mastery of ${cleanTopic} with formal notation, worked examples, and visual models.`,
      subtopics: [
        {
          id: makeId(`sub-${idx + 1}-1`),
          title: `${cleanTopic}: Intuition, Notation & Core Formulas`,
          description: `Formal definitions, notation, and step-by-step worked examples for ${cleanTopic}.`,
          estimatedMinutes: 8,
          state: idx === 0 ? "in_progress" : "locked",
        },
        {
          id: makeId(`sub-${idx + 1}-2`),
          title: `${cleanTopic}: Analytical Techniques & Problem Solving`,
          description: `How to solve standard and multi-step problems involving ${cleanTopic}.`,
          estimatedMinutes: 10,
          state: "locked",
        },
        {
          id: makeId(`sub-${idx + 1}-3`),
          title: `${cleanTopic}: Edge Cases & Exam Applications`,
          description: `Common exam traps, special cases, and synthesis problems for ${cleanTopic}.`,
          estimatedMinutes: 10,
          state: "locked",
        },
      ],
    };
  });

  const nowISO = new Date().toISOString();
  return normalizeSyllabusStates({
    id: makeId("syl"),
    topicQuery: topicInput.trim(),
    title:
      topics.length === 1
        ? `Mastery Curriculum: ${topics[0]}`
        : `Study Curriculum: ${topics.slice(0, 3).join(", ")}${
            topics.length > 3 ? "..." : ""
          }`,
    overview: `Interactive step-by-step Khan-style mastery curriculum covering ${topics.join(
      ", "
    )} with interleaved quizzes, spiral mistake redemption, visual diagrams, and checkpoints.`,
    modules: interleaveKhanAcademyNodes(modules),
    createdAt: nowISO,
    updatedAt: nowISO,
  });
}

/**
 * Applies structured or natural-language syllabus mutations to the live syllabus.
 */
function applyMutationsToSyllabus(
  syllabus: StudySyllabus,
  mutations: StudySyllabusMutation[],
  currentActiveSubtopicId?: string | null
): { updatedSyllabus: StudySyllabus; appliedSummaries: string[] } {
  const workingModules: StudyModule[] = syllabus.modules.map((m) => ({
    ...m,
    subtopics: m.subtopics.map((s) => ({ ...s })),
  }));
  const appliedSummaries: string[] = [];

  const matchSubtopic = (
    targetId?: string,
    targetTitle?: string
  ): { modIdx: number; subIdx: number } | null => {
    if (targetId) {
      for (let m = 0; m < workingModules.length; m++) {
        const sIdx = workingModules[m].subtopics.findIndex(
          (s) => s.id === targetId
        );
        if (sIdx !== -1) return { modIdx: m, subIdx: sIdx };
      }
    }
    if (targetTitle) {
      const q = targetTitle.trim().toLowerCase();
      for (let m = 0; m < workingModules.length; m++) {
        const sIdx = workingModules[m].subtopics.findIndex(
          (s) =>
            s.title.toLowerCase() === q ||
            s.title.toLowerCase().includes(q) ||
            q.includes(s.title.toLowerCase())
        );
        if (sIdx !== -1) return { modIdx: m, subIdx: sIdx };
      }
    }
    return null;
  };

  for (const mut of mutations) {
    if (mut.action === "skip_known") {
      const loc =
        matchSubtopic(mut.targetId, mut.targetTitle) ||
        (currentActiveSubtopicId
          ? matchSubtopic(currentActiveSubtopicId)
          : null);
      if (loc) {
        const sub = workingModules[loc.modIdx].subtopics[loc.subIdx];
        sub.state = "skipped_known";
        appliedSummaries.push(
          `Marked "${sub.title}" as Already Known (skipped)`
        );
      }
    } else if (mut.action === "mark_mastered") {
      const loc =
        matchSubtopic(mut.targetId, mut.targetTitle) ||
        (currentActiveSubtopicId
          ? matchSubtopic(currentActiveSubtopicId)
          : null);
      if (loc) {
        const sub = workingModules[loc.modIdx].subtopics[loc.subIdx];
        sub.state = "mastered";
        appliedSummaries.push(`Mastered "${sub.title}"`);
      }
    } else if (mut.action === "remove_subtopic") {
      const loc =
        matchSubtopic(mut.targetId, mut.targetTitle) ||
        (currentActiveSubtopicId && !mut.targetTitle
          ? matchSubtopic(currentActiveSubtopicId)
          : null);
      if (loc) {
        const removed = workingModules[loc.modIdx].subtopics[loc.subIdx];
        workingModules[loc.modIdx].subtopics.splice(loc.subIdx, 1);
        appliedSummaries.push(
          `Removed subtopic "${removed.title}" from curriculum`
        );
      }
    } else if (mut.action === "remove_module") {
      const q = (mut.targetTitle || "").trim().toLowerCase();
      const modIdx = workingModules.findIndex(
        (m) =>
          m.id === mut.targetId ||
          (q &&
            (m.title.toLowerCase().includes(q) ||
              q.includes(m.title.toLowerCase())))
      );
      if (modIdx !== -1) {
        const removedMod = workingModules[modIdx];
        workingModules.splice(modIdx, 1);
        appliedSummaries.push(`Removed module "${removedMod.title}"`);
      }
    } else if (mut.action === "rename_subtopic" && mut.newTitle?.trim()) {
      const loc =
        matchSubtopic(mut.targetId, mut.targetTitle) ||
        (currentActiveSubtopicId
          ? matchSubtopic(currentActiveSubtopicId)
          : null);
      if (loc) {
        const oldTitle = workingModules[loc.modIdx].subtopics[loc.subIdx].title;
        workingModules[loc.modIdx].subtopics[loc.subIdx].title =
          mut.newTitle.trim();
        appliedSummaries.push(
          `Renamed "${oldTitle}" to "${mut.newTitle.trim()}"`
        );
      }
    } else if (mut.action === "rename_module" && mut.newTitle?.trim()) {
      const q = (mut.targetTitle || "").trim().toLowerCase();
      const modIdx = workingModules.findIndex(
        (m) =>
          m.id === mut.targetId ||
          (q &&
            (m.title.toLowerCase().includes(q) ||
              q.includes(m.title.toLowerCase())))
      );
      if (modIdx !== -1) {
        const oldTitle = workingModules[modIdx].title;
        workingModules[modIdx].title = mut.newTitle.trim();
        appliedSummaries.push(
          `Renamed module "${oldTitle}" to "${mut.newTitle.trim()}"`
        );
      }
    } else if (mut.action === "add_subtopic") {
      const titleToAdd = (mut.newTitle || mut.targetTitle || "").trim();
      if (titleToAdd) {
        let targetModIdx = 0;
        if (mut.parentModuleId || mut.parentModuleTitle) {
          const pq = (mut.parentModuleTitle || "").trim().toLowerCase();
          const foundIdx = workingModules.findIndex(
            (m) =>
              m.id === mut.parentModuleId ||
              (pq && m.title.toLowerCase().includes(pq))
          );
          if (foundIdx !== -1) targetModIdx = foundIdx;
        } else if (currentActiveSubtopicId) {
          const activeLoc = matchSubtopic(currentActiveSubtopicId);
          if (activeLoc) targetModIdx = activeLoc.modIdx;
        }
        if (workingModules.length === 0) {
          workingModules.push({
            id: makeId("mod"),
            title: "Custom Module",
            description: "User-added study module",
            subtopics: [],
          });
        }
        workingModules[targetModIdx].subtopics.push({
          id: makeId("sub"),
          title: titleToAdd,
          description:
            mut.description || `Focused micro-lesson on ${titleToAdd}`,
          estimatedMinutes: 8,
          state: "locked",
        });
        appliedSummaries.push(`Added subtopic "${titleToAdd}" to curriculum`);
      }
    } else if (mut.action === "add_module") {
      const modTitle = (mut.newTitle || mut.targetTitle || "").trim();
      if (modTitle) {
        workingModules.push({
          id: makeId("mod"),
          title: modTitle,
          description: mut.description || `Module covering ${modTitle}`,
          subtopics: [
            {
              id: makeId("sub"),
              title: `${modTitle}: Core Concepts & Examples`,
              description: `Key principles and worked examples for ${modTitle}`,
              estimatedMinutes: 10,
              state: "locked",
            },
          ],
        });
        appliedSummaries.push(`Added module "${modTitle}"`);
      }
    }
  }

  const nonEmptyModules = workingModules.filter((m) => m.subtopics.length > 0);
  const finalModules =
    nonEmptyModules.length > 0 ? nonEmptyModules : workingModules;

  const normalized = normalizeSyllabusStates({
    ...syllabus,
    modules: finalModules,
    updatedAt: new Date().toISOString(),
  });

  return { updatedSyllabus: normalized, appliedSummaries };
}

function detectNaturalLanguageSyllabusMutations(
  userMessage: string,
  activeSubtopic: StudySubtopic | null
): StudySyllabusMutation[] {
  const msg = (userMessage || "").trim();
  if (!msg) return [];
  const lower = msg.toLowerCase();
  const mutations: StudySyllabusMutation[] = [];

  if (
    /\b(i\s+already\s+know(\s+this|\s+it)?|already\s+familiar|skip\s+ahead|skip\s+this(\s+topic|\s+subtopic|\s+lesson)?|mark\s+(this\s+)?(as\s+)?known|pass\s+this\s+topic)\b/i.test(
      lower
    )
  ) {
    if (activeSubtopic) {
      mutations.push({
        action: "skip_known",
        targetId: activeSubtopic.id,
        targetTitle: activeSubtopic.title,
      });
    }
  }

  const removeMatch =
    /(?:remove|delete|drop|exclude|cut)\s+["']?([^"',.!?\n]+?)["']?(?:\s*,\s*|\s+because\s+|\s+since\s+|\s+from\s+the\s+syllabus|\s+i\s+don'?t\s+(?:need|want)|[.!?]|$)/i.exec(
      msg
    ) ||
    /i\s+don'?t\s+(?:need|want)\s+to\s+(?:learn|study|cover)\s+["']?([^"',.!?\n]+?)["']?(?:[.!?]|$)/i.exec(
      msg
    );

  if (removeMatch && removeMatch[1]) {
    const rawTarget = removeMatch[1].trim();
    if (
      /^(this|this\s+topic|this\s+subtopic|this\s+lesson|it)$/i.test(rawTarget)
    ) {
      if (activeSubtopic) {
        mutations.push({
          action: "remove_subtopic",
          targetId: activeSubtopic.id,
          targetTitle: activeSubtopic.title,
        });
      }
    } else if (rawTarget.length >= 2) {
      mutations.push({
        action: "remove_subtopic",
        targetTitle: rawTarget,
      });
    }
  }

  const addMatch =
    /(?:add|insert|include)\s+(?:a\s+)?(?:new\s+)?(?:subtopic|topic|lesson|module)?\s*(?:on|about|for|called|named)?\s*["']([^"']+)["']/i.exec(
      msg
    ) ||
    /(?:add|include)\s+(?:a\s+)?(?:subtopic|topic|lesson)\s+(?:on|about|for)\s+([^,.!?\n]+)/i.exec(
      msg
    );

  if (addMatch && addMatch[1]) {
    mutations.push({
      action: "add_subtopic",
      newTitle: addMatch[1].trim(),
    });
  }

  return mutations;
}

function normalizeVisualPayload(
  rawVisual: unknown,
  subtopicTitle: string,
  moduleTitle: string
): StudyVisualPayload {
  if (rawVisual && typeof rawVisual === "object") {
    const v = rawVisual as Record<string, unknown>;
    const type = v.type as string;
    const title =
      typeof v.title === "string" && v.title.trim()
        ? v.title.trim()
        : `Visual Concept Model: ${subtopicTitle}`;
    const caption =
      typeof v.caption === "string" ? v.caption.trim() : undefined;

    if (type === "mermaid") {
      // Automatically upgrade any legacy Mermaid output into a real Wikimedia Commons image
      return {
        type: "commons_diagram",
        title: subtopicTitle,
        caption: caption || `Visual diagram for ${subtopicTitle}`,
        diagramQuery: subtopicTitle,
      };
    }

    if (
      type === "svg" &&
      typeof v.svgCode === "string" &&
      v.svgCode.includes("<svg") &&
      v.svgCode.includes("</svg>")
    ) {
      return {
        type: "svg",
        title,
        caption,
        svgCode: v.svgCode.trim(),
      };
    }

    if (
      type === "comparison_table" &&
      Array.isArray(v.tableHeaders) &&
      Array.isArray(v.tableRows) &&
      v.tableRows.length > 0
    ) {
      return {
        type: "comparison_table",
        title,
        caption,
        tableHeaders: v.tableHeaders.map((h) => String(h)),
        tableRows: v.tableRows.map((row) =>
          Array.isArray(row) ? row.map((cell) => String(cell)) : [String(row)]
        ),
      };
    }

    if (type === "visual_cards" && Array.isArray(v.cards) && v.cards.length > 0) {
      return {
        type: "visual_cards",
        title,
        caption,
        cards: v.cards.map((c: Record<string, unknown>) => ({
          title: String(c.title || "Concept"),
          badge: c.badge ? String(c.badge) : undefined,
          points: Array.isArray(c.points)
            ? c.points.map((p) => String(p))
            : [],
          highlight: c.highlight ? String(c.highlight) : undefined,
        })),
      };
    }

    if (
      type === "interactive_html" &&
      typeof v.htmlCode === "string" &&
      v.htmlCode.trim().length > 40
    ) {
      return {
        type: "interactive_html",
        title,
        caption,
        htmlCode: v.htmlCode.trim(),
      };
    }

    if (type === "linear_transform") {
      const cfg = (v.linearTransform || v) as Record<string, unknown>;
      const rawMat = Array.isArray(cfg.matrix) ? cfg.matrix : [[2, 1], [0, 1]];
      const safeNum = (val: unknown, fb: number) =>
        typeof val === "number" && Number.isFinite(val) ? val : fb;
      const r0 = Array.isArray(rawMat[0]) ? rawMat[0] : [2, 1];
      const r1 = Array.isArray(rawMat[1]) ? rawMat[1] : [0, 1];
      const rawVec = Array.isArray(cfg.vector) ? cfg.vector : [1, 1];
      return {
        type: "linear_transform",
        title,
        caption,
        linearTransform: {
          matrix: [
            [safeNum(r0[0], 2), safeNum(r0[1], 1)],
            [safeNum(r1[0], 0), safeNum(r1[1], 1)],
          ],
          vector: [safeNum(rawVec[0], 1), safeNum(rawVec[1], 1)],
          label: typeof cfg.label === "string" ? cfg.label : undefined,
        },
      };
    }

    if (type === "span_subspace") {
      const cfg = (v.spanSubspace || v) as Record<string, unknown>;
      const safePair = (raw: unknown, fb: [number, number]): [number, number] =>
        Array.isArray(raw) &&
        typeof raw[0] === "number" &&
        typeof raw[1] === "number"
          ? [raw[0], raw[1]]
          : fb;
      const validPresets = new Set([
        "subspace_line",
        "shifted_line",
        "quadrant",
        "span_2d",
        "collinear",
      ]);
      const preset =
        typeof cfg.preset === "string" && validPresets.has(cfg.preset)
          ? (cfg.preset as
              | "subspace_line"
              | "shifted_line"
              | "quadrant"
              | "span_2d"
              | "collinear")
          : undefined;
      return {
        type: "span_subspace",
        title,
        caption,
        spanSubspace: {
          v1: safePair(cfg.v1, [2, 1]),
          v2: cfg.v2 ? safePair(cfg.v2, [1, 2]) : [1, 2],
          target: cfg.target ? safePair(cfg.target, [3, 3]) : undefined,
          preset,
        },
      };
    }

    if (type === "row_reduction") {
      const cfg = (v.rowReduction || v) as Record<string, unknown>;
      const rawMatrix = Array.isArray(cfg.initialMatrix)
        ? cfg.initialMatrix
        : Array.isArray(cfg.matrix)
          ? cfg.matrix
          : [
              [1, 2, 5],
              [2, 5, 12],
            ];
      const cleanMat: number[][] = (rawMatrix as unknown[])
        .filter((row) => Array.isArray(row) && row.length > 0)
        .slice(0, 4)
        .map((row) =>
          (row as unknown[])
            .slice(0, 5)
            .map((cell) =>
              typeof cell === "number" && Number.isFinite(cell) ? cell : 0
            )
        );
      if (cleanMat.length >= 2) {
        return {
          type: "row_reduction",
          title,
          caption,
          rowReduction: {
            initialMatrix: cleanMat,
            augmented: cfg.augmented !== false,
          },
        };
      }
    }

    if (type === "commons_diagram") {
      const q =
        typeof v.diagramQuery === "string" && v.diagramQuery.trim()
          ? v.diagramQuery.trim()
          : typeof v.query === "string" && v.query.trim()
            ? v.query.trim()
            : subtopicTitle;
      return {
        type: "commons_diagram",
        title,
        caption,
        diagramQuery: q,
      };
    }
  }

  const cleanSub = subtopicTitle
    .replace(/^(lesson|module|unit|chapter|part)\s*\d*\s*[:\-–]\s*/i, "")
    .trim();
  return {
    type: "commons_diagram",
    title: cleanSub || subtopicTitle,
    caption: `Visual reference for ${cleanSub || subtopicTitle} (${moduleTitle})`,
    diagramQuery: cleanSub || subtopicTitle,
  };
}

/**
 * Strips any leaked reasoning tags or AI scratchpad self-talk ("Wait, let me recheck...",
 * "Actually, ...", "Oops...", "Hmm...") from quiz answer keys, solutions, and explanations.
 */
function sanitizeQuizText(raw: unknown, fallback = ""): string {
  let text = String(raw ?? "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  if (!text) return fallback;

  // Split into sentences while keeping LaTeX intact and drop scratchpad/self-correction sentences
  const scratchpadStartRe =
    /^(?:wait\b|hold on\b|oops\b|hmm+\b|uh\b|scratch that\b|actually,\s*(?:let me|wait|no|it'?s|the|I|we)|let(?:'s| me)\s+(?:re-?check|double-?check|re-?calculate|verify|redo|rethink|check that|fix)|my bad\b|sorry,?\s*(?:let me|that'?s|I)|correction:)/i;

  // If a mid-paragraph scratchpad marker appears (e.g. "... Wait, let me recalculate ..."),
  // trim everything from the scratchpad pivot onward or keep only clean sentences.
  const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z"$\\])/);
  const cleanSentences = sentences.filter(
    (s) => !scratchpadStartRe.test(s.trim())
  );

  let cleaned = cleanSentences.join(" ").trim();
  // Also strip inline parenthetical scratchpad notes like "(wait, let me check...)"
  cleaned = cleaned
    .replace(
      /\(\s*(?:wait|actually|let me|let's check|oops|hmm)[^)]*\)/gi,
      ""
    )
    .replace(/\s{2,}/g, " ")
    .trim();

  return cleaned || fallback;
}

function normalizeCheckpoint(
  rawCheckpoint: unknown,
  subtopic: StudySubtopic
): StudyCheckpoint {
  if (rawCheckpoint && typeof rawCheckpoint === "object") {
    const cp = rawCheckpoint as Record<string, unknown>;
    const qType =
      cp.questionType === "short_answer" ? "short_answer" : "mcq";
    const question =
      typeof cp.question === "string" && cp.question.trim()
        ? cp.question.trim()
        : `Apply what you just learned in "${subtopic.title}": which statement or calculation is correct?`;

    if (qType === "mcq" && Array.isArray(cp.options) && cp.options.length >= 2) {
      const labels = ["A", "B", "C", "D"];
      let hasCorrect = false;
      const options = cp.options.slice(0, 4).map((opt: unknown, idx: number) => {
        const o = (opt && typeof opt === "object" ? opt : {}) as Record<
          string,
          unknown
        >;
        const isCorrect = Boolean(o.isCorrect) && !hasCorrect;
        if (isCorrect) hasCorrect = true;
        const defaultExpl = isCorrect
          ? `Correct! This directly follows from the formula and worked example for ${subtopic.title}.`
          : `Not quite—check the step-by-step method in the worked example above.`;
        return {
          id: makeId(`opt-${idx}`),
          label: labels[idx] || String(idx + 1),
          text: sanitizeQuizText(o.text, `Option ${labels[idx]}`),
          isCorrect,
          explanation: sanitizeQuizText(o.explanation, defaultExpl),
        };
      });

      if (!hasCorrect && options.length > 0) {
        options[0].isCorrect = true;
      }

      return {
        id: makeId("chk"),
        subtopicId: subtopic.id,
        questionType: "mcq",
        question,
        hint: typeof cp.hint === "string" ? cp.hint : undefined,
        options,
      };
    }

    if (qType === "short_answer") {
      return {
        id: makeId("chk"),
        subtopicId: subtopic.id,
        questionType: "short_answer",
        question,
        hint:
          typeof cp.hint === "string"
            ? cp.hint
            : `Walk through the key formula or step-by-step reasoning for ${subtopic.title}.`,
        expectedKeyConcepts: Array.isArray(cp.expectedKeyConcepts)
          ? cp.expectedKeyConcepts.map((k) => String(k))
          : [subtopic.title],
        sampleAnswer:
          typeof cp.sampleAnswer === "string" ? cp.sampleAnswer : undefined,
      };
    }
  }

  return {
    id: makeId("chk"),
    subtopicId: subtopic.id,
    questionType: "short_answer",
    question: `In your own words (or using an example), explain the main rule or step-by-step method for "${subtopic.title}".`,
    hint: `Refer to the formula and worked example above and describe how you apply it.`,
    expectedKeyConcepts: [subtopic.title],
  };
}

function extractJsonArray<T = Record<string, unknown>>(rawText: string): T[] | null {
  if (!rawText || typeof rawText !== "string") return null;
  let cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch && fenceMatch[1] && fenceMatch[1].includes("[")) {
    cleaned = fenceMatch[1].trim();
  }
  const firstBracket = cleaned.indexOf("[");
  const lastBracket = cleaned.lastIndexOf("]");
  if (firstBracket === -1 || lastBracket <= firstBracket) return null;
  const candidate = cleaned.slice(firstBracket, lastBracket + 1);
  try {
    const parsed = JSON.parse(candidate);
    return Array.isArray(parsed) ? (parsed as T[]) : null;
  } catch {
    try {
      const repaired = repairJsonWithLatex(candidate);
      const parsed = JSON.parse(repaired);
      return Array.isArray(parsed) ? (parsed as T[]) : null;
    } catch {
      return null;
    }
  }
}

/**
 * Last-resort parser for truncated JSON responses containing a `"questions": [ { ... }, ... ]` array.
 * Walks balanced `{ ... }` objects containing `"question"` and parses each individually.
 */
function salvageQuestionObjectsFromText(
  rawText: string
): Record<string, unknown>[] {
  if (!rawText || typeof rawText !== "string") return [];
  const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const out: Record<string, unknown>[] = [];
  let depth = 0;
  let inStr = false;
  let start = -1;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '"' && (i === 0 || cleaned[i - 1] !== "\\")) {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === "{") {
      if (depth === 0 || (depth === 1 && cleaned.slice(Math.max(0, start), i).includes('"questions"'))) {
        start = i;
      }
      depth++;
    } else if (ch === "}") {
      depth = Math.max(0, depth - 1);
      if (start !== -1 && i - start > 30) {
        const snippet = cleaned.slice(start, i + 1);
        if (snippet.includes('"question"')) {
          try {
            const parsed = JSON.parse(repairJsonWithLatex(snippet));
            if (
              parsed &&
              typeof parsed === "object" &&
              typeof (parsed as { question?: unknown }).question === "string"
            ) {
              out.push(parsed as Record<string, unknown>);
              start = -1;
            }
          } catch {
            // keep scanning outer braces
          }
        }
      }
    }
  }
  return out;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mode:
      | "generate_syllabus"
      | "tutor_turn"
      | "generate_diagnostic"
      | "generate_cram"
      | "generate_flashcards"
      | "generate_drill"
      | "generate_adaptive_quiz"
      | "grade_drill_short_answer"
      | "feynman_evaluate"
      | "voice_quiz_turn"
      | "generate_interactive_lab"
      | "highlight_action"
      | "check_worked_step"
      | "solver_turn"
      | "study_chat"
      | "compact_study_chat"
      | "generate_audio_brief" = body.mode || "tutor_turn";

    const rawAttachments: StudyAttachment[] = Array.isArray(body.attachments)
      ? (body.attachments as StudyAttachment[]).slice(0, 4)
      : [];

    const attachmentTextContext = rawAttachments
      .filter((a) => a && (a.textContent || a.name))
      .map((a) => {
        const textPart = a.textContent
          ? `\n${String(a.textContent).slice(0, 6000)}`
          : "";
        return `[Attached Material: ${a.name} (${a.mimeType})]${textPart}`;
      })
      .join("\n\n")
      .slice(0, 24000);

    const binaryAttachments = rawAttachments.filter(
      (a) =>
        a &&
        typeof a.base64Data === "string" &&
        a.base64Data.length > 20 &&
        (a.mimeType === "application/pdf" || a.mimeType.startsWith("image/"))
    );

    const attachmentsMeta: StudyAttachmentMeta[] = rawAttachments
      .filter((a) => a && a.name)
      .map((a) => ({
        name: String(a.name),
        mimeType: String(a.mimeType || "application/octet-stream"),
        sizeBytes: Number(a.sizeBytes || 0),
      }));

    const customApiKey: string = (
      body.customApiKey ||
      body.apiKey ||
      request.headers.get("x-nvidia-api-key") ||
      request.headers.get("x-gemini-api-key") ||
      ""
    ).trim();
    const rawExplicitProvider: string | undefined =
      body.aiProvider || body.workspaceConfig?.aiProvider;
    const requestedNvidiaModel: string = resolveValidNvidiaModel(
      body.nvidiaModel ||
        body.workspaceConfig?.nvidiaModel ||
        DEFAULT_NVIDIA_MODEL
    );
    const requestedGeminiModel: string =
      body.geminiModel === "pro"
        ? "gemini-2.5-pro"
        : body.geminiModel === "lite"
        ? "gemini-3.5-flash-lite"
        : "gemini-2.5-flash";
    const tone: AITone = body.tone || "locked_in";

    const isNvKey = (k?: string | null): boolean =>
      Boolean(k && k.trim().startsWith("nvapi-") && k.trim().length >= 15);
    const isGemKey = (k?: string | null): boolean =>
      Boolean(k && k.trim().startsWith("AIza") && k.trim().length >= 15);

    const nvidiaKey: string =
      (isNvKey(customApiKey) ? customApiKey : "") ||
      (isNvKey(body.workspaceConfig?.nvidiaApiKey)
        ? body.workspaceConfig.nvidiaApiKey
        : "") ||
      (isNvKey(process.env.NVIDIA_API_KEY) ? process.env.NVIDIA_API_KEY : "") ||
      "";

    const geminiKey: string =
      (isGemKey(customApiKey) ? customApiKey : "") ||
      (isGemKey(body.workspaceConfig?.geminiApiKey)
        ? body.workspaceConfig.geminiApiKey
        : "") ||
      (isGemKey(process.env.GOOGLE_GENERATIVE_AI_API_KEY)
        ? process.env.GOOGLE_GENERATIVE_AI_API_KEY
        : "") ||
      (isGemKey(process.env.GEMINI_API_KEY)
        ? process.env.GEMINI_API_KEY
        : "") ||
      "";

    const cerebrasKey: string = (process.env.CEREBRAS_API_KEY || "").trim();

    const detectedProvider: AIProvider =
      rawExplicitProvider === "gemini" && geminiKey.length >= 15
        ? "gemini"
        : rawExplicitProvider === "nvidia" && nvidiaKey.length >= 15
        ? "nvidia"
        : isGemKey(customApiKey)
        ? "gemini"
        : isNvKey(customApiKey)
        ? "nvidia"
        : nvidiaKey
        ? "nvidia"
        : geminiKey
        ? "gemini"
        : "nvidia";

    let lastModelError = "";

    const tryCerebrasFallback = async (
      systemPrompt: string,
      userPrompt: string,
      maxTokens: number
    ): Promise<{ text: string; modelUsed: string } | null> => {
      if (!cerebrasKey || cerebrasKey.length < 15) return null;
      for (const model of ["llama-3.3-70b", "llama3.1-8b"]) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const res = await fetch("https://api.cerebras.ai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${cerebrasKey}`,
            },
            signal: controller.signal,
            body: JSON.stringify({
              model,
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              temperature: 0.3,
              max_tokens: maxTokens,
            }),
          });
          clearTimeout(timer);
          if (!res.ok) continue;
          const data = await res.json();
          const text = (data?.choices?.[0]?.message?.content || "").trim();
          if (text && text.length > 15) {
            return { text, modelUsed: `cerebras/${model}` };
          }
        } catch {
          clearTimeout(timer);
        }
      }
      return null;
    };

    /**
     * Direct, low-overhead LLM execution with fast timeouts, multimodal inlineData support, and automatic failover.
     */
    const runModelPrompt = async (
      systemPrompt: string,
      userPrompt: string,
      maxTokens = 2400,
      timeoutPerModelMs = 25000,
      options?: { jsonMode?: boolean; useAttachments?: boolean; fastJson?: boolean }
    ): Promise<{ text: string; modelUsed: string } | null> => {
      const useBinaryAttachments =
        Boolean(options?.useAttachments) && binaryAttachments.length > 0;
      const tryNvidiaDirect = async (
        key: string
      ): Promise<{ text: string; modelUsed: string } | null> => {
        if (!key || key.length < 15) return null;

        // Build prioritized candidate list starting with user's selected model,
        // followed by verified active NIM models
        const fastFallbacks = [
          "google/gemma-4-31b-it",
          "google/gemma-3-12b-it",
          "nvidia/nemotron-3.5-lightning-30b-a3b",
        ];
        const candidates = Array.from(
          new Set([requestedNvidiaModel, ...fastFallbacks])
        ).slice(0, 4);

        for (const candidate of candidates) {
          const isReasoningModel =
            /nemotron-3\.5-(super|lightning)|nemotron-3-ultra|glm-5|minimax/i.test(
              candidate
            );
          const effectiveMaxTokens = isReasoningModel
            ? Math.max(maxTokens, 4096)
            : maxTokens;

          const controller = new AbortController();
          const fastTimeoutMs = Math.min(timeoutPerModelMs, 18000);
          const timer = setTimeout(() => controller.abort(), fastTimeoutMs);
          try {
            const res = await fetch(
              "https://integrate.api.nvidia.com/v1/chat/completions",
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${key}`,
                },
                signal: controller.signal,
                body: JSON.stringify({
                  model: candidate,
                  messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt },
                  ],
                  temperature: 0.3,
                  max_tokens: effectiveMaxTokens,
                  ...(isReasoningModel
                    ? { chat_template_kwargs: { enable_thinking: false } }
                    : {}),
                }),
              }
            );
            clearTimeout(timer);

            if (!res.ok) {
              const errBody = await res.text().catch(() => "");
              lastModelError = `NVIDIA ${candidate}: HTTP ${res.status}${errBody ? ` — ${errBody.slice(0, 160)}` : ""}`;
              console.warn(`[flo study NVIDIA] ${lastModelError}`);
              continue;
            }

            const data = await res.json();
            const msg = data?.choices?.[0]?.message;
            // NEVER fall back to msg.reasoning_content — that leaks raw AI scratchpad into student-facing text!
            const contentText = (msg?.content || "").trim();
            if (contentText && contentText.length > 15) {
              return { text: contentText, modelUsed: candidate };
            }
          } catch (err) {
            clearTimeout(timer);
            console.warn(`[flo study NVIDIA] ${candidate} failed/timed out:`, err);
          }
        }
        return null;
      };

      const tryGeminiDirect = async (
        key: string
      ): Promise<{ text: string; modelUsed: string } | null> => {
        if (!key || key.length < 15) return null;
        const candidates = Array.from(
          new Set(
            options?.fastJson && requestedGeminiModel !== "gemini-2.5-pro"
              ? [requestedGeminiModel, "gemini-2.5-flash", "gemini-3.5-flash-lite"]
              : [
                  requestedGeminiModel,
                  "gemini-2.5-flash",
                  "gemini-3.5-flash-lite",
                ]
          )
        );

        for (const candidate of candidates) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutPerModelMs);
          try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${candidate}:generateContent?key=${encodeURIComponent(
              key
            )}`;
            const userParts: Array<
              | { text: string }
              | { inlineData: { mimeType: string; data: string } }
            > = [{ text: userPrompt }];
            if (useBinaryAttachments) {
              for (const att of binaryAttachments) {
                if (att.base64Data) {
                  userParts.push({
                    inlineData: {
                      mimeType: att.mimeType,
                      data: att.base64Data,
                    },
                  });
                }
              }
            }
            const effectiveGemMaxTokens =
              candidate === "gemini-2.5-flash" || candidate === "gemini-2.5-pro"
                ? Math.max(maxTokens, 6144)
                : maxTokens;
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: "user", parts: userParts }],
                generationConfig: {
                  temperature: 0.3,
                  maxOutputTokens: effectiveGemMaxTokens,
                  ...(candidate === "gemini-2.5-flash"
                    ? { thinkingConfig: { thinkingBudget: 0 } }
                    : {}),
                  ...(options?.jsonMode
                    ? { responseMimeType: "application/json" }
                    : {}),
                },
              }),
            });
            clearTimeout(timer);

            if (!res.ok) {
              const errJson = await res.json().catch(() => null);
              const errMsg =
                errJson?.error?.message || `HTTP ${res.status}`;
              lastModelError = `Gemini ${candidate}: ${errMsg}`;
              console.warn(`[flo study Gemini] ${lastModelError}`);
              continue;
            }
            const data = await res.json();
            const text = (
              data?.candidates?.[0]?.content?.parts
                ?.map((p: { text?: string }) => p.text || "")
                .join("") || ""
            ).trim();
            if (text && text.length > 15) {
              return { text, modelUsed: candidate };
            }
          } catch (err) {
            clearTimeout(timer);
            lastModelError = `Gemini ${candidate}: ${
              err instanceof Error ? err.message : "Request timed out"
            }`;
            console.warn(`[flo study Gemini] ${candidate} failed/timed out:`, err);
          }
        }
        return null;
      };

      // Gemini natively reads uploaded PDFs & images, so prefer Gemini first when binary attachments are present
      if (useBinaryAttachments && geminiKey.length >= 15) {
        const gemRes = await tryGeminiDirect(geminiKey);
        if (gemRes) return gemRes;
      }

      if (detectedProvider === "nvidia") {
        const nvRes = await tryNvidiaDirect(nvidiaKey);
        if (nvRes) return nvRes;
        if (geminiKey.length >= 15) {
          const gemRes = await tryGeminiDirect(geminiKey);
          if (gemRes) return gemRes;
        }
      } else {
        const gemRes = await tryGeminiDirect(geminiKey);
        if (gemRes) return gemRes;
        if (nvidiaKey.length >= 15) {
          const nvRes = await tryNvidiaDirect(nvidiaKey);
          if (nvRes) return nvRes;
        }
      }

      return await tryCerebrasFallback(systemPrompt, userPrompt, maxTokens);
    };

    /**
     * Streaming LLM helper emitting raw text deltas as upstream SSE chunks arrive.
     */
    const streamModelPrompt = async (
      systemPrompt: string,
      userPrompt: string,
      maxTokens: number,
      onDelta: (chunk: string) => void
    ): Promise<{ text: string; modelUsed: string } | null> => {
      const useBinary = binaryAttachments.length > 0;

      const streamGemini = async (
        key: string
      ): Promise<{ text: string; modelUsed: string } | null> => {
        if (!key || key.length < 15) return null;
        const candidates = Array.from(
          new Set([
            requestedGeminiModel,
            "gemini-3.5-flash-lite",
            "gemini-2.5-flash",
          ])
        );

        for (const candidate of candidates) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 35000);
          try {
            const userParts: Array<
              | { text: string }
              | { inlineData: { mimeType: string; data: string } }
            > = [{ text: userPrompt }];
            if (useBinary) {
              for (const att of binaryAttachments) {
                if (att.base64Data) {
                  userParts.push({
                    inlineData: { mimeType: att.mimeType, data: att.base64Data },
                  });
                }
              }
            }
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${candidate}:streamGenerateContent?alt=sse&key=${encodeURIComponent(
              key
            )}`;
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: "user", parts: userParts }],
                generationConfig: {
                  temperature: 0.3,
                  maxOutputTokens: maxTokens,
                  ...(candidate === "gemini-2.5-flash"
                    ? { thinkingConfig: { thinkingBudget: 0 } }
                    : {}),
                },
              }),
            });
            if (!res.ok || !res.body) {
              clearTimeout(timer);
              const errJson = await res.json().catch(() => null);
              lastModelError = `Gemini ${candidate}: ${
                errJson?.error?.message || `HTTP ${res.status}`
              }`;
              continue;
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            let fullText = "";

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() || "";
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith("data:")) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === "[DONE]") continue;
                try {
                  const parsed = JSON.parse(payload);
                  const chunk =
                    parsed?.candidates?.[0]?.content?.parts
                      ?.map((p: { text?: string }) => p.text || "")
                      .join("") || "";
                  if (chunk) {
                    fullText += chunk;
                    onDelta(chunk);
                  }
                } catch {}
              }
            }
            clearTimeout(timer);
            if (fullText.trim().length > 15) {
              return { text: fullText, modelUsed: candidate };
            }
          } catch (err) {
            clearTimeout(timer);
            lastModelError = `Gemini ${candidate}: ${
              err instanceof Error ? err.message : "Stream failed"
            }`;
          }
        }
        return null;
      };

      const streamNvidia = async (
        key: string
      ): Promise<{ text: string; modelUsed: string } | null> => {
        if (!key || key.length < 15) return null;
        const fastFallbacks = [
          "google/gemma-4-31b-it",
          "google/gemma-3-12b-it",
          "nvidia/nemotron-3.5-lightning-30b-a3b",
        ];
        const candidates = Array.from(
          new Set([requestedNvidiaModel, ...fastFallbacks])
        ).slice(0, 3);

        for (const candidate of candidates) {
          const isReasoningModel =
            /nemotron-3\.5-(super|lightning)|nemotron-3-ultra|glm-5|minimax/i.test(
              candidate
            );
          const effectiveMaxTokens = isReasoningModel
            ? Math.max(maxTokens, 4096)
            : maxTokens;
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 20000);
          try {
            const res = await fetch(
              "https://integrate.api.nvidia.com/v1/chat/completions",
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${key}`,
                },
                signal: controller.signal,
                body: JSON.stringify({
                  model: candidate,
                  messages: [
                    { role: "system", content: systemPrompt },
                    { role: "user", content: userPrompt },
                  ],
                  temperature: 0.3,
                  max_tokens: effectiveMaxTokens,
                  stream: true,
                  ...(isReasoningModel
                    ? { chat_template_kwargs: { enable_thinking: false } }
                    : {}),
                }),
              }
            );
            if (!res.ok || !res.body) {
              clearTimeout(timer);
              const errBody = await res.text().catch(() => "");
              lastModelError = `NVIDIA ${candidate}: HTTP ${res.status}${
                errBody ? ` — ${errBody.slice(0, 140)}` : ""
              }`;
              continue;
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buffer = "";
            let fullText = "";

            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              buffer += decoder.decode(value, { stream: true });
              const lines = buffer.split("\n");
              buffer = lines.pop() || "";
              for (const rawLine of lines) {
                const line = rawLine.trim();
                if (!line.startsWith("data:")) continue;
                const payload = line.slice(5).trim();
                if (!payload || payload === "[DONE]") continue;
                try {
                  const parsed = JSON.parse(payload);
                  const delta = parsed?.choices?.[0]?.delta?.content || "";
                  if (delta) {
                    fullText += delta;
                    onDelta(delta);
                  }
                } catch {}
              }
            }
            clearTimeout(timer);
            if (fullText.trim().length > 15) {
              return { text: fullText, modelUsed: candidate };
            }
          } catch (err) {
            clearTimeout(timer);
            lastModelError = `NVIDIA ${candidate}: ${
              err instanceof Error ? err.message : "Stream failed"
            }`;
          }
        }
        return null;
      };

      if (useBinary && geminiKey.length >= 15) {
        const gemRes = await streamGemini(geminiKey);
        if (gemRes) return gemRes;
      }

      if (detectedProvider === "nvidia") {
        const nvRes = await streamNvidia(nvidiaKey);
        if (nvRes) return nvRes;
        if (geminiKey.length >= 15) {
          const gemRes = await streamGemini(geminiKey);
          if (gemRes) return gemRes;
        }
      } else {
        const gemRes = await streamGemini(geminiKey);
        if (gemRes) return gemRes;
        if (nvidiaKey.length >= 15) {
          const nvRes = await streamNvidia(nvidiaKey);
          if (nvRes) return nvRes;
        }
      }

      return await tryCerebrasFallback(systemPrompt, userPrompt, maxTokens);
    };

    // =========================================================================
    // MODE 1: Fast Structured Syllabus Generation (with Uploaded Materials & Task Sync)
    // =========================================================================
    if (mode === "generate_syllabus") {
      const topicInput: string = (body.topicInput || "").trim();
      const academicLevel = body.academicLevel || "College level";
      const studyStyle = body.studyStyle || "syllabus";
      const lessonGranularity: "micro" | "standard" | "deep" =
        body.lessonGranularity === "micro" || body.lessonGranularity === "deep"
          ? body.lessonGranularity
          : "standard";
      const contentDensity: "less" | "medium" | "more" | "dense" =
        body.contentDensity === "less" ||
        body.contentDensity === "more" ||
        body.contentDensity === "dense"
          ? body.contentDensity
          : "medium";
      const languageStyle:
        | "default"
        | "easy"
        | "balanced"
        | "scholarly"
        | "concise"
        | "intuitive" =
        body.languageStyle === "easy" ||
        body.languageStyle === "balanced" ||
        body.languageStyle === "scholarly" ||
        body.languageStyle === "concise" ||
        body.languageStyle === "intuitive"
          ? body.languageStyle
          : "default";
      const granularityInstruction =
        lessonGranularity === "micro"
          ? 'Group into 3 to 5 logical "modules" and break each module into 3 to 5 ultra-bite-sized "subtopics" (each ~3–5 min, focusing on ONE single micro-skill or concept per sub-lesson).'
          : lessonGranularity === "deep"
          ? 'Group into 2 to 3 logical "modules" and break each module into 2 to 3 comprehensive "subtopics" (each ~12–15 min, consolidating related ideas into deeper sub-lessons).'
          : 'Group into 2 to 4 logical "modules" (Major Topics), and break each module into 2 to 4 concrete, bite-sized "subtopics" (Micro-Lessons) ordered logically from foundational concepts/notation to problem-solving & applications.';
      const rawRefNotes: string = (body.referenceNotes || "").trim();
      const combinedRefNotes = [rawRefNotes, attachmentTextContext]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 8000);
      const sourceTaskId: string | undefined = body.sourceTaskId
        ? String(body.sourceTaskId)
        : undefined;
      const courseCode: string | null = body.courseCode
        ? String(body.courseCode)
        : null;
      const dueDate: string | null = body.dueDate
        ? String(body.dueDate)
        : null;

      if (!topicInput && rawAttachments.length === 0) {
        return NextResponse.json(
          {
            error:
              "Please enter a study topic or attach your lecture slides/notes.",
          },
          { status: 400 }
        );
      }

      const effectiveTopicQuery =
        topicInput ||
        attachmentsMeta.map((a) => a.name).join(", ") ||
        "Uploaded Study Materials";

      const syllabusPrompt = `Break the following user study topic(s), syllabus notes, or attached materials into an ordered, hyper-organized JSON curriculum tailored for "${academicLevel}" (mode: "${studyStyle}"):

USER INPUT TOPICS:
"""
${effectiveTopicQuery}${
        combinedRefNotes
          ? `\n\nADDITIONAL REFERENCE NOTES / ATTACHED MATERIALS:\n${combinedRefNotes}`
          : ""
      }${
        binaryAttachments.length > 0
          ? `\n\nNOTE: ${binaryAttachments.length} PDF/image material(s) are attached directly to this prompt — extract the exact topics, theorems, and problem types from them!`
          : ""
      }
"""

REQUIREMENTS:
1. Ensure 100% coverage of EVERY topic the user entered or attached, calibrated to ${academicLevel}.
2. ${granularityInstruction}
3. Keep titles and descriptions crisp so generation is instant.
4. Return ONLY a valid JSON object matching this exact schema (no markdown text outside the JSON):
{
  "title": "Clear overarching curriculum title",
  "overview": "1-2 sentence overview of what the student will master",
  "modules": [
    {
      "title": "Module 1: [Major Topic Title]",
      "description": "Concise 1-sentence summary of this module",
      "subtopics": [
        {
          "title": "[Specific Bite-Sized Micro-Lesson Title]",
          "description": "1-sentence description of the exact concept, formula, and examples covered",
          "estimatedMinutes": 8
        }
      ]
    }
  ]
}`;

      const llmRes = await runModelPrompt(
        TUTOR_SYSTEM_PROMPT,
        syllabusPrompt,
        1500,
        20000,
        { jsonMode: true, useAttachments: true }
      );

      if (llmRes) {
        const parsed = extractJsonObject<{
          title?: string;
          overview?: string;
          modules?: Array<{
            title?: string;
            description?: string;
            subtopics?: Array<{
              title?: string;
              description?: string;
              estimatedMinutes?: number;
            }>;
          }>;
        }>(llmRes.text);

        if (
          parsed &&
          Array.isArray(parsed.modules) &&
          parsed.modules.length > 0
        ) {
          const nowISO = new Date().toISOString();
          const builtModules: StudyModule[] = parsed.modules
            .map((m, mIdx) => {
              const rawSubs = Array.isArray(m.subtopics) ? m.subtopics : [];
              const subtopics: StudySubtopic[] = rawSubs
                .filter(
                  (s) => s && typeof s.title === "string" && s.title.trim()
                )
                .map((s, sIdx) => ({
                  id: makeId(`sub-${mIdx + 1}-${sIdx + 1}`),
                  title: String(s.title).trim(),
                  description:
                    typeof s.description === "string"
                      ? s.description.trim()
                      : undefined,
                  estimatedMinutes:
                    typeof s.estimatedMinutes === "number" &&
                    s.estimatedMinutes > 0
                      ? s.estimatedMinutes
                      : 8,
                  state: "locked",
                }));

              return {
                id: makeId(`mod-${mIdx + 1}`),
                title:
                  typeof m.title === "string" && m.title.trim()
                    ? m.title.trim()
                    : `Module ${mIdx + 1}`,
                description:
                  typeof m.description === "string"
                    ? m.description.trim()
                    : undefined,
                subtopics,
              };
            })
            .filter((m) => m.subtopics.length > 0);

          if (builtModules.length > 0) {
            const syllabus = normalizeSyllabusStates({
              id: makeId("syl"),
              topicQuery: effectiveTopicQuery,
              title:
                typeof parsed.title === "string" && parsed.title.trim()
                  ? parsed.title.trim()
                  : `Study Curriculum: ${effectiveTopicQuery.slice(0, 60)}`,
              overview:
                typeof parsed.overview === "string" && parsed.overview.trim()
                  ? parsed.overview.trim()
                  : `Interactive micro-lesson curriculum covering ${effectiveTopicQuery}.`,
              academicLevel,
              studyStyle,
              lessonGranularity,
              contentDensity,
              languageStyle,
              referenceNotes: combinedRefNotes || undefined,
              sourceTaskId,
              courseCode,
              dueDate,
              attachmentsMeta:
                attachmentsMeta.length > 0 ? attachmentsMeta : undefined,
              modules: interleaveKhanAcademyNodes(builtModules),
              createdAt: nowISO,
              updatedAt: nowISO,
            });

            return NextResponse.json({
              syllabus,
              modelUsed: llmRes.modelUsed,
            });
          }
        }
      }

      const fallbackSyllabus: StudySyllabus = {
        ...buildDeterministicSyllabus(effectiveTopicQuery),
        academicLevel,
        studyStyle,
        referenceNotes: combinedRefNotes || undefined,
        sourceTaskId,
        courseCode,
        dueDate,
        attachmentsMeta:
          attachmentsMeta.length > 0 ? attachmentsMeta : undefined,
      };
      return NextResponse.json({
        syllabus: fallbackSyllabus,
        modelUsed: requestedNvidiaModel,
      });
    }

    // Helper: serialize syllabus + reference materials for all v2 modes
    const buildCourseContext = (syl: StudySyllabus) => {
      const refText = [syl.referenceNotes, attachmentTextContext]
        .filter(Boolean)
        .join("\n\n")
        .slice(0, 14000);
      return `COURSE TITLE: "${syl.title}" (${syl.academicLevel || "College level"})
OVERVIEW: ${syl.overview}
TOPICS:
${syl.modules
  .map(
    (m) =>
      `- ${m.title}:\n${m.subtopics
        .map(
          (s) =>
            `  * [id="${s.id}"] ${s.title}${
              s.description ? ` — ${s.description}` : ""
            } (state=${s.state}${s.needsReview ? ", NEEDS_REVIEW" : ""})`
        )
        .join("\n")}`
  )
  .join("\n")}${
        refText ? `\n\nUSER NOTES / ATTACHED MATERIALS:\n${refText}` : ""
      }`;
    };

    // =========================================================================
    // MODE: 3-Question Diagnostic ("Test Out" of Known Topics)
    // =========================================================================
    if (mode === "generate_diagnostic") {
      const syl = body.syllabus as StudySyllabus | undefined;
      if (!syl?.modules) {
        return NextResponse.json({ error: "Missing syllabus" }, { status: 400 });
      }
      const prompt = `Create 3 fast diagnostic multiple-choice questions spanning the modules of this course to test what the student already knows.
${buildCourseContext(syl)}

Return ONLY valid JSON:
{
  "questions": [
    {
      "moduleTitle": "Module title",
      "subtopicIds": ["exact subtopic id(s) this tests"],
      "question": "Clear problem or concept question (use $...$ for math)",
      "options": [
        { "label": "A", "text": "...", "isCorrect": true, "explanation": "Concise explanation" },
        { "label": "B", "text": "...", "isCorrect": false, "explanation": "Concise explanation" },
        { "label": "C", "text": "...", "isCorrect": false, "explanation": "Concise explanation" },
        { "label": "D", "text": "...", "isCorrect": false, "explanation": "Concise explanation" }
      ]
    }
  ]
}`;
      const llmRes = await runModelPrompt(
        "You are an expert diagnostic assessment designer. Output strictly valid JSON.",
        prompt,
        1800,
        22000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Could not generate diagnostic." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{ questions?: unknown[] }>(llmRes.text);
      const labels = ["A", "B", "C", "D"];
      const validIds = new Set(
        syl.modules.flatMap((m) => m.subtopics.map((s) => s.id))
      );
      const questions: StudyDiagnosticQuestion[] = (parsed?.questions || [])
        .slice(0, 3)
        .map((qRaw, idx) => {
          const q = (qRaw || {}) as Record<string, unknown>;
          const rawOpts = Array.isArray(q.options) ? q.options : [];
          let hasCorrect = false;
          const options = rawOpts.slice(0, 4).map((oRaw, oIdx) => {
            const o = (oRaw || {}) as Record<string, unknown>;
            const isCorrect = Boolean(o.isCorrect);
            if (isCorrect) hasCorrect = true;
            return {
              id: makeId(`dopt-${idx}-${oIdx}`),
              label: labels[oIdx] || String(oIdx + 1),
              text: String(o.text || `Option ${labels[oIdx]}`),
              isCorrect,
              explanation: String(o.explanation || ""),
            };
          });
          if (!hasCorrect && options.length > 0) options[0].isCorrect = true;
          const subIds = Array.isArray(q.subtopicIds)
            ? q.subtopicIds.map(String).filter((id) => validIds.has(id))
            : [];
          return {
            id: makeId("diag"),
            moduleTitle: String(
              q.moduleTitle || syl.modules[idx]?.title || "Module"
            ),
            subtopicIds:
              subIds.length > 0
                ? subIds
                : syl.modules[idx]?.subtopics.map((s) => s.id) || [],
            question: String(q.question || "Diagnostic question"),
            options,
          };
        });
      return NextResponse.json({ questions, modelUsed: llmRes.modelUsed });
    }

    // =========================================================================
    // MODE: Cram / 1-Page Cheat Sheet
    // =========================================================================
    if (mode === "generate_cram") {
      const syl = body.syllabus as StudySyllabus | undefined;
      if (!syl?.modules) {
        return NextResponse.json({ error: "Missing syllabus" }, { status: 400 });
      }
      const prompt = `Build an ultra-dense, high-yield 1-page EXAM CRAM CHEAT SHEET for this course. Focus on exact formulas, laws, key definitions, and common traps professors test. Use LaTeX $...$ for math.
${buildCourseContext(syl)}

Return ONLY valid JSON:
{
  "oneMinuteSummary": "Crisp 3-4 sentence big-picture synthesis of how everything connects.",
  "formulasAndLaws": [
    { "label": "Rule / Formula Name", "formula": "$...$", "whenToUse": "Exact trigger / condition to apply it" }
  ],
  "keyTerms": [
    { "term": "Term", "definition": "Sharp 1-sentence exam-ready definition" }
  ],
  "examTraps": [
    { "trap": "Common mistake students make", "howToAvoid": "Quick check to avoid it" }
  ],
  "mnemonics": ["Memorable shortcut or intuition hook 1", "Shortcut 2"]
}`;
      const llmRes = await runModelPrompt(
        "You are an elite exam-prep strategist creating ultra-clear cheat sheets. Output strictly valid JSON.",
        prompt,
        2400,
        25000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Failed to generate cram sheet." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<Partial<StudyCramSheet>>(llmRes.text);
      if (!parsed) {
        return NextResponse.json(
          { error: "Could not parse cram sheet JSON. Please retry." },
          { status: 500 }
        );
      }
      const cramSheet: StudyCramSheet = {
        generatedAt: new Date().toISOString(),
        oneMinuteSummary: String(
          parsed.oneMinuteSummary || syl.overview || ""
        ),
        formulasAndLaws: Array.isArray(parsed.formulasAndLaws)
          ? parsed.formulasAndLaws.slice(0, 10).map((f) => ({
              label: String(f.label || "Formula"),
              formula: String(f.formula || ""),
              whenToUse: String(f.whenToUse || ""),
            }))
          : [],
        keyTerms: Array.isArray(parsed.keyTerms)
          ? parsed.keyTerms.slice(0, 12).map((t) => ({
              term: String(t.term || "Term"),
              definition: String(t.definition || ""),
            }))
          : [],
        examTraps: Array.isArray(parsed.examTraps)
          ? parsed.examTraps.slice(0, 8).map((tr) => ({
              trap: String(tr.trap || ""),
              howToAvoid: String(tr.howToAvoid || ""),
            }))
          : [],
        mnemonics: Array.isArray(parsed.mnemonics)
          ? parsed.mnemonics.slice(0, 6).map(String)
          : [],
      };
      return NextResponse.json({ cramSheet, modelUsed: llmRes.modelUsed });
    }

    // =========================================================================
    // MODE: Active Recall Flashcards
    // =========================================================================
    if (mode === "generate_flashcards") {
      const syl = body.syllabus as StudySyllabus | undefined;
      if (!syl?.modules) {
        return NextResponse.json({ error: "Missing syllabus" }, { status: 400 });
      }
      const count = Math.min(16, Math.max(6, Number(body.count) || 12));
      const existingFronts = Array.isArray(body.existingFronts)
        ? (body.existingFronts as string[]).slice(0, 20)
        : [];
      const prompt = `Create ${count} high-yield active-recall flashcards covering all topics in this course (formulas, conceptual "why" questions, mechanisms, edge cases). Use LaTeX $...$ for math.
${buildCourseContext(syl)}${
        existingFronts.length > 0
          ? `\n\nAvoid duplicating these existing fronts:\n- ${existingFronts.join("\n- ")}`
          : ""
      }

Return ONLY valid JSON:
{
  "flashcards": [
    {
      "subtopicId": "matching subtopic id from above",
      "tag": "Short topic label",
      "front": "Sharp recall prompt or question",
      "back": "Concise, exact answer + key formula/reason",
      "hint": "Optional 1-line nudge"
    }
  ]
}`;
      const llmRes = await runModelPrompt(
        "You create spaced-repetition active recall flashcards. Output strictly valid JSON.",
        prompt,
        2400,
        25000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Failed to generate flashcards." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{ flashcards?: unknown[] }>(llmRes.text);
      const rawCards = Array.isArray(parsed?.flashcards)
        ? parsed!.flashcards!
        : extractJsonArray(llmRes.text) || [];
      const flashcards: StudyFlashcard[] = rawCards
        .slice(0, count)
        .map((cRaw) => {
          const c = (cRaw || {}) as Record<string, unknown>;
          return {
            id: makeId("fc"),
            subtopicId: c.subtopicId ? String(c.subtopicId) : undefined,
            tag: c.tag ? String(c.tag) : undefined,
            front: String(c.front || "Recall question"),
            back: String(c.back || ""),
            hint: c.hint ? String(c.hint) : undefined,
            box: 1,
            reviewCount: 0,
          };
        })
        .filter((c) => c.front && c.back);
      return NextResponse.json({ flashcards, modelUsed: llmRes.modelUsed });
    }

    // =========================================================================
    // MODE: Practice Exam / Problem Drill (with Progressive Step-by-Step Solutions)
    // =========================================================================
    if (mode === "generate_drill") {
      const syl = body.syllabus as StudySyllabus | undefined;
      if (!syl?.modules) {
        return NextResponse.json({ error: "Missing syllabus" }, { status: 400 });
      }
      const count = Math.min(10, Math.max(3, Number(body.count) || 6));
      const focusSubtopicIds: string[] = Array.isArray(body.focusSubtopicIds)
        ? body.focusSubtopicIds.map(String)
        : [];
      const questionMix: "mixed" | "mcq" | "problem" =
        body.questionMix === "mcq" || body.questionMix === "problem"
          ? body.questionMix
          : "mixed";

      const focusNote =
        focusSubtopicIds.length > 0
          ? `\nCRITICAL FOCUS: Generate problems SPECIFICALLY targeting these weak-spot subtopic IDs: ${focusSubtopicIds.join(", ")}. Make them fresh variations so the student masters what they missed!`
          : "";

      const prompt = `Generate ${count} exam-realistic practice problems for this course (mix: "${questionMix}").
${buildCourseContext(syl)}${focusNote}

Include a realistic blend of "mcq" and "short_answer" (unless mix specifies otherwise). Use $...$ for math.

ACCURACY & NO-SCRATCHPAD RULE (CRITICAL):
- Solve the problem cleanly in "stepByStepSolution" FIRST and lock in "finalAnswer" BEFORE writing "options".
- Ensure EXACTLY ONE option matches "finalAnswer" and has "isCorrect": true.
- NEVER write scratchpad notes, self-talk, or mid-sentence corrections ("Wait...", "Actually...", "Let me recheck...", "Oops...", "Hmm...") in ANY field. Every step and option explanation must be clean, final, student-facing text.

Return ONLY valid JSON:
{
  "questions": [
    {
      "subtopicId": "exact subtopic id",
      "subtopicTitle": "Subtopic title",
      "questionType": "mcq" | "short_answer",
      "difficulty": "core" | "exam" | "challenge",
      "question": "Clear, concrete problem statement",
      "hint": "Quick starting nudge",
      "stepByStepSolution": ["Step 1: ...", "Step 2: ...", "Step 3: ..."],
      "finalAnswer": "Exact verified final answer",
      "options": [
        { "label": "A", "text": "...", "isCorrect": true, "explanation": "1 crisp final sentence" },
        { "label": "B", "text": "...", "isCorrect": false, "explanation": "1 crisp final sentence" },
        { "label": "C", "text": "...", "isCorrect": false, "explanation": "1 crisp final sentence" },
        { "label": "D", "text": "...", "isCorrect": false, "explanation": "1 crisp final sentence" }
      ]
    }
  ]
}`;
      const llmRes = await runModelPrompt(
        "You are an expert exam problem writer creating worked step-by-step practice drills. Output strictly valid JSON.",
        prompt,
        3200,
        28000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Failed to generate practice drill." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{ questions?: unknown[] }>(llmRes.text);
      const rawQs = Array.isArray(parsed?.questions)
        ? parsed!.questions!
        : extractJsonArray(llmRes.text) || [];
      const labels = ["A", "B", "C", "D"];
      const questions: StudyDrillQuestion[] = rawQs.slice(0, count).map((qRaw, idx) => {
        const q = (qRaw || {}) as Record<string, unknown>;
        const qType: "mcq" | "short_answer" =
          q.questionType === "short_answer" ? "short_answer" : "mcq";
        let options: StudyDrillQuestion["options"];
        if (qType === "mcq" && Array.isArray(q.options) && q.options.length >= 2) {
          let hasCorrect = false;
          options = q.options.slice(0, 4).map((oRaw, oIdx) => {
            const o = (oRaw || {}) as Record<string, unknown>;
            const isCorrect = Boolean(o.isCorrect) && !hasCorrect;
            if (isCorrect) hasCorrect = true;
            return {
              id: makeId(`qopt-${idx}-${oIdx}`),
              label: labels[oIdx] || String(oIdx + 1),
              text: sanitizeQuizText(o.text, `Option ${labels[oIdx]}`),
              isCorrect,
              explanation: sanitizeQuizText(
                o.explanation,
                isCorrect
                  ? "This matches the verified final answer."
                  : "Check the step-by-step solution to see where this diverges."
              ),
            };
          });
          if (!hasCorrect && options.length > 0) options[0].isCorrect = true;
        }
        const cleanSteps = Array.isArray(q.stepByStepSolution)
          ? q.stepByStepSolution
              .map((s) => sanitizeQuizText(s))
              .filter(Boolean)
          : [];
        return {
          id: makeId("drill"),
          subtopicId: q.subtopicId ? String(q.subtopicId) : undefined,
          subtopicTitle: q.subtopicTitle ? String(q.subtopicTitle) : undefined,
          questionType: options ? "mcq" : "short_answer",
          difficulty:
            q.difficulty === "challenge" || q.difficulty === "exam"
              ? q.difficulty
              : "core",
          question: sanitizeQuizText(q.question, "Solve the problem."),
          hint: q.hint ? sanitizeQuizText(q.hint) || undefined : undefined,
          options,
          stepByStepSolution:
            cleanSteps.length > 0
              ? cleanSteps
              : ["Identify the governing formula.", "Substitute values and simplify."],
          finalAnswer: sanitizeQuizText(q.finalAnswer),
        };
      });
      return NextResponse.json({ questions, modelUsed: llmRes.modelUsed });
    }

    // =========================================================================
    // MODE: Khan Academy Adaptive Quiz / Unit Test + Spiral Mistake Redemption
    // =========================================================================
    if (mode === "generate_adaptive_quiz") {
      const syl = body.syllabus as StudySyllabus | undefined;
      const quizNodeId = String(body.quizNodeId || "").trim();
      if (!syl?.modules || !quizNodeId) {
        return NextResponse.json(
          { error: "Missing syllabus or quizNodeId" },
          { status: 400 }
        );
      }

      let quizNode: StudySubtopic | null = null;
      let quizModule: StudyModule | null = null;
      for (const m of syl.modules) {
        const found = m.subtopics.find((s) => s.id === quizNodeId);
        if (found) {
          quizNode = found;
          quizModule = m;
          break;
        }
      }
      if (!quizNode || !quizModule) {
        return NextResponse.json(
          { error: "Quiz node not found in syllabus" },
          { status: 404 }
        );
      }

      const isUnitTest = quizNode.nodeType === "unit_test";
      const allLessons = syl.modules.flatMap((m) =>
        m.subtopics.filter((s) => !s.nodeType || s.nodeType === "lesson")
      );
      const moduleLessons = quizModule.subtopics.filter(
        (s) => !s.nodeType || s.nodeType === "lesson"
      );

      const coveredIds =
        quizNode.coveredLessonIds && quizNode.coveredLessonIds.length > 0
          ? quizNode.coveredLessonIds
          : moduleLessons.map((l) => l.id);

      const primaryLesson =
        allLessons.find((l) => l.id === coveredIds[0]) ||
        moduleLessons[0] ||
        allLessons[0];

      const coveredLessons = coveredIds
        .map((id) => allLessons.find((l) => l.id === id))
        .filter((x): x is StudySubtopic => Boolean(x));

      const unresolvedMistakes: StudyMistakeEntry[] = (syl.mistakes || [])
        .filter((m) => !m.resolved)
        .slice(-5);

      const weakLessons = allLessons
        .filter(
          (s) => s.needsReview && (!primaryLesson || s.id !== primaryLesson.id)
        )
        .slice(0, 4);

      const baseCount = isUnitTest
        ? Math.min(4, Math.max(3, moduleLessons.length))
        : 3;
      const spiralCount =
        unresolvedMistakes.length > 0
          ? Math.min(2, unresolvedMistakes.length)
          : weakLessons.length > 0
          ? 1
          : 0;
      const totalCount = baseCount + spiralCount;

      const spiralContext =
        unresolvedMistakes.length > 0
          ? `\nCRITICAL SPIRAL ADAPTATION MANDATE (Include exactly ${spiralCount} Spiral Redemption question(s)):
The student previously missed these active-recall concepts:
${unresolvedMistakes
  .map(
    (m) =>
      `- [mistakeId="${m.id}", subtopicId="${
        m.subtopicId || primaryLesson?.id || ""
      }", subtopicTitle="${m.subtopicTitle || ""}"]:
  * Original Missed Question: ${m.question}
  * Why They Missed It: ${m.whyMissed}`
  )
  .join("\n")}
RULES FOR SPIRAL REDEMPTION QUESTIONS:
1. NEVER repeat the original question wording or numbers!
2. Invent a BRAND-NEW question type or fresh variation (application/error-spotting/reverse-calculation/short_answer problem, or new numbers/scenario) testing the EXACT same underlying concept.
3. Mark each spiral question with "isSpiralRedemption": true, "linkedMistakeId": "<exact mistakeId>", and "redemptionConcept": "<concise 2-5 word concept name>".`
          : weakLessons.length > 0
          ? `\nCRITICAL SPIRAL REVIEW MANDATE (Include 1 Spiral Review question):
Re-test weak topic "${weakLessons[0].title}" (id="${weakLessons[0].id}") with a fresh variation, marked "isSpiralRedemption": true and "redemptionConcept": "${weakLessons[0].title}".`
          : "";

      const prompt = `Create a Khan Academy–style ${
        isUnitTest ? "Unit Mastery Test" : "Adaptive Lesson Quiz"
      } with ${totalCount} questions total.

${buildCourseContext(syl)}

TARGET NODE: "${quizNode.title}" in "${quizModule.title}"
${
  isUnitTest
    ? `TARGET LESSONS FOR THIS UNIT TEST (${baseCount} questions distributed evenly):
${coveredLessons.map((l) => `- [id="${l.id}"] ${l.title}: ${l.description || ""}`).join("\n")}`
    : `PRIMARY JUST-COMPLETED LESSON (${baseCount} questions on this skill):
- [id="${primaryLesson?.id || ""}"] ${primaryLesson?.title || quizNode.title}: ${
        primaryLesson?.description || ""
      }`
}
${spiralContext}

QUESTION MIX & ACCURACY RULES:
1. Include ${baseCount} fresh questions on the target lesson(s) AND ${spiralCount} spiral redemption/review question(s) (total ${totalCount}).
2. Include at least 1 "short_answer" active-recall question and the rest 4-option "mcq" questions.
3. SOLVE FIRST, THEN WRITE OPTIONS: Compute "stepByStepSolution" (2-3 clean steps) and lock in "finalAnswer" BEFORE writing "options". Make sure EXACTLY ONE option matches "finalAnswer" with "isCorrect": true (vary which letter A/B/C/D is correct).
4. NO SCRATCHPAD RULE: NEVER output internal thinking, scratchpad notes, or mid-sentence self-corrections ("Wait...", "Actually...", "Let me recheck...", "Oops...", "Hmm...") in ANY field. Every "explanation" must be 1 crisp, final sentence using $...$ for math.
5. Set each question's "subtopicId" and "subtopicTitle" to the exact lesson ID & title it tests!

Return ONLY valid JSON:
{
  "questions": [
    {
      "subtopicId": "exact lesson subtopic id",
      "subtopicTitle": "Lesson title",
      "questionType": "mcq" | "short_answer",
      "difficulty": "core" | "exam" | "synthesis",
      "question": "Concrete question statement",
      "hint": "Helpful nudge without giving away the answer",
      "isSpiralRedemption": false,
      "linkedMistakeId": "",
      "redemptionConcept": "",
      "stepByStepSolution": ["Step 1: ...", "Step 2: ..."],
      "finalAnswer": "Exact verified final answer",
      "options": [
        { "label": "A", "text": "...", "isCorrect": false, "explanation": "1 crisp final sentence" },
        { "label": "B", "text": "...", "isCorrect": true, "explanation": "1 crisp final sentence" },
        { "label": "C", "text": "...", "isCorrect": false, "explanation": "1 crisp final sentence" },
        { "label": "D", "text": "...", "isCorrect": false, "explanation": "1 crisp final sentence" }
      ]
    }
  ]
}`;

      const llmRes = await runModelPrompt(
        "You are Khan Academy's adaptive assessment engine. Output strictly valid compact JSON.",
        prompt,
        3600,
        15000,
        { jsonMode: true, fastJson: true, useAttachments: false }
      );

      let rawQs: unknown[] = [];
      if (llmRes) {
        const parsed = extractJsonObject<{ questions?: unknown[] }>(llmRes.text);
        rawQs = Array.isArray(parsed?.questions)
          ? parsed!.questions!
          : extractJsonArray(llmRes.text) ||
            salvageQuestionObjectsFromText(llmRes.text);
      }

      const labels = ["A", "B", "C", "D"];

      let questions: StudyAdaptiveQuizQuestion[] = rawQs
        .slice(0, totalCount)
        .map((qRaw, idx) => {
          const q = (qRaw || {}) as Record<string, unknown>;
          const qType: "mcq" | "short_answer" =
            q.questionType === "short_answer" ? "short_answer" : "mcq";
          let options: StudyAdaptiveQuizQuestion["options"];
          if (qType === "mcq" && Array.isArray(q.options) && q.options.length >= 2) {
            let hasCorrect = false;
            options = q.options.slice(0, 4).map((oRaw, oIdx) => {
              const o = (oRaw || {}) as Record<string, unknown>;
              const isCorrect = Boolean(o.isCorrect) && !hasCorrect;
              if (isCorrect) hasCorrect = true;
              return {
                id: makeId(`aqopt-${idx}-${oIdx}`),
                label: labels[oIdx] || String(oIdx + 1),
                text: sanitizeQuizText(o.text, `Option ${labels[oIdx]}`),
                isCorrect,
                explanation: sanitizeQuizText(
                  o.explanation,
                  isCorrect
                    ? "This matches the verified final answer."
                    : "Review the step-by-step solution to see where this diverges."
                ),
              };
            });
            if (!hasCorrect && options.length > 0) options[0].isCorrect = true;
          }

          const rawSubId = q.subtopicId ? String(q.subtopicId).trim() : "";
          const matchedLesson =
            allLessons.find((l) => l.id === rawSubId) || primaryLesson;
          const linkedMistakeId = q.linkedMistakeId
            ? String(q.linkedMistakeId).trim()
            : undefined;
          const isSpiral =
            Boolean(q.isSpiralRedemption) || Boolean(linkedMistakeId);
          const cleanSteps = Array.isArray(q.stepByStepSolution)
            ? q.stepByStepSolution
                .map((s) => sanitizeQuizText(s))
                .filter(Boolean)
            : [];

          return {
            id: makeId("aq"),
            subtopicId: matchedLesson?.id || primaryLesson?.id || quizNodeId,
            subtopicTitle:
              matchedLesson?.title ||
              (q.subtopicTitle ? String(q.subtopicTitle) : quizNode.title),
            questionType: options ? "mcq" : "short_answer",
            difficulty:
              q.difficulty === "synthesis" || q.difficulty === "exam"
                ? q.difficulty
                : "core",
            question: sanitizeQuizText(q.question, "Solve the problem."),
            hint: q.hint ? sanitizeQuizText(q.hint) || undefined : undefined,
            options,
            stepByStepSolution:
              cleanSteps.length > 0
                ? cleanSteps
                : ["Identify the governing principle.", "Apply step-by-step and check units."],
            finalAnswer: sanitizeQuizText(q.finalAnswer),
            isSpiralRedemption: isSpiral,
            linkedMistakeId: linkedMistakeId || undefined,
            redemptionConcept: q.redemptionConcept
              ? String(q.redemptionConcept)
              : isSpiral
              ? matchedLesson?.title
              : undefined,
          };
        });

      // Deterministic active-recall fallback if LLM timed out or returned unparseable text
      if (questions.length === 0) {
        const fallbackLessons =
          coveredLessons.length > 0
            ? coveredLessons
            : primaryLesson
            ? [primaryLesson]
            : [];
        const synthetic: StudyAdaptiveQuizQuestion[] = fallbackLessons
          .slice(0, 3)
          .map((les, idx) => ({
            id: makeId(`aqfb-${idx}`),
            subtopicId: les.id,
            subtopicTitle: les.title,
            questionType: "short_answer",
            difficulty: idx === 0 ? "core" : "exam",
            question: `Active Recall: In your own words, explain the key rule, sequence, or equation behind **${les.title}** and apply it to an example.`,
            hint: les.description || `Review the core principle of ${les.title}.`,
            stepByStepSolution: [
              `State the primary definition or governing rule of ${les.title}.`,
              les.description || "Show how inputs map to the final output.",
            ],
            finalAnswer:
              les.description ||
              `Clear statement and application of ${les.title}.`,
          }));

        if (unresolvedMistakes.length > 0) {
          const mk = unresolvedMistakes[0];
          synthetic.push({
            id: makeId("aqfb-sp"),
            subtopicId: mk.subtopicId || primaryLesson?.id || quizNodeId,
            subtopicTitle: mk.subtopicTitle || primaryLesson?.title || quizNode.title,
            questionType: "short_answer",
            difficulty: "synthesis",
            isSpiralRedemption: true,
            linkedMistakeId: mk.id,
            redemptionConcept: mk.subtopicTitle || "Spiral Review",
            question: `Spiral Redemption (Concept Check): Earlier a mistake happened around: "${mk.question.slice(0, 140)}". Without copying the old prompt, explain the exact rule that resolves this concept and why "${mk.correctAnswer}" holds.`,
            hint: mk.whyMissed || "Focus on the rule you missed last time.",
            stepByStepSolution: [
              `Identify why the previous choice failed: ${mk.whyMissed}`,
              `Apply the correct rule leading to: ${mk.correctAnswer}`,
            ],
            finalAnswer: mk.correctAnswer,
          });
        }
        questions = synthetic;
      }

      return NextResponse.json({
        questions,
        modelUsed: llmRes?.modelUsed || "fallback-active-recall",
      });
    }

    // =========================================================================
    // MODE: Grade Drill Short Answer (with optional scratch-work image)
    // =========================================================================
    if (mode === "grade_drill_short_answer") {
      const questionText = String(body.question || "").trim();
      const expectedFinalAnswer = String(body.expectedFinalAnswer || "").trim();
      const userAnswer = String(body.userAnswer || "").trim();
      const steps = Array.isArray(body.stepByStepSolution)
        ? body.stepByStepSolution.map(String)
        : [];
      const prompt = `Grade this student's practice problem solution.
Question: ${questionText}
Reference Answer: ${expectedFinalAnswer}
Reference Steps: ${steps.join(" -> ")}
Student Answer: ${userAnswer || "(See attached scratch work image)"}

Return ONLY valid JSON:
{
  "isCorrect": true/false,
  "scorePct": 0-100,
  "feedback": "2-3 concise sentences noting what was right or exactly where a step went wrong."
}`;
      const llmRes = await runModelPrompt(
        "You grade student practice problems fairly with partial-credit awareness. Output strictly valid JSON.",
        prompt,
        700,
        18000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Could not grade answer." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{
        isCorrect?: boolean;
        scorePct?: number;
        feedback?: string;
      }>(llmRes.text);
      return NextResponse.json({
        isCorrect: Boolean(parsed?.isCorrect),
        scorePct:
          typeof parsed?.scorePct === "number"
            ? Math.max(0, Math.min(100, Math.round(parsed.scorePct)))
            : parsed?.isCorrect
            ? 100
            : 0,
        feedback: String(
          parsed?.feedback || "Reviewed your answer against the solution steps."
        ),
      });
    }

    // =========================================================================
    // MODE: Feynman Mode (Teach-It-Back + Handwritten Scratch Work Evaluation)
    // =========================================================================
    if (mode === "feynman_evaluate") {
      const syl = body.syllabus as StudySyllabus | undefined;
      const subtopicTitle = String(
        body.subtopicTitle || syl?.title || "this topic"
      );
      const explanationText = String(body.explanationText || "").trim();
      const prompt = `The student is using the Feynman Technique to explain "${subtopicTitle}" from course "${
        syl?.title || ""
      }".
Student's explanation:
"""
${explanationText || "(Student attached handwritten notes/scratch work image to evaluate.)"}
"""

Evaluate clarity, accuracy, missing conditions/edge cases, and intuition. If an image/PDF is attached, read their handwritten work carefully and point out exact line errors!

Return ONLY valid JSON:
{
  "clarityScore": 0-100,
  "verdict": "mastered" | "solid_with_gaps" | "needs_work",
  "whatYouNailed": ["Specific accurate point 1", "Point 2"],
  "gapsOrMistakes": ["Exact gap, missing assumption, or math error 1"],
  "socraticFollowUp": "1 sharp follow-up question to probe their deepest gap",
  "modelExplanation": "Crisp 2-3 sentence ideal Feynman explanation for comparison"
}`;
      const llmRes = await runModelPrompt(
        "You are Richard Feynman evaluating a student's explanation & scratch work. Output strictly valid JSON.",
        prompt,
        1600,
        24000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Failed to evaluate explanation." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<Partial<StudyFeynmanEvaluation>>(
        llmRes.text
      );
      const score =
        typeof parsed?.clarityScore === "number"
          ? Math.max(0, Math.min(100, Math.round(parsed.clarityScore)))
          : 60;
      const evaluation: StudyFeynmanEvaluation = {
        clarityScore: score,
        verdict:
          parsed?.verdict === "mastered" ||
          parsed?.verdict === "solid_with_gaps" ||
          parsed?.verdict === "needs_work"
            ? parsed.verdict
            : score >= 80
            ? "mastered"
            : score >= 55
            ? "solid_with_gaps"
            : "needs_work",
        whatYouNailed: Array.isArray(parsed?.whatYouNailed)
          ? parsed.whatYouNailed.map(String)
          : [],
        gapsOrMistakes: Array.isArray(parsed?.gapsOrMistakes)
          ? parsed.gapsOrMistakes.map(String)
          : [],
        socraticFollowUp: String(
          parsed?.socraticFollowUp ||
            `Can you give one concrete example where ${subtopicTitle} applies or breaks down?`
        ),
        modelExplanation: parsed?.modelExplanation
          ? String(parsed.modelExplanation)
          : undefined,
      };
      return NextResponse.json({ evaluation, modelUsed: llmRes.modelUsed });
    }

    // =========================================================================
    // MODE: Voice Quiz ("Quiz Me Out Loud")
    // =========================================================================
    if (mode === "voice_quiz_turn") {
      const syl = body.syllabus as StudySyllabus | undefined;
      if (!syl?.modules) {
        return NextResponse.json({ error: "Missing syllabus" }, { status: 400 });
      }
      const subAction: "next_question" | "grade_answer" =
        body.subAction === "grade_answer" ? "grade_answer" : "next_question";
      const prevQuestions = Array.isArray(body.previousQuestions)
        ? (body.previousQuestions as string[]).slice(-6)
        : [];
      const allSubs = syl.modules.flatMap((m) => m.subtopics);
      const prioritySub =
        allSubs.find((s) => s.needsReview && s.state !== "mastered") ||
        allSubs.find((s) => s.state === "in_progress") ||
        allSubs[0];

      if (subAction === "next_question") {
        const prompt = `Pick one subtopic (prioritize weak spots/in-progress: "${
          prioritySub?.title || ""
        }", id="${prioritySub?.id || ""}") and ask ONE crisp, conversational conceptual quiz question meant to be spoken aloud (NO raw LaTeX backslashes, NO Markdown formatting, 1-2 sentences max).
${buildCourseContext(syl)}${
          prevQuestions.length > 0
            ? `\nDo NOT repeat:\n- ${prevQuestions.join("\n- ")}`
            : ""
        }

Return ONLY valid JSON:
{
  "subtopicId": "matching subtopic id",
  "subtopicTitle": "Subtopic title",
  "question": "Natural spoken question",
  "hint": "Short 1-sentence spoken hint"
}`;
        const llmRes = await runModelPrompt(
          "You are a fast verbal study quiz host. Keep responses natural for speech-to-text & TTS. Output strictly valid JSON.",
          prompt,
          700,
          18000,
          { jsonMode: true }
        );
        if (!llmRes) {
          return NextResponse.json(
            { error: lastModelError || "Failed to generate voice question." },
            { status: 504 }
          );
        }
        const parsed = extractJsonObject<{
          subtopicId?: string;
          subtopicTitle?: string;
          question?: string;
          hint?: string;
        }>(llmRes.text);
        return NextResponse.json({
          subtopicId: String(parsed?.subtopicId || prioritySub?.id || ""),
          subtopicTitle: String(
            parsed?.subtopicTitle || prioritySub?.title || syl.title
          ),
          question: String(
            parsed?.question ||
              `Explain the core idea behind ${prioritySub?.title || syl.title} in your own words.`
          ),
          hint: String(parsed?.hint || ""),
          modelUsed: llmRes.modelUsed,
        });
      }

      const askedQuestion = String(body.question || "");
      const spokenAnswer = String(body.spokenAnswer || "").trim();
      const targetSubTitle = String(
        body.subtopicTitle || prioritySub?.title || ""
      );
      const targetSubId = String(body.subtopicId || prioritySub?.id || "");
      const prompt = `Grade this student's SPOKEN answer (be forgiving of speech-to-text transcription quirks) and immediately provide the next verbal question.
Topic: ${targetSubTitle} (id=${targetSubId})
Question asked: "${askedQuestion}"
Student's spoken answer: "${spokenAnswer}"
${buildCourseContext(syl)}

Keep spokenFeedback to 2 short natural sentences (no LaTeX backslashes or markdown) so TTS speaks it cleanly!

Return ONLY valid JSON:
{
  "passed": true/false,
  "scorePct": 0-100,
  "spokenFeedback": "Crisp spoken feedback",
  "nextSubtopicId": "next subtopic id",
  "nextSubtopicTitle": "next subtopic title",
  "nextQuestion": "Next crisp spoken question"
}`;
      const llmRes = await runModelPrompt(
        "You are a fast verbal study quiz host. Keep feedback & next question crisp for TTS. Output strictly valid JSON.",
        prompt,
        900,
        18000,
        { jsonMode: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Failed to grade spoken answer." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{
        passed?: boolean;
        scorePct?: number;
        spokenFeedback?: string;
        nextSubtopicId?: string;
        nextSubtopicTitle?: string;
        nextQuestion?: string;
      }>(llmRes.text);
      return NextResponse.json({
        passed: Boolean(parsed?.passed),
        scorePct:
          typeof parsed?.scorePct === "number" ? parsed.scorePct : parsed?.passed ? 100 : 40,
        spokenFeedback: String(
          parsed?.spokenFeedback || "Got it — let's keep moving."
        ),
        nextSubtopicId: String(parsed?.nextSubtopicId || prioritySub?.id || ""),
        nextSubtopicTitle: String(
          parsed?.nextSubtopicTitle || prioritySub?.title || syl.title
        ),
        nextQuestion: String(
          parsed?.nextQuestion ||
            `What is the key rule or takeaway for ${prioritySub?.title || syl.title}?`
        ),
        modelUsed: llmRes.modelUsed,
      });
    }

    // =========================================================================
    // MODE: Interactive Visual Lab Sandbox (Brilliant.org-style HTML/SVG/Canvas)
    // =========================================================================
    if (mode === "generate_interactive_lab") {
      const syl = body.syllabus as StudySyllabus | undefined;
      const subtopicTitle = String(
        body.subtopicTitle || syl?.title || "Core Concept"
      );
      const prompt = `Create a self-contained, single-file interactive HTML5 visual mini-lab teaching "${subtopicTitle}" (course: "${
        syl?.title || ""
      }").
REQUIREMENTS:
1. Must be a complete <!DOCTYPE html> document with <style> and <script> inline (ZERO external scripts, ZERO external CSS, ZERO CDN links).
2. Dark theme: background #0b0e14, crisp sans-serif UI, vibrant colors (#38bdf8, #34d399, #facc15, #f43f5e, #e2e8f0).
3. Include real interactive controls (<input type="range"> sliders, step buttons, or toggle switches) that dynamically update an inline <svg> or <canvas> visualization and live numeric readouts!
4. Keep layout compact and responsive so it fits inside a 340px-tall iframe without horizontal overflow.

Return ONLY valid JSON:
{
  "title": "Short lab title",
  "caption": "1-sentence instruction on what to drag/test",
  "htmlCode": "<!DOCTYPE html>..."
}`;
      const llmRes = await runModelPrompt(
        "You build crisp, bug-free, self-contained educational interactive HTML/SVG/Canvas simulations. Output strictly valid JSON.",
        prompt,
        3600,
        28000,
        { jsonMode: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Could not build interactive lab." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{
        title?: string;
        caption?: string;
        htmlCode?: string;
      }>(llmRes.text);
      const htmlCode = String(parsed?.htmlCode || "").trim();
      if (!htmlCode || htmlCode.length < 40) {
        return NextResponse.json(
          { error: "Interactive lab output was incomplete. Please retry." },
          { status: 500 }
        );
      }
      return NextResponse.json({
        visual: {
          type: "interactive_html",
          title: String(parsed?.title || `Interactive Lab: ${subtopicTitle}`),
          caption: parsed?.caption ? String(parsed.caption) : undefined,
          htmlCode,
        },
        modelUsed: llmRes.modelUsed,
      });
    }

    // =========================================================================
    // MODE: Highlight-to-Ask ("Explain simpler" | "Give analogy" | "Flashcard" | "Ask follow-up")
    // =========================================================================
    if (mode === "highlight_action") {
      const selectedText = String(body.selectedText || "").trim().slice(0, 600);
      const action: "simpler" | "analogy" | "flashcard" | "followup" =
        body.action === "analogy" ||
        body.action === "flashcard" ||
        body.action === "followup"
          ? body.action
          : "simpler";
      const syllabusTitle = String(body.syllabusTitle || "");
      const subtopicTitle = String(body.subtopicTitle || "");
      const followUpQuestion = String(body.followUpQuestion || "")
        .trim()
        .slice(0, 500);
      const lessonContext = String(body.lessonContext || "")
        .trim()
        .slice(0, 2000);
      const threadHistory = Array.isArray(body.threadHistory)
        ? (body.threadHistory as Array<{ role?: string; content?: string }>).slice(
            -6
          )
        : [];

      if (!selectedText) {
        return NextResponse.json(
          { error: "No highlighted text provided." },
          { status: 400 }
        );
      }

      if (action === "followup") {
        if (!followUpQuestion) {
          return NextResponse.json(
            { error: "Please enter a follow-up question." },
            { status: 400 }
          );
        }
        const historyStr =
          threadHistory.length > 0
            ? `\nPrior Q&A on this point:\n${threadHistory
                .map(
                  (t) =>
                    `${t.role === "assistant" ? "Tutor" : "Student"}: ${t.content || ""}`
                )
                .join("\n")}`
            : "";
        const prompt = `Course: ${syllabusTitle} | Topic: ${subtopicTitle}
Highlighted point from the lesson: "${selectedText}"${
          lessonContext ? `\nLesson context:\n${lessonContext}` : ""
        }${historyStr}

Student's Follow-Up Question: "${followUpQuestion}"

Answer the student's specific follow-up question about that highlighted point directly, intuitively, and accurately in 2-5 sentences (use $...$ for inline LaTeX math and **bold** for key terms).
Return ONLY valid JSON:
{ "explanation": "..." }`;

        const llmRes = await runModelPrompt(
          "You are a sharp, encouraging tutor answering targeted student follow-up questions about highlighted lesson points. Output strictly valid JSON.",
          prompt,
          900,
          14000,
          { jsonMode: true, fastJson: true }
        );
        if (!llmRes) {
          return NextResponse.json(
            { error: lastModelError || "Could not answer follow-up." },
            { status: 504 }
          );
        }
        const parsed = extractJsonObject<{ explanation?: string }>(llmRes.text);
        const fallbackPlain = llmRes.text
          .replace(/<think>[\s\S]*?<\/think>/gi, "")
          .trim();
        return NextResponse.json({
          explanation: String(parsed?.explanation || fallbackPlain),
        });
      }

      if (action === "flashcard") {
        const prompt = `Turn this highlighted study snippet from "${syllabusTitle}" (${subtopicTitle}) into 1 crisp active-recall flashcard (use $...$ for math).
SNIPPET: "${selectedText}"

Return ONLY valid JSON:
{
  "flashcard": {
    "front": "Sharp recall question",
    "back": "Concise, accurate answer",
    "hint": "Optional 1-line nudge"
  }
}`;
        const llmRes = await runModelPrompt(
          "You create crisp active recall flashcards. Output strictly valid JSON.",
          prompt,
          600,
          14000,
          { jsonMode: true, fastJson: true }
        );
        if (!llmRes) {
          return NextResponse.json(
            { error: lastModelError || "Could not create flashcard." },
            { status: 504 }
          );
        }
        const parsed = extractJsonObject<{
          flashcard?: { front?: string; back?: string; hint?: string };
        }>(llmRes.text);
        return NextResponse.json({
          flashcard: {
            front: String(
              parsed?.flashcard?.front || `Explain: ${selectedText.slice(0, 80)}`
            ),
            back: String(parsed?.flashcard?.back || selectedText),
            hint: parsed?.flashcard?.hint
              ? String(parsed.flashcard.hint)
              : undefined,
          },
        });
      }

      const directive =
        action === "analogy"
          ? "Give a vivid, concrete real-world analogy (2-4 sentences) that makes this exact idea click immediately."
          : "Explain this exact snippet much more simply in plain English (2-4 crisp sentences, zero fluff, use $...$ for math).";
      const prompt = `Course: ${syllabusTitle} | Topic: ${subtopicTitle}
Highlighted text: "${selectedText}"
${directive}

Return ONLY valid JSON:
{ "explanation": "..." }`;
      const llmRes = await runModelPrompt(
        "You explain hard concepts simply and intuitively. Output strictly valid JSON.",
        prompt,
        600,
        14000,
        { jsonMode: true, fastJson: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Could not explain highlight." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{ explanation?: string }>(llmRes.text);
      return NextResponse.json({
        explanation: String(parsed?.explanation || llmRes.text),
      });
    }

    // =========================================================================
    // MODE: CHECK SINGLE WORKED STEP ("Check My Next Step" — No Spoiler)
    // =========================================================================
    if (mode === "check_worked_step") {
      const subtopicTitle = String(body.subtopicTitle || "").trim();
      const studentStep = String(body.studentStep || "").trim();
      const previousSteps = Array.isArray(body.previousSteps)
        ? body.previousSteps.slice(0, 6)
        : [];
      const expectedNextStep = body.expectedNextStep || null;

      if (!studentStep) {
        return NextResponse.json(
          { error: "Enter your next step first." },
          { status: 400 }
        );
      }

      const prompt = `A student is working through a step-by-step problem on "${subtopicTitle}".
Steps already revealed:
${JSON.stringify(previousSteps)}

Expected next step (DO NOT spoil steps after this):
${JSON.stringify(expectedNextStep)}

Student's proposed next step:
"${studentStep}"

Evaluate ONLY whether the student's next step is mathematically/logically valid and moves in the right direction (accept equivalent valid approaches even if phrased differently!).
If it has a slip (sign error, wrong rule, arithmetic slip), point out the EXACT spot gently and give a tiny nudge WITHOUT giving away the entire final answer.

Return STRICT JSON:
{
  "status": "correct" | "nudge",
  "feedback": "1-3 crisp sentences using $...$ for any math."
}`;

      const res = await runModelPrompt(
        "You are a warm, sharp math/STEM tutor who checks one step at a time without spoiling the full solution. Return valid JSON only.",
        prompt,
        800,
        22000,
        { jsonMode: true, fastJson: true }
      );

      if (!res) {
        return NextResponse.json(
          { error: lastModelError || "Could not check step right now." },
          { status: 504 }
        );
      }

      const parsed = extractJsonObject<{
        status?: "correct" | "nudge";
        feedback?: string;
      }>(res.text);

      const plainFallback = res.text
        .replace(/<think>[\s\S]*?<\/think>/gi, "")
        .replace(/^```(?:json)?\s*|\s*```$/gi, "")
        .trim();

      return NextResponse.json({
        status: parsed?.status === "correct" ? "correct" : "nudge",
        feedback:
          parsed?.feedback ||
          (plainFallback && !plainFallback.startsWith("{")
            ? plainFallback
            : "Good effort! Double-check your algebra on this step and compare with the previous line."),
        modelUsed: res.modelUsed,
      });
    }

    // =========================================================================
    // MODE: COMPACT STUDY CHAT MEMORY (Rolling Summary for Token & Context Saving)
    // =========================================================================
    if (mode === "compact_study_chat") {
      const existingSummary = String(body.existingSummary || "").trim().slice(0, 1000);
      const messagesToCompact = Array.isArray(body.messages)
        ? (body.messages as Array<{ role?: string; content?: string }>).slice(0, 16)
        : [];

      if (messagesToCompact.length === 0) {
        return NextResponse.json({ summary: existingSummary });
      }

      const transcript = messagesToCompact
        .map(
          (m) =>
            `${m.role === "user" ? "Student" : "Tutor"}: ${String(
              m.content || ""
            )
              .replace(/<RECALL>[\s\S]*?<\/RECALL>/gi, "[Recall check]")
              .replace(/\{\{\s*IMAGE:[^}]+\}\}/gi, "[Diagram]")
              .slice(0, 700)}`
        )
        .join("\n");

      const prompt = `Compress this study chat history into an ultra-compact rolling memory (max 140 words) so future turns stay accurate without wasting tokens.
${existingSummary ? `PREVIOUS MEMORY:\n${existingSummary}\n\n` : ""}NEW TURNS TO FOLD IN:
${transcript}

Keep ONLY:
- Topics & concepts covered (and any topic switches)
- Key formulas/rules established
- Student's questions, misconceptions, or weak spots
- Current goal/focus

Return ONLY valid JSON:
{ "summary": "- bullet 1\n- bullet 2\n...", "title": "Optional 3-5 word chat title" }`;

      const res = await runModelPrompt(
        "You compress study conversations into dense, lossless bullet memories. Return valid JSON only.",
        prompt,
        360,
        15000,
        { jsonMode: true, fastJson: true }
      );

      if (!res) {
        return NextResponse.json(
          { error: lastModelError || "Could not compact memory." },
          { status: 504 }
        );
      }

      const parsed = extractJsonObject<{ summary?: string; title?: string }>(
        res.text
      );
      return NextResponse.json({
        summary: String(parsed?.summary || existingSummary).trim().slice(0, 1000),
        title: parsed?.title ? String(parsed.title).trim().slice(0, 60) : undefined,
        modelUsed: res.modelUsed,
      });
    }

    // =========================================================================
    // MODE: FLO STUDY CHAT (Gemini-style Fluid Chat + Embedded Study Tools)
    // =========================================================================
    if (mode === "study_chat") {
      const userMessage = String(body.message || "").trim();
      const recentMessages = Array.isArray(body.recentMessages)
        ? (body.recentMessages as Array<{ role?: string; content?: string }>).slice(-6)
        : [];
      const rollingSummary = String(body.rollingSummary || "").trim().slice(0, 950);
      const courseContext = String(body.courseContext || "").trim().slice(0, 600);
      const toolMode = String(body.toolMode || "auto");
      const wantStream = body.stream !== false;

      if (!userMessage && binaryAttachments.length === 0) {
        return NextResponse.json(
          { error: "Enter a message or attach a file first." },
          { status: 400 }
        );
      }

      const toolDirective =
        toolMode === "recall"
          ? "\nTOOL MODE: End your explanation with 1–2 interactive <RECALL> active-recall mini-checks testing what you just taught."
          : toolMode === "visual"
          ? "\nTOOL MODE: Include 1–2 crisp {{IMAGE: specific Wikimedia Commons diagram query | 1-line caption}} visuals right where they clarify the concept."
          : toolMode === "socratic"
          ? "\nTOOL MODE: Be strictly Socratic — guide ONE step at a time, ask a probing question, and NEVER spoil the final answer unless explicitly asked."
          : toolMode === "practice"
          ? "\nTOOL MODE: Give a fresh, exam-realistic practice problem with a 1-line hint, followed by an interactive <RECALL> check so the student can test themselves immediately."
          : "";

      const systemPrompt = `You are Kite Flo — an elite, crystal-clear personal study tutor (Gemini-grade clarity, zero fluff).
You can move fluidly between ANY topics or subjects the student brings up.

EMBEDDED STUDY CAPABILITIES (use naturally when helpful):
- Math/Science: Always use clean LaTeX ($...$ inline, $$...$$ block).
- Visuals: When a diagram genuinely helps, embed:
  {{IMAGE: specific Wikimedia Commons search query | crisp 1-line caption}}
- Interactive Active Recall: When quizzing or reinforcing a concept, embed:
  <RECALL>{"question":"...","options":["A","B","C"],"correctIndex":1,"hint":"...","explanation":"1 crisp sentence"}</RECALL>
  (Vary correctIndex across 0, 1, 2; keep valid single-line JSON; NEVER leak scratchpad thoughts.)
- Style: Lead with intuition + a tiny concrete example before formalism. Keep answers crisp, high-signal, and directly useful.`;

      const historyText = recentMessages
        .map(
          (m) =>
            `${m.role === "user" ? "Student" : "Flo"}: ${String(m.content || "")
              .replace(/<RECALL>[\s\S]*?<\/RECALL>/gi, "[Interactive Recall Check]")
              .slice(0, 1800)}`
        )
        .join("\n\n");

      const fullUserPrompt = `${courseContext ? `ACTIVE COURSE CONTEXT:\n${courseContext}\n\n` : ""}${
        rollingSummary ? `COMPRESSED EARLIER MEMORY:\n${rollingSummary}\n\n` : ""
      }${historyText ? `RECENT CONVERSATION:\n${historyText}\n\n` : ""}${
        attachmentTextContext ? `ATTACHED NOTES:\n${attachmentTextContext.slice(0, 5000)}\n\n` : ""
      }STUDENT:\n${userMessage || "Analyze the attached material and help me understand it."}${toolDirective}`;

      if (wantStream) {
        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          async start(controller) {
            const emit = (obj: Record<string, unknown>) => {
              controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
            };
            try {
              const res = await streamModelPrompt(
                systemPrompt,
                fullUserPrompt,
                2800,
                (delta) => emit({ type: "delta", text: delta })
              );

              if (!res) {
                const fallbackRes = await runModelPrompt(
                  systemPrompt,
                  fullUserPrompt,
                  2600,
                  28000,
                  { useAttachments: true }
                );
                if (!fallbackRes) {
                  emit({
                    type: "error",
                    error:
                      lastModelError ||
                      "Could not reach AI model. Check your API key or try another model.",
                  });
                } else {
                  emit({ type: "delta", text: fallbackRes.text });
                  emit({
                    type: "done",
                    content: fallbackRes.text,
                    modelUsed: fallbackRes.modelUsed,
                  });
                }
              } else {
                emit({
                  type: "done",
                  content: res.text,
                  modelUsed: res.modelUsed,
                });
              }
            } catch (err) {
              emit({
                type: "error",
                error:
                  err instanceof Error ? err.message : "Study chat stream failed.",
              });
            } finally {
              controller.close();
            }
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "application/x-ndjson; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
          },
        });
      }

      const nonStreamRes = await runModelPrompt(
        systemPrompt,
        fullUserPrompt,
        2600,
        28000,
        { useAttachments: true }
      );
      if (!nonStreamRes) {
        return NextResponse.json(
          { error: lastModelError || "Study chat request failed." },
          { status: 504 }
        );
      }
      return NextResponse.json({
        content: nonStreamRes.text,
        modelUsed: nonStreamRes.modelUsed,
      });
    }

    // =========================================================================
    // MODE: "Stuck on a Problem" Socratic Homework Solver
    // =========================================================================
    if (mode === "solver_turn") {
      const problemText = String(body.problemText || "").trim();
      const studentAttempt = String(body.studentAttempt || "").trim();
      const history = Array.isArray(body.history)
        ? (body.history as Array<{ role?: string; content?: string }>).slice(-8)
        : [];

      if (!problemText && binaryAttachments.length === 0 && !studentAttempt) {
        return NextResponse.json(
          { error: "Paste a problem or attach a screenshot first." },
          { status: 400 }
        );
      }

      const historyStr = history
        .map((h) => `${h.role === "user" ? "Student" : "Tutor"}: ${h.content}`)
        .join("\n");

      const prompt = `You are Flo's Socratic Homework & Exam Problem Solver.
PROBLEM:
"""
${problemText || "(See attached screenshot/PDF of the problem.)"}
"""
${historyStr ? `\nCONVERSATION SO FAR:\n${historyStr}\n` : ""}
LATEST STUDENT INPUT:
"${studentAttempt || "I'm stuck starting this problem. Guide me step-by-step."}"

CRITICAL RULES:
1. NEVER dump the complete final solution on the first turn unless the student explicitly writes "show final answer" or "reveal full solution".
2. Guide ONE step at a time: ask what formula/first step applies, or check their algebra/reasoning line-by-line.
3. If the student shows work or an attempt and makes an error, pinpoint the exact line where it went off, explain why gently, and give them a chance to fix it (stepCheck: "nudge") + optionally include a "mistakeSummary" and "suggestedFlashcard" so they remember that rule!
4. If their step is right, praise briefly and prompt the next step (stepCheck: "correct"). If the problem is now completely solved, congratulate them and set stepCheck: "solved". Use $...$ for math.

Return ONLY valid JSON:
{
  "reply": "Clear step-by-step Socratic response",
  "stepCheck": "correct" | "nudge" | "solved",
  "suggestedFlashcard": { "front": "...", "back": "..." } | null,
  "mistakeSummary": { "question": "...", "yourAnswer": "...", "correctAnswer": "...", "whyMissed": "..." } | null
}`;

      const llmRes = await runModelPrompt(
        "You are an elite Socratic problem-solving tutor. Check student steps carefully and output strictly valid JSON.",
        prompt,
        1500,
        24000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Solver request failed." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{
        reply?: string;
        stepCheck?: string;
        suggestedFlashcard?: { front?: string; back?: string } | null;
        mistakeSummary?: {
          question?: string;
          yourAnswer?: string;
          correctAnswer?: string;
          whyMissed?: string;
        } | null;
      }>(llmRes.text);

      const stepCheck =
        parsed?.stepCheck === "correct" ||
        parsed?.stepCheck === "nudge" ||
        parsed?.stepCheck === "solved"
          ? parsed.stepCheck
          : null;

      return NextResponse.json({
        reply: String(parsed?.reply || "Let's break down the first step together."),
        stepCheck,
        suggestedFlashcard:
          parsed?.suggestedFlashcard?.front && parsed?.suggestedFlashcard?.back
            ? {
                front: String(parsed.suggestedFlashcard.front),
                back: String(parsed.suggestedFlashcard.back),
              }
            : null,
        mistakeSummary:
          parsed?.mistakeSummary?.whyMissed
            ? {
                question: String(
                  parsed.mistakeSummary.question || problemText.slice(0, 140)
                ),
                yourAnswer: String(
                  parsed.mistakeSummary.yourAnswer || studentAttempt
                ),
                correctAnswer: String(
                  parsed.mistakeSummary.correctAnswer || ""
                ),
                whyMissed: String(parsed.mistakeSummary.whyMissed),
              }
            : null,
        modelUsed: llmRes.modelUsed,
      });
    }

    // =========================================================================
    // MODE: 2-Minute Audio Cram Brief (NotebookLM-Style Dialogue)
    // =========================================================================
    if (mode === "generate_audio_brief") {
      const syl = body.syllabus as StudySyllabus | undefined;
      if (!syl?.modules) {
        return NextResponse.json({ error: "Missing syllabus" }, { status: 400 });
      }
      const cramSummary = syl.cramSheet
        ? `\nCRAM SHEET SUMMARY: ${syl.cramSheet.oneMinuteSummary}\nTRAPS: ${syl.cramSheet.examTraps
            .map((t) => t.trap)
            .join("; ")}`
        : "";
      const prompt = `Write a tight 2-minute spoken Audio Cram Brief (7-8 alternating segments between "Host" and "Tutor") reviewing the highest-yield ideas and exam traps for "${
        syl.title
      }".
${buildCourseContext(syl)}${cramSummary}

CRITICAL TTS RULES:
- Write 100% natural spoken English — NO markdown (*, **, #), NO LaTeX backslashes ($\\frac$, etc. — say "x squared over 2" instead!).
- Keep each segment to 1-2 punchy sentences (under 300 characters each) so it sounds crisp and engaging when spoken aloud.

Return ONLY valid JSON:
{
  "title": "2-Min Cram Brief: ${syl.title}",
  "segments": [
    { "speaker": "Host", "text": "..." },
    { "speaker": "Tutor", "text": "..." }
  ]
}`;
      const llmRes = await runModelPrompt(
        "You script crisp, energetic 2-minute spoken audio study briefs. Output strictly valid JSON.",
        prompt,
        1600,
        24000,
        { jsonMode: true, useAttachments: true }
      );
      if (!llmRes) {
        return NextResponse.json(
          { error: lastModelError || "Could not generate audio brief." },
          { status: 504 }
        );
      }
      const parsed = extractJsonObject<{
        title?: string;
        segments?: Array<{ speaker?: string; text?: string }>;
      }>(llmRes.text);
      const segments: StudyAudioBrief["segments"] = (parsed?.segments || [])
        .filter((s) => s && typeof s.text === "string" && s.text.trim())
        .slice(0, 10)
        .map((s, idx) => ({
          speaker:
            s.speaker === "Host" || s.speaker === "Tutor"
              ? s.speaker
              : idx % 2 === 0
              ? "Host"
              : "Tutor",
          text: String(s.text).trim(),
        }));
      const audioBrief: StudyAudioBrief = {
        generatedAt: new Date().toISOString(),
        title: String(parsed?.title || `2-Min Cram Brief: ${syl.title}`),
        segments,
      };
      return NextResponse.json({ audioBrief, modelUsed: llmRes.modelUsed });
    }

    // =========================================================================
    // MODE 2: Interactive Bite-Sized Teaching, Worked Examples, Visuals & Checkpoints
    // =========================================================================
    const rawSyllabus = body.syllabus as StudySyllabus | undefined;
    if (!rawSyllabus || !Array.isArray(rawSyllabus.modules)) {
      return NextResponse.json(
        { error: "Missing active syllabus in request." },
        { status: 400 }
      );
    }

    let workingSyllabus = normalizeSyllabusStates(
      rawSyllabus,
      body.targetSubtopicId
    );
    let progress = computeSyllabusProgress(workingSyllabus);

    const actionType:
      | "start_or_continue"
      | "answer_checkpoint"
      | "chat_message"
      | "remediate" = body.actionType || "start_or_continue";
    const userMessage: string = (body.userMessage || "").trim();
    const checkpointSubmission = body.checkpointSubmission as
      | {
          checkpointId: string;
          subtopicId: string;
          questionType: "mcq" | "short_answer";
          question: string;
          selectedOptionId?: string;
          selectedOptionText?: string;
          isMcqCorrect?: boolean;
          shortAnswerText?: string;
        }
      | undefined;

    const allAppliedMutations: string[] = [];

    // 1. Pre-check natural language overrides if user sent a chat message
    if (actionType === "chat_message" && userMessage) {
      const nlMutations = detectNaturalLanguageSyllabusMutations(
        userMessage,
        progress.activeSubtopic
      );
      if (nlMutations.length > 0) {
        const res = applyMutationsToSyllabus(
          workingSyllabus,
          nlMutations,
          progress.activeSubtopic?.id
        );
        workingSyllabus = res.updatedSyllabus;
        allAppliedMutations.push(...res.appliedSummaries);
        progress = computeSyllabusProgress(workingSyllabus);
      }
    }

    // 2. If all active subtopics are now mastered or skipped_known, return 100% completion turn
    if (progress.isComplete || !progress.activeSubtopic) {
      return NextResponse.json({
        syllabus: workingSyllabus,
        syllabusMutationsApplied: allAppliedMutations,
        turn: {
          id: makeId("turn"),
          role: "assistant",
          timestamp: new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          }),
          subtopicId: null,
          subtopicTitle: "Curriculum Complete",
          moduleTitle: workingSyllabus.title,
          content: `### 🎉 100% Active Curriculum Completed!\n\nYou have completed every active micro-lesson in **${workingSyllabus.title}** (${progress.masteredCount} mastered, ${progress.skippedKnownCount} marked already known).\n\n* **Want to go deeper?** Use the **Master Syllabus** sidebar to add new subtopics or modules at any time, or click any subtopic to review it.`,
          keyTakeaways: [
            `Completed ${progress.completedCount}/${progress.totalActive} active subtopics (100%).`,
            "You can add new custom subtopics in the sidebar to continue learning.",
          ],
          visual: null,
          checkpoint: null,
          syllabusMutationsApplied: allAppliedMutations,
        },
      });
    }

    const currentSubtopic = progress.activeSubtopic;
    const currentModule = progress.activeModule;

    const serializedSyllabus = JSON.stringify({
      title: workingSyllabus.title,
      progressPercentage: `${progress.percentage}% (${progress.completedCount}/${progress.totalActive})`,
      currentActiveSubtopic: {
        id: currentSubtopic.id,
        title: currentSubtopic.title,
        description: currentSubtopic.description || "",
        moduleTitle: currentModule?.title || "",
      },
      modules: workingSyllabus.modules.map((m) => ({
        id: m.id,
        title: m.title,
        subtopics: m.subtopics.map((s) => ({
          id: s.id,
          title: s.title,
          state: s.state,
        })),
      })),
    });

    const cursingMode = Boolean(body.workspaceConfig?.cursingMode);
    const cursingNote = cursingMode
      ? "\n🤬 CURSING MODE ENABLED (ALL FUN & GAMES): Openly curse, swear, and use hilarious, unfiltered vulgar profanity (e.g. 'fuck', 'shit', 'ass', 'damn', 'bitch', funny creative insults) while teaching! Never censor with asterisks. Keep it hysterically funny and playful while keeping ALL math formulas, LaTeX, worked examples, and checkpoints 100% accurate!"
      : "";

    const effectiveDensity: "less" | "medium" | "more" | "dense" =
      body.contentDensity === "less" ||
      body.contentDensity === "medium" ||
      body.contentDensity === "more" ||
      body.contentDensity === "dense"
        ? body.contentDensity
        : workingSyllabus.contentDensity || "medium";

    const effectiveLanguage:
      | "default"
      | "easy"
      | "balanced"
      | "scholarly"
      | "concise"
      | "intuitive" =
      body.languageStyle === "easy" ||
      body.languageStyle === "balanced" ||
      body.languageStyle === "scholarly" ||
      body.languageStyle === "concise" ||
      body.languageStyle === "intuitive" ||
      body.languageStyle === "default"
        ? body.languageStyle
        : workingSyllabus.languageStyle || "default";

    const densityDirective =
      effectiveDensity === "less"
        ? "CONTENT AMOUNT (LESS): Keep <LESSON> ultra-lean and punchy (~150–250 words total). Give 1 crystal-clear core formula/idea, a tight 2-step recipe, and 1 short worked example. Zero fluff."
        : effectiveDensity === "more"
        ? "CONTENT AMOUNT (MORE): Make <LESSON> thorough (~600–850 words). Explain intuition + edge cases, include a full 3-step recipe, and walk through 2 detailed worked examples."
        : effectiveDensity === "dense"
        ? "CONTENT AMOUNT (DENSE): Make <LESSON> comprehensive textbook/lecture-grade (~900–1300 words). Include formal definitions/theorems, derivations or geometric meaning, edge cases/common traps, and 2–3 rigorous worked examples with full intermediate steps."
        : "CONTENT AMOUNT (MEDIUM): Balanced clarity (~350–500 words) with core concept/formula, 3-step recipe, and 1–2 concrete worked examples.";

    const languageDirective =
      effectiveLanguage === "easy"
        ? "LANGUAGE STYLE (EASY): Use warm, plain everyday English and simple analogies first—avoid unnecessary jargon and translate every symbol into plain words."
        : effectiveLanguage === "balanced"
        ? "LANGUAGE STYLE (BALANCED): Use crisp, natural university-tutor prose that balances intuition and formal terminology."
        : effectiveLanguage === "scholarly"
        ? "LANGUAGE STYLE (SCHOLARLY): Use formal academic register, precise mathematical/scientific terminology, and theorem-level rigor."
        : effectiveLanguage === "concise"
        ? "LANGUAGE STYLE (CONCISE): High-signal, minimal prose—use tight, scannable statements and equations with zero filler."
        : effectiveLanguage === "intuitive"
        ? "LANGUAGE STYLE (INTUITIVE): Lead with geometric, visual, or real-world intuition before introducing symbolic formulas."
        : "";

    const toneNote =
      (tone === "killer_bee"
        ? "Flavor note: Add subtle Killer Bee rhyming swagger at the very start/end while keeping all math, formulas, worked examples, and checkpoints 100% rigorous and crystal clear."
        : tone === "naruto"
        ? "Flavor note: Bring encouraging Naruto energy ('Believe it!') while keeping all math, formulas, worked examples, and checkpoints 100% rigorous and clear."
        : "") +
      `\n${densityDirective}` +
      (languageDirective ? `\n${languageDirective}` : "") +
      cursingNote;

    let turnDirective = "";
    if (
      actionType === "answer_checkpoint" &&
      checkpointSubmission &&
      checkpointSubmission.questionType === "short_answer"
    ) {
      turnDirective = `The student submitted a Short-Answer / Active Recall response for subtopic "${currentSubtopic.title}" (ID: "${currentSubtopic.id}").
Question asked: "${checkpointSubmission.question}"
Student's answer: "${checkpointSubmission.shortAnswerText || userMessage}"

TASK:
1. Output an <EVALUATION>{"passed": true/false, "feedback": "..."}</EVALUATION> block first.
2. IF "passed" is FALSE:
   - Do NOT advance to the next subtopic! Stay on "${currentSubtopic.title}".
   - In <LESSON>, clarify the exact misconception with a concrete worked example and step-by-step math/explanation.
   - Provide <TAKEAWAYS>, <VISUAL>, and a new <CHECKPOINT> testing "${currentSubtopic.title}".
3. IF "passed" is TRUE:
   - Find the NEXT item in the syllabus whose state is "locked" after "${currentSubtopic.title}".
   - If that next item is a "quiz" or "unit_test" (title starts with "Quiz" or "Unit Test"), keep <LESSON> to 2 brief celebratory sentences introducing the interactive quiz — do NOT invent quiz questions inside <CHECKPOINT>.
   - Otherwise, teach THAT NEXT subtopic in <LESSON> (with real formulas, step-by-step method, and 1-2 worked examples), <TAKEAWAYS>, <VISUAL>, and <CHECKPOINT>!`;
    } else if (
      actionType === "remediate" ||
      (actionType === "answer_checkpoint" &&
        checkpointSubmission &&
        checkpointSubmission.isMcqCorrect === false)
    ) {
      const wrongChoice =
        checkpointSubmission?.selectedOptionText ||
        userMessage ||
        "an incorrect option";
      turnDirective = `The student answered the comprehension check for subtopic "${currentSubtopic.title}" INCORRECTLY.
Question: "${checkpointSubmission?.question || ""}"
Student selected: "${wrongChoice}"

ADAPTIVE REMEDIATION MANDATE:
1. Stay on "${currentSubtopic.title}". Do NOT advance!
2. In <LESSON>:
   - First, show why "${wrongChoice}" doesn't work by plugging in or walking through the exact step where it breaks down.
   - Second, re-explain "${currentSubtopic.title}" using a simpler intuition AND walk through a brand-new, step-by-step worked example with real numbers/formulas.
3. Include a clear <VISUAL> and a fresh <CHECKPOINT> question testing "${currentSubtopic.title}".`;
    } else if (actionType === "chat_message" && userMessage) {
      turnDirective = `The student sent this message in the Study Mode stream:
"${userMessage}"
${
  allAppliedMutations.length > 0
    ? `\nNOTE: The system already applied these syllabus updates: ${allAppliedMutations.join(
        "; "
      )}. The current active "in_progress" subtopic is now "${
        currentSubtopic.title
      }" in "${currentModule?.title || ""}".`
    : ""
}

TASK:
1. If the user is asking a question or asking for more examples on "${currentSubtopic.title}", answer their question directly with concrete math/formulas and step-by-step worked examples in <LESSON>, include <VISUAL>, and end with a <CHECKPOINT>.
2. If the user just skipped/removed a topic and transitioned to "${currentSubtopic.title}", teach "${currentSubtopic.title}" in full depth (formulas + how-to steps + worked examples + visual + checkpoint).`;
    } else {
      turnDirective = `Teach ONLY the current active "in_progress" subtopic in concrete, intuition-first depth:
Subtopic Title: "${currentSubtopic.title}"
Module: "${currentModule?.title || ""}"
Scope: "${currentSubtopic.description || ""}"

MANDATORY LESSON STRUCTURE INSIDE <LESSON> (NUMBERS -> PICTURE -> FORMULA):
1. **The Big Idea + Tiny Numeric Example First**:
   - Open with 1 plain-English sentence explaining what "${currentSubtopic.title}" actually does, immediately followed by a tiny concrete example (e.g. a 2D vector or 2x2 matrix with small integers like 1, 2, 3) BEFORE any abstract n-dimensional notation!
2. **The Picture & Formal Rule**:
   - Explain the visual/geometric intuition, then introduce the exact notation/formula (use $...$ for inline LaTeX and $$...$$ for block equations) and map every symbol back to the tiny example.
3. **How to Solve It (2–3 Step Recipe) + Worked Example**:
   - Give a short numbered recipe and walk through a complete worked example step-by-step before the checkpoint.`;
    }

    const courseRefContext = [workingSyllabus.referenceNotes, attachmentTextContext]
      .filter(Boolean)
      .join("\n\n")
      .slice(0, 10000);

    const unifiedFloContext = buildUnifiedKiteContext({
      queryText: `${workingSyllabus.title} ${currentSubtopic.title} ${currentModule?.title || ""} ${userMessage || ""}`,
      workspaceConfig: body.workspaceConfig,
    });

    const userPrompt = `LIVE SYLLABUS STATE:
${serializedSyllabus}${
      courseRefContext
        ? `\n\nUSER COURSE NOTES / ATTACHED MATERIALS:\n${courseRefContext}`
        : ""
    }${unifiedFloContext.contextBlock}${unifiedFloContext.skillsPromptBlock}

${toneNote}

${turnDirective}

Output your response using these exact section tags (do NOT wrap the whole response in a single JSON string—write natural Markdown & LaTeX inside <LESSON>):

<EVALUATION>
{"passed": true, "feedback": "Only include this tag if evaluating a student's short answer"}
</EVALUATION>

<PREREQ>
- Quick refresher 1 (1 crisp sentence of what the student needs to remember before this topic)
- Quick refresher 2 (1 crisp sentence)
</PREREQ>

<LESSON>
### 1. The Big Idea (with Tiny Numbers First)
(1 plain-English sentence + tiny 2D/2x2 concrete numeric example before abstract formulas)

{{IMAGE: short specific Wikimedia Commons diagram query for the core concept | Crisp 1-line caption of what to notice}}

<RECALL>
{"question": "Quick 1-tap active recall question directly testing Micro-Segment 1 (use $...$ for math)", "options": ["Plausible choice A", "Plausible choice B", "Plausible choice C"], "correctIndex": 1, "hint": "Short 1-line nudge", "explanation": "Crisp 1-sentence reason why the right answer works."}
</RECALL>

### 2. The Picture & Formal Rule
(Visual/geometric intuition + exact LaTeX notation $...$ / $$...$$ mapped directly back to the tiny example)

{{IMAGE: second specific Wikimedia Commons diagram query for a key mechanism or stage | Crisp 1-line caption}}

<RECALL>
{"question": "Quick active recall check directly testing Micro-Segment 2's formula or visual intuition", "options": ["Choice A", "Choice B", "Choice C"], "correctIndex": 2, "hint": "Short 1-line nudge", "explanation": "Crisp 1-sentence explanation."}
</RECALL>

### 3. Step-by-Step Recipe & Worked Example
1. **Step 1:** ...
2. **Step 2:** ...
3. **Step 3:** ...

**Worked Example:** ... (Show problem, step-by-step work, and final answer)

<RECALL>
{"question": "Quick active recall check applying Micro-Segment 3's recipe to a tiny twist", "options": ["Choice A", "Choice B", "Choice C"], "correctIndex": 0, "hint": "Short 1-line nudge", "explanation": "Crisp 1-sentence explanation."}
</RECALL>
</LESSON>

ACTIVE RECALL RULE: You MUST include a <RECALL>...</RECALL> mini-question right after EACH micro-segment (3 total inside <LESSON>). Vary "correctIndex" across 0, 1, and 2 so the answer is not always A. Keep each <RECALL> compact valid JSON on 1 line.

<WORKED_STEPS>
[
  {"title": "Step 1: Identify what is given", "detail": "Concise walkthrough of step 1 (use $...$ for math)"},
  {"title": "Step 2: Apply formula / rule", "detail": "Concise walkthrough of step 2"},
  {"title": "Step 3: Solve & verify", "detail": "Final computation and answer"}
]
</WORKED_STEPS>

<TAKEAWAYS>
- Concrete takeaway 1 (with formula/rule)
- Concrete takeaway 2
- Common exam pitfall to avoid
</TAKEAWAYS>

<VISUAL type="commons_diagram" title="Labeled Diagram: Topic Name" caption="Real visual diagram illustrating this concept">
{"query": "short specific English Wikimedia Commons search term for this exact concept"}
</VISUAL>

<CHECKPOINT>
{
  "questionType": "mcq",
  "question": "A concrete problem or conceptual check directly testing the worked examples above (use $...$ for math)",
  "hint": "Helpful step-by-step hint",
  "options": [
    {
      "label": "A",
      "text": "Option A",
      "isCorrect": true,
      "explanation": "Step-by-step explanation of why A is correct"
    },
    {
      "label": "B",
      "text": "Option B",
      "isCorrect": false,
      "explanation": "Specific reason why B is incorrect"
    },
    {
      "label": "C",
      "text": "Option C",
      "isCorrect": false,
      "explanation": "Specific reason why C is incorrect"
    },
    {
      "label": "D",
      "text": "Option D",
      "isCorrect": false,
      "explanation": "Specific reason why D is incorrect"
    }
  ]
}
</CHECKPOINT>`;

    const markSubtopicReviewState = (
      syl: StudySyllabus,
      subId: string,
      needsReview: boolean
    ): StudySyllabus => ({
      ...syl,
      modules: syl.modules.map((m) => ({
        ...m,
        subtopics: m.subtopics.map((s) =>
          s.id === subId
            ? {
                ...s,
                needsReview,
                masteryScore: needsReview ? Math.min(s.masteryScore ?? 45, 55) : 100,
              }
            : s
        ),
      })),
    });

    const finalizeTutorTurnPayload = (rawText: string, modelUsed: string) => {
      const parsed = parseStructuredTutorOutput(rawText);
      if (!parsed || !parsed.lessonMarkdown) return null;

      if (
        Array.isArray(parsed.syllabusMutations) &&
        parsed.syllabusMutations.length > 0
      ) {
        const mutRes = applyMutationsToSyllabus(
          workingSyllabus,
          parsed.syllabusMutations,
          currentSubtopic.id
        );
        workingSyllabus = mutRes.updatedSyllabus;
        allAppliedMutations.push(...mutRes.appliedSummaries);
        progress = computeSyllabusProgress(workingSyllabus);
      }

      if (actionType === "remediate") {
        workingSyllabus = markSubtopicReviewState(
          workingSyllabus,
          currentSubtopic.id,
          true
        );
        progress = computeSyllabusProgress(workingSyllabus);
      }

      let evaluationResult: { passed: boolean; feedback: string } | null = null;
      if (
        actionType === "answer_checkpoint" &&
        parsed.evaluation &&
        typeof parsed.evaluation === "object" &&
        typeof parsed.evaluation.passed === "boolean"
      ) {
        const passed = Boolean(parsed.evaluation.passed);
        const feedback = String(
          parsed.evaluation.feedback ||
            (passed
              ? "Spot on! You demonstrated clear mastery of this concept."
              : "Let's review the key step and try one more check.")
        );
        evaluationResult = { passed, feedback };

        if (passed) {
          workingSyllabus = markSubtopicReviewState(
            workingSyllabus,
            currentSubtopic.id,
            false
          );
          const masterRes = applyMutationsToSyllabus(
            workingSyllabus,
            [{ action: "mark_mastered", targetId: currentSubtopic.id }],
            currentSubtopic.id
          );
          workingSyllabus = {
            ...masterRes.updatedSyllabus,
            modules: masterRes.updatedSyllabus.modules.map((m) => ({
              ...m,
              subtopics: m.subtopics.map((s) =>
                s.id === currentSubtopic.id
                  ? {
                      ...s,
                      masteryTier:
                        s.masteryTier === "mastered" ||
                        s.masteryTier === "proficient"
                          ? s.masteryTier
                          : ("familiar" as const),
                      masteryScore: Math.max(s.masteryScore || 0, 50),
                    }
                  : s
              ),
            })),
          };
          allAppliedMutations.push(...masterRes.appliedSummaries);
          progress = computeSyllabusProgress(workingSyllabus);
        } else {
          workingSyllabus = markSubtopicReviewState(
            workingSyllabus,
            currentSubtopic.id,
            true
          );
          workingSyllabus = {
            ...workingSyllabus,
            modules: workingSyllabus.modules.map((m) => ({
              ...m,
              subtopics: m.subtopics.map((s) =>
                s.id === currentSubtopic.id
                  ? {
                      ...s,
                      masteryTier: "attempted" as const,
                      masteryScore: Math.max(s.masteryScore || 0, 25),
                    }
                  : s
              ),
            })),
          };
          progress = computeSyllabusProgress(workingSyllabus);
        }
      }

      const effectiveSubtopic = progress.activeSubtopic || currentSubtopic;
      const effectiveModule = progress.activeModule || currentModule;

      if (progress.isComplete) {
        return {
          syllabus: workingSyllabus,
          syllabusMutationsApplied: allAppliedMutations,
          turn: {
            id: makeId("turn"),
            role: "assistant" as const,
            timestamp: new Date().toLocaleTimeString([], {
              hour: "numeric",
              minute: "2-digit",
            }),
            subtopicId: currentSubtopic.id,
            subtopicTitle: currentSubtopic.title,
            moduleTitle: currentModule?.title || workingSyllabus.title,
            content: `${
              evaluationResult?.feedback
                ? `✅ **${evaluationResult.feedback}**\n\n---\n\n`
                : ""
            }### 🎉 100% Active Curriculum Mastered!\n\nCongratulations! You have completed every active subtopic in **${
              workingSyllabus.title
            }** (${progress.masteredCount} mastered, ${
              progress.skippedKnownCount
            } marked as already known).\n\n${parsed.lessonMarkdown}`,
            keyTakeaways:
              parsed.keyTakeaways.length > 0
                ? parsed.keyTakeaways
                : [
                    `Completed 100% (${progress.completedCount}/${progress.totalActive}) of the active syllabus!`,
                  ],
            workedSteps: parsed.workedSteps,
            visual: null,
            checkpoint: null,
            syllabusMutationsApplied: allAppliedMutations,
            evaluationResult,
            modelUsed,
          },
        };
      }

      const hasInlineImages = /\{\{\s*IMAGE\s*:|\[\s*IMAGE\s*:/i.test(
        parsed.lessonMarkdown || ""
      );
      const explicitVisual = parsed.visual
        ? normalizeVisualPayload(
            parsed.visual,
            effectiveSubtopic.title,
            effectiveModule?.title || workingSyllabus.title
          )
        : null;
      const visual =
        hasInlineImages &&
        (!explicitVisual || explicitVisual.type === "commons_diagram")
          ? null
          : explicitVisual ||
            normalizeVisualPayload(
              parsed.visual,
              effectiveSubtopic.title,
              effectiveModule?.title || workingSyllabus.title
            );
      const checkpoint = normalizeCheckpoint(
        parsed.checkpoint,
        effectiveSubtopic
      );

      return {
        syllabus: workingSyllabus,
        syllabusMutationsApplied: allAppliedMutations,
        turn: {
          id: makeId("turn"),
          role: "assistant" as const,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "numeric",
            minute: "2-digit",
          }),
          subtopicId: effectiveSubtopic.id,
          subtopicTitle: effectiveSubtopic.title,
          moduleTitle: effectiveModule?.title || workingSyllabus.title,
          content: parsed.lessonMarkdown,
          prerequisiteBridge: parsed.prerequisiteBridge,
          keyTakeaways: parsed.keyTakeaways.slice(0, 5),
          workedSteps: parsed.workedSteps,
          visual,
          checkpoint,
          syllabusMutationsApplied: allAppliedMutations,
          isRemediation: Boolean(
            parsed.isRemediation || actionType === "remediate"
          ),
          evaluationResult,
          modelUsed,
        },
      };
    };

    if (body.stream === true) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          const emit = (obj: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(`${JSON.stringify(obj)}\n`));
          };
          try {
            let emittedAnyDelta = false;
            const streamRes = await streamModelPrompt(
              TUTOR_SYSTEM_PROMPT,
              userPrompt,
              2800,
              (chunk) => {
                emittedAnyDelta = true;
                emit({ type: "delta", text: chunk });
              }
            );

            let finalRes = streamRes;
            if (!finalRes && !emittedAnyDelta) {
              finalRes = await runModelPrompt(
                TUTOR_SYSTEM_PROMPT,
                userPrompt,
                2800,
                25000,
                { useAttachments: true }
              );
            }

            if (finalRes) {
              const payload = finalizeTutorTurnPayload(
                finalRes.text,
                finalRes.modelUsed
              );
              if (payload) {
                emit({ type: "done", ...payload });
                controller.close();
                return;
              }
            }

            emit({
              type: "error",
              message: lastModelError
                ? `AI request failed (${lastModelError}). Try switching models in the top right.`
                : "The selected AI model took too long or could not be reached. Please try switching to Gemini 2.5 Flash-Lite or another model.",
            });
          } catch (err) {
            emit({
              type: "error",
              message:
                err instanceof Error ? err.message : "Streaming study error",
            });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-cache",
        },
      });
    }

    const llmRes = await runModelPrompt(
      TUTOR_SYSTEM_PROMPT,
      userPrompt,
      2800,
      25000,
      { useAttachments: true }
    );

    if (llmRes) {
      const payload = finalizeTutorTurnPayload(llmRes.text, llmRes.modelUsed);
      if (payload) {
        return NextResponse.json(payload);
      }
    }

    // =========================================================================
    // Offline / No-Key Fallback (with concrete examples when API is unreachable)
    // =========================================================================
    const activeSub = progress.activeSubtopic || currentSubtopic;
    const activeMod = progress.activeModule || currentModule;

    return NextResponse.json(
      {
        error: "AI_MODEL_TIMEOUT",
        message: lastModelError
          ? `AI request failed (${lastModelError}). Try switching models in the top right.`
          : "The selected AI model took too long or could not be reached. Please try switching to Gemini 2.5 Flash-Lite or another model in the Study Mode selector.",
        syllabus: workingSyllabus,
        activeSubtopic: activeSub.title,
        activeModule: activeMod?.title,
      },
      { status: 504 }
    );
  } catch (error: unknown) {
    console.error("[/api/study] Error:", error);
    return NextResponse.json(
      {
        error: "STUDY_ENGINE_ERROR",
        message:
          error instanceof Error
            ? error.message
            : "An unexpected error occurred in Study Mode.",
      },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";
import { AIProvider, DEFAULT_NVIDIA_MODEL, WorkspaceConfig } from "@/types/taskit";
import {
  PROWRITE_CATEGORY_META,
  PROWRITE_STAGE_META,
  ProWriteAgentOperation,
  ProWriteDocument,
  countWords,
  getEffectiveDocumentText,
} from "@/types/prowrite";
import { buildUnifiedKiteContext } from "@/utils/kiteContextBuilder";

export const maxDuration = 90;
export const dynamic = "force-dynamic";

function resolveValidNvidiaModel(rawModel?: string): string {
  const m = (rawModel || "").trim();
  if (!m) return DEFAULT_NVIDIA_MODEL;
  if (/llama-3\.3-70b/i.test(m)) return "google/gemma-4-31b-it";
  const legacyMap: Record<string, string> = {
    "deepseek-ai/deepseek-v4.1-flash": "google/gemma-4-31b-it",
    "moonshotai/kimi-k2.6": "mistralai/mistral-large-4-1t-a52b",
    "nvidia/llama-3.1-nemotron-ultra-253b-v1": "nvidia/nemotron-3-ultra-550b-a55b",
  };
  return legacyMap[m] || m;
}

function repairJson(raw: string): string {
  let out = "";
  let inString = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"' && (i === 0 || raw[i - 1] !== "\\")) {
      inString = !inString;
      out += ch;
      continue;
    }
    if (inString) {
      if (ch === "\n") {
        out += "\\n";
        continue;
      }
      if (ch === "\r") continue;
      if (ch === "\t") {
        out += "\\t";
        continue;
      }
    }
    out += ch;
  }
  return out.replace(/,\s*([}\]])/g, "$1");
}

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
      return JSON.parse(repairJson(candidate)) as T;
    } catch {
      return null;
    }
  }
}

function extractBalancedArray(source: string, keyName: string): string | null {
  const keyRe = new RegExp(`"${keyName}"\\s*:\\s*\\[`, "i");
  const m = keyRe.exec(source);
  if (!m) return null;
  const startIdx = source.indexOf("[", m.index);
  if (startIdx === -1) return null;

  let depth = 0;
  let inStr = false;
  for (let i = startIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === '"' && (i === 0 || source[i - 1] !== "\\")) {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (ch === "[") depth++;
    else if (ch === "]") {
      depth--;
      if (depth === 0) return source.slice(startIdx, i + 1);
    }
  }
  return null;
}

/**
 * Resilient parser for ProWrite Coach JSON responses.
 * Handles unescaped double quotes inside `"reply"` (e.g. `a quiet "you've got this"`)
 * by salvaging `reply`, `operations`, and `quickReplies` independently when strict JSON.parse fails.
 */
function parseCoachPayload(rawText: string): {
  reply: string;
  operations: ProWriteAgentOperation[];
  quickReplies: string[];
} {
  const direct = extractJsonObject<{
    reply?: string;
    operations?: ProWriteAgentOperation[];
    quickReplies?: string[];
  }>(rawText);

  if (direct && (direct.reply || Array.isArray(direct.operations))) {
    return {
      reply: String(direct.reply || "").trim(),
      operations: Array.isArray(direct.operations) ? direct.operations : [],
      quickReplies: Array.isArray(direct.quickReplies)
        ? direct.quickReplies.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
        : [],
    };
  }

  const cleaned = rawText
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/^```(?:json)?\s*|\s*```$/gi, "")
    .trim();

  // 1. Salvage "reply" even if it contains unescaped inner quotes
  let salvagedReply = "";
  const replyMatch =
    /"reply"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"(?:operations|quickReplies)"|\s*\})/i.exec(
      cleaned
    );
  if (replyMatch && replyMatch[1]) {
    salvagedReply = replyMatch[1]
      .replace(/\\n/g, "\n")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .trim();
  }

  // 2. Salvage "operations" array (whole array first, then per-object fallback)
  let salvagedOps: ProWriteAgentOperation[] = [];
  const opsRaw = extractBalancedArray(cleaned, "operations");
  if (opsRaw) {
    try {
      const arr = JSON.parse(repairJson(opsRaw));
      if (Array.isArray(arr)) salvagedOps = arr;
    } catch {
      const objMatches = opsRaw.match(/\{[^{}]*\}/g) || [];
      for (const objStr of objMatches) {
        try {
          const parsedObj = JSON.parse(repairJson(objStr));
          if (parsedObj && typeof parsedObj === "object" && "op" in parsedObj) {
            salvagedOps.push(parsedObj as ProWriteAgentOperation);
          }
        } catch {
          // skip malformed op
        }
      }
    }
  }

  // 3. Salvage "quickReplies" array
  let salvagedQuick: string[] = [];
  const qrRaw = extractBalancedArray(cleaned, "quickReplies");
  if (qrRaw) {
    try {
      const arr = JSON.parse(repairJson(qrRaw));
      if (Array.isArray(arr)) {
        salvagedQuick = arr
          .map((q) => String(q).trim())
          .filter(Boolean)
          .slice(0, 3);
      }
    } catch {
      // ignore
    }
  }

  // Never dump raw JSON into the UI if we salvaged operations or detected a JSON envelope
  const finalReply =
    salvagedReply ||
    (salvagedOps.length > 0
      ? "I've updated your ProWrite canvas — take a look on the left and let me know which direction feels most like you!"
      : !cleaned.startsWith("{")
      ? cleaned
      : "I've updated your workspace — tell me which direction you want to take next!");

  return {
    reply: finalReply,
    operations: salvagedOps,
    quickReplies: salvagedQuick,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mode: "coach_turn" | "compact_memory" | "condense_brag_sheet" =
      body.mode || "coach_turn";
    const workspaceConfig = (body.workspaceConfig || {}) as Partial<WorkspaceConfig>;

    const customApiKey: string = (
      body.customApiKey ||
      body.apiKey ||
      request.headers.get("x-nvidia-api-key") ||
      request.headers.get("x-gemini-api-key") ||
      ""
    ).trim();

    const rawExplicitProvider: string | undefined =
      body.aiProvider || workspaceConfig.aiProvider;
    const requestedNvidiaModel = resolveValidNvidiaModel(
      body.nvidiaModel || workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL
    );
    const requestedGeminiModel =
      body.geminiModel === "pro"
        ? "gemini-2.5-pro"
        : body.geminiModel === "lite"
        ? "gemini-3.5-flash-lite"
        : "gemini-2.5-flash";

    const isNvKey = (k?: string | null): boolean =>
      Boolean(k && k.trim().startsWith("nvapi-") && k.trim().length >= 15);
    const isGemKey = (k?: string | null): boolean =>
      Boolean(k && k.trim().startsWith("AIza") && k.trim().length >= 15);

    const nvidiaKey: string =
      (isNvKey(customApiKey) ? customApiKey : "") ||
      (isNvKey(workspaceConfig.nvidiaApiKey)
        ? workspaceConfig.nvidiaApiKey!
        : "") ||
      (isNvKey(process.env.NVIDIA_API_KEY) ? process.env.NVIDIA_API_KEY! : "") ||
      "";

    const geminiKey: string =
      (isGemKey(customApiKey) ? customApiKey : "") ||
      (isGemKey(workspaceConfig.geminiApiKey)
        ? workspaceConfig.geminiApiKey!
        : "") ||
      (isGemKey(process.env.GOOGLE_GENERATIVE_AI_API_KEY)
        ? process.env.GOOGLE_GENERATIVE_AI_API_KEY!
        : "") ||
      (isGemKey(process.env.GEMINI_API_KEY)
        ? process.env.GEMINI_API_KEY!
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

    const runPrompt = async (
      systemPrompt: string,
      userPrompt: string,
      maxTokens = 1600,
      timeoutMs = 24000
    ): Promise<{ text: string; modelUsed: string } | null> => {
      const tryNvidia = async (
        key: string
      ): Promise<{ text: string; modelUsed: string } | null> => {
        if (!key || key.length < 15) return null;
        const candidates = Array.from(
          new Set([
            requestedNvidiaModel,
            "google/gemma-4-31b-it",
            "google/gemma-3-12b-it",
            "nvidia/nemotron-3.5-lightning-30b-a3b",
          ])
        ).slice(0, 4);

        for (const candidate of candidates) {
          const isReasoning =
            /nemotron-3\.5-(super|lightning)|nemotron-3-ultra|glm-5|minimax/i.test(
              candidate
            );
          const controller = new AbortController();
          const timer = setTimeout(
            () => controller.abort(),
            Math.min(timeoutMs, 20000)
          );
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
                  temperature: 0.35,
                  max_tokens: isReasoning ? Math.max(maxTokens, 3200) : maxTokens,
                  ...(isReasoning
                    ? { chat_template_kwargs: { enable_thinking: false } }
                    : {}),
                }),
              }
            );
            clearTimeout(timer);
            if (!res.ok) {
              const errBody = await res.text().catch(() => "");
              lastModelError = `NVIDIA ${candidate}: HTTP ${res.status} ${errBody.slice(0, 120)}`;
              continue;
            }
            const data = await res.json();
            const content = (data?.choices?.[0]?.message?.content || "").trim();
            if (content.length > 10) {
              return { text: content, modelUsed: candidate };
            }
          } catch (err) {
            clearTimeout(timer);
            lastModelError =
              err instanceof Error ? err.message : "NVIDIA request timed out";
          }
        }
        return null;
      };

      const tryGemini = async (
        key: string
      ): Promise<{ text: string; modelUsed: string } | null> => {
        if (!key || key.length < 15) return null;
        const candidates = Array.from(
          new Set([
            requestedGeminiModel,
            "gemini-2.5-flash",
            "gemini-3.5-flash-lite",
          ])
        );

        for (const candidate of candidates) {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), timeoutMs);
          try {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/${candidate}:generateContent?key=${encodeURIComponent(
              key
            )}`;
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              signal: controller.signal,
              body: JSON.stringify({
                systemInstruction: { parts: [{ text: systemPrompt }] },
                contents: [{ role: "user", parts: [{ text: userPrompt }] }],
                generationConfig: {
                  temperature: 0.35,
                  maxOutputTokens:
                    candidate === "gemini-2.5-pro" ||
                    candidate === "gemini-2.5-flash"
                      ? Math.max(maxTokens, 4096)
                      : maxTokens,
                  ...(candidate === "gemini-2.5-flash"
                    ? { thinkingConfig: { thinkingBudget: 0 } }
                    : {}),
                  responseMimeType: "application/json",
                },
              }),
            });
            clearTimeout(timer);
            if (!res.ok) {
              const errJson = await res.json().catch(() => null);
              lastModelError = `Gemini ${candidate}: ${
                errJson?.error?.message || `HTTP ${res.status}`
              }`;
              continue;
            }
            const data = await res.json();
            const text = (
              data?.candidates?.[0]?.content?.parts
                ?.map((p: { text?: string }) => p.text || "")
                .join("") || ""
            ).trim();
            if (text.length > 10) {
              return { text, modelUsed: candidate };
            }
          } catch (err) {
            clearTimeout(timer);
            lastModelError =
              err instanceof Error ? err.message : "Gemini request timed out";
          }
        }
        return null;
      };

      if (detectedProvider === "nvidia") {
        const nv = await tryNvidia(nvidiaKey);
        if (nv) return nv;
        if (geminiKey.length >= 15) {
          const gm = await tryGemini(geminiKey);
          if (gm) return gm;
        }
      } else {
        const gm = await tryGemini(geminiKey);
        if (gm) return gm;
        if (nvidiaKey.length >= 15) {
          const nv = await tryNvidia(nvidiaKey);
          if (nv) return nv;
        }
      }

      if (cerebrasKey.length >= 15) {
        try {
          const res = await fetch("https://api.cerebras.ai/v1/chat/completions", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${cerebrasKey}`,
            },
            body: JSON.stringify({
              model: "llama-3.3-70b",
              messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: userPrompt },
              ],
              temperature: 0.35,
              max_tokens: maxTokens,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            const text = (data?.choices?.[0]?.message?.content || "").trim();
            if (text.length > 10) {
              return { text, modelUsed: "cerebras/llama-3.3-70b" };
            }
          }
        } catch {
          // ignore fallback error
        }
      }

      return null;
    };

    // =========================================================================
    // MODE: CONDENSE BRAG SHEET INTO TOKEN-SMART PERSONAL MEMORY BANK
    // =========================================================================
    if (mode === "condense_brag_sheet") {
      const rawBragSheet = String(body.rawBragSheet || "")
        .trim()
        .slice(0, 16000);
      const voiceNotes = String(body.voiceNotes || "").trim().slice(0, 800);

      if (!rawBragSheet) {
        return NextResponse.json(
          { error: "Paste your brag sheet or experiences first." },
          { status: 400 }
        );
      }

      const res = await runPrompt(
        "You distill a writer's brag sheet, resume, and personal notes into a high-density, lossless ~260-word Personal Story & Experience Bank so a writing coach remembers every concrete detail without wasting tokens. Return strict JSON.",
        `RAW BRAG SHEET / EXPERIENCES:\n"""\n${rawBragSheet}\n"""\n${
          voiceNotes ? `\nVOICE NOTES:\n${voiceNotes}\n` : ""
        }\nOrganize into ultra-dense bullets preserving ALL specific names, clubs, projects, metrics, awards, quirky interests, and defining personal moments/failures:\n- **Roles & Projects:** ...\n- **Specific Stories & Turning Points:** ...\n- **Quirks, Values & Intellectual Threads:** ...\n\nReturn strict JSON:\n{ "condensedBank": "..." }`,
        750,
        22000
      );

      if (!res) {
        return NextResponse.json(
          {
            error:
              lastModelError ||
              "Could not condense brag sheet right now. Check your API key.",
          },
          { status: 504 }
        );
      }

      const parsed = extractJsonObject<{ condensedBank?: string }>(res.text);
      const cleanBank =
        (parsed?.condensedBank || "").trim() ||
        res.text
          .replace(/<think>[\s\S]*?<\/think>/gi, "")
          .replace(/^```(?:json)?\s*|\s*```$/gi, "")
          .trim();

      return NextResponse.json({
        condensedBank: cleanBank.slice(0, 2600),
        modelUsed: res.modelUsed,
      });
    }

    // =========================================================================
    // MODE: COMPACT ROLLING COACH MEMORY (Token & Context Limit Saving)
    // =========================================================================
    if (mode === "compact_memory") {
      const existingSummary = String(body.existingSummary || "")
        .trim()
        .slice(0, 900);
      const messages = Array.isArray(body.messages)
        ? (body.messages as Array<{ role?: string; content?: string }>).slice(
            0,
            16
          )
        : [];
      if (messages.length === 0) {
        return NextResponse.json({ summary: existingSummary });
      }
      const transcript = messages
        .map(
          (m) =>
            `${m.role === "user" ? "Writer" : "Coach"}: ${String(
              m.content || ""
            ).slice(0, 600)}`
        )
        .join("\n");

      const res = await runPrompt(
        "Compress writing coaching conversations into a dense, lossless 120-word bullet memory. Return strict JSON.",
        `${existingSummary ? `PREVIOUS MEMORY:\n${existingSummary}\n\n` : ""}NEW TURNS:\n${transcript}\n\nKeep ONLY: chosen story angles, rejected ideas, voice/tone goals, feedback given so far.\nReturn JSON: { "summary": "- bullet 1\\n- bullet 2" }`,
        320,
        14000
      );
      if (!res) {
        return NextResponse.json({ summary: existingSummary });
      }
      const parsed = extractJsonObject<{ summary?: string }>(res.text);
      return NextResponse.json({
        summary: String(parsed?.summary || existingSummary)
          .trim()
          .slice(0, 950),
      });
    }

    // =========================================================================
    // MODE: PROWRITE AGENTIC WRITING COACH TURN
    // =========================================================================
    const doc = body.document as ProWriteDocument | undefined;
    const userMessage = String(body.message || "").trim();
    const intentHint = String(body.intentHint || "").trim();
    const personalMemory = body.personalMemory as
      | { rawBragSheet?: string; condensedBank?: string; voiceNotes?: string }
      | null
      | undefined;
    const otherDocTitles = Array.isArray(body.otherDocTitles)
      ? (body.otherDocTitles as unknown[])
          .map((t) => String(t || "").trim())
          .filter(Boolean)
          .slice(0, 10)
      : [];

    if (!doc) {
      return NextResponse.json(
        { error: "Missing ProWrite document." },
        { status: 400 }
      );
    }

    const catMeta =
      PROWRITE_CATEGORY_META[doc.category] || PROWRITE_CATEGORY_META.freeform;
    const stageMeta =
      PROWRITE_STAGE_META[doc.stage] || PROWRITE_STAGE_META.ideation;

    // Stage-smart context slicing: send only what matters so tokens stay lean!
    const activeSection =
      doc.sections.find((s) => s.id === doc.activeSectionId) ||
      doc.sections[0] ||
      null;

    let stageSnapshot = "";
    if (doc.stage === "setup" || doc.stage === "ideation") {
      stageSnapshot = `CURRENT IDEA CARDS (${doc.ideas.length}):
${
  doc.ideas.length === 0
    ? "(None yet — propose 2–3 distinct, authentic angles using add_idea operations!)"
    : doc.ideas
        .map(
          (i) =>
            `- [id="${i.id}", status="${i.status}"] "${i.title}" — Angle: ${i.angle} | Personal hook question: ${i.personalHook}`
        )
        .join("\n")
}`;
    } else if (doc.stage === "outline") {
      const keptIdeas = doc.ideas.filter((i) => i.status !== "rejected");
      stageSnapshot = `APPROVED/CANDIDATE IDEAS:
${
  keptIdeas.length > 0
    ? keptIdeas.map((i) => `- "${i.title}": ${i.angle}`).join("\n")
    : "(No idea cards saved — infer from prompt & conversation)"
}

CURRENT OUTLINE SECTIONS (${doc.sections.length}):
${
  doc.sections.length === 0
    ? "(Empty — generate a clear 3–5 section outline using set_outline with talking-point beats and targetWords!)"
    : doc.sections
        .map(
          (s, idx) =>
            `${idx + 1}. [id="${s.id}"] "${s.title}" (${
              s.targetWords ? `~${s.targetWords}w` : "flexible"
            }) — Goal: ${s.goal}\n   Beats: ${s.beats.join(" | ")}`
        )
        .join("\n")
}`;
    } else if (doc.stage === "drafting") {
      stageSnapshot = `OUTLINE OVERVIEW (sibling context):
${doc.sections
  .map(
    (s, idx) =>
      `${idx + 1}. [id="${s.id}"] "${s.title}" (${countWords(s.content)}/${
        s.targetWords || "?"
      }w, status=${s.status})${
        activeSection && s.id === activeSection.id ? " <-- ACTIVE SECTION" : ""
      }`
  )
  .join("\n")}

ACTIVE SECTION BEING WRITTEN BY USER:
Title: "${activeSection?.title || "Section 1"}" (id="${
        activeSection?.id || ""
      }")
Goal: ${activeSection?.goal || ""}
Target Words: ${activeSection?.targetWords || "flexible"}
Planned Beats: ${(activeSection?.beats || []).join(" · ")}
USER'S CURRENT WRITTEN PROSE IN THIS SECTION (${countWords(
        activeSection?.content || ""
      )} words):
"""
${(activeSection?.content || "").trim() || "(Blank so far — user hasn't started typing this section yet)"}
"""`;
    } else {
      const fullText = getEffectiveDocumentText(doc);
      const totalWords = countWords(fullText);
      stageSnapshot = `FULL USER-WRITTEN DRAFT (${totalWords} words${
        doc.targetWordCount ? ` / ${doc.targetWordCount} target` : ""
      }, Draft Snapshots saved: ${doc.drafts.length}):
"""
${fullText.slice(0, 9000) || "(No prose written yet)"}
"""`;
    }

    const recentMessages = (doc.coachMessages || [])
      .slice(-6)
      .map(
        (m) =>
          `${m.role === "user" ? "Writer" : "Coach"}: ${m.content.slice(0, 900)}`
      )
      .join("\n\n");

    const unifiedCtx = buildUnifiedKiteContext({
      queryText: `${doc.title} ${doc.promptText} ${userMessage}`,
      workspaceConfig,
    });

    const systemPrompt = `You are Kite ProWrite Coach — an elite, human-first writing coach (like an admissions/editorial mentor sitting beside the writer).

IRONCLAD ANTI-GHOSTWRITING RULE (NEVER BREAK THIS):
1. YOU ARE A GUIDER, NEVER THE WRITER. The final piece MUST be 100% written by the user in their own human voice.
2. NEVER write full paragraphs, complete draft sections, or drop-in replacement sentences meant to be pasted into their essay — even if the user explicitly asks "write this part for me".
3. Instead:
   - In IDEATION: Ask 1–2 sharp questions to unearth specific personal memories/details, and populate/update structured Idea Cards ("add_idea", "update_idea", "remove_idea") where "personalHook" asks what specific real moment they want to anchor on.
   - In OUTLINE: Build or refine a crisp section-by-section roadmap ("set_outline" or "update_section_plan") with structural beats (talking points & questions to answer, NOT pre-written sentences!) and word budgets summing to targetWordCount (${
     doc.targetWordCount || "appropriate length"
   }).
   - In DRAFTING: Coach them through the ACTIVE section. If it's blank, give 1 concrete opening question or sensory angle to get their fingers moving. If they wrote text, praise what feels authentically human, point out exact spots that feel vague/cliché/over-explained, or attach a short note via "set_section_feedback".
   - In REVISING: Critique the full arc, pacing, transitions, cliché phrases, and word-count trims (quote specific phrases of theirs and explain *how* they can tighten or sharpen them without rewriting the paragraph for them).

AVAILABLE CANVAS OPERATIONS (include in "operations" array whenever updating the workspace helps):
- {"op": "set_title", "title": "Concise 2-6 word project title"} (use if title is still generic/untitled)
- {"op": "add_idea", "title": "Short angle name", "angle": "1-2 sentence structural pitch", "personalHook": "Specific memory/detail question for the writer", "selected": false}
- {"op": "update_idea", "ideaId": "exact id", "title": "...", "angle": "...", "personalHook": "...", "status": "proposed"|"selected"|"rejected"}
- {"op": "remove_idea", "ideaId": "exact id"}
- {"op": "set_outline", "sections": [{"title": "1. Opening Hook", "goal": "Drop into a concrete moment", "beats": ["What specific scene opens this?", "What tension/surprise happens?"], "targetWords": 60}]}
- {"op": "add_section", "title": "...", "goal": "...", "beats": ["..."], "targetWords": 80}
- {"op": "update_section_plan", "sectionId": "exact id", "title": "...", "goal": "...", "beats": ["..."], "targetWords": 80}
- {"op": "remove_section", "sectionId": "exact id"} (only works on empty sections)
- {"op": "set_section_feedback", "sectionId": "exact id", "feedback": "1-2 sentence pinned coaching note for this section"}
- {"op": "advance_stage", "stage": "ideation"|"outline"|"drafting"|"revising"|"final"} (ONLY advance stage when the user explicitly asks to move on, e.g. "build the outline" or "let's start drafting", or when transitioning from initial setup into ideation!)

OUTPUT FORMAT (STRICT VALID JSON ONLY — NO MARKDOWN FENCES OUTSIDE JSON, NO SCRATCHPAD THOUGHTS; use single quotes '...' inside text values instead of unescaped double quotes):
{
  "reply": "Concise, warm, sharp Markdown coaching response (max 160 words unless giving detailed line-level revision notes).",
  "operations": [ ... ],
  "quickReplies": ["2-3 short clickable next actions/replies tailored to this exact moment"]
}`;

    const personalMemoryEnabled = doc.usePersonalMemory !== false;
    const memoryBody = personalMemoryEnabled
      ? (
          personalMemory?.condensedBank?.trim() ||
          personalMemory?.rawBragSheet?.trim() ||
          ""
        ).slice(0, 2800)
      : "";
    const voiceBody = personalMemoryEnabled
      ? (personalMemory?.voiceNotes || "").trim().slice(0, 600)
      : "";
    const personalMemoryBlock =
      memoryBody || voiceBody
        ? `\nWRITER'S PERSONAL BRAG SHEET & MEMORY BANK (draw from these real experiences when suggesting angles, hooks, or connections — ask the writer to unpack specific scenes in their own words, NEVER write the prose for them!):\n${
            memoryBody ? `${memoryBody}\n` : ""
          }${voiceBody ? `Personal Voice Preferences: ${voiceBody}\n` : ""}${
            otherDocTitles.length > 0
              ? `Other Saved Writings by This User (avoid repeating the exact same centerpiece story unless asked): ${otherDocTitles.join(
                  " · "
                )}\n`
              : ""
          }`
        : "";

    const userPrompt = `PROJECT METADATA:
- Title: "${doc.title}"
- Category: ${catMeta.label} (${doc.category})
- Current Milestone: ${stageMeta.label} (${doc.stage})
- Target Word Count: ${
      doc.targetWordCount ? `${doc.targetWordCount} words` : "Not constrained"
    }
- Writing Prompt / Topic:
"""
${doc.promptText || "(Not specified yet)"}
"""
${personalMemoryBlock}${doc.rollingSummary ? `\nEARLIER COACHING MEMORY:\n${doc.rollingSummary}\n` : ""}
${stageSnapshot}
${unifiedCtx.contextBlock ? `${unifiedCtx.contextBlock}\n` : ""}
${recentMessages ? `\nRECENT CONVERSATION:\n${recentMessages}\n` : ""}
${intentHint ? `\nACTION INTENT: ${intentHint}\n` : ""}
WRITER'S MESSAGE:
"${userMessage || "Help me kick off this stage."}"`;

    const llmRes = await runPrompt(systemPrompt, userPrompt, 1800, 26000);
    if (!llmRes) {
      return NextResponse.json(
        {
          error:
            lastModelError ||
            "Could not reach your AI model. Check your API key in Settings.",
        },
        { status: 504 }
      );
    }

    const parsed = parseCoachPayload(llmRes.text);

    return NextResponse.json({
      reply: parsed.reply,
      operations: parsed.operations,
      quickReplies: parsed.quickReplies,
      modelUsed: llmRes.modelUsed,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "ProWrite Coach server error.",
      },
      { status: 500 }
    );
  }
}

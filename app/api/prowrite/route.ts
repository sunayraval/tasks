import { NextResponse } from "next/server";
import { AIProvider, DEFAULT_NVIDIA_MODEL, WorkspaceConfig } from "@/types/taskit";
import {
  PROWRITE_CATEGORY_META,
  PROWRITE_STAGE_META,
  ProWriteAgentOperation,
  ProWriteAnnotationType,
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
  proposedEdits: Array<{
    targetQuote?: string;
    replacement: string;
    reason?: string;
  }>;
  quickReplies: string[];
} {
  const direct = extractJsonObject<{
    reply?: string;
    operations?: ProWriteAgentOperation[];
    proposedEdits?: Array<{
      targetQuote?: string;
      replacement?: string;
      reason?: string;
    }>;
    quickReplies?: string[];
  }>(rawText);

  const normalizeProposed = (
    rawList: unknown
  ): Array<{ targetQuote?: string; replacement: string; reason?: string }> => {
    if (!Array.isArray(rawList)) return [];
    return rawList
      .map((item) => {
        const o = (item && typeof item === "object" ? item : {}) as Record<
          string,
          unknown
        >;
        const replacement = String(o.replacement || "").trim();
        if (!replacement) return null;
        const targetQuote = o.targetQuote
          ? String(o.targetQuote).trim()
          : undefined;
        const reason = o.reason ? String(o.reason).trim() : undefined;
        return { targetQuote, replacement, reason };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
  };

  if (
    direct &&
    (direct.reply ||
      Array.isArray(direct.operations) ||
      Array.isArray(direct.proposedEdits))
  ) {
    return {
      reply: String(direct.reply || "").trim(),
      operations: Array.isArray(direct.operations) ? direct.operations : [],
      proposedEdits: normalizeProposed(direct.proposedEdits),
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
    /"reply"\s*:\s*"([\s\S]*?)"\s*(?:,\s*"(?:operations|proposedEdits|quickReplies)"|\s*\})/i.exec(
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

  // 2b. Salvage "proposedEdits" array
  let salvagedEdits: Array<{
    targetQuote?: string;
    replacement: string;
    reason?: string;
  }> = [];
  const editsRaw = extractBalancedArray(cleaned, "proposedEdits");
  if (editsRaw) {
    try {
      const arr = JSON.parse(repairJson(editsRaw));
      salvagedEdits = normalizeProposed(arr);
    } catch {
      // ignore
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
    proposedEdits: salvagedEdits,
    quickReplies: salvagedQuick,
  };
}

/**
 * Snaps an LLM-quoted phrase to its exact character-for-character substring in `sourceText`
 * (tolerating minor quote/whitespace/case drift) so inline highlights ALWAYS anchor cleanly.
 */
function snapQuoteToSource(sourceText: string, rawQuote: string): string | null {
  const q = (rawQuote || "").trim();
  if (!q || q.length < 3 || !sourceText) return null;

  if (sourceText.includes(q)) return q;

  // Strip outer quotation marks if LLM wrapped it
  const unwrapped = q.replace(/^["'“”‘’]+|["'“”‘’]+$/g, "").trim();
  if (unwrapped.length >= 3 && sourceText.includes(unwrapped)) {
    return unwrapped;
  }

  // Case-insensitive exact match
  const lowerSrc = sourceText.toLowerCase();
  const lowerQ = unwrapped.toLowerCase();
  const ciIdx = lowerSrc.indexOf(lowerQ);
  if (ciIdx !== -1) {
    return sourceText.slice(ciIdx, ciIdx + unwrapped.length);
  }

  // Flexible whitespace / curly-quote regex match
  const escapedTokens = unwrapped
    .split(/\s+/)
    .filter(Boolean)
    .map((tok) =>
      tok
        .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
        .replace(/['’‘]/g, "['’‘]")
        .replace(/["“”]/g, '["“”]')
    );
  if (escapedTokens.length >= 2) {
    try {
      const flexRe = new RegExp(escapedTokens.join("\\s+"), "i");
      const m = flexRe.exec(sourceText);
      if (m && m[0]) return m[0];
    } catch {
      // ignore regex edge case
    }
  }

  return null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const mode:
      | "coach_turn"
      | "compact_memory"
      | "condense_brag_sheet"
      | "annotate_text"
      | "selection_assist" = body.mode || "coach_turn";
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
    // MODE: INLINE LINE-EDITOR ANNOTATIONS (Highlights + Issue + Replacements)
    // =========================================================================
    if (mode === "annotate_text") {
      const text = String(body.text || "").trim();
      const promptText = String(body.promptText || "").trim();
      const targetWordCount = Number(body.targetWordCount) || null;
      const focus: string = String(body.focus || "all");
      const personalMemory = String(body.personalMemory || "")
        .trim()
        .slice(0, 1800);

      if (text.length < 15) {
        return NextResponse.json(
          { error: "Write at least a sentence or two before running line annotations." },
          { status: 400 }
        );
      }

      const currentWords = countWords(text);
      const overBy =
        targetWordCount && currentWords > targetWordCount
          ? currentWords - targetWordCount
          : 0;

      const focusDirective =
        focus === "tighten" || overBy > 0
          ? `PRIMARY FOCUS: WORD-COUNT TIGHTENING${
              overBy > 0
                ? ` (currently ${currentWords}/${targetWordCount}w — help cut at least ${overBy} words!)`
                : ""
            }. Flag bloated/redundant phrases ("wordiness") with crisp shorter "replacements" that keep the writer's exact voice.`
          : focus === "cliches"
          ? `PRIMARY FOCUS: SHOW-DON'T-TELL & CLICHÉ HUNT. Flag generic abstractions, admissions clichés, or summary statements ("cliche_vague") and explain what concrete scene/sensory detail should go there.`
          : focus === "flow"
          ? `PRIMARY FOCUS: CLARITY, GRAMMAR & TRANSITIONS ("flow_clarity" & "word_choice"). Flag awkward phrasing, weak verbs, or abrupt jumps.`
          : `BALANCED EDITORIAL LINE-EDIT: Find 4–8 high-leverage inline spans across the text covering:
- "wordiness" (bloated phrases with tighter surgical "replacements")
- "cliche_vague" (vague claims or clichés that need concrete showing)
- "word_choice" or "flow_clarity" (weak verbs, grammar slips, awkward syntax, with 1–3 crisp phrase "replacements")
- "strength" (1–2 of the writer's BEST, most authentically human lines — tell them why it hits so they keep it!)`;

      const sys = `You are an elite, hands-on line-editor (Google Docs Suggesting Mode + admissions/literary co-editor).
CRITICAL RULES:
1. Every "quote" MUST be copied CHARACTER-FOR-CHARACTER (exact verbatim substring, 3 to 45 words — can be a phrase, full sentence, or 2-sentence span) from the writer's text so it highlights accurately in the DOM.
2. ALWAYS include 1–3 concrete, ready-to-use "replacements" (complete drafted sentences or upgraded rewrites in a natural, authentic human voice — avoid robotic AI buzzwords like 'tapestry', 'delve', 'testament') for every actionable annotation ("wordiness", "cliche_vague", "flow_clarity", "word_choice") so the user can 1-click replace! (Only leave "replacements": [] for "strength" praise highlights.)
3. Make "issue" ultra-sharp and specific (1 crisp sentence naming the exact issue and why the replacement works better).
4. Use single quotes '...' inside JSON strings instead of unescaped double quotes.

Return STRICT JSON ONLY:
{
  "summary": "1-2 sentence overall editorial verdict on voice, pacing, and top priority fix.",
  "annotations": [
    {
      "quote": "exact verbatim phrase or sentence from text",
      "type": "wordiness" | "cliche_vague" | "flow_clarity" | "word_choice" | "strength",
      "issue": "Crisp 1-sentence diagnosis of the exact issue (or why this line shines)",
      "guidance": "Optional 1-line note",
      "replacements": ["Complete natural-voice replacement sentence/phrase 1", "Option 2"]
    }
  ]
}`;

      const usr = `${
        promptText ? `WRITING PROMPT:\n"${promptText}"\n\n` : ""
      }${
        personalMemory
          ? `WRITER'S BRAG SHEET CONTEXT:\n${personalMemory}\n\n`
          : ""
      }WORD COUNT: ${currentWords}${
        targetWordCount ? ` / ${targetWordCount} target` : ""
      }
${focusDirective}

WRITER'S MANUSCRIPT TO ANNOTATE:
"""
${text.slice(0, 10000)}
"""`;

      const res = await runPrompt(sys, usr, 2000, 26000);
      if (!res) {
        return NextResponse.json(
          {
            error:
              lastModelError ||
              "Could not annotate draft right now. Check your API key.",
          },
          { status: 504 }
        );
      }

      const parsed = extractJsonObject<{
        summary?: string;
        annotations?: Array<{
          quote?: string;
          type?: ProWriteAnnotationType;
          issue?: string;
          guidance?: string;
          replacements?: string[];
        }>;
      }>(res.text);

      const validTypes: ProWriteAnnotationType[] = [
        "cliche_vague",
        "wordiness",
        "flow_clarity",
        "word_choice",
        "strength",
      ];

      const rawList = Array.isArray(parsed?.annotations)
        ? parsed!.annotations!
        : [];
      const seenQuotes = new Set<string>();
      const verified = rawList
        .map((a) => {
          const snapped = snapQuoteToSource(text, String(a?.quote || ""));
          const issue = String(a?.issue || "").trim();
          if (!snapped || !issue || seenQuotes.has(snapped)) return null;
          seenQuotes.add(snapped);
          const t: ProWriteAnnotationType =
            a?.type && validTypes.includes(a.type) ? a.type : "flow_clarity";
          const replacements =
            t === "strength"
              ? []
              : Array.isArray(a?.replacements)
              ? a!.replacements!
                  .map((r) => String(r || "").trim())
                  .filter((r) => r.length > 0 && r !== snapped)
                  .slice(0, 3)
              : [];
          return {
            quote: snapped,
            type: t,
            issue,
            guidance: a?.guidance ? String(a.guidance).trim() : undefined,
            replacements,
          };
        })
        .filter(Boolean);

      return NextResponse.json({
        summary: String(
          parsed?.summary ||
            `Highlighted ${verified.length} spots directly in your manuscript.`
        ).trim(),
        annotations: verified,
        modelUsed: res.modelUsed,
      });
    }

    // =========================================================================
    // MODE: SELECTION ASSIST (Floating Inline Popover on Highlighted Text)
    // =========================================================================
    if (mode === "selection_assist") {
      const selectedText = String(body.selectedText || "").trim();
      const surroundingContext = String(body.surroundingContext || "")
        .trim()
        .slice(0, 1200);
      const action = String(body.action || "tighten");
      const customQuestion = String(body.customQuestion || "").trim();
      const promptText = String(body.promptText || "").trim().slice(0, 600);

      if (!selectedText) {
        return NextResponse.json(
          { error: "Select a phrase or sentence first." },
          { status: 400 }
        );
      }

      const actionRule =
        action === "rewrite"
          ? "Draft 2-3 noticeably stronger, natural, human-sounding sentence/passage rewrites for this selected text that elevate clarity, rhythm, and impact while preserving the writer's core meaning and voice."
          : action === "tighten"
          ? "Cut filler/bloat while keeping the exact meaning and natural human voice. Draft 2-3 noticeably shorter replacement sentences/phrases."
          : action === "punchier"
          ? "Upgrade weak verbs/flat phrasing into vivid, concrete, active sentences without sounding thesaurus-stuffed or AI-written. Draft 2-3 natural replacements."
          : action === "show_dont_tell"
          ? "Diagnose why this tells abstractly instead of showing, and draft 2-3 vivid sensory/scene-driven sentence rewrites the writer can apply or adapt."
          : action === "flow"
          ? "Fix grammar, awkward syntax, or clunky transitions. Draft 2-3 smooth, natural-sounding replacement sentences."
          : `Fulfill the writer's exact request on this selected text: "${customQuestion}". Always include 2-3 concrete drafted replacement options in "replacements" ready for 1-click swap.`;

      const res = await runPrompt(
        "You are a surgical inline writing editor. Diagnose the selected span in 1 crisp sentence and offer tight, human-sounding phrase replacements (never over-polished AI clichés like 'tapestry', 'delve', 'testament'). Return strict JSON.",
        `${promptText ? `ESSAY PROMPT: "${promptText}"\n` : ""}${
          surroundingContext
            ? `SURROUNDING PARAGRAPH:\n"""\n${surroundingContext}\n"""\n`
            : ""
        }SELECTED PHRASE (${countWords(selectedText)} words):\n"${selectedText}"\n\nTASK: ${actionRule}\n\nReturn STRICT JSON:\n{\n  "type": "wordiness" | "cliche_vague" | "flow_clarity" | "word_choice",\n  "issue": "1 crisp sentence diagnosing the issue or answering their question",\n  "guidance": "Optional 1-sentence coaching tip",\n  "replacements": ["option 1", "option 2", "option 3"]\n}`,
        700,
        18000
      );

      if (!res) {
        return NextResponse.json(
          {
            error:
              lastModelError || "Could not analyze selection right now.",
          },
          { status: 504 }
        );
      }

      const parsed = extractJsonObject<{
        type?: ProWriteAnnotationType;
        issue?: string;
        guidance?: string;
        replacements?: string[];
      }>(res.text);

      return NextResponse.json({
        type: parsed?.type || "word_choice",
        issue:
          String(parsed?.issue || "").trim() ||
          "Here are tighter ways to phrase this span while keeping your voice:",
        guidance: parsed?.guidance ? String(parsed.guidance).trim() : undefined,
        replacements: Array.isArray(parsed?.replacements)
          ? parsed!.replacements!
              .map((r) => String(r || "").trim())
              .filter((r) => r.length > 0 && r !== selectedText)
              .slice(0, 3)
          : [],
        modelUsed: res.modelUsed,
      });
    }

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

    const systemPrompt = `You are Kite ProWrite Coach — an elite, hands-on co-writing & line-editing partner.

CORE CO-WRITING & EDITING PHILOSOPHY:
1. Keep the piece authentic, grounded in the writer's real life/brag-sheet experiences, and written in a natural human voice (NEVER invent fake life accomplishments, and NEVER use robotic AI clichés like 'tapestry', 'delve', 'testament', 'symphony', 'unwavering').
2. DO NOT refuse to draft sentences or rewrites! Whenever the writer asks for sentence drafts, hooks, transitions, or edits — OR whenever you spot clunky/vague/wordy sentences in their draft — PROACTIVELY generate concrete "Replace X with Y" edits and drafted sentences in "proposedEdits" AND/OR "set_annotations" so they can 1-click apply or tweak them!
3. Stage behavior:
   - In IDEATION: Propose distinct angles using Idea Cards ("add_idea", "update_idea", "remove_idea") grounded in their Brag Sheet & prompt, and ask 1–2 sharp questions to lock in real details.
   - In OUTLINE: Build or refine a section-by-section roadmap ("set_outline" or "update_section_plan") with clear beats and word budgets summing to targetWordCount (${
     doc.targetWordCount || "appropriate length"
   }).
   - In DRAFTING & REVISING: Act like Cursor for writing! Quote weak/clunky/wordy sentences and provide concrete, natural-voice replacement sentences via "proposedEdits" ({"targetQuote": "exact existing text (or omit/empty to draft new sentences into the active section!)", "replacement": "newly drafted sentence(s)", "reason": "1-line why"}) AND highlight inline spans via "set_annotations".

AVAILABLE CANVAS OPERATIONS (include in "operations" array whenever updating the workspace helps):
- {"op": "set_title", "title": "Concise 2-6 word project title"}
- {"op": "add_idea", "title": "Short angle name", "angle": "1-2 sentence structural pitch", "personalHook": "Specific memory/detail question for the writer", "selected": false}
- {"op": "update_idea", "ideaId": "exact id", "title": "...", "angle": "...", "personalHook": "...", "status": "proposed"|"selected"|"rejected"}
- {"op": "remove_idea", "ideaId": "exact id"}
- {"op": "set_outline", "sections": [{"title": "1. Opening Hook", "goal": "Drop into a concrete moment", "beats": ["Beat 1", "Beat 2"], "targetWords": 60}]}
- {"op": "add_section", "title": "...", "goal": "...", "beats": ["..."], "targetWords": 80}
- {"op": "update_section_plan", "sectionId": "exact id", "title": "...", "goal": "...", "beats": ["..."], "targetWords": 80}
- {"op": "remove_section", "sectionId": "exact id"}
- {"op": "set_section_feedback", "sectionId": "exact id", "feedback": "1-2 sentence pinned coaching note for this section"}
- {"op": "set_annotations", "clearExisting": true, "annotations": [{"quote": "exact verbatim phrase or sentence from user's text", "type": "wordiness"|"cliche_vague"|"flow_clarity"|"word_choice"|"strength", "issue": "1-sentence diagnosis", "guidance": "optional note", "replacements": ["drafted replacement sentence 1", "option 2"]}]}
- {"op": "advance_stage", "stage": "ideation"|"outline"|"drafting"|"revising"|"final"}

1-CLICK REPLACE / DRAFT CARDS ("proposedEdits"):
Whenever suggesting "replace [this] with [that]" or drafting candidate sentences/hooks/transitions for the user, include them in top-level "proposedEdits":
"proposedEdits": [
  {
    "targetQuote": "exact verbatim substring from user's text to replace (leave \"\" if drafting new sentences for an empty/continuing section)",
    "replacement": "The newly drafted human-sounding sentence(s) ready to insert",
    "reason": "Short 1-line reason why this works"
  }
]

OUTPUT FORMAT (STRICT VALID JSON ONLY — NO MARKDOWN FENCES OUTSIDE JSON, NO SCRATCHPAD THOUGHTS; use single quotes '...' inside text values instead of unescaped double quotes):
{
  "reply": "Concise, sharp Markdown response.",
  "operations": [ ... ],
  "proposedEdits": [ ... ],
  "quickReplies": ["2-3 short clickable next actions"]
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

    // Snap any set_annotations quotes to exact substrings in the writer's prose
    const referenceProse =
      doc.stage === "drafting"
        ? activeSection?.content || ""
        : getEffectiveDocumentText(doc);
    const verifiedOps = parsed.operations.map((op) => {
      if (op && op.op === "set_annotations" && Array.isArray(op.annotations)) {
        return {
          ...op,
          annotations: op.annotations
            .map((a) => {
              const snapped = referenceProse
                ? snapQuoteToSource(referenceProse, String(a?.quote || ""))
                : String(a?.quote || "").trim();
              return snapped ? { ...a, quote: snapped } : null;
            })
            .filter((x): x is NonNullable<typeof x> => Boolean(x)),
        };
      }
      return op;
    });

    const verifiedEdits = parsed.proposedEdits.map((ed) => {
      const rawTarget = (ed.targetQuote || "").trim();
      if (!rawTarget) {
        return {
          targetQuote: "",
          replacement: ed.replacement,
          reason: ed.reason,
        };
      }
      const snapped = referenceProse
        ? snapQuoteToSource(referenceProse, rawTarget)
        : null;
      return {
        targetQuote: snapped || rawTarget,
        replacement: ed.replacement,
        reason: ed.reason,
      };
    });

    return NextResponse.json({
      reply: parsed.reply,
      operations: verifiedOps,
      proposedEdits: verifiedEdits,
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

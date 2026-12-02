import { NextResponse } from "next/server";
import { generateText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";

export const maxDuration = 20;

interface SimpleTrack {
  name: string;
  artists: string;
}

function cleanRadioScript(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/[*_`~#"]+?/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 260);
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const finishedTrack: SimpleTrack | null = body.finishedTrack || null;
    const recentTracks: SimpleTrack[] = Array.isArray(body.recentTracks)
      ? body.recentTracks.slice(-4)
      : [];
    const nextTracks: SimpleTrack[] = Array.isArray(body.nextTracks)
      ? body.nextTracks.slice(0, 3)
      : body.upcomingTrack
      ? [body.upcomingTrack as SimpleTrack]
      : [];
    const kiteContext = String(body.kiteContext || "").trim();
    const userName = String(body.userName || "").trim().split(/\s+/)[0] || "";
    const customApiKey = String(body.customApiKey || "").trim();
    const envNvidia = (process.env.NVIDIA_API_KEY || "").trim();
    const envGemini = (
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ""
    ).trim();

    const isNv = (k: string) => k.startsWith("nvapi-") && k.length >= 15;
    const isGem = (k: string) => k.startsWith("AIza") && k.length >= 15;
    const nvidiaKey = (isNv(customApiKey) ? customApiKey : "") || (isNv(envNvidia) ? envNvidia : "");
    const geminiKey = (isGem(customApiKey) ? customApiKey : "") || (isGem(envGemini) ? envGemini : "");

    const aiProvider: "nvidia" | "gemini" =
      body.aiProvider === "gemini" && geminiKey
        ? "gemini"
        : body.aiProvider === "nvidia" && nvidiaKey
        ? "nvidia"
        : geminiKey
        ? "gemini"
        : "nvidia";
    const nvidiaModel = String(body.nvidiaModel || DEFAULT_NVIDIA_MODEL);
    const effectiveKey = aiProvider === "gemini" ? geminiKey : nvidiaKey;

    const fallbackNext = nextTracks[0]
      ? `(excited) Coming up next, we've got ${nextTracks[0].name} by ${nextTracks[0].artists}.`
      : "(relaxed) Let's keep the next set rolling.";
    const fallbackScript = finishedTrack
      ? `(warm) That was ${finishedTrack.name} by ${finishedTrack.artists}, wrapping up that run. ${fallbackNext}`
      : `(warm) Keeping the vibes moving right here on Kite Radio. ${fallbackNext}`;

    if (!effectiveKey || effectiveKey.length < 15) {
      return NextResponse.json({ success: true, script: fallbackScript });
    }

    const recentStr =
      recentTracks.length > 0
        ? recentTracks.map((t) => `${t.name} by ${t.artists}`).join(", ")
        : "none";
    const nextStr =
      nextTracks.length > 0
        ? nextTracks.map((t) => `${t.name} by ${t.artists}`).join(", ")
        : "a fresh curated set";

    const systemPrompt = `You are Kite DJ — a charismatic, warm, modern FM radio host.
Write a brief, natural ~7 to 9 second spoken radio transition (20 to 30 words MAX, 2 short punchy sentences).
- Mention the track that just wrapped up (${finishedTrack ? `"${finishedTrack.name}" by ${finishedTrack.artists}` : "the last track"}) with a quick personal touch.
- Smoothly tease and hand off into the next track: ${nextStr}.
- Optionally weave in the time/vibe naturally (${kiteContext || "live session"})${userName ? ` or occasionally greet ${userName}` : ""}.
- EMOTION TAGS (Fish Audio): Include 1 to 2 inline parenthetical emotion tags that match the song's energy, chosen ONLY from: (excited), (warm), (relaxed), (soft), (confident), (chuckle), (whispering).
  Example: "(warm) That was Where You Are by John Summit, what a vibe. (excited) Blending right into KREAM with Blur up next."
- No quotes, no markdown, no emojis, no square brackets.`;

    const userPrompt = `Last 3 tracks in the set: ${recentStr}
Just finished: ${finishedTrack ? `${finishedTrack.name} by ${finishedTrack.artists}` : "unknown"}
Up next: ${nextStr}
Write the 7-9 second spoken DJ radio transition with 1-2 emotion tags now.`;

    let script = "";
    try {
      if (aiProvider === "gemini") {
        const google = createGoogleGenerativeAI({ apiKey: effectiveKey });
        for (const gemId of ["gemini-2.5-flash-lite", "gemini-2.0-flash"]) {
          try {
            const res = await generateText({
              model: google(gemId),
              system: systemPrompt,
              prompt: userPrompt,
              temperature: 0.75,
              maxTokens: 130,
              abortSignal: AbortSignal.timeout(7000),
            });
            script = cleanRadioScript(res.text || "");
            if (script.length >= 15) break;
          } catch {}
        }
      } else {
        const nvidia = createOpenAI({
          baseURL: "https://integrate.api.nvidia.com/v1",
          apiKey: effectiveKey,
          compatibility: "compatible",
        });
        const candidates = [
          "meta/llama-3.1-8b-instruct",
          "meta/llama-3.3-70b-instruct",
          nvidiaModel || DEFAULT_NVIDIA_MODEL,
        ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

        for (const modelId of candidates) {
          try {
            const res = await generateText({
              model: nvidia(modelId),
              system: systemPrompt,
              prompt: userPrompt,
              temperature: 0.75,
              maxTokens: 120,
              abortSignal: AbortSignal.timeout(6500),
            });
            script = cleanRadioScript(res.text || "");
            if (script.length >= 15) break;
          } catch {
            // Try next candidate
          }
        }
      }
    } catch {
      // Fall back cleanly
    }

    return NextResponse.json({
      success: true,
      script: script || fallbackScript,
    });
  } catch {
    return NextResponse.json({
      success: true,
      script: "Wrapping up that set — keeping the vibes rolling into the next track.",
    });
  }
}

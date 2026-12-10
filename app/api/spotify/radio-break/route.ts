import { NextResponse } from "next/server";
import { generateText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";

export const maxDuration = 25;

interface SimpleTrack {
  name: string;
  artists: string;
}

interface ProgressBriefPayload {
  completedTasksToday: number;
  totalTasksToday: number;
  topRemainingTasks: string[];
  overdueCount: number;
  activeScheduleBlock: string | null;
  nextScheduleBlock: string | null;
  completedScheduleBlocks: number;
  totalScheduleBlocks: number;
  studySummary: string | null;
  journeySummary: string | null;
}

function cleanRadioScript(raw: string, maxLen = 260): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/[*_`~#"]+?/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function buildDeepFallbackScript(
  finishedTrack: SimpleTrack | null,
  nextTrack: SimpleTrack | null,
  brief: ProgressBriefPayload | null,
  userName: string
): string {
  const greet = userName ? `${userName}, ` : "";
  const opener = finishedTrack
    ? `(warm) That wraps up ${finishedTrack.name} by ${finishedTrack.artists}.`
    : "(warm) Taking a quick breath on Kite Radio.";

  const taskLine =
    brief && brief.totalTasksToday > 0
      ? brief.topRemainingTasks.length > 0
        ? ` ${greet}quick progress check: you're ${brief.completedTasksToday} of ${brief.totalTasksToday} through today's list, with ${brief.topRemainingTasks.slice(0, 2).join(" and ")} still on the table.`
        : ` ${greet}you've cleared all ${brief.totalTasksToday} tasks on today's board — massive momentum.`
      : ` ${greet}stay locked in on what matters most right now.`;

  const scheduleLine = brief?.activeScheduleBlock
    ? ` Right now you're in ${brief.activeScheduleBlock}.`
    : brief?.nextScheduleBlock
    ? ` Up next on your day is ${brief.nextScheduleBlock}.`
    : "";

  const hype = nextTrack
    ? ` (confident) Keep your foot on the gas — you're doing great. (excited) Dropping into ${nextTrack.name} by ${nextTrack.artists} next.`
    : " (confident) Keep your foot on the gas — you're doing great. Let's roll into the next run.";

  return `${opener}${taskLine}${scheduleLine}${hype}`.slice(0, 760);
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const breakType: "standard" | "progress_deep" =
      body.breakType === "progress_deep" ? "progress_deep" : "standard";
    const isDeep = breakType === "progress_deep";
    const progressBrief: ProgressBriefPayload | null =
      body.progressBrief && typeof body.progressBrief === "object"
        ? (body.progressBrief as ProgressBriefPayload)
        : null;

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
    const nvidiaKey =
      (isNv(customApiKey) ? customApiKey : "") ||
      (isNv(envNvidia) ? envNvidia : "");
    const geminiKey =
      (isGem(customApiKey) ? customApiKey : "") ||
      (isGem(envGemini) ? envGemini : "");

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
    const fallbackScript = isDeep
      ? buildDeepFallbackScript(
          finishedTrack,
          nextTracks[0] || null,
          progressBrief,
          userName
        )
      : finishedTrack
      ? `(warm) That was ${finishedTrack.name} by ${finishedTrack.artists}, wrapping up that run. ${fallbackNext}`
      : `(warm) Keeping the vibes moving right here on Kite Radio. ${fallbackNext}`;

    if (!effectiveKey || effectiveKey.length < 15) {
      return NextResponse.json({
        success: true,
        breakType,
        script: fallbackScript,
      });
    }

    const recentStr =
      recentTracks.length > 0
        ? recentTracks.map((t) => `${t.name} by ${t.artists}`).join(", ")
        : "none";
    const nextStr =
      nextTracks.length > 0
        ? nextTracks.map((t) => `${t.name} by ${t.artists}`).join(", ")
        : "a fresh curated set";

    const briefContextLines: string[] = [];
    if (progressBrief) {
      briefContextLines.push(
        `- Tasks Today: ${progressBrief.completedTasksToday}/${progressBrief.totalTasksToday} completed.`
      );
      if (progressBrief.topRemainingTasks.length > 0) {
        briefContextLines.push(
          `- Still on the table today: ${progressBrief.topRemainingTasks.join(", ")}`
        );
      }
      if (progressBrief.overdueCount > 0) {
        briefContextLines.push(
          `- Overdue items needing attention: ${progressBrief.overdueCount}`
        );
      }
      if (progressBrief.totalScheduleBlocks > 0) {
        briefContextLines.push(
          `- My Day Schedule: ${progressBrief.completedScheduleBlocks}/${progressBrief.totalScheduleBlocks} blocks done` +
            (progressBrief.activeScheduleBlock
              ? ` | Active now: ${progressBrief.activeScheduleBlock}`
              : "") +
            (progressBrief.nextScheduleBlock
              ? ` | Up next: ${progressBrief.nextScheduleBlock}`
              : "")
        );
      }
      if (progressBrief.studySummary) {
        briefContextLines.push(`- Flo Study update: ${progressBrief.studySummary}`);
      }
      if (progressBrief.journeySummary) {
        briefContextLines.push(`- Journey update: ${progressBrief.journeySummary}`);
      }
    }

    const systemPrompt = isDeep
      ? `You are Kite DJ — a charismatic, warm, modern FM radio host & personal momentum coach.
Write a longer ~25 to 35 second spoken "Progress Check-In" radio break (65 to 95 words, 4 to 5 natural conversational sentences).
Include ALL 4 beats smoothly like a real radio host talking to a friend:
1. Quick nod to the track that just finished (${finishedTrack ? `"${finishedTrack.name}" by ${finishedTrack.artists}` : "the last track"}).
2. Today's progress & what's on the table: call out real numbers & specific task/schedule names from the listener's live snapshot below (don't invent tasks!).
3. General updates: weave in time of day (${kiteContext || "live session"}), upcoming schedule block, Flo Study or Journey updates if provided.
4. Genuine, grounded motivation (warm and energizing, not cheesy) + smooth hand-off into the next song: ${nextStr}.
${userName ? `- Address ${userName} naturally once.` : ""}
- EMOTION TAGS (Fish Audio): Include 2 to 3 inline parenthetical emotion tags chosen ONLY from: (excited), (warm), (relaxed), (soft), (confident), (chuckle), (whispering).
- Plain spoken sentences ONLY: zero quotes, zero markdown, zero bullet points, zero emojis, zero square brackets.`
      : `You are Kite DJ — a charismatic, warm, modern FM radio host.
Write a brief, natural ~7 to 9 second spoken radio transition (20 to 30 words MAX, 2 short punchy sentences).
- Mention the track that just wrapped up (${finishedTrack ? `"${finishedTrack.name}" by ${finishedTrack.artists}` : "the last track"}) with a quick personal touch.
- Smoothly tease and hand off into the next track: ${nextStr}.
- Optionally weave in the time/vibe naturally (${kiteContext || "live session"})${userName ? ` or occasionally greet ${userName}` : ""}.
- EMOTION TAGS (Fish Audio): Include 1 to 2 inline parenthetical emotion tags that match the song's energy, chosen ONLY from: (excited), (warm), (relaxed), (soft), (confident), (chuckle), (whispering).
- No quotes, no markdown, no emojis, no square brackets.`;

    const userPrompt = isDeep
      ? `Just finished: ${finishedTrack ? `${finishedTrack.name} by ${finishedTrack.artists}` : "unknown"}
Up next: ${nextStr}
Live Listener Progress Snapshot:
${briefContextLines.length > 0 ? briefContextLines.join("\n") : "- Fresh day, open board."}
Write the 25-35 second spoken Kite Radio Progress Check-In break now.`
      : `Last 3 tracks in the set: ${recentStr}
Just finished: ${finishedTrack ? `${finishedTrack.name} by ${finishedTrack.artists}` : "unknown"}
Up next: ${nextStr}
Write the 7-9 second spoken DJ radio transition with 1-2 emotion tags now.`;

    const maxLen = isDeep ? 780 : 260;
    const maxTokens = isDeep ? 320 : 130;
    const timeoutMs = isDeep ? 11000 : 7000;

    let script = "";
    try {
      if (aiProvider === "gemini") {
        const google = createGoogleGenerativeAI({ apiKey: effectiveKey });
        for (const gemId of ["gemini-3.5-flash-lite", "gemini-2.5-flash"]) {
          try {
            const res = await generateText({
              model: google(gemId),
              system: systemPrompt,
              prompt: userPrompt,
              temperature: 0.75,
              maxTokens,
              abortSignal: AbortSignal.timeout(timeoutMs),
            });
            script = cleanRadioScript(res.text || "", maxLen);
            if (script.length >= (isDeep ? 60 : 15)) break;
          } catch {}
        }
      } else {
        const nvidia = createOpenAI({
          baseURL: "https://integrate.api.nvidia.com/v1",
          apiKey: effectiveKey,
          compatibility: "compatible",
        });
        const candidates = [
          "google/gemma-3-12b-it",
          "google/gemma-4-31b-it",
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
              maxTokens,
              abortSignal: AbortSignal.timeout(timeoutMs),
            });
            script = cleanRadioScript(res.text || "", maxLen);
            if (script.length >= (isDeep ? 60 : 15)) break;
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
      breakType,
      script: script || fallbackScript,
    });
  } catch {
    return NextResponse.json({
      success: true,
      breakType: "standard",
      script:
        "Wrapping up that set — keeping the vibes rolling into the next track.",
    });
  }
}

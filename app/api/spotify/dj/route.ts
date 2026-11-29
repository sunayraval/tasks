import { NextResponse } from "next/server";
import { generateText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";
import type {
  SpotifyDJResponse,
  SpotifyPlaylist,
  SpotifyTrack,
} from "@/types/spotify";
import {
  getTrackDedupeKey,
  nextSpotifyTrack,
  pauseSpotify,
  playSpotify,
  prevSpotifyTrack,
  queueSpotifyTrack,
  searchSpotifyTracks,
  setSpotifyRepeat,
  setSpotifyShuffle,
  setSpotifyVolume,
  transferSpotifyPlayback,
} from "@/utils/spotify/api";

export const maxDuration = 30;

function extractJson(raw: string): Record<string, unknown> | null {
  const withoutThink = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const cleaned = withoutThink
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const s = cleaned.indexOf("{");
  const e = cleaned.lastIndexOf("}");
  if (s === -1 || e === -1 || e <= s) return null;
  try {
    return JSON.parse(cleaned.slice(s, e + 1));
  } catch {
    return null;
  }
}

function cleanUserMusicQuery(prompt: string): string {
  return prompt
    .replace(
      /^(?:please\s+)?(?:can you\s+)?(?:could you\s+)?(?:hey\s+kite\s+)?(?:find|play|put on|queue(?:\s+up)?|add|spin|throw on|listen to|give me|get me|drop)\s+/i,
      ""
    )
    .replace(
      /\b(?:some|a few|a couple|more|songs?|tracks?|music|vibes?|beats?|by|from|like|to (?:my |the )?queue|in (?:my |the )?queue|on spotify|for me)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

async function runFastDJLLM(opts: {
  aiProvider: "nvidia" | "gemini";
  apiKey: string;
  nvidiaModel: string;
  systemPrompt: string;
  userPrompt: string;
}): Promise<Record<string, unknown> | null> {
  const { aiProvider, apiKey, nvidiaModel, systemPrompt, userPrompt } = opts;

  if (aiProvider === "gemini") {
    try {
      const google = createGoogleGenerativeAI({ apiKey });
      const res = await generateText({
        model: google("gemini-2.0-flash"),
        system: systemPrompt,
        prompt: userPrompt,
        temperature: 0.5,
        maxTokens: 420,
        abortSignal: AbortSignal.timeout(7000),
      });
      return extractJson(res.text || "");
    } catch {
      return null;
    }
  }

  // NVIDIA NIM: fast non-reasoning models first (~400-900ms), fallback to user's model
  const nvidia = createOpenAI({
    baseURL: "https://integrate.api.nvidia.com/v1",
    apiKey,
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
        temperature: 0.5,
        maxTokens: 420,
        abortSignal: AbortSignal.timeout(6500),
      });
      const parsed = extractJson(res.text || "");
      if (parsed && typeof parsed.action === "string") {
        return parsed;
      }
    } catch {
      // Try next candidate
    }
  }
  return null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const prompt = String(body.prompt || "").trim();
    const spotifyAccessToken = String(body.spotifyAccessToken || "").trim();
    const deviceId = body.deviceId ? String(body.deviceId) : null;
    const isCurrentlyPlaying = Boolean(body.isPlaying);
    const currentTrackName = String(body.currentTrackName || "").trim();
    const playlists: SpotifyPlaylist[] = Array.isArray(body.playlists)
      ? body.playlists
      : [];
    const customApiKey = String(body.customApiKey || "").trim();
    const aiProvider: "nvidia" | "gemini" =
      body.aiProvider === "gemini" || customApiKey.startsWith("AIza")
        ? "gemini"
        : "nvidia";
    const nvidiaModel = String(body.nvidiaModel || DEFAULT_NVIDIA_MODEL);

    if (!prompt) {
      return NextResponse.json(
        { success: false, error: "Empty DJ request" },
        { status: 400 }
      );
    }
    if (!spotifyAccessToken) {
      return NextResponse.json(
        { success: false, error: "Spotify is not connected." },
        { status: 401 }
      );
    }

    const envNvidia = process.env.NVIDIA_API_KEY || "";
    const envGemini =
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      "";
    const effectiveKey =
      customApiKey || (aiProvider === "nvidia" ? envNvidia : envGemini);

    const playlistListStr =
      playlists.length > 0
        ? playlists
            .slice(0, 18)
            .map((p) => `- "${p.name}" (${p.uri})`)
            .join("\n")
        : "(none)";

    let plan: Record<string, unknown> | null = null;

    if (effectiveKey && effectiveKey.length >= 15) {
      const systemPrompt = `You are Kite DJ — an interactive, conversational Spotify DJ (like Spotify DJ X, but the listener can actually talk to you and steer the vibe).
Return ONLY valid JSON (no markdown fences, no commentary).

Context:
- Currently playing: ${currentTrackName || "nothing"} (isPlaying: ${isCurrentlyPlaying})
- User playlists:
${playlistListStr}

JSON Schema:
{
  "action": "play_tracks"|"queue_tracks"|"play_playlist"|"pause"|"resume"|"next"|"previous"|"volume"|"shuffle"|"repeat",
  "queries": ["Exact Song Title Artist", ...],
  "fallbackQuery": "Primary artist or genre keyword (e.g. 'John Summit')",
  "playlistUri": "spotify:playlist:...",
  "volume": 50,
  "shuffle": true,
  "repeat": "off"|"track"|"context",
  "djMessage": "Natural 1-sentence Spotify DJ intro (e.g. 'Lining up a 6-track John Summit & tech house run starting with Where You Are.')"
}

CURATION RULES:
1. If user says "queue ...", "add ... to queue", "up next", or "find some ..." while music is already playing -> use "queue_tracks" so you build the queue smoothly without interrupting the current song.
2. If user says "play ...", "put on ...", "switch to ...", or nothing is playing -> use "play_tracks" (or "play_playlist" if they named one of their playlists).
3. ALWAYS CURATE LIKE A REAL DJ: Return 6 to 7 DIFFERENT, real, well-known "Song Title Artist" queries.
   - For an artist request (e.g. "find some John Summit"), pick 4-5 of their best distinct tracks + 2 complementary artists in the exact same lane (e.g. Dom Dolla, Mau P, Fred again..).
   - For a mood/vibe (e.g. "late night coding", "gym hype", "chill R&B"), pick 6-7 iconic, cohesive tracks that flow together.
   - NEVER repeat the same song or remix! Every query must be a distinct song title.
   - Always include "fallbackQuery" with the clean artist name or genre (e.g. "John Summit") so search never comes up empty.`;

      plan = await runFastDJLLM({
        aiProvider,
        apiKey: effectiveKey,
        nvidiaModel,
        systemPrompt,
        userPrompt: `Listener request: "${prompt}"`,
      });
    }

    const cleanedFallback = cleanUserMusicQuery(prompt) || prompt;

    // Fast heuristic fallback if no AI key or LLM timed out
    if (!plan) {
      const wantsQueue =
        /\b(queue|add to queue|up next)\b/i.test(prompt) ||
        (/\b(find|add)\b/i.test(prompt) && isCurrentlyPlaying);
      plan = {
        action: wantsQueue ? "queue_tracks" : "play_tracks",
        queries: [cleanedFallback],
        fallbackQuery: cleanedFallback,
        djMessage: wantsQueue
          ? `Lining up ${cleanedFallback} in your queue.`
          : `Spinning up ${cleanedFallback}.`,
      };
    }

    const action = String(plan.action || "play_tracks");
    const djMessage =
      typeof plan.djMessage === "string" && plan.djMessage.trim()
        ? plan.djMessage.trim()
        : "";

    if (action === "pause") {
      await pauseSpotify(spotifyAccessToken, deviceId);
      return NextResponse.json({
        success: true,
        action,
        message: djMessage || "Paused Spotify.",
      } satisfies SpotifyDJResponse);
    }

    if (action === "resume") {
      await playSpotify(spotifyAccessToken, { deviceId });
      return NextResponse.json({
        success: true,
        action,
        message: djMessage || "Resumed playback.",
      } satisfies SpotifyDJResponse);
    }

    if (action === "next") {
      await nextSpotifyTrack(spotifyAccessToken, deviceId);
      return NextResponse.json({
        success: true,
        action,
        message: djMessage || "Skipped to next track.",
      } satisfies SpotifyDJResponse);
    }

    if (action === "previous") {
      await prevSpotifyTrack(spotifyAccessToken, deviceId);
      return NextResponse.json({
        success: true,
        action,
        message: djMessage || "Went back to previous track.",
      } satisfies SpotifyDJResponse);
    }

    if (action === "volume") {
      const vol = Math.min(100, Math.max(0, Number(plan.volume) || 50));
      await setSpotifyVolume(spotifyAccessToken, vol, deviceId);
      return NextResponse.json({
        success: true,
        action,
        message: `Volume set to ${vol}%.`,
      } satisfies SpotifyDJResponse);
    }

    if (action === "shuffle") {
      const shuf = Boolean(plan.shuffle);
      await setSpotifyShuffle(spotifyAccessToken, shuf, deviceId);
      return NextResponse.json({
        success: true,
        action,
        message: shuf ? "Shuffle enabled." : "Shuffle turned off.",
      } satisfies SpotifyDJResponse);
    }

    if (action === "repeat") {
      const rep =
        plan.repeat === "track" || plan.repeat === "context"
          ? plan.repeat
          : "off";
      await setSpotifyRepeat(spotifyAccessToken, rep, deviceId);
      return NextResponse.json({
        success: true,
        action,
        message: `Repeat set to ${rep}.`,
      } satisfies SpotifyDJResponse);
    }

    if (action === "play_playlist" && typeof plan.playlistUri === "string") {
      await playSpotify(spotifyAccessToken, {
        deviceId,
        contextUri: plan.playlistUri,
      });
      return NextResponse.json({
        success: true,
        action,
        message: djMessage || "Playing your playlist.",
      } satisfies SpotifyDJResponse);
    }

    // play_tracks or queue_tracks — PARALLEL Spotify searches (all limit <= 10!) + multi-pass fallback
    const rawQueries = Array.isArray(plan.queries)
      ? Array.from(
          new Set(
            plan.queries
              .map((q) => String(q).trim())
              .filter(Boolean)
              .map((q) => q.replace(/\s+/g, " "))
          )
        ).slice(0, 7)
      : [cleanedFallback];

    const fallbackQuery =
      typeof plan.fallbackQuery === "string" && plan.fallbackQuery.trim()
        ? plan.fallbackQuery.trim()
        : cleanedFallback;

    const isSingleQuery = rawQueries.length === 1;
    // Spotify Dev Mode /v1/search max limit is 10!
    const perQueryLimit = isSingleQuery ? 10 : 5;

    const searchBuckets = await Promise.all(
      rawQueries.map((q) =>
        searchSpotifyTracks(spotifyAccessToken, q, perQueryLimit)
      )
    );

    const resolvedTracks: SpotifyTrack[] = [];
    const seenUris = new Set<string>();
    const seenKeys = new Set<string>();

    const tryAddTrack = (track: SpotifyTrack): boolean => {
      const key = getTrackDedupeKey(track);
      if (seenUris.has(track.uri) || seenKeys.has(key)) return false;
      seenUris.add(track.uri);
      seenKeys.add(key);
      resolvedTracks.push(track);
      return true;
    };

    const wantsOnlyOne =
      action === "queue_tracks" &&
      isSingleQuery &&
      !/\b(some|mix|vibe|songs|tracks|playlist|queue up some|find|more)\b/i.test(
        prompt
      );
    const targetCount = wantsOnlyOne ? 1 : 6;

    if (isSingleQuery) {
      for (const candidate of searchBuckets[0] || []) {
        tryAddTrack(candidate);
        if (resolvedTracks.length >= targetCount) break;
      }
    } else {
      for (const bucket of searchBuckets) {
        for (const candidate of bucket) {
          if (tryAddTrack(candidate)) break;
        }
      }
    }

    // Pass 2 resilience: if we have fewer than targetCount tracks, broaden search using fallbackQuery / cleanedFallback
    if (resolvedTracks.length < Math.min(targetCount, 4)) {
      const fallbackSearches = Array.from(
        new Set([fallbackQuery, cleanedFallback].filter(Boolean))
      );
      const extraBuckets = await Promise.all(
        fallbackSearches.map((fq) =>
          searchSpotifyTracks(spotifyAccessToken, fq, 10)
        )
      );
      for (const bucket of extraBuckets) {
        for (const candidate of bucket) {
          tryAddTrack(candidate);
          if (resolvedTracks.length >= targetCount) break;
        }
        if (resolvedTracks.length >= targetCount) break;
      }
    }

    if (resolvedTracks.length === 0) {
      return NextResponse.json({
        success: false,
        action,
        message: `Couldn't find matching Spotify tracks for "${prompt}". Try reconnecting Spotify if your session expired.`,
        error: "No matching tracks found",
      } satisfies SpotifyDJResponse);
    }

    if (action === "queue_tracks") {
      // Queue tracks one by one so current playback continues seamlessly
      const firstOk = await queueSpotifyTrack(
        spotifyAccessToken,
        resolvedTracks[0].uri,
        deviceId
      );

      if (!firstOk) {
        // No active playback session yet — activate device and start the curated set!
        if (deviceId) {
          await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
        }
        await playSpotify(spotifyAccessToken, {
          deviceId,
          uris: resolvedTracks.map((t) => t.uri),
        });
        return NextResponse.json({
          success: true,
          action: "play_tracks",
          nowPlaying: resolvedTracks[0],
          tracksQueued: resolvedTracks.slice(1),
          message:
            djMessage ||
            `Started "${resolvedTracks[0].name}"${
              resolvedTracks.length > 1
                ? ` and lined up ${resolvedTracks.length - 1} more.`
                : "."
            }`,
        } satisfies SpotifyDJResponse);
      }

      // Queue remaining tracks one by one in order
      for (let i = 1; i < resolvedTracks.length; i++) {
        await queueSpotifyTrack(
          spotifyAccessToken,
          resolvedTracks[i].uri,
          deviceId
        );
      }

      return NextResponse.json({
        success: true,
        action,
        tracksQueued: resolvedTracks,
        message:
          djMessage ||
          (resolvedTracks.length === 1
            ? `Queued "${resolvedTracks[0].name}" by ${resolvedTracks[0].artists.join(", ")}.`
            : `Queued ${resolvedTracks.length} tracks (${resolvedTracks
                .slice(0, 3)
                .map((t) => t.name)
                .join(", ")}${resolvedTracks.length > 3 ? "…" : ""}).`),
      } satisfies SpotifyDJResponse);
    }

    // play_tracks: play all distinct curated tracks in order (track 0 plays immediately, 1..N are Up Next)
    const played = await playSpotify(spotifyAccessToken, {
      deviceId,
      uris: resolvedTracks.map((t) => t.uri),
    });

    if (!played && deviceId) {
      await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
      await playSpotify(spotifyAccessToken, {
        deviceId,
        uris: resolvedTracks.map((t) => t.uri),
      });
    }

    return NextResponse.json({
      success: true,
      action: "play_tracks",
      nowPlaying: resolvedTracks[0],
      tracksQueued: resolvedTracks.slice(1),
      message:
        djMessage ||
        (resolvedTracks.length === 1
          ? `Now playing "${resolvedTracks[0].name}" by ${resolvedTracks[0].artists.join(", ")}.`
          : `Now playing "${resolvedTracks[0].name}" + ${
              resolvedTracks.length - 1
            } up next.`),
    } satisfies SpotifyDJResponse);
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        action: "error",
        message: "Kite DJ hit an error.",
        error: err instanceof Error ? err.message : "Unknown DJ error",
      } satisfies SpotifyDJResponse,
      { status: 500 }
    );
  }
}

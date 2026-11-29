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
        temperature: 0.45,
        maxTokens: 360,
        abortSignal: AbortSignal.timeout(7000),
      });
      return extractJson(res.text || "");
    } catch {
      return null;
    }
  }

  // NVIDIA NIM: prefer ultra-fast non-reasoning 8B model first (~400-800ms), fallback to user's model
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
        temperature: 0.45,
        maxTokens: 360,
        abortSignal: AbortSignal.timeout(6500),
      });
      const parsed = extractJson(res.text || "");
      if (parsed && typeof parsed.action === "string") {
        return parsed;
      }
    } catch {
      // Try next fast candidate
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
      const systemPrompt = `You are Kite DJ, a fast Spotify DJ. Return ONLY valid JSON (no markdown, no explanation).

User playlists:
${playlistListStr}

Schema:
{
  "action": "play_tracks"|"queue_tracks"|"play_playlist"|"pause"|"resume"|"next"|"previous"|"volume"|"shuffle"|"repeat",
  "queries": ["Song Title Artist", ...],
  "playlistUri": "spotify:playlist:...",
  "volume": 50,
  "shuffle": true,
  "repeat": "off"|"track"|"context",
  "djMessage": "Short 1-sentence DJ confirmation"
}

STRICT RULES:
1. "queue ..." / "add ... to queue" -> action "queue_tracks".
2. "play ..." / "put on ..." -> action "play_tracks" (or "play_playlist" if matching a user playlist name).
3. VARIETY IS MANDATORY: For play_tracks or queue_tracks, return 5 to 6 DIFFERENT, real, specific "Song Title Artist" queries. NEVER repeat the same song, remix, or generic query!
4. If the user asks for ONE specific song (e.g. "play Nights by Frank Ocean"):
   - For "queue_tracks": return just that 1 song unless they asked for multiple/vibe.
   - For "play_tracks": put that exact song FIRST, followed by 4-5 different complementary songs with a matching vibe so the Up Next queue has great variety.`;

      plan = await runFastDJLLM({
        aiProvider,
        apiKey: effectiveKey,
        nvidiaModel,
        systemPrompt,
        userPrompt: `DJ request: "${prompt}"`,
      });
    }

    // Fast heuristic fallback if no AI key or LLM timed out
    if (!plan) {
      const wantsQueue = /\b(queue|add to queue|up next)\b/i.test(prompt);
      const cleaned = prompt
        .replace(
          /^(?:please\s+)?(?:play|put on|queue(?:\s+up)?|add|spin|listen to)\s+/i,
          ""
        )
        .replace(/\b(?:to (?:my |the )?queue|on spotify|some|a few|songs? by|music by)\b/gi, "")
        .trim();
      plan = {
        action: wantsQueue ? "queue_tracks" : "play_tracks",
        queries: [cleaned || prompt],
        djMessage: wantsQueue
          ? `Queued "${cleaned || prompt}".`
          : `Playing "${cleaned || prompt}".`,
      };
    }

    const action = String(plan.action || "play_tracks");
    const djMessage =
      typeof plan.djMessage === "string" && plan.djMessage.trim()
        ? plan.djMessage.trim()
        : "Updated Spotify playback.";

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
        message: djMessage,
      } satisfies SpotifyDJResponse);
    }

    // play_tracks or queue_tracks — PARALLEL Spotify searches + strict dedupe
    const rawQueries = Array.isArray(plan.queries)
      ? Array.from(
          new Set(
            plan.queries
              .map((q) => String(q).trim())
              .filter(Boolean)
              .map((q) => q.replace(/\s+/g, " "))
          )
        ).slice(0, 6)
      : [prompt];

    const isSingleQuery = rawQueries.length === 1;
    const searchLimit = isSingleQuery ? 12 : 5;

    const searchBuckets = await Promise.all(
      rawQueries.map((q) =>
        searchSpotifyTracks(spotifyAccessToken, q, searchLimit)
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

    if (isSingleQuery) {
      // Pull up to 6 genuinely distinct tracks (different titles) for variety
      const bucket = searchBuckets[0] || [];
      const wantsOnlyOne =
        action === "queue_tracks" &&
        !/\b(some|mix|vibe|songs|tracks|playlist|queue up some)\b/i.test(prompt);
      const maxCount = wantsOnlyOne ? 1 : 6;
      for (const candidate of bucket) {
        tryAddTrack(candidate);
        if (resolvedTracks.length >= maxCount) break;
      }
    } else {
      for (const bucket of searchBuckets) {
        for (const candidate of bucket) {
          if (tryAddTrack(candidate)) break;
        }
      }
    }

    if (resolvedTracks.length === 0) {
      return NextResponse.json({
        success: false,
        action,
        message: `Couldn't find matching Spotify tracks for "${prompt}".`,
        error: "No matching tracks found",
      } satisfies SpotifyDJResponse);
    }

    if (action === "queue_tracks") {
      // Queue first track and check whether an active playback session exists
      const firstOk = await queueSpotifyTrack(
        spotifyAccessToken,
        resolvedTracks[0].uri,
        deviceId
      );

      if (!firstOk) {
        // No active playback session yet — activate device and start playing the tracks!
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
          message: `Started "${resolvedTracks[0].name}"${
            resolvedTracks.length > 1
              ? ` and queued ${resolvedTracks.length - 1} more.`
              : "."
          }`,
        } satisfies SpotifyDJResponse);
      }

      // Queue remaining tracks in order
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
          resolvedTracks.length === 1
            ? `Queued "${resolvedTracks[0].name}" by ${resolvedTracks[0].artists.join(", ")}.`
            : `Queued ${resolvedTracks.length} tracks (${resolvedTracks
                .slice(0, 3)
                .map((t) => t.name)
                .join(", ")}${resolvedTracks.length > 3 ? "…" : ""}).`,
      } satisfies SpotifyDJResponse);
    }

    // play_tracks: play all distinct resolved tracks in order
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
        resolvedTracks.length === 1
          ? `Now playing "${resolvedTracks[0].name}" by ${resolvedTracks[0].artists.join(", ")}.`
          : `Now playing "${resolvedTracks[0].name}" + ${
              resolvedTracks.length - 1
            } up next.`,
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

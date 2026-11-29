import { NextResponse } from "next/server";
import { generateText } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";
import type { SpotifyDJResponse, SpotifyPlaylist, SpotifyTrack } from "@/types/spotify";
import {
  nextSpotifyTrack,
  pauseSpotify,
  playSpotify,
  prevSpotifyTrack,
  queueSpotifyTrack,
  searchSpotifyTracks,
  setSpotifyRepeat,
  setSpotifyShuffle,
  setSpotifyVolume,
} from "@/utils/spotify/api";

export const maxDuration = 45;

function extractJson(raw: string): Record<string, unknown> | null {
  const cleaned = raw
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
    const envGemini = process.env.GEMINI_API_KEY || "";
    const effectiveKey =
      customApiKey || (aiProvider === "nvidia" ? envNvidia : envGemini);

    const playlistListStr =
      playlists.length > 0
        ? playlists
            .slice(0, 20)
            .map((p) => `- "${p.name}" (uri: ${p.uri})`)
            .join("\n")
        : "(No playlists loaded)";

    let plan: Record<string, unknown> | null = null;

    if (effectiveKey && effectiveKey.length >= 15) {
      const systemPrompt = `You are Kite DJ, an expert hands-free Spotify DJ assistant.
Convert the user's request into a single JSON action plan. Return ONLY valid JSON (no markdown fences, no commentary).

User's Spotify playlists:
${playlistListStr}

Allowed JSON schema:
{
  "action": "play_tracks" | "queue_tracks" | "play_playlist" | "pause" | "resume" | "next" | "previous" | "volume" | "shuffle" | "repeat",
  "queries": ["Exact Song Name Artist", ...], // 1 to 6 real, well-known Spotify search queries when action is play_tracks or queue_tracks
  "playlistUri": "spotify:playlist:...", // when action is play_playlist
  "volume": 50, // 0-100 when action is volume
  "shuffle": true, // boolean when action is shuffle
  "repeat": "off" | "track" | "context", // when action is repeat
  "djMessage": "Short, energetic 1-sentence DJ confirmation (e.g. 'Queued 4 chill Frank Ocean tracks for late-night focus.')"
}

Rules:
- If user says "queue ..." or "add ... to queue", use "queue_tracks" (never interrupt currently playing song!).
- If user says "play ..." or "put on ...", use "play_tracks" (plays first track immediately and queues the rest) OR "play_playlist" if they named one of their playlists.
- If user asks for a vibe/mood (e.g. "late night study lo-fi", "hype gym rap", "chill R&B"), pick 4–6 real, great matching "Song Title Artist" queries!`;

      try {
        let rawText = "";
        if (aiProvider === "nvidia") {
          const nvidia = createOpenAI({
            baseURL: "https://integrate.api.nvidia.com/v1",
            apiKey: effectiveKey,
            compatibility: "compatible",
          });
          const res = await generateText({
            model: nvidia(nvidiaModel),
            system: systemPrompt,
            prompt: `User DJ request: "${prompt}"`,
            temperature: 0.3,
            maxTokens: 600,
          });
          rawText = res.text || "";
        } else {
          const google = createGoogleGenerativeAI({ apiKey: effectiveKey });
          const res = await generateText({
            model: google("gemini-2.0-flash"),
            system: systemPrompt,
            prompt: `User DJ request: "${prompt}"`,
            temperature: 0.3,
            maxTokens: 600,
          });
          rawText = res.text || "";
        }
        plan = extractJson(rawText);
      } catch (err) {
        console.warn("[Kite DJ] LLM planning fallback:", err);
      }
    }

    // Fallback heuristic if no AI key or LLM failed
    if (!plan) {
      const wantsQueue = /\b(queue|add to queue|up next)\b/i.test(prompt);
      const cleaned = prompt
        .replace(
          /^(?:please\s+)?(?:play|put on|queue(?:\s+up)?|add|spin|listen to)\s+/i,
          ""
        )
        .replace(/\b(?:to (?:my |the )?queue|on spotify)\b/gi, "")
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

    // play_tracks or queue_tracks
    const rawQueries = Array.isArray(plan.queries)
      ? plan.queries.map((q) => String(q).trim()).filter(Boolean)
      : [prompt];

    const resolvedTracks: SpotifyTrack[] = [];
    const seenUris = new Set<string>();

    for (const q of rawQueries.slice(0, 6)) {
      const found = await searchSpotifyTracks(spotifyAccessToken, q, 3);
      const pick = found.find((t) => !seenUris.has(t.uri));
      if (pick) {
        seenUris.add(pick.uri);
        resolvedTracks.push(pick);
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
      for (const track of resolvedTracks) {
        await queueSpotifyTrack(spotifyAccessToken, track.uri, deviceId);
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

    // play_tracks: play all resolved tracks in order (starts first immediately)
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
        resolvedTracks.length === 1
          ? `Now playing "${resolvedTracks[0].name}" by ${resolvedTracks[0].artists.join(", ")}.`
          : `Now playing "${resolvedTracks[0].name}" and queued ${
              resolvedTracks.length - 1
            } more.`,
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

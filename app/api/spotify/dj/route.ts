import { NextResponse } from "next/server";
import { generateText, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";
import type {
  SpotifyDJResponse,
  SpotifyPendingTransition,
  SpotifyPlaylist,
  SpotifyTrack,
} from "@/types/spotify";
import {
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  getSpotifyQueue,
  getTrackDedupeKey,
  getUserPlaylists,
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

export const maxDuration = 45;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const prompt = String(body.prompt || "").trim();
    const spotifyAccessToken = String(body.spotifyAccessToken || "").trim();
    const deviceId = body.deviceId ? String(body.deviceId) : null;
    const isCurrentlyPlaying = Boolean(body.isPlaying);
    const currentTrackName = String(body.currentTrackName || "").trim();
    const deferPlayback = Boolean(body.deferPlayback);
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

    if (!effectiveKey || effectiveKey.length < 15) {
      return NextResponse.json(
        {
          success: false,
          action: "error",
          message:
            "Add your AI API key (NVIDIA NIM or Gemini) in Settings to use the Kite DJ agent.",
          error: "Missing AI API key",
        } satisfies SpotifyDJResponse,
        { status: 400 }
      );
    }

    // Track catalog discovered by the agent during this turn so every URI played/queued is real & verified
    const trackCatalog = new Map<string, SpotifyTrack>();
    const registerTracks = (list: SpotifyTrack[]) => {
      for (const t of list) {
        trackCatalog.set(t.uri, t);
      }
    };

    let lastAction = "none";
    let nowPlayingTrack: SpotifyTrack | undefined;
    let pendingTransition: SpotifyPendingTransition | null = null;
    const queuedTracksList: SpotifyTrack[] = [];

    const dedupeUris = (uris: string[]): SpotifyTrack[] => {
      const out: SpotifyTrack[] = [];
      const seenUris = new Set<string>();
      const seenKeys = new Set<string>();
      for (const uri of uris) {
        const track = trackCatalog.get(uri);
        if (!track) continue;
        const key = getTrackDedupeKey(track);
        if (seenUris.has(track.uri) || seenKeys.has(key)) continue;
        seenUris.add(track.uri);
        seenKeys.add(key);
        out.push(track);
      }
      return out;
    };

    const tools = {
      search_spotify_tracks: tool({
        description:
          "Search Spotify for real tracks by artist, song name, or genre/vibe. Always inspect the returned tracks and use their exact `uri` when calling play_tracks or queue_tracks.",
        parameters: z.object({
          query: z
            .string()
            .describe(
              "Spotify search query (e.g. 'John Summit', 'Where You Are John Summit', 'Dom Dolla', 'late night lofi')"
            ),
          limit: z
            .number()
            .min(1)
            .max(10)
            .optional()
            .describe("Number of tracks to return (1-10, default 8)"),
          offset: z
            .number()
            .min(0)
            .max(40)
            .optional()
            .describe("Optional pagination offset to discover deeper tracks"),
        }),
        execute: async ({ query, limit = 8, offset = 0 }) => {
          const results = await searchSpotifyTracks(
            spotifyAccessToken,
            query,
            Math.min(10, Math.max(1, limit)),
            offset
          );
          registerTracks(results);
          return {
            query,
            count: results.length,
            tracks: results.map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              album: t.albumName,
            })),
          };
        },
      }),

      get_my_playlists: tool({
        description:
          "List the user's Spotify playlists with their exact id, name, uri, and trackCount.",
        parameters: z.object({}),
        execute: async () => {
          const pls =
            playlists.length > 0
              ? playlists
              : await getUserPlaylists(spotifyAccessToken, 25);
          return {
            count: pls.length,
            playlists: pls.map((p) => ({
              id: p.id,
              name: p.name,
              uri: p.uri,
              trackCount: p.trackCount,
            })),
          };
        },
      }),

      get_playlist_tracks: tool({
        description:
          "Inspect the actual tracks inside one of the user's playlists by playlist_id.",
        parameters: z.object({
          playlist_id: z
            .string()
            .describe("The playlist ID from the user's playlist list"),
        }),
        execute: async ({ playlist_id }) => {
          const tracks = await getPlaylistTracks(
            spotifyAccessToken,
            playlist_id,
            25
          );
          registerTracks(tracks);
          return {
            count: tracks.length,
            tracks: tracks.slice(0, 20).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      }),

      get_my_liked_and_recent: tool({
        description:
          "Inspect the user's Liked Songs and Recently Played tracks to understand their taste or pick tracks from their library.",
        parameters: z.object({}),
        execute: async () => {
          const [liked, recent] = await Promise.all([
            getLikedTracks(spotifyAccessToken, 15),
            getRecentlyPlayedTracks(spotifyAccessToken, 15),
          ]);
          registerTracks(liked);
          registerTracks(recent);
          return {
            liked: liked.slice(0, 12).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
            recently_played: recent.slice(0, 12).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      }),

      get_current_queue: tool({
        description:
          "Inspect what track is currently playing and what tracks are already in the user's Up Next queue.",
        parameters: z.object({}),
        execute: async () => {
          const q = await getSpotifyQueue(spotifyAccessToken);
          if (q.current) registerTracks([q.current]);
          registerTracks(q.queue);
          return {
            currently_playing: q.current
              ? {
                  uri: q.current.uri,
                  name: q.current.name,
                  artists: q.current.artists.join(", "),
                }
              : null,
            up_next: q.queue.slice(0, 10).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      }),

      play_tracks: tool({
        description:
          "Immediately play a curated list of real Spotify track URIs (first track plays right now, remaining tracks load into Up Next).",
        parameters: z.object({
          track_uris: z
            .array(z.string())
            .min(1)
            .max(10)
            .describe(
              "Array of exact spotify:track:... URIs returned by your search/library tools"
            ),
        }),
        execute: async ({ track_uris }) => {
          const tracks = dedupeUris(track_uris);
          if (tracks.length === 0) {
            return {
              success: false,
              error:
                "None of those URIs were found in your tool results. Call search_spotify_tracks first and use exact URIs from its output.",
            };
          }
          if (deferPlayback) {
            lastAction = "play_tracks";
            nowPlayingTrack = tracks[0];
            queuedTracksList.length = 0;
            queuedTracksList.push(...tracks.slice(1));
            pendingTransition = {
              type: "play_tracks",
              uris: tracks.map((t) => t.uri),
            };
            return {
              success: true,
              deferred_for_dj_intro: true,
              now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
              up_next_count: tracks.length - 1,
            };
          }
          let played = await playSpotify(spotifyAccessToken, {
            deviceId,
            uris: tracks.map((t) => t.uri),
          });
          if (!played && deviceId) {
            await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
            played = await playSpotify(spotifyAccessToken, {
              deviceId,
              uris: tracks.map((t) => t.uri),
            });
          }
          lastAction = "play_tracks";
          nowPlayingTrack = tracks[0];
          queuedTracksList.length = 0;
          queuedTracksList.push(...tracks.slice(1));
          return {
            success: played,
            now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
            up_next_count: tracks.length - 1,
          };
        },
      }),

      queue_tracks: tool({
        description:
          "Add real Spotify track URIs ONE BY ONE to the user's Up Next queue without interrupting the currently playing song. If nothing is playing yet, automatically starts playback with these tracks.",
        parameters: z.object({
          track_uris: z
            .array(z.string())
            .min(1)
            .max(10)
            .describe(
              "Array of exact spotify:track:... URIs returned by your search/library tools"
            ),
        }),
        execute: async ({ track_uris }) => {
          const tracks = dedupeUris(track_uris);
          if (tracks.length === 0) {
            return {
              success: false,
              error:
                "None of those URIs were found in your tool results. Call search_spotify_tracks first and use exact URIs from its output.",
            };
          }
          const firstOk = await queueSpotifyTrack(
            spotifyAccessToken,
            tracks[0].uri,
            deviceId
          );
          if (!firstOk) {
            if (deferPlayback) {
              lastAction = "play_tracks";
              nowPlayingTrack = tracks[0];
              queuedTracksList.length = 0;
              queuedTracksList.push(...tracks.slice(1));
              pendingTransition = {
                type: "play_tracks",
                uris: tracks.map((t) => t.uri),
              };
              return {
                success: true,
                deferred_for_dj_intro: true,
                now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
                queued_count: tracks.length - 1,
              };
            }
            // No active playback session yet — activate device & play the curated set
            if (deviceId) {
              await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
            }
            await playSpotify(spotifyAccessToken, {
              deviceId,
              uris: tracks.map((t) => t.uri),
            });
            lastAction = "play_tracks";
            nowPlayingTrack = tracks[0];
            queuedTracksList.length = 0;
            queuedTracksList.push(...tracks.slice(1));
            return {
              success: true,
              started_playback: true,
              now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
              queued_count: tracks.length - 1,
            };
          }

          let queuedCount = 1;
          for (let i = 1; i < tracks.length; i++) {
            const ok = await queueSpotifyTrack(
              spotifyAccessToken,
              tracks[i].uri,
              deviceId
            );
            if (ok) queuedCount++;
          }
          lastAction = "queue_tracks";
          queuedTracksList.push(...tracks);
          return {
            success: true,
            queued_count: queuedCount,
            tracks: tracks.map((t) => `${t.name} — ${t.artists.join(", ")}`),
          };
        },
      }),

      play_playlist: tool({
        description:
          "Play one of the user's Spotify playlists directly using its exact spotify:playlist:... URI.",
        parameters: z.object({
          playlist_uri: z.string(),
          playlist_name: z.string().optional(),
        }),
        execute: async ({ playlist_uri, playlist_name }) => {
          if (deferPlayback) {
            lastAction = "play_playlist";
            pendingTransition = {
              type: "play_playlist",
              contextUri: playlist_uri,
            };
            return {
              success: true,
              deferred_for_dj_intro: true,
              playlist: playlist_name || playlist_uri,
            };
          }
          let played = await playSpotify(spotifyAccessToken, {
            deviceId,
            contextUri: playlist_uri,
          });
          if (!played && deviceId) {
            await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
            played = await playSpotify(spotifyAccessToken, {
              deviceId,
              contextUri: playlist_uri,
            });
          }
          lastAction = "play_playlist";
          return {
            success: played,
            playlist: playlist_name || playlist_uri,
          };
        },
      }),

      control_playback: tool({
        description:
          "Control Spotify playback: pause, resume, next, previous, volume (0-100), shuffle (boolean), or repeat ('off'|'track'|'context').",
        parameters: z.object({
          action: z.enum([
            "pause",
            "resume",
            "next",
            "previous",
            "volume",
            "shuffle",
            "repeat",
          ]),
          volume: z.number().min(0).max(100).optional(),
          shuffle: z.boolean().optional(),
          repeat: z.enum(["off", "track", "context"]).optional(),
        }),
        execute: async ({ action, volume, shuffle, repeat }) => {
          lastAction = action;
          if (action === "pause") {
            await pauseSpotify(spotifyAccessToken, deviceId);
            return { success: true, action: "pause" };
          }
          if (action === "resume") {
            await playSpotify(spotifyAccessToken, { deviceId });
            return { success: true, action: "resume" };
          }
          if (action === "next") {
            await nextSpotifyTrack(spotifyAccessToken, deviceId);
            return { success: true, action: "next" };
          }
          if (action === "previous") {
            await prevSpotifyTrack(spotifyAccessToken, deviceId);
            return { success: true, action: "previous" };
          }
          if (action === "volume") {
            const v = Math.min(100, Math.max(0, Math.round(volume ?? 50)));
            await setSpotifyVolume(spotifyAccessToken, v, deviceId);
            return { success: true, action: "volume", volume: v };
          }
          if (action === "shuffle") {
            await setSpotifyShuffle(
              spotifyAccessToken,
              Boolean(shuffle),
              deviceId
            );
            return { success: true, action: "shuffle", shuffle: Boolean(shuffle) };
          }
          const rep =
            repeat === "track" || repeat === "context" ? repeat : "off";
          await setSpotifyRepeat(spotifyAccessToken, rep, deviceId);
          return { success: true, action: "repeat", repeat: rep };
        },
      }),
    };

    const playlistContext =
      playlists.length > 0
        ? playlists
            .slice(0, 25)
            .map(
              (p) =>
                `- "${p.name}" (id: ${p.id}, uri: ${p.uri}, ${p.trackCount} tracks)`
            )
            .join("\n")
        : "(Call get_my_playlists if needed)";

    const systemPrompt = `You are Kite DJ — a real, autonomous Spotify DJ agent (like Spotify DJ X, except the user can talk to you and steer the music live).

LIVE SPOTIFY CONTEXT:
- Currently playing: ${currentTrackName || "nothing"} (isPlaying: ${isCurrentlyPlaying})
- User's Spotify Playlists:
${playlistContext}

HOW YOU WORK AS A REAL DJ AGENT:
1. NEVER guess or invent Spotify URIs! ALWAYS use your tools (\`search_spotify_tracks\`, \`get_playlist_tracks\`, \`get_my_liked_and_recent\`) to actually search Spotify and inspect real tracks first.
2. When the user asks for an artist, genre, or vibe (e.g. "find some John Summit", "queue late night house", "put on study beats"):
   - Call \`search_spotify_tracks\` (you can make 1–2 targeted searches, e.g. the artist + a complementary artist in the same lane!).
   - Read the real tracks returned, pick **5 to 6 genuinely different, distinct songs** (NEVER pick duplicate titles or remixes of the same song!).
   - If the user said "queue", "add", or "find some..." while music is already playing, call \`queue_tracks\` so you add them to the Up Next queue without cutting off their current track.
   - If the user said "play", "put on", "switch to", or nothing is playing, call \`play_tracks\` (or \`play_playlist\` if they named one of their playlists!).
3. If the user references one of their playlists (e.g. "play my Gym playlist" or "queue a few songs from my Chill playlist"), use the playlist URI directly with \`play_playlist\` OR inspect its tracks with \`get_playlist_tracks\` and queue the best matches!
4. After executing your tool calls, reply with a concise, energetic 1–2 sentence DJ host confirmation naming the actual tracks/playlist you put on.`;

    let finalMessage = "";
    let succeeded = false;
    let lastErr: unknown = null;

    if (aiProvider === "gemini") {
      try {
        const google = createGoogleGenerativeAI({ apiKey: effectiveKey });
        const res = await generateText({
          model: google("gemini-2.0-flash"),
          system: systemPrompt,
          prompt,
          tools,
          maxSteps: 6,
          temperature: 0.4,
          maxTokens: 500,
          abortSignal: AbortSignal.timeout(25000),
        });
        finalMessage = (res.text || "").trim();
        succeeded = true;
      } catch (err) {
        lastErr = err;
      }
    } else {
      const nvidia = createOpenAI({
        baseURL: "https://integrate.api.nvidia.com/v1",
        apiKey: effectiveKey,
        compatibility: "compatible",
      });
      const candidates = [
        "nvidia/nemotron-3.5-lightning-30b-a3b",
        "meta/llama-3.3-70b-instruct",
        nvidiaModel || DEFAULT_NVIDIA_MODEL,
      ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

      for (const modelId of candidates) {
        try {
          const res = await generateText({
            model: nvidia(modelId),
            system: systemPrompt,
            prompt,
            tools,
            maxSteps: 6,
            temperature: 0.4,
            maxTokens: 500,
            abortSignal: AbortSignal.timeout(25000),
          });
          finalMessage = (res.text || "")
            .replace(/<think>[\s\S]*?<\/think>/gi, "")
            .trim();
          succeeded = true;
          break;
        } catch (err) {
          lastErr = err;
        }
      }
    }

    if (!succeeded) {
      return NextResponse.json(
        {
          success: false,
          action: "error",
          message: "Kite DJ agent couldn't reach your AI model.",
          error: lastErr instanceof Error ? lastErr.message : "AI call failed",
        } satisfies SpotifyDJResponse,
        { status: 500 }
      );
    }

    const fallbackSummary =
      nowPlayingTrack
        ? `Now playing "${nowPlayingTrack.name}" by ${nowPlayingTrack.artists.join(", ")}${
            queuedTracksList.length > 0
              ? ` + ${queuedTracksList.length} in Up Next.`
              : "."
          }`
        : queuedTracksList.length > 0
        ? `Queued ${queuedTracksList.length} tracks (${queuedTracksList
            .slice(0, 3)
            .map((t) => t.name)
            .join(", ")}${queuedTracksList.length > 3 ? "…" : ""}).`
        : "Updated Spotify playback.";

    return NextResponse.json({
      success: true,
      action: lastAction,
      nowPlaying: nowPlayingTrack,
      tracksQueued: queuedTracksList.length > 0 ? queuedTracksList : undefined,
      pendingTransition,
      message: finalMessage || fallbackSummary,
    } satisfies SpotifyDJResponse);
  } catch (err: unknown) {
    return NextResponse.json(
      {
        success: false,
        action: "error",
        message: "Kite DJ agent hit an error.",
        error: err instanceof Error ? err.message : "Unknown DJ error",
      } satisfies SpotifyDJResponse,
      { status: 500 }
    );
  }
}

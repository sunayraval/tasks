import { NextResponse } from "next/server";
import { generateText, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";
import type {
  SpotifyDJResponse,
  SpotifyDJTurn,
  SpotifyPendingTransition,
  SpotifyPlaylist,
  SpotifyTrack,
} from "@/types/spotify";
import {
  createSpotifyPlaylistWithTracks,
  getAlbumTracks,
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  getSpotifyQueue,
  getTrackDedupeKey,
  getUserPlaylists,
  getUserTopArtists,
  getUserTopTracks,
  nextSpotifyTrack,
  pauseSpotify,
  playSpotify,
  prevSpotifyTrack,
  queueSpotifyTrack,
  saveSpotifyTrack,
  searchSpotifyAlbums,
  searchSpotifyTracks,
  setSpotifyRepeat,
  setSpotifyShuffle,
  setSpotifyVolume,
  transferSpotifyPlayback,
} from "@/utils/spotify/api";

export const maxDuration = 45;

function tightenDJTransitionLine(raw: string): string {
  const clean = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/[*_`~#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  // Keep only the first 1-2 short sentences (max ~125 chars) for a crisp radio transition
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = sentences[0] || clean;
  if (out.length < 55 && sentences[1] && out.length + sentences[1].length <= 125) {
    out = `${out} ${sentences[1]}`;
  }
  return out.length > 135 ? `${out.slice(0, 132).trim()}…` : out;
}

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const prompt = String(body.prompt || "").trim();
    const spotifyAccessToken = String(body.spotifyAccessToken || "").trim();
    const deviceId = body.deviceId ? String(body.deviceId) : null;
    const isCurrentlyPlaying = Boolean(body.isPlaying);
    const currentTrackName = String(body.currentTrackName || "").trim();
    const currentTrackId = String(body.currentTrackId || "").trim();
    const deferPlayback = Boolean(body.deferPlayback);
    const playlists: SpotifyPlaylist[] = Array.isArray(body.playlists)
      ? body.playlists
      : [];
    const history: SpotifyDJTurn[] = Array.isArray(body.history)
      ? body.history.slice(-6)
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
            "Add your AI API key (NVIDIA NIM or Gemini) in Settings to use Kite DJ.",
          error: "Missing AI API key",
        } satisfies SpotifyDJResponse,
        { status: 400 }
      );
    }

    // Verified track catalog discovered by the agent during this turn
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
          "Search Spotify for real tracks by artist, song name, or vibe/genre. Returns up to 10 tracks with exact URIs.",
        parameters: z.object({
          query: z
            .string()
            .describe("Search query, e.g. 'John Summit', 'Where You Are', 'Dom Dolla'"),
          limit: z.number().min(1).max(10).optional(),
          offset: z.number().min(0).max(40).optional(),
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

      search_spotify_albums: tool({
        description:
          "Search Spotify for albums by name or artist so you can play a full album or inspect its tracklist.",
        parameters: z.object({
          query: z.string().describe("Album or artist query, e.g. 'Blonde Frank Ocean'"),
          limit: z.number().min(1).max(10).optional(),
        }),
        execute: async ({ query, limit = 6 }) => {
          const albums = await searchSpotifyAlbums(spotifyAccessToken, query, limit);
          return {
            count: albums.length,
            albums: albums.map((a) => ({
              id: a.id,
              uri: a.uri,
              name: a.name,
              artists: a.artists.join(", "),
              releaseDate: a.releaseDate,
            })),
          };
        },
      }),

      get_album_tracks: tool({
        description: "Inspect the tracklist of a specific Spotify album by album_id.",
        parameters: z.object({
          album_id: z.string(),
        }),
        execute: async ({ album_id }) => {
          const tracks = await getAlbumTracks(spotifyAccessToken, album_id);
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

      get_my_top_taste: tool({
        description:
          "Inspect the user's real Spotify Top Artists and Top Tracks to match their personal music taste.",
        parameters: z.object({
          time_range: z
            .enum(["short_term", "medium_term", "long_term"])
            .optional()
            .describe("short_term = last 4 weeks, medium_term = 6 months, long_term = all time"),
        }),
        execute: async ({ time_range = "short_term" }) => {
          const [topTracks, topArtists] = await Promise.all([
            getUserTopTracks(spotifyAccessToken, 12, time_range),
            getUserTopArtists(spotifyAccessToken, 10, time_range),
          ]);
          registerTracks(topTracks);
          return {
            top_artists: topArtists.map((a) => ({
              name: a.name,
              genres: a.genres.slice(0, 3),
            })),
            top_tracks: topTracks.map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      }),

      get_my_playlists: tool({
        description: "List the user's Spotify playlists (id, name, uri, trackCount).",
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
        description: "Read the tracks inside one of the user's playlists by playlist_id.",
        parameters: z.object({
          playlist_id: z.string(),
        }),
        execute: async ({ playlist_id }) => {
          const tracks = await getPlaylistTracks(spotifyAccessToken, playlist_id, 25);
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
        description: "Inspect the user's Liked Songs and Recently Played tracks.",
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
        description: "Inspect what is currently playing and what is in Up Next.",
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
          "Play a curated list of real Spotify track URIs (first track plays right now, rest load into Up Next).",
        parameters: z.object({
          track_uris: z.array(z.string()).min(1).max(10),
        }),
        execute: async ({ track_uris }) => {
          const tracks = dedupeUris(track_uris);
          if (tracks.length === 0) {
            return {
              success: false,
              error: "Use exact spotify:track:... URIs returned by your tools.",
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
          "Add real Spotify track URIs one by one to Up Next without interrupting the current song.",
        parameters: z.object({
          track_uris: z.array(z.string()).min(1).max(10),
        }),
        execute: async ({ track_uris }) => {
          const tracks = dedupeUris(track_uris);
          if (tracks.length === 0) {
            return {
              success: false,
              error: "Use exact spotify:track:... URIs returned by your tools.",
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
          };
        },
      }),

      play_playlist_or_album: tool({
        description:
          "Play one of the user's Spotify playlists or an album directly by its exact spotify:playlist:... or spotify:album:... URI.",
        parameters: z.object({
          context_uri: z.string(),
          title: z.string().optional(),
        }),
        execute: async ({ context_uri, title }) => {
          if (deferPlayback) {
            lastAction = "play_playlist";
            pendingTransition = {
              type: "play_playlist",
              contextUri: context_uri,
            };
            return {
              success: true,
              deferred_for_dj_intro: true,
              title: title || context_uri,
            };
          }
          let played = await playSpotify(spotifyAccessToken, {
            deviceId,
            contextUri: context_uri,
          });
          if (!played && deviceId) {
            await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
            played = await playSpotify(spotifyAccessToken, {
              deviceId,
              contextUri: context_uri,
            });
          }
          lastAction = "play_playlist";
          return { success: played, title: title || context_uri };
        },
      }),

      save_current_track: tool({
        description: "Like / save the currently playing track to the user's Liked Songs.",
        parameters: z.object({}),
        execute: async () => {
          if (!currentTrackId) {
            return { success: false, error: "No track is currently playing." };
          }
          const ok = await saveSpotifyTrack(spotifyAccessToken, currentTrackId);
          lastAction = "like";
          return {
            success: ok,
            track: currentTrackName || currentTrackId,
            note: ok ? "Saved to Liked Songs." : "Reconnect Spotify to grant Like permission.",
          };
        },
      }),

      create_playlist_from_tracks: tool({
        description:
          "Create a real private Spotify playlist in the user's account from curated track URIs (or current queue).",
        parameters: z.object({
          name: z.string().describe("Playlist title, e.g. 'Midnight House Mix'"),
          description: z.string().optional(),
          track_uris: z.array(z.string()).min(1).max(30),
        }),
        execute: async ({ name, description = "Curated by Kite DJ", track_uris }) => {
          const valid = track_uris.filter((u) => u.startsWith("spotify:track:"));
          if (valid.length === 0) {
            return { success: false, error: "No valid track URIs provided." };
          }
          const res = await createSpotifyPlaylistWithTracks(
            spotifyAccessToken,
            name,
            description,
            valid
          );
          lastAction = "create_playlist";
          return res.ok
            ? { success: true, playlist_name: res.name, track_count: valid.length }
            : {
                success: false,
                error: "Could not create playlist. Reconnect Spotify to grant playlist permission.",
              };
        },
      }),

      control_playback: tool({
        description:
          "Control playback: pause, resume, next, previous, volume (0-100), shuffle, or repeat.",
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
            return { success: true };
          }
          if (action === "resume") {
            await playSpotify(spotifyAccessToken, { deviceId });
            return { success: true };
          }
          if (action === "next") {
            await nextSpotifyTrack(spotifyAccessToken, deviceId);
            return { success: true };
          }
          if (action === "previous") {
            await prevSpotifyTrack(spotifyAccessToken, deviceId);
            return { success: true };
          }
          if (action === "volume") {
            const v = Math.min(100, Math.max(0, Math.round(volume ?? 50)));
            await setSpotifyVolume(spotifyAccessToken, v, deviceId);
            return { success: true, volume: v };
          }
          if (action === "shuffle") {
            await setSpotifyShuffle(spotifyAccessToken, Boolean(shuffle), deviceId);
            return { success: true };
          }
          const rep = repeat === "track" || repeat === "context" ? repeat : "off";
          await setSpotifyRepeat(spotifyAccessToken, rep, deviceId);
          return { success: true };
        },
      }),
    };

    const playlistContext =
      playlists.length > 0
        ? playlists
            .slice(0, 25)
            .map((p) => `- "${p.name}" (id: ${p.id}, uri: ${p.uri}, ${p.trackCount} tracks)`)
            .join("\n")
        : "(Call get_my_playlists if needed)";

    const historyContext =
      history.length > 0
        ? `\nRECENT DJ CONVERSATION:\n${history
            .map((h) => `${h.role === "user" ? "Listener" : "Kite DJ"}: ${h.text}`)
            .join("\n")}`
        : "";

    const systemPrompt = `You are Kite DJ — an elite, conversational Spotify DJ agent with full control over the listener's Spotify.

LIVE CONTEXT:
- Now Playing: ${currentTrackName || "nothing"} (isPlaying: ${isCurrentlyPlaying})
- User Playlists:
${playlistContext}${historyContext}

RULES:
1. ALWAYS use your tools (\`search_spotify_tracks\`, \`search_spotify_albums\`, \`get_my_top_taste\`, \`get_playlist_tracks\`, \`get_my_liked_and_recent\`, \`get_current_queue\`) to inspect real Spotify tracks before playing or queuing. NEVER invent URIs.
2. Pick **5–6 genuinely distinct songs** (no duplicate titles/remixes) for vibes or artist requests. Blend complementary artists when appropriate.
3. If user says "queue", "add", or "find some..." while music is playing -> use \`queue_tracks\`. If user says "play", "put on", "switch to", or nothing is playing -> use \`play_tracks\` or \`play_playlist_or_album\`.
4. **ULTRA-SHORT SPOKEN TRANSITION (CRITICAL!)**:
   - Your final reply is spoken aloud as a live radio DJ transition BEFORE the next track drops!
   - Keep it to **ONE punchy sentence, 8–15 words MAX**!
   - NO filler ("Sure!", "I've found...", "Here are..."), NO bullet lists, NO markdown.
   - Good examples:
     * "Dropping into John Summit — Where You Are, with Shiver up next."
     * "Lined up five late-night house tracks in your queue."
     * "Switching over to your Gym playlist."
     * "Saved that one to your Liked Songs."`;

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
          maxTokens: 320,
          abortSignal: AbortSignal.timeout(25000),
        });
        finalMessage = tightenDJTransitionLine(res.text || "");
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
            maxTokens: 320,
            abortSignal: AbortSignal.timeout(25000),
          });
          finalMessage = tightenDJTransitionLine(res.text || "");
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
          message: "Kite DJ couldn't reach your AI model.",
          error: lastErr instanceof Error ? lastErr.message : "AI call failed",
        } satisfies SpotifyDJResponse,
        { status: 500 }
      );
    }

    const fallbackSummary =
      nowPlayingTrack
        ? `Dropping into ${nowPlayingTrack.name} by ${nowPlayingTrack.artists[0] || "Spotify"}.`
        : queuedTracksList.length > 0
        ? `Queued ${queuedTracksList.length} tracks up next.`
        : "Done.";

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
        message: "Kite DJ hit an error.",
        error: err instanceof Error ? err.message : "Unknown DJ error",
      } satisfies SpotifyDJResponse,
      { status: 500 }
    );
  }
}

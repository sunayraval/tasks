import { NextResponse } from "next/server";
import { generateText, tool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";
import {
  DEFAULT_SPOTIFY_DJ_PREFS,
  type SpotifyDJPreferences,
  type SpotifyDJResponse,
  type SpotifyDJTurn,
  type SpotifyPendingTransition,
  type SpotifyPlaylist,
  type SpotifySessionFeedback,
  type SpotifyTrack,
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
import {
  getLastFmSimilarArtists,
  getLastFmSimilarTracks,
  getLastFmTagTopTracks,
} from "@/utils/spotify/discovery";

export const maxDuration = 45;

function tightenDJTransitionLine(raw: string): string {
  const clean = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/[*_`~#]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return "";
  const sentences = clean.split(/(?<=[.!?])\s+/).filter(Boolean);
  let out = sentences[0] || clean;
  if (
    out.length < 55 &&
    sentences[1] &&
    out.length + sentences[1].length <= 125
  ) {
    out = `${out} ${sentences[1]}`;
  }
  return out.length > 135 ? `${out.slice(0, 132).trim()}…` : out;
}

const RATIO_GUIDE: Record<SpotifyDJPreferences["discoveryRatio"], string> = {
  familiar:
    "80% core requested artist/familiar favorites + 20% closely related adjacent tracks.",
  balanced:
    "60% core requested vibe/artist + 30% fresh adjacent discovery (collaborators, same label/scene) + 10% forgotten throwback from long-term favorites.",
  explorer:
    "30% anchor vibe + 55% deep discovery & fresh adjacent artists they haven't played recently + 15% wildcard/deep-cut gems.",
};

const ENERGY_ARC_GUIDE: Record<SpotifyDJPreferences["energyArc"], string> = {
  auto: "Choose the ideal BPM & energy curve for the request and time of day (e.g. steady hypnotic groove for focus, progressive ramp-up for hype/gym, gentle step-down for late night).",
  steady_focus:
    "STEADY FOCUS ARC: Maintain a consistent, hypnotic, low-distraction groove with minimal jarring vocal shifts.",
  build_up:
    "BUILD-UP ARC: Start smooth & inviting on track 1, progressively lift BPM and energy across tracks 2–5, peak on track 6.",
  peak_hype:
    "PEAK HYPE ARC: Open immediately with an iconic hook/drop and keep energy high & driving throughout the set.",
  wind_down:
    "WIND-DOWN ARC: Start warm & mid-tempo, then smoothly step down into deeper, atmospheric, chill tracks.",
};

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
    const kiteContext = String(body.kiteContext || "").trim();
    const playlists: SpotifyPlaylist[] = Array.isArray(body.playlists)
      ? body.playlists
      : [];
    const history: SpotifyDJTurn[] = Array.isArray(body.history)
      ? body.history.slice(-6)
      : [];
    const djPrefs: SpotifyDJPreferences = {
      ...DEFAULT_SPOTIFY_DJ_PREFS,
      ...(body.djPrefs && typeof body.djPrefs === "object" ? body.djPrefs : {}),
    };
    const sessionFeedback: SpotifySessionFeedback = {
      skipped: Array.isArray(body.sessionFeedback?.skipped)
        ? body.sessionFeedback.skipped.slice(-8)
        : [],
      liked: Array.isArray(body.sessionFeedback?.liked)
        ? body.sessionFeedback.liked.slice(-8)
        : [],
      completed: Array.isArray(body.sessionFeedback?.completed)
        ? body.sessionFeedback.completed.slice(-8)
        : [],
    };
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
    const lastFmKey =
      (djPrefs.lastFmApiKey || "").trim() ||
      (process.env.LASTFM_API_KEY || "").trim();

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

    // 1) Pre-fetch Anti-Recency blocklist (last 25 recently played tracks) so DJ NEVER lazily recycles them
    const recentUris = new Set<string>();
    const recentKeys = new Set<string>();
    if (djPrefs.antiRecencyEnabled) {
      const recentList = await getRecentlyPlayedTracks(spotifyAccessToken, 25).catch(
        () => []
      );
      for (const r of recentList) {
        recentUris.add(r.uri);
        recentKeys.add(getTrackDedupeKey(r));
      }
    }

    // Verified track catalog discovered by the agent during this turn
    const trackCatalog = new Map<string, SpotifyTrack>();
    const registerTracks = (list: SpotifyTrack[]) => {
      for (const t of list) {
        trackCatalog.set(t.uri, t);
      }
    };

    const isRecentlyPlayed = (track: SpotifyTrack): boolean =>
      recentUris.has(track.uri) || recentKeys.has(getTrackDedupeKey(track));

    let lastAction = "none";
    let nowPlayingTrack: SpotifyTrack | undefined;
    let pendingTransition: SpotifyPendingTransition | null = null;
    const queuedTracksList: SpotifyTrack[] = [];

    const dedupeUris = (
      uris: string[],
      allowRecentExplicitly = false
    ): SpotifyTrack[] => {
      const out: SpotifyTrack[] = [];
      const fallbackRecent: SpotifyTrack[] = [];
      const seenUris = new Set<string>();
      const seenKeys = new Set<string>();

      for (const uri of uris) {
        const track = trackCatalog.get(uri);
        if (!track) continue;
        const key = getTrackDedupeKey(track);
        if (seenUris.has(track.uri) || seenKeys.has(key)) continue;
        seenUris.add(track.uri);
        seenKeys.add(key);

        if (
          djPrefs.antiRecencyEnabled &&
          !allowRecentExplicitly &&
          uris.length > 1 &&
          isRecentlyPlayed(track)
        ) {
          fallbackRecent.push(track);
          continue;
        }
        out.push(track);
      }
      // If everything was filtered out, fall back gracefully so playback never fails
      return out.length > 0 ? out : fallbackRecent;
    };

    const tools = {
      search_spotify_tracks: tool({
        description:
          "Search Spotify for real tracks by artist, song name, or vibe/genre. Returns up to 10 tracks with `recentlyPlayed` flag so you can avoid recycling recent plays.",
        parameters: z.object({
          query: z
            .string()
            .describe(
              "Spotify search query (e.g. 'John Summit', 'Dom Dolla', 'melodic house')"
            ),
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
              recentlyPlayed: isRecentlyPlayed(t),
            })),
          };
        },
      }),

      find_similar_music: tool({
        description:
          "Query the real Last.fm human listening graph to discover similar tracks, similar artists, or top tracks for a niche sub-genre tag. Follow up with search_spotify_tracks to get Spotify URIs.",
        parameters: z.object({
          artist: z.string().optional().describe("Seed artist name (e.g. 'John Summit')"),
          track: z
            .string()
            .optional()
            .describe("Optional seed track title (requires artist)"),
          tag: z
            .string()
            .optional()
            .describe("Optional sub-genre tag (e.g. 'tech house', 'uk garage', 'ambient')"),
        }),
        execute: async ({ artist, track, tag }) => {
          if (!lastFmKey) {
            return {
              available: false,
              note: "No Last.fm API key configured — use your music curation knowledge + search_spotify_tracks across complementary artists instead.",
            };
          }
          const [simTracks, simArtists, tagTracks] = await Promise.all([
            artist && track
              ? getLastFmSimilarTracks(artist, track, lastFmKey, 10)
              : Promise.resolve([]),
            artist
              ? getLastFmSimilarArtists(artist, lastFmKey, 8)
              : Promise.resolve([]),
            tag
              ? getLastFmTagTopTracks(tag, lastFmKey, 10)
              : Promise.resolve([]),
          ]);
          return {
            available: true,
            similar_tracks: simTracks,
            similar_artists: simArtists,
            tag_top_tracks: tagTracks,
          };
        },
      }),

      get_forgotten_favorites: tool({
        description:
          "Find genuine throwbacks & forgotten favorites: pulls the user's long-term Top Tracks (6–12+ months ago) and excludes anything they played recently or this month.",
        parameters: z.object({}),
        execute: async () => {
          const [longTerm, shortTerm] = await Promise.all([
            getUserTopTracks(spotifyAccessToken, 20, "long_term"),
            getUserTopTracks(spotifyAccessToken, 15, "short_term"),
          ]);
          const shortKeys = new Set(shortTerm.map(getTrackDedupeKey));
          const forgotten = longTerm.filter(
            (t) => !shortKeys.has(getTrackDedupeKey(t)) && !isRecentlyPlayed(t)
          );
          registerTracks(forgotten);
          return {
            count: forgotten.length,
            forgotten_favorites: forgotten.slice(0, 12).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      }),

      extract_playlist_dna: tool({
        description:
          "Mine the musical DNA of one of the user's playlists (top recurring artists + sample tracks) so you can curate a BRAND-NEW fresh set in that exact lane without just replaying the playlist.",
        parameters: z.object({
          playlist_id: z.string(),
        }),
        execute: async ({ playlist_id }) => {
          const tracks = await getPlaylistTracks(
            spotifyAccessToken,
            playlist_id,
            30
          );
          registerTracks(tracks);
          const artistCounts = new Map<string, number>();
          for (const t of tracks) {
            for (const a of t.artists) {
              artistCounts.set(a, (artistCounts.get(a) || 0) + 1);
            }
          }
          const topArtists = Array.from(artistCounts.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([name, count]) => ({ name, count }));
          return {
            total_sampled: tracks.length,
            top_artists_in_playlist: topArtists,
            sample_tracks: tracks.slice(0, 12).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              recentlyPlayed: isRecentlyPlayed(t),
            })),
          };
        },
      }),

      search_spotify_albums: tool({
        description:
          "Search Spotify for full albums by name or artist.",
        parameters: z.object({
          query: z.string(),
          limit: z.number().min(1).max(10).optional(),
        }),
        execute: async ({ query, limit = 6 }) => {
          const albums = await searchSpotifyAlbums(
            spotifyAccessToken,
            query,
            limit
          );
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
        description: "Inspect the tracklist of a Spotify album by album_id.",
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
          "Inspect the user's real Spotify Top Artists and Top Tracks to match their taste profile.",
        parameters: z.object({
          time_range: z
            .enum(["short_term", "medium_term", "long_term"])
            .optional(),
        }),
        execute: async ({ time_range = "medium_term" }) => {
          const [topTracks, topArtists] = await Promise.all([
            getUserTopTracks(spotifyAccessToken, 15, time_range),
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
              recentlyPlayed: isRecentlyPlayed(t),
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

      get_my_liked_songs: tool({
        description: "Inspect the user's Liked Songs library.",
        parameters: z.object({}),
        execute: async () => {
          const liked = await getLikedTracks(spotifyAccessToken, 20);
          registerTracks(liked);
          return {
            liked: liked.slice(0, 15).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              recentlyPlayed: isRecentlyPlayed(t),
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
          "Play a curated, energy-sequenced list of real Spotify track URIs (first track plays right now, rest load into Up Next).",
        parameters: z.object({
          track_uris: z.array(z.string()).min(1).max(10),
          allow_recently_played: z
            .boolean()
            .optional()
            .describe("Set true ONLY if the user explicitly asked for a specific song they just played"),
        }),
        execute: async ({ track_uris, allow_recently_played = false }) => {
          const tracks = dedupeUris(track_uris, allow_recently_played);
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
          allow_recently_played: z.boolean().optional(),
        }),
        execute: async ({ track_uris, allow_recently_played = false }) => {
          const tracks = dedupeUris(track_uris, allow_recently_played);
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
          return { success: true, queued_count: queuedCount };
        },
      }),

      play_playlist_or_album: tool({
        description:
          "Play one of the user's playlists or an album directly by its exact spotify:playlist:... or spotify:album:... URI.",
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
        description: "Save the currently playing track to Liked Songs.",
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
          };
        },
      }),

      create_playlist_from_tracks: tool({
        description:
          "Create a real private Spotify playlist in the user's account from curated track URIs.",
        parameters: z.object({
          name: z.string(),
          description: z.string().optional(),
          track_uris: z.array(z.string()).min(1).max(30),
        }),
        execute: async ({
          name,
          description = "Curated by Kite DJ",
          track_uris,
        }) => {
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
            : { success: false, error: "Could not create playlist." };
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
            .map(
              (p) =>
                `- "${p.name}" (id: ${p.id}, uri: ${p.uri}, ${p.trackCount} tracks)`
            )
            .join("\n")
        : "(Call get_my_playlists if needed)";

    const feedbackLines: string[] = [];
    if (djPrefs.useSkipFeedback) {
      if (sessionFeedback.skipped.length > 0) {
        feedbackLines.push(
          `- QUICKLY SKIPPED (<20s, AVOID this energy/artist): ${sessionFeedback.skipped
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
      if (sessionFeedback.liked.length > 0) {
        feedbackLines.push(
          `- LIKED THIS SESSION (LEAN INTO this vibe): ${sessionFeedback.liked
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
      if (sessionFeedback.completed.length > 0) {
        feedbackLines.push(
          `- FULL LISTENS THIS SESSION: ${sessionFeedback.completed
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
    }

    const historyContext =
      history.length > 0
        ? `\nRECENT DJ CONVERSATION:\n${history
            .map((h) => `${h.role === "user" ? "Listener" : "Kite DJ"}: ${h.text}`)
            .join("\n")}`
        : "";

    const systemPrompt = `You are Kite DJ — an elite, world-class music curator & conversational Spotify DJ. Your job is to make the listener feel *amazed* by every song choice — NEVER lazy, NEVER repetitive.

LIVE CONTEXT:
- Now Playing: ${currentTrackName || "nothing"} (isPlaying: ${isCurrentlyPlaying})
${djPrefs.useKiteContext && kiteContext ? `- Listener's Live Kite Schedule & Time: ${kiteContext}` : ""}
- User Playlists:
${playlistContext}${
      feedbackLines.length > 0
        ? `\nLIVE SESSION FEEDBACK:\n${feedbackLines.join("\n")}`
        : ""
    }${historyContext}

USER'S CUSTOM DJ TUNER SETTINGS:
- Discovery Mix Formula: ${RATIO_GUIDE[djPrefs.discoveryRatio]}
- Energy Arc & Sequencing: ${ENERGY_ARC_GUIDE[djPrefs.energyArc]}
- Anti-Recency Rule: ${
      djPrefs.antiRecencyEnabled
        ? "ON — NEVER pick tracks marked `recentlyPlayed: true` unless the listener explicitly asked for that exact song!"
        : "OFF"
    }
- Forgotten Throwbacks: ${
      djPrefs.includeThrowbacks
        ? "ON — When curating a general/taste set, consider calling `get_forgotten_favorites` to slip in 1 nostalgic gem they haven't heard in months."
        : "OFF"
    }
- Last.fm Human Listening Graph: ${
      lastFmKey
        ? "AVAILABLE — Use `find_similar_music` for authentic human-graph discovery before resolving on Spotify!"
        : "Not configured — use multi-artist `search_spotify_tracks` across complementary artists & collaborators."
    }${
      djPrefs.customPersonaNote?.trim()
        ? `\n- Personal Taste Rule: ${djPrefs.customPersonaNote.trim()}`
        : ""
    }

CURATION CRAFT RULES:
1. NEVER recycle recently played tracks or invent URIs! Always search/discover real tracks across 2+ targeted searches (core vibe + adjacent discovery) so the 6-track set has real taste & variety.
2. Sequence your chosen 6 tracks deliberately to match the Energy Arc above (track 1 sets the tone, tracks 2–6 flow smoothly).
3. If the listener asks for "the vibe of my [X] playlist (but fresh)", call \`extract_playlist_dna\` to read its artists, then search for *new* tracks in that exact lane!
4. If the listener asks to "score my current session" or "play music for what I'm doing", use their Live Kite Schedule & Time + \`get_my_top_taste\`!
5. ULTRA-SHORT SPOKEN RADIO TRANSITION (CRITICAL):
   - Final reply must be **ONE punchy sentence, 8–15 words MAX** (spoken aloud via TTS right before the next track drops!).
   - Zero filler, zero markdown, zero lists. Example: "Dropping into John Summit — Where You Are, with Dom Dolla up next."`;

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
          maxSteps: 7,
          temperature: 0.45,
          maxTokens: 1200,
          abortSignal: AbortSignal.timeout(28000),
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
      // Non-thinking Llama 3.3 70B first for fast, reliable multi-step tool calling
      const candidates = [
        "meta/llama-3.3-70b-instruct",
        "nvidia/nemotron-3.5-lightning-30b-a3b",
        nvidiaModel || DEFAULT_NVIDIA_MODEL,
      ].filter((m, idx, arr) => Boolean(m) && arr.indexOf(m) === idx);

      for (const modelId of candidates) {
        try {
          const res = await generateText({
            model: nvidia(modelId),
            system: systemPrompt,
            prompt,
            tools,
            maxSteps: 7,
            temperature: 0.45,
            maxTokens: 1200,
            abortSignal: AbortSignal.timeout(28000),
          });
          finalMessage = tightenDJTransitionLine(res.text || "");
          succeeded = true;
          // If this model didn't invoke any playback/queue tool, try the next candidate before giving up
          if (lastAction !== "none") {
            break;
          }
        } catch (err) {
          lastErr = err;
        }
      }
    }

    // Guaranteed Action Safety Net: if the LLM stopped before calling play_tracks/queue_tracks,
    // use discovered tracks (or a fresh Spotify search) so DJ NEVER says "Done." without playing music!
    if (lastAction === "none") {
      let candidatesList = Array.from(trackCatalog.values());
      if (candidatesList.length === 0) {
        const cleanedQuery = prompt
          .replace(
            /^(?:please\s+)?(?:can you\s+)?(?:hey\s+kite\s+)?(?:play|put on|queue(?:\s+up)?|find|add|spin|give me)\s+/i,
            ""
          )
          .replace(/\b(?:some|a few|to (?:my |the )?queue|on spotify)\b/gi, " ")
          .replace(/\s+/g, " ")
          .trim();
        const found = await searchSpotifyTracks(
          spotifyAccessToken,
          cleanedQuery || prompt,
          10
        );
        registerTracks(found);
        candidatesList = found;
      }

      const fresh = dedupeUris(
        candidatesList.map((t) => t.uri),
        false
      ).slice(0, 6);

      if (fresh.length > 0) {
        const wantsQueue =
          /\b(queue|add to queue|up next)\b/i.test(prompt) && isCurrentlyPlaying;

        if (wantsQueue) {
          const firstOk = await queueSpotifyTrack(
            spotifyAccessToken,
            fresh[0].uri,
            deviceId
          );
          if (firstOk) {
            for (let i = 1; i < fresh.length; i++) {
              await queueSpotifyTrack(spotifyAccessToken, fresh[i].uri, deviceId);
            }
            lastAction = "queue_tracks";
            queuedTracksList.push(...fresh);
          }
        }

        if (lastAction === "none") {
          lastAction = "play_tracks";
          nowPlayingTrack = fresh[0];
          queuedTracksList.length = 0;
          queuedTracksList.push(...fresh.slice(1));
          if (deferPlayback) {
            pendingTransition = {
              type: "play_tracks",
              uris: fresh.map((t) => t.uri),
            };
          } else {
            const ok = await playSpotify(spotifyAccessToken, {
              deviceId,
              uris: fresh.map((t) => t.uri),
            });
            if (!ok && deviceId) {
              await transferSpotifyPlayback(spotifyAccessToken, deviceId, false);
              await playSpotify(spotifyAccessToken, {
                deviceId,
                uris: fresh.map((t) => t.uri),
              });
            }
          }
        }
        succeeded = true;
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
        ? `Dropping into ${nowPlayingTrack.name} by ${
            nowPlayingTrack.artists[0] || "Spotify"
          }.`
        : queuedTracksList.length > 0
        ? `Queued ${queuedTracksList.length} fresh tracks up next.`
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
        message: "Kite DJ hit an error.",
        error: err instanceof Error ? err.message : "Unknown DJ error",
      } satisfies SpotifyDJResponse,
      { status: 500 }
    );
  }
}

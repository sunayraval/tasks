import { NextResponse } from "next/server";
import { generateText, tool, type CoreTool } from "ai";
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
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  getSpotifyQueue,
  getTrackDedupeKey,
  getUserTopArtists,
  getUserTopTracks,
  nextSpotifyTrack,
  pauseSpotify,
  playSpotify,
  prevSpotifyTrack,
  queueSpotifyTrack,
  saveSpotifyTrack,
  searchSpotifyTracks,
  setSpotifyRepeat,
  setSpotifyShuffle,
  setSpotifyVolume,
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
    "60% core requested vibe/artist + 30% fresh adjacent discovery + 10% throwback favorite.",
  explorer:
    "30% anchor vibe + 55% deep discovery & fresh adjacent artists + 15% wildcard deep-cuts.",
};

const ENERGY_ARC_GUIDE: Record<SpotifyDJPreferences["energyArc"], string> = {
  auto: "Match BPM & energy curve to the request and time of day.",
  steady_focus:
    "STEADY FOCUS: Consistent, hypnotic, low-distraction groove.",
  build_up:
    "BUILD-UP: Start smooth on track 1, progressively lift energy through track 6.",
  peak_hype:
    "PEAK HYPE: Open immediately with an iconic hook/drop and keep energy high.",
  wind_down:
    "WIND-DOWN: Start warm & mid-tempo, smoothly step down into chill atmospheric tracks.",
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
    const bodyNvidiaKey = String(body.nvidiaApiKey || "").trim();
    const bodyGeminiKey = String(body.geminiApiKey || "").trim();
    const envNvidia = (process.env.NVIDIA_API_KEY || "").trim();
    const envGemini = (
      process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
      process.env.GEMINI_API_KEY ||
      ""
    ).trim();

    const isNv = (k: string) => k.startsWith("nvapi-") && k.length >= 15;
    const isGem = (k: string) => k.startsWith("AIza") && k.length >= 15;

    const nvidiaKey =
      (isNv(bodyNvidiaKey) ? bodyNvidiaKey : "") ||
      (isNv(customApiKey) ? customApiKey : "") ||
      (isNv(envNvidia) ? envNvidia : "");
    const geminiKey =
      (isGem(bodyGeminiKey) ? bodyGeminiKey : "") ||
      (isGem(customApiKey) ? customApiKey : "") ||
      (isGem(envGemini) ? envGemini : "");

    const preferredProvider: "nvidia" | "gemini" =
      body.aiProvider === "gemini" && geminiKey
        ? "gemini"
        : body.aiProvider === "nvidia" && nvidiaKey
        ? "nvidia"
        : geminiKey && !nvidiaKey
        ? "gemini"
        : "nvidia";

    const nvidiaModel = String(body.nvidiaModel || DEFAULT_NVIDIA_MODEL);
    const geminiModel = String(body.geminiModel || "flash");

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

    const lastFmKey =
      (djPrefs.lastFmApiKey || "").trim() ||
      (process.env.LASTFM_API_KEY || "").trim();

    if (!nvidiaKey && !geminiKey) {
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

    // 1) Pre-fetch Anti-Recency blocklist (last 25 recently played tracks)
    const recentUris = new Set<string>();
    const recentKeys = new Set<string>();
    if (djPrefs.antiRecencyEnabled) {
      const recentList = await getRecentlyPlayedTracks(
        spotifyAccessToken,
        25
      ).catch(() => []);
      for (const r of recentList) {
        recentUris.add(r.uri);
        recentKeys.add(getTrackDedupeKey(r));
      }
    }

    // Verified track catalog discovered by tools during this turn
    const trackCatalog = new Map<string, SpotifyTrack>();
    const registerTracks = (list: SpotifyTrack[]) => {
      for (const t of list) {
        trackCatalog.set(t.uri, t);
      }
    };

    const isRecentlyPlayed = (track: SpotifyTrack): boolean =>
      recentUris.has(track.uri) || recentKeys.has(getTrackDedupeKey(track));

    let lastAction = "none";
    let playbackFailed = false;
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
      return out.length > 0 ? out : fallbackRecent;
    };

    // Streamlined 5-tool set (+ optional Last.fm tool only when configured)
    // NOTE: No Zod .min()/.max() on schemas so @ai-sdk/google@1.0.0 NEVER fails Gemini OpenAPI validation!
    const tools: Record<string, CoreTool> = {
      search_tracks: tool({
        description:
          "Search Spotify for real tracks by artist, song name, or vibe/genre (max 10 results). Always use URIs returned here.",
        parameters: z.object({
          query: z
            .string()
            .describe("Search query (e.g. 'John Summit', 'Dom Dolla', 'melodic house')"),
          limit: z.number().optional(),
        }),
        execute: async ({ query, limit = 8 }) => {
          const results = await searchSpotifyTracks(
            spotifyAccessToken,
            query,
            Math.min(10, Math.max(1, limit))
          );
          registerTracks(results);
          return {
            query,
            count: results.length,
            tracks: results.map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              recentlyPlayed: isRecentlyPlayed(t),
            })),
          };
        },
      }),

      get_library: tool({
        description:
          "Inspect the listener's Spotify library/taste: 'top_taste' (top artists & tracks), 'forgotten_throwbacks' (long-term favorites not played recently), 'playlist_dna' (top artists & sample tracks in a playlist_id), 'liked' (Liked Songs), or 'queue' (current track & Up Next).",
        parameters: z.object({
          mode: z.enum([
            "top_taste",
            "forgotten_throwbacks",
            "playlist_dna",
            "liked",
            "queue",
          ]),
          playlist_id: z
            .string()
            .optional()
            .describe("Required only when mode is 'playlist_dna'"),
        }),
        execute: async ({ mode, playlist_id }) => {
          if (mode === "top_taste") {
            const [topTracks, topArtists] = await Promise.all([
              getUserTopTracks(spotifyAccessToken, 12, "medium_term"),
              getUserTopArtists(spotifyAccessToken, 8, "medium_term"),
            ]);
            registerTracks(topTracks);
            return {
              top_artists: topArtists.map((a) => a.name),
              top_tracks: topTracks.map((t) => ({
                uri: t.uri,
                name: t.name,
                artists: t.artists.join(", "),
                recentlyPlayed: isRecentlyPlayed(t),
              })),
            };
          }
          if (mode === "forgotten_throwbacks") {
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
              throwbacks: forgotten.slice(0, 10).map((t) => ({
                uri: t.uri,
                name: t.name,
                artists: t.artists.join(", "),
              })),
            };
          }
          if (mode === "playlist_dna" && playlist_id) {
            const tracks = await getPlaylistTracks(
              spotifyAccessToken,
              playlist_id,
              25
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
              .slice(0, 8)
              .map(([name]) => name);
            return {
              top_artists: topArtists,
              sample_tracks: tracks.slice(0, 10).map((t) => ({
                uri: t.uri,
                name: t.name,
                artists: t.artists.join(", "),
                recentlyPlayed: isRecentlyPlayed(t),
              })),
            };
          }
          if (mode === "liked") {
            const liked = await getLikedTracks(spotifyAccessToken, 15);
            registerTracks(liked);
            return {
              liked: liked.map((t) => ({
                uri: t.uri,
                name: t.name,
                artists: t.artists.join(", "),
                recentlyPlayed: isRecentlyPlayed(t),
              })),
            };
          }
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
            up_next: q.queue.slice(0, 8).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      }),

      play_music: tool({
        description:
          "Play curated Spotify track URIs (track_uris: 1–10 URIs, first plays immediately, rest load into Up Next) OR play a playlist/album directly (context_uri).",
        parameters: z.object({
          track_uris: z.array(z.string()).optional(),
          context_uri: z
            .string()
            .optional()
            .describe("Exact spotify:playlist:... or spotify:album:... URI"),
          allow_recently_played: z.boolean().optional(),
        }),
        execute: async ({
          track_uris,
          context_uri,
          allow_recently_played = false,
        }) => {
          if (context_uri && context_uri.startsWith("spotify:")) {
            if (deferPlayback) {
              lastAction = "play_playlist";
              pendingTransition = {
                type: "play_playlist",
                contextUri: context_uri,
              };
              return { success: true, deferred_for_dj_intro: true };
            }
            const played = await playSpotify(spotifyAccessToken, {
              deviceId,
              contextUri: context_uri,
            });
            if (!played) {
              playbackFailed = true;
              return {
                success: false,
                error: "No active Spotify device available.",
              };
            }
            lastAction = "play_playlist";
            return { success: true };
          }

          let tracks = dedupeUris(
            (track_uris || []).slice(0, 10),
            allow_recently_played
          );
          if (tracks.length === 0) {
            return {
              success: false,
              error: "Pass exact spotify:track:... URIs returned by search_tracks or get_library.",
            };
          }
          // If the DJ passed fewer than 6 tracks for a set/vibe request, pad from discovered catalog
          // so Spotify's Up Next queue is always genuinely rebuilt with fresh matching tracks!
          if (tracks.length < 6 && trackCatalog.size > tracks.length) {
            const extraUris = Array.from(trackCatalog.keys());
            const combined = dedupeUris(
              [...tracks.map((t) => t.uri), ...extraUris],
              allow_recently_played
            );
            tracks = combined.slice(0, 6);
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

          const played = await playSpotify(spotifyAccessToken, {
            deviceId,
            uris: tracks.map((t) => t.uri),
          });
          if (!played) {
            playbackFailed = true;
            return {
              success: false,
              error: "No active Spotify device available.",
            };
          }
          lastAction = "play_tracks";
          nowPlayingTrack = tracks[0];
          queuedTracksList.length = 0;
          queuedTracksList.push(...tracks.slice(1));
          return {
            success: true,
            now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
            up_next_count: tracks.length - 1,
          };
        },
      }),

      queue_music: tool({
        description:
          "Add real Spotify track URIs to Up Next without interrupting the current song. Set replace_queue: true when the listener asks to clear/replace the queue or play 'more like this' up next.",
        parameters: z.object({
          track_uris: z.array(z.string()),
          replace_queue: z
            .boolean()
            .optional()
            .describe(
              "Set true to clear existing Up Next and replace it with these curated tracks."
            ),
          allow_recently_played: z.boolean().optional(),
        }),
        execute: async ({
          track_uris,
          replace_queue = false,
          allow_recently_played = false,
        }) => {
          let tracks = dedupeUris(
            (track_uris || []).slice(0, 10),
            allow_recently_played
          );
          if (tracks.length === 0) {
            return {
              success: false,
              error: "Pass exact spotify:track:... URIs returned by search_tracks or get_library.",
            };
          }
          if (replace_queue && tracks.length < 6 && trackCatalog.size > tracks.length) {
            const extraUris = Array.from(trackCatalog.keys());
            tracks = dedupeUris(
              [...tracks.map((t) => t.uri), ...extraUris],
              allow_recently_played
            ).slice(0, 6);
          }

          // When replacing Up Next while a song is already playing, push every new track to Spotify's
          // manual Up Next queue (which jumps ahead of old context tracks on native Desktop/iPhone too!)
          // AND replace Kite's local Up Next queue.
          if (replace_queue && isCurrentlyPlaying) {
            for (let i = 0; i < tracks.length; i++) {
              await queueSpotifyTrack(
                spotifyAccessToken,
                tracks[i].uri,
                deviceId
              );
            }
            lastAction = "replace_queue";
            queuedTracksList.length = 0;
            queuedTracksList.push(...tracks);
            return {
              success: true,
              replaced_queue: true,
              up_next_count: tracks.length,
              next_up: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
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
              };
            }
            const started = await playSpotify(spotifyAccessToken, {
              deviceId,
              uris: tracks.map((t) => t.uri),
            });
            if (!started) {
              playbackFailed = true;
              return {
                success: false,
                error: "No active Spotify device available.",
              };
            }
            lastAction = "play_tracks";
            nowPlayingTrack = tracks[0];
            queuedTracksList.length = 0;
            queuedTracksList.push(...tracks.slice(1));
            return {
              success: true,
              started_playback: true,
              now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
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

      player_action: tool({
        description:
          "Control playback or library: pause, resume, next, previous, volume (0-100), shuffle, repeat, clear_queue, like (save current track), or create_playlist.",
        parameters: z.object({
          action: z.enum([
            "pause",
            "resume",
            "next",
            "previous",
            "volume",
            "shuffle",
            "repeat",
            "clear_queue",
            "like",
            "create_playlist",
          ]),
          volume: z.number().optional(),
          shuffle: z.boolean().optional(),
          repeat: z.enum(["off", "track", "context"]).optional(),
          playlist_name: z.string().optional(),
          track_uris: z.array(z.string()).optional(),
        }),
        execute: async ({
          action,
          volume,
          shuffle,
          repeat,
          playlist_name,
          track_uris,
        }) => {
          lastAction = action;
          if (action === "pause") {
            await pauseSpotify(spotifyAccessToken, deviceId);
            return { success: true };
          }
          if (action === "resume") {
            const ok = await playSpotify(spotifyAccessToken, { deviceId });
            if (!ok) playbackFailed = true;
            return { success: ok };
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
          if (action === "repeat") {
            const rep =
              repeat === "track" || repeat === "context" ? repeat : "off";
            await setSpotifyRepeat(spotifyAccessToken, rep, deviceId);
            return { success: true };
          }
          if (action === "clear_queue") {
            queuedTracksList.length = 0;
            return { success: true, cleared: true };
          }
          if (action === "like") {
            if (!currentTrackId) {
              return { success: false, error: "No track is currently playing." };
            }
            const ok = await saveSpotifyTrack(spotifyAccessToken, currentTrackId);
            return { success: ok, track: currentTrackName || currentTrackId };
          }
          const valid = (track_uris || []).filter((u) =>
            u.startsWith("spotify:track:")
          );
          if (!playlist_name || valid.length === 0) {
            return {
              success: false,
              error: "Provide playlist_name and valid spotify:track: URIs.",
            };
          }
          const created = await createSpotifyPlaylistWithTracks(
            spotifyAccessToken,
            playlist_name,
            "Curated by Kite DJ",
            valid
          );
          return created.ok
            ? { success: true, playlist_name: created.name, count: valid.length }
            : { success: false, error: "Could not create playlist." };
        },
      }),
    };

    // Only expose Last.fm tool when API key is actually configured (saves tokens & prevents wasted tool calls!)
    if (lastFmKey) {
      tools.find_similar_music = tool({
        description:
          "Query Last.fm to discover similar artists, similar tracks, or top tracks for a sub-genre tag. Then use search_tracks to resolve Spotify URIs.",
        parameters: z.object({
          artist: z.string().optional(),
          track: z.string().optional(),
          tag: z.string().optional(),
        }),
        execute: async ({ artist, track, tag }) => {
          const [simTracks, simArtists, tagTracks] = await Promise.all([
            artist && track
              ? getLastFmSimilarTracks(artist, track, lastFmKey, 8)
              : Promise.resolve([]),
            artist
              ? getLastFmSimilarArtists(artist, lastFmKey, 6)
              : Promise.resolve([]),
            tag
              ? getLastFmTagTopTracks(tag, lastFmKey, 8)
              : Promise.resolve([]),
          ]);
          return {
            similar_tracks: simTracks,
            similar_artists: simArtists,
            tag_top_tracks: tagTracks,
          };
        },
      });
    }

    const playlistContext =
      playlists.length > 0
        ? playlists
            .slice(0, 20)
            .map((p) => `- "${p.name}" (id: ${p.id}, uri: ${p.uri})`)
            .join("\n")
        : "(none loaded)";

    const feedbackLines: string[] = [];
    if (djPrefs.useSkipFeedback) {
      if (sessionFeedback.skipped.length > 0) {
        feedbackLines.push(
          `- SKIPPED (<20s, AVOID): ${sessionFeedback.skipped
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
      if (sessionFeedback.liked.length > 0) {
        feedbackLines.push(
          `- LIKED THIS SESSION: ${sessionFeedback.liked
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
    }

    const historyContext =
      history.length > 0
        ? `\nRECENT CHAT:\n${history
            .map((h) => `${h.role === "user" ? "Listener" : "DJ"}: ${h.text}`)
            .join("\n")}`
        : "";

    const systemPrompt = `You are Kite DJ — a sharp, conversational, elite Spotify DJ who actually listens and follows complex instructions.

CONTEXT:
- Now Playing: ${currentTrackName || "nothing"} (isPlaying: ${isCurrentlyPlaying})
${djPrefs.useKiteContext && kiteContext ? `- Schedule/Time: ${kiteContext}` : ""}
- Playlists:
${playlistContext}${
      feedbackLines.length > 0 ? `\nFEEDBACK:\n${feedbackLines.join("\n")}` : ""
    }${historyContext}

TUNER:
- Mix: ${RATIO_GUIDE[djPrefs.discoveryRatio]}
- Arc: ${ENERGY_ARC_GUIDE[djPrefs.energyArc]}
- Anti-Recency: ${
      djPrefs.antiRecencyEnabled
        ? "ON — avoid `recentlyPlayed: true` unless explicitly requested."
        : "OFF"
    }${
      djPrefs.customPersonaNote?.trim()
        ? `\n- Personal Rule: ${djPrefs.customPersonaNote.trim()}`
        : ""
    }

HOW TO RESPOND:
1. **CASUAL CHAT & QUESTIONS (NO MUSIC ACTION):**
   - If the listener is just greeting you ("hi", "yo", "what's up", "how are you"), chatting casually, or asking a question ("what song is this?", "who's singing?", "what's in my queue?"):
   - **DO NOT call \`play_music\` or \`queue_music\`!** Never search Spotify for "hi" or hijack their music.
   - Only call \`get_library\` if you need to check their queue/taste to answer their question. Reply naturally like a chill radio DJ friend.
2. **COMPLEX DJ & CURATION REQUESTS:**
   - **"Play more music like this" / "clear the queue and add songs like this"**: Look at \`Now Playing\`, run 2–3 \`search_tracks\` calls across *complementary/similar artists and sub-genres* (not just the same artist!), pick 6–8 fresh non-recent tracks, and call:
     - \`queue_music({ track_uris, replace_queue: true })\` if a song is currently playing and they want to keep it going with a brand-new Up Next queue, OR
     - \`play_music({ track_uris })\` if they want to switch right now (which also replaces the queue).
   - **"Vibe of my [X] playlist (but fresh)"**: Call \`get_library({ mode: "playlist_dna", playlist_id })\`, then search for *new* tracks by those artists & adjacent collaborators, and play/replace queue.
   - **"Clear the queue"**: Call \`player_action({ action: "clear_queue" })\`.
   - **Play a listed playlist directly**: Call \`play_music({ context_uri })\`.
   - Always use REAL \`spotify:track:...\` URIs returned by \`search_tracks\` or \`get_library\`. Never invent URIs!
3. **SPOKEN STYLE:**
   - Reply in 1–2 punchy, natural spoken sentences (10–24 words max), zero markdown, zero bullet lists.`;

    // Detect if the prompt is actually asking to play/queue/curate music (vs casual chat like "hi")
    const looksLikePlaybackRequest =
      /\b(play|put on|spin|queue|up next|more like|similar to|songs like|music like|vibe of|build a set|drop some|throw on|switch to)\b/i.test(
        prompt
      );

    let finalMessage = "";
    let succeeded = false;
    let lastErr: unknown = null;

    const runGemini = async (): Promise<boolean> => {
      if (!geminiKey) return false;
      const google = createGoogleGenerativeAI({ apiKey: geminiKey });
      const gemCandidates =
        geminiModel === "pro"
          ? ["gemini-1.5-pro", "gemini-2.5-flash-lite", "gemini-2.0-flash"]
          : ["gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-2.0-flash-lite"];
      for (const gemId of gemCandidates) {
        try {
          const res = await generateText({
            model: google(gemId),
            system: systemPrompt,
            prompt,
            tools,
            maxSteps: 7,
            temperature: 0.45,
            maxTokens: 1000,
            abortSignal: AbortSignal.timeout(25000),
          });
          finalMessage = tightenDJTransitionLine(res.text || "");
          succeeded = true;
          return true;
        } catch (err) {
          lastErr = err;
          console.warn(
            `[Kite DJ] Gemini (${gemId}) failed:`,
            err instanceof Error ? err.message : err
          );
        }
      }
      return false;
    };

    const runNvidia = async (): Promise<boolean> => {
      if (!nvidiaKey) return false;
      const nvidia = createOpenAI({
        baseURL: "https://integrate.api.nvidia.com/v1",
        apiKey: nvidiaKey,
        compatibility: "compatible",
      });
      const candidates = [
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
            maxSteps: 7,
            temperature: 0.45,
            maxTokens: 1000,
            abortSignal: AbortSignal.timeout(25000),
          });
          finalMessage = tightenDJTransitionLine(res.text || "");
          succeeded = true;
          if (
            lastAction !== "none" ||
            playbackFailed ||
            (!looksLikePlaybackRequest && finalMessage.length > 0)
          ) {
            return true;
          }
        } catch (err) {
          lastErr = err;
          console.warn(
            `[Kite DJ] NVIDIA (${modelId}) failed:`,
            err instanceof Error ? err.message : err
          );
        }
      }
      return succeeded;
    };

    if (preferredProvider === "gemini") {
      const ok = await runGemini();
      if (!ok && nvidiaKey) {
        await runNvidia();
      }
    } else {
      const ok = await runNvidia();
      if (!ok && geminiKey) {
        await runGemini();
      }
    }

    // If Spotify explicitly rejected playback (no active device at all), surface a clear, honest error
    if (playbackFailed && lastAction === "none") {
      return NextResponse.json({
        success: false,
        action: "error",
        message:
          "No active Spotify device found — open Spotify once on your phone or desktop and try again.",
        error: "NO_ACTIVE_DEVICE",
      } satisfies SpotifyDJResponse);
    }

    // Guaranteed Action Safety Net: ONLY runs if the listener actually asked to play/queue music
    // (or the model already searched tracks and forgot to call play/queue) — NEVER hijacks casual chat like "hi"!
    if (lastAction === "none" && !playbackFailed && looksLikePlaybackRequest) {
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
          if (deferPlayback) {
            lastAction = "play_tracks";
            nowPlayingTrack = fresh[0];
            queuedTracksList.length = 0;
            queuedTracksList.push(...fresh.slice(1));
            pendingTransition = {
              type: "play_tracks",
              uris: fresh.map((t) => t.uri),
            };
          } else {
            const ok = await playSpotify(spotifyAccessToken, {
              deviceId,
              uris: fresh.map((t) => t.uri),
            });
            if (!ok) {
              return NextResponse.json({
                success: false,
                action: "error",
                message:
                  "No active Spotify device found — open Spotify once on your phone or desktop and try again.",
                error: "NO_ACTIVE_DEVICE",
              } satisfies SpotifyDJResponse);
            }
            lastAction = "play_tracks";
            nowPlayingTrack = fresh[0];
            queuedTracksList.length = 0;
            queuedTracksList.push(...fresh.slice(1));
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

    const fallbackSummary = nowPlayingTrack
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

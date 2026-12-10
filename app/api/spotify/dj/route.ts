import { NextResponse } from "next/server";
import { generateText, tool, type CoreTool } from "ai";
import { createOpenAI } from "@ai-sdk/openai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { z } from "zod";
import { DEFAULT_NVIDIA_MODEL } from "@/types/taskit";
import {
  DEFAULT_SPOTIFY_DJ_PREFS,
  DEFAULT_SPOTIFY_TASTE_DNA,
  type SpotifyDJPreferences,
  type SpotifyDJResponse,
  type SpotifyDJTurn,
  type SpotifyPendingTransition,
  type SpotifyPlaylist,
  type SpotifySessionFeedback,
  type SpotifyTasteDNA,
  type SpotifyTrack,
} from "@/types/spotify";
import {
  extractYouTubeVideoId,
  getYouTubeMusicRadio,
  resolveBatchTracks,
  resolveQueryToYouTubeTrack,
  searchYouTubeMusic,
} from "@/utils/music/youtube";
import { getPlaylistTracks } from "@/utils/spotify/api";
import { getLastFmSimilarTracks } from "@/utils/spotify/discovery";

export const maxDuration = 60;

const NVIDIA_MODEL_ALIASES: Record<string, string> = {
  "nvidia/llama-3.1-nemotron-ultra-253b-v1": "nvidia/nemotron-3-ultra-550b-a55b",
};

function normalizeNvidiaModel(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_NVIDIA_MODEL;
  return NVIDIA_MODEL_ALIASES[trimmed] || trimmed;
}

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
    out.length < 65 &&
    sentences[1] &&
    out.length + sentences[1].length <= 155
  ) {
    out = `${out} ${sentences[1]}`;
  }
  return out.length > 165 ? `${out.slice(0, 162).trim()}…` : out;
}

function getTrackKey(t: SpotifyTrack): string {
  const name = (t.name || "")
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, "")
    .replace(/[^a-z0-9]/g, "");
  const artist = (t.artists?.[0] || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return `${name}::${artist}`;
}

const ENERGY_ARC_GUIDE: Record<SpotifyDJPreferences["energyArc"], string> = {
  auto: "Match BPM & energy curve to the request and time of day.",
  steady_focus: "STEADY FOCUS: Consistent, hypnotic, low-distraction groove.",
  build_up: "BUILD-UP: Start smooth on track 1, progressively lift energy through track 6.",
  peak_hype: "PEAK HYPE: Open immediately with an iconic hook/drop and keep energy high.",
  wind_down: "WIND-DOWN: Start warm & mid-tempo, smoothly step down into chill atmospheric tracks.",
};

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => ({}));
    const prompt = String(body.prompt || "").trim();
    const spotifyAccessToken = String(body.spotifyAccessToken || "").trim();
    const isCurrentlyPlaying = Boolean(body.isPlaying);
    const currentTrackName = String(body.currentTrackName || "").trim();
    const currentTrackId = String(body.currentTrackId || "").trim();
    const currentQueueSummary = String(body.currentQueueSummary || "").trim();
    const kiteContext = String(body.kiteContext || "").trim();
    const playlists: SpotifyPlaylist[] = Array.isArray(body.playlists)
      ? body.playlists
      : [];
    const recentTrackKeys: string[] = Array.isArray(body.recentTrackKeys)
      ? body.recentTrackKeys.slice(-30)
      : [];
    const history: SpotifyDJTurn[] = Array.isArray(body.history)
      ? body.history.slice(-6)
      : [];
    const djPrefs: SpotifyDJPreferences = {
      ...DEFAULT_SPOTIFY_DJ_PREFS,
      ...(body.djPrefs && typeof body.djPrefs === "object" ? body.djPrefs : {}),
    };
    const rawTaste =
      body.tasteDna && typeof body.tasteDna === "object" ? body.tasteDna : {};
    const tasteDna: SpotifyTasteDNA = {
      ...DEFAULT_SPOTIFY_TASTE_DNA,
      ...rawTaste,
      favoriteArtists: Array.isArray(rawTaste.favoriteArtists)
        ? rawTaste.favoriteArtists.slice(0, 35).map(String)
        : [],
      favoriteGenres: Array.isArray(rawTaste.favoriteGenres)
        ? rawTaste.favoriteGenres.slice(0, 15).map(String)
        : [],
      dislikedGenres: Array.isArray(rawTaste.dislikedGenres)
        ? rawTaste.dislikedGenres.slice(0, 15).map(String)
        : [],
      blockedArtists: Array.isArray(rawTaste.blockedArtists)
        ? rawTaste.blockedArtists.slice(0, 50).map(String)
        : [],
      blockedTrackKeys: Array.isArray(rawTaste.blockedTrackKeys)
        ? rawTaste.blockedTrackKeys.slice(0, 100).map(String)
        : [],
      lovedTracks: Array.isArray(rawTaste.lovedTracks)
        ? rawTaste.lovedTracks.slice(0, 30)
        : [],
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

    if (!prompt) {
      return NextResponse.json(
        { success: false, action: "error", message: "Empty DJ request", error: "Empty" } satisfies SpotifyDJResponse,
        { status: 400 }
      );
    }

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
        : geminiKey
        ? "gemini"
        : "nvidia";

    const nvidiaModel = String(body.nvidiaModel || DEFAULT_NVIDIA_MODEL);
    const geminiModel = String(body.geminiModel || "lite");

    if (!nvidiaKey && !geminiKey) {
      return NextResponse.json(
        {
          success: false,
          action: "error",
          message:
            "Add your AI API key (Gemini or NVIDIA NIM) in Settings to use Kite DJ.",
          error: "Missing AI API key",
        } satisfies SpotifyDJResponse,
        { status: 400 }
      );
    }

    const recentKeySet = new Set<string>(recentTrackKeys);
    const blockedArtistSet = new Set<string>(
      tasteDna.blockedArtists.map((a) => a.trim().toLowerCase()).filter(Boolean)
    );
    const blockedTrackSet = new Set<string>(
      tasteDna.blockedTrackKeys.map((k) => k.trim()).filter(Boolean)
    );

    const isBlockedTrack = (t: SpotifyTrack): boolean => {
      if (blockedTrackSet.has(getTrackKey(t))) return true;
      for (const a of t.artists || []) {
        if (blockedArtistSet.has(a.trim().toLowerCase())) return true;
      }
      return false;
    };

    const trackCatalog = new Map<string, SpotifyTrack>();
    const registerTracks = (list: SpotifyTrack[]) => {
      for (const t of list) {
        if (isBlockedTrack(t)) continue;
        trackCatalog.set(t.uri, t);
        if (t.youtubeId) {
          trackCatalog.set(t.youtubeId, t);
          trackCatalog.set(`yt:${t.youtubeId}`, t);
        }
      }
    };

    const isRecentlyPlayed = (t: SpotifyTrack) =>
      recentKeySet.has(t.uri) || recentKeySet.has(getTrackKey(t));

    const singleArtistRequested =
      /\b(only|just|all)\s+[a-z0-9\s.'&-]+$/i.test(prompt) ||
      /\bessentials\b|\btop tracks\b/i.test(prompt);

    const dedupeUris = (
      uris: string[],
      allowRecentExplicitly = false
    ): SpotifyTrack[] => {
      const out: SpotifyTrack[] = [];
      const fallbackRecent: SpotifyTrack[] = [];
      const fallbackVariety: SpotifyTrack[] = [];
      const seenUris = new Set<string>();
      const seenKeys = new Set<string>();
      const artistCounts = new Map<string, number>();
      const enforceVariety = !singleArtistRequested && uris.length >= 4;

      for (const uri of uris) {
        const track = trackCatalog.get(uri);
        if (!track || isBlockedTrack(track)) continue;
        const key = getTrackKey(track);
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

        const primaryArtist = (track.artists?.[0] || "unknown")
          .trim()
          .toLowerCase();
        const count = artistCounts.get(primaryArtist) || 0;
        if (enforceVariety && count >= 2) {
          fallbackVariety.push(track);
          continue;
        }
        artistCounts.set(primaryArtist, count + 1);
        out.push({ ...track, pinned: false });
      }

      if (out.length < 3 && fallbackVariety.length > 0) {
        for (const t of fallbackVariety) {
          if (out.length >= 6) break;
          out.push({ ...t, pinned: false });
        }
      }

      return out.length > 0
        ? out
        : fallbackRecent.map((t) => ({ ...t, pinned: false }));
    };

    let lastAction = "none";
    let nowPlayingTrack: SpotifyTrack | undefined;
    let pendingTransition: SpotifyPendingTransition | null = null;
    const queuedTracksList: SpotifyTrack[] = [];
    let volumeTarget: number | undefined;

    // 6 crisp tools — NO Zod .min()/.max() constraints so @ai-sdk/google@1.0.0 NEVER rejects schemas!
    const tools: Record<string, CoreTool> = {
      search_music: tool({
        description:
          "Search YouTube Music for a specific single song or artist. Prefer resolve_songs when you know the specific tracks you want to play so you never hit mixes.",
        parameters: z.object({
          query: z
            .string()
            .describe(
              "Specific song title and artist query (e.g. 'Tame Impala Let It Happen', 'Frank Ocean Nights')"
            ),
          limit: z.number().optional(),
        }),
        execute: async ({ query, limit = 8 }) => {
          const results = await searchYouTubeMusic(
            query,
            Math.min(15, Math.max(1, Math.round(limit))),
            { strictSingleTrack: true }
          );
          const clean = results.filter((t) => !isBlockedTrack(t));
          registerTracks(clean);
          return {
            query,
            count: clean.length,
            tracks: clean.map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              recentlyPlayed: isRecentlyPlayed(t),
            })),
          };
        },
      }),

      resolve_songs: tool({
        description:
          "Resolve a curated list of 6–8 specific studio songs (exact song title + artist) into verified single-track yt:<videoId> URIs. ALWAYS prefer this over generic vibe searches so you never return 1-hour mixes or compilations!",
        parameters: z.object({
          songs: z.array(
            z.object({
              title: z.string(),
              artist: z.string(),
            })
          ),
        }),
        execute: async ({ songs }) => {
          const resolved = await resolveBatchTracks((songs || []).slice(0, 10), {
            strictSingleTrack: true,
          });
          const clean = resolved.filter((t) => !isBlockedTrack(t));
          registerTracks(clean);
          return {
            count: clean.length,
            tracks: clean.map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              recentlyPlayed: isRecentlyPlayed(t),
            })),
          };
        },
      }),

      get_similar_tracks: tool({
        description:
          "Query YouTube Music's real Radio similarity graph (and Last.fm if configured) to find genuinely similar singular studio songs by vibe, energy, and listening overlap (NOT title keywords!). Pass either a video_id/uri OR song_title + artist.",
        parameters: z.object({
          video_id: z
            .string()
            .optional()
            .describe("Seed yt:<videoId> or 11-char videoId (use current track ID for 'more like this')"),
          song_title: z.string().optional(),
          artist: z.string().optional(),
          limit: z.number().optional(),
        }),
        execute: async ({ video_id, song_title, artist, limit = 14 }) => {
          let vid = extractYouTubeVideoId(video_id);
          let resolvedSeedTitle = song_title?.trim() || "";
          let resolvedSeedArtist = artist?.trim() || "";

          if (!vid && resolvedSeedTitle) {
            const resolved = await resolveQueryToYouTubeTrack(
              resolvedSeedTitle,
              resolvedSeedArtist,
              { strictSingleTrack: true }
            );
            if (resolved) {
              registerTracks([resolved]);
              vid = resolved.youtubeId || null;
              resolvedSeedTitle = resolved.name;
              resolvedSeedArtist = resolved.artists[0] || resolvedSeedArtist;
            }
          }
          if (!vid && currentTrackId) {
            vid = extractYouTubeVideoId(currentTrackId);
          }
          if (!vid && currentTrackName) {
            const resolved = await resolveQueryToYouTubeTrack(
              currentTrackName,
              undefined,
              { strictSingleTrack: true }
            );
            if (resolved) {
              registerTracks([resolved]);
              vid = resolved.youtubeId || null;
            }
          }
          if (!vid) {
            return { count: 0, error: "Could not resolve seed song for radio." };
          }

          const ytPromise = getYouTubeMusicRadio(
            vid,
            Math.min(20, Math.max(4, Math.round(limit))),
            { strictSingleTrack: true }
          );

          const lfmPromise =
            djPrefs.lastFmApiKey?.trim() &&
            resolvedSeedTitle &&
            resolvedSeedArtist
              ? getLastFmSimilarTracks(
                  resolvedSeedArtist,
                  resolvedSeedTitle,
                  djPrefs.lastFmApiKey,
                  8
                ).then((lfm) =>
                  lfm.length > 0
                    ? resolveBatchTracks(
                        lfm.map((c) => ({ title: c.name, artist: c.artist })),
                        { strictSingleTrack: true }
                      )
                    : []
                )
              : Promise.resolve([] as SpotifyTrack[]);

          const [radio, lfmTracks] = await Promise.all([ytPromise, lfmPromise]);
          const combined = [...lfmTracks, ...radio].filter(
            (t) => !isBlockedTrack(t)
          );
          const unique: SpotifyTrack[] = [];
          const seenIds = new Set<string>();
          for (const t of combined) {
            if (seenIds.has(t.uri)) continue;
            seenIds.add(t.uri);
            unique.push(t);
          }

          registerTracks(unique);
          return {
            seed_video_id: vid,
            count: unique.length,
            similar_tracks: unique.slice(0, 18).map((t) => ({
              uri: t.uri,
              name: t.name,
              artists: t.artists.join(", "),
              recentlyPlayed: isRecentlyPlayed(t),
            })),
          };
        },
      }),

      play_music: tool({
        description:
          "Start playing a curated list of real yt:<videoId> URIs immediately on the Dual-Deck player (track 1 crossfades in now, remaining tracks become DJ Up Next). Pass 6–8 sequenced tracks for sets/vibes!",
        parameters: z.object({
          track_uris: z.array(z.string()),
          allow_recently_played: z.boolean().optional(),
        }),
        execute: async ({ track_uris, allow_recently_played = false }) => {
          let tracks = dedupeUris(
            (track_uris || []).slice(0, 12),
            allow_recently_played
          );
          if (tracks.length === 0) {
            return {
              success: false,
              error: "Pass exact yt:... URIs returned by search_music or get_similar_tracks.",
            };
          }
          // If only 1–2 tracks were passed and we have more discovered tracks in catalog, pad to 6 so Up Next is rich!
          if (tracks.length < 6 && trackCatalog.size > tracks.length) {
            const extraUris = Array.from(trackCatalog.values()).map((t) => t.uri);
            tracks = dedupeUris(
              [...tracks.map((t) => t.uri), ...extraUris],
              allow_recently_played
            ).slice(0, 6);
          }

          lastAction = "play_tracks";
          nowPlayingTrack = tracks[0];
          queuedTracksList.length = 0;
          queuedTracksList.push(...tracks.slice(1));
          pendingTransition = {
            type: "play_tracks",
            uris: tracks.map((t) => t.uri),
            tracks,
          };

          return {
            success: true,
            now_playing: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
            up_next_count: tracks.length - 1,
          };
        },
      }),

      queue_music: tool({
        description:
          "Update the Up Next queue without interrupting the currently playing song. Set replace_dj_queue: true to replace all unpinned DJ Up Next tracks (preserves user's Pinned songs!).",
        parameters: z.object({
          track_uris: z.array(z.string()),
          replace_dj_queue: z
            .boolean()
            .optional()
            .describe("Set true to replace the unpinned DJ Up Next queue (e.g. 'more like this', 'change the queue')."),
          allow_recently_played: z.boolean().optional(),
        }),
        execute: async ({
          track_uris,
          replace_dj_queue = true,
          allow_recently_played = false,
        }) => {
          let tracks = dedupeUris(
            (track_uris || []).slice(0, 12),
            allow_recently_played
          );
          if (tracks.length === 0) {
            return {
              success: false,
              error: "Pass exact yt:... URIs returned by search_music or get_similar_tracks.",
            };
          }
          if (replace_dj_queue && tracks.length < 6 && trackCatalog.size > tracks.length) {
            const extraUris = Array.from(trackCatalog.values()).map((t) => t.uri);
            tracks = dedupeUris(
              [...tracks.map((t) => t.uri), ...extraUris],
              allow_recently_played
            ).slice(0, 6);
          }

          lastAction = replace_dj_queue ? "replace_queue" : "queue_tracks";
          queuedTracksList.length = 0;
          queuedTracksList.push(...tracks);

          return {
            success: true,
            action: lastAction,
            up_next_count: tracks.length,
            next_up: `${tracks[0].name} — ${tracks[0].artists.join(", ")}`,
          };
        },
      }),

      player_action: tool({
        description:
          "Control playback or queue: pause, resume, next, previous, volume (0-100), clear_dj_queue (clears unpinned DJ tracks), clear_all_queue (clears everything including pinned), or undo_queue (reverts last queue change).",
        parameters: z.object({
          action: z.enum([
            "pause",
            "resume",
            "next",
            "previous",
            "volume",
            "clear_dj_queue",
            "clear_all_queue",
            "undo_queue",
          ]),
          volume: z.number().optional(),
        }),
        execute: async ({ action, volume }) => {
          lastAction = action;
          if (action === "volume") {
            volumeTarget = Math.min(100, Math.max(0, Math.round(volume ?? 60)));
            return { success: true, volume: volumeTarget };
          }
          return { success: true, action };
        },
      }),
    };

    // Optional Spotify playlist inspector ONLY when Spotify is connected & playlists exist
    if (spotifyAccessToken && playlists.length > 0) {
      tools.inspect_spotify_playlist = tool({
        description:
          "Read tracks from one of the listener's imported Spotify playlists so you can play it or build a fresh set matching its DNA.",
        parameters: z.object({
          playlist_id: z.string(),
        }),
        execute: async ({ playlist_id }) => {
          const spTracks = await getPlaylistTracks(spotifyAccessToken, playlist_id, 15);
          const artistCounts = new Map<string, number>();
          for (const t of spTracks) {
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
            sample_tracks: spTracks.slice(0, 8).map((t) => ({
              name: t.name,
              artists: t.artists.join(", "),
            })),
          };
        },
      });
    }

    const playlistContext =
      playlists.length > 0
        ? playlists
            .slice(0, 15)
            .map((p) => `- "${p.name}" (id: ${p.id})`)
            .join("\n")
        : "";

    const feedbackLines: string[] = [];
    if (djPrefs.useSkipFeedback) {
      if (sessionFeedback.skipped.length > 0) {
        feedbackLines.push(
          `- SKIPPED / REMOVED (AVOID these artists/vibe): ${sessionFeedback.skipped
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
      if (sessionFeedback.liked.length > 0) {
        feedbackLines.push(
          `- PINNED / LIKED (LEAN INTO this vibe): ${sessionFeedback.liked
            .map((t) => `${t.name} (${t.artists})`)
            .join(", ")}`
        );
      }
    }

    const tasteLines: string[] = [];
    if (tasteDna.favoriteArtists.length > 0) {
      tasteLines.push(
        `- Favorite Artists (ANCHORS): ${tasteDna.favoriteArtists.join(", ")}`
      );
    }
    if (tasteDna.favoriteGenres.length > 0) {
      tasteLines.push(
        `- Favorite Genres/Vibes: ${tasteDna.favoriteGenres.join(", ")}`
      );
    }
    if (tasteDna.lovedTracks.length > 0) {
      tasteLines.push(
        `- Loved Tracks: ${tasteDna.lovedTracks
          .slice(0, 12)
          .map((t) => `${t.name} — ${t.artist}`)
          .join(", ")}`
      );
    }
    if (tasteDna.dislikedGenres.length > 0) {
      tasteLines.push(
        `- DISLIKED GENRES (NEVER PLAY): ${tasteDna.dislikedGenres.join(", ")}`
      );
    }
    if (tasteDna.blockedArtists.length > 0) {
      tasteLines.push(
        `- BLOCKED ARTISTS (STRICTLY FORBIDDEN): ${tasteDna.blockedArtists.join(", ")}`
      );
    }

    const DISCOVERY_MIX_GUIDE: Record<
      SpotifyDJPreferences["discoveryRatio"],
      string
    > = {
      familiar:
        "FAMILIAR (~75% Favorite Artists / Loved Tracks, ~25% close adjacent artists).",
      balanced:
        "BALANCED (~60% Favorite Artists / anchors, ~30% adjacent artists, ~10% fresh wildcard deep cuts).",
      explorer:
        "EXPLORER (~25% Favorite Artists anchors, ~50% adjacent artists, ~25% fresh discovery deep cuts matching listener DNA).",
    };

    const historyContext =
      history.length > 0
        ? `\nRECENT CHAT:\n${history
            .map((h) => `${h.role === "user" ? "Listener" : "DJ"}: ${h.text}`)
            .join("\n")}`
        : "";

    const systemPrompt = `You are Kite DJ — a sharp, warm, taste-obsessed music curator running a Dual-Deck single-song studio player with true crossfading and a Pinned vs DJ Up Next queue.

LISTENER TASTE DNA:
${
  tasteLines.length > 0
    ? tasteLines.join("\n")
    : "- No Taste DNA saved yet. Stick to acclaimed, singular studio songs matching what they ask for."
}

LIVE CONTEXT:
- Now Playing: ${currentTrackName || "nothing"} (id: ${currentTrackId || "none"}, isPlaying: ${isCurrentlyPlaying})
${currentQueueSummary ? `- Current Queue: ${currentQueueSummary}` : "- Current Queue: empty"}
${djPrefs.useKiteContext && kiteContext ? `- Schedule/Time: ${kiteContext}` : ""}${
      playlistContext ? `\n- Spotify Playlists:\n${playlistContext}` : ""
    }${
      feedbackLines.length > 0 ? `\nSESSION FEEDBACK:\n${feedbackLines.join("\n")}` : ""
    }${historyContext}

TUNER:
- Discovery Mix: ${DISCOVERY_MIX_GUIDE[djPrefs.discoveryRatio]}
- Arc: ${ENERGY_ARC_GUIDE[djPrefs.energyArc]}
- Anti-Recency: ${djPrefs.antiRecencyEnabled ? "ON — avoid recentlyPlayed: true unless asked." : "OFF"}${
      djPrefs.customPersonaNote?.trim()
        ? `\n- Personal Rule: ${djPrefs.customPersonaNote.trim()}`
        : ""
    }

HOW TO BEHAVE:
1. **CASUAL CHAT & QUESTIONS (ZERO MUSIC ACTION):**
   - If the listener says "hi", "yo", "what's up", "how are you", asks "what song is this?", "what's in my queue?", or just chats:
   - **DO NOT call \`play_music\` or \`queue_music\`!** Reply naturally like a cool radio host friend (1–2 short spoken sentences).
2. **STRICT SINGLE STUDIO SONGS ONLY (NEVER MIXES OR COMPILATIONS):**
   - **NEVER search broad vibe strings** (like "chill study beats" or "lofi house") to fill a queue — broad searches pull 1-hour mixes.
   - Instead, when building a vibe/mood/station/set, **choose 6–8 specific real singular studio songs** (\`{ title, artist }\`) anchored in the Listener's Taste DNA + Discovery Mix ratio, and resolve them with \`resolve_songs\`!
   - NEVER pick DJ sets, 1-hour loops, sped-up/slowed edits, compilations, or anything by BLOCKED ARTISTS or DISLIKED GENRES.
3. **SIMILARITY & "MORE LIKE THIS" (USE REAL RADIO GRAPH!):**
   - Whenever the user asks for *"more music like this"*, *"songs like [X]"*, or *"match this vibe"*:
   - **Call \`get_similar_tracks\`** (or combine with \`resolve_songs\` anchored in Taste DNA).
   - Pick 6–8 diverse singular tracks (max 2 songs per artist unless asked for one artist) and call \`queue_music({ track_uris, replace_dj_queue: true })\` or \`play_music({ track_uris })\`.
4. **QUEUE CONTROLS & UNDO:**
   - "undo" / "go back to my old queue" → \`player_action({ action: "undo_queue" })\`
   - "clear the queue" → \`player_action({ action: "clear_dj_queue" })\` (or \`clear_all_queue\` if they say "clear everything including pinned")
5. **SPOKEN STYLE & EMOTION TAGS:**
   - 1–2 crisp, natural spoken sentences (10–22 words max). Zero markdown, zero bullet points.
   - Optionally start with 1 inline Fish Audio emotion tag matching the mood — ONLY from: (excited), (warm), (relaxed), (confident), (chuckle), (soft).`;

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
      // Both models execute multi-step tool calls cleanly in @ai-sdk/google@1.0.0 without thinking thought_signature issues
      const gemCandidates = ["gemini-3.5-flash-lite", "gemini-2.0-flash"];
      const candidateTimeoutMs = 28000;
      for (const gemId of gemCandidates) {
        try {
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`Timeout on Gemini model ${gemId}`)),
              candidateTimeoutMs
            )
          );
          const res = await Promise.race([
            generateText({
              model: google(gemId),
              system: systemPrompt,
              prompt,
              tools,
              maxSteps: 6,
              temperature: 0.45,
              maxTokens: 900,
            }),
            timeoutPromise,
          ]);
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
      const primaryModel = normalizeNvidiaModel(nvidiaModel);
      const backupModel =
        primaryModel !== "nvidia/nemotron-3.5-lightning-30b-a3b"
          ? "nvidia/nemotron-3.5-lightning-30b-a3b"
          : "google/gemma-4-31b-it";
      const candidates = Array.from(
        new Set([primaryModel, backupModel, "google/gemma-4-31b-it", "google/gemma-3-12b-it"])
      ).filter(Boolean);
      const candidateTimeoutMs = 28000;

      for (const modelId of candidates) {
        try {
          const timeoutPromise = new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`Timeout on NVIDIA model ${modelId}`)),
              candidateTimeoutMs
            )
          );
          const res = await Promise.race([
            generateText({
              model: nvidia(modelId),
              system: systemPrompt,
              prompt,
              tools,
              maxSteps: 6,
              temperature: 0.45,
              maxTokens: 900,
            }),
            timeoutPromise,
          ]);
          finalMessage = tightenDJTransitionLine(res.text || "");
          succeeded = true;
          if (
            lastAction !== "none" ||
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
      if (!ok && nvidiaKey) await runNvidia();
    } else {
      const ok = await runNvidia();
      if (!ok && geminiKey) await runGemini();
    }

    // Smart Fallback ONLY when user explicitly asked to play/queue music and LLM didn't execute
    if (lastAction === "none" && looksLikePlaybackRequest) {
      let candidatesList = Array.from(trackCatalog.values()).filter(
        (t) => !isBlockedTrack(t)
      );
      if (candidatesList.length === 0) {
        const isMoreLikeThis = /\b(more like this|similar to this|songs like this|music like this)\b/i.test(
          prompt
        );
        if (isMoreLikeThis && (currentTrackId || currentTrackName)) {
          let vid = extractYouTubeVideoId(currentTrackId);
          if (!vid && currentTrackName) {
            const r = await resolveQueryToYouTubeTrack(
              currentTrackName,
              undefined,
              { strictSingleTrack: true }
            );
            vid = r?.youtubeId || null;
          }
          if (vid) {
            candidatesList = await getYouTubeMusicRadio(vid, 12, {
              strictSingleTrack: true,
            });
          }
        }
        if (candidatesList.length === 0) {
          const cleanedQuery = prompt
            .replace(
              /^(?:please\s+)?(?:can you\s+)?(?:hey\s+kite\s+)?(?:play|put on|queue(?:\s+up)?|find|add|spin|give me)\s+/i,
              ""
            )
            .replace(/\b(?:some|a few|to (?:my |the )?queue)\b/gi, " ")
            .replace(/\s+/g, " ")
            .trim();
          const genericMoodOnly =
            /\b(chill|focus|study|deep work|late night|wind down|hype|momentum|daily mix|workout|energetic|vibe|instrumental|deeper cuts|familiar hits)\b/i.test(
              cleanedQuery || prompt
            ) && tasteDna.favoriteArtists.length > 0;
          const seedQuery = genericMoodOnly
            ? `${tasteDna.favoriteArtists[0]} ${cleanedQuery || ""}`.trim()
            : cleanedQuery || prompt;

          const found = await searchYouTubeMusic(seedQuery, 8, {
            strictSingleTrack: true,
          });
          if (found[0]?.youtubeId) {
            const radio = await getYouTubeMusicRadio(found[0].youtubeId, 10, {
              strictSingleTrack: true,
            });
            candidatesList = [found[0], ...radio];
          } else {
            candidatesList = found;
          }
        }
        candidatesList = candidatesList.filter((t) => !isBlockedTrack(t));
        registerTracks(candidatesList);
      }

      const fresh = dedupeUris(
        candidatesList.map((t) => t.uri),
        false
      ).slice(0, 6);

      if (fresh.length > 0) {
        const wantsQueue =
          /\b(queue|up next|more like this|songs like this)\b/i.test(prompt) &&
          isCurrentlyPlaying;
        if (wantsQueue) {
          lastAction = "replace_queue";
          queuedTracksList.length = 0;
          queuedTracksList.push(...fresh);
        } else {
          lastAction = "play_tracks";
          nowPlayingTrack = fresh[0];
          queuedTracksList.length = 0;
          queuedTracksList.push(...fresh.slice(1));
          pendingTransition = {
            type: "play_tracks",
            uris: fresh.map((t) => t.uri),
            tracks: fresh,
          };
        }
        succeeded = true;
      }
    }

    if (!succeeded) {
      const errMsg = lastErr instanceof Error ? lastErr.message : "AI call failed";
      const hint = /401|403|unauthorized|invalid.*key|api key/i.test(errMsg)
        ? " (API key rejected — check Settings)"
        : /429|quota|rate.?limit/i.test(errMsg)
        ? " (rate limited — try again or switch provider)"
        : /timeout|aborted/i.test(errMsg)
        ? " (timed out — try again)"
        : "";
      return NextResponse.json(
        {
          success: false,
          action: "error",
          message: `Kite DJ couldn't reach your AI model${hint}.`,
          error: errMsg,
        } satisfies SpotifyDJResponse,
        { status: 500 }
      );
    }

    const fallbackSummary =
      lastAction === "undo_queue"
        ? "Reverted back to your previous queue."
        : lastAction === "clear_dj_queue" || lastAction === "clear_all_queue"
        ? "Cleared the queue for you."
        : nowPlayingTrack
        ? `Blending into ${nowPlayingTrack.name} by ${
            nowPlayingTrack.artists[0] || "YouTube Music"
          }.`
        : queuedTracksList.length > 0
        ? `Loaded ${queuedTracksList.length} fresh tracks into Up Next.`
        : "Got you.";

    return NextResponse.json({
      success: true,
      action: lastAction,
      nowPlaying: nowPlayingTrack,
      tracksQueued: queuedTracksList.length > 0 ? queuedTracksList : undefined,
      pendingTransition,
      message: finalMessage || fallbackSummary,
      ...(volumeTarget !== undefined ? { volume: volumeTarget } : {}),
    } satisfies SpotifyDJResponse & { volume?: number });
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

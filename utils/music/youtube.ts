import type { SpotifyTrack } from "@/types/spotify";

const YTMUSIC_CONTEXT = {
  client: {
    clientName: "WEB_REMIX",
    clientVersion: "1.20250101.01.00",
    hl: "en",
    gl: "US",
  },
};

const YTMUSIC_HEADERS = {
  "Content-Type": "application/json",
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Origin: "https://music.youtube.com",
  Referer: "https://music.youtube.com/",
};

export interface SingleTrackFilterOptions {
  strictSingleTrack?: boolean; // default true
  allowLong?: boolean; // default false (cap at 7m30s / 450_000ms)
  allowMix?: boolean; // default false
}

const MIX_OR_SLOP_PATTERN =
  /\b(mix|megamix|playlist|compilation|full album|dj set|live set|boiler room|non[- ]?stop|medley|mashup|continuous|beats to (?:study|relax|sleep)|sped up|slowed|reverb|nightcore|8d audio|karaoke|1\s*hour|2\s*hours|\d+\s*hours?|hour loop|1hr|radio stream|full concert|tiny desk|mixtape)\b/i;

function parseDurationTextToMs(text?: string): number {
  if (!text) return 0;
  const parts = text
    .trim()
    .split(":")
    .map((p) => parseInt(p, 10))
    .filter((n) => Number.isFinite(n));
  if (parts.length === 2) return (parts[0] * 60 + parts[1]) * 1000;
  if (parts.length === 3)
    return (parts[0] * 3600 + parts[1] * 60 + parts[2]) * 1000;
  return 0;
}

function upgradeArtUrl(url?: string): string {
  if (!url) return "";
  if (url.includes("googleusercontent.com") && url.includes("=w")) {
    return url.replace(/=w\d+-h\d+[^&]*/i, "=w544-h544-l90-rj");
  }
  return url;
}

function findAllByKey(
  obj: unknown,
  targetKey: string,
  out: Record<string, unknown>[] = []
): Record<string, unknown>[] {
  if (!obj || typeof obj !== "object") return out;
  if (Array.isArray(obj)) {
    for (const item of obj) findAllByKey(item, targetKey, out);
    return out;
  }
  const rec = obj as Record<string, unknown>;
  if (rec[targetKey] && typeof rec[targetKey] === "object") {
    out.push(rec[targetKey] as Record<string, unknown>);
  }
  for (const val of Object.values(rec)) {
    if (val && typeof val === "object") {
      findAllByKey(val, targetKey, out);
    }
  }
  return out;
}

function joinRuns(node: unknown): string {
  const runs = (node as { runs?: Array<{ text?: string }> } | undefined)?.runs;
  if (!Array.isArray(runs)) return "";
  return runs
    .map((r) => r?.text || "")
    .join("")
    .trim();
}

export function extractMusicVideoType(node: unknown): string {
  const configs = findAllByKey(node, "watchEndpointMusicConfig");
  for (const cfg of configs) {
    if (typeof cfg.musicVideoType === "string" && cfg.musicVideoType) {
      return cfg.musicVideoType;
    }
  }
  return "";
}

export function isValidSingleTrack(
  title: string,
  artist: string,
  durationMs: number,
  videoType: string,
  opts: SingleTrackFilterOptions = {}
): boolean {
  if (opts.strictSingleTrack === false) return true;
  if (durationMs > 0 && durationMs < 75_000) return false;
  if (!opts.allowLong && durationMs > 450_000) return false;
  if (
    !opts.allowMix &&
    (MIX_OR_SLOP_PATTERN.test(title) || MIX_OR_SLOP_PATTERN.test(artist))
  ) {
    return false;
  }
  if (videoType === "MUSIC_VIDEO_TYPE_UGC") return false;
  return true;
}

export function extractYouTubeVideoId(uriOrId?: string | null): string | null {
  if (!uriOrId) return null;
  if (uriOrId.startsWith("yt:")) {
    const id = uriOrId.slice(3).trim();
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(uriOrId)) return uriOrId;
  return null;
}

interface CandidateWithType {
  track: SpotifyTrack;
  isAtv: boolean;
}

/**
 * Search YouTube Music for real single studio songs (strictly filtered against mixes/UGC unless disabled).
 */
export async function searchYouTubeMusic(
  query: string,
  limit = 12,
  opts: SingleTrackFilterOptions = {}
): Promise<SpotifyTrack[]> {
  const clean = query.trim();
  if (!clean) return [];

  try {
    const res = await fetch(
      "https://music.youtube.com/youtubei/v1/search?prettyPrint=false",
      {
        method: "POST",
        headers: YTMUSIC_HEADERS,
        body: JSON.stringify({
          context: YTMUSIC_CONTEXT,
          query: clean,
          // Filter strictly to Songs on YouTube Music
          params: "EgWKAQIIAWoKEAkQBRAKEAMQBA%3D%3D",
        }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const renderers = findAllByKey(data, "musicResponsiveListItemRenderer");

    const candidates: CandidateWithType[] = [];
    const seen = new Set<string>();

    for (const item of renderers) {
      const playlistItemData = item.playlistItemData as
        | { videoId?: string }
        | undefined;
      const overlayVid = (
        item.overlay as
          | {
              musicItemThumbnailOverlayRenderer?: {
                content?: {
                  musicPlayButtonRenderer?: {
                    playNavigationEndpoint?: {
                      watchEndpoint?: { videoId?: string };
                    };
                  };
                };
              };
            }
          | undefined
      )?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer
        ?.playNavigationEndpoint?.watchEndpoint?.videoId;

      const videoId = playlistItemData?.videoId || overlayVid;
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);

      const flexCols = Array.isArray(item.flexColumns)
        ? (item.flexColumns as Array<{
            musicResponsiveListItemFlexColumnRenderer?: { text?: unknown };
          }>)
        : [];
      const title =
        joinRuns(flexCols[0]?.musicResponsiveListItemFlexColumnRenderer?.text) ||
        "Unknown Track";
      const subText = joinRuns(
        flexCols[1]?.musicResponsiveListItemFlexColumnRenderer?.text
      );
      const parts = subText
        .split("•")
        .map((s) => s.trim())
        .filter(Boolean);

      let durationMs = 0;
      const nonDurParts: string[] = [];
      for (const p of parts) {
        if (/^\d{1,2}:\d{2}(:\d{2})?$/.test(p)) {
          durationMs = parseDurationTextToMs(p);
        } else if (!/^(song|video|single|ep)$/i.test(p) && !/plays$/i.test(p)) {
          nonDurParts.push(p);
        }
      }

      const artistStr = nonDurParts[0] || "Unknown Artist";
      const videoType = extractMusicVideoType(item);

      if (!isValidSingleTrack(title, artistStr, durationMs, videoType, opts)) {
        continue;
      }

      const artists = artistStr
        .split(/\s*(?:,|&|feat\.|ft\.)\s*/i)
        .map((a) => a.trim())
        .filter(Boolean);
      const albumName = nonDurParts[1] || "";

      const thumbs = (
        item.thumbnail as
          | {
              musicThumbnailRenderer?: {
                thumbnail?: { thumbnails?: Array<{ url?: string }> };
              };
            }
          | undefined
      )?.musicThumbnailRenderer?.thumbnail?.thumbnails;
      const rawThumb =
        Array.isArray(thumbs) && thumbs.length > 0
          ? thumbs[thumbs.length - 1]?.url || ""
          : "";

      candidates.push({
        isAtv: videoType === "MUSIC_VIDEO_TYPE_ATV",
        track: {
          id: `yt:${videoId}`,
          uri: `yt:${videoId}`,
          youtubeId: videoId,
          source: "youtube",
          name: title,
          artists: artists.length > 0 ? artists : [artistStr],
          albumName,
          albumArt: upgradeArtUrl(rawThumb),
          durationMs: durationMs || 210_000,
        },
      });
    }

    // Prioritize official ATV studio tracks first while preserving relevance order within tier
    candidates.sort((a, b) => Number(b.isAtv) - Number(a.isAtv));
    return candidates.slice(0, limit).map((c) => c.track);
  } catch (err) {
    console.warn("[YTMusic] search failed:", err);
    return [];
  }
}

/**
 * Queries YouTube Music's real Radio / Up Next similarity graph (RDAMVM<videoId>)
 * with strict single-track filtering so mixes & user reuploads are excluded.
 */
export async function getYouTubeMusicRadio(
  seedVideoId: string,
  limit = 16,
  opts: SingleTrackFilterOptions = {}
): Promise<SpotifyTrack[]> {
  const cleanId = extractYouTubeVideoId(seedVideoId);
  if (!cleanId) return [];

  try {
    const res = await fetch(
      "https://music.youtube.com/youtubei/v1/next?prettyPrint=false",
      {
        method: "POST",
        headers: YTMUSIC_HEADERS,
        body: JSON.stringify({
          context: YTMUSIC_CONTEXT,
          videoId: cleanId,
          playlistId: `RDAMVM${cleanId}`,
          isAudioOnly: true,
        }),
        signal: AbortSignal.timeout(10000),
      }
    );
    if (!res.ok) return [];
    const data = await res.json();
    const renderers = findAllByKey(data, "playlistPanelVideoRenderer");

    const candidates: CandidateWithType[] = [];
    const seen = new Set<string>([cleanId]); // Exclude seed track itself

    for (const r of renderers) {
      const videoId = typeof r.videoId === "string" ? r.videoId : "";
      if (!videoId || seen.has(videoId)) continue;
      seen.add(videoId);

      const title = joinRuns(r.title) || "Unknown Track";
      const bylineRuns = (
        r.longBylineText as { runs?: Array<{ text?: string }> } | undefined
      )?.runs;
      const artistRaw =
        (Array.isArray(bylineRuns) && bylineRuns[0]?.text) ||
        joinRuns(r.shortBylineText) ||
        "Unknown Artist";
      const durText = joinRuns(r.lengthText);
      const parsedDur = parseDurationTextToMs(durText);
      const videoType = extractMusicVideoType(r);

      if (!isValidSingleTrack(title, artistRaw, parsedDur, videoType, opts)) {
        continue;
      }

      const artists = artistRaw
        .split(/\s*(?:,|&|feat\.|ft\.)\s*/i)
        .map((a) => a.trim())
        .filter(Boolean);

      const albumName =
        Array.isArray(bylineRuns) && bylineRuns[2]?.text
          ? bylineRuns[2].text.trim()
          : "";
      const durationMs = parsedDur || 210_000;

      const thumbs = (
        r.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined
      )?.thumbnails;
      const rawThumb =
        Array.isArray(thumbs) && thumbs.length > 0
          ? thumbs[thumbs.length - 1]?.url || ""
          : "";

      candidates.push({
        isAtv: videoType === "MUSIC_VIDEO_TYPE_ATV",
        track: {
          id: `yt:${videoId}`,
          uri: `yt:${videoId}`,
          youtubeId: videoId,
          source: "youtube",
          name: title,
          artists: artists.length > 0 ? artists : [artistRaw],
          albumName,
          albumArt: upgradeArtUrl(rawThumb),
          durationMs,
        },
      });
    }

    candidates.sort((a, b) => Number(b.isAtv) - Number(a.isAtv));
    return candidates.slice(0, limit).map((c) => c.track);
  } catch (err) {
    console.warn("[YTMusic] radio failed:", err);
    return [];
  }
}

/**
 * Resolves a single song (title + artist) to its best matching YouTube Music studio track.
 */
export async function resolveQueryToYouTubeTrack(
  title: string,
  artist?: string,
  opts: SingleTrackFilterOptions = { strictSingleTrack: true }
): Promise<SpotifyTrack | null> {
  const q = artist ? `${title} ${artist}` : title;
  const results = await searchYouTubeMusic(q, 5, opts);
  return results[0] || null;
}

/**
 * Resolves up to 10 specific { title, artist } song pairs in parallel into verified single studio tracks.
 */
export async function resolveBatchTracks(
  items: Array<{ title: string; artist: string }>,
  opts: SingleTrackFilterOptions = { strictSingleTrack: true }
): Promise<SpotifyTrack[]> {
  const slice = items
    .map((item) => ({
      title: String(item?.title || "").trim(),
      artist: String(item?.artist || "").trim(),
    }))
    .filter((item) => item.title.length > 0)
    .slice(0, 10);

  if (slice.length === 0) return [];

  const settled = await Promise.allSettled(
    slice.map((item) =>
      resolveQueryToYouTubeTrack(item.title, item.artist, {
        strictSingleTrack: true,
        ...opts,
      })
    )
  );

  const out: SpotifyTrack[] = [];
  const seenIds = new Set<string>();
  for (const res of settled) {
    if (res.status !== "fulfilled" || !res.value) continue;
    const t = res.value;
    const vid = t.youtubeId || t.uri;
    if (!vid || seenIds.has(vid)) continue;
    seenIds.add(vid);
    out.push(t);
  }
  return out;
}

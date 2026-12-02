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

export function extractYouTubeVideoId(uriOrId?: string | null): string | null {
  if (!uriOrId) return null;
  if (uriOrId.startsWith("yt:")) {
    const id = uriOrId.slice(3).trim();
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(uriOrId)) return uriOrId;
  return null;
}

/**
 * Search YouTube Music for real songs (no API key, no 10-track Dev Mode cap).
 */
export async function searchYouTubeMusic(
  query: string,
  limit = 12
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

    const tracks: SpotifyTrack[] = [];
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
      // Format is usually: "Artist A & Artist B • Album Name • 3:56" or "Song • Artist • 3:56"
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

      tracks.push({
        id: `yt:${videoId}`,
        uri: `yt:${videoId}`,
        youtubeId: videoId,
        source: "youtube",
        name: title,
        artists: artists.length > 0 ? artists : [artistStr],
        albumName,
        albumArt: upgradeArtUrl(rawThumb),
        durationMs: durationMs || 210_000,
      });

      if (tracks.length >= limit) break;
    }

    return tracks;
  } catch (err) {
    console.warn("[YTMusic] search failed:", err);
    return [];
  }
}

/**
 * Queries YouTube Music's real Radio / Up Next similarity graph (RDAMVM<videoId>)
 * to get genuinely similar tracks by vibe, energy, genre, and co-listening — NOT title keywords!
 */
export async function getYouTubeMusicRadio(
  seedVideoId: string,
  limit = 16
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

    const tracks: SpotifyTrack[] = [];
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
      const artists = artistRaw
        .split(/\s*(?:,|&|feat\.|ft\.)\s*/i)
        .map((a) => a.trim())
        .filter(Boolean);

      const albumName =
        Array.isArray(bylineRuns) && bylineRuns[2]?.text
          ? bylineRuns[2].text.trim()
          : "";
      const durText = joinRuns(r.lengthText);
      const durationMs = parseDurationTextToMs(durText) || 210_000;

      const thumbs = (
        r.thumbnail as { thumbnails?: Array<{ url?: string }> } | undefined
      )?.thumbnails;
      const rawThumb =
        Array.isArray(thumbs) && thumbs.length > 0
          ? thumbs[thumbs.length - 1]?.url || ""
          : "";

      tracks.push({
        id: `yt:${videoId}`,
        uri: `yt:${videoId}`,
        youtubeId: videoId,
        source: "youtube",
        name: title,
        artists: artists.length > 0 ? artists : [artistRaw],
        albumName,
        albumArt: upgradeArtUrl(rawThumb),
        durationMs,
      });

      if (tracks.length >= limit) break;
    }

    return tracks;
  } catch (err) {
    console.warn("[YTMusic] radio failed:", err);
    return [];
  }
}

/**
 * Resolves any track (e.g. from an imported Spotify playlist) to its best matching YouTube Music videoId.
 */
export async function resolveQueryToYouTubeTrack(
  title: string,
  artist?: string
): Promise<SpotifyTrack | null> {
  const q = artist ? `${title} ${artist}` : title;
  const results = await searchYouTubeMusic(q, 3);
  return results[0] || null;
}

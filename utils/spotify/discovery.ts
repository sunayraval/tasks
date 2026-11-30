// Real human-graph music discovery via Last.fm API (track.getSimilar, artist.getSimilar, tag.getTopTracks)

export interface SimilarTrackCandidate {
  name: string;
  artist: string;
  match?: number;
}

export interface SimilarArtistCandidate {
  name: string;
  match?: number;
}

const LASTFM_BASE = "https://ws.audioscrobbler.com/2.0/";

export async function getLastFmSimilarTracks(
  artist: string,
  track: string,
  apiKey: string,
  limit = 10
): Promise<SimilarTrackCandidate[]> {
  if (!apiKey || !artist.trim() || !track.trim()) return [];
  try {
    const params = new URLSearchParams({
      method: "track.getsimilar",
      artist: artist.trim(),
      track: track.trim(),
      api_key: apiKey.trim(),
      format: "json",
      autocorrect: "1",
      limit: String(Math.min(15, Math.max(1, limit))),
    });
    const res = await fetch(`${LASTFM_BASE}?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = data?.similartracks?.track;
    if (!Array.isArray(list)) return [];
    return list
      .map(
        (t: {
          name?: string;
          artist?: { name?: string };
          match?: number | string;
        }) => ({
          name: String(t?.name || "").trim(),
          artist: String(t?.artist?.name || "").trim(),
          match: Number(t?.match) || 0,
        })
      )
      .filter((t: SimilarTrackCandidate) => Boolean(t.name && t.artist));
  } catch {
    return [];
  }
}

export async function getLastFmSimilarArtists(
  artist: string,
  apiKey: string,
  limit = 8
): Promise<SimilarArtistCandidate[]> {
  if (!apiKey || !artist.trim()) return [];
  try {
    const params = new URLSearchParams({
      method: "artist.getsimilar",
      artist: artist.trim(),
      api_key: apiKey.trim(),
      format: "json",
      autocorrect: "1",
      limit: String(Math.min(12, Math.max(1, limit))),
    });
    const res = await fetch(`${LASTFM_BASE}?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = data?.similarartists?.artist;
    if (!Array.isArray(list)) return [];
    return list
      .map((a: { name?: string; match?: number | string }) => ({
        name: String(a?.name || "").trim(),
        match: Number(a?.match) || 0,
      }))
      .filter((a: SimilarArtistCandidate) => Boolean(a.name));
  } catch {
    return [];
  }
}

export async function getLastFmTagTopTracks(
  tag: string,
  apiKey: string,
  limit = 10
): Promise<SimilarTrackCandidate[]> {
  if (!apiKey || !tag.trim()) return [];
  try {
    const params = new URLSearchParams({
      method: "tag.gettoptracks",
      tag: tag.trim(),
      api_key: apiKey.trim(),
      format: "json",
      limit: String(Math.min(15, Math.max(1, limit))),
    });
    const res = await fetch(`${LASTFM_BASE}?${params.toString()}`, {
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = data?.tracks?.track;
    if (!Array.isArray(list)) return [];
    return list
      .map((t: { name?: string; artist?: { name?: string } }) => ({
        name: String(t?.name || "").trim(),
        artist: String(t?.artist?.name || "").trim(),
      }))
      .filter((t: SimilarTrackCandidate) => Boolean(t.name && t.artist));
  } catch {
    return [];
  }
}

import type {
  SpotifyDevice,
  SpotifyPlaylist,
  SpotifyTrack,
} from "@/types/spotify";

interface RawSpotifyTrack {
  id?: string;
  uri?: string;
  name?: string;
  artists?: Array<{ name?: string }>;
  album?: {
    name?: string;
    images?: Array<{ url?: string }>;
  };
  duration_ms?: number;
  external_urls?: { spotify?: string };
}

export function normalizeSpotifyTrack(raw: RawSpotifyTrack): SpotifyTrack | null {
  if (!raw || !raw.uri || !raw.name) return null;
  return {
    id: raw.id || raw.uri,
    uri: raw.uri,
    name: raw.name,
    artists: Array.isArray(raw.artists)
      ? raw.artists.map((a) => a.name || "Unknown").filter(Boolean)
      : ["Unknown Artist"],
    albumName: raw.album?.name || "",
    albumArt:
      raw.album?.images?.[1]?.url ||
      raw.album?.images?.[0]?.url ||
      raw.album?.images?.[2]?.url ||
      "",
    durationMs: Number(raw.duration_ms) || 0,
    externalUrl: raw.external_urls?.spotify,
  };
}

async function spotifyFetch(
  accessToken: string,
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  return fetch(`https://api.spotify.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init.body ? { "Content-Type": "application/json" } : {}),
      ...(init.headers || {}),
    },
  });
}

export async function searchSpotifyTracks(
  accessToken: string,
  query: string,
  limit = 10,
  offset = 0
): Promise<SpotifyTrack[]> {
  if (!query.trim()) return [];
  // Spotify Dev Mode Web API enforces limit <= 10 on GET /v1/search
  const safeLimit = Math.min(10, Math.max(1, Math.round(limit)));
  const params = new URLSearchParams({
    q: query.trim(),
    type: "track",
    limit: String(safeLimit),
  });
  if (offset > 0) params.set("offset", String(Math.round(offset)));
  const res = await spotifyFetch(accessToken, `/search?${params.toString()}`);
  if (!res.ok) {
    console.warn(`[Spotify] /search failed (${res.status}) for "${query}"`);
    return [];
  }
  const data = await res.json();
  const items: RawSpotifyTrack[] = data?.tracks?.items || [];
  return items
    .map(normalizeSpotifyTrack)
    .filter((t): t is SpotifyTrack => t !== null);
}

export async function getUserPlaylists(
  accessToken: string,
  limit = 25
): Promise<SpotifyPlaylist[]> {
  const res = await spotifyFetch(accessToken, `/me/playlists?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map(
    (p: {
      id: string;
      uri: string;
      name: string;
      description?: string;
      images?: Array<{ url?: string }>;
      tracks?: { total?: number };
      owner?: { display_name?: string };
    }): SpotifyPlaylist => ({
      id: p.id,
      uri: p.uri,
      name: p.name,
      description: p.description || "",
      imageUrl: p.images?.[0]?.url || "",
      trackCount: p.tracks?.total || 0,
      ownerName: p.owner?.display_name,
    })
  );
}

export async function getPlaylistTracks(
  accessToken: string,
  playlistId: string,
  limit = 35
): Promise<SpotifyTrack[]> {
  const res = await spotifyFetch(
    accessToken,
    `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${limit}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .map((i: { track?: RawSpotifyTrack }) =>
      i.track ? normalizeSpotifyTrack(i.track) : null
    )
    .filter((t: SpotifyTrack | null): t is SpotifyTrack => t !== null);
}

export async function getLikedTracks(
  accessToken: string,
  limit = 30
): Promise<SpotifyTrack[]> {
  const res = await spotifyFetch(accessToken, `/me/tracks?limit=${limit}`);
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .map((i: { track?: RawSpotifyTrack }) =>
      i.track ? normalizeSpotifyTrack(i.track) : null
    )
    .filter((t: SpotifyTrack | null): t is SpotifyTrack => t !== null);
}

export async function getRecentlyPlayedTracks(
  accessToken: string,
  limit = 20
): Promise<SpotifyTrack[]> {
  const res = await spotifyFetch(
    accessToken,
    `/me/player/recently-played?limit=${limit}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  const seen = new Set<string>();
  const out: SpotifyTrack[] = [];
  for (const item of items) {
    const t = normalizeSpotifyTrack(item.track);
    if (t && !seen.has(t.uri)) {
      seen.add(t.uri);
      out.push(t);
    }
  }
  return out;
}

export async function getSpotifyDevices(
  accessToken: string
): Promise<SpotifyDevice[]> {
  const res = await spotifyFetch(accessToken, "/me/player/devices");
  if (!res.ok) return [];
  const data = await res.json();
  return Array.isArray(data?.devices) ? data.devices : [];
}

export function getTrackDedupeKey(track: Pick<SpotifyTrack, "name" | "artists">): string {
  const cleanName = track.name
    .toLowerCase()
    .replace(/\s*\([^)]*(?:remaster|deluxe|edition|version|feat\.|ft\.|explicit|clean|bonus|radio edit)[^)]*\)/gi, "")
    .replace(/\s*-\s*(?:remaster|deluxe|single|radio edit|explicit|clean).*$/gi, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  const primaryArtist = (track.artists[0] || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${cleanName}::${primaryArtist}`;
}

export async function getSpotifyQueue(
  accessToken: string
): Promise<{ current: SpotifyTrack | null; queue: SpotifyTrack[] }> {
  const res = await spotifyFetch(accessToken, "/me/player/queue");
  if (!res.ok) return { current: null, queue: [] };
  const data = await res.json();
  const current = data?.currently_playing
    ? normalizeSpotifyTrack(data.currently_playing)
    : null;
  const rawQueue: RawSpotifyTrack[] = Array.isArray(data?.queue)
    ? data.queue
    : [];
  const normalized = rawQueue
    .slice(0, 25)
    .map(normalizeSpotifyTrack)
    .filter((t): t is SpotifyTrack => t !== null);

  // Spotify pads the queue array with copies of the same track when repeat is on
  // or when only 1 track is in context — collapse consecutive duplicates cleanly.
  const deduped: SpotifyTrack[] = [];
  for (const t of normalized) {
    const prev = deduped[deduped.length - 1];
    if (prev && (prev.uri === t.uri || getTrackDedupeKey(prev) === getTrackDedupeKey(t))) {
      continue;
    }
    deduped.push(t);
    if (deduped.length >= 20) break;
  }
  return { current, queue: deduped };
}

export async function transferSpotifyPlayback(
  accessToken: string,
  deviceId: string,
  play = false
): Promise<boolean> {
  const res = await spotifyFetch(accessToken, "/me/player", {
    method: "PUT",
    body: JSON.stringify({ device_ids: [deviceId], play }),
  });
  return res.ok || res.status === 204;
}

export async function playSpotify(
  accessToken: string,
  opts: {
    deviceId?: string | null;
    uris?: string[];
    contextUri?: string;
    offsetUri?: string;
  } = {}
): Promise<boolean> {
  const qs = opts.deviceId
    ? `?device_id=${encodeURIComponent(opts.deviceId)}`
    : "";
  const body: Record<string, unknown> = {};
  if (opts.uris && opts.uris.length > 0) body.uris = opts.uris;
  if (opts.contextUri) body.context_uri = opts.contextUri;
  if (opts.offsetUri) body.offset = { uri: opts.offsetUri };

  const res = await spotifyFetch(accessToken, `/me/player/play${qs}`, {
    method: "PUT",
    body: Object.keys(body).length > 0 ? JSON.stringify(body) : undefined,
  });
  return res.ok || res.status === 204;
}

export async function pauseSpotify(
  accessToken: string,
  deviceId?: string | null
): Promise<boolean> {
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : "";
  const res = await spotifyFetch(accessToken, `/me/player/pause${qs}`, {
    method: "PUT",
  });
  return res.ok || res.status === 204;
}

export async function nextSpotifyTrack(
  accessToken: string,
  deviceId?: string | null
): Promise<boolean> {
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : "";
  const res = await spotifyFetch(accessToken, `/me/player/next${qs}`, {
    method: "POST",
  });
  return res.ok || res.status === 204;
}

export async function prevSpotifyTrack(
  accessToken: string,
  deviceId?: string | null
): Promise<boolean> {
  const qs = deviceId ? `?device_id=${encodeURIComponent(deviceId)}` : "";
  const res = await spotifyFetch(accessToken, `/me/player/previous${qs}`, {
    method: "POST",
  });
  return res.ok || res.status === 204;
}

export async function queueSpotifyTrack(
  accessToken: string,
  trackUri: string,
  deviceId?: string | null
): Promise<boolean> {
  const params = new URLSearchParams({ uri: trackUri });
  if (deviceId) params.set("device_id", deviceId);
  const res = await spotifyFetch(
    accessToken,
    `/me/player/queue?${params.toString()}`,
    { method: "POST" }
  );
  return res.ok || res.status === 204;
}

export async function setSpotifyVolume(
  accessToken: string,
  volumePercent: number,
  deviceId?: string | null
): Promise<boolean> {
  const clamped = Math.min(100, Math.max(0, Math.round(volumePercent)));
  const params = new URLSearchParams({ volume_percent: String(clamped) });
  if (deviceId) params.set("device_id", deviceId);
  const res = await spotifyFetch(
    accessToken,
    `/me/player/volume?${params.toString()}`,
    { method: "PUT" }
  );
  return res.ok || res.status === 204;
}

export async function setSpotifyShuffle(
  accessToken: string,
  state: boolean,
  deviceId?: string | null
): Promise<boolean> {
  const params = new URLSearchParams({ state: String(state) });
  if (deviceId) params.set("device_id", deviceId);
  const res = await spotifyFetch(
    accessToken,
    `/me/player/shuffle?${params.toString()}`,
    { method: "PUT" }
  );
  return res.ok || res.status === 204;
}

export async function setSpotifyRepeat(
  accessToken: string,
  state: "off" | "track" | "context",
  deviceId?: string | null
): Promise<boolean> {
  const params = new URLSearchParams({ state });
  if (deviceId) params.set("device_id", deviceId);
  const res = await spotifyFetch(
    accessToken,
    `/me/player/repeat?${params.toString()}`,
    { method: "PUT" }
  );
  return res.ok || res.status === 204;
}

export async function seekSpotifyPosition(
  accessToken: string,
  positionMs: number,
  deviceId?: string | null
): Promise<boolean> {
  const params = new URLSearchParams({
    position_ms: String(Math.max(0, Math.round(positionMs))),
  });
  if (deviceId) params.set("device_id", deviceId);
  const res = await spotifyFetch(
    accessToken,
    `/me/player/seek?${params.toString()}`,
    { method: "PUT" }
  );
  return res.ok || res.status === 204;
}

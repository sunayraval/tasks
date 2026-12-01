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
      items?: { total?: number };
      owner?: { display_name?: string };
    }): SpotifyPlaylist => ({
      id: p.id,
      uri: p.uri,
      name: p.name,
      description: p.description || "",
      imageUrl: p.images?.[0]?.url || "",
      // Spotify 2026 Dev Mode renamed `tracks` -> `items` on playlist objects
      trackCount: Number(p.items?.total ?? p.tracks?.total ?? 0),
      ownerName: p.owner?.display_name,
    })
  );
}

export async function getPlaylistTracks(
  accessToken: string,
  playlistId: string,
  limit = 35
): Promise<SpotifyTrack[]> {
  const safeLimit = Math.min(50, Math.max(1, limit));
  // Spotify 2026 Dev Mode renamed /playlists/{id}/tracks -> /playlists/{id}/items (with `item` field)
  let res = await spotifyFetch(
    accessToken,
    `/playlists/${encodeURIComponent(playlistId)}/items?limit=${safeLimit}`
  );
  if (!res.ok) {
    res = await spotifyFetch(
      accessToken,
      `/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${safeLimit}`
    );
  }
  if (!res.ok) return [];
  const data = await res.json();
  const entries = Array.isArray(data?.items) ? data.items : [];
  return entries
    .map((entry: { item?: RawSpotifyTrack; track?: RawSpotifyTrack }) => {
      const raw = entry.item || entry.track;
      return raw ? normalizeSpotifyTrack(raw) : null;
    })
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

export async function getCurrentPlaybackState(accessToken: string): Promise<{
  isPlaying: boolean;
  track: SpotifyTrack | null;
  positionMs: number;
  durationMs: number;
  shuffleState: boolean;
  repeatState: "off" | "track" | "context";
  deviceId: string | null;
  deviceName: string | null;
  volumePercent: number | null;
} | null> {
  const res = await spotifyFetch(accessToken, "/me/player");
  if (!res.ok || res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!data) return null;
  const track = data?.item ? normalizeSpotifyTrack(data.item) : null;
  const rep: "off" | "track" | "context" =
    data?.repeat_state === "track" || data?.repeat_state === "context"
      ? data.repeat_state
      : "off";
  return {
    isPlaying: Boolean(data?.is_playing),
    track,
    positionMs: Number(data?.progress_ms) || 0,
    durationMs: track?.durationMs || Number(data?.item?.duration_ms) || 0,
    shuffleState: Boolean(data?.shuffle_state),
    repeatState: rep,
    deviceId: data?.device?.id || null,
    deviceName: data?.device?.name || null,
    volumePercent:
      typeof data?.device?.volume_percent === "number"
        ? data.device.volume_percent
        : null,
  };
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

/**
 * Finds the best available Spotify playback device and transfers/wakes it
 * so play/queue calls succeed without the user manually opening Spotify first.
 */
export async function ensureActiveSpotifyDevice(
  accessToken: string,
  preferredDeviceId?: string | null
): Promise<{ deviceId: string | null; deviceName: string | null }> {
  const devices = await getSpotifyDevices(accessToken);
  if (devices.length === 0) {
    return { deviceId: preferredDeviceId || null, deviceName: null };
  }

  const isKite = (d: SpotifyDevice) =>
    d.name.toLowerCase().includes("kite player");

  const active = devices.find((d) => d.is_active);
  const preferred = preferredDeviceId
    ? devices.find((d) => d.id === preferredDeviceId)
    : undefined;
  const nativeDevice = devices.find((d) => !isKite(d));
  const kiteDevice = devices.find((d) => isKite(d));

  // Priority:
  // 1) Explicitly active device (whatever the user is already listening on)
  // 2) Preferred device if it's a native device, OR if no native device is online
  // 3) Any online native Spotify app (Desktop/Phone/Speaker — never blocked by browser autoplay/DRM)
  // 4) Browser "kite player" Web Playback SDK
  const chosen =
    active ||
    (preferred && (!isKite(preferred) || !nativeDevice) ? preferred : undefined) ||
    nativeDevice ||
    kiteDevice ||
    devices[0];

  if (!chosen?.id) {
    return { deviceId: null, deviceName: null };
  }

  if (!chosen.is_active) {
    await transferSpotifyPlayback(accessToken, chosen.id, false);
    await new Promise((r) => setTimeout(r, 350));
  }
  return { deviceId: chosen.id, deviceName: chosen.name };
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
  const buildBody = () => {
    const b: Record<string, unknown> = {};
    if (opts.uris && opts.uris.length > 0) b.uris = opts.uris;
    if (opts.contextUri) b.context_uri = opts.contextUri;
    if (opts.offsetUri) b.offset = { uri: opts.offsetUri };
    return Object.keys(b).length > 0 ? JSON.stringify(b) : undefined;
  };

  const attempt = async (devId?: string | null): Promise<Response> => {
    const qs = devId ? `?device_id=${encodeURIComponent(devId)}` : "";
    return spotifyFetch(accessToken, `/me/player/play${qs}`, {
      method: "PUT",
      body: buildBody(),
    });
  };

  let res = await attempt(opts.deviceId);
  if (res.ok || res.status === 204) return true;

  // Self-heal on 404 (no active device / stale device) by waking the best available device and retrying
  if (res.status === 404 || res.status === 403 || !opts.deviceId) {
    const resolved = await ensureActiveSpotifyDevice(accessToken, opts.deviceId);
    if (resolved.deviceId) {
      res = await attempt(resolved.deviceId);
      if (res.ok || res.status === 204) return true;
      // One more try without device_id after transfer completed
      res = await attempt(null);
      if (res.ok || res.status === 204) return true;
    }
  }

  console.warn(`[Spotify] /me/player/play failed (${res.status})`);
  return false;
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
  const attempt = async (devId?: string | null): Promise<Response> => {
    const params = new URLSearchParams({ uri: trackUri });
    if (devId) params.set("device_id", devId);
    return spotifyFetch(
      accessToken,
      `/me/player/queue?${params.toString()}`,
      { method: "POST" }
    );
  };

  let res = await attempt(deviceId);
  if (res.ok || res.status === 204) return true;

  if (res.status === 404 || res.status === 403 || !deviceId) {
    const resolved = await ensureActiveSpotifyDevice(accessToken, deviceId);
    if (resolved.deviceId) {
      res = await attempt(resolved.deviceId);
      if (res.ok || res.status === 204) return true;
    }
  }
  return false;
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

export async function searchSpotifyAlbums(
  accessToken: string,
  query: string,
  limit = 8
): Promise<import("@/types/spotify").SpotifyAlbum[]> {
  if (!query.trim()) return [];
  const safeLimit = Math.min(10, Math.max(1, Math.round(limit)));
  const params = new URLSearchParams({
    q: query.trim(),
    type: "album",
    limit: String(safeLimit),
  });
  const res = await spotifyFetch(accessToken, `/search?${params.toString()}`);
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.albums?.items) ? data.albums.items : [];
  return items.map(
    (a: {
      id: string;
      uri: string;
      name: string;
      artists?: Array<{ name?: string }>;
      images?: Array<{ url?: string }>;
      release_date?: string;
      total_tracks?: number;
    }) => ({
      id: a.id,
      uri: a.uri,
      name: a.name,
      artists: (a.artists || []).map((x) => x.name || "").filter(Boolean),
      imageUrl: a.images?.[1]?.url || a.images?.[0]?.url || "",
      releaseDate: a.release_date,
      totalTracks: a.total_tracks,
    })
  );
}

export async function searchSpotifyArtists(
  accessToken: string,
  query: string,
  limit = 6
): Promise<import("@/types/spotify").SpotifyArtist[]> {
  if (!query.trim()) return [];
  const safeLimit = Math.min(10, Math.max(1, Math.round(limit)));
  const params = new URLSearchParams({
    q: query.trim(),
    type: "artist",
    limit: String(safeLimit),
  });
  const res = await spotifyFetch(accessToken, `/search?${params.toString()}`);
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.artists?.items) ? data.artists.items : [];
  return items.map(
    (a: {
      id: string;
      uri: string;
      name: string;
      images?: Array<{ url?: string }>;
      genres?: string[];
      followers?: { total?: number };
    }) => ({
      id: a.id,
      uri: a.uri,
      name: a.name,
      imageUrl: a.images?.[1]?.url || a.images?.[0]?.url || "",
      genres: Array.isArray(a.genres) ? a.genres : [],
      followers: a.followers?.total,
    })
  );
}

export async function getAlbumTracks(
  accessToken: string,
  albumId: string,
  albumName = "",
  albumArt = ""
): Promise<SpotifyTrack[]> {
  const res = await spotifyFetch(
    accessToken,
    `/albums/${encodeURIComponent(albumId)}/tracks?limit=30`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items
    .filter((i: { uri?: string; name?: string }) => Boolean(i?.uri && i?.name))
    .map(
      (i: {
        id?: string;
        uri: string;
        name: string;
        artists?: Array<{ name?: string }>;
        duration_ms?: number;
      }): SpotifyTrack => ({
        id: i.id || i.uri,
        uri: i.uri,
        name: i.name,
        artists: (i.artists || []).map((a) => a.name || "").filter(Boolean),
        albumName,
        albumArt,
        durationMs: Number(i.duration_ms) || 0,
      })
    );
}

export async function getUserTopTracks(
  accessToken: string,
  limit = 15,
  timeRange: "short_term" | "medium_term" | "long_term" = "short_term"
): Promise<SpotifyTrack[]> {
  const res = await spotifyFetch(
    accessToken,
    `/me/top/tracks?limit=${Math.min(20, Math.max(1, limit))}&time_range=${timeRange}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const items: RawSpotifyTrack[] = Array.isArray(data?.items) ? data.items : [];
  return items
    .map(normalizeSpotifyTrack)
    .filter((t): t is SpotifyTrack => t !== null);
}

export async function getUserTopArtists(
  accessToken: string,
  limit = 10,
  timeRange: "short_term" | "medium_term" | "long_term" = "short_term"
): Promise<import("@/types/spotify").SpotifyArtist[]> {
  const res = await spotifyFetch(
    accessToken,
    `/me/top/artists?limit=${Math.min(20, Math.max(1, limit))}&time_range=${timeRange}`
  );
  if (!res.ok) return [];
  const data = await res.json();
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map(
    (a: {
      id: string;
      uri: string;
      name: string;
      images?: Array<{ url?: string }>;
      genres?: string[];
      followers?: { total?: number };
    }) => ({
      id: a.id,
      uri: a.uri,
      name: a.name,
      imageUrl: a.images?.[1]?.url || a.images?.[0]?.url || "",
      genres: Array.isArray(a.genres) ? a.genres : [],
      followers: a.followers?.total,
    })
  );
}

export async function checkSavedTracks(
  accessToken: string,
  trackIds: string[]
): Promise<Record<string, boolean>> {
  const clean = trackIds.filter(Boolean).slice(0, 50);
  if (clean.length === 0) return {};
  const res = await spotifyFetch(
    accessToken,
    `/me/tracks/contains?ids=${encodeURIComponent(clean.join(","))}`
  );
  if (!res.ok) return {};
  const flags: boolean[] = await res.json();
  const map: Record<string, boolean> = {};
  clean.forEach((id, i) => {
    map[id] = Boolean(flags[i]);
  });
  return map;
}

export async function saveSpotifyTrack(
  accessToken: string,
  trackId: string
): Promise<boolean> {
  if (!trackId) return false;
  const res = await spotifyFetch(
    accessToken,
    `/me/tracks?ids=${encodeURIComponent(trackId)}`,
    { method: "PUT" }
  );
  return res.ok || res.status === 204;
}

export async function removeSpotifyTrack(
  accessToken: string,
  trackId: string
): Promise<boolean> {
  if (!trackId) return false;
  const res = await spotifyFetch(
    accessToken,
    `/me/tracks?ids=${encodeURIComponent(trackId)}`,
    { method: "DELETE" }
  );
  return res.ok || res.status === 204;
}

export async function createSpotifyPlaylistWithTracks(
  accessToken: string,
  name: string,
  description: string,
  trackUris: string[]
): Promise<{ ok: boolean; id?: string; uri?: string; name?: string }> {
  const meRes = await spotifyFetch(accessToken, "/me");
  if (!meRes.ok) return { ok: false };
  const me = await meRes.json();
  const userId = me?.id;
  if (!userId) return { ok: false };

  const createRes = await spotifyFetch(
    accessToken,
    `/users/${encodeURIComponent(userId)}/playlists`,
    {
      method: "POST",
      body: JSON.stringify({
        name: name.trim() || "Kite DJ Mix",
        description: description.trim() || "Curated by Kite DJ",
        public: false,
      }),
    }
  );
  if (!createRes.ok) return { ok: false };
  const created = await createRes.json();
  if (created?.id && trackUris.length > 0) {
    const addRes = await spotifyFetch(
      accessToken,
      `/playlists/${encodeURIComponent(created.id)}/items`,
      {
        method: "POST",
        body: JSON.stringify({ uris: trackUris.slice(0, 50) }),
      }
    );
    if (!addRes.ok) {
      await spotifyFetch(
        accessToken,
        `/playlists/${encodeURIComponent(created.id)}/tracks`,
        {
          method: "POST",
          body: JSON.stringify({ uris: trackUris.slice(0, 50) }),
        }
      );
    }
  }
  return {
    ok: true,
    id: created?.id,
    uri: created?.uri,
    name: created?.name,
  };
}

"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  SpotifyAlbum,
  SpotifyArtist,
  SpotifyDiscoveryRatio,
  SpotifyDJVoice,
  SpotifyEnergyArc,
  SpotifyPlaylist,
  SpotifyTrack,
  WorkspaceConfig,
} from "@/types/taskit";
import { useSpotify } from "@/components/player/SpotifyProvider";
import { getSpotifyRedirectUri } from "@/utils/spotify/auth";
import {
  getAlbumTracks,
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  getUserTopTracks,
  searchSpotifyAlbums,
  searchSpotifyArtists,
  searchSpotifyTracks,
} from "@/utils/spotify/api";
import {
  ArrowDown,
  ArrowUp,
  AudioWaveform,
  Bluetooth,
  Car,
  Check,
  Clock,
  Copy,
  Disc3,
  Flame,
  GripVertical,
  Heart,
  Infinity as InfinityIcon,
  Laptop2,
  ListMusic,
  Loader2,
  Mic,
  MicOff,
  Music,
  Pause,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  RotateCcw,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlink,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

interface MyPlayerViewProps {
  workspaceConfig: WorkspaceConfig;
  onShowToast: (msg: string) => void;
}

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

type BrowseMode = "search" | "liked" | "recent" | "top" | "playlist" | "album";
type CommandMode = "dj" | "search";

const BLEND_STEPS: Array<0 | 4 | 6 | 8> = [0, 4, 6, 8];

export const MyPlayerView: React.FC<MyPlayerViewProps> = React.memo(
  ({ workspaceConfig, onShowToast }) => {
    const {
      auth,
      isConnected,
      isPremium,
      sdkReady,
      activeDeck,
      isCrossfading,
      playback,
      devices,
      playlists,
      queue,
      queueDirty,
      canUndoQueue,
      undoQueueChange,
      togglePinQueueItem,
      clearDjQueueOnly,
      playQueueItemAt,
      likedTrackIds,
      djBusy,
      djSpeaking,
      lastDjMessage,
      djHistory,
      djPrefs,
      updateDjPrefs,
      sessionFeedback,
      djVoice,
      setDjVoice,
      blendSeconds,
      setBlendSeconds,
      infiniteRadio,
      setInfiniteRadio,
      autoRefilling,
      radioMode,
      setRadioMode,
      tracksUntilRadioBreak,
      triggerRadioBreakNow,
      handsFreeEnabled,
      setHandsFreeEnabled,
      carBluetoothMode,
      setCarBluetoothMode,
      voiceReplyEnabled,
      setVoiceReplyEnabled,
      voiceSupported,
      voiceStatus,
      voiceMicActive,
      voiceError,
      voiceTranscript,
      voiceHeardPreview,
      triggerVoiceListen,
      connectWithClientId,
      disconnect,
      getValidAccessToken,
      refreshLibraryAndQueue,
      playTrack,
      playPlaylist,
      enqueueTrack,
      reorderQueue,
      removeFromQueue,
      clearQueue,
      toggleLikeTrack,
      togglePlayPause,
      skipNext,
      skipPrev,
      seekTo,
      changeVolume,
      toggleShuffle,
      cycleRepeat,
      selectDevice,
      executeDJCommand,
    } = useSpotify();

    const [dragQueueIdx, setDragQueueIdx] = useState<number | null>(null);
    const [djTunerOpen, setDjTunerOpen] = useState(false);
    const [driveModeOpen, setDriveModeOpen] = useState(false);

    // Keep screen awake while Drive Mode is open (Screen Wake Lock API)
    useEffect(() => {
      if (!driveModeOpen || typeof navigator === "undefined") return;
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
      };
      let sentinel: { release: () => Promise<void> } | null = null;
      nav.wakeLock
        ?.request("screen")
        .then((s) => {
          sentinel = s;
        })
        .catch(() => {});
      return () => {
        sentinel?.release().catch(() => {});
      };
    }, [driveModeOpen]);

    // Setup state
    const [clientIdDraft, setClientIdDraft] = useState(
      workspaceConfig.spotifyClientId || ""
    );
    const [copiedRedirect, setCopiedRedirect] = useState(false);

    // Command bar mode: AI DJ vs Multi-Entity Spotify Search
    const [commandMode, setCommandMode] = useState<CommandMode>("dj");
    const [djInput, setDjInput] = useState("");
    const [searchQuery, setSearchQuery] = useState("");

    // Library & search results state
    const [browseMode, setBrowseMode] = useState<BrowseMode>("recent");
    const [activePlaylist, setActivePlaylist] =
      useState<SpotifyPlaylist | null>(null);
    const [activeAlbum, setActiveAlbum] = useState<SpotifyAlbum | null>(null);
    const [tracks, setTracks] = useState<SpotifyTrack[]>([]);
    const [searchArtists, setSearchArtists] = useState<SpotifyArtist[]>([]);
    const [searchAlbums, setSearchAlbums] = useState<SpotifyAlbum[]>([]);
    const [loadingTracks, setLoadingTracks] = useState(false);

    useEffect(() => {
      if (workspaceConfig.spotifyClientId && !clientIdDraft) {
        setClientIdDraft(workspaceConfig.spotifyClientId);
      }
    }, [workspaceConfig.spotifyClientId, clientIdDraft]);

    const redirectUri = getSpotifyRedirectUri();

    const loadRecent = useCallback(async () => {
      const token = await getValidAccessToken();
      if (!token) return;
      setLoadingTracks(true);
      try {
        const list = await getRecentlyPlayedTracks(token, 24);
        setTracks(list);
      } finally {
        setLoadingTracks(false);
      }
    }, [getValidAccessToken]);

    const loadLiked = useCallback(async () => {
      const token = await getValidAccessToken();
      if (!token) return;
      setLoadingTracks(true);
      try {
        const list = await getLikedTracks(token, 30);
        setTracks(list);
      } finally {
        setLoadingTracks(false);
      }
    }, [getValidAccessToken]);

    const loadTop = useCallback(async () => {
      const token = await getValidAccessToken();
      if (!token) return;
      setLoadingTracks(true);
      try {
        const list = await getUserTopTracks(token, 20, "short_term");
        setTracks(list);
      } finally {
        setLoadingTracks(false);
      }
    }, [getValidAccessToken]);

    const loadPlaylist = useCallback(
      async (pl: SpotifyPlaylist) => {
        const token = await getValidAccessToken();
        if (!token) return;
        setActivePlaylist(pl);
        setActiveAlbum(null);
        setBrowseMode("playlist");
        setLoadingTracks(true);
        try {
          const list = await getPlaylistTracks(token, pl.id, 35);
          setTracks(list);
        } finally {
          setLoadingTracks(false);
        }
      },
      [getValidAccessToken]
    );

    const loadAlbum = useCallback(
      async (album: SpotifyAlbum) => {
        const token = await getValidAccessToken();
        if (!token) return;
        setActiveAlbum(album);
        setActivePlaylist(null);
        setBrowseMode("album");
        setLoadingTracks(true);
        try {
          const list = await getAlbumTracks(
            token,
            album.id,
            album.name,
            album.imageUrl
          );
          setTracks(list);
        } finally {
          setLoadingTracks(false);
        }
      },
      [getValidAccessToken]
    );

    const runMultiSearch = useCallback(
      async (qOverride?: string) => {
        const q = (qOverride ?? searchQuery).trim();
        if (!q) return;
        setBrowseMode("search");
        setActivePlaylist(null);
        setActiveAlbum(null);
        setLoadingTracks(true);
        try {
          const token = await getValidAccessToken();
          const [ytRes, aList, alList] = await Promise.all([
            fetch(`/api/music/search?q=${encodeURIComponent(q)}&limit=16`)
              .then((r) => (r.ok ? r.json() : { tracks: [] }))
              .catch(() => ({ tracks: [] })),
            token ? searchSpotifyArtists(token, q, 5).catch(() => []) : Promise.resolve([]),
            token ? searchSpotifyAlbums(token, q, 6).catch(() => []) : Promise.resolve([]),
          ]);
          const ytTracks: SpotifyTrack[] = Array.isArray(ytRes.tracks)
            ? ytRes.tracks
            : [];
          if (ytTracks.length > 0) {
            setTracks(ytTracks);
          } else if (token) {
            const spFallback = await searchSpotifyTracks(token, q, 10).catch(
              () => []
            );
            setTracks(spFallback);
          } else {
            setTracks([]);
          }
          setSearchArtists(aList);
          setSearchAlbums(alList);
        } finally {
          setLoadingTracks(false);
        }
      },
      [getValidAccessToken, searchQuery]
    );

    useEffect(() => {
      if (isConnected) {
        loadRecent();
      }
    }, [isConnected, loadRecent]);

    // Tactile player keyboard shortcuts when not typing in an input
    useEffect(() => {
      if (!isConnected) return;
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        if (e.altKey || e.metaKey || e.ctrlKey) return;

        if (e.code === "Space") {
          e.preventDefault();
          togglePlayPause();
        } else if (e.key === "l" || e.key === "L") {
          if (playback.track?.id) {
            toggleLikeTrack(playback.track.id, playback.track.name);
          }
        } else if (e.shiftKey && e.code === "ArrowRight") {
          e.preventDefault();
          skipNext();
        } else if (e.shiftKey && e.code === "ArrowLeft") {
          e.preventDefault();
          skipPrev();
        } else if (e.code === "ArrowRight" && playback.durationMs > 0) {
          e.preventDefault();
          seekTo(Math.min(playback.durationMs, playback.positionMs + 10_000));
        } else if (e.code === "ArrowLeft" && playback.durationMs > 0) {
          e.preventDefault();
          seekTo(Math.max(0, playback.positionMs - 10_000));
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [
      isConnected,
      togglePlayPause,
      toggleLikeTrack,
      skipNext,
      skipPrev,
      seekTo,
      playback.track?.id,
      playback.track?.name,
      playback.durationMs,
      playback.positionMs,
    ]);

    const handleConnect = async (e: React.FormEvent) => {
      e.preventDefault();
      const clean = clientIdDraft.trim();
      if (!clean || clean.length < 16) {
        onShowToast("Paste your Spotify Developer Client ID first.");
        return;
      }
      await connectWithClientId(clean);
    };

    const handleCopyRedirect = () => {
      navigator.clipboard?.writeText(redirectUri).catch(() => {});
      setCopiedRedirect(true);
      onShowToast("Copied Redirect URI to clipboard");
      setTimeout(() => setCopiedRedirect(false), 1800);
    };

    const handleDjSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!djInput.trim() || djBusy) return;
      const prompt = djInput.trim();
      setDjInput("");
      await executeDJCommand(prompt);
    };

    const handleCycleBlend = () => {
      const idx = BLEND_STEPS.indexOf(blendSeconds);
      const next = BLEND_STEPS[(idx + 1) % BLEND_STEPS.length];
      setBlendSeconds(next);
      onShowToast(
        next === 0
          ? "Auto-Blend turned off"
          : `Auto-Blend set to ${next}s smooth fade`
      );
    };

    // ─── DISCONNECTED / BYO CLIENT ID SETUP ─────────────────────────────────
    if (!isConnected) {
      return (
        <div className="flex-1 flex flex-col items-center justify-center py-8 px-2">
          <div className="w-full max-w-2xl rounded-3xl border theme-panel p-6 sm:p-8 shadow-2xl space-y-6">
            <div className="flex items-center gap-3.5">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/20 border border-emerald-400/35 flex items-center justify-center">
                <Music className="w-6 h-6 text-emerald-300" />
              </div>
              <div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                  my player
                </h1>
                <p className="text-xs sm:text-sm text-white/60">
                  Studio Spotify player · Autonomous AI DJ · Auto-Blend · NVIDIA NIM Voice
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-white/10 bg-black/30 p-4 space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-white/75">
                Quick 2-Step Spotify Developer Setup (PKCE — No Client Secret Needed)
              </div>
              <ol className="text-xs text-white/70 space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  Open{" "}
                  <a
                    href="https://developer.spotify.com/dashboard"
                    target="_blank"
                    rel="noreferrer"
                    className="text-emerald-300 underline hover:text-emerald-200"
                  >
                    Spotify Developer Dashboard
                  </a>{" "}
                  → create/open your app → check <strong>Web API</strong> &amp;{" "}
                  <strong>Web Playback SDK</strong> → paste this exact{" "}
                  <strong>Redirect URI</strong>:
                </li>
              </ol>

              <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-2">
                <code className="flex-1 text-[11px] text-emerald-200 truncate font-mono">
                  {redirectUri}
                </code>
                <button
                  type="button"
                  onClick={handleCopyRedirect}
                  className="inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-medium text-white transition-colors shrink-0"
                >
                  {copiedRedirect ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-300" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy
                    </>
                  )}
                </button>
              </div>

              <p className="text-[11px] text-white/50">
                2. Copy your app&apos;s <strong>Client ID</strong> below and click Connect Spotify.
              </p>
            </div>

            <form onSubmit={handleConnect} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-medium text-white/80">
                  Spotify Client ID
                </span>
                <input
                  type="text"
                  value={clientIdDraft}
                  onChange={(e) => setClientIdDraft(e.target.value)}
                  placeholder="e.g. 4a9c2f1e8b3d4a0fb7c29e1d5a8b3c4e"
                  className="w-full rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-sm text-white placeholder:text-white/30 focus:border-emerald-400/60 focus:outline-none font-mono"
                />
              </label>

              <button
                type="submit"
                className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm py-3 transition-colors shadow-lg"
              >
                <Music className="w-4 h-4" />
                Connect Spotify Account
              </button>
            </form>
          </div>
        </div>
      );
    }

    // ─── CONNECTED STUDIO PLAYER ────────────────────────────────────────────
    const progressPct =
      playback.durationMs > 0
        ? Math.min(100, (playback.positionMs / playback.durationMs) * 100)
        : 0;
    const isNowLiked = Boolean(
      playback.track?.id && likedTrackIds[playback.track.id]
    );

    const collectionTitle =
      browseMode === "playlist" && activePlaylist
        ? activePlaylist.name
        : browseMode === "album" && activeAlbum
        ? `${activeAlbum.name} — ${activeAlbum.artists.join(", ")}`
        : browseMode === "liked"
        ? "Liked Songs"
        : browseMode === "top"
        ? "Your Top Tracks"
        : browseMode === "search"
        ? `Search: "${searchQuery}"`
        : "Recently Played";

    return (
      <div className="flex-1 flex flex-col gap-3.5 pb-6 max-w-[1440px] w-full mx-auto">
        {/* Compact Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border theme-panel px-4 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Music className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold text-white tracking-tight">
                  my player
                </h1>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/75">
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      sdkReady ? "bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  {playback.activeDeviceName ||
                    (sdkReady ? "kite player" : "connecting…")}
                </span>
                {!isPremium && (
                  <span className="text-[10px] text-amber-300/90 font-medium">
                    Free Account
                  </span>
                )}
              </div>
              <p className="text-[11px] text-white/45 truncate">
                {auth?.user?.display_name || "Spotify Connected"}
              </p>
            </div>
          </div>

          {/* Right Controls: Drive Mode | Endless | DJ Tuner | Segue | DJ Voice | Talk | Hands-Free */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* Drive Mode (Car-Friendly Huge Tap-to-Talk Overlay) */}
            <button
              type="button"
              onClick={() => setDriveModeOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/15 hover:bg-emerald-500/25 px-2.5 py-1.5 text-xs font-semibold text-emerald-200 transition-all"
              title="Open distraction-free Drive Mode (giant tap-to-talk DJ button + steering wheel controls + screen wake lock)"
            >
              <Car className="w-3.5 h-3.5" />
              <span>Drive Mode</span>
            </button>

            {/* Infinite Auto-DJ Radio Toggle */}
            <button
              type="button"
              onClick={() => {
                setInfiniteRadio(!infiniteRadio);
                onShowToast(
                  !infiniteRadio
                    ? "Endless Auto-DJ ON — music never stops"
                    : "Endless Auto-DJ OFF"
                );
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                infiniteRadio
                  ? "border-primary/45 bg-primary/15 text-highlight"
                  : "border-white/12 bg-white/[0.04] text-white/55 hover:text-white"
              }`}
              title="Automatically queue 6 fresh matching songs whenever your queue gets low so music never stops"
            >
              <InfinityIcon className="w-3.5 h-3.5" />
              <span>
                {autoRefilling ? "Refilling…" : infiniteRadio ? "Endless" : "Stop at End"}
              </span>
            </button>

            {/* Kite Radio Mode Toggle (10s personalized DJ break every N songs) */}
            <button
              type="button"
              onClick={() => {
                const next = !radioMode;
                setRadioMode(next);
                onShowToast(
                  next
                    ? `Kite Radio ON — DJ checks in every ${djPrefs.radioBreakInterval || 3} songs`
                    : "Kite Radio Mode OFF"
                );
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                radioMode
                  ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                  : "border-white/12 bg-white/[0.04] text-white/65 hover:text-white"
              }`}
              title={`Interrupt every ${djPrefs.radioBreakInterval || 3} songs for an ~8–10s personalized DJ transition into the next set`}
            >
              <Radio className="w-3.5 h-3.5" />
              <span>
                {radioMode
                  ? `Radio (${Math.max(1, tracksUntilRadioBreak)})`
                  : "Radio Mode"}
              </span>
            </button>

            {/* DJ Tuner Customization Toggle */}
            <button
              type="button"
              onClick={() => setDjTunerOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                djTunerOpen
                  ? "border-primary/60 bg-primary/20 text-highlight"
                  : "border-white/12 bg-white/[0.04] text-white/75 hover:text-white hover:bg-white/10"
              }`}
              title="Customize DJ discovery mix, energy arc, anti-recency, Last.fm graph, and taste rules"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>DJ Tuner</span>
            </button>

            {/* Auto-Blend Crossfade Pill */}
            <button
              type="button"
              onClick={handleCycleBlend}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                blendSeconds > 0
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20"
                  : "border-white/12 bg-white/[0.04] text-white/55 hover:text-white"
              }`}
              title="Smooth cosine fade transition between songs (click to cycle Off / 4s / 6s / 8s)"
            >
              <AudioWaveform className="w-3.5 h-3.5" />
              <span>{blendSeconds > 0 ? `Blend ${blendSeconds}s` : "Blend Off"}</span>
            </button>

            {/* DJ Voice Mode (NVIDIA NIM TTS) */}
            <div className="inline-flex items-center gap-0.5 rounded-xl border border-white/12 bg-black/35 p-0.5">
              <button
                type="button"
                onClick={() => setVoiceReplyEnabled(!voiceReplyEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  djSpeaking
                    ? "bg-primary/35 text-highlight animate-pulse"
                    : voiceReplyEnabled
                    ? "bg-primary/20 text-highlight"
                    : "text-white/50 hover:text-white"
                }`}
                title="Stream short NVIDIA NIM TTS DJ intro before track transitions"
              >
                {voiceReplyEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>
                  {djSpeaking
                    ? "Speaking…"
                    : voiceReplyEnabled
                    ? "DJ Voice"
                    : "Voice Off"}
                </span>
              </button>
              {voiceReplyEnabled && (
                <select
                  value={djVoice}
                  onChange={(e) => setDjVoice(e.target.value as SpotifyDJVoice)}
                  className="bg-transparent text-[11px] text-white/75 pr-1.5 py-1 focus:outline-none cursor-pointer"
                  aria-label="NVIDIA NIM DJ Voice"
                >
                  <option value="Kite-DJ-ZeroShot">ishowspeed</option>
                  <option value="Kite-DJ-Voice2">Voice 2</option>
                  <option value="Magpie-Multilingual.EN-US.Leo">Leo</option>
                  <option value="Magpie-Multilingual.EN-US.Aria">Aria</option>
                  <option value="Magpie-Multilingual.EN-US.Mia">Mia</option>
                  <option value="Magpie-Multilingual.EN-US.Jason">Jason</option>
                  <option value="Magpie-Multilingual.EN-US.Sofia">Sofia</option>
                </select>
              )}
            </div>

            {/* Push-to-Talk (⌥Space) */}
            {voiceSupported && (
              <button
                type="button"
                onClick={() => triggerVoiceListen()}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                  voiceStatus === "awake"
                    ? "border-emerald-400 bg-emerald-500/25 text-emerald-100 animate-pulse"
                    : "border-primary/40 bg-primary/15 text-highlight hover:bg-primary/25"
                }`}
                title="Speak a DJ command now (or press Option+Space from any tab)"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>{voiceStatus === "awake" ? "Listening…" : "Talk (⌥Space)"}</span>
              </button>
            )}

            {/* Continuous Hands-Free Toggle */}
            {voiceSupported && (
              <button
                type="button"
                onClick={() => setHandsFreeEnabled(!handsFreeEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-all ${
                  handsFreeEnabled
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                    : "border-white/12 bg-white/[0.04] text-white/60 hover:text-white"
                }`}
                title='Always-on "Hey Kite" wake word'
              >
                {handsFreeEnabled ? (
                  <Mic className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <MicOff className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">
                  {handsFreeEnabled ? "Hands-Free ON" : "Hands-Free"}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setCarBluetoothMode(!carBluetoothMode)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                carBluetoothMode
                  ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                  : "border-white/12 bg-white/[0.04] text-white/65 hover:bg-white/10 hover:text-white"
              }`}
              title="Car Bluetooth Safe: keeps Stereo A2DP (no phone-call mode), releases mic + waits 480ms before DEVON speaks, and lets you double-press ⏮ Prev on steering wheel to talk"
            >
              <Bluetooth className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {carBluetoothMode ? "Car BT Safe" : "Car BT"}
              </span>
            </button>

            <button
              type="button"
              onClick={refreshLibraryAndQueue}
              className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 p-1.5 text-white/65 hover:text-white transition-colors"
              title="Refresh Spotify library & queue"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={disconnect}
              className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-rose-500/20 hover:border-rose-400/40 p-1.5 text-white/55 hover:text-rose-200 transition-colors"
              title="Disconnect Spotify"
            >
              <Unlink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Live Voice / NIM TTS Status Strip (only visible when active or error) */}
        {(djSpeaking ||
          voiceError ||
          handsFreeEnabled ||
          voiceStatus === "awake" ||
          voiceStatus === "processing") && (
          <div
            className={`rounded-xl border px-3.5 py-2 flex items-center justify-between gap-2 text-xs ${
              voiceError
                ? "border-rose-400/45 bg-rose-500/15 text-rose-100"
                : djSpeaking
                ? "border-primary/55 bg-primary/20 text-highlight"
                : voiceStatus === "awake"
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-100"
                : "border-white/15 bg-white/[0.04] text-white/80"
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {(djSpeaking || (voiceMicActive && !voiceError)) && (
                <span
                  className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                    djSpeaking ? "bg-primary" : "bg-emerald-400"
                  }`}
                />
              )}
              <span className="truncate font-medium">
                {voiceError
                  ? voiceError
                  : djSpeaking
                  ? `Kite DJ: "${lastDjMessage}"`
                  : voiceStatus === "awake"
                  ? voiceTranscript || "Listening… speak your DJ request"
                  : voiceStatus === "processing"
                  ? `Curating: "${voiceTranscript}"`
                  : voiceHeardPreview
                  ? `Hearing: "${voiceHeardPreview}"`
                  : 'Mic live — say "Hey Kite…" (on AirPods, use MacBook Mic input or ⌥Space for HD stereo)'}
              </span>
            </div>
            <span className="text-[10px] font-mono opacity-65 shrink-0">
              {voiceError
                ? "ERROR"
                : djSpeaking
                ? "NIM TTS"
                : voiceStatus === "awake"
                ? "AWAKE"
                : "LIVE"}
            </span>
          </div>
        )}

        {/* Expandable DJ Studio Tuner (Full Customization for all 6 Curation Pillars) */}
        {djTunerOpen && (
          <div className="rounded-2xl border border-primary/30 theme-panel p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-primary" />
                <span className="text-xs font-bold uppercase tracking-wider text-white">
                  Kite DJ Studio Tuner
                </span>
                <span className="text-[11px] text-white/45">
                  · Saved automatically to your workspace
                </span>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-white/55">
                {sessionFeedback.liked.length > 0 && (
                  <span className="text-emerald-300">
                    {sessionFeedback.liked.length} liked
                  </span>
                )}
                {sessionFeedback.skipped.length > 0 && (
                  <span className="text-amber-300">
                    {sessionFeedback.skipped.length} skipped
                  </span>
                )}
                {sessionFeedback.completed.length > 0 && (
                  <span>{sessionFeedback.completed.length} full listens</span>
                )}
                <button
                  type="button"
                  onClick={() => setDjTunerOpen(false)}
                  className="p-1 rounded-lg hover:bg-white/10 text-white/50 hover:text-white"
                  title="Close DJ Tuner"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
              {/* 1. Discovery Mix Ratio (60/30/10 Formula) */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                  Discovery Mix Formula
                </div>
                <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/40 border border-white/10 p-1">
                  {(
                    [
                      { id: "familiar", label: "80 / 20", sub: "Familiar" },
                      { id: "balanced", label: "60/30/10", sub: "Balanced" },
                      { id: "explorer", label: "30/55/15", sub: "Explorer" },
                    ] as Array<{
                      id: SpotifyDiscoveryRatio;
                      label: string;
                      sub: string;
                    }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updateDjPrefs({ discoveryRatio: opt.id })}
                      className={`rounded-lg px-2 py-1.5 text-center transition-all ${
                        djPrefs.discoveryRatio === opt.id
                          ? "bg-primary/25 text-highlight border border-primary/40"
                          : "text-white/60 hover:text-white hover:bg-white/[0.06] border border-transparent"
                      }`}
                    >
                      <div className="text-[11px] font-bold">{opt.sub}</div>
                      <div className="text-[9px] font-mono opacity-70">
                        {opt.label}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* 2. Energy Arc & Set Sequencing */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                  Energy Arc &amp; Pacing
                </div>
                <div className="flex flex-wrap gap-1">
                  {(
                    [
                      { id: "auto", label: "Auto" },
                      { id: "steady_focus", label: "Steady Focus" },
                      { id: "build_up", label: "Build-Up" },
                      { id: "peak_hype", label: "Peak Hype" },
                      { id: "wind_down", label: "Wind-Down" },
                    ] as Array<{ id: SpotifyEnergyArc; label: string }>
                  ).map((arc) => (
                    <button
                      key={arc.id}
                      type="button"
                      onClick={() => updateDjPrefs({ energyArc: arc.id })}
                      className={`rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-all ${
                        djPrefs.energyArc === arc.id
                          ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                          : "border-white/10 bg-white/[0.04] text-white/65 hover:text-white"
                      }`}
                    >
                      {arc.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3. Smart Intelligence Toggles */}
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                  Curation Intelligence
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    {
                      key: "antiRecencyEnabled" as const,
                      label: "Anti-Recency (Skip last 25)",
                    },
                    {
                      key: "includeThrowbacks" as const,
                      label: "Forgotten Throwbacks",
                    },
                    {
                      key: "useSkipFeedback" as const,
                      label: "Skip-Aware Learning",
                    },
                    {
                      key: "useKiteContext" as const,
                      label: "my day Context",
                    },
                  ].map((item) => {
                    const active = Boolean(djPrefs[item.key]);
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => updateDjPrefs({ [item.key]: !active })}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-all ${
                          active
                            ? "border-primary/45 bg-primary/15 text-highlight"
                            : "border-white/10 bg-white/[0.03] text-white/45 hover:text-white"
                        }`}
                      >
                        {active ? "✓ " : ""}
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Row 2: Personal Taste Rules + Optional Free Last.fm Human-Graph API Key */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1 border-t border-white/10">
              <label className="space-y-1 block">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                  Custom DJ Taste Rules (Optional)
                </span>
                <input
                  type="text"
                  value={djPrefs.customPersonaNote || ""}
                  onChange={(e) =>
                    updateDjPrefs({ customPersonaNote: e.target.value })
                  }
                  placeholder='e.g. "Prefer melodic house, UK garage & chill R&B; minimal vocals while studying"'
                  className="w-full rounded-xl border border-white/12 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-primary/60 focus:outline-none"
                />
              </label>

              <label className="space-y-1 block">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                    Last.fm API Key (Optional · Free Human-Graph Discovery)
                  </span>
                  <a
                    href="https://www.last.fm/api/account/create"
                    target="_blank"
                    rel="noreferrer"
                    className="text-[10px] text-primary hover:underline"
                  >
                    Get free key →
                  </a>
                </div>
                <input
                  type="password"
                  value={djPrefs.lastFmApiKey || ""}
                  onChange={(e) =>
                    updateDjPrefs({ lastFmApiKey: e.target.value.trim() })
                  }
                  placeholder="Paste free Last.fm API key for real listener-graph similar tracks"
                  className="w-full rounded-xl border border-white/12 bg-black/45 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-primary/60 focus:outline-none font-mono"
                />
              </label>
            </div>

            {/* Row 3: Kite Radio Break Cadence + Test Now */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <div className="flex items-center gap-2">
                <Radio className="w-3.5 h-3.5 text-amber-300" />
                <span className="text-[11px] font-semibold text-white/80">
                  Radio Mode Break Every:
                </span>
                <div className="inline-flex gap-1">
                  {[2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => updateDjPrefs({ radioBreakInterval: n })}
                      className={`rounded-lg border px-2 py-0.5 text-[11px] font-semibold transition-all ${
                        (djPrefs.radioBreakInterval || 3) === n
                          ? "border-amber-400/50 bg-amber-500/20 text-amber-200"
                          : "border-white/10 bg-white/[0.04] text-white/55 hover:text-white"
                      }`}
                    >
                      {n} songs
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={() => triggerRadioBreakNow()}
                disabled={djSpeaking || djBusy}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 disabled:opacity-40 px-3 py-1 text-[11px] font-semibold text-amber-200 transition-colors"
              >
                <Radio className="w-3 h-3" />
                Test Radio Break Now
              </button>
            </div>
          </div>
        )}

        {/* Main 3-Pane Studio Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 items-stretch">
          {/* LEFT PANE: Library & Playlists */}
          <aside className="lg:col-span-3 rounded-2xl border theme-panel p-3 flex flex-col gap-3 max-h-[600px] overflow-y-auto">
            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setBrowseMode("recent");
                  setActivePlaylist(null);
                  setActiveAlbum(null);
                  loadRecent();
                }}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  browseMode === "recent"
                    ? "bg-white/15 text-white"
                    : "text-white/65 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <Clock className="w-3.5 h-3.5 text-primary" />
                <span>Recently Played</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBrowseMode("liked");
                  setActivePlaylist(null);
                  setActiveAlbum(null);
                  loadLiked();
                }}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  browseMode === "liked"
                    ? "bg-white/15 text-white"
                    : "text-white/65 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <Heart className="w-3.5 h-3.5 text-rose-400" />
                <span>Liked Songs</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBrowseMode("top");
                  setActivePlaylist(null);
                  setActiveAlbum(null);
                  loadTop();
                }}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  browseMode === "top"
                    ? "bg-white/15 text-white"
                    : "text-white/65 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <Flame className="w-3.5 h-3.5 text-amber-400" />
                <span>Your Top Tracks</span>
              </button>
            </div>

            <div className="border-t border-white/10 pt-2.5 space-y-1 flex-1 min-h-0">
              <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-widest text-white/40">
                Playlists ({playlists.length})
              </div>
              {playlists.length === 0 ? (
                <p className="px-2 py-3 text-xs text-white/40">
                  No playlists loaded yet.
                </p>
              ) : (
                playlists.map((pl) => {
                  const isActive =
                    browseMode === "playlist" && activePlaylist?.id === pl.id;
                  return (
                    <div
                      key={pl.id}
                      className={`group flex items-center gap-2.5 rounded-xl px-2 py-1.5 transition-colors ${
                        isActive
                          ? "bg-primary/15 border border-primary/30"
                          : "hover:bg-white/[0.06] border border-transparent"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => loadPlaylist(pl)}
                        className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                      >
                        {pl.imageUrl ? (
                          <img
                            src={pl.imageUrl}
                            alt={pl.name}
                            className="w-8 h-8 rounded-lg object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                            <ListMusic className="w-3.5 h-3.5 text-white/45" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-white truncate">
                            {pl.name}
                          </div>
                          <div className="text-[10px] text-white/40 truncate">
                            {pl.trackCount} tracks
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => playPlaylist(pl.uri)}
                        className="opacity-0 group-hover:opacity-100 rounded-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 p-1.5 transition-all shrink-0"
                        title={`Play ${pl.name}`}
                      >
                        <Play className="w-3 h-3 fill-current" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* CENTER PANE: Unified AI DJ / Multi-Entity Search + Tracklist */}
          <section className="lg:col-span-6 rounded-2xl border theme-panel p-4 flex flex-col gap-3.5 max-h-[600px] overflow-y-auto">
            {/* Segmented Command Bar */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-black/40 border border-white/10 p-0.5">
                  <button
                    type="button"
                    onClick={() => setCommandMode("dj")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-all ${
                      commandMode === "dj"
                        ? "bg-primary/25 text-highlight"
                        : "text-white/55 hover:text-white"
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Kite DJ Agent
                  </button>
                  <button
                    type="button"
                    onClick={() => setCommandMode("search")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-all ${
                      commandMode === "search"
                        ? "bg-white/15 text-white"
                        : "text-white/55 hover:text-white"
                    }`}
                  >
                    <Search className="w-3.5 h-3.5" />
                    Search Spotify
                  </button>
                </div>

                {commandMode === "dj" && djHistory.length > 0 && (
                  <span className="text-[11px] text-white/45 truncate max-w-[260px]">
                    {djHistory[djHistory.length - 1]?.text}
                  </span>
                )}
              </div>

              {commandMode === "dj" ? (
                <div className="space-y-2">
                  <form onSubmit={handleDjSubmit} className="flex gap-2">
                    <div className="relative flex-1">
                      <Sparkles className="w-4 h-4 text-primary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={djInput}
                        onChange={(e) => setDjInput(e.target.value)}
                        placeholder='Ask Kite DJ — "find some John Summit", "more upbeat", "save this mix as a playlist"'
                        className="w-full rounded-xl border border-primary/30 bg-black/45 pl-10 pr-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-primary/70 focus:outline-none"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={djBusy || !djInput.trim()}
                      className="rounded-xl bg-primary hover:opacity-90 disabled:opacity-40 px-4 py-2.5 text-xs font-bold text-zinc-950 transition-all shrink-0 inline-flex items-center gap-1.5"
                    >
                      {djBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {djBusy ? "Curating" : "Go"}
                    </button>
                  </form>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      "Score my current session",
                      "Forgotten throwbacks",
                      "Match my top taste",
                      "More upbeat",
                      "Save mix as a playlist",
                    ].map((chip) => (
                      <button
                        key={chip}
                        type="button"
                        disabled={djBusy}
                        onClick={() => executeDJCommand(chip)}
                        className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-primary/15 hover:border-primary/35 px-2.5 py-1 text-[11px] text-white/70 hover:text-highlight transition-colors disabled:opacity-40"
                      >
                        {chip}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runMultiSearch();
                  }}
                  className="flex gap-2"
                >
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-white/40 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search songs, artists, or full albums on Spotify…"
                      className="w-full rounded-xl border border-white/15 bg-black/45 pl-10 pr-3.5 py-2.5 text-xs text-white placeholder:text-white/40 focus:border-white/35 focus:outline-none"
                    />
                  </div>
                  <button
                    type="submit"
                    className="rounded-xl border border-white/15 bg-white/10 hover:bg-white/20 px-4 py-2.5 text-xs font-semibold text-white transition-colors shrink-0"
                  >
                    Search
                  </button>
                </form>
              )}
            </div>

            {/* Multi-Entity Search Shelf: Artists & Albums */}
            {browseMode === "search" &&
              !loadingTracks &&
              (searchArtists.length > 0 || searchAlbums.length > 0) && (
                <div className="space-y-3 border-b border-white/10 pb-3">
                  {searchArtists.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-white/40">
                        Artists
                      </div>
                      <div className="flex gap-2 overflow-x-auto pb-1">
                        {searchArtists.map((artist) => (
                          <button
                            key={artist.id}
                            type="button"
                            onClick={() => {
                              setSearchQuery(artist.name);
                              runMultiSearch(artist.name);
                            }}
                            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1.5 shrink-0 transition-colors"
                          >
                            {artist.imageUrl ? (
                              <img
                                src={artist.imageUrl}
                                alt={artist.name}
                                className="w-7 h-7 rounded-full object-cover"
                              />
                            ) : (
                              <div className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center">
                                <Music className="w-3.5 h-3.5 text-white/45" />
                              </div>
                            )}
                            <span className="text-xs font-medium text-white">
                              {artist.name}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {searchAlbums.length > 0 && (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-white/40">
                        Albums
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                        {searchAlbums.slice(0, 6).map((album) => (
                          <button
                            key={album.id}
                            type="button"
                            onClick={() => loadAlbum(album)}
                            className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/10 p-1.5 text-left transition-colors min-w-0"
                          >
                            {album.imageUrl ? (
                              <img
                                src={album.imageUrl}
                                alt={album.name}
                                className="w-9 h-9 rounded-lg object-cover shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg bg-white/10 shrink-0" />
                            )}
                            <div className="min-w-0">
                              <div className="text-[11px] font-semibold text-white truncate">
                                {album.name}
                              </div>
                              <div className="text-[10px] text-white/45 truncate">
                                {album.artists.join(", ")}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

            {/* Tracklist Header */}
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white/75 truncate">
                {collectionTitle}
              </h2>
              <div className="flex items-center gap-2 shrink-0">
                {browseMode === "playlist" && activePlaylist && (
                  <button
                    type="button"
                    onClick={() => playPlaylist(activePlaylist.uri)}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 px-3 py-1 text-[11px] font-bold transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    Play Playlist
                  </button>
                )}
                {browseMode === "album" && activeAlbum && (
                  <button
                    type="button"
                    onClick={() => playPlaylist(activeAlbum.uri)}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500 hover:bg-emerald-400 text-zinc-950 px-3 py-1 text-[11px] font-bold transition-colors"
                  >
                    <Play className="w-3 h-3 fill-current" />
                    Play Album
                  </button>
                )}
              </div>
            </div>

            {/* Track Rows */}
            {loadingTracks ? (
              <div className="py-14 flex items-center justify-center text-white/50 gap-2 text-xs">
                <Loader2 className="w-4 h-4 animate-spin text-primary" />
                Loading tracks…
              </div>
            ) : tracks.length === 0 ? (
              <div className="py-12 text-center text-xs text-white/45">
                No tracks found. Ask Kite DJ above or search Spotify!
              </div>
            ) : (
              <div className="space-y-0.5">
                {tracks.map((track, idx) => {
                  const isCurrent = playback.track?.uri === track.uri;
                  const isLiked = Boolean(likedTrackIds[track.id]);
                  return (
                    <div
                      key={`${track.uri}-${idx}`}
                      className={`group flex items-center gap-2.5 rounded-xl px-2.5 py-2 transition-colors ${
                        isCurrent
                          ? "bg-emerald-500/15 border border-emerald-400/30"
                          : "hover:bg-white/[0.06] border border-transparent"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          playTrack(
                            track,
                            tracks.slice(idx, idx + 15).map((t) => t.uri)
                          )
                        }
                        className="w-6 flex items-center justify-center shrink-0 text-[11px] text-white/40 group-hover:text-emerald-300"
                        title={`Play ${track.name}`}
                      >
                        {isCurrent && playback.isPlaying ? (
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                        ) : (
                          <>
                            <span className="group-hover:hidden">{idx + 1}</span>
                            <Play className="w-3.5 h-3.5 hidden group-hover:block fill-current" />
                          </>
                        )}
                      </button>

                      {track.albumArt ? (
                        <img
                          src={track.albumArt}
                          alt={track.name}
                          className="w-9 h-9 rounded-lg object-cover shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                          <Disc3 className="w-4 h-4 text-white/40" />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          playTrack(
                            track,
                            tracks.slice(idx, idx + 15).map((t) => t.uri)
                          )
                        }
                        className="flex-1 min-w-0 text-left"
                      >
                        <div
                          className={`text-xs font-semibold truncate ${
                            isCurrent ? "text-emerald-300" : "text-white"
                          }`}
                        >
                          {track.name}
                        </div>
                        <div className="text-[11px] text-white/50 truncate">
                          {track.artists.join(", ")}
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => toggleLikeTrack(track.id, track.name)}
                        className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                          isLiked
                            ? "text-rose-400"
                            : "opacity-0 group-hover:opacity-100 text-white/45 hover:text-rose-300"
                        }`}
                        title={isLiked ? "Remove from Liked Songs" : "Save to Liked Songs"}
                      >
                        <Heart
                          className={`w-3.5 h-3.5 ${isLiked ? "fill-current" : ""}`}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => enqueueTrack(track)}
                        className="opacity-0 group-hover:opacity-100 rounded-lg border border-white/12 bg-white/[0.06] hover:bg-white/15 px-2 py-1 text-[10px] font-medium text-white/80 hover:text-white inline-flex items-center gap-1 transition-all shrink-0"
                        title="Add to queue"
                      >
                        <Plus className="w-3 h-3" />
                        Queue
                      </button>

                      <span className="text-[11px] font-mono text-white/35 w-9 text-right shrink-0">
                        {formatMs(track.durationMs)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* RIGHT PANE: Now Playing Stage & Clickable Up Next Queue */}
          <aside className="lg:col-span-3 rounded-2xl border theme-panel p-4 flex flex-col gap-4 max-h-[600px] overflow-y-auto">
            {/* Now Playing Art + Info */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                  Now Playing
                </span>
                {blendSeconds > 0 && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300/90">
                    <AudioWaveform className="w-3 h-3" />
                    {blendSeconds}s blend
                  </span>
                )}
              </div>

              <div className="w-full aspect-square max-w-[220px] mx-auto rounded-2xl overflow-hidden border border-white/15 bg-black/50 flex items-center justify-center shadow-2xl">
                {playback.track?.albumArt ? (
                  <img
                    src={playback.track.albumArt}
                    alt={playback.track.name}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <Disc3 className="w-14 h-14 text-white/15" />
                )}
              </div>

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-white truncate">
                    {playback.track?.name || "Nothing playing"}
                  </div>
                  <div className="text-xs text-white/55 truncate">
                    {playback.track?.artists.join(", ") ||
                      "Pick a track or ask Kite DJ"}
                  </div>
                </div>
                {playback.track?.id && (
                  <button
                    type="button"
                    onClick={() =>
                      toggleLikeTrack(playback.track!.id, playback.track!.name)
                    }
                    className={`p-1.5 rounded-lg transition-colors shrink-0 ${
                      isNowLiked
                        ? "text-rose-400"
                        : "text-white/45 hover:text-rose-300"
                    }`}
                    title="Like / Unlike (L)"
                  >
                    <Heart
                      className={`w-4 h-4 ${isNowLiked ? "fill-current" : ""}`}
                    />
                  </button>
                )}
              </div>
            </div>

            {/* Editable & Draggable Up Next Queue */}
            <div className="border-t border-white/10 pt-3 flex-1 min-h-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase tracking-widest text-white/45">
                    Up Next ({queue.length})
                  </span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[9px] font-semibold border ${
                      isCrossfading
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-400/40 animate-pulse"
                        : "bg-white/5 text-white/55 border-white/10"
                    }`}
                  >
                    {isCrossfading ? "Blending…" : `Deck ${activeDeck}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {canUndoQueue && (
                    <button
                      type="button"
                      onClick={undoQueueChange}
                      className="text-[10px] text-amber-300 hover:text-amber-200 inline-flex items-center gap-0.5 font-semibold transition-colors"
                      title="Undo last queue change"
                    >
                      <RotateCcw className="w-2.5 h-2.5" />
                      Undo
                    </button>
                  )}
                  {queue.some((t) => !t.pinned) && queue.some((t) => t.pinned) && (
                    <button
                      type="button"
                      onClick={clearDjQueueOnly}
                      className="text-[10px] text-white/55 hover:text-white transition-colors"
                      title="Clear DJ Up Next (keep your Pinned songs)"
                    >
                      Clear DJ
                    </button>
                  )}
                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={clearQueue}
                      className="text-[10px] text-white/45 hover:text-rose-300 inline-flex items-center gap-0.5 transition-colors"
                      title="Clear entire queue"
                    >
                      <Trash2 className="w-2.5 h-2.5" />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {queue.length === 0 ? (
                <p className="text-[11px] text-white/40 py-2">
                  Queue is empty — click + Queue to pin a song, or ask Kite DJ to build a mix.
                </p>
              ) : (
                <div className="space-y-1">
                  {queue.slice(0, 18).map((qTrack, idx) => (
                    <div
                      key={`${qTrack.uri}-${idx}`}
                      draggable
                      onDragStart={() => setDragQueueIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragQueueIdx !== null && dragQueueIdx !== idx) {
                          reorderQueue(dragQueueIdx, idx);
                        }
                        setDragQueueIdx(null);
                      }}
                      onDragEnd={() => setDragQueueIdx(null)}
                      className={`group flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors ${
                        dragQueueIdx === idx
                          ? "bg-primary/20 border border-primary/40 opacity-70"
                          : qTrack.pinned
                          ? "bg-amber-500/[0.06] border border-amber-400/20 hover:bg-amber-500/[0.12]"
                          : "hover:bg-white/[0.07] border border-transparent"
                      }`}
                    >
                      <span
                        className="text-white/25 group-hover:text-white/55 cursor-grab active:cursor-grabbing shrink-0"
                        title="Drag to reorder"
                      >
                        <GripVertical className="w-3 h-3" />
                      </span>

                      <button
                        type="button"
                        onClick={() => playQueueItemAt(idx)}
                        className="flex items-center gap-2 flex-1 min-w-0 text-left"
                        title={`Play ${qTrack.name} now`}
                      >
                        {qTrack.albumArt ? (
                          <img
                            src={qTrack.albumArt}
                            alt={qTrack.name}
                            className="w-7 h-7 rounded object-cover shrink-0"
                          />
                        ) : (
                          <div className="w-7 h-7 rounded bg-white/10 shrink-0" />
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-medium text-white/90 group-hover:text-emerald-300 truncate">
                              {qTrack.name}
                            </span>
                            {qTrack.pinned && (
                              <span className="shrink-0 rounded bg-amber-500/20 border border-amber-400/30 px-1 text-[8px] font-bold uppercase text-amber-300">
                                Pin
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-white/45 truncate">
                            {qTrack.artists.join(", ")}
                          </div>
                        </div>
                      </button>

                      {/* Queue HITL Controls: Pin/Unpin, Move Up/Down, Delete */}
                      <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 transition-opacity shrink-0">
                        <button
                          type="button"
                          onClick={() => togglePinQueueItem(idx)}
                          className={`p-0.5 rounded hover:bg-white/15 transition-colors ${
                            qTrack.pinned
                              ? "text-amber-300"
                              : "text-white/45 hover:text-amber-300"
                          }`}
                          title={
                            qTrack.pinned
                              ? "Unpin (allow DJ to modify)"
                              : "Pin (lock so DJ keeps this track)"
                          }
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => reorderQueue(idx, idx - 1)}
                          className="p-0.5 rounded hover:bg-white/15 text-white/55 hover:text-white disabled:opacity-25"
                          title="Move up"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === queue.length - 1}
                          onClick={() => reorderQueue(idx, idx + 1)}
                          className="p-0.5 rounded hover:bg-white/15 text-white/55 hover:text-white disabled:opacity-25"
                          title="Move down"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeFromQueue(idx)}
                          className="p-0.5 rounded hover:bg-rose-500/25 text-white/50 hover:text-rose-300"
                          title="Remove from queue (teaches DJ to avoid this vibe)"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>

        {/* Full-Width Studio Transport Dock */}
        <div className="rounded-2xl border theme-panel px-4 py-3 grid grid-cols-1 md:grid-cols-12 items-center gap-3">
          {/* Left: Mini Now Playing */}
          <div className="md:col-span-3 flex items-center gap-2.5 min-w-0">
            {playback.track?.albumArt ? (
              <img
                src={playback.track.albumArt}
                alt={playback.track.name}
                className="w-10 h-10 rounded-lg object-cover shrink-0 border border-white/10"
              />
            ) : (
              <div className="w-10 h-10 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                <Disc3 className="w-5 h-5 text-white/30" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-white truncate">
                {playback.track?.name || "Ready to play"}
              </div>
              <div className="text-[11px] text-white/50 truncate">
                {playback.track?.artists.join(", ") || "kite player"}
              </div>
            </div>
          </div>

          {/* Center: Transport Controls + Interactive Scrub Bar */}
          <div className="md:col-span-6 flex flex-col items-center gap-1.5">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`transition-colors ${
                  playback.shuffleState
                    ? "text-emerald-400"
                    : "text-white/45 hover:text-white"
                }`}
                title="Shuffle"
              >
                <Shuffle className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={skipPrev}
                className="text-white/75 hover:text-white transition-colors"
                title="Previous (Shift+←)"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={togglePlayPause}
                className="w-9 h-9 rounded-full bg-white text-zinc-950 hover:scale-105 active:scale-95 transition-transform flex items-center justify-center shadow-lg"
                title="Play / Pause (Space)"
              >
                {playback.isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={skipNext}
                className="text-white/75 hover:text-white transition-colors"
                title="Next (Shift+→)"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={cycleRepeat}
                className={`transition-colors ${
                  playback.repeatState !== "off"
                    ? "text-emerald-400"
                    : "text-white/45 hover:text-white"
                }`}
                title={`Repeat: ${playback.repeatState}`}
              >
                {playback.repeatState === "track" ? (
                  <Repeat1 className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>
            </div>

            <div className="w-full max-w-lg flex items-center gap-2.5">
              <span className="text-[10px] font-mono text-white/45 w-8 text-right">
                {formatMs(playback.positionMs)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(1, playback.durationMs)}
                value={Math.min(playback.positionMs, playback.durationMs)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="flex-1 accent-emerald-400 h-1 cursor-pointer"
                aria-label="Track progress"
              />
              <span className="text-[10px] font-mono text-white/45 w-8">
                {formatMs(playback.durationMs)}
              </span>
            </div>
          </div>

          {/* Right: Device Picker + Volume */}
          <div className="md:col-span-3 flex items-center justify-end gap-2.5">
            {devices.length > 0 && (
              <div className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-black/35 px-2 py-1 text-[11px] max-w-[125px]">
                <Laptop2 className="w-3 h-3 text-emerald-300 shrink-0" />
                <select
                  value={playback.activeDeviceId || ""}
                  onChange={(e) => {
                    if (e.target.value) selectDevice(e.target.value);
                  }}
                  className="bg-transparent text-[11px] text-white/80 focus:outline-none truncate w-full"
                  aria-label="Spotify playback device"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex items-center gap-1.5 w-24">
              <Volume2 className="w-3.5 h-3.5 text-white/55 shrink-0" />
              <input
                type="range"
                min={0}
                max={100}
                value={playback.volumePercent}
                onChange={(e) => changeVolume(Number(e.target.value))}
                className="w-full accent-emerald-400 h-1 cursor-pointer"
                aria-label="Volume"
              />
            </div>
          </div>
        </div>

        {/* Full-Screen Car-Friendly Drive Mode Overlay */}
        {driveModeOpen && (
          <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col justify-between p-6 sm:p-10 select-none">
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center">
                  <Car className="w-5 h-5 text-emerald-300" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white tracking-tight">
                    Kite Drive Mode
                  </div>
                  <div className="text-xs text-white/50">
                    {carBluetoothMode
                      ? "Stereo A2DP Safe · Double-press ⏮ Prev on wheel or tap to talk"
                      : infiniteRadio
                      ? "Endless Auto-DJ ON · HD Bluetooth Audio"
                      : "Manual Queue"}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCarBluetoothMode(!carBluetoothMode)}
                  className={`inline-flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-bold transition-colors ${
                    carBluetoothMode
                      ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                      : "border-white/15 bg-white/5 text-white/75 hover:bg-white/15"
                  }`}
                >
                  <Bluetooth className="w-4 h-4" />
                  {carBluetoothMode ? "BT Safe ON" : "BT Safe"}
                </button>
                <button
                  type="button"
                  onClick={() => setDriveModeOpen(false)}
                  className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 hover:bg-white/20 px-5 py-3 text-sm font-bold text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                  Exit Drive
                </button>
              </div>
            </div>

            {/* Center: Now Playing + Giant Tap-Anywhere Talk to DJ Circle */}
            <div className="flex-1 flex flex-col items-center justify-center gap-7 py-4">
              {/* Track Title & Artist */}
              <div className="flex items-center gap-4 max-w-xl w-full justify-center">
                {playback.track?.albumArt ? (
                  <img
                    src={playback.track.albumArt}
                    alt={playback.track.name}
                    className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl object-cover border border-white/15 shadow-2xl shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
                    <Disc3 className="w-8 h-8 text-white/30" />
                  </div>
                )}
                <div className="min-w-0 text-left">
                  <div className="text-xl sm:text-2xl font-bold text-white truncate">
                    {playback.track?.name || "Tap below to ask Kite DJ"}
                  </div>
                  <div className="text-sm sm:text-base text-white/60 truncate">
                    {playback.track?.artists.join(", ") || "Ready to roll"}
                  </div>
                </div>
              </div>

              {/* GIANT Tap-to-Talk DJ Button (mic stays closed until tapped = crystal-clear car Bluetooth!) */}
              <button
                type="button"
                onClick={() => triggerVoiceListen()}
                className={`w-56 h-56 sm:w-64 sm:h-64 rounded-full border-2 flex flex-col items-center justify-center gap-3 transition-all active:scale-95 shadow-2xl ${
                  voiceStatus === "awake"
                    ? "border-emerald-400 bg-emerald-500/25 text-emerald-100 animate-pulse"
                    : djSpeaking
                    ? "border-primary bg-primary/25 text-highlight animate-pulse"
                    : voiceStatus === "processing" || djBusy
                    ? "border-primary/70 bg-primary/15 text-highlight"
                    : "border-white/20 bg-white/[0.06] hover:bg-white/[0.1] text-white"
                }`}
              >
                {djBusy || voiceStatus === "processing" ? (
                  <Loader2 className="w-14 h-14 animate-spin text-primary" />
                ) : (
                  <Mic className="w-14 h-14 text-emerald-300" />
                )}
                <span className="text-lg font-bold tracking-tight">
                  {voiceStatus === "awake"
                    ? "Listening…"
                    : djSpeaking
                    ? "Kite DJ Speaking"
                    : djBusy || voiceStatus === "processing"
                    ? "Curating…"
                    : "Tap to Talk"}
                </span>
                <span className="text-xs text-white/55 px-6 text-center line-clamp-2">
                  {voiceError
                    ? voiceError
                    : voiceStatus === "awake"
                    ? voiceTranscript || "Say a vibe, artist, or playlist"
                    : lastDjMessage || 'e.g. "play some house music"'}
                </span>
              </button>
            </div>

            {/* Bottom: Huge Thumb-Friendly Transport Controls */}
            <div className="max-w-xl w-full mx-auto flex items-center justify-between gap-4 pb-2">
              <button
                type="button"
                onClick={skipPrev}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl border border-white/15 bg-white/[0.06] hover:bg-white/15 active:scale-95 flex items-center justify-center text-white transition-all"
                aria-label="Previous track"
              >
                <SkipBack className="w-7 h-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-white text-zinc-950 hover:scale-105 active:scale-95 flex items-center justify-center shadow-2xl transition-transform"
                aria-label="Play or pause"
              >
                {playback.isPlaying ? (
                  <Pause className="w-10 h-10 fill-current" />
                ) : (
                  <Play className="w-10 h-10 fill-current ml-1" />
                )}
              </button>

              <button
                type="button"
                onClick={skipNext}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl border border-white/15 bg-white/[0.06] hover:bg-white/15 active:scale-95 flex items-center justify-center text-white transition-all"
                aria-label="Next track"
              >
                <SkipForward className="w-7 h-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => {
                  if (playback.track?.id) {
                    toggleLikeTrack(playback.track.id, playback.track.name);
                  }
                }}
                className={`w-16 h-16 sm:w-20 sm:h-20 rounded-3xl border active:scale-95 flex items-center justify-center transition-all ${
                  isNowLiked
                    ? "border-rose-400/50 bg-rose-500/20 text-rose-300"
                    : "border-white/15 bg-white/[0.06] hover:bg-white/15 text-white/75"
                }`}
                aria-label="Like track"
              >
                <Heart
                  className={`w-7 h-7 ${isNowLiked ? "fill-current" : ""}`}
                />
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

MyPlayerView.displayName = "MyPlayerView";

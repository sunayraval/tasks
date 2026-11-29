"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  SpotifyDJVoice,
  SpotifyPlaylist,
  SpotifyTrack,
  WorkspaceConfig,
} from "@/types/taskit";
import { useSpotify } from "@/components/player/SpotifyProvider";
import { getSpotifyRedirectUri } from "@/utils/spotify/auth";
import {
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  searchSpotifyTracks,
} from "@/utils/spotify/api";
import {
  Check,
  Clock,
  Copy,
  Disc3,
  Heart,
  Laptop2,
  ListMusic,
  Loader2,
  Mic,
  MicOff,
  Music,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Unlink,
  Volume2,
  VolumeX,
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

type BrowseMode = "search" | "liked" | "recent" | "playlist";

export const MyPlayerView: React.FC<MyPlayerViewProps> = React.memo(
  ({ workspaceConfig, onShowToast }) => {
    const {
      auth,
      isConnected,
      isPremium,
      sdkReady,
      playback,
      devices,
      playlists,
      queue,
      djBusy,
      djSpeaking,
      lastDjMessage,
      djVoice,
      setDjVoice,
      handsFreeEnabled,
      setHandsFreeEnabled,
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

    // Setup state
    const [clientIdDraft, setClientIdDraft] = useState(
      workspaceConfig.spotifyClientId || auth?.clientId || ""
    );
    const [connecting, setConnecting] = useState(false);
    const [copiedRedirect, setCopiedRedirect] = useState(false);

    // Browse / Search / DJ state
    const [browseMode, setBrowseMode] = useState<BrowseMode>("recent");
    const [activePlaylist, setActivePlaylist] =
      useState<SpotifyPlaylist | null>(null);
    const [tracks, setTracks] = useState<SpotifyTrack[]>([]);
    const [loadingTracks, setLoadingTracks] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [djPrompt, setDjPrompt] = useState("");

    const redirectUri = getSpotifyRedirectUri();

    useEffect(() => {
      if (workspaceConfig.spotifyClientId && !clientIdDraft) {
        setClientIdDraft(workspaceConfig.spotifyClientId);
      }
    }, [workspaceConfig.spotifyClientId, clientIdDraft]);

    const loadRecent = useCallback(async () => {
      const token = await getValidAccessToken();
      if (!token) return;
      setLoadingTracks(true);
      try {
        const list = await getRecentlyPlayedTracks(token, 20);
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

    const loadPlaylistItems = useCallback(
      async (pl: SpotifyPlaylist) => {
        const token = await getValidAccessToken();
        if (!token) return;
        setActivePlaylist(pl);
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

    const handleSearchTracks = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!searchQuery.trim()) return;
      const token = await getValidAccessToken();
      if (!token) return;
      setBrowseMode("search");
      setActivePlaylist(null);
      setLoadingTracks(true);
      try {
        const list = await searchSpotifyTracks(token, searchQuery.trim(), 10);
        setTracks(list);
      } finally {
        setLoadingTracks(false);
      }
    };

    useEffect(() => {
      if (isConnected) {
        loadRecent();
      }
    }, [isConnected, loadRecent]);

    const handleConnectClick = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!clientIdDraft.trim()) {
        onShowToast("Enter your Spotify Developer Client ID first.");
        return;
      }
      setConnecting(true);
      try {
        await connectWithClientId(clientIdDraft.trim());
      } catch (err) {
        setConnecting(false);
        onShowToast(
          err instanceof Error ? err.message : "Failed to start Spotify login."
        );
      }
    };

    const handleDJSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!djPrompt.trim() || djBusy) return;
      const prompt = djPrompt.trim();
      setDjPrompt("");
      await executeDJCommand(prompt);
    };

    const handleCopyRedirect = () => {
      navigator.clipboard?.writeText(redirectUri);
      setCopiedRedirect(true);
      setTimeout(() => setCopiedRedirect(false), 1800);
    };

    // -------------------------------------------------------------------------
    // DISCONNECTED STATE: Clean BYO Spotify Client ID PKCE Setup
    // -------------------------------------------------------------------------
    if (!isConnected) {
      return (
        <div className="flex-1 flex items-center justify-center py-8 px-3">
          <div className="w-full max-w-xl rounded-3xl border theme-panel p-6 sm:p-8 space-y-6">
            <div className="flex items-center gap-3.5">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 shrink-0">
                <Music className="w-6 h-6" />
              </div>
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                  my player · Spotify + Hands-Free DJ
                </span>
                <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                  Connect Your Spotify Account
                </h1>
              </div>
            </div>

            <p className="text-xs sm:text-sm text-white/65 leading-relaxed">
              Play music directly inside Kite, let the AI DJ queue tracks for
              your focus sessions, and turn on{" "}
              <strong className="text-white">Hands-Free Listening</strong> so
              saying <strong className="text-highlight">&ldquo;Hey Kite&rdquo;</strong>{" "}
              controls Spotify without lifting a finger.
            </p>

            {/* Step 1: Redirect URI */}
            <div className="rounded-2xl border border-white/12 bg-black/35 p-4 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">
                  1. Add this Redirect URI in Spotify Developer Dashboard
                </span>
                <a
                  href="https://developer.spotify.com/dashboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-primary hover:underline text-[11px] font-medium"
                >
                  Open Dashboard ↗
                </a>
              </div>
              <p className="text-[11px] text-white/55">
                Create an app (enable <strong>Web API</strong> &amp;{" "}
                <strong>Web Playback SDK</strong>), paste this Redirect URI, and
                copy your <strong>Client ID</strong> (no Client Secret needed!):
              </p>
              <div className="flex items-center gap-2 rounded-xl bg-black/55 border border-white/10 px-3 py-2 font-mono text-[11px] text-highlight">
                <span className="truncate flex-1">{redirectUri}</span>
                <button
                  type="button"
                  onClick={handleCopyRedirect}
                  className="text-white/60 hover:text-white shrink-0"
                  title="Copy Redirect URI"
                >
                  {copiedRedirect ? (
                    <Check className="w-4 h-4 text-emerald-400" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            {/* Step 2: Client ID Form */}
            <form onSubmit={handleConnectClick} className="space-y-3">
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-white">
                  2. Paste your Spotify Client ID
                </span>
                <input
                  type="text"
                  value={clientIdDraft}
                  onChange={(e) => setClientIdDraft(e.target.value)}
                  placeholder="e.g. 4a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d"
                  className="w-full rounded-xl border theme-input px-3.5 py-2.5 text-sm font-mono focus:outline-none"
                />
              </label>

              <button
                type="submit"
                disabled={connecting || !clientIdDraft.trim()}
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 px-5 py-3 text-sm font-bold text-black transition-all shadow-lg"
              >
                {connecting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Redirecting to Spotify…</span>
                  </>
                ) : (
                  <>
                    <Music className="w-4 h-4" />
                    <span>Connect Spotify</span>
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      );
    }

    // -------------------------------------------------------------------------
    // CONNECTED STATE: Full Spotify-Style Player + AI DJ + Hands-Free Listening
    // -------------------------------------------------------------------------
    return (
      <div className="flex flex-col gap-4 pb-8">
        {/* Top Bar: Identity, Device Picker, Hands-Free DJ Control */}
        <div className="rounded-2xl border theme-panel px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2">
              <Music className="w-4 h-4 text-emerald-400" />
              <h1 className="text-sm sm:text-base font-bold text-white">
                my player
              </h1>
            </div>

            {auth?.user?.display_name && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                <span>{auth.user.display_name}</span>
              </span>
            )}

            {sdkReady ? (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-white/55">
                <Radio className="w-3.5 h-3.5 text-emerald-400" />
                <span>In-Kite Audio Ready</span>
              </span>
            ) : !isPremium ? (
              <span className="text-[11px] text-amber-300">
                Free Tier (Premium needed for in-browser audio)
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 1-Click Push-to-Talk ("Speak to DJ") */}
            {voiceSupported && (
              <button
                type="button"
                onClick={() => triggerVoiceListen()}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                  voiceStatus === "awake"
                    ? "border-emerald-400 bg-emerald-500/25 text-emerald-100 animate-pulse"
                    : "border-primary/40 bg-primary/15 text-highlight hover:bg-primary/25"
                }`}
                title="Click or press Option+Space to speak to Kite DJ (keeps mic closed during playback for full HD stereo)"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>
                  {voiceStatus === "awake" ? "Listening…" : "Talk to DJ (⌥Space)"}
                </span>
              </button>
            )}

            {/* Hands-Free Wake-Word Toggle ("Hey Kite") */}
            {voiceSupported && (
              <button
                type="button"
                onClick={() => setHandsFreeEnabled(!handsFreeEnabled)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                  voiceStatus === "processing"
                    ? "border-primary bg-primary/25 text-highlight"
                    : handsFreeEnabled
                    ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-200"
                    : "border-white/15 bg-white/[0.05] text-white/75 hover:text-white"
                }`}
                title='Keep mic listening for "Hey Kite, queue Drake" or "Kite, skip"'
              >
                {handsFreeEnabled ? (
                  <Mic className="w-3.5 h-3.5 text-emerald-300" />
                ) : (
                  <MicOff className="w-3.5 h-3.5 text-white/50" />
                )}
                <span>
                  {voiceStatus === "processing"
                    ? "DJ Working…"
                    : handsFreeEnabled
                    ? 'Hands-Free ON ("Kite")'
                    : "Hands-Free DJ"}
                </span>
              </button>
            )}

            {/* DJ Voice Mode Toggle (Streamed NVIDIA NIM Magpie-TTS before track transition) */}
            <div className="inline-flex items-center gap-1 rounded-xl border border-white/12 bg-black/35 p-0.5">
              <button
                type="button"
                onClick={() => setVoiceReplyEnabled(!voiceReplyEnabled)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-all ${
                  djSpeaking
                    ? "bg-primary/30 text-highlight animate-pulse"
                    : voiceReplyEnabled
                    ? "bg-primary/20 text-highlight"
                    : "text-white/55 hover:text-white"
                }`}
                title={
                  voiceReplyEnabled
                    ? "DJ Voice Mode ON: streams NVIDIA NIM TTS intro before transitioning tracks"
                    : "DJ Voice Mode OFF: silent transitions"
                }
              >
                {voiceReplyEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>
                  {djSpeaking
                    ? "DJ Speaking…"
                    : voiceReplyEnabled
                    ? "DJ Voice"
                    : "Voice Off"}
                </span>
              </button>

              {voiceReplyEnabled && (
                <select
                  value={djVoice}
                  onChange={(e) => setDjVoice(e.target.value as SpotifyDJVoice)}
                  className="bg-transparent text-[11px] text-white/80 pr-1.5 py-1 focus:outline-none cursor-pointer"
                  aria-label="NVIDIA NIM DJ voice"
                  title="NVIDIA NIM Magpie-TTS voice"
                >
                  <option value="Magpie-Multilingual.EN-US.Leo">Leo</option>
                  <option value="Magpie-Multilingual.EN-US.Aria">Aria</option>
                  <option value="Magpie-Multilingual.EN-US.Mia">Mia</option>
                  <option value="Magpie-Multilingual.EN-US.Jason">Jason</option>
                  <option value="Magpie-Multilingual.EN-US.Sofia">Sofia</option>
                </select>
              )}
            </div>

            {/* Device Picker */}
            {devices.length > 0 && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-black/35 px-2.5 py-1 text-xs">
                <Laptop2 className="w-3.5 h-3.5 text-primary shrink-0" />
                <select
                  value={playback.activeDeviceId || ""}
                  onChange={(e) => {
                    if (e.target.value) selectDevice(e.target.value);
                  }}
                  className="bg-transparent text-xs text-white/85 focus:outline-none max-w-[140px]"
                  aria-label="Playback device"
                >
                  {devices.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={refreshLibraryAndQueue}
              className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 p-1.5 text-white/70 hover:text-white transition-colors"
              title="Refresh playlists, devices & queue"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={disconnect}
              className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-rose-500/20 hover:border-rose-400/40 p-1.5 text-white/60 hover:text-rose-200 transition-colors"
              title="Disconnect Spotify"
            >
              <Unlink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Live Voice Status, DJ Speaking (NIM TTS), Errors & Heard Transcript Banner */}
        {(djSpeaking ||
          voiceError ||
          handsFreeEnabled ||
          voiceStatus === "awake" ||
          voiceStatus === "processing") && (
          <div
            className={`rounded-xl border px-4 py-2 space-y-1 text-xs transition-colors ${
              voiceError
                ? "border-rose-400/45 bg-rose-500/15 text-rose-100"
                : djSpeaking
                ? "border-primary/60 bg-primary/20"
                : voiceStatus === "awake"
                ? "border-emerald-400/50 bg-emerald-500/15"
                : "border-primary/30 bg-primary/10"
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium truncate flex items-center gap-2">
                {(djSpeaking || (voiceMicActive && !voiceError)) && (
                  <span
                    className={`w-2 h-2 rounded-full animate-pulse shrink-0 ${
                      djSpeaking ? "bg-primary" : "bg-emerald-400"
                    }`}
                  />
                )}
                <span className={voiceError ? "text-rose-100" : "text-highlight"}>
                  {voiceError
                    ? `⚠️ ${voiceError}`
                    : djSpeaking
                    ? `🔊 Kite DJ (NIM TTS): ${lastDjMessage || "Introducing next tracks…"}`
                    : voiceStatus === "awake"
                    ? `🎙 ${voiceTranscript || "Listening… speak your DJ request now"}`
                    : voiceStatus === "processing"
                    ? `⚡ DJ Working: "${voiceTranscript}"`
                    : voiceHeardPreview
                    ? `🎙 Mic hears: "${voiceHeardPreview}"`
                    : lastDjMessage
                    ? `🎧 Kite DJ: ${lastDjMessage}`
                    : voiceMicActive
                    ? '🎙 Mic live — say "Hey Kite, find some John Summit" or press ⌥Space'
                    : "🎙 Connecting microphone…"}
                </span>
              </span>
              <span className="text-[10px] font-mono text-white/55 shrink-0">
                {voiceError
                  ? "VOICE"
                  : djSpeaking
                  ? "NIM TTS"
                  : voiceStatus === "awake"
                  ? "AWAKE"
                  : voiceMicActive
                  ? "MIC LIVE"
                  : "STARTING"}
              </span>
            </div>
            {handsFreeEnabled && !voiceError && !djSpeaking && (
              <p className="text-[11px] text-white/55">
                Tip: If Bluetooth headphones sound muffled while Hands-Free is ON, macOS switches Bluetooth mics to call-quality audio — set your Mac&apos;s built-in mic as Input in System Settings → Sound, or turn Hands-Free OFF and press <span className="font-mono text-white/80">⌥ Space</span> for full HD stereo.
              </p>
            )}
          </div>
        )}

        {/* 3-Column Spotify Workspace */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT: Library & Playlists */}
          <aside className="lg:col-span-3 rounded-2xl border theme-panel p-3.5 space-y-3 max-h-[680px] overflow-y-auto">
            <div className="space-y-1">
              <button
                type="button"
                onClick={() => {
                  setBrowseMode("recent");
                  setActivePlaylist(null);
                  loadRecent();
                }}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  browseMode === "recent"
                    ? "bg-white/15 text-white"
                    : "text-white/70 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <Clock className="w-4 h-4 text-primary" />
                <span>Recently Played</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setBrowseMode("liked");
                  setActivePlaylist(null);
                  loadLiked();
                }}
                className={`w-full flex items-center gap-2.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                  browseMode === "liked"
                    ? "bg-white/15 text-white"
                    : "text-white/70 hover:text-white hover:bg-white/[0.06]"
                }`}
              >
                <Heart className="w-4 h-4 text-rose-400" />
                <span>Liked Songs</span>
              </button>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-1.5">
              <div className="px-2 text-[10px] font-semibold uppercase tracking-widest text-white/45">
                Your Playlists ({playlists.length})
              </div>
              {playlists.length === 0 ? (
                <p className="px-2 py-3 text-xs text-white/45">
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
                          ? "bg-primary/15 border border-primary/35"
                          : "hover:bg-white/[0.06] border border-transparent"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => loadPlaylistItems(pl)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                      >
                        {pl.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={pl.imageUrl}
                            alt={pl.name}
                            className="h-9 w-9 rounded-lg object-cover shrink-0 border border-white/10"
                          />
                        ) : (
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white/50">
                            <ListMusic className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-white truncate">
                            {pl.name}
                          </p>
                          <p className="text-[10px] text-white/45">
                            {pl.trackCount} tracks
                          </p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => playPlaylist(pl.uri)}
                        className="opacity-0 group-hover:opacity-100 flex h-7 w-7 items-center justify-center rounded-full bg-emerald-500 text-black shrink-0 transition-opacity"
                        title={`Play ${pl.name}`}
                      >
                        <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </aside>

          {/* CENTER: AI DJ Prompt + Spotify Search + Track List */}
          <section className="lg:col-span-5 rounded-2xl border theme-panel p-4 space-y-4">
            {/* AI DJ Box */}
            <div className="rounded-2xl border border-primary/30 bg-primary/[0.07] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-highlight">
                  <Sparkles className="w-3.5 h-3.5 text-primary" />
                  <span>Kite AI DJ</span>
                </span>
                <span className="text-[10px] text-white/50">
                  Type or say &ldquo;Hey Kite…&rdquo;
                </span>
              </div>

              <form onSubmit={handleDJSubmit} className="flex gap-2">
                <input
                  type="text"
                  value={djPrompt}
                  onChange={(e) => setDjPrompt(e.target.value)}
                  placeholder='e.g. "queue 4 chill Frank Ocean songs" or "play lo-fi study beats"'
                  className="flex-1 rounded-xl border theme-input px-3 py-2 text-xs focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={djBusy || !djPrompt.trim()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-45 shrink-0"
                >
                  {djBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Spin</span>
                </button>
              </form>

              <div className="flex flex-wrap gap-1.5">
                {[
                  "Queue 4 chill lo-fi study tracks",
                  "Play late-night R&B vibes",
                  "Queue 4 hype gym rap songs",
                  "Play ambient focus instrumentals",
                ].map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={djBusy}
                    onClick={() => executeDJCommand(chip)}
                    className="rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/10 px-2.5 py-0.5 text-[10px] text-white/70 hover:text-white transition-colors"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>

            {/* Direct Track Search */}
            <form onSubmit={handleSearchTracks} className="relative">
              <Search className="w-3.5 h-3.5 text-white/45 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search Spotify songs or artists…"
                className="w-full rounded-xl border theme-input pl-9 pr-20 py-2 text-xs focus:outline-none"
              />
              <button
                type="submit"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg bg-white/10 hover:bg-white/20 px-2.5 py-1 text-[11px] font-semibold text-white transition-colors"
              >
                Search
              </button>
            </form>

            {/* Section Heading */}
            <div className="flex items-center justify-between text-xs text-white/60">
              <span className="font-semibold text-white">
                {browseMode === "playlist" && activePlaylist
                  ? activePlaylist.name
                  : browseMode === "liked"
                  ? "Liked Songs"
                  : browseMode === "search"
                  ? `Search results for "${searchQuery}"`
                  : "Recently Played"}
              </span>
              <span className="font-mono text-[11px]">
                {tracks.length} tracks
              </span>
            </div>

            {/* Track List */}
            <div className="max-h-[420px] overflow-y-auto divide-y divide-white/[0.06] pr-1">
              {loadingTracks ? (
                <div className="flex items-center justify-center py-14 gap-2 text-xs text-white/55">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span>Loading tracks…</span>
                </div>
              ) : tracks.length === 0 ? (
                <p className="py-12 text-center text-xs text-white/50">
                  No tracks to display. Search above or ask Kite AI DJ!
                </p>
              ) : (
                tracks.map((track, idx) => {
                  const isCurrent = playback.track?.uri === track.uri;
                  return (
                    <div
                      key={`${track.uri}-${idx}`}
                      className={`group flex items-center gap-3 py-2.5 px-2 rounded-xl transition-colors ${
                        isCurrent ? "bg-primary/15" : "hover:bg-white/[0.05]"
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
                        className="relative h-10 w-10 rounded-lg overflow-hidden shrink-0 border border-white/10 bg-white/5"
                        title={`Play ${track.name}`}
                      >
                        {track.albumArt ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={track.albumArt}
                            alt={track.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Music className="w-4 h-4 text-white/40 m-auto" />
                        )}
                        <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-4 h-4 text-white fill-current ml-0.5" />
                        </div>
                      </button>

                      <div className="min-w-0 flex-1">
                        <p
                          className={`text-xs font-semibold truncate ${
                            isCurrent ? "text-highlight" : "text-white"
                          }`}
                        >
                          {track.name}
                        </p>
                        <p className="text-[11px] text-white/55 truncate">
                          {track.artists.join(", ")}
                        </p>
                      </div>

                      <span className="text-[11px] font-mono text-white/45 shrink-0">
                        {formatMs(track.durationMs)}
                      </span>

                      <button
                        type="button"
                        onClick={() => enqueueTrack(track)}
                        className="rounded-lg border border-white/12 bg-white/[0.04] hover:bg-primary/20 hover:border-primary/40 px-2 py-1 text-[10px] font-semibold text-white/75 hover:text-highlight shrink-0 transition-colors"
                        title="Add to Spotify queue"
                      >
                        <Plus className="w-3 h-3 inline mr-0.5" />
                        Queue
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* RIGHT: Now Playing Deck + Up Next Queue */}
          <aside className="lg:col-span-4 rounded-2xl border theme-panel p-5 space-y-5">
            {/* Album Art */}
            <div className="flex flex-col items-center text-center space-y-3">
              {playback.track?.albumArt ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={playback.track.albumArt}
                  alt={playback.track.name}
                  className="w-full max-w-[240px] aspect-square rounded-2xl object-cover shadow-2xl border border-white/15"
                />
              ) : (
                <div className="w-full max-w-[240px] aspect-square rounded-2xl bg-black/35 border border-white/10 flex flex-col items-center justify-center gap-2 text-white/35">
                  <Disc3
                    className={`w-14 h-14 ${
                      playback.isPlaying ? "animate-spin text-primary" : ""
                    }`}
                  />
                  <span className="text-xs">Nothing playing yet</span>
                </div>
              )}

              <div className="w-full min-w-0">
                <h2 className="text-base font-bold text-white truncate">
                  {playback.track?.name || "Pick a track or ask Kite DJ"}
                </h2>
                <p className="text-xs text-white/60 truncate mt-0.5">
                  {playback.track?.artists.join(", ") || "Spotify Web Player"}
                </p>
              </div>
            </div>

            {/* Scrubber */}
            <div className="space-y-1">
              <input
                type="range"
                min={0}
                max={Math.max(1000, playback.durationMs)}
                value={Math.min(playback.positionMs, playback.durationMs)}
                onChange={(e) => seekTo(Number(e.target.value))}
                className="w-full accent-[var(--primary)] cursor-pointer h-1.5"
                aria-label="Seek position"
              />
              <div className="flex justify-between text-[10px] font-mono text-white/50">
                <span>{formatMs(playback.positionMs)}</span>
                <span>{formatMs(playback.durationMs)}</span>
              </div>
            </div>

            {/* Transport Controls */}
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={toggleShuffle}
                className={`rounded-lg p-2 transition-colors ${
                  playback.shuffleState
                    ? "text-primary bg-primary/15"
                    : "text-white/55 hover:text-white"
                }`}
                title="Toggle Shuffle"
              >
                <Shuffle className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={skipPrev}
                className="rounded-lg p-2 text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                title="Previous"
              >
                <SkipBack className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={togglePlayPause}
                className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-black hover:brightness-110 shadow-neon transition-all"
                title={playback.isPlaying ? "Pause" : "Play"}
              >
                {playback.isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>

              <button
                type="button"
                onClick={skipNext}
                className="rounded-lg p-2 text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                title="Next"
              >
                <SkipForward className="w-5 h-5" />
              </button>

              <button
                type="button"
                onClick={cycleRepeat}
                className={`rounded-lg p-2 transition-colors ${
                  playback.repeatState !== "off"
                    ? "text-primary bg-primary/15"
                    : "text-white/55 hover:text-white"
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

            {/* Volume */}
            <div className="flex items-center gap-2.5">
              <Volume2 className="w-4 h-4 text-white/55 shrink-0" />
              <input
                type="range"
                min={0}
                max={100}
                value={playback.volumePercent}
                onChange={(e) => changeVolume(Number(e.target.value))}
                className="flex-1 accent-[var(--primary)] cursor-pointer h-1.5"
                aria-label="Volume"
              />
              <span className="text-[10px] font-mono text-white/50 w-7 text-right">
                {playback.volumePercent}%
              </span>
            </div>

            {/* Up Next Queue */}
            <div className="border-t border-white/10 pt-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-bold uppercase tracking-wider text-white/60">
                  Up Next Queue
                </span>
                <span className="font-mono text-white/40">
                  {queue.length} queued
                </span>
              </div>
              {queue.length === 0 ? (
                <p className="text-xs text-white/45 py-2">
                  Queue is empty — click + Queue or ask Kite AI DJ!
                </p>
              ) : (
                <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
                  {queue.slice(0, 8).map((qTrack, i) => (
                    <div
                      key={`${qTrack.uri}-${i}`}
                      className="flex items-center gap-2.5 rounded-lg px-2 py-1 hover:bg-white/[0.04]"
                    >
                      {qTrack.albumArt && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={qTrack.albumArt}
                          alt={qTrack.name}
                          className="h-7 w-7 rounded object-cover shrink-0"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-white/90 truncate">
                          {qTrack.name}
                        </p>
                        <p className="text-[10px] text-white/50 truncate">
                          {qTrack.artists.join(", ")}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    );
  }
);

MyPlayerView.displayName = "MyPlayerView";

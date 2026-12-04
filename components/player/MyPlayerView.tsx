"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  SpotifyDiscoveryRatio,
  SpotifyDJVoice,
  SpotifyEnergyArc,
  SpotifyPlaylist,
  SpotifyStationCard,
  SpotifyTrack,
  WorkspaceConfig,
} from "@/types/taskit";
import { useSpotify } from "@/components/player/SpotifyProvider";
import { getSpotifyRedirectUri } from "@/utils/spotify/auth";
import {
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  getUserTopTracks,
  searchSpotifyTracks,
} from "@/utils/spotify/api";
import {
  AmbientSoundType,
  getAmbientMixer,
} from "@/utils/music/ambientMixer";
import {
  Ban,
  Bluetooth,
  Car,
  Check,
  CloudRain,
  Coffee,
  Copy,
  Disc3,
  GripVertical,
  Heart,
  Headphones,
  Infinity as InfinityIcon,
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
  Settings2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Timer,
  Trash2,
  Unlink,
  Volume2,
  Waves,
  X,
} from "lucide-react";

interface MyPlayerViewProps {
  workspaceConfig: WorkspaceConfig;
  onShowToast: (msg: string) => void;
}

type RightPanelTab = "stations" | "queue" | "library";
type LibrarySubMode = "search" | "liked" | "recent" | "top" | "playlist";

const BLEND_STEPS: Array<0 | 4 | 6 | 8> = [0, 4, 6, 8];

const VIBE_STEER_PILLS: Array<{ label: string; prompt: string }> = [
  {
    label: "More like this",
    prompt: "Queue 6 singular studio songs closely matching what's playing right now.",
  },
  {
    label: "More chill",
    prompt: "Play a chill, laid-back set of singular studio songs matched to my Taste DNA.",
  },
  {
    label: "Higher energy",
    prompt: "Lift the energy! Play upbeat singular studio tracks matched to my Taste DNA.",
  },
  {
    label: "Instrumental",
    prompt: "Play vocal-light or instrumental studio tracks matching my Taste DNA genres.",
  },
  {
    label: "Deeper cuts",
    prompt: "Play deeper album cuts and underrated studio tracks matched to my Taste DNA.",
  },
  {
    label: "Familiar hits",
    prompt: "Play my favorite artists and familiar loved studio songs right now.",
  },
];

const QUICK_ONBOARDING_ARTISTS = [
  "Frank Ocean",
  "Tame Impala",
  "Kendrick Lamar",
  "Fred again..",
  "SZA",
  "Kaytranada",
  "Mac Miller",
  "Khruangbin",
  "Daniel Caesar",
  "Nujabes",
  "Radiohead",
  "Tyler, The Creator",
];

const AMBIENT_OPTIONS: Array<{
  id: AmbientSoundType;
  label: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: "off", label: "Off", icon: X },
  { id: "rain", label: "Rain", icon: CloudRain },
  { id: "brown_noise", label: "Brown Noise", icon: Waves },
  { id: "cafe", label: "Café", icon: Coffee },
  { id: "vinyl", label: "Vinyl", icon: Disc3 },
];

function formatMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatTimerSec(sec: number): string {
  const clean = Math.max(0, Math.floor(sec));
  const m = Math.floor(clean / 60);
  const s = clean % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export const MyPlayerView: React.FC<MyPlayerViewProps> = React.memo(
  ({ workspaceConfig, onShowToast }) => {
    const {
      auth,
      isConnected,
      isSpotifyLinked,
      activeDeck,
      isCrossfading,
      playback,
      playlists,
      queue,
      canUndoQueue,
      undoQueueChange,
      togglePinQueueItem,
      clearDjQueueOnly,
      playQueueItemAt,
      likedTrackIds,
      djBusy,
      djSpeaking,
      lastDjMessage,
      djPrefs,
      updateDjPrefs,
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
      breaksUntilDeepBreak,
      triggerRadioBreakNow,
      handsFreeEnabled,
      setHandsFreeEnabled,
      carBluetoothMode,
      setCarBluetoothMode,
      voiceReplyEnabled,
      setVoiceReplyEnabled,
      voiceSupported,
      voiceStatus,
      voiceError,
      voiceTranscript,
      triggerVoiceListen,
      connectWithClientId,
      disconnect,
      getValidAccessToken,
      playTrack,
      enqueueTrack,
      reorderQueue,
      clearQueue,
      togglePlayPause,
      skipNext,
      skipPrev,
      seekTo,
      changeVolume,
      toggleShuffle,
      cycleRepeat,
      executeDJCommand,
      tasteDna,
      syncingTaste,
      customStations,
      updateTasteDna,
      syncTasteFromSpotify,
      loveTrack,
      dislikeAndBlockTrack,
      unblockArtist,
      addCustomStation,
      deleteCustomStation,
    } = useSpotify();

    // Right panel tabs
    const [rightTab, setRightTab] = useState<RightPanelTab>("stations");
    const [dragQueueIdx, setDragQueueIdx] = useState<number | null>(null);

    // Popovers & Modals
    const [tasteModalOpen, setTasteModalOpen] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [ambientOpen, setAmbientOpen] = useState(false);
    const [driveModeOpen, setDriveModeOpen] = useState(false);

    // Taste DNA inputs
    const [artistDraft, setArtistDraft] = useState("");
    const [dislikedGenreDraft, setDislikedGenreDraft] = useState("");
    const [onboardingArtists, setOnboardingArtists] = useState<string[]>([]);
    const [onboardingCustomArtist, setOnboardingCustomArtist] = useState("");

    // Custom Station builder
    const [creatingStation, setCreatingStation] = useState(false);
    const [stationTitleDraft, setStationTitleDraft] = useState("");
    const [stationVibeDraft, setStationVibeDraft] = useState("");

    // Ambient sound layer state
    const [ambientSound, setAmbientSound] = useState<AmbientSoundType>("off");
    const [ambientVolume, setAmbientVolume] = useState(0.45);

    // Focus Timer state
    const [focusBarOpen, setFocusBarOpen] = useState(false);
    const [focusPresetMin, setFocusPresetMin] = useState<25 | 50>(25);
    const [focusRemainingSec, setFocusRemainingSec] = useState(25 * 60);
    const [focusRunning, setFocusRunning] = useState(false);

    // Ask DJ + Search/Library
    const [djInput, setDjInput] = useState("");
    const [libMode, setLibMode] = useState<LibrarySubMode>("search");
    const [searchQuery, setSearchQuery] = useState("");
    const [tracks, setTracks] = useState<SpotifyTrack[]>([]);
    const [activePlaylist, setActivePlaylist] =
      useState<SpotifyPlaylist | null>(null);
    const [loadingTracks, setLoadingTracks] = useState(false);

    // Spotify setup fields inside Settings modal
    const [clientIdDraft, setClientIdDraft] = useState(
      workspaceConfig.spotifyClientId || ""
    );
    const [copiedRedirect, setCopiedRedirect] = useState(false);
    const redirectUri = getSpotifyRedirectUri();

    useEffect(() => {
      if (workspaceConfig.spotifyClientId && !clientIdDraft) {
        setClientIdDraft(workspaceConfig.spotifyClientId);
      }
    }, [workspaceConfig.spotifyClientId, clientIdDraft]);

    // Sync ambient mixer
    const handleSelectAmbient = (type: AmbientSoundType) => {
      setAmbientSound(type);
      getAmbientMixer().setSound(type);
    };

    const handleAmbientVolume = (val: number) => {
      setAmbientVolume(val);
      getAmbientMixer().setVolume(val);
    };

    // Focus Timer tick
    useEffect(() => {
      if (!focusRunning) return;
      const id = window.setInterval(() => {
        setFocusRemainingSec((prev) => {
          if (prev <= 1) {
            setFocusRunning(false);
            onShowToast("Focus block complete! Great work.");
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => window.clearInterval(id);
    }, [focusRunning, onShowToast]);

    // Keep screen awake during Drive Mode
    useEffect(() => {
      if (!driveModeOpen || typeof navigator === "undefined") return;
      const nav = navigator as unknown as {
        wakeLock?: {
          request: (
            type: "screen"
          ) => Promise<{ release: () => Promise<void> }>;
        };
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

    // Built-in Taste-DNA Station Cards
    const builtInStations: SpotifyStationCard[] = useMemo(() => {
      const top = tasteDna.favoriteArtists.slice(0, 3);
      const anchorText =
        top.length > 0 ? top.join(", ") : "your favorite artists & gems";

      return [
        {
          id: "daily-mix",
          title: "Your Daily Mix",
          subtitle:
            top.length > 0
              ? `Centered on ${anchorText}`
              : "60% anchors, 30% gems, 10% discovery",
          prompt:
            top.length > 0
              ? `Build a Daily Mix of 7 singular studio songs anchored in ${top.join(", ")} with fresh adjacent tracks.`
              : "Play a balanced Daily Mix of 7 great singular studio songs.",
          gradient: "from-emerald-500/20 via-teal-500/10 to-transparent",
          energyArc: "auto",
        },
        {
          id: "deep-focus",
          title: "Deep Focus",
          subtitle:
            top.length > 0
              ? `Low-distraction studio flow inspired by ${top[0]}`
              : "Steady hypnotic groove, low vocal clutter",
          prompt:
            "Play 7 steady, low-distraction singular studio songs suited for deep focus & studying, tailored to my Taste DNA.",
          gradient: "from-sky-500/20 via-indigo-500/10 to-transparent",
          energyArc: "steady_focus",
        },
        {
          id: "late-night",
          title: "Late Night",
          subtitle:
            top.length > 1
              ? `Atmospheric evening cuts around ${top[0]} & ${top[1]}`
              : "Warm midnight R&B, electronic & downtempo",
          prompt:
            "Play 7 warm, atmospheric late-night singular studio songs anchored in my Taste DNA.",
          gradient: "from-purple-500/20 via-fuchsia-500/10 to-transparent",
          energyArc: "wind_down",
        },
        {
          id: "momentum",
          title: "Momentum",
          subtitle:
            top.length > 0
              ? `High-energy cuts from ${top[0]}'s lane`
              : "Upbeat hooks & kinetic groove from track 1",
          prompt:
            "Open strong with 7 high-energy, driving singular studio songs matched to my Taste DNA.",
          gradient: "from-amber-500/20 via-rose-500/10 to-transparent",
          energyArc: "peak_hype",
        },
      ];
    }, [tasteDna.favoriteArtists]);

    const handleLaunchStation = async (station: SpotifyStationCard) => {
      updateDjPrefs({ energyArc: station.energyArc });
      await executeDJCommand(station.prompt);
    };

    const handleDjSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!djInput.trim() || djBusy) return;
      const prompt = djInput.trim();
      setDjInput("");
      await executeDJCommand(prompt);
    };

    const handleCreateStation = async (e: React.FormEvent) => {
      e.preventDefault();
      const title = stationTitleDraft.trim();
      const vibe = stationVibeDraft.trim();
      if (!title || !vibe) {
        onShowToast("Give your station a name and a short vibe prompt.");
        return;
      }
      const prompt = `Play 7 singular studio songs matching "${vibe}", anchored in my Taste DNA.`;
      addCustomStation({
        title,
        subtitle: vibe,
        prompt,
        gradient: "from-cyan-500/20 via-emerald-500/10 to-transparent",
        energyArc: "auto",
      });
      setStationTitleDraft("");
      setStationVibeDraft("");
      setCreatingStation(false);
      await executeDJCommand(prompt);
    };

    // Library loaders
    const runSingleTrackSearch = useCallback(
      async (qOverride?: string) => {
        const q = (qOverride ?? searchQuery).trim();
        if (!q) return;
        setLibMode("search");
        setLoadingTracks(true);
        try {
          const ytRes = await fetch(
            `/api/music/search?q=${encodeURIComponent(q)}&limit=16`
          )
            .then((r) => (r.ok ? r.json() : { tracks: [] }))
            .catch(() => ({ tracks: [] }));
          const ytTracks: SpotifyTrack[] = Array.isArray(ytRes.tracks)
            ? ytRes.tracks
            : [];
          if (ytTracks.length > 0) {
            setTracks(ytTracks);
          } else {
            const token = await getValidAccessToken();
            if (token) {
              const spFallback = await searchSpotifyTracks(token, q, 12).catch(
                () => []
              );
              setTracks(spFallback);
            } else {
              setTracks([]);
            }
          }
        } finally {
          setLoadingTracks(false);
        }
      },
      [getValidAccessToken, searchQuery]
    );

    const loadSpotifyCollection = useCallback(
      async (mode: "liked" | "recent" | "top", pl?: SpotifyPlaylist) => {
        const token = await getValidAccessToken();
        if (!token) {
          onShowToast("Link Spotify in Settings to browse your library.");
          return;
        }
        setLoadingTracks(true);
        try {
          if (pl) {
            setActivePlaylist(pl);
            setLibMode("playlist");
            setTracks(await getPlaylistTracks(token, pl.id, 30));
          } else if (mode === "liked") {
            setLibMode("liked");
            setTracks(await getLikedTracks(token, 25));
          } else if (mode === "top") {
            setLibMode("top");
            setTracks(await getUserTopTracks(token, 20, "short_term"));
          } else {
            setLibMode("recent");
            setTracks(await getRecentlyPlayedTracks(token, 20));
          }
        } finally {
          setLoadingTracks(false);
        }
      },
      [getValidAccessToken, onShowToast]
    );

    // Tactile player keyboard shortcuts
    useEffect(() => {
      if (!isConnected) return;
      const onKey = (e: KeyboardEvent) => {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        if (e.altKey || e.metaKey || e.ctrlKey) return;

        if (e.code === "Space") {
          e.preventDefault();
          void togglePlayPause();
        } else if (e.key === "l" || e.key === "L") {
          if (playback.track) loveTrack(playback.track);
        } else if (e.shiftKey && e.code === "ArrowRight") {
          e.preventDefault();
          void skipNext();
        } else if (e.shiftKey && e.code === "ArrowLeft") {
          e.preventDefault();
          void skipPrev();
        }
      };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }, [isConnected, togglePlayPause, loveTrack, skipNext, skipPrev, playback.track]);

    const handleConnectSpotify = async (e: React.FormEvent) => {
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
      onShowToast("Copied Redirect URI");
      setTimeout(() => setCopiedRedirect(false), 1800);
    };

    const handleCycleBlend = () => {
      const idx = BLEND_STEPS.indexOf(blendSeconds);
      const next = BLEND_STEPS[(idx + 1) % BLEND_STEPS.length];
      setBlendSeconds(next);
    };

    const addFavoriteArtist = (name: string) => {
      const clean = name.trim();
      if (!clean) return;
      updateTasteDna((prev) => {
        if (
          prev.favoriteArtists.some(
            (a) => a.toLowerCase() === clean.toLowerCase()
          )
        ) {
          return prev;
        }
        return {
          ...prev,
          favoriteArtists: [clean, ...prev.favoriteArtists].slice(0, 35),
          onboardingCompleted: true,
        };
      });
    };

    const removeFavoriteArtist = (name: string) => {
      const lower = name.trim().toLowerCase();
      updateTasteDna((prev) => ({
        ...prev,
        favoriteArtists: prev.favoriteArtists.filter(
          (a) => a.toLowerCase() !== lower
        ),
      }));
    };

    const addDislikedGenre = (g: string) => {
      const clean = g.trim();
      if (!clean) return;
      updateTasteDna((prev) => {
        if (
          prev.dislikedGenres.some(
            (x) => x.toLowerCase() === clean.toLowerCase()
          )
        ) {
          return prev;
        }
        return {
          ...prev,
          dislikedGenres: [...prev.dislikedGenres, clean].slice(0, 15),
        };
      });
    };

    const saveOnboardingTaste = () => {
      if (onboardingArtists.length === 0) {
        onShowToast("Pick at least 1 artist (or click Skip for now).");
        return;
      }
      updateTasteDna((prev) => ({
        ...prev,
        favoriteArtists: onboardingArtists,
        onboardingCompleted: true,
      }));
      onShowToast(`Saved ${onboardingArtists.length} Taste DNA anchor artists!`);
    };

    const isNowLiked = Boolean(
      playback.track?.id && likedTrackIds[playback.track.id]
    );
    const showOnboarding =
      tasteDna.favoriteArtists.length === 0 && !tasteDna.onboardingCompleted;

    return (
      <div className="flex-1 flex flex-col gap-3.5 pb-6 max-w-[1380px] w-full mx-auto">
        {/* Clean Minimal Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border theme-panel px-4 py-2.5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Music className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0 flex items-center gap-2.5 flex-wrap">
              <h1 className="text-sm font-bold text-white tracking-tight">
                my player
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/10 px-2 py-0.5 text-[10px] font-medium text-white/75">
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    playback.isPlaying
                      ? "bg-emerald-400 animate-pulse"
                      : "bg-white/35"
                  }`}
                />
                {isCrossfading
                  ? "Blending"
                  : playback.isPlaying
                  ? `Deck ${activeDeck}`
                  : "Ready"}
              </span>

              {/* Taste DNA Pill */}
              <button
                type="button"
                onClick={() => setTasteModalOpen(true)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
                  tasteDna.favoriteArtists.length > 0
                    ? "border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25"
                    : "border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25"
                }`}
              >
                <Sparkles className="w-3 h-3" />
                {tasteDna.favoriteArtists.length > 0
                  ? `Taste DNA · ${tasteDna.favoriteArtists.length} artists`
                  : "Set up Taste DNA"}
              </button>
            </div>
          </div>

          {/* Right Controls: Focus Timer | Ambient Mixer | Voice DJ | Studio Settings */}
          <div className="flex flex-wrap items-center gap-1.5 relative">
            <button
              type="button"
              onClick={() => setFocusBarOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                focusBarOpen || focusRunning
                  ? "border-sky-400/45 bg-sky-500/20 text-sky-200"
                  : "border-white/10 bg-white/[0.04] text-white/70 hover:text-white"
              }`}
              title="Toggle Focus Timer"
            >
              <Timer className="w-3.5 h-3.5" />
              {focusRunning ? formatTimerSec(focusRemainingSec) : "Focus"}
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={() => setAmbientOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  ambientSound !== "off"
                    ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
                    : "border-white/10 bg-white/[0.04] text-white/70 hover:text-white"
                }`}
                title="Background Ambient Layer Mixer"
              >
                <Waves className="w-3.5 h-3.5" />
                {ambientSound === "off"
                  ? "Ambient"
                  : AMBIENT_OPTIONS.find((a) => a.id === ambientSound)?.label}
              </button>

              {ambientOpen && (
                <div className="absolute right-0 top-full mt-2 w-64 rounded-2xl border border-white/15 bg-zinc-950/95 backdrop-blur-xl p-3 shadow-2xl z-30 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white">
                      Ambient Layer
                    </span>
                    <button
                      type="button"
                      onClick={() => setAmbientOpen(false)}
                      className="text-white/40 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {AMBIENT_OPTIONS.map((opt) => {
                      const Icon = opt.icon;
                      const active = ambientSound === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectAmbient(opt.id)}
                          className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                              : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10"
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] text-white/55">
                      <span>Layer Level</span>
                      <span>{Math.round(ambientVolume * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={ambientVolume}
                      onChange={(e) =>
                        handleAmbientVolume(Number(e.target.value))
                      }
                      className="w-full accent-emerald-400 h-1 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>

            {voiceSupported && (
              <button
                type="button"
                onClick={() => void triggerVoiceListen()}
                className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  voiceStatus === "awake"
                    ? "border-emerald-400 bg-emerald-500/25 text-emerald-200 animate-pulse"
                    : voiceStatus === "processing"
                    ? "border-primary/60 bg-primary/20 text-highlight"
                    : "border-white/10 bg-white/[0.04] text-white/75 hover:text-white"
                }`}
                title="Talk to Kite DJ (⌥Space)"
              >
                {voiceStatus === "processing" ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Mic className="w-3.5 h-3.5" />
                )}
                Talk
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2.5 py-1.5 text-xs font-semibold text-white/75 hover:text-white transition-colors"
              title="Studio Settings & Spotify Link"
            >
              <Settings2 className="w-3.5 h-3.5" />
              Settings
            </button>
          </div>
        </div>

        {/* Zero-Friction Taste DNA Onboarding Card */}
        {showOnboarding && (
          <div className="rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/10 via-zinc-900/70 to-black/60 p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-300" />
                  Teach Kite DJ your taste in 15 seconds
                </h2>
                <p className="text-xs text-white/60 mt-0.5">
                  No more generic EDM or 1-hour mixes — every station & queue anchors on these artists.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {isSpotifyLinked ? (
                  <button
                    type="button"
                    disabled={syncingTaste}
                    onClick={() => void syncTasteFromSpotify()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs px-3 py-2 transition-colors disabled:opacity-60"
                  >
                    {syncingTaste ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Sync from Spotify
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 font-semibold text-xs px-3 py-2 transition-colors"
                  >
                    <Music className="w-3.5 h-3.5" />
                    Link Spotify
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    updateTasteDna({ onboardingCompleted: true })
                  }
                  className="text-xs text-white/45 hover:text-white px-2 py-1"
                >
                  Skip for now
                </button>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {QUICK_ONBOARDING_ARTISTS.map((artist) => {
                const selected = onboardingArtists.includes(artist);
                return (
                  <button
                    key={artist}
                    type="button"
                    onClick={() =>
                      setOnboardingArtists((prev) =>
                        prev.includes(artist)
                          ? prev.filter((a) => a !== artist)
                          : [...prev, artist]
                      )
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition-all ${
                      selected
                        ? "border-emerald-400 bg-emerald-500/25 text-emerald-100"
                        : "border-white/10 bg-white/[0.04] text-white/70 hover:bg-white/10"
                    }`}
                  >
                    {selected ? "✓ " : "+ "}
                    {artist}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={onboardingCustomArtist}
                onChange={(e) => setOnboardingCustomArtist(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    const clean = onboardingCustomArtist.trim();
                    if (clean && !onboardingArtists.includes(clean)) {
                      setOnboardingArtists((prev) => [...prev, clean]);
                    }
                    setOnboardingCustomArtist("");
                  }
                }}
                placeholder="Type any artist you love & hit Enter..."
                className="flex-1 min-w-[200px] rounded-xl border border-white/15 bg-black/40 px-3 py-2 text-xs text-white placeholder:text-white/35 focus:border-emerald-400/50 focus:outline-none"
              />
              {onboardingArtists.length > 0 && (
                <button
                  type="button"
                  onClick={saveOnboardingTaste}
                  className="rounded-xl bg-white text-zinc-950 font-bold text-xs px-4 py-2 hover:brightness-95 transition-all"
                >
                  Save {onboardingArtists.length} Artists
                </button>
              )}
            </div>
          </div>
        )}

        {/* Main 2-Column Studio Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* LEFT STAGE: Now Playing, Feedback, Vibe Steering, Ask DJ, Focus Timer */}
          <div className="lg:col-span-7 relative overflow-hidden rounded-3xl border theme-panel p-5 sm:p-6 space-y-5">
            {/* Ambient Album Art Backdrop */}
            {playback.track?.albumArt && (
              <div
                aria-hidden
                className="pointer-events-none absolute -inset-8 opacity-20 blur-3xl transition-all duration-700"
                style={{
                  backgroundImage: `url(${playback.track.albumArt})`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }}
              />
            )}

            <div className="relative z-10 space-y-5">
              {/* Focus Timer Bar (optional toggle) */}
              {focusBarOpen && (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-sky-400/30 bg-sky-500/10 px-3.5 py-2.5">
                  <div className="flex items-center gap-3">
                    <Timer className="w-4 h-4 text-sky-300" />
                    <span className="font-mono text-base font-bold text-white">
                      {formatTimerSec(focusRemainingSec)}
                    </span>
                    <div className="flex items-center gap-1 rounded-lg bg-black/30 p-0.5 text-[11px]">
                      {([25, 50] as const).map((min) => (
                        <button
                          key={min}
                          type="button"
                          onClick={() => {
                            setFocusPresetMin(min);
                            setFocusRunning(false);
                            setFocusRemainingSec(min * 60);
                          }}
                          className={`rounded-md px-2 py-0.5 font-semibold transition-colors ${
                            focusPresetMin === min
                              ? "bg-sky-400 text-zinc-950"
                              : "text-white/65 hover:text-white"
                          }`}
                        >
                          {min}m
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setFocusRunning((r) => !r)}
                      className="rounded-lg bg-sky-400 hover:bg-sky-300 text-zinc-950 font-bold text-xs px-2.5 py-1 transition-colors"
                    >
                      {focusRunning ? "Pause" : "Start"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setFocusRunning(false);
                        setFocusRemainingSec(focusPresetMin * 60);
                      }}
                      className="rounded-lg border border-white/15 bg-black/30 text-white/75 hover:text-white text-xs px-2 py-1"
                    >
                      Reset
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void executeDJCommand(
                          "Play 7 steady low-distraction instrumental or vocal-light studio tracks matched to my Taste DNA for deep focus."
                        )
                      }
                      className="rounded-lg border border-emerald-400/35 bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 font-semibold text-xs px-2.5 py-1 transition-colors"
                    >
                      Match My Focus
                    </button>
                  </div>
                </div>
              )}

              {/* Big Album Art + Track Info + Permanent 👍 / 👎 / 🚫 Controls */}
              <div className="flex flex-col sm:flex-row items-center sm:items-end gap-5">
                {playback.track?.albumArt ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={playback.track.albumArt}
                    alt={playback.track.name}
                    className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl object-cover shadow-2xl border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-36 h-36 sm:w-44 sm:h-44 rounded-2xl bg-black/40 border border-white/10 flex flex-col items-center justify-center gap-2 text-white/30 shrink-0">
                    <Headphones className="w-10 h-10" />
                    <span className="text-[11px] font-medium">
                      Pick a station →
                    </span>
                  </div>
                )}

                <div className="flex-1 min-w-0 text-center sm:text-left space-y-2 w-full">
                  <div className="text-[11px] uppercase tracking-widest text-emerald-300/80 font-semibold">
                    {playback.track
                      ? playback.track.albumName || "Single Studio Track"
                      : "Station-First Studio"}
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight truncate">
                    {playback.track?.name || "Drop into a station or ask Kite DJ"}
                  </h2>
                  <p className="text-sm text-white/65 truncate">
                    {playback.track?.artists.join(", ") ||
                      (tasteDna.favoriteArtists.length > 0
                        ? `Ready with your Taste DNA (${tasteDna.favoriteArtists.slice(0, 3).join(", ")})`
                        : "Real single studio songs only — mixes & loops blocked")}
                  </p>

                  {playback.track && (
                    <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => playback.track && loveTrack(playback.track)}
                        className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-all ${
                          isNowLiked
                            ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                            : "border-white/15 bg-white/[0.06] text-white/80 hover:border-emerald-400/40 hover:text-emerald-200"
                        }`}
                      >
                        <ThumbsUp className="w-3.5 h-3.5" />
                        {isNowLiked ? "Loved" : "Love"}
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          playback.track &&
                          void dislikeAndBlockTrack(playback.track, false)
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.06] hover:border-rose-400/45 hover:bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-white/75 hover:text-rose-200 transition-all"
                        title="Skip and never replay this track"
                      >
                        <ThumbsDown className="w-3.5 h-3.5" />
                        Skip &amp; Avoid
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          playback.track &&
                          void dislikeAndBlockTrack(playback.track, true)
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-black/30 hover:border-rose-500/50 hover:bg-rose-500/20 px-2.5 py-1.5 text-xs font-medium text-white/55 hover:text-rose-200 transition-all"
                        title="Never play this artist again"
                      >
                        <Ban className="w-3.5 h-3.5" />
                        Block Artist
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Progress + Transport Bar */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center gap-2.5">
                  <span className="text-[11px] font-mono text-white/50 w-9 text-right">
                    {formatMs(playback.positionMs)}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(1, playback.durationMs)}
                    value={Math.min(playback.positionMs, playback.durationMs)}
                    onChange={(e) => void seekTo(Number(e.target.value))}
                    className="flex-1 accent-emerald-400 h-1.5 cursor-pointer"
                    aria-label="Track progress"
                  />
                  <span className="text-[11px] font-mono text-white/50 w-9">
                    {formatMs(playback.durationMs)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => void toggleShuffle()}
                      className={`rounded-lg p-2 transition-colors ${
                        playback.shuffleState
                          ? "text-emerald-300 bg-emerald-500/15"
                          : "text-white/50 hover:text-white"
                      }`}
                      title="Shuffle"
                    >
                      <Shuffle className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void cycleRepeat()}
                      className={`rounded-lg p-2 transition-colors ${
                        playback.repeatState !== "off"
                          ? "text-emerald-300 bg-emerald-500/15"
                          : "text-white/50 hover:text-white"
                      }`}
                      title="Repeat"
                    >
                      {playback.repeatState === "track" ? (
                        <Repeat1 className="w-4 h-4" />
                      ) : (
                        <Repeat className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void skipPrev()}
                      className="rounded-xl p-2 text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                      aria-label="Previous"
                    >
                      <SkipBack className="w-5 h-5 fill-current" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void togglePlayPause()}
                      className="w-12 h-12 rounded-full bg-white text-zinc-950 hover:scale-105 active:scale-95 flex items-center justify-center shadow-lg transition-transform"
                      aria-label={playback.isPlaying ? "Pause" : "Play"}
                    >
                      {playback.isPlaying ? (
                        <Pause className="w-5 h-5 fill-current" />
                      ) : (
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void skipNext()}
                      className="rounded-xl p-2 text-white/80 hover:text-white hover:bg-white/10 transition-colors"
                      aria-label="Next"
                    >
                      <SkipForward className="w-5 h-5 fill-current" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5 w-24">
                    <Volume2 className="w-3.5 h-3.5 text-white/55 shrink-0" />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={playback.volumePercent}
                      onChange={(e) => void changeVolume(Number(e.target.value))}
                      className="w-full accent-emerald-400 h-1 cursor-pointer"
                      aria-label="Volume"
                    />
                  </div>
                </div>
              </div>

              {/* 1-Tap Live Vibe Steering Pills */}
              <div className="space-y-2 pt-1 border-t border-white/10">
                <div className="flex items-center justify-between text-[11px] text-white/50">
                  <span className="font-semibold uppercase tracking-wider">
                    1-Tap Steer Vibe
                  </span>
                  {autoRefilling && (
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <Loader2 className="w-3 h-3 animate-spin" />
                      Refilling queue…
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VIBE_STEER_PILLS.map((pill) => (
                    <button
                      key={pill.label}
                      type="button"
                      disabled={djBusy}
                      onClick={() => void executeDJCommand(pill.prompt)}
                      className="rounded-full border border-white/10 bg-white/[0.04] hover:border-emerald-400/45 hover:bg-emerald-500/15 hover:text-emerald-200 px-3 py-1 text-xs font-medium text-white/80 transition-all disabled:opacity-50"
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Unified Ask Kite DJ Command Input */}
              <div className="space-y-2">
                <form
                  onSubmit={handleDjSubmit}
                  className="flex items-center gap-2 rounded-2xl border border-white/15 bg-black/45 px-3 py-2"
                >
                  <Sparkles className="w-4 h-4 text-emerald-300 shrink-0" />
                  <input
                    type="text"
                    value={djInput}
                    onChange={(e) => setDjInput(e.target.value)}
                    placeholder={
                      voiceStatus === "awake"
                        ? voiceTranscript || "Listening…"
                        : 'Ask Kite DJ — "rainy drive vibe", "more chill", "undo"'
                    }
                    className="flex-1 bg-transparent text-xs sm:text-sm text-white placeholder:text-white/35 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={djBusy || !djInput.trim()}
                    className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs px-3 py-1.5 transition-colors disabled:opacity-40"
                  >
                    {djBusy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      "Spin"
                    )}
                  </button>
                </form>

                {(lastDjMessage || voiceError) && (
                  <div className="flex items-center gap-2 px-1 text-xs text-white/65">
                    <Radio
                      className={`w-3.5 h-3.5 shrink-0 ${
                        djSpeaking
                          ? "text-emerald-300 animate-pulse"
                          : "text-white/40"
                      }`}
                    />
                    <span className="truncate">
                      {voiceError
                        ? voiceError
                        : `Kite DJ: "${lastDjMessage}"`}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: Stations | Up Next | Search & Library */}
          <div className="lg:col-span-5 rounded-3xl border theme-panel p-4 flex flex-col gap-3.5 min-h-[470px]">
            {/* 3-Tab Switcher */}
            <div className="grid grid-cols-3 gap-1 rounded-2xl bg-black/40 border border-white/10 p-1">
              {(
                [
                  { id: "stations", label: "Stations" },
                  {
                    id: "queue",
                    label: `Up Next${queue.length > 0 ? ` (${queue.length})` : ""}`,
                  },
                  { id: "library", label: "Search & Lib" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setRightTab(tab.id)}
                  className={`rounded-xl py-1.5 text-xs font-semibold transition-all ${
                    rightTab === tab.id
                      ? "bg-white/15 text-white shadow-sm"
                      : "text-white/55 hover:text-white"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* TAB 1: STATIONS */}
            {rightTab === "stations" && (
              <div className="space-y-2.5 flex-1 overflow-y-auto pr-0.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
                    1-Click Personal Stations
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreatingStation((v) => !v)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-emerald-200"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    New Station
                  </button>
                </div>

                {creatingStation && (
                  <form
                    onSubmit={handleCreateStation}
                    className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-3 space-y-2"
                  >
                    <input
                      type="text"
                      value={stationTitleDraft}
                      onChange={(e) => setStationTitleDraft(e.target.value)}
                      placeholder="Station name (e.g. Rainy Drive)"
                      className="w-full rounded-xl border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none"
                    />
                    <input
                      type="text"
                      value={stationVibeDraft}
                      onChange={(e) => setStationVibeDraft(e.target.value)}
                      placeholder="3-word vibe (e.g. moody R&B night drive)"
                      className="w-full rounded-xl border border-white/15 bg-black/45 px-3 py-1.5 text-xs text-white placeholder:text-white/35 focus:outline-none"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setCreatingStation(false)}
                        className="text-xs text-white/55 hover:text-white px-2 py-1"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs px-3 py-1"
                      >
                        Save &amp; Play
                      </button>
                    </div>
                  </form>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-2">
                  {[...customStations, ...builtInStations].map((station) => (
                    <div
                      key={station.id}
                      className={`group relative rounded-2xl border border-white/10 bg-gradient-to-r ${station.gradient} bg-black/35 hover:border-emerald-400/45 transition-all p-3.5 flex items-center justify-between gap-3`}
                    >
                      <button
                        type="button"
                        disabled={djBusy}
                        onClick={() => void handleLaunchStation(station)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-white truncate">
                            {station.title}
                          </span>
                          {station.custom && (
                            <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-white/70">
                              Custom
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-white/60 line-clamp-1 mt-0.5">
                          {station.subtitle}
                        </p>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {station.custom && (
                          <button
                            type="button"
                            onClick={() => deleteCustomStation(station.id)}
                            className="rounded-lg p-1.5 text-white/35 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                            title="Delete custom station"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={djBusy}
                          onClick={() => void handleLaunchStation(station)}
                          className="w-9 h-9 rounded-full bg-white/10 group-hover:bg-emerald-500 group-hover:text-zinc-950 text-white flex items-center justify-center transition-colors"
                          aria-label={`Play ${station.title}`}
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 2: UP NEXT QUEUE */}
            {rightTab === "queue" && (
              <div className="flex flex-col gap-2.5 flex-1 min-h-0">
                <div className="flex items-center justify-between gap-2 px-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white/50">
                    Queue ({queue.length})
                  </span>
                  <div className="flex items-center gap-1.5">
                    {canUndoQueue && (
                      <button
                        type="button"
                        onClick={undoQueueChange}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2 py-1 text-[11px] text-white/75"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Undo
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={clearDjQueueOnly}
                      className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2 py-1 text-[11px] text-white/70"
                    >
                      Clear DJ
                    </button>
                    <button
                      type="button"
                      onClick={clearQueue}
                      className="rounded-lg border border-white/10 bg-white/[0.04] hover:bg-rose-500/15 hover:text-rose-200 px-2 py-1 text-[11px] text-white/60"
                    >
                      Clear All
                    </button>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[380px] pr-0.5">
                  {queue.length === 0 ? (
                    <div className="h-44 flex flex-col items-center justify-center text-center text-xs text-white/45 px-4">
                      <ListMusic className="w-7 h-7 mb-2 opacity-40" />
                      Queue is empty — launch a Station or search a single track.
                    </div>
                  ) : (
                    queue.map((t, idx) => (
                      <div
                        key={`${t.uri}-${idx}`}
                        draggable
                        onDragStart={() => setDragQueueIdx(idx)}
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={() => {
                          if (dragQueueIdx !== null && dragQueueIdx !== idx) {
                            reorderQueue(dragQueueIdx, idx);
                          }
                          setDragQueueIdx(null);
                        }}
                        className="group flex items-center gap-2.5 rounded-xl border border-white/10 bg-black/30 hover:bg-white/[0.06] px-2.5 py-2 transition-colors"
                      >
                        <GripVertical className="w-3.5 h-3.5 text-white/25 cursor-grab shrink-0" />
                        <button
                          type="button"
                          onClick={() => void playQueueItemAt(idx)}
                          className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                        >
                          {t.albumArt ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={t.albumArt}
                              alt={t.name}
                              className="w-9 h-9 rounded-lg object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                              <Music className="w-4 h-4 text-white/40" />
                            </div>
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-white truncate">
                              {t.name}
                            </p>
                            <p className="text-[11px] text-white/50 truncate">
                              {t.artists.join(", ")} · {formatMs(t.durationMs)}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => togglePinQueueItem(idx)}
                            className={`rounded-lg p-1 transition-colors ${
                              t.pinned
                                ? "text-amber-300 bg-amber-500/15"
                                : "text-white/30 hover:text-white"
                            }`}
                            title={t.pinned ? "Unpin" : "Pin"}
                          >
                            <Pin className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void dislikeAndBlockTrack(t, false)
                            }
                            className="rounded-lg p-1 text-white/30 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                            title="Skip & don't replay"
                          >
                            <ThumbsDown className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {/* TAB 3: SEARCH & LIBRARY */}
            {rightTab === "library" && (
              <div className="flex flex-col gap-2.5 flex-1 min-h-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runSingleTrackSearch();
                  }}
                  className="flex items-center gap-2 rounded-xl border border-white/15 bg-black/45 px-3 py-1.5"
                >
                  <Search className="w-3.5 h-3.5 text-white/45 shrink-0" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search single studio tracks…"
                    className="flex-1 bg-transparent text-xs text-white placeholder:text-white/35 focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="text-xs font-semibold text-emerald-300 hover:text-emerald-200"
                  >
                    Go
                  </button>
                </form>

                {isSpotifyLinked && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: "recent", label: "Recent" },
                        { id: "liked", label: "Liked" },
                        { id: "top", label: "Top" },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => void loadSpotifyCollection(m.id)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          libMode === m.id
                            ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
                            : "border-white/10 bg-white/[0.04] text-white/65 hover:text-white"
                        }`}
                      >
                        {m.label}
                      </button>
                    ))}
                    {playlists.length > 0 && (
                      <select
                        value={
                          libMode === "playlist" && activePlaylist
                            ? activePlaylist.id
                            : ""
                        }
                        onChange={(e) => {
                          const found = playlists.find(
                            (p) => p.id === e.target.value
                          );
                          if (found) void loadSpotifyCollection("recent", found);
                        }}
                        className="rounded-lg border border-white/10 bg-black/40 px-2 py-1 text-[11px] text-white/75 focus:outline-none max-w-[140px]"
                      >
                        <option value="">Playlists…</option>
                        {playlists.map((pl) => (
                          <option key={pl.id} value={pl.id}>
                            {pl.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}

                <div className="flex-1 overflow-y-auto space-y-1.5 max-h-[340px] pr-0.5">
                  {loadingTracks ? (
                    <div className="h-40 flex items-center justify-center text-white/50 text-xs gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Finding verified studio tracks…
                    </div>
                  ) : tracks.length === 0 ? (
                    <div className="h-40 flex items-center justify-center text-center text-xs text-white/45 px-4">
                      Search any song or artist above — mixes &amp; 1-hour loops are automatically filtered out.
                    </div>
                  ) : (
                    tracks.map((t) => (
                      <div
                        key={t.uri}
                        className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 hover:bg-white/[0.06] px-2.5 py-2 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => void playTrack(t)}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
                        >
                          {t.albumArt ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={t.albumArt}
                              alt={t.name}
                              className="w-9 h-9 rounded-lg object-cover shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-lg bg-white/10 flex items-center justify-center shrink-0">
                              <Music className="w-4 h-4 text-white/40" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">
                              {t.name}
                            </p>
                            <p className="text-[11px] text-white/50 truncate">
                              {t.artists.join(", ")} · {formatMs(t.durationMs)}
                            </p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => void enqueueTrack(t)}
                          className="rounded-lg border border-white/10 bg-white/[0.05] hover:bg-emerald-500/20 hover:text-emerald-200 px-2 py-1 text-[11px] font-medium text-white/75 shrink-0"
                        >
                          + Queue
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>

        {/* TASTE DNA MODAL */}
        {tasteModalOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-xl rounded-3xl border border-white/15 bg-zinc-950 p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-5 h-5 text-emerald-300" />
                  <h2 className="text-base font-bold text-white">
                    Your Taste DNA
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setTasteModalOpen(false)}
                  className="rounded-lg p-1.5 text-white/50 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <span className="text-xs text-white/70">
                  {tasteDna.syncedFromSpotifyAt
                    ? `Last synced from Spotify ${new Date(
                        tasteDna.syncedFromSpotifyAt
                      ).toLocaleDateString()}`
                    : "Pull your Spotify top artists & likes or manage manually."}
                </span>
                {isSpotifyLinked ? (
                  <button
                    type="button"
                    disabled={syncingTaste}
                    onClick={() => void syncTasteFromSpotify()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs px-3 py-1.5"
                  >
                    {syncingTaste ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Sync Spotify
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTasteModalOpen(false);
                      setSettingsOpen(true);
                    }}
                    className="rounded-xl border border-white/15 bg-white/10 text-xs font-semibold text-white px-3 py-1.5"
                  >
                    Link Spotify
                  </button>
                )}
              </div>

              {/* Favorite Artists */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  Favorite Artists ({tasteDna.favoriteArtists.length})
                </label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addFavoriteArtist(artistDraft);
                    setArtistDraft("");
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={artistDraft}
                    onChange={(e) => setArtistDraft(e.target.value)}
                    placeholder="Add artist…"
                    className="flex-1 rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white px-3 py-1.5"
                  >
                    Add
                  </button>
                </form>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                  {tasteDna.favoriteArtists.map((a) => (
                    <span
                      key={a}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-xs text-emerald-100"
                    >
                      {a}
                      <button
                        type="button"
                        onClick={() => removeFavoriteArtist(a)}
                        className="hover:text-white"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Disliked Genres */}
              <div className="space-y-2">
                <label className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  Disliked Genres (Never Play)
                </label>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    addDislikedGenre(dislikedGenreDraft);
                    setDislikedGenreDraft("");
                  }}
                  className="flex gap-2"
                >
                  <input
                    type="text"
                    value={dislikedGenreDraft}
                    onChange={(e) => setDislikedGenreDraft(e.target.value)}
                    placeholder="e.g. country, brostep, nightcore…"
                    className="flex-1 rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-white/15 hover:bg-white/25 text-xs font-semibold text-white px-3 py-1.5"
                  >
                    Avoid
                  </button>
                </form>
                <div className="flex flex-wrap gap-1.5">
                  {tasteDna.dislikedGenres.map((g) => (
                    <span
                      key={g}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/30 bg-rose-500/15 px-2.5 py-0.5 text-xs text-rose-200"
                    >
                      {g}
                      <button
                        type="button"
                        onClick={() =>
                          updateTasteDna((prev) => ({
                            ...prev,
                            dislikedGenres: prev.dislikedGenres.filter(
                              (x) => x !== g
                            ),
                          }))
                        }
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Blocked Artists */}
              {tasteDna.blockedArtists.length > 0 && (
                <div className="space-y-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-white/60">
                    Blocked Artists ({tasteDna.blockedArtists.length})
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {tasteDna.blockedArtists.map((a) => (
                      <button
                        key={a}
                        type="button"
                        onClick={() => unblockArtist(a)}
                        className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.05] hover:bg-white/15 px-2.5 py-0.5 text-xs text-white/75"
                        title="Click to unblock"
                      >
                        {a} <X className="w-3 h-3" />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* STUDIO SETTINGS MODAL (Audio, DJ Brain, Drive Mode, Spotify Connect) */}
        {settingsOpen && (
          <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-2xl rounded-3xl border border-white/15 bg-zinc-950 p-5 sm:p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <Settings2 className="w-5 h-5 text-emerald-300" />
                  <h2 className="text-base font-bold text-white">
                    DJ &amp; Studio Settings
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSettingsOpen(false)}
                  className="rounded-lg p-1.5 text-white/50 hover:text-white hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Playback & Modes */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSettingsOpen(false);
                    setDriveModeOpen(true);
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-200"
                >
                  <Car className="w-3.5 h-3.5" />
                  Drive Mode
                </button>
                <button
                  type="button"
                  onClick={() => setInfiniteRadio(!infiniteRadio)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    infiniteRadio
                      ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                      : "border-white/10 bg-white/[0.04] text-white/65"
                  }`}
                >
                  <InfinityIcon className="w-3.5 h-3.5" />
                  Endless: {infiniteRadio ? "ON" : "OFF"}
                </button>
                <button
                  type="button"
                  onClick={handleCycleBlend}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.05] px-3 py-2 text-xs font-semibold text-white/80"
                >
                  Blend: {blendSeconds === 0 ? "Off" : `${blendSeconds}s`}
                </button>
                <button
                  type="button"
                  onClick={() => setVoiceReplyEnabled(!voiceReplyEnabled)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                    voiceReplyEnabled
                      ? "border-sky-400/40 bg-sky-500/15 text-sky-200"
                      : "border-white/10 bg-white/[0.04] text-white/65"
                  }`}
                >
                  DJ Voice: {voiceReplyEnabled ? "ON" : "OFF"}
                </button>
              </div>

              {/* Discovery Ratio & Energy Arc */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-white/75">
                    Discovery Ratio
                  </label>
                  <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/50 border border-white/10 p-1">
                    {(["familiar", "balanced", "explorer"] as SpotifyDiscoveryRatio[]).map(
                      (r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => updateDjPrefs({ discoveryRatio: r })}
                          className={`rounded-lg py-1.5 text-xs font-semibold capitalize ${
                            djPrefs.discoveryRatio === r
                              ? "bg-emerald-500 text-zinc-950"
                              : "text-white/65 hover:text-white"
                          }`}
                        >
                          {r}
                        </button>
                      )
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-white/75">
                    Energy Arc
                  </label>
                  <select
                    value={djPrefs.energyArc}
                    onChange={(e) =>
                      updateDjPrefs({
                        energyArc: e.target.value as SpotifyEnergyArc,
                      })
                    }
                    className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white focus:outline-none"
                  >
                    <option value="auto">Auto</option>
                    <option value="steady_focus">Steady Focus</option>
                    <option value="build_up">Build-Up</option>
                    <option value="peak_hype">Peak Hype</option>
                    <option value="wind_down">Wind-Down</option>
                  </select>
                </div>
              </div>

              {/* Voice & Radio Breaks */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-white/75">
                    DJ Voice Persona
                  </label>
                  <select
                    value={djVoice}
                    onChange={(e) =>
                      setDjVoice(e.target.value as SpotifyDJVoice)
                    }
                    className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white focus:outline-none"
                  >
                    <option value="Kite-DJ-ZeroShot">Kite DJ Natural</option>
                    <option value="Kite-DJ-Voice2">Kite DJ Deep</option>
                    <option value="Magpie-Multilingual.EN-US.Leo">Leo</option>
                    <option value="Magpie-Multilingual.EN-US.Aria">Aria</option>
                    <option value="Magpie-Multilingual.EN-US.Mia">Mia</option>
                    <option value="Magpie-Multilingual.EN-US.Jason">Jason</option>
                    <option value="Magpie-Multilingual.EN-US.Sofia">Sofia</option>
                  </select>
                </div>

                <div className="flex items-end gap-2">
                  <button
                    type="button"
                    onClick={() => setRadioMode(!radioMode)}
                    className={`flex-1 rounded-xl border py-2 px-3 text-xs font-semibold ${
                      radioMode
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-200"
                        : "border-white/10 bg-white/[0.04] text-white/65"
                    }`}
                  >
                    Radio Breaks: {radioMode ? `Every ${djPrefs.radioBreakInterval || 3}` : "Off"}
                  </button>
                  <button
                    type="button"
                    onClick={() => void triggerRadioBreakNow(false)}
                    className="rounded-xl border border-white/15 bg-white/10 hover:bg-white/20 px-3 py-2 text-xs font-semibold text-white"
                  >
                    Break ({tracksUntilRadioBreak})
                  </button>
                </div>
              </div>

              {/* Deep Progress Check-In Break Setting (Every N Radio Breaks) */}
              <div className="rounded-2xl border border-sky-400/20 bg-sky-500/10 p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">
                      Longer Progress Check-In Break
                    </div>
                    <p className="text-[11px] text-white/60">
                      Breaks down today&apos;s tasks, schedule &amp; study updates + motivation every{" "}
                      {djPrefs.deepProgressBreakEvery || 3} radio breaks.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateDjPrefs({
                        deepProgressBreakEnabled:
                          djPrefs.deepProgressBreakEnabled === false,
                      })
                    }
                    className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      djPrefs.deepProgressBreakEnabled !== false
                        ? "border-sky-400/50 bg-sky-500/25 text-sky-100"
                        : "border-white/15 bg-white/[0.05] text-white/60"
                    }`}
                  >
                    {djPrefs.deepProgressBreakEnabled !== false ? "ON" : "OFF"}
                  </button>
                </div>

                {djPrefs.deepProgressBreakEnabled !== false && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-white/65">Every</span>
                      {[2, 3, 4, 5].map((n) => {
                        const active =
                          (djPrefs.deepProgressBreakEvery || 3) === n;
                        return (
                          <button
                            key={n}
                            type="button"
                            onClick={() =>
                              updateDjPrefs({ deepProgressBreakEvery: n })
                            }
                            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition-colors ${
                              active
                                ? "bg-sky-400 text-zinc-950"
                                : "bg-black/40 text-white/65 hover:text-white"
                            }`}
                          >
                            {n}
                          </button>
                        );
                      })}
                      <span className="text-[11px] text-white/65">
                        breaks{" "}
                        {breaksUntilDeepBreak > 0
                          ? `(next in ${breaksUntilDeepBreak})`
                          : ""}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => void triggerRadioBreakNow(true)}
                      className="rounded-xl border border-sky-400/40 bg-sky-500/20 hover:bg-sky-500/30 px-3 py-1 text-xs font-semibold text-sky-100 transition-colors"
                    >
                      Test Check-In Now
                    </button>
                  </div>
                )}
              </div>

              {/* Custom Rule & Last.fm Key */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  value={djPrefs.customPersonaNote || ""}
                  onChange={(e) =>
                    updateDjPrefs({ customPersonaNote: e.target.value })
                  }
                  placeholder="Custom DJ rule (e.g. only 2010s+ releases)…"
                  className="rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white focus:outline-none"
                />
                <input
                  type="password"
                  value={djPrefs.lastFmApiKey || ""}
                  onChange={(e) =>
                    updateDjPrefs({ lastFmApiKey: e.target.value })
                  }
                  placeholder="Optional Last.fm API Key for deeper similarity…"
                  className="rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white focus:outline-none"
                />
              </div>

              {voiceSupported && (
                <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5">
                  <span className="text-xs text-white/75">
                    Hands-Free Wake Word (&quot;Hey Kite&quot;)
                  </span>
                  <button
                    type="button"
                    onClick={() => setHandsFreeEnabled(!handsFreeEnabled)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1 text-xs font-semibold ${
                      handsFreeEnabled
                        ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
                        : "border-white/10 bg-white/[0.05] text-white/65"
                    }`}
                  >
                    {handsFreeEnabled ? (
                      <Mic className="w-3.5 h-3.5" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5" />
                    )}
                    {handsFreeEnabled ? "Listening" : "Off"}
                  </button>
                </div>
              )}

              {/* Spotify Link Section */}
              <div className="rounded-2xl border border-white/10 bg-black/40 p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-white/75">
                    Spotify Taste Link ({isSpotifyLinked ? "Connected" : "Optional"})
                  </span>
                  {isSpotifyLinked && (
                    <button
                      type="button"
                      onClick={disconnect}
                      className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"
                    >
                      <Unlink className="w-3.5 h-3.5" />
                      Disconnect
                    </button>
                  )}
                </div>

                {isSpotifyLinked ? (
                  <div className="flex items-center justify-between text-xs text-white/70">
                    <span>
                      Linked as <strong>{auth?.user?.display_name || "Spotify User"}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => void syncTasteFromSpotify()}
                      className="rounded-xl bg-emerald-500 text-zinc-950 font-bold px-3 py-1.5"
                    >
                      Sync Taste Now
                    </button>
                  </div>
                ) : (
                  <form onSubmit={handleConnectSpotify} className="space-y-2.5">
                    <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-black/50 px-3 py-1.5">
                      <code className="flex-1 text-[11px] text-emerald-200 truncate font-mono">
                        {redirectUri}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyRedirect}
                        className="inline-flex items-center gap-1 text-[11px] text-white/80 hover:text-white"
                      >
                        {copiedRedirect ? (
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        Copy URI
                      </button>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={clientIdDraft}
                        onChange={(e) => setClientIdDraft(e.target.value)}
                        placeholder="Paste Spotify Developer Client ID…"
                        className="flex-1 rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white font-mono focus:outline-none"
                      />
                      <button
                        type="submit"
                        className="rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs px-4 py-2"
                      >
                        Connect
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Full-Screen Car-Friendly Drive Mode Overlay */}
        {driveModeOpen && (
          <div className="fixed inset-0 z-50 bg-zinc-950 flex flex-col justify-between p-6 sm:p-10 select-none">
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
                      ? "Stereo A2DP Safe · Double-press Prev or tap to talk"
                      : "Endless Auto-DJ · Singular Studio Tracks"}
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

            <div className="flex-1 flex flex-col items-center justify-center gap-7 py-4">
              <div className="flex items-center gap-4 max-w-xl w-full justify-center">
                {playback.track?.albumArt ? (
                  // eslint-disable-next-line @next/next/no-img-element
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

              <button
                type="button"
                onClick={() => void triggerVoiceListen()}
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
                    ? voiceTranscript || "Say a vibe or artist"
                    : lastDjMessage || 'e.g. "play my daily mix"'}
                </span>
              </button>
            </div>

            <div className="max-w-xl w-full mx-auto flex items-center justify-between gap-4 pb-2">
              <button
                type="button"
                onClick={() => void skipPrev()}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl border border-white/15 bg-white/[0.06] hover:bg-white/15 active:scale-95 flex items-center justify-center text-white transition-all"
                aria-label="Previous track"
              >
                <SkipBack className="w-7 h-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => void togglePlayPause()}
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
                onClick={() => void skipNext()}
                className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl border border-white/15 bg-white/[0.06] hover:bg-white/15 active:scale-95 flex items-center justify-center text-white transition-all"
                aria-label="Next track"
              >
                <SkipForward className="w-7 h-7 fill-current" />
              </button>

              <button
                type="button"
                onClick={() => playback.track && loveTrack(playback.track)}
                className={`w-16 h-16 sm:w-20 sm:h-20 rounded-3xl border active:scale-95 flex items-center justify-center transition-all ${
                  isNowLiked
                    ? "border-rose-400/50 bg-rose-500/20 text-rose-300"
                    : "border-white/15 bg-white/[0.06] hover:bg-white/15 text-white/75"
                }`}
                aria-label="Love track"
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

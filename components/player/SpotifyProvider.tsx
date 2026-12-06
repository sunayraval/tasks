"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  computeJourneyProgress,
  computeSyllabusProgress,
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_SPOTIFY_DJ_PREFS,
  DEFAULT_SPOTIFY_TASTE_DNA,
  SpotifyAuthState,
  SpotifyDevice,
  SpotifyDJPreferences,
  SpotifyDJResponse,
  SpotifyDJTurn,
  SpotifyDJVoice,
  SpotifyPlaybackSnapshot,
  SpotifyPlaylist,
  SpotifySessionFeedback,
  SpotifyStationCard,
  SpotifyTasteDNA,
  SpotifyTrack,
  TaskItem,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  computeMyDayLiveTelemetry,
  formatTime12h,
  getLocalDateYMD,
  isTaskDoneStatus,
} from "@/utils/myDayUtils";
import {
  completeSpotifyPKCECallback,
  loadSpotifyAuthState,
  refreshSpotifyToken,
  saveSpotifyAuthState,
  startSpotifyPKCELogin,
} from "@/utils/spotify/auth";
import {
  getLikedTracks,
  getPlaylistTracks,
  getRecentlyPlayedTracks,
  getUserPlaylists,
  getUserTopArtists,
  getUserTopTracks,
  removeSpotifyTrack,
  saveSpotifyTrack,
} from "@/utils/spotify/api";
import {
  DualDeckEngine,
  type DualDeckSnapshot,
} from "@/utils/music/dualDeckEngine";
import {
  speakShortDJReply,
  useKiteVoiceDJ,
} from "@/hooks/useKiteVoiceDJ";

interface SpotifyContextValue {
  auth: SpotifyAuthState | null;
  isConnected: boolean;
  isSpotifyLinked: boolean;
  isPremium: boolean;
  sdkReady: boolean;
  sdkDeviceId: string | null;
  activeDeck: "A" | "B";
  isCrossfading: boolean;
  playback: SpotifyPlaybackSnapshot;
  devices: SpotifyDevice[];
  playlists: SpotifyPlaylist[];
  queue: SpotifyTrack[];
  queueDirty: boolean;
  canUndoQueue: boolean;
  undoQueueChange: () => void;
  togglePinQueueItem: (index: number) => void;
  clearDjQueueOnly: () => void;
  playQueueItemAt: (index: number) => Promise<void>;
  likedTrackIds: Record<string, boolean>;
  djBusy: boolean;
  djSpeaking: boolean;
  lastDjMessage: string | null;
  djHistory: SpotifyDJTurn[];
  djPrefs: SpotifyDJPreferences;
  updateDjPrefs: (updates: Partial<SpotifyDJPreferences>) => void;
  sessionFeedback: SpotifySessionFeedback;
  djVoice: SpotifyDJVoice;
  setDjVoice: (v: SpotifyDJVoice) => void;
  blendSeconds: 0 | 4 | 6 | 8;
  setBlendSeconds: (s: 0 | 4 | 6 | 8) => void;
  infiniteRadio: boolean;
  setInfiniteRadio: (v: boolean) => void;
  autoRefilling: boolean;
  radioMode: boolean;
  setRadioMode: (v: boolean) => void;
  tracksUntilRadioBreak: number;
  breaksUntilDeepBreak: number;
  triggerRadioBreakNow: (forceDeep?: boolean) => Promise<void>;
  // Hands-free wake-word DJ & Car Bluetooth Safe Mode
  handsFreeEnabled: boolean;
  setHandsFreeEnabled: (v: boolean) => void;
  carBluetoothMode: boolean;
  setCarBluetoothMode: (v: boolean) => void;
  voiceReplyEnabled: boolean;
  setVoiceReplyEnabled: (v: boolean) => void;
  voiceSupported: boolean;
  voiceStatus: "idle" | "passive" | "awake" | "processing";
  voiceMicActive: boolean;
  voiceError: string | null;
  voiceTranscript: string;
  voiceHeardPreview: string;
  triggerVoiceListen: () => Promise<void>;
  // Actions
  connectWithClientId: (clientId: string) => Promise<void>;
  disconnect: () => void;
  getValidAccessToken: () => Promise<string | null>;
  refreshLibraryAndQueue: () => Promise<void>;
  playTrack: (track: SpotifyTrack, queueTracks?: SpotifyTrack[] | string[]) => Promise<void>;
  playPlaylist: (playlistUri: string) => Promise<void>;
  enqueueTrack: (track: SpotifyTrack) => Promise<void>;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  toggleLikeTrack: (trackId: string, trackName?: string) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  skipNext: () => Promise<void>;
  skipPrev: () => Promise<void>;
  seekTo: (ms: number) => Promise<void>;
  changeVolume: (pct: number) => Promise<void>;
  toggleShuffle: () => Promise<void>;
  cycleRepeat: () => Promise<void>;
  selectDevice: (deviceId: string) => Promise<void>;
  executeDJCommand: (prompt: string) => Promise<SpotifyDJResponse>;
  // Taste DNA & Custom Stations
  tasteDna: SpotifyTasteDNA;
  syncingTaste: boolean;
  customStations: SpotifyStationCard[];
  updateTasteDna: (
    updater:
      | Partial<SpotifyTasteDNA>
      | ((prev: SpotifyTasteDNA) => SpotifyTasteDNA)
  ) => void;
  syncTasteFromSpotify: () => Promise<void>;
  loveTrack: (track: SpotifyTrack) => void;
  dislikeAndBlockTrack: (track: SpotifyTrack, blockArtist?: boolean) => Promise<void>;
  unblockArtist: (artist: string) => void;
  addCustomStation: (
    station: Omit<SpotifyStationCard, "id" | "custom">
  ) => void;
  deleteCustomStation: (id: string) => void;
}

const QUEUE_STORAGE_KEY = "kite_dual_deck_queue_v1";
const LIKED_STORAGE_KEY = "kite_dual_deck_liked_v1";
const TASTE_DNA_STORAGE_KEY = "kite_taste_dna_v1";
const CUSTOM_STATIONS_STORAGE_KEY = "kite_custom_stations_v1";

const DEFAULT_PLAYBACK: SpotifyPlaybackSnapshot = {
  isPlaying: false,
  track: null,
  positionMs: 0,
  durationMs: 0,
  volumePercent: 80,
  shuffleState: false,
  repeatState: "off",
  activeDeviceId: "kite-dual-deck",
  activeDeviceName: "Kite Dual-Deck",
  updatedAt: 0,
};

function extractYtId(uriOrId?: string | null): string | null {
  if (!uriOrId) return null;
  if (uriOrId.startsWith("yt:")) {
    const id = uriOrId.slice(3).trim();
    return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
  }
  return /^[a-zA-Z0-9_-]{11}$/.test(uriOrId) ? uriOrId : null;
}

function getTrackKey(t: SpotifyTrack): string {
  const n = (t.name || "")
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, "")
    .replace(/[^a-z0-9]/g, "");
  const a = (t.artists?.[0] || "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
  return `${n}::${a}`;
}

const SpotifyContext = createContext<SpotifyContextValue | null>(null);

export function useSpotify(): SpotifyContextValue {
  const ctx = useContext(SpotifyContext);
  if (!ctx) {
    throw new Error("useSpotify must be used inside SpotifyProvider");
  }
  return ctx;
}

interface SpotifyProviderProps {
  children: React.ReactNode;
  workspaceConfig: WorkspaceConfig;
  tasks?: TaskItem[];
  userName?: string;
  effectiveApiKey: string;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onShowToast: (msg: string) => void;
  onSpotifyConnectedNavigate?: () => void;
}

export const SpotifyProvider: React.FC<SpotifyProviderProps> = ({
  children,
  workspaceConfig,
  tasks = [],
  userName = "",
  effectiveApiKey,
  onUpdateWorkspaceConfig,
  onShowToast,
  onSpotifyConnectedNavigate,
}) => {
  const [auth, setAuth] = useState<SpotifyAuthState | null>(null);
  const [activeDeck, setActiveDeck] = useState<"A" | "B">("A");
  const [isCrossfading, setIsCrossfading] = useState(false);
  const [playback, setPlayback] =
    useState<SpotifyPlaybackSnapshot>(DEFAULT_PLAYBACK);
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [queue, setQueue] = useState<SpotifyTrack[]>([]);
  const [queueHistory, setQueueHistory] = useState<SpotifyTrack[][]>([]);
  const [playHistory, setPlayHistory] = useState<SpotifyTrack[]>([]);
  const [likedTrackIds, setLikedTrackIds] = useState<Record<string, boolean>>(
    {}
  );
  const [djBusy, setDjBusy] = useState(false);
  const [djSpeaking, setDjSpeaking] = useState(false);
  const [lastDjMessage, setLastDjMessage] = useState<string | null>(null);
  const [djHistory, setDjHistory] = useState<SpotifyDJTurn[]>([]);
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(false);
  const [carBluetoothMode, setCarBluetoothModeState] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const lastPrevTapAtRef = useRef<number>(0);
  const prevTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const setCarBluetoothMode = useCallback(
    (enabled: boolean) => {
      setCarBluetoothModeState(enabled);
      try {
        localStorage.setItem("kite_car_bluetooth_mode_v1", enabled ? "1" : "0");
      } catch {}
      if (enabled) {
        setHandsFreeEnabled(false);
        onShowToast(
          "Car Bluetooth Safe ON — Stereo A2DP locked! Double-press ⏮ Prev on steering wheel (or tap screen) to talk."
        );
      } else {
        onShowToast("Car Bluetooth Safe OFF");
      }
    },
    [onShowToast]
  );

  useEffect(() => {
    try {
      if (localStorage.getItem("kite_car_bluetooth_mode_v1") === "1") {
        setCarBluetoothModeState(true);
      }
    } catch {}
  }, []);
  const [djVoice, setDjVoice] = useState<SpotifyDJVoice>("Kite-DJ-ZeroShot");
  const [blendSeconds, setBlendSeconds] = useState<0 | 4 | 6 | 8>(6);
  const [infiniteRadio, setInfiniteRadio] = useState(true);
  const [autoRefilling, setAutoRefilling] = useState(false);
  const [radioMode, setRadioMode] = useState(true);
  const [tracksPlayedSinceBreak, setTracksPlayedSinceBreak] = useState(0);
  const [radioBreakCount, setRadioBreakCount] = useState(0);
  const radioBreakCountRef = useRef(radioBreakCount);
  radioBreakCountRef.current = radioBreakCount;
  const tasksRef = useRef<TaskItem[]>(tasks);
  tasksRef.current = tasks;
  const [sessionFeedback, setSessionFeedback] = useState<SpotifySessionFeedback>(
    { skipped: [], liked: [], completed: [] }
  );
  const [tasteDna, setTasteDna] = useState<SpotifyTasteDNA>(
    DEFAULT_SPOTIFY_TASTE_DNA
  );
  const [syncingTaste, setSyncingTaste] = useState(false);
  const [customStations, setCustomStations] = useState<SpotifyStationCard[]>(
    []
  );

  const tasteDnaRef = useRef(tasteDna);
  tasteDnaRef.current = tasteDna;

  useEffect(() => {
    try {
      const savedDna = localStorage.getItem(TASTE_DNA_STORAGE_KEY);
      if (savedDna) {
        const parsed = JSON.parse(savedDna);
        if (parsed && typeof parsed === "object") {
          setTasteDna({ ...DEFAULT_SPOTIFY_TASTE_DNA, ...parsed });
        }
      }
      const savedStations = localStorage.getItem(CUSTOM_STATIONS_STORAGE_KEY);
      if (savedStations) {
        const parsed = JSON.parse(savedStations);
        if (Array.isArray(parsed)) {
          setCustomStations(parsed);
        }
      }
    } catch {
      // ignore invalid storage
    }
  }, []);

  const updateTasteDna = useCallback(
    (
      updater:
        | Partial<SpotifyTasteDNA>
        | ((prev: SpotifyTasteDNA) => SpotifyTasteDNA)
    ) => {
      setTasteDna((prev) => {
        const next =
          typeof updater === "function"
            ? updater(prev)
            : { ...prev, ...updater };
        try {
          localStorage.setItem(TASTE_DNA_STORAGE_KEY, JSON.stringify(next));
        } catch {}
        return next;
      });
    },
    []
  );

  const addCustomStation = useCallback(
    (station: Omit<SpotifyStationCard, "id" | "custom">) => {
      const created: SpotifyStationCard = {
        ...station,
        id: `station_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        custom: true,
      };
      setCustomStations((prev) => {
        const next = [created, ...prev].slice(0, 12);
        try {
          localStorage.setItem(
            CUSTOM_STATIONS_STORAGE_KEY,
            JSON.stringify(next)
          );
        } catch {}
        return next;
      });
    },
    []
  );

  const deleteCustomStation = useCallback((id: string) => {
    setCustomStations((prev) => {
      const next = prev.filter((s) => s.id !== id);
      try {
        localStorage.setItem(CUSTOM_STATIONS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  const djPrefs: SpotifyDJPreferences = {
    ...DEFAULT_SPOTIFY_DJ_PREFS,
    ...(workspaceConfig.spotifyDjPrefs || {}),
  };
  const djPrefsRef = useRef(djPrefs);
  djPrefsRef.current = djPrefs;

  const updateDjPrefs = useCallback(
    (updates: Partial<SpotifyDJPreferences>) => {
      onUpdateWorkspaceConfig({
        spotifyDjPrefs: { ...djPrefsRef.current, ...updates },
      });
    },
    [onUpdateWorkspaceConfig]
  );

  // Refs for stable async callbacks
  const authRef = useRef<SpotifyAuthState | null>(null);
  authRef.current = auth;
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const playHistoryRef = useRef(playHistory);
  playHistoryRef.current = playHistory;
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const djHistoryRef = useRef(djHistory);
  djHistoryRef.current = djHistory;
  const sessionFeedbackRef = useRef(sessionFeedback);
  sessionFeedbackRef.current = sessionFeedback;
  const blendSecondsRef = useRef(blendSeconds);
  blendSecondsRef.current = blendSeconds;
  const infiniteRadioRef = useRef(infiniteRadio);
  infiniteRadioRef.current = infiniteRadio;
  const radioModeRef = useRef(radioMode);
  radioModeRef.current = radioMode;
  const tracksPlayedSinceBreakRef = useRef(tracksPlayedSinceBreak);
  tracksPlayedSinceBreakRef.current = tracksPlayedSinceBreak;

  const engineRef = useRef<DualDeckEngine | null>(null);
  const ytResolveCacheRef = useRef<Map<string, string>>(new Map());
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioUnlockedRef = useRef(false);
  const autoRefillLockRef = useRef(false);
  const radioBreakRunningRef = useRef(false);
  const prebufferedBreakRef = useRef<{
    forTrackUri: string;
    nextTrackUri: string | null;
    script: string;
    audioBlob: Blob | null;
  } | null>(null);
  const prebufferingForKeyRef = useRef<string | null>(null);
  const lastCountedRadioUriRef = useRef<string | null>(null);
  const recentSetTracksRef = useRef<Array<{ name: string; artists: string }>>(
    []
  );
  const recentPlayedKeysRef = useRef<string[]>([]);

  const stripEmotionTags = useCallback((raw: string): string => {
    return raw
      .replace(
        /\((?:excited|warm|relaxed|soft|confident|chuckle|laughing|whispering|sigh|happy|sad|calm|energetic)\)\s*/gi,
        ""
      )
      .replace(/\s+/g, " ")
      .trim();
  }, []);

  // Hydrate persisted Kite-Owned Queue & Liked tracks on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const savedQ = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (savedQ) {
        const parsed = JSON.parse(savedQ);
        if (Array.isArray(parsed)) setQueue(parsed);
      }
      const savedLikes = localStorage.getItem(LIKED_STORAGE_KEY);
      if (savedLikes) {
        const parsed = JSON.parse(savedLikes);
        if (parsed && typeof parsed === "object") setLikedTrackIds(parsed);
      }
    } catch {}
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue.slice(0, 60)));
    } catch {}
  }, [queue]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      localStorage.setItem(LIKED_STORAGE_KEY, JSON.stringify(likedTrackIds));
    } catch {}
  }, [likedTrackIds]);

  // Unlock persistent HTMLAudioElement + Web AudioContext on first user gesture (iOS/Mobile/Desktop)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const SILENT_WAV =
      "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

    const unlock = () => {
      if (audioUnlockedRef.current) return;
      try {
        if (!ttsAudioRef.current) {
          const el = new Audio();
          el.setAttribute("playsinline", "true");
          el.preload = "auto";
          ttsAudioRef.current = el;
        }
        const el = ttsAudioRef.current;
        if (el.paused && !el.src) {
          el.src = SILENT_WAV;
          el.volume = 0.01;
          el.play()
            .then(() => {
              el.pause();
              el.currentTime = 0;
              el.volume = 1.0;
              audioUnlockedRef.current = true;
            })
            .catch(() => {});
        }
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
          if (audioCtxRef.current.state === "suspended") {
            audioCtxRef.current.resume().catch(() => {});
          }
        }
      } catch {}
    };

    window.addEventListener("pointerdown", unlock, { passive: true });
    window.addEventListener("touchstart", unlock, { passive: true });
    window.addEventListener("keydown", unlock, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("touchstart", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const playTtsBlobReliably = useCallback(async (blob: Blob): Promise<boolean> => {
    if (blob.size < 200 || typeof window === "undefined") return false;
    try {
      if (!ttsAudioRef.current) {
        const el = new Audio();
        el.setAttribute("playsinline", "true");
        ttsAudioRef.current = el;
      }
      const audio = ttsAudioRef.current;
      audio.pause();
      const url = URL.createObjectURL(blob);
      audio.src = url;
      audio.volume = 1.0;

      const played = await new Promise<boolean>((resolve) => {
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          audio.onended = null;
          audio.onerror = null;
          URL.revokeObjectURL(url);
          resolve(ok);
        };
        const safety = setTimeout(() => finish(true), 16000);
        audio.onended = () => {
          clearTimeout(safety);
          finish(true);
        };
        audio.onerror = () => {
          clearTimeout(safety);
          finish(false);
        };
        audio.play().catch(() => {
          clearTimeout(safety);
          finish(false);
        });
      });
      if (played) return true;
    } catch {}

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return false;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") await ctx.resume();
      const arrBuf = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
      await new Promise<void>((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(ctx.destination);
        const safety = setTimeout(
          resolve,
          Math.min(16000, decoded.duration * 1000 + 800)
        );
        src.onended = () => {
          clearTimeout(safety);
          resolve();
        };
        src.start(0);
      });
      return true;
    } catch {
      return false;
    }
  }, []);

  // Speak any DJ line (DEVON / Voice 2 / Magpie) while smoothly ducking the Dual-Deck music bed underneath!
  const speakWithDucking = useCallback(
    async (text: string): Promise<void> => {
      if (!text.trim()) return;
      setDjSpeaking(true);
      await engineRef.current?.setVoiceDucking(true).catch(() => {});
      try {
        const res = await fetch("/api/spotify/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text,
            voice: djVoice,
            nvidiaApiKey:
              workspaceConfig.nvidiaApiKey ||
              (effectiveApiKey.startsWith("nvapi-") ? effectiveApiKey : ""),
          }),
        });
        if (res.ok) {
          const blob = await res.blob();
          const ok = await playTtsBlobReliably(blob);
          if (!ok) speakShortDJReply(text);
        } else {
          speakShortDJReply(text);
        }
      } catch {
        speakShortDJReply(text);
      } finally {
        setDjSpeaking(false);
        await engineRef.current?.setVoiceDucking(false).catch(() => {});
      }
    },
    [djVoice, workspaceConfig.nvidiaApiKey, effectiveApiKey, playTtsBlobReliably]
  );

  // Resolve any track (YouTube or imported Spotify track) to a playable 11-char YouTube videoId
  const resolveTrackVideoId = useCallback(
    async (track: SpotifyTrack): Promise<string | null> => {
      const direct =
        extractYtId(track.youtubeId) ||
        extractYtId(track.uri) ||
        extractYtId(track.id);
      if (direct) return direct;

      const cacheKey = getTrackKey(track);
      const cached = ytResolveCacheRef.current.get(cacheKey);
      if (cached) return cached;

      try {
        const q = `${track.name} ${track.artists?.[0] || ""}`.trim();
        const res = await fetch(
          `/api/music/search?q=${encodeURIComponent(q)}&limit=1`
        );
        if (!res.ok) return null;
        const data = await res.json();
        const first = data.tracks?.[0] as SpotifyTrack | undefined;
        const vid =
          extractYtId(first?.youtubeId) || extractYtId(first?.uri) || null;
        if (vid) {
          ytResolveCacheRef.current.set(cacheKey, vid);
          return vid;
        }
      } catch {}
      return null;
    },
    []
  );

  // Snapshot queue before any DJ mutation so 1-Tap Undo & voice "undo" work instantly!
  const pushQueueUndoSnapshot = useCallback((snapshot: SpotifyTrack[]) => {
    setQueueHistory((prev) => [...prev.slice(-9), snapshot]);
  }, []);

  const undoQueueChange = useCallback(() => {
    setQueueHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setQueue(last);
      onShowToast("Reverted queue to previous state");
      return prev.slice(0, -1);
    });
  }, [onShowToast]);

  // Refill DJ Up Next using YouTube Music's real Radio similarity graph when queue runs low!
  const refillQueueWithRadio = useCallback(
    async (seedTrack?: SpotifyTrack | null) => {
      if (autoRefillLockRef.current) return;
      const seed = seedTrack || playbackRef.current.track;
      if (!seed) return;
      autoRefillLockRef.current = true;
      setAutoRefilling(true);
      try {
        const vid = await resolveTrackVideoId(seed);
        if (!vid) return;
        const res = await fetch("/api/music/radio", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ videoId: vid, limit: 12 }),
        });
        if (!res.ok) return;
        const data = await res.json();
        const radioTracks: SpotifyTrack[] = Array.isArray(data.tracks)
          ? data.tracks
          : [];
        const existingKeys = new Set<string>([
          getTrackKey(seed),
          ...queueRef.current.map(getTrackKey),
          ...recentPlayedKeysRef.current.slice(-20),
          ...tasteDnaRef.current.blockedTrackKeys,
        ]);
        const blockedArtists = new Set(
          tasteDnaRef.current.blockedArtists
            .map((a) => a.trim().toLowerCase())
            .filter(Boolean)
        );
        const fresh = radioTracks
          .filter((t) => {
            if (existingKeys.has(getTrackKey(t))) return false;
            return !t.artists.some((a) =>
              blockedArtists.has(a.trim().toLowerCase())
            );
          })
          .slice(0, 6)
          .map((t) => ({ ...t, pinned: false }));
        if (fresh.length > 0) {
          setQueue((prev) => [...prev, ...fresh]);
        }
      } catch {
      } finally {
        autoRefillLockRef.current = false;
        setAutoRefilling(false);
      }
    },
    [resolveTrackVideoId]
  );

  // Core Dual-Deck track starter (synchronous when youtubeId is already known so iOS tap gestures stay intact!)
  const startTrackOnDualDeck = useCallback(
    async (
      track: SpotifyTrack,
      opts: { blend?: number; pushHistory?: boolean } = {}
    ): Promise<boolean> => {
      const directId =
        extractYtId(track.youtubeId) ||
        extractYtId(track.uri) ||
        extractYtId(track.id);
      const videoId = directId || (await resolveTrackVideoId(track));
      if (!videoId) {
        onShowToast(`Could not find playable stream for "${track.name}".`);
        return false;
      }

      const prevTrack = playbackRef.current.track;
      if (opts.pushHistory !== false && prevTrack && prevTrack.uri !== track.uri) {
        setPlayHistory((prev) => [...prev.slice(-25), prevTrack]);
      }

      const normalized: SpotifyTrack = {
        ...track,
        youtubeId: videoId,
        uri: track.uri.startsWith("yt:") ? track.uri : `yt:${videoId}`,
        id: track.id || `yt:${videoId}`,
      };

      recentPlayedKeysRef.current = [
        ...recentPlayedKeysRef.current.slice(-28),
        getTrackKey(normalized),
        normalized.uri,
      ];

      setPlayback((prev) => ({
        ...prev,
        isPlaying: true,
        track: normalized,
        positionMs: 0,
        durationMs: normalized.durationMs || prev.durationMs || 210_000,
        activeDeviceId: "kite-dual-deck",
        activeDeviceName: "Kite Dual-Deck",
        updatedAt: Date.now(),
      }));

      const useBlend = opts.blend ?? blendSecondsRef.current;
      await engineRef.current?.playTrack(videoId, useBlend);
      return true;
    },
    [resolveTrackVideoId, onShowToast]
  );

  const buildKiteContextString = useCallback((): string => {
    const now = new Date();
    const dayName = now.toLocaleDateString("en-US", { weekday: "long" });
    const timeStr = now.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const blocks = workspaceConfig.myDaySchedule?.blocks || [];
    const parseMins = (hhmm: string) => {
      const [h, m] = (hhmm || "").split(":").map(Number);
      return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : -1;
    };
    const activeBlock = blocks.find((b) => {
      const s = parseMins(b.startTime);
      const e = parseMins(b.endTime);
      return s >= 0 && e > s && nowMins >= s && nowMins < e;
    });
    if (activeBlock) {
      return `${dayName} ${timeStr} — Active my day block: "${activeBlock.title}"`;
    }
    return `${dayName} ${timeStr}`;
  }, [workspaceConfig.myDaySchedule?.blocks]);

  const buildProgressBrief = useCallback(() => {
    const now = new Date();
    const todayYmd = getLocalDateYMD(now);
    const nowMins = now.getHours() * 60 + now.getMinutes();
    const realTasks = (tasksRef.current || []).filter((t) => t.type !== "header");

    const todayPool = realTasks.filter((t) => {
      if (t.section_group === "TODAY") return true;
      if (t.due_date) return t.due_date.slice(0, 10) <= todayYmd;
      return false;
    });
    const activePool = todayPool.length > 0 ? todayPool : realTasks;
    const completedTasksToday = activePool.filter((t) => isTaskDoneStatus(t)).length;
    const remainingTasks = activePool.filter((t) => !isTaskDoneStatus(t));
    const overdueCount = realTasks.filter(
      (t) =>
        !isTaskDoneStatus(t) &&
        Boolean(t.due_date) &&
        (t.due_date || "").slice(0, 10) < todayYmd
    ).length;

    const telemetry = computeMyDayLiveTelemetry(
      workspaceConfig.myDaySchedule,
      realTasks,
      nowMins
    );
    const activeScheduleBlock = telemetry.currentBlock
      ? `${telemetry.currentBlock.title} (${telemetry.currentTaskRemainingMinutes}m left)`
      : null;
    const nextScheduleBlock = telemetry.nextBlock
      ? `${telemetry.nextBlock.title} at ${formatTime12h(telemetry.nextBlock.startTime)}`
      : null;

    let studySummary: string | null = null;
    if (workspaceConfig.studySession?.syllabus) {
      const syl = workspaceConfig.studySession.syllabus;
      const prog = computeSyllabusProgress(syl);
      studySummary = `${syl.title} at ${prog.percentage}% mastery`;
    }

    let journeySummary: string | null = null;
    const jState = workspaceConfig.journeyState;
    const activeJourney =
      jState?.journeys?.find((j) => j.id === jState.activeJourneyId) ||
      jState?.journeys?.[0];
    if (activeJourney) {
      const jp = computeJourneyProgress(activeJourney);
      if (jp.total > 0) {
        journeySummary = `${activeJourney.title} (${jp.completed}/${jp.total} milestones)`;
      }
    }

    return {
      completedTasksToday,
      totalTasksToday: activePool.length,
      topRemainingTasks: remainingTasks.slice(0, 4).map((t) => t.title),
      overdueCount,
      activeScheduleBlock,
      nextScheduleBlock,
      completedScheduleBlocks: telemetry.completedTaskBlocks,
      totalScheduleBlocks: telemetry.totalTaskBlocks,
      studySummary,
      journeySummary,
    };
  }, [
    workspaceConfig.myDaySchedule,
    workspaceConfig.studySession,
    workspaceConfig.journeyState,
  ]);

  const isNextBreakDeep = useCallback((): boolean => {
    if (djPrefsRef.current.deepProgressBreakEnabled === false) return false;
    const every = Math.max(
      2,
      Math.min(6, Number(djPrefsRef.current.deepProgressBreakEvery) || 3)
    );
    return (radioBreakCountRef.current + 1) % every === 0;
  }, []);

  // Pre-synthesize the upcoming DJ radio transition (script + Fish Audio MP3 blob) 25s before song end
  // so it drops in at the exact right millisecond with ZERO delay!
  const prebufferRadioBreak = useCallback(async () => {
    const curr = playbackRef.current.track;
    if (!curr?.uri) return;
    const upcoming = queueRef.current[0] || null;
    const deep = isNextBreakDeep();
    const key = `${curr.uri}::${upcoming?.uri || "none"}::${djVoice}::${deep ? "deep" : "std"}`;
    if (prebufferingForKeyRef.current === key) return;
    if (
      prebufferedBreakRef.current &&
      prebufferedBreakRef.current.forTrackUri === curr.uri &&
      prebufferedBreakRef.current.nextTrackUri === (upcoming?.uri || null) &&
      prebufferedBreakRef.current.audioBlob
    ) {
      return;
    }
    prebufferingForKeyRef.current = key;
    try {
      const res = await fetch("/api/spotify/radio-break", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          breakType: deep ? "progress_deep" : "standard",
          progressBrief: deep ? buildProgressBrief() : undefined,
          userName,
          finishedTrack: {
            name: curr.name,
            artists: curr.artists.join(", "),
          },
          recentTracks: recentSetTracksRef.current.slice(-3),
          nextTracks: queueRef.current.slice(0, 2).map((t) => ({
            name: t.name,
            artists: t.artists.join(", "),
          })),
          kiteContext: buildKiteContextString(),
          customApiKey: effectiveApiKey,
          aiProvider: workspaceConfig.aiProvider || "gemini",
          nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
        }),
      });
      const data = await res.json().catch(() => ({}));
      const script = String(data.script || "").trim();
      if (!script) return;

      let audioBlob: Blob | null = null;
      if (voiceReplyEnabled) {
        const ttsRes = await fetch("/api/spotify/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: script,
            voice: djVoice,
            nvidiaApiKey:
              workspaceConfig.nvidiaApiKey ||
              (effectiveApiKey.startsWith("nvapi-") ? effectiveApiKey : ""),
          }),
        });
        if (ttsRes.ok) {
          const b = await ttsRes.blob();
          if (b.size > 200) audioBlob = b;
        }
      }

      prebufferedBreakRef.current = {
        forTrackUri: curr.uri,
        nextTrackUri: upcoming?.uri || null,
        script,
        audioBlob,
      };
    } catch {
    } finally {
      if (prebufferingForKeyRef.current === key) {
        prebufferingForKeyRef.current = null;
      }
    }
  }, [
    djVoice,
    voiceReplyEnabled,
    buildKiteContextString,
    buildProgressBrief,
    isNextBreakDeep,
    userName,
    effectiveApiKey,
    workspaceConfig.aiProvider,
    workspaceConfig.nvidiaModel,
    workspaceConfig.nvidiaApiKey,
  ]);

  // Trigger background pre-buffering ~25 seconds before the radio-break song finishes!
  useEffect(() => {
    if (!radioMode || !playback.isPlaying || !playback.track?.uri) return;
    const radioInterval = Math.max(
      2,
      Math.min(6, Number(djPrefsRef.current.radioBreakInterval) || 3)
    );
    if (tracksPlayedSinceBreak < radioInterval) return;
    if (playback.durationMs < 30_000) return;
    const remainingMs = playback.durationMs - playback.positionMs;
    if (remainingMs > 8_000 && remainingMs <= 28_000) {
      prebufferRadioBreak();
    }
  }, [
    radioMode,
    playback.isPlaying,
    playback.track?.uri,
    playback.positionMs,
    playback.durationMs,
    tracksPlayedSinceBreak,
    prebufferRadioBreak,
  ]);

  // Trigger a Kite Radio Mode break over ducked music — every Nth break becomes a longer Progress Check-In!
  const triggerRadioBreakNow = useCallback(
    async (forceDeep = false) => {
      if (radioBreakRunningRef.current) return;
      radioBreakRunningRef.current = true;
      const finishedTrack = playbackRef.current.track;
      const upcoming = queueRef.current[0] || null;
      const isDeep = forceDeep || isNextBreakDeep();
      try {
        const cached = prebufferedBreakRef.current;
        const cacheMatches =
          !forceDeep &&
          cached &&
          finishedTrack?.uri &&
          cached.forTrackUri === finishedTrack.uri;

        let script = cacheMatches ? cached.script : "";
        let prebuiltBlob: Blob | null = cacheMatches ? cached.audioBlob : null;
        prebufferedBreakRef.current = null;

        if (!script) {
          const res = await fetch("/api/spotify/radio-break", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              breakType: isDeep ? "progress_deep" : "standard",
              progressBrief: isDeep ? buildProgressBrief() : undefined,
              userName,
              finishedTrack: finishedTrack
                ? {
                    name: finishedTrack.name,
                    artists: finishedTrack.artists.join(", "),
                  }
                : null,
              recentTracks: recentSetTracksRef.current.slice(-3),
              nextTracks: queueRef.current.slice(0, 2).map((t) => ({
                name: t.name,
                artists: t.artists.join(", "),
              })),
              upcomingTrack: upcoming
                ? { name: upcoming.name, artists: upcoming.artists.join(", ") }
                : null,
              kiteContext: buildKiteContextString(),
              customApiKey: effectiveApiKey,
              aiProvider: workspaceConfig.aiProvider || "gemini",
              nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
            }),
          });
          const data = await res.json().catch(() => ({}));
          script = String(data.script || "").trim();
        }

        if (script) {
          const displayScript = stripEmotionTags(script);
          setLastDjMessage(displayScript);
          onShowToast(
            isDeep
              ? `Kite Radio Check-In: ${displayScript}`
              : `Kite Radio: ${displayScript}`
          );
          if (voiceReplyEnabled) {
            if (prebuiltBlob) {
              setDjSpeaking(true);
              await engineRef.current?.setVoiceDucking(true).catch(() => {});
              try {
                const ok = await playTtsBlobReliably(prebuiltBlob);
                if (!ok) speakShortDJReply(displayScript);
              } finally {
                setDjSpeaking(false);
                await engineRef.current?.setVoiceDucking(false).catch(() => {});
              }
            } else {
              await speakWithDucking(script);
            }
          }
        }
        setTracksPlayedSinceBreak(0);
        if (!forceDeep) {
          setRadioBreakCount((c) => c + 1);
        }
      } catch {
      } finally {
        radioBreakRunningRef.current = false;
      }
    },
    [
      buildKiteContextString,
      buildProgressBrief,
      isNextBreakDeep,
      userName,
      effectiveApiKey,
      workspaceConfig.aiProvider,
      workspaceConfig.nvidiaModel,
      voiceReplyEnabled,
      playTtsBlobReliably,
      speakWithDucking,
      stripEmotionTags,
      onShowToast,
    ]
  );

  // Advance to the next track in Kite's queue (with true Dual-Deck overlapping crossfade!)
  const advanceToNextQueueTrack = useCallback(
    async (withBlend: boolean) => {
      if (playbackRef.current.repeatState === "track" && playbackRef.current.track) {
        await startTrackOnDualDeck(playbackRef.current.track, {
          blend: 0,
          pushHistory: false,
        });
        return;
      }

      const currQ = queueRef.current;
      if (currQ.length === 0) {
        if (infiniteRadioRef.current && playbackRef.current.track) {
          await refillQueueWithRadio(playbackRef.current.track);
          const refilled = queueRef.current;
          if (refilled.length > 0) {
            const [next, ...rest] = refilled;
            setQueue(rest);
            await startTrackOnDualDeck(next, {
              blend: withBlend ? blendSecondsRef.current : 0,
            });
          }
        }
        return;
      }

      // Check Radio Mode break right before transitioning into the next set
      const radioInterval = Math.max(
        2,
        Math.min(6, Number(djPrefsRef.current.radioBreakInterval) || 3)
      );
      if (
        radioModeRef.current &&
        tracksPlayedSinceBreakRef.current >= radioInterval &&
        !radioBreakRunningRef.current
      ) {
        await triggerRadioBreakNow();
      }

      const [next, ...rest] = queueRef.current;
      if (!next) return;
      setQueue(rest);
      await startTrackOnDualDeck(next, {
        blend: withBlend ? blendSecondsRef.current : 0,
      });

      // Keep Endless Auto-Radio topped up in the background!
      if (infiniteRadioRef.current && rest.length <= 2) {
        refillQueueWithRadio(next);
      }
    },
    [startTrackOnDualDeck, refillQueueWithRadio, triggerRadioBreakNow]
  );

  const advanceRef = useRef(advanceToNextQueueTrack);
  advanceRef.current = advanceToNextQueueTrack;

  // Initialize the Dual-Deck Audio Engine once on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const engine = new DualDeckEngine({
      onSnapshot: (snap: DualDeckSnapshot) => {
        setActiveDeck(snap.activeDeck);
        setIsCrossfading(snap.isCrossfading);
        setPlayback((prev) => ({
          ...prev,
          isPlaying: snap.isPlaying,
          positionMs: snap.positionMs,
          durationMs: snap.durationMs > 0 ? snap.durationMs : prev.durationMs,
          updatedAt: Date.now(),
        }));
      },
      onApproachingEnd: (_videoId, remainingMs) => {
        const blend = blendSecondsRef.current;
        if (blend > 0 && remainingMs <= Math.max(4000, blend * 1000)) {
          advanceRef.current(true);
        }
      },
      onTrackEnded: () => {
        advanceRef.current(false);
      },
      onPlaybackError: (_videoId, code) => {
        console.warn("[Kite Dual-Deck] playback error code:", code);
        // Auto-skip unplayable/restricted embed cleanly to next track!
        if (queueRef.current.length > 0) {
          onShowToast("Track unavailable for embed — skipping to next track.");
          advanceRef.current(false);
        }
      },
    });
    engineRef.current = engine;
    // Warm up both YouTube decks immediately on mount so playback starts with 0ms delay!
    engine.ensureReady().catch(() => {});
    return () => {
      engine.destroy();
      engineRef.current = null;
    };
  }, [onShowToast]);

  // Track songs played for Radio Mode break counter
  useEffect(() => {
    const tr = playback.track;
    if (!tr?.uri || !playback.isPlaying) return;
    if (lastCountedRadioUriRef.current === tr.uri) return;
    lastCountedRadioUriRef.current = tr.uri;
    recentSetTracksRef.current = [
      ...recentSetTracksRef.current.slice(-3),
      { name: tr.name, artists: tr.artists.join(", ") },
    ];
    if (radioMode) {
      setTracksPlayedSinceBreak((c) => c + 1);
    }
  }, [playback.track, playback.isPlaying, radioMode]);

  // Optional Spotify OAuth (for importing Spotify playlists & Liked Songs)
  const getValidAccessToken = useCallback(async (): Promise<string | null> => {
    const curr = authRef.current;
    if (!curr) return null;
    if (curr.expiresAt > Date.now() + 90_000) return curr.accessToken;
    try {
      const refreshed = await refreshSpotifyToken(curr);
      authRef.current = refreshed;
      setAuth(refreshed);
      return refreshed.accessToken;
    } catch {
      return curr.accessToken;
    }
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const isSpotifyCallback = params.get("spotify_callback") === "1";
    const code = params.get("code");
    const state = params.get("state");
    const spotifyErr = params.get("error");

    if (isSpotifyCallback) {
      window.history.replaceState({}, document.title, window.location.pathname);
      if (spotifyErr) {
        onShowToast(`Spotify connect cancelled: ${spotifyErr}`);
        onSpotifyConnectedNavigate?.();
        return;
      }
      if (code) {
        completeSpotifyPKCECallback(code, state)
          .then((newAuth) => {
            setAuth(newAuth);
            onShowToast(
              `Linked Spotify playlists${
                newAuth.user?.display_name
                  ? ` (${newAuth.user.display_name})`
                  : ""
              }!`
            );
            onSpotifyConnectedNavigate?.();
          })
          .catch((err) => {
            onShowToast(
              err instanceof Error ? err.message : "Spotify auth failed."
            );
            onSpotifyConnectedNavigate?.();
          });
        return;
      }
    }

    const saved = loadSpotifyAuthState();
    if (saved) setAuth(saved);
  }, [onShowToast, onSpotifyConnectedNavigate]);

  const refreshLibraryAndQueue = useCallback(async () => {
    const token = await getValidAccessToken();
    if (!token) return;
    const pls = await getUserPlaylists(token, 25).catch(() => []);
    setPlaylists(pls);
  }, [getValidAccessToken]);

  useEffect(() => {
    if (auth?.accessToken) {
      refreshLibraryAndQueue();
    }
  }, [auth?.accessToken, refreshLibraryAndQueue]);

  // ─── Player & Queue Actions (100% Kite-Owned, Zero Snap-Back!) ───

  const connectWithClientId = useCallback(
    async (clientId: string) => {
      const clean = clientId.trim();
      onUpdateWorkspaceConfig({ spotifyClientId: clean });
      await startSpotifyPKCELogin(clean);
    },
    [onUpdateWorkspaceConfig]
  );

  const disconnect = useCallback(() => {
    saveSpotifyAuthState(null);
    setAuth(null);
    setPlaylists([]);
    onShowToast("Unlinked Spotify library.");
  }, [onShowToast]);

  const playTrack = useCallback(
    async (track: SpotifyTrack, queueInput?: SpotifyTrack[] | string[]) => {
      const started = await startTrackOnDualDeck(track, {
        blend: playbackRef.current.isPlaying ? Math.min(4, blendSecondsRef.current) : 0,
      });
      if (!started) return;

      // If caller passed an explicit list of upcoming SpotifyTrack objects, load them into DJ Up Next
      if (
        Array.isArray(queueInput) &&
        queueInput.length > 0 &&
        typeof queueInput[0] === "object"
      ) {
        const upcoming = (queueInput as SpotifyTrack[]).filter(
          (t) => t.uri !== track.uri
        );
        if (upcoming.length > 0) {
          setQueue((prev) => {
            const pinned = prev.filter((t) => t.pinned);
            return [...pinned, ...upcoming.map((t) => ({ ...t, pinned: false }))];
          });
          return;
        }
      }

      // If queue is empty and infiniteRadio is ON, immediately seed Up Next with real YouTube Music Radio!
      if (infiniteRadioRef.current && queueRef.current.length < 2) {
        refillQueueWithRadio(track);
      }
    },
    [startTrackOnDualDeck, refillQueueWithRadio]
  );

  const playPlaylist = useCallback(
    async (playlistUri: string) => {
      const token = await getValidAccessToken();
      const playlistId = playlistUri.replace(/^spotify:playlist:/, "");
      if (!token || !playlistId) {
        onShowToast("Link Spotify to import and play your Spotify playlists.");
        return;
      }
      onShowToast("Loading Spotify playlist onto Dual-Deck…");
      const tracks = await getPlaylistTracks(token, playlistId, 30);
      if (tracks.length === 0) {
        onShowToast("No tracks found in that playlist.");
        return;
      }
      const [first, ...rest] = tracks;
      pushQueueUndoSnapshot(queueRef.current);
      setQueue(rest.map((t) => ({ ...t, pinned: false })));
      await startTrackOnDualDeck(first, {
        blend: playbackRef.current.isPlaying ? Math.min(4, blendSecondsRef.current) : 0,
      });
    },
    [getValidAccessToken, pushQueueUndoSnapshot, startTrackOnDualDeck, onShowToast]
  );

  // User-queued tracks are automatically PINNED (HITL guardrail — DJ never deletes them!)
  const enqueueTrack = useCallback(
    async (track: SpotifyTrack) => {
      if (!playbackRef.current.track) {
        await playTrack(track);
        return;
      }
      const pinnedTrack: SpotifyTrack = { ...track, pinned: true };
      setQueue((prev) => {
        const pinned = prev.filter((t) => t.pinned);
        const dj = prev.filter((t) => !t.pinned);
        return [...pinned, pinnedTrack, ...dj];
      });
      onShowToast(`Pinned "${track.name}" to Up Next`);
    },
    [playTrack, onShowToast]
  );

  const reorderQueue = useCallback((fromIndex: number, toIndex: number) => {
    setQueue((prev) => {
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= prev.length ||
        toIndex >= prev.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(fromIndex, 1);
      // Implicit HITL signal: dragging a track to #1 pins it & teaches the DJ!
      if (toIndex === 0 && moved) {
        moved.pinned = true;
        setSessionFeedback((fb) => ({
          ...fb,
          liked: [
            ...fb.liked.slice(-7),
            { name: moved.name, artists: moved.artists.join(", ") },
          ],
        }));
      }
      next.splice(toIndex, 0, moved);
      return next;
    });
  }, []);

  const togglePinQueueItem = useCallback((index: number) => {
    setQueue((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const nextPinned = !target.pinned;
      if (nextPinned) {
        setSessionFeedback((fb) => ({
          ...fb,
          liked: [
            ...fb.liked.slice(-7),
            { name: target.name, artists: target.artists.join(", ") },
          ],
        }));
      }
      const updated = prev.map((t, i) =>
        i === index ? { ...t, pinned: nextPinned } : t
      );
      // Keep pinned items grouped cleanly at the top of Up Next
      return [
        ...updated.filter((t) => t.pinned),
        ...updated.filter((t) => !t.pinned),
      ];
    });
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      const removed = prev[index];
      // Implicit HITL steering: removing a DJ-picked track teaches the DJ to avoid that vibe!
      if (removed && !removed.pinned) {
        setSessionFeedback((fb) => ({
          ...fb,
          skipped: [
            ...fb.skipped.slice(-7),
            { name: removed.name, artists: removed.artists.join(", ") },
          ],
        }));
      }
      return prev.filter((_, idx) => idx !== index);
    });
  }, []);

  const clearDjQueueOnly = useCallback(() => {
    pushQueueUndoSnapshot(queueRef.current);
    setQueue((prev) => prev.filter((t) => t.pinned));
    onShowToast("Cleared DJ Up Next (kept your Pinned tracks)");
  }, [pushQueueUndoSnapshot, onShowToast]);

  const clearQueue = useCallback(() => {
    pushQueueUndoSnapshot(queueRef.current);
    setQueue([]);
    onShowToast("Cleared entire Up Next queue");
  }, [pushQueueUndoSnapshot, onShowToast]);

  const playQueueItemAt = useCallback(
    async (index: number) => {
      const curr = queueRef.current;
      const chosen = curr[index];
      if (!chosen) return;
      const remaining = curr.filter((_, i) => i !== index);
      setQueue(remaining);
      await startTrackOnDualDeck(chosen, {
        blend: playbackRef.current.isPlaying ? Math.min(4, blendSecondsRef.current) : 0,
      });
    },
    [startTrackOnDualDeck]
  );

  const toggleLikeTrack = useCallback(
    async (trackId: string, trackName?: string) => {
      if (!trackId) return;
      const currentlyLiked = Boolean(likedTrackIds[trackId]);
      setLikedTrackIds((prev) => ({ ...prev, [trackId]: !currentlyLiked }));
      if (!currentlyLiked && trackName) {
        const artists =
          playbackRef.current.track?.id === trackId
            ? playbackRef.current.track.artists.join(", ")
            : "";
        setSessionFeedback((prev) => ({
          ...prev,
          liked: [...prev.liked.slice(-7), { name: trackName, artists }],
        }));
      }
      // Also sync to Spotify Liked Songs if Spotify is linked and this is a Spotify track ID
      if (authRef.current?.accessToken && !trackId.startsWith("yt:")) {
        const token = await getValidAccessToken();
        if (token) {
          if (currentlyLiked) removeSpotifyTrack(token, trackId).catch(() => {});
          else saveSpotifyTrack(token, trackId).catch(() => {});
        }
      }
      onShowToast(
        currentlyLiked
          ? `Removed ${trackName ? `"${trackName}"` : "track"} from Favorites`
          : `Saved ${trackName ? `"${trackName}"` : "track"} to Favorites`
      );
    },
    [likedTrackIds, getValidAccessToken, onShowToast]
  );

  const togglePlayPause = useCallback(async () => {
    if (!playbackRef.current.track) {
      if (queueRef.current.length > 0) {
        await advanceToNextQueueTrack(false);
      } else {
        onShowToast("Search a song or ask Kite DJ to start playing!");
      }
      return;
    }
    if (playbackRef.current.isPlaying) {
      engineRef.current?.pause();
      setPlayback((p) => ({ ...p, isPlaying: false }));
    } else {
      engineRef.current?.resume();
      setPlayback((p) => ({ ...p, isPlaying: true }));
    }
  }, [advanceToNextQueueTrack, onShowToast]);

  const skipNext = useCallback(async () => {
    const currTrack = playbackRef.current.track;
    if (
      currTrack &&
      playbackRef.current.positionMs > 1200 &&
      playbackRef.current.positionMs < 20_000
    ) {
      setSessionFeedback((prev) => ({
        ...prev,
        skipped: [
          ...prev.skipped.slice(-7),
          { name: currTrack.name, artists: currTrack.artists.join(", ") },
        ],
      }));
    }
    await advanceToNextQueueTrack(true);
  }, [advanceToNextQueueTrack]);

  const loveTrack = useCallback(
    (track: SpotifyTrack) => {
      if (!track) return;
      if (!likedTrackIds[track.id]) {
        void toggleLikeTrack(track.id, track.name);
      }
      const primaryArtist = (track.artists?.[0] || "").trim();
      const key = getTrackKey(track);
      updateTasteDna((prev) => {
        const nextArtists = primaryArtist
          ? [
              primaryArtist,
              ...prev.favoriteArtists.filter(
                (a) => a.toLowerCase() !== primaryArtist.toLowerCase()
              ),
            ].slice(0, 35)
          : prev.favoriteArtists;
        const nextLoved = [
          { name: track.name, artist: primaryArtist, uri: track.uri },
          ...prev.lovedTracks.filter(
            (t) =>
              !(
                t.name.toLowerCase() === track.name.toLowerCase() &&
                t.artist.toLowerCase() === primaryArtist.toLowerCase()
              )
          ),
        ].slice(0, 40);
        return {
          ...prev,
          favoriteArtists: nextArtists,
          lovedTracks: nextLoved,
          blockedTrackKeys: prev.blockedTrackKeys.filter((k) => k !== key),
          blockedArtists: primaryArtist
            ? prev.blockedArtists.filter(
                (a) => a.toLowerCase() !== primaryArtist.toLowerCase()
              )
            : prev.blockedArtists,
          onboardingCompleted: true,
        };
      });
      setSessionFeedback((prev) => ({
        ...prev,
        liked: [
          ...prev.liked.slice(-7),
          { name: track.name, artists: track.artists.join(", ") },
        ],
      }));
      onShowToast(`Loved "${track.name}" — Taste DNA updated`);
    },
    [likedTrackIds, toggleLikeTrack, updateTasteDna, onShowToast]
  );

  const dislikeAndBlockTrack = useCallback(
    async (track: SpotifyTrack, blockArtist = false) => {
      if (!track) return;
      const key = getTrackKey(track);
      const primaryArtist = (track.artists?.[0] || "").trim();
      updateTasteDna((prev) => ({
        ...prev,
        blockedTrackKeys: [
          key,
          ...prev.blockedTrackKeys.filter((k) => k !== key),
        ].slice(0, 120),
        blockedArtists:
          blockArtist && primaryArtist
            ? [
                primaryArtist,
                ...prev.blockedArtists.filter(
                  (a) => a.toLowerCase() !== primaryArtist.toLowerCase()
                ),
              ].slice(0, 50)
            : prev.blockedArtists,
        favoriteArtists:
          blockArtist && primaryArtist
            ? prev.favoriteArtists.filter(
                (a) => a.toLowerCase() !== primaryArtist.toLowerCase()
              )
            : prev.favoriteArtists,
      }));
      setSessionFeedback((prev) => ({
        ...prev,
        skipped: [
          ...prev.skipped.slice(-7),
          { name: track.name, artists: track.artists.join(", ") },
        ],
      }));
      // Remove matching tracks or blocked artist from upcoming queue immediately
      const blockedArtistLower = blockArtist ? primaryArtist.toLowerCase() : "";
      setQueue((prev) =>
        prev.filter((q) => {
          if (getTrackKey(q) === key) return false;
          if (
            blockedArtistLower &&
            q.artists.some((a) => a.toLowerCase() === blockedArtistLower)
          ) {
            return false;
          }
          return true;
        })
      );
      if (
        playbackRef.current.track &&
        getTrackKey(playbackRef.current.track) === key
      ) {
        await skipNext();
      }
      onShowToast(
        blockArtist && primaryArtist
          ? `Blocked artist "${primaryArtist}" & skipped`
          : `Skipped & won't replay "${track.name}"`
      );
    },
    [updateTasteDna, skipNext, onShowToast]
  );

  const unblockArtist = useCallback(
    (artist: string) => {
      const target = artist.trim().toLowerCase();
      updateTasteDna((prev) => ({
        ...prev,
        blockedArtists: prev.blockedArtists.filter(
          (a) => a.toLowerCase() !== target
        ),
      }));
      onShowToast(`Unblocked ${artist}`);
    },
    [updateTasteDna, onShowToast]
  );

  const syncTasteFromSpotify = useCallback(async () => {
    const token = await getValidAccessToken();
    if (!token) {
      onShowToast("Connect Spotify in Settings first, or pick artists manually.");
      return;
    }
    setSyncingTaste(true);
    try {
      const [artistsRes, tracksRes, likedRes, recentRes] =
        await Promise.allSettled([
          getUserTopArtists(token, 20),
          getUserTopTracks(token, 15),
          getLikedTracks(token, 15),
          getRecentlyPlayedTracks(token, 15),
        ]);

      const artistNames: string[] = [];
      const seenArtist = new Set<string>();
      const pushArtist = (name: string) => {
        const clean = name.trim();
        const lower = clean.toLowerCase();
        if (!clean || seenArtist.has(lower)) return;
        seenArtist.add(lower);
        artistNames.push(clean);
      };

      const genreCounts = new Map<string, number>();
      if (artistsRes.status === "fulfilled") {
        for (const a of artistsRes.value) {
          pushArtist(a.name);
          for (const g of a.genres || []) {
            genreCounts.set(g, (genreCounts.get(g) || 0) + 1);
          }
        }
      }

      const trackPool: SpotifyTrack[] = [
        ...(tracksRes.status === "fulfilled" ? tracksRes.value : []),
        ...(likedRes.status === "fulfilled" ? likedRes.value : []),
        ...(recentRes.status === "fulfilled" ? recentRes.value : []),
      ];

      const lovedPairs: Array<{ name: string; artist: string; uri?: string }> =
        [];
      const seenTracks = new Set<string>();
      for (const t of trackPool) {
        const primary = (t.artists?.[0] || "").trim();
        if (primary) pushArtist(primary);
        const tk = `${t.name.toLowerCase()}::${primary.toLowerCase()}`;
        if (!seenTracks.has(tk)) {
          seenTracks.add(tk);
          lovedPairs.push({ name: t.name, artist: primary, uri: t.uri });
        }
      }

      const topGenres = Array.from(genreCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([g]) => g);

      updateTasteDna((prev) => {
        const mergedArtists = [...artistNames];
        for (const existing of prev.favoriteArtists) {
          if (!seenArtist.has(existing.toLowerCase())) {
            mergedArtists.push(existing);
            seenArtist.add(existing.toLowerCase());
          }
        }
        return {
          ...prev,
          favoriteArtists: mergedArtists.slice(0, 30),
          favoriteGenres:
            topGenres.length > 0 ? topGenres : prev.favoriteGenres,
          lovedTracks: lovedPairs.slice(0, 30),
          syncedFromSpotifyAt: Date.now(),
          onboardingCompleted: true,
        };
      });
      onShowToast(
        `Synced Taste DNA: ${Math.min(artistNames.length, 30)} artists & ${Math.min(lovedPairs.length, 30)} tracks`
      );
    } catch {
      onShowToast("Failed to sync taste from Spotify.");
    } finally {
      setSyncingTaste(false);
    }
  }, [getValidAccessToken, updateTasteDna, onShowToast]);

  const skipPrev = useCallback(async () => {
    if (playbackRef.current.positionMs > 4000) {
      engineRef.current?.seekTo(0);
      return;
    }
    const hist = playHistoryRef.current;
    if (hist.length > 0) {
      const prevTrack = hist[hist.length - 1];
      setPlayHistory((h) => h.slice(0, -1));
      if (playbackRef.current.track) {
        setQueue((q) => [playbackRef.current.track!, ...q]);
      }
      await startTrackOnDualDeck(prevTrack, { blend: 0, pushHistory: false });
    } else {
      engineRef.current?.seekTo(0);
    }
  }, [startTrackOnDualDeck]);

  const seekTo = useCallback(async (ms: number) => {
    setPlayback((p) => ({ ...p, positionMs: ms }));
    engineRef.current?.seekTo(ms);
  }, []);

  const changeVolume = useCallback(async (pct: number) => {
    const clamped = Math.min(100, Math.max(0, Math.round(pct)));
    setPlayback((p) => ({ ...p, volumePercent: clamped }));
    engineRef.current?.setVolume(clamped);
  }, []);

  const toggleShuffle = useCallback(async () => {
    setPlayback((p) => ({ ...p, shuffleState: !p.shuffleState }));
    setQueue((prev) => {
      const pinned = prev.filter((t) => t.pinned);
      const dj = [...prev.filter((t) => !t.pinned)];
      for (let i = dj.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [dj[i], dj[j]] = [dj[j], dj[i]];
      }
      return [...pinned, ...dj];
    });
    onShowToast("Shuffled DJ Up Next");
  }, [onShowToast]);

  const cycleRepeat = useCallback(async () => {
    const order: Array<"off" | "context" | "track"> = [
      "off",
      "context",
      "track",
    ];
    setPlayback((p) => ({
      ...p,
      repeatState: order[(order.indexOf(p.repeatState) + 1) % order.length],
    }));
  }, []);

  const selectDevice = useCallback(
    async (_deviceId: string) => {
      onShowToast("Playing through Kite Dual-Deck Audio Engine");
    },
    [onShowToast]
  );

  // ─── Kite DJ Command Execution (Instant local fast-path + YouTube Music Radio AI DJ) ───
  const executeDJCommand = useCallback(
    async (rawPrompt: string): Promise<SpotifyDJResponse> => {
      const prompt = rawPrompt.trim();
      if (!prompt) {
        return { success: false, action: "error", message: "Empty request" };
      }

      const lower = prompt.toLowerCase();
      // Ultra-fast local fast-path (<50ms) for direct transport & undo commands
      if (/^(pause|stop|stop the music|pause music)[.!]*$/.test(lower)) {
        if (playbackRef.current.isPlaying) await togglePlayPause();
        const msg = "Paused.";
        setLastDjMessage(msg);
        onShowToast(msg);
        return { success: true, action: "pause", message: msg };
      }
      if (/^(resume|unpause|continue|keep playing)[.!]*$/.test(lower)) {
        if (!playbackRef.current.isPlaying) await togglePlayPause();
        const msg = "Resumed.";
        setLastDjMessage(msg);
        onShowToast(msg);
        return { success: true, action: "resume", message: msg };
      }
      if (/^(skip|next|next song|next track|skip this|skip song)[.!]*$/.test(lower)) {
        await skipNext();
        const msg = "Blending into the next track.";
        setLastDjMessage(msg);
        onShowToast(msg);
        return { success: true, action: "next", message: msg };
      }
      if (/^(previous|prev|back|go back|last song)[.!]*$/.test(lower)) {
        await skipPrev();
        const msg = "Back to the previous track.";
        setLastDjMessage(msg);
        onShowToast(msg);
        return { success: true, action: "previous", message: msg };
      }
      if (/^(undo|undo queue|go back to my old queue|revert queue)[.!]*$/.test(lower)) {
        undoQueueChange();
        const msg = "Reverted your queue back.";
        setLastDjMessage(msg);
        if (voiceReplyEnabled) speakWithDucking(msg);
        return { success: true, action: "undo_queue", message: msg };
      }

      setDjBusy(true);
      try {
        const token = await getValidAccessToken();
        const qSummary =
          queueRef.current.length > 0
            ? queueRef.current
                .slice(0, 6)
                .map(
                  (t, i) =>
                    `${i + 1}. ${t.name} - ${t.artists[0] || ""}${
                      t.pinned ? " [PINNED]" : ""
                    }`
                )
                .join(", ")
            : "";

        const res = await fetch("/api/spotify/dj", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            spotifyAccessToken: token || "",
            isPlaying: playbackRef.current.isPlaying,
            currentTrackName: playbackRef.current.track
              ? `${playbackRef.current.track.name} by ${playbackRef.current.track.artists.join(", ")}`
              : "",
            currentTrackId:
              playbackRef.current.track?.youtubeId ||
              playbackRef.current.track?.uri ||
              "",
            currentQueueSummary: qSummary,
            recentTrackKeys: recentPlayedKeysRef.current.slice(-25),
            kiteContext: buildKiteContextString(),
            djPrefs: djPrefsRef.current,
            tasteDna: tasteDnaRef.current,
            sessionFeedback: sessionFeedbackRef.current,
            history: djHistoryRef.current.slice(-6),
            playlists: playlistsRef.current,
            customApiKey: effectiveApiKey,
            nvidiaApiKey: workspaceConfig.nvidiaApiKey || "",
            geminiApiKey: workspaceConfig.geminiApiKey || "",
            aiProvider: workspaceConfig.aiProvider || "gemini",
            nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
            geminiModel: workspaceConfig.geminiModel || "lite",
          }),
        });

        const data: SpotifyDJResponse & { volume?: number; error?: string } = await res.json();
        setDjBusy(false);
        if (!data.success && data.error) {
          console.warn("[Kite DJ] AI error:", data.error);
        }

        const displayMsg = stripEmotionTags(data.message || "");
        setLastDjMessage(displayMsg);
        setDjHistory((prev) => [
          ...prev.slice(-10),
          { role: "user", text: prompt, timestamp: Date.now() },
          { role: "dj", text: displayMsg, timestamp: Date.now() + 1 },
        ]);
        onShowToast(displayMsg);

        // Apply queue/playback updates immediately — for play_tracks, start softly underneath DEVON's voice!
        const hasPlayTracks =
          data.success &&
          data.action === "play_tracks" &&
          data.pendingTransition?.tracks &&
          data.pendingTransition.tracks.length > 0;

        if (hasPlayTracks && data.pendingTransition?.tracks) {
          const [first, ...rest] = data.pendingTransition.tracks;
          pushQueueUndoSnapshot(queueRef.current);
          setQueue((prev) => [
            ...prev.filter((t) => t.pinned),
            ...rest.map((t) => ({ ...t, pinned: false })),
          ]);
          if (voiceReplyEnabled && data.message) {
            // Duck first so the new song starts softly under DEVON's intro, then swells to 100% when DEVON finishes!
            await engineRef.current?.setVoiceDucking(true).catch(() => {});
            startTrackOnDualDeck(first, {
              blend: playbackRef.current.isPlaying
                ? Math.min(4, blendSecondsRef.current)
                : 0,
            }).catch(() => {});
            await speakWithDucking(data.message);
          } else {
            await startTrackOnDualDeck(first, {
              blend: playbackRef.current.isPlaying
                ? Math.min(4, blendSecondsRef.current)
                : 0,
            });
          }
          return data;
        }

        // For non-play_tracks actions (chat, replace_queue, pause, skip, etc.), speak over ducked audio
        if (voiceReplyEnabled && data.message) {
          await speakWithDucking(data.message);
        }

        if (data.success) {
          if (data.action === "pause" && playbackRef.current.isPlaying) {
            await togglePlayPause();
          } else if (data.action === "resume" && !playbackRef.current.isPlaying) {
            await togglePlayPause();
          } else if (data.action === "next") {
            await skipNext();
          } else if (data.action === "previous") {
            await skipPrev();
          } else if (data.action === "volume" && typeof data.volume === "number") {
            await changeVolume(data.volume);
          } else if (data.action === "undo_queue") {
            undoQueueChange();
          } else if (data.action === "clear_dj_queue") {
            clearDjQueueOnly();
          } else if (data.action === "clear_all_queue") {
            clearQueue();
          } else if (
            data.action === "replace_queue" &&
            Array.isArray(data.tracksQueued) &&
            data.tracksQueued.length > 0
          ) {
            pushQueueUndoSnapshot(queueRef.current);
            setQueue((prev) => [
              ...prev.filter((t) => t.pinned),
              ...(data.tracksQueued || []).map((t) => ({ ...t, pinned: false })),
            ]);
          } else if (
            data.action === "queue_tracks" &&
            Array.isArray(data.tracksQueued) &&
            data.tracksQueued.length > 0
          ) {
            pushQueueUndoSnapshot(queueRef.current);
            setQueue((prev) => [
              ...prev,
              ...(data.tracksQueued || []).map((t) => ({ ...t, pinned: false })),
            ]);
          }
        }

        return data;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Kite DJ request failed.";
        onShowToast(msg);
        return { success: false, action: "error", message: msg, error: msg };
      } finally {
        setDjBusy(false);
      }
    },
    [
      togglePlayPause,
      skipNext,
      skipPrev,
      changeVolume,
      undoQueueChange,
      clearDjQueueOnly,
      clearQueue,
      pushQueueUndoSnapshot,
      startTrackOnDualDeck,
      getValidAccessToken,
      buildKiteContextString,
      effectiveApiKey,
      workspaceConfig.nvidiaApiKey,
      workspaceConfig.geminiApiKey,
      workspaceConfig.aiProvider,
      workspaceConfig.nvidiaModel,
      workspaceConfig.geminiModel,
      voiceReplyEnabled,
      speakWithDucking,
      stripEmotionTags,
      onShowToast,
    ]
  );

  // Hands-free wake-word listener ("Hey Kite") with silky Dual-Deck FM-radio ducking!
  const geminiKeyForVoice =
    workspaceConfig.geminiApiKey ||
    (effectiveApiKey.startsWith("AIza") ? effectiveApiKey : "");

  const {
    isSupported: voiceSupported,
    status: voiceStatus,
    micActive: voiceMicActive,
    voiceError,
    liveTranscript: voiceTranscript,
    heardPreview: voiceHeardPreview,
    triggerManualListen: triggerVoiceListen,
  } = useKiteVoiceDJ({
    // In Car Bluetooth Safe mode, NEVER keep the mic open continuously (keeps car in HD Stereo A2DP!)
    enabled: handsFreeEnabled && !carBluetoothMode && !djSpeaking,
    bluetoothSafeMode: carBluetoothMode,
    geminiApiKey: geminiKeyForVoice,
    onWakeDetected: () => {
      // Smoothly duck Dual-Deck music to 16% while you talk (music stays alive underneath!)
      engineRef.current?.setVoiceDucking(true).catch(() => {});
    },
    onCommandCaptured: async (cmd) => {
      await executeDJCommand(cmd);
    },
    onEndListeningWindow: () => {
      if (!djSpeaking) {
        engineRef.current?.setVoiceDucking(false).catch(() => {});
      }
    },
    onError: (msg) => {
      setHandsFreeEnabled(false);
      onShowToast(msg);
    },
  });

  // Media Session API for steering-wheel & lock-screen controls
  // In Car Bluetooth Safe Mode: Double-press Previous Track (⏮) on steering wheel within 1.1s to summon DEVON!
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      if (playback.track) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: playback.track.name,
          artist: playback.track.artists.join(", "),
          album: playback.track.albumName || "Kite Dual-Deck",
          artwork: playback.track.albumArt
            ? [{ src: playback.track.albumArt, sizes: "512x512", type: "image/jpeg" }]
            : [],
        });
      }
      navigator.mediaSession.playbackState = playback.isPlaying
        ? "playing"
        : "paused";
      navigator.mediaSession.setActionHandler("play", () => {
        if (!playbackRef.current.isPlaying) togglePlayPause();
      });
      navigator.mediaSession.setActionHandler("pause", () => {
        if (playbackRef.current.isPlaying) togglePlayPause();
      });
      navigator.mediaSession.setActionHandler("nexttrack", () => skipNext());
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        if (!carBluetoothMode) {
          skipPrev();
          return;
        }
        const now = Date.now();
        if (now - lastPrevTapAtRef.current < 1100) {
          // Double-press detected on steering wheel! Cancel single-press skip & summon DJ!
          lastPrevTapAtRef.current = 0;
          if (prevTapTimerRef.current) {
            clearTimeout(prevTapTimerRef.current);
            prevTapTimerRef.current = null;
          }
          triggerVoiceListen();
        } else {
          lastPrevTapAtRef.current = now;
          if (prevTapTimerRef.current) clearTimeout(prevTapTimerRef.current);
          prevTapTimerRef.current = setTimeout(() => {
            prevTapTimerRef.current = null;
            skipPrev();
          }, 420);
        }
      });
    } catch {}
  }, [
    playback.track,
    playback.isPlaying,
    carBluetoothMode,
    togglePlayPause,
    skipNext,
    skipPrev,
    triggerVoiceListen,
  ]);

  // Global Option+Space hotkey for instant Push-to-Talk DJ
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.code === "Space" && !e.metaKey && !e.ctrlKey) {
        const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
        if (tag === "input" || tag === "textarea" || tag === "select") return;
        e.preventDefault();
        triggerVoiceListen();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [triggerVoiceListen]);

  const radioInterval = Math.max(
    2,
    Math.min(6, Number(djPrefs.radioBreakInterval) || 3)
  );
  const tracksUntilRadioBreak = Math.max(
    0,
    radioInterval - tracksPlayedSinceBreak
  );

  return (
    <SpotifyContext.Provider
      value={{
        auth,
        // Always ready immediately via Kite Dual-Deck (no forced Spotify login wall!)
        isConnected: true,
        isSpotifyLinked: Boolean(auth?.accessToken),
        isPremium: true,
        sdkReady: true,
        sdkDeviceId: "kite-dual-deck",
        activeDeck,
        isCrossfading,
        playback,
        devices: [
          {
            id: "kite-dual-deck",
            name: `Kite Dual-Deck (Deck ${activeDeck})`,
            type: "Computer",
            is_active: true,
            volume_percent: playback.volumePercent,
          },
        ],
        playlists,
        queue,
        queueDirty: false,
        canUndoQueue: queueHistory.length > 0,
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
        breaksUntilDeepBreak:
          djPrefs.deepProgressBreakEnabled === false
            ? 0
            : Math.max(
                1,
                Math.max(
                  2,
                  Math.min(6, Number(djPrefs.deepProgressBreakEvery) || 3)
                ) -
                  (radioBreakCount %
                    Math.max(
                      2,
                      Math.min(6, Number(djPrefs.deepProgressBreakEvery) || 3)
                    ))
              ),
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
      }}
    >
      {children}
    </SpotifyContext.Provider>
  );
};

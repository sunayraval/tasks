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
  DEFAULT_NVIDIA_MODEL,
  DEFAULT_SPOTIFY_DJ_PREFS,
  SpotifyAuthState,
  SpotifyDevice,
  SpotifyDJPreferences,
  SpotifyDJResponse,
  SpotifyDJTurn,
  SpotifyDJVoice,
  SpotifyPlaybackSnapshot,
  SpotifyPlaylist,
  SpotifySessionFeedback,
  SpotifyTrack,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  completeSpotifyPKCECallback,
  loadSpotifyAuthState,
  refreshSpotifyToken,
  saveSpotifyAuthState,
  startSpotifyPKCELogin,
} from "@/utils/spotify/auth";
import {
  checkSavedTracks,
  getCurrentPlaybackState,
  getSpotifyDevices,
  getSpotifyQueue,
  getUserPlaylists,
  nextSpotifyTrack,
  pauseSpotify,
  playSpotify,
  prevSpotifyTrack,
  queueSpotifyTrack,
  removeSpotifyTrack,
  saveSpotifyTrack,
  seekSpotifyPosition,
  setSpotifyRepeat,
  setSpotifyShuffle,
  setSpotifyVolume,
  transferSpotifyPlayback,
} from "@/utils/spotify/api";
import {
  speakShortDJReply,
  useKiteVoiceDJ,
} from "@/hooks/useKiteVoiceDJ";

interface SpotifySDKPlayer {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  resume?: () => Promise<void>;
  getCurrentState?: () => Promise<{ paused?: boolean } | null>;
  addListener: (event: string, cb: (data: unknown) => void) => void;
  togglePlay: () => Promise<void>;
  nextTrack: () => Promise<void>;
  previousTrack: () => Promise<void>;
  setVolume: (vol: number) => Promise<void>;
  getVolume: () => Promise<number>;
  seek: (ms: number) => Promise<void>;
}

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: {
      Player: new (opts: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifySDKPlayer;
    };
  }
}

interface SpotifyContextValue {
  auth: SpotifyAuthState | null;
  isConnected: boolean;
  isPremium: boolean;
  sdkReady: boolean;
  sdkDeviceId: string | null;
  playback: SpotifyPlaybackSnapshot;
  devices: SpotifyDevice[];
  playlists: SpotifyPlaylist[];
  queue: SpotifyTrack[];
  queueDirty: boolean;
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
  triggerRadioBreakNow: () => Promise<void>;
  // Hands-free wake-word DJ
  handsFreeEnabled: boolean;
  setHandsFreeEnabled: (v: boolean) => void;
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
  playTrack: (track: SpotifyTrack, queueUris?: string[]) => Promise<void>;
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
}

const DEFAULT_PLAYBACK: SpotifyPlaybackSnapshot = {
  isPlaying: false,
  track: null,
  positionMs: 0,
  durationMs: 0,
  volumePercent: 75,
  shuffleState: false,
  repeatState: "off",
  activeDeviceId: null,
  activeDeviceName: null,
  updatedAt: 0,
};

const SpotifyContext = createContext<SpotifyContextValue | null>(null);

export function useSpotify() {
  const ctx = useContext(SpotifyContext);
  if (!ctx) {
    throw new Error("useSpotify must be used inside SpotifyProvider");
  }
  return ctx;
}

interface SpotifyProviderProps {
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onShowToast: (msg: string) => void;
  onSpotifyConnectedNavigate?: () => void;
  children: React.ReactNode;
}

export const SpotifyProvider: React.FC<SpotifyProviderProps> = ({
  workspaceConfig,
  effectiveApiKey,
  onUpdateWorkspaceConfig,
  onShowToast,
  onSpotifyConnectedNavigate,
  children,
}) => {
  const [auth, setAuth] = useState<SpotifyAuthState | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const [sdkDeviceId, setSdkDeviceId] = useState<string | null>(null);
  const [isPremium, setIsPremium] = useState(true);
  const [playback, setPlayback] =
    useState<SpotifyPlaybackSnapshot>(DEFAULT_PLAYBACK);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [playlists, setPlaylists] = useState<SpotifyPlaylist[]>([]);
  const [queue, setQueue] = useState<SpotifyTrack[]>([]);
  const [queueDirty, setQueueDirty] = useState(false);
  const [likedTrackIds, setLikedTrackIds] = useState<Record<string, boolean>>({});
  const [djBusy, setDjBusy] = useState(false);
  const [djSpeaking, setDjSpeaking] = useState(false);
  const [lastDjMessage, setLastDjMessage] = useState<string | null>(null);
  const [djHistory, setDjHistory] = useState<SpotifyDJTurn[]>([]);
  const [handsFreeEnabled, setHandsFreeEnabled] = useState(false);
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [djVoice, setDjVoice] = useState<SpotifyDJVoice>("Kite-DJ-ZeroShot");
  const [blendSeconds, setBlendSeconds] = useState<0 | 4 | 6 | 8>(0);
  const [infiniteRadio, setInfiniteRadio] = useState(true);
  const [autoRefilling, setAutoRefilling] = useState(false);
  const [radioMode, setRadioMode] = useState(false);
  const [tracksPlayedSinceBreak, setTracksPlayedSinceBreak] = useState(0);
  const [sessionFeedback, setSessionFeedback] = useState<SpotifySessionFeedback>({
    skipped: [],
    liked: [],
    completed: [],
  });

  const djPrefs: SpotifyDJPreferences = {
    ...DEFAULT_SPOTIFY_DJ_PREFS,
    ...(workspaceConfig.spotifyDjPrefs || {}),
  };
  const djPrefsRef = useRef<SpotifyDJPreferences>(djPrefs);
  djPrefsRef.current = djPrefs;

  const updateDjPrefs = useCallback(
    (updates: Partial<SpotifyDJPreferences>) => {
      const merged: SpotifyDJPreferences = {
        ...djPrefsRef.current,
        ...updates,
      };
      onUpdateWorkspaceConfig({ spotifyDjPrefs: merged });
    },
    [onUpdateWorkspaceConfig]
  );

  const authRef = useRef<SpotifyAuthState | null>(null);
  authRef.current = auth;
  const playerRef = useRef<SpotifySDKPlayer | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const audioUnlockedRef = useRef(false);
  const preDuckVolumeRef = useRef<number | null>(null);
  const pausedForVoiceRef = useRef(false);
  const blendingTrackUriRef = useRef<string | null>(null);
  const autoRefillTrackUriRef = useRef<string | null>(null);
  const autoRefillingRef = useRef(false);
  const recentSetTracksRef = useRef<Array<{ name: string; artists: string }>>([]);
  const lastCountedRadioUriRef = useRef<string | null>(null);
  const radioBreakRunningRef = useRef(false);
  const radioBreakUriRef = useRef<string | null>(null);
  const completedTrackedUriRef = useRef<string | null>(null);
  const sessionFeedbackRef = useRef<SpotifySessionFeedback>(sessionFeedback);
  sessionFeedbackRef.current = sessionFeedback;
  const queueRef = useRef<SpotifyTrack[]>([]);
  queueRef.current = queue;
  const queueDirtyRef = useRef(false);
  queueDirtyRef.current = queueDirty;
  const djHistoryRef = useRef<SpotifyDJTurn[]>([]);
  djHistoryRef.current = djHistory;
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const playlistsRef = useRef(playlists);
  playlistsRef.current = playlists;
  const sdkDeviceIdRef = useRef<string | null>(null);
  sdkDeviceIdRef.current = sdkDeviceId;
  const devicesRef = useRef<SpotifyDevice[]>(devices);
  devicesRef.current = devices;
  const sdkAutoplayBlockedRef = useRef<boolean>(false);
  const lastUserActionAtRef = useRef<number>(0);
  const lastQueueMutationAtRef = useRef<number>(0);

  // Unlock persistent HTMLAudioElement + AudioContext + Spotify SDK element on the very first tap/click
  // so iOS Safari, Android Chrome, Drive Mode, Radio Breaks & Hands-Free TTS ALWAYS play!
  useEffect(() => {
    if (typeof window === "undefined") return;
    // Tiny valid 1-sample silent WAV data URI
    const SILENT_WAV =
      "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

    const unlock = () => {
      try {
        playerRef.current?.activateElement?.().catch(() => {});
        if (sdkAutoplayBlockedRef.current && playerRef.current?.resume) {
          sdkAutoplayBlockedRef.current = false;
          playerRef.current.resume().catch(() => {});
        }
      } catch {}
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
          if (!audioCtxRef.current) {
            audioCtxRef.current = new AudioCtx();
          }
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

  // Plays a TTS audio Blob reliably on iOS Safari, Android, and Desktop:
  // 1) Reuses the persistent unlocked HTMLAudioElement
  // 2) Falls back to Web Audio API decodeAudioData (bypasses mobile <audio> autoplay blocks!)
  const playTtsBlobReliably = useCallback(async (blob: Blob): Promise<boolean> => {
    if (blob.size < 200 || typeof window === "undefined") return false;

    // Attempt 1: Persistent unlocked HTMLAudioElement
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

    // Attempt 2: Unlocked Web Audio API AudioContext.decodeAudioData (works on iOS even when <audio> is blocked!)
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return false;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === "suspended") {
        await ctx.resume();
      }
      const arrBuf = await blob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
      await new Promise<void>((resolve) => {
        const src = ctx.createBufferSource();
        src.buffer = decoded;
        src.connect(ctx.destination);
        const safety = setTimeout(resolve, Math.min(16000, decoded.duration * 1000 + 800));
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
    const nextBlock = !activeBlock
      ? blocks.find((b) => parseMins(b.startTime) > nowMins)
      : undefined;

    if (activeBlock) {
      return `${dayName} ${timeStr} — Active my day block: "${activeBlock.title}" (${activeBlock.startTime}–${activeBlock.endTime})`;
    }
    if (nextBlock) {
      return `${dayName} ${timeStr} — Upcoming my day block: "${nextBlock.title}" at ${nextBlock.startTime}`;
    }
    return `${dayName} ${timeStr}`;
  }, [workspaceConfig.myDaySchedule?.blocks]);

  const getValidAccessToken = useCallback(async (): Promise<string | null> => {
    const curr = authRef.current;
    if (!curr) return null;
    if (curr.expiresAt > Date.now() + 90_000) {
      return curr.accessToken;
    }
    try {
      const refreshed = await refreshSpotifyToken(curr);
      authRef.current = refreshed;
      setAuth(refreshed);
      return refreshed.accessToken;
    } catch {
      return curr.accessToken;
    }
  }, []);

  // Hydrate saved Spotify auth OR complete PKCE callback on mount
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
            setIsPremium(newAuth.user?.product !== "free");
            onShowToast(
              `Connected Spotify${
                newAuth.user?.display_name
                  ? ` as ${newAuth.user.display_name}`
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
    if (saved) {
      setAuth(saved);
      setIsPremium(saved.user?.product !== "free");
    }
  }, [onShowToast, onSpotifyConnectedNavigate]);

  const syncPlaybackState = useCallback(async () => {
    if (Date.now() - lastUserActionAtRef.current < 3000) return;
    const token = await getValidAccessToken();
    if (!token) return;
    const state = await getCurrentPlaybackState(token);
    if (!state) return;
    if (Date.now() - lastUserActionAtRef.current < 3000) return;
    setPlayback((prev) => ({
      ...prev,
      isPlaying: state.isPlaying,
      track: state.track || prev.track,
      positionMs: state.positionMs,
      durationMs: state.durationMs || prev.durationMs,
      shuffleState: state.shuffleState,
      repeatState: state.repeatState,
      activeDeviceId: state.deviceId || prev.activeDeviceId,
      activeDeviceName: state.deviceName || prev.activeDeviceName,
      volumePercent:
        state.volumePercent !== null ? state.volumePercent : prev.volumePercent,
      updatedAt: Date.now(),
    }));
  }, [getValidAccessToken]);

  const refreshLibraryAndQueue = useCallback(async () => {
    const token = await getValidAccessToken();
    if (!token) return;
    const [pls, devs, qData, liveState] = await Promise.all([
      getUserPlaylists(token, 25),
      getSpotifyDevices(token),
      getSpotifyQueue(token),
      getCurrentPlaybackState(token),
    ]);
    setPlaylists(pls);
    setDevices(devs);
    if (
      !queueDirtyRef.current &&
      Date.now() - lastQueueMutationAtRef.current > 6000
    ) {
      setQueue(qData.queue);
    }
    const resolvedTrack = liveState?.track || qData.current;
    if (liveState || resolvedTrack) {
      setPlayback((prev) => ({
        ...prev,
        isPlaying: liveState ? liveState.isPlaying : prev.isPlaying,
        track: resolvedTrack || prev.track,
        positionMs: liveState ? liveState.positionMs : prev.positionMs,
        durationMs:
          liveState?.durationMs ||
          resolvedTrack?.durationMs ||
          prev.durationMs,
        shuffleState: liveState ? liveState.shuffleState : prev.shuffleState,
        repeatState: liveState ? liveState.repeatState : prev.repeatState,
        activeDeviceId: liveState?.deviceId || prev.activeDeviceId,
        activeDeviceName: liveState?.deviceName || prev.activeDeviceName,
        updatedAt: Date.now(),
      }));
    }
  }, [getValidAccessToken]);

  useEffect(() => {
    if (!auth?.accessToken) return;
    refreshLibraryAndQueue();

    // Gentle 4s sync while tab is visible so UI Now Playing NEVER falls behind Spotify playback
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState !== "visible") {
        return;
      }
      syncPlaybackState();
    }, 4000);
    return () => clearInterval(interval);
  }, [auth?.accessToken, refreshLibraryAndQueue, syncPlaybackState]);

  // Dynamically load Spotify Web Playback SDK ONLY when connected
  useEffect(() => {
    if (!auth?.accessToken || typeof window === "undefined") {
      if (playerRef.current) {
        playerRef.current.disconnect();
        playerRef.current = null;
      }
      setSdkReady(false);
      setSdkDeviceId(null);
      return;
    }

    let cancelled = false;

    const initSDKPlayer = () => {
      if (cancelled || !window.Spotify || playerRef.current) return;
      const player = new window.Spotify.Player({
        name: "kite player",
        getOAuthToken: (cb) => {
          getValidAccessToken().then((t) => {
            if (t) cb(t);
          });
        },
        volume: 0.75,
      });

      player.addListener("ready", (raw) => {
        const { device_id } = raw as { device_id: string };
        if (!cancelled) {
          setSdkDeviceId(device_id);
          setSdkReady(true);
          getValidAccessToken().then(async (t) => {
            if (!t || cancelled) return;
            const [live, devs] = await Promise.all([
              getCurrentPlaybackState(t).catch(() => null),
              getSpotifyDevices(t).catch(() => []),
            ]);
            if (cancelled) return;
            const nativeDevice = devs.find(
              (d) =>
                d.id &&
                d.id !== device_id &&
                !d.name.toLowerCase().includes("kite player")
            );
            const activeDev = devs.find((d) => d.is_active && d.id);

            if (live?.deviceId) {
              setPlayback((prev) => ({
                ...prev,
                activeDeviceId: live.deviceId,
                activeDeviceName: live.deviceName || prev.activeDeviceName,
              }));
            } else if (activeDev?.id) {
              setPlayback((prev) => ({
                ...prev,
                activeDeviceId: activeDev.id,
                activeDeviceName: activeDev.name,
              }));
            } else if (nativeDevice?.id) {
              // Prefer native Spotify Desktop/Phone app when online — never blocked by browser autoplay/DRM!
              await transferSpotifyPlayback(t, nativeDevice.id, false).catch(
                () => {}
              );
              if (!cancelled) {
                setPlayback((prev) => ({
                  ...prev,
                  activeDeviceId: nativeDevice.id,
                  activeDeviceName: nativeDevice.name,
                }));
              }
            } else {
              // No native Spotify app online — arm browser "kite player"
              await transferSpotifyPlayback(t, device_id, false).catch(() => {});
              if (!cancelled) {
                setPlayback((prev) => ({
                  ...prev,
                  activeDeviceId: device_id,
                  activeDeviceName: "kite player",
                }));
              }
            }
            if (!cancelled) refreshLibraryAndQueue();
          });
        }
      });

      player.addListener("not_ready", () => {
        if (!cancelled) setSdkReady(false);
      });

      player.addListener("initialization_error", (raw) => {
        const msg = (raw as { message?: string })?.message || "SDK init failed";
        console.warn("[Spotify SDK] initialization_error:", msg);
        if (!cancelled) {
          setSdkReady(false);
          setSdkDeviceId(null);
        }
      });

      player.addListener("authentication_error", (raw) => {
        const msg = (raw as { message?: string })?.message || "SDK auth failed";
        console.warn("[Spotify SDK] authentication_error:", msg);
        if (!cancelled) setSdkReady(false);
      });

      player.addListener("playback_error", (raw) => {
        const msg = (raw as { message?: string })?.message || "SDK playback failed";
        console.warn("[Spotify SDK] playback_error:", msg);
      });

      player.addListener("autoplay_failed", () => {
        console.warn("[Spotify SDK] autoplay_failed — browser blocked audio until click");
        sdkAutoplayBlockedRef.current = true;
        player.activateElement?.().catch(() => {});
        player.resume?.().catch(() => {});
        onShowToast("Tap Play once to unlock browser audio (or switch device to Spotify app).");
      });

      player.addListener("account_error", () => {
        if (!cancelled) {
          setIsPremium(false);
          onShowToast(
            "In-browser playback requires Spotify Premium. You can still browse & control Spotify Connect."
          );
        }
      });

      player.addListener("player_state_changed", (raw) => {
        const state = raw as {
          paused?: boolean;
          position?: number;
          duration?: number;
          shuffle?: boolean;
          repeat_mode?: number;
          track_window?: {
            current_track?: {
              id?: string;
              uri?: string;
              name?: string;
              artists?: Array<{ name?: string }>;
              album?: { name?: string; images?: Array<{ url?: string }> };
              duration_ms?: number;
            };
            next_tracks?: Array<{
              id?: string;
              uri?: string;
              name?: string;
              artists?: Array<{ name?: string }>;
              album?: { name?: string; images?: Array<{ url?: string }> };
              duration_ms?: number;
            }>;
          };
        } | null;

        if (!state || cancelled) return;
        const ct = state.track_window?.current_track;
        const track: SpotifyTrack | null = ct?.uri
          ? {
              id: ct.id || ct.uri,
              uri: ct.uri,
              name: ct.name || "Unknown Track",
              artists: (ct.artists || [])
                .map((a) => a.name || "")
                .filter(Boolean),
              albumName: ct.album?.name || "",
              albumArt: ct.album?.images?.[0]?.url || "",
              durationMs: ct.duration_ms || state.duration || 0,
            }
          : null;

        const nextRaw = state.track_window?.next_tracks || [];
        if (nextRaw.length > 0) {
          const nextMapped: SpotifyTrack[] = nextRaw
            .filter((nt) => Boolean(nt?.uri))
            .map((nt) => ({
              id: nt.id || nt.uri || "",
              uri: nt.uri || "",
              name: nt.name || "Unknown Track",
              artists: (nt.artists || [])
                .map((a) => a.name || "")
                .filter(Boolean),
              albumName: nt.album?.name || "",
              albumArt: nt.album?.images?.[0]?.url || "",
              durationMs: nt.duration_ms || 0,
            }));
          if (
            nextMapped.length > 0 &&
            !queueDirtyRef.current &&
            Date.now() - lastQueueMutationAtRef.current > 6000
          ) {
            setQueue(nextMapped);
          }
        }

        const repeatState: "off" | "track" | "context" =
          state.repeat_mode === 2
            ? "track"
            : state.repeat_mode === 1
            ? "context"
            : "off";

        setPlayback((prev) => ({
          ...prev,
          isPlaying: !state.paused,
          track: track || prev.track,
          positionMs: state.position ?? prev.positionMs,
          durationMs: state.duration ?? track?.durationMs ?? prev.durationMs,
          shuffleState: Boolean(state.shuffle),
          repeatState,
          updatedAt: Date.now(),
        }));
      });

      player.connect();
      playerRef.current = player;
    };

    if (window.Spotify) {
      initSDKPlayer();
    } else {
      window.onSpotifyWebPlaybackSDKReady = initSDKPlayer;
      if (!document.getElementById("spotify-web-playback-sdk")) {
        const script = document.createElement("script");
        script.id = "spotify-web-playback-sdk";
        script.src = "https://sdk.scdn.co/spotify-player.js";
        script.async = true;
        document.body.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [auth?.accessToken, getValidAccessToken, onShowToast, refreshLibraryAndQueue]);

  // Smooth 1s local progress ticker ONLY while actively playing
  useEffect(() => {
    if (!playback.isPlaying) return;
    const t = setInterval(() => {
      setPlayback((prev) => {
        if (!prev.isPlaying) return prev;
        const nextPos = Math.min(prev.durationMs, prev.positionMs + 1000);
        return { ...prev, positionMs: nextPos };
      });
    }, 1000);
    return () => clearInterval(t);
  }, [playback.isPlaying]);

  // Smooth cosine volume ramp for studio-grade blending & DJ voice ducking
  const rampVolume = useCallback(
    async (fromPct: number, toPct: number, durationMs: number): Promise<void> => {
      const player = playerRef.current;
      if (!player || durationMs <= 0) {
        if (player) await player.setVolume(Math.min(1, Math.max(0, toPct / 100))).catch(() => {});
        return;
      }
      const steps = Math.max(4, Math.round(durationMs / 55));
      const stepMs = durationMs / steps;
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        // Equal-power / cosine ease-in-out curve
        const eased = 0.5 * (1 - Math.cos(Math.PI * t));
        const curr = fromPct + (toPct - fromPct) * eased;
        player.setVolume(Math.min(1, Math.max(0, curr / 100))).catch(() => {});
        await new Promise((r) => setTimeout(r, stepMs));
      }
    },
    []
  );

  // Automatic Track-End Auto-Blend: smoothly fades outgoing song out, skips dead outro silence,
  // and swells incoming song back up to target volume!
  useEffect(() => {
    if (
      blendSeconds <= 0 ||
      !playback.isPlaying ||
      !sdkReady ||
      !playerRef.current ||
      !playback.track?.uri ||
      playback.durationMs < 25_000 ||
      playback.repeatState === "track"
    ) {
      return;
    }
    const remainingMs = playback.durationMs - playback.positionMs;
    const triggerWindowMs = blendSeconds * 1000;
    const trackUri = playback.track.uri;

    if (
      remainingMs > 800 &&
      remainingMs <= triggerWindowMs &&
      blendingTrackUriRef.current !== trackUri
    ) {
      blendingTrackUriRef.current = trackUri;
      const targetVol = playbackRef.current.volumePercent;
      const dipFloor = Math.max(20, Math.round(targetVol * 0.35));
      const fadeOutMs = Math.min(1100, Math.max(550, remainingMs - 700));

      (async () => {
        try {
          await rampVolume(targetVol, dipFloor, fadeOutMs);
          if (
            playerRef.current &&
            playbackRef.current.isPlaying &&
            playbackRef.current.track?.uri === trackUri
          ) {
            if (queueDirtyRef.current && queueRef.current.length > 0) {
              const token = await getValidAccessToken();
              const nextQueue = [...queueRef.current];
              if (token) {
                setQueueDirty(false);
                setQueue(nextQueue.slice(1));
                await playSpotify(token, {
                  deviceId: sdkDeviceIdRef.current,
                  uris: nextQueue.map((t) => t.uri),
                });
              } else {
                await playerRef.current.nextTrack();
              }
            } else {
              await playerRef.current.nextTrack();
            }
            await rampVolume(Math.round(targetVol * 0.55), targetVol, 650);
          } else if (playerRef.current) {
            await playerRef.current.setVolume(targetVol / 100).catch(() => {});
          }
        } catch {
          if (playerRef.current) {
            playerRef.current.setVolume(targetVol / 100).catch(() => {});
          }
        }
      })();
    }
  }, [
    blendSeconds,
    playback.isPlaying,
    playback.positionMs,
    playback.durationMs,
    playback.track?.uri,
    playback.repeatState,
    sdkReady,
    rampVolume,
    getValidAccessToken,
  ]);

  // Infinite Auto-DJ Radio: when queue runs low (<= 1 track left) while playing,
  // silently ask Kite DJ to queue 6 fresh matching tracks so music NEVER stops until you pause!
  useEffect(() => {
    if (
      !infiniteRadio ||
      !auth?.accessToken ||
      !playback.isPlaying ||
      !playback.track?.uri ||
      queue.length > 1 ||
      autoRefillingRef.current ||
      djBusy ||
      autoRefillTrackUriRef.current === playback.track.uri
    ) {
      return;
    }

    // Wait 4s into a track so initial queue hydration settles before auto-refilling
    const track = playback.track;
    const timer = setTimeout(async () => {
      if (
        autoRefillingRef.current ||
        !playbackRef.current.isPlaying ||
        queueRef.current.length > 1 ||
        autoRefillTrackUriRef.current === track.uri
      ) {
        return;
      }
      const token = await getValidAccessToken();
      if (!token) return;

      autoRefillTrackUriRef.current = track.uri;
      autoRefillingRef.current = true;
      setAutoRefilling(true);
      try {
        const res = await fetch("/api/spotify/dj", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt: `Keep the music going seamlessly without interrupting. Queue 6 fresh, non-recent tracks that flow naturally after "${track.name}" by ${track.artists.join(", ")}.`,
            spotifyAccessToken: token,
            deviceId: getTargetDeviceId(),
            isPlaying: true,
            currentTrackName: `${track.name} by ${track.artists.join(", ")}`,
            currentTrackId: track.id,
            deferPlayback: false,
            kiteContext: buildKiteContextString(),
            djPrefs: djPrefsRef.current,
            sessionFeedback: sessionFeedbackRef.current,
            history: djHistoryRef.current.slice(-4),
            playlists: playlistsRef.current,
            customApiKey: effectiveApiKey,
            aiProvider: workspaceConfig.aiProvider || "nvidia",
            nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
          }),
        });
        const data: SpotifyDJResponse = await res.json();
        if (data.success && Array.isArray(data.tracksQueued) && data.tracksQueued.length > 0) {
          setQueue((prev) => [...prev, ...(data.tracksQueued || [])]);
        }
      } catch {
        // Silent background refill — never interrupt playback
      } finally {
        autoRefillingRef.current = false;
        setAutoRefilling(false);
      }
    }, 4000);

    return () => clearTimeout(timer);
  }, [
    infiniteRadio,
    auth?.accessToken,
    playback.isPlaying,
    playback.track,
    queue.length,
    djBusy,
    getValidAccessToken,
    buildKiteContextString,
    effectiveApiKey,
    workspaceConfig.aiProvider,
    workspaceConfig.nvidiaModel,
  ]);

  // Keep Liked state synced for currently playing track
  useEffect(() => {
    const trackId = playback.track?.id;
    if (!trackId || !auth?.accessToken) return;
    if (likedTrackIds[trackId] !== undefined) return;
    let active = true;
    getValidAccessToken().then((token) => {
      if (!token || !active) return;
      checkSavedTracks(token, [trackId]).then((map) => {
        if (active && Object.keys(map).length > 0) {
          setLikedTrackIds((prev) => ({ ...prev, ...map }));
        }
      });
    });
    return () => {
      active = false;
    };
  }, [playback.track?.id, auth?.accessToken, getValidAccessToken, likedTrackIds]);

  // Track full listens (>75% played) for live DJ taste learning
  useEffect(() => {
    const tr = playback.track;
    if (
      !tr?.uri ||
      !playback.isPlaying ||
      playback.durationMs < 25_000 ||
      completedTrackedUriRef.current === tr.uri
    ) {
      return;
    }
    if (playback.positionMs >= playback.durationMs * 0.75) {
      completedTrackedUriRef.current = tr.uri;
      setSessionFeedback((prev) => ({
        ...prev,
        completed: [
          ...prev.completed.slice(-7),
          { name: tr.name, artists: tr.artists.join(", ") },
        ],
      }));
    }
  }, [playback.track, playback.isPlaying, playback.positionMs, playback.durationMs]);

  const toggleLikeTrack = useCallback(
    async (trackId: string, trackName?: string) => {
      const token = await getValidAccessToken();
      if (!token || !trackId) return;
      const currentlyLiked = Boolean(likedTrackIds[trackId]);
      setLikedTrackIds((prev) => ({ ...prev, [trackId]: !currentlyLiked }));
      const ok = currentlyLiked
        ? await removeSpotifyTrack(token, trackId)
        : await saveSpotifyTrack(token, trackId);
      if (!ok) {
        setLikedTrackIds((prev) => ({ ...prev, [trackId]: currentlyLiked }));
        onShowToast("Reconnect Spotify once to enable Like/Save permissions.");
      } else {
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
        onShowToast(
          currentlyLiked
            ? `Removed ${trackName ? `"${trackName}"` : "track"} from Liked Songs`
            : `Saved ${trackName ? `"${trackName}"` : "track"} to Liked Songs`
        );
      }
    },
    [getValidAccessToken, likedTrackIds, onShowToast]
  );

  const getTargetDeviceId = useCallback((): string | null => {
    const currActive = playbackRef.current.activeDeviceId;
    const devs = devicesRef.current;
    // If the currently targeted device is still online (or we haven't fetched devices yet), use it
    if (currActive) {
      const match = devs.find((d) => d.id === currActive);
      if (match || devs.length === 0) return currActive;
    }
    const activeDev = devs.find((d) => d.is_active && d.id);
    if (activeDev?.id) return activeDev.id;
    // Prefer an online native Spotify Desktop/Phone app over browser Web Playback SDK
    const nativeDev = devs.find(
      (d) => d.id && !d.name.toLowerCase().includes("kite player")
    );
    if (nativeDev?.id) return nativeDev.id;
    return sdkDeviceIdRef.current;
  }, []);

  // After playSpotify succeeds on browser "kite player", guarantee the Web Playback SDK
  // is not sitting silently paused/muted by Chrome's autoplay policy.
  const ensureSdkPlayingIfActive = useCallback(async (targetDevId?: string | null) => {
    const player = playerRef.current;
    if (!player || !sdkDeviceIdRef.current) return;
    if (targetDevId && targetDevId !== sdkDeviceIdRef.current) return;
    try {
      await new Promise((r) => setTimeout(r, 260));
      const st = await player.getCurrentState?.();
      if (st && st.paused) {
        await player.activateElement?.().catch(() => {});
        await player.resume?.().catch(() => {});
      }
      const vol = await player.getVolume?.().catch(() => 0.75);
      if (typeof vol === "number" && vol < 0.05) {
        const restore = Math.max(0.5, (playbackRef.current.volumePercent || 75) / 100);
        await player.setVolume(restore).catch(() => {});
      }
    } catch {}
  }, []);

  const connectWithClientId = useCallback(
    async (clientId: string) => {
      const clean = clientId.trim();
      onUpdateWorkspaceConfig({ spotifyClientId: clean });
      await startSpotifyPKCELogin(clean);
    },
    [onUpdateWorkspaceConfig]
  );

  const disconnect = useCallback(() => {
    setHandsFreeEnabled(false);
    if (playerRef.current) {
      playerRef.current.disconnect();
      playerRef.current = null;
    }
    saveSpotifyAuthState(null);
    setAuth(null);
    setSdkReady(false);
    setSdkDeviceId(null);
    setPlayback(DEFAULT_PLAYBACK);
    setPlaylists([]);
    setDevices([]);
    setQueue([]);
    onShowToast("Disconnected Spotify.");
  }, [onShowToast]);

  const playTrack = useCallback(
    async (track: SpotifyTrack, queueUris?: string[]) => {
      await playerRef.current?.activateElement?.().catch(() => {});
      lastUserActionAtRef.current = Date.now();
      const token = await getValidAccessToken();
      if (!token) return;
      const devId = getTargetDeviceId();
      const uris = queueUris && queueUris.length > 0 ? queueUris : [track.uri];
      const ok = await playSpotify(token, { deviceId: devId, uris });
      if (!ok) {
        onShowToast(
          "No active Spotify device found — open Spotify once on your phone/desktop or refresh kite player."
        );
        return;
      }
      ensureSdkPlayingIfActive(devId);
      setPlayback((prev) => ({
        ...prev,
        isPlaying: true,
        track,
        positionMs: 0,
        durationMs: track.durationMs,
      }));
      setTimeout(() => refreshLibraryAndQueue(), 900);
    },
    [
      getValidAccessToken,
      getTargetDeviceId,
      ensureSdkPlayingIfActive,
      onShowToast,
      refreshLibraryAndQueue,
    ]
  );

  const playPlaylist = useCallback(
    async (playlistUri: string) => {
      await playerRef.current?.activateElement?.().catch(() => {});
      lastUserActionAtRef.current = Date.now();
      const token = await getValidAccessToken();
      if (!token) return;
      const devId = getTargetDeviceId();
      const ok = await playSpotify(token, {
        deviceId: devId,
        contextUri: playlistUri,
      });
      if (!ok) {
        onShowToast(
          "No active Spotify device found — open Spotify once on your phone/desktop or refresh kite player."
        );
        return;
      }
      ensureSdkPlayingIfActive(devId);
      setTimeout(() => refreshLibraryAndQueue(), 900);
    },
    [
      getValidAccessToken,
      getTargetDeviceId,
      ensureSdkPlayingIfActive,
      onShowToast,
      refreshLibraryAndQueue,
    ]
  );

  const enqueueTrack = useCallback(
    async (track: SpotifyTrack) => {
      playerRef.current?.activateElement?.().catch(() => {});
      lastUserActionAtRef.current = Date.now();
      const token = await getValidAccessToken();
      if (!token) return;
      const devId = getTargetDeviceId();
      const ok = await queueSpotifyTrack(token, track.uri, devId);
      if (ok) {
        setQueue((prev) => [...prev, track]);
        onShowToast(`Queued "${track.name}"`);
        setTimeout(() => refreshLibraryAndQueue(), 900);
        return;
      }
      // If Spotify returned 404 (no active playback session yet), start playing it immediately!
      const started = await playSpotify(token, {
        deviceId: devId,
        uris: [track.uri],
      });
      if (started) {
        setPlayback((prev) => ({
          ...prev,
          isPlaying: true,
          track,
          positionMs: 0,
          durationMs: track.durationMs,
        }));
        onShowToast(`Started playing "${track.name}"`);
        setTimeout(() => refreshLibraryAndQueue(), 900);
      } else {
        onShowToast(
          "No active Spotify device found — open Spotify once on your phone/desktop or refresh kite player."
        );
      }
    },
    [getValidAccessToken, getTargetDeviceId, onShowToast, refreshLibraryAndQueue]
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
      next.splice(toIndex, 0, moved);
      return next;
    });
    setQueueDirty(true);
  }, []);

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => prev.filter((_, idx) => idx !== index));
    setQueueDirty(true);
  }, []);

  const clearQueue = useCallback(() => {
    setQueue([]);
    setQueueDirty(true);
    onShowToast("Cleared Up Next queue");
  }, [onShowToast]);

  const togglePlayPause = useCallback(async () => {
    playerRef.current?.activateElement?.().catch(() => {});
    lastUserActionAtRef.current = Date.now();
    const nextPlaying = !playbackRef.current.isPlaying;
    setPlayback((p) => ({ ...p, isPlaying: nextPlaying }));

    if (
      playerRef.current &&
      getTargetDeviceId() === sdkDeviceIdRef.current &&
      sdkReady
    ) {
      try {
        await playerRef.current.togglePlay();
      } catch {
        const token = await getValidAccessToken();
        if (token) {
          if (nextPlaying) await playSpotify(token, { deviceId: getTargetDeviceId() });
          else await pauseSpotify(token, getTargetDeviceId());
        }
      }
      return;
    }

    const token = await getValidAccessToken();
    if (!token) return;
    const devId = getTargetDeviceId();
    if (!nextPlaying) {
      await pauseSpotify(token, devId);
    } else {
      const ok = await playSpotify(token, { deviceId: devId });
      if (!ok) {
        setPlayback((p) => ({ ...p, isPlaying: false }));
        onShowToast(
          "No active Spotify device found — open Spotify once or pick a track."
        );
      }
    }
  }, [getTargetDeviceId, sdkReady, getValidAccessToken, onShowToast]);

  const skipNext = useCallback(async () => {
    playerRef.current?.activateElement?.().catch(() => {});
    lastUserActionAtRef.current = Date.now();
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
    if (queueDirtyRef.current && queueRef.current.length > 0) {
      const token = await getValidAccessToken();
      if (token) {
        const nextQueue = [...queueRef.current];
        const devId = getTargetDeviceId();
        setQueueDirty(false);
        setQueue(nextQueue.slice(1));
        setPlayback((prev) => ({
          ...prev,
          isPlaying: true,
          track: nextQueue[0],
          positionMs: 0,
          durationMs: nextQueue[0].durationMs,
        }));
        await playSpotify(token, {
          deviceId: devId,
          uris: nextQueue.map((t) => t.uri),
        });
        setTimeout(() => refreshLibraryAndQueue(), 900);
        return;
      }
    }
    if (
      playerRef.current &&
      getTargetDeviceId() === sdkDeviceIdRef.current &&
      sdkReady
    ) {
      await playerRef.current.nextTrack();
    } else {
      const token = await getValidAccessToken();
      if (token) await nextSpotifyTrack(token, getTargetDeviceId());
    }
    setTimeout(() => refreshLibraryAndQueue(), 700);
  }, [getTargetDeviceId, sdkReady, getValidAccessToken, refreshLibraryAndQueue]);

  const skipPrev = useCallback(async () => {
    playerRef.current?.activateElement?.().catch(() => {});
    lastUserActionAtRef.current = Date.now();
    if (
      playerRef.current &&
      getTargetDeviceId() === sdkDeviceIdRef.current &&
      sdkReady
    ) {
      await playerRef.current.previousTrack();
    } else {
      const token = await getValidAccessToken();
      if (token) await prevSpotifyTrack(token, getTargetDeviceId());
    }
    setTimeout(() => refreshLibraryAndQueue(), 700);
  }, [getTargetDeviceId, sdkReady, getValidAccessToken, refreshLibraryAndQueue]);

  const seekTo = useCallback(
    async (ms: number) => {
      lastUserActionAtRef.current = Date.now();
      setPlayback((p) => ({ ...p, positionMs: ms }));
      if (
        playerRef.current &&
        getTargetDeviceId() === sdkDeviceIdRef.current &&
        sdkReady
      ) {
        await playerRef.current.seek(ms);
        return;
      }
      const token = await getValidAccessToken();
      if (token) await seekSpotifyPosition(token, ms, getTargetDeviceId());
    },
    [getTargetDeviceId, sdkReady, getValidAccessToken]
  );

  const changeVolume = useCallback(
    async (pct: number) => {
      const clamped = Math.min(100, Math.max(0, Math.round(pct)));
      setPlayback((p) => ({ ...p, volumePercent: clamped }));
      if (
        playerRef.current &&
        getTargetDeviceId() === sdkDeviceIdRef.current &&
        sdkReady
      ) {
        await playerRef.current.setVolume(clamped / 100);
        return;
      }
      const token = await getValidAccessToken();
      if (token) await setSpotifyVolume(token, clamped, getTargetDeviceId());
    },
    [getTargetDeviceId, sdkReady, getValidAccessToken]
  );

  const toggleShuffle = useCallback(async () => {
    const token = await getValidAccessToken();
    if (!token) return;
    const next = !playbackRef.current.shuffleState;
    await setSpotifyShuffle(token, next, getTargetDeviceId());
    setPlayback((p) => ({ ...p, shuffleState: next }));
  }, [getValidAccessToken, getTargetDeviceId]);

  const cycleRepeat = useCallback(async () => {
    const token = await getValidAccessToken();
    if (!token) return;
    const order: Array<"off" | "context" | "track"> = [
      "off",
      "context",
      "track",
    ];
    const next =
      order[(order.indexOf(playbackRef.current.repeatState) + 1) % order.length];
    await setSpotifyRepeat(token, next, getTargetDeviceId());
    setPlayback((p) => ({ ...p, repeatState: next }));
  }, [getValidAccessToken, getTargetDeviceId]);

  const selectDevice = useCallback(
    async (deviceId: string) => {
      const token = await getValidAccessToken();
      if (!token) return;
      await transferSpotifyPlayback(
        token,
        deviceId,
        playbackRef.current.isPlaying
      );
      const dev = devices.find((d) => d.id === deviceId);
      setPlayback((p) => ({
        ...p,
        activeDeviceId: deviceId,
        activeDeviceName: dev?.name || "Spotify Device",
      }));
      onShowToast(`Playback switched to ${dev?.name || "device"}`);
    },
    [getValidAccessToken, devices, onShowToast]
  );

  const executeDJCommand = useCallback(
    async (rawPrompt: string): Promise<SpotifyDJResponse> => {
      await playerRef.current?.activateElement?.().catch(() => {});
      lastUserActionAtRef.current = Date.now();
      const prompt = rawPrompt.trim();
      const token = await getValidAccessToken();
      if (!token) {
        return {
          success: false,
          action: "error",
          message: "Connect Spotify in my player first.",
          error: "Not connected",
        };
      }

      // 1) Ultra-fast local fast-path (<150ms) for direct transport commands
      const lower = prompt.toLowerCase();
      if (/^(pause|stop|stop the music|pause music|pause spotify)[.!]*$/.test(lower)) {
        if (playbackRef.current.isPlaying) await togglePlayPause();
        const msg = "Paused playback.";
        setLastDjMessage(msg);
        onShowToast(msg);
        if (voiceReplyEnabled) speakShortDJReply(msg);
        return { success: true, action: "pause", message: msg };
      }
      if (/^(resume|unpause|play|continue|keep playing)[.!]*$/.test(lower)) {
        if (!playbackRef.current.isPlaying) await togglePlayPause();
        const msg = "Resumed playback.";
        setLastDjMessage(msg);
        onShowToast(msg);
        if (voiceReplyEnabled) speakShortDJReply(msg);
        return { success: true, action: "resume", message: msg };
      }
      if (/^(skip|next|next song|next track|skip this|skip song)[.!]*$/.test(lower)) {
        await skipNext();
        const msg = "Skipped to next track.";
        setLastDjMessage(msg);
        onShowToast(msg);
        if (voiceReplyEnabled) speakShortDJReply(msg);
        return { success: true, action: "next", message: msg };
      }
      if (/^(previous|prev|back|go back|last song|previous track)[.!]*$/.test(lower)) {
        await skipPrev();
        const msg = "Playing previous track.";
        setLastDjMessage(msg);
        onShowToast(msg);
        if (voiceReplyEnabled) speakShortDJReply(msg);
        return { success: true, action: "previous", message: msg };
      }
      const volMatch = /(?:volume\s+(?:to\s+)?|set\s+volume\s+(?:to\s+)?)(\d{1,3})%?/i.exec(
        lower
      );
      if (volMatch) {
        const v = Math.min(100, Math.max(0, Number(volMatch[1])));
        await changeVolume(v);
        const msg = `Volume set to ${v}%.`;
        setLastDjMessage(msg);
        onShowToast(msg);
        if (voiceReplyEnabled) speakShortDJReply(msg);
        return { success: true, action: "volume", message: msg };
      }
      if (/^(volume up|louder|turn it up)[.!]*$/.test(lower)) {
        const nextV = Math.min(100, playbackRef.current.volumePercent + 15);
        await changeVolume(nextV);
        const msg = `Volume up to ${nextV}%.`;
        setLastDjMessage(msg);
        onShowToast(msg);
        return { success: true, action: "volume", message: msg };
      }
      if (/^(volume down|quieter|turn it down|lower volume)[.!]*$/.test(lower)) {
        const nextV = Math.max(0, playbackRef.current.volumePercent - 15);
        await changeVolume(nextV);
        const msg = `Volume down to ${nextV}%.`;
        setLastDjMessage(msg);
        onShowToast(msg);
        return { success: true, action: "volume", message: msg };
      }

      // Helper: stream NVIDIA NIM Magpie-TTS voiceover cleanly on local SDK OR remote Bluetooth/Spotify Connect
      const streamNimTtsAndWait = async (
        text: string,
        hasTransitionAfter: boolean
      ): Promise<void> => {
        const clean = text.trim();
        if (!clean) return;

        const savedVol = playbackRef.current.volumePercent;
        const devId = getTargetDeviceId();
        const isLocalSdkActive = Boolean(
          playerRef.current && devId === sdkDeviceIdRef.current && sdkReady
        );
        const wasPlaying = playbackRef.current.isPlaying;
        let pausedRemoteConnect = false;

        if (wasPlaying) {
          if (isLocalSdkActive) {
            await rampVolume(savedVol, 16, 420);
          } else {
            // Streaming to a remote Bluetooth / Spotify Connect device: pause cleanly so DJ voice isn't drowned out
            await pauseSpotify(token, devId).catch(() => {});
            pausedRemoteConnect = true;
            // Give Bluetooth speaker / car stereo ~200ms to clear audio focus so first word isn't clipped
            await new Promise((r) => setTimeout(r, 200));
          }
        }

        setDjSpeaking(true);
        try {
          const nvKey =
            workspaceConfig.nvidiaApiKey ||
            (effectiveApiKey.startsWith("nvapi-") ? effectiveApiKey : "");

          const ttsRes = await fetch("/api/spotify/tts", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              text: clean,
              voice: djVoice,
              nvidiaApiKey: nvKey,
            }),
          });

          if (ttsRes.ok) {
            const blob = await ttsRes.blob();
            if (blob.size > 200) {
              const ok = await playTtsBlobReliably(blob);
              if (ok) return;
            }
          }

          // Graceful fallback to browser SpeechSynthesis
          await new Promise<void>((resolve) => {
            if (typeof window === "undefined" || !("speechSynthesis" in window)) {
              resolve();
              return;
            }
            try {
              window.speechSynthesis.cancel();
              const utter = new SpeechSynthesisUtterance(clean);
              utter.rate = 1.06;
              utter.volume = 0.9;
              const safety = setTimeout(resolve, 9000);
              utter.onend = () => {
                clearTimeout(safety);
                resolve();
              };
              utter.onerror = () => {
                clearTimeout(safety);
                resolve();
              };
              window.speechSynthesis.speak(utter);
            } catch {
              resolve();
            }
          });
        } finally {
          setDjSpeaking(false);
          if (wasPlaying && !hasTransitionAfter) {
            if (isLocalSdkActive) {
              rampVolume(16, savedVol, 700).catch(() => {});
            } else if (pausedRemoteConnect) {
              playSpotify(token, { deviceId: devId }).catch(() => {});
            }
          }
        }
      };

      // 2) Full AI DJ Agent path via /api/spotify/dj
      setDjBusy(true);
      try {
        const devId = getTargetDeviceId();
        const savedVol = playbackRef.current.volumePercent;
        const res = await fetch("/api/spotify/dj", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            spotifyAccessToken: token,
            deviceId: devId,
            isPlaying: playbackRef.current.isPlaying,
            currentTrackName: playbackRef.current.track
              ? `${playbackRef.current.track.name} by ${playbackRef.current.track.artists.join(", ")}`
              : "",
            currentTrackId: playbackRef.current.track?.id || "",
            deferPlayback: voiceReplyEnabled,
            kiteContext: buildKiteContextString(),
            djPrefs: djPrefsRef.current,
            sessionFeedback: sessionFeedbackRef.current,
            history: djHistoryRef.current.slice(-6),
            playlists: playlistsRef.current,
            customApiKey: effectiveApiKey,
            nvidiaApiKey: workspaceConfig.nvidiaApiKey || "",
            geminiApiKey: workspaceConfig.geminiApiKey || "",
            aiProvider: workspaceConfig.aiProvider || "nvidia",
            nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
            geminiModel: workspaceConfig.geminiModel || "flash",
          }),
        });
        const data: SpotifyDJResponse = await res.json();
        setLastDjMessage(data.message);
        setDjHistory((prev) => [
          ...prev.slice(-10),
          { role: "user", text: prompt, timestamp: Date.now() },
          { role: "dj", text: data.message, timestamp: Date.now() + 1 },
        ]);
        onShowToast(data.message);

        const hasTransition = Boolean(data.success && data.pendingTransition);

        // Stream NVIDIA NIM TTS DJ intro BEFORE executing track/playlist transition!
        if (voiceReplyEnabled && data.message) {
          await streamNimTtsAndWait(data.message, hasTransition);
        }

        // Execute deferred transition right after DJ finishes speaking & swell volume smoothly!
        let transitionOk = true;
        if (hasTransition && data.pendingTransition) {
          lastUserActionAtRef.current = Date.now();
          const pt = data.pendingTransition;
          if (pt.type === "play_tracks" && pt.uris && pt.uris.length > 0) {
            transitionOk = await playSpotify(token, {
              deviceId: devId,
              uris: pt.uris,
            });
          } else if (pt.type === "play_playlist" && pt.contextUri) {
            transitionOk = await playSpotify(token, {
              deviceId: devId,
              contextUri: pt.contextUri,
            });
          }
          if (!transitionOk) {
            onShowToast(
              "No active Spotify device found — open Spotify once on your phone/desktop and try again."
            );
          } else if (playerRef.current && voiceReplyEnabled) {
            // Smooth swell into the incoming track
            await rampVolume(16, savedVol, 850);
          }
        }

        if (data.success && transitionOk) {
          lastUserActionAtRef.current = Date.now();
          if (
            data.action === "play_tracks" ||
            data.action === "play_playlist" ||
            data.action === "resume"
          ) {
            ensureSdkPlayingIfActive(devId);
          }
          if (data.nowPlaying) {
            setPlayback((prev) => ({
              ...prev,
              isPlaying: true,
              track: data.nowPlaying || prev.track,
              positionMs: 0,
              durationMs: data.nowPlaying?.durationMs || prev.durationMs,
            }));
          }
          if (data.action === "clear_queue") {
            lastQueueMutationAtRef.current = Date.now();
            setQueue([]);
            setQueueDirty(true);
          } else if (
            Array.isArray(data.tracksQueued) &&
            data.tracksQueued.length > 0
          ) {
            lastQueueMutationAtRef.current = Date.now();
            if (data.action === "replace_queue") {
              setQueue(data.tracksQueued);
              setQueueDirty(true);
            } else if (data.action === "play_tracks") {
              setQueue(data.tracksQueued);
              setQueueDirty(false);
            } else {
              setQueue((prev) => [...prev, ...(data.tracksQueued || [])]);
            }
          }
        }

        setTimeout(() => refreshLibraryAndQueue(), 1100);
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
      getValidAccessToken,
      togglePlayPause,
      skipNext,
      skipPrev,
      changeVolume,
      getTargetDeviceId,
      ensureSdkPlayingIfActive,
      sdkReady,
      effectiveApiKey,
      workspaceConfig.aiProvider,
      workspaceConfig.nvidiaModel,
      workspaceConfig.nvidiaApiKey,
      workspaceConfig.geminiApiKey,
      workspaceConfig.geminiModel,
      voiceReplyEnabled,
      djVoice,
      rampVolume,
      playTtsBlobReliably,
      buildKiteContextString,
      onShowToast,
      refreshLibraryAndQueue,
    ]
  );

  // Hands-free wake-word listener ("Hey Kite" / "Kite") + Push-to-Talk with volume ducking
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
    enabled: handsFreeEnabled && Boolean(auth?.accessToken) && !djSpeaking,
    geminiApiKey: geminiKeyForVoice,
    onWakeDetected: () => {
      // Cleanly pause playback on BOTH local SDK and remote Bluetooth/Spotify Connect devices while listening
      if (playbackRef.current.isPlaying) {
        pausedForVoiceRef.current = true;
        preDuckVolumeRef.current = playbackRef.current.volumePercent;
        const devId = getTargetDeviceId();
        if (playerRef.current && devId === sdkDeviceIdRef.current && sdkReady) {
          playerRef.current.togglePlay().catch(() => {
            rampVolume(playbackRef.current.volumePercent, 10, 200).catch(() => {});
          });
        } else {
          getValidAccessToken().then((t) => {
            if (t) pauseSpotify(t, devId).catch(() => {});
          });
        }
      }
    },
    onCommandCaptured: async (cmd) => {
      const res = await executeDJCommand(cmd);
      // If DJ already started a new track/playlist or explicitly paused, don't resume the old song
      if (
        res.action === "play_tracks" ||
        res.action === "play_playlist" ||
        res.action === "pause"
      ) {
        pausedForVoiceRef.current = false;
      }
    },
    onEndListeningWindow: () => {
      if (pausedForVoiceRef.current) {
        pausedForVoiceRef.current = false;
        const devId = getTargetDeviceId();
        if (playerRef.current && devId === sdkDeviceIdRef.current && sdkReady) {
          if (!playbackRef.current.isPlaying) {
            playerRef.current.togglePlay().catch(() => {});
          }
        } else {
          getValidAccessToken().then((t) => {
            if (t) playSpotify(t, { deviceId: devId }).catch(() => {});
          });
        }
      }
      if (preDuckVolumeRef.current !== null && playerRef.current) {
        const restore = preDuckVolumeRef.current;
        preDuckVolumeRef.current = null;
        playerRef.current.setVolume(restore / 100).catch(() => {});
      }
    },
    onError: (msg) => {
      setHandsFreeEnabled(false);
      onShowToast(msg);
    },
  });

  // Media Session API: enables steering-wheel & lock-screen Play/Pause/Next/Previous buttons!
  useEffect(() => {
    if (
      typeof navigator === "undefined" ||
      !("mediaSession" in navigator) ||
      !auth?.accessToken
    ) {
      return;
    }
    try {
      if (playback.track) {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: playback.track.name,
          artist: playback.track.artists.join(", "),
          album: playback.track.albumName || "kite player",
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
      navigator.mediaSession.setActionHandler("nexttrack", () => {
        skipNext();
      });
      navigator.mediaSession.setActionHandler("previoustrack", () => {
        skipPrev();
      });
    } catch {}
  }, [
    auth?.accessToken,
    playback.track,
    playback.isPlaying,
    togglePlayPause,
    skipNext,
    skipPrev,
  ]);

  // Global Option+Space (Alt+Space) hotkey for instant zero-static HD audio Push-to-Talk DJ
  useEffect(() => {
    if (!auth?.accessToken || typeof window === "undefined") return;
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
  }, [auth?.accessToken, triggerVoiceListen]);

  const radioInterval = Math.max(
    2,
    Math.min(6, Number(djPrefs.radioBreakInterval) || 3)
  );
  const tracksUntilRadioBreak = Math.max(
    0,
    radioInterval - tracksPlayedSinceBreak
  );

  // Track songs played in the current Radio Mode set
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

  // Execute an 8-10s personalized Kite Radio DJ break & transition cleanly into the next set
  const triggerRadioBreakNow = useCallback(async () => {
    if (radioBreakRunningRef.current || !authRef.current?.accessToken) return;
    radioBreakRunningRef.current = true;
    const finishedTrack = playbackRef.current.track;
    const savedVol = playbackRef.current.volumePercent;
    const wasPlaying = playbackRef.current.isPlaying;

    try {
      const token = await getValidAccessToken();
      const devId = getTargetDeviceId();

      // 1) Smoothly fade down & pause at the outro (works on BOTH Desktop SDK & Mobile Spotify Connect!)
      if (wasPlaying) {
        if (playerRef.current && devId === sdkDeviceIdRef.current && sdkReady) {
          await rampVolume(savedVol, 12, 420);
          await playerRef.current.togglePlay().catch(() => {});
        } else if (token) {
          await pauseSpotify(token, devId);
        }
      }

      // 2) Generate personalized 8-10s radio script referencing the finished track + upcoming set
      const scriptRes = await fetch("/api/spotify/radio-break", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          finishedTrack: finishedTrack
            ? {
                name: finishedTrack.name,
                artists: finishedTrack.artists.join(", "),
              }
            : null,
          recentTracks: recentSetTracksRef.current,
          nextTracks: queueRef.current.slice(0, 3).map((t) => ({
            name: t.name,
            artists: t.artists.join(", "),
          })),
          kiteContext: buildKiteContextString(),
          userName: authRef.current.user?.display_name || "",
          customApiKey: effectiveApiKey,
          aiProvider: workspaceConfig.aiProvider || "nvidia",
          nvidiaModel: workspaceConfig.nvidiaModel || DEFAULT_NVIDIA_MODEL,
        }),
      });
      const scriptData = await scriptRes.json().catch(() => ({}));
      const script =
        typeof scriptData.script === "string" && scriptData.script.trim()
          ? scriptData.script.trim()
          : "Wrapping up that run — keeping the vibes moving right into the next set.";

      setLastDjMessage(script);
      onShowToast(`📻 Kite Radio: ${script}`);

      // 3) Stream the radio break via unlocked persistent audio / Web Audio API (works on iOS & Android!)
      setDjSpeaking(true);
      try {
        const nvKey =
          workspaceConfig.nvidiaApiKey ||
          (effectiveApiKey.startsWith("nvapi-") ? effectiveApiKey : "");
        const ttsRes = await fetch("/api/spotify/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: script,
            voice: djVoice,
            nvidiaApiKey: nvKey,
          }),
        });
        let playedAudio = false;
        if (ttsRes.ok) {
          const blob = await ttsRes.blob();
          if (blob.size > 200) {
            playedAudio = await playTtsBlobReliably(blob);
          }
        }
        if (!playedAudio && typeof window !== "undefined" && "speechSynthesis" in window) {
          await new Promise<void>((resolve) => {
            try {
              window.speechSynthesis.cancel();
              const u = new SpeechSynthesisUtterance(script);
              u.rate = 1.04;
              const safety = setTimeout(resolve, 12000);
              u.onend = () => {
                clearTimeout(safety);
                resolve();
              };
              u.onerror = () => {
                clearTimeout(safety);
                resolve();
              };
              window.speechSynthesis.speak(u);
            } catch {
              resolve();
            }
          });
        }
      } finally {
        setDjSpeaking(false);
      }

      // 4) Reset counter & drop smoothly into the next track!
      setTracksPlayedSinceBreak(0);
      await skipNext();
      if (playerRef.current && devId === sdkDeviceIdRef.current && sdkReady) {
        await rampVolume(20, savedVol, 700);
      }
    } finally {
      radioBreakRunningRef.current = false;
    }
  }, [
    getValidAccessToken,
    getTargetDeviceId,
    sdkReady,
    rampVolume,
    playTtsBlobReliably,
    buildKiteContextString,
    effectiveApiKey,
    workspaceConfig.aiProvider,
    workspaceConfig.nvidiaModel,
    workspaceConfig.nvidiaApiKey,
    djVoice,
    onShowToast,
    skipNext,
  ]);

  // Automatic Radio Break every N songs (default 3) right as the Nth song wraps up!
  useEffect(() => {
    if (
      !radioMode ||
      !playback.isPlaying ||
      !playback.track?.uri ||
      playback.durationMs < 25_000 ||
      tracksPlayedSinceBreak < radioInterval ||
      radioBreakRunningRef.current ||
      djBusy ||
      djSpeaking
    ) {
      return;
    }
    const remainingMs = playback.durationMs - playback.positionMs;
    const uri = playback.track.uri;
    if (
      remainingMs > 600 &&
      remainingMs <= 3600 &&
      radioBreakUriRef.current !== uri
    ) {
      radioBreakUriRef.current = uri;
      triggerRadioBreakNow();
    }
  }, [
    radioMode,
    playback.isPlaying,
    playback.track?.uri,
    playback.positionMs,
    playback.durationMs,
    tracksPlayedSinceBreak,
    radioInterval,
    djBusy,
    djSpeaking,
    triggerRadioBreakNow,
  ]);

  return (
    <SpotifyContext.Provider
      value={{
        auth,
        isConnected: Boolean(auth?.accessToken),
        isPremium,
        sdkReady,
        sdkDeviceId,
        playback,
        devices,
        playlists,
        queue,
        queueDirty,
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
      }}
    >
      {children}
    </SpotifyContext.Provider>
  );
};

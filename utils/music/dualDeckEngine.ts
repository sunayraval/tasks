"use client";

/**
 * Dual-Deck YouTube Audio Engine (Deck A + Deck B)
 * - True overlapping equal-power cosine crossfades between tracks (Deck A & Deck B play simultaneously!)
 * - Instant, silky smooth volume ducking while user talks or DJ speaks
 * - Zero "open Spotify first" warm-up required — works on Desktop, Mobile, and Bluetooth for $0!
 */

interface YTPlayer {
  loadVideoById: (opts: { videoId: string; startSeconds?: number } | string) => void;
  cueVideoById: (opts: { videoId: string; startSeconds?: number } | string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (vol: number) => void; // 0..100
  getVolume: () => number;
  unMute: () => void;
  mute: () => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number; // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
  destroy: () => void;
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      width?: number | string;
      height?: number | string;
      videoId?: string;
      playerVars?: Record<string, number | string>;
      events?: {
        onReady?: () => void;
        onStateChange?: (e: { data: number }) => void;
        onError?: (e: { data: number }) => void;
      };
    }
  ) => YTPlayer;
  PlayerState?: {
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

declare global {
  interface Window {
    YT?: YTNamespace;
    onYouTubeIframeAPIReady?: () => void;
  }
}

export interface DualDeckSnapshot {
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  activeDeck: "A" | "B";
  isCrossfading: boolean;
  videoId: string | null;
}

export interface DualDeckCallbacks {
  onSnapshot: (snap: DualDeckSnapshot) => void;
  onTrackEnded: (videoId: string) => void;
  onApproachingEnd: (videoId: string, remainingMs: number) => void;
  onPlaybackError?: (videoId: string, code: number) => void;
}

let ytApiPromise: Promise<void> | null = null;

function loadYouTubeIframeAPI(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prev?.();
      resolve();
    };
    if (!document.getElementById("kite-yt-iframe-api")) {
      const script = document.createElement("script");
      script.id = "kite-yt-iframe-api";
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      document.head.appendChild(script);
    }
    // Safety fallback poll in case API was already loaded
    const poll = setInterval(() => {
      if (window.YT?.Player) {
        clearInterval(poll);
        resolve();
      }
    }, 150);
    setTimeout(() => clearInterval(poll), 12000);
  });

  return ytApiPromise;
}

export class DualDeckEngine {
  private container: HTMLDivElement | null = null;
  private deckA: YTPlayer | null = null;
  private deckB: YTPlayer | null = null;
  private readyA = false;
  private readyB = false;
  private initPromise: Promise<void> | null = null;

  private activeDeck: "A" | "B" = "A";
  private activeVideoId: string | null = null;
  private targetVolume = 80; // 0..100
  private ducked = false;
  private duckMultiplier = 1.0; // 1.0 normal, ~0.16 ducked
  private isCrossfading = false;
  private crossfadeToken = 0;
  private duckToken = 0;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private notifiedOutroForVideoId: string | null = null;
  private callbacks: DualDeckCallbacks;
  private isIOS = false;
  private iosUnlocked = false;
  private iosUnlockWatchdog: ReturnType<typeof setTimeout> | null = null;
  private overlayBadge: HTMLDivElement | null = null;

  constructor(callbacks: DualDeckCallbacks) {
    this.callbacks = callbacks;
    if (typeof navigator !== "undefined") {
      this.isIOS =
        /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    }
  }

  private setInteractiveOverlay(visible: boolean) {
    if (!this.container) return;
    if (visible) {
      this.container.style.bottom = "88px";
      this.container.style.right = "16px";
      this.container.style.width = "224px";
      this.container.style.height = "156px";
      this.container.style.opacity = "1";
      this.container.style.pointerEvents = "auto";
      this.container.style.zIndex = "60";
      this.container.style.borderRadius = "14px";
      this.container.style.background = "#09090b";
      this.container.style.border = "1px solid rgba(52, 211, 153, 0.45)";
      this.container.style.boxShadow = "0 16px 40px rgba(0,0,0,0.75)";
      if (this.overlayBadge) this.overlayBadge.style.display = "flex";
    } else {
      this.container.style.bottom = "0";
      this.container.style.right = "0";
      this.container.style.width = "200px";
      this.container.style.height = "200px";
      this.container.style.opacity = "0.01";
      this.container.style.pointerEvents = "none";
      this.container.style.zIndex = "-1";
      this.container.style.borderRadius = "0";
      this.container.style.background = "transparent";
      this.container.style.border = "none";
      this.container.style.boxShadow = "none";
      if (this.overlayBadge) this.overlayBadge.style.display = "none";
    }
  }

  private getDeck(which: "A" | "B"): YTPlayer | null {
    return which === "A" ? this.deckA : this.deckB;
  }

  private getStandby(): "A" | "B" {
    return this.activeDeck === "A" ? "B" : "A";
  }

  public async ensureReady(): Promise<void> {
    if (this.readyA && (this.isIOS || this.readyB)) return;
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      if (typeof document === "undefined") return;
      await loadYouTubeIframeAPI();
      if (!window.YT?.Player) return;

      if (!this.container) {
        // Must stay in-viewport (>=200x200, opacity > 0) so Chrome & iOS Safari
        // NEVER throttle onReady or block YouTube audio playback!
        const host = document.createElement("div");
        host.id = "kite-dual-deck-host";
        host.style.position = "fixed";
        host.style.bottom = "0";
        host.style.right = "0";
        host.style.width = "200px";
        host.style.height = "200px";
        host.style.opacity = "0.01";
        host.style.pointerEvents = "none";
        host.style.zIndex = "-1";
        host.style.overflow = "hidden";
        host.setAttribute("aria-hidden", "true");

        const badge = document.createElement("div");
        badge.style.display = "none";
        badge.style.alignItems = "center";
        badge.style.justifyContent = "space-between";
        badge.style.padding = "5px 10px";
        badge.style.fontSize = "11px";
        badge.style.fontWeight = "600";
        badge.style.color = "#6ee7b7";
        badge.style.background = "rgba(9,9,11,0.95)";
        badge.textContent = "Tap ▶ below once to unlock iPhone audio";
        host.appendChild(badge);
        this.overlayBadge = badge;

        const elA = document.createElement("div");
        elA.id = "kite-deck-a";
        const elB = document.createElement("div");
        elB.id = "kite-deck-b";
        host.appendChild(elA);
        if (!this.isIOS) {
          host.appendChild(elB);
        }
        document.body.appendChild(host);
        this.container = host;
      }

      const createDeck = (which: "A" | "B", elId: string) =>
        new Promise<YTPlayer>((resolve) => {
          let settled = false;
          let playerRef!: YTPlayer;
          const finish = () => {
            if (settled) return;
            settled = true;
            resolve(playerRef);
          };
          // Safety timeout so ensureReady() can NEVER hang the UI on "Curating..."
          const safety = setTimeout(finish, 4000);

          playerRef = new window.YT!.Player(elId, {
            width: 224,
            height: 126,
            playerVars: {
              autoplay: 1,
              controls: this.isIOS ? 1 : 0,
              disablekb: 1,
              enablejsapi: 1,
              fs: 0,
              iv_load_policy: 3,
              modestbranding: 1,
              playsinline: 1,
              rel: 0,
              origin: window.location.origin,
            },
            events: {
              onReady: () => {
                clearTimeout(safety);
                if (which === "A") this.readyA = true;
                else this.readyB = true;
                try {
                  playerRef.setVolume(this.targetVolume);
                } catch {}
                finish();
              },
              onStateChange: (e) => {
                if (which !== this.activeDeck) return;
                if (e.data === 1) {
                  // Playback is actively running — unlock iOS session & hide unlock pill automatically!
                  this.iosUnlocked = true;
                  if (this.iosUnlockWatchdog) {
                    clearTimeout(this.iosUnlockWatchdog);
                    this.iosUnlockWatchdog = null;
                  }
                  this.setInteractiveOverlay(false);
                }
                if (e.data === 0 && this.activeVideoId && !this.isCrossfading) {
                  this.callbacks.onTrackEnded(this.activeVideoId);
                }
                this.emitSnapshot();
              },
              onError: (e) => {
                if (which === this.activeDeck && this.activeVideoId) {
                  this.callbacks.onPlaybackError?.(this.activeVideoId, e.data);
                }
              },
            },
          });
          if (which === "A") this.deckA = playerRef;
          else this.deckB = playerRef;
        });

      if (this.isIOS) {
        const pA = await createDeck("A", "kite-deck-a");
        this.deckA = pA;
      } else {
        const [pA, pB] = await Promise.all([
          createDeck("A", "kite-deck-a"),
          createDeck("B", "kite-deck-b"),
        ]);
        this.deckA = pA;
        this.deckB = pB;
      }

      if (!this.tickTimer) {
        this.tickTimer = setInterval(() => this.onTick(), 300);
      }
    })();

    return this.initPromise;
  }

  private emitSnapshot() {
    const p = this.getDeck(this.activeDeck);
    if (!p) return;
    try {
      const st = p.getPlayerState();
      const posMs = Math.max(0, Math.round((p.getCurrentTime() || 0) * 1000));
      const durMs = Math.max(0, Math.round((p.getDuration() || 0) * 1000));
      this.callbacks.onSnapshot({
        isPlaying: st === 1 || st === 3,
        positionMs: posMs,
        durationMs: durMs,
        activeDeck: this.activeDeck,
        isCrossfading: this.isCrossfading,
        videoId: this.activeVideoId,
      });
    } catch {}
  }

  private onTick() {
    const p = this.getDeck(this.activeDeck);
    if (!p || !this.activeVideoId) return;
    try {
      const st = p.getPlayerState();
      const posMs = Math.max(0, Math.round((p.getCurrentTime() || 0) * 1000));
      const durMs = Math.max(0, Math.round((p.getDuration() || 0) * 1000));
      const isPlaying = st === 1;

      this.callbacks.onSnapshot({
        isPlaying: st === 1 || st === 3,
        positionMs: posMs,
        durationMs: durMs,
        activeDeck: this.activeDeck,
        isCrossfading: this.isCrossfading,
        videoId: this.activeVideoId,
      });

      if (
        isPlaying &&
        durMs > 25_000 &&
        !this.isCrossfading &&
        this.notifiedOutroForVideoId !== this.activeVideoId
      ) {
        const remainingMs = durMs - posMs;
        if (remainingMs > 600 && remainingMs <= 10_000) {
          this.notifiedOutroForVideoId = this.activeVideoId;
          this.callbacks.onApproachingEnd(this.activeVideoId, remainingMs);
        }
      }
    } catch {}
  }

  private waitForPlaying(player: YTPlayer, timeoutMs = 2600): Promise<boolean> {
    return new Promise((resolve) => {
      const start = Date.now();
      const check = setInterval(() => {
        try {
          if (player.getPlayerState() === 1) {
            clearInterval(check);
            resolve(true);
            return;
          }
        } catch {}
        if (Date.now() - start >= timeoutMs) {
          clearInterval(check);
          resolve(false);
        }
      }, 60);
    });
  }

  private armIOSUnlockWatchdog(player: YTPlayer | null) {
    if (!this.isIOS || !player) return;
    if (this.iosUnlockWatchdog) clearTimeout(this.iosUnlockWatchdog);
    this.iosUnlockWatchdog = setTimeout(() => {
      try {
        const st = player.getPlayerState?.();
        // On iOS Safari, hidden YouTube iframes can stall in -1, 2, 3 (buffering), 5, or undefined.
        // If it's NOT actively playing (1), immediately surface the 1-tap YouTube play card!
        if (st !== 1) {
          this.setInteractiveOverlay(true);
        }
      } catch {
        this.setInteractiveOverlay(true);
      }
    }, 1000);
  }

  /**
   * Play a track immediately OR perform a true overlapping equal-power cosine crossfade
   * from the active deck into the standby deck!
   */
  public async playTrack(videoId: string, blendSeconds = 0): Promise<void> {
    // Only await ensureReady() if decks aren't ready yet — keeping loadVideoById SYNCHRONOUS
    // inside a tap gesture is critical for iOS Safari!
    if (!this.readyA || (!this.isIOS && !this.readyB)) {
      await this.ensureReady();
    }
    const token = ++this.crossfadeToken;
    const effectiveBlend = this.isIOS ? 0 : blendSeconds;

    const outgoingWhich = this.isIOS ? "A" : this.activeDeck;
    const outgoing = this.getDeck(outgoingWhich);
    const incomingWhich = this.getStandby();
    const incoming = this.isIOS ? null : this.getDeck(incomingWhich);

    const outgoingPlaying =
      outgoing &&
      this.activeVideoId &&
      (() => {
        try {
          return outgoing.getPlayerState() === 1;
        } catch {
          return false;
        }
      })();

    // True overlapping crossfade when a song is already playing & effectiveBlend > 0
    if (outgoingPlaying && incoming && outgoing && effectiveBlend > 0) {
      this.isCrossfading = true;
      this.notifiedOutroForVideoId = null;

      try {
        incoming.unMute();
        incoming.setVolume(0);
        incoming.loadVideoById({ videoId, startSeconds: 0 });
        incoming.playVideo();
      } catch {}

      await this.waitForPlaying(incoming, 2400);
      if (token !== this.crossfadeToken) return;

      // Switch logical active deck to incoming while BOTH decks overlap & mix!
      this.activeDeck = incomingWhich;
      this.activeVideoId = videoId;
      this.emitSnapshot();

      const durationMs = Math.max(1500, Math.min(10_000, effectiveBlend * 1000));
      const steps = Math.max(12, Math.round(durationMs / 65));
      const stepMs = durationMs / steps;

      for (let i = 1; i <= steps; i++) {
        if (token !== this.crossfadeToken) {
          this.isCrossfading = false;
          return;
        }
        const t = i / steps;
        const effectiveTarget = this.targetVolume * this.duckMultiplier;
        // Equal-power cosine/sine curve keeps perceived loudness smooth across the blend!
        const outVol = Math.round(effectiveTarget * Math.cos(t * (Math.PI / 2)));
        const inVol = Math.round(effectiveTarget * Math.sin(t * (Math.PI / 2)));
        try {
          outgoing.setVolume(Math.max(0, Math.min(100, outVol)));
          incoming.setVolume(Math.max(0, Math.min(100, inVol)));
        } catch {}
        await new Promise((r) => setTimeout(r, stepMs));
      }

      try {
        outgoing.pauseVideo();
        outgoing.setVolume(this.targetVolume);
        incoming.setVolume(
          Math.round(this.targetVolume * this.duckMultiplier)
        );
      } catch {}

      this.isCrossfading = false;
      this.emitSnapshot();
      return;
    }

    // Direct instant start on active deck (synchronous inside user tap on iOS!)
    this.isCrossfading = false;
    this.notifiedOutroForVideoId = null;
    this.activeDeck = outgoingWhich;
    this.activeVideoId = videoId;
    try {
      incoming?.pauseVideo();
    } catch {}

    if (outgoing) {
      if (this.isIOS && !this.iosUnlocked) {
        this.setInteractiveOverlay(true);
      }
      try {
        outgoing.unMute();
        outgoing.setVolume(Math.round(this.targetVolume * this.duckMultiplier));
        outgoing.loadVideoById({ videoId, startSeconds: 0 });
        outgoing.playVideo();
      } catch {}
      this.armIOSUnlockWatchdog(outgoing);
    }
    this.emitSnapshot();
  }

  public pause(): void {
    this.crossfadeToken++;
    this.isCrossfading = false;
    if (this.iosUnlockWatchdog) {
      clearTimeout(this.iosUnlockWatchdog);
      this.iosUnlockWatchdog = null;
    }
    try {
      this.deckA?.pauseVideo();
      this.deckB?.pauseVideo();
    } catch {}
    this.emitSnapshot();
  }

  public resume(): void {
    const p = this.getDeck(this.activeDeck);
    if (!p) return;
    try {
      p.unMute();
      p.setVolume(Math.round(this.targetVolume * this.duckMultiplier));
      p.playVideo();
    } catch {}
    this.armIOSUnlockWatchdog(p);
    this.emitSnapshot();
  }

  public seekTo(ms: number): void {
    const p = this.getDeck(this.activeDeck);
    if (!p) return;
    try {
      p.seekTo(Math.max(0, ms / 1000), true);
    } catch {}
    this.emitSnapshot();
  }

  public setVolume(pct: number): void {
    this.targetVolume = Math.max(0, Math.min(100, Math.round(pct)));
    const p = this.getDeck(this.activeDeck);
    if (p && !this.isCrossfading) {
      try {
        p.setVolume(Math.round(this.targetVolume * this.duckMultiplier));
      } catch {}
    }
  }

  /**
   * Smooth FM-radio style volume ducking while the user speaks or DEVON responds.
   * Never cuts off the music — smoothly lowers to ~16% and swells right back up!
   */
  public async setVoiceDucking(duck: boolean): Promise<void> {
    if (this.ducked === duck) return;
    this.ducked = duck;
    const token = ++this.duckToken;
    const fromMult = this.duckMultiplier;
    const toMult = duck ? 0.16 : 1.0;
    const durationMs = duck ? 220 : 520;
    const steps = duck ? 6 : 12;
    const stepMs = durationMs / steps;

    for (let i = 1; i <= steps; i++) {
      if (token !== this.duckToken) return;
      const t = i / steps;
      const eased = 0.5 * (1 - Math.cos(Math.PI * t));
      this.duckMultiplier = fromMult + (toMult - fromMult) * eased;
      const p = this.getDeck(this.activeDeck);
      if (p && !this.isCrossfading) {
        try {
          p.setVolume(Math.round(this.targetVolume * this.duckMultiplier));
        } catch {}
      }
      await new Promise((r) => setTimeout(r, stepMs));
    }
    this.duckMultiplier = toMult;
  }

  public destroy(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
    try {
      this.deckA?.destroy();
      this.deckB?.destroy();
    } catch {}
    this.container?.remove();
    this.container = null;
    this.deckA = null;
    this.deckB = null;
    this.readyA = false;
    this.readyB = false;
  }
}

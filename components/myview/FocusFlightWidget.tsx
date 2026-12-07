"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TaskItem } from "@/types/taskit";
import {
  ArrowLeftRight,
  Check,
  Pause,
  Plane,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

export interface FocusFlightWidgetProps {
  pinnedTask: TaskItem | null;
  initialObjective?: string;
  onClearPinnedTask: () => void;
  onCompletePinnedTask: (task: TaskItem) => void;
  onSaveObjective?: (objective: string) => void;
  onShowToast: (msg: string) => void;
  onTimerSnapshotEvent?: (state: {
    remainingSeconds: number;
    totalSeconds: number;
    reason: "pause" | "complete" | "break";
  }) => void;
}

interface Airport {
  code: string;
  city: string;
  lat: number;
  lon: number;
}

interface FlightPreset {
  minutes: number;
  label: string;
  origin: string;
  destination: string;
}

interface FlightLogData {
  totalFlights: number;
  totalMinutes: number;
  lastRoute?: string;
}

const STORAGE_KEY = "kite_focus_flight_log_v1";

const AIRPORTS: Airport[] = [
  { code: "JFK", city: "New York", lat: 40.6413, lon: -73.7781 },
  { code: "BOS", city: "Boston", lat: 42.3656, lon: -71.0096 },
  { code: "DCA", city: "Washington", lat: 38.8512, lon: -77.0402 },
  { code: "ORD", city: "Chicago", lat: 41.9742, lon: -87.9073 },
  { code: "ATL", city: "Atlanta", lat: 33.6407, lon: -84.4277 },
  { code: "MIA", city: "Miami", lat: 25.7959, lon: -80.287 },
  { code: "DFW", city: "Dallas", lat: 32.8998, lon: -97.0403 },
  { code: "DEN", city: "Denver", lat: 39.8561, lon: -104.6737 },
  { code: "SFO", city: "San Francisco", lat: 37.6213, lon: -122.379 },
  { code: "LAX", city: "Los Angeles", lat: 33.9416, lon: -118.4085 },
  { code: "SEA", city: "Seattle", lat: 47.4502, lon: -122.3088 },
  { code: "YYZ", city: "Toronto", lat: 43.6777, lon: -79.6248 },
  { code: "LHR", city: "London", lat: 51.47, lon: -0.4543 },
  { code: "CDG", city: "Paris", lat: 49.0097, lon: 2.5479 },
  { code: "HND", city: "Tokyo", lat: 35.5494, lon: 139.7798 },
  { code: "ICN", city: "Seoul", lat: 37.4602, lon: 126.4407 },
];

const DURATION_PRESETS: FlightPreset[] = [
  { minutes: 25, label: "25m", origin: "JFK", destination: "BOS" },
  { minutes: 45, label: "45m", origin: "LAX", destination: "SFO" },
  { minutes: 60, label: "60m", origin: "SFO", destination: "SEA" },
  { minutes: 90, label: "90m", origin: "JFK", destination: "ORD" },
];

// Minimal monochrome world landmass silhouettes in equirectangular coordinates (x: lon + 180 [0..360], y: 90 - lat [0..180])
const WORLD_SILHOUETTES: string[] = [
  // North America
  "M 18 24 L 48 20 L 76 24 L 98 30 L 116 38 L 122 46 L 110 54 L 103 61 L 98 68 L 86 73 L 80 78 L 72 72 L 62 63 L 55 54 L 56 45 L 44 37 L 26 34 Z",
  // Greenland
  "M 124 14 L 144 12 L 152 20 L 138 28 L 126 24 Z",
  // South America
  "M 96 82 L 112 84 L 128 96 L 124 114 L 114 132 L 106 146 L 100 138 L 98 116 L 92 98 Z",
  // UK & Ireland
  "M 172 34 L 179 33 L 181 39 L 174 40 Z",
  // Europe
  "M 175 42 L 186 34 L 202 24 L 218 26 L 224 38 L 214 48 L 202 52 L 190 53 L 178 50 Z",
  // Africa
  "M 164 58 L 188 56 L 212 62 L 228 76 L 222 98 L 210 122 L 198 126 L 190 106 L 176 88 L 162 74 Z",
  // Asia
  "M 224 26 L 262 22 L 304 26 L 332 34 L 324 48 L 312 60 L 296 72 L 278 74 L 258 68 L 242 62 L 228 52 Z",
  // Japan
  "M 316 48 L 323 46 L 325 55 L 318 58 Z",
  // Australia
  "M 294 112 L 322 110 L 334 122 L 328 134 L 304 134 L 292 124 Z",
];

function findAirport(code: string): Airport {
  for (let i = 0; i < AIRPORTS.length; i++) {
    if (AIRPORTS[i].code === code) return AIRPORTS[i];
  }
  return AIRPORTS[0];
}

function haversineMiles(a: Airport, b: Airport): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.8; // Earth radius in miles
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.max(15, Math.round(R * c));
}

function formatMMSS(totalSeconds: number): string {
  const clean = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clean / 60);
  const secs = clean % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function readFlightLog(): FlightLogData {
  if (typeof window === "undefined") {
    return { totalFlights: 0, totalMinutes: 0 };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { totalFlights: 0, totalMinutes: 0 };
    const parsed = JSON.parse(raw) as Partial<FlightLogData>;
    return {
      totalFlights: Number(parsed.totalFlights) || 0,
      totalMinutes: Number(parsed.totalMinutes) || 0,
      lastRoute: parsed.lastRoute,
    };
  } catch {
    return { totalFlights: 0, totalMinutes: 0 };
  }
}

function recordCompletedFlight(
  origin: string,
  destination: string,
  minutes: number
): FlightLogData {
  const current = readFlightLog();
  const updated: FlightLogData = {
    totalFlights: current.totalFlights + 1,
    totalMinutes: current.totalMinutes + Math.max(1, Math.round(minutes)),
    lastRoute: `${origin} → ${destination}`,
  };
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // ignore storage quota failures
    }
  }
  return updated;
}

// Gentle dual-tone cabin chime upon landing
function playCabinLandingChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const tones = [
      { freq: 587.33, start: 0 }, // D5
      { freq: 440.0, start: 0.34 }, // A4
    ];
    tones.forEach((t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(t.freq, ctx.currentTime + t.start);
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + t.start);
      gain.gain.exponentialRampToValueAtTime(
        0.09,
        ctx.currentTime + t.start + 0.025
      );
      gain.gain.exponentialRampToValueAtTime(
        0.0001,
        ctx.currentTime + t.start + 0.9
      );
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + t.start);
      osc.stop(ctx.currentTime + t.start + 0.95);
    });
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1800);
  } catch {
    // ignore Web Audio failures
  }
}

type FlightPhase = "preflight" | "airborne" | "landed";

export const FocusFlightWidget: React.FC<FocusFlightWidgetProps> = React.memo(
  ({
    pinnedTask,
    initialObjective = "",
    onClearPinnedTask,
    onCompletePinnedTask,
    onSaveObjective,
    onShowToast,
    onTimerSnapshotEvent,
  }) => {
    const [phase, setPhase] = useState<FlightPhase>("preflight");
    const [originCode, setOriginCode] = useState<string>("JFK");
    const [destCode, setDestCode] = useState<string>("BOS");
    const [durationMinutes, setDurationMinutes] = useState<number>(25);
    const [isCustomDuration, setIsCustomDuration] = useState<boolean>(false);
    const [customInput, setCustomInput] = useState<string>("35");

    const [totalSeconds, setTotalSeconds] = useState<number>(25 * 60);
    const [remainingSeconds, setRemainingSeconds] = useState<number>(25 * 60);
    const [isPaused, setIsPaused] = useState<boolean>(false);
    const [objective, setObjective] = useState<string>(initialObjective);
    const [cabinAudioOn, setCabinAudioOn] = useState<boolean>(false);
    const [flightLog, setFlightLog] = useState<FlightLogData>({
      totalFlights: 0,
      totalMinutes: 0,
    });

    // Web Audio cabin noise node refs
    const audioCtxRef = useRef<AudioContext | null>(null);
    const cabinGainRef = useRef<GainNode | null>(null);
    const cabinSourceRef = useRef<AudioBufferSourceNode | null>(null);

    const onTimerSnapshotEventRef = useRef(onTimerSnapshotEvent);
    onTimerSnapshotEventRef.current = onTimerSnapshotEvent;
    const landedLoggedRef = useRef<boolean>(false);

    useEffect(() => {
      setFlightLog(readFlightLog());
    }, []);

    useEffect(() => {
      if (pinnedTask) {
        setObjective(pinnedTask.title);
      } else if (initialObjective) {
        setObjective(initialObjective);
      }
    }, [pinnedTask, initialObjective]);

    // Synthesized low-volume aircraft cabin brown/white noise via Web Audio API
    const stopCabinNoise = useCallback(() => {
      const ctx = audioCtxRef.current;
      const gain = cabinGainRef.current;
      const src = cabinSourceRef.current;
      if (ctx && gain) {
        try {
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setValueAtTime(gain.gain.value, ctx.currentTime);
          gain.gain.linearRampToValueAtTime(0.0001, ctx.currentTime + 0.25);
        } catch {
          // ignore
        }
      }
      window.setTimeout(() => {
        try {
          src?.stop();
        } catch {
          // ignore
        }
        try {
          void ctx?.close().catch(() => {});
        } catch {
          // ignore
        }
      }, 280);
      audioCtxRef.current = null;
      cabinGainRef.current = null;
      cabinSourceRef.current = null;
    }, []);

    const startCabinNoise = useCallback(() => {
      if (typeof window === "undefined") return;
      stopCabinNoise();
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const sampleRate = ctx.sampleRate;
        const bufferLength = sampleRate * 3;
        const buffer = ctx.createBuffer(1, bufferLength, sampleRate);
        const channel = buffer.getChannelData(0);

        // Integrated brown-ish cabin rumble mixed with soft air hiss
        let lastOut = 0;
        for (let i = 0; i < bufferLength; i++) {
          const white = Math.random() * 2 - 1;
          lastOut = (lastOut + 0.025 * white) / 1.025;
          channel[i] = lastOut * 2.6 + white * 0.06;
        }

        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;

        const lowpass = ctx.createBiquadFilter();
        lowpass.type = "lowpass";
        lowpass.frequency.setValueAtTime(340, ctx.currentTime);

        const highpass = ctx.createBiquadFilter();
        highpass.type = "highpass";
        highpass.frequency.setValueAtTime(55, ctx.currentTime);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, ctx.currentTime);
        gain.gain.linearRampToValueAtTime(0.055, ctx.currentTime + 0.45);

        source.connect(highpass);
        highpass.connect(lowpass);
        lowpass.connect(gain);
        gain.connect(ctx.destination);
        source.start();

        audioCtxRef.current = ctx;
        cabinGainRef.current = gain;
        cabinSourceRef.current = source;
      } catch {
        setCabinAudioOn(false);
      }
    }, [stopCabinNoise]);

    const toggleCabinAudio = useCallback(() => {
      setCabinAudioOn((prev) => {
        const next = !prev;
        if (next) {
          startCabinNoise();
        } else {
          stopCabinNoise();
        }
        return next;
      });
    }, [startCabinNoise, stopCabinNoise]);

    useEffect(() => {
      return () => {
        stopCabinNoise();
      };
    }, [stopCabinNoise]);

    const origin = useMemo(() => findAirport(originCode), [originCode]);
    const destination = useMemo(() => findAirport(destCode), [destCode]);
    const totalDistanceMiles = useMemo(
      () =>
        origin.code === destination.code ? 0 : haversineMiles(origin, destination),
      [origin, destination]
    );

    // Tick flight countdown when airborne and not on hold
    useEffect(() => {
      if (phase !== "airborne" || isPaused) return;
      const id = window.setInterval(() => {
        setRemainingSeconds((prev) => {
          if (prev <= 1) {
            setPhase("landed");
            if (!landedLoggedRef.current) {
              landedLoggedRef.current = true;
              playCabinLandingChime();
              const mins = Math.max(1, Math.round(totalSeconds / 60));
              const updated = recordCompletedFlight(
                origin.code,
                destination.code,
                mins
              );
              setFlightLog(updated);
              onShowToast(
                `Landed in ${destination.city} (${origin.code} → ${destination.code}) · ${mins}m logged`
              );
              onTimerSnapshotEventRef.current?.({
                remainingSeconds: 0,
                totalSeconds,
                reason: "complete",
              });
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => window.clearInterval(id);
    }, [
      phase,
      isPaused,
      totalSeconds,
      origin.code,
      destination.code,
      destination.city,
      onShowToast,
    ]);

    const handleSelectPreset = (preset: FlightPreset) => {
      setIsCustomDuration(false);
      setDurationMinutes(preset.minutes);
      setOriginCode(preset.origin);
      setDestCode(preset.destination);
      setTotalSeconds(preset.minutes * 60);
      setRemainingSeconds(preset.minutes * 60);
    };

    const handleCustomMinutesChange = (val: string) => {
      setCustomInput(val);
      const parsed = Math.max(1, Math.min(240, parseInt(val, 10) || 25));
      setDurationMinutes(parsed);
      setTotalSeconds(parsed * 60);
      setRemainingSeconds(parsed * 60);
    };

    const handleSwapAirports = () => {
      setOriginCode(destCode);
      setDestCode(originCode);
    };

    const handleTakeOff = () => {
      if (originCode === destCode) {
        onShowToast("Select different origin and destination airports");
        return;
      }
      const mins = isCustomDuration
        ? Math.max(1, Math.min(240, parseInt(customInput, 10) || 25))
        : durationMinutes;
      const secs = mins * 60;
      landedLoggedRef.current = false;
      setDurationMinutes(mins);
      setTotalSeconds(secs);
      setRemainingSeconds(secs);
      setIsPaused(false);
      setPhase("airborne");
      if (objective.trim()) {
        onSaveObjective?.(objective.trim());
      }
    };

    const handleToggleHold = () => {
      setIsPaused((prev) => {
        const next = !prev;
        if (next) {
          onTimerSnapshotEvent?.({
            remainingSeconds,
            totalSeconds,
            reason: "pause",
          });
        }
        return next;
      });
    };

    const handleAbort = () => {
      setIsPaused(false);
      setPhase("preflight");
      setRemainingSeconds(durationMinutes * 60);
      setTotalSeconds(durationMinutes * 60);
    };

    const progress =
      phase === "preflight"
        ? 0
        : phase === "landed"
        ? 1
        : totalSeconds > 0
        ? Math.min(1, Math.max(0, 1 - remainingSeconds / totalSeconds))
        : 0;

    const distanceRemaining = Math.max(
      0,
      Math.round(totalDistanceMiles * (1 - progress))
    );

    const etaFormatted = useMemo(() => {
      const arrival = new Date(Date.now() + remainingSeconds * 1000);
      return arrival.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
    }, [remainingSeconds]);

    // Radar map projection & dynamic framing viewBox
    const radarGeometry = useMemo(() => {
      const p1 = { x: origin.lon + 180, y: 90 - origin.lat };
      const p2 = { x: destination.lon + 180, y: 90 - destination.lat };

      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const span = Math.max(12, Math.hypot(dx, dy));

      // Quadratic arc control point lifted poleward for great-circle curvature
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const lift = Math.min(22, Math.max(2.2, span * 0.2));
      const norm = Math.hypot(dx, dy) || 1;
      // Always arch upward visually (-y in SVG)
      const perpX = (-dy / norm) * lift * 0.35 * (dx >= 0 ? 1 : -1);
      const ctrl = {
        x: midX + perpX,
        y: Math.max(6, midY - lift),
      };

      // ViewBox framed around origin, destination, and arc apex with 3.1:1 aspect ratio
      const minX = Math.min(p1.x, p2.x, ctrl.x);
      const maxX = Math.max(p1.x, p2.x, ctrl.x);
      const minY = Math.min(p1.y, p2.y, ctrl.y);
      const maxY = Math.max(p1.y, p2.y, ctrl.y);

      const aspect = 3.1;
      const rawW = Math.max(18, (maxX - minX) * 1.75);
      const rawH = Math.max(7, (maxY - minY) * 2.05);
      const vw = Math.max(rawW, rawH * aspect);
      const vh = vw / aspect;
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      const vx = Math.max(0, Math.min(360 - vw, cx - vw / 2));
      const vy = Math.max(0, Math.min(180 - vh, cy - vh / 2));

      // Evaluate quadratic Bezier at t = progress for aircraft position + heading
      const t = progress;
      const omt = 1 - t;
      const planeX = omt * omt * p1.x + 2 * omt * t * ctrl.x + t * t * p2.x;
      const planeY = omt * omt * p1.y + 2 * omt * t * ctrl.y + t * t * p2.y;

      const tanX = 2 * omt * (ctrl.x - p1.x) + 2 * t * (p2.x - ctrl.x);
      const tanY = 2 * omt * (ctrl.y - p1.y) + 2 * t * (p2.y - ctrl.y);
      const angleDeg = (Math.atan2(tanY, tanX) * 180) / Math.PI;

      // De Casteljau split at t so flown path is an exact quadratic segment from p1 -> plane
      const splitCtrlX = omt * p1.x + t * ctrl.x;
      const splitCtrlY = omt * p1.y + t * ctrl.y;

      // Scale marker radius proportionally to viewBox height so markers look crisp at any zoom
      const unit = vh / 120;

      return {
        p1,
        p2,
        ctrl,
        viewBox: `${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}`,
        fullArcPath: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)} Q ${ctrl.x.toFixed(
          2
        )} ${ctrl.y.toFixed(2)} ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
        flownArcPath: `M ${p1.x.toFixed(2)} ${p1.y.toFixed(
          2
        )} Q ${splitCtrlX.toFixed(2)} ${splitCtrlY.toFixed(
          2
        )} ${planeX.toFixed(2)} ${planeY.toFixed(2)}`,
        planeX,
        planeY,
        angleDeg,
        unit,
        vx,
        vy,
        vw,
        vh,
      };
    }, [origin, destination, progress]);

    const hoursFlownLabel =
      flightLog.totalMinutes >= 60
        ? `${(flightLog.totalMinutes / 60).toFixed(1)}h`
        : `${flightLog.totalMinutes}m`;

    return (
      <div className="flex flex-col justify-between gap-4 w-full h-full">
        {/* Top Bar: Flight Route Indicator + Log Stats + Cabin Noise Toggle */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-medium tracking-tight text-zinc-400">
              focus flight
            </span>
            <span className="text-zinc-700">·</span>
            <span className="font-mono text-xs text-zinc-200 tracking-wider">
              {origin.code} <span className="text-zinc-600">──✈──</span>{" "}
              {destination.code}
            </span>
            {phase === "airborne" && (
              <span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-400">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    isPaused ? "bg-zinc-500" : "bg-white animate-pulse"
                  }`}
                />
                {isPaused ? "HOLD" : "CRZ"}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline font-mono text-[11px] text-zinc-500">
              {flightLog.totalFlights}{" "}
              {flightLog.totalFlights === 1 ? "flight" : "flights"} ·{" "}
              {hoursFlownLabel}
            </span>

            <button
              type="button"
              onClick={toggleCabinAudio}
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] transition-colors ${
                cabinAudioOn
                  ? "border-white/25 bg-white/10 text-white"
                  : "border-white/[0.08] bg-transparent text-zinc-500 hover:text-zinc-200 hover:border-white/15"
              }`}
              title={
                cabinAudioOn
                  ? "Mute ambient cabin noise"
                  : "Enable subtle ambient cabin noise"
              }
              aria-label="Toggle ambient cabin audio"
            >
              {cabinAudioOn ? (
                <Volume2 className="w-3 h-3" />
              ) : (
                <VolumeX className="w-3 h-3" />
              )}
              <span className="hidden md:inline">Cabin</span>
            </button>
          </div>
        </div>

        {/* Minimalist Black & White Flight Radar Map */}
        <div className="relative w-full overflow-hidden rounded-xl border border-white/[0.07] bg-zinc-950/90">
          <svg
            viewBox={radarGeometry.viewBox}
            className="w-full h-[136px] sm:h-[148px] block select-none"
            aria-label={`Flight radar from ${origin.city} to ${destination.city}`}
          >
            {/* Subtle monochrome graticule radar lines */}
            {[30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map((lonX) => (
              <line
                key={`lon-${lonX}`}
                x1={lonX}
                y1={0}
                x2={lonX}
                y2={180}
                stroke="rgba(255,255,255,0.035)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}
            {[30, 60, 90, 120, 150].map((latY) => (
              <line
                key={`lat-${latY}`}
                x1={0}
                y1={latY}
                x2={360}
                y2={latY}
                stroke="rgba(255,255,255,0.035)"
                strokeWidth="1"
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {/* Monochrome Continental Silhouettes */}
            {WORLD_SILHOUETTES.map((d, idx) => (
              <path
                key={idx}
                d={d}
                fill="rgba(255,255,255,0.035)"
                stroke="rgba(255,255,255,0.09)"
                strokeWidth="1"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {/* Planned Thin Flight Arc */}
            <path
              d={radarGeometry.fullArcPath}
              fill="none"
              stroke="rgba(255,255,255,0.22)"
              strokeWidth="1.25"
              strokeDasharray="3 3"
              vectorEffect="non-scaling-stroke"
            />

            {/* Flown Solid Flight Arc */}
            {progress > 0 && (
              <path
                d={radarGeometry.flownArcPath}
                fill="none"
                stroke="rgba(255,255,255,0.9)"
                strokeWidth="1.5"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            )}

            {/* Origin & Destination Airport Nodes */}
            <circle
              cx={radarGeometry.p1.x}
              cy={radarGeometry.p1.y}
              r={radarGeometry.unit * 2.6}
              fill="#09090b"
              stroke="rgba(255,255,255,0.85)"
              strokeWidth="1.4"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={radarGeometry.p2.x}
              cy={radarGeometry.p2.y}
              r={radarGeometry.unit * 2.6}
              fill={phase === "landed" ? "#ffffff" : "#09090b"}
              stroke="rgba(255,255,255,0.85)"
              strokeWidth="1.4"
              vectorEffect="non-scaling-stroke"
            />

            {/* Airport Labels */}
            <text
              x={radarGeometry.p1.x}
              y={radarGeometry.p1.y + radarGeometry.unit * 10}
              textAnchor="middle"
              fill="rgba(255,255,255,0.72)"
              fontSize={radarGeometry.unit * 7.5}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fontWeight="600"
            >
              {origin.code}
            </text>
            <text
              x={radarGeometry.p2.x}
              y={radarGeometry.p2.y + radarGeometry.unit * 10}
              textAnchor="middle"
              fill="rgba(255,255,255,0.72)"
              fontSize={radarGeometry.unit * 7.5}
              fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
              fontWeight="600"
            >
              {destination.code}
            </text>

            {/* Real-Time Aircraft Marker Along Arc */}
            {origin.code !== destination.code && (
              <g
                transform={`translate(${radarGeometry.planeX.toFixed(
                  3
                )}, ${radarGeometry.planeY.toFixed(
                  3
                )}) rotate(${radarGeometry.angleDeg.toFixed(2)}) scale(${(
                  radarGeometry.unit * 1.15
                ).toFixed(4)})`}
              >
                {phase === "airborne" && !isPaused && (
                  <circle
                    cx="0"
                    cy="0"
                    r="7"
                    fill="none"
                    stroke="rgba(255,255,255,0.22)"
                    strokeWidth="0.7"
                  />
                )}
                {/* Crisp top-down aircraft silhouette pointing +X */}
                <path
                  d="M 5.5 0 L 1.6 -1.1 L -1.2 -5.2 L -2.6 -5.2 L -1.1 -1.1 L -4.2 -0.9 L -5.4 -2.6 L -6.3 -2.6 L -5.5 0 L -6.3 2.6 L -5.4 2.6 L -4.2 0.9 L -1.1 1.1 L -2.6 5.2 L -1.2 5.2 L 1.6 1.1 Z"
                  fill="#ffffff"
                />
              </g>
            )}
          </svg>

          {/* Subtle Corner Overlay Coordinates */}
          <div className="pointer-events-none absolute top-2 left-3 right-3 flex items-center justify-between font-mono text-[10px] text-zinc-500">
            <span>
              {origin.city} → {destination.city}
            </span>
            <span>{totalDistanceMiles.toLocaleString()} mi</span>
          </div>
        </div>

        {/* STATE 1: PRE-FLIGHT PICKER */}
        {phase === "preflight" && (
          <div className="flex flex-col gap-3">
            {/* Duration Presets + Custom */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-zinc-950/60 p-0.5">
                {DURATION_PRESETS.map((p) => {
                  const active = !isCustomDuration && durationMinutes === p.minutes;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => handleSelectPreset(p)}
                      className={`rounded-md px-2.5 py-1 font-mono text-xs transition-colors ${
                        active
                          ? "bg-white text-zinc-950 font-semibold"
                          : "text-zinc-400 hover:text-white"
                      }`}
                    >
                      {p.label}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomDuration(true);
                    handleCustomMinutesChange(customInput);
                  }}
                  className={`rounded-md px-2.5 py-1 font-mono text-xs transition-colors ${
                    isCustomDuration
                      ? "bg-white text-zinc-950 font-semibold"
                      : "text-zinc-400 hover:text-white"
                  }`}
                >
                  Custom
                </button>
              </div>

              {isCustomDuration && (
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950/60 px-2.5 py-1">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={customInput}
                    onChange={(e) => handleCustomMinutesChange(e.target.value)}
                    className="w-11 bg-transparent font-mono text-xs text-white text-right focus:outline-none"
                    aria-label="Custom focus minutes"
                  />
                  <span className="font-mono text-[11px] text-zinc-500">min</span>
                </div>
              )}

              {/* Origin & Destination City Selectors */}
              <div className="flex items-center gap-1.5 flex-1 sm:flex-initial justify-end">
                <select
                  value={originCode}
                  onChange={(e) => setOriginCode(e.target.value)}
                  aria-label="Origin city"
                  className="rounded-lg border border-white/[0.08] bg-zinc-950/70 px-2 py-1 font-mono text-xs text-zinc-200 focus:border-white/25 focus:outline-none"
                >
                  {AIRPORTS.map((a) => (
                    <option key={a.code} value={a.code} className="bg-zinc-950">
                      {a.code} · {a.city}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={handleSwapAirports}
                  className="rounded-md p-1 text-zinc-500 hover:text-white transition-colors"
                  title="Swap origin and destination"
                  aria-label="Swap airports"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                </button>

                <select
                  value={destCode}
                  onChange={(e) => setDestCode(e.target.value)}
                  aria-label="Destination city"
                  className="rounded-lg border border-white/[0.08] bg-zinc-950/70 px-2 py-1 font-mono text-xs text-zinc-200 focus:border-white/25 focus:outline-none"
                >
                  {AIRPORTS.map((a) => (
                    <option key={a.code} value={a.code} className="bg-zinc-950">
                      {a.code} · {a.city}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Single-Line Objective + Minimalist Take Off CTA */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex-1 flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950/60 px-3 py-1.5">
                <input
                  type="text"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder="Current objective (optional)..."
                  className="flex-1 min-w-0 bg-transparent text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                />
                {pinnedTask && (
                  <button
                    type="button"
                    onClick={() => {
                      onClearPinnedTask();
                      setObjective("");
                    }}
                    className="text-zinc-500 hover:text-zinc-300"
                    title="Clear linked task"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleTakeOff}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 px-4 py-1.5 text-xs font-semibold transition-colors shrink-0"
              >
                <Plane className="w-3.5 h-3.5" />
                <span>Take Off</span>
              </button>
            </div>
          </div>
        )}

        {/* STATE 2: AIRBORNE TELEMETRY & CONTROLS */}
        {phase === "airborne" && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-end justify-between gap-4">
              {/* Monospace Countdown */}
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                  Time Remaining
                </div>
                <div className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-white tabular-nums leading-none mt-1">
                  {formatMMSS(remainingSeconds)}
                </div>
              </div>

              {/* Minimal Aviation Telemetry */}
              <div className="flex items-center gap-5 font-mono">
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-zinc-500">
                    Dist Rem
                  </div>
                  <div className="text-xs sm:text-sm text-zinc-200 tabular-nums mt-0.5">
                    {distanceRemaining.toLocaleString()} mi
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-zinc-500">
                    ETA
                  </div>
                  <div className="text-xs sm:text-sm text-zinc-200 tabular-nums mt-0.5">
                    {etaFormatted}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] uppercase tracking-widest text-zinc-500">
                    Prog
                  </div>
                  <div className="text-xs sm:text-sm text-zinc-200 tabular-nums mt-0.5">
                    {Math.round(progress * 100)}%
                  </div>
                </div>
              </div>
            </div>

            {/* Single-Line Objective + Low-Profile Hold / Abort Controls */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
              <div className="flex-1 flex items-center gap-1.5 min-w-0">
                <input
                  type="text"
                  value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  onBlur={() => {
                    if (objective.trim()) onSaveObjective?.(objective.trim());
                  }}
                  placeholder="Current objective..."
                  className="flex-1 min-w-0 bg-transparent text-xs text-zinc-300 placeholder:text-zinc-600 focus:outline-none truncate"
                />
                {pinnedTask && (
                  <button
                    type="button"
                    onClick={() => onCompletePinnedTask(pinnedTask)}
                    className="inline-flex items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] hover:bg-white/10 px-2 py-0.5 text-[11px] text-zinc-300 shrink-0 transition-colors"
                    title="Mark linked task complete"
                  >
                    <Check className="w-3 h-3" />
                    <span>Done</span>
                  </button>
                )}
              </div>

              <div className="flex items-center justify-end gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={handleToggleHold}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/10 px-3 py-1 text-xs font-medium text-zinc-200 transition-colors"
                >
                  {isPaused ? (
                    <>
                      <Play className="w-3 h-3 fill-current" />
                      <span>Resume</span>
                    </>
                  ) : (
                    <>
                      <Pause className="w-3 h-3 fill-current" />
                      <span>Hold</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleAbort}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.07] hover:border-white/15 px-2.5 py-1 text-xs text-zinc-500 hover:text-zinc-200 transition-colors"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Abort</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* STATE 3: POST-FLIGHT LANDED SUMMARY */}
        {phase === "landed" && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-white">
                  Landed · {origin.code} → {destination.code}
                </span>
                <span className="font-mono text-xs text-zinc-400">
                  +{Math.max(1, Math.round(totalSeconds / 60))}m
                </span>
              </div>
              <p className="text-xs text-zinc-500 truncate">
                {objective.trim()
                  ? `${objective.trim()} · `
                  : ""}
                Log: {flightLog.totalFlights}{" "}
                {flightLog.totalFlights === 1 ? "flight" : "flights"} (
                {hoursFlownLabel} total)
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pinnedTask && (
                <button
                  type="button"
                  onClick={() => onCompletePinnedTask(pinnedTask)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/12 px-3 py-1.5 text-xs font-medium text-white transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Complete Task</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setOriginCode(destCode);
                  setDestCode(originCode);
                  setPhase("preflight");
                  setRemainingSeconds(durationMinutes * 60);
                }}
                className="rounded-lg border border-white/[0.08] hover:border-white/20 px-3 py-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
              >
                Return Leg
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhase("preflight");
                  setRemainingSeconds(durationMinutes * 60);
                }}
                className="rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 px-3.5 py-1.5 text-xs font-semibold transition-colors"
              >
                New Flight
              </button>
            </div>
          </div>
        )}
      </div>
    );
  }
);

FocusFlightWidget.displayName = "FocusFlightWidget";

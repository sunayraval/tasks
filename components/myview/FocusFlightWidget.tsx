"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TaskItem } from "@/types/taskit";
import {
  ArrowLeftRight,
  Check,
  Compass,
  Minus,
  Pause,
  Plane,
  Play,
  Plus,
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

interface LatLon {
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
const TILE_SIZE = 256;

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

function findAirport(code: string): Airport {
  for (let i = 0; i < AIRPORTS.length; i++) {
    if (AIRPORTS[i].code === code) return AIRPORTS[i];
  }
  return AIRPORTS[0];
}

function haversineMiles(a: LatLon, b: LatLon): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.8;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinLat = Math.sin(dLat / 2);
  const sinLon = Math.sin(dLon / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return Math.max(1, Math.round(R * c));
}

// Spherical Great-Circle interpolation for authentic curved Earth flight paths
function interpolateGreatCircle(a: LatLon, b: LatLon, f: number): LatLon {
  const t = Math.max(0, Math.min(1, f));
  if (t <= 0) return { lat: a.lat, lon: a.lon };
  if (t >= 1) return { lat: b.lat, lon: b.lon };

  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;

  const lat1 = toRad(a.lat);
  const lon1 = toRad(a.lon);
  const lat2 = toRad(b.lat);
  const lon2 = toRad(b.lon);

  const sinLat = Math.sin((lat2 - lat1) / 2);
  const sinLon = Math.sin((lon2 - lon1) / 2);
  const h =
    sinLat * sinLat + Math.cos(lat1) * Math.cos(lat2) * sinLon * sinLon;
  const d = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));

  if (d < 1e-7) return { lat: a.lat, lon: a.lon };

  const sinD = Math.sin(d);
  const A = Math.sin((1 - t) * d) / sinD;
  const B = Math.sin(t * d) / sinD;

  const x =
    A * Math.cos(lat1) * Math.cos(lon1) + B * Math.cos(lat2) * Math.cos(lon2);
  const y =
    A * Math.cos(lat1) * Math.sin(lon1) + B * Math.cos(lat2) * Math.sin(lon2);
  const z = A * Math.sin(lat1) + B * Math.sin(lat2);

  return {
    lat: toDeg(Math.atan2(z, Math.hypot(x, y))),
    lon: toDeg(Math.atan2(y, x)),
  };
}

// Compass bearing in degrees [0..360), 0 = North, 90 = East
function computeBearingDeg(a: LatLon, b: LatLon): number {
  if (Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lon - b.lon) < 1e-6) {
    return 0;
  }
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLon = toRad(b.lon - a.lon);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

// Web Mercator slippy-map projection to world pixel coordinates at integer zoom z
function lonToWorldPx(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

function latToWorldPx(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  const mercN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return (0.5 - mercN / (2 * Math.PI)) * TILE_SIZE * Math.pow(2, zoom);
}

function formatCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lon).toFixed(2)}°${ew}`;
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
      { freq: 587.33, start: 0 },
      { freq: 440.0, start: 0.34 },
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

// Individual Slippy Tile using free, keyless ArcGIS World Dark Gray Base + Reference labels
const GpsMapTile: React.FC<{
  z: number;
  tx: number;
  ty: number;
  left: number;
  top: number;
}> = React.memo(({ z, tx, ty, left, top }) => {
  const baseSrc = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/${z}/${ty}/${tx}`;
  const refSrc = `https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/${z}/${ty}/${tx}`;

  return (
    <div
      style={{
        position: "absolute",
        left: `${left}px`,
        top: `${top}px`,
        width: `${TILE_SIZE}px`,
        height: `${TILE_SIZE}px`,
      }}
      className="select-none pointer-events-none"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={baseSrc}
        alt=""
        draggable={false}
        style={{
          position: "absolute",
          inset: 0,
          width: `${TILE_SIZE}px`,
          height: `${TILE_SIZE}px`,
          maxWidth: "none",
          filter: "saturate(0) brightness(1.15) contrast(1.2)",
        }}
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={refSrc}
        alt=""
        draggable={false}
        style={{
          position: "absolute",
          inset: 0,
          width: `${TILE_SIZE}px`,
          height: `${TILE_SIZE}px`,
          maxWidth: "none",
          filter: "saturate(0) brightness(1.25)",
        }}
      />
    </div>
  );
});
GpsMapTile.displayName = "GpsMapTile";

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
    const [remainingMs, setRemainingMs] = useState<number>(25 * 60 * 1000);
    const [isPaused, setIsPaused] = useState<boolean>(false);
    const [objective, setObjective] = useState<string>(initialObjective);
    const [cabinAudioOn, setCabinAudioOn] = useState<boolean>(false);
    const [gpsZoom, setGpsZoom] = useState<number>(9);
    const [trackUp, setTrackUp] = useState<boolean>(true);
    const [flightLog, setFlightLog] = useState<FlightLogData>({
      totalFlights: 0,
      totalMinutes: 0,
    });

    // Wall-clock deadline ref so live GPS glides smoothly at 10fps and never drifts in background tabs
    const flightDeadlineMsRef = useRef<number>(0);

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
        origin.code === destination.code
          ? 0
          : haversineMiles(origin, destination),
      [origin, destination]
    );

    // Smooth 200ms GPS tick so the live map glides continuously under the aircraft
    useEffect(() => {
      if (phase !== "airborne" || isPaused) return;
      const id = window.setInterval(() => {
        const leftMs = Math.max(0, flightDeadlineMsRef.current - Date.now());
        setRemainingMs(leftMs);
        if (leftMs <= 0) {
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
        }
      }, 200);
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
      setRemainingMs(preset.minutes * 60 * 1000);
    };

    const handleCustomMinutesChange = (val: string) => {
      setCustomInput(val);
      const parsed = Math.max(1, Math.min(240, parseInt(val, 10) || 25));
      setDurationMinutes(parsed);
      setTotalSeconds(parsed * 60);
      setRemainingMs(parsed * 60 * 1000);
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
      setRemainingMs(secs * 1000);
      flightDeadlineMsRef.current = Date.now() + secs * 1000;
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
          const leftMs = Math.max(0, flightDeadlineMsRef.current - Date.now());
          setRemainingMs(leftMs);
          onTimerSnapshotEvent?.({
            remainingSeconds: Math.ceil(leftMs / 1000),
            totalSeconds,
            reason: "pause",
          });
        } else {
          flightDeadlineMsRef.current = Date.now() + remainingMs;
        }
        return next;
      });
    };

    const handleAbort = () => {
      setIsPaused(false);
      setPhase("preflight");
      setRemainingMs(durationMinutes * 60 * 1000);
      setTotalSeconds(durationMinutes * 60);
    };

    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const totalMs = totalSeconds * 1000;

    const progress =
      phase === "preflight"
        ? 0
        : phase === "landed"
        ? 1
        : totalMs > 0
        ? Math.min(1, Math.max(0, 1 - remainingMs / totalMs))
        : 0;

    // Live GPS aircraft position & forward azimuth heading along the Great-Circle route
    const currentPos = useMemo(
      () => interpolateGreatCircle(origin, destination, progress),
      [origin, destination, progress]
    );

    const lookAheadPos = useMemo(() => {
      const nextT = Math.min(1, progress + 0.015);
      if (nextT <= progress && progress > 0) {
        const prevPos = interpolateGreatCircle(
          origin,
          destination,
          Math.max(0, progress - 0.015)
        );
        return { from: prevPos, to: currentPos };
      }
      return {
        from: currentPos,
        to: interpolateGreatCircle(origin, destination, nextT),
      };
    }, [origin, destination, progress, currentPos]);

    const headingDeg = useMemo(
      () => computeBearingDeg(lookAheadPos.from, lookAheadPos.to),
      [lookAheadPos]
    );

    const distanceRemaining = Math.max(
      0,
      Math.round(totalDistanceMiles * (1 - progress))
    );

    // Simulated realistic aviation groundspeed (knots) & flight level for cockpit GPS HUD
    const { groundSpeedKts, altitudeFt } = useMemo(() => {
      if (phase !== "airborne") return { groundSpeedKts: 0, altitudeFt: 0 };
      if (isPaused) return { groundSpeedKts: 240, altitudeFt: 18000 };
      const hours = Math.max(0.15, totalSeconds / 3600);
      const cruiseMph = Math.min(560, Math.max(290, totalDistanceMiles / hours));
      const kts = Math.round(cruiseMph * 0.868976);
      // Climb first 12%, cruise middle, descend final 15%
      const climbFactor =
        progress < 0.12
          ? progress / 0.12
          : progress > 0.85
          ? (1 - progress) / 0.15
          : 1;
      const peakAlt = totalDistanceMiles > 500 ? 36000 : 24000;
      return {
        groundSpeedKts: kts,
        altitudeFt: Math.max(1500, Math.round((peakAlt * climbFactor) / 100) * 100),
      };
    }, [phase, isPaused, totalSeconds, totalDistanceMiles, progress]);

    const etaFormatted = useMemo(() => {
      const arrival = new Date(Date.now() + remainingSeconds * 1000);
      return arrival.toLocaleTimeString([], {
        hour: "numeric",
        minute: "2-digit",
      });
    }, [remainingSeconds]);

    // Slippy-Map GPS Camera Plane (960x960 internal plane centered on the aircraft so any 360° Track-Up rotation fills edge-to-edge)
    const PLANE_STAGE = 960;
    const STAGE_HALF = PLANE_STAGE / 2;

    const gpsStageData = useMemo(() => {
      const z = gpsZoom;
      const numTiles = Math.pow(2, z);
      const centerWorldX = lonToWorldPx(currentPos.lon, z);
      const centerWorldY = latToWorldPx(currentPos.lat, z);

      const baseTileX = Math.floor(centerWorldX / TILE_SIZE);
      const baseTileY = Math.floor(centerWorldY / TILE_SIZE);

      // Sub-tile pixel offset of the aircraft inside baseTile
      const offsetX = centerWorldX - baseTileX * TILE_SIZE;
      const offsetY = centerWorldY - baseTileY * TILE_SIZE;

      const tiles: Array<{
        key: string;
        tx: number;
        ty: number;
        left: number;
        top: number;
      }> = [];

      // 5x5 tile neighborhood around aircraft covers 1280x1280px seamlessly with stable keys across tile boundaries
      for (let dy = -2; dy <= 2; dy++) {
        const ty = baseTileY + dy;
        if (ty < 0 || ty >= numTiles) continue;
        for (let dx = -2; dx <= 2; dx++) {
          const rawTx = baseTileX + dx;
          const wrappedTx = ((rawTx % numTiles) + numTiles) % numTiles;
          const left = STAGE_HALF - offsetX + dx * TILE_SIZE;
          const top = STAGE_HALF - offsetY + dy * TILE_SIZE;
          tiles.push({
            key: `${z}-${rawTx}-${ty}`,
            tx: wrappedTx,
            ty,
            left,
            top,
          });
        }
      }

      // Project Great-Circle route samples onto stage pixel space relative to the centered aircraft
      const SAMPLES = 48;
      const pastPts: string[] = [];
      const futurePts: string[] = [];

      const toStageXY = (pt: LatLon) => ({
        x: STAGE_HALF + (lonToWorldPx(pt.lon, z) - centerWorldX),
        y: STAGE_HALF + (latToWorldPx(pt.lat, z) - centerWorldY),
      });

      for (let i = 0; i <= SAMPLES; i++) {
        const f = i / SAMPLES;
        const pt = interpolateGreatCircle(origin, destination, f);
        const xy = toStageXY(pt);
        if (f <= progress) {
          pastPts.push(`${xy.x.toFixed(1)},${xy.y.toFixed(1)}`);
        }
        if (f >= progress) {
          futurePts.push(`${xy.x.toFixed(1)},${xy.y.toFixed(1)}`);
        }
      }
      // Ensure exact join at aircraft center (STAGE_HALF, STAGE_HALF)
      pastPts.push(`${STAGE_HALF},${STAGE_HALF}`);
      futurePts.unshift(`${STAGE_HALF},${STAGE_HALF}`);

      const originXY = toStageXY(origin);
      const destXY = toStageXY(destination);

      return {
        tiles,
        pastPolyline: pastPts.join(" "),
        futurePolyline: futurePts.join(" "),
        originXY,
        destXY,
      };
    }, [gpsZoom, currentPos, origin, destination, progress, STAGE_HALF]);

    const hoursFlownLabel =
      flightLog.totalMinutes >= 60
        ? `${(flightLog.totalMinutes / 60).toFixed(1)}h`
        : `${flightLog.totalMinutes}m`;

    const mapRotationDeg = trackUp ? -headingDeg : 0;
    const planeRotationDeg = trackUp ? 0 : headingDeg;

    return (
      <div className="flex flex-col justify-between gap-3.5 w-full h-full">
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
                {isPaused ? "HOLD" : "GPS NAV"}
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

        {/* Live Airplane Cockpit GPS Moving Map */}
        <div className="relative w-full h-[196px] sm:h-[214px] overflow-hidden rounded-xl border border-white/[0.1] bg-[#121215]">
          {/* Rotating Slippy-Tile Map + Great-Circle Vector Layer Centered on Aircraft */}
          <div
            style={{
              position: "absolute",
              left: "50%",
              top: "50%",
              width: `${PLANE_STAGE}px`,
              height: `${PLANE_STAGE}px`,
              marginLeft: `${-STAGE_HALF}px`,
              marginTop: `${-STAGE_HALF}px`,
              transform: `rotate(${mapRotationDeg.toFixed(2)}deg)`,
              transition: "transform 0.35s linear",
              willChange: "transform",
            }}
          >
            {/* Real Live Monochrome Street/Coastline/City Map Tiles */}
            {gpsStageData.tiles.map((t) => (
              <GpsMapTile
                key={t.key}
                z={gpsZoom}
                tx={t.tx}
                ty={t.ty}
                left={t.left}
                top={t.top}
              />
            ))}

            {/* Projected GPS Flight Course Line & Airport Beacons */}
            <svg
              width={PLANE_STAGE}
              height={PLANE_STAGE}
              viewBox={`0 0 ${PLANE_STAGE} ${PLANE_STAGE}`}
              className="absolute inset-0 pointer-events-none"
            >
              {/* Flown Breadcrumb Track */}
              {progress > 0 && (
                <polyline
                  points={gpsStageData.pastPolyline}
                  fill="none"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth="2"
                />
              )}

              {/* Active Forward GPS Course Vector */}
              <polyline
                points={gpsStageData.futurePolyline}
                fill="none"
                stroke="#ffffff"
                strokeWidth="2.2"
                strokeDasharray="6 5"
              />

              {/* Origin Airport Beacon */}
              <g
                transform={`translate(${gpsStageData.originXY.x.toFixed(
                  1
                )}, ${gpsStageData.originXY.y.toFixed(1)})`}
              >
                <circle
                  r="4.5"
                  fill="#09090b"
                  stroke="#ffffff"
                  strokeWidth="1.8"
                />
                <g transform={`rotate(${(-mapRotationDeg).toFixed(2)})`}>
                  <rect
                    x="-16"
                    y="7"
                    width="32"
                    height="13"
                    rx="3"
                    fill="rgba(9,9,11,0.85)"
                    stroke="rgba(255,255,255,0.25)"
                    strokeWidth="0.8"
                  />
                  <text
                    x="0"
                    y="16.5"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontWeight="700"
                  >
                    {origin.code}
                  </text>
                </g>
              </g>

              {/* Destination Airport Beacon */}
              <g
                transform={`translate(${gpsStageData.destXY.x.toFixed(
                  1
                )}, ${gpsStageData.destXY.y.toFixed(1)})`}
              >
                <circle
                  r="5"
                  fill="#ffffff"
                  stroke="#09090b"
                  strokeWidth="1.8"
                />
                <g transform={`rotate(${(-mapRotationDeg).toFixed(2)})`}>
                  <rect
                    x="-16"
                    y="7"
                    width="32"
                    height="13"
                    rx="3"
                    fill="rgba(9,9,11,0.85)"
                    stroke="rgba(255,255,255,0.35)"
                    strokeWidth="0.8"
                  />
                  <text
                    x="0"
                    y="16.5"
                    textAnchor="middle"
                    fill="#ffffff"
                    fontSize="9"
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fontWeight="700"
                  >
                    {destination.code}
                  </text>
                </g>
              </g>
            </svg>
          </div>

          {/* Subtle Vignette + Cockpit GPS Compass Ring & Centered Aircraft */}
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(circle at 50% 50%, transparent 48%, rgba(9,9,11,0.55) 100%)",
            }}
          />

          {/* Centered Cockpit GPS Compass Rose + Live Aircraft Symbol */}
          <svg
            viewBox="-90 -90 180 180"
            className="pointer-events-none absolute left-1/2 top-1/2 w-[164px] h-[164px] -translate-x-1/2 -translate-y-1/2"
          >
            {/* GPS Range Ring */}
            <circle
              cx="0"
              cy="0"
              r="64"
              fill="none"
              stroke="rgba(255,255,255,0.2)"
              strokeWidth="1"
              strokeDasharray="2 4"
            />
            {/* Rotating Compass Ring (rotates with map in Track-Up mode) */}
            <g transform={`rotate(${mapRotationDeg.toFixed(2)})`}>
              {[0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330].map(
                (deg) => (
                  <line
                    key={deg}
                    x1="0"
                    y1="-64"
                    x2="0"
                    y2={deg % 90 === 0 ? "-58" : "-60.5"}
                    stroke={
                      deg === 0
                        ? "rgba(255,255,255,0.85)"
                        : "rgba(255,255,255,0.3)"
                    }
                    strokeWidth={deg % 90 === 0 ? "1.4" : "1"}
                    transform={`rotate(${deg})`}
                  />
                )
              )}
              {[
                { label: "N", x: 0, y: -70 },
                { label: "E", x: 73, y: 3 },
                { label: "S", x: 0, y: 76 },
                { label: "W", x: -73, y: 3 },
              ].map((c) => (
                <text
                  key={c.label}
                  x={c.x}
                  y={c.y}
                  textAnchor="middle"
                  fill={
                    c.label === "N"
                      ? "rgba(255,255,255,0.9)"
                      : "rgba(255,255,255,0.45)"
                  }
                  fontSize="8.5"
                  fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                  fontWeight="700"
                >
                  {c.label}
                </text>
              ))}
            </g>

            {/* Fixed Nose-Up Lubber Triangle at Top of Compass Ring when Track-Up */}
            {trackUp && (
              <polygon
                points="0,-63 -3.5,-69 3.5,-69"
                fill="rgba(255,255,255,0.9)"
              />
            )}

            {/* Aircraft Silhouette Centered Over Live Ground Position (Nose pointing UP at 0deg) */}
            <g transform={`rotate(${planeRotationDeg.toFixed(2)})`}>
              {/* Subtle dark halo for crisp contrast over bright city streets */}
              <path
                d="M 0 -13 L 2.4 -4 L 12 1.5 L 12 4.2 L 2.3 1.4 L 2 8.2 L 5.8 11 L 5.8 12.8 L 0 11.2 L -5.8 12.8 L -5.8 11 L -2 8.2 L -2.3 1.4 L -12 4.2 L -12 1.5 L -2.4 -4 Z"
                fill="#ffffff"
                stroke="#09090b"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </g>
          </svg>

          {/* Top-Left Aviation GPS HUD Tape */}
          <div className="pointer-events-none absolute top-2.5 left-2.5 flex items-center gap-2 rounded-md border border-white/15 bg-zinc-950/85 px-2 py-1 font-mono text-[10px] text-zinc-200">
            <span>
              HDG {String(Math.round(headingDeg)).padStart(3, "0")}°
            </span>
            {phase === "airborne" && (
              <>
                <span className="text-zinc-600">·</span>
                <span>{groundSpeedKts} KT</span>
                <span className="text-zinc-600 hidden sm:inline">·</span>
                <span className="hidden sm:inline">
                  FL{String(Math.round(altitudeFt / 100)).padStart(3, "0")}
                </span>
              </>
            )}
          </div>

          {/* Top-Right Live GPS Coordinates */}
          <div className="pointer-events-none absolute top-2.5 right-2.5 rounded-md border border-white/15 bg-zinc-950/85 px-2 py-1 font-mono text-[10px] text-zinc-300">
            {formatCoord(currentPos.lat, currentPos.lon)}
          </div>

          {/* Bottom-Left Current Location / Route Context */}
          <div className="pointer-events-none absolute bottom-2.5 left-2.5 rounded-md border border-white/10 bg-zinc-950/85 px-2 py-1 font-mono text-[10px] text-zinc-400">
            {phase === "preflight"
              ? `RWY · ${origin.city} (${origin.code})`
              : phase === "landed"
              ? `GATE · ${destination.city} (${destination.code})`
              : `${origin.code} → ${destination.code} · ${distanceRemaining} mi`}
          </div>

          {/* Bottom-Right Interactive GPS Controls: Track-Up / North-Up + Zoom */}
          <div className="absolute bottom-2.5 right-2.5 flex items-center gap-1">
            <button
              type="button"
              onClick={() => setTrackUp((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-zinc-950/90 hover:bg-zinc-900 px-2 py-1 font-mono text-[10px] text-zinc-200 transition-colors"
              title={
                trackUp
                  ? "Cockpit Track-Up GPS (click for North-Up)"
                  : "North-Up Map (click for Cockpit Track-Up)"
              }
            >
              <Compass className="w-3 h-3" />
              <span>{trackUp ? "TRK UP" : "N UP"}</span>
            </button>

            <div className="inline-flex items-center rounded-md border border-white/15 bg-zinc-950/90 overflow-hidden">
              <button
                type="button"
                onClick={() => setGpsZoom((z) => Math.max(5, z - 1))}
                className="p-1 text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
                title="Zoom out GPS"
                aria-label="Zoom out GPS"
              >
                <Minus className="w-3 h-3" />
              </button>
              <span className="px-1.5 font-mono text-[10px] text-zinc-400">
                Z{gpsZoom}
              </span>
              <button
                type="button"
                onClick={() => setGpsZoom((z) => Math.min(12, z + 1))}
                className="p-1 text-zinc-300 hover:text-white hover:bg-white/10 transition-colors"
                title="Zoom in GPS"
                aria-label="Zoom in GPS"
              >
                <Plus className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>

        {/* STATE 1: PRE-FLIGHT PICKER */}
        {phase === "preflight" && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-zinc-950/60 p-0.5">
                {DURATION_PRESETS.map((p) => {
                  const active =
                    !isCustomDuration && durationMinutes === p.minutes;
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
                  <span className="font-mono text-[11px] text-zinc-500">
                    min
                  </span>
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
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                  Time Remaining
                </div>
                <div className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-white tabular-nums leading-none mt-1">
                  {formatMMSS(remainingSeconds)}
                </div>
              </div>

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
                {objective.trim() ? `${objective.trim()} · ` : ""}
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
                  setRemainingMs(durationMinutes * 60 * 1000);
                }}
                className="rounded-lg border border-white/[0.08] hover:border-white/20 px-3 py-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
              >
                Return Leg
              </button>
              <button
                type="button"
                onClick={() => {
                  setPhase("preflight");
                  setRemainingMs(durationMinutes * 60 * 1000);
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

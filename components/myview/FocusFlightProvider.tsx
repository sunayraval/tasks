"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

export interface Airport {
  code: string;
  city: string;
  lat: number;
  lon: number;
}

export interface LatLon {
  lat: number;
  lon: number;
}

export interface FlightPreset {
  minutes: number;
  label: string;
  origin: string;
  destination: string;
}

export interface FlightLogData {
  totalFlights: number;
  totalMinutes: number;
  lastRoute?: string;
}

export type FlightPhase = "preflight" | "airborne" | "landed";

const STORAGE_KEY = "kite_focus_flight_log_v1";
const TILE_SIZE = 256;

export const AIRPORTS: Airport[] = [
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

export const DURATION_PRESETS: FlightPreset[] = [
  { minutes: 25, label: "25m", origin: "JFK", destination: "BOS" },
  { minutes: 45, label: "45m", origin: "LAX", destination: "SFO" },
  { minutes: 60, label: "60m", origin: "SFO", destination: "SEA" },
  { minutes: 90, label: "90m", origin: "JFK", destination: "ORD" },
];

export function findAirport(code: string): Airport {
  for (let i = 0; i < AIRPORTS.length; i++) {
    if (AIRPORTS[i].code === code) return AIRPORTS[i];
  }
  return AIRPORTS[0];
}

export function haversineMiles(a: LatLon, b: LatLon): number {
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

export function interpolateGreatCircle(
  a: LatLon,
  b: LatLon,
  f: number
): LatLon {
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

export function computeBearingDeg(a: LatLon, b: LatLon): number {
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

export function lonToWorldPx(lon: number, zoom: number): number {
  return ((lon + 180) / 360) * TILE_SIZE * Math.pow(2, zoom);
}

export function latToWorldPx(lat: number, zoom: number): number {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  const rad = (clamped * Math.PI) / 180;
  const mercN = Math.log(Math.tan(Math.PI / 4 + rad / 2));
  return (0.5 - mercN / (2 * Math.PI)) * TILE_SIZE * Math.pow(2, zoom);
}

export function formatCoord(lat: number, lon: number): string {
  const ns = lat >= 0 ? "N" : "S";
  const ew = lon >= 0 ? "E" : "W";
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lon).toFixed(2)}°${ew}`;
}

export function formatMMSS(totalSeconds: number): string {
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

// Keyless ArcGIS World Dark Gray Base + Reference labels slippy tile
export const GpsMapTile: React.FC<{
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

export interface FocusFlightContextValue {
  phase: FlightPhase;
  origin: Airport;
  destination: Airport;
  originCode: string;
  destCode: string;
  durationMinutes: number;
  isCustomDuration: boolean;
  customInput: string;
  totalSeconds: number;
  remainingMs: number;
  remainingSeconds: number;
  isPaused: boolean;
  progress: number;
  currentPos: LatLon;
  headingDeg: number;
  totalDistanceMiles: number;
  distanceRemaining: number;
  groundSpeedKts: number;
  altitudeFt: number;
  etaFormatted: string;
  objective: string;
  pinnedTaskId: string | null;
  cabinAudioOn: boolean;
  gpsZoom: number;
  trackUp: boolean;
  flightLog: FlightLogData;
  hoursFlownLabel: string;
  isFullscreenFlight: boolean;

  setOriginCode: (code: string) => void;
  setDestCode: (code: string) => void;
  selectPreset: (preset: FlightPreset) => void;
  setIsCustomDuration: (custom: boolean) => void;
  updateCustomMinutes: (val: string) => void;
  swapAirports: () => void;
  setObjective: (val: string) => void;
  setPinnedTaskId: React.Dispatch<React.SetStateAction<string | null>>;
  takeOff: (onSaveObjective?: (obj: string) => void) => void;
  toggleHold: (
    onPauseSnapshot?: (info: {
      remainingSeconds: number;
      totalSeconds: number;
      reason: "pause";
    }) => void
  ) => void;
  abortFlight: () => void;
  startReturnLeg: () => void;
  startNewFlight: () => void;
  toggleCabinAudio: () => void;
  setGpsZoom: React.Dispatch<React.SetStateAction<number>>;
  setTrackUp: React.Dispatch<React.SetStateAction<boolean>>;
  setIsFullscreenFlight: React.Dispatch<React.SetStateAction<boolean>>;
}

const FocusFlightContext = createContext<FocusFlightContextValue | null>(null);

export const useFocusFlight = (): FocusFlightContextValue => {
  const ctx = useContext(FocusFlightContext);
  if (!ctx) {
    throw new Error("useFocusFlight must be used within FocusFlightProvider");
  }
  return ctx;
};

export const FocusFlightProvider: React.FC<{
  children: React.ReactNode;
  onShowToast?: (msg: string) => void;
}> = ({ children, onShowToast }) => {
  const [phase, setPhase] = useState<FlightPhase>("preflight");
  const [originCode, setOriginCode] = useState<string>("JFK");
  const [destCode, setDestCode] = useState<string>("BOS");
  const [durationMinutes, setDurationMinutes] = useState<number>(25);
  const [isCustomDuration, setIsCustomDuration] = useState<boolean>(false);
  const [customInput, setCustomInput] = useState<string>("35");

  const [totalSeconds, setTotalSeconds] = useState<number>(25 * 60);
  const [remainingMs, setRemainingMs] = useState<number>(25 * 60 * 1000);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [objective, setObjective] = useState<string>("");
  const [pinnedTaskId, setPinnedTaskId] = useState<string | null>(null);
  const [cabinAudioOn, setCabinAudioOn] = useState<boolean>(false);
  const [gpsZoom, setGpsZoom] = useState<number>(9);
  const [trackUp, setTrackUp] = useState<boolean>(true);
  const [isFullscreenFlight, setIsFullscreenFlight] = useState<boolean>(false);
  const [flightLog, setFlightLog] = useState<FlightLogData>({
    totalFlights: 0,
    totalMinutes: 0,
  });

  const flightDeadlineMsRef = useRef<number>(0);
  const landedLoggedRef = useRef<boolean>(false);
  const onShowToastRef = useRef(onShowToast);
  onShowToastRef.current = onShowToast;

  const audioCtxRef = useRef<AudioContext | null>(null);
  const cabinGainRef = useRef<GainNode | null>(null);
  const cabinSourceRef = useRef<AudioBufferSourceNode | null>(null);

  useEffect(() => {
    setFlightLog(readFlightLog());
  }, []);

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
      origin.code === destination.code ? 0 : haversineMiles(origin, destination),
    [origin, destination]
  );

  // Global in-flight GPS ticker — keeps flying across all tabs in the app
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
          onShowToastRef.current?.(
            `Landed in ${destination.city} (${origin.code} → ${destination.code}) · ${mins}m focus logged`
          );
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
  ]);

  const selectPreset = useCallback((preset: FlightPreset) => {
    setIsCustomDuration(false);
    setDurationMinutes(preset.minutes);
    setOriginCode(preset.origin);
    setDestCode(preset.destination);
    setTotalSeconds(preset.minutes * 60);
    setRemainingMs(preset.minutes * 60 * 1000);
  }, []);

  const updateCustomMinutes = useCallback((val: string) => {
    setCustomInput(val);
    const parsed = Math.max(1, Math.min(240, parseInt(val, 10) || 25));
    setDurationMinutes(parsed);
    setTotalSeconds(parsed * 60);
    setRemainingMs(parsed * 60 * 1000);
  }, []);

  const swapAirports = useCallback(() => {
    setOriginCode((prevOrigin) => {
      setDestCode(prevOrigin);
      return destCode;
    });
  }, [destCode]);

  const takeOff = useCallback(
    (onSaveObjective?: (obj: string) => void) => {
      if (originCode === destCode) {
        onShowToastRef.current?.(
          "Select different origin and destination airports"
        );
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
    },
    [originCode, destCode, isCustomDuration, customInput, durationMinutes, objective]
  );

  const toggleHold = useCallback(
    (
      onPauseSnapshot?: (info: {
        remainingSeconds: number;
        totalSeconds: number;
        reason: "pause";
      }) => void
    ) => {
      setIsPaused((prev) => {
        const next = !prev;
        if (next) {
          const leftMs = Math.max(0, flightDeadlineMsRef.current - Date.now());
          setRemainingMs(leftMs);
          onPauseSnapshot?.({
            remainingSeconds: Math.ceil(leftMs / 1000),
            totalSeconds,
            reason: "pause",
          });
        } else {
          flightDeadlineMsRef.current = Date.now() + remainingMs;
        }
        return next;
      });
    },
    [remainingMs, totalSeconds]
  );

  const abortFlight = useCallback(() => {
    setIsPaused(false);
    setPhase("preflight");
    setRemainingMs(durationMinutes * 60 * 1000);
    setTotalSeconds(durationMinutes * 60);
  }, [durationMinutes]);

  const startReturnLeg = useCallback(() => {
    setOriginCode(destCode);
    setDestCode(originCode);
    setPhase("preflight");
    setRemainingMs(durationMinutes * 60 * 1000);
    setTotalSeconds(durationMinutes * 60);
  }, [originCode, destCode, durationMinutes]);

  const startNewFlight = useCallback(() => {
    setPhase("preflight");
    setRemainingMs(durationMinutes * 60 * 1000);
    setTotalSeconds(durationMinutes * 60);
  }, [durationMinutes]);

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

  const { groundSpeedKts, altitudeFt } = useMemo(() => {
    if (phase !== "airborne") return { groundSpeedKts: 0, altitudeFt: 0 };
    if (isPaused) return { groundSpeedKts: 240, altitudeFt: 18000 };
    const hours = Math.max(0.15, totalSeconds / 3600);
    const cruiseMph = Math.min(560, Math.max(290, totalDistanceMiles / hours));
    const kts = Math.round(cruiseMph * 0.868976);
    const climbFactor =
      progress < 0.12
        ? progress / 0.12
        : progress > 0.85
        ? (1 - progress) / 0.15
        : 1;
    const peakAlt = totalDistanceMiles > 500 ? 36000 : 24000;
    return {
      groundSpeedKts: kts,
      altitudeFt: Math.max(
        1500,
        Math.round((peakAlt * climbFactor) / 100) * 100
      ),
    };
  }, [phase, isPaused, totalSeconds, totalDistanceMiles, progress]);

  const etaFormatted = useMemo(() => {
    const arrival = new Date(Date.now() + remainingSeconds * 1000);
    return arrival.toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  }, [remainingSeconds]);

  const hoursFlownLabel =
    flightLog.totalMinutes >= 60
      ? `${(flightLog.totalMinutes / 60).toFixed(1)}h`
      : `${flightLog.totalMinutes}m`;

  const value = useMemo<FocusFlightContextValue>(
    () => ({
      phase,
      origin,
      destination,
      originCode,
      destCode,
      durationMinutes,
      isCustomDuration,
      customInput,
      totalSeconds,
      remainingMs,
      remainingSeconds,
      isPaused,
      progress,
      currentPos,
      headingDeg,
      totalDistanceMiles,
      distanceRemaining,
      groundSpeedKts,
      altitudeFt,
      etaFormatted,
      objective,
      pinnedTaskId,
      cabinAudioOn,
      gpsZoom,
      trackUp,
      flightLog,
      hoursFlownLabel,
      isFullscreenFlight,
      setOriginCode,
      setDestCode,
      selectPreset,
      setIsCustomDuration,
      updateCustomMinutes,
      swapAirports,
      setObjective,
      setPinnedTaskId,
      takeOff,
      toggleHold,
      abortFlight,
      startReturnLeg,
      startNewFlight,
      toggleCabinAudio,
      setGpsZoom,
      setTrackUp,
      setIsFullscreenFlight,
    }),
    [
      phase,
      origin,
      destination,
      originCode,
      destCode,
      durationMinutes,
      isCustomDuration,
      customInput,
      totalSeconds,
      remainingMs,
      remainingSeconds,
      isPaused,
      progress,
      currentPos,
      headingDeg,
      totalDistanceMiles,
      distanceRemaining,
      groundSpeedKts,
      altitudeFt,
      etaFormatted,
      objective,
      pinnedTaskId,
      cabinAudioOn,
      gpsZoom,
      trackUp,
      flightLog,
      hoursFlownLabel,
      isFullscreenFlight,
      selectPreset,
      updateCustomMinutes,
      swapAirports,
      takeOff,
      toggleHold,
      abortFlight,
      startReturnLeg,
      startNewFlight,
      toggleCabinAudio,
    ]
  );

  return (
    <FocusFlightContext.Provider value={value}>
      {children}
    </FocusFlightContext.Provider>
  );
};

// Shared Live Slippy-Tile Airplane GPS Map Surface (supports both compact card and full-viewport fullscreen flight)
export const LiveFlightGpsCanvas: React.FC<{
  mode: "card" | "fullscreen";
}> = React.memo(({ mode }) => {
  const {
    origin,
    destination,
    progress,
    currentPos,
    headingDeg,
    gpsZoom,
    trackUp,
  } = useFocusFlight();

  // Larger internal tile stage in fullscreen so rotating 360° covers ultrawide monitors edge-to-edge
  const planeStage = mode === "fullscreen" ? 2600 : 960;
  const stageHalf = planeStage / 2;
  const tileRadius = mode === "fullscreen" ? 5 : 2;

  const gpsStageData = useMemo(() => {
    const z = gpsZoom;
    const numTiles = Math.pow(2, z);
    const centerWorldX = lonToWorldPx(currentPos.lon, z);
    const centerWorldY = latToWorldPx(currentPos.lat, z);

    const baseTileX = Math.floor(centerWorldX / TILE_SIZE);
    const baseTileY = Math.floor(centerWorldY / TILE_SIZE);

    const offsetX = centerWorldX - baseTileX * TILE_SIZE;
    const offsetY = centerWorldY - baseTileY * TILE_SIZE;

    const tiles: Array<{
      key: string;
      tx: number;
      ty: number;
      left: number;
      top: number;
    }> = [];

    for (let dy = -tileRadius; dy <= tileRadius; dy++) {
      const ty = baseTileY + dy;
      if (ty < 0 || ty >= numTiles) continue;
      for (let dx = -tileRadius; dx <= tileRadius; dx++) {
        const rawTx = baseTileX + dx;
        const wrappedTx = ((rawTx % numTiles) + numTiles) % numTiles;
        const left = stageHalf - offsetX + dx * TILE_SIZE;
        const top = stageHalf - offsetY + dy * TILE_SIZE;
        tiles.push({
          key: `${z}-${rawTx}-${ty}`,
          tx: wrappedTx,
          ty,
          left,
          top,
        });
      }
    }

    const SAMPLES = 56;
    const pastPts: string[] = [];
    const futurePts: string[] = [];

    const toStageXY = (pt: LatLon) => ({
      x: stageHalf + (lonToWorldPx(pt.lon, z) - centerWorldX),
      y: stageHalf + (latToWorldPx(pt.lat, z) - centerWorldY),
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
    pastPts.push(`${stageHalf},${stageHalf}`);
    futurePts.unshift(`${stageHalf},${stageHalf}`);

    return {
      tiles,
      pastPolyline: pastPts.join(" "),
      futurePolyline: futurePts.join(" "),
      originXY: toStageXY(origin),
      destXY: toStageXY(destination),
    };
  }, [gpsZoom, currentPos, origin, destination, progress, stageHalf, tileRadius]);

  const mapRotationDeg = trackUp ? -headingDeg : 0;
  const planeRotationDeg = trackUp ? 0 : headingDeg;
  const compassSize = mode === "fullscreen" ? "w-[240px] h-[240px]" : "w-[164px] h-[164px]";

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#121215]">
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: `${planeStage}px`,
          height: `${planeStage}px`,
          marginLeft: `${-stageHalf}px`,
          marginTop: `${-stageHalf}px`,
          transform: `rotate(${mapRotationDeg.toFixed(2)}deg)`,
          transition: "transform 0.35s linear",
          willChange: "transform",
        }}
      >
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

        <svg
          width={planeStage}
          height={planeStage}
          viewBox={`0 0 ${planeStage} ${planeStage}`}
          className="absolute inset-0 pointer-events-none"
        >
          {progress > 0 && (
            <polyline
              points={gpsStageData.pastPolyline}
              fill="none"
              stroke="rgba(255,255,255,0.45)"
              strokeWidth="2"
            />
          )}

          <polyline
            points={gpsStageData.futurePolyline}
            fill="none"
            stroke="#ffffff"
            strokeWidth="2.2"
            strokeDasharray="6 5"
          />

          {/* Origin Beacon */}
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

          {/* Destination Beacon */}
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

      {/* Subtle Radial Vignette */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            mode === "fullscreen"
              ? "radial-gradient(circle at 50% 50%, transparent 52%, rgba(9,9,11,0.68) 100%)"
              : "radial-gradient(circle at 50% 50%, transparent 48%, rgba(9,9,11,0.55) 100%)",
        }}
      />

      {/* Centered Cockpit GPS Compass Rose + Aircraft Reticle */}
      <svg
        viewBox="-90 -90 180 180"
        className={`pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${compassSize}`}
      >
        <circle
          cx="0"
          cy="0"
          r="64"
          fill="none"
          stroke="rgba(255,255,255,0.2)"
          strokeWidth="1"
          strokeDasharray="2 4"
        />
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

        {trackUp && (
          <polygon
            points="0,-63 -3.5,-69 3.5,-69"
            fill="rgba(255,255,255,0.9)"
          />
        )}

        <g transform={`rotate(${planeRotationDeg.toFixed(2)})`}>
          <path
            d="M 0 -13 L 2.4 -4 L 12 1.5 L 12 4.2 L 2.3 1.4 L 2 8.2 L 5.8 11 L 5.8 12.8 L 0 11.2 L -5.8 12.8 L -5.8 11 L -2 8.2 L -2.3 1.4 L -12 4.2 L -12 1.5 L -2.4 -4 Z"
            fill="#ffffff"
            stroke="#09090b"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        </g>
      </svg>
    </div>
  );
});
LiveFlightGpsCanvas.displayName = "LiveFlightGpsCanvas";

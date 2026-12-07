"use client";

import React, { useEffect } from "react";
import { TaskItem } from "@/types/taskit";
import {
  AIRPORTS,
  DURATION_PRESETS,
  formatCoord,
  formatMMSS,
  LiveFlightGpsCanvas,
  useFocusFlight,
} from "@/components/myview/FocusFlightProvider";
import {
  ArrowLeftRight,
  Check,
  Compass,
  Maximize2,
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
  variant?: "card" | "hud";
  pinnedTask: TaskItem | null;
  initialObjective?: string;
  onClearPinnedTask: () => void;
  onCompletePinnedTask: (task: TaskItem) => void;
  onSaveObjective?: (objective: string) => void;
  onTimerSnapshotEvent?: (state: {
    remainingSeconds: number;
    totalSeconds: number;
    reason: "pause" | "complete" | "break";
  }) => void;
}

export const FocusFlightWidget: React.FC<FocusFlightWidgetProps> = React.memo(
  ({
    variant = "card",
    pinnedTask,
    initialObjective = "",
    onClearPinnedTask,
    onCompletePinnedTask,
    onSaveObjective,
    onTimerSnapshotEvent,
  }) => {
    const {
      phase,
      origin,
      destination,
      originCode,
      destCode,
      durationMinutes,
      isCustomDuration,
      customInput,
      totalSeconds,
      remainingSeconds,
      isPaused,
      progress,
      currentPos,
      headingDeg,
      distanceRemaining,
      groundSpeedKts,
      altitudeFt,
      etaFormatted,
      objective,
      cabinAudioOn,
      gpsZoom,
      trackUp,
      flightLog,
      hoursFlownLabel,
      setOriginCode,
      setDestCode,
      selectPreset,
      setIsCustomDuration,
      updateCustomMinutes,
      swapAirports,
      setObjective,
      takeOff,
      toggleHold,
      abortFlight,
      startReturnLeg,
      startNewFlight,
      toggleCabinAudio,
      setGpsZoom,
      setTrackUp,
      setIsFullscreenFlight,
    } = useFocusFlight();

    useEffect(() => {
      if (pinnedTask) {
        setObjective(pinnedTask.title);
      } else if (initialObjective && !objective) {
        setObjective(initialObjective);
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pinnedTask, initialObjective]);

    const controlDeck = (
      <>
        {/* STATE 1: PRE-FLIGHT PICKER */}
        {phase === "preflight" && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-lg border border-white/[0.08] bg-zinc-950/70 p-0.5">
                {DURATION_PRESETS.map((p) => {
                  const active =
                    !isCustomDuration && durationMinutes === p.minutes;
                  return (
                    <button
                      key={p.label}
                      type="button"
                      onClick={() => selectPreset(p)}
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
                    updateCustomMinutes(customInput);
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
                <div className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950/70 px-2.5 py-1">
                  <input
                    type="number"
                    min={1}
                    max={240}
                    value={customInput}
                    onChange={(e) => updateCustomMinutes(e.target.value)}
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
                  className="rounded-lg border border-white/[0.08] bg-zinc-950/80 px-2 py-1 font-mono text-xs text-zinc-200 focus:border-white/25 focus:outline-none"
                >
                  {AIRPORTS.map((a) => (
                    <option key={a.code} value={a.code} className="bg-zinc-950">
                      {a.code} · {a.city}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={swapAirports}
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
                  className="rounded-lg border border-white/[0.08] bg-zinc-950/80 px-2 py-1 font-mono text-xs text-zinc-200 focus:border-white/25 focus:outline-none"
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
              <div className="flex-1 flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-zinc-950/70 px-3 py-1.5">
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
                onClick={() => takeOff(onSaveObjective)}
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

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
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
                  onClick={() => toggleHold(onTimerSnapshotEvent)}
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
                  onClick={abortFlight}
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
                onClick={startReturnLeg}
                className="rounded-lg border border-white/[0.08] hover:border-white/20 px-3 py-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
              >
                Return Leg
              </button>
              <button
                type="button"
                onClick={startNewFlight}
                className="rounded-lg bg-white hover:bg-zinc-200 text-zinc-950 px-3.5 py-1.5 text-xs font-semibold transition-colors"
              >
                New Flight
              </button>
            </div>
          </div>
        )}
      </>
    );

    if (variant === "hud") {
      return (
        <div className="w-full rounded-2xl border border-white/12 bg-zinc-950/90 px-4 py-3.5 shadow-2xl">
          {controlDeck}
        </div>
      );
    }

    return (
      <div className="flex flex-col justify-between gap-3.5 w-full h-full">
        {/* Top Bar: Flight Route Indicator + Log Stats + Cabin + Fullscreen Flight */}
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

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="hidden sm:inline font-mono text-[11px] text-zinc-500 mr-1">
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

            <button
              type="button"
              onClick={() => setIsFullscreenFlight(true)}
              className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] hover:border-white/20 px-2 py-1 text-[11px] text-zinc-400 hover:text-white transition-colors"
              title="Open Fullscreen Flight with floating HUD widgets"
            >
              <Maximize2 className="w-3 h-3" />
              <span className="hidden sm:inline">Fullscreen</span>
            </button>
          </div>
        </div>

        {/* Live Airplane Cockpit GPS Moving Map */}
        <div className="relative w-full h-[196px] sm:h-[214px] overflow-hidden rounded-xl border border-white/[0.1]">
          <LiveFlightGpsCanvas mode="card" />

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

          {/* Bottom-Right Interactive GPS Controls */}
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

        {controlDeck}
      </div>
    );
  }
);

FocusFlightWidget.displayName = "FocusFlightWidget";

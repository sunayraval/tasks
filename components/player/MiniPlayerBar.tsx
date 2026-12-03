"use client";

import React from "react";
import { useSpotify } from "@/components/player/SpotifyProvider";
import { WorkspaceTab } from "@/types/taskit";
import {
  Disc3,
  Maximize2,
  Mic,
  MicOff,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  ThumbsDown,
  ThumbsUp,
} from "lucide-react";

interface MiniPlayerBarProps {
  activeTab: WorkspaceTab;
  isMyViewOpen?: boolean;
  onOpenPlayer: () => void;
  onOpenMyView?: () => void;
}

export const MiniPlayerBar: React.FC<MiniPlayerBarProps> = React.memo(
  ({ activeTab, isMyViewOpen = false, onOpenPlayer, onOpenMyView }) => {
    const {
      isConnected,
      playback,
      likedTrackIds,
      handsFreeEnabled,
      setHandsFreeEnabled,
      voiceSupported,
      voiceStatus,
      voiceTranscript,
      togglePlayPause,
      skipNext,
      skipPrev,
      loveTrack,
      dislikeAndBlockTrack,
    } = useSpotify();

    const isLiked = Boolean(playback.track?.id && likedTrackIds[playback.track.id]);

    // Hide when my view overlay is open, on the full my player tab, or disconnected with nothing active
    if (!isConnected || activeTab === "player" || isMyViewOpen) return null;
    if (!playback.track && !handsFreeEnabled) return null;

    return (
      <div className="fixed bottom-4 right-4 z-40 max-w-[calc(100vw-2rem)] sm:max-w-md rounded-2xl border border-white/15 theme-panel px-3.5 py-2.5 shadow-2xl flex items-center gap-3">
        {/* Track Info (click to open my player) */}
        <button
          type="button"
          onClick={onOpenPlayer}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left group"
          title="Open my player"
        >
          {playback.track?.albumArt ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={playback.track.albumArt}
              alt={playback.track.name}
              className="h-10 w-10 rounded-lg object-cover shrink-0 border border-white/10"
            />
          ) : (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/15 border border-primary/30 text-primary">
              <Disc3
                className={`w-5 h-5 ${
                  playback.isPlaying ? "animate-spin" : ""
                }`}
              />
            </div>
          )}
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate group-hover:text-highlight transition-colors">
              {playback.track?.name || "kite player ready"}
            </p>
            <p className="text-[11px] text-white/55 truncate">
              {voiceStatus === "awake" || voiceStatus === "processing"
                ? `🎙 ${voiceTranscript || "Listening…"}`
                : playback.track?.artists.join(", ") ||
                  (handsFreeEnabled ? 'Listening for "Kite"…' : "Spotify")}
            </p>
          </div>
        </button>

        {/* Transport Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {playback.track && (
            <>
              <button
                type="button"
                onClick={() => playback.track && loveTrack(playback.track)}
                className={`rounded-lg p-1.5 transition-colors ${
                  isLiked
                    ? "text-emerald-300 bg-emerald-500/15"
                    : "text-white/55 hover:text-emerald-300 hover:bg-white/10"
                }`}
                title="Love track & train Taste DNA"
                aria-label="Love track"
              >
                <ThumbsUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  playback.track && void dislikeAndBlockTrack(playback.track, false)
                }
                className="rounded-lg p-1.5 text-white/55 hover:text-rose-300 hover:bg-rose-500/15 transition-colors"
                title="Skip & don't replay"
                aria-label="Dislike and skip track"
              >
                <ThumbsDown className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={skipPrev}
            className="rounded-lg p-1.5 text-white/65 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Previous track"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={togglePlayPause}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-black hover:brightness-110 transition-all"
            aria-label={playback.isPlaying ? "Pause" : "Play"}
          >
            {playback.isPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={skipNext}
            className="rounded-lg p-1.5 text-white/65 hover:text-white hover:bg-white/10 transition-colors"
            aria-label="Next track"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          {voiceSupported && (
            <button
              type="button"
              onClick={() => setHandsFreeEnabled(!handsFreeEnabled)}
              className={`ml-1 rounded-xl p-1.5 border transition-colors ${
                voiceStatus === "awake"
                  ? "border-emerald-400 bg-emerald-500/25 text-emerald-200 animate-pulse"
                  : handsFreeEnabled
                  ? "border-primary/50 bg-primary/20 text-highlight"
                  : "border-white/10 bg-white/[0.04] text-white/50 hover:text-white"
              }`}
              title={
                handsFreeEnabled
                  ? 'Hands-Free DJ active (say "Hey Kite") — click to mute'
                  : 'Enable Hands-Free DJ (listen for "Hey Kite")'
              }
            >
              {handsFreeEnabled ? (
                <Mic className="w-3.5 h-3.5" />
              ) : (
                <MicOff className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          {onOpenMyView && (
            <button
              type="button"
              onClick={onOpenMyView}
              className="rounded-xl p-1.5 border border-sky-400/25 bg-sky-500/10 hover:bg-sky-500/20 text-sky-200 transition-colors"
              title="Open my view screensaver (Shift+V)"
              aria-label="Open my view screensaver"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  }
);

MiniPlayerBar.displayName = "MiniPlayerBar";

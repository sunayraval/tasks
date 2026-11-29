"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
}

const WAKE_WORD_RE = /\b(?:hey\s+|yo\s+|ok(?:ay)?\s+|dj\s+)?kite\b[,.:!?\s]*(.*)$/i;

function playSoftWakeChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.11); // A5
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.24);
    setTimeout(() => ctx.close().catch(() => {}), 350);
  } catch {}
}

export function speakShortDJReply(text: string) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.08;
    utter.pitch = 1.0;
    utter.volume = 0.85;
    window.speechSynthesis.speak(utter);
  } catch {}
}

export interface UseKiteVoiceDJOptions {
  enabled: boolean;
  onWakeDetected?: () => void;
  onCommandCaptured: (command: string) => Promise<void> | void;
  onEndListeningWindow?: () => void;
  onError?: (msg: string) => void;
}

export function useKiteVoiceDJ({
  enabled,
  onWakeDetected,
  onCommandCaptured,
  onEndListeningWindow,
  onError,
}: UseKiteVoiceDJOptions) {
  const [isSupported, setIsSupported] = useState(true);
  const [status, setStatus] = useState<
    "idle" | "passive" | "awake" | "processing"
  >("idle");
  const [liveTranscript, setLiveTranscript] = useState("");
  const [lastCommand, setLastCommand] = useState("");

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const awakeRef = useRef(false);
  const awakeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const callbacksRef = useRef({
    onWakeDetected,
    onCommandCaptured,
    onEndListeningWindow,
    onError,
  });
  callbacksRef.current = {
    onWakeDetected,
    onCommandCaptured,
    onEndListeningWindow,
    onError,
  };

  const resetAwakeWindow = useCallback(() => {
    if (awakeTimeoutRef.current) {
      clearTimeout(awakeTimeoutRef.current);
      awakeTimeoutRef.current = null;
    }
    if (awakeRef.current) {
      awakeRef.current = false;
      callbacksRef.current.onEndListeningWindow?.();
    }
    setStatus(enabledRef.current ? "passive" : "idle");
    setLiveTranscript("");
  }, []);

  const dispatchCommand = useCallback(
    async (rawCmd: string) => {
      const cleaned = rawCmd.trim();
      if (!cleaned) {
        resetAwakeWindow();
        return;
      }
      if (awakeTimeoutRef.current) {
        clearTimeout(awakeTimeoutRef.current);
        awakeTimeoutRef.current = null;
      }
      awakeRef.current = false;
      setLastCommand(cleaned);
      setLiveTranscript(cleaned);
      setStatus("processing");
      try {
        await callbacksRef.current.onCommandCaptured(cleaned);
      } finally {
        callbacksRef.current.onEndListeningWindow?.();
        setStatus(enabledRef.current ? "passive" : "idle");
        setTimeout(() => setLiveTranscript(""), 2500);
      }
    },
    [resetAwakeWindow]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    const SpeechRecognitionCtor =
      (
        window as unknown as {
          SpeechRecognition?: new () => SpeechRecognitionLike;
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).SpeechRecognition ||
      (
        window as unknown as {
          webkitSpeechRecognition?: new () => SpeechRecognitionLike;
        }
      ).webkitSpeechRecognition;

    if (!SpeechRecognitionCtor) {
      setIsSupported(false);
      return;
    }
    setIsSupported(true);

    if (!enabled) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {}
        recognitionRef.current = null;
      }
      resetAwakeWindow();
      setStatus("idle");
      return;
    }

    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const startInstance = () => {
      if (stopped || !enabledRef.current) return;
      const rec = new SpeechRecognitionCtor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-US";

      rec.onstart = () => {
        if (!awakeRef.current) setStatus("passive");
      };

      rec.onerror = (ev) => {
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          stopped = true;
          callbacksRef.current.onError?.(
            "Microphone permission denied. Allow mic access in your browser to use Hands-Free DJ."
          );
          setStatus("idle");
        }
      };

      rec.onend = () => {
        // Chrome automatically ends continuous recognition after ~60s of silence — seamlessly restart
        if (!stopped && enabledRef.current) {
          restartTimer = setTimeout(() => {
            startInstance();
          }, 300);
        }
      };

      rec.onresult = (event) => {
        let interim = "";
        let finalText = "";
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || "";
          if (res.isFinal) finalText += text + " ";
          else interim += text + " ";
        }

        const combined = (finalText || interim).trim();
        if (!combined) return;

        // Case 1: Already awake — waiting for command after "Hey Kite"
        if (awakeRef.current) {
          setLiveTranscript(combined);
          if (finalText.trim()) {
            // Strip repeated wake word if user said it again
            const stripped = finalText
              .trim()
              .replace(/^(?:hey\s+|yo\s+|ok(?:ay)?\s+|dj\s+)?kite[,.:!?\s]*/i, "")
              .trim();
            dispatchCommand(stripped || finalText.trim());
          }
          return;
        }

        // Case 2: Passive listening — detect wake word "Kite"
        const wakeMatch = WAKE_WORD_RE.exec(combined);
        if (wakeMatch) {
          const afterWake = (wakeMatch[1] || "").trim();
          if (!awakeRef.current) {
            awakeRef.current = true;
            setStatus("awake");
            playSoftWakeChime();
            callbacksRef.current.onWakeDetected?.();
          }
          setLiveTranscript(afterWake || "Listening for DJ command…");

          // If this was a final result AND already contains a command (e.g. "Hey Kite skip" or "Hey Kite queue Drake")
          if (finalText.trim() && afterWake.length >= 2) {
            dispatchCommand(afterWake);
            return;
          }

          // Otherwise keep the awake window open for 6 seconds waiting for the command
          if (awakeTimeoutRef.current) clearTimeout(awakeTimeoutRef.current);
          awakeTimeoutRef.current = setTimeout(() => {
            resetAwakeWindow();
          }, 6000);
        }
      };

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {}
    };

    startInstance();

    return () => {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (awakeTimeoutRef.current) clearTimeout(awakeTimeoutRef.current);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {}
        recognitionRef.current = null;
      }
      awakeRef.current = false;
    };
  }, [enabled, dispatchCommand, resetAwakeWindow]);

  return {
    isSupported,
    status,
    liveTranscript,
    lastCommand,
  };
}

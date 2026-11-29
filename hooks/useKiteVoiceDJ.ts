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
  maxAlternatives?: number;
  lang: string;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

// Matches "Kite" directly, OR "Hey/Yo/OK/DJ + common Chrome phonetic mis-transcriptions of Kite"
const WAKE_WORD_RE =
  /\b(?:(?:hey|yo|ok|okay|hi|dj)\s+(?:kite|kites|kate|kayte|kyte|kight|kyle|guy|cat|height|quite|tight)|(?:kite|kites|kyte|kight))\b[,.:!?\s]*(.*)$/i;

const LEADING_WAKE_STRIP_RE =
  /^(?:(?:hey|yo|ok|okay|hi|dj)\s+)?(?:kite|kites|kate|kayte|kyte|kight|kyle|guy|cat|height|quite|tight)[,.:!?\s]*/i;

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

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
    gain.gain.exponentialRampToValueAtTime(0.09, ctx.currentTime + 0.02);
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
  const [heardPreview, setHeardPreview] = useState("");
  const [lastCommand, setLastCommand] = useState("");

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const awakeRef = useRef(false);
  const manualSessionRef = useRef(false);
  const pendingCommandRef = useRef("");
  const awakeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const silenceDispatchRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const heardClearRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const processingRef = useRef(false);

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

  const clearTimers = useCallback(() => {
    if (awakeTimeoutRef.current) {
      clearTimeout(awakeTimeoutRef.current);
      awakeTimeoutRef.current = null;
    }
    if (silenceDispatchRef.current) {
      clearTimeout(silenceDispatchRef.current);
      silenceDispatchRef.current = null;
    }
  }, []);

  const resetAwakeWindow = useCallback(() => {
    clearTimers();
    pendingCommandRef.current = "";
    const wasManual = manualSessionRef.current;
    manualSessionRef.current = false;

    if (awakeRef.current) {
      awakeRef.current = false;
      callbacksRef.current.onEndListeningWindow?.();
    }

    if (wasManual && !enabledRef.current && recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }

    setStatus(enabledRef.current ? "passive" : "idle");
    setLiveTranscript("");
  }, [clearTimers]);

  const dispatchCommand = useCallback(
    async (rawCmd: string) => {
      if (processingRef.current) return;
      const cleaned = rawCmd.replace(LEADING_WAKE_STRIP_RE, "").trim();
      if (!cleaned) {
        resetAwakeWindow();
        return;
      }

      clearTimers();
      pendingCommandRef.current = "";
      awakeRef.current = false;
      processingRef.current = true;

      const wasManual = manualSessionRef.current;
      manualSessionRef.current = false;

      if (wasManual && !enabledRef.current && recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {}
        recognitionRef.current = null;
      }

      setLastCommand(cleaned);
      setLiveTranscript(cleaned);
      setStatus("processing");
      try {
        await callbacksRef.current.onCommandCaptured(cleaned);
      } finally {
        processingRef.current = false;
        callbacksRef.current.onEndListeningWindow?.();
        setStatus(enabledRef.current ? "passive" : "idle");
        setTimeout(() => setLiveTranscript(""), 2800);
      }
    },
    [clearTimers, resetAwakeWindow]
  );

  const attachHandlers = useCallback(
    (rec: SpeechRecognitionLike, isContinuous: boolean, onRestart?: () => void) => {
      rec.continuous = isContinuous;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      rec.lang = "en-US";

      rec.onstart = () => {
        if (!awakeRef.current && !processingRef.current) {
          setStatus(manualSessionRef.current ? "awake" : "passive");
        }
      };

      rec.onerror = (ev) => {
        const err = ev.error || "";
        if (err === "no-speech" || err === "aborted") {
          return;
        }
        if (err === "not-allowed" || err === "service-not-allowed") {
          callbacksRef.current.onError?.(
            "Microphone blocked. Allow microphone permission in your browser address bar to use Voice DJ."
          );
          resetAwakeWindow();
          setStatus("idle");
          return;
        }
        if (err === "audio-capture") {
          callbacksRef.current.onError?.(
            "No microphone found. Check your system audio input device."
          );
          resetAwakeWindow();
          setStatus("idle");
          return;
        }
        if (err === "network") {
          callbacksRef.current.onError?.(
            "Speech recognition network error. Chrome/Edge required (Brave blocks Web Speech servers)."
          );
          resetAwakeWindow();
          setStatus("idle");
        }
      };

      rec.onend = () => {
        // If we captured a pending interim command before Chrome ended the session, dispatch it!
        if (awakeRef.current && pendingCommandRef.current.trim().length >= 2) {
          dispatchCommand(pendingCommandRef.current.trim());
        } else if (manualSessionRef.current && !enabledRef.current) {
          resetAwakeWindow();
        }
        if (onRestart) onRestart();
      };

      rec.onresult = (event) => {
        if (processingRef.current) return;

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

        // Show subtle live heard preview so user always knows the mic is hearing them
        setHeardPreview(combined);
        if (heardClearRef.current) clearTimeout(heardClearRef.current);
        heardClearRef.current = setTimeout(() => setHeardPreview(""), 3200);

        // Case 1: Already awake (after wake word OR push-to-talk)
        if (awakeRef.current) {
          const stripped = combined.replace(LEADING_WAKE_STRIP_RE, "").trim();
          const candidate = stripped || combined;
          setLiveTranscript(candidate);
          pendingCommandRef.current = candidate;

          if (finalText.trim()) {
            dispatchCommand(candidate);
            return;
          }

          // Fallback: if user finishes speaking and Chrome delays isFinal (common when music is playing),
          // auto-dispatch after 1.35s of silence!
          if (silenceDispatchRef.current) clearTimeout(silenceDispatchRef.current);
          if (candidate.length >= 2) {
            silenceDispatchRef.current = setTimeout(() => {
              if (awakeRef.current && pendingCommandRef.current.trim().length >= 2) {
                dispatchCommand(pendingCommandRef.current.trim());
              }
            }, 1350);
          }
          return;
        }

        // Case 2: Passive listening — detect wake word ("Kite" / "Hey Kite")
        const wakeMatch = WAKE_WORD_RE.exec(combined);
        if (wakeMatch) {
          const afterWake = (wakeMatch[1] || "").trim();
          awakeRef.current = true;
          setStatus("awake");
          playSoftWakeChime();
          callbacksRef.current.onWakeDetected?.();
          setLiveTranscript(afterWake || "Listening for DJ command…");
          pendingCommandRef.current = afterWake;

          if (finalText.trim() && afterWake.length >= 2) {
            dispatchCommand(afterWake);
            return;
          }

          // If user said "Hey Kite play Drake" in interim and then paused
          if (afterWake.length >= 2) {
            if (silenceDispatchRef.current) clearTimeout(silenceDispatchRef.current);
            silenceDispatchRef.current = setTimeout(() => {
              if (awakeRef.current && pendingCommandRef.current.trim().length >= 2) {
                dispatchCommand(pendingCommandRef.current.trim());
              }
            }, 1450);
          }

          if (awakeTimeoutRef.current) clearTimeout(awakeTimeoutRef.current);
          awakeTimeoutRef.current = setTimeout(() => {
            if (pendingCommandRef.current.trim().length >= 2) {
              dispatchCommand(pendingCommandRef.current.trim());
            } else {
              resetAwakeWindow();
            }
          }, 7000);
        }
      };
    },
    [dispatchCommand, resetAwakeWindow]
  );

  // One-click Push-to-Talk ("Speak to DJ" — works even if Hands-Free wake word is OFF)
  const triggerManualListen = useCallback(async () => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) {
      callbacksRef.current.onError?.(
        "Voice recognition is not supported in this browser. Try Chrome or Edge."
      );
      return;
    }

    // Request mic permission explicitly so browser prompts immediately
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch {
      callbacksRef.current.onError?.(
        "Microphone access denied. Allow mic permission in your browser to talk to Kite DJ."
      );
      return;
    }

    // If continuous recognition is already running, just flip into awake mode immediately!
    if (enabledRef.current && recognitionRef.current) {
      awakeRef.current = true;
      manualSessionRef.current = true;
      pendingCommandRef.current = "";
      setStatus("awake");
      setLiveTranscript("Listening… say a song, artist, or command");
      playSoftWakeChime();
      callbacksRef.current.onWakeDetected?.();
      if (awakeTimeoutRef.current) clearTimeout(awakeTimeoutRef.current);
      awakeTimeoutRef.current = setTimeout(() => {
        if (pendingCommandRef.current.trim().length >= 2) {
          dispatchCommand(pendingCommandRef.current.trim());
        } else {
          resetAwakeWindow();
        }
      }, 7500);
      return;
    }

    // Otherwise spin up a clean single-command recognition session
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {}
    }

    const rec = new SpeechRecognitionCtor();
    awakeRef.current = true;
    manualSessionRef.current = true;
    pendingCommandRef.current = "";
    setStatus("awake");
    setLiveTranscript("Listening… say a song, artist, or command");
    playSoftWakeChime();
    callbacksRef.current.onWakeDetected?.();

    attachHandlers(rec, false);
    recognitionRef.current = rec;

    if (awakeTimeoutRef.current) clearTimeout(awakeTimeoutRef.current);
    awakeTimeoutRef.current = setTimeout(() => {
      if (pendingCommandRef.current.trim().length >= 2) {
        dispatchCommand(pendingCommandRef.current.trim());
      } else {
        resetAwakeWindow();
      }
    }, 8000);

    try {
      rec.start();
    } catch {
      resetAwakeWindow();
    }
  }, [attachHandlers, dispatchCommand, resetAwakeWindow]);

  useEffect(() => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) {
      setIsSupported(false);
      return;
    }
    setIsSupported(true);

    if (!enabled) {
      if (recognitionRef.current && !manualSessionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {}
        recognitionRef.current = null;
      }
      if (!manualSessionRef.current) {
        resetAwakeWindow();
        setStatus("idle");
      }
      return;
    }

    let restartTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    const startInstance = () => {
      if (stopped || !enabledRef.current) return;
      const rec = new SpeechRecognitionCtor();
      attachHandlers(rec, true, () => {
        if (!stopped && enabledRef.current) {
          restartTimer = setTimeout(() => {
            startInstance();
          }, 350);
        }
      });

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        restartTimer = setTimeout(() => {
          startInstance();
        }, 600);
      }
    };

    // Explicitly verify microphone permission before starting continuous recognition
    const initWithMicPermission = async () => {
      try {
        if (navigator.mediaDevices?.getUserMedia) {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          stream.getTracks().forEach((t) => t.stop());
        }
      } catch {
        if (!stopped) {
          callbacksRef.current.onError?.(
            "Microphone permission denied. Click the lock/mic icon in your browser bar to allow mic access."
          );
          setStatus("idle");
        }
        return;
      }
      if (!stopped && enabledRef.current) {
        startInstance();
      }
    };

    initWithMicPermission();

    return () => {
      stopped = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (heardClearRef.current) clearTimeout(heardClearRef.current);
      clearTimers();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {}
        recognitionRef.current = null;
      }
      awakeRef.current = false;
      manualSessionRef.current = false;
    };
  }, [enabled, attachHandlers, clearTimers, resetAwakeWindow]);

  return {
    isSupported,
    status,
    liveTranscript,
    heardPreview,
    lastCommand,
    triggerManualListen,
  };
}

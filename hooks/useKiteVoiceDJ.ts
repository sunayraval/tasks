"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives?: number;
  lang: string;
  onstart: (() => void) | null;
  onaudiostart?: (() => void) | null;
  onspeechstart?: (() => void) | null;
  onspeechend?: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

// Matches "Kite" directly, OR "Hey/Yo/OK/DJ + common phonetic mis-transcriptions of Kite"
const WAKE_WORD_RE =
  /\b(?:(?:hey|yo|ok|okay|hi|dj)\s+(?:kite|kites|kate|kayte|kyte|kight|kyle|guy|cat|height|quite|tight|type)|(?:kite|kites|kyte|kight))\b[,.:!?\s]*(.*)$/i;

const LEADING_WAKE_STRIP_RE =
  /^(?:(?:hey|yo|ok|okay|hi|dj)\s+)?(?:kite|kites|kate|kayte|kyte|kight|kyle|guy|cat|height|quite|tight|type)[,.:!?\s]*/i;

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
  bluetoothSafeMode?: boolean;
  geminiApiKey?: string;
  onWakeDetected?: () => void;
  onCommandCaptured: (command: string) => Promise<void> | void;
  onEndListeningWindow?: () => void;
  onError?: (msg: string) => void;
}

export function useKiteVoiceDJ({
  enabled,
  bluetoothSafeMode = false,
  geminiApiKey,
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
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [micActive, setMicActive] = useState(false);
  const [lastCommand, setLastCommand] = useState("");

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const webSpeechBrokenRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const geminiKeyRef = useRef(geminiApiKey || "");
  geminiKeyRef.current = geminiApiKey || "";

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
      setMicActive(false);
    }

    setStatus(enabledRef.current ? "passive" : "idle");
    setLiveTranscript("");
  }, [clearTimers]);

  const bluetoothSafeRef = useRef(bluetoothSafeMode);
  bluetoothSafeRef.current = bluetoothSafeMode;

  const releaseMicCompletely = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.abort?.();
        recognitionRef.current.stop();
      } catch {}
      recognitionRef.current = null;
    }
    if (mediaRecorderRef.current) {
      try {
        if (mediaRecorderRef.current.state === "recording") {
          mediaRecorderRef.current.stop();
        }
        mediaRecorderRef.current.stream
          ?.getTracks()
          .forEach((t) => {
            try {
              t.stop();
            } catch {}
          });
      } catch {}
      mediaRecorderRef.current = null;
    }
    setMicActive(false);
  }, []);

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
      setVoiceError(null);
      manualSessionRef.current = false;

      // CRITICAL for Car Bluetooth (HFP -> A2DP): completely release the mic BEFORE DEVON responds!
      releaseMicCompletely();

      setLastCommand(cleaned);
      setLiveTranscript(cleaned);
      setStatus("processing");

      // Give iOS/Android Bluetooth 480ms to drop HFP ("Phone Call") and snap back to A2DP Car Stereo
      const settleMs = bluetoothSafeRef.current ? 480 : 120;
      await new Promise((r) => setTimeout(r, settleMs));

      try {
        await callbacksRef.current.onCommandCaptured(cleaned);
      } finally {
        processingRef.current = false;
        callbacksRef.current.onEndListeningWindow?.();
        setStatus(enabledRef.current ? "passive" : "idle");
        setTimeout(() => setLiveTranscript(""), 2800);
      }
    },
    [clearTimers, resetAwakeWindow, releaseMicCompletely]
  );

  // Universal MediaRecorder audio clip fallback (works in Brave, Arc, Safari, Firefox, etc.)
  const recordAudioFallback = useCallback(async () => {
    if (
      typeof window === "undefined" ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      const msg = "Microphone recording is not supported in this browser.";
      setVoiceError(msg);
      callbacksRef.current.onError?.(msg);
      return;
    }

    // If already recording, stop early and transcribe now!
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
      return;
    }

    try {
      setVoiceError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : "audio/mp4";

      const recorder = new MediaRecorder(stream, { mimeType });
      mediaRecorderRef.current = recorder;

      awakeRef.current = true;
      manualSessionRef.current = true;
      setMicActive(true);
      setStatus("awake");
      setLiveTranscript("Recording voice command… click Talk to DJ again when done");
      playSoftWakeChime();
      callbacksRef.current.onWakeDetected?.();

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        mediaRecorderRef.current = null;
        setMicActive(false);
        clearTimers();

        if (chunks.length === 0) {
          resetAwakeWindow();
          return;
        }

        const blob = new Blob(chunks, { type: mimeType });
        setStatus("processing");
        setLiveTranscript("Transcribing voice command…");

        try {
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const res = String(reader.result || "");
              const idx = res.indexOf(",");
              resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });

          const res = await fetch("/api/spotify/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64: base64,
              mimeType,
              customApiKey: geminiKeyRef.current,
            }),
          });
          const data = await res.json();
          if (!res.ok || !data.success) {
            const errMsg = data.error || "Could not transcribe audio.";
            setVoiceError(errMsg);
            callbacksRef.current.onError?.(errMsg);
            resetAwakeWindow();
            return;
          }
          const transcript = String(data.transcript || "").trim();
          if (!transcript) {
            setVoiceError("Didn't catch any speech. Try speaking closer to the mic.");
            resetAwakeWindow();
            return;
          }
          await dispatchCommand(transcript);
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : "Voice transcription failed.";
          setVoiceError(msg);
          callbacksRef.current.onError?.(msg);
          resetAwakeWindow();
        }
      };

      recorder.start();
      // Auto-stop after 5 seconds if user doesn't click again
      awakeTimeoutRef.current = setTimeout(() => {
        if (recorder.state === "recording") {
          recorder.stop();
        }
      }, 5000);
    } catch {
      const msg =
        "Microphone blocked. Click the lock/mic icon in your browser bar to allow mic access.";
      setVoiceError(msg);
      callbacksRef.current.onError?.(msg);
      resetAwakeWindow();
    }
  }, [clearTimers, dispatchCommand, resetAwakeWindow]);

  const attachHandlers = useCallback(
    (rec: SpeechRecognitionLike, isContinuous: boolean, onRestart?: () => void) => {
      rec.continuous = isContinuous;
      rec.interimResults = true;
      rec.maxAlternatives = 3;
      rec.lang = "en-US";

      rec.onstart = () => {
        setVoiceError(null);
        setMicActive(true);
        if (!awakeRef.current && !processingRef.current) {
          setStatus(manualSessionRef.current ? "awake" : "passive");
        }
      };

      rec.onaudiostart = () => {
        setMicActive(true);
      };

      rec.onerror = (ev) => {
        const err = ev.error || "";
        if (err === "no-speech" || err === "aborted") {
          return;
        }
        if (err === "not-allowed" || err === "service-not-allowed") {
          const msg =
            "Microphone blocked. Allow mic permission in your browser bar to use Voice DJ.";
          setVoiceError(msg);
          setMicActive(false);
          callbacksRef.current.onError?.(msg);
          resetAwakeWindow();
          setStatus("idle");
          return;
        }
        if (err === "audio-capture") {
          const msg = "No microphone detected. Check your system input device.";
          setVoiceError(msg);
          setMicActive(false);
          callbacksRef.current.onError?.(msg);
          resetAwakeWindow();
          setStatus("idle");
          return;
        }
        if (err === "network") {
          webSpeechBrokenRef.current = true;
          setMicActive(false);
          const msg =
            "Browser Speech API blocked (common on Brave/Arc). Click 'Talk to DJ' to use direct audio recording instead!";
          setVoiceError(msg);
          callbacksRef.current.onError?.(msg);
          resetAwakeWindow();
          setStatus("idle");
          return;
        }
        setVoiceError(`Voice error: ${err}`);
      };

      rec.onend = () => {
        setMicActive(false);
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
        const allAlts: string[] = [];

        for (let i = event.resultIndex; i < event.results.length; i++) {
          const res = event.results[i];
          const primary = res[0]?.transcript || "";
          if (res.isFinal) finalText += primary + " ";
          else interim += primary + " ";

          for (let a = 0; a < (res.length || 1); a++) {
            const alt = res[a]?.transcript?.trim();
            if (alt) allAlts.push(alt);
          }
        }

        const combined = (finalText || interim).trim();
        if (!combined) return;

        setVoiceError(null);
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

          if (silenceDispatchRef.current) clearTimeout(silenceDispatchRef.current);
          if (candidate.length >= 2) {
            silenceDispatchRef.current = setTimeout(() => {
              if (awakeRef.current && pendingCommandRef.current.trim().length >= 2) {
                dispatchCommand(pendingCommandRef.current.trim());
              }
            }, 1300);
          }
          return;
        }

        // Case 2: Passive listening — check ALL alternatives for wake word ("Kite" / "Hey Kite")
        let wakeMatch: RegExpExecArray | null = WAKE_WORD_RE.exec(combined);
        if (!wakeMatch) {
          for (const alt of allAlts) {
            const m = WAKE_WORD_RE.exec(alt);
            if (m) {
              wakeMatch = m;
              break;
            }
          }
        }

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

          if (afterWake.length >= 2) {
            if (silenceDispatchRef.current) clearTimeout(silenceDispatchRef.current);
            silenceDispatchRef.current = setTimeout(() => {
              if (awakeRef.current && pendingCommandRef.current.trim().length >= 2) {
                dispatchCommand(pendingCommandRef.current.trim());
              }
            }, 1400);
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

  // One-click Push-to-Talk ("Talk to DJ") — calls SpeechRecognition.start() synchronously (no CoreAudio race!),
  // and falls back to MediaRecorder audio capture if Web Speech is unavailable or blocked!
  const triggerManualListen = useCallback(async () => {
    // If currently recording via MediaRecorder fallback, clicking again stops & submits immediately
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      mediaRecorderRef.current.stop();
      return;
    }

    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor || webSpeechBrokenRef.current) {
      await recordAudioFallback();
      return;
    }

    setVoiceError(null);

    // If continuous recognition is already running & mic is active, flip directly into awake mode
    if (enabledRef.current && recognitionRef.current && micActive) {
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

    // Start a fresh SpeechRecognition synchronously inside the user click gesture (no getUserMedia collision!)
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
    setLiveTranscript("Listening… speak your DJ request now");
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
      // If SpeechRecognition refuses to start, fall back to direct audio recording
      await recordAudioFallback();
    }
  }, [
    attachHandlers,
    dispatchCommand,
    micActive,
    recordAudioFallback,
    resetAwakeWindow,
  ]);

  useEffect(() => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    const hasMediaRec =
      typeof window !== "undefined" &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== "undefined";

    setIsSupported(Boolean(SpeechRecognitionCtor || hasMediaRec));

    if (!SpeechRecognitionCtor || !enabled) {
      if (recognitionRef.current && !manualSessionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {}
        recognitionRef.current = null;
        setMicActive(false);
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
      if (stopped || !enabledRef.current || webSpeechBrokenRef.current) return;
      const rec = new SpeechRecognitionCtor();
      attachHandlers(rec, true, () => {
        if (!stopped && enabledRef.current && !webSpeechBrokenRef.current) {
          restartTimer = setTimeout(() => {
            startInstance();
          }, 400);
        }
      });

      recognitionRef.current = rec;
      try {
        rec.start();
      } catch {
        restartTimer = setTimeout(() => {
          startInstance();
        }, 700);
      }
    };

    // Start directly without getUserMedia teardown collision
    startInstance();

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
      setMicActive(false);
      awakeRef.current = false;
      manualSessionRef.current = false;
    };
  }, [enabled, attachHandlers, clearTimers, resetAwakeWindow]);

  return {
    isSupported,
    status,
    micActive,
    voiceError,
    liveTranscript,
    heardPreview,
    lastCommand,
    triggerManualListen,
  };
}

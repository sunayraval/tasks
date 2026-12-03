"use client";

import React, { useEffect, useRef, useState } from "react";
import { AIProvider, StudySyllabus, WorkspaceConfig } from "@/types/taskit";
import {
  ArrowRight,
  Loader2,
  Mic,
  MicOff,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";

interface StudyVoiceQuizViewProps {
  syllabus: StudySyllabus;
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onSubtopicResult: (subtopicId: string, passed: boolean) => void;
}

interface SpeechRecognitionResultLike {
  transcript: string;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<ArrayLike<SpeechRecognitionResultLike>>;
}

interface SpeechRecognitionInstanceLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export const StudyVoiceQuizView: React.FC<StudyVoiceQuizViewProps> = ({
  syllabus,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onSubtopicResult,
}) => {
  const [currentQuestion, setCurrentQuestion] = useState<string>("");
  const [currentSubtopicId, setCurrentSubtopicId] = useState<string>("");
  const [currentSubtopicTitle, setCurrentSubtopicTitle] = useState<string>("");
  const [hint, setHint] = useState<string>("");
  const [spokenHistory, setSpokenHistory] = useState<string[]>([]);
  const [lastFeedback, setLastFeedback] = useState<{
    passed: boolean;
    text: string;
  } | null>(null);
  const [transcriptDraft, setTranscriptDraft] = useState<string>("");
  const [isListening, setIsListening] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);

  const speakText = async (text: string) => {
    if (muted || !text.trim() || typeof window === "undefined") return;
    try {
      const res = await fetch("/api/spotify/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: text.slice(0, 380),
          nvidiaApiKey: workspaceConfig.nvidiaApiKey || undefined,
        }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        if (audioRef.current) {
          audioRef.current.pause();
        }
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => URL.revokeObjectURL(url);
        await audio.play().catch(() => {});
        return;
      }
    } catch {}

    // Browser Web Speech Synthesis fallback
    try {
      if ("speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.05;
        window.speechSynthesis.speak(utter);
      }
    } catch {}
  };

  const fetchNextQuestion = async () => {
    if (isBusy) return;
    setIsBusy(true);
    setError(null);
    setLastFeedback(null);
    setTranscriptDraft("");
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "voice_quiz_turn",
          subAction: "next_question",
          syllabus,
          previousQuestions: spokenHistory,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.question) {
        setError(data.error || "Could not load voice quiz question.");
        return;
      }
      setCurrentQuestion(data.question);
      setCurrentSubtopicId(data.subtopicId || "");
      setCurrentSubtopicTitle(data.subtopicTitle || syllabus.title);
      setHint(data.hint || "");
      setSpokenHistory((prev) => [...prev.slice(-5), data.question]);
      speakText(data.question);
    } catch {
      setError("Network error starting voice quiz.");
    } finally {
      setIsBusy(false);
    }
  };

  useEffect(() => {
    fetchNextQuestion();
    return () => {
      if (audioRef.current) audioRef.current.pause();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syllabus.id]);

  const submitSpokenAnswer = async (answerText: string) => {
    const cleaned = answerText.trim();
    if (!cleaned || isBusy) return;
    setIsBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "voice_quiz_turn",
          subAction: "grade_answer",
          syllabus,
          subtopicId: currentSubtopicId,
          subtopicTitle: currentSubtopicTitle,
          question: currentQuestion,
          spokenAnswer: cleaned,
          previousQuestions: spokenHistory,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to grade answer.");
        return;
      }
      const passed = Boolean(data.passed);
      if (currentSubtopicId) {
        onSubtopicResult(currentSubtopicId, passed);
      }
      const feedbackText = String(data.spokenFeedback || "");
      setLastFeedback({ passed, text: feedbackText });
      if (data.nextQuestion) {
        setCurrentQuestion(data.nextQuestion);
        setCurrentSubtopicId(data.nextSubtopicId || currentSubtopicId);
        setCurrentSubtopicTitle(
          data.nextSubtopicTitle || currentSubtopicTitle
        );
        setHint("");
        setSpokenHistory((prev) => [...prev.slice(-5), data.nextQuestion]);
        speakText(`${feedbackText} Next question: ${data.nextQuestion}`);
      } else {
        speakText(feedbackText);
      }
      setTranscriptDraft("");
    } catch {
      setError("Network error grading voice answer.");
    } finally {
      setIsBusy(false);
    }
  };

  const toggleMic = () => {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstanceLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstanceLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRec) {
      setError(
        "Voice recognition is not supported in this browser — type your answer below."
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = "en-US";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const spoken = event.results?.[0]?.[0]?.transcript || "";
        setTranscriptDraft(spoken);
        if (spoken.trim()) {
          submitSpokenAnswer(spoken);
        }
      };
      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);
      recognitionRef.current = rec;
      setIsListening(true);
      rec.start();
    } catch {
      setIsListening(false);
      setError("Could not start microphone — type your answer below.");
    }
  };

  return (
    <div className="rounded-3xl border theme-panel p-6 sm:p-8 shadow-2xl space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono font-bold uppercase tracking-wider text-primary">
            Hands-Free Verbal Recall
          </div>
          <h3 className="text-base sm:text-lg font-bold text-white">
            Quiz Me Out Loud — {currentSubtopicTitle || syllabus.title}
          </h3>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:text-white"
          >
            {muted ? (
              <>
                <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                <span>Muted</span>
              </>
            ) : (
              <>
                <Volume2 className="h-3.5 w-3.5 text-primary" />
                <span>Voice On</span>
              </>
            )}
          </button>

          {currentQuestion && (
            <button
              type="button"
              onClick={() => speakText(currentQuestion)}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white/75 hover:text-white"
            >
              Replay
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {lastFeedback && (
        <div
          className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm ${
            lastFeedback.passed
              ? "border-emerald-400/40 bg-emerald-950/30 text-emerald-200"
              : "border-amber-400/40 bg-amber-950/30 text-amber-200"
          }`}
        >
          {lastFeedback.text}
        </div>
      )}

      {/* Question Stage */}
      <div className="rounded-2xl border border-white/12 bg-black/45 p-5 sm:p-6 text-center space-y-3">
        {isBusy && !currentQuestion ? (
          <div className="py-4 flex items-center justify-center gap-2 text-xs text-white/70">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Preparing question...</span>
          </div>
        ) : (
          <>
            <p className="text-base sm:text-lg font-semibold text-white leading-relaxed max-w-2xl mx-auto">
              {currentQuestion || "Click Next Question to begin."}
            </p>
            {hint && (
              <p className="text-xs text-amber-200/80">Hint: {hint}</p>
            )}
          </>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-400/35 bg-rose-950/25 px-3.5 py-2 text-xs text-rose-200">
          {error}
        </div>
      )}

      {/* Mic + Text Fallback */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
        <button
          type="button"
          disabled={isBusy}
          onClick={toggleMic}
          className={`inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3 text-xs sm:text-sm font-bold transition-all shrink-0 ${
            isListening
              ? "bg-rose-500 text-white animate-pulse"
              : "bg-primary text-black hover:brightness-110 shadow-neon"
          }`}
        >
          {isListening ? (
            <>
              <MicOff className="h-4 w-4" />
              <span>Listening... Tap to Stop</span>
            </>
          ) : (
            <>
              <Mic className="h-4 w-4" />
              <span>Speak Answer</span>
            </>
          )}
        </button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitSpokenAnswer(transcriptDraft);
          }}
          className="flex-1 flex items-center gap-2"
        >
          <input
            type="text"
            value={transcriptDraft}
            onChange={(e) => setTranscriptDraft(e.target.value)}
            disabled={isBusy}
            placeholder="Or type your answer..."
            className="flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 py-2.5 text-xs sm:text-sm text-white placeholder:text-white/35 focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={!transcriptDraft.trim() || isBusy}
            className="rounded-xl border border-primary/45 bg-primary/20 px-3.5 py-2.5 text-xs font-bold text-highlight hover:bg-primary/30 disabled:opacity-40"
          >
            {isBusy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
          </button>
        </form>

        <button
          type="button"
          disabled={isBusy}
          onClick={fetchNextQuestion}
          className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-xs font-semibold text-white/75 hover:text-white shrink-0"
        >
          <span>Skip</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
};

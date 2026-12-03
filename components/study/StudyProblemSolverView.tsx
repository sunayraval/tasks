"use client";

import React, { useRef, useState } from "react";
import {
  AIProvider,
  StudyAttachment,
  StudyFlashcard,
  StudyMistakeEntry,
  StudySolverTurn,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  BookmarkPlus,
  CheckCircle2,
  FileUp,
  HelpCircle,
  Loader2,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  Trophy,
  X,
} from "lucide-react";

interface StudyProblemSolverViewProps {
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onShowToast: (msg: string) => void;
  onSaveFlashcard?: (card: StudyFlashcard) => void;
  onSaveMistake?: (mistake: StudyMistakeEntry) => void;
}

export const StudyProblemSolverView: React.FC<StudyProblemSolverViewProps> = ({
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onShowToast,
  onSaveFlashcard,
  onSaveMistake,
}) => {
  const [problemText, setProblemText] = useState("");
  const [attachments, setAttachments] = useState<StudyAttachment[]>([]);
  const [turns, setTurns] = useState<StudySolverTurn[]>([]);
  const [attemptInput, setAttemptInput] = useState("");
  const [started, setStarted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [pendingMistake, setPendingMistake] = useState<{
    question: string;
    yourAnswer: string;
    correctAnswer: string;
    whyMissed: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAttachFiles = (files: FileList | null) => {
    if (!files) return;
    Array.from(files)
      .slice(0, 2)
      .forEach((file) => {
        if (file.size > 10 * 1024 * 1024) {
          onShowToast(`${file.name} exceeds 10MB limit.`);
          return;
        }
        const reader = new FileReader();
        reader.onload = () => {
          const result = String(reader.result || "");
          const base64 = result.includes(",") ? result.split(",")[1] : result;
          setAttachments((prev) => [
            ...prev.slice(0, 1),
            {
              id: `sol-att-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              name: file.name,
              mimeType: file.type || "image/png",
              base64Data: base64,
              sizeBytes: file.size,
            },
          ]);
        };
        reader.readAsDataURL(file);
      });
  };

  const sendSolverStep = async (studentAttempt: string, isInitial = false) => {
    if (loading) return;
    if (isInitial && !problemText.trim() && attachments.length === 0) return;

    const nextTurns: StudySolverTurn[] = isInitial
      ? []
      : [
          ...turns,
          {
            id: `su-${Date.now()}`,
            role: "user",
            content: studentAttempt,
          },
        ];

    if (!isInitial) {
      setTurns(nextTurns);
      setAttemptInput("");
    } else {
      setStarted(true);
      setTurns([]);
      setPendingMistake(null);
    }

    setLoading(true);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "solver_turn",
          problemText: problemText.trim(),
          attachments,
          studentAttempt,
          history: nextTurns.map((t) => ({ role: t.role, content: t.content })),
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.reply) {
        onShowToast(data.error || "Solver request failed.");
        return;
      }

      const aiTurn: StudySolverTurn = {
        id: `sa-${Date.now()}`,
        role: "assistant",
        content: String(data.reply),
        stepCheck: data.stepCheck || null,
        suggestedFlashcard: data.suggestedFlashcard || null,
      };
      setTurns([...nextTurns, aiTurn]);
      if (data.mistakeSummary) {
        setPendingMistake(data.mistakeSummary);
      }
    } catch {
      onShowToast("Network error contacting solver.");
    } finally {
      setLoading(false);
    }
  };

  const handleReset = () => {
    setStarted(false);
    setTurns([]);
    setProblemText("");
    setAttachments([]);
    setAttemptInput("");
    setPendingMistake(null);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border theme-panel p-5 sm:p-6 shadow-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-primary/40 bg-primary/15">
              <HelpCircle className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-white">
                Stuck on a Problem? Guided Socratic Solver
              </h2>
              <p className="text-xs text-white/55">
                Drop one tough homework/exam problem or screenshot — Flo guides you line by line without spoiling the answer.
              </p>
            </div>
          </div>

          {started && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>New Problem</span>
            </button>
          )}
        </div>

        {/* Problem Input Card */}
        <div className="rounded-2xl border border-white/15 bg-black/45 p-4 space-y-3">
          <textarea
            value={problemText}
            onChange={(e) => setProblemText(e.target.value)}
            rows={started ? 2 : 3}
            placeholder="Paste the exact problem statement or describe where you got stuck..."
            className="w-full resize-none bg-transparent text-xs sm:text-sm text-white placeholder:text-white/35 focus:outline-none leading-relaxed"
          />

          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {attachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/40 bg-primary/15 px-3 py-1 text-xs text-highlight"
                >
                  <span className="truncate max-w-[180px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachments((p) => p.filter((x) => x.id !== att.id))
                    }
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                onChange={(e) => {
                  handleAttachFiles(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/80 hover:border-primary/45 hover:text-white"
              >
                <FileUp className="h-3.5 w-3.5 text-primary" />
                <span>Attach Problem / Scratch Work Photo</span>
              </button>
            </div>

            {!started && (
              <button
                type="button"
                disabled={
                  loading || (!problemText.trim() && attachments.length === 0)
                }
                onClick={() =>
                  sendSolverStep(
                    "I'm stuck starting this problem. Give me just the first nudge.",
                    true
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-40 shadow-neon"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                <span>Start Guided Solve</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Socratic Conversation Thread */}
      {started && (
        <div className="space-y-3">
          {turns.map((turn) => (
            <div
              key={turn.id}
              className={`rounded-2xl border p-4 space-y-2.5 ${
                turn.role === "user"
                  ? "border-primary/30 bg-primary/10 ml-6"
                  : "theme-panel mr-2"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-white/55">
                  {turn.role === "user" ? "Your Step / Question" : "Flo Solver"}
                </span>
                {turn.stepCheck === "correct" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" />
                    Step Verified
                  </span>
                )}
                {turn.stepCheck === "nudge" && (
                  <span className="rounded-full border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
                    Check This Line
                  </span>
                )}
                {turn.stepCheck === "solved" && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-500/25 px-2.5 py-0.5 text-[10px] font-bold text-emerald-200">
                    <Trophy className="h-3 w-3" />
                    Problem Solved
                  </span>
                )}
              </div>

              <div className="text-xs sm:text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap">
                {renderStudyInline(turn.content)}
              </div>

              {turn.suggestedFlashcard && onSaveFlashcard && (
                <div className="pt-2 border-t border-white/10 flex flex-wrap items-center justify-between gap-2">
                  <div className="text-[11px] text-white/70">
                    <span className="font-semibold text-highlight">
                      Suggested card:{" "}
                    </span>
                    {turn.suggestedFlashcard.front}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSaveFlashcard({
                        id: `fc-${Date.now()}-${Math.random()
                          .toString(36)
                          .slice(2, 6)}`,
                        tag: "Homework Solver",
                        front: turn.suggestedFlashcard!.front,
                        back: turn.suggestedFlashcard!.back,
                        box: 1,
                        reviewCount: 0,
                      });
                      onShowToast("Saved flashcard from solver!");
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/15 px-2.5 py-1 text-[11px] font-semibold text-highlight hover:bg-primary/25"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Save Flashcard</span>
                  </button>
                </div>
              )}
            </div>
          ))}

          {pendingMistake && onSaveMistake && (
            <div className="rounded-xl border border-amber-400/35 bg-amber-950/25 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-amber-200">
                Mistake spotted: {pendingMistake.whyMissed}
              </span>
              <button
                type="button"
                onClick={() => {
                  onSaveMistake({
                    id: `mk-${Date.now()}`,
                    source: "solver",
                    question: pendingMistake.question,
                    yourAnswer: pendingMistake.yourAnswer,
                    correctAnswer: pendingMistake.correctAnswer,
                    whyMissed: pendingMistake.whyMissed,
                    createdAt: new Date().toISOString(),
                  });
                  setPendingMistake(null);
                  onShowToast("Saved to Mistake Notebook");
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-black"
              >
                <BookmarkPlus className="h-3 w-3" />
                <span>Log to Mistakes</span>
              </button>
            </div>
          )}

          {/* Quick Chips + Next Step Input */}
          <div className="rounded-2xl border theme-panel p-3 space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {[
                "Give me a small hint",
                "Check my attached work",
                "Show final answer & full steps",
              ].map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={loading}
                  onClick={() => sendSolverStep(chip)}
                  className="rounded-full border border-white/12 bg-white/5 px-3 py-1 text-[11px] text-white/75 hover:border-primary/45 hover:text-white disabled:opacity-40"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (attemptInput.trim()) sendSolverStep(attemptInput.trim());
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={attemptInput}
                onChange={(e) => setAttemptInput(e.target.value)}
                disabled={loading}
                placeholder="Type your next step, equation, or question..."
                className="flex-1 rounded-xl border border-white/15 bg-black/45 px-3.5 py-2 text-xs sm:text-sm text-white placeholder:text-white/35 focus:border-primary focus:outline-none"
              />
              <button
                type="submit"
                disabled={!attemptInput.trim() || loading}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black disabled:opacity-40"
              >
                {loading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Send className="h-3.5 w-3.5" />
                )}
                <span>Send Step</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

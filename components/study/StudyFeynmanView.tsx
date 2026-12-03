"use client";

import React, { useMemo, useRef, useState } from "react";
import {
  AIProvider,
  StudyAttachment,
  StudyFeynmanEvaluation,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  AlertCircle,
  Brain,
  CheckCircle2,
  FileUp,
  Loader2,
  Send,
  Sparkles,
  X,
} from "lucide-react";

interface StudyFeynmanViewProps {
  syllabus: StudySyllabus;
  activeSubtopicId?: string | null;
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onShowToast: (msg: string) => void;
  onSubtopicResult: (subtopicId: string, passed: boolean) => void;
}

export const StudyFeynmanView: React.FC<StudyFeynmanViewProps> = ({
  syllabus,
  activeSubtopicId,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onShowToast,
  onSubtopicResult,
}) => {
  const allSubtopics = useMemo(
    () =>
      syllabus.modules.flatMap((m) =>
        m.subtopics.map((s) => ({ ...s, moduleTitle: m.title }))
      ),
    [syllabus.modules]
  );

  const [selectedSubId, setSelectedSubId] = useState<string>(
    activeSubtopicId || allSubtopics[0]?.id || ""
  );
  const [explanation, setExplanation] = useState("");
  const [scratchAttachments, setScratchAttachments] = useState<
    StudyAttachment[]
  >([]);
  const [loading, setLoading] = useState(false);
  const [evaluation, setEvaluation] = useState<StudyFeynmanEvaluation | null>(
    null
  );
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedSub =
    allSubtopics.find((s) => s.id === selectedSubId) || allSubtopics[0] || null;

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    files.slice(0, 2).forEach((file) => {
      if (file.size > 10 * 1024 * 1024) {
        onShowToast(`${file.name} exceeds 10MB limit.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || "");
        const base64 = result.includes(",") ? result.split(",")[1] : result;
        setScratchAttachments((prev) => [
          ...prev.slice(0, 1),
          {
            id: `feyn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            name: file.name,
            mimeType: file.type || "image/png",
            base64Data: base64,
            sizeBytes: file.size,
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const handleEvaluate = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!explanation.trim() && scratchAttachments.length === 0) return;
    if (loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "feynman_evaluate",
          syllabus,
          subtopicTitle: selectedSub?.title || syllabus.title,
          explanationText: explanation.trim(),
          attachments: scratchAttachments,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.evaluation) {
        setError(data.error || data.message || "Could not evaluate explanation.");
        return;
      }
      const ev = data.evaluation as StudyFeynmanEvaluation;
      setEvaluation(ev);
      if (selectedSub) {
        onSubtopicResult(selectedSub.id, ev.clarityScore >= 80);
      }
    } catch {
      setError("Network error while evaluating Feynman explanation.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border theme-panel p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-primary/40 bg-primary/15">
              <Brain className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                Feynman Teach-It-Back Mode
              </h3>
              <p className="text-[11px] text-white/55">
                Explain a concept in plain words or drop a photo of your scratch work — Flo finds the exact gap.
              </p>
            </div>
          </div>

          <select
            value={selectedSubId}
            onChange={(e) => {
              setSelectedSubId(e.target.value);
              setEvaluation(null);
            }}
            className="rounded-xl border border-white/15 bg-black/60 px-3 py-1.5 text-xs text-white focus:border-primary focus:outline-none max-w-xs"
          >
            {allSubtopics.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </div>

        <form onSubmit={handleEvaluate} className="space-y-3">
          <textarea
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            rows={4}
            placeholder={`Explain "${selectedSub?.title || syllabus.title}" as if teaching a classmate from scratch — include the main intuition, rule/formula, and when it applies...`}
            className="w-full rounded-2xl border border-white/15 bg-black/45 p-4 text-xs sm:text-sm text-white placeholder:text-white/35 focus:border-primary focus:outline-none leading-relaxed"
          />

          {/* Attached Scratch Work Pills */}
          {scratchAttachments.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {scratchAttachments.map((att) => (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-primary/35 bg-primary/15 px-3 py-1 text-xs text-highlight"
                >
                  <span className="truncate max-w-[180px]">{att.name}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setScratchAttachments((p) =>
                        p.filter((x) => x.id !== att.id)
                      )
                    }
                    className="text-white/60 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-medium text-white/80 hover:border-primary/45 hover:text-white transition-colors"
              >
                <FileUp className="h-3.5 w-3.5 text-primary" />
                <span>Attach Scratch Work / Photo</span>
              </button>
            </div>

            <button
              type="submit"
              disabled={
                loading ||
                (!explanation.trim() && scratchAttachments.length === 0)
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-black hover:brightness-110 disabled:opacity-40 shadow-neon"
            >
              {loading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Analyzing Reasoning...</span>
                </>
              ) : (
                <>
                  <Send className="h-3.5 w-3.5" />
                  <span>Check My Understanding</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-400/40 bg-rose-950/30 p-4 text-xs text-rose-200">
          {error}
        </div>
      )}

      {evaluation && (
        <div className="rounded-2xl border theme-panel p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-white/55">
                Feynman Clarity Score
              </div>
              <div className="flex items-center gap-2.5 mt-0.5">
                <span
                  className={`text-2xl font-extrabold font-mono ${
                    evaluation.clarityScore >= 80
                      ? "text-emerald-300"
                      : evaluation.clarityScore >= 55
                      ? "text-amber-300"
                      : "text-rose-300"
                  }`}
                >
                  {evaluation.clarityScore}%
                </span>
                <span
                  className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold uppercase ${
                    evaluation.verdict === "mastered"
                      ? "border-emerald-400/45 bg-emerald-500/15 text-emerald-200"
                      : evaluation.verdict === "solid_with_gaps"
                      ? "border-amber-400/45 bg-amber-500/15 text-amber-200"
                      : "border-rose-400/45 bg-rose-500/15 text-rose-200"
                  }`}
                >
                  {evaluation.verdict.replace(/_/g, " ")}
                </span>
              </div>
            </div>

            <div className="w-40 h-2 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${evaluation.clarityScore}%`,
                  backgroundColor:
                    evaluation.clarityScore >= 80
                      ? "#34d399"
                      : evaluation.clarityScore >= 55
                      ? "#fbbf24"
                      : "#fb7185",
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {evaluation.whatYouNailed.length > 0 && (
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-950/20 p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>What You Nailed</span>
                </div>
                <ul className="space-y-1.5 text-xs text-zinc-200">
                  {evaluation.whatYouNailed.map((pt, i) => (
                    <li key={i} className="leading-relaxed">
                      • {renderStudyInline(pt)}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {evaluation.gapsOrMistakes.length > 0 && (
              <div className="rounded-xl border border-rose-400/30 bg-rose-950/20 p-4 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-300">
                  <AlertCircle className="h-4 w-4" />
                  <span>Gaps & Subtle Mistakes</span>
                </div>
                <ul className="space-y-1.5 text-xs text-zinc-200">
                  {evaluation.gapsOrMistakes.map((g, i) => (
                    <li key={i} className="leading-relaxed">
                      • {renderStudyInline(g)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 space-y-1">
            <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-highlight">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              Socratic Follow-Up Challenge
            </div>
            <p className="text-xs sm:text-sm text-white leading-relaxed">
              {renderStudyInline(evaluation.socraticFollowUp)}
            </p>
          </div>

          {evaluation.modelExplanation && (
            <div className="rounded-xl border border-white/10 bg-black/35 p-3.5 text-xs text-white/75 space-y-1">
              <div className="font-bold text-white/90">
                Ideal 2-Sentence Explanation:
              </div>
              <p className="leading-relaxed">
                {renderStudyInline(evaluation.modelExplanation)}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

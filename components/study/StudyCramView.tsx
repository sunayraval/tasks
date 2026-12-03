"use client";

import React, { useEffect, useState } from "react";
import {
  AIProvider,
  StudyAttachment,
  StudyCramSheet,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  AlertTriangle,
  BookOpen,
  FileText,
  Lightbulb,
  Loader2,
  RefreshCw,
  Sigma,
  Sparkles,
} from "lucide-react";

interface StudyCramViewProps {
  syllabus: StudySyllabus;
  attachments: StudyAttachment[];
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "lite" | "flash" | "pro";
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onSaveCramSheet: (sheet: StudyCramSheet) => void;
}

export const StudyCramView: React.FC<StudyCramViewProps> = ({
  syllabus,
  attachments,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onSaveCramSheet,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const generateCram = async () => {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_cram",
          syllabus,
          attachments,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.cramSheet) {
        setError(data.error || data.message || "Could not generate cheat sheet.");
        return;
      }
      onSaveCramSheet(data.cramSheet as StudyCramSheet);
    } catch {
      setError("Network error while building cheat sheet.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!syllabus.cramSheet && !loading && !error) {
      generateCram();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syllabus.id]);

  const sheet = syllabus.cramSheet;

  if (loading && !sheet) {
    return (
      <div className="rounded-2xl border theme-panel p-8 text-center space-y-3">
        <Loader2 className="mx-auto h-6 w-6 animate-spin text-primary" />
        <div className="text-sm font-bold text-white">
          Distilling 1-Page Exam Cheat Sheet...
        </div>
        <p className="text-xs text-white/55 max-w-md mx-auto">
          Pulling core formulas, edge cases, and professor exam traps for{" "}
          <span className="text-highlight">{syllabus.title}</span>.
        </p>
      </div>
    );
  }

  if (error && !sheet) {
    return (
      <div className="rounded-2xl border border-rose-400/40 bg-rose-950/30 p-6 flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs sm:text-sm text-rose-200">{error}</div>
        <button
          type="button"
          onClick={generateCram}
          className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3.5 py-2 text-xs font-bold text-black"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Retry Cheat Sheet
        </button>
      </div>
    );
  }

  if (!sheet) return null;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="rounded-2xl border theme-panel p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-primary/40 bg-primary/15">
              <FileText className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-white">
                1-Page Cram Cheat Sheet
              </h3>
              <p className="text-[11px] text-white/55">
                High-yield formulas, definitions & exam traps — scannable in 2 minutes
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={generateCram}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:border-primary/50 hover:text-white transition-colors disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 text-primary" />
            )}
            <span>Regenerate</span>
          </button>
        </div>

        {/* 60-Second Big Picture */}
        <div className="rounded-xl border border-primary/25 bg-primary/[0.08] p-4">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-highlight">
            <Sparkles className="h-3.5 w-3.5 text-primary" />
            60-Second Big Picture
          </div>
          <p className="text-xs sm:text-sm text-zinc-100 leading-relaxed">
            {renderStudyInline(sheet.oneMinuteSummary)}
          </p>
        </div>
      </div>

      {/* Formulas & Laws */}
      {sheet.formulasAndLaws.length > 0 && (
        <div className="rounded-2xl border theme-panel p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-highlight">
            <Sigma className="h-4 w-4 text-primary" />
            <span>High-Yield Formulas & Core Rules</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {sheet.formulasAndLaws.map((f, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-white/12 bg-black/40 p-3.5 space-y-1.5"
              >
                <div className="text-xs font-bold text-white">{f.label}</div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2 text-sm text-highlight overflow-x-auto">
                  {renderStudyInline(f.formula)}
                </div>
                {f.whenToUse && (
                  <p className="text-[11px] text-white/65 leading-relaxed">
                    <span className="font-semibold text-primary">Use when: </span>
                    {renderStudyInline(f.whenToUse)}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Key Terms */}
      {sheet.keyTerms.length > 0 && (
        <div className="rounded-2xl border theme-panel p-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-highlight">
            <BookOpen className="h-4 w-4 text-primary" />
            <span>Core Terms & Definitions</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {sheet.keyTerms.map((item, idx) => (
              <div
                key={idx}
                className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs"
              >
                <div className="font-bold text-white mb-0.5">
                  {renderStudyInline(item.term)}
                </div>
                <div className="text-zinc-300 leading-relaxed">
                  {renderStudyInline(item.definition)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Exam Traps + Mnemonics */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {sheet.examTraps.length > 0 && (
          <div className="rounded-2xl border border-amber-400/30 bg-amber-950/20 p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-300">
              <AlertTriangle className="h-4 w-4 text-amber-400" />
              <span>Exam Traps Professors Love</span>
            </div>
            <div className="space-y-2.5">
              {sheet.examTraps.map((t, idx) => (
                <div
                  key={idx}
                  className="rounded-xl border border-amber-400/20 bg-black/35 p-3 text-xs space-y-1"
                >
                  <div className="font-semibold text-amber-200">
                    Trap: {renderStudyInline(t.trap)}
                  </div>
                  <div className="text-zinc-300">
                    <span className="font-semibold text-emerald-300">Fix: </span>
                    {renderStudyInline(t.howToAvoid)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {sheet.mnemonics.length > 0 && (
          <div className="rounded-2xl border theme-panel p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-highlight">
              <Lightbulb className="h-4 w-4 text-primary" />
              <span>Memory Hooks & Shortcuts</span>
            </div>
            <ul className="space-y-2">
              {sheet.mnemonics.map((m, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2.5 text-xs text-zinc-200"
                >
                  <span className="mt-1 h-1.5 w-1.5 rounded-full bg-primary shrink-0" />
                  <span>{renderStudyInline(m)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
};

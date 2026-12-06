"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AIProvider,
  StudyAttachment,
  StudyAudioBrief,
  StudyCramSheet,
  StudySyllabus,
  WorkspaceConfig,
} from "@/types/taskit";
import { renderStudyInline } from "@/components/study/StudyMarkdown";
import {
  AlertTriangle,
  BookOpen,
  FileText,
  Headphones,
  Lightbulb,
  Loader2,
  Pause,
  Play,
  Printer,
  RefreshCw,
  Sigma,
  SkipForward,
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
  onSaveAudioBrief?: (brief: StudyAudioBrief) => void;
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
  onSaveAudioBrief,
}) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioLoading, setAudioLoading] = useState(false);
  const [isPlayingAudio, setIsPlayingAudio] = useState(false);
  const [activeSegIdx, setActiveSegIdx] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playbackCancelledRef = useRef(false);

  useEffect(() => {
    return () => {
      playbackCancelledRef.current = true;
      if (audioRef.current) audioRef.current.pause();
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const stopBriefPlayback = () => {
    playbackCancelledRef.current = true;
    setIsPlayingAudio(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  };

  const playSegmentAt = async (
    segments: StudyAudioBrief["segments"],
    idx: number
  ) => {
    if (playbackCancelledRef.current || idx >= segments.length) {
      setIsPlayingAudio(false);
      setActiveSegIdx(0);
      return;
    }
    setActiveSegIdx(idx);
    const seg = segments[idx];
    const voice =
      seg.speaker === "Host"
        ? "Kite-DJ-ZeroShot"
        : "Magpie-Multilingual.EN-US.Leo";

    try {
      const res = await fetch("/api/spotify/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: seg.text.slice(0, 380),
          voice,
          nvidiaApiKey: workspaceConfig.nvidiaApiKey || undefined,
        }),
      });
      if (playbackCancelledRef.current) return;
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioRef.current = audio;
        audio.onended = () => {
          URL.revokeObjectURL(url);
          if (!playbackCancelledRef.current) {
            playSegmentAt(segments, idx + 1);
          }
        };
        audio.onerror = () => {
          URL.revokeObjectURL(url);
          if (!playbackCancelledRef.current) {
            playSegmentAt(segments, idx + 1);
          }
        };
        await audio.play();
        return;
      }
    } catch {}

    // Web Speech API fallback
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(seg.text);
      utter.rate = seg.speaker === "Host" ? 1.08 : 1.02;
      utter.onend = () => {
        if (!playbackCancelledRef.current) {
          playSegmentAt(segments, idx + 1);
        }
      };
      window.speechSynthesis.speak(utter);
    } else {
      setIsPlayingAudio(false);
    }
  };

  const handleGenerateAudioBrief = async () => {
    if (audioLoading) return;
    stopBriefPlayback();
    setAudioLoading(true);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "generate_audio_brief",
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
      if (res.ok && data.audioBrief) {
        const brief = data.audioBrief as StudyAudioBrief;
        onSaveAudioBrief?.(brief);
        if (brief.segments.length > 0) {
          playbackCancelledRef.current = false;
          setIsPlayingAudio(true);
          playSegmentAt(brief.segments, 0);
        }
      }
    } finally {
      setAudioLoading(false);
    }
  };

  const handlePrintPdf = (cramSheet: StudyCramSheet) => {
    if (typeof window === "undefined") return;
    const esc = (s: string) =>
      s
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
    const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<title>${esc(syllabus.title)} — Cram Cheat Sheet</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #111; max-width: 820px; margin: 24px auto; padding: 0 20px; line-height: 1.45; }
  h1 { font-size: 20px; margin: 0 0 4px; border-bottom: 2px solid #111; padding-bottom: 6px; }
  h2 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.06em; margin: 18px 0 8px; color: #334155; }
  .summary { background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; font-size: 13px; }
  .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 9px 11px; font-size: 12px; break-inside: avoid; }
  .formula { font-family: ui-monospace, Menlo, monospace; background: #f1f5f9; padding: 4px 6px; border-radius: 4px; margin: 4px 0; }
  ul { margin: 0; padding-left: 18px; font-size: 12px; }
  li { margin-bottom: 4px; }
</style>
</head>
<body>
  <h1>${esc(syllabus.title)} — Cram Cheat Sheet</h1>
  <div class="summary"><strong>60-Second Big Picture:</strong> ${esc(cramSheet.oneMinuteSummary)}</div>
  ${
    cramSheet.formulasAndLaws.length > 0
      ? `<h2>Formulas &amp; Rules</h2><div class="grid">${cramSheet.formulasAndLaws
          .map(
            (f) =>
              `<div class="card"><strong>${esc(f.label)}</strong><div class="formula">${esc(
                f.formula
              )}</div><div>${esc(f.whenToUse)}</div></div>`
          )
          .join("")}</div>`
      : ""
  }
  ${
    cramSheet.keyTerms.length > 0
      ? `<h2>Key Terms</h2><div class="grid">${cramSheet.keyTerms
          .map(
            (t) =>
              `<div class="card"><strong>${esc(t.term)}:</strong> ${esc(
                t.definition
              )}</div>`
          )
          .join("")}</div>`
      : ""
  }
  ${
    cramSheet.examTraps.length > 0
      ? `<h2>Exam Traps</h2><ul>${cramSheet.examTraps
          .map(
            (tr) =>
              `<li><strong>Trap:</strong> ${esc(tr.trap)} — <strong>Fix:</strong> ${esc(
                tr.howToAvoid
              )}</li>`
          )
          .join("")}</ul>`
      : ""
  }
  ${
    cramSheet.mnemonics.length > 0
      ? `<h2>Memory Hooks</h2><ul>${cramSheet.mnemonics
          .map((m) => `<li>${esc(m)}</li>`)
          .join("")}</ul>`
      : ""
  }
</body>
</html>`;
    const win = window.open("", "_blank", "width=900,height=700");
    if (win) {
      win.document.open();
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
    }
  };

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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handlePrintPdf(sheet)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-white/80 hover:border-primary/50 hover:text-white transition-colors"
              title="Print or Save as PDF"
            >
              <Printer className="h-3.5 w-3.5 text-primary" />
              <span>Print / PDF</span>
            </button>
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
        </div>

        {/* 2-Minute Audio Cram Brief Player */}
        <div className="rounded-xl border border-white/12 bg-black/40 p-3.5 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-white">
              <Headphones className="h-4 w-4 text-primary" />
              <span>2-Minute Audio Cram Brief</span>
            </div>

            <div className="flex items-center gap-2">
              {syllabus.audioBrief && syllabus.audioBrief.segments.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlayingAudio) {
                        stopBriefPlayback();
                      } else {
                        playbackCancelledRef.current = false;
                        setIsPlayingAudio(true);
                        playSegmentAt(
                          syllabus.audioBrief!.segments,
                          activeSegIdx
                        );
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1 text-[11px] font-bold text-black"
                  >
                    {isPlayingAudio ? (
                      <>
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3 fill-current" />
                        <span>Play Brief</span>
                      </>
                    )}
                  </button>
                  {isPlayingAudio && (
                    <button
                      type="button"
                      onClick={() => {
                        if (audioRef.current) audioRef.current.pause();
                        if (
                          typeof window !== "undefined" &&
                          "speechSynthesis" in window
                        ) {
                          window.speechSynthesis.cancel();
                        }
                        playSegmentAt(
                          syllabus.audioBrief!.segments,
                          activeSegIdx + 1
                        );
                      }}
                      className="rounded-lg border border-white/15 bg-white/5 p-1 text-white/75 hover:text-white"
                      title="Next segment"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                    </button>
                  )}
                </>
              )}
              <button
                type="button"
                disabled={audioLoading}
                onClick={handleGenerateAudioBrief}
                className="inline-flex items-center gap-1 rounded-lg border border-primary/40 bg-primary/15 px-2.5 py-1 text-[11px] font-semibold text-highlight hover:bg-primary/25 disabled:opacity-50"
              >
                {audioLoading ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" />
                    <span>Scripting...</span>
                  </>
                ) : (
                  <span>
                    {syllabus.audioBrief ? "Regenerate Audio" : "Generate Audio Brief"}
                  </span>
                )}
              </button>
            </div>
          </div>

          {syllabus.audioBrief && syllabus.audioBrief.segments.length > 0 && (
            <div className="space-y-1 max-h-36 overflow-y-auto pr-1">
              {syllabus.audioBrief.segments.map((seg, sIdx) => (
                <div
                  key={sIdx}
                  onClick={() => {
                    stopBriefPlayback();
                    playbackCancelledRef.current = false;
                    setIsPlayingAudio(true);
                    playSegmentAt(syllabus.audioBrief!.segments, sIdx);
                  }}
                  className={`cursor-pointer rounded-lg px-2.5 py-1.5 text-[11px] transition-colors ${
                    isPlayingAudio && activeSegIdx === sIdx
                      ? "bg-primary/20 border border-primary/40 text-white"
                      : "text-white/65 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <span className="font-mono font-bold text-primary mr-1.5">
                    {seg.speaker}:
                  </span>
                  <span>{seg.text}</span>
                </div>
              ))}
            </div>
          )}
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

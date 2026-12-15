"use client";

import React, { useEffect, useRef, useState } from "react";
import { ProWritePersonalMemory, countWords } from "@/types/prowrite";
import { WorkspaceConfig } from "@/types/taskit";
import {
  Brain,
  Check,
  FileUp,
  Minimize2,
  Sparkles,
  X,
} from "lucide-react";

interface ProWriteMemoryModalProps {
  isOpen: boolean;
  memory: ProWritePersonalMemory | null | undefined;
  activeDocTitle: string;
  useMemoryInActiveDoc: boolean;
  workspaceConfig: WorkspaceConfig;
  effectiveApiKey: string;
  onSaveMemory: (next: ProWritePersonalMemory) => void;
  onToggleUseInActiveDoc: (enabled: boolean) => void;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

export const ProWriteMemoryModal: React.FC<ProWriteMemoryModalProps> = ({
  isOpen,
  memory,
  activeDocTitle,
  useMemoryInActiveDoc,
  workspaceConfig,
  effectiveApiKey,
  onSaveMemory,
  onToggleUseInActiveDoc,
  onClose,
  onShowToast,
}) => {
  const [rawBragSheet, setRawBragSheet] = useState(memory?.rawBragSheet || "");
  const [condensedBank, setCondensedBank] = useState(
    memory?.condensedBank || ""
  );
  const [voiceNotes, setVoiceNotes] = useState(memory?.voiceNotes || "");
  const [activeView, setActiveView] = useState<"raw" | "condensed">(
    memory?.condensedBank?.trim() ? "condensed" : "raw"
  );
  const [isCondensing, setIsCondensing] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRawBragSheet(memory?.rawBragSheet || "");
    setCondensedBank(memory?.condensedBank || "");
    setVoiceNotes(memory?.voiceNotes || "");
    setActiveView(memory?.condensedBank?.trim() ? "condensed" : "raw");
  }, [isOpen, memory]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const rawWords = countWords(rawBragSheet);
  const condensedWords = countWords(condensedBank);
  const savedPct =
    rawWords > condensedWords && condensedWords > 0
      ? Math.round(((rawWords - condensedWords) / rawWords) * 100)
      : 0;

  const handleImportTextFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const txt = await file.text();
      const merged = rawBragSheet.trim()
        ? `${rawBragSheet.trim()}\n\n${txt.trim()}`
        : txt.trim();
      setRawBragSheet(merged.slice(0, 16000));
      setActiveView("raw");
      onShowToast?.(`Imported "${file.name}" into Brag Sheet`);
    } catch {
      onShowToast?.("Could not read text file.");
    }
  };

  const handleCondense = async () => {
    if (!rawBragSheet.trim() || isCondensing) return;
    setIsCondensing(true);
    try {
      const res = await fetch("/api/prowrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "condense_brag_sheet",
          rawBragSheet,
          voiceNotes,
          aiProvider: workspaceConfig.aiProvider,
          nvidiaModel: workspaceConfig.nvidiaModel,
          geminiModel: workspaceConfig.geminiModel,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onShowToast?.(data.error || "Could not condense brag sheet.");
        return;
      }
      if (data.condensedBank) {
        const nextBank = String(data.condensedBank).trim();
        setCondensedBank(nextBank);
        setActiveView("condensed");
        onSaveMemory({
          rawBragSheet: rawBragSheet.trim(),
          condensedBank: nextBank,
          voiceNotes: voiceNotes.trim(),
          updatedAt: new Date().toISOString(),
        });
        onShowToast?.("Condensed Brag Sheet into token-smart Coach Memory");
      }
    } catch {
      onShowToast?.("Network error condensing brag sheet.");
    } finally {
      setIsCondensing(false);
    }
  };

  const handleSaveAndClose = () => {
    onSaveMemory({
      rawBragSheet: rawBragSheet.trim(),
      condensedBank: condensedBank.trim() || undefined,
      voiceNotes: voiceNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    });
    onShowToast?.("Saved Personal Coach Memory");
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="prowrite-memory-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleSaveAndClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-md p-4"
    >
      <div className="w-full max-w-2xl rounded-3xl border border-white/[0.12] bg-[#0c0e14] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-white/[0.06] text-white shrink-0">
              <Brain className="w-4 h-4 text-primary" />
            </div>
            <div className="min-w-0">
              <h3
                id="prowrite-memory-title"
                className="text-sm font-semibold text-white truncate"
              >
                Coach Personal Memory &amp; Brag Sheet
              </h3>
              <p className="text-[11px] text-white/45 truncate">
                Shared across all your writings so your coach knows your real
                stories, activities &amp; voice
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveAndClose}
            className="rounded-full p-1.5 text-white/45 hover:text-white hover:bg-white/[0.08] transition-colors"
            title="Save & close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Per-Document Active Toggle */}
          <div className="flex items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.025] px-4 py-3">
            <div className="min-w-0">
              <div className="text-xs font-medium text-white truncate">
                Use Personal Memory in &ldquo;{activeDocTitle || "Untitled"}&rdquo;
              </div>
              <div className="text-[11px] text-white/45">
                Turn off for impersonal academic papers where your brag sheet
                isn&apos;t relevant
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={useMemoryInActiveDoc}
              onClick={() => onToggleUseInActiveDoc(!useMemoryInActiveDoc)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                useMemoryInActiveDoc ? "bg-emerald-400" : "bg-white/15"
              }`}
            >
              <span
                className={`inline-block h-4 w-4 rounded-full bg-black transition-transform ${
                  useMemoryInActiveDoc ? "translate-x-6" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          {/* Segmented Switch: Raw Brag Sheet vs Token-Smart Condensed Bank */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setActiveView("raw")}
                  className={`rounded-full px-3 py-1 font-medium transition-colors ${
                    activeView === "raw"
                      ? "bg-white text-black font-semibold"
                      : "text-white/55 hover:text-white"
                  }`}
                >
                  Full Brag Sheet ({rawWords}w)
                </button>
                <button
                  type="button"
                  onClick={() => setActiveView("condensed")}
                  className={`rounded-full px-3 py-1 font-medium transition-colors ${
                    activeView === "condensed"
                      ? "bg-white text-black font-semibold"
                      : "text-white/55 hover:text-white"
                  }`}
                >
                  Condensed Memory ({condensedWords}w)
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.md"
                  className="hidden"
                  onChange={(e) => {
                    void handleImportTextFile(e.target.files);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.04] hover:bg-white/[0.10] px-3 py-1 text-[11px] text-white/75 transition-colors"
                >
                  <FileUp className="w-3 h-3" />
                  <span>Import .txt / .md</span>
                </button>

                <button
                  type="button"
                  disabled={!rawBragSheet.trim() || isCondensing}
                  onClick={() => void handleCondense()}
                  className="inline-flex items-center gap-1 rounded-full border border-emerald-400/35 bg-emerald-500/[0.12] hover:bg-emerald-500/[0.20] disabled:opacity-35 px-3 py-1 text-[11px] font-medium text-emerald-200 transition-colors"
                  title="Distill a long brag sheet or resume into a dense ~250-word memory bank so every coach turn saves tokens"
                >
                  <Minimize2 className="w-3 h-3" />
                  <span>
                    {isCondensing ? "Condensing…" : "Auto-Condense"}
                  </span>
                </button>
              </div>
            </div>

            {activeView === "raw" ? (
              <textarea
                rows={9}
                value={rawBragSheet}
                onChange={(e) => setRawBragSheet(e.target.value)}
                placeholder={`Paste your brag sheet, Common App activities, resume bullets, proudest projects, defining moments/failures, research, jobs, or quirky hobbies here…\n\ne.g.\n- Co-founded school robotics software team; broke steering servo 12 hrs before regionals and rebuilt PID loop overnight\n- Jazz pianist for 7 years; play nursing home Sunday sets\n- Summer NLP research intern studying code-switching`}
                className="w-full rounded-2xl border border-white/[0.10] bg-black/40 p-4 text-xs sm:text-[13px] text-white placeholder:text-white/30 focus:outline-none focus:border-white/25 leading-relaxed resize-y"
              />
            ) : (
              <div className="space-y-2">
                {savedPct > 0 && (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/[0.08] px-3 py-0.5 text-[11px] font-mono text-emerald-200">
                    <Sparkles className="w-3 h-3" />
                    <span>
                      Token-smart bank active · {savedPct}% smaller than raw
                      brag sheet
                    </span>
                  </div>
                )}
                <textarea
                  rows={9}
                  value={condensedBank}
                  onChange={(e) => setCondensedBank(e.target.value)}
                  placeholder="Click 'Auto-Condense' above (or write your own condensed bullet bank here). When populated, your Coach sends this high-density version on every turn to save tokens while remembering every detail."
                  className="w-full rounded-2xl border border-white/[0.10] bg-black/40 p-4 text-xs sm:text-[13px] text-white placeholder:text-white/30 focus:outline-none focus:border-white/25 leading-relaxed resize-y"
                />
              </div>
            )}
          </div>

          {/* Personal Voice & Style Guardrails */}
          <div className="space-y-1.5">
            <label
              htmlFor="prowrite-voice-notes"
              className="text-[11px] font-medium uppercase tracking-wider text-white/45"
            >
              Personal Voice &amp; Style Notes (Optional)
            </label>
            <input
              id="prowrite-voice-notes"
              type="text"
              value={voiceNotes}
              onChange={(e) => setVoiceNotes(e.target.value)}
              placeholder='e.g. "Witty, reflective, understated — avoid buzzwords like tapestry/passionate; connect CS back to music"'
              className="w-full rounded-xl border border-white/[0.10] bg-black/40 px-3.5 py-2 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-white/25"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-white/[0.08] bg-white/[0.02] flex items-center justify-between gap-3">
          <span className="text-[11px] text-white/40">
            {condensedBank.trim()
              ? `Coach injects Condensed Memory (${condensedWords}w) per turn`
              : rawBragSheet.trim()
              ? `Coach injects Raw Brag Sheet (${rawWords}w) — click Auto-Condense to save tokens`
              : "No personal memory saved yet"}
          </span>

          <button
            type="button"
            onClick={handleSaveAndClose}
            className="inline-flex items-center gap-1.5 rounded-full bg-white text-black hover:bg-zinc-200 px-5 py-2 text-xs font-semibold transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Save Memory</span>
          </button>
        </div>
      </div>
    </div>
  );
};

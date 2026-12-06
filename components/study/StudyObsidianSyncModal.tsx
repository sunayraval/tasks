"use client";

import React, { useEffect, useMemo, useState } from "react";
import { SavedStudyCourse, StudyLessonTurn, StudySyllabus } from "@/types/taskit";
import {
  buildObsidianFilesForCourse,
  clearSavedVaultHandle,
  DirectoryHandleLike,
  downloadCombinedObsidianMarkdown,
  getSavedVaultHandle,
  pickAndSaveObsidianVault,
  supportsDirectVaultSync,
  writeFilesToVaultHandle,
} from "@/utils/obsidianSync";
import {
  CheckCircle2,
  Download,
  FileText,
  FolderOpen,
  FolderSync,
  Link2,
  Loader2,
  Unlink,
  X,
} from "lucide-react";

interface StudyObsidianSyncModalProps {
  open: boolean;
  onClose: () => void;
  activeSyllabus: StudySyllabus | null;
  activeTurns: StudyLessonTurn[];
  savedCourses: SavedStudyCourse[];
  onShowToast: (msg: string) => void;
}

export const StudyObsidianSyncModal: React.FC<StudyObsidianSyncModalProps> = ({
  open,
  onClose,
  activeSyllabus,
  activeTurns,
  savedCourses,
  onShowToast,
}) => {
  const [vaultHandle, setVaultHandle] = useState<DirectoryHandleLike | null>(
    null
  );
  const [scope, setScope] = useState<"current" | "all">(
    activeSyllabus ? "current" : "all"
  );
  const [rootFolderName, setRootFolderName] = useState("Kite Flo");
  const [includeCramSheet, setIncludeCramSheet] = useState(true);
  const [includeMistakes, setIncludeMistakes] = useState(true);
  const [includeFlashcards, setIncludeFlashcards] = useState(true);
  const [includeCrossLinks, setIncludeCrossLinks] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedMsg, setLastSyncedMsg] = useState<string | null>(null);

  const canDirectSync = supportsDirectVaultSync();

  useEffect(() => {
    if (!open) return;
    setScope(activeSyllabus ? "current" : "all");
    setLastSyncedMsg(null);
    if (canDirectSync) {
      void getSavedVaultHandle().then((h) => setVaultHandle(h));
    }
  }, [open, activeSyllabus, canDirectSync]);

  const targetCourses = useMemo<SavedStudyCourse[]>(() => {
    const activeCourse: SavedStudyCourse | null = activeSyllabus
      ? {
          id: activeSyllabus.id,
          syllabus: activeSyllabus,
          turns: activeTurns,
          sessionStarted: true,
          updatedAt: activeSyllabus.updatedAt || new Date().toISOString(),
        }
      : null;

    if (scope === "current" && activeCourse) {
      return [activeCourse];
    }

    const byId = new Map<string, SavedStudyCourse>();
    for (const c of savedCourses) {
      if (c?.id && c?.syllabus) byId.set(c.id, c);
    }
    if (activeCourse) byId.set(activeCourse.id, activeCourse);
    return Array.from(byId.values());
  }, [scope, activeSyllabus, activeTurns, savedCourses]);

  const generatedFiles = useMemo(() => {
    return targetCourses.flatMap((c) =>
      buildObsidianFilesForCourse(c, {
        rootFolderName,
        includeCramSheet,
        includeMistakes,
        includeFlashcards,
        includeCrossLinks,
      })
    );
  }, [
    targetCourses,
    rootFolderName,
    includeCramSheet,
    includeMistakes,
    includeFlashcards,
    includeCrossLinks,
  ]);

  if (!open) return null;

  const handlePickVault = async () => {
    try {
      const h = await pickAndSaveObsidianVault();
      if (h) {
        setVaultHandle(h);
        onShowToast(`Connected Obsidian vault: ${h.name}`);
      }
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      onShowToast("Could not open folder picker.");
    }
  };

  const handleDisconnectVault = async () => {
    await clearSavedVaultHandle();
    setVaultHandle(null);
    onShowToast("Disconnected local vault folder.");
  };

  const handleDirectSync = async () => {
    if (generatedFiles.length === 0) {
      onShowToast("Generate a study syllabus in Flo first to sync.");
      return;
    }
    setSyncing(true);
    try {
      let handle = vaultHandle;
      if (!handle) {
        handle = await pickAndSaveObsidianVault();
        if (!handle) return;
        setVaultHandle(handle);
      }
      const { writtenCount } = await writeFilesToVaultHandle(
        handle,
        generatedFiles
      );
      const msg = `Synced ${writtenCount} Obsidian notes into "${handle.name}/${rootFolderName}"!`;
      setLastSyncedMsg(msg);
      onShowToast(msg);
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return;
      onShowToast(
        err instanceof Error ? err.message : "Failed to write to Obsidian vault."
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleDownloadBundle = () => {
    if (generatedFiles.length === 0) {
      onShowToast("No study courses available to export.");
      return;
    }
    const label =
      targetCourses.length === 1
        ? targetCourses[0].syllabus.title
        : "All Kite Flo Courses";
    downloadCombinedObsidianMarkdown(label, generatedFiles);
    onShowToast(`Downloaded ${generatedFiles.length} formatted Obsidian notes!`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="w-full max-w-2xl rounded-3xl border border-white/[0.12] bg-[#0b0d12]/95 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-violet-400/35 bg-violet-500/15">
              <FolderSync className="h-5 w-5 text-violet-300" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-white">
                Sync Study Material to Obsidian
              </h3>
              <p className="text-xs text-white/50">
                Writes structured `.md` lessons, YAML mastery frontmatter, LaTeX, and `[[wikilinks]]` straight to your vault
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-white/50 hover:bg-white/10 hover:text-white transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Vault Connection Row */}
        <div className="rounded-2xl border border-white/[0.08] bg-white/[0.025] p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="text-xs font-semibold text-white flex items-center gap-2">
              <FolderOpen className="h-4 w-4 text-violet-300" />
              <span>
                {vaultHandle
                  ? `Connected Vault: ${vaultHandle.name}`
                  : canDirectSync
                  ? "Select Your Local Obsidian Vault Folder"
                  : "Portable Markdown Export Mode"}
              </span>
            </div>
            <p className="text-[11px] text-white/50">
              {canDirectSync
                ? "Pick your Obsidian vault folder once — Kite remembers it and writes clean .md files directly to disk."
                : "Your browser doesn't support direct folder writes (Chrome/Edge/Arc do). Use Download .md Bundle below."}
            </p>
          </div>

          {canDirectSync && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handlePickVault}
                className="rounded-xl border border-white/15 bg-white/[0.06] hover:bg-white/12 px-3 py-1.5 text-xs font-medium text-white transition-colors"
              >
                {vaultHandle ? "Change Folder" : "Choose Vault Folder"}
              </button>
              {vaultHandle && (
                <button
                  type="button"
                  onClick={handleDisconnectVault}
                  className="rounded-xl border border-white/10 p-1.5 text-white/45 hover:text-rose-300 hover:border-rose-400/30 transition-colors"
                  title="Disconnect vault"
                >
                  <Unlink className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        {/* Scope & Folder Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-white/45">
              Courses to Sync
            </label>
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/[0.09] bg-black/45 p-1">
              <button
                type="button"
                disabled={!activeSyllabus}
                onClick={() => setScope("current")}
                className={`rounded-lg py-1.5 text-xs font-medium transition-colors disabled:opacity-35 ${
                  scope === "current"
                    ? "bg-white/[0.12] text-white font-semibold"
                    : "text-white/55 hover:text-white"
                }`}
              >
                Current Course
              </button>
              <button
                type="button"
                onClick={() => setScope("all")}
                className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                  scope === "all"
                    ? "bg-white/[0.12] text-white font-semibold"
                    : "text-white/55 hover:text-white"
                }`}
              >
                All ({Math.max(savedCourses.length, activeSyllabus ? 1 : 0)})
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-white/45">
              Subfolder Inside Vault
            </label>
            <input
              type="text"
              value={rootFolderName}
              onChange={(e) => setRootFolderName(e.target.value)}
              placeholder="Kite Flo"
              className="w-full rounded-xl border border-white/12 bg-black/50 px-3 py-2 text-xs text-white focus:border-violet-400/50 focus:outline-none"
            />
          </div>
        </div>

        {/* Include Toggles */}
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              {
                label: "Auto [[Wikilinks]] & Prerequisites",
                checked: includeCrossLinks,
                set: setIncludeCrossLinks,
              },
              {
                label: "Include Cram Sheet",
                checked: includeCramSheet,
                set: setIncludeCramSheet,
              },
              {
                label: "Include Mistake Notebook",
                checked: includeMistakes,
                set: setIncludeMistakes,
              },
              {
                label: "Include Flashcards (Q :: A)",
                checked: includeFlashcards,
                set: setIncludeFlashcards,
              },
            ] as const
          ).map((opt) => (
            <label
              key={opt.label}
              className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2 text-xs text-white/80 cursor-pointer hover:bg-white/[0.04]"
            >
              <input
                type="checkbox"
                checked={opt.checked}
                onChange={(e) => opt.set(e.target.checked)}
                className="rounded accent-violet-400"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>

        {/* Live File Tree Preview */}
        <div className="rounded-2xl border border-white/[0.07] bg-black/45 p-4 space-y-2">
          <div className="flex items-center justify-between text-[11px] font-mono text-white/50">
            <span className="inline-flex items-center gap-1.5">
              <Link2 className="h-3.5 w-3.5 text-violet-300" />
              Vault Structure Preview ({generatedFiles.length} files)
            </span>
            <span>YAML + LaTeX + [[Wikilinks]]</span>
          </div>

          {generatedFiles.length === 0 ? (
            <p className="text-xs text-white/45 py-2">
              Start a course in Flo first to preview its Obsidian vault structure.
            </p>
          ) : (
            <div className="max-h-44 overflow-y-auto space-y-1 pr-1">
              {generatedFiles.slice(0, 24).map((f) => (
                <div
                  key={f.relativePath}
                  className="flex items-center gap-2 text-[11px] font-mono text-zinc-300 truncate"
                >
                  <FileText className="h-3 w-3 text-violet-300/80 shrink-0" />
                  <span className="truncate">{f.relativePath}</span>
                </div>
              ))}
              {generatedFiles.length > 24 && (
                <div className="text-[11px] text-white/45 pl-5">
                  + {generatedFiles.length - 24} more notes…
                </div>
              )}
            </div>
          )}
        </div>

        {lastSyncedMsg && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/12 px-3.5 py-2.5 text-xs text-emerald-200">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>{lastSyncedMsg}</span>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            disabled={generatedFiles.length === 0}
            onClick={handleDownloadBundle}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/10 px-4 py-2 text-xs font-medium text-white transition-colors disabled:opacity-40"
          >
            <Download className="h-3.5 w-3.5 text-white/75" />
            <span>Download .md Bundle</span>
          </button>

          {canDirectSync && (
            <button
              type="button"
              disabled={syncing || generatedFiles.length === 0}
              onClick={handleDirectSync}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-5 py-2 text-xs font-semibold text-black hover:brightness-110 transition-all disabled:opacity-40"
            >
              {syncing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FolderSync className="h-3.5 w-3.5" />
              )}
              <span>
                {syncing
                  ? "Syncing to Vault..."
                  : vaultHandle
                  ? "Sync Now to Vault"
                  : "Select Vault & Sync"}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { UserProfile, WorkspaceConfig } from "@/types/taskit";
import {
  PROWRITE_STAGE_META,
  PROWRITE_STAGE_ORDER,
  ProWriteAgentOperation,
  ProWriteAnnotation,
  ProWriteCoachMessage,
  ProWriteDocument,
  ProWriteProposedEdit,
  ProWriteStage,
  ProWriteState,
  applyProWriteOperations,
  assembleProWriteSectionsText,
  buildProWriteObsidianMarkdown,
  computeProWriteWordCount,
  makeProWriteId,
} from "@/types/prowrite";
import { ProWriteCanvas } from "@/components/prowrite/ProWriteCanvas";
import { ProWriteCoachPanel } from "@/components/prowrite/ProWriteCoachPanel";
import { ProWriteMemoryModal } from "@/components/prowrite/ProWriteMemoryModal";
import {
  Brain,
  Check,
  ExternalLink,
  Feather,
  PanelLeft,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";

const LOCAL_PROWRITE_KEY = "kite_prowrite_state_v1";
const AUTO_COMPACT_THRESHOLD = 8;

interface ProWriteViewProps {
  profile: UserProfile;
  workspaceConfig: WorkspaceConfig;
  hasApiKey: boolean;
  effectiveApiKey: string;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onOpenApiKeySetup: () => void;
  onShowToast?: (msg: string) => void;
}

function createBlankDocument(): ProWriteDocument {
  const now = new Date().toISOString();
  return {
    id: makeProWriteId("doc"),
    title: "Untitled Writing",
    category: "college_essay",
    promptText: "",
    targetWordCount: 250,
    stage: "setup",
    highestStageIdx: 0,
    ideas: [],
    sections: [],
    activeSectionId: null,
    drafts: [],
    coachMessages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function loadLocalProWriteState(): ProWriteState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_PROWRITE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ProWriteState;
    if (parsed && Array.isArray(parsed.documents)) return parsed;
    return null;
  } catch {
    return null;
  }
}

export const ProWriteView: React.FC<ProWriteViewProps> = ({
  workspaceConfig,
  hasApiKey,
  effectiveApiKey,
  onUpdateWorkspaceConfig,
  onOpenApiKeySetup,
  onShowToast,
}) => {
  const [pwState, setPwState] = useState<ProWriteState>(() => {
    const fromCfg = workspaceConfig.prowriteState;
    if (fromCfg && Array.isArray(fromCfg.documents) && fromCfg.documents.length > 0) {
      return fromCfg;
    }
    const fromLocal = loadLocalProWriteState();
    if (fromLocal && fromLocal.documents.length > 0) {
      return fromLocal;
    }
    const starter = createBlankDocument();
    return {
      activeDocId: starter.id,
      documents: [starter],
      updatedAt: starter.updatedAt,
    };
  });

  const [libraryOpen, setLibraryOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(true);
  const [memoryModalOpen, setMemoryModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  const [isCoachLoading, setIsCoachLoading] = useState(false);
  const [quickReplies, setQuickReplies] = useState<string[]>([]);
  const [undoSnapshot, setUndoSnapshot] = useState<ProWriteDocument | null>(
    null
  );

  // Sync external workspaceConfig hydration if newer
  const hydratedOnceRef = useRef(false);
  useEffect(() => {
    if (hydratedOnceRef.current) return;
    const ext = workspaceConfig.prowriteState;
    if (ext && Array.isArray(ext.documents) && ext.documents.length > 0) {
      hydratedOnceRef.current = true;
      setPwState(ext);
    }
  }, [workspaceConfig.prowriteState]);

  // Persist helper (updates local state + localStorage + workspaceConfig)
  const commitState = useCallback(
    (updater: (prev: ProWriteState) => ProWriteState) => {
      setPwState((prev) => {
        const next = updater(prev);
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(LOCAL_PROWRITE_KEY, JSON.stringify(next));
          } catch {
            // ignore storage quota errors
          }
        }
        queueMicrotask(() => {
          onUpdateWorkspaceConfig({ prowriteState: next });
        });
        return next;
      });
    },
    [onUpdateWorkspaceConfig]
  );

  const activeDoc = useMemo(() => {
    return (
      pwState.documents.find((d) => d.id === pwState.activeDocId) ||
      pwState.documents[0] ||
      null
    );
  }, [pwState]);

  const updateActiveDoc = useCallback(
    (updater: (prev: ProWriteDocument) => ProWriteDocument) => {
      if (!activeDoc) return;
      const targetId = activeDoc.id;
      commitState((prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        documents: prev.documents.map((d) =>
          d.id === targetId ? updater(d) : d
        ),
      }));
    },
    [activeDoc, commitState]
  );

  const handleCreateNewDoc = () => {
    const fresh = createBlankDocument();
    setQuickReplies([]);
    setUndoSnapshot(null);
    commitState((prev) => ({
      activeDocId: fresh.id,
      documents: [fresh, ...prev.documents],
      updatedAt: fresh.updatedAt,
    }));
    setLibraryOpen(false);
  };

  const handleDeleteDoc = (id: string) => {
    commitState((prev) => {
      const remaining = prev.documents.filter((d) => d.id !== id);
      if (remaining.length === 0) {
        const fresh = createBlankDocument();
        return {
          activeDocId: fresh.id,
          documents: [fresh],
          updatedAt: fresh.updatedAt,
        };
      }
      return {
        activeDocId:
          prev.activeDocId === id ? remaining[0].id : prev.activeDocId,
        documents: remaining,
        updatedAt: new Date().toISOString(),
      };
    });
    onShowToast?.("Deleted writing");
  };

  const handleNavigateStage = (stage: ProWriteStage) => {
    if (!activeDoc) return;
    const stageIdx = PROWRITE_STAGE_ORDER.indexOf(stage);
    setQuickReplies([]);
    updateActiveDoc((prev) => {
      let fullDraftOverride = prev.fullDraftOverride;
      if (
        (stage === "revising" || stage === "final") &&
        !fullDraftOverride?.trim()
      ) {
        fullDraftOverride = assembleProWriteSectionsText(prev.sections);
      }
      const nextSections =
        stage === "drafting" && prev.sections.length === 0
          ? [
              {
                id: makeProWriteId("sec"),
                title: "Opening Portion",
                goal: "Hook the reader in your authentic voice",
                beats: [],
                content: "",
                status: "writing" as const,
              },
            ]
          : prev.sections;

      return {
        ...prev,
        stage,
        sections: nextSections,
        activeSectionId:
          prev.activeSectionId || nextSections[0]?.id || null,
        fullDraftOverride,
        highestStageIdx: Math.max(prev.highestStageIdx || 0, stageIdx),
        updatedAt: new Date().toISOString(),
      };
    });
  };

  const maybeCompactCoachMemory = async (snapshot: ProWriteDocument) => {
    const msgs = snapshot.coachMessages || [];
    const summarizedUpTo = snapshot.summarizedUpToIdx || 0;
    if (msgs.length - summarizedUpTo < AUTO_COMPACT_THRESHOLD) return;
    const cutoff = msgs.length - 6;
    if (cutoff <= summarizedUpTo) return;

    try {
      const res = await fetch("/api/prowrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "compact_memory",
          existingSummary: snapshot.rollingSummary || "",
          messages: msgs.slice(summarizedUpTo, cutoff),
          aiProvider: workspaceConfig.aiProvider,
          nvidiaModel: workspaceConfig.nvidiaModel,
          geminiModel: workspaceConfig.geminiModel,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.summary) {
        commitState((prev) => ({
          ...prev,
          documents: prev.documents.map((d) =>
            d.id === snapshot.id
              ? {
                  ...d,
                  rollingSummary: String(data.summary),
                  summarizedUpToIdx: cutoff,
                }
              : d
          ),
        }));
      }
    } catch {
      // silent background optimization
    }
  };

  const handleSendCoachMessage = async (
    text: string,
    intentHint?: string
  ) => {
    if (!activeDoc || isCoachLoading) return;
    const clean = text.trim();
    if (!clean) return;

    if (!coachOpen) setCoachOpen(true);

    // Grab latest doc snapshot (so if stage just transitioned in the same tick, we send the updated stage!)
    let latestDoc: ProWriteDocument = activeDoc;
    const now = new Date().toISOString();
    const userMsg: ProWriteCoachMessage = {
      id: makeProWriteId("cm"),
      role: "user",
      content: clean,
      timestamp: now,
    };

    commitState((prev) => {
      const found = prev.documents.find((d) => d.id === activeDoc.id) || activeDoc;
      latestDoc = {
        ...found,
        coachMessages: [...found.coachMessages, userMsg],
        updatedAt: now,
      };
      return {
        ...prev,
        updatedAt: now,
        documents: prev.documents.map((d) =>
          d.id === activeDoc.id ? latestDoc : d
        ),
      };
    });

    setIsCoachLoading(true);
    try {
      const res = await fetch("/api/prowrite", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "coach_turn",
          document: latestDoc,
          message: clean,
          intentHint,
          personalMemory: pwState.personalMemory || null,
          otherDocTitles: pwState.documents
            .filter(
              (d) =>
                d.id !== latestDoc.id &&
                d.title &&
                d.title !== "Untitled Writing"
            )
            .map((d) => d.title),
          aiProvider: workspaceConfig.aiProvider,
          nvidiaModel: workspaceConfig.nvidiaModel,
          geminiModel: workspaceConfig.geminiModel,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        onShowToast?.(data.error || "Coach could not respond right now.");
        return;
      }

      const ops: ProWriteAgentOperation[] = Array.isArray(data.operations)
        ? data.operations
        : [];
      const rawProposedEdits: ProWriteProposedEdit[] = Array.isArray(
        data.proposedEdits
      )
        ? data.proposedEdits
            .map(
              (e: {
                targetQuote?: string;
                replacement?: string;
                reason?: string;
              }) => {
                const replacement = String(e?.replacement || "").trim();
                if (!replacement) return null;
                return {
                  id: makeProWriteId("ped"),
                  targetQuote: e?.targetQuote
                    ? String(e.targetQuote).trim()
                    : undefined,
                  replacement,
                  reason: e?.reason ? String(e.reason).trim() : undefined,
                } as ProWriteProposedEdit;
              }
            )
            .filter((x: ProWriteProposedEdit | null): x is ProWriteProposedEdit =>
              Boolean(x)
            )
        : [];
      const nextQuickReplies: string[] = Array.isArray(data.quickReplies)
        ? data.quickReplies
        : [];
      setQuickReplies(nextQuickReplies);

      let postCoachSnapshot: ProWriteDocument | null = null;

      commitState((prev) => {
        const current =
          prev.documents.find((d) => d.id === activeDoc.id) || latestDoc;

        let mutated = current;
        let appliedSummaries: string[] = [];
        if (ops.length > 0) {
          setUndoSnapshot(current);
          const applied = applyProWriteOperations(current, ops);
          mutated = applied.doc;
          appliedSummaries = applied.appliedSummaries;
        }

        // Also mirror any targetQuote proposed edits onto inline manuscript highlights!
        const inlineFromProposed: ProWriteAnnotation[] = rawProposedEdits
          .filter((pe) => pe.targetQuote && pe.targetQuote.length >= 3)
          .map((pe) => ({
            id: makeProWriteId("ann"),
            quote: pe.targetQuote!,
            type: "word_choice",
            issue: pe.reason || "Suggested rewrite from Coach",
            replacements: [pe.replacement],
            sectionId: mutated.activeSectionId,
            createdAt: new Date().toISOString(),
          }));

        if (inlineFromProposed.length > 0) {
          const existingQuotes = new Set(
            (mutated.annotations || [])
              .filter((a) => !a.resolved)
              .map((a) => a.quote.toLowerCase())
          );
          const deduped = inlineFromProposed.filter(
            (a) => !existingQuotes.has(a.quote.toLowerCase())
          );
          if (deduped.length > 0) {
            mutated = {
              ...mutated,
              annotations: [...(mutated.annotations || []), ...deduped],
            };
          }
        }

        const assistantMsg: ProWriteCoachMessage = {
          id: makeProWriteId("ca"),
          role: "assistant",
          content: String(data.reply || "Ready whenever you are."),
          timestamp: new Date().toISOString(),
          appliedActions:
            appliedSummaries.length > 0 ? appliedSummaries : undefined,
          proposedEdits:
            rawProposedEdits.length > 0 ? rawProposedEdits : undefined,
          modelUsed: data.modelUsed ? String(data.modelUsed) : undefined,
        };

        postCoachSnapshot = {
          ...mutated,
          coachMessages: [...mutated.coachMessages, assistantMsg],
          updatedAt: assistantMsg.timestamp,
        };

        return {
          ...prev,
          updatedAt: assistantMsg.timestamp,
          documents: prev.documents.map((d) =>
            d.id === activeDoc.id ? postCoachSnapshot! : d
          ),
        };
      });

      if (postCoachSnapshot) {
        void maybeCompactCoachMemory(postCoachSnapshot);
      }
    } catch {
      onShowToast?.("Network error talking to Writing Coach.");
    } finally {
      setIsCoachLoading(false);
    }
  };

  const handleApplyProposedEdit = (
    messageId: string,
    edit: ProWriteProposedEdit
  ) => {
    if (!activeDoc) return;
    setUndoSnapshot(activeDoc);

    const replaceInStr = (
      src: string,
      quote: string,
      rep: string
    ): { updated: string; matched: boolean } => {
      let idx = src.indexOf(quote);
      if (idx === -1) {
        idx = src.toLowerCase().indexOf(quote.toLowerCase());
      }
      if (idx === -1) return { updated: src, matched: false };
      return {
        updated: src.slice(0, idx) + rep + src.slice(idx + quote.length),
        matched: true,
      };
    };

    updateActiveDoc((prev) => {
      const nextSections = prev.sections.map((s) => ({ ...s }));
      let nextFullOverride = prev.fullDraftOverride;
      let applied = false;

      if (edit.targetQuote && edit.targetQuote.trim()) {
        const q = edit.targetQuote.trim();
        if (
          (prev.stage === "revising" || prev.stage === "final") &&
          typeof nextFullOverride === "string"
        ) {
          const r = replaceInStr(nextFullOverride, q, edit.replacement);
          if (r.matched) {
            nextFullOverride = r.updated;
            applied = true;
          }
        }
        if (!applied) {
          for (let i = 0; i < nextSections.length; i++) {
            const r = replaceInStr(
              nextSections[i].content,
              q,
              edit.replacement
            );
            if (r.matched) {
              nextSections[i].content = r.updated;
              applied = true;
              break;
            }
          }
        }
      }

      // If inserting new drafted sentence(s) (or targetQuote wasn't found), insert into active section / draft
      if (!applied) {
        if (prev.stage === "revising" || prev.stage === "final") {
          const base = (
            nextFullOverride ?? assembleProWriteSectionsText(nextSections)
          ).trimEnd();
          nextFullOverride = base
            ? `${base}\n\n${edit.replacement}`
            : edit.replacement;
          applied = true;
        } else {
          if (nextSections.length === 0) {
            const createdId = makeProWriteId("sec");
            nextSections.push({
              id: createdId,
              title: "Section 1",
              goal: "",
              beats: [],
              content: edit.replacement,
              status: "writing",
            });
          } else {
            const targetIdx = Math.max(
              0,
              nextSections.findIndex((s) => s.id === prev.activeSectionId)
            );
            const cur = nextSections[targetIdx].content.trimEnd();
            nextSections[targetIdx].content = cur
              ? `${cur} ${edit.replacement}`
              : edit.replacement;
            nextSections[targetIdx].status = "writing";
          }
          applied = true;
        }
      }

      const nextMessages = prev.coachMessages.map((m) =>
        m.id === messageId && m.proposedEdits
          ? {
              ...m,
              proposedEdits: m.proposedEdits.map((pe) =>
                pe.id === edit.id ? { ...pe, applied: true } : pe
              ),
            }
          : m
      );

      const nextAnnotations = (prev.annotations || []).map((a) =>
        edit.targetQuote &&
        a.quote.toLowerCase() === edit.targetQuote.toLowerCase()
          ? { ...a, resolved: true }
          : a
      );

      return {
        ...prev,
        sections: nextSections,
        activeSectionId: prev.activeSectionId || nextSections[0]?.id || null,
        fullDraftOverride: nextFullOverride,
        coachMessages: nextMessages,
        annotations: nextAnnotations,
        updatedAt: new Date().toISOString(),
      };
    });

    onShowToast?.(
      edit.targetQuote
        ? "Applied replacement to your draft"
        : "Inserted drafted sentences into your draft"
    );
  };

  const handleUndoCoach = () => {
    if (!undoSnapshot || !activeDoc) return;
    const snap = undoSnapshot;
    setUndoSnapshot(null);
    commitState((prev) => ({
      ...prev,
      updatedAt: new Date().toISOString(),
      documents: prev.documents.map((d) =>
        d.id === snap.id
          ? {
              ...snap,
              coachMessages:
                d.coachMessages.length > snap.coachMessages.length
                  ? d.coachMessages
                  : snap.coachMessages,
            }
          : d
      ),
    }));
    onShowToast?.("Reverted last edit / workspace update");
  };

  const handleQuickObsidianExport = () => {
    if (!activeDoc) return;
    const md = buildProWriteObsidianMarkdown(activeDoc);
    const fileName = (activeDoc.title || "Kite ProWrite")
      .replace(/[\\/:*?"<>|]/g, "")
      .trim()
      .slice(0, 80);
    const params = new URLSearchParams();
    if (activeDoc.obsidianVault?.trim()) {
      params.set("vault", activeDoc.obsidianVault.trim());
    }
    params.set("name", fileName);
    params.set("content", md);
    window.location.href = `obsidian://new?${params.toString()}`;
    onShowToast?.("Opening writing in Obsidian…");
  };

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...pwState.documents]
      .filter((d) => !q || d.title.toLowerCase().includes(q))
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [pwState.documents, searchQuery]);

  if (!activeDoc) return null;

  const currentStageIdx = PROWRITE_STAGE_ORDER.indexOf(activeDoc.stage);
  const highestReached = Math.max(
    activeDoc.highestStageIdx || 0,
    currentStageIdx
  );
  const wordCount = computeProWriteWordCount(activeDoc);
  const progressPct = Math.round(
    (currentStageIdx / (PROWRITE_STAGE_ORDER.length - 1)) * 100
  );

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-4">
      {/* =====================================================================
          MODERN MINIMALISTIC TOP HEADER + VISUAL MILESTONE PROGRESSION
         ===================================================================== */}
      <div className="rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl px-4 sm:px-6 py-4 space-y-4 shadow-xl">
        {/* Row 1: Writings Drawer Toggle + Editable Title + Word Budget + Utilities */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setLibraryOpen((v) => !v)}
              title="Saved writings library"
              className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-medium transition-colors shrink-0 ${
                libraryOpen
                  ? "border-white/25 bg-white/[0.12] text-white"
                  : "border-white/[0.08] bg-white/[0.03] text-white/65 hover:text-white"
              }`}
            >
              <PanelLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                Writings ({pwState.documents.length})
              </span>
            </button>

            <div className="flex items-center gap-2 min-w-0 flex-1">
              <Feather className="w-4 h-4 text-primary shrink-0 hidden sm:block" />
              <input
                type="text"
                value={activeDoc.title}
                onChange={(e) =>
                  updateActiveDoc((prev) => ({
                    ...prev,
                    title: e.target.value,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                aria-label="Writing title"
                placeholder="Untitled Writing"
                className="min-w-0 flex-1 bg-transparent text-sm sm:text-base font-semibold text-white placeholder:text-white/35 focus:outline-none truncate"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Live Word Budget Pill */}
            <div
              className={`rounded-full border px-3 py-1 text-xs font-mono ${
                activeDoc.targetWordCount &&
                wordCount > activeDoc.targetWordCount
                  ? "border-rose-400/35 bg-rose-500/[0.10] text-rose-200"
                  : "border-white/[0.09] bg-white/[0.03] text-white/75"
              }`}
            >
              {wordCount}
              {activeDoc.targetWordCount
                ? ` / ${activeDoc.targetWordCount}w`
                : " words"}
            </div>

            <button
              type="button"
              onClick={handleQuickObsidianExport}
              title="Send current writing to Obsidian"
              className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-white/[0.09] bg-white/[0.03] hover:bg-violet-500/20 hover:border-violet-400/35 px-3 py-1 text-xs font-medium text-white/70 hover:text-violet-200 transition-colors"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Obsidian</span>
            </button>

            <button
              type="button"
              onClick={() => setMemoryModalOpen(true)}
              title="Personal Coach Memory & Brag Sheet"
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                (pwState.personalMemory?.condensedBank?.trim() ||
                  pwState.personalMemory?.rawBragSheet?.trim()) &&
                activeDoc.usePersonalMemory !== false
                  ? "border-emerald-400/35 bg-emerald-500/[0.10] text-emerald-200 hover:bg-emerald-500/[0.18]"
                  : "border-white/[0.10] bg-white/[0.04] text-white/70 hover:text-white"
              }`}
            >
              <Brain className="w-3 h-3" />
              <span>Memory</span>
              {(pwState.personalMemory?.condensedBank?.trim() ||
                pwState.personalMemory?.rawBragSheet?.trim()) &&
                activeDoc.usePersonalMemory !== false && (
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
            </button>

            <button
              type="button"
              onClick={() => setCoachOpen((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                coachOpen
                  ? "border-white/25 bg-white text-black font-semibold"
                  : "border-white/[0.10] bg-white/[0.04] text-white/70 hover:text-white"
              }`}
            >
              <Sparkles className="w-3 h-3" />
              <span>Coach</span>
            </button>
          </div>
        </div>

        {/* Row 2: Modern Minimalistic Visual Milestone Progression Stepper */}
        <div className="space-y-2 pt-1">
          <div className="relative">
            {/* Background Hairline Track */}
            <div
              aria-hidden="true"
              className="hidden sm:block absolute top-3.5 left-6 right-6 h-px bg-white/[0.08]"
            />
            <div
              aria-hidden="true"
              style={{ width: `${progressPct}%` }}
              className="hidden sm:block absolute top-3.5 left-6 h-px bg-white/60 transition-[width] duration-500 ease-out max-w-[calc(100%-3rem)]"
            />

            <div className="relative grid grid-cols-3 sm:grid-cols-6 gap-2">
              {PROWRITE_STAGE_ORDER.map((st, idx) => {
                const meta = PROWRITE_STAGE_META[st];
                const isActive = st === activeDoc.stage;
                const isCompleted = idx < currentStageIdx;
                const isVisited = idx <= highestReached;

                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => handleNavigateStage(st)}
                    className="group flex flex-col items-start sm:items-center gap-1.5 text-left sm:text-center focus:outline-none"
                  >
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full border text-[11px] font-mono transition-all ${
                        isActive
                          ? "border-white bg-white text-black font-bold scale-105 shadow-[0_0_20px_rgba(255,255,255,0.28)]"
                          : isCompleted
                          ? "border-emerald-400/40 bg-[#0f1715] text-emerald-300"
                          : isVisited
                          ? "border-white/20 bg-[#12151d] text-white/75 group-hover:border-white/40"
                          : "border-white/10 bg-[#0d0f15] text-white/35 group-hover:border-white/25 group-hover:text-white/70"
                      }`}
                    >
                      {isCompleted ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        idx + 1
                      )}
                    </span>
                    <span
                      className={`text-[11px] font-medium transition-colors ${
                        isActive
                          ? "text-white font-semibold"
                          : isCompleted
                          ? "text-white/75"
                          : "text-white/40 group-hover:text-white/75"
                      }`}
                    >
                      {meta.shortLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* =====================================================================
          MAIN WORKSPACE: [OPTIONAL LIBRARY DRAWER] + [CANVAS] + [COACH]
         ===================================================================== */}
      <div className="flex flex-col lg:flex-row items-start gap-4">
        {/* Left Saved Writings Library Drawer */}
        {libraryOpen && (
          <aside className="w-full lg:w-64 shrink-0 rounded-3xl border border-white/[0.08] bg-[#0b0d12]/90 backdrop-blur-2xl p-3 space-y-3 shadow-2xl">
            <button
              type="button"
              onClick={handleCreateNewDoc}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-full bg-white text-black hover:bg-zinc-200 px-3 py-2 text-xs font-semibold transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Writing</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/35 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search writings…"
                className="w-full rounded-xl border border-white/[0.07] bg-white/[0.03] pl-8 pr-3 py-1.5 text-[11.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/20"
              />
            </div>

            <div className="max-h-[420px] overflow-y-auto space-y-1">
              {filteredDocs.map((d) => {
                const selected = d.id === activeDoc.id;
                const renaming = renamingId === d.id;
                const wc = computeProWriteWordCount(d);

                return (
                  <div
                    key={d.id}
                    className={`group rounded-2xl px-3 py-2 transition-colors ${
                      selected
                        ? "bg-white/[0.10] text-white"
                        : "text-white/65 hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    {renaming ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => {
                          if (renameDraft.trim()) {
                            commitState((prev) => ({
                              ...prev,
                              documents: prev.documents.map((x) =>
                                x.id === d.id
                                  ? { ...x, title: renameDraft.trim() }
                                  : x
                              ),
                            }));
                          }
                          setRenamingId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.currentTarget.blur();
                          } else if (e.key === "Escape") {
                            setRenamingId(null);
                          }
                        }}
                        className="w-full bg-black/50 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none ring-1 ring-white/30"
                      />
                    ) : (
                      <div className="flex items-start justify-between gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setQuickReplies([]);
                            setUndoSnapshot(null);
                            commitState((prev) => ({
                              ...prev,
                              activeDocId: d.id,
                            }));
                          }}
                          className="flex-1 min-w-0 text-left space-y-0.5"
                        >
                          <div className="flex items-center gap-1.5">
                            {d.pinned && (
                              <Pin className="w-2.5 h-2.5 text-primary shrink-0" />
                            )}
                            <span className="text-xs font-medium truncate">
                              {d.title || "Untitled Writing"}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-white/40">
                            {PROWRITE_STAGE_META[d.stage].shortLabel} · {wc}w
                          </div>
                        </button>

                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              commitState((prev) => ({
                                ...prev,
                                documents: prev.documents.map((x) =>
                                  x.id === d.id ? { ...x, pinned: !x.pinned } : x
                                ),
                              }))
                            }
                            className="p-1 text-white/40 hover:text-white"
                            title="Pin"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRenamingId(d.id);
                              setRenameDraft(d.title);
                            }}
                            className="p-1 text-white/40 hover:text-white"
                            title="Rename"
                          >
                            <Pencil className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteDoc(d.id)}
                            className="p-1 text-white/40 hover:text-rose-400"
                            title="Delete"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        )}

        {/* Center Stage-Aware Writing Canvas */}
        <div className="flex-1 min-w-0 w-full">
          <ProWriteCanvas
            doc={activeDoc}
            isCoachLoading={isCoachLoading}
            workspaceConfig={workspaceConfig}
            effectiveApiKey={effectiveApiKey}
            personalMemoryText={
              activeDoc.usePersonalMemory !== false
                ? pwState.personalMemory?.condensedBank ||
                  pwState.personalMemory?.rawBragSheet ||
                  ""
                : ""
            }
            onUpdateDoc={updateActiveDoc}
            onCoachAction={handleSendCoachMessage}
            onNavigateStage={handleNavigateStage}
            onShowToast={onShowToast}
          />
        </div>

        {/* Right Side-by-Side Writing Coach */}
        {coachOpen && (
          <ProWriteCoachPanel
            stage={activeDoc.stage}
            messages={activeDoc.coachMessages}
            quickReplies={quickReplies}
            isLoading={isCoachLoading}
            canUndo={Boolean(undoSnapshot)}
            hasApiKey={hasApiKey}
            onSendMessage={handleSendCoachMessage}
            onApplyProposedEdit={handleApplyProposedEdit}
            onUndoLastCoachAction={handleUndoCoach}
            onOpenApiKeySetup={onOpenApiKeySetup}
            onClose={() => setCoachOpen(false)}
          />
        )}
      </div>

      {/* Global Personal Coach Memory & Brag Sheet Modal */}
      <ProWriteMemoryModal
        isOpen={memoryModalOpen}
        memory={pwState.personalMemory}
        activeDocTitle={activeDoc.title}
        useMemoryInActiveDoc={activeDoc.usePersonalMemory !== false}
        workspaceConfig={workspaceConfig}
        effectiveApiKey={effectiveApiKey}
        onSaveMemory={(nextMem) =>
          commitState((prev) => ({
            ...prev,
            personalMemory: nextMem,
            updatedAt: nextMem.updatedAt,
          }))
        }
        onToggleUseInActiveDoc={(enabled) =>
          updateActiveDoc((prev) => ({
            ...prev,
            usePersonalMemory: enabled,
            updatedAt: new Date().toISOString(),
          }))
        }
        onClose={() => setMemoryModalOpen(false)}
        onShowToast={onShowToast}
      />
    </div>
  );
};

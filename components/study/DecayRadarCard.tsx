"use client";

import React, { useMemo, useState } from "react";
import { QueuedStudyJump, WorkspaceConfig } from "@/types/taskit";
import {
  applyDecayRefreshResult,
  DecayRadarItem,
  getDecayRadarQueue,
} from "@/utils/decayRadar";
import { renderStudyInline, renderStudyTitle } from "@/components/study/StudyMarkdown";
import {
  Activity,
  ArrowRight,
  Check,
  CheckCircle2,
  Eye,
  RotateCcw,
  Sparkles,
  X,
} from "lucide-react";

interface DecayRadarCardProps {
  workspaceConfig: WorkspaceConfig;
  onUpdateWorkspaceConfig: (updates: Partial<WorkspaceConfig>) => void;
  onJumpToStudy?: (jump: QueuedStudyJump) => void;
  onShowToast?: (msg: string) => void;
  compact?: boolean;
  title?: string;
}

export const DecayRadarCard: React.FC<DecayRadarCardProps> = React.memo(
  ({
    workspaceConfig,
    onUpdateWorkspaceConfig,
    onJumpToStudy,
    onShowToast,
    compact = false,
    title = "Decay Radar · 3-Min Refresh",
  }) => {
    const items = useMemo(
      () => getDecayRadarQueue(workspaceConfig, 3),
      [workspaceConfig]
    );

    const [drillOpen, setDrillOpen] = useState(false);
    const [activeIdx, setActiveIdx] = useState(0);
    const [showAnswer, setShowAnswer] = useState(false);
    const [completedCount, setCompletedCount] = useState(0);
    const [sessionDone, setSessionDone] = useState(false);

    if (items.length === 0) return null;

    const currentItem: DecayRadarItem | undefined = items[activeIdx] || items[0];
    const urgentCount = items.filter((i) => i.retentionPct < 75 || i.needsReview).length;

    const handleRate = (remembered: boolean) => {
      if (!currentItem) return;
      const patch = applyDecayRefreshResult(workspaceConfig, currentItem, remembered);
      onUpdateWorkspaceConfig(patch);

      if (activeIdx + 1 < items.length) {
        setActiveIdx((i) => i + 1);
        setShowAnswer(false);
        setCompletedCount((c) => c + 1);
      } else {
        setCompletedCount(items.length);
        setSessionDone(true);
        setShowAnswer(false);
        onShowToast?.("Memory refresh complete — retention curves boosted!");
      }
    };

    const startDrill = () => {
      setDrillOpen(true);
      setActiveIdx(0);
      setShowAnswer(false);
      setCompletedCount(0);
      setSessionDone(false);
    };

    return (
      <div
        className={`rounded-3xl border border-white/[0.08] bg-[#0b0d12]/85 backdrop-blur-2xl shadow-[inset_0_1px_0_0_rgba(255,255,255,0.05)] ${
          compact ? "p-4 space-y-3" : "p-5 space-y-3.5"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.09] bg-white/[0.04]">
              <Activity className="h-4 w-4 text-primary" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-semibold text-white tracking-tight">
                  {title}
                </h3>
                {urgentCount > 0 && (
                  <span className="rounded-full border border-amber-400/25 bg-amber-500/10 px-2 py-0.5 text-[10px] font-mono tabular-nums text-amber-200">
                    {urgentCount} fading
                  </span>
                )}
              </div>
              {!compact && (
                <p className="text-[11px] text-white/45">
                  Forgetting-curve monitor across your Study courses &amp; missed concepts
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => (drillOpen ? setDrillOpen(false) : startDrill())}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-3 py-1.5 text-xs font-semibold text-black hover:brightness-110 transition-all"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{drillOpen ? "Hide Refresh" : "Start 3-Min Refresh"}</span>
          </button>
        </div>

        {/* Retention List */}
        {!drillOpen && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {items.map((item) => {
              const barColor =
                item.status === "critical"
                  ? "bg-rose-400"
                  : item.status === "decaying"
                  ? "bg-amber-300"
                  : "bg-emerald-400";
              const textColor =
                item.status === "critical"
                  ? "text-rose-300"
                  : item.status === "decaying"
                  ? "text-amber-200"
                  : "text-emerald-300";

              return (
                <div
                  key={`${item.courseId}-${item.subtopicId}`}
                  className="rounded-2xl border border-white/[0.07] bg-white/[0.02] p-3 flex flex-col justify-between gap-2"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-white/40 truncate">
                        {renderStudyTitle(item.courseTitle)}
                      </span>
                      <span
                        className={`text-[11px] font-mono tabular-nums font-semibold ${textColor}`}
                      >
                        {item.retentionPct}%
                      </span>
                    </div>
                    <div className="text-xs font-medium text-white line-clamp-1">
                      {renderStudyTitle(item.subtopicTitle)}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="h-1 w-full rounded-full bg-white/[0.07] overflow-hidden">
                      <div
                        className={`h-full rounded-full ${barColor} transition-all duration-500`}
                        style={{ width: `${item.retentionPct}%` }}
                      />
                    </div>
                    {onJumpToStudy && (
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToStudy({
                            courseId: item.courseId,
                            subtopicId: item.subtopicId,
                            mode: "learn",
                            nonce: Date.now(),
                          })
                        }
                        className="inline-flex items-center gap-1 text-[11px] text-white/60 hover:text-primary transition-colors"
                      >
                        <span>Drill in Flo</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Inline 3-Min Active Recall Drill */}
        {drillOpen && (
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-4 space-y-3">
            {sessionDone ? (
              <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                  <div>
                    <div className="text-xs sm:text-sm font-semibold text-white">
                      {completedCount} concept{completedCount === 1 ? "" : "s"} refreshed
                    </div>
                    <div className="text-[11px] text-white/50">
                      Retention intervals extended across your Mastery Path
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDrillOpen(false)}
                  className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-white/80 hover:text-white"
                >
                  Done
                </button>
              </div>
            ) : currentItem ? (
              <>
                <div className="flex items-center justify-between gap-2 text-[11px] text-white/50">
                  <span className="truncate">
                    {renderStudyTitle(currentItem.courseTitle)} ·{" "}
                    <span className="text-white/80 font-medium">
                      {renderStudyTitle(currentItem.subtopicTitle)}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums shrink-0">
                    {activeIdx + 1}/{items.length} · {currentItem.retentionPct}% ret.
                  </span>
                </div>

                <div className="text-xs sm:text-sm text-white leading-relaxed font-medium">
                  {renderStudyInline(currentItem.question.prompt)}
                </div>

                {showAnswer ? (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-white/[0.08] bg-black/40 p-3 text-xs text-zinc-200 leading-relaxed">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-primary block mb-1">
                        Key Answer
                      </span>
                      {renderStudyInline(currentItem.question.answer)}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleRate(true)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/35 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-xs font-semibold text-emerald-200 transition-colors"
                        >
                          <Check className="h-3.5 w-3.5" />
                          <span>Got it (+Retention)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRate(false)}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 hover:bg-rose-500/20 px-3 py-1.5 text-xs font-medium text-rose-200 transition-colors"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Still fuzzy</span>
                        </button>
                      </div>

                      {onJumpToStudy && (
                        <button
                          type="button"
                          onClick={() =>
                            onJumpToStudy({
                              courseId: currentItem.courseId,
                              subtopicId: currentItem.subtopicId,
                              mode: "learn",
                              nonce: Date.now(),
                            })
                          }
                          className="text-[11px] text-white/55 hover:text-primary transition-colors"
                        >
                          Open full lesson →
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowAnswer(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.05] hover:bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white transition-colors"
                    >
                      <Eye className="h-3.5 w-3.5 text-primary" />
                      <span>Reveal Answer</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrillOpen(false)}
                      className="rounded-lg p-1 text-white/40 hover:text-white"
                      aria-label="Close refresh"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </>
            ) : null}
          </div>
        )}
      </div>
    );
  }
);

DecayRadarCard.displayName = "DecayRadarCard";

"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AIProvider,
  WorkspaceConfig,
} from "@/types/taskit";
import {
  SavedStudyChat,
  StudyAttachment,
  StudyChatMessage,
  StudySyllabus,
} from "@/types/study";
import { StudyMarkdown } from "@/components/study/StudyMarkdown";
import { KiteLogoMark } from "@/components/ui/KiteBrand";
import {
  ArrowUp,
  BookOpen,
  Brain,
  Check,
  Copy,
  Image as ImageIcon,
  Layers,
  Minimize2,
  PanelLeft,
  Paperclip,
  Pencil,
  Pin,
  Plus,
  Search,
  Sparkles,
  Split,
  Square,
  StickyNote,
  Target,
  Trash2,
  X,
} from "lucide-react";

const STORAGE_KEY = "kite_flo_study_chats_v1";
const MAX_VERBATIM_MESSAGES = 6; // Last 3 user/assistant pairs kept verbatim
const AUTO_COMPACT_THRESHOLD = 8; // Auto-compact older turns once > 8 unsummarized messages

type ToolMode = "auto" | "recall" | "visual" | "socratic" | "practice";

interface StudyChatViewProps {
  activeSyllabus?: StudySyllabus | null;
  activeSubtopicTitle?: string | null;
  aiProvider: AIProvider;
  nvidiaModel: string;
  geminiTier: "flash" | "pro" | "lite";
  workspaceConfig?: WorkspaceConfig;
  effectiveApiKey?: string;
  onAppendToNotesheet?: (markdownSnippet: string) => void;
  onAddFlashcard?: (front: string, back: string) => void;
  onShowToast?: (msg: string) => void;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function loadSavedChats(): SavedStudyChat[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveChatsToStorage(chats: SavedStudyChat[]) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(chats.slice(0, 40)));
  } catch {
    // Ignore storage quota issues
  }
}

const STARTER_PROMPTS: Array<{
  title: string;
  prompt: string;
  toolMode: ToolMode;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    title: "Explain intuitively + diagram",
    prompt: "Explain eigenvectors and eigenvalues intuitively with a tiny 2×2 example and a visual diagram.",
    toolMode: "visual",
    icon: ImageIcon,
  },
  {
    title: "Quiz me with active recall",
    prompt: "Give me a quick explanation of the Chain Rule and test me with 2 active recall checks.",
    toolMode: "recall",
    icon: Sparkles,
  },
  {
    title: "Guide me step-by-step",
    prompt: "Walk me through integration by parts step-by-step without spoiling the final answer.",
    toolMode: "socratic",
    icon: Brain,
  },
  {
    title: "Exam-style practice problem",
    prompt: "Give me one exam-level problem on Taylor Series convergence with a hint and recall check.",
    toolMode: "practice",
    icon: Target,
  },
];

export const StudyChatView: React.FC<StudyChatViewProps> = ({
  activeSyllabus,
  activeSubtopicTitle,
  aiProvider,
  nvidiaModel,
  geminiTier,
  workspaceConfig,
  effectiveApiKey,
  onAppendToNotesheet,
  onAddFlashcard,
  onShowToast,
}) => {
  const [chats, setChats] = useState<SavedStudyChat[]>([]);
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [renamingChatId, setRenamingChatId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");

  // Composer state
  const [draft, setDraft] = useState("");
  const [toolMode, setToolMode] = useState<ToolMode>("auto");
  const [linkCourseContext, setLinkCourseContext] = useState<boolean>(
    Boolean(activeSyllabus)
  );
  const [attachments, setAttachments] = useState<StudyAttachment[]>([]);
  const [pivotInputOpen, setPivotInputOpen] = useState(false);
  const [pivotDraft, setPivotDraft] = useState("");

  // Streaming & compaction state
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [isCompacting, setIsCompacting] = useState(false);
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Hydrate saved chats on mount
  useEffect(() => {
    const loaded = loadSavedChats();
    setChats(loaded);
    if (loaded.length > 0) {
      setActiveChatId(loaded[0].id);
    }
    if (typeof window !== "undefined" && window.innerWidth < 1024) {
      setSidebarOpen(false);
    }
  }, []);

  // Persist chats whenever they change
  useEffect(() => {
    if (chats.length > 0) {
      saveChatsToStorage(chats);
    }
  }, [chats]);

  // Auto-scroll when streaming or adding messages
  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [activeChatId, streamingText, isStreaming]);

  // Auto-resize composer textarea
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [draft]);

  const activeChat = useMemo(
    () => chats.find((c) => c.id === activeChatId) || null,
    [chats, activeChatId]
  );

  const sortedFilteredChats = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...chats]
      .filter((c) => !q || c.title.toLowerCase().includes(q))
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [chats, searchQuery]);

  // Compute smart context window & estimated token savings for the active chat
  const contextMetrics = useMemo(() => {
    if (!activeChat || activeChat.messages.length === 0) {
      return { sentTokens: 0, fullTokens: 0, savedPct: 0, windowedCount: 0 };
    }
    const msgs = activeChat.messages;
    const fullChars = msgs.reduce((sum, m) => sum + m.content.length, 0);

    // Find latest topic pivot index (moves cleanly from topic to topic without carrying old baggage)
    let pivotStart = 0;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].topicPivot) {
        pivotStart = i;
        break;
      }
    }

    const postPivot = msgs.slice(pivotStart);
    const recentSlice = postPivot.slice(-MAX_VERBATIM_MESSAGES);
    const recentChars = recentSlice.reduce(
      (sum, m) => sum + Math.min(m.content.length, 1800),
      0
    );
    const summaryChars =
      pivotStart === 0 && activeChat.rollingSummary
        ? activeChat.rollingSummary.length
        : 0;

    const fullTokens = estimateTokens(" ".repeat(fullChars));
    const sentTokens = estimateTokens(" ".repeat(recentChars + summaryChars));
    const savedPct =
      fullTokens > sentTokens && msgs.length > MAX_VERBATIM_MESSAGES
        ? Math.min(92, Math.round(((fullTokens - sentTokens) / fullTokens) * 100))
        : pivotStart > 0 && fullTokens > sentTokens
        ? Math.min(95, Math.round(((fullTokens - sentTokens) / fullTokens) * 100))
        : 0;

    return {
      sentTokens,
      fullTokens,
      savedPct,
      windowedCount: recentSlice.length,
    };
  }, [activeChat]);

  const updateChatById = (
    chatId: string,
    updater: (chat: SavedStudyChat) => SavedStudyChat
  ) => {
    setChats((prev) => prev.map((c) => (c.id === chatId ? updater(c) : c)));
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingText("");
    setActiveChatId(null);
    setDraft("");
    setToolMode("auto");
    setAttachments([]);
    setTimeout(() => textareaRef.current?.focus(), 40);
  };

  const handleDeleteChat = (chatId: string) => {
    setChats((prev) => {
      const next = prev.filter((c) => c.id !== chatId);
      saveChatsToStorage(next);
      return next;
    });
    if (activeChatId === chatId) {
      setActiveChatId(null);
    }
    onShowToast?.("Deleted study chat");
  };

  const handleTogglePin = (chatId: string) => {
    updateChatById(chatId, (c) => ({ ...c, pinned: !c.pinned }));
  };

  const handleCommitRename = (chatId: string) => {
    const clean = renameDraft.trim();
    if (clean) {
      updateChatById(chatId, (c) => ({ ...c, title: clean }));
    }
    setRenamingChatId(null);
    setRenameDraft("");
  };

  const buildCompactCourseContext = (): string => {
    if (!linkCourseContext || !activeSyllabus) return "";
    const parts = [`Course: ${activeSyllabus.title}`];
    if (activeSubtopicTitle) parts.push(`Current Topic: ${activeSubtopicTitle}`);
    const moduleNames = activeSyllabus.modules
      .slice(0, 5)
      .map((m) => m.title)
      .join(", ");
    if (moduleNames) parts.push(`Modules: ${moduleNames}`);
    return parts.join(" | ").slice(0, 480);
  };

  /**
   * Compacts older turns into a dense rolling memory (~140 words) so long chats
   * never hit context limits and save 60-85% of input tokens.
   */
  const compactChatMemory = async (
    targetChat: SavedStudyChat,
    silent = false
  ) => {
    if (isCompacting) return;
    const msgs = targetChat.messages;
    if (msgs.length <= MAX_VERBATIM_MESSAGES) {
      if (!silent) onShowToast?.("Context is already lean — nothing to compact yet.");
      return;
    }

    const cutoffIdx = msgs.length - MAX_VERBATIM_MESSAGES;
    const alreadyUpTo = targetChat.summarizedUpToIdx || 0;
    if (cutoffIdx <= alreadyUpTo) {
      if (!silent) onShowToast?.("Memory is already up to date.");
      return;
    }

    const sliceToFold = msgs.slice(alreadyUpTo, cutoffIdx);
    setIsCompacting(true);
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "compact_study_chat",
          existingSummary: targetChat.rollingSummary || "",
          messages: sliceToFold.map((m) => ({
            role: m.role,
            content: m.content,
          })),
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.summary) {
        updateChatById(targetChat.id, (c) => ({
          ...c,
          rollingSummary: String(data.summary),
          summarizedUpToIdx: cutoffIdx,
          title:
            c.title === "New Study Chat" && data.title
              ? String(data.title)
              : c.title,
        }));
        if (!silent) {
          onShowToast?.("Compacted earlier turns into rolling study memory");
        }
      }
    } catch {
      // Non-fatal background optimization
    } finally {
      setIsCompacting(false);
    }
  };

  const handleInsertTopicPivot = () => {
    const topic = pivotDraft.trim();
    if (!topic) return;
    const now = new Date().toISOString();
    const pivotMsg: StudyChatMessage = {
      id: makeId("pivot"),
      role: "user",
      content: `Let's switch topics to **${topic}**. Give me a crisp overview and ask what I want to focus on first.`,
      topicPivot: topic,
      timestamp: now,
    };
    setPivotDraft("");
    setPivotInputOpen(false);
    void sendMessage(pivotMsg.content, {
      overrideToolMode: toolMode,
      topicPivot: topic,
    });
  };

  const handleFileAttach = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const added: StudyAttachment[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      if (file.size > 6 * 1024 * 1024) {
        onShowToast?.(`${file.name} is larger than 6MB.`);
        continue;
      }
      const isText =
        file.type.startsWith("text/") ||
        /\.(md|txt|csv|json|py|ts|js)$/i.test(file.name);
      if (isText) {
        const textContent = await file.text();
        added.push({
          id: makeId("att"),
          name: file.name,
          mimeType: file.type || "text/plain",
          textContent: textContent.slice(0, 8000),
          sizeBytes: file.size,
        });
      } else {
        const base64Data = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = String(reader.result || "");
            resolve(res.includes(",") ? res.split(",")[1] : res);
          };
          reader.readAsDataURL(file);
        });
        added.push({
          id: makeId("att"),
          name: file.name,
          mimeType: file.type || "application/octet-stream",
          base64Data,
          sizeBytes: file.size,
        });
      }
    }
    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added].slice(0, 3));
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.files;
    if (items && items.length > 0) {
      e.preventDefault();
      void handleFileAttach(items);
    }
  };

  const sendMessage = async (
    overrideText?: string,
    opts?: { overrideToolMode?: ToolMode; topicPivot?: string }
  ) => {
    const text = (overrideText ?? draft).trim();
    if ((!text && attachments.length === 0) || isStreaming) return;

    const chosenMode = opts?.overrideToolMode ?? toolMode;
    const now = new Date().toISOString();

    let targetChat = activeChat;
    if (!targetChat) {
      const autoTitle =
        opts?.topicPivot ||
        text
          .replace(/[#*_`]/g, "")
          .split(/\s+/)
          .slice(0, 6)
          .join(" ")
          .slice(0, 48) ||
        "New Study Chat";
      const created: SavedStudyChat = {
        id: makeId("chat"),
        title: autoTitle,
        linkedCourseId: activeSyllabus?.id || null,
        linkedCourseTitle: activeSyllabus?.title || null,
        messages: [],
        createdAt: now,
        updatedAt: now,
      };
      targetChat = created;
      setChats((prev) => [created, ...prev]);
      setActiveChatId(created.id);
    }

    const userMsg: StudyChatMessage = {
      id: makeId("u"),
      role: "user",
      content: text || `Attached ${attachments.map((a) => a.name).join(", ")}`,
      timestamp: now,
      topicPivot: opts?.topicPivot,
      toolMode: chosenMode,
    };

    const existingMsgs = targetChat.messages;

    // Build smart sliding window (respecting latest topic pivot!)
    let pivotStart = 0;
    if (opts?.topicPivot) {
      pivotStart = existingMsgs.length; // Fresh topic window!
    } else {
      for (let i = existingMsgs.length - 1; i >= 0; i--) {
        if (existingMsgs[i].topicPivot) {
          pivotStart = i;
          break;
        }
      }
    }

    const postPivotMsgs = existingMsgs.slice(pivotStart);
    const recentWindow = postPivotMsgs
      .slice(-MAX_VERBATIM_MESSAGES)
      .map((m) => ({ role: m.role, content: m.content }));

    const rollingSummaryToSend =
      pivotStart === 0 ? targetChat.rollingSummary || "" : "";

    const sentAttachments = [...attachments];

    updateChatById(targetChat.id, (c) => ({
      ...c,
      messages: [...c.messages, userMsg],
      updatedAt: now,
    }));

    setDraft("");
    setAttachments([]);
    setIsStreaming(true);
    setStreamingText("");

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          mode: "study_chat",
          stream: true,
          message: text,
          recentMessages: recentWindow,
          rollingSummary: rollingSummaryToSend,
          courseContext: buildCompactCourseContext(),
          toolMode: chosenMode,
          attachments: sentAttachments,
          aiProvider,
          nvidiaModel,
          geminiModel: geminiTier,
          workspaceConfig,
          customApiKey: effectiveApiKey,
        }),
      });

      const contentType = res.headers.get("content-type") || "";
      let finalContent = "";
      let modelUsed = "";

      if (res.body && contentType.includes("ndjson")) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const lines = buf.split("\n");
          buf = lines.pop() || "";

          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const ev = JSON.parse(line);
              if (ev.type === "delta" && typeof ev.text === "string") {
                finalContent += ev.text;
                setStreamingText(finalContent);
              } else if (ev.type === "done") {
                if (typeof ev.content === "string" && ev.content.trim()) {
                  finalContent = ev.content;
                }
                modelUsed = String(ev.modelUsed || "");
              } else if (ev.type === "error") {
                throw new Error(ev.error || "Study chat error");
              }
            } catch (parseErr) {
              if (parseErr instanceof Error && parseErr.message !== "Unexpected end of JSON input") {
                throw parseErr;
              }
            }
          }
        }
      } else {
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Could not get a response.");
        }
        finalContent = String(data.content || "");
        modelUsed = String(data.modelUsed || "");
      }

      if (finalContent.trim()) {
        const assistantMsg: StudyChatMessage = {
          id: makeId("a"),
          role: "assistant",
          content: finalContent.trim(),
          timestamp: new Date().toISOString(),
          modelUsed: modelUsed || undefined,
          contextSavedPct:
            contextMetrics.savedPct > 0 ? contextMetrics.savedPct : undefined,
        };

        let updatedChatSnapshot: SavedStudyChat | null = null;
        setChats((prev) =>
          prev.map((c) => {
            if (c.id !== targetChat!.id) return c;
            updatedChatSnapshot = {
              ...c,
              messages: [...c.messages, assistantMsg],
              updatedAt: assistantMsg.timestamp,
            };
            return updatedChatSnapshot;
          })
        );

        // Background auto-compaction when unsummarized turns exceed threshold
        if (updatedChatSnapshot) {
          const snap = updatedChatSnapshot as SavedStudyChat;
          const unsummarizedCount =
            snap.messages.length - (snap.summarizedUpToIdx || 0);
          if (unsummarizedCount >= AUTO_COMPACT_THRESHOLD) {
            void compactChatMemory(snap, true);
          }
        }
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        onShowToast?.(
          err instanceof Error ? err.message : "Could not send study message."
        );
      }
    } finally {
      setIsStreaming(false);
      setStreamingText("");
      abortRef.current = null;
    }
  };

  const handleCopyMessage = async (msg: StudyChatMessage) => {
    await navigator.clipboard.writeText(msg.content);
    setCopiedMsgId(msg.id);
    setTimeout(() => setCopiedMsgId(null), 1600);
  };

  return (
    <div className="flex h-[calc(100vh-11.5rem)] min-h-[560px] w-full rounded-3xl border border-white/[0.08] bg-[#0a0c10]/90 backdrop-blur-2xl overflow-hidden shadow-2xl">
      {/* =====================================================================
          LEFT GEMINI-STYLE SAVED CHATS SIDEBAR
         ===================================================================== */}
      {sidebarOpen && (
        <aside className="w-64 shrink-0 border-r border-white/[0.07] bg-black/35 flex flex-col">
          <div className="p-3 space-y-2.5 border-b border-white/[0.06]">
            <button
              type="button"
              onClick={handleNewChat}
              className="w-full inline-flex items-center justify-center gap-2 rounded-full border border-white/[0.12] bg-white/[0.06] hover:bg-white/[0.12] px-3.5 py-2 text-xs font-medium text-white transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New study chat</span>
            </button>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-white/35 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search saved chats…"
                className="w-full rounded-xl border border-white/[0.07] bg-white/[0.03] pl-8 pr-3 py-1.5 text-[11.5px] text-white placeholder:text-white/35 focus:outline-none focus:border-white/20"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
            {sortedFilteredChats.length === 0 ? (
              <div className="px-3 py-8 text-center text-[11.5px] text-white/35">
                {chats.length === 0
                  ? "Your saved study chats will appear here."
                  : "No matching chats."}
              </div>
            ) : (
              sortedFilteredChats.map((c) => {
                const isSelected = c.id === activeChatId;
                const isRenaming = renamingChatId === c.id;
                return (
                  <div
                    key={c.id}
                    className={`group flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs transition-colors ${
                      isSelected
                        ? "bg-white/[0.10] text-white"
                        : "text-white/60 hover:bg-white/[0.05] hover:text-white"
                    }`}
                  >
                    {isRenaming ? (
                      <input
                        type="text"
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => handleCommitRename(c.id)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleCommitRename(c.id);
                          if (e.key === "Escape") setRenamingChatId(null);
                        }}
                        className="flex-1 min-w-0 bg-black/50 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none ring-1 ring-white/25"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => setActiveChatId(c.id)}
                        className="flex-1 min-w-0 text-left flex items-center gap-1.5"
                      >
                        {c.pinned && (
                          <Pin className="w-2.5 h-2.5 text-primary shrink-0" />
                        )}
                        <span className="truncate font-medium">{c.title}</span>
                      </button>
                    )}

                    {!isRenaming && (
                      <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleTogglePin(c.id)}
                          title={c.pinned ? "Unpin" : "Pin"}
                          className="p-1 rounded hover:bg-white/10 text-white/45 hover:text-white"
                        >
                          <Pin className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingChatId(c.id);
                            setRenameDraft(c.title);
                          }}
                          title="Rename"
                          className="p-1 rounded hover:bg-white/10 text-white/45 hover:text-white"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteChat(c.id)}
                          title="Delete"
                          className="p-1 rounded hover:bg-white/10 text-white/45 hover:text-rose-400"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </aside>
      )}

      {/* =====================================================================
          MAIN GEMINI-STYLE CHAT STAGE
         ===================================================================== */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Minimal Top Header */}
        <div className="h-12 px-4 border-b border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              title={sidebarOpen ? "Hide saved chats" : "Show saved chats"}
              className="rounded-lg p-1.5 text-white/50 hover:text-white hover:bg-white/[0.07] transition-colors"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <span className="text-xs font-medium text-white/85 truncate">
              {activeChat ? activeChat.title : "Flo Study Chat"}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {/* Optional Link Current Course Context Toggle */}
            {activeSyllabus && (
              <button
                type="button"
                onClick={() => setLinkCourseContext((v) => !v)}
                className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  linkCourseContext
                    ? "border-primary/40 bg-primary/15 text-highlight"
                    : "border-white/[0.08] bg-white/[0.03] text-white/45 hover:text-white/80"
                }`}
                title="Include compact course syllabus context (~120 tokens)"
              >
                <BookOpen className="w-3 h-3" />
                <span className="max-w-[130px] truncate">
                  {activeSyllabus.title}
                </span>
              </button>
            )}

            {/* Smart Context Budget & Compaction Pill */}
            {activeChat && activeChat.messages.length > 0 && (
              <button
                type="button"
                disabled={isCompacting}
                onClick={() => void compactChatMemory(activeChat, false)}
                title="Smart sliding window + rolling summary saves API tokens and prevents context limits. Click to compact now."
                className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.08] px-2.5 py-1 text-[10.5px] font-mono text-white/60 hover:text-white transition-colors"
              >
                <Minimize2 className="w-3 h-3 text-emerald-400" />
                <span>
                  {isCompacting
                    ? "Compacting…"
                    : contextMetrics.savedPct > 0
                    ? `~${contextMetrics.sentTokens} tok · ${contextMetrics.savedPct}% saved`
                    : `~${contextMetrics.sentTokens} tok · Lean`}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Scrollable Conversation Area */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
          {!activeChat || activeChat.messages.length === 0 ? (
            /* Gemini-Style Calm Empty State */
            <div className="mx-auto max-w-2xl h-full flex flex-col justify-center space-y-8 py-6">
              <div className="space-y-2 text-center">
                <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-2xl border border-white/15 bg-white/[0.05] text-white">
                  <KiteLogoMark className="w-5 h-5" />
                </div>
                <h2 className="text-2xl sm:text-3xl font-medium tracking-tight text-white">
                  What are we studying today?
                </h2>
                <p className="text-xs sm:text-sm text-white/45 max-w-md mx-auto">
                  Jump freely between any topic with built-in LaTeX, diagrams,
                  active-recall checks, and automatic token-saving memory.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {STARTER_PROMPTS.map((sp) => {
                  const Icon = sp.icon;
                  return (
                    <button
                      key={sp.title}
                      type="button"
                      onClick={() =>
                        void sendMessage(sp.prompt, {
                          overrideToolMode: sp.toolMode,
                        })
                      }
                      className="text-left rounded-2xl border border-white/[0.08] bg-white/[0.025] hover:bg-white/[0.06] hover:border-white/15 p-3.5 transition-all space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-xs font-medium text-white">
                        <Icon className="w-3.5 h-3.5 text-primary" />
                        <span>{sp.title}</span>
                      </div>
                      <p className="text-[11.5px] text-white/45 line-clamp-2 leading-relaxed">
                        {sp.prompt}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* Conversation Thread */
            <div className="mx-auto max-w-3xl space-y-6">
              {activeChat.rollingSummary && (
                <div className="rounded-2xl border border-emerald-400/15 bg-emerald-500/[0.04] px-3.5 py-2 text-[11px] text-emerald-200/75 flex items-center justify-between gap-2">
                  <span className="truncate">
                    Rolling study memory active for earlier turns (keeping
                    context lean &amp; accurate).
                  </span>
                  <span className="font-mono text-[10px] text-emerald-300 shrink-0">
                    COMPACTED
                  </span>
                </div>
              )}

              {activeChat.messages.map((msg) => (
                <React.Fragment key={msg.id}>
                  {/* Topic Pivot Divider */}
                  {msg.topicPivot && (
                    <div className="flex items-center gap-3 py-1">
                      <div className="h-px flex-1 bg-white/[0.08]" />
                      <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-0.5 text-[10.5px] font-mono text-white/60">
                        <Split className="w-3 h-3 text-primary" />
                        <span>Topic Pivot: {msg.topicPivot}</span>
                      </span>
                      <div className="h-px flex-1 bg-white/[0.08]" />
                    </div>
                  )}

                  {msg.role === "user" ? (
                    <div className="flex justify-end">
                      <div className="max-w-[82%] rounded-3xl rounded-br-md border border-white/[0.09] bg-white/[0.07] px-4 py-2.5 text-[13.5px] text-white leading-relaxed">
                        {msg.content}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-start gap-3.5 group">
                      <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.05] text-white">
                        <KiteLogoMark className="w-3.5 h-3.5" />
                      </div>
                      <div className="flex-1 min-w-0 space-y-2">
                        <div className="text-[14px] text-zinc-100 leading-relaxed">
                          <StudyMarkdown content={msg.content} />
                        </div>

                        {/* Quiet Gemini-style Message Action Row */}
                        <div className="flex flex-wrap items-center gap-1 pt-1 opacity-75 group-hover:opacity-100 transition-opacity">
                          <button
                            type="button"
                            onClick={() => void handleCopyMessage(msg)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors"
                          >
                            {copiedMsgId === msg.id ? (
                              <Check className="w-3 h-3 text-emerald-400" />
                            ) : (
                              <Copy className="w-3 h-3" />
                            )}
                            <span>{copiedMsgId === msg.id ? "Copied" : "Copy"}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void sendMessage(
                                "Quiz me on what you just explained with 2 quick active-recall checks.",
                                { overrideToolMode: "recall" }
                              )
                            }
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors"
                          >
                            <Sparkles className="w-3 h-3" />
                            <span>Quiz me</span>
                          </button>

                          {onAppendToNotesheet && (
                            <button
                              type="button"
                              onClick={() => {
                                const cleaned = msg.content
                                  .replace(/<RECALL>[\s\S]*?<\/RECALL>/gi, "")
                                  .replace(/\{\{\s*IMAGE:[^}]+\}\}/gi, "")
                                  .trim();
                                onAppendToNotesheet(cleaned);
                                onShowToast?.("Added to Notesheet");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors"
                            >
                              <StickyNote className="w-3 h-3" />
                              <span>To Notesheet</span>
                            </button>
                          )}

                          {onAddFlashcard && (
                            <button
                              type="button"
                              onClick={() => {
                                const firstLine = msg.content
                                  .replace(/[#*_`]/g, "")
                                  .split("\n")
                                  .find((l) => l.trim().length > 8) || "Key Concept";
                                onAddFlashcard(
                                  `Recall: ${firstLine.slice(0, 90)}`,
                                  msg.content.slice(0, 320)
                                );
                                onShowToast?.("Saved to Flashcards");
                              }}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] text-white/45 hover:text-white hover:bg-white/[0.06] transition-colors"
                            >
                              <Layers className="w-3 h-3" />
                              <span>Flashcard</span>
                            </button>
                          )}

                          {msg.modelUsed && (
                            <span className="ml-auto text-[10px] font-mono text-white/25">
                              {msg.modelUsed}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              ))}

              {/* Live Streaming Assistant Bubble */}
              {isStreaming && (
                <div className="flex items-start gap-3.5">
                  <div className="mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/40 bg-primary/15 text-primary animate-pulse">
                    <KiteLogoMark className="w-3.5 h-3.5" />
                  </div>
                  <div className="flex-1 min-w-0 text-[14px] text-zinc-100 leading-relaxed">
                    {streamingText ? (
                      <StudyMarkdown content={streamingText} />
                    ) : (
                      <span className="text-xs font-mono text-white/45">
                        Thinking…
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div ref={scrollEndRef} />
            </div>
          )}
        </div>

        {/* ===================================================================
            GEMINI-STYLE STADIUM PROMPT COMPOSER
           =================================================================== */}
        <div className="px-4 sm:px-8 pb-4 pt-2 shrink-0">
          <div className="mx-auto max-w-3xl space-y-2">
            {/* Inline Topic Pivot Pop-up */}
            {pivotInputOpen && (
              <div className="flex items-center gap-2 rounded-2xl border border-white/12 bg-white/[0.04] px-3 py-2">
                <Split className="w-3.5 h-3.5 text-primary shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={pivotDraft}
                  onChange={(e) => setPivotDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") handleInsertTopicPivot();
                    if (e.key === "Escape") setPivotInputOpen(false);
                  }}
                  placeholder="New topic name (starts a clean context window in this chat)…"
                  className="flex-1 bg-transparent text-xs text-white placeholder:text-white/35 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleInsertTopicPivot}
                  className="rounded-full bg-white text-black px-3 py-1 text-[11px] font-semibold hover:bg-zinc-200"
                >
                  Switch
                </button>
                <button
                  type="button"
                  onClick={() => setPivotInputOpen(false)}
                  className="p-1 text-white/45 hover:text-white"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Attached Files Strip */}
            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {attachments.map((att) => (
                  <span
                    key={att.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] text-white/80"
                  >
                    <Paperclip className="w-3 h-3 text-primary" />
                    <span className="max-w-[160px] truncate">{att.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) =>
                          prev.filter((a) => a.id !== att.id)
                        )
                      }
                      className="text-white/45 hover:text-white"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Stadium Input Box */}
            <div className="rounded-[26px] border border-white/[0.11] bg-[#13151c] px-4 pt-3 pb-2.5 shadow-xl focus-within:border-white/25 transition-colors">
              <textarea
                ref={textareaRef}
                rows={1}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder="Ask Flo anything — paste a problem, switch topics, or request a recall check…"
                className="w-full resize-none bg-transparent text-[13.5px] text-white placeholder:text-white/35 focus:outline-none leading-relaxed max-h-[160px]"
              />

              {/* Embedded Study Tools Row */}
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,.pdf,.txt,.md,.csv"
                    className="hidden"
                    onChange={(e) => {
                      void handleFileAttach(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    title="Attach image, PDF, or notes"
                    className="rounded-full p-1.5 text-white/50 hover:text-white hover:bg-white/[0.08] transition-colors"
                  >
                    <Paperclip className="w-3.5 h-3.5" />
                  </button>

                  {(
                    [
                      { id: "recall", label: "Recall", icon: Sparkles },
                      { id: "visual", label: "Visual", icon: ImageIcon },
                      { id: "socratic", label: "Socratic", icon: Brain },
                      { id: "practice", label: "Practice", icon: Target },
                    ] as const
                  ).map((chip) => {
                    const Icon = chip.icon;
                    const active = toolMode === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() =>
                          setToolMode((m) => (m === chip.id ? "auto" : chip.id))
                        }
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          active
                            ? "border-white/30 bg-white/[0.14] text-white"
                            : "border-white/[0.07] bg-white/[0.02] text-white/50 hover:text-white/85 hover:bg-white/[0.06]"
                        }`}
                      >
                        <Icon className="w-3 h-3" />
                        <span>{chip.label}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => setPivotInputOpen((v) => !v)}
                    title="Switch to a new topic with a fresh context window"
                    className="inline-flex items-center gap-1 rounded-full border border-white/[0.07] bg-white/[0.02] hover:bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-white/50 hover:text-white/85 transition-colors"
                  >
                    <Split className="w-3 h-3" />
                    <span>Topic Pivot</span>
                  </button>
                </div>

                {isStreaming ? (
                  <button
                    type="button"
                    onClick={() => abortRef.current?.abort()}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 transition-colors shrink-0"
                    title="Stop generating"
                  >
                    <Square className="w-3 h-3 fill-current" />
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!draft.trim() && attachments.length === 0}
                    onClick={() => void sendMessage()}
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-black hover:bg-zinc-200 disabled:opacity-25 disabled:hover:bg-white transition-all shrink-0"
                    title="Send (Enter)"
                  >
                    <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

"use client";

import React, { useEffect } from "react";
import { AlertTriangle, RotateCcw, RefreshCw } from "lucide-react";

export default function AppErrorBoundary({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[Kite AppErrorBoundary]", error);
    const msg = String(error?.message || "");
    if (
      /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module/i.test(
        msg
      )
    ) {
      try {
        const lastReload = Number(
          sessionStorage.getItem("kite_chunk_reload_ts") || "0"
        );
        if (Date.now() - lastReload > 15_000) {
          sessionStorage.setItem("kite_chunk_reload_ts", String(Date.now()));
          window.location.reload();
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [error]);

  return (
    <div className="min-h-screen w-full bg-zinc-950 text-white flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-3xl border border-rose-400/35 bg-zinc-900/90 p-6 shadow-2xl space-y-4 text-center">
        <div className="mx-auto w-12 h-12 rounded-2xl border border-rose-400/40 bg-rose-500/15 flex items-center justify-center text-rose-300">
          <AlertTriangle className="w-6 h-6" />
        </div>
        <div className="space-y-1.5">
          <h2 className="text-lg font-bold tracking-tight">
            Something hit a snag
          </h2>
          <p className="text-xs text-white/65 leading-relaxed">
            Your workspace data is safe. You can recover immediately or reload the latest deployment.
          </p>
        </div>

        {error?.message && (
          <div className="rounded-xl border border-white/10 bg-black/50 px-3 py-2 text-left text-[11px] font-mono text-rose-200/85 break-words max-h-24 overflow-y-auto">
            {error.message}
          </div>
        )}

        <div className="flex items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white text-zinc-950 font-bold text-xs px-4 py-2 hover:brightness-95 transition-all"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Try Again</span>
          </button>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 font-semibold text-xs text-white px-4 py-2 transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Reload Page</span>
          </button>
        </div>
      </div>
    </div>
  );
}

"use client";

import { useState } from "react";
import { Check, LoaderCircle, RefreshCw, Sparkles, Zap } from "lucide-react";
import type { HookOption } from "@/types/video";

interface HookSelectorPanelProps {
  hookOptions: HookOption[];
  selectedHookId: string;
  articleTitle: string;
  articleSummary: string;
  currentNarration: string;
  onSelectHook: (hook: HookOption) => void;
  onHooksRegenerated: (hooks: HookOption[]) => void;
}

export function HookSelectorPanel({
  hookOptions,
  selectedHookId,
  articleTitle,
  articleSummary,
  currentNarration,
  onSelectHook,
  onHooksRegenerated,
}: HookSelectorPanelProps) {
  const [regenerating, setRegenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [appliedToast, setAppliedToast] = useState(false);

  if (hookOptions.length === 0) {
    return null;
  }

  async function handleRegenerate() {
    setRegenerating(true);
    setError(null);
    try {
      const response = await fetch("/api/regenerate-hooks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: articleTitle,
          articleSummary,
          currentNarration,
        }),
      });
      const payload = (await response.json()) as {
        hookOptions?: HookOption[];
        error?: string;
      };
      if (!response.ok || !Array.isArray(payload.hookOptions) || payload.hookOptions.length === 0) {
        throw new Error(payload.error ?? "Không tạo được 4 Hook mới.");
      }
      onHooksRegenerated(payload.hookOptions);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Không tạo được 4 Hook mới.",
      );
    } finally {
      setRegenerating(false);
    }
  }

  function handlePick(hook: HookOption) {
    onSelectHook(hook);
    setAppliedToast(true);
    window.setTimeout(() => {
      setAppliedToast(false);
    }, 2600);
  }

  return (
    <section className="flex flex-col gap-3 rounded-3xl border border-[#FFD700]/40 bg-slate-900/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Zap className="h-4 w-4 text-[#FFD700]" />
          <h3 className="text-sm font-semibold text-zinc-100">
            Bộ Hook 3 Giây Đầu (Tỷ lệ giữ chân)
          </h3>
          {appliedToast ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-[#22C55E]/20 px-2.5 py-0.5 text-[11px] font-medium text-[#22C55E]">
              <Check className="h-3 w-3" />
              Đã áp dụng Hook vào Cảnh 1 & Ảnh bìa
            </span>
          ) : null}
        </div>

        <button
          type="button"
          disabled={regenerating}
          onClick={() => {
            void handleRegenerate();
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#FFD700]/60 hover:text-[#FFD700] disabled:opacity-60"
        >
          {regenerating ? (
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          {regenerating ? "Đang tạo 4 Hook..." : "Tạo 4 Hook mới"}
        </button>
      </div>

      {error ? (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {hookOptions.map((hook) => {
          const active = hook.id === selectedHookId;
          return (
            <button
              key={hook.id}
              type="button"
              onClick={() => handlePick(hook)}
              className={`flex flex-col justify-between gap-2.5 rounded-2xl border p-3.5 text-left transition ${
                active
                  ? "border-[#FFD700] bg-[#FFD700]/10 ring-1 ring-[#FFD700]/40"
                  : "border-zinc-800 bg-slate-950/80 hover:border-zinc-600"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-2 py-0.5 text-[11px] font-semibold text-violet-200">
                  <Sparkles className="h-3 w-3" />
                  {hook.angleLabel}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                    hook.hookScore >= 90
                      ? "bg-[#22C55E]/20 text-[#22C55E]"
                      : "bg-[#FFD700]/20 text-[#FFD700]"
                  }`}
                >
                  {hook.hookScore}/100
                </span>
              </div>

              <p className="text-xs leading-5 font-medium text-zinc-100">
                &ldquo;{hook.spokenHook}&rdquo;
              </p>

              <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-800/80 pt-2">
                <span className="text-[10px] text-zinc-400 uppercase">Chữ trên video:</span>
                <span className="rounded bg-rose-600/90 px-2 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
                  {hook.visualBannerText}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}

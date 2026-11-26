"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, ExternalLink, LoaderCircle, X, XCircle } from "lucide-react";

const ACTIVE_RENDER_KEY = "link2short_active_render_job";

interface ActiveJobStatus {
  jobId: string;
  title: string;
  status: "pending" | "rendering" | "completed" | "failed";
  stage: string;
  progress: number;
  error?: string;
}

export function GlobalRenderStatus() {
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [jobState, setJobState] = useState<ActiveJobStatus | null>(null);

  useEffect(() => {
    const syncFromStorage = () => {
      try {
        const stored = window.localStorage.getItem(ACTIVE_RENDER_KEY)?.trim() || null;
        setActiveJobId(stored);
        if (!stored) {
          setJobState(null);
        }
      } catch {
        setActiveJobId(null);
      }
    };

    queueMicrotask(syncFromStorage);
    window.addEventListener("storage", syncFromStorage);
    window.addEventListener("link2short-render-started", syncFromStorage);

    return () => {
      window.removeEventListener("storage", syncFromStorage);
      window.removeEventListener("link2short-render-started", syncFromStorage);
    };
  }, []);

  useEffect(() => {
    if (!activeJobId) {
      return;
    }

    let cancelled = false;
    let timer: number | null = null;

    const poll = async () => {
      try {
        const response = await fetch(
          `/api/render/status?jobId=${encodeURIComponent(activeJobId)}`,
          { cache: "no-store" },
        );
        if (!response.ok) {
          if (response.status === 404 && !cancelled) {
            window.localStorage.removeItem(ACTIVE_RENDER_KEY);
            setActiveJobId(null);
            setJobState(null);
          }
          return;
        }
        const payload = (await response.json()) as ActiveJobStatus;
        if (cancelled) {
          return;
        }
        setJobState(payload);
        if (payload.status === "pending" || payload.status === "rendering") {
          timer = window.setTimeout(() => {
            void poll();
          }, 2000);
        }
      } catch {
        if (!cancelled) {
          timer = window.setTimeout(() => {
            void poll();
          }, 3000);
        }
      }
    };

    void poll();

    return () => {
      cancelled = true;
      if (timer !== null) {
        window.clearTimeout(timer);
      }
    };
  }, [activeJobId]);

  if (!activeJobId || !jobState) {
    return null;
  }

  function dismiss() {
    try {
      window.localStorage.removeItem(ACTIVE_RENDER_KEY);
    } catch {
      // ignore storage errors
    }
    setActiveJobId(null);
    setJobState(null);
  }

  const isDone = jobState.status === "completed";
  const isFailed = jobState.status === "failed";

  return (
    <aside
      aria-live="polite"
      className={`fixed right-4 bottom-4 z-50 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border p-3.5 shadow-2xl backdrop-blur ${
        isDone
          ? "border-emerald-500/50 bg-emerald-950/90 text-emerald-50"
          : isFailed
            ? "border-rose-500/50 bg-rose-950/90 text-rose-50"
            : "border-zinc-700 bg-slate-900/95 text-zinc-100"
      }`}
    >
      <div className="flex items-start gap-2.5">
        {isDone ? (
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22C55E]" />
        ) : isFailed ? (
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
        ) : (
          <LoaderCircle className="mt-0.5 h-4 w-4 shrink-0 animate-spin text-[#FFD700]" />
        )}

        <div className="min-w-0 flex-1">
          <p className="truncate text-xs font-semibold">
            {isDone
              ? `Đã xuất xong: ${jobState.title}`
              : isFailed
                ? `Lỗi xuất: ${jobState.title}`
                : `Đang xuất: ${jobState.title} - ${jobState.progress}%`}
          </p>
          <p className="mt-0.5 truncate text-[11px] opacity-80">
            {isFailed ? (jobState.error ?? "Kết xuất thất bại") : jobState.stage}
          </p>

          {!isDone && !isFailed ? (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-950">
              <div
                className="h-full rounded-full bg-[#FFD700] transition-all duration-300"
                style={{ width: `${jobState.progress}%` }}
              />
            </div>
          ) : null}

          {isDone ? (
            <Link
              href="/history"
              onClick={dismiss}
              className="mt-2 inline-flex items-center gap-1 rounded-lg bg-[#22C55E] px-2.5 py-1 text-[11px] font-semibold text-slate-950 transition hover:brightness-110"
            >
              Xem &amp; Tải ngay
              <ExternalLink className="h-3 w-3" />
            </Link>
          ) : null}
        </div>

        <button
          type="button"
          onClick={dismiss}
          aria-label="Đóng thông báo kết xuất"
          className="rounded-lg p-1 opacity-70 transition hover:bg-white/10 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </aside>
  );
}

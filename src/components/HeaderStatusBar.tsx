"use client";

import { useCallback, useEffect, useState } from "react";
import { Clock, HardDrive, LoaderCircle, Mic, Trash2 } from "lucide-react";
import { DailySchedulerModal } from "@/components/DailySchedulerModal";

type ElevenLabsInfo =
  | {
      status: "ok";
      characterCount: number;
      characterLimit: number;
      remainingCharacters: number;
      nextResetUnix: number | null;
    }
  | { status: "restricted" }
  | { status: "missing" }
  | { status: "error" };

interface SystemStatusPayload {
  elevenlabs: ElevenLabsInfo;
  tempSizeBytes: number;
  tempFolderCount: number;
}

export const REFRESH_STATUS_EVENT = "link2short:refresh-status";

export function dispatchRefreshSystemStatus() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(REFRESH_STATUS_EVENT));
  }
}

export function HeaderStatusBar() {
  const [status, setStatus] = useState<SystemStatusPayload | null>(null);
  const [cleaning, setCleaning] = useState(false);
  const [cleanMessage, setCleanMessage] = useState<string | null>(null);
  const [schedulerOpen, setSchedulerOpen] = useState(false);
  const [schedulerEnabled, setSchedulerEnabled] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const response = await fetch("/api/system-status", { cache: "no-store" });
      if (!response.ok) {
        return;
      }
      const data = (await response.json()) as SystemStatusPayload;
      setStatus(data);
    } catch {
      // ignore network glitches on header status polling
    }
    try {
      const schedRes = await fetch("/api/daily-scheduler", { cache: "no-store" });
      if (schedRes.ok) {
        const schedData = (await schedRes.json()) as {
          config?: { enabled?: boolean };
        };
        setSchedulerEnabled(Boolean(schedData.config?.enabled));
      }
    } catch {
      // ignore scheduler status polling errors
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        void loadStatus();
      }
    });

    const handleRefresh = () => {
      void loadStatus();
    };
    window.addEventListener(REFRESH_STATUS_EVENT, handleRefresh);
    return () => {
      active = false;
      window.removeEventListener(REFRESH_STATUS_EVENT, handleRefresh);
    };
  }, [loadStatus]);

  async function handleCleanup() {
    setCleaning(true);
    setCleanMessage(null);
    try {
      const response = await fetch("/api/system-status", { method: "POST" });
      const data = (await response.json()) as {
        freedBytes?: number;
        remainingBytes?: number;
      };
      if (response.ok) {
        const freedLabel = formatSizeMB(data.freedBytes ?? 0);
        setCleanMessage(`Đã giải phóng ${freedLabel}!`);
        setStatus((prev) =>
          prev
            ? {
                ...prev,
                tempSizeBytes: data.remainingBytes ?? 0,
                tempFolderCount: 0,
              }
            : prev,
        );
        void loadStatus();
        window.setTimeout(() => {
          setCleanMessage(null);
        }, 3500);
      }
    } catch {
      // ignore cleanup error
    } finally {
      setCleaning(false);
    }
  }

  if (!status) {
    return null;
  }

  const eleven = status.elevenlabs;
  const tempLabel = formatSizeMB(status.tempSizeBytes);

  return (
    <div className="flex flex-wrap items-center gap-2">
      {eleven.status === "ok" ? (
        <span
          title={
            eleven.nextResetUnix
              ? `Reset hạn mức tiếp theo: ${new Intl.DateTimeFormat("vi-VN", {
                  dateStyle: "medium",
                  timeStyle: "short",
                }).format(new Date(eleven.nextResetUnix * 1000))}`
              : "Hạn mức ký tự ElevenLabs còn lại"
          }
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${elevenBadgeClass(
            eleven.remainingCharacters,
          )}`}
        >
          <Mic className="h-3.5 w-3.5 shrink-0" />
          <span>
            {eleven.remainingCharacters.toLocaleString("en-US")} /{" "}
            {eleven.characterLimit.toLocaleString("en-US")} ký tự
          </span>
        </span>
      ) : eleven.status === "restricted" ? (
        <span
          title="API Key ElevenLabs đang bật Restrict Key (không đọc được mục User)"
          className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-slate-900/70 px-3 py-1 text-xs font-medium text-zinc-300"
        >
          <Mic className="h-3.5 w-3.5 text-emerald-400" />
          ElevenLabs: Đã kết nối
        </span>
      ) : null}

      <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-slate-900/70 py-1 pr-1.5 pl-3 text-xs text-zinc-300">
        <HardDrive className="h-3.5 w-3.5 shrink-0 text-violet-300" />
        <span>Tạm: {tempLabel}</span>
        {cleanMessage ? (
          <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
            {cleanMessage}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => {
              void handleCleanup();
            }}
            disabled={cleaning || status.tempSizeBytes === 0}
            title="Xóa các thư mục tạm đã hoàn tất trong public/temp"
            className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-slate-950 px-2.5 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:border-rose-500/60 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {cleaning ? (
              <LoaderCircle className="h-3 w-3 animate-spin" />
            ) : (
              <Trash2 className="h-3 w-3" />
            )}
            Dọn rác
          </button>
        )}
      </div>

      <button
        type="button"
        onClick={() => setSchedulerOpen(true)}
        className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-slate-900/80 px-3 py-1 text-xs font-medium text-zinc-200 transition hover:border-[#FFD700]/60 hover:text-[#FFD700]"
      >
        {schedulerEnabled ? (
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
          </span>
        ) : null}
        <Clock className="h-3.5 w-3.5 text-[#FFD700]" />
        <span>Lên lịch tự động</span>
      </button>

      <DailySchedulerModal
        open={schedulerOpen}
        onClose={() => setSchedulerOpen(false)}
        onEnabledChange={setSchedulerEnabled}
      />
    </div>
  );
}

function elevenBadgeClass(remaining: number): string {
  if (remaining < 1000) {
    return "border-rose-500/50 bg-rose-500/15 text-rose-200";
  }
  if (remaining < 3000) {
    return "border-amber-500/50 bg-amber-500/15 text-amber-200";
  }
  return "border-emerald-500/40 bg-emerald-500/10 text-emerald-200";
}

function formatSizeMB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 MB";
  }
  const mb = bytes / (1024 * 1024);
  if (mb < 1) {
    return `${mb.toFixed(1)} MB`;
  }
  return `${Math.round(mb)} MB`;
}

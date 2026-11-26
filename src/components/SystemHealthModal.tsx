"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  HardDrive,
  History,
  LoaderCircle,
  Mic,
  RefreshCw,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { REFRESH_STATUS_EVENT } from "@/components/HeaderStatusBar";
import type { SystemHealthReport } from "@/types/video";

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatCompactChars(chars: number): string {
  if (chars >= 1000) {
    return `${(chars / 1000).toFixed(1)}k`;
  }
  return String(chars);
}

export function SystemHealthButton() {
  const [open, setOpen] = useState(false);
  const [report, setReport] = useState<SystemHealthReport | null>(null);

  useEffect(() => {
    let active = true;

    const loadSilent = () => {
      fetch("/api/system-health", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: SystemHealthReport | null) => {
          if (active && data) {
            setReport(data);
          }
        })
        .catch(() => {
          // ignore silent header poll failure
        });
    };

    loadSilent();
    window.addEventListener(REFRESH_STATUS_EVENT, loadSilent);
    return () => {
      active = false;
      window.removeEventListener(REFRESH_STATUS_EVENT, loadSilent);
    };
  }, []);

  const dotClass =
    report?.overallStatus === "critical"
      ? "bg-rose-500"
      : report?.overallStatus === "warning"
        ? "bg-amber-400"
        : "bg-emerald-400";

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-2 rounded-full border border-zinc-700 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-sky-500/60 hover:text-white"
      >
        <span className={`h-2 w-2 rounded-full ${dotClass}`} />
        <span>🩺 Hệ thống</span>
        {report?.elevenLabs.available ? (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
            ⚡ {formatCompactChars(report.elevenLabs.remainingCharacters)} ký tự
          </span>
        ) : null}
      </button>

      {open ? (
        <SystemHealthModal
          initialReport={report}
          onReportUpdated={setReport}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

interface SystemHealthModalProps {
  initialReport: SystemHealthReport | null;
  onReportUpdated: (report: SystemHealthReport) => void;
  onClose: () => void;
}

export function SystemHealthModal({
  initialReport,
  onReportUpdated,
  onClose,
}: SystemHealthModalProps) {
  const [report, setReport] = useState<SystemHealthReport | null>(initialReport);
  const [checkingLive, setCheckingLive] = useState(false);
  const [cleaning, setCleaning] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/system-health", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: SystemHealthReport | null) => {
        if (active && data) {
          setReport(data);
          onReportUpdated(data);
        }
      })
      .catch(() => {
        // keep initialReport
      });
    return () => {
      active = false;
    };
  }, [onReportUpdated]);

  async function runLiveCheck() {
    setCheckingLive(true);
    try {
      const res = await fetch("/api/system-health?live=true", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as SystemHealthReport;
        setReport(data);
        onReportUpdated(data);
      }
    } finally {
      setCheckingLive(false);
    }
  }

  async function handleCleanup() {
    setCleaning(true);
    setCleanupMessage(null);
    try {
      const res = await fetch("/api/system-health/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "temp-all" }),
      });
      const data = (await res.json()) as { message?: string; error?: string };
      setCleanupMessage(data.message ?? data.error ?? "Đã hoàn tất dọn dẹp.");

      const refreshRes = await fetch("/api/system-health", { cache: "no-store" });
      if (refreshRes.ok) {
        const nextReport = (await refreshRes.json()) as SystemHealthReport;
        setReport(nextReport);
        onReportUpdated(nextReport);
      }
    } catch {
      setCleanupMessage("Không thể dọn dẹp file tạm.");
    } finally {
      setCleaning(false);
    }
  }

  const eleven = report?.elevenLabs;
  const usagePercent =
    eleven && eleven.characterLimit > 0
      ? Math.min(100, Math.round((eleven.characterCount / eleven.characterLimit) * 100))
      : 0;
  const tempSizeMB = report
    ? (report.storage.tempSizeBytes / (1024 * 1024)).toFixed(1)
    : "0.0";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Activity className="h-5 w-5 text-sky-400" />
            <div>
              <h3 className="text-sm font-semibold text-zinc-100">
                Bảng kiểm tra trạng thái hệ thống (System Health &amp; Quota)
              </h3>
              <p className="text-xs text-zinc-400">
                Theo dõi hạn mức ElevenLabs, kết nối API, FFmpeg Windows và dung lượng bộ nhớ đệm.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ"
            className="rounded-xl border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-5 text-xs">
          {/* Khối 1: Hạn mức ElevenLabs */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Mic className="h-4 w-4 text-violet-400" />
                <h4 className="text-sm font-semibold text-zinc-100">
                  Hạn mức Giọng đọc ElevenLabs
                </h4>
              </div>
              {eleven ? (
                <span className="rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-0.5 text-[11px] font-medium text-violet-200">
                  Gói: {eleven.tier}
                </span>
              ) : null}
            </div>

            {eleven?.available ? (
              <div className="mt-3 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-zinc-300">
                    Còn lại:{" "}
                    <strong className="text-base text-amber-300">
                      {eleven.remainingCharacters.toLocaleString("vi-VN")}
                    </strong>{" "}
                    ký tự{" "}
                    <span className="text-zinc-400">
                      (ước tính ~{eleven.estimatedRemainingVideos} video 60s)
                    </span>
                  </p>
                  <span className="text-zinc-400">
                    Đã dùng: {eleven.characterCount.toLocaleString("vi-VN")} /{" "}
                    {eleven.characterLimit.toLocaleString("vi-VN")}
                  </span>
                </div>

                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-900">
                  <div
                    className={`h-full transition-all ${
                      eleven.remainingCharacters < 2000
                        ? "bg-rose-500"
                        : "bg-gradient-to-r from-violet-500 to-emerald-400"
                    }`}
                    style={{ width: `${usagePercent}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
                  <span>
                    Gia hạn tiếp theo: {eleven.nextResetDate ?? "Không xác định"}
                  </span>
                  {eleven.remainingCharacters < 2000 ? (
                    <span className="inline-flex items-center gap-1 font-semibold text-rose-300">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Cảnh báo: Còn dưới 2.000 ký tự!
                    </span>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="mt-2 text-rose-300">
                {eleven?.error ?? "Đang tải hoặc chưa cấu hình ELEVENLABS_API_KEY."}
              </p>
            )}
          </section>

          {/* Khối 2: API Keys & Windows FFmpeg */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-100">
                Trạng thái API Keys &amp; Công cụ Windows
              </h4>
              <button
                type="button"
                onClick={() => {
                  void runLiveCheck();
                }}
                disabled={checkingLive}
                className="inline-flex items-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 text-xs font-medium text-sky-200 transition hover:bg-sky-500/25 disabled:opacity-60"
              >
                {checkingLive ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {checkingLive ? "Đang kiểm tra..." : "🔄 Kiểm tra kết nối thực tế"}
              </button>
            </div>

            <div className="mt-3 divide-y divide-zinc-800/80 rounded-xl border border-zinc-800/80 bg-slate-950/70">
              {(report?.services ?? []).map((svc) => (
                <div
                  key={svc.keyName}
                  className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <div>
                    <p className="font-medium text-zinc-200">{svc.label}</p>
                    <p className="font-mono text-[11px] text-zinc-500">
                      {svc.keyName}: {svc.maskedKey}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {svc.liveStatus === "ok" ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    ) : svc.liveStatus === "error" ? (
                      <XCircle className="h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
                    )}
                    <span
                      className={
                        svc.liveStatus === "ok"
                          ? "text-emerald-300"
                          : svc.liveStatus === "error"
                            ? "text-rose-300"
                            : "text-zinc-400"
                      }
                    >
                      {svc.message}
                    </span>
                  </div>
                </div>
              ))}

              <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
                <div>
                  <p className="font-medium text-zinc-200">FFmpeg CLI (Windows)</p>
                  <p className="text-[11px] text-zinc-500">
                    Xử lý âm thanh &amp; dựng video cục bộ
                  </p>
                </div>
                <span
                  className={
                    report?.storage.ffmpegAvailable
                      ? "inline-flex items-center gap-1 text-emerald-300"
                      : "inline-flex items-center gap-1 text-amber-300"
                  }
                >
                  {report?.storage.ffmpegAvailable ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Sẵn sàng trên PATH
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Dùng ffmpeg-static nội bộ
                    </>
                  )}
                </span>
              </div>
            </div>
          </section>

          {/* Khối 3: Bộ nhớ đệm & Dọn dẹp ổ cứng */}
          <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div className="flex items-center gap-2">
              <HardDrive className="h-4 w-4 text-emerald-400" />
              <h4 className="text-sm font-semibold text-zinc-100">
                Bộ nhớ đệm &amp; Dọn dẹp ổ cứng
              </h4>
            </div>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-zinc-800 bg-slate-950/70 p-3">
                <p className="text-[11px] text-zinc-400">Thư mục tạm (public/temp)</p>
                <p className="mt-1 text-sm font-semibold text-zinc-100">
                  {report ? formatBytes(report.storage.tempSizeBytes) : "..."}
                </p>
                <p className="text-[11px] text-zinc-500">
                  {report?.storage.tempFileCount ?? 0} tệp tin
                </p>
              </div>
              <div className="rounded-xl border border-zinc-800 bg-slate-950/70 p-3">
                <p className="text-[11px] text-zinc-400">Video đã xuất (public/output)</p>
                <p className="mt-1 text-sm font-semibold text-zinc-100">
                  {report ? formatBytes(report.storage.outputSizeBytes) : "..."}
                </p>
                <p className="text-[11px] text-zinc-500">
                  {report?.storage.outputVideoCount ?? 0} video MP4
                </p>
              </div>
            </div>

            {cleanupMessage ? (
              <p className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-emerald-200">
                {cleanupMessage}
              </p>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  void handleCleanup();
                }}
                disabled={cleaning}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-60"
              >
                {cleaning ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                {cleaning
                  ? "Đang dọn dẹp..."
                  : `🧹 Dọn dẹp file tạm (${tempSizeMB} MB)`}
              </button>

              <Link
                href="/history"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-900 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-500/60"
              >
                <History className="h-3.5 w-3.5 text-violet-300" />
                Quản lý video trong Lịch sử
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

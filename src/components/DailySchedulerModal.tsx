"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  LoaderCircle,
  Play,
  Plus,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { BUILT_IN_PRESETS, getAllBrandPresets } from "@/lib/brand-presets";
import type {
  BrandPreset,
  DailyScheduleConfig,
  SchedulerRunLog,
} from "@/types/video";

interface DailySchedulerModalProps {
  open: boolean;
  onClose: () => void;
  onEnabledChange?: (enabled: boolean) => void;
}

const DEFAULT_CONFIG: DailyScheduleConfig = {
  enabled: false,
  timeSlots: ["07:30", "18:30"],
  videosPerSlot: 2,
  nicheStrategy: "viet-kieu-first",
  durationStrategy: "ai-recommended",
  presetId: BUILT_IN_PRESETS[0].id,
  minElevenLabsCredits: 1500,
};

const WINDOWS_BAT_CONTENT = `@echo off
cd /d "d:\\link2short-ai\\link2short-ai"
call npm run build && call npm run start`;

export function DailySchedulerModal({
  open,
  onClose,
  onEnabledChange,
}: DailySchedulerModalProps) {
  const [config, setConfig] = useState<DailyScheduleConfig>(DEFAULT_CONFIG);
  const [logs, setLogs] = useState<SchedulerRunLog[]>([]);
  const [isRunnerBusy, setIsRunnerBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [newSlot, setNewSlot] = useState("12:15");
  const [presets, setPresets] = useState<BrandPreset[]>(BUILT_IN_PRESETS);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showWindowsGuide, setShowWindowsGuide] = useState(false);
  const [copiedBat, setCopiedBat] = useState(false);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/daily-scheduler", { cache: "no-store" });
      if (!res.ok) {
        return;
      }
      const data = (await res.json()) as {
        config?: DailyScheduleConfig;
        isRunnerBusy?: boolean;
        logs?: SchedulerRunLog[];
      };
      if (data.config) {
        setConfig(data.config);
        onEnabledChange?.(data.config.enabled);
      }
      setIsRunnerBusy(Boolean(data.isRunnerBusy));
      if (Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch {
      // ignore transient network error
    }
  }, [onEnabledChange]);

  useEffect(() => {
    if (!open) {
      return;
    }
    let active = true;
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      setPresets(getAllBrandPresets());
      setLoading(true);
      void loadState().finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    });

    const timer = window.setInterval(() => {
      void loadState();
    }, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [open, loadState]);

  if (!open) {
    return null;
  }

  async function persistConfig(next: DailyScheduleConfig) {
    setConfig(next);
    onEnabledChange?.(next.enabled);
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/daily-scheduler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      const data = (await res.json()) as {
        config?: DailyScheduleConfig;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? "Không lưu được lịch tự động.");
      }
      if (data.config) {
        setConfig(data.config);
        onEnabledChange?.(data.config.enabled);
      }
      setFeedback("Đã lưu cấu hình lịch tự động.");
      window.setTimeout(() => setFeedback(null), 2500);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Không lưu được lịch tự động.",
      );
    } finally {
      setSaving(false);
    }
  }

  function handleAddSlot() {
    const clean = newSlot.trim();
    if (!/^([01]\d|2[0-3]):([0-5]\d)$/.test(clean)) {
      return;
    }
    if (config.timeSlots.includes(clean)) {
      return;
    }
    const nextSlots = [...config.timeSlots, clean].sort();
    void persistConfig({ ...config, timeSlots: nextSlots });
  }

  function handleRemoveSlot(slot: string) {
    if (config.timeSlots.length <= 1) {
      return;
    }
    const nextSlots = config.timeSlots.filter((item) => item !== slot);
    void persistConfig({ ...config, timeSlots: nextSlots });
  }

  async function handleRunNow() {
    setTriggering(true);
    setError(null);
    try {
      const res = await fetch("/api/daily-scheduler", { method: "PUT" });
      const data = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? "Không kích hoạt được chạy thử.");
      }
      setIsRunnerBusy(true);
      setFeedback(data.message ?? "Đã kích hoạt chạy thử.");
      await loadState();
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Không kích hoạt được chạy thử.",
      );
    } finally {
      setTriggering(false);
    }
  }

  async function handleCopyBat() {
    try {
      await navigator.clipboard.writeText(WINDOWS_BAT_CONTENT);
      setCopiedBat(true);
      window.setTimeout(() => setCopiedBat(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between border-b border-zinc-800 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Clock className="h-5 w-5 text-[#FFD700]" />
            <div>
              <h2 className="text-base font-semibold text-zinc-100">
                Lên lịch tự động hàng ngày (UTC+7)
              </h2>
              <p className="text-xs text-zinc-400">
                Tự động quét tin nóng bóng đá, tạo giọng đọc ElevenLabs và đẩy hàng đợi render MP4.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng lịch tự động"
            className="rounded-xl border border-zinc-800 p-2 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-6">
          {loading ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Đang tải trạng thái bộ hẹn giờ...
            </div>
          ) : null}

          {error ? (
            <p className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
              {error}
            </p>
          ) : null}

          {feedback ? (
            <p className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
              {feedback}
            </p>
          ) : null}

          {/* Công tắc lớn Bật/Tắt */}
          <label className="flex cursor-pointer items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-950 p-4">
            <div>
              <p className="text-sm font-semibold text-zinc-100">
                Bật / Tắt tự động sản xuất hàng ngày
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                {config.enabled
                  ? "Bộ hẹn giờ đang hoạt động ngầm theo giờ Việt Nam (Asia/Ho_Chi_Minh)."
                  : "Đang tắt. Bật để tự động quét tin và render đúng khung giờ."}
              </p>
            </div>
            <input
              type="checkbox"
              checked={config.enabled}
              disabled={saving}
              onChange={(event) => {
                void persistConfig({ ...config, enabled: event.target.checked });
              }}
              className="h-5 w-5 accent-emerald-500"
            />
          </label>

          {/* Khung giờ chạy cố định */}
          <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Khung giờ chạy cố định (Giờ Việt Nam UTC+7)
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {config.timeSlots.map((slot) => (
                <span
                  key={slot}
                  className="inline-flex items-center gap-2 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-semibold text-violet-100"
                >
                  {slot}
                  {config.timeSlots.length > 1 ? (
                    <button
                      type="button"
                      onClick={() => handleRemoveSlot(slot)}
                      aria-label={`Xóa khung giờ ${slot}`}
                      className="text-violet-300 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="time"
                value={newSlot}
                onChange={(event) => setNewSlot(event.target.value)}
                aria-label="Chọn khung giờ mới"
                className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-1.5 text-xs text-zinc-100 outline-none focus:border-violet-500"
              />
              <button
                type="button"
                onClick={handleAddSlot}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-violet-400"
              >
                <Plus className="h-3.5 w-3.5" />
                Thêm khung giờ
              </button>
            </div>
          </div>

          {/* Tùy chọn nhanh */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Số video mỗi khung giờ
              </span>
              <div className="flex gap-2">
                {[1, 2, 3].map((count) => {
                  const active = config.videosPerSlot === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      onClick={() => {
                        void persistConfig({ ...config, videosPerSlot: count });
                      }}
                      className={`flex-1 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                        active
                          ? "border-violet-500 bg-violet-500/20 text-violet-100"
                          : "border-zinc-800 bg-slate-950 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      {count} video
                    </button>
                  );
                })}
              </div>
            </div>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Ưu tiên ngách tin
              </span>
              <select
                value={config.nicheStrategy}
                onChange={(event) => {
                  void persistConfig({
                    ...config,
                    nicheStrategy: event.target.value as DailyScheduleConfig["nicheStrategy"],
                  });
                }}
                className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
              >
                <option value="viet-kieu-first">💎 Việt kiều &amp; Nhân tố mới</option>
                <option value="all-trending">🔥 Tin nóng tổng hợp</option>
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Brand Preset áp dụng
              </span>
              <select
                value={config.presetId}
                onChange={(event) => {
                  void persistConfig({ ...config, presetId: event.target.value });
                }}
                className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
              >
                {presets.map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Ngưỡng Credit ElevenLabs tối thiểu
              </span>
              <input
                type="number"
                min={0}
                max={100000}
                step={500}
                value={config.minElevenLabsCredits}
                onChange={(event) => {
                  const val = Number(event.target.value);
                  if (Number.isFinite(val)) {
                    void persistConfig({
                      ...config,
                      minElevenLabsCredits: Math.max(0, Math.round(val)),
                    });
                  }
                }}
                className="rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 text-xs text-zinc-100 outline-none focus:border-violet-500"
              />
            </label>
          </div>

          {/* Nút chạy thử ngay */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
            <div className="text-xs text-zinc-400">
              {isRunnerBusy
                ? "Bộ tự động đang quét tin và xử lý bài báo..."
                : "Kiểm tra ngay toàn bộ quy trình quét RSS, ElevenLabs và hàng đợi render."}
            </div>
            <button
              type="button"
              disabled={triggering || isRunnerBusy}
              onClick={() => {
                void handleRunNow();
              }}
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {triggering || isRunnerBusy ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              Chạy thử lịch ngay bây giờ
            </button>
          </div>

          {/* Nhật ký chạy gần đây */}
          <div className="flex flex-col gap-2.5">
            <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
              Nhật ký chạy tự động gần đây
            </span>
            {logs.length === 0 ? (
              <p className="rounded-2xl border border-zinc-800 bg-zinc-950/60 p-4 text-xs text-zinc-500">
                Chưa có phiên chạy tự động nào được ghi nhận.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-3.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${logStatusClass(
                            log.status,
                          )}`}
                        >
                          {logStatusLabel(log.status)}
                        </span>
                        <span className="font-medium text-zinc-200">
                          {log.slotTime}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-500">
                        {new Intl.DateTimeFormat("vi-VN", {
                          dateStyle: "short",
                          timeStyle: "short",
                        }).format(new Date(log.triggeredAt))}
                      </span>
                    </div>
                    <p className="mt-1.5 text-zinc-300">{log.message}</p>
                    {log.articles.length > 0 ? (
                      <ul className="mt-2 flex flex-col gap-1 border-t border-zinc-800/80 pt-2 text-[11px] text-zinc-400">
                        {log.articles.map((art, idx) => (
                          <li key={`${log.id}-${idx}`} className="truncate">
                            • {art.title}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Hướng dẫn chạy ngầm Windows 1 chạm */}
          <div className="rounded-2xl border border-zinc-800 bg-zinc-950/60">
            <button
              type="button"
              onClick={() => setShowWindowsGuide((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-zinc-300 hover:text-zinc-100"
            >
              <span className="inline-flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                Hướng dẫn chạy ngầm Windows 1 chạm (Task Scheduler)
              </span>
              {showWindowsGuide ? (
                <ChevronUp className="h-4 w-4" />
              ) : (
                <ChevronDown className="h-4 w-4" />
              )}
            </button>
            {showWindowsGuide ? (
              <div className="flex flex-col gap-2 border-t border-zinc-800 px-4 py-3 text-xs text-zinc-400">
                <p>
                  Tạo file <code className="text-zinc-200">start-background.bat</code> với nội dung bên dưới và gắn vào{" "}
                  <strong className="text-zinc-200">Windows Task Scheduler</strong> (Trigger: At startup) để server luôn chạy ngầm cùng máy tính:
                </p>
                <pre className="overflow-x-auto rounded-xl border border-zinc-800 bg-slate-950 p-3 font-mono text-[11px] text-emerald-300">
                  {WINDOWS_BAT_CONTENT}
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    void handleCopyBat();
                  }}
                  className="inline-flex w-fit items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-violet-400"
                >
                  {copiedBat ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      Đã sao chép
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Sao chép start-background.bat
                    </>
                  )}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}

function logStatusClass(status: SchedulerRunLog["status"]): string {
  switch (status) {
    case "completed":
      return "bg-emerald-500/20 text-emerald-300";
    case "running":
      return "bg-violet-500/20 text-violet-300";
    case "skipped":
      return "bg-amber-500/20 text-amber-300";
    case "failed":
      return "bg-rose-500/20 text-rose-300";
  }
}

function logStatusLabel(status: SchedulerRunLog["status"]): string {
  switch (status) {
    case "completed":
      return "Hoàn tất";
    case "running":
      return "Đang chạy";
    case "skipped":
      return "Tạm bỏ qua";
    case "failed":
      return "Thất bại";
  }
}

"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  BookOpen,
  Brain,
  Box,
  Clapperboard,
  Clock,
  FileText,
  Image as ImageIcon,
  Link2,
  LoaderCircle,
  Mic,
  Newspaper,
  RefreshCw,
  Rocket,
  Sparkles,
  Square,
  Volume2,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { BrandPresetSelector } from "@/components/BrandPresetSelector";
import { AUTO_DURATION_STRATEGIES } from "@/lib/auto-duration";
import { PRESET_CHANGED_EVENT } from "@/lib/brand-presets";
import { parseArticleUrl } from "@/lib/mock-storyboard";
import { STYLE_OPTIONS, VOICE_OPTIONS } from "@/lib/options";
import {
  readStoredCustomVoiceId,
  readStoredTtsProvider,
  readStoredVoiceSpeed,
  saveStoredCustomVoiceId,
  saveStoredTtsProvider,
  saveStoredVoiceSpeed,
} from "@/lib/voice-storage";
import type {
  AutoDurationStrategy,
  DurationEstimateResult,
  ProjectConfig,
  SeriesPartPlan,
  SeriesProposal,
  TtsProvider,
  VideoStyle,
} from "@/types/video";

const STYLE_ICONS: Record<VideoStyle, LucideIcon> = {
  "news-flash": Newspaper,
  cinematic: Clapperboard,
  "illustration-3d": Box,
  psychology: Brain,
};

interface ConfigFormProps {
  config: ProjectConfig;
  submitting: boolean;
  error: string | null;
  autoPilot: boolean;
  autoDurationStrategy: AutoDurationStrategy;
  deepAnalysisEnabled?: boolean;
  newsSlot?: ReactNode;
  onAutoPilotChange: (enabled: boolean) => void;
  onAutoDurationStrategyChange: (strategy: AutoDurationStrategy) => void;
  onDeepAnalysisEnabledChange?: (enabled: boolean) => void;
  onDurationEstimated?: (normalizedUrl: string, seconds: number) => void;
  onRunSeriesPart?: (part: SeriesPartPlan) => void;
  onRunSeriesBatch?: (
    proposal: SeriesProposal,
    articleUrl: string,
    articleTitle: string,
  ) => void;
  onChange: (config: ProjectConfig) => void;
  onSubmit: () => void;
}

export function ConfigForm({
  config,
  submitting,
  error,
  autoPilot,
  autoDurationStrategy,
  deepAnalysisEnabled = true,
  newsSlot,
  onAutoPilotChange,
  onAutoDurationStrategyChange,
  onDeepAnalysisEnabledChange,
  onDurationEstimated,
  onRunSeriesPart,
  onRunSeriesBatch,
  onChange,
  onSubmit,
}: ConfigFormProps) {
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<DurationEstimateResult | null>(null);
  const [customVoiceId, setCustomVoiceId] = useState("");
  const [ttsProvider, setTtsProvider] = useState<TtsProvider>("f5-tts");
  const [voiceSpeed, setVoiceSpeed] = useState(1.0);
  const [previewingVoice, setPreviewingVoice] = useState(false);
  const [playingPreview, setPlayingPreview] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const lastEstimatedUrlRef = useRef<string>("");
  const abortRef = useRef<AbortController | null>(null);
  const configRef = useRef(config);

  useEffect(() => {
    configRef.current = config;
  }, [config]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setCustomVoiceId(readStoredCustomVoiceId());
        setTtsProvider(readStoredTtsProvider());
        setVoiceSpeed(readStoredVoiceSpeed());
      }
    });
    const handlePresetChanged = () => {
      setCustomVoiceId(readStoredCustomVoiceId());
    };
    window.addEventListener(PRESET_CHANGED_EVENT, handlePresetChanged);
    return () => {
      active = false;
      window.removeEventListener(PRESET_CHANGED_EVENT, handlePresetChanged);
      previewAudioRef.current?.pause();
    };
  }, []);

  async function handlePreviewVoice() {
    if (playingPreview) {
      previewAudioRef.current?.pause();
      setPlayingPreview(false);
      return;
    }

    setPreviewingVoice(true);
    setPreviewError(null);
    try {
      const response = await fetch("/api/voice-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ttsProvider,
          voice: config.voice,
          ...(customVoiceId.trim() ? { voiceId: customVoiceId.trim() } : {}),
        }),
      });

      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error ?? "Không thể nghe thử giọng đọc.");
      }

      const blob = await response.blob();
      const audioUrl = URL.createObjectURL(blob);
      previewAudioRef.current?.pause();
      const audio = new Audio(audioUrl);
      previewAudioRef.current = audio;
      audio.onended = () => {
        setPlayingPreview(false);
        URL.revokeObjectURL(audioUrl);
      };
      audio.onerror = () => {
        setPlayingPreview(false);
        URL.revokeObjectURL(audioUrl);
      };
      setPlayingPreview(true);
      await audio.play();
    } catch (caught) {
      setPlayingPreview(false);
      setPreviewError(
        caught instanceof Error ? caught.message : "Không thể nghe thử giọng đọc.",
      );
    } finally {
      setPreviewingVoice(false);
    }
  }

  const runEstimate = useCallback(
    async (targetUrl: string) => {
      const parsed = parseArticleUrl(targetUrl);
      if (!parsed) {
        return;
      }
      const normalized = parsed.toString();
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setEstimating(true);
      setEstimateError(null);

      try {
        const response = await fetch("/api/estimate-duration", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: normalized }),
          signal: controller.signal,
        });
        const payload = (await response.json()) as DurationEstimateResult & {
          error?: string;
        };
        if (!response.ok || !Array.isArray(payload.options)) {
          throw new Error(payload.error ?? "Không thể phân tích độ dài bài báo.");
        }
        if (controller.signal.aborted) {
          return;
        }
        lastEstimatedUrlRef.current = normalized;
        setEstimate(payload);
        const enabledOptions = payload.options.filter((opt) => !opt.disabled);
        const picked =
          autoDurationStrategy === "fast"
            ? (enabledOptions.find((opt) => opt.id === "short") ?? enabledOptions[0])
            : autoDurationStrategy === "detailed"
              ? (enabledOptions.find((opt) => opt.id === "deep") ??
                enabledOptions.find((opt) => opt.id === "standard") ??
                enabledOptions[enabledOptions.length - 1])
              : (enabledOptions.find((opt) => opt.recommended) ?? enabledOptions[0]);
        if (picked) {
          onChange({ ...configRef.current, url: normalized, duration: picked.seconds });
          onDurationEstimated?.(normalized, picked.seconds);
        }
      } catch (caught) {
        if (controller.signal.aborted) {
          return;
        }
        setEstimateError(
          caught instanceof Error
            ? caught.message
            : "Không thể phân tích độ dài bài báo.",
        );
      } finally {
        if (!controller.signal.aborted) {
          setEstimating(false);
        }
      }
    },
    [autoDurationStrategy, onChange, onDurationEstimated],
  );

  // Tự động phân tích khi người dùng dán URL hợp lệ (debounce 350ms)
  useEffect(() => {
    const parsed = parseArticleUrl(config.url);
    if (!parsed) {
      return;
    }
    const normalized = parsed.toString();
    if (normalized === lastEstimatedUrlRef.current) {
      return;
    }

    const timer = window.setTimeout(() => {
      void runEstimate(normalized);
    }, 350);

    return () => {
      window.clearTimeout(timer);
    };
  }, [config.url, runEstimate]);

  const validUrl = parseArticleUrl(config.url)?.toString() ?? "";

  return (
    <form
      className="mx-auto flex w-full max-w-3xl flex-col gap-6"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5 shadow-2xl shadow-black/20 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <span className="text-xs font-medium text-zinc-400">
            Bộ cấu hình thương hiệu đang dùng:
          </span>
          <BrandPresetSelector currentVoiceId={config.voice} />
        </div>
        <label className="flex flex-col gap-2" htmlFor="article-url">
          <span className="flex items-center gap-2 text-sm font-medium text-zinc-200">
            <Link2 className="h-4 w-4 text-violet-300" />
            URL bài báo
          </span>
          <input
            id="article-url"
            type="url"
            inputMode="url"
            required
            placeholder="https://vnexpress.net/bai-bao-cua-ban"
            value={config.url}
            onChange={(event) => onChange({ ...config, url: event.target.value })}
            className="w-full rounded-2xl border border-zinc-800 bg-slate-950 px-4 py-3 text-sm text-zinc-100 outline-none transition placeholder:text-zinc-600 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/30"
          />
        </label>
      </section>

      {newsSlot}

      <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#FFD700]" />
            <h2 className="text-sm font-medium text-zinc-200">
              Thời lượng video (AI đề xuất theo nội dung báo)
            </h2>
          </div>

          {validUrl ? (
            <button
              type="button"
              onClick={() => {
                void runEstimate(validUrl);
              }}
              disabled={estimating}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/60 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${estimating ? "animate-spin" : ""}`} />
              {estimating ? "Đang phân tích..." : "Phân tích lại"}
            </button>
          ) : null}
        </div>

        {estimating ? (
          <div className="flex items-center gap-2.5 rounded-2xl border border-violet-500/30 bg-violet-500/10 px-4 py-3 text-xs text-violet-200">
            <LoaderCircle className="h-4 w-4 animate-spin text-violet-300" />
            AI đang đọc bài báo, đếm số chữ & ảnh để đề xuất thời lượng tối ưu...
          </div>
        ) : null}

        {estimateError ? (
          <p className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
            {estimateError}
          </p>
        ) : null}

        {estimate && !estimating ? (
          <div className="flex flex-col gap-2 rounded-2xl border border-zinc-800 bg-slate-950/80 p-3.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 rounded-md bg-violet-500/15 px-2 py-0.5 font-medium text-violet-200">
                <FileText className="h-3 w-3" />
                {estimate.wordCount.toLocaleString("vi-VN")} chữ
              </span>
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 font-medium text-emerald-300">
                <ImageIcon className="h-3 w-3" />
                {estimate.imageCount} ảnh trong bài
              </span>
            </div>
            <p className="text-xs leading-5 text-zinc-300">{estimate.analysisNote}</p>
          </div>
        ) : null}

        {estimate ? (
          <div className="grid gap-3 sm:grid-cols-3">
            {estimate.options.map((option) => {
              const selected = config.duration === option.seconds && !option.disabled;
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={option.disabled}
                  onClick={() => onChange({ ...config, duration: option.seconds })}
                  className={`relative flex flex-col justify-between rounded-2xl border p-4 text-left transition ${option.disabled
                      ? "cursor-not-allowed border-zinc-800/70 bg-slate-950/40 opacity-50"
                      : selected
                        ? "border-[#FFD700] bg-[#FFD700]/10 ring-1 ring-[#FFD700]/40"
                        : "border-zinc-800 bg-slate-950/60 hover:border-zinc-600"
                    }`}
                  aria-pressed={selected}
                >
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-xs font-medium text-zinc-400">
                        {option.label}
                      </span>
                      {option.recommended && !option.disabled ? (
                        <span className="rounded-full bg-[#FFD700]/20 px-2 py-0.5 text-[10px] font-semibold text-[#FFD700]">
                          ✨ AI Khuyên dùng
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 text-2xl font-bold text-zinc-50">
                      {option.seconds} giây
                    </p>
                    <p className="text-[11px] font-medium text-violet-300">
                      ~{option.estimatedScenes} cảnh
                    </p>
                  </div>
                  <p className="mt-2.5 text-xs leading-4 text-zinc-400">
                    {option.disabled && option.disabledReason
                      ? option.disabledReason
                      : option.description}
                  </p>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-zinc-800 px-4 py-3 text-xs text-zinc-400">
            Dán URL hoặc chọn một bài báo ở trên để AI tự động đề xuất 3 mức thời lượng phù hợp. Hiện đang đặt mặc định:{" "}
            <strong className="text-zinc-200">{config.duration} giây</strong>.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-zinc-800/80 bg-slate-950/60 px-4 py-2.5">
          <span className="text-xs text-zinc-400">Hoặc tự chỉnh số giây lẻ:</span>
          <input
            type="range"
            min={20}
            max={150}
            step={1}
            value={config.duration}
            onChange={(event) =>
              onChange({ ...config, duration: Number(event.target.value) })
            }
            aria-label="Tự chỉnh số giây video"
            className="min-w-[140px] flex-1 accent-[#FFD700]"
          />
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={20}
              max={150}
              value={config.duration}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (Number.isFinite(next)) {
                  onChange({
                    ...config,
                    duration: Math.max(20, Math.min(150, Math.round(next))),
                  });
                }
              }}
              aria-label="Nhập số giây video"
              className="w-16 rounded-xl border border-zinc-800 bg-slate-950 px-2.5 py-1 text-center text-xs font-semibold text-[#FFD700] outline-none focus:border-[#FFD700]"
            />
            <span className="text-xs text-zinc-400">giây</span>
          </div>
        </div>

        {estimate?.seriesProposal?.isRecommended && validUrl ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-[#FFD700]/70 bg-[#FFD700]/10 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <BookOpen className="h-4 w-4 text-[#FFD700]" />
                <h3 className="text-sm font-semibold text-[#FFD700]">
                  Bài báo dài — Đề xuất tách Series 2 Phần
                </h3>
              </div>
              <span className="rounded-full bg-[#FFD700]/20 px-2.5 py-0.5 text-[11px] font-semibold text-[#FFD700]">
                Series 2 tập
              </span>
            </div>
            <p className="text-xs leading-5 text-zinc-200">
              {estimate.seriesProposal.reason}
            </p>

            <div className="grid gap-3 sm:grid-cols-2">
              {[estimate.seriesProposal.part1, estimate.seriesProposal.part2].map(
                (part) => (
                  <div
                    key={part.partNumber}
                    className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-800 bg-slate-950/90 p-3"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-md bg-[#FFD700]/15 px-2 py-0.5 text-[11px] font-bold text-[#FFD700]">
                          PHẦN {part.partNumber}/2
                        </span>
                        <span className="text-xs font-semibold text-emerald-300">
                          ~{part.durationSec} giây
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-zinc-100">
                        {part.title}
                      </p>
                      <p className="mt-1 text-[11px] leading-4 text-zinc-400">
                        {part.focusSummary}
                      </p>
                    </div>
                  </div>
                ),
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {onRunSeriesPart ? (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => onRunSeriesPart(estimate.seriesProposal!.part1)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-[#FFD700] hover:text-[#FFD700] disabled:opacity-60"
                  >
                    Tạo Phần 1
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => onRunSeriesPart(estimate.seriesProposal!.part2)}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-zinc-100 transition hover:border-[#FFD700] hover:text-[#FFD700] disabled:opacity-60"
                  >
                    Tạo Phần 2
                  </button>
                </>
              ) : null}

              {onRunSeriesBatch ? (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() =>
                    onRunSeriesBatch(
                      estimate.seriesProposal!,
                      validUrl,
                      estimate.title,
                    )
                  }
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#FFD700] to-[#22C55E] px-4 py-2 text-xs font-bold text-slate-950 shadow-lg transition hover:brightness-110 disabled:opacity-60"
                >
                  <Rocket className="h-3.5 w-3.5" />
                  Xuất tự động cả 2 Phần
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5 sm:p-6">
        <h2 className="text-sm font-medium text-zinc-200">Phong cách</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {STYLE_OPTIONS.map((option) => {
            const Icon = STYLE_ICONS[option.id];
            const selected = config.style === option.id;
            return (
              <button
                key={option.id}
                type="button"
                onClick={() => onChange({ ...config, style: option.id })}
                className={`flex gap-3 rounded-2xl border px-4 py-4 text-left transition ${selected
                    ? "border-indigo-400 bg-indigo-500/10"
                    : "border-zinc-800 hover:border-zinc-700"
                  }`}
                aria-pressed={selected}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-violet-200">
                  <Icon className="h-5 w-5" />
                </span>
                <span>
                  <span className="block text-sm font-semibold text-zinc-50">
                    {option.label}
                  </span>
                  <span className="mt-1 block text-sm text-zinc-400">
                    {option.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-3xl border border-zinc-800 bg-zinc-950/70 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-medium text-zinc-200">
            <Mic className="h-4 w-4 text-violet-300" />
            Giọng đọc
          </h2>
          <div className="flex items-center gap-1.5 rounded-xl border border-zinc-800 bg-slate-950 p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setTtsProvider("f5-tts");
                saveStoredTtsProvider("f5-tts");
              }}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${ttsProvider === "f5-tts"
                  ? "bg-[#22C55E] text-slate-950"
                  : "text-zinc-400 hover:text-zinc-200"
                }`}
            >
              F5-TTS Việt Nam (Miễn phí)
            </button>
            <button
              type="button"
              onClick={() => {
                setTtsProvider("elevenlabs");
                saveStoredTtsProvider("elevenlabs");
              }}
              className={`rounded-lg px-2.5 py-1 font-medium transition ${ttsProvider === "elevenlabs"
                  ? "bg-violet-500 text-white"
                  : "text-zinc-400 hover:text-zinc-200"
                }`}
            >
              ElevenLabs
            </button>
          </div>
        </div>
        <div className="mt-3 grid gap-2">
          {VOICE_OPTIONS.map((option) => {
            const selected = config.voice === option.id;
            return (
              <label
                key={option.id}
                className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 transition ${selected
                    ? "border-violet-500 bg-violet-500/10"
                    : "border-zinc-800 hover:border-zinc-700"
                  }`}
              >
                <input
                  type="radio"
                  name="voice"
                  value={option.id}
                  checked={selected}
                  onChange={() => onChange({ ...config, voice: option.id })}
                  className="accent-violet-500"
                />
                <span>
                  <span className="block text-sm font-medium text-zinc-100">
                    {option.label}
                  </span>
                  <span className="block text-xs text-zinc-400">{option.description}</span>
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-4 flex flex-col gap-2 rounded-2xl border border-zinc-800/80 bg-slate-950/70 p-3.5">
          <label
            htmlFor="custom-voice-id"
            className="text-xs font-medium text-zinc-300"
          >
            Voice ID ElevenLabs tùy chỉnh (Giọng Việt bản xứ — ưu tiên cao nhất)
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="custom-voice-id"
              type="text"
              maxLength={64}
              value={customVoiceId}
              onChange={(event) => {
                const next = event.target.value;
                setCustomVoiceId(next);
                saveStoredCustomVoiceId(next);
              }}
              placeholder="Dán Voice ID từ ElevenLabs (vd: XBDAUT8ybuJTTCoOLSUj)"
              className="flex-1 rounded-xl border border-zinc-800 bg-slate-950 px-3 py-2 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-[#FFD700]"
            />
            <button
              type="button"
              onClick={() => {
                void handlePreviewVoice();
              }}
              disabled={previewingVoice}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20 disabled:opacity-60"
            >
              {previewingVoice ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : playingPreview ? (
                <Square className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
              {playingPreview ? "Dừng nghe" : "Nghe thử 1 câu tiếng Việt"}
            </button>
          </div>
          {previewError ? (
            <p className="text-xs text-rose-300">{previewError}</p>
          ) : (
            <p className="text-[11px] text-zinc-500">
              Để trống để dùng <code className="text-zinc-400">ELEVENLABS_VOICE_ID</code> mặc định trong <code className="text-zinc-400">.env.local</code> hoặc giọng đã chọn ở trên.
            </p>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-emerald-500/25 bg-slate-950/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="voice-speed-range"
              className="text-xs font-medium text-zinc-200"
            >
              Tốc độ giọng đọc ({ttsProvider === "f5-tts" ? "F5-TTS Việt Nam" : "ElevenLabs"}):{" "}
              <strong className="text-emerald-300">{voiceSpeed.toFixed(2)}x</strong>
            </label>
            <span className="rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
              🔒 Khóa tốc độ tự nhiên 1.0x — Ảnh &amp; chuyển cảnh tự khớp 100% theo giọng
            </span>
          </div>

          <input
            id="voice-speed-range"
            type="range"
            min={0.92}
            max={1.05}
            step={0.01}
            value={voiceSpeed}
            onChange={(event) => {
              const next = Number(event.target.value);
              setVoiceSpeed(next);
              saveStoredVoiceSpeed(next);
            }}
            className="w-full accent-emerald-400"
          />

          <div className="flex flex-wrap gap-2">
            {[
              { value: 0.95, label: "🐢 0.95x Sâu lắng, truyền cảm" },
              { value: 1.0, label: "🎙️ 1.0x Tự nhiên chuẩn bản tin (Khuyên dùng)" },
              { value: 1.03, label: "⚡ 1.03x Nhịp tin gọn" },
            ].map((preset) => {
              const active = Math.abs(voiceSpeed - preset.value) < 0.005;
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    setVoiceSpeed(preset.value);
                    saveStoredVoiceSpeed(preset.value);
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? "border-emerald-400 bg-emerald-500/20 text-emerald-100"
                      : "border-zinc-700 bg-slate-900 text-zinc-300 hover:border-emerald-500/40"
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-2 rounded-3xl border border-emerald-500/30 bg-emerald-950/15 px-5 py-4">
        <label className="flex cursor-pointer items-center justify-between gap-4">
          <span className="flex-1">
            <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-zinc-100">
              <span>🧠 Phân tích chuyên sâu 2 bước &amp; Đa nguồn</span>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                Khuyên dùng
              </span>
            </span>
            <span className="mt-1 block text-xs leading-5 text-zinc-400">
              Đối chiếu nhiều nguồn báo, bóc tách chiến thuật, pháp lý Việt kiều &amp; 2 luồng tranh luận trước khi viết kịch bản.
            </span>
          </span>
          <input
            type="checkbox"
            checked={deepAnalysisEnabled}
            onChange={(event) => onDeepAnalysisEnabledChange?.(event.target.checked)}
            className="h-5 w-5 shrink-0 accent-emerald-400"
          />
        </label>
      </section>

      <section
        className={`flex flex-col gap-3 rounded-3xl border p-5 transition ${autoPilot
            ? "border-[#FFD700]/60 bg-[#FFD700]/10"
            : "border-zinc-800 bg-zinc-950/70"
          }`}
      >
        <label className="flex cursor-pointer items-start justify-between gap-4">
          <span className="flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <Zap
                className={`h-4 w-4 ${autoPilot ? "text-[#FFD700]" : "text-zinc-400"}`}
              />
              <span className="text-sm font-semibold text-zinc-100">
                Tạo nhanh 1 chạm (Auto-Pilot)
              </span>
              <span className="rounded-full bg-[#22C55E]/20 px-2 py-0.5 text-[10px] font-semibold text-[#22C55E]">
                1-Tap
              </span>
            </span>
            <span className="mt-1.5 block text-xs leading-5 text-zinc-400">
              Tự động viết kịch bản → Bù ảnh AI 9:16 → Lồng tiếng ElevenLabs → Đẩy vào hàng đợi xuất MP4
            </span>
          </span>
          <input
            type="checkbox"
            checked={autoPilot}
            onChange={(event) => onAutoPilotChange(event.target.checked)}
            className="mt-1 h-5 w-5 shrink-0 accent-[#FFD700]"
          />
        </label>

        <div className="flex flex-col gap-1.5 border-t border-zinc-800/80 pt-3 sm:flex-row sm:items-center sm:justify-between">
          <label
            htmlFor="auto-duration-strategy"
            className="text-xs font-medium text-zinc-300"
          >
            Chiến lược thời lượng tự động (Auto-Pilot & Hàng loạt):
          </label>
          <select
            id="auto-duration-strategy"
            value={autoDurationStrategy}
            onChange={(event) =>
              onAutoDurationStrategyChange(event.target.value as AutoDurationStrategy)
            }
            className="rounded-xl border border-zinc-700 bg-slate-950 px-3 py-2 text-xs font-medium text-zinc-100 outline-none focus:border-[#FFD700]"
          >
            {AUTO_DURATION_STRATEGIES.map((strategy) => (
              <option key={strategy.id} value={strategy.id}>
                {strategy.label}
              </option>
            ))}
          </select>
        </div>
      </section>

      {error ? (
        <p role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={submitting}
        className={`inline-flex items-center justify-center gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold shadow-lg transition hover:brightness-110 disabled:cursor-wait disabled:opacity-70 ${autoPilot
            ? "bg-gradient-to-r from-[#FFD700] to-[#22C55E] text-slate-950 shadow-emerald-950/30"
            : "bg-gradient-to-r from-violet-500 to-indigo-500 text-white shadow-violet-950/40"
          }`}
      >
        {submitting ? (
          <LoaderCircle className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {submitting ? "Đang đọc bài và viết kịch bản..." : "Phân tích & Tạo kịch bản"}
      </button>
    </form>
  );
}

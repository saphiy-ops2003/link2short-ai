"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  Download,
  History,
  Image as ImageIcon,
  LoaderCircle,
  RotateCcw,
  Square,
  Upload,
  XCircle,
} from "lucide-react";
import { dispatchRefreshSystemStatus } from "@/components/HeaderStatusBar";
import { readStoredTtsDictionary } from "@/components/pronunciation-dictionary-modal";
import type { BatchArticleSelection } from "@/components/trending-news-panel";
import { AUDIO_EFFECTS_STORAGE_KEY, normalizeAudioEffects } from "@/lib/bgm-catalog";
import { readStoredDeepAnalysisEnabled } from "@/lib/deep-analysis-storage";
import { getActiveBrandPreset } from "@/lib/brand-presets";
import { VIDEO_EFFECTS_STORAGE_KEY, normalizeVideoEffects } from "@/lib/video-effects";
import { resolveAutoDurationSeconds } from "@/lib/auto-duration";
import {
  readStoredCustomVoiceId,
  readStoredTtsProvider,
  readStoredVoiceSpeed,
} from "@/lib/voice-storage";
import { hideNewsUrlInStorage } from "@/lib/news-url";
import { normalizeSubtitleStyle } from "@/lib/subtitle-defaults";
import {
  DEFAULT_WATERMARK_CONFIG,
  type AutoDurationStrategy,
  type DebateStanceMode,
  type ImageOrientation,
  type ImageSource,
  type ProjectConfig,
  type Scene,
  type SeriesPartPlan,
  type TrendingNewsItem,
  type VideoEffectsConfig,
  type WatermarkConfig,
  type WordTiming,
} from "@/types/video";

export interface BatchItemState {
  id: string;
  url: string;
  title: string;
  thumbnail?: string;
  clusterArticles?: TrendingNewsItem[];
  recommendedStance?: DebateStanceMode;
  seriesPart?: 1 | 2;
  seriesPlan?: SeriesPartPlan;
  targetDurationSec?: number;
  status: "queued" | "preparing" | "rendering" | "completed" | "failed" | "cancelled";
  stageText: string;
  progress: number;
  jobId?: string;
  outputUrl?: string;
  coverUrl?: string;
  customCoverUrl?: string;
  srtUrl?: string;
  error?: string;
}

interface BatchAutoPilotPanelProps {
  articles: BatchArticleSelection[];
  config: ProjectConfig;
  autoDurationStrategy?: AutoDurationStrategy;
  onBack: () => void;
}

export function BatchAutoPilotPanel({
  articles,
  config,
  autoDurationStrategy = "ai-recommended",
  onBack,
}: BatchAutoPilotPanelProps) {
  const [items, setItems] = useState<BatchItemState[]>(() =>
    articles.map((article, index) => ({
      id: `batch-${index + 1}-${Date.now()}`,
      url: article.url,
      title: article.title,
      thumbnail: article.thumbnail,
      clusterArticles: article.clusterArticles,
      recommendedStance: article.recommendedStance,
      seriesPart: article.seriesPart,
      seriesPlan: article.seriesPlan,
      targetDurationSec: article.targetDurationSec,
      status: "queued",
      stageText: "Đang xếp hàng chuẩn bị...",
      progress: 0,
    })),
  );

  const [brokenThumbnails, setBrokenThumbnails] = useState<Record<string, boolean>>({});
  const [uploadingCoverIds, setUploadingCoverIds] = useState<Record<string, boolean>>({});
  const [coverUploadError, setCoverUploadError] = useState<string | null>(null);
  const itemsRef = useRef<BatchItemState[]>(items);
  const preparingRef = useRef(false);
  const mountedRef = useRef(true);
  const narrationsMapRef = useRef<Map<string, string[]>>(new Map());
  const seoTriggeredRef = useRef<Set<string>>(new Set());

  const updateItem = useCallback((id: string, patch: Partial<BatchItemState>) => {
    setItems((prev) => {
      const next = prev.map((item) => (item.id === id ? { ...item, ...patch } : item));
      itemsRef.current = next;
      return next;
    });
  }, []);

  const prepareSingleArticle = useCallback(
    async (item: BatchItemState) => {
      try {
        // 1. Ước lượng thời lượng tối ưu & viết kịch bản Gemini
        updateItem(item.id, {
          status: "preparing",
          stageText: "Đang ước lượng thời lượng & viết kịch bản...",
          progress: 10,
          error: undefined,
        });

        const targetDurationSec =
          item.seriesPlan?.durationSec ??
          item.targetDurationSec ??
          (await resolveAutoDurationSeconds(item.url, autoDurationStrategy));

        const analyzeRes = await fetch("/api/analyze", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: item.url,
            duration: targetDurationSec,
            targetDurationSec,
            style: config.style,
            enableDeepAnalysis: readStoredDeepAnalysisEnabled(),
            autoCorrectFactCheck: true,
            ...(item.clusterArticles?.length
              ? { clusterArticles: item.clusterArticles }
              : {}),
            ...(item.recommendedStance
              ? { recommendedStance: item.recommendedStance }
              : {}),
            ...(item.seriesPart ? { seriesPart: item.seriesPart } : {}),
            ...(item.seriesPlan ? { seriesPlan: item.seriesPlan } : {}),
          }),
        });
        const analyzePayload = (await analyzeRes.json()) as {
          jobId?: string;
          scenes?: Scene[];
          openingHookBanner?: string;
          recommendedCoverHeadline?: string;
          error?: string;
        };
        if (!analyzeRes.ok || !analyzePayload.scenes?.length) {
          throw new Error(analyzePayload.error ?? "Không thể phân tích bài báo.");
        }

        const jobId = analyzePayload.jobId ?? crypto.randomUUID();
        const scenes: Scene[] = [...analyzePayload.scenes];
        const latestItem = itemsRef.current.find((entry) => entry.id === item.id);
        if (latestItem?.customCoverUrl && scenes.length > 0) {
          scenes[0] = {
            ...scenes[0],
            imageUrl: latestItem.customCoverUrl,
            imageSource: "upload",
            isCoverImage: true,
          };
        }
        narrationsMapRef.current.set(
          item.id,
          scenes.map((scene) => scene.narration),
        );

        // 2. Bù ảnh AI (xAI) tối đa 2 ảnh/lượt cho các cảnh còn thiếu ảnh
        const missingIndices = scenes
          .map((scene, idx) => (!scene.imageUrl.startsWith("/temp/") ? idx : -1))
          .filter((idx) => idx >= 0);

        if (missingIndices.length > 0) {
          let doneImages = 0;
          let cursor = 0;
          updateItem(item.id, {
            stageText: `Đang tìm & tạo ảnh (0/${missingIndices.length})...`,
            progress: 22,
          });

          const worker = async () => {
            while (true) {
              const pos = cursor;
              cursor += 1;
              if (pos >= missingIndices.length) {
                return;
              }
              const sceneIdx = missingIndices[pos];
              const scene = scenes[sceneIdx];
              const imgRes = await fetch("/api/generate-image", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  prompt: scene.imagePrompt,
                  sceneId: scene.id,
                  jobId,
                }),
              });
              const imgPayload = (await imgRes.json()) as {
                imageUrl?: string;
                error?: string;
              };
              if (!imgRes.ok || !imgPayload.imageUrl) {
                throw new Error(
                  imgPayload.error ?? `Không tạo được ảnh AI cho cảnh ${sceneIdx + 1}.`,
                );
              }
              scenes[sceneIdx] = {
                ...scene,
                imageUrl: imgPayload.imageUrl,
                imageSource: "ai",
                imageOrientation: "vertical",
              };
              doneImages += 1;
              updateItem(item.id, {
                stageText: `Đang tìm & tạo ảnh (${doneImages}/${missingIndices.length})...`,
                progress: 22 + Math.round((doneImages / missingIndices.length) * 15),
              });
            }
          };

          await Promise.all(
            Array.from({ length: Math.min(2, missingIndices.length) }, () => worker()),
          );
        } else {
          updateItem(item.id, {
            stageText: "Đã đủ ảnh báo & ảnh tìm kiếm!",
            progress: 37,
          });
        }

        // 3. Lồng tiếng ElevenLabs (kèm từ điển phát âm) + wordTimings
        updateItem(item.id, {
          stageText: "Đang lồng tiếng ElevenLabs...",
          progress: 40,
        });

        const assets = await requestAssetsStreamBatch(
          config.voice,
          jobId,
          scenes,
          (voiceIdx, total) => {
            const pct = 40 + Math.round((voiceIdx / Math.max(1, total)) * 15);
            updateItem(item.id, {
              stageText: `Đang lồng tiếng (${voiceIdx}/${total})...`,
              progress: pct,
            });
          },
          targetDurationSec,
        );
        dispatchRefreshSystemStatus();

        const resolvedScenes = scenes.map((scene, idx) => ({
          ...scene,
          imageUrl: assets.scenes[idx]?.imageUrl ?? scene.imageUrl,
          imageSource: assets.scenes[idx]?.imageSource ?? scene.imageSource,
          imageOrientation:
            assets.scenes[idx]?.imageOrientation ?? scene.imageOrientation,
          audioUrl: assets.scenes[idx]?.audioUrl ?? scene.audioUrl,
          durationSec: assets.scenes[idx]?.durationSec ?? scene.durationSec,
          audioDurationSec:
            assets.scenes[idx]?.audioDurationSec ?? scene.audioDurationSec,
          tailPauseSec: assets.scenes[idx]?.tailPauseSec ?? scene.tailPauseSec,
          secondaryImageUrl:
            assets.scenes[idx]?.secondaryImageUrl ?? scene.secondaryImageUrl,
          durationInFrames:
            assets.scenes[idx]?.durationInFrames ?? scene.durationInFrames,
          wordTimings: assets.scenes[idx]?.wordTimings ?? scene.wordTimings,
        }));

        // 4. Đẩy sang hàng đợi render ngầm /api/render
        const subtitleStyle = normalizeSubtitleStyle(
          readOptionalStoredJson("link2short_subtitle_style") ??
            getActiveBrandPreset().subtitleStyle,
        );
        const watermark = readStoredJson<WatermarkConfig>(
          "link2short_watermark_config",
          DEFAULT_WATERMARK_CONFIG,
        );
        const audioEffects = normalizeAudioEffects(
          readOptionalStoredJson(AUDIO_EFFECTS_STORAGE_KEY) ??
            getActiveBrandPreset().audioEffects,
        );
        const storedVideoEffects = normalizeVideoEffects(
          readOptionalStoredJson(VIDEO_EFFECTS_STORAGE_KEY) ??
            getActiveBrandPreset().videoEffects,
        );
        const videoEffects: VideoEffectsConfig =
          item.seriesPart === 1 || item.seriesPart === 2
            ? {
              ...storedVideoEffects,
              topBannerBadge: item.seriesPart === 1 ? "PHẦN 1/2" : "PHẦN 2/2",
            }
            : storedVideoEffects;
        const totalDurationSec = Math.round(
          resolvedScenes.reduce((sum, s) => sum + s.durationSec, 0),
        );

        const renderRes = await fetch("/api/render", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            jobId: assets.jobId,
            title: item.title,
            coverHeadline:
              analyzePayload.recommendedCoverHeadline || deriveShortCoverHeadline(item.title),
            ...(analyzePayload.openingHookBanner
              ? { openingHookBanner: analyzePayload.openingHookBanner }
              : {}),
            sourceUrl: item.url,
            durationSec: totalDurationSec,
            subtitleStyle,
            showSubtitles: true,
            watermark,
            ...(item.seriesPart ? { seriesPart: item.seriesPart } : {}),
            audioEffects,
            ...(videoEffects ? { videoEffects } : {}),
          }),
        });
        const renderPayload = (await renderRes.json()) as {
          jobId?: string;
          error?: string;
        };
        if (!renderRes.ok || !renderPayload.jobId) {
          throw new Error(renderPayload.error ?? "Không thể đẩy vào hàng đợi render.");
        }

        try {
          window.localStorage.setItem("link2short_active_render_job", renderPayload.jobId);
          window.dispatchEvent(new Event("link2short-render-started"));
        } catch {
          // ignore storage errors
        }

        // Chuyển ngay sang "rendering" để vòng lặp chuẩn bị chạy tiếp bài kế tiếp (gối đầu)
        updateItem(item.id, {
          status: "rendering",
          jobId: renderPayload.jobId,
          stageText: "Đang chờ kết xuất MP4: 0%",
          progress: 60,
        });
      } catch (caught) {
        const message =
          caught instanceof Error ? caught.message : "Không thể xử lý bài báo này.";
        updateItem(item.id, {
          status: "failed",
          stageText: message,
          error: message,
        });
      }
    },
    [autoDurationStrategy, config.style, config.voice, updateItem],
  );

  const runPrepareLoop = useCallback(async () => {
    if (preparingRef.current) {
      return;
    }
    preparingRef.current = true;
    try {
      while (mountedRef.current) {
        const nextItem = itemsRef.current.find((item) => item.status === "queued");
        if (!nextItem) {
          break;
        }
        await prepareSingleArticle(nextItem);
      }
    } finally {
      preparingRef.current = false;
    }
  }, [prepareSingleArticle]);

  // Tự động khởi động luồng chuẩn bị khi mount
  useEffect(() => {
    mountedRef.current = true;
    void runPrepareLoop();
    return () => {
      mountedRef.current = false;
    };
  }, [runPrepareLoop]);

  // Polling tiến độ render cho các bài đang ở trạng thái "rendering" mỗi 2 giây
  const hasRendering = items.some((item) => item.status === "rendering");

  useEffect(() => {
    if (!hasRendering) {
      return;
    }

    const pollOnce = async () => {
      const renderingItems = itemsRef.current.filter(
        (item) => item.status === "rendering" && item.jobId,
      );
      await Promise.all(
        renderingItems.map(async (item) => {
          if (!item.jobId) {
            return;
          }
          try {
            const res = await fetch(
              `/api/render/status?jobId=${encodeURIComponent(item.jobId)}`,
              { cache: "no-store" },
            );
            if (!res.ok) {
              return;
            }
            const data = (await res.json()) as {
              status: "pending" | "rendering" | "completed" | "failed";
              stage: string;
              progress: number;
              outputUrl?: string;
              coverUrl?: string;
              srtUrl?: string;
              error?: string;
            };

            if (data.status === "completed" && data.outputUrl && data.srtUrl) {
              updateItem(item.id, {
                status: "completed",
                progress: 100,
                stageText: "Hoàn tất MP4, ảnh bìa & SEO!",
                outputUrl: data.outputUrl,
                coverUrl: data.coverUrl,
                srtUrl: data.srtUrl,
              });
              hideNewsUrlInStorage(item.url);

              if (!seoTriggeredRef.current.has(item.id)) {
                seoTriggeredRef.current.add(item.id);
                const activePreset = getActiveBrandPreset();
                const narrations = narrationsMapRef.current.get(item.id) ?? [item.title];
                void fetch("/api/generate-social-copy", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    jobId: item.jobId,
                    title: item.title,
                    narrations,
                    style: config.style,
                    sourceUrl: item.url,
                    channelHandle: activePreset.channelHandle,
                    defaultHashtags: activePreset.defaultHashtags,
                  }),
                }).catch(() => {
                  // Bỏ qua lỗi tạo SEO nền để không ảnh hưởng kết quả video
                });
              }
              return;
            }

            if (data.status === "failed") {
              const message = data.error ?? "Kết xuất MP4 thất bại.";
              updateItem(item.id, {
                status: "failed",
                stageText: message,
                error: message,
              });
              return;
            }

            const overallPct = 60 + Math.round((data.progress ?? 0) * 0.4);
            updateItem(item.id, {
              stageText: `Đang kết xuất MP4: ${data.progress ?? 0}%`,
              progress: Math.min(99, overallPct),
            });
          } catch {
            // Bỏ qua lỗi mạng tạm thời, lần poll sau thử lại
          }
        }),
      );
    };

    const timer = window.setInterval(() => {
      void pollOnce();
    }, 2000);
    return () => {
      window.clearInterval(timer);
    };
  }, [config.style, hasRendering, updateItem]);

  function handleCancelQueued() {
    setItems((prev) => {
      const next = prev.map((item) =>
        item.status === "queued"
          ? {
            ...item,
            status: "cancelled" as const,
            stageText: "Đã hủy trước khi chạy",
          }
          : item,
      );
      itemsRef.current = next;
      return next;
    });
  }

  function handleRetryItem(id: string) {
    setItems((prev) => {
      const next = prev.map((item) =>
        item.id === id
          ? {
            ...item,
            status: "queued" as const,
            stageText: "Đang xếp hàng thử lại...",
            progress: 0,
            error: undefined,
          }
          : item,
      );
      itemsRef.current = next;
      return next;
    });
    window.setTimeout(() => {
      void runPrepareLoop();
    }, 0);
  }

  const totalCount = items.length;
  const completedCount = items.filter((item) => item.status === "completed").length;
  const queuedCount = items.filter((item) => item.status === "queued").length;
  const isBusy = items.some(
    (item) =>
      item.status === "queued" ||
      item.status === "preparing" ||
      item.status === "rendering",
  );

  async function handleUploadCover(item: BatchItemState, file: File) {
    setCoverUploadError(null);
    setUploadingCoverIds((prev) => ({ ...prev, [item.id]: true }));
    try {
      const formData = new FormData();
      formData.append("file", file);
      if (item.jobId && item.status === "completed") {
        formData.append("jobId", item.jobId);
        formData.append("mode", "output");
      } else {
        formData.append("mode", "temp");
      }

      const response = await fetch("/api/upload-cover", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as {
        coverUrl?: string;
        error?: string;
      };
      if (!response.ok || !payload.coverUrl) {
        throw new Error(payload.error ?? "Không thể tải ảnh bìa lên.");
      }

      setBrokenThumbnails((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });

      if (item.jobId && item.status === "completed") {
        updateItem(item.id, {
          coverUrl: payload.coverUrl,
          thumbnail: payload.coverUrl,
        });
      } else {
        updateItem(item.id, {
          customCoverUrl: payload.coverUrl,
          thumbnail: payload.coverUrl,
        });
      }
    } catch (caught) {
      setCoverUploadError(
        caught instanceof Error ? caught.message : "Không thể tải ảnh bìa lên.",
      );
    } finally {
      setUploadingCoverIds((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
    }
  }

  return (
    <section className="flex flex-col gap-5 rounded-3xl border border-zinc-800 bg-slate-900/70 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-800 pb-4">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#FFD700] uppercase">
            Sản xuất hàng loạt (Batch Auto-Pilot)
          </p>
          <h2 className="mt-1 text-xl font-semibold text-zinc-50">
            Hoàn thành {completedCount} / {totalCount} video
          </h2>
          <p className="mt-1 text-xs text-zinc-400">
            Chuẩn bị tài nguyên tuần tự chống nghẽn API và kết xuất MP4 gối đầu trên hàng đợi Windows.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {queuedCount > 0 ? (
            <button
              type="button"
              onClick={handleCancelQueued}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Dừng các bài chưa chạy ({queuedCount})
            </button>
          ) : null}

          <Link
            href="/history"
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950/80 px-3.5 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-500/60"
          >
            <History className="h-3.5 w-3.5 text-violet-300" />
            Mở trang Lịch sử
          </Link>

          <button
            type="button"
            onClick={onBack}
            disabled={isBusy}
            className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 px-3.5 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại bảng tin
          </button>
        </div>
      </div>

      <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-900">
        <div
          className="h-full rounded-full bg-gradient-to-r from-[#FFD700] to-[#22C55E] transition-all duration-300"
          style={{
            width: `${totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0}%`,
          }}
        />
      </div>

      {coverUploadError ? (
        <p role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-200">
          {coverUploadError}
        </p>
      ) : null}

      <div className="flex flex-col gap-3">
        {items.map((item) => {
          const displayThumb =
            item.coverUrl ||
            item.customCoverUrl ||
            (!brokenThumbnails[item.id] ? item.thumbnail : undefined);
          const isUploadingCover = Boolean(uploadingCoverIds[item.id]);

          return (
          <article
            key={item.id}
            className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-slate-950/80 p-4 sm:flex-row sm:items-center"
          >
            <label
              title="Bấm để tải ảnh bìa lên"
              className="group relative flex h-16 w-24 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-xl border border-zinc-800 bg-slate-900 text-zinc-500 transition hover:border-[#FFD700]/60"
            >
              {displayThumb ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={displayThumb}
                  alt={item.title}
                  onError={() =>
                    setBrokenThumbnails((prev) => ({ ...prev, [item.id]: true }))
                  }
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex flex-col items-center gap-1 text-[10px] text-zinc-400">
                  <Upload className="h-4 w-4 text-[#FFD700]" />
                  <span>Gắn bìa</span>
                </div>
              )}
              <span className="absolute inset-0 flex items-center justify-center bg-black/60 text-[10px] font-medium text-white opacity-0 transition group-hover:opacity-100">
                {isUploadingCover ? (
                  <LoaderCircle className="h-4 w-4 animate-spin text-[#FFD700]" />
                ) : (
                  <span className="inline-flex items-center gap-1">
                    <Upload className="h-3 w-3" />
                    Đổi bìa
                  </span>
                )}
              </span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                disabled={isUploadingCover}
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.currentTarget.value = "";
                  if (file) {
                    void handleUploadCover(item, file);
                  }
                }}
              />
            </label>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={item.status} />
                <h3
                  title={item.title}
                  className="line-clamp-1 text-sm font-semibold text-zinc-100"
                >
                  {item.title}
                </h3>
              </div>

              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${item.status === "failed"
                    ? "bg-rose-500"
                    : item.status === "completed"
                      ? "bg-[#22C55E]"
                      : "bg-gradient-to-r from-[#FFD700] to-violet-500"
                    }`}
                  style={{ width: `${item.progress}%` }}
                />
              </div>

              <p className="mt-1.5 text-xs text-zinc-400">{item.stageText}</p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {item.status === "failed" ? (
                <button
                  type="button"
                  onClick={() => handleRetryItem(item.id)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Thử lại bài này
                </button>
              ) : null}

              {item.status === "completed" && item.outputUrl ? (
                <>
                  <a
                    href={item.outputUrl}
                    download={`${item.jobId ?? "video"}.mp4`}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Tải MP4
                  </a>
                  {item.coverUrl ? (
                    <a
                      href={item.coverUrl}
                      download={`${item.jobId ?? "video"}-cover.jpg`}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-500/20"
                    >
                      <ImageIcon className="h-3.5 w-3.5" />
                      Tải ảnh bìa
                    </a>
                  ) : null}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/20">
                    {isUploadingCover ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {item.coverUrl ? "Đổi ảnh bìa" : "Gắn ảnh bìa"}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={isUploadingCover}
                      className="sr-only"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.currentTarget.value = "";
                        if (file) {
                          void handleUploadCover(item, file);
                        }
                      }}
                    />
                  </label>
                  <Link
                    href="/history"
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 transition hover:border-violet-400"
                  >
                    <History className="h-3.5 w-3.5" />
                    Mở trang Lịch sử
                  </Link>
                </>
              ) : null}
            </div>
          </article>
          );
        })}
      </div>
    </section>
  );
}

function StatusBadge({ status }: { status: BatchItemState["status"] }) {
  switch (status) {
    case "queued":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-300">
          <Clock className="h-3 w-3" />
          Chờ xử lý
        </span>
      );
    case "preparing":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-[#FFD700]">
          <LoaderCircle className="h-3 w-3 animate-spin" />
          Đang chuẩn bị
        </span>
      );
    case "rendering":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/40 bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-200">
          <LoaderCircle className="h-3 w-3 animate-spin" />
          Đang kết xuất
        </span>
      );
    case "completed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-[#22C55E]">
          <CheckCircle2 className="h-3 w-3" />
          Hoàn tất
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-200">
          <XCircle className="h-3 w-3" />
          Thất bại
        </span>
      );
    case "cancelled":
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-zinc-700 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-500">
          Đã hủy
        </span>
      );
  }
}

async function requestAssetsStreamBatch(
  voice: ProjectConfig["voice"],
  jobId: string,
  scenes: Scene[],
  onVoiceProgress: (index: number, total: number) => void,
  targetDurationSec?: number,
): Promise<{
  jobId: string;
  scenes: Array<{
    imageUrl: string;
    imageSource?: ImageSource;
    imageOrientation?: ImageOrientation;
    audioUrl: string;
    durationSec: number;
    audioDurationSec?: number;
    tailPauseSec?: number;
    secondaryImageUrl?: string;
    durationInFrames: number;
    wordTimings?: WordTiming[];
  }>;
}> {
  const customDictionary = readStoredTtsDictionary();
  const customVoiceId = readStoredCustomVoiceId();
  const ttsProvider = readStoredTtsProvider();
  const voiceSpeed = readStoredVoiceSpeed();
  const response = await fetch("/api/generate-assets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      voice,
      ttsProvider,
      voiceSpeed,
      ...(customVoiceId ? { voiceId: customVoiceId } : {}),
      jobId,
      ...(targetDurationSec ? { targetDurationSec } : {}),
      ...(Object.keys(customDictionary).length > 0 ? { customDictionary } : {}),
      scenes: scenes.map((scene) => ({
        id: scene.id,
        narration: scene.narration,
        imagePrompt: scene.imagePrompt,
        imageUrl: scene.imageUrl,
        imageSource: scene.imageSource,
        imageOrientation: scene.imageOrientation,
        transitionSfx: scene.transitionSfx,
        sfxVolume: scene.sfxVolume,
        ...(scene.candidateImages?.length
          ? { candidateImages: scene.candidateImages.map((c) => ({ url: c.url })) }
          : {}),
      })),
    }),
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || contentType.includes("application/json")) {
    const payload = (await response.json()) as { error?: string };
    throw new Error(payload.error ?? "Không tạo được giọng đọc.");
  }
  if (!response.body) {
    throw new Error("Không nhận được tiến trình tạo giọng đọc.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload: {
    jobId: string;
    scenes: Array<{
      imageUrl: string;
      imageSource?: ImageSource;
      imageOrientation?: ImageOrientation;
      audioUrl: string;
      durationSec: number;
      durationInFrames: number;
      wordTimings?: WordTiming[];
    }>;
  } | null = null;

  while (true) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        continue;
      }
      let event: {
        type: string;
        step?: string;
        index?: number;
        total?: number;
        jobId?: string;
        scenes?: Array<{
          imageUrl: string;
          imageSource?: ImageSource;
          imageOrientation?: ImageOrientation;
          audioUrl: string;
          durationSec: number;
          durationInFrames: number;
          wordTimings?: WordTiming[];
        }>;
        error?: string;
      };
      try {
        event = JSON.parse(trimmed) as typeof event;
      } catch {
        continue;
      }
      if (event.type === "error") {
        throw new Error(event.error ?? "Không tạo được giọng đọc.");
      }
      if (event.type === "status" && event.step === "voice") {
        onVoiceProgress(event.index ?? 0, event.total ?? scenes.length);
      }
      if (event.type === "done" && event.jobId && event.scenes) {
        donePayload = { jobId: event.jobId, scenes: event.scenes };
      }
    }
  }

  if (!donePayload) {
    throw new Error("Không tạo được giọng đọc.");
  }
  return donePayload;
}

function readStoredJson<T extends object>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return fallback;
    }
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    return fallback;
  }
}

function readOptionalStoredJson(key: string): Record<string, unknown> | undefined {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) {
      return undefined;
    }
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function deriveShortCoverHeadline(title: string): string {
  const words = title.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 9).join(" ");
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  LoaderCircle,
  Pencil,
  Play,
  RotateCcw,
  Square,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { AUDIO_EFFECTS_STORAGE_KEY, normalizeAudioEffects } from "@/lib/bgm-catalog";
import {
  clearAutoPilotSession,
  saveAutoPilotSession,
  type AutoPilotStageInfo,
  type AutoPilotStageStatus,
  type PersistedAutoPilotSession,
} from "@/lib/autopilot-session";
import { getActiveBrandPreset } from "@/lib/brand-presets";
import { VIDEO_EFFECTS_STORAGE_KEY, normalizeVideoEffects } from "@/lib/video-effects";
import { resolveAutoDurationSeconds } from "@/lib/auto-duration";
import { readStoredDeepAnalysisEnabled } from "@/lib/deep-analysis-storage";
import {
  readStoredCustomVoiceId,
  readStoredTtsProvider,
  readStoredVoiceSpeed,
} from "@/lib/voice-storage";
import { articleHost } from "@/lib/mock-storyboard";
import { hideNewsUrlInStorage } from "@/lib/news-url";
import { dispatchRefreshSystemStatus } from "@/components/HeaderStatusBar";
import { readStoredTtsDictionary } from "@/components/pronunciation-dictionary-modal";
import { DEFAULT_SUBTITLE_STYLE, normalizeSubtitleStyle } from "@/lib/subtitle-defaults";
import {
  DEFAULT_WATERMARK_CONFIG,
  type AutoDurationStrategy,
  type DebateStanceMode,
  type ImageOrientation,
  type ImageSource,
  type ProjectConfig,
  type RenderExport,
  type Scene,
  type SeriesPartPlan,
  type SubtitleStyle,
  type TrendingNewsItem,
  type WatermarkConfig,
  type WordTiming,
} from "@/types/video";

export interface AutoPilotFallbackPayload {
  jobId: string | null;
  scenes: Scene[];
  exportFiles: RenderExport | null;
  subtitleStyle: SubtitleStyle;
  watermark: WatermarkConfig;
}

interface AutoPilotRunnerProps {
  config: ProjectConfig;
  sourceUrl: string;
  autoDurationStrategy?: AutoDurationStrategy;
  seriesPlan?: SeriesPartPlan;
  clusterArticles?: TrendingNewsItem[];
  recommendedStance?: DebateStanceMode;
  initialSession?: PersistedAutoPilotSession | null;
  onComplete: (result: AutoPilotFallbackPayload) => void;
  onFallbackToStep1: () => void;
  onFallbackToStep2: (jobId: string | null, scenes: Scene[]) => void;
  onFallbackToStep4: (result: AutoPilotFallbackPayload) => void;
}

type StageStatus = AutoPilotStageStatus;
type StageInfo = AutoPilotStageInfo;

interface IntermediateState {
  jobId: string | null;
  renderJobId: string | null;
  title: string;
  openingHookBanner?: string;
  coverHeadline?: string;
  scenes: Scene[];
  subtitleStyle: SubtitleStyle;
  watermark: WatermarkConfig;
  renderProgress: number;
}

const INITIAL_STAGES: StageInfo[] = [
  { id: 1, title: "Chặng 1 — Phân tích báo, viết kịch bản & trích ảnh báo", status: "pending", detail: "Đang chờ..." },
  { id: 2, title: "Chặng 2 — Tạo bù ảnh AI 9:16 (xAI)", status: "pending", detail: "Đang chờ..." },
  { id: 3, title: "Chặng 3 — Lồng tiếng ElevenLabs & Khớp mốc thời gian", status: "pending", detail: "Đang chờ..." },
  { id: 4, title: "Chặng 4 — Đẩy vào hàng đợi xuất MP4 & Theo dõi tiến độ", status: "pending", detail: "Đang chờ..." },
];

function normalizeResumedStages(stages: StageInfo[]): StageInfo[] {
  return stages.map((stage) =>
    stage.status === "running"
      ? {
          ...stage,
          status: "error",
          detail: "Phiên trước bị gián đoạn khi đang xử lý. Bấm 'Tiếp tục tải' để chạy tiếp.",
        }
      : stage,
  );
}

export function AutoPilotRunner({
  config,
  sourceUrl,
  autoDurationStrategy = "ai-recommended",
  seriesPlan,
  clusterArticles,
  recommendedStance,
  initialSession = null,
  onComplete,
  onFallbackToStep1,
  onFallbackToStep2,
  onFallbackToStep4,
}: AutoPilotRunnerProps) {
  const [stages, setStages] = useState<StageInfo[]>(() =>
    initialSession ? normalizeResumedStages(initialSession.stages) : INITIAL_STAGES,
  );
  const [failedStage, setFailedStage] = useState<1 | 2 | 3 | 4 | null>(() =>
    initialSession ? (initialSession.failedStage ?? initialSession.resumeStage) : null,
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(() =>
    initialSession
      ? (initialSession.errorMessage ??
        "Phiên tự động trước đó bị gián đoạn khi web đóng. Bấm 'Tiếp tục tải' để chạy tiếp từ chặng này.")
      : null,
  );
  const [isResumed, setIsResumed] = useState<boolean>(() => Boolean(initialSession));
  const [running, setRunning] = useState<boolean>(() => !initialSession);
  const [renderPercent, setRenderPercent] = useState<number>(
    () => initialSession?.renderPercent ?? 0,
  );

  const abortRef = useRef<AbortController | null>(null);
  const stoppedRef = useRef(false);
  const stagesRef = useRef<StageInfo[]>(stages);
  const activeStageRef = useRef<1 | 2 | 3 | 4>(initialSession?.resumeStage ?? 1);
  const stateRef = useRef<IntermediateState>({
    jobId: initialSession?.intermediate.jobId ?? null,
    renderJobId: initialSession?.renderJobId ?? null,
    title: initialSession?.intermediate.title ?? articleHost(sourceUrl),
    openingHookBanner: initialSession?.intermediate.openingHookBanner,
    coverHeadline: initialSession?.intermediate.coverHeadline,
    scenes: initialSession?.intermediate.scenes ?? [],
    subtitleStyle: readStoredSubtitleStyle(),
    watermark: readStoredWatermark(),
    renderProgress: initialSession?.renderPercent ?? 0,
  });

  const persistSession = useCallback(
    (overrides?: {
      stages?: StageInfo[];
      resumeStage?: 1 | 2 | 3 | 4;
      failedStage?: 1 | 2 | 3 | 4 | null;
      errorMessage?: string | null;
      renderPercent?: number;
    }) => {
      const nextStages = overrides?.stages ?? stagesRef.current;
      saveAutoPilotSession({
        version: 1,
        sourceUrl,
        config,
        autoDurationStrategy,
        ...(seriesPlan ? { seriesPlan } : {}),
        ...(clusterArticles?.length ? { clusterArticles } : {}),
        ...(recommendedStance ? { recommendedStance } : {}),
        stages: nextStages,
        resumeStage: overrides?.resumeStage ?? activeStageRef.current,
        failedStage: overrides?.failedStage ?? null,
        errorMessage: overrides?.errorMessage ?? null,
        renderJobId: stateRef.current.renderJobId,
        renderPercent: overrides?.renderPercent ?? stateRef.current.renderProgress,
        intermediate: {
          jobId: stateRef.current.jobId,
          title: stateRef.current.title,
          ...(stateRef.current.openingHookBanner
            ? { openingHookBanner: stateRef.current.openingHookBanner }
            : {}),
          ...(stateRef.current.coverHeadline
            ? { coverHeadline: stateRef.current.coverHeadline }
            : {}),
          scenes: stateRef.current.scenes,
        },
        updatedAt: Date.now(),
      });
    },
    [
      autoDurationStrategy,
      clusterArticles,
      config,
      recommendedStance,
      seriesPlan,
      sourceUrl,
    ],
  );

  const updateStage = useCallback(
    (id: 1 | 2 | 3 | 4, status: StageStatus, detail: string) => {
      setStages((current) => {
        const next = current.map((stage) =>
          stage.id === id ? { ...stage, status, detail } : stage,
        );
        stagesRef.current = next;
        persistSession({ stages: next, resumeStage: id });
        return next;
      });
    },
    [persistSession],
  );

  const runFromStage = useCallback(
    async (startStage: 1 | 2 | 3 | 4) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      stoppedRef.current = false;
      setIsResumed(false);
      setFailedStage(null);
      setErrorMessage(null);
      setRunning(true);

      let currentStage: 1 | 2 | 3 | 4 = startStage;
      activeStageRef.current = startStage;

      try {
        // Chặng 1: Phân tích báo + trích ảnh báo
        if (startStage <= 1) {
          currentStage = 1;
          activeStageRef.current = 1;
          updateStage(1, "running", "Đang đọc bài báo, ước lượng thời lượng & viết kịch bản...");
          const targetDurationSec =
            seriesPlan?.durationSec ??
            (await resolveAutoDurationSeconds(
              sourceUrl,
              autoDurationStrategy,
              controller.signal,
            ));
          const res = await fetch("/api/analyze", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              url: sourceUrl,
              duration: targetDurationSec,
              targetDurationSec,
              style: config.style,
              enableDeepAnalysis: readStoredDeepAnalysisEnabled(),
              autoCorrectFactCheck: true,
              ...(clusterArticles?.length ? { clusterArticles } : {}),
              ...(recommendedStance ? { recommendedStance } : {}),
              ...(seriesPlan ? { seriesPart: seriesPlan.partNumber, seriesPlan } : {}),
            }),
            signal: controller.signal,
          });
          const payload = (await res.json()) as {
            jobId?: string;
            scenes?: Scene[];
            openingHookBanner?: string;
            recommendedCoverHeadline?: string;
            error?: string;
          };
          if (!res.ok || !payload.scenes?.length) {
            throw new Error(payload.error ?? "Không thể phân tích bài báo.");
          }

          stateRef.current.jobId = payload.jobId ?? crypto.randomUUID();
          stateRef.current.scenes = payload.scenes;
          stateRef.current.openingHookBanner = payload.openingHookBanner;
          stateRef.current.coverHeadline = payload.recommendedCoverHeadline;
          stateRef.current.title =
            payload.scenes[0]?.narration?.trim() || articleHost(sourceUrl);

          const articleCount = payload.scenes.filter(
            (s) => s.imageSource === "article",
          ).length;
          updateStage(
            1,
            "done",
            `Xong ${payload.scenes.length} cảnh (${articleCount} ảnh từ bài báo)`,
          );
        }

        if (stoppedRef.current || controller.signal.aborted) {
          return;
        }

        // Chặng 2: Bù ảnh AI 9:16 (concurrency = 2)
        if (startStage <= 2) {
          currentStage = 2;
          activeStageRef.current = 2;
          const scenes = stateRef.current.scenes;
          const jobId = stateRef.current.jobId ?? crypto.randomUUID();
          stateRef.current.jobId = jobId;

          const pendingIndices = scenes
            .map((scene, idx) => (!scene.imageUrl.startsWith("/temp/") ? idx : -1))
            .filter((idx) => idx >= 0);

          if (pendingIndices.length === 0) {
            updateStage(2, "done", "Đã đủ 100% ảnh từ bài báo (tiết kiệm credit)");
          } else {
            let doneCount = 0;
            updateStage(2, "running", `Đang tạo ảnh AI (0/${pendingIndices.length})...`);
            let cursor = 0;

            const worker = async () => {
              while (true) {
                if (stoppedRef.current || controller.signal.aborted) {
                  return;
                }
                const pos = cursor;
                cursor += 1;
                if (pos >= pendingIndices.length) {
                  return;
                }
                const sceneIndex = pendingIndices[pos];
                const scene = stateRef.current.scenes[sceneIndex];

                const imgRes = await fetch("/api/generate-image", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    prompt: scene.imagePrompt,
                    sceneId: scene.id,
                    jobId,
                  }),
                  signal: controller.signal,
                });
                const imgPayload = (await imgRes.json()) as {
                  imageUrl?: string;
                  jobId?: string;
                  error?: string;
                };
                if (!imgRes.ok || !imgPayload.imageUrl) {
                  throw new Error(
                    imgPayload.error ?? `Không tạo được ảnh AI cho cảnh ${sceneIndex + 1}.`,
                  );
                }

                stateRef.current.scenes[sceneIndex] = {
                  ...scene,
                  imageUrl: imgPayload.imageUrl,
                  imageSource: "ai",
                };
                doneCount += 1;
                updateStage(
                  2,
                  "running",
                  `Đang tạo ảnh AI (${doneCount}/${pendingIndices.length})...`,
                );
              }
            };

            await Promise.all(
              Array.from({ length: Math.min(2, pendingIndices.length) }, () => worker()),
            );

            if (stoppedRef.current || controller.signal.aborted) {
              return;
            }
            updateStage(2, "done", `Đã tạo đủ ${pendingIndices.length} ảnh AI 9:16`);
          }
        }

        if (stoppedRef.current || controller.signal.aborted) {
          return;
        }

        // Chặng 3: Lồng tiếng ElevenLabs & wordTimings
        if (startStage <= 3) {
          currentStage = 3;
          activeStageRef.current = 3;
          updateStage(3, "running", "Đang tạo giọng đọc ElevenLabs và khớp phụ đề...");
          const assets = await requestAssetsStream(
            config.voice,
            stateRef.current.jobId,
            stateRef.current.scenes,
            controller.signal,
            (index, total) => {
              updateStage(3, "running", `Đang lồng tiếng cảnh ${index}/${total}...`);
            },
            seriesPlan?.durationSec ?? config.duration,
          );

          stateRef.current.jobId = assets.jobId;
          dispatchRefreshSystemStatus();
          stateRef.current.scenes = stateRef.current.scenes.map((scene, index) => ({
            ...scene,
            imageUrl: assets.scenes[index]?.imageUrl ?? scene.imageUrl,
            imageSource: assets.scenes[index]?.imageSource ?? scene.imageSource,
            imageOrientation:
              assets.scenes[index]?.imageOrientation ?? scene.imageOrientation,
            audioUrl: assets.scenes[index]?.audioUrl ?? scene.audioUrl,
            durationSec: assets.scenes[index]?.durationSec ?? scene.durationSec,
            audioDurationSec:
              assets.scenes[index]?.audioDurationSec ?? scene.audioDurationSec,
            tailPauseSec: assets.scenes[index]?.tailPauseSec ?? scene.tailPauseSec,
            secondaryImageUrl:
              assets.scenes[index]?.secondaryImageUrl ?? scene.secondaryImageUrl,
            durationInFrames: assets.scenes[index]?.durationInFrames ?? scene.durationInFrames,
            wordTimings: assets.scenes[index]?.wordTimings ?? scene.wordTimings,
          }));

          updateStage(3, "done", `Đã lồng tiếng xong ${stateRef.current.scenes.length} cảnh`);
        }

        if (stoppedRef.current || controller.signal.aborted) {
          return;
        }

        // Chặng 4: Đẩy vào hàng đợi xuất MP4 & polling tiến độ %
        currentStage = 4;
        activeStageRef.current = 4;
        const jobId = stateRef.current.jobId;
        if (!jobId) {
          throw new Error("Thiếu mã phiên để kết xuất video.");
        }

        const subtitleStyle = readStoredSubtitleStyle();
        const watermark = readStoredWatermark();
        let storedAudioRaw: unknown = null;
        try {
          const raw = window.localStorage.getItem(AUDIO_EFFECTS_STORAGE_KEY);
          if (raw) {
            storedAudioRaw = JSON.parse(raw);
          }
        } catch {
          // ignore storage errors
        }
        const audioEffects = normalizeAudioEffects(
          storedAudioRaw ?? getActiveBrandPreset().audioEffects,
        );
        let storedVideoRaw: unknown = null;
        try {
          const raw = window.localStorage.getItem(VIDEO_EFFECTS_STORAGE_KEY);
          if (raw) {
            storedVideoRaw = JSON.parse(raw);
          }
        } catch {
          // ignore storage errors
        }
        const baseVideoEffects = normalizeVideoEffects(
          storedVideoRaw ?? getActiveBrandPreset().videoEffects,
        );
        const videoEffects = seriesPlan
          ? {
              ...baseVideoEffects,
              topBannerBadge:
                seriesPlan.partNumber === 1 ? "PHẦN 1/2" : "PHẦN 2/2",
            }
          : baseVideoEffects;
        stateRef.current.subtitleStyle = subtitleStyle;
        stateRef.current.watermark = watermark;

        let activeRenderJobId = stateRef.current.renderJobId;
        if (activeRenderJobId) {
          updateStage(4, "running", "Đang kiểm tra lại tiến trình xuất video trước đó...");
          try {
            const existingRes = await fetch(
              `/api/render/status?jobId=${encodeURIComponent(activeRenderJobId)}`,
              { cache: "no-store", signal: controller.signal },
            );
            if (existingRes.ok) {
              const existingData = (await existingRes.json()) as {
                status: "pending" | "rendering" | "completed" | "failed";
                stage: string;
                progress: number;
                outputUrl?: string;
                srtUrl?: string;
                coverUrl?: string;
              };
              if (
                existingData.status === "completed" &&
                existingData.outputUrl &&
                existingData.srtUrl
              ) {
                updateStage(4, "done", "Đã xuất xong file MP4 và phụ đề SRT!");
                hideNewsUrlInStorage(sourceUrl);
                clearAutoPilotSession();
                setRunning(false);
                onComplete({
                  jobId: activeRenderJobId,
                  scenes: stateRef.current.scenes,
                  exportFiles: {
                    jobId: activeRenderJobId,
                    videoUrl: existingData.outputUrl,
                    srtUrl: existingData.srtUrl,
                    ...(existingData.coverUrl ? { coverUrl: existingData.coverUrl } : {}),
                  },
                  subtitleStyle,
                  watermark,
                });
                return;
              }
              if (existingData.status !== "pending" && existingData.status !== "rendering") {
                activeRenderJobId = null;
                stateRef.current.renderJobId = null;
              }
            } else {
              activeRenderJobId = null;
              stateRef.current.renderJobId = null;
            }
          } catch (checkErr) {
            if (stoppedRef.current || controller.signal.aborted) {
              throw checkErr;
            }
            activeRenderJobId = null;
            stateRef.current.renderJobId = null;
          }
        }

        if (!activeRenderJobId) {
          updateStage(4, "running", "Đang đẩy video vào hàng đợi kết xuất...");
          const totalDurationSec = Math.round(
            stateRef.current.scenes.reduce((sum, s) => sum + s.durationSec, 0),
          );

          const renderRes = await fetch("/api/render", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jobId,
              title: seriesPlan?.title || stateRef.current.title,
              ...(stateRef.current.coverHeadline
                ? { coverHeadline: stateRef.current.coverHeadline }
                : {}),
              ...(stateRef.current.openingHookBanner
                ? { openingHookBanner: stateRef.current.openingHookBanner }
                : {}),
              sourceUrl,
              durationSec: totalDurationSec,
              subtitleStyle,
              showSubtitles: true,
              watermark,
              audioEffects,
              videoEffects,
              ...(seriesPlan ? { seriesPart: seriesPlan.partNumber } : {}),
            }),
            signal: controller.signal,
          });
          const renderPayload = (await renderRes.json()) as {
            jobId?: string;
            error?: string;
          };
          if (!renderRes.ok || !renderPayload.jobId) {
            throw new Error(renderPayload.error ?? "Không thể đưa video vào hàng đợi kết xuất.");
          }
          activeRenderJobId = renderPayload.jobId;
          stateRef.current.renderJobId = activeRenderJobId;
          persistSession({ resumeStage: 4 });
        }

        try {
          window.localStorage.setItem("link2short_active_render_job", activeRenderJobId);
          window.dispatchEvent(new Event("link2short-render-started"));
        } catch {
          // ignore storage errors
        }

        while (true) {
          if (stoppedRef.current || controller.signal.aborted) {
            return;
          }
          await sleepWithAbort(1500, controller.signal);

          const statusRes = await fetch(
            `/api/render/status?jobId=${encodeURIComponent(activeRenderJobId)}`,
            { cache: "no-store", signal: controller.signal },
          );
          const statusData = (await statusRes.json()) as {
            status: "pending" | "rendering" | "completed" | "failed";
            stage: string;
            progress: number;
            renderedFrames: number;
            totalFrames: number;
            outputUrl?: string;
            srtUrl?: string;
            coverUrl?: string;
            error?: string;
          };
          if (!statusRes.ok) {
            throw new Error(statusData.error ?? "Không đọc được tiến trình kết xuất.");
          }

          stateRef.current.renderProgress = statusData.progress;
          setRenderPercent(statusData.progress);
          const frameText =
            statusData.totalFrames > 0
              ? ` (${statusData.renderedFrames}/${statusData.totalFrames} frames)`
              : "";
          updateStage(4, "running", `${statusData.stage} ${statusData.progress}%${frameText}`);

          if (
            statusData.status === "completed" &&
            statusData.outputUrl &&
            statusData.srtUrl
          ) {
            updateStage(4, "done", "Đã xuất xong file MP4 và phụ đề SRT!");
            hideNewsUrlInStorage(sourceUrl);
            clearAutoPilotSession();
            setRunning(false);
            onComplete({
              jobId: activeRenderJobId,
              scenes: stateRef.current.scenes,
              exportFiles: {
                jobId: activeRenderJobId,
                videoUrl: statusData.outputUrl,
                srtUrl: statusData.srtUrl,
                ...(statusData.coverUrl ? { coverUrl: statusData.coverUrl } : {}),
              },
              subtitleStyle,
              watermark,
            });
            return;
          }

          if (statusData.status === "failed") {
            stateRef.current.renderJobId = null;
            throw new Error(statusData.error ?? "Kết xuất video thất bại.");
          }
        }
      } catch (caught) {
        if (stoppedRef.current || controller.signal.aborted) {
          return;
        }
        const message =
          caught instanceof Error ? caught.message : "Đã xảy ra lỗi trong quá trình tự động.";
        updateStage(currentStage, "error", message);
        setFailedStage(currentStage);
        setErrorMessage(message);
        persistSession({
          resumeStage: currentStage,
          failedStage: currentStage,
          errorMessage: message,
        });
        setRunning(false);
      }
    },
    [
      autoDurationStrategy,
      clusterArticles,
      config.duration,
      config.style,
      config.voice,
      onComplete,
      persistSession,
      recommendedStance,
      seriesPlan,
      sourceUrl,
      updateStage,
    ],
  );

  useEffect(() => {
    if (initialSession) {
      return () => {
        stoppedRef.current = true;
        abortRef.current?.abort();
      };
    }
    const timer = window.setTimeout(() => {
      void runFromStage(1);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      stoppedRef.current = true;
      abortRef.current?.abort();
    };
  }, [initialSession, runFromStage]);

  function handleStop() {
    stoppedRef.current = true;
    abortRef.current?.abort();
    setRunning(false);
    clearAutoPilotSession();

    const hasStage4Started = stages[3]?.status === "running" || stages[3]?.status === "done";
    if (hasStage4Started && stateRef.current.jobId) {
      onFallbackToStep4({
        jobId: stateRef.current.renderJobId ?? stateRef.current.jobId,
        scenes: stateRef.current.scenes,
        exportFiles: null,
        subtitleStyle: stateRef.current.subtitleStyle,
        watermark: stateRef.current.watermark,
      });
      return;
    }

    if (stateRef.current.scenes.length > 0) {
      onFallbackToStep2(stateRef.current.jobId, stateRef.current.scenes);
      return;
    }

    onFallbackToStep1();
  }

  return (
    <section className="mx-auto flex w-full max-w-2xl flex-col gap-5 rounded-3xl border border-zinc-800 bg-zinc-950/85 p-6 sm:p-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFD700]/15 px-3 py-1 text-xs font-semibold text-[#FFD700]">
            <Zap className="h-3.5 w-3.5" />
            Auto-Pilot Pipeline
          </span>
          <h2 className="mt-2.5 text-xl font-semibold text-zinc-50">
            Đang tự động sản xuất video từ {articleHost(sourceUrl)}
          </h2>
        </div>

        {running ? (
          <button
            type="button"
            onClick={handleStop}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/50 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/25"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Dừng tự động
          </button>
        ) : null}
      </div>

      <ol className="flex flex-col gap-2.5">
        {stages.map((stage) => (
          <li
            key={stage.id}
            className={`flex flex-col gap-2 rounded-2xl border px-4 py-3.5 transition ${stage.status === "running"
              ? "border-[#FFD700]/50 bg-[#FFD700]/10"
              : stage.status === "done"
                ? "border-emerald-500/40 bg-emerald-500/10"
                : stage.status === "error"
                  ? "border-rose-500/50 bg-rose-500/10"
                  : "border-zinc-800 bg-slate-950/60"
              }`}
          >
            <div className="flex items-center gap-3">
              {stage.status === "done" ? (
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#22C55E]" />
              ) : stage.status === "running" ? (
                <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-[#FFD700]" />
              ) : stage.status === "error" ? (
                <XCircle className="h-5 w-5 shrink-0 text-rose-400" />
              ) : (
                <span className="h-5 w-5 shrink-0 rounded-full border border-zinc-700" />
              )}

              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-zinc-100">{stage.title}</p>
                <p className="mt-0.5 text-xs text-zinc-400">{stage.detail}</p>
              </div>
            </div>

            {stage.id === 4 && stage.status === "running" ? (
              <div className="h-2 w-full overflow-hidden rounded-full bg-slate-950">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#FFD700] to-[#22C55E] transition-all duration-300"
                  style={{ width: `${renderPercent}%` }}
                />
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      {failedStage && errorMessage ? (
        <div className="flex flex-col gap-3 rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4">
          <p role="alert" className="text-sm text-rose-200">
            {errorMessage}
          </p>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => {
                void runFromStage(failedStage);
              }}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#FFD700] to-amber-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition hover:brightness-110"
            >
              {isResumed ? (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  Tiếp tục tải
                </>
              ) : (
                <>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Thử lại chặng này
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                clearAutoPilotSession();
                if (stateRef.current.scenes.length > 0) {
                  onFallbackToStep2(stateRef.current.jobId, stateRef.current.scenes);
                } else {
                  onFallbackToStep1();
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 px-4 py-2.5 text-xs font-medium text-zinc-200 hover:border-zinc-500"
            >
              <Pencil className="h-3.5 w-3.5" />
              Chuyển sang sửa thủ công
            </button>
            <button
              type="button"
              onClick={() => {
                clearAutoPilotSession();
                onFallbackToStep1();
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-zinc-800 px-3.5 py-2.5 text-xs font-medium text-zinc-400 hover:border-rose-500/50 hover:text-rose-200"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hủy &amp; quay lại
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}

async function requestAssetsStream(
  voice: ProjectConfig["voice"],
  jobId: string | null,
  scenes: Scene[],
  signal: AbortSignal,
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
      jobId: jobId ?? undefined,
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
    signal,
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || contentType.includes("application/json")) {
    const payload = (await response.json()) as { error?: string };
    throw new Error(payload.error ?? "Không tạo được giọng đọc.");
  }

  if (!response.body) {
    throw new Error("Không nhận được luồng tiến trình tạo giọng đọc.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload: {
    jobId: string;
    scenes: Array<{
      imageUrl: string;
      imageSource?: ImageSource;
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

function readStoredSubtitleStyle(): SubtitleStyle {
  try {
    const raw = window.localStorage.getItem("link2short_subtitle_style");
    if (!raw) {
      return DEFAULT_SUBTITLE_STYLE;
    }
    return normalizeSubtitleStyle(JSON.parse(raw));
  } catch {
    return DEFAULT_SUBTITLE_STYLE;
  }
}

function readStoredWatermark(): WatermarkConfig {
  try {
    const raw = window.localStorage.getItem("link2short_watermark_config");
    if (!raw) {
      return DEFAULT_WATERMARK_CONFIG;
    }
    return { ...DEFAULT_WATERMARK_CONFIG, ...(JSON.parse(raw) as Partial<WatermarkConfig>) };
  } catch {
    return DEFAULT_WATERMARK_CONFIG;
  }
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      reject(new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

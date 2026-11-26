import { normalizeAudioEffects } from "@/lib/bgm-catalog";
import { cleanupOldTempDirs } from "@/lib/cleanup-temp";
import { normalizeVideoEffects } from "@/lib/video-effects";
import { isJobId } from "@/lib/jobs";
import { PipelineError } from "@/lib/pipeline-error";
import {
  enqueueRenderJob,
  writeJobStateAtomic,
  type RenderJobState,
} from "@/lib/render-queue";
import { renderJob } from "@/lib/render-video";
import { normalizeSubtitleStyle } from "@/lib/subtitle-defaults";
import {
  DEFAULT_WATERMARK_CONFIG,
  type AudioEffectConfig,
  type SocialCopy,
  type SubtitleStyle,
  type VideoEffectsConfig,
  type WatermarkConfig,
} from "@/types/video";

export const maxDuration = 300;

interface RenderBody {
  jobId: string;
  bgmUrl?: string;
  title?: string;
  coverHeadline?: string;
  sourceUrl?: string;
  durationSec?: number;
  socialCopy?: SocialCopy;
  subtitleStyle?: SubtitleStyle;
  showSubtitles?: boolean;
  watermark?: WatermarkConfig;
  videoEffects?: VideoEffectsConfig;
  audioEffects?: AudioEffectConfig;
  openingHookBanner?: string;
  seriesPart?: 1 | 2;
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const parsed = parseRenderBody(body);
    if (!parsed || !isJobId(parsed.jobId)) {
      return Response.json({ error: "Thiếu hoặc sai mã phiên kết xuất." }, { status: 400 });
    }

    const baseUrl = resolveRequestOrigin(request);
    const displayTitle = resolveDisplayTitle(parsed.title, parsed.sourceUrl, parsed.jobId);
    const now = Date.now();

    const initialState: RenderJobState = {
      jobId: parsed.jobId,
      title: displayTitle,
      status: "pending",
      stage: "Đang xếp hàng chờ kết xuất...",
      progress: 0,
      renderedFrames: 0,
      totalFrames: 0,
      createdAt: now,
      updatedAt: now,
    };

    await writeJobStateAtomic(initialState);

    enqueueRenderJob(parsed.jobId, async () => {
      let currentState: RenderJobState = {
        ...initialState,
        status: "rendering",
        stage: "Đang khởi tạo Remotion Bundle...",
        progress: 5,
        updatedAt: Date.now(),
      };
      await writeJobStateAtomic(currentState);

      let lastFlush = 0;
      let pendingWrite: Promise<void> | null = null;

      try {
        const result = await renderJob({
          jobId: parsed.jobId,
          baseUrl,
          bgmUrl: parsed.bgmUrl,
          title: parsed.title,
          coverHeadline: parsed.coverHeadline,
          sourceUrl: parsed.sourceUrl,
          durationSec: parsed.durationSec,
          socialCopy: parsed.socialCopy,
          subtitleStyle: parsed.subtitleStyle,
          showSubtitles: parsed.showSubtitles,
          watermark: parsed.watermark,
          videoEffects: parsed.videoEffects,
          audioEffects: parsed.audioEffects,
          openingHookBanner: parsed.openingHookBanner,
          seriesPart: parsed.seriesPart,
          onProgress: (update) => {
            currentState = {
              ...currentState,
              status: "rendering",
              stage: update.stage,
              progress: update.progress,
              renderedFrames: update.renderedFrames,
              totalFrames: update.totalFrames,
              updatedAt: Date.now(),
            };

            const tick = Date.now();
            if (tick - lastFlush >= 600 && !pendingWrite) {
              lastFlush = tick;
              const snapshot = { ...currentState };
              pendingWrite = writeJobStateAtomic(snapshot).finally(() => {
                pendingWrite = null;
              });
            }
          },
        });

        if (pendingWrite) {
          await pendingWrite;
        }

        await writeJobStateAtomic({
          ...currentState,
          status: "completed",
          stage: "Hoàn tất!",
          progress: 100,
          renderedFrames: currentState.totalFrames || currentState.renderedFrames,
          outputUrl: result.videoUrl,
          srtUrl: result.srtUrl,
          ...(result.coverUrl ? { coverUrl: result.coverUrl } : {}),
          updatedAt: Date.now(),
        });

        void cleanupOldTempDirs({ excludeJobId: parsed.jobId });
      } catch (error) {
        if (pendingWrite) {
          await pendingWrite;
        }
        const message =
          error instanceof PipelineError
            ? error.message
            : error instanceof Error && error.message
              ? error.message.slice(0, 220)
              : "Không xuất được video. Vui lòng thử lại.";

        await writeJobStateAtomic({
          ...currentState,
          status: "failed",
          stage: "Kết xuất thất bại",
          error: message,
          updatedAt: Date.now(),
        });
      }
    });

    return Response.json(
      { jobId: parsed.jobId, status: "pending" },
      { status: 202 },
    );
  } catch (error) {
    if (error instanceof PipelineError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json({ error: "Không xuất được video. Vui lòng thử lại." }, { status: 500 });
  }
}

function resolveDisplayTitle(
  title: string | undefined,
  sourceUrl: string | undefined,
  jobId: string,
): string {
  const cleanTitle = title?.trim();
  if (cleanTitle) {
    return cleanTitle;
  }
  if (sourceUrl?.trim()) {
    try {
      return new URL(sourceUrl.trim()).hostname.replace(/^www\./, "") || jobId;
    } catch {
      // ignore invalid URL
    }
  }
  return jobId;
}

function parseRenderBody(value: unknown): RenderBody | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.jobId !== "string" || !record.jobId.trim()) {
    return null;
  }
  const bgmUrl =
    typeof record.bgmUrl === "string" && record.bgmUrl.trim() ? record.bgmUrl.trim() : undefined;
  const title =
    typeof record.title === "string" && record.title.trim() ? record.title.trim().slice(0, 200) : undefined;
  const coverHeadline =
    typeof record.coverHeadline === "string" && record.coverHeadline.trim()
      ? record.coverHeadline.trim().slice(0, 120)
      : undefined;
  const sourceUrl =
    typeof record.sourceUrl === "string" && record.sourceUrl.trim()
      ? record.sourceUrl.trim().slice(0, 1000)
      : undefined;
  const rawDuration = Number(record.durationSec);
  const durationSec = Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : undefined;
  const socialCopy = parseSocialCopy(record.socialCopy);
  const subtitleStyle = parseSubtitleStyle(record.subtitleStyle);
  const showSubtitles =
    typeof record.showSubtitles === "boolean" ? record.showSubtitles : true;
  const watermark = parseWatermark(record.watermark);
  const seriesPart =
    record.seriesPart === 1 || record.seriesPart === 2 ? record.seriesPart : undefined;
  const videoEffects = parseVideoEffects(record.videoEffects);
  const audioEffects = parseAudioEffects(record.audioEffects);
  const openingHookBanner =
    typeof record.openingHookBanner === "string" && record.openingHookBanner.trim()
      ? record.openingHookBanner.trim().slice(0, 100)
      : undefined;

  return {
    jobId: record.jobId.trim(),
    bgmUrl,
    title,
    coverHeadline,
    sourceUrl,
    durationSec,
    socialCopy,
    subtitleStyle,
    showSubtitles,
    watermark,
    videoEffects,
    audioEffects,
    openingHookBanner,
    seriesPart,
  };
}

function parseAudioEffects(value: unknown): AudioEffectConfig | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  return normalizeAudioEffects(value);
}

function parseVideoEffects(value: unknown): VideoEffectsConfig | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  return normalizeVideoEffects(value);
}

function parseWatermark(value: unknown): WatermarkConfig {
  if (!value || typeof value !== "object") {
    return DEFAULT_WATERMARK_CONFIG;
  }
  const record = value as Record<string, unknown>;
  const enabled =
    typeof record.enabled === "boolean" ? record.enabled : DEFAULT_WATERMARK_CONFIG.enabled;
  const type = record.type === "image" ? "image" : "text";
  const text =
    typeof record.text === "string"
      ? record.text.trim().slice(0, 60)
      : DEFAULT_WATERMARK_CONFIG.text;
  const imageUrl =
    typeof record.imageUrl === "string" && record.imageUrl.trim()
      ? record.imageUrl.trim().slice(0, 500)
      : undefined;
  const position = isWatermarkPosition(record.position)
    ? record.position
    : DEFAULT_WATERMARK_CONFIG.position;
  const rawOpacity = Number(record.opacity);
  const opacity =
    Number.isFinite(rawOpacity) && rawOpacity >= 0.2 && rawOpacity <= 1
      ? Number(rawOpacity.toFixed(2))
      : DEFAULT_WATERMARK_CONFIG.opacity;
  const rawSize = Number(record.size);
  const size =
    Number.isFinite(rawSize) && rawSize >= 16 && rawSize <= 400
      ? Math.round(rawSize)
      : type === "image"
        ? 150
        : DEFAULT_WATERMARK_CONFIG.size;

  return {
    enabled,
    type,
    text,
    ...(imageUrl ? { imageUrl } : {}),
    position,
    opacity,
    size,
  };
}

function isWatermarkPosition(value: unknown): value is WatermarkConfig["position"] {
  return (
    value === "top-left" ||
    value === "top-right" ||
    value === "bottom-left" ||
    value === "bottom-right"
  );
}

function parseSubtitleStyle(value: unknown): SubtitleStyle | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  return normalizeSubtitleStyle(value);
}

function parseSocialCopy(value: unknown): SocialCopy | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const hooks = Array.isArray(record.hooks)
    ? record.hooks.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const caption = typeof record.caption === "string" ? record.caption.trim() : "";
  const hashtags = Array.isArray(record.hashtags)
    ? record.hashtags.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  if (hooks.length === 0 || !caption) {
    return undefined;
  }
  return { hooks, caption, hashtags };
}

function resolveRequestOrigin(request: Request): string {
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  if (host) {
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}

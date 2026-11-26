import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { probeDuration } from "@/lib/ffmpeg";
import { normalizeAudioEffects, type BgmTrackId } from "@/lib/bgm-catalog";
import { ensureBgmFilesReady } from "@/lib/bgm-generator";
import { normalizeVideoEffects } from "@/lib/video-effects";
import { isJobId, jobOutputPath, jobTempDir, publicRoot, publicUrl, type JobManifest } from "@/lib/jobs";
import { PipelineError } from "@/lib/pipeline-error";
import { recordCompletedRenderMetadata } from "@/lib/render-queue";
import { ensureSfxFilesReady } from "@/lib/sfx-generator";
import { scenesToSrt } from "@/lib/srt";
import { DEFAULT_SUBTITLE_STYLE, VIDEO_FPS } from "@/lib/subtitle-defaults";
import type { RemotionScene, ShortVideoProps } from "@/remotion/ShortVideo";
import type { ThumbnailCoverProps } from "@/remotion/ThumbnailCover";
import {
  DEFAULT_WATERMARK_CONFIG,
  type AudioEffectConfig,
  type RenderExport,
  type SfxType,
  type SocialCopy,
  type SubtitleStyle,
  type VideoEffectsConfig,
  type WatermarkConfig,
} from "@/types/video";

declare global {
  var __link2shortRemotionBundleUrl: string | undefined;
}

async function getRemotionBundleUrl(): Promise<string> {
  if (
    globalThis.__link2shortRemotionBundleUrl &&
    existsSync(globalThis.__link2shortRemotionBundleUrl)
  ) {
    return globalThis.__link2shortRemotionBundleUrl;
  }

  const entryPoint = path.join(process.cwd(), "src", "remotion", "index.ts");
  const bundled = await bundle({
    entryPoint,
    webpackOverride: (config) => ({
      ...config,
      resolve: {
        ...config.resolve,
        alias: {
          ...(config.resolve?.alias ?? {}),
          "@": path.join(process.cwd(), "src"),
        },
      },
    }),
  });
  globalThis.__link2shortRemotionBundleUrl = bundled;
  return bundled;
}

export interface RenderProgressUpdate {
  stage: string;
  progress: number;
  renderedFrames: number;
  totalFrames: number;
}

export interface RenderJobOptions {
  jobId: string;
  baseUrl: string;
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
  onProgress?: (update: RenderProgressUpdate) => void;
}

export interface VideoMetadata {
  jobId: string;
  title: string;
  sourceUrl: string;
  durationSec: number;
  sceneCount: number;
  createdAt: number;
  coverUrl?: string;
  socialCopy?: SocialCopy;
}

export async function renderJob({
  jobId,
  baseUrl,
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
  onProgress,
}: RenderJobOptions): Promise<RenderExport> {
  if (!isJobId(jobId)) {
    throw new PipelineError("Mã phiên kết xuất không hợp lệ.", 400);
  }

  const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
  if (!/^https?:\/\//i.test(cleanBaseUrl)) {
    throw new PipelineError("Không xác định được địa chỉ máy chủ để tải tài nguyên render.", 400);
  }

  const directory = jobTempDir(jobId);
  const manifest = await readManifest(directory);
  const durations: number[] = [];
  const remotionScenes: RemotionScene[] = [];

  for (const scene of manifest.scenes) {
    const audioPath = path.join(directory, scene.audioFile);
    const probedSec = scene.durationSec ?? (await probeDuration(audioPath));
    const audioDrivenSec = scene.audioDurationSec
      ? Math.max(probedSec, scene.audioDurationSec + (scene.tailPauseSec ?? 0.35))
      : probedSec;
    const durationInFrames =
      scene.durationInFrames ?? Math.max(15, Math.ceil(audioDrivenSec * VIDEO_FPS));

    durations.push(audioDrivenSec);
    remotionScenes.push({
      narration: scene.narration,
      imageUrl: `${cleanBaseUrl}/temp/${jobId}/${scene.imageFile}`,
      ...(scene.secondaryImageFile
        ? { secondaryImageUrl: `${cleanBaseUrl}/temp/${jobId}/${scene.secondaryImageFile}` }
        : {}),
      ...(scene.isCoverImage ? { isCoverImage: true } : {}),
      imageSource: scene.imageSource,
      imageOrientation: scene.imageOrientation,
      audioUrl: `${cleanBaseUrl}/temp/${jobId}/${scene.audioFile}`,
      durationInFrames,
      wordTimings: scene.wordTimings,
      transitionSfx: scene.transitionSfx,
      sfxVolume: scene.sfxVolume,
      motionType: scene.motionType,
      transitionType: scene.transitionType,
    });
  }

  const rawSfxUrls = await ensureSfxFilesReady();
  const sfxUrls: Partial<Record<Exclude<SfxType, "none">, string>> = {};
  for (const [key, relUrl] of Object.entries(rawSfxUrls)) {
    sfxUrls[key as Exclude<SfxType, "none">] = `${cleanBaseUrl}${relUrl}`;
  }

  await mkdir(path.dirname(jobOutputPath(jobId, "mp4")), { recursive: true });

  const remotionTmpDir = path.join(process.cwd(), ".remotion-tmp");
  await mkdir(remotionTmpDir, { recursive: true });
  process.env.TEMP = remotionTmpDir;
  process.env.TMP = remotionTmpDir;
  process.env.TMPDIR = remotionTmpDir;

  const srt = scenesToSrt(
    manifest.scenes.map((scene, index) => ({
      narration: scene.narration,
      durationSec: durations[index] ?? 1,
    })),
  );
  const srtPath = jobOutputPath(jobId, "srt");
  await writeFile(srtPath, `\uFEFF${srt}`, "utf8");

  const resolvedAudioEffects = normalizeAudioEffects(audioEffects);
  const rawBgmUrls = await ensureBgmFilesReady();
  let resolvedBgmUrl: string | undefined;
  if (resolvedAudioEffects.enableBgm) {
    if (bgmUrl) {
      resolvedBgmUrl = resolveMediaUrl(bgmUrl, cleanBaseUrl);
    } else if (
      resolvedAudioEffects.bgmTrackId === "custom" &&
      resolvedAudioEffects.customBgmUrl
    ) {
      resolvedBgmUrl = resolveMediaUrl(resolvedAudioEffects.customBgmUrl, cleanBaseUrl);
    } else {
      const trackRelUrl =
        rawBgmUrls[resolvedAudioEffects.bgmTrackId as BgmTrackId] ??
        rawBgmUrls["epic-news"];
      resolvedBgmUrl = resolveMediaUrl(trackRelUrl, cleanBaseUrl);
    }
  }

  const baseWatermark = watermark ?? DEFAULT_WATERMARK_CONFIG;
  const resolvedWatermark: WatermarkConfig = {
    ...baseWatermark,
    ...(baseWatermark.imageUrl
      ? { imageUrl: resolveMediaUrl(baseWatermark.imageUrl, cleanBaseUrl) }
      : {}),
  };
  const resolvedVideoEffects: VideoEffectsConfig = normalizeVideoEffects(
    seriesPart === 1 || seriesPart === 2
      ? {
        ...videoEffects,
        topBannerBadge:
          videoEffects?.topBannerBadge?.trim() ||
          (seriesPart === 1 ? "PHẦN 1/2" : "PHẦN 2/2"),
      }
      : videoEffects,
  );
  const inputProps: ShortVideoProps = {
    scenes: remotionScenes,
    ...(resolvedBgmUrl ? { bgmUrl: resolvedBgmUrl } : {}),
    subtitleStyle: subtitleStyle ?? DEFAULT_SUBTITLE_STYLE,
    showSubtitles: showSubtitles ?? true,
    watermark: resolvedWatermark,
    videoEffects: resolvedVideoEffects,
    audioEffects: resolvedAudioEffects,
    sfxUrls,
    ...(openingHookBanner?.trim() ? { openingHookBanner: openingHookBanner.trim() } : {}),
  };

  const totalFrames = Math.max(
    30,
    remotionScenes.reduce((sum, scene) => sum + scene.durationInFrames, 0),
  );

  onProgress?.({
    stage: "Đang khởi tạo Remotion Bundle...",
    progress: 5,
    renderedFrames: 0,
    totalFrames,
  });

  let serveUrl: string;
  try {
    serveUrl = await getRemotionBundleUrl();
  } catch (error) {
    globalThis.__link2shortRemotionBundleUrl = undefined;
    console.error("Remotion bundle error:", error);
    const detail = shortError(error);
    throw new PipelineError(
      `Không đóng gói được composition Remotion.${detail ? ` ${detail}` : ""}`,
      500,
    );
  }

  const videoPath = jobOutputPath(jobId, "mp4");
  try {
    const composition = await selectComposition({
      serveUrl,
      id: "ShortVideo",
      inputProps,
      timeoutInMilliseconds: 120_000,
    });

    onProgress?.({
      stage: "Đang kết xuất video...",
      progress: 10,
      renderedFrames: 0,
      totalFrames: composition.durationInFrames || totalFrames,
    });

    const renderWithConcurrency = async (concurrency: number) => {
      await renderMedia({
        composition,
        serveUrl,
        codec: "h264",
        imageFormat: "jpeg",
        x264Preset: "ultrafast",
        chromeMode: "headless-shell",
        concurrency,
        disallowParallelEncoding: true,
        timeoutInMilliseconds: 120_000,
        outputLocation: videoPath,
        inputProps,
        onProgress: ({ progress, renderedFrames }) => {
          const compFrames = composition.durationInFrames || totalFrames;
          const pct = Math.min(95, Math.max(10, 10 + Math.round(progress * 85)));
          onProgress?.({
            stage: "Đang kết xuất video...",
            progress: pct,
            renderedFrames,
            totalFrames: compFrames,
          });
        },
      });
    };

    try {
      await renderWithConcurrency(1);
    } catch (firstErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      if (
        msg.includes("3221225773") ||
        msg.includes("3752568763") ||
        msg.includes("ffprobe") ||
        msg.includes("EPERM") ||
        /timed out|timeout|out of memory|malloc/i.test(msg)
      ) {
        console.warn("[render-video] Thử lại renderMedia với concurrency=1:", msg);
        await renderWithConcurrency(1);
      } else {
        throw firstErr;
      }
    }
  } catch (error) {
    console.error("Remotion renderMedia error:", error);
    const detail = shortError(error);
    throw new PipelineError(
      `Không kết xuất được video MP4 bằng Remotion.${detail ? ` ${detail}` : ""}`,
      500,
    );
  }

  const baseResolvedTitle = resolveMetadataTitle(title, sourceUrl, jobId);
  const resolvedTitle = applySeriesPrefix(baseResolvedTitle, seriesPart);
  const resolvedCoverHeadline = applySeriesPrefix(
    buildCoverHeadline(coverHeadline, title ?? baseResolvedTitle),
    seriesPart,
  );
  const coverScene =
    remotionScenes.find((scene) => scene.isCoverImage && Boolean(scene.imageUrl)) ??
    remotionScenes.find((scene) => Boolean(scene.imageUrl)) ??
    remotionScenes[0];
  const coverFileName = `${jobId}-cover.jpg`;
  const coverPath = path.join(publicRoot(), "output", coverFileName);
  let coverUrl: string | undefined;

  try {
    onProgress?.({
      stage: "Đang tạo ảnh bìa Cover 1080×1920...",
      progress: 96,
      renderedFrames: totalFrames,
      totalFrames,
    });

    const coverProps: ThumbnailCoverProps = {
      coverImageUrl: coverScene?.imageUrl ?? "",
      imageOrientation: coverScene?.imageOrientation,
      thumbnailHeadline: resolvedCoverHeadline,
      thumbnailBadge: "TIN NÓNG 24H",
      brandLabel: "⚽ HÓNG BIẾN SÂN CỎ",
    };

    const coverComposition = await selectComposition({
      serveUrl,
      id: "ThumbnailCover",
      inputProps: coverProps,
      timeoutInMilliseconds: 120_000,
    });

    await renderStill({
      composition: coverComposition,
      serveUrl,
      output: coverPath,
      imageFormat: "jpeg",
      jpegQuality: 92,
      timeoutInMilliseconds: 120_000,
      inputProps: coverProps,
    });

    coverUrl = publicUrl(path.join("output", coverFileName));
  } catch (coverError) {
    console.warn("[render-video] Không thể xuất ảnh bìa VideoCover:", coverError);
  }

  const totalDurationSec =
    durationSec && durationSec > 0
      ? Math.round(durationSec)
      : Math.max(1, Math.round(durations.reduce((sum, item) => sum + item, 0)));
  const metadata: VideoMetadata = {
    jobId,
    title: resolvedTitle,
    sourceUrl: sourceUrl?.trim() ?? "",
    durationSec: totalDurationSec,
    sceneCount: manifest.scenes.length,
    createdAt: Date.now(),
    ...(coverUrl ? { coverUrl } : {}),
    ...(socialCopy ? { socialCopy } : {}),
  };
  await writeFile(jobOutputPath(jobId, "json"), JSON.stringify(metadata, null, 2), "utf8");
  await recordCompletedRenderMetadata({
    basename: jobId,
    title: metadata.title,
    createdAt: new Date(metadata.createdAt).toISOString(),
    scenes: manifest.scenes,
    socialCopy: metadata.socialCopy,
  });

  return {
    jobId,
    videoUrl: publicUrl(path.join("output", `${jobId}.mp4`)),
    srtUrl: publicUrl(path.join("output", `${jobId}.srt`)),
    ...(coverUrl ? { coverUrl } : {}),
  };
}

function applySeriesPrefix(text: string, seriesPart: 1 | 2 | undefined): string {
  if (seriesPart !== 1 && seriesPart !== 2) {
    return text;
  }
  const prefix = `[PHẦN ${seriesPart}]`;
  if (text.toUpperCase().includes(prefix)) {
    return text;
  }
  return `${prefix} ${text}`.trim();
}

function buildCoverHeadline(
  coverHeadline: string | undefined,
  fallbackTitle: string | undefined,
): string {
  const custom = coverHeadline?.trim();
  if (custom) {
    return custom;
  }
  const raw = (fallbackTitle ?? "TIN NÓNG SÂN CỎ HÔM NAY").trim();
  const words = raw.split(/\s+/).filter(Boolean);
  if (words.length <= 9) {
    return words.join(" ");
  }
  return words.slice(0, 9).join(" ");
}

function resolveMetadataTitle(title: string | undefined, sourceUrl: string | undefined, jobId: string): string {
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

function resolveMediaUrl(value: string | undefined, baseUrl: string): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) {
    return undefined;
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  if (trimmed.startsWith("/")) {
    return `${baseUrl}${trimmed}`;
  }
  return `${baseUrl}/${trimmed}`;
}

async function readManifest(directory: string): Promise<JobManifest> {
  try {
    const raw = await readFile(path.join(directory, "manifest.json"), "utf8");
    const manifest = JSON.parse(raw) as JobManifest;
    if (!manifest?.scenes?.length) {
      throw new Error("empty");
    }
    for (const scene of manifest.scenes) {
      if (!isSafeFile(scene.imageFile) || !isSafeFile(scene.audioFile)) {
        throw new Error("unsafe");
      }
    }
    return manifest;
  } catch (error) {
    if (error instanceof PipelineError) {
      throw error;
    }
    throw new PipelineError(
      "Không tìm thấy ảnh và giọng đọc của phiên này. Hãy tạo lại từ kịch bản.",
      404,
    );
  }
}

function isSafeFile(value: string): boolean {
  return /^(scene|article|upload-scene|search-scene)-[a-zA-Z0-9_-]+\.(jpg|jpeg|png|webp|mp3)$/.test(
    value,
  );
}

function shortError(error: unknown): string {
  if (!(error instanceof Error)) {
    return "";
  }
  return error.message.replace(/\s+/g, " ").trim().slice(0, 220);
}

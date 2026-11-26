import { analyzeArticle } from "@/lib/analyze-article";
import { normalizeAudioEffects } from "@/lib/bgm-catalog";
import { BUILT_IN_PRESETS } from "@/lib/brand-presets";
import {
  readDailySchedulerState,
  upsertSchedulerRunLog,
} from "@/lib/daily-scheduler-store";
import { generateAssets } from "@/lib/generate-assets";
import { normalizeNewsUrl } from "@/lib/news-url";
import { VOICE_OPTIONS } from "@/lib/options";
import { enqueueRenderJob, writeJobStateAtomic } from "@/lib/render-queue";
import { renderJob } from "@/lib/render-video";
import { normalizeSubtitleStyle } from "@/lib/subtitle-defaults";
import { normalizeVideoEffects } from "@/lib/video-effects";
import type {
  DurationEstimateResult,
  NewsStoryCluster,
  SchedulerRunArticle,
  SchedulerRunLog,
  SocialCopy,
  TrendingNewsItem,
  VoiceId,
} from "@/types/video";

declare global {
  var __link2shortDailyRunnerBusy: boolean | undefined;
}

interface TrendingItemPayload {
  title: string;
  link: string;
  summary?: string;
  publishedAt?: number;
}

interface SystemStatusPayload {
  elevenlabs?: {
    status?: string;
    remainingCharacters?: number;
  };
}

const VIET_KIEU_KEYWORDS = [
  "việt kiều",
  "viet kieu",
  "quang vinh",
  "pendant",
  "nguyễn filip",
  "nguyen filip",
  "đặng văn lâm",
  "dang van lam",
  "xuân son",
  "xuan son",
  "rafaelson",
  "u23",
  "u22",
  "đội tuyển việt nam",
  "tuyển việt nam",
  "v-league",
];

export function isDailyRunnerBusy(): boolean {
  return Boolean(globalThis.__link2shortDailyRunnerBusy);
}

export async function executeScheduledAutoPilot(
  triggerType: "scheduled" | "manual-test",
  slotTime: string,
  options?: { slotKey?: string; baseUrl?: string },
): Promise<{ started: boolean; logId?: string; reason?: string }> {
  const initialState = await readDailySchedulerState();
  if (globalThis.__link2shortDailyRunnerBusy || initialState.isRunnerBusy) {
    return { started: false, reason: "busy" };
  }

  globalThis.__link2shortDailyRunnerBusy = true;
  const logId = `sched-${Date.now()}`;
  const runLog: SchedulerRunLog = {
    id: logId,
    triggeredAt: new Date().toISOString(),
    triggerType,
    slotTime,
    status: "running",
    message: "Đang kiểm tra hạn mức ElevenLabs và quét tin bóng đá mới...",
    articles: [],
  };

  await upsertSchedulerRunLog(runLog, {
    isRunnerBusy: true,
    ...(options?.slotKey ? { lastTriggeredSlotKey: options.slotKey } : {}),
  });

  const baseUrl = (
    options?.baseUrl || `http://127.0.0.1:${process.env.PORT || 3000}`
  ).replace(/\/+$/, "");

  try {
    const { config, processedUrls } = await readDailySchedulerState();

    // 1. Kiểm tra an toàn credit ElevenLabs
    try {
      const statusRes = await fetch(`${baseUrl}/api/system-status`, {
        cache: "no-store",
        signal: AbortSignal.timeout(8000),
      });
      if (statusRes.ok) {
        const statusJson = (await statusRes.json()) as SystemStatusPayload;
        const eleven = statusJson.elevenlabs;
        if (
          eleven?.status === "ok" &&
          typeof eleven.remainingCharacters === "number" &&
          eleven.remainingCharacters < config.minElevenLabsCredits
        ) {
          await upsertSchedulerRunLog(
            {
              ...runLog,
              status: "skipped",
              message: `Tạm bỏ qua do sắp hết ký tự ElevenLabs (${eleven.remainingCharacters.toLocaleString("en-US")} < ${config.minElevenLabsCredits.toLocaleString("en-US")}).`,
            },
            { isRunnerBusy: false },
          );
          return { started: true, logId };
        }
      }
    } catch {
      // Nếu endpoint status tạm lỗi mạng nội bộ, vẫn tiếp tục để không kẹt lịch
    }

    // 2. Quét tin nóng RSS nội bộ và lọc các bài chưa từng làm
    const newsRes = await fetch(`${baseUrl}/api/trending-news?refresh=1`, {
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!newsRes.ok) {
      throw new Error("Không tải được danh sách tin bóng đá từ RSS.");
    }

    const newsJson = (await newsRes.json()) as {
      items?: TrendingItemPayload[];
      clusters?: NewsStoryCluster[];
    };
    const processedSet = new Set(processedUrls.map((u) => normalizeNewsUrl(u)));

    const clusterByUrl = new Map<string, NewsStoryCluster>();
    for (const cluster of newsJson.clusters ?? []) {
      clusterByUrl.set(normalizeNewsUrl(cluster.primaryArticle.link), cluster);
    }

    const candidates = (newsJson.items ?? []).filter((item) => {
      const norm = normalizeNewsUrl(item.link);
      return Boolean(norm) && !processedSet.has(norm);
    });

    const getClusterScore = (item: TrendingItemPayload): number =>
      clusterByUrl.get(normalizeNewsUrl(item.link))?.editorialScore.totalScore ?? 0;

    if (config.nicheStrategy === "all-trending") {
      candidates.sort((a, b) => getClusterScore(b) - getClusterScore(a));
    } else {
      candidates.sort((a, b) => {
        const aQualified = getClusterScore(a) >= 75 ? 1 : 0;
        const bQualified = getClusterScore(b) >= 75 ? 1 : 0;
        if (aQualified !== bQualified) {
          return bQualified - aQualified;
        }
        const aScore = isVietKieuPriority(a) ? 1 : 0;
        const bScore = isVietKieuPriority(b) ? 1 : 0;
        if (aScore !== bScore) {
          return bScore - aScore;
        }
        return getClusterScore(b) - getClusterScore(a);
      });
    }

    const qualified = candidates.filter((item) => getClusterScore(item) >= 75);
    const remaining = candidates.filter((item) => getClusterScore(item) < 75);
    const selected = [...qualified, ...remaining].slice(0, config.videosPerSlot);
    if (selected.length === 0) {
      await upsertSchedulerRunLog(
        {
          ...runLog,
          status: "skipped",
          message: "Không có bài báo bóng đá mới nào chưa xuất video.",
        },
        { isRunnerBusy: false },
      );
      return { started: true, logId };
    }

    const preset =
      BUILT_IN_PRESETS.find((item) => item.id === config.presetId) ??
      BUILT_IN_PRESETS[0];
    const resolvedVoice: VoiceId = VOICE_OPTIONS.some(
      (v) => v.id === preset.voiceId,
    )
      ? (preset.voiceId as VoiceId)
      : "minh-khoa";

    const completedArticles: SchedulerRunArticle[] = [];
    const processedUrlsToAdd: string[] = [];

    // 3. Chạy tuần tự từng bài báo
    for (const article of selected) {
      try {
        const targetDurationSec = await resolveTargetDuration(
          baseUrl,
          article.link,
          config.durationStrategy,
        );

        const matchedCluster = clusterByUrl.get(normalizeNewsUrl(article.link));
        const analyzed = await analyzeArticle({
          url: article.link,
          duration: targetDurationSec,
          style: "news-flash",
          enableDeepAnalysis: true,
          autoCorrectFactCheck: true,
          ...(matchedCluster?.relatedArticles.length
            ? {
                clusterArticles: matchedCluster.relatedArticles as TrendingNewsItem[],
              }
            : {}),
          ...(matchedCluster?.editorialScore.recommendedStance
            ? { recommendedStance: matchedCluster.editorialScore.recommendedStance }
            : {}),
        });

        const assets = await generateAssets(
          {
            voice: resolvedVoice,
            voiceId: preset.voiceId,
            ttsProvider: "elevenlabs",
            jobId: analyzed.jobId,
            targetDurationSec,
            scenes: analyzed.scenes.map((scene) => ({
              id: scene.id,
              narration: scene.narration,
              imagePrompt: scene.imagePrompt,
              imageUrl: scene.imageUrl,
              imageSource: scene.imageSource,
              imageOrientation: scene.imageOrientation,
              transitionSfx: scene.transitionSfx,
              sfxVolume: scene.sfxVolume,
              motionType: scene.motionType,
              transitionType: scene.transitionType,
            })),
          },
          () => {},
        );

        const jobId = assets.jobId;
        const totalDurationSec = Math.round(
          assets.scenes.reduce((sum, s) => sum + s.durationSec, 0),
        );

        let socialCopy: SocialCopy | undefined;
        try {
          const socialRes = await fetch(`${baseUrl}/api/generate-social-copy`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: article.title,
              narrations: analyzed.scenes.map((s) => s.narration),
              style: "news-flash",
              sourceUrl: article.link,
              jobId,
              channelHandle: preset.channelHandle,
              defaultHashtags: preset.defaultHashtags,
            }),
            signal: AbortSignal.timeout(25000),
          });
          if (socialRes.ok) {
            socialCopy = (await socialRes.json()) as SocialCopy;
          }
        } catch {
          // Không chặn render nếu tạo social copy gặp lỗi tạm thời
        }

        const now = Date.now();
        await writeJobStateAtomic({
          jobId,
          title: article.title,
          status: "pending",
          stage: "Đang chờ trong hàng đợi tự động...",
          progress: 0,
          renderedFrames: 0,
          totalFrames: 0,
          createdAt: now,
          updatedAt: now,
        });

        enqueueRenderJob(jobId, async () => {
          await writeJobStateAtomic({
            jobId,
            title: article.title,
            status: "rendering",
            stage: "Đang khởi tạo Remotion...",
            progress: 1,
            renderedFrames: 0,
            totalFrames: 0,
            createdAt: now,
            updatedAt: Date.now(),
          });

          try {
            const exported = await renderJob({
              jobId,
              baseUrl,
              title: article.title,
              coverHeadline: analyzed.recommendedCoverHeadline || article.title,
              openingHookBanner: analyzed.openingHookBanner,
              sourceUrl: article.link,
              durationSec: totalDurationSec,
              socialCopy,
              subtitleStyle: normalizeSubtitleStyle(preset.subtitleStyle),
              showSubtitles: true,
              watermark: preset.watermark,
              videoEffects: normalizeVideoEffects(preset.videoEffects),
              audioEffects: normalizeAudioEffects(preset.audioEffects),
              onProgress: (update) => {
                void writeJobStateAtomic({
                  jobId,
                  title: article.title,
                  status: "rendering",
                  stage: update.stage,
                  progress: update.progress,
                  renderedFrames: update.renderedFrames,
                  totalFrames: update.totalFrames,
                  createdAt: now,
                  updatedAt: Date.now(),
                });
              },
            });

            await writeJobStateAtomic({
              jobId,
              title: article.title,
              status: "completed",
              stage: "Hoàn tất kết xuất video",
              progress: 100,
              renderedFrames: 0,
              totalFrames: 0,
              outputUrl: exported.videoUrl,
              srtUrl: exported.srtUrl,
              coverUrl: exported.coverUrl,
              createdAt: now,
              updatedAt: Date.now(),
            });
          } catch (renderErr) {
            const errMsg =
              renderErr instanceof Error ? renderErr.message : "Kết xuất thất bại.";
            await writeJobStateAtomic({
              jobId,
              title: article.title,
              status: "failed",
              stage: "Kết xuất thất bại",
              progress: 0,
              renderedFrames: 0,
              totalFrames: 0,
              error: errMsg,
              createdAt: now,
              updatedAt: Date.now(),
            });
          }
        });

        completedArticles.push({
          title: article.title,
          url: article.link,
          jobId,
        });
        processedUrlsToAdd.push(normalizeNewsUrl(article.link));
      } catch (articleErr) {
        console.error(
          `[daily-scheduler] Lỗi xử lý bài "${article.title}":`,
          articleErr,
        );
      }
    }

    if (completedArticles.length === 0) {
      await upsertSchedulerRunLog(
        {
          ...runLog,
          status: "failed",
          message: "Không đẩy được video nào vào hàng đợi render. Kiểm tra API key hoặc bài báo.",
        },
        { isRunnerBusy: false },
      );
    } else {
      await upsertSchedulerRunLog(
        {
          ...runLog,
          status: "completed",
          message: `Đã đẩy ${completedArticles.length} video vào hàng đợi render.`,
          articles: completedArticles,
        },
        {
          isRunnerBusy: false,
          processedUrlsToAdd,
        },
      );
    }

    return { started: true, logId };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Lỗi không xác định khi chạy lịch tự động.";
    await upsertSchedulerRunLog(
      {
        ...runLog,
        status: "failed",
        message,
      },
      { isRunnerBusy: false },
    );
    return { started: true, logId };
  } finally {
    globalThis.__link2shortDailyRunnerBusy = false;
  }
}

async function resolveTargetDuration(
  baseUrl: string,
  articleUrl: string,
  strategy: "ai-recommended" | "fast-40s" | "deep-75s",
): Promise<number> {
  if (strategy === "fast-40s") {
    return 40;
  }
  if (strategy === "deep-75s") {
    return 75;
  }

  try {
    const res = await fetch(`${baseUrl}/api/estimate-duration`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: articleUrl }),
      signal: AbortSignal.timeout(15000),
    });
    if (res.ok) {
      const data = (await res.json()) as DurationEstimateResult;
      const rec = data.options?.find((opt) => opt.recommended && !opt.disabled);
      if (rec?.seconds) {
        return rec.seconds;
      }
    }
  } catch {
    // Fallback an toàn nếu estimate-duration timeout
  }
  return 55;
}

function isVietKieuPriority(item: TrendingItemPayload): boolean {
  const haystack = `${item.title} ${item.summary ?? ""}`.toLowerCase();
  return VIET_KIEU_KEYWORDS.some((kw) => haystack.includes(kw));
}

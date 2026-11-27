"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Clapperboard, History } from "lucide-react";
import { AutoPilotRunner } from "@/components/AutoPilotRunner";
import { BatchAutoPilotPanel } from "@/components/BatchAutoPilotPanel";
import { BrandPresetSelector } from "@/components/BrandPresetSelector";
import { ConfigForm } from "@/components/config-form";
import {
  HeaderStatusBar,
  dispatchRefreshSystemStatus,
} from "@/components/HeaderStatusBar";
import { PreviewExport, type LiveRenderProgress } from "@/components/preview-export";
import { PlayerKnowledgeButton } from "@/components/PlayerKnowledgeModal";
import { SystemHealthButton } from "@/components/SystemHealthModal";
import { ProcessingPanel } from "@/components/processing-panel";
import { readStoredTtsDictionary } from "@/components/pronunciation-dictionary-modal";
import { Stepper, type StudioStep } from "@/components/stepper";
import { StoryboardEditor } from "@/components/storyboard-editor";
import { TrendingNewsPanel, type BatchArticleSelection } from "@/components/trending-news-panel";
import {
  AUTO_DURATION_STRATEGY_KEY,
  readStoredAutoDurationStrategy,
  resolveAutoDurationSeconds,
} from "@/lib/auto-duration";
import {
  clearAutoPilotSession,
  readAutoPilotSession,
  type PersistedAutoPilotSession,
} from "@/lib/autopilot-session";
import {
  readStoredDeepAnalysisEnabled,
  saveStoredDeepAnalysisEnabled,
} from "@/lib/deep-analysis-storage";
import { AUDIO_EFFECTS_STORAGE_KEY, normalizeAudioEffects } from "@/lib/bgm-catalog";
import { PRESET_CHANGED_EVENT, getActiveBrandPreset } from "@/lib/brand-presets";
import { VIDEO_EFFECTS_STORAGE_KEY, normalizeVideoEffects } from "@/lib/video-effects";
import { VOICE_OPTIONS } from "@/lib/options";
import {
  readStoredCustomVoiceId,
  readStoredTtsProvider,
  readStoredVoiceSpeed,
} from "@/lib/voice-storage";
import { articleHost, parseArticleUrl } from "@/lib/mock-storyboard";
import { hideNewsUrlInStorage } from "@/lib/news-url";
import {
  completedRenderStatus,
  idleRenderStatus,
  renderProgress,
} from "@/lib/render-status";
import { DEFAULT_SUBTITLE_STYLE, normalizeSubtitleStyle } from "@/lib/subtitle-defaults";
import {
  DEFAULT_AUDIO_EFFECTS,
  DEFAULT_VIDEO_EFFECTS,
  DEFAULT_WATERMARK_CONFIG,
  type AudioEffectConfig,
  type AutoDurationStrategy,
  type BgmMood,
  type DebateStanceMode,
  type DeepAnalysisReport,
  type FactCheckWarning,
  type HookOption,
  type ImageOrientation,
  type ImageSource,
  type ProjectConfig,
  type RenderExport,
  type RenderStatus,
  type Scene,
  type SeriesPartPlan,
  type SeriesProposal,
  type SocialCopy,
  type SubtitleStyle,
  type TrendingNewsItem,
  type VideoEffectsConfig,
  type WatermarkConfig,
  type WebImageCandidate,
  type WordTiming,
} from "@/types/video";

const INITIAL_CONFIG: ProjectConfig = {
  url: "",
  duration: 30,
  style: "news-flash",
  voice: "ngoc-anh",
};

interface AnalyzeResponse {
  jobId?: string;
  scenes?: Scene[];
  hookOptions?: HookOption[];
  selectedHookId?: string;
  openingHookBanner?: string;
  recommendedCoverHeadline?: string;
  thumbnailHeadline?: string;
  bgmMood?: BgmMood;
  deepAnalysis?: DeepAnalysisReport | null;
  factCheckWarnings?: FactCheckWarning[];
  autoCorrectedScenesCount?: number;
  error?: string;
}

export function Studio() {
  const [step, setStep] = useState<StudioStep>(1);
  const [maxReached, setMaxReached] = useState<StudioStep>(1);
  const [config, setConfig] = useState<ProjectConfig>(INITIAL_CONFIG);
  const [scenes, setScenes] = useState<Scene[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [generatingIds, setGeneratingIds] = useState<Record<string, boolean>>({});
  const [sceneErrors, setSceneErrors] = useState<Record<string, string>>({});
  const [batchProgress, setBatchProgress] = useState<{ done: number; total: number } | null>(null);
  const [storyboardError, setStoryboardError] = useState<string | null>(null);
  const [renderStatus, setRenderStatus] = useState<RenderStatus>(idleRenderStatus());
  const [renderError, setRenderError] = useState<string | null>(null);
  const [draftJobId, setDraftJobId] = useState<string | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<LiveRenderProgress | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportFiles, setExportFiles] = useState<RenderExport | null>(null);
  const [coverHeadline, setCoverHeadline] = useState("");
  const [hookOptions, setHookOptions] = useState<HookOption[]>([]);
  const [selectedHookId, setSelectedHookId] = useState("");
  const [openingHookBanner, setOpeningHookBanner] = useState("");
  const [socialCopy, setSocialCopy] = useState<SocialCopy | null>(null);
  const [subtitleStyle, setSubtitleStyle] = useState<SubtitleStyle>(DEFAULT_SUBTITLE_STYLE);
  const [showSubtitles, setShowSubtitles] = useState(true);
  const [watermark, setWatermark] = useState<WatermarkConfig>(DEFAULT_WATERMARK_CONFIG);
  const [audioEffects, setAudioEffects] = useState<AudioEffectConfig>(DEFAULT_AUDIO_EFFECTS);
  const [videoEffects, setVideoEffects] = useState<VideoEffectsConfig>(DEFAULT_VIDEO_EFFECTS);
  const [autoPilot, setAutoPilot] = useState(false);
  const [deepAnalysisEnabled, setDeepAnalysisEnabled] = useState(true);
  const [deepAnalysis, setDeepAnalysis] = useState<DeepAnalysisReport | null>(null);
  const [selectedPinnedComment, setSelectedPinnedComment] = useState("");
  const [factCheckWarnings, setFactCheckWarnings] = useState<FactCheckWarning[]>([]);
  const [autoCorrectedScenesCount, setAutoCorrectedScenesCount] = useState(0);
  const [selectedClusterArticles, setSelectedClusterArticles] = useState<
    TrendingNewsItem[] | undefined
  >(undefined);
  const [selectedRecommendedStance, setSelectedRecommendedStance] = useState<
    DebateStanceMode | undefined
  >(undefined);
  const [rewritingFromAnalysis, setRewritingFromAnalysis] = useState(false);
  const [autoDurationStrategy, setAutoDurationStrategy] =
    useState<AutoDurationStrategy>("ai-recommended");
  const [autoPilotUrl, setAutoPilotUrl] = useState<string | null>(null);
  const [resumedAutoPilotSession, setResumedAutoPilotSession] =
    useState<PersistedAutoPilotSession | null>(null);
  const [autoPilotSeriesPlan, setAutoPilotSeriesPlan] = useState<SeriesPartPlan | undefined>(
    undefined,
  );
  const [activeSeriesPlan, setActiveSeriesPlan] = useState<SeriesPartPlan | null>(null);
  const [batchArticles, setBatchArticles] = useState<BatchArticleSelection[] | null>(null);
  const renderRun = useRef(0);
  const batchAbortRef = useRef<AbortController | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const estimatedUrlRef = useRef<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetch("/api/system-status", { method: "POST" })
      .then((res) => {
        if (active && res.ok) {
          dispatchRefreshSystemStatus();
        }
      })
      .catch(() => {});
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      try {
        const stored = window.localStorage.getItem("link2short_autopilot_mode");
        if (stored === "true") {
          setAutoPilot(true);
        }
        setDeepAnalysisEnabled(readStoredDeepAnalysisEnabled());
        setAutoDurationStrategy(readStoredAutoDurationStrategy());
        const preset = getActiveBrandPreset();
        const storedSubtitleRaw = window.localStorage.getItem("link2short_subtitle_style");
        setSubtitleStyle(
          storedSubtitleRaw
            ? normalizeSubtitleStyle(JSON.parse(storedSubtitleRaw))
            : normalizeSubtitleStyle(preset.subtitleStyle),
        );
        setWatermark(preset.watermark);
        const storedAudioRaw = window.localStorage.getItem(AUDIO_EFFECTS_STORAGE_KEY);
        if (storedAudioRaw) {
          setAudioEffects(normalizeAudioEffects(JSON.parse(storedAudioRaw)));
        } else {
          setAudioEffects(normalizeAudioEffects(preset.audioEffects));
        }
        const storedVideoRaw = window.localStorage.getItem(VIDEO_EFFECTS_STORAGE_KEY);
        if (storedVideoRaw) {
          setVideoEffects(normalizeVideoEffects(JSON.parse(storedVideoRaw)));
        } else {
          setVideoEffects(normalizeVideoEffects(preset.videoEffects));
        }
        if (
          preset.voiceId &&
          VOICE_OPTIONS.some((option) => option.id === preset.voiceId)
        ) {
          setConfig((current) => ({
            ...current,
            voice: preset.voiceId as ProjectConfig["voice"],
          }));
        }
        const savedAutoPilot = readAutoPilotSession();
        if (savedAutoPilot) {
          setResumedAutoPilotSession(savedAutoPilot);
          setConfig(savedAutoPilot.config);
          setAutoDurationStrategy(savedAutoPilot.autoDurationStrategy);
          setAutoPilotSeriesPlan(savedAutoPilot.seriesPlan);
          setActiveSeriesPlan(savedAutoPilot.seriesPlan ?? null);
          setSelectedClusterArticles(savedAutoPilot.clusterArticles);
          setSelectedRecommendedStance(savedAutoPilot.recommendedStance);
          setAutoPilotUrl(savedAutoPilot.sourceUrl);
        }
      } catch {
        // ignore storage errors
      }
    });

    const handlePresetChanged = () => {
      const preset = getActiveBrandPreset();
      setSubtitleStyle(normalizeSubtitleStyle(preset.subtitleStyle));
      setWatermark(preset.watermark);
      setAudioEffects(normalizeAudioEffects(preset.audioEffects));
      setVideoEffects(normalizeVideoEffects(preset.videoEffects));
      if (
        preset.voiceId &&
        VOICE_OPTIONS.some((option) => option.id === preset.voiceId)
      ) {
        setConfig((current) => ({
          ...current,
          voice: preset.voiceId as ProjectConfig["voice"],
        }));
      }
    };
    window.addEventListener(PRESET_CHANGED_EVENT, handlePresetChanged);

    const handleOpenAutoPilotResume = () => {
      const saved = readAutoPilotSession();
      if (!saved) {
        return;
      }
      setResumedAutoPilotSession(saved);
      setConfig(saved.config);
      setAutoDurationStrategy(saved.autoDurationStrategy);
      setAutoPilotSeriesPlan(saved.seriesPlan);
      setActiveSeriesPlan(saved.seriesPlan ?? null);
      setSelectedClusterArticles(saved.clusterArticles);
      setSelectedRecommendedStance(saved.recommendedStance);
      setStep(1);
      setAutoPilotUrl(saved.sourceUrl);
    };
    window.addEventListener("link2short-open-autopilot-resume", handleOpenAutoPilotResume);

    return () => {
      active = false;
      window.removeEventListener(PRESET_CHANGED_EVENT, handlePresetChanged);
      window.removeEventListener("link2short-open-autopilot-resume", handleOpenAutoPilotResume);
    };
  }, []);

  function toggleAutoPilot(enabled: boolean) {
    setAutoPilot(enabled);
    try {
      window.localStorage.setItem("link2short_autopilot_mode", String(enabled));
    } catch {
      // ignore storage errors
    }
  }

  function updateAutoDurationStrategy(strategy: AutoDurationStrategy) {
    setAutoDurationStrategy(strategy);
    try {
      window.localStorage.setItem(AUTO_DURATION_STRATEGY_KEY, strategy);
    } catch {
      // ignore storage errors
    }
  }

  function startAutoPilot(targetUrl: string, seriesPlan?: SeriesPartPlan) {
    const parsed = parseArticleUrl(targetUrl);
    if (!targetUrl.trim()) {
      setError("Vui lòng dán URL bài báo.");
      return;
    }
    if (!parsed) {
      setError("URL không hợp lệ. Hãy dùng liên kết bắt đầu bằng http hoặc https.");
      return;
    }
    setError(null);
    setResumedAutoPilotSession(null);
    clearAutoPilotSession();
    setConfig((current) => ({ ...current, url: parsed.toString() }));
    setAutoPilotSeriesPlan(seriesPlan);
    setActiveSeriesPlan(seriesPlan ?? null);
    setAutoPilotUrl(parsed.toString());
  }

  function reach(next: StudioStep) {
    setStep(next);
    setMaxReached((current) => (next > current ? next : current));
  }

  async function analyze(overrideDuration?: number, seriesPlan?: SeriesPartPlan) {
    const url = parseArticleUrl(config.url);
    if (!config.url.trim()) {
      setError("Vui lòng dán URL bài báo.");
      return;
    }
    if (!url) {
      setError("URL không hợp lệ. Hãy dùng liên kết bắt đầu bằng http hoặc https.");
      return;
    }

    const normalizedUrl = url.toString();
    setActiveSeriesPlan(seriesPlan ?? null);
    setSubmitting(true);
    setError(null);

    let durationToUse = overrideDuration ?? config.duration;
    if (
      overrideDuration === undefined &&
      !seriesPlan &&
      estimatedUrlRef.current !== normalizedUrl
    ) {
      durationToUse = await resolveAutoDurationSeconds(normalizedUrl, autoDurationStrategy);
      estimatedUrlRef.current = normalizedUrl;
      setConfig((current) => ({ ...current, url: normalizedUrl, duration: durationToUse }));
    }

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: normalizedUrl,
          duration: durationToUse,
          targetDurationSec: durationToUse,
          style: config.style,
          enableDeepAnalysis: deepAnalysisEnabled,
          autoCorrectFactCheck: true,
          ...(selectedClusterArticles?.length
            ? { clusterArticles: selectedClusterArticles }
            : {}),
          ...(selectedRecommendedStance
            ? { recommendedStance: selectedRecommendedStance }
            : {}),
          ...(seriesPlan ? { seriesPart: seriesPlan.partNumber, seriesPlan } : {}),
        }),
      });
      const payload = (await response.json()) as AnalyzeResponse;
      if (!response.ok || !payload.scenes?.length) {
        setError(payload.error ?? "Không thể phân tích bài báo. Vui lòng thử lại.");
        return;
      }
      setConfig((current) => ({ ...current, url: url.toString() }));
      setScenes(payload.scenes);
      setDeepAnalysis(payload.deepAnalysis ?? null);
      setSelectedPinnedComment(
        payload.deepAnalysis?.debateAnalysis?.debatePinnedComments?.[0] ?? "",
      );
      setFactCheckWarnings(payload.factCheckWarnings ?? []);
      setAutoCorrectedScenesCount(payload.autoCorrectedScenesCount ?? 0);
      setHookOptions(payload.hookOptions ?? []);
      setSelectedHookId(payload.selectedHookId ?? "");
      setOpeningHookBanner(payload.openingHookBanner ?? "");
      if (payload.thumbnailHeadline || payload.recommendedCoverHeadline) {
        setCoverHeadline(
          payload.thumbnailHeadline ?? payload.recommendedCoverHeadline ?? "",
        );
      }
      if (payload.bgmMood) {
        const moodTrackMap: Record<Exclude<BgmMood, "none">, string> = {
          "breaking-tense": "intense-match",
          "heroic-inspiring": "dramatic-beat",
          "analytical-chill": "emotional-story",
        };
        setAudioEffects((prev) => ({
          ...prev,
          bgmMood: payload.bgmMood,
          enableBgm: payload.bgmMood !== "none",
          ...(payload.bgmMood && payload.bgmMood !== "none"
            ? { bgmTrackId: moodTrackMap[payload.bgmMood] }
            : {}),
        }));
      }
      setDraftJobId(payload.jobId ?? null);
      setStoryboardError(null);
      setSceneErrors({});
      setGeneratingIds({});
      setBatchProgress(null);
      reach(2);
    } catch {
      setError("Không thể phân tích bài báo. Vui lòng thử lại.");
    } finally {
      setSubmitting(false);
    }
  }

  function toggleDeepAnalysis(enabled: boolean) {
    setDeepAnalysisEnabled(enabled);
    saveStoredDeepAnalysisEnabled(enabled);
  }

  async function rewriteFromDeepAnalysis() {
    const url = parseArticleUrl(config.url);
    if (!url || !deepAnalysis) {
      return;
    }

    setRewritingFromAnalysis(true);
    setStoryboardError(null);
    try {
      const durationToUse = activeSeriesPlan?.durationSec ?? config.duration;
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: url.toString(),
          duration: durationToUse,
          targetDurationSec: durationToUse,
          style: config.style,
          enableDeepAnalysis: true,
          deepAnalysisOverride: deepAnalysis,
          ...(activeSeriesPlan
            ? { seriesPart: activeSeriesPlan.partNumber, seriesPlan: activeSeriesPlan }
            : {}),
        }),
      });
      const payload = (await response.json()) as AnalyzeResponse;
      if (!response.ok || !payload.scenes?.length) {
        setStoryboardError(payload.error ?? "Không thể viết lại kịch bản từ hồ sơ phân tích.");
        return;
      }
      setScenes(payload.scenes);
      setFactCheckWarnings(payload.factCheckWarnings ?? []);
      setAutoCorrectedScenesCount(payload.autoCorrectedScenesCount ?? 0);
      setHookOptions(payload.hookOptions ?? []);
      setSelectedHookId(payload.selectedHookId ?? "");
      setOpeningHookBanner(payload.openingHookBanner ?? "");
      if (payload.thumbnailHeadline || payload.recommendedCoverHeadline) {
        setCoverHeadline(
          payload.thumbnailHeadline ?? payload.recommendedCoverHeadline ?? "",
        );
      }
      if (payload.bgmMood) {
        const moodTrackMap: Record<Exclude<BgmMood, "none">, string> = {
          "breaking-tense": "intense-match",
          "heroic-inspiring": "dramatic-beat",
          "analytical-chill": "emotional-story",
        };
        setAudioEffects((prev) => ({
          ...prev,
          bgmMood: payload.bgmMood,
          enableBgm: payload.bgmMood !== "none",
          ...(payload.bgmMood && payload.bgmMood !== "none"
            ? { bgmTrackId: moodTrackMap[payload.bgmMood] }
            : {}),
        }));
      }
      setDraftJobId(payload.jobId ?? null);
      setSceneErrors({});
      setGeneratingIds({});
    } catch {
      setStoryboardError("Không thể viết lại kịch bản từ hồ sơ phân tích.");
    } finally {
      setRewritingFromAnalysis(false);
    }
  }

  async function changeDebateStance(stance: DebateStanceMode) {
    if (!deepAnalysis) {
      return;
    }
    setRewritingFromAnalysis(true);
    setStoryboardError(null);
    try {
      const durationToUse = activeSeriesPlan?.durationSec ?? config.duration;
      const response = await fetch("/api/regenerate-debate-script", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deepAnalysis,
          articleTitle: articleHost(config.url),
          targetDurationSec: durationToUse,
          selectedStance: stance,
          style: config.style,
        }),
      });
      const payload = (await response.json()) as AnalyzeResponse;
      if (!response.ok || !payload.scenes?.length) {
        setStoryboardError(
          payload.error ?? "Không thể viết lại kịch bản theo lập trường tranh luận.",
        );
        return;
      }
      setScenes(payload.scenes);
      if (payload.deepAnalysis) {
        setDeepAnalysis(payload.deepAnalysis);
      }
      setFactCheckWarnings(payload.factCheckWarnings ?? []);
      setAutoCorrectedScenesCount(payload.autoCorrectedScenesCount ?? 0);
      setHookOptions(payload.hookOptions ?? []);
      setSelectedHookId(payload.selectedHookId ?? "");
      setOpeningHookBanner(payload.openingHookBanner ?? "");
      if (payload.thumbnailHeadline || payload.recommendedCoverHeadline) {
        setCoverHeadline(
          payload.thumbnailHeadline ?? payload.recommendedCoverHeadline ?? "",
        );
      }
      if (payload.bgmMood) {
        const moodTrackMap: Record<Exclude<BgmMood, "none">, string> = {
          "breaking-tense": "intense-match",
          "heroic-inspiring": "dramatic-beat",
          "analytical-chill": "emotional-story",
        };
        setAudioEffects((prev) => ({
          ...prev,
          bgmMood: payload.bgmMood,
          enableBgm: payload.bgmMood !== "none",
          ...(payload.bgmMood && payload.bgmMood !== "none"
            ? { bgmTrackId: moodTrackMap[payload.bgmMood] }
            : {}),
        }));
      }
      setSceneErrors({});
      setGeneratingIds({});
    } catch {
      setStoryboardError("Không thể viết lại kịch bản theo lập trường tranh luận.");
    } finally {
      setRewritingFromAnalysis(false);
    }
  }

  async function regenerateImage(sceneId: string) {
    const scene = scenes.find((item) => item.id === sceneId);
    if (!scene) {
      return;
    }

    const jobId = draftJobId ?? crypto.randomUUID();
    if (!draftJobId) {
      setDraftJobId(jobId);
    }

    setGeneratingIds((prev) => ({ ...prev, [sceneId]: true }));
    setSceneErrors((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });
    setStoryboardError(null);

    try {
      const response = await fetch("/api/generate-image", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: scene.imagePrompt,
          sceneId: scene.id,
          jobId,
        }),
      });
      const payload = (await response.json()) as {
        imageUrl?: string;
        jobId?: string;
        error?: string;
      };
      if (!response.ok || !payload.imageUrl || !payload.jobId) {
        throw new Error(payload.error ?? "Không tạo lại được ảnh cảnh này.");
      }

      setDraftJobId(payload.jobId);
      setScenes((current) =>
        current.map((item) =>
          item.id === sceneId
            ? { ...item, imageUrl: payload.imageUrl as string, imageSource: "ai" }
            : item,
        ),
      );
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Không tạo lại được ảnh cảnh này.";
      setSceneErrors((prev) => ({ ...prev, [sceneId]: message }));
    } finally {
      setGeneratingIds((prev) => ({ ...prev, [sceneId]: false }));
    }
  }

  async function uploadSceneImage(sceneId: string, file: File) {
    setGeneratingIds((prev) => ({ ...prev, [sceneId]: true }));
    setSceneErrors((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });
    setStoryboardError(null);

    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("sceneId", sceneId);
      if (draftJobId) {
        formData.append("jobId", draftJobId);
      }

      const response = await fetch("/api/upload-scene-image", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as {
        imageUrl?: string;
        jobId?: string;
        error?: string;
      };
      if (!response.ok || !payload.imageUrl || !payload.jobId) {
        throw new Error(payload.error ?? "Không thể tải ảnh lên cho cảnh này.");
      }

      setDraftJobId(payload.jobId);
      setScenes((current) =>
        current.map((item) =>
          item.id === sceneId
            ? { ...item, imageUrl: payload.imageUrl as string, imageSource: "upload" }
            : item,
        ),
      );
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Không thể tải ảnh lên cho cảnh này.";
      setSceneErrors((prev) => ({ ...prev, [sceneId]: message }));
    } finally {
      setGeneratingIds((prev) => ({ ...prev, [sceneId]: false }));
    }
  }

  async function searchSceneImages(sceneId: string, query: string) {
    setSceneErrors((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });
    try {
      const response = await fetch("/api/search-scene-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query,
          sceneId,
          jobId: draftJobId ?? undefined,
        }),
      });
      const payload = (await response.json()) as {
        candidateImages?: WebImageCandidate[];
        jobId?: string;
        error?: string;
      };
      if (!response.ok || !Array.isArray(payload.candidateImages)) {
        throw new Error(payload.error ?? "Không tìm được ảnh cho cảnh này.");
      }
      if (payload.jobId && !draftJobId) {
        setDraftJobId(payload.jobId);
      }
      setScenes((current) =>
        current.map((item) =>
          item.id === sceneId
            ? {
              ...item,
              imageSearchQuery: query,
              candidateImages: payload.candidateImages,
            }
            : item,
        ),
      );
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Không tìm được ảnh cho cảnh này.";
      setSceneErrors((prev) => ({ ...prev, [sceneId]: message }));
    }
  }

  async function selectCandidateImage(sceneId: string, selectUrl: string) {
    setGeneratingIds((prev) => ({ ...prev, [sceneId]: true }));
    setSceneErrors((prev) => {
      const next = { ...prev };
      delete next[sceneId];
      return next;
    });
    try {
      const response = await fetch("/api/search-scene-images", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectUrl,
          sceneId,
          jobId: draftJobId ?? undefined,
        }),
      });
      const payload = (await response.json()) as {
        imageUrl?: string;
        imageOrientation?: ImageOrientation;
        jobId?: string;
        error?: string;
      };
      if (!response.ok || !payload.imageUrl || !payload.jobId) {
        throw new Error(payload.error ?? "Không tải được ảnh đã chọn.");
      }
      setDraftJobId(payload.jobId);
      setScenes((current) =>
        current.map((item) =>
          item.id === sceneId
            ? {
              ...item,
              imageUrl: payload.imageUrl as string,
              imageSource: "web-search",
              ...(payload.imageOrientation
                ? { imageOrientation: payload.imageOrientation }
                : {}),
            }
            : item,
        ),
      );
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Không tải được ảnh đã chọn.";
      setSceneErrors((prev) => ({ ...prev, [sceneId]: message }));
    } finally {
      setGeneratingIds((prev) => ({ ...prev, [sceneId]: false }));
    }
  }

  async function generateAllImages() {
    if (batchAbortRef.current) {
      return;
    }

    const pending = scenes.filter((scene) => !scene.imageUrl.startsWith("/temp/"));
    if (pending.length === 0) {
      return;
    }

    const jobId = draftJobId ?? crypto.randomUUID();
    if (!draftJobId) {
      setDraftJobId(jobId);
    }

    const controller = new AbortController();
    batchAbortRef.current = controller;
    setStoryboardError(null);
    setBatchProgress({ done: 0, total: pending.length });

    let cursor = 0;
    const workerCount = Math.min(2, pending.length);

    const runWorker = async () => {
      while (true) {
        if (controller.signal.aborted) {
          return;
        }
        const index = cursor;
        cursor += 1;
        if (index >= pending.length) {
          return;
        }

        const scene = pending[index];
        setGeneratingIds((prev) => ({ ...prev, [scene.id]: true }));
        setSceneErrors((prev) => {
          const next = { ...prev };
          delete next[scene.id];
          return next;
        });

        try {
          const response = await fetch("/api/generate-image", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              prompt: scene.imagePrompt,
              sceneId: scene.id,
              jobId,
            }),
            signal: controller.signal,
          });
          const payload = (await response.json()) as {
            imageUrl?: string;
            jobId?: string;
            error?: string;
          };
          if (!response.ok || !payload.imageUrl) {
            throw new Error(payload.error ?? "Không tạo được ảnh cảnh này.");
          }

          setScenes((current) =>
            current.map((item) =>
              item.id === scene.id
                ? { ...item, imageUrl: payload.imageUrl as string, imageSource: "ai" }
                : item,
            ),
          );
        } catch (caught) {
          if (controller.signal.aborted) {
            return;
          }
          const message =
            caught instanceof Error ? caught.message : "Không tạo được ảnh cảnh này.";
          setSceneErrors((prev) => ({ ...prev, [scene.id]: message }));
        } finally {
          setGeneratingIds((prev) => ({ ...prev, [scene.id]: false }));
          if (!controller.signal.aborted) {
            setBatchProgress((prev) =>
              prev ? { ...prev, done: Math.min(prev.total, prev.done + 1) } : null,
            );
          }
        }
      }
    };

    try {
      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    } finally {
      batchAbortRef.current = null;
      setBatchProgress(null);
    }
  }

  function stopGenerateAllImages() {
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    setBatchProgress(null);
  }

  async function startRender() {
    if (scenes.length === 0) {
      setError("Chưa có cảnh để kết xuất.");
      return;
    }

    const runId = renderRun.current + 1;
    renderRun.current = runId;
    setRenderError(null);
    setExportError(null);
    setExportFiles(null);
    setActiveJobId(null);
    setRenderStatus(renderProgress("images", 4, "Đang tạo ảnh minh họa 9:16..."));
    reach(3);

    try {
      const assets = await requestAssets(
        config.voice,
        draftJobId,
        scenes,
        (event) => {
          if (renderRun.current !== runId || event.type !== "status" || !event.step) {
            return;
          }
          const label = event.step === "images" ? "ảnh minh họa" : "giọng đọc";
          setRenderStatus(
            renderProgress(
              event.step,
              assetProgress(event.step, event.index ?? 0, event.total ?? scenes.length),
              `Đang tạo ${label} ${event.index ?? 0}/${event.total ?? scenes.length}...`,
            ),
          );
        },
        config.duration,
      );
      if (renderRun.current !== runId) {
        return;
      }

      setScenes((current) =>
        current.map((scene, index) => ({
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
        })),
      );
      setActiveJobId(assets.jobId);
      dispatchRefreshSystemStatus();
      setCoverHeadline((prev) =>
        prev.trim() ? prev : defaultCoverHeadline(scenes[0]?.narration),
      );
      setRenderStatus(completedRenderStatus());
      reach(4);
    } catch (caught) {
      if (renderRun.current !== runId) {
        return;
      }
      setRenderError(
        caught instanceof Error ? caught.message : "Không tạo được ảnh và giọng đọc. Vui lòng thử lại.",
      );
    }
  }

  async function exportVideo() {
    if (!activeJobId) {
      setExportError("Chưa có phiên tài nguyên để xuất video.");
      return;
    }

    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }

    setExporting(true);
    setExportError(null);
    setExportFiles(null);
    setExportProgress({
      status: "pending",
      stage: "Đang xếp hàng chờ kết xuất...",
      progress: 0,
      renderedFrames: 0,
      totalFrames: 0,
    });

    try {
      const totalDurationSec = Math.round(
        scenes.reduce((sum, scene) => sum + scene.durationSec, 0),
      );
      const videoTitle = activeSeriesPlan?.title || scenes[0]?.narration?.trim() || "";
      const activeVideoEffects: VideoEffectsConfig = activeSeriesPlan
        ? {
          ...videoEffects,
          topBannerBadge:
            activeSeriesPlan.partNumber === 1 ? "PHẦN 1/2" : "PHẦN 2/2",
        }
        : videoEffects;

      const response = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId: activeJobId,
          title: videoTitle,
          ...(coverHeadline.trim() ? { coverHeadline: coverHeadline.trim() } : {}),
          ...(openingHookBanner.trim()
            ? { openingHookBanner: openingHookBanner.trim() }
            : {}),
          sourceUrl: config.url,
          durationSec: totalDurationSec,
          subtitleStyle,
          showSubtitles,
          watermark,
          ...(activeSeriesPlan ? { seriesPart: activeSeriesPlan.partNumber } : {}),
          ...(activeVideoEffects ? { videoEffects: activeVideoEffects } : {}),
          audioEffects,
          ...(socialCopy ? { socialCopy } : {}),
        }),
      });
      const payload = (await response.json()) as {
        jobId?: string;
        status?: string;
        error?: string;
      };
      if (!response.ok || !payload.jobId) {
        throw new Error(payload.error ?? "Không thể đưa video vào hàng đợi kết xuất.");
      }

      try {
        window.localStorage.setItem("link2short_active_render_job", payload.jobId);
        window.dispatchEvent(new Event("link2short-render-started"));
      } catch {
        // ignore storage errors
      }

      const pollJobId = payload.jobId;
      const pollStatus = async () => {
        try {
          const statusRes = await fetch(
            `/api/render/status?jobId=${encodeURIComponent(pollJobId)}`,
            { cache: "no-store" },
          );
          const statusData = (await statusRes.json()) as LiveRenderProgress & {
            outputUrl?: string;
            srtUrl?: string;
            coverUrl?: string;
            error?: string;
          };

          if (!statusRes.ok) {
            throw new Error(statusData.error ?? "Không đọc được tiến trình kết xuất.");
          }

          setExportProgress({
            status: statusData.status,
            stage: statusData.stage,
            progress: statusData.progress,
            renderedFrames: statusData.renderedFrames,
            totalFrames: statusData.totalFrames,
          });

          if (statusData.status === "completed" && statusData.outputUrl && statusData.srtUrl) {
            setExportFiles({
              jobId: pollJobId,
              videoUrl: statusData.outputUrl,
              srtUrl: statusData.srtUrl,
              ...(statusData.coverUrl ? { coverUrl: statusData.coverUrl } : {}),
            });
            hideNewsUrlInStorage(config.url);
            playCompletionChime();
            setExporting(false);
            pollTimerRef.current = null;
            return;
          }

          if (statusData.status === "failed") {
            setExportError(statusData.error ?? "Không xuất được video. Vui lòng thử lại.");
            setExporting(false);
            pollTimerRef.current = null;
            return;
          }

          pollTimerRef.current = window.setTimeout(() => {
            void pollStatus();
          }, 1500);
        } catch (caught) {
          setExportError(
            caught instanceof Error ? caught.message : "Mất kết nối khi theo dõi tiến trình.",
          );
          setExporting(false);
          pollTimerRef.current = null;
        }
      };

      void pollStatus();
    } catch (caught) {
      setExportError(
        caught instanceof Error ? caught.message : "Không xuất được video. Vui lòng thử lại.",
      );
      setExporting(false);
    }
  }

  function restart() {
    batchAbortRef.current?.abort();
    batchAbortRef.current = null;
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    renderRun.current += 1;
    setScenes([]);
    setError(null);
    setStoryboardError(null);
    setSceneErrors({});
    setGeneratingIds({});
    setBatchProgress(null);
    setRenderError(null);
    setExportError(null);
    setExportProgress(null);
    setAutoPilotUrl(null);
    setAutoPilotSeriesPlan(undefined);
    setActiveSeriesPlan(null);
    setBatchArticles(null);
    setCoverHeadline("");
    setDeepAnalysis(null);
    setSelectedPinnedComment("");
    setFactCheckWarnings([]);
    setAutoCorrectedScenesCount(0);
    setSelectedClusterArticles(undefined);
    setSelectedRecommendedStance(undefined);
    setHookOptions([]);
    setSelectedHookId("");
    setOpeningHookBanner("");
    setSocialCopy(null);
    setDraftJobId(null);
    setActiveJobId(null);
    setExporting(false);
    setExportFiles(null);
    setRenderStatus(idleRenderStatus());
    setStep(1);
    setMaxReached(1);
  }

  return (
    <div className="relative min-h-full bg-slate-950 text-zinc-100">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.18),transparent_60%)]" />
      <header className="relative border-b border-zinc-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-500 text-white">
              <Clapperboard className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-semibold tracking-tight">Link2Short AI</span>
              <span className="block text-xs text-zinc-400">Bài báo thành video dọc 9:16</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <BrandPresetSelector compact currentVoiceId={config.voice} />
            <HeaderStatusBar />
            <SystemHealthButton />
            <PlayerKnowledgeButton />
            <Link
              href="/history"
              className="inline-flex items-center gap-1.5 rounded-full border border-zinc-800 bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/60 hover:text-white"
            >
              <History className="h-3.5 w-3.5 text-violet-300" />
              Lịch sử
            </Link>
            <span className="hidden rounded-full border border-zinc-800 px-3 py-1 text-xs text-zinc-400 sm:inline-block">
              Kịch bản Gemini
            </span>
          </div>
        </div>
      </header>

      <main className="relative mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <Stepper
          current={step}
          maxReached={maxReached}
          onSelect={(next) => {
            if (next === 3 || step === 3 || next > maxReached) {
              return;
            }
            setStep(next);
          }}
        />

        {step === 1 && batchArticles && batchArticles.length > 0 ? (
          <BatchAutoPilotPanel
            articles={batchArticles}
            config={config}
            autoDurationStrategy={autoDurationStrategy}
            onBack={() => setBatchArticles(null)}
          />
        ) : step === 1 && autoPilotUrl ? (
          <AutoPilotRunner
            config={config}
            sourceUrl={autoPilotUrl}
            autoDurationStrategy={autoDurationStrategy}
            seriesPlan={autoPilotSeriesPlan}
            clusterArticles={selectedClusterArticles}
            recommendedStance={selectedRecommendedStance}
            initialSession={resumedAutoPilotSession}
            onComplete={(result) => {
              clearAutoPilotSession();
              setResumedAutoPilotSession(null);
              setAutoPilotUrl(null);
              setAutoPilotSeriesPlan(undefined);
              setDraftJobId(result.jobId);
              setActiveJobId(result.jobId);
              setScenes(result.scenes);
              setExportFiles(result.exportFiles);
              setSubtitleStyle(result.subtitleStyle);
              setWatermark(result.watermark);
              setExporting(false);
              setExportError(null);
              reach(4);
            }}
            onFallbackToStep1={() => {
              clearAutoPilotSession();
              setResumedAutoPilotSession(null);
              setAutoPilotUrl(null);
            }}
            onFallbackToStep2={(jobId, recoveredScenes) => {
              clearAutoPilotSession();
              setResumedAutoPilotSession(null);
              setAutoPilotUrl(null);
              setDraftJobId(jobId);
              setScenes(recoveredScenes);
              reach(2);
            }}
            onFallbackToStep4={(result) => {
              clearAutoPilotSession();
              setResumedAutoPilotSession(null);
              setAutoPilotUrl(null);
              setDraftJobId(result.jobId);
              setActiveJobId(result.jobId);
              setScenes(result.scenes);
              setExportFiles(result.exportFiles);
              setSubtitleStyle(result.subtitleStyle);
              setWatermark(result.watermark);
              reach(4);
            }}
          />
        ) : step === 1 ? (
          <ConfigForm
            config={config}
            submitting={submitting}
            error={error}
            autoPilot={autoPilot}
            autoDurationStrategy={autoDurationStrategy}
            deepAnalysisEnabled={deepAnalysisEnabled}
            onAutoPilotChange={toggleAutoPilot}
            onAutoDurationStrategyChange={updateAutoDurationStrategy}
            onDeepAnalysisEnabledChange={toggleDeepAnalysis}
            onDurationEstimated={(estimatedUrl, seconds) => {
              estimatedUrlRef.current = estimatedUrl;
              setConfig((current) =>
                current.url === estimatedUrl ? { ...current, duration: seconds } : current,
              );
            }}
            onRunSeriesPart={(part) => {
              if (autoPilot) {
                startAutoPilot(config.url, part);
              } else {
                setConfig((current) => ({ ...current, duration: part.durationSec }));
                void analyze(part.durationSec, part);
              }
            }}
            onRunSeriesBatch={(proposal: SeriesProposal, articleUrl: string) => {
              setError(null);
              setBatchArticles([
                {
                  url: articleUrl,
                  title: proposal.part1.title,
                  seriesPart: 1,
                  seriesPlan: proposal.part1,
                  targetDurationSec: proposal.part1.durationSec,
                },
                {
                  url: articleUrl,
                  title: proposal.part2.title,
                  seriesPart: 2,
                  seriesPlan: proposal.part2,
                  targetDurationSec: proposal.part2.durationSec,
                },
              ]);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }}
            newsSlot={
              <TrendingNewsPanel
                onSelectUrl={(selectedUrl, meta) => {
                  setConfig((current) => ({ ...current, url: selectedUrl }));
                  setSelectedClusterArticles(meta?.clusterArticles);
                  setSelectedRecommendedStance(meta?.recommendedStance);
                  setError(null);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                  if (autoPilot) {
                    startAutoPilot(selectedUrl);
                  }
                }}
                onStartBatch={(articles) => {
                  setError(null);
                  setBatchArticles(articles);
                  window.scrollTo({ top: 0, behavior: "smooth" });
                }}
              />
            }
            onChange={setConfig}
            onSubmit={() => {
              if (autoPilot) {
                startAutoPilot(config.url);
              } else {
                void analyze();
              }
            }}
          />
        ) : null}

        {step === 2 ? (
          <StoryboardEditor
            config={config}
            scenes={scenes}
            generatingIds={generatingIds}
            sceneErrors={sceneErrors}
            batchProgress={batchProgress}
            error={storyboardError}
            deepAnalysis={deepAnalysis}
            factCheckWarnings={factCheckWarnings}
            autoCorrectedScenesCount={autoCorrectedScenesCount}
            onDismissFactCheckWarning={(sceneId, flaggedValue) => {
              setFactCheckWarnings((current) =>
                current.filter(
                  (w) => !(w.sceneId === sceneId && w.flaggedValue === flaggedValue),
                ),
              );
            }}
            rewritingFromAnalysis={rewritingFromAnalysis}
            selectedPinnedComment={selectedPinnedComment}
            onRewriteFromAnalysis={() => {
              void rewriteFromDeepAnalysis();
            }}
            onSelectDebateStance={(stance) => {
              void changeDebateStance(stance);
            }}
            onSelectPinnedComment={setSelectedPinnedComment}
            hookOptions={hookOptions}
            selectedHookId={selectedHookId}
            onSelectHook={(hook) => {
              setSelectedHookId(hook.id);
              setOpeningHookBanner(hook.visualBannerText);
              setCoverHeadline(hook.coverHeadline);
              setScenes((current) =>
                current.map((item, idx) =>
                  idx === 0 ? { ...item, narration: hook.spokenHook } : item,
                ),
              );
            }}
            onHooksRegenerated={(hooks) => {
              setHookOptions(hooks);
              const top = hooks[0];
              if (top) {
                setSelectedHookId(top.id);
                setOpeningHookBanner(top.visualBannerText);
                setCoverHeadline(top.coverHeadline);
                setScenes((current) =>
                  current.map((item, idx) =>
                    idx === 0 ? { ...item, narration: top.spokenHook } : item,
                  ),
                );
              }
            }}
            onChange={setScenes}
            coverHeadline={coverHeadline}
            onCoverHeadlineChange={setCoverHeadline}
            onRegenerate={(sceneId) => {
              void regenerateImage(sceneId);
            }}
            onUploadImage={(sceneId, file) => {
              void uploadSceneImage(sceneId, file);
            }}
            onSearchImages={searchSceneImages}
            onSelectCandidateImage={selectCandidateImage}
            onGenerateAll={() => {
              void generateAllImages();
            }}
            onStopGenerateAll={stopGenerateAllImages}
            onBack={() => setStep(1)}
            onRender={() => {
              void startRender();
            }}
          />
        ) : null}

        {step === 3 ? (
          <ProcessingPanel
            status={renderStatus}
            error={renderError}
            onBack={() => {
              renderRun.current += 1;
              setStep(2);
            }}
          />
        ) : null}

        {step === 4 && activeJobId ? (
          <PreviewExport
            jobId={activeJobId}
            config={config}
            scenes={scenes}
            exportFiles={exportFiles}
            exporting={exporting}
            exportProgress={exportProgress}
            exportError={exportError}
            subtitleStyle={subtitleStyle}
            showSubtitles={showSubtitles}
            watermark={watermark}
            audioEffects={audioEffects}
            openingHookBanner={openingHookBanner}
            videoEffects={
              activeSeriesPlan
                ? {
                  ...videoEffects,
                  topBannerBadge:
                    activeSeriesPlan.partNumber === 1 ? "PHẦN 1/2" : "PHẦN 2/2",
                }
                : videoEffects
            }
            coverHeadline={coverHeadline}
            debatePinnedComments={deepAnalysis?.debateAnalysis?.debatePinnedComments}
            preferredPinnedComment={selectedPinnedComment}
            onSelectPinnedComment={setSelectedPinnedComment}
            onCoverHeadlineChange={setCoverHeadline}
            onSubtitleStyleChange={setSubtitleStyle}
            onShowSubtitlesChange={setShowSubtitles}
            onWatermarkChange={setWatermark}
            onAudioEffectsChange={setAudioEffects}
            onVideoEffectsChange={setVideoEffects}
            onSocialCopyChange={setSocialCopy}
            onExport={() => {
              void exportVideo();
            }}
            onEdit={() => setStep(2)}
            onRestart={restart}
          />
        ) : null}
      </main>
    </div>
  );
}

interface AssetStreamScene {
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
}

interface AssetStreamEvent {
  type: "status" | "done" | "error";
  step?: "images" | "voice";
  index?: number;
  total?: number;
  jobId?: string;
  scenes?: AssetStreamScene[];
  error?: string;
}

async function requestAssets(
  voice: ProjectConfig["voice"],
  jobId: string | null,
  scenes: Scene[],
  onEvent: (event: AssetStreamEvent) => void,
  targetDurationSec?: number,
): Promise<{ jobId: string; scenes: AssetStreamScene[] }> {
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
        ...(typeof scene.customDurationSec === "number"
          ? { customDurationSec: scene.customDurationSec }
          : {}),
        ...(scene.secondaryImageUrl
          ? { secondaryImageUrl: scene.secondaryImageUrl }
          : {}),
        ...(scene.isCoverImage ? { isCoverImage: true } : {}),
        ...(scene.candidateImages?.length
          ? { candidateImages: scene.candidateImages.map((c) => ({ url: c.url })) }
          : {}),
      })),
    }),
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || contentType.includes("application/json")) {
    const payload = (await response.json()) as { error?: string };
    throw new Error(payload.error ?? "Không tạo được ảnh và giọng đọc.");
  }

  if (!response.body) {
    throw new Error("Không nhận được tiến trình kết xuất.");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: { jobId: string; scenes: AssetStreamScene[] } | null = null;

  while (true) {
    const chunk = await reader.read();
    if (chunk.done) {
      break;
    }
    buffer += decoder.decode(chunk.value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const event = parseAssetEvent(line);
      if (!event) {
        continue;
      }
      if (event.type === "error") {
        throw new Error(event.error ?? "Không tạo được ảnh và giọng đọc.");
      }
      if (event.type === "done" && event.jobId && event.scenes) {
        result = { jobId: event.jobId, scenes: event.scenes };
      } else {
        onEvent(event);
      }
    }
  }

  if (!result) {
    throw new Error("Không tạo được ảnh và giọng đọc.");
  }
  return result;
}

function parseAssetEvent(line: string): AssetStreamEvent | null {
  const trimmed = line.trim();
  if (!trimmed) {
    return null;
  }
  try {
    return JSON.parse(trimmed) as AssetStreamEvent;
  } catch {
    return null;
  }
}

function assetProgress(step: "images" | "voice", index: number, total: number): number {
  const span = 30;
  const base = step === "images" ? 6 : 40;
  const ratio = total > 0 ? index / total : 1;
  return base + ratio * span;
}

function defaultCoverHeadline(narration: string | undefined): string {
  const words = (narration ?? "").trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 9).join(" ");
}

function playCompletionChime() {
  try {
    const AudioCtx = window.AudioContext;
    if (!AudioCtx) {
      return;
    }
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.36);
  } catch {
    // ignore audio chime errors
  }
}

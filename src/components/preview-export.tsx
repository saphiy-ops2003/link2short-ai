"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Player } from "@remotion/player";
import {
  Captions,
  Check,
  Clapperboard,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  LoaderCircle,
  Music,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Stamp,
  Type as TypeIcon,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import { BrandPresetSelector } from "@/components/BrandPresetSelector";
import {
  AUDIO_EFFECTS_STORAGE_KEY,
  BGM_CATALOG,
  DUCKING_PRESETS,
  normalizeAudioEffects,
  type BgmTrackId,
} from "@/lib/bgm-catalog";
import { getActiveBrandPreset } from "@/lib/brand-presets";
import {
  PROGRESS_BAR_POSITIONS,
  SUBTITLE_PRESET_MODES,
  normalizeSubtitleStyle,
} from "@/lib/subtitle-defaults";
import {
  MOTION_OPTIONS,
  TRANSITION_OPTIONS,
  VIDEO_EFFECTS_STORAGE_KEY,
  normalizeVideoEffects,
} from "@/lib/video-effects";
import { articleHost } from "@/lib/mock-storyboard";
import { voiceLabel } from "@/lib/options";
import type { ActiveSfxType } from "@/lib/sfx-catalog";
import { SUBTITLE_FONTS } from "@/remotion/fonts";
import {
  ShortVideo,
  VIDEO_FPS,
  VIDEO_HEIGHT,
  VIDEO_WIDTH,
  type RemotionScene,
} from "@/remotion/ShortVideo";
import {
  DEFAULT_AUDIO_EFFECTS,
  DEFAULT_VIDEO_EFFECTS,
  DEFAULT_WATERMARK_CONFIG,
  type AudioEffectConfig,
  type BgmMood,
  type ProjectConfig,
  type RenderExport,
  type Scene,
  type SocialCopy,
  type SubtitleStyle,
  type VideoEffectsConfig,
  type WatermarkConfig,
} from "@/types/video";

const SUBTITLE_STORAGE_KEY = "link2short_subtitle_style";
const WATERMARK_STORAGE_KEY = "link2short_watermark_config";

const WATERMARK_POSITIONS: Array<{ id: WatermarkConfig["position"]; label: string }> = [
  { id: "top-left", label: "Trên trái" },
  { id: "top-right", label: "Trên phải" },
  { id: "bottom-left", label: "Dưới trái" },
  { id: "bottom-right", label: "Dưới phải" },
];

const SIZE_PRESETS = [
  { label: "Nhỏ", value: 52 },
  { label: "Vừa", value: 64 },
  { label: "Lớn", value: 76 },
] as const;

const HIGHLIGHT_SWATCHES = [
  { label: "Vàng", value: "#FFD700" },
  { label: "Xanh Neon", value: "#22C55E" },
  { label: "Đỏ Cam", value: "#FF4D4D" },
  { label: "Xanh Cyan", value: "#00E5FF" },
  { label: "Tím", value: "#C084FC" },
] as const;

export interface LiveRenderProgress {
  status: "pending" | "rendering" | "completed" | "failed";
  stage: string;
  progress: number;
  renderedFrames: number;
  totalFrames: number;
}

interface PreviewExportProps {
  jobId: string;
  config: ProjectConfig;
  scenes: Scene[];
  exportFiles: RenderExport | null;
  exporting: boolean;
  exportProgress: LiveRenderProgress | null;
  exportError: string | null;
  subtitleStyle: SubtitleStyle;
  showSubtitles: boolean;
  watermark: WatermarkConfig;
  audioEffects: AudioEffectConfig;
  videoEffects?: VideoEffectsConfig;
  openingHookBanner?: string;
  coverHeadline: string;
  debatePinnedComments?: string[];
  preferredPinnedComment?: string;
  onSelectPinnedComment?: (comment: string) => void;
  onCoverHeadlineChange: (headline: string) => void;
  onSubtitleStyleChange: (style: SubtitleStyle) => void;
  onShowSubtitlesChange: (show: boolean) => void;
  onWatermarkChange: (watermark: WatermarkConfig) => void;
  onAudioEffectsChange: (audioEffects: AudioEffectConfig) => void;
  onVideoEffectsChange: (videoEffects: VideoEffectsConfig) => void;
  onSocialCopyChange?: (copy: SocialCopy | null) => void;
  onExport: () => void;
  onEdit: () => void;
  onRestart: () => void;
}

export function PreviewExport({
  jobId,
  config,
  scenes,
  exportFiles,
  exporting,
  exportProgress,
  exportError,
  subtitleStyle,
  showSubtitles,
  watermark,
  audioEffects,
  videoEffects,
  openingHookBanner,
  coverHeadline,
  debatePinnedComments,
  preferredPinnedComment,
  onSelectPinnedComment,
  onCoverHeadlineChange,
  onSubtitleStyleChange,
  onShowSubtitlesChange,
  onWatermarkChange,
  onAudioEffectsChange,
  onVideoEffectsChange,
  onSocialCopyChange,
  onExport,
  onEdit,
  onRestart,
}: PreviewExportProps) {
  const slug = fileSlug(config.url);
  const remotionScenes: RemotionScene[] = scenes.map((scene) => ({
    narration: scene.narration,
    imageUrl: scene.imageUrl,
    ...(scene.secondaryImageUrl ? { secondaryImageUrl: scene.secondaryImageUrl } : {}),
    imageSource: scene.imageSource,
    imageOrientation: scene.imageOrientation,
    audioUrl: scene.audioUrl,
    durationInFrames:
      scene.durationInFrames ?? Math.max(15, Math.round(scene.durationSec * VIDEO_FPS)),
    wordTimings: scene.wordTimings,
    transitionSfx: scene.transitionSfx,
    sfxVolume: scene.sfxVolume,
    motionType: scene.motionType,
    transitionType: scene.transitionType,
  }));
  const totalFrames = Math.max(
    30,
    remotionScenes.reduce((sum, scene) => sum + scene.durationInFrames, 0),
  );

  const [socialCopy, setSocialCopy] = useState<SocialCopy | null>(null);
  const [selectedHookIndex, setSelectedHookIndex] = useState(0);
  const [copyLoading, setCopyLoading] = useState(true);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadLogoError, setUploadLogoError] = useState<string | null>(null);
  const [uploadedCoverUrl, setUploadedCoverUrl] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadCoverError, setUploadCoverError] = useState<string | null>(null);
  const [sfxUrls, setSfxUrls] = useState<Partial<Record<ActiveSfxType, string>>>({});
  const [bgmUrls, setBgmUrls] = useState<Partial<Record<BgmTrackId, string>>>({});
  const [activeTab, setActiveTab] = useState<
    "audio" | "effects" | "subtitle" | "watermark" | "social"
  >("audio");
  const [uploadingBgm, setUploadingBgm] = useState(false);
  const [coverSuggestions, setCoverSuggestions] = useState<
    Array<{ angle: string; text: string }>
  >([]);
  const [suggestingCover, setSuggestingCover] = useState(false);
  const [coverSuggestError, setCoverSuggestError] = useState<string | null>(null);

  const coverPreviewScene =
    scenes.find((scene) => scene.isCoverImage && Boolean(scene.imageUrl)) ??
    scenes.find((scene) => Boolean(scene.imageUrl)) ??
    scenes[0];

  async function handleSuggestCoverHeadlines() {
    if (suggestingCover) return;
    setSuggestingCover(true);
    setCoverSuggestError(null);
    try {
      const response = await fetch("/api/generate-cover-headlines", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: socialCopy?.hooks?.[0] || socialCopy?.caption || config.url,
          narrations: scenes.map((s) => s.narration),
          currentHeadline: coverHeadline,
        }),
      });
      const payload = (await response.json()) as {
        headlines?: Array<{ angle: string; text: string }>;
        error?: string;
      };
      if (!response.ok || !Array.isArray(payload.headlines)) {
        throw new Error(payload.error ?? "Không thể gợi ý chữ ảnh bìa.");
      }
      setCoverSuggestions(payload.headlines);
      if (payload.headlines[0]?.text) {
        onCoverHeadlineChange(payload.headlines[0].text);
      }
    } catch (caught) {
      setCoverSuggestError(
        caught instanceof Error ? caught.message : "Không thể gợi ý chữ ảnh bìa.",
      );
    } finally {
      setSuggestingCover(false);
    }
  }
  const [uploadBgmError, setUploadBgmError] = useState<string | null>(null);
  const [previewingBgm, setPreviewingBgm] = useState(false);
  const bgmAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/sfx-assets")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { sfxUrls?: Partial<Record<ActiveSfxType, string>> } | null) => {
        if (active && data?.sfxUrls) {
          setSfxUrls(data.sfxUrls);
        }
      })
      .catch(() => { });
    fetch("/api/bgm-assets")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { bgmUrls?: Partial<Record<BgmTrackId, string>> } | null) => {
        if (active && data?.bgmUrls) {
          setBgmUrls(data.bgmUrls);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (bgmAudioRef.current) {
        bgmAudioRef.current.pause();
        bgmAudioRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) {
        return;
      }
      const saved = loadSavedSubtitleStyle();
      if (saved) {
        onSubtitleStyleChange(saved);
      }
      const savedWatermark = loadSavedWatermark();
      if (savedWatermark) {
        onWatermarkChange(savedWatermark);
      }
    });
    return () => {
      active = false;
    };
  }, [onSubtitleStyleChange, onWatermarkChange]);

  function updateSubtitleStyle(patch: Partial<SubtitleStyle>) {
    const next = normalizeSubtitleStyle({
      ...subtitleStyle,
      ...patch,
      ...(patch.highlightColor && !patch.progressBarColor
        ? { progressBarColor: patch.highlightColor }
        : {}),
    });
    onSubtitleStyleChange(next);
    try {
      window.localStorage.setItem(SUBTITLE_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function updateWatermark(patch: Partial<WatermarkConfig>) {
    const next: WatermarkConfig = { ...watermark, ...patch };
    onWatermarkChange(next);
    try {
      window.localStorage.setItem(WATERMARK_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function updateAudioEffects(patch: Partial<AudioEffectConfig>) {
    const next = normalizeAudioEffects({ ...audioEffects, ...patch });
    onAudioEffectsChange(next);
    try {
      window.localStorage.setItem(AUDIO_EFFECTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function updateVideoEffects(patch: Partial<VideoEffectsConfig>) {
    const next = normalizeVideoEffects({ ...videoEffects, ...patch });
    onVideoEffectsChange(next);
    try {
      window.localStorage.setItem(VIDEO_EFFECTS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  const activeBgmUrl = audioEffects.enableBgm
    ? audioEffects.bgmTrackId === "custom" && audioEffects.customBgmUrl
      ? audioEffects.customBgmUrl
      : bgmUrls[audioEffects.bgmTrackId as BgmTrackId] ?? bgmUrls["epic-news"]
    : undefined;

  async function handleBgmUpload(file: File) {
    setUploadingBgm(true);
    setUploadBgmError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/upload-bgm", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as { bgmUrl?: string; error?: string };
      if (!response.ok || !payload.bgmUrl) {
        throw new Error(payload.error ?? "Không tải lên được nhạc nền.");
      }
      updateAudioEffects({
        enableBgm: true,
        bgmTrackId: "custom",
        customBgmUrl: payload.bgmUrl,
      });
    } catch (caught) {
      setUploadBgmError(
        caught instanceof Error ? caught.message : "Không tải lên được nhạc nền.",
      );
    } finally {
      setUploadingBgm(false);
    }
  }

  function handleTogglePreviewBgm() {
    if (previewingBgm && bgmAudioRef.current) {
      bgmAudioRef.current.pause();
      bgmAudioRef.current = null;
      setPreviewingBgm(false);
      return;
    }
    const previewSrc =
      audioEffects.bgmTrackId === "custom" && audioEffects.customBgmUrl
        ? audioEffects.customBgmUrl
        : bgmUrls[audioEffects.bgmTrackId as BgmTrackId] ?? bgmUrls["epic-news"];
    if (!previewSrc) {
      return;
    }
    if (bgmAudioRef.current) {
      bgmAudioRef.current.pause();
    }
    const audio = new Audio(previewSrc);
    audio.volume = Math.max(0, Math.min(1, audioEffects.bgmVolume));
    audio.onended = () => {
      setPreviewingBgm(false);
      bgmAudioRef.current = null;
    };
    bgmAudioRef.current = audio;
    setPreviewingBgm(true);
    void audio.play().catch(() => {
      setPreviewingBgm(false);
      bgmAudioRef.current = null;
    });
  }

  async function handleLogoUpload(file: File) {
    setUploadingLogo(true);
    setUploadLogoError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch("/api/upload-watermark", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as { imageUrl?: string; error?: string };
      if (!response.ok || !payload.imageUrl) {
        throw new Error(payload.error ?? "Không tải lên được logo.");
      }
      updateWatermark({
        enabled: true,
        type: "image",
        imageUrl: payload.imageUrl,
        size: watermark.type === "image" ? watermark.size : 150,
      });
    } catch (caught) {
      setUploadLogoError(
        caught instanceof Error ? caught.message : "Không tải lên được logo.",
      );
    } finally {
      setUploadingLogo(false);
    }
  }

  const fetchSocialCopy = useCallback(async () => {
    const activePreset = getActiveBrandPreset();
    const response = await fetch("/api/generate-social-copy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: scenes[0]?.narration?.trim() || articleHost(config.url),
        narrations: scenes.map((scene) => scene.narration),
        style: config.style,
        sourceUrl: config.url,
        jobId,
        channelHandle: activePreset.channelHandle,
        defaultHashtags: activePreset.defaultHashtags,
      }),
    });
    const payload = (await response.json()) as Partial<SocialCopy> & { error?: string };
    if (!response.ok || !payload.hooks?.length || !payload.caption) {
      throw new Error(payload.error ?? "Không tạo được gợi ý tiêu đề và hashtag.");
    }
    const defaultPinned =
      preferredPinnedComment?.trim() ||
      debatePinnedComments?.[0] ||
      payload.pinnedComment ||
      "";
    return {
      hooks: payload.hooks,
      caption: payload.caption,
      hashtags: payload.hashtags ?? [],
      ...(defaultPinned ? { pinnedComment: defaultPinned } : {}),
    } satisfies SocialCopy;
  }, [
    config.style,
    config.url,
    debatePinnedComments,
    jobId,
    preferredPinnedComment,
    scenes,
  ]);

  useEffect(() => {
    let active = true;
    fetchSocialCopy()
      .then((data) => {
        if (!active) {
          return;
        }
        setSocialCopy(data);
        setSelectedHookIndex(0);
        setCopyError(null);
        onSocialCopyChange?.(data);
      })
      .catch((caught: unknown) => {
        if (!active) {
          return;
        }
        setCopyError(
          caught instanceof Error ? caught.message : "Không tạo được gợi ý tiêu đề và hashtag.",
        );
      })
      .finally(() => {
        if (active) {
          setCopyLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [fetchSocialCopy, onSocialCopyChange]);

  async function regenerateSocialCopy() {
    setCopyLoading(true);
    setCopyError(null);
    try {
      const data = await fetchSocialCopy();
      setSocialCopy(data);
      setSelectedHookIndex(0);
      onSocialCopyChange?.(data);
    } catch (caught) {
      setCopyError(
        caught instanceof Error ? caught.message : "Không tạo được gợi ý tiêu đề và hashtag.",
      );
    } finally {
      setCopyLoading(false);
    }
  }

  function updateSocialCopy(next: SocialCopy) {
    setSocialCopy(next);
    onSocialCopyChange?.(next);
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  const activeHook = socialCopy?.hooks[selectedHookIndex] ?? socialCopy?.hooks[0] ?? "";
  const fullSocialText = socialCopy
    ? [
        activeHook,
        socialCopy.caption,
        socialCopy.hashtags.join(" "),
        socialCopy.pinnedComment ? `Bình luận ghim: ${socialCopy.pinnedComment}` : "",
      ]
        .filter(Boolean)
        .join("\n\n")
    : "";

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)]">
      <div className="mx-auto w-full max-w-[320px]">
        <div className="rounded-[2rem] border border-zinc-700 bg-zinc-950 p-2 shadow-2xl shadow-violet-950/30">
          <div className="relative aspect-[9/16] overflow-hidden rounded-[1.5rem] bg-black">
            <Player
              component={ShortVideo}
              inputProps={{
                scenes: remotionScenes,
                ...(activeBgmUrl ? { bgmUrl: activeBgmUrl } : {}),
                subtitleStyle,
                showSubtitles,
                watermark,
                ...(videoEffects ? { videoEffects } : {}),
                audioEffects,
                sfxUrls,
                ...(openingHookBanner ? { openingHookBanner } : {}),
              }}
              durationInFrames={totalFrames}
              compositionWidth={VIDEO_WIDTH}
              compositionHeight={VIDEO_HEIGHT}
              fps={VIDEO_FPS}
              controls
              style={{ width: "100%", height: "100%" }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onExport}
          disabled={exporting}
          className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-60"
        >
          {exporting ? (
            <>
              <LoaderCircle className="h-4 w-4 animate-spin" />
              Đang xuất Video ({exportProgress?.progress ?? 0}%)...
            </>
          ) : (
            <>
              <Film className="h-4 w-4" />
              Xuất Video (.mp4)
            </>
          )}
        </button>
        {exporting && exportProgress ? (
          <div className="mt-3 rounded-2xl border border-zinc-800 bg-slate-950/90 p-3">
            <div className="flex items-center justify-between text-xs">
              <span className="truncate text-zinc-200">{exportProgress.stage}</span>
              <span className="shrink-0 font-semibold text-[#FFD700]">
                {exportProgress.progress}%
              </span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-zinc-900">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#FFD700] to-[#22C55E] transition-all duration-300"
                style={{ width: `${exportProgress.progress}%` }}
              />
            </div>
            <p className="mt-1.5 text-[11px] text-zinc-400">
              {exportProgress.totalFrames > 0
                ? `${exportProgress.progress}% • ${exportProgress.renderedFrames} / ${exportProgress.totalFrames} frames`
                : "Đang chuẩn bị khung hình..."}
            </p>
          </div>
        ) : null}
        <p className="mt-2 text-center text-xs text-zinc-500">
          {scenes.length} cảnh · 1080×1920 · 30fps
        </p>
      </div>

      <div className="flex flex-col gap-5">
        <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs tracking-wide text-violet-300 uppercase">Xem trước và xuất</p>
              <BrandPresetSelector
                showSaveControls
                currentVoiceId={config.voice}
                currentSubtitleStyle={subtitleStyle}
                currentWatermark={watermark}
                currentAudioEffects={audioEffects}
                currentVideoEffects={videoEffects}
              />
            </div>
            <h2 className="mt-2 text-2xl font-semibold text-zinc-50">
              Video dọc từ {articleHost(config.url)}
            </h2>
            <p className="mt-2 text-sm leading-6 text-zinc-400">
              Bấm Play trên khung xem trước để kiểm tra hiệu ứng zoom, giọng{" "}
              {voiceLabel(config.voice)} và phụ đề động. Khi ưng ý, bấm{" "}
              <strong>Xuất Video (.mp4)</strong> để render file thật.
            </p>
          </div>

          {exportError ? (
            <p
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
            >
              {exportError}
            </p>
          ) : null}

          <div className="flex flex-col gap-2.5 rounded-2xl border border-zinc-800/80 bg-slate-950/60 p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Chữ trên ảnh bìa (Cover)
              </span>
              <button
                type="button"
                onClick={() => void handleSuggestCoverHeadlines()}
                disabled={suggestingCover}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-200 transition hover:bg-amber-400/20 disabled:opacity-60"
              >
                {suggestingCover ? (
                  <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {suggestingCover ? "Đang tạo..." : "AI gợi ý chữ gây tò mò"}
              </button>
            </div>

            <div className="flex items-start gap-3">
              {coverPreviewScene?.imageUrl ? (
                <div className="relative h-28 w-16 shrink-0 overflow-hidden rounded-xl border border-amber-400/40 bg-slate-950">
                  <img
                    src={coverPreviewScene.imageUrl}
                    alt="Xem trước ảnh bìa có chữ"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/45 to-black/30" />
                  <div className="absolute inset-x-1 bottom-2 flex flex-col items-center gap-0.5 text-center">
                    <span className="rounded-full bg-amber-400 px-1.5 py-0.2 text-[6px] font-black text-slate-950">
                      {coverHeadline.includes("?") ? "BÍ MẬT?" : "XEM NGAY"}
                    </span>
                    <span className="line-clamp-3 text-[8px] font-black leading-tight text-amber-300 uppercase drop-shadow">
                      {coverHeadline.trim() || "TIN NÓNG SÂN CỎ"}
                    </span>
                  </div>
                </div>
              ) : null}

              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <input
                  type="text"
                  maxLength={120}
                  value={coverHeadline}
                  onChange={(event) => onCoverHeadlineChange(event.target.value)}
                  placeholder="Nhập tiêu đề gây tò mò cho ảnh bìa 1080×1920 (4–7 từ)..."
                  className="w-full rounded-xl border border-zinc-800 bg-slate-950/90 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20"
                />
                {coverSuggestError ? (
                  <p className="text-xs text-rose-400">{coverSuggestError}</p>
                ) : null}
                {coverSuggestions.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {coverSuggestions.map((item) => {
                      const active = coverHeadline.trim() === item.text;
                      return (
                        <button
                          key={item.text}
                          type="button"
                          onClick={() => onCoverHeadlineChange(item.text)}
                          className={`rounded-xl border px-2.5 py-1 text-left text-[11px] transition ${
                            active
                              ? "border-amber-400 bg-amber-400/20 font-semibold text-amber-200"
                              : "border-zinc-800 bg-slate-900/80 text-zinc-300 hover:border-amber-400/50"
                          }`}
                        >
                          <span className="mr-1 text-[10px] text-amber-400/90">
                            [{item.angle}]
                          </span>
                          {item.text}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-[11px] text-zinc-500">
                    Bấm &ldquo;AI gợi ý chữ gây tò mò&rdquo; để tạo 4 tiêu đề CTR cao từ kịch bản hiện tại.
                  </p>
                )}
              </div>
            </div>
          </div>

          {exportFiles ? (() => {
            const effectiveCoverUrl = uploadedCoverUrl ?? exportFiles.coverUrl;
            const handleUploadExportCover = async (file: File) => {
              setUploadCoverError(null);
              setUploadingCover(true);
              try {
                const formData = new FormData();
                formData.append("file", file);
                formData.append("jobId", exportFiles.jobId);
                formData.append("mode", "output");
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
                setUploadedCoverUrl(payload.coverUrl);
              } catch (caught) {
                setUploadCoverError(
                  caught instanceof Error ? caught.message : "Không thể tải ảnh bìa lên.",
                );
              } finally {
                setUploadingCover(false);
              }
            };
            return (
            <div className="flex flex-col gap-3 rounded-2xl border border-violet-500/30 bg-violet-500/10 p-4">
              <p className="text-sm font-medium text-violet-200">
                Video MP4, phụ đề SRT{effectiveCoverUrl ? " và ảnh bìa Cover" : ""} đã sẵn sàng để tải xuống.
              </p>
              {effectiveCoverUrl ? (
                <div className="flex items-center gap-3 rounded-xl border border-zinc-800 bg-slate-950/70 p-2.5">
                  <img
                    src={effectiveCoverUrl}
                    alt="Ảnh bìa Cover 1080x1920"
                    className="h-24 w-14 shrink-0 rounded-lg border border-zinc-700 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-zinc-100">
                      Ảnh bìa Cover dọc (1080×1920)
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Tối ưu tỷ lệ bấm xem trên TikTok & YouTube Shorts.
                    </p>
                  </div>
                </div>
              ) : null}
              {uploadCoverError ? (
                <p role="alert" className="text-xs text-rose-300">
                  {uploadCoverError}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2.5">
                <a
                  href={exportFiles.videoUrl}
                  download={`${slug}.mp4`}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3 text-sm font-semibold text-white"
                >
                  <Download className="h-4 w-4" />
                  Tải .mp4
                </a>
                <a
                  href={exportFiles.srtUrl}
                  download={`${slug}.srt`}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-zinc-700 px-4 py-3 text-sm font-semibold text-zinc-100 hover:border-violet-400"
                >
                  <Captions className="h-4 w-4" />
                  Tải .srt
                </a>
                {effectiveCoverUrl ? (
                  <a
                    href={effectiveCoverUrl}
                    download={`${slug}-cover.jpg`}
                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-200 hover:border-emerald-400 hover:bg-emerald-500/20"
                  >
                    <ImageIcon className="h-4 w-4" />
                    Tải ảnh bìa (.jpg)
                  </a>
                ) : null}
                <label className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm font-semibold text-amber-200 hover:border-amber-400 hover:bg-amber-500/20">
                  {uploadingCover ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {effectiveCoverUrl ? "Đổi ảnh bìa" : "Gắn ảnh bìa"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingCover}
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.currentTarget.value = "";
                      if (file) {
                        void handleUploadExportCover(file);
                      }
                    }}
                  />
                </label>
              </div>
            </div>
            );
          })() : null}

          <div className="flex flex-col gap-2 border-t border-zinc-800 pt-4 sm:flex-row">
            <button
              type="button"
              onClick={onEdit}
              className="rounded-2xl border border-zinc-800 px-4 py-3 text-sm text-zinc-300 hover:border-zinc-600"
            >
              Sửa kịch bản
            </button>
            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-800 px-4 py-3 text-sm text-zinc-300 hover:border-zinc-600"
            >
              <RotateCcw className="h-4 w-4" />
              Làm lại từ đầu
            </button>
          </div>
        </section>

        <div className="flex flex-wrap gap-2 rounded-2xl border border-zinc-800 bg-slate-950/80 p-1.5">
          {(
            [
              { id: "audio", label: "Âm thanh", Icon: Music },
              { id: "effects", label: "Hiệu ứng hình ảnh", Icon: Clapperboard },
              { id: "subtitle", label: "Phụ đề & Giao diện", Icon: TypeIcon },
              { id: "watermark", label: "Watermark", Icon: Stamp },
              { id: "social", label: "Đăng bài", Icon: Sparkles },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`inline-flex flex-1 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition ${
                  active
                    ? "bg-violet-500/20 text-violet-200 ring-1 ring-violet-500/40"
                    : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>

        {activeTab === "audio" ? (
          <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Music className="h-4 w-4 text-violet-300" />
                <h3 className="text-base font-semibold text-zinc-100">
                  Nhạc nền &amp; Audio Ducking
                </h3>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                <input
                  type="checkbox"
                  checked={audioEffects.enableBgm}
                  onChange={(event) =>
                    updateAudioEffects({ enableBgm: event.target.checked })
                  }
                  className="h-4 w-4 accent-violet-500"
                />
                Nhạc nền thể thao
              </label>
            </div>

            <div
              className={`flex flex-col gap-4 transition ${
                audioEffects.enableBgm ? "" : "pointer-events-none opacity-45"
              }`}
            >
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Sắc thái nhạc nền (AI đề xuất theo bài báo)
                </span>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "breaking-tense", label: "⚡ Tin nóng kịch tính" },
                      { id: "heroic-inspiring", label: "🏆 Hào hùng / Tỏa sáng" },
                      { id: "analytical-chill", label: "🧠 Phân tích / Hậu trường" },
                      { id: "none", label: "🔇 Không nhạc nền" },
                    ] as Array<{ id: BgmMood; label: string }>
                  ).map((moodOption) => {
                    const active = (audioEffects.bgmMood ?? "breaking-tense") === moodOption.id;
                    const moodTrackMap: Record<Exclude<BgmMood, "none">, string> = {
                      "breaking-tense": "intense-match",
                      "heroic-inspiring": "dramatic-beat",
                      "analytical-chill": "emotional-story",
                    };
                    return (
                      <button
                        key={moodOption.id}
                        type="button"
                        onClick={() =>
                          updateAudioEffects({
                            bgmMood: moodOption.id,
                            enableBgm: moodOption.id !== "none",
                            ...(moodOption.id !== "none"
                              ? { bgmTrackId: moodTrackMap[moodOption.id] }
                              : {}),
                          })
                        }
                        className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                          active
                            ? "border-violet-400 bg-violet-500/20 text-violet-100"
                            : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                        }`}
                      >
                        {moodOption.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Chọn nhạc nền kênh
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={audioEffects.bgmTrackId}
                    onChange={(event) =>
                      updateAudioEffects({ bgmTrackId: event.target.value })
                    }
                    aria-label="Chọn nhạc nền"
                    className="min-w-[220px] flex-1 rounded-2xl border border-zinc-800 bg-slate-950/90 px-3.5 py-2.5 text-sm text-zinc-100 outline-none focus:border-violet-500"
                  >
                    {BGM_CATALOG.map((track) => (
                      <option key={track.id} value={track.id}>
                        {track.label} — {track.description}
                      </option>
                    ))}
                    {audioEffects.customBgmUrl ? (
                      <option value="custom">
                        Nhạc nền cá nhân đã tải lên
                      </option>
                    ) : null}
                  </select>

                  <button
                    type="button"
                    onClick={handleTogglePreviewBgm}
                    className="inline-flex items-center gap-1.5 rounded-2xl border border-zinc-700 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-violet-400 hover:text-violet-200"
                  >
                    {previewingBgm ? (
                      <>
                        <Square className="h-3.5 w-3.5 text-rose-400" />
                        Dừng
                      </>
                    ) : (
                      <>
                        <Volume2 className="h-3.5 w-3.5 text-violet-300" />
                        Nghe thử
                      </>
                    )}
                  </button>

                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-2xl border border-zinc-700 bg-slate-950 px-3.5 py-2.5 text-xs font-medium text-zinc-200 transition hover:border-violet-400 hover:text-violet-200">
                    <Upload className="h-3.5 w-3.5 text-emerald-400" />
                    {uploadingBgm ? "Đang tải..." : "Tải file .mp3 lên"}
                    <input
                      type="file"
                      accept=".mp3,.wav,audio/mpeg,audio/wav"
                      disabled={uploadingBgm}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) {
                          void handleBgmUpload(file);
                        }
                        event.target.value = "";
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
                {uploadBgmError ? (
                  <p className="text-xs text-rose-300">{uploadBgmError}</p>
                ) : null}
              </div>

              <label className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium tracking-wide text-zinc-400 uppercase">
                    Âm lượng nhạc nền
                  </span>
                  <span className="font-medium text-violet-300">
                    {Math.round(audioEffects.bgmVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={Math.round(audioEffects.bgmVolume * 100)}
                  onChange={(event) =>
                    updateAudioEffects({
                      bgmVolume: Number(event.target.value) / 100,
                    })
                  }
                  aria-label="Âm lượng nhạc nền"
                  className="accent-violet-500"
                />
              </label>

              <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-slate-950/70 p-4">
                <label className="inline-flex cursor-pointer items-center justify-between gap-3 text-xs font-medium text-zinc-200">
                  <span>
                    Tự động giảm âm lượng khi đọc thoại (Audio Ducking)
                  </span>
                  <input
                    type="checkbox"
                    checked={audioEffects.enableAutoAudioDucking ?? audioEffects.enableDucking}
                    onChange={(event) =>
                      updateAudioEffects({
                        enableDucking: event.target.checked,
                        enableAutoAudioDucking: event.target.checked,
                      })
                    }
                    className="h-4 w-4 accent-violet-500"
                  />
                </label>

                <div
                  className={`flex flex-col gap-2 transition ${
                    audioEffects.enableDucking ? "" : "pointer-events-none opacity-45"
                  }`}
                >
                  <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                    Mức độ giảm âm khi đọc thoại
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {DUCKING_PRESETS.map((preset) => {
                      const active =
                        Math.abs(audioEffects.duckingLevel - preset.value) < 0.02;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            updateAudioEffects({ duckingLevel: preset.value })
                          }
                          className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
                            active
                              ? "border-violet-500 bg-violet-500/20 text-violet-100"
                              : "border-zinc-800 bg-slate-950/90 text-zinc-300 hover:border-zinc-600"
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-slate-950/70 p-4">
              <label className="inline-flex cursor-pointer items-center justify-between gap-3 text-xs font-medium text-zinc-200">
                <span>Hiệu ứng âm thanh chuyển cảnh (Impact / Whoosh / Riser)</span>
                <input
                  type="checkbox"
                  checked={audioEffects.enableAutoSfx !== false}
                  onChange={(event) =>
                    updateAudioEffects({ enableAutoSfx: event.target.checked })
                  }
                  className="h-4 w-4 accent-violet-500"
                />
              </label>

              <label
                className={`flex flex-col gap-1.5 transition ${
                  audioEffects.enableAutoSfx !== false ? "" : "pointer-events-none opacity-45"
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium tracking-wide text-zinc-400 uppercase">
                    Âm lượng hiệu ứng SFX
                  </span>
                  <span className="font-medium text-violet-300">
                    {Math.round((audioEffects.masterSfxVolume ?? 0.45) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((audioEffects.masterSfxVolume ?? 0.45) * 100)}
                  onChange={(event) =>
                    updateAudioEffects({
                      masterSfxVolume: Number(event.target.value) / 100,
                    })
                  }
                  aria-label="Âm lượng hiệu ứng SFX"
                  className="accent-violet-500"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-800/80 pt-3">
              <button
                type="button"
                onClick={() =>
                  updateAudioEffects({
                    enableBgm: false,
                    enableAutoSfx: false,
                  })
                }
                className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
              >
                🔇 Tắt hết nhạc &amp; SFX
              </button>
              <button
                type="button"
                onClick={() => updateAudioEffects(DEFAULT_AUDIO_EFFECTS)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-violet-400 hover:text-zinc-100"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Khôi phục mặc định
              </button>
            </div>
          </section>
        ) : null}

        {activeTab === "effects" ? (
          <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clapperboard className="h-4 w-4 text-violet-300" />
                <h3 className="text-base font-semibold text-zinc-100">
                  Hiệu ứng chuyển cảnh &amp; Chuyển động ảnh
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateVideoEffects({
                      transitionType: "none",
                      motionPreset: "none",
                      enableImpactPunch: false,
                    })
                  }
                  className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-medium text-rose-200 transition hover:bg-rose-500/20"
                >
                  🚫 Tắt hết hiệu ứng
                </button>
                <button
                  type="button"
                  onClick={() => updateVideoEffects(DEFAULT_VIDEO_EFFECTS)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-violet-400 hover:text-zinc-100"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Khôi phục mặc định
                </button>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Kiểu chuyển cảnh
                </span>
                <select
                  aria-label="Kiểu chuyển cảnh"
                  value={videoEffects?.transitionType ?? "zoom-punch"}
                  onChange={(event) =>
                    updateVideoEffects({
                      transitionType: event.target.value as VideoEffectsConfig["transitionType"],
                    })
                  }
                  className="rounded-2xl border border-zinc-800 bg-slate-950/90 px-3.5 py-2.5 text-sm text-zinc-100 outline-none focus:border-violet-500"
                >
                  {TRANSITION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Nhịp chuyển động ảnh
                </span>
                <select
                  aria-label="Nhịp chuyển động ảnh"
                  value={videoEffects?.motionPreset ?? "auto-alternate"}
                  onChange={(event) =>
                    updateVideoEffects({
                      motionPreset: event.target.value as VideoEffectsConfig["motionPreset"],
                    })
                  }
                  className="rounded-2xl border border-zinc-800 bg-slate-950/90 px-3.5 py-2.5 text-sm text-zinc-100 outline-none focus:border-violet-500"
                >
                  {MOTION_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="inline-flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-zinc-800 bg-slate-950/70 p-4 text-xs font-medium text-zinc-200">
              <span>Nhấn ống kính theo tiếng Impact (Cảnh 1 &amp; cảnh cao trào)</span>
              <input
                type="checkbox"
                checked={videoEffects?.enableImpactPunch !== false}
                onChange={(event) =>
                  updateVideoEffects({ enableImpactPunch: event.target.checked })
                }
                className="h-4 w-4 accent-violet-500"
              />
            </label>
          </section>
        ) : null}

        {activeTab === "subtitle" ? (
        <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TypeIcon className="h-4 w-4 text-violet-300" />
              <h3 className="text-base font-semibold text-zinc-100">Tùy chỉnh phụ đề</h3>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={!showSubtitles}
                onChange={(event) => onShowSubtitlesChange(!event.target.checked)}
                className="h-4 w-4 accent-violet-500"
              />
              Video sạch (tắt phụ đề)
            </label>
          </div>

          <div
            className={`flex flex-col gap-4 transition ${showSubtitles ? "" : "pointer-events-none opacity-45"
              }`}
          >
            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Phong cách phụ đề Karaoke
              </span>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {SUBTITLE_PRESET_MODES.map((mode) => {
                  const active = (subtitleStyle.presetMode ?? "hormozi-bounce") === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateSubtitleStyle({ presetMode: mode.id })}
                      className={`rounded-2xl border px-3 py-2.5 text-left text-xs font-semibold transition ${
                        active
                          ? "border-[#FFD700] bg-[#FFD700]/15 text-[#FFD700]"
                          : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      {mode.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Font chữ tiếng Việt
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {SUBTITLE_FONTS.map((font) => {
                  const active = subtitleStyle.fontId === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => updateSubtitleStyle({ fontId: font.id })}
                      className={`flex flex-col items-start rounded-2xl border px-3 py-2.5 text-left transition ${active
                        ? "border-violet-500 bg-violet-500/15 text-zinc-50"
                        : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                        }`}
                    >
                      <span
                        className="text-sm font-bold"
                        style={{ fontFamily: font.fontFamily }}
                      >
                        {font.label}
                      </span>
                      <span className="mt-0.5 text-[11px] text-zinc-400">{font.note}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Kích thước chữ
                </span>
                <span className="text-xs font-medium text-violet-300">
                  {subtitleStyle.fontSize}px
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {SIZE_PRESETS.map((preset) => {
                  const active = subtitleStyle.fontSize === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => updateSubtitleStyle({ fontSize: preset.value })}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition ${active
                        ? "border-violet-500 bg-violet-500/20 text-violet-100"
                        : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                        }`}
                    >
                      {preset.label} ({preset.value}px)
                    </button>
                  );
                })}
                <input
                  type="range"
                  min={48}
                  max={84}
                  step={2}
                  value={subtitleStyle.fontSize}
                  onChange={(event) =>
                    updateSubtitleStyle({ fontSize: Number(event.target.value) })
                  }
                  aria-label="Kích thước chữ phụ đề"
                  className="ml-auto min-w-[140px] flex-1 accent-violet-500"
                />
              </div>
            </div>

            <label className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium tracking-wide text-zinc-400 uppercase">
                  Độ cao vị trí phụ đề
                </span>
                <span className="font-medium text-violet-300">
                  {subtitleStyle.bottomOffset ?? 380}px
                </span>
              </div>
              <input
                type="range"
                min={260}
                max={520}
                step={10}
                value={subtitleStyle.bottomOffset ?? 380}
                onChange={(event) =>
                  updateSubtitleStyle({ bottomOffset: Number(event.target.value) })
                }
                aria-label="Độ cao vị trí phụ đề"
                className="accent-violet-500"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Màu Highlight từ đang đọc
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {HIGHLIGHT_SWATCHES.map((swatch) => {
                    const active =
                      subtitleStyle.highlightColor.toUpperCase() === swatch.value.toUpperCase();
                    return (
                      <button
                        key={swatch.value}
                        type="button"
                        title={swatch.label}
                        aria-label={`Chọn màu ${swatch.label}`}
                        onClick={() => updateSubtitleStyle({ highlightColor: swatch.value })}
                        className={`h-7 w-7 rounded-full border-2 transition ${active ? "scale-110 border-white" : "border-zinc-700"
                          }`}
                        style={{ backgroundColor: swatch.value }}
                      />
                    );
                  })}
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-zinc-800 bg-slate-950 px-2.5 py-1 text-xs text-zinc-300">
                    <input
                      type="color"
                      value={subtitleStyle.highlightColor}
                      onChange={(event) =>
                        updateSubtitleStyle({ highlightColor: event.target.value })
                      }
                      aria-label="Chọn mã màu highlight tùy chỉnh"
                      className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                    />
                    <span className="font-mono text-[11px] uppercase">
                      {subtitleStyle.highlightColor}
                    </span>
                  </label>
                </div>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-zinc-800 bg-slate-950/70 px-3.5 py-2.5 text-xs font-medium text-zinc-200">
                <input
                  type="checkbox"
                  checked={subtitleStyle.uppercase}
                  onChange={(event) => updateSubtitleStyle({ uppercase: event.target.checked })}
                  className="h-4 w-4 accent-violet-500"
                />
                Chữ IN HOA toàn bộ
              </label>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-slate-950/70 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Vị trí thanh tiến trình
                </span>
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
                  <input
                    type="checkbox"
                    checked={subtitleStyle.showSceneTicks !== false}
                    onChange={(event) =>
                      updateSubtitleStyle({ showSceneTicks: event.target.checked })
                    }
                    className="h-4 w-4 accent-violet-500"
                  />
                  Hiện vạch chia cảnh
                </label>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {PROGRESS_BAR_POSITIONS.map((pos) => {
                  const active = (subtitleStyle.progressBarPosition ?? "top") === pos.id;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() =>
                        updateSubtitleStyle({
                          progressBarPosition: pos.id,
                          showProgressBar: pos.id !== "hidden",
                        })
                      }
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${
                        active
                          ? "border-violet-500 bg-violet-500/20 text-violet-100"
                          : "border-zinc-800 bg-slate-950/90 text-zinc-300 hover:border-zinc-600"
                      }`}
                    >
                      {pos.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
        ) : null}

        {activeTab === "watermark" ? (
        <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Stamp className="h-4 w-4 text-violet-300" />
              <h3 className="text-base font-semibold text-zinc-100">Watermark / Logo kênh</h3>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
              <input
                type="checkbox"
                checked={watermark.enabled}
                onChange={(event) => updateWatermark({ enabled: event.target.checked })}
                className="h-4 w-4 accent-violet-500"
              />
              Hiển thị Watermark
            </label>
          </div>

          <div
            className={`flex flex-col gap-4 transition ${watermark.enabled ? "" : "pointer-events-none opacity-45"
              }`}
          >
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  updateWatermark({
                    type: "text",
                    size: watermark.type === "text" ? watermark.size : 34,
                  })
                }
                className={`inline-flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-medium transition ${watermark.type === "text"
                  ? "border-violet-500 bg-violet-500/15 text-violet-100"
                  : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                  }`}
              >
                <TypeIcon className="h-3.5 w-3.5" />
                Tên kênh (Chữ)
              </button>
              <button
                type="button"
                onClick={() =>
                  updateWatermark({
                    type: "image",
                    size: watermark.type === "image" ? watermark.size : 150,
                  })
                }
                className={`inline-flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-medium transition ${watermark.type === "image"
                  ? "border-violet-500 bg-violet-500/15 text-violet-100"
                  : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                  }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                Logo ảnh
              </button>
            </div>

            {watermark.type === "text" ? (
              <label className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Chữ hiển thị trên video
                </span>
                <input
                  type="text"
                  maxLength={60}
                  value={watermark.text}
                  onChange={(event) => updateWatermark({ text: event.target.value })}
                  placeholder="@hongbiensanco"
                  className="w-full rounded-2xl border border-zinc-800 bg-slate-950 px-3.5 py-2.5 text-sm text-zinc-100 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                />
              </label>
            ) : (
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Ảnh logo (PNG nền trong suốt)
                </span>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-2xl border border-zinc-700 bg-slate-950 px-4 py-2.5 text-xs font-medium text-zinc-100 transition hover:border-violet-500/60">
                    {uploadingLogo ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Upload className="h-3.5 w-3.5" />
                    )}
                    {uploadingLogo ? "Đang tải lên..." : "Tải lên Logo"}
                    <input
                      type="file"
                      accept="image/png,image/webp,image/jpeg,image/svg+xml"
                      className="sr-only"
                      disabled={uploadingLogo}
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        if (file) {
                          void handleLogoUpload(file);
                        }
                        event.target.value = "";
                      }}
                    />
                  </label>
                  {watermark.imageUrl ? (
                    /* eslint-disable-next-line @next/next/no-img-element */
                    <img
                      src={watermark.imageUrl}
                      alt="Logo kênh"
                      className="h-10 max-w-[120px] rounded-lg border border-zinc-800 bg-slate-950 object-contain p-1"
                    />
                  ) : (
                    <span className="text-xs text-zinc-500">Chưa có ảnh logo</span>
                  )}
                </div>
                {uploadLogoError ? (
                  <p role="alert" className="text-xs text-rose-300">
                    {uploadLogoError}
                  </p>
                ) : null}
              </div>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                Vị trí góc
              </span>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {WATERMARK_POSITIONS.map((pos) => {
                  const active = watermark.position === pos.id;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => updateWatermark({ position: pos.id })}
                      className={`rounded-xl border px-3 py-2 text-xs font-medium transition ${active
                        ? "border-violet-500 bg-violet-500/20 text-violet-100"
                        : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-600"
                        }`}
                    >
                      {pos.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium tracking-wide text-zinc-400 uppercase">
                    Kích thước
                  </span>
                  <span className="font-medium text-violet-300">{watermark.size}px</span>
                </div>
                <input
                  type="range"
                  min={watermark.type === "image" ? 60 : 20}
                  max={watermark.type === "image" ? 320 : 64}
                  step={watermark.type === "image" ? 10 : 2}
                  value={watermark.size}
                  onChange={(event) => updateWatermark({ size: Number(event.target.value) })}
                  className="accent-violet-500"
                />
              </label>

              <label className="flex flex-col gap-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium tracking-wide text-zinc-400 uppercase">
                    Độ mờ
                  </span>
                  <span className="font-medium text-violet-300">
                    {Math.round(watermark.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={100}
                  step={5}
                  value={Math.round(watermark.opacity * 100)}
                  onChange={(event) =>
                    updateWatermark({ opacity: Number(event.target.value) / 100 })
                  }
                  className="accent-violet-500"
                />
              </label>
            </div>
          </div>
        </section>
        ) : null}

        {activeTab === "social" ? (
        <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-zinc-950/70 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-violet-300" />
              <h3 className="text-base font-semibold text-zinc-100">
                Gợi ý đăng TikTok / YouTube Shorts
              </h3>
            </div>

            <button
              type="button"
              onClick={() => {
                void regenerateSocialCopy();
              }}
              disabled={copyLoading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/60 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${copyLoading ? "animate-spin" : ""}`} />
              Tạo lại gợi ý
            </button>
          </div>

          {copyError ? (
            <p
              role="alert"
              className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
            >
              {copyError}
            </p>
          ) : null}

          {copyLoading && !socialCopy ? (
            <div className="flex items-center gap-2.5 py-6 text-sm text-zinc-400">
              <LoaderCircle className="h-4 w-4 animate-spin text-violet-400" />
              Đang viết tiêu đề giật tít và bộ hashtag chuẩn SEO...
            </div>
          ) : socialCopy ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Chọn phương án tiêu đề
                </span>
                <div className="flex flex-col gap-2">
                  {socialCopy.hooks.map((hook, idx) => {
                    const selected = selectedHookIndex === idx;
                    const key = `hook-${idx}`;
                    return (
                      <div
                        key={key}
                        className={`flex items-center gap-2 rounded-2xl border p-2.5 transition ${selected
                          ? "border-violet-500/70 bg-violet-500/10"
                          : "border-zinc-800 bg-slate-950/60"
                          }`}
                      >
                        <button
                          type="button"
                          onClick={() => setSelectedHookIndex(idx)}
                          className="flex flex-1 items-center gap-2.5 text-left text-sm text-zinc-100"
                        >
                          <span
                            className={`h-4 w-4 shrink-0 rounded-full border ${selected
                              ? "border-violet-400 bg-violet-500"
                              : "border-zinc-600"
                              }`}
                          />
                          <span>{hook}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            void copyText(key, hook);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-violet-400"
                        >
                          {copiedKey === key ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-300" />
                              Đã chép
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <label className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Mô tả ngắn
                </span>
                <textarea
                  rows={3}
                  value={socialCopy.caption}
                  onChange={(event) =>
                    updateSocialCopy({ ...socialCopy, caption: event.target.value })
                  }
                  className="w-full resize-y rounded-2xl border border-zinc-800 bg-slate-950 px-3 py-2.5 text-sm leading-6 text-zinc-100 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25"
                />
              </label>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Hashtag đề xuất
                </span>
                <div className="flex flex-wrap gap-2">
                  {socialCopy.hashtags.map((tag) => (
                    <span
                      key={tag}
                      className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-slate-950 px-3 py-1 text-xs text-violet-200"
                    >
                      {tag}
                      <button
                        type="button"
                        aria-label={`Xóa ${tag}`}
                        onClick={() =>
                          updateSocialCopy({
                            ...socialCopy,
                            hashtags: socialCopy.hashtags.filter((item) => item !== tag),
                          })
                        }
                        className="text-zinc-500 hover:text-rose-300"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium tracking-wide text-zinc-400 uppercase">
                  Bình luận ghim (Pinned Comment)
                </span>
                {debatePinnedComments && debatePinnedComments.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {debatePinnedComments.map((sample, idx) => {
                      const active = socialCopy.pinnedComment === sample;
                      return (
                        <button
                          key={`${idx}-${sample.slice(0, 12)}`}
                          type="button"
                          onClick={() => {
                            onSelectPinnedComment?.(sample);
                            updateSocialCopy({ ...socialCopy, pinnedComment: sample });
                          }}
                          className={`rounded-xl border px-2.5 py-1 text-left text-[11px] transition ${
                            active
                              ? "border-sky-400 bg-sky-500/20 text-sky-100"
                              : "border-zinc-700 bg-slate-950 text-zinc-300 hover:border-sky-500/50"
                          }`}
                        >
                          Mẫu {idx + 1}: {sample.slice(0, 48)}
                          {sample.length > 48 ? "…" : ""}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                <textarea
                  rows={2}
                  value={socialCopy.pinnedComment ?? ""}
                  onChange={(event) => {
                    onSelectPinnedComment?.(event.target.value);
                    updateSocialCopy({ ...socialCopy, pinnedComment: event.target.value });
                  }}
                  placeholder="Câu hỏi kích thích tranh luận để ghim dưới video..."
                  className="rounded-2xl border border-zinc-800 bg-slate-950 p-3 text-xs leading-5 text-zinc-200 outline-none focus:border-sky-500"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  void copyText("all", fullSocialText);
                }}
                className="inline-flex items-center justify-center gap-2 rounded-2xl border border-violet-500/50 bg-violet-500/15 px-4 py-3 text-sm font-semibold text-violet-100 transition hover:bg-violet-500/25"
              >
                {copiedKey === "all" ? (
                  <>
                    <Check className="h-4 w-4 text-emerald-300" />
                    Đã sao chép!
                  </>
                ) : (
                  <>
                    <Copy className="h-4 w-4" />
                    Sao chép tất cả
                  </>
                )}
              </button>
            </div>
          ) : null}
        </section>
        ) : null}
      </div>
    </div>
  );
}

function loadSavedSubtitleStyle(): SubtitleStyle | null {
  try {
    const raw = window.localStorage.getItem(SUBTITLE_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return normalizeSubtitleStyle(JSON.parse(raw));
  } catch {
    return null;
  }
}

function loadSavedWatermark(): WatermarkConfig | null {
  try {
    const raw = window.localStorage.getItem(WATERMARK_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<WatermarkConfig>;
    const type = parsed.type === "image" ? "image" : "text";
    return {
      enabled:
        typeof parsed.enabled === "boolean"
          ? parsed.enabled
          : DEFAULT_WATERMARK_CONFIG.enabled,
      type,
      text:
        typeof parsed.text === "string" ? parsed.text : DEFAULT_WATERMARK_CONFIG.text,
      ...(typeof parsed.imageUrl === "string" && parsed.imageUrl
        ? { imageUrl: parsed.imageUrl }
        : {}),
      position:
        parsed.position === "top-left" ||
          parsed.position === "top-right" ||
          parsed.position === "bottom-left" ||
          parsed.position === "bottom-right"
          ? parsed.position
          : DEFAULT_WATERMARK_CONFIG.position,
      opacity:
        typeof parsed.opacity === "number" && parsed.opacity >= 0.2 && parsed.opacity <= 1
          ? parsed.opacity
          : DEFAULT_WATERMARK_CONFIG.opacity,
      size:
        typeof parsed.size === "number" && parsed.size >= 16 && parsed.size <= 400
          ? Math.round(parsed.size)
          : type === "image"
            ? 150
            : DEFAULT_WATERMARK_CONFIG.size,
    };
  } catch {
    return null;
  }
}

function fileSlug(url: string): string {
  const host = articleHost(url)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return host || "link2short";
}

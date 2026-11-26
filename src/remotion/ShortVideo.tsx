"use client";

import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import { DEFAULT_SUBTITLE_STYLE, resolveSubtitleFontFamily } from "./fonts";
import { KaraokeSubtitle } from "./KaraokeSubtitle";
import {
  DEFAULT_WATERMARK_CONFIG,
  type AudioEffectConfig,
  type ImageOrientation,
  type ImageSource,
  type SceneMotionType,
  type SceneTransitionType,
  type SfxType,
  type SubtitleStyle,
  type VideoEffectsConfig,
  type WatermarkConfig,
  type WordTiming,
} from "../types/video";

export interface RemotionScene {
  narration: string;
  imageUrl: string;
  secondaryImageUrl?: string;
  isCoverImage?: boolean;
  imageSource?: ImageSource;
  imageOrientation?: ImageOrientation;
  audioUrl: string;
  durationInFrames: number;
  wordTimings?: WordTiming[];
  transitionSfx?: SfxType;
  sfxVolume?: number;
  motionType?: SceneMotionType;
  transitionType?: SceneTransitionType;
}

export interface ShortVideoProps extends Record<string, unknown> {
  scenes: RemotionScene[];
  bgmUrl?: string;
  subtitleStyle?: SubtitleStyle;
  showSubtitles?: boolean;
  watermark?: WatermarkConfig;
  videoEffects?: VideoEffectsConfig;
  audioEffects?: AudioEffectConfig;
  sfxUrls?: Partial<Record<Exclude<SfxType, "none">, string>>;
  openingHookBanner?: string;
}

export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
export const VIDEO_FPS = 30;

interface CaptionWord {
  word: string;
  isHighlighted: boolean;
}

interface CaptionState {
  words: CaptionWord[];
  chunkStartFrame: number;
}

interface SpeechInterval {
  startFrame: number;
  endFrame: number;
}

function buildSpeechIntervals(
  timeline: Array<{ scene: RemotionScene; from: number; durationInFrames: number }>,
): SpeechInterval[] {
  const raw: SpeechInterval[] = [];

  for (const { scene, from, durationInFrames } of timeline) {
    if (!scene.audioUrl) {
      continue;
    }

    const timings = scene.wordTimings;
    if (timings && timings.length > 0) {
      let phraseStart = timings[0].startSec;
      let phraseEnd = timings[0].endSec;

      for (let i = 1; i < timings.length; i += 1) {
        const word = timings[i];
        if (word.startSec - phraseEnd > 0.45) {
          const s = from + Math.max(0, Math.round(phraseStart * VIDEO_FPS));
          const e =
            from +
            Math.min(
              durationInFrames,
              Math.max(Math.round(phraseStart * VIDEO_FPS) + 1, Math.round(phraseEnd * VIDEO_FPS)),
            );
          if (e > s) {
            raw.push({ startFrame: s, endFrame: e });
          }
          phraseStart = word.startSec;
        }
        phraseEnd = Math.max(phraseEnd, word.endSec);
      }

      const s = from + Math.max(0, Math.round(phraseStart * VIDEO_FPS));
      const e =
        from +
        Math.min(
          durationInFrames,
          Math.max(Math.round(phraseStart * VIDEO_FPS) + 1, Math.round(phraseEnd * VIDEO_FPS)),
        );
      if (e > s) {
        raw.push({ startFrame: s, endFrame: e });
      }
    } else {
      raw.push({ startFrame: from, endFrame: from + durationInFrames });
    }
  }

  if (raw.length <= 1) {
    return raw;
  }

  const sorted = [...raw].sort((a, b) => a.startFrame - b.startFrame);
  const merged: SpeechInterval[] = [sorted[0]];
  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const last = merged[merged.length - 1];
    if (curr.startFrame <= last.endFrame + 1) {
      last.endFrame = Math.max(last.endFrame, curr.endFrame);
    } else {
      merged.push(curr);
    }
  }
  return merged;
}

function computeDuckedBgmVolume(
  frame: number,
  totalFrames: number,
  speechIntervals: SpeechInterval[],
  audioEffects?: AudioEffectConfig,
): number {
  const baseVolume = Math.max(
    0,
    Math.min(1, audioEffects?.bgmBaseVolume ?? audioEffects?.bgmVolume ?? 0.24),
  );
  const enableDucking =
    audioEffects?.enableAutoAudioDucking ?? audioEffects?.enableDucking ?? true;
  const duckedRatio = Math.max(0.05, Math.min(0.6, audioEffects?.duckingLevel ?? 0.25));
  const duckedVolume = Math.max(
    0,
    Math.min(baseVolume, audioEffects?.bgmDuckedVolume ?? baseVolume * duckedRatio),
  );

  const fadeIn =
    totalFrames > 15
      ? interpolate(frame, [0, 15], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
      : 1;
  const fadeOut =
    totalFrames > 20
      ? interpolate(frame, [totalFrames - 20, totalFrames], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
      : 1;
  const edgeEnvelope = fadeIn * fadeOut;

  if (!enableDucking || speechIntervals.length === 0 || baseVolume <= 0) {
    return baseVolume * edgeEnvelope;
  }

  const transitionFrames = 8;
  let targetVolume = baseVolume;

  for (const interval of speechIntervals) {
    let vol = baseVolume;
    if (frame >= interval.startFrame && frame <= interval.endFrame) {
      vol = duckedVolume;
    } else if (
      frame >= interval.startFrame - transitionFrames &&
      frame < interval.startFrame
    ) {
      vol = interpolate(
        frame,
        [interval.startFrame - transitionFrames, interval.startFrame],
        [baseVolume, duckedVolume],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
      );
    } else if (
      frame > interval.endFrame &&
      frame <= interval.endFrame + transitionFrames
    ) {
      vol = interpolate(
        frame,
        [interval.endFrame, interval.endFrame + transitionFrames],
        [duckedVolume, baseVolume],
        { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
      );
    }
    if (vol < targetVolume) {
      targetVolume = vol;
    }
  }

  return targetVolume * edgeEnvelope;
}

export function ShortVideo({
  scenes,
  bgmUrl,
  subtitleStyle = DEFAULT_SUBTITLE_STYLE,
  showSubtitles = true,
  watermark = DEFAULT_WATERMARK_CONFIG,
  videoEffects,
  audioEffects,
  sfxUrls,
  openingHookBanner,
}: ShortVideoProps) {
  const timeline = scenes.reduce<
    Array<{ scene: RemotionScene; from: number; durationInFrames: number }>
  >((acc, scene) => {
    const durationInFrames = Math.max(1, scene.durationInFrames);
    const prev = acc[acc.length - 1];
    const from = prev ? prev.from + prev.durationInFrames : 0;
    acc.push({ scene, from, durationInFrames });
    return acc;
  }, []);

  const totalFrames = Math.max(
    1,
    timeline.reduce((sum, item) => sum + item.durationInFrames, 0),
  );
  const globalTransition: SceneTransitionType =
    videoEffects?.transitionType ?? "zoom-punch";
  const overlapFrames =
    globalTransition === "none"
      ? 0
      : Math.max(8, Math.min(24, videoEffects?.transitionDurationFrames ?? 18));

  const speechIntervals = buildSpeechIntervals(timeline);
  const bgmEnabled = audioEffects?.enableBgm !== false;
  const getDuckedBgmVolume = (frame: number) =>
    computeDuckedBgmVolume(frame, totalFrames, speechIntervals, audioEffects);

  const fallbackOpeningBanner = (scenes[0]?.narration ?? "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 6)
    .join(" ")
    .toUpperCase();
  const effectiveOpeningHook = openingHookBanner?.trim() || fallbackOpeningBanner;

  return (
    <AbsoluteFill className="bg-black">
      {bgmUrl && bgmEnabled ? (
        <Audio src={bgmUrl} loop volume={(f) => getDuckedBgmVolume(f)} />
      ) : null}

      {timeline.map(({ scene, from, durationInFrames }, index) => {
        const nextItem = timeline[index + 1];
        const nextTransition: SceneTransitionType =
          nextItem?.scene.transitionType ?? globalTransition;
        const tailOverlap =
          nextItem && nextTransition !== "none"
            ? Math.min(
                overlapFrames,
                Math.max(8, Math.floor(nextItem.durationInFrames * 0.28)),
                Math.max(0, nextItem.durationInFrames - 1),
              )
            : 0;
        const visualDurationInFrames = durationInFrames + tailOverlap;

        return (
          <Sequence
            key={`${index}-${scene.imageUrl}`}
            from={from}
            durationInFrames={visualDurationInFrames}
            style={{ zIndex: index + 1 }}
          >
            <SceneSlide
              scene={scene}
              sceneIndex={index}
              durationInFrames={durationInFrames}
              visualDurationInFrames={visualDurationInFrames}
              entryOverlapFrames={
                index > 0
                  ? Math.min(
                      overlapFrames,
                      Math.max(8, Math.floor(durationInFrames * 0.28)),
                      Math.max(0, durationInFrames - 1),
                    )
                  : 0
              }
              subtitleStyle={subtitleStyle}
              showSubtitles={showSubtitles}
              videoEffects={videoEffects}
            />
          </Sequence>
        );
      })}

      {audioEffects?.enableAutoSfx !== false
        ? timeline.map(({ scene, from, durationInFrames }, index) => {
          const sfxType = scene.transitionSfx;
          if (!sfxType || sfxType === "none") {
            return null;
          }
          const sfxSrc = sfxUrls?.[sfxType];
          if (!sfxSrc) {
            return null;
          }
          const sfxFrames = Math.min(60, durationInFrames);
          const baseVol = Math.max(
            0,
            Math.min(1, scene.sfxVolume ?? audioEffects?.masterSfxVolume ?? 0.45),
          );
          return (
            <Sequence
              key={`sfx-${index}-${sfxType}`}
              from={from}
              durationInFrames={sfxFrames}
            >
              <Audio
                src={sfxSrc}
                volume={(f) => {
                  if (sfxFrames <= 10) {
                    return baseVol;
                  }
                  const fadeStart = sfxFrames - 10;
                  if (f <= fadeStart) {
                    return baseVol;
                  }
                  return baseVol * Math.max(0, (sfxFrames - f) / 10);
                }}
              />
            </Sequence>
          );
        })
        : null}

      {watermark?.enabled ? <WatermarkOverlay watermark={watermark} /> : null}
      {effectiveOpeningHook || videoEffects?.topBannerText ? (
        <TopHookBanner
          openingHookBanner={effectiveOpeningHook}
          channelBannerText={videoEffects?.topBannerText ?? "🚨 HÓNG BIẾN SÂN CỎ"}
          hasSeriesBadge={Boolean(videoEffects?.topBannerBadge)}
        />
      ) : null}
      {videoEffects?.topBannerBadge ? (
        <SeriesTopBadge label={videoEffects.topBannerBadge} />
      ) : null}
      <ChannelOutroOverlay totalFrames={totalFrames} watermark={watermark} />
      <VideoProgressBar
        timeline={timeline}
        totalFrames={totalFrames}
        subtitleStyle={subtitleStyle}
        videoEffects={videoEffects}
      />
    </AbsoluteFill>
  );
}

function ChannelOutroOverlay({
  totalFrames,
  watermark,
}: {
  totalFrames: number;
  watermark?: WatermarkConfig;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const outroFrames = Math.min(90, Math.max(30, Math.floor(totalFrames * 0.2)));
  const startFrame = Math.max(0, totalFrames - outroFrames);
  if (frame < startFrame) {
    return null;
  }

  const localFrame = frame - startFrame;
  const pop = spring({
    frame: localFrame,
    fps,
    config: { damping: 14, stiffness: 200, mass: 0.7 },
  });
  const opacity = interpolate(localFrame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fontFamily = resolveSubtitleFontFamily("montserrat");
  const handle =
    watermark?.type === "text" && watermark.text.trim()
      ? watermark.text.trim()
      : "@hongbiensanco";

  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 45 }}>
      <div
        style={{
          position: "absolute",
          left: 60,
          right: 60,
          bottom: 165,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 8,
          opacity,
          transform: `translateY(${interpolate(pop, [0, 1], [24, 0])}px) scale(${interpolate(pop, [0, 1], [0.92, 1])})`,
          fontFamily,
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 10,
            backgroundColor: "rgba(10, 14, 24, 0.92)",
            border: "2.5px solid #FFD700",
            borderRadius: 999,
            padding: "10px 26px",
            boxShadow: "0 12px 30px rgba(0, 0, 0, 0.75)",
          }}
        >
          <span
            style={{
              color: "#FFD700",
              fontSize: 26,
              fontWeight: 800,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
            }}
          >
            ⚽ HÓNG BIẾN SÂN CỎ
          </span>
          <span
            style={{
              color: "#E4E4E7",
              fontSize: 22,
              fontWeight: 700,
            }}
          >
            {handle}
          </span>
        </div>
        <div
          style={{
            backgroundColor: "#DC2626",
            border: "2px solid #FFFFFF",
            borderRadius: 999,
            padding: "6px 20px",
            boxShadow: "0 6px 18px rgba(0,0,0,0.65)",
          }}
        >
          <span
            style={{
              color: "#FFFFFF",
              fontSize: 20,
              fontWeight: 800,
              letterSpacing: "0.03em",
              textTransform: "uppercase",
            }}
          >
            🔔 THEO DÕI KÊNH ĐỂ KHÔNG BỎ LỠ TIN NÓNG
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
}

function VideoProgressBar({
  timeline,
  totalFrames,
  subtitleStyle,
  videoEffects,
}: {
  timeline: Array<{ scene: RemotionScene; from: number; durationInFrames: number }>;
  totalFrames: number;
  subtitleStyle: SubtitleStyle;
  videoEffects?: VideoEffectsConfig;
}) {
  const frame = useCurrentFrame();
  const position = subtitleStyle.progressBarPosition ?? "top";
  if (subtitleStyle.showProgressBar === false || position === "hidden") {
    return null;
  }

  const progressPercent = interpolate(
    frame,
    [0, Math.max(1, totalFrames - 1)],
    [0, 100],
    {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    },
  );

  const barColor =
    subtitleStyle.progressBarColor ||
    videoEffects?.progressBarColor ||
    subtitleStyle.highlightColor ||
    "#FFD700";
  const barHeight = Math.max(4, Math.min(24, subtitleStyle.progressBarHeight ?? 10));
  const showTicks = subtitleStyle.showSceneTicks !== false;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        ...(position === "top" ? { top: 0 } : { bottom: 240 }),
        height: barHeight,
        backgroundColor: "rgba(255, 255, 255, 0.22)",
        zIndex: 60,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          width: `${progressPercent}%`,
          height: "100%",
          backgroundColor: barColor,
          boxShadow: `0 0 12px ${barColor}`,
        }}
      />
      {showTicks
        ? timeline.slice(1).map((item, idx) => {
          const leftPct = (item.from / Math.max(1, totalFrames)) * 100;
          return (
            <div
              key={`tick-${idx}-${item.from}`}
              style={{
                position: "absolute",
                top: 0,
                bottom: 0,
                left: `${leftPct}%`,
                width: 3,
                backgroundColor: "rgba(9, 9, 11, 0.72)",
              }}
            />
          );
        })
        : null}
    </div>
  );
}

const OPENING_HOOK_FRAMES = 105; // 3.5 giây đầu ở 30fps

function TopHookBanner({
  openingHookBanner,
  channelBannerText,
  hasSeriesBadge,
}: {
  openingHookBanner?: string;
  channelBannerText: string;
  hasSeriesBadge: boolean;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const fontFamily = resolveSubtitleFontFamily("montserrat");

  const cleanOpening = openingHookBanner?.trim();
  const isOpeningPhase = Boolean(cleanOpening) && frame < OPENING_HOOK_FRAMES;
  const activeText = isOpeningPhase
    ? (cleanOpening as string).toUpperCase()
    : channelBannerText.toUpperCase();

  const pop = spring({
    frame: isOpeningPhase ? frame : frame - OPENING_HOOK_FRAMES,
    fps,
    config: { damping: 14, stiffness: 220, mass: 0.7 },
  });

  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 24 }}>
      <div
        style={{
          position: "absolute",
          top: hasSeriesBadge ? 172 : 96,
          left: 48,
          right: 48,
          display: "flex",
          justifyContent: "center",
          transform: `scale(${0.92 + 0.08 * pop})`,
          opacity: Math.min(1, pop * 1.2),
        }}
      >
        <div
          style={{
            backgroundColor: isOpeningPhase ? "#DC2626" : "rgba(10, 14, 24, 0.86)",
            border: isOpeningPhase ? "3px solid #FFD700" : "2px solid rgba(255, 215, 0, 0.75)",
            borderRadius: 16,
            padding: isOpeningPhase ? "14px 28px" : "10px 22px",
            boxShadow: "0 12px 28px rgba(0, 0, 0, 0.72)",
            maxWidth: 940,
            textAlign: "center",
            fontFamily,
          }}
        >
          <span
            style={{
              color: isOpeningPhase ? "#FFFFFF" : "#FFD700",
              fontSize: isOpeningPhase ? 36 : 26,
              fontWeight: 800,
              letterSpacing: "0.03em",
              lineHeight: 1.2,
              textTransform: "uppercase",
              textShadow: "0 2px 8px rgba(0,0,0,0.8)",
            }}
          >
            {activeText}
          </span>
        </div>
      </div>
    </AbsoluteFill>
  );
}

function SeriesTopBadge({ label }: { label: string }) {
  const fontFamily = resolveSubtitleFontFamily("montserrat");
  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 25 }}>
      <div
        style={{
          position: "absolute",
          top: 86,
          left: 52,
          transform: "rotate(-2deg)",
          backgroundColor: "#FFD700",
          border: "3px solid #05070c",
          borderRadius: 14,
          padding: "10px 22px",
          boxShadow: "0 10px 24px rgba(0, 0, 0, 0.6)",
          fontFamily,
        }}
      >
        <span
          style={{
            color: "#05070c",
            fontSize: 30,
            fontWeight: 800,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            lineHeight: 1,
          }}
        >
          {label}
        </span>
      </div>
    </AbsoluteFill>
  );
}

function WatermarkOverlay({ watermark }: { watermark: WatermarkConfig }) {
  const isTop = watermark.position === "top-left" || watermark.position === "top-right";
  const isLeft = watermark.position === "top-left" || watermark.position === "bottom-left";
  const trimmedText = watermark.text.trim();

  if (watermark.type === "text" && !trimmedText) {
    return null;
  }
  if (watermark.type === "image" && !watermark.imageUrl) {
    return null;
  }

  return (
    <AbsoluteFill style={{ pointerEvents: "none", zIndex: 20 }}>
      <div
        style={{
          position: "absolute",
          ...(isTop ? { top: 96 } : { bottom: 96 }),
          ...(isLeft ? { left: 56 } : { right: 56 }),
          opacity: watermark.opacity,
        }}
      >
        {watermark.type === "image" && watermark.imageUrl ? (
          <Img
            src={watermark.imageUrl}
            style={{
              width: watermark.size,
              height: "auto",
              objectFit: "contain",
            }}
          />
        ) : (
          <span
            style={{
              fontFamily: "Arial, Helvetica, sans-serif",
              fontSize: watermark.size,
              fontWeight: 800,
              color: "#FFFFFF",
              letterSpacing: 0.4,
              textShadow: "0 2px 10px rgba(0, 0, 0, 0.85)",
              whiteSpace: "nowrap",
            }}
          >
            {trimmedText}
          </span>
        )}
      </div>
    </AbsoluteFill>
  );
}

interface CameraTransform {
  scale: number;
  translateX: number;
  translateY: number;
  bgScale: number;
}

function getSceneCameraTransform(
  localFrame: number,
  sceneDuration: number,
  sceneIndex: number,
  scene: RemotionScene,
  videoEffects?: VideoEffectsConfig,
): CameraTransform {
  const safeDuration = Math.max(1, sceneDuration);
  const enableImpactPunch = videoEffects?.enableImpactPunch !== false;

  let mode: SceneMotionType;
  if (scene.motionType && scene.motionType !== "auto-alternate") {
    mode = scene.motionType;
  } else if (enableImpactPunch && (sceneIndex === 0 || scene.transitionSfx === "impact")) {
    mode = "impact-punch";
  } else {
    const preset = videoEffects?.motionPreset ?? "auto-alternate";
    mode =
      preset === "auto-alternate"
        ? sceneIndex % 2 === 0
          ? "zoom-in"
          : "zoom-out"
        : preset;
  }

  if (mode === "none") {
    return {
      scale: 1,
      translateX: 0,
      translateY: 0,
      bgScale: 1.12,
    };
  }

  const progress = interpolate(localFrame, [0, safeDuration], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.out(Easing.quad),
  });
  const bgScale = interpolate(progress, [0, 1], [1.2, 1.14]);

  if (mode === "impact-punch") {
    const punch = spring({
      frame: localFrame,
      fps: VIDEO_FPS,
      config: { damping: 14, stiffness: 190, mass: 0.65 },
    });
    const punchScale = interpolate(punch, [0, 1], [1.18, 1.04]);
    const drift =
      safeDuration > 12
        ? interpolate(localFrame, [12, safeDuration], [0, 0.04], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
          easing: Easing.out(Easing.quad),
        })
        : 0;
    return {
      scale: punchScale + drift,
      translateX: 0,
      translateY: -6 * progress,
      bgScale,
    };
  }

  if (mode === "zoom-out") {
    return {
      scale: 1.13 - 0.12 * progress,
      translateX: -14 + 28 * progress,
      translateY: 0,
      bgScale,
    };
  }

  if (mode === "pan-horizontal") {
    const dir = sceneIndex % 2 === 0 ? 1 : -1;
    return {
      scale: 1.08,
      translateX: dir * (-18 + 36 * progress),
      translateY: 0,
      bgScale,
    };
  }

  return {
    scale: 1.0 + 0.12 * progress,
    translateX: 0,
    translateY: -14 * progress,
    bgScale,
  };
}

function getTransitionWrapperStyle(
  frame: number,
  entryOverlapFrames: number,
  sceneIndex: number,
  transitionType: SceneTransitionType,
): React.CSSProperties {
  if (sceneIndex === 0 || transitionType === "none" || entryOverlapFrames <= 0) {
    return {};
  }
  const t = interpolate(frame, [0, entryOverlapFrames], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
    easing: Easing.inOut(Easing.cubic),
  });

  switch (transitionType) {
    case "crossfade":
      return { opacity: t };
    case "zoom-punch":
      return {
        opacity: t,
        transform: `scale(${interpolate(t, [0, 1], [1.07, 1])})`,
        willChange: "transform, opacity",
      };
    case "slide-left":
      return {
        transform: `translateX(${interpolate(t, [0, 1], [100, 0])}%)`,
        willChange: "transform",
      };
    case "flash-cut": {
      const flash =
        frame < 7
          ? interpolate(frame, [0, 7], [1.65, 1], {
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          })
          : 1;
      return {
        opacity: Math.min(1, t * 2),
        filter: `brightness(${flash})`,
      };
    }
    default:
      return {};
  }
}

function SceneSlide({
  scene,
  sceneIndex,
  durationInFrames,
  visualDurationInFrames,
  entryOverlapFrames,
  subtitleStyle,
  showSubtitles,
  videoEffects,
}: {
  scene: RemotionScene;
  sceneIndex: number;
  durationInFrames: number;
  visualDurationInFrames: number;
  entryOverlapFrames: number;
  subtitleStyle: SubtitleStyle;
  showSubtitles: boolean;
  videoEffects?: VideoEffectsConfig;
}) {
  const frame = useCurrentFrame();

  const camera = getSceneCameraTransform(
    frame,
    visualDurationInFrames,
    sceneIndex,
    scene,
    videoEffects,
  );
  const transitionType: SceneTransitionType =
    scene.transitionType ?? videoEffects?.transitionType ?? "zoom-punch";
  const transitionStyle = getTransitionWrapperStyle(
    frame,
    entryOverlapFrames,
    sceneIndex,
    transitionType,
  );

  const isAudioWindow = frame < durationInFrames;
  const hasSecondaryImage =
    Boolean(scene.secondaryImageUrl) && durationInFrames > 6 * VIDEO_FPS;
  const halfFrame = Math.floor(durationInFrames * 0.5);
  const secondaryOpacity = hasSecondaryImage
    ? interpolate(frame, [halfFrame - 7, halfFrame + 8], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;

  return (
    <AbsoluteFill className="overflow-hidden bg-black" style={transitionStyle}>
      {scene.imageUrl ? (
        scene.imageOrientation !== "vertical" &&
          (scene.imageSource === "article" ||
            scene.imageSource === "upload" ||
            scene.imageSource === "web-search" ||
            scene.imageOrientation === "square" ||
            scene.imageOrientation === "landscape") ? (
          <>
            <Img
              src={scene.imageUrl}
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                transform: `scale(${camera.bgScale})`,
                willChange: "transform",
                filter: "blur(12px) brightness(0.42)",
              }}
            />
            <AbsoluteFill
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                paddingBottom: "14%",
              }}
            >
              <Img
                src={scene.imageUrl}
                style={{
                  width: "92%",
                  height: "auto",
                  maxHeight: "52%",
                  objectFit: "contain",
                  borderRadius: 24,
                  border: "1px solid rgba(255,255,255,0.18)",
                  boxShadow: "0 20px 50px rgba(0,0,0,0.65)",
                  opacity: 1 - secondaryOpacity,
                  transform: `translate3d(${camera.translateX * 0.5}px, ${camera.translateY * 0.5}px, 0) scale(${1 + (camera.scale - 1) * 0.55})`,
                  willChange: "transform, opacity",
                }}
              />
            </AbsoluteFill>
          </>
        ) : (
          <Img
            src={scene.imageUrl}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              opacity: 1 - secondaryOpacity,
              transform: `translate3d(${camera.translateX}px, ${camera.translateY}px, 0) scale(${camera.scale})`,
              willChange: "transform, opacity",
            }}
          />
        )
      ) : null}

      {hasSecondaryImage && scene.secondaryImageUrl && secondaryOpacity > 0 ? (
        <Img
          src={scene.secondaryImageUrl}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            opacity: secondaryOpacity,
            transform: `translate3d(${camera.translateX}px, ${camera.translateY}px, 0) scale(${camera.scale})`,
            willChange: "transform, opacity",
          }}
        />
      ) : null}

      <AbsoluteFill
        style={{
          background:
            "linear-gradient(to top, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.18) 38%, rgba(0,0,0,0.08) 100%)",
        }}
      />

      {scene.audioUrl ? (
        <Sequence from={0} durationInFrames={durationInFrames}>
          <Audio src={scene.audioUrl} volume={1.0} playbackRate={1} />
        </Sequence>
      ) : null}

      {isAudioWindow ? (
        <KaraokeSubtitle
          scene={scene}
          durationInFrames={durationInFrames}
          subtitleStyle={subtitleStyle}
          showSubtitles={showSubtitles}
        />
      ) : null}
    </AbsoluteFill>
  );
}

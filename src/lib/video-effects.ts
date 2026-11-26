import {
  DEFAULT_VIDEO_EFFECTS,
  type SceneMotionType,
  type SceneTransitionType,
  type VideoEffectsConfig,
} from "@/types/video";

export const VIDEO_EFFECTS_STORAGE_KEY = "link2short_video_effects";

export const TRANSITION_OPTIONS: ReadonlyArray<{
  id: SceneTransitionType;
  label: string;
}> = [
  { id: "zoom-punch", label: "Zoom Punch thể thao" },
  { id: "crossfade", label: "Mờ dần êm ái" },
  { id: "slide-left", label: "Trượt ngang bản tin" },
  { id: "flash-cut", label: "Chớp sáng cao trào" },
  { id: "none", label: "Cắt thẳng" },
];

export const MOTION_OPTIONS: ReadonlyArray<{
  id: SceneMotionType;
  label: string;
}> = [
  { id: "auto-alternate", label: "Luân phiên tự động" },
  { id: "zoom-in", label: "Chỉ Zoom-in" },
  { id: "zoom-out", label: "Chỉ Zoom-out" },
  { id: "pan-horizontal", label: "Lia ngang" },
  { id: "none", label: "Đứng yên (Không zoom/lia)" },
];

export const SCENE_MOTION_OVERRIDE_OPTIONS: ReadonlyArray<{
  id: "auto" | SceneMotionType;
  label: string;
}> = [
  { id: "auto", label: "🎬 Tự động" },
  { id: "zoom-in", label: "🔍 Zoom-in" },
  { id: "zoom-out", label: "🔭 Zoom-out" },
  { id: "pan-horizontal", label: "↔️ Lia ngang" },
  { id: "impact-punch", label: "💥 Nhấn Impact" },
  { id: "none", label: "⏹️ Đứng yên" },
];

export function isSceneTransitionType(value: unknown): value is SceneTransitionType {
  return (
    value === "crossfade" ||
    value === "zoom-punch" ||
    value === "slide-left" ||
    value === "flash-cut" ||
    value === "none"
  );
}

export function isSceneMotionType(value: unknown): value is SceneMotionType {
  return (
    value === "auto-alternate" ||
    value === "zoom-in" ||
    value === "zoom-out" ||
    value === "pan-horizontal" ||
    value === "impact-punch" ||
    value === "none"
  );
}

export function normalizeVideoEffects(value: unknown): VideoEffectsConfig {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_VIDEO_EFFECTS };
  }
  const rec = value as Record<string, unknown>;

  const transitionType: SceneTransitionType = isSceneTransitionType(rec.transitionType)
    ? rec.transitionType
    : DEFAULT_VIDEO_EFFECTS.transitionType ?? "zoom-punch";

  const rawDuration = Number(rec.transitionDurationFrames);
  const transitionDurationFrames =
    Number.isFinite(rawDuration) && rawDuration >= 4 && rawDuration <= 24
      ? Math.round(rawDuration)
      : DEFAULT_VIDEO_EFFECTS.transitionDurationFrames ?? 10;

  const motionPreset: SceneMotionType = isSceneMotionType(rec.motionPreset)
    ? rec.motionPreset
    : DEFAULT_VIDEO_EFFECTS.motionPreset ?? "auto-alternate";

  const enableImpactPunch =
    typeof rec.enableImpactPunch === "boolean"
      ? rec.enableImpactPunch
      : DEFAULT_VIDEO_EFFECTS.enableImpactPunch ?? true;

  const topBannerBadge =
    typeof rec.topBannerBadge === "string" && rec.topBannerBadge.trim()
      ? rec.topBannerBadge.trim().slice(0, 40)
      : undefined;

  const topBannerText =
    typeof rec.topBannerText === "string" && rec.topBannerText.trim()
      ? rec.topBannerText.trim().slice(0, 80)
      : undefined;

  const progressBarColor =
    typeof rec.progressBarColor === "string" && rec.progressBarColor.trim()
      ? rec.progressBarColor.trim().slice(0, 20)
      : undefined;

  return {
    ...(topBannerBadge ? { topBannerBadge } : {}),
    ...(topBannerText ? { topBannerText } : {}),
    ...(progressBarColor ? { progressBarColor } : {}),
    transitionType,
    transitionDurationFrames,
    motionPreset,
    enableImpactPunch,
  };
}

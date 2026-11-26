import type {
  ProgressBarPosition,
  SubtitleStyle,
  SubtitleVisualPreset,
} from "@/types/video";

export const VIDEO_FPS = 30;

export const SUBTITLE_FONT_IDS = [
  "montserrat",
  "be-vietnam-pro",
  "lexend",
  "oswald",
] as const;

export const SUBTITLE_PRESET_MODES: ReadonlyArray<{
  id: SubtitleVisualPreset;
  label: string;
}> = [
  { id: "hormozi-bounce", label: "⚡ Hormozi Nảy Chữ" },
  { id: "pill-box", label: "🟨 Hộp Nền Thể Thao" },
  { id: "clean-stroke", label: "✨ Viền Đậm Tối Giản" },
];

export const PROGRESS_BAR_POSITIONS: ReadonlyArray<{
  id: ProgressBarPosition;
  label: string;
}> = [
  { id: "top", label: "Mép trên cùng" },
  { id: "bottom-safe", label: "Dưới vùng an toàn" },
  { id: "hidden", label: "Ẩn" },
];

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyle = {
  enabled: true,
  presetMode: "hormozi-bounce",
  fontId: "montserrat",
  fontFamily: "Montserrat",
  fontSize: 64,
  wordsPerGroup: 6,
  bottomOffset: 380,
  textColor: "#FFFFFF",
  highlightColor: "#FFD700",
  activeScale: 1.18,
  uppercase: true,
  showProgressBar: true,
  progressBarPosition: "top",
  progressBarColor: "#FFD700",
  progressBarHeight: 10,
  showSceneTicks: true,
};

function isHexColor(value: unknown): value is string {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

function isPresetMode(value: unknown): value is SubtitleVisualPreset {
  return (
    value === "hormozi-bounce" ||
    value === "pill-box" ||
    value === "clean-stroke"
  );
}

function isProgressBarPosition(value: unknown): value is ProgressBarPosition {
  return value === "top" || value === "bottom-safe" || value === "hidden";
}

export function normalizeSubtitleStyle(value: unknown): SubtitleStyle {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_SUBTITLE_STYLE };
  }
  const rec = value as Record<string, unknown>;

  const fontId =
    typeof rec.fontId === "string" &&
    SUBTITLE_FONT_IDS.includes(rec.fontId as (typeof SUBTITLE_FONT_IDS)[number])
      ? rec.fontId
      : DEFAULT_SUBTITLE_STYLE.fontId;

  const rawSize = Number(rec.fontSize);
  const fontSize =
    Number.isFinite(rawSize) && rawSize >= 36 && rawSize <= 96
      ? Math.round(rawSize)
      : DEFAULT_SUBTITLE_STYLE.fontSize;

  const highlightColor = isHexColor(rec.highlightColor)
    ? rec.highlightColor
    : DEFAULT_SUBTITLE_STYLE.highlightColor;

  const uppercase =
    typeof rec.uppercase === "boolean"
      ? rec.uppercase
      : DEFAULT_SUBTITLE_STYLE.uppercase;

  const enabled =
    typeof rec.enabled === "boolean"
      ? rec.enabled
      : DEFAULT_SUBTITLE_STYLE.enabled;

  const presetMode = isPresetMode(rec.presetMode)
    ? rec.presetMode
    : DEFAULT_SUBTITLE_STYLE.presetMode;

  const rawWords = Number(rec.wordsPerGroup);
  const wordsPerGroup =
    Number.isFinite(rawWords) && rawWords >= 3 && rawWords <= 8
      ? Math.round(rawWords)
      : DEFAULT_SUBTITLE_STYLE.wordsPerGroup;

  const rawOffset = Number(rec.bottomOffset);
  const bottomOffset =
    Number.isFinite(rawOffset) && rawOffset >= 180 && rawOffset <= 680
      ? Math.round(rawOffset)
      : DEFAULT_SUBTITLE_STYLE.bottomOffset;

  const textColor = isHexColor(rec.textColor)
    ? rec.textColor
    : DEFAULT_SUBTITLE_STYLE.textColor;

  const rawScale = Number(rec.activeScale);
  const activeScale =
    Number.isFinite(rawScale) && rawScale >= 1.0 && rawScale <= 1.4
      ? Number(rawScale.toFixed(2))
      : DEFAULT_SUBTITLE_STYLE.activeScale;

  const showProgressBar =
    typeof rec.showProgressBar === "boolean"
      ? rec.showProgressBar
      : DEFAULT_SUBTITLE_STYLE.showProgressBar;

  const progressBarPosition = isProgressBarPosition(rec.progressBarPosition)
    ? rec.progressBarPosition
    : DEFAULT_SUBTITLE_STYLE.progressBarPosition;

  const progressBarColor = isHexColor(rec.progressBarColor)
    ? rec.progressBarColor
    : highlightColor;

  const rawBarHeight = Number(rec.progressBarHeight);
  const progressBarHeight =
    Number.isFinite(rawBarHeight) && rawBarHeight >= 4 && rawBarHeight <= 24
      ? Math.round(rawBarHeight)
      : DEFAULT_SUBTITLE_STYLE.progressBarHeight;

  const showSceneTicks =
    typeof rec.showSceneTicks === "boolean"
      ? rec.showSceneTicks
      : DEFAULT_SUBTITLE_STYLE.showSceneTicks;

  return {
    enabled,
    presetMode,
    fontId,
    fontFamily:
      typeof rec.fontFamily === "string" && rec.fontFamily.trim()
        ? rec.fontFamily.trim()
        : DEFAULT_SUBTITLE_STYLE.fontFamily,
    fontSize,
    wordsPerGroup,
    bottomOffset,
    textColor,
    highlightColor,
    activeScale,
    uppercase,
    showProgressBar,
    progressBarPosition,
    progressBarColor,
    progressBarHeight,
    showSceneTicks,
  };
}

import { DEFAULT_AUDIO_EFFECTS, type AudioEffectConfig } from "@/types/video";

export type BgmTrackId =
  | "epic-news"
  | "dramatic-beat"
  | "intense-match"
  | "emotional-story";

export interface BgmCatalogEntry {
  id: BgmTrackId;
  label: string;
  description: string;
  fileName: string;
}

export const BGM_CATALOG: readonly BgmCatalogEntry[] = [
  {
    id: "epic-news",
    label: "Bản tin Sân Cỏ Kịch Tính",
    description: "Hợp tin nóng 24h, chuyển nhượng",
    fileName: "epic-news.mp3",
  },
  {
    id: "dramatic-beat",
    label: "Nhịp Đập Bóng Đá Hiện Đại",
    description: "Hợp ngách Cầu thủ Việt kiều & Nhân tố mới",
    fileName: "dramatic-beat.mp3",
  },
  {
    id: "intense-match",
    label: "Cao Trào Đại Chiến",
    description: "Hợp hậu trường drama, tranh cãi VAR",
    fileName: "intense-match.mp3",
  },
  {
    id: "emotional-story",
    label: "Hành Trình & Cảm Xúc",
    description: "Hợp bài chân dung, câu chuyện vượt khó",
    fileName: "emotional-story.mp3",
  },
];

export const AUDIO_EFFECTS_STORAGE_KEY = "link2short_audio_effects";

export const DUCKING_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  value: number;
}> = [
  { id: "light", label: "Nhẹ (35%)", value: 0.35 },
  { id: "standard", label: "Chuẩn bản tin (22% - Khuyên dùng)", value: 0.22 },
  { id: "deep", label: "Sâu (12%)", value: 0.12 },
];

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.max(min, Math.min(max, value));
}

export function normalizeAudioEffects(value: unknown): AudioEffectConfig {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_AUDIO_EFFECTS };
  }
  const rec = value as Record<string, unknown>;

  const enableBgm =
    typeof rec.enableBgm === "boolean"
      ? rec.enableBgm
      : DEFAULT_AUDIO_EFFECTS.enableBgm;

  const rawTrackId =
    typeof rec.bgmTrackId === "string" && rec.bgmTrackId.trim()
      ? rec.bgmTrackId.trim()
      : typeof rec.bgmId === "string" && rec.bgmId.trim()
        ? rec.bgmId.trim()
        : DEFAULT_AUDIO_EFFECTS.bgmTrackId;

  const customBgmUrl =
    typeof rec.customBgmUrl === "string" && rec.customBgmUrl.trim()
      ? rec.customBgmUrl.trim()
      : undefined;

  const bgmTrackId =
    rawTrackId === "custom" && !customBgmUrl
      ? DEFAULT_AUDIO_EFFECTS.bgmTrackId
      : rawTrackId;

  const rawVolume = Number(rec.bgmVolume);
  const bgmVolume = Number.isFinite(rawVolume)
    ? clampNumber(rawVolume, 0, 1)
    : DEFAULT_AUDIO_EFFECTS.bgmVolume;

  const enableDucking =
    typeof rec.enableDucking === "boolean"
      ? rec.enableDucking
      : typeof rec.ducking === "boolean"
        ? rec.ducking
        : DEFAULT_AUDIO_EFFECTS.enableDucking;

  const rawDuckingLevel = Number(rec.duckingLevel);
  const duckingLevel = Number.isFinite(rawDuckingLevel)
    ? clampNumber(rawDuckingLevel, 0.1, 0.6)
    : DEFAULT_AUDIO_EFFECTS.duckingLevel;

  const enableAutoSfx =
    typeof rec.enableAutoSfx === "boolean"
      ? rec.enableAutoSfx
      : DEFAULT_AUDIO_EFFECTS.enableAutoSfx;

  const rawMasterSfx = Number(rec.masterSfxVolume);
  const masterSfxVolume = Number.isFinite(rawMasterSfx)
    ? clampNumber(rawMasterSfx, 0, 1)
    : DEFAULT_AUDIO_EFFECTS.masterSfxVolume;

  return {
    enableBgm,
    bgmTrackId,
    ...(customBgmUrl ? { customBgmUrl } : {}),
    bgmVolume,
    enableDucking,
    duckingLevel,
    enableAutoSfx,
    masterSfxVolume,
  };
}

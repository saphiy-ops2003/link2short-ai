import { DEFAULT_SUBTITLE_STYLE } from "@/lib/subtitle-defaults";
import {
  isPresetVoiceOption,
  saveStoredCustomVoiceId,
} from "@/lib/voice-storage";
import {
  DEFAULT_WATERMARK_CONFIG,
  type BrandPreset,
} from "@/types/video";

export const BRAND_PRESETS_STORAGE_KEY = "link2short_brand_presets";
export const ACTIVE_PRESET_ID_STORAGE_KEY = "link2short_active_preset_id";
export const ACTIVE_PRESET_DATA_STORAGE_KEY = "link2short_active_preset_data";
export const PRESET_CHANGED_EVENT = "link2short:preset-changed";

export const BUILT_IN_PRESETS: BrandPreset[] = [
  {
    id: "preset-tin-nong",
    name: "⚽ Hóng Biến Sân Cỏ — Tin Nóng (Vàng)",
    isBuiltIn: true,
    channelHandle: "@hongbiensanco",
    defaultHashtags: ["#hongbiensanco", "#bongdavietnam", "#tinthethao"],
    voiceId: "minh-khoa",
    subtitleStyle: {
      ...DEFAULT_SUBTITLE_STYLE,
      fontId: "montserrat",
      highlightColor: "#FFD700",
      uppercase: true,
    },
    watermark: {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      type: "text",
      text: "@hongbiensanco",
      position: "top-right",
      opacity: 0.75,
    },
    audioEffects: {
      enableBgm: true,
      bgmTrackId: "epic-news",
      bgmVolume: 0.35,
      enableDucking: true,
      duckingLevel: 0.22,
      enableAutoSfx: true,
      masterSfxVolume: 0.45,
    },
    videoEffects: {
      topBannerText: "🚨 HÓNG BIẾN SÂN CỎ",
      topBannerBadge: "NÓNG 24H",
      progressBarColor: "#FFD700",
      transitionType: "zoom-punch",
      transitionDurationFrames: 10,
      motionPreset: "auto-alternate",
      enableImpactPunch: true,
    },
    updatedAt: 1,
  },
  {
    id: "preset-viet-kieu",
    name: "💎 Ngách Việt Kiều & Sao Trẻ (Xanh Lá)",
    isBuiltIn: true,
    channelHandle: "@hongbiensanco",
    defaultHashtags: ["#hongbiensanco", "#vietkieu", "#bongdavietnam"],
    voiceId: "ngoc-anh",
    subtitleStyle: {
      ...DEFAULT_SUBTITLE_STYLE,
      fontId: "be-vietnam-pro",
      highlightColor: "#22C55E",
      uppercase: true,
    },
    watermark: {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      type: "text",
      text: "@hongbiensanco",
      position: "top-right",
      opacity: 0.75,
    },
    audioEffects: {
      enableBgm: true,
      bgmTrackId: "dramatic-beat",
      bgmVolume: 0.35,
      enableDucking: true,
      duckingLevel: 0.22,
      enableAutoSfx: true,
      masterSfxVolume: 0.45,
    },
    videoEffects: {
      topBannerText: "🇻🇳 SAO VIỆT KIỀU & NHÂN TỐ MỚI",
      topBannerBadge: "TÀI NĂNG TRẺ",
      progressBarColor: "#22C55E",
      transitionType: "crossfade",
      transitionDurationFrames: 10,
      motionPreset: "auto-alternate",
      enableImpactPunch: true,
    },
    updatedAt: 2,
  },
  {
    id: "preset-drama",
    name: "🔥 Hậu Trường & Drama Sân Cỏ (Đỏ Cam)",
    isBuiltIn: true,
    channelHandle: "@hongbiensanco",
    defaultHashtags: ["#hongbiensanco", "#hautruong", "#bongda"],
    voiceId: "minh-khoa",
    subtitleStyle: {
      ...DEFAULT_SUBTITLE_STYLE,
      fontId: "montserrat",
      highlightColor: "#FFD700",
      uppercase: true,
    },
    watermark: {
      ...DEFAULT_WATERMARK_CONFIG,
      enabled: true,
      type: "text",
      text: "@hongbiensanco",
      position: "top-right",
      opacity: 0.75,
    },
    audioEffects: {
      enableBgm: true,
      bgmTrackId: "intense-match",
      bgmVolume: 0.38,
      enableDucking: true,
      duckingLevel: 0.22,
      enableAutoSfx: true,
      masterSfxVolume: 0.45,
    },
    videoEffects: {
      topBannerText: "🔥 THÂM CUNG BÍ SỬ SÂN CỎ",
      topBannerBadge: "ĐỘC QUYỀN",
      progressBarColor: "#EF4444",
      transitionType: "flash-cut",
      transitionDurationFrames: 10,
      motionPreset: "auto-alternate",
      enableImpactPunch: true,
    },
    updatedAt: 3,
  },
];

export function readCustomPresets(): BrandPreset[] {
  if (typeof window === "undefined") {
    return [];
  }
  try {
    const raw = window.localStorage.getItem(BRAND_PRESETS_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(isValidPreset).map((item) => ({ ...item, isBuiltIn: false }));
  } catch {
    return [];
  }
}

export function getAllBrandPresets(): BrandPreset[] {
  return [...BUILT_IN_PRESETS, ...readCustomPresets()];
}

export function getActiveBrandPreset(): BrandPreset {
  if (typeof window === "undefined") {
    return BUILT_IN_PRESETS[0];
  }
  const all = getAllBrandPresets();
  try {
    const activeId = window.localStorage.getItem(ACTIVE_PRESET_ID_STORAGE_KEY);
    if (activeId) {
      const found = all.find((p) => p.id === activeId);
      if (found) {
        return found;
      }
    }
  } catch {
    // ignore storage errors
  }
  return all[0];
}

export function applyBrandPreset(preset: BrandPreset): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(ACTIVE_PRESET_ID_STORAGE_KEY, preset.id);
    window.localStorage.setItem(
      "link2short_subtitle_style",
      JSON.stringify(preset.subtitleStyle),
    );
    window.localStorage.setItem(
      "link2short_watermark_config",
      JSON.stringify(preset.watermark),
    );
    window.localStorage.setItem(
      "link2short_audio_effects",
      JSON.stringify(preset.audioEffects),
    );
    window.localStorage.setItem(
      "link2short_video_effects",
      JSON.stringify(preset.videoEffects),
    );
    window.localStorage.setItem(
      ACTIVE_PRESET_DATA_STORAGE_KEY,
      JSON.stringify(preset),
    );
    if (preset.voiceId && !isPresetVoiceOption(preset.voiceId)) {
      saveStoredCustomVoiceId(preset.voiceId);
    }
    window.dispatchEvent(new Event(PRESET_CHANGED_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function saveNewBrandPreset(
  input: Omit<BrandPreset, "id" | "updatedAt" | "isBuiltIn">,
): BrandPreset {
  const newPreset: BrandPreset = {
    ...input,
    id: `custom-${Date.now()}`,
    isBuiltIn: false,
    updatedAt: Date.now(),
  };
  const next = [...readCustomPresets(), newPreset];
  writeCustomPresets(next);
  applyBrandPreset(newPreset);
  return newPreset;
}

export function updateCustomBrandPreset(preset: BrandPreset): BrandPreset {
  if (preset.isBuiltIn) {
    return preset;
  }
  const updated: BrandPreset = {
    ...preset,
    isBuiltIn: false,
    updatedAt: Date.now(),
  };
  const custom = readCustomPresets();
  const idx = custom.findIndex((item) => item.id === updated.id);
  const next =
    idx >= 0 ? custom.map((item) => (item.id === updated.id ? updated : item)) : [...custom, updated];
  writeCustomPresets(next);
  applyBrandPreset(updated);
  return updated;
}

export function deleteCustomBrandPreset(id: string): void {
  const next = readCustomPresets().filter((item) => item.id !== id);
  writeCustomPresets(next);
  if (typeof window !== "undefined") {
    const activeId = window.localStorage.getItem(ACTIVE_PRESET_ID_STORAGE_KEY);
    if (activeId === id) {
      applyBrandPreset(BUILT_IN_PRESETS[0]);
    } else {
      window.dispatchEvent(new Event(PRESET_CHANGED_EVENT));
    }
  }
}

export function exportBrandPresetsJson(): string {
  return JSON.stringify(readCustomPresets(), null, 2);
}

export function importBrandPresetsJson(rawJson: string): BrandPreset[] {
  const parsed = JSON.parse(rawJson) as unknown;
  const list = Array.isArray(parsed) ? parsed : [parsed];
  const valid = list.filter(isValidPreset).map((item) => ({
    ...item,
    id: item.id.startsWith("custom-") ? item.id : `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    isBuiltIn: false,
    updatedAt: Date.now(),
  }));

  if (valid.length === 0) {
    throw new Error("File JSON không chứa Preset hợp lệ.");
  }

  const existing = readCustomPresets();
  const byId = new Map(existing.map((item) => [item.id, item]));
  for (const item of valid) {
    byId.set(item.id, item);
  }
  const merged = Array.from(byId.values());
  writeCustomPresets(merged);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(PRESET_CHANGED_EVENT));
  }
  return valid;
}

function writeCustomPresets(presets: BrandPreset[]): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(BRAND_PRESETS_STORAGE_KEY, JSON.stringify(presets));
  } catch {
    // ignore storage errors
  }
}

function isValidPreset(value: unknown): value is BrandPreset {
  if (!value || typeof value !== "object") {
    return false;
  }
  const rec = value as Record<string, unknown>;
  return (
    typeof rec.id === "string" &&
    typeof rec.name === "string" &&
    typeof rec.channelHandle === "string" &&
    Array.isArray(rec.defaultHashtags) &&
    Boolean(rec.subtitleStyle && typeof rec.subtitleStyle === "object") &&
    Boolean(rec.watermark && typeof rec.watermark === "object")
  );
}

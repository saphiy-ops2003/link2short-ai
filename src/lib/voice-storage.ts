import { VOICE_OPTIONS } from "@/lib/options";
import type { TtsProvider, VoiceId } from "@/types/video";

export const CUSTOM_VOICE_ID_STORAGE_KEY = "link2short_custom_voice_id";
export const TTS_PROVIDER_STORAGE_KEY = "link2short_tts_provider";
export const VOICE_SPEED_STORAGE_KEY = "link2short_voice_speed";

export const DEFAULT_VOICE_IDS: Record<VoiceId, string> = {
  "ngoc-anh": "21m00Tcm4TlvDq8ikWAM",
  "minh-khoa": "pNInz6obpgDQGcFmaJgB",
  "lan-chi": "EXAVITQu4vr4xnSDxMaL",
  "hoang-long": "VR6AewL8K1eOOjdqN1nP",
};

export function isPresetVoiceOption(value: string): value is VoiceId {
  return VOICE_OPTIONS.some((option) => option.id === value);
}

export function readStoredCustomVoiceId(): string {
  if (typeof window === "undefined") {
    return "";
  }
  try {
    return (window.localStorage.getItem(CUSTOM_VOICE_ID_STORAGE_KEY) ?? "").trim();
  } catch {
    return "";
  }
}

export function saveStoredCustomVoiceId(voiceId: string): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    const trimmed = voiceId.trim();
    if (trimmed) {
      window.localStorage.setItem(CUSTOM_VOICE_ID_STORAGE_KEY, trimmed);
    } else {
      window.localStorage.removeItem(CUSTOM_VOICE_ID_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function readStoredTtsProvider(): TtsProvider {
  if (typeof window === "undefined") {
    return "f5-tts";
  }
  try {
    const raw = window.localStorage.getItem(TTS_PROVIDER_STORAGE_KEY);
    if (raw === "elevenlabs" || raw === "f5-tts") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "f5-tts";
}

export function saveStoredTtsProvider(provider: TtsProvider): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(TTS_PROVIDER_STORAGE_KEY, provider);
  } catch {
    // ignore storage errors
  }
}

export function clampVoiceSpeed(value: number): number {
  if (!Number.isFinite(value)) {
    return 1.0;
  }
  return Math.max(0.92, Math.min(1.05, Number(value.toFixed(2))));
}

export function readStoredVoiceSpeed(): number {
  if (typeof window === "undefined") {
    return 1.0;
  }
  try {
    const raw = window.localStorage.getItem(VOICE_SPEED_STORAGE_KEY);
    if (!raw) {
      return 1.0;
    }
    return clampVoiceSpeed(Number(raw));
  } catch {
    return 1.0;
  }
}

export function saveStoredVoiceSpeed(speed: number): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(VOICE_SPEED_STORAGE_KEY, String(clampVoiceSpeed(speed)));
  } catch {
    // ignore storage errors
  }
}

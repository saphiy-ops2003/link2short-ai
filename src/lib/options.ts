import type { VideoDuration, VideoStyle, VoiceId } from "@/types/video";

export interface DurationOption {
  value: VideoDuration;
  label: string;
  hint: string;
}

export interface StyleOption {
  id: VideoStyle;
  label: string;
  description: string;
}

export interface VoiceOption {
  id: VoiceId;
  label: string;
  description: string;
}

export const DURATION_OPTIONS: readonly DurationOption[] = [
  { value: 30, label: "30 giây", hint: "6 cảnh, hook 3 giây rồi đi thẳng ý" },
  { value: 60, label: "60 giây", hint: "8–10 cảnh, có bối cảnh và kết" },
];

export const STYLE_OPTIONS: readonly StyleOption[] = [
  {
    id: "news-flash",
    label: "Tin tức nhanh",
    description: "Nhịp ngắn, câu chắc, ưu tiên sự kiện",
  },
  {
    id: "cinematic",
    label: "Kể chuyện điện ảnh",
    description: "Dẫn dắt như một thước phim ngắn",
  },
  {
    id: "illustration-3d",
    label: "3D minh họa",
    description: "Hình khối rõ, dễ nhìn trên màn dọc",
  },
  {
    id: "psychology",
    label: "Tâm lý học",
    description: "Giọng điềm, tập trung vào cảm xúc và hành vi",
  },
];

export const VOICE_OPTIONS: readonly VoiceOption[] = [
  {
    id: "ngoc-anh",
    label: "Ngọc Anh",
    description: "Nữ miền Bắc, rõ và trung tính",
  },
  {
    id: "minh-khoa",
    label: "Minh Khoa",
    description: "Nam miền Bắc, dứt khoát",
  },
  {
    id: "lan-chi",
    label: "Lan Chi",
    description: "Nữ miền Nam, ấm và gần",
  },
  {
    id: "hoang-long",
    label: "Hoàng Long",
    description: "Nam trầm, nhịp chậm",
  },
];

export function styleLabel(style: VideoStyle): string {
  return STYLE_OPTIONS.find((option) => option.id === style)?.label ?? style;
}

export function voiceLabel(voice: VoiceId): string {
  const match = VOICE_OPTIONS.find((option) => option.id === voice);
  return match ? `${match.label} · ${match.description}` : voice;
}

import { Type, type Schema } from "@google/genai";
import type { HookAngle, HookOption } from "@/types/video";

export const HOOK_ANGLE_LABELS: Record<HookAngle, string> = {
  curiosity: "Gợi tò mò",
  "shock-stat": "Con số gây sốc",
  controversy: "Tranh cãi / Lật kèo",
  "story-twist": "Hậu trường bí mật",
};

export const HOOK_OPTION_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: [
    "angle",
    "angleLabel",
    "spokenHook",
    "visualBannerText",
    "coverHeadline",
    "hookScore",
  ],
  properties: {
    angle: {
      type: Type.STRING,
      enum: ["curiosity", "shock-stat", "controversy", "story-twist"],
    },
    angleLabel: { type: Type.STRING },
    spokenHook: {
      type: Type.STRING,
      description:
        "Câu thoại mở đầu Cảnh 1 dài 12-18 từ tiếng Việt, đọc gọn trong 3-4 giây, không sáo rỗng.",
    },
    visualBannerText: {
      type: Type.STRING,
      description: "Chữ hiển thị trên video 3 giây đầu (4-7 từ IN HOA).",
    },
    coverHeadline: {
      type: Type.STRING,
      description:
        "Tiêu đề gợi ý đồng bộ cho ảnh bìa Cover (4-7 từ IN HOA, kích thích tò mò bằng câu hỏi ?, nghịch lý hoặc dấu ...).",
    },
    hookScore: {
      type: Type.INTEGER,
      minimum: 1,
      maximum: 100,
    },
  },
};

export const HOOK_RULES_PROMPT = [
  "Quy tắc viết 4 phương án Hook 3 giây đầu (hookOptions):",
  "- Tạo đúng 4 phương án theo 4 góc khác nhau: curiosity (Gợi tò mò), shock-stat (Con số gây sốc), controversy (Tranh cãi / Lật kèo), story-twist (Hậu trường bí mật).",
  "- CẤM TUYỆT ĐỐI mở đầu sáo rỗng như 'Chào mừng anh em...', 'Hôm nay...', 'Mới đây...', 'Hãy cùng điểm qua...'.",
  "- Đi thẳng vào xung đột, con số chênh lệch, quyết định bất ngờ hoặc chi tiết hậu trường đắt giá nhất ngay từ 3 từ đầu tiên.",
  "- spokenHook phải dài 12 đến 18 từ tiếng Việt để đọc gọn trong 3-4 giây.",
  "- visualBannerText dài 4 đến 7 từ IN HOA, bổ trợ trực tiếp cho spokenHook (tóm gọn cú sốc/câu hỏi để người lướt tắt tiếng phải dừng lại xem).",
  "- coverHeadline dài 4 đến 7 từ IN HOA nổi bật cho ảnh bìa Cover, ưu tiên kiểu khơi gợi tò mò (dùng 'VÌ SAO...?', 'SỰ THẬT...', con số đối lập) khiến người lướt muốn bấm xem ngay.",
  "- hookScore từ 1 đến 100 đánh giá sức hút thực tế.",
].join("\n");

export function normalizeHookOptions(
  rawHooks: unknown,
  fallbackNarration: string,
): HookOption[] {
  const validAngles: HookAngle[] = [
    "curiosity",
    "shock-stat",
    "controversy",
    "story-twist",
  ];
  const parsed: HookOption[] = [];

  if (Array.isArray(rawHooks)) {
    for (let i = 0; i < rawHooks.length; i += 1) {
      const item = rawHooks[i];
      if (!item || typeof item !== "object") {
        continue;
      }
      const rec = item as Record<string, unknown>;
      const rawAngle = typeof rec.angle === "string" ? rec.angle.trim() : "";
      const angle: HookAngle = validAngles.includes(rawAngle as HookAngle)
        ? (rawAngle as HookAngle)
        : validAngles[parsed.length % validAngles.length];

      const spokenHook =
        typeof rec.spokenHook === "string" ? rec.spokenHook.trim() : "";
      const visualBannerText =
        typeof rec.visualBannerText === "string"
          ? rec.visualBannerText.trim().toUpperCase()
          : "";
      const coverHeadline =
        typeof rec.coverHeadline === "string" ? rec.coverHeadline.trim() : "";
      const rawScore = Number(rec.hookScore);
      const hookScore = Number.isFinite(rawScore)
        ? Math.max(1, Math.min(100, Math.round(rawScore)))
        : 86 - parsed.length * 3;

      if (!spokenHook) {
        continue;
      }

      parsed.push({
        id: `hook-${angle}-${i + 1}`,
        angle,
        angleLabel:
          typeof rec.angleLabel === "string" && rec.angleLabel.trim()
            ? rec.angleLabel.trim()
            : HOOK_ANGLE_LABELS[angle],
        spokenHook,
        visualBannerText:
          visualBannerText || deriveBannerFromText(spokenHook),
        coverHeadline: coverHeadline || deriveCoverFromText(spokenHook),
        hookScore,
      });
    }
  }

  if (parsed.length === 0) {
    return buildFallbackHooks(fallbackNarration);
  }

  return parsed.sort((a, b) => b.hookScore - a.hookScore).slice(0, 4);
}

export function buildFallbackHooks(baseNarration: string): HookOption[] {
  const clean =
    baseNarration.trim() ||
    "Chấn động sân cỏ hôm nay, quyết định bất ngờ khiến hàng triệu người hâm mộ sửng sốt!";
  const shortBanner = deriveBannerFromText(clean);
  const shortCover = deriveCoverFromText(clean);

  return [
    {
      id: "hook-curiosity-1",
      angle: "curiosity",
      angleLabel: HOOK_ANGLE_LABELS.curiosity,
      spokenHook: clean,
      visualBannerText: shortBanner,
      coverHeadline: shortCover,
      hookScore: 92,
    },
    {
      id: "hook-shock-stat-2",
      angle: "shock-stat",
      angleLabel: HOOK_ANGLE_LABELS["shock-stat"],
      spokenHook: `Con số gây choáng đằng sau diễn biến nóng bỏng: ${clean}`,
      visualBannerText: "CON SỐ GÂY CHOÁNG HÔM NAY",
      coverHeadline: shortCover,
      hookScore: 88,
    },
    {
      id: "hook-controversy-3",
      angle: "controversy",
      angleLabel: HOOK_ANGLE_LABELS.controversy,
      spokenHook: `Tranh cãi bùng nổ khắp sân cỏ khi sự thật bất ngờ này được hé lộ: ${clean}`,
      visualBannerText: "TRANH CÃI BÙNG NỔ SÂN CỎ",
      coverHeadline: shortCover,
      hookScore: 85,
    },
    {
      id: "hook-story-twist-4",
      angle: "story-twist",
      angleLabel: HOOK_ANGLE_LABELS["story-twist"],
      spokenHook: `Ít ai ngờ phía sau câu chuyện này lại có cú bẻ lái kịch tính đến vậy: ${clean}`,
      visualBannerText: "CÚ BẺ LÁI HẬU TRƯỜNG",
      coverHeadline: shortCover,
      hookScore: 82,
    },
  ];
}

function deriveBannerFromText(text: string): string {
  const words = text
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (words.slice(0, 6).join(" ") || "BIẾN CĂNG SÂN CỎ").toUpperCase();
}

function deriveCoverFromText(text: string): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.slice(0, 8).join(" ");
}

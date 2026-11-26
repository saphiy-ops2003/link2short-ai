import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  isGeminiApiKeyError,
  resolveGeminiModels,
  supportsThinkingBudgetZero,
} from "@/lib/gemini-client";
import type { FactCheckWarning, Scene, SceneOverlayCard } from "@/types/video";

export interface FactCheckInput {
  scenes: Scene[];
  sourceCorpus: string;
}

export interface AutoCorrectFactCheckInput {
  scenes: Scene[];
  warnings: FactCheckWarning[];
  sourceCorpus: string;
  verifiedFacts: string[];
}

export interface AutoCorrectFactCheckResult {
  scenes: Scene[];
  warnings: FactCheckWarning[];
  autoCorrectedScenesCount: number;
}

const YEAR_REGEX = /\b(199\d|20[0-2]\d)\b/g;
const HEIGHT_REGEX = /\b([12]m\d{2}|[12][.,]\d{2}\s*m|(?:1[6-9]\d|20\d)\s*cm)\b/gi;
const AGE_REGEX = /\b(1[6-9]|[23]\d|4[0-5])\s+tuổi\b/gi;
const SCORE_OR_MINUTE_REGEX = /\b(\d{1,2}\s*[-–—]\s*\d{1,2}|(?:90|45)\+\d{1,2})\b/g;
const STAT_REGEX =
  /\b(\d+(?:[.,]\d+)?\s*(?:bàn thắng|bàn|kiến tạo|trận|triệu|tỷ|năm|%))\b/gi;

function normalizeText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function buildSearchVariants(rawValue: string): string[] {
  const norm = normalizeText(rawValue);
  const variants = new Set<string>([
    norm,
    norm.replace(/\s*-\s*/g, "-"),
    norm.replace(/\s+/g, ""),
  ]);

  // Chuẩn hóa chiều cao: 1m85 <-> 1.85m <-> 1,85m <-> 185cm
  const mCompact = norm.match(/^([12])m(\d{2})$/);
  const mDot = norm.match(/^([12])[.,](\d{2})\s*m$/);
  const cmMatch = norm.match(/^(1[6-9]\d|20\d)\s*cm$/);

  let cmNum: string | null = null;
  if (mCompact) {
    cmNum = `${mCompact[1]}${mCompact[2]}`;
  } else if (mDot) {
    cmNum = `${mDot[1]}${mDot[2]}`;
  } else if (cmMatch) {
    cmNum = cmMatch[1];
  }

  if (cmNum && cmNum.length === 3) {
    const meters = cmNum[0];
    const rest = cmNum.slice(1);
    variants.add(`${meters}m${rest}`);
    variants.add(`${meters}.${rest}m`);
    variants.add(`${meters}.${rest} m`);
    variants.add(`${meters},${rest}m`);
    variants.add(`${meters},${rest} m`);
    variants.add(`${cmNum}cm`);
    variants.add(`${cmNum} cm`);
  }

  // Chuẩn hóa dấu thập phân "," và "."
  variants.add(norm.replace(/,/g, "."));
  variants.add(norm.replace(/\./g, ","));

  return Array.from(variants).filter(Boolean);
}

function extractCandidatesFromText(
  text: string,
): Array<{ value: string; snippet: string }> {
  const found: Array<{ value: string; snippet: string }> = [];
  const patterns = [
    YEAR_REGEX,
    HEIGHT_REGEX,
    AGE_REGEX,
    SCORE_OR_MINUTE_REGEX,
    STAT_REGEX,
  ];

  for (const pattern of patterns) {
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(text)) !== null) {
      const value = match[0].trim();
      const start = Math.max(0, match.index - 24);
      const end = Math.min(text.length, match.index + value.length + 24);
      const snippet = text.slice(start, end).replace(/\s+/g, " ").trim();
      found.push({ value, snippet });
    }
  }

  return found;
}

/**
 * Lớp kiểm chứng số liệu chống ảo giác AI (chạy < 50ms, không gọi API ngoài).
 */
export function runFactCheckGuard({
  scenes,
  sourceCorpus,
}: FactCheckInput): FactCheckWarning[] {
  const normalizedCorpus = normalizeText(sourceCorpus);
  const compactCorpus = normalizedCorpus.replace(/\s+/g, "");
  if (!normalizedCorpus) {
    return [];
  }

  const warnings: FactCheckWarning[] = [];
  const seen = new Set<string>();

  for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex += 1) {
    const scene = scenes[sceneIndex];
    const overlayText = [
      scene.overlayCard?.label,
      scene.overlayCard?.value,
      scene.overlayCard?.headline,
      scene.overlayCard?.subline,
    ]
      .filter(Boolean)
      .join(" ");

    const combinedSceneText = [scene.narration, overlayText]
      .filter(Boolean)
      .join(" | ");

    const candidates = extractCandidatesFromText(combinedSceneText);
    for (const candidate of candidates) {
      const dedupeKey = `${scene.id}::${normalizeText(candidate.value)}`;
      if (seen.has(dedupeKey)) {
        continue;
      }

      const variants = buildSearchVariants(candidate.value);
      const matched = variants.some(
        (variant) =>
          normalizedCorpus.includes(variant) ||
          compactCorpus.includes(variant.replace(/\s+/g, "")),
      );

      if (!matched) {
        seen.add(dedupeKey);
        warnings.push({
          sceneId: scene.id,
          sceneIndex,
          flaggedValue: candidate.value,
          contextSnippet: candidate.snippet,
          reason:
            "Không tìm thấy số liệu này trong bài báo gốc và các nguồn đối chiếu",
        });
      }
    }
  }

  return warnings;
}

const AUTO_CORRECT_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["corrections"],
  properties: {
    corrections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: ["sceneId", "narration"],
        properties: {
          sceneId: { type: Type.STRING },
          narration: { type: Type.STRING },
          overlayCard: {
            type: Type.OBJECT,
            nullable: true,
            properties: {
              label: { type: Type.STRING },
              value: { type: Type.STRING },
            },
          },
        },
      },
    },
  },
};

/**
 * Vòng lặp tự sửa lỗi số liệu (tối đa 1 vòng gọi Gemini) trước khi tạo giọng đọc.
 */
export async function autoCorrectFactCheckWarnings({
  scenes,
  warnings,
  sourceCorpus,
  verifiedFacts,
}: AutoCorrectFactCheckInput): Promise<AutoCorrectFactCheckResult> {
  if (warnings.length === 0) {
    return { scenes, warnings, autoCorrectedScenesCount: 0 };
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return { scenes, warnings, autoCorrectedScenesCount: 0 };
  }

  const warningsByScene = new Map<string, FactCheckWarning[]>();
  for (const warning of warnings) {
    const existing = warningsByScene.get(warning.sceneId) ?? [];
    existing.push(warning);
    warningsByScene.set(warning.sceneId, existing);
  }

  const flaggedPayload = scenes
    .filter((scene) => warningsByScene.has(scene.id))
    .map((scene) => ({
      sceneId: scene.id,
      narration: scene.narration,
      overlayCard: scene.overlayCard ?? null,
      flaggedValues: (warningsByScene.get(scene.id) ?? []).map((w) => w.flaggedValue),
    }));

  if (flaggedPayload.length === 0) {
    return { scenes, warnings, autoCorrectedScenesCount: 0 };
  }

  try {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const { models: geminiModels, keyInvalid } = await resolveGeminiModels(
      ai,
      geminiKey,
      "balanced",
    );
    if (keyInvalid || geminiModels.length === 0) {
      return { scenes, warnings, autoCorrectedScenesCount: 0 };
    }

    let raw = "";
    for (const model of geminiModels) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: JSON.stringify({
            verifiedFacts,
            sourceExcerpt: sourceCorpus.slice(0, 7000),
            flaggedScenes: flaggedPayload,
          }),
          config: {
            systemInstruction:
              "Chỉ viết lại narration và overlayCard của các cảnh bị đánh dấu dưới đây để loại bỏ hoặc thay thế chính xác các con số/năm sinh/tỷ số chưa có trong nguồn (flaggedValues) bằng thông tin đã được xác thực trong verifiedFacts và sourceExcerpt. Giữ nguyên mạch truyện tự nhiên, độ dài 10–17 từ/cảnh và tuyệt đối không bịa thêm số liệu mới.",
            temperature: 0.2,
            maxOutputTokens: 2048,
            ...(supportsThinkingBudgetZero(model)
              ? { thinkingConfig: { thinkingBudget: 0 } }
              : {}),
            responseMimeType: "application/json",
            responseSchema: AUTO_CORRECT_SCHEMA,
            abortSignal: AbortSignal.timeout(10_000),
          },
        });
        raw = response.text?.trim() ?? "";
        if (raw) break;
      } catch (err) {
        if (isGeminiApiKeyError(err)) {
          return { scenes, warnings, autoCorrectedScenesCount: 0 };
        }
      }
    }

    if (!raw) {
      return { scenes, warnings, autoCorrectedScenesCount: 0 };
    }

    const parsed = JSON.parse(raw) as {
      corrections?: Array<{
        sceneId?: string;
        narration?: string;
        overlayCard?: { label?: string; value?: string } | null;
      }>;
    };

    const correctionMap = new Map<
      string,
      { narration: string; overlayCard?: SceneOverlayCard | null }
    >();

    for (const row of parsed.corrections ?? []) {
      const id = typeof row.sceneId === "string" ? row.sceneId : "";
      const narration = typeof row.narration === "string" ? row.narration.trim() : "";
      if (!id || !narration) {
        continue;
      }
      let nextOverlay: SceneOverlayCard | null | undefined;
      if (row.overlayCard && typeof row.overlayCard === "object") {
        const label =
          typeof row.overlayCard.label === "string" ? row.overlayCard.label.trim() : "";
        const value =
          typeof row.overlayCard.value === "string" ? row.overlayCard.value.trim() : "";
        nextOverlay = label && value ? { label, value } : null;
      } else if (row.overlayCard === null) {
        nextOverlay = null;
      }
      correctionMap.set(id, { narration, overlayCard: nextOverlay });
    }

    if (correctionMap.size === 0) {
      return { scenes, warnings, autoCorrectedScenesCount: 0 };
    }

    let correctedCount = 0;
    const updatedScenes = scenes.map((scene) => {
      const fix = correctionMap.get(scene.id);
      if (!fix) {
        return scene;
      }
      correctedCount += 1;
      return {
        ...scene,
        narration: fix.narration,
        ...(fix.overlayCard !== undefined ? { overlayCard: fix.overlayCard } : {}),
      };
    });

    const remainingWarnings = runFactCheckGuard({
      scenes: updatedScenes,
      sourceCorpus,
    });

    return {
      scenes: updatedScenes,
      warnings: remainingWarnings,
      autoCorrectedScenesCount: correctedCount,
    };
  } catch (err) {
    console.warn(
      "[fact-check-guard] autoCorrect failed:",
      err instanceof Error ? err.message.slice(0, 120) : "",
    );
    return { scenes, warnings, autoCorrectedScenesCount: 0 };
  }
}

import { GoogleGenAI, Type, type Schema } from "@google/genai";
import { AnalyzeError, readArticle } from "@/lib/analyze-article";
import {
  isGeminiApiKeyError,
  resolveGeminiModels,
  supportsThinkingBudgetZero,
} from "@/lib/gemini-client";
import { parseArticleUrl } from "@/lib/mock-storyboard";
import type {
  DurationEstimateResult,
  DurationOption,
  SeriesPartPlan,
  SeriesProposal,
} from "@/types/video";

export const maxDuration = 45;

const SERIES_PART_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["partNumber", "title", "focusSummary", "durationSec", "transitionHook"],
  properties: {
    partNumber: { type: Type.INTEGER },
    title: { type: Type.STRING },
    focusSummary: { type: Type.STRING },
    durationSec: { type: Type.INTEGER, minimum: 50, maximum: 80 },
    transitionHook: { type: Type.STRING },
  },
};

const ESTIMATE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["richnessLevel", "analysisNote", "options"],
  properties: {
    richnessLevel: {
      type: Type.STRING,
      enum: ["tin-nhanh", "tieu-chuan", "chuyen-sau"],
    },
    analysisNote: {
      type: Type.STRING,
      description:
        "Nhận xét ngắn gọn 1 câu tiếng Việt về độ dài, mật độ thông tin bài báo và gợi ý thời lượng.",
    },
    options: {
      type: Type.ARRAY,
      minItems: "3",
      maxItems: "3",
      items: {
        type: Type.OBJECT,
        required: ["id", "label", "seconds", "description", "recommended"],
        properties: {
          id: { type: Type.STRING, enum: ["short", "standard", "deep"] },
          label: { type: Type.STRING },
          seconds: { type: Type.INTEGER, minimum: 25, maximum: 150 },
          description: { type: Type.STRING },
          recommended: { type: Type.BOOLEAN },
        },
      },
    },
    seriesProposal: {
      type: Type.OBJECT,
      nullable: true,
      required: ["isRecommended", "reason", "part1", "part2"],
      properties: {
        isRecommended: { type: Type.BOOLEAN },
        reason: { type: Type.STRING },
        part1: SERIES_PART_SCHEMA,
        part2: SERIES_PART_SCHEMA,
      },
    },
  },
};

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const rawUrl =
      body && typeof body === "object" && typeof (body as Record<string, unknown>).url === "string"
        ? ((body as Record<string, unknown>).url as string).trim()
        : "";
    const parsedUrl = parseArticleUrl(rawUrl);
    if (!parsedUrl) {
      return Response.json(
        { error: "URL không hợp lệ. Hãy dùng liên kết bắt đầu bằng http hoặc https." },
        { status: 400 },
      );
    }

    const markdown = await readArticle(parsedUrl.toString());
    const title = extractArticleTitle(markdown, parsedUrl.hostname);
    const wordCount = countArticleWords(markdown);
    const imageCount = countMarkdownImages(markdown);

    const fallback = buildDeterministicEstimate(title, wordCount, imageCount);
    const aiEstimate = await tryGeminiEstimate(title, wordCount, imageCount, markdown, fallback);

    return Response.json(aiEstimate ?? fallback);
  } catch (error) {
    if (error instanceof AnalyzeError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("[estimate-duration] Error:", error);
    return Response.json(
      { error: "Không thể phân tích độ dài bài báo. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

async function tryGeminiEstimate(
  title: string,
  wordCount: number,
  imageCount: number,
  markdown: string,
  fallback: DurationEstimateResult,
): Promise<DurationEstimateResult | null> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return null;
  }

  const ai = new GoogleGenAI({ apiKey: geminiKey });
  const { models: geminiModels, keyInvalid } = await resolveGeminiModels(
    ai,
    geminiKey,
    "fast",
  );
  if (keyInvalid || geminiModels.length === 0) {
    return null;
  }

  const ruleGuide =
    wordCount < 450
      ? "Bài ngắn (<450 chữ): short 30-35s (recommended=true), standard 45-50s, deep 70-75s (sẽ bị khóa)."
      : wordCount <= 900
        ? "Bài trung bình (450-900 chữ): short 35-40s, standard 55-65s (recommended=true), deep 75-85s."
        : "Bài dài (>900 chữ): short 40-45s, standard 65-75s (recommended=true), deep 95-120s (tối đa 150s).";

  const seriesRule =
    wordCount >= 1400
      ? "QUAN TRỌNG: Bài báo rất dài (>= 1400 chữ). Bắt buộc trả về thêm seriesProposal với isRecommended=true, chia đôi mạch truyện hợp lý: part1 (55-70s) dừng ở cao trào/chi tiết gây tò mò nhất kèm transitionHook kéo sang Phần 2; part2 (55-70s) giải quyết trọn vẹn nút thắt kèm transitionHook mở đầu nối tiếp Phần 1."
      : "Bài dưới 1400 chữ: đặt seriesProposal = null.";

  const prompt = [
    `Tiêu đề: ${title}`,
    `Số chữ: ${wordCount} từ | Số ảnh trong bài: ${imageCount} ảnh`,
    `Quy tắc gợi ý (tốc độ đọc ~2.9 từ/giây): ${ruleGuide}`,
    seriesRule,
    "Trích đoạn bài báo:",
    markdown.slice(0, wordCount >= 1400 ? 7000 : 4000),
  ].join("\n\n");

  for (const model of geminiModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents: prompt,
        config: {
          systemInstruction:
            'Bạn là biên tập viên kênh thể thao "Hóng Biến Sân Cỏ". Đánh giá độ sâu bài báo và trả về đúng 3 phương án thời lượng video (short, standard, deep) dạng JSON tiếng Việt.',
          temperature: 0.4,
          maxOutputTokens: 1024,
          ...(supportsThinkingBudgetZero(model)
            ? { thinkingConfig: { thinkingBudget: 0 } }
            : {}),
          responseMimeType: "application/json",
          responseSchema: ESTIMATE_SCHEMA,
          abortSignal: AbortSignal.timeout(12_000),
        },
      });

      if (!response.text) {
        continue;
      }

      const parsed = JSON.parse(response.text) as {
        richnessLevel?: DurationEstimateResult["richnessLevel"];
        analysisNote?: string;
        options?: Array<{
          id?: DurationOption["id"];
          label?: string;
          seconds?: number;
          description?: string;
          recommended?: boolean;
        }>;
        seriesProposal?: {
          isRecommended?: boolean;
          reason?: string;
          part1?: Partial<SeriesPartPlan>;
          part2?: Partial<SeriesPartPlan>;
        } | null;
      };

      if (!Array.isArray(parsed.options) || parsed.options.length !== 3) {
        continue;
      }

      const mergedOptions: DurationOption[] = fallback.options.map((baseOpt) => {
        const aiOpt = parsed.options?.find((o) => o.id === baseOpt.id);
        if (!aiOpt) {
          return baseOpt;
        }
        const seconds = clampSecondsForTier(aiOpt.seconds, baseOpt.id, wordCount, baseOpt.seconds);
        return {
          ...baseOpt,
          label: aiOpt.label?.trim() || baseOpt.label,
          seconds,
          estimatedScenes: Math.max(4, Math.min(22, Math.round(seconds / 6))),
          description: aiOpt.description?.trim() || baseOpt.description,
          recommended: baseOpt.disabled ? false : Boolean(aiOpt.recommended),
        };
      });

      if (!mergedOptions.some((o) => o.recommended && !o.disabled)) {
        const defaultIdx = mergedOptions.findIndex((o) => o.recommended) >= 0 ? 0 : 1;
        const fallbackRec = fallback.options.findIndex((o) => o.recommended);
        const pick = fallbackRec >= 0 ? fallbackRec : defaultIdx;
        mergedOptions[pick] = { ...mergedOptions[pick], recommended: true };
      } else {
        // Đảm bảo chỉ có đúng 1 phương án recommended = true
        let seen = false;
        for (let i = 0; i < mergedOptions.length; i += 1) {
          if (mergedOptions[i].recommended) {
            if (seen) {
              mergedOptions[i] = { ...mergedOptions[i], recommended: false };
            }
            seen = true;
          }
        }
      }

      const seriesProposal =
        wordCount >= 1400
          ? normalizeSeriesProposal(parsed.seriesProposal, title, wordCount)
          : undefined;

      return {
        title,
        wordCount,
        imageCount,
        richnessLevel: parsed.richnessLevel ?? fallback.richnessLevel,
        analysisNote: parsed.analysisNote?.trim() || fallback.analysisNote,
        options: mergedOptions,
        ...(seriesProposal ? { seriesProposal } : {}),
      };
    } catch (error) {
      if (isGeminiApiKeyError(error)) {
        return null;
      }
      continue;
    }
  }

  return null;
}

function buildDeterministicEstimate(
  title: string,
  wordCount: number,
  imageCount: number,
): DurationEstimateResult {
  const formattedWords = wordCount.toLocaleString("vi-VN");

  if (wordCount < 450) {
    return {
      title,
      wordCount,
      imageCount,
      richnessLevel: "tin-nhanh",
      analysisNote: `Bài gốc ngắn (${formattedWords} chữ, ${imageCount} ảnh), phù hợp làm video Tin nhanh khoảng 35 giây để giữ nhịp dồn dập.`,
      options: [
        {
          id: "short",
          label: "Tin nhanh",
          seconds: 35,
          estimatedScenes: 6,
          description: "Đi thẳng vào chi tiết đắt giá nhất, nhịp nhanh chuẩn Shorts.",
          recommended: true,
        },
        {
          id: "standard",
          label: "Kể chuyện chuẩn",
          seconds: 48,
          estimatedScenes: 8,
          description: "Thêm bối cảnh trận đấu và phản ứng cộng đồng mạng.",
          recommended: false,
        },
        {
          id: "deep",
          label: "Phân tích chuyên sâu",
          seconds: 75,
          estimatedScenes: 12,
          description: "Khai thác toàn bộ góc khuất và số liệu hậu trường.",
          recommended: false,
          disabled: true,
          disabledReason: "Bài gốc ngắn, không nên kéo dài tránh lặp ý",
        },
      ],
    };
  }

  if (wordCount <= 900) {
    return {
      title,
      wordCount,
      imageCount,
      richnessLevel: "tieu-chuan",
      analysisNote: `Bài gốc dài ${formattedWords} chữ (${imageCount} ảnh), đủ dữ kiện để kể chuyện mạch lạc khoảng 60 giây.`,
      options: [
        {
          id: "short",
          label: "Tin nhanh",
          seconds: 38,
          estimatedScenes: 6,
          description: "Tóm gọn diễn biến chính trong dưới 40 giây.",
          recommended: false,
        },
        {
          id: "standard",
          label: "Kể chuyện chuẩn",
          seconds: 60,
          estimatedScenes: 10,
          description: "Cân bằng giữa hook mở đầu, diễn biến và bình luận cuối.",
          recommended: true,
        },
        {
          id: "deep",
          label: "Phân tích chuyên sâu",
          seconds: 80,
          estimatedScenes: 13,
          description: "Đào sâu số liệu chuyên môn và bối cảnh liên quan.",
          recommended: false,
        },
      ],
    };
  }

  const deepSec = Math.min(120, Math.max(95, Math.round(wordCount / 14)));
  const seriesProposal =
    wordCount >= 1400 ? buildDeterministicSeriesProposal(title, wordCount) : undefined;

  return {
    title,
    wordCount,
    imageCount,
    richnessLevel: "chuyen-sau",
    analysisNote: `Bài gốc dài ${formattedWords} chữ (${imageCount} ảnh), rất giàu chi tiết hậu trường, hợp làm video 70s hoặc ${deepSec}s.`,
    ...(seriesProposal ? { seriesProposal } : {}),
    options: [
      {
        id: "short",
        label: "Tin nhanh",
        seconds: 42,
        estimatedScenes: 7,
        description: "Chắt lọc 1–2 điểm nóng nhất để bắt trend nhanh.",
        recommended: false,
      },
      {
        id: "standard",
        label: "Kể chuyện chuẩn",
        seconds: 70,
        estimatedScenes: 12,
        description: "Kể trọn vẹn câu chuyện chính với nhịp độ cuốn hút.",
        recommended: true,
      },
      {
        id: "deep",
        label: "Phân tích chuyên sâu",
        seconds: deepSec,
        estimatedScenes: Math.round(deepSec / 6),
        description: "Khai thác sâu hậu trường, tiểu sử và góc nhìn chiến thuật.",
        recommended: false,
      },
    ],
  };
}

function normalizeSeriesProposal(
  raw:
    | {
        isRecommended?: boolean;
        reason?: string;
        part1?: Partial<SeriesPartPlan>;
        part2?: Partial<SeriesPartPlan>;
      }
    | null
    | undefined,
  title: string,
  wordCount: number,
): SeriesProposal {
  const fallback = buildDeterministicSeriesProposal(title, wordCount);
  if (!raw || !raw.part1 || !raw.part2) {
    return fallback;
  }

  const clampPartSec = (val: unknown, def: number) =>
    typeof val === "number" && Number.isFinite(val)
      ? Math.max(50, Math.min(80, Math.round(val)))
      : def;

  return {
    isRecommended: true,
    reason: raw.reason?.trim() || fallback.reason,
    part1: {
      partNumber: 1,
      title: raw.part1.title?.trim() || fallback.part1.title,
      focusSummary: raw.part1.focusSummary?.trim() || fallback.part1.focusSummary,
      durationSec: clampPartSec(raw.part1.durationSec, fallback.part1.durationSec),
      transitionHook: raw.part1.transitionHook?.trim() || fallback.part1.transitionHook,
    },
    part2: {
      partNumber: 2,
      title: raw.part2.title?.trim() || fallback.part2.title,
      focusSummary: raw.part2.focusSummary?.trim() || fallback.part2.focusSummary,
      durationSec: clampPartSec(raw.part2.durationSec, fallback.part2.durationSec),
      transitionHook: raw.part2.transitionHook?.trim() || fallback.part2.transitionHook,
    },
  };
}

function buildDeterministicSeriesProposal(
  title: string,
  wordCount: number,
): SeriesProposal {
  const cleanTitle = title.trim() || "Câu chuyện sân cỏ";
  const formattedWords = wordCount.toLocaleString("vi-VN");
  return {
    isRecommended: true,
    reason: `Bài gốc dài ${formattedWords} chữ, tách thành 2 phần ~60s giúp giữ tỷ lệ xem trọn video cao hơn.`,
    part1: {
      partNumber: 1,
      title: `${cleanTitle} (Phần 1)`,
      focusSummary:
        "Bối cảnh mở đầu, các tình tiết cao trào đầu tiên và nút thắt gây tò mò nhất.",
      durationSec: 60,
      transitionHook:
        "Nhưng bước ngoặt thật sự phía sau mới khiến tất cả ngỡ ngàng — bấm theo dõi Hóng Biến Sân Cỏ để xem tiếp Phần 2 ngay nhé!",
    },
    part2: {
      partNumber: 2,
      title: `${cleanTitle} (Phần 2)`,
      focusSummary:
        "Giải mã trọn vẹn nút thắt, diễn biến quyết định và cái kết/bình luận hậu trường.",
      durationSec: 60,
      transitionHook:
        "Tiếp nối Phần 1, đây là diễn biến chấn động phía sau câu chuyện này!",
    },
  };
}

function clampSecondsForTier(
  value: number | undefined,
  id: DurationOption["id"],
  wordCount: number,
  fallback: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const rounded = Math.round(value);
  if (wordCount < 450) {
    if (id === "short") return Math.max(30, Math.min(35, rounded));
    if (id === "standard") return Math.max(45, Math.min(50, rounded));
    return Math.max(70, Math.min(80, rounded));
  }
  if (wordCount <= 900) {
    if (id === "short") return Math.max(35, Math.min(40, rounded));
    if (id === "standard") return Math.max(55, Math.min(65, rounded));
    return Math.max(75, Math.min(85, rounded));
  }
  if (id === "short") return Math.max(40, Math.min(45, rounded));
  if (id === "standard") return Math.max(65, Math.min(75, rounded));
  return Math.max(95, Math.min(150, rounded));
}

function extractArticleTitle(markdown: string, fallbackHost: string): string {
  const titleLine = markdown.match(/^Title:\s*(.+)$/im)?.[1];
  if (titleLine?.trim()) {
    return titleLine.trim().slice(0, 180);
  }
  const h1 = markdown.match(/^#\s+(.+)$/m)?.[1];
  if (h1?.trim()) {
    return h1.trim().slice(0, 180);
  }
  return fallbackHost.replace(/^www\./, "");
}

function countArticleWords(markdown: string): number {
  const withoutImages = markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ");
  const tokens = withoutImages.match(/[\p{L}\p{N}]+/gu);
  return tokens ? tokens.length : 0;
}

function countMarkdownImages(markdown: string): number {
  const matches = markdown.match(/!\[[^\]]*\]\((https?:\/\/[^)]+)\)/gi) ?? [];
  const unique = new Set(
    matches
      .map((m) => m.match(/\((https?:\/\/[^)]+)\)/i)?.[1] ?? "")
      .filter((u) => u && !/\.(svg|gif)(\?|$)/i.test(u)),
  );
  return unique.size;
}

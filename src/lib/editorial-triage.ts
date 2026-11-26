import { GoogleGenAI, Type, type Schema } from "@google/genai";
import {
  isGeminiApiKeyError,
  resolveGeminiModels,
  supportsThinkingBudgetZero,
} from "@/lib/gemini-client";
import { normalizeNewsUrl } from "@/lib/news-url";
import { normalizeVietnamese } from "@/lib/text-search-utils";
import type {
  DebateStanceMode,
  EditorialScoreBreakdown,
  NewsStoryCluster,
  TrendingNewsItem,
  VerifiedSourceItem,
} from "@/types/video";

const DAY_MS = 24 * 60 * 60 * 1000;

const STOPWORDS = new Set([
  "la",
  "va",
  "cua",
  "cho",
  "voi",
  "trong",
  "khi",
  "sau",
  "truoc",
  "ve",
  "tai",
  "tu",
  "den",
  "nhung",
  "cac",
  "mot",
  "duoc",
  "bi",
  "da",
  "se",
  "dang",
  "nay",
  "khong",
  "co",
  "the",
  "ra",
  "vao",
  "len",
  "xuong",
  "nhu",
  "vi",
  "tren",
  "duoi",
  "bong",
  "da",
  "tin",
  "nong",
  "hom",
  "nay",
]);

const SPECIFIC_PLAYER_KEYS = [
  "aymeric",
  "faurand",
  "patrik le giang",
  "filip nguyen",
  "nguyen filip",
  "jason pendant",
  "quang vinh",
  "viktor le",
  "chung nguyen do",
  "brandon ly",
  "bryan ly",
  "adriano schmidt",
  "zan nguyen",
  "kyle colonna",
  "xuan son",
  "dang van lam",
  "kim sang sik",
  "kim sang-sik",
  "quang hai",
  "hoang duc",
  "tien linh",
  "van hau",
  "dinh bac",
  "khuat van khang",
];

const SOURCE_RANK: Record<string, number> = {
  vnexpress: 5,
  bongdaplus: 5,
  "tuổi trẻ": 5,
  "thanh niên": 5,
  vtv: 4,
  thethao247: 3,
  "24h": 2,
};

function getSourceWeight(source: string): number {
  const lower = source.toLowerCase();
  for (const [key, weight] of Object.entries(SOURCE_RANK)) {
    if (lower.includes(key)) {
      return weight;
    }
  }
  return 1;
}

function extractEntityTokens(title: string): string[] {
  const norm = normalizeVietnamese(title);
  const tokens = norm
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return Array.from(new Set(tokens));
}

function findMatchingPlayerKey(title: string): string | null {
  const norm = normalizeVietnamese(title);
  for (const key of SPECIFIC_PLAYER_KEYS) {
    if (norm.includes(key)) {
      return key;
    }
  }
  return null;
}

function computeOverlapRatio(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) {
    return 0;
  }
  const setB = new Set(b);
  let shared = 0;
  for (const token of a) {
    if (setB.has(token)) {
      shared += 1;
    }
  }
  return shared / Math.min(a.length, b.length);
}

/**
 * Gom cụm các bài báo đưa tin về cùng 1 sự kiện trong vòng 24 giờ.
 */
export function clusterRelatedNewsArticles(
  items: TrendingNewsItem[],
): NewsStoryCluster[] {
  interface WorkingGroup {
    articles: TrendingNewsItem[];
    tokens: string[];
    playerKey: string | null;
    latestPublishedAt: number;
  }

  const groups: WorkingGroup[] = [];

  for (const item of items) {
    const tokens = extractEntityTokens(item.title);
    const playerKey = findMatchingPlayerKey(item.title);
    const publishedAt = item.publishedAt || Date.now();

    let matchedGroup: WorkingGroup | null = null;
    for (const group of groups) {
      if (Math.abs(group.latestPublishedAt - publishedAt) > DAY_MS) {
        continue;
      }
      if (playerKey && group.playerKey === playerKey) {
        matchedGroup = group;
        break;
      }
      if (computeOverlapRatio(tokens, group.tokens) >= 0.45) {
        matchedGroup = group;
        break;
      }
    }

    if (matchedGroup) {
      const normLink = normalizeNewsUrl(item.link);
      const duplicate = matchedGroup.articles.some(
        (existing) => normalizeNewsUrl(existing.link) === normLink,
      );
      if (!duplicate) {
        matchedGroup.articles.push(item);
        matchedGroup.latestPublishedAt = Math.max(
          matchedGroup.latestPublishedAt,
          publishedAt,
        );
      }
    } else {
      groups.push({
        articles: [item],
        tokens,
        playerKey,
        latestPublishedAt: publishedAt,
      });
    }
  }

  return groups.map((group, idx) => {
    const sortedArticles = [...group.articles].sort((a, b) => {
      const scoreA = getSourceWeight(a.source) * 100 + (a.summary?.length ?? 0);
      const scoreB = getSourceWeight(b.source) * 100 + (b.summary?.length ?? 0);
      return scoreB - scoreA;
    });

    const primaryArticle = sortedArticles[0];
    const relatedArticles = sortedArticles.slice(1, 5);

    const allSources: VerifiedSourceItem[] = [primaryArticle, ...relatedArticles].map(
      (art) => ({
        title: art.title,
        source: art.source,
        url: art.link,
      }),
    );

    const clusterId = `cluster-${idx + 1}-${Math.abs(
      primaryArticle.title.split("").reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) | 0, 0),
    ).toString(36)}`;

    const editorialScore = scoreClusterHeuristic(
      primaryArticle,
      relatedArticles.length + 1,
    );

    return {
      clusterId,
      primaryArticle,
      relatedArticles,
      allSources,
      editorialScore,
    };
  });
}

export function scoreClusterHeuristic(
  article: TrendingNewsItem,
  sourcesCount = 1,
): EditorialScoreBreakdown {
  const norm = normalizeVietnamese(`${article.title} ${article.summary}`);

  // 1. nicheRelevance (0 - 40)
  let nicheRelevance = 14;
  if (/viet kieu|nhap tich|quoc tich|ho chieu|goc viet|fifa/.test(norm)) {
    nicheRelevance = 38;
  } else if (
    /u23|u22|dtqg|dt viet nam|doi tuyen viet nam|kim sang sik|xuan son|patrik|filip|pendang|aymeric/.test(
      norm,
    )
  ) {
    nicheRelevance = 30;
  } else if (/v-league|ha noi|cahn|nam dinh|the cong|hagl/.test(norm)) {
    nicheRelevance = 22;
  }

  // 2. debatePotential (0 - 25)
  let debatePotential = 10;
  if (
    /tranh cai|canh tranh|nen hay khong|lo ngai|thach thuc|so sanh|phan bien|gay sot|xon xao/.test(
      norm,
    )
  ) {
    debatePotential = 22;
  } else if (/quyet dinh|thay the|du bi|co hoi|lua chon/.test(norm)) {
    debatePotential = 17;
  }

  // 3. novelty (0 - 20)
  let novelty = 12;
  if (/lich thi dau|nhan dinh truoc tran|soi keo|du doan ty so|truc tiep/.test(norm)) {
    novelty = 4;
  } else if (/chinh thuc|vua|bat ngo|lan dau|cong bo|trieu tap|chan dong|ky hop dong/.test(norm)) {
    novelty = 18;
  }
  if (sourcesCount >= 2) {
    novelty = Math.min(20, novelty + 2);
  }

  // 4. dataDensity (0 - 15)
  let dataDensity = 6;
  const numbers = norm.match(/\d+/g)?.length ?? 0;
  if (numbers >= 3) {
    dataDensity = 13;
  } else if (numbers >= 1) {
    dataDensity = 10;
  }
  if ((article.summary?.length ?? 0) >= 120) {
    dataDensity = Math.min(15, dataDensity + 2);
  }

  const totalScore = Math.min(
    100,
    nicheRelevance + debatePotential + novelty + dataDensity,
  );

  let recommendedStance: DebateStanceMode = "balanced";
  if (
    /ghi ban|toa sang|khen ngoi|du dieu kien|nhap tich thanh cong|trieu tap|lap cong|xuat sac/.test(
      norm,
    )
  ) {
    recommendedStance = "pro-lean";
  } else if (
    /chan thuong|vuong mac|du bi|nghi ngo|tin don|chua ro|that bai|bi loai|treo gio/.test(
      norm,
    )
  ) {
    recommendedStance = "con-lean";
  }

  const reason =
    nicheRelevance >= 35
      ? "Tin trọng tâm ngách Việt kiều / ĐTQG có sức hút bình luận cao."
      : debatePotential >= 20
        ? "Sự kiện có yếu tố tranh luận chuyên môn rõ nét."
        : novelty <= 6
          ? "Tin lịch thi đấu/nhận định chung, ít yếu tố đột phá."
          : "Tin bóng đá thời sự phù hợp làm bản tin nhanh.";

  return {
    totalScore,
    nicheRelevance,
    debatePotential,
    novelty,
    dataDensity,
    reason,
    recommendedStance,
  };
}

const TRIAGE_SCHEMA: Schema = {
  type: Type.OBJECT,
  required: ["scores"],
  properties: {
    scores: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        required: [
          "clusterId",
          "nicheRelevance",
          "debatePotential",
          "novelty",
          "dataDensity",
          "reason",
          "recommendedStance",
        ],
        properties: {
          clusterId: { type: Type.STRING },
          nicheRelevance: { type: Type.INTEGER },
          debatePotential: { type: Type.INTEGER },
          novelty: { type: Type.INTEGER },
          dataDensity: { type: Type.INTEGER },
          reason: { type: Type.STRING },
          recommendedStance: {
            type: Type.STRING,
            enum: ["balanced", "pro-lean", "con-lean"],
          },
        },
      },
    },
  },
};

function clampInt(val: unknown, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) {
    return fallback;
  }
  return Math.max(0, Math.min(max, Math.round(num)));
}

/**
 * Chấm điểm biên tập & định tuyến góc tranh luận hàng loạt trong 1 lần gọi Gemini duy nhất.
 * Tự động fallback về chấm điểm heuristic nếu thiếu key hoặc timeout.
 */
export async function scoreNewsClustersWithAI(
  clusters: NewsStoryCluster[],
): Promise<NewsStoryCluster[]> {
  if (clusters.length === 0) {
    return clusters;
  }

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (!geminiKey) {
    return [...clusters].sort(
      (a, b) => b.editorialScore.totalScore - a.editorialScore.totalScore,
    );
  }

  const targetSlice = clusters.slice(0, 24);
  const compactPayload = targetSlice.map((c) => ({
    clusterId: c.clusterId,
    title: c.primaryArticle.title,
    summary: c.primaryArticle.summary.slice(0, 180),
    sourcesCount: c.allSources.length,
  }));

  try {
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const { models: geminiModels, keyInvalid } = await resolveGeminiModels(
      ai,
      geminiKey,
      "fast",
    );
    if (keyInvalid || geminiModels.length === 0) {
      throw new Error("Gemini API key invalid");
    }

    let raw = "";
    for (const model of geminiModels) {
      try {
        const response = await ai.models.generateContent({
          model,
          contents: JSON.stringify(compactPayload),
          config: {
            systemInstruction: [
              "Bạn là Tổng biên tập kênh Shorts bóng đá 'Hóng Biến Sân Cỏ'.",
              "Chấm điểm từng cụm tin theo thang 0-100:",
              "- nicheRelevance (0-40): Ưu tiên cao nhất cầu thủ Việt kiều, nhập tịch, U23/ĐTQG.",
              "- debatePotential (0-25): Có yếu tố gây tranh cãi chuyên môn, cạnh tranh vị trí, pháp lý.",
              "- novelty (0-20): Tin mới công bố, biến động lần đầu (trừ nặng điểm bài lịch thi đấu, nhận định trước trận, tỷ số chung chung).",
              "- dataDensity (0-15): Có số liệu, năm sinh, chiều cao, CLB, phát biểu cụ thể.",
              "- recommendedStance: 'pro-lean' (ghi bàn, tỏa sáng, khen ngợi, đủ điều kiện ĐTQG), 'con-lean' (vướng mắc nhập tịch, chấn thương, dự bị dài hạn, tin đồn chưa xác thực), 'balanced' (so sánh Việt kiều vs nội địa hoặc chia rẽ dư luận).",
              "- reason: 1 câu ngắn gọn tiếng Việt giải thích điểm.",
            ].join("\n"),
            temperature: 0.2,
            maxOutputTokens: 2048,
            ...(supportsThinkingBudgetZero(model)
              ? { thinkingConfig: { thinkingBudget: 0 } }
              : {}),
            responseMimeType: "application/json",
            responseSchema: TRIAGE_SCHEMA,
            abortSignal: AbortSignal.timeout(6000),
          },
        });
        raw = response.text?.trim() ?? "";
        if (raw) break;
      } catch (err) {
        if (isGeminiApiKeyError(err)) {
          throw err;
        }
      }
    }

    if (!raw) {
      throw new Error("Empty Gemini triage response");
    }

    const parsed = JSON.parse(raw) as {
      scores?: Array<Record<string, unknown>>;
    };
    const scoreMap = new Map<string, EditorialScoreBreakdown>();

    for (const row of parsed.scores ?? []) {
      const id = typeof row.clusterId === "string" ? row.clusterId : "";
      if (!id) {
        continue;
      }
      const existing = clusters.find((c) => c.clusterId === id)?.editorialScore;
      const nicheRelevance = clampInt(row.nicheRelevance, 40, existing?.nicheRelevance ?? 20);
      const debatePotential = clampInt(row.debatePotential, 25, existing?.debatePotential ?? 12);
      const novelty = clampInt(row.novelty, 20, existing?.novelty ?? 10);
      const dataDensity = clampInt(row.dataDensity, 15, existing?.dataDensity ?? 8);
      const totalScore = Math.min(
        100,
        nicheRelevance + debatePotential + novelty + dataDensity,
      );
      const stanceRaw = row.recommendedStance;
      const recommendedStance: DebateStanceMode =
        stanceRaw === "pro-lean" || stanceRaw === "con-lean" || stanceRaw === "balanced"
          ? stanceRaw
          : (existing?.recommendedStance ?? "balanced");
      const reason =
        typeof row.reason === "string" && row.reason.trim()
          ? row.reason.trim().slice(0, 140)
          : (existing?.reason ?? "Đạt chuẩn tin thể thao.");

      scoreMap.set(id, {
        totalScore,
        nicheRelevance,
        debatePotential,
        novelty,
        dataDensity,
        reason,
        recommendedStance,
      });
    }

    return clusters
      .map((cluster) => ({
        ...cluster,
        editorialScore: scoreMap.get(cluster.clusterId) ?? cluster.editorialScore,
      }))
      .sort((a, b) => b.editorialScore.totalScore - a.editorialScore.totalScore);
  } catch (err) {
    console.warn(
      "[editorial-triage] Gemini fallback to heuristic:",
      err instanceof Error ? err.message.slice(0, 120) : "",
    );
    return [...clusters].sort(
      (a, b) => b.editorialScore.totalScore - a.editorialScore.totalScore,
    );
  }
}

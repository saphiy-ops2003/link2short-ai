import { AnalyzeError, analyzeArticle, type AnalyzeInput } from "@/lib/analyze-article";
import { parseArticleUrl } from "@/lib/mock-storyboard";
import { STYLE_OPTIONS } from "@/lib/options";
import type {
  BgmMood,
  DebateStanceMode,
  DeepAnalysisReport,
  FactCheckWarning,
  HookOption,
  PlayerProfileRecord,
  Scene,
  SeriesPartPlan,
  TrendingNewsItem,
  VideoStyle,
} from "@/types/video";

export const maxDuration = 60;

interface AnalyzeSuccess {
  jobId: string;
  scenes: Scene[];
  hookOptions: HookOption[];
  selectedHookId: string;
  openingHookBanner: string;
  recommendedCoverHeadline: string;
  thumbnailHeadline?: string;
  thumbnailBadge?: string;
  bgmMood?: BgmMood;
  deepAnalysis?: DeepAnalysisReport | null;
  factCheckWarnings?: FactCheckWarning[];
  autoCorrectedScenesCount?: number;
  matchedPlayers?: PlayerProfileRecord[];
}

export async function POST(request: Request) {
  try {
    const body: unknown = await request.json();
    const input = parseAnalyzeBody(body);
    if (!input) {
      return Response.json(
        { error: "Thiếu URL, thời lượng hoặc phong cách." },
        { status: 400 },
      );
    }

    const url = parseArticleUrl(input.url);
    if (!url) {
      return Response.json(
        { error: "URL không hợp lệ. Hãy dùng liên kết bắt đầu bằng http hoặc https." },
        { status: 400 },
      );
    }

    const payload: AnalyzeSuccess = await analyzeArticle({
      ...input,
      url: url.toString(),
    });
    return Response.json(payload);
  } catch (error) {
    if (error instanceof AnalyzeError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json(
      { error: "Không thể phân tích bài báo. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

function parseAnalyzeBody(value: unknown): AnalyzeInput | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const body = value as Record<string, unknown>;
  if (typeof body.url !== "string" || !isStyle(body.style)) {
    return null;
  }

  const rawDuration = Number(body.targetDurationSec ?? body.duration ?? 60);
  const targetDurationSec =
    Number.isFinite(rawDuration) && rawDuration >= 20 && rawDuration <= 150
      ? Math.round(rawDuration)
      : 60;

  const seriesPart =
    body.seriesPart === 1 || body.seriesPart === 2 ? body.seriesPart : undefined;
  const seriesPlan = parseSeriesPlan(body.seriesPlan, seriesPart);
  const enableDeepAnalysis =
    typeof body.enableDeepAnalysis === "boolean" ? body.enableDeepAnalysis : true;
  const deepAnalysisOverride = parseDeepAnalysisOverride(body.deepAnalysisOverride);
  const recommendedStance: DebateStanceMode | undefined =
    body.recommendedStance === "balanced" ||
    body.recommendedStance === "pro-lean" ||
    body.recommendedStance === "con-lean"
      ? body.recommendedStance
      : undefined;
  const autoCorrectFactCheck =
    typeof body.autoCorrectFactCheck === "boolean"
      ? body.autoCorrectFactCheck
      : true;
  const clusterArticles = Array.isArray(body.clusterArticles)
    ? body.clusterArticles
        .filter(
          (item): item is TrendingNewsItem =>
            Boolean(item) &&
            typeof item === "object" &&
            typeof (item as Record<string, unknown>).title === "string" &&
            typeof (item as Record<string, unknown>).link === "string",
        )
        .slice(0, 5)
    : undefined;

  return {
    url: body.url,
    duration: targetDurationSec,
    targetDurationSec,
    style: body.style,
    enableDeepAnalysis,
    autoCorrectFactCheck,
    ...(recommendedStance ? { recommendedStance } : {}),
    ...(clusterArticles?.length ? { clusterArticles } : {}),
    ...(deepAnalysisOverride ? { deepAnalysisOverride } : {}),
    ...(seriesPart ? { seriesPart } : {}),
    ...(seriesPlan ? { seriesPlan } : {}),
  };
}

function parseDeepAnalysisOverride(value: unknown): DeepAnalysisReport | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const record = value as Record<string, unknown>;
  const coreAngle = typeof record.coreAngle === "string" ? record.coreAngle.trim() : "";
  const tacticalFit = typeof record.tacticalFit === "string" ? record.tacticalFit.trim() : "";
  if (!coreAngle || !tacticalFit) {
    return null;
  }
  const vietKieuLegalStatus =
    typeof record.vietKieuLegalStatus === "string" && record.vietKieuLegalStatus.trim()
      ? record.vietKieuLegalStatus.trim()
      : null;
  const debateRaw =
    record.debateAngles && typeof record.debateAngles === "object"
      ? (record.debateAngles as Record<string, unknown>)
      : {};
  const proSide = typeof debateRaw.proSide === "string" ? debateRaw.proSide.trim() : "";
  const conSide = typeof debateRaw.conSide === "string" ? debateRaw.conSide.trim() : "";
  const verifiedFacts = Array.isArray(record.verifiedFacts)
    ? record.verifiedFacts.filter((item): item is string => typeof item === "string")
    : [];
  const sourcesUsed = Array.isArray(record.sourcesUsed)
    ? record.sourcesUsed.filter(
        (item): item is { title: string; source: string; url: string } =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as Record<string, unknown>).title === "string" &&
          typeof (item as Record<string, unknown>).source === "string" &&
          typeof (item as Record<string, unknown>).url === "string",
      )
    : [];
  return {
    coreAngle,
    tacticalFit,
    vietKieuLegalStatus,
    debateAngles: { proSide, conSide },
    ...(record.debateAnalysis && typeof record.debateAnalysis === "object"
      ? { debateAnalysis: record.debateAnalysis as DeepAnalysisReport["debateAnalysis"] }
      : {}),
    verifiedFacts,
    sourcesUsed,
  };
}

function parseSeriesPlan(
  value: unknown,
  seriesPart: 1 | 2 | undefined,
): SeriesPartPlan | undefined {
  if (!seriesPart || !value || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const title = typeof record.title === "string" ? record.title.trim().slice(0, 200) : "";
  const focusSummary =
    typeof record.focusSummary === "string" ? record.focusSummary.trim().slice(0, 400) : "";
  const transitionHook =
    typeof record.transitionHook === "string"
      ? record.transitionHook.trim().slice(0, 300)
      : "";
  const durationSec = Number(record.durationSec);
  if (!focusSummary) {
    return undefined;
  }
  return {
    partNumber: seriesPart,
    title: title || `Phần ${seriesPart}`,
    focusSummary,
    durationSec:
      Number.isFinite(durationSec) && durationSec >= 20 && durationSec <= 150
        ? Math.round(durationSec)
        : 60,
    transitionHook,
  };
}

function isStyle(value: unknown): value is VideoStyle {
  return STYLE_OPTIONS.some((option) => option.id === value);
}

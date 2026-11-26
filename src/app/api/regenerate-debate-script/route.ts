import { AnalyzeError, regenerateDebateScript } from "@/lib/analyze-article";
import type { DebateStanceMode, DeepAnalysisReport, VideoStyle } from "@/types/video";

export const maxDuration = 60;

function isDebateStance(value: unknown): value is DebateStanceMode {
  return value === "balanced" || value === "pro-lean" || value === "con-lean";
}

function isStyle(value: unknown): value is VideoStyle {
  return (
    value === "news-flash" ||
    value === "cinematic" ||
    value === "illustration-3d" ||
    value === "psychology"
  );
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as {
      deepAnalysis?: DeepAnalysisReport;
      articleTitle?: string;
      targetDurationSec?: number;
      selectedStance?: unknown;
      style?: unknown;
    } | null;

    if (
      !body ||
      !body.deepAnalysis ||
      typeof body.deepAnalysis.coreAngle !== "string" ||
      typeof body.deepAnalysis.tacticalFit !== "string" ||
      !isDebateStance(body.selectedStance)
    ) {
      return Response.json(
        { error: "Thiếu hồ sơ phân tích hoặc lập trường tranh luận hợp lệ." },
        { status: 400 },
      );
    }

    const rawDuration = Number(body.targetDurationSec ?? 60);
    const targetDurationSec =
      Number.isFinite(rawDuration) && rawDuration >= 20 && rawDuration <= 150
        ? Math.round(rawDuration)
        : 60;

    const result = await regenerateDebateScript({
      deepAnalysis: body.deepAnalysis,
      articleTitle:
        typeof body.articleTitle === "string" && body.articleTitle.trim()
          ? body.articleTitle.trim()
          : "Tin nóng sân cỏ",
      targetDurationSec,
      selectedStance: body.selectedStance,
      style: isStyle(body.style) ? body.style : "news-flash",
    });

    return Response.json(result);
  } catch (error) {
    if (error instanceof AnalyzeError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("[api/regenerate-debate-script] error:", error);
    return Response.json(
      { error: "Không thể viết lại kịch bản theo lập trường đã chọn." },
      { status: 500 },
    );
  }
}

import { isJobId } from "@/lib/jobs";
import { PipelineError } from "@/lib/pipeline-error";
import { generateXaiImage } from "@/lib/xai-image";

export const maxDuration = 60;

interface GenerateImageBody {
  prompt: string;
  sceneId: string;
  jobId: string;
}

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json();
    const parsed = parseBody(raw);
    if (!parsed) {
      return Response.json(
        { error: "Thiếu prompt hoặc mã cảnh hợp lệ để tạo ảnh." },
        { status: 400 },
      );
    }

    const result = await generateXaiImage(parsed);
    return Response.json({
      imageUrl: result.imageUrl,
      jobId: parsed.jobId,
    });
  } catch (error) {
    if (error instanceof PipelineError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error(error);
    return Response.json(
      { error: "Không tạo được ảnh minh họa. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

function parseBody(value: unknown): GenerateImageBody | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as Record<string, unknown>;
  const prompt = typeof record.prompt === "string" ? record.prompt.trim() : "";
  const sceneId = typeof record.sceneId === "string" ? record.sceneId.trim() : "";
  if (!prompt || prompt.length > 2000 || !sceneId || sceneId.length > 64) {
    return null;
  }

  const rawJobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
  const jobId = rawJobId && isJobId(rawJobId) ? rawJobId : crypto.randomUUID();

  return { prompt, sceneId, jobId };
}

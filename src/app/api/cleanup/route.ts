import { cleanupOldTempDirs } from "@/lib/cleanup-temp";
import { isJobId } from "@/lib/jobs";

export async function POST(request: Request) {
  try {
    let excludeJobId: string | undefined;
    try {
      const body: unknown = await request.json();
      if (body && typeof body === "object") {
        const candidate = (body as Record<string, unknown>).excludeJobId;
        if (typeof candidate === "string" && isJobId(candidate.trim())) {
          excludeJobId = candidate.trim();
        }
      }
    } catch {
      // Cho phép gọi POST /api/cleanup không cần body
    }

    const result = await cleanupOldTempDirs({
      maxAgeHours: 0,
      keepLatest: 0,
      excludeJobId,
    });
    return Response.json(result);
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không thể dọn dẹp thư mục tạm. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

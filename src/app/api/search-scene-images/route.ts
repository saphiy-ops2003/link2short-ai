import { isJobId } from "@/lib/jobs";
import { downloadImageToTemp, searchWebImages } from "@/lib/search-web-images";

export const maxDuration = 30;

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json();
    if (!raw || typeof raw !== "object") {
      return Response.json({ error: "Yêu cầu không hợp lệ." }, { status: 400 });
    }

    const record = raw as Record<string, unknown>;
    const rawJobId = typeof record.jobId === "string" ? record.jobId.trim() : "";
    const jobId = rawJobId && isJobId(rawJobId) ? rawJobId : crypto.randomUUID();
    const sceneId =
      typeof record.sceneId === "string" && record.sceneId.trim()
        ? record.sceneId.trim().slice(0, 48)
        : "scene";

    const selectUrl = typeof record.selectUrl === "string" ? record.selectUrl.trim() : "";
    if (selectUrl) {
      const downloaded = await downloadImageToTemp(
        selectUrl,
        jobId,
        `search-scene-${sceneId}`,
      );
      if (!downloaded) {
        return Response.json(
          { error: "Không tải được ảnh này (có thể trang nguồn chặn tải hoặc ảnh quá nhỏ). Hãy chọn ảnh khác." },
          { status: 422 },
        );
      }
      return Response.json({
        imageUrl: downloaded.url,
        imageOrientation: downloaded.orientation,
        jobId,
      });
    }

    const query = typeof record.query === "string" ? record.query.trim() : "";
    if (!query || query.length > 300) {
      return Response.json(
        { error: "Vui lòng nhập từ khóa tìm ảnh hợp lệ." },
        { status: 400 },
      );
    }

    const candidateImages = await searchWebImages(query, 8);
    return Response.json({ candidateImages, jobId });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không tìm kiếm được ảnh. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

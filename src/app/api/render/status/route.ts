import { isJobId } from "@/lib/jobs";
import { listRecentJobStates, readJobState } from "@/lib/render-queue";

const NO_CACHE_HEADERS = {
  "Cache-Control": "no-store, max-age=0",
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const jobId = searchParams.get("jobId")?.trim();

    if (jobId) {
      if (!isJobId(jobId)) {
        return Response.json(
          { error: "Mã phiên kết xuất không hợp lệ." },
          { status: 400, headers: NO_CACHE_HEADERS },
        );
      }

      const state = await readJobState(jobId);
      if (!state) {
        return Response.json(
          { error: "Không tìm thấy tiến trình kết xuất này." },
          { status: 404, headers: NO_CACHE_HEADERS },
        );
      }

      return Response.json(state, { headers: NO_CACHE_HEADERS });
    }

    const jobs = await listRecentJobStates();
    return Response.json({ jobs }, { headers: NO_CACHE_HEADERS });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không đọc được trạng thái kết xuất." },
      { status: 500, headers: NO_CACHE_HEADERS },
    );
  }
}

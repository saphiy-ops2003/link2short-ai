import { isJobId } from "@/lib/jobs";
import { isJobQueuedOrRunning, listRecentJobStates, readJobState } from "@/lib/render-queue";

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

      const interrupted =
        (state.status === "pending" || state.status === "rendering") &&
        !isJobQueuedOrRunning(jobId) &&
        Date.now() - state.updatedAt > 5000;

      return Response.json({ ...state, interrupted }, { headers: NO_CACHE_HEADERS });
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

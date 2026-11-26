import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";
import { hasActiveRenderJob } from "@/lib/render-queue";

const PROTECTED_FILES = new Set(["daily-scheduler-state.json", ".gitkeep"]);
const TWO_HOURS_MS = 7200 * 1000;

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as {
      mode?: string;
    };
    const requestedMode = body.mode === "temp-old" ? "temp-old" : "temp-all";
    const activeRender = hasActiveRenderJob();
    const downgraded = requestedMode === "temp-all" && activeRender;
    const effectiveMode = downgraded ? "temp-old" : requestedMode;

    const tempRoot = path.join(publicRoot(), "temp");
    const now = Date.now();
    let deletedCount = 0;
    let freedBytes = 0;

    async function cleanDir(dirPath: string): Promise<boolean> {
      let entries;
      try {
        entries = await readdir(dirPath, { withFileTypes: true });
      } catch {
        return true;
      }

      let hasRemaining = false;

      for (const entry of entries) {
        if (PROTECTED_FILES.has(entry.name)) {
          hasRemaining = true;
          continue;
        }

        const fullPath = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          if (entry.name === "render-jobs" && activeRender) {
            hasRemaining = true;
            continue;
          }
          const subEmpty = await cleanDir(fullPath);
          if (subEmpty) {
            await rm(fullPath, { recursive: true, force: true }).catch(() => {});
          } else {
            hasRemaining = true;
          }
        } else if (entry.isFile()) {
          try {
            const info = await stat(fullPath);
            if (effectiveMode === "temp-old" && now - info.mtimeMs < TWO_HOURS_MS) {
              hasRemaining = true;
              continue;
            }
            await rm(fullPath, { force: true });
            deletedCount += 1;
            freedBytes += info.size;
          } catch {
            hasRemaining = true;
          }
        }
      }

      return !hasRemaining;
    }

    await cleanDir(tempRoot);

    const freedMB = (freedBytes / (1024 * 1024)).toFixed(1);
    const message = downgraded
      ? `Đang có video render chạy nên hệ thống tự chuyển sang chế độ an toàn: chỉ xóa ${deletedCount} file cũ hơn 2 giờ (giải phóng ${freedMB} MB).`
      : `Đã dọn dẹp ${deletedCount} file tạm, giải phóng ${freedMB} MB.`;

    return Response.json({
      success: true,
      deletedCount,
      freedBytes,
      message,
    });
  } catch (error) {
    console.error("[api/system-health/cleanup] error:", error);
    return Response.json(
      { success: false, error: "Không thể dọn dẹp file tạm." },
      { status: 500 },
    );
  }
}

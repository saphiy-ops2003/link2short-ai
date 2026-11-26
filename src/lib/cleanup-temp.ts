import { existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";

export interface CleanupOptions {
  maxAgeHours?: number;
  keepLatest?: number;
  excludeJobId?: string;
}

export interface CleanupResult {
  deletedCount: number;
  freedMB: number;
}

interface TempEntry {
  name: string;
  fullPath: string;
  mtimeMs: number;
}

export async function cleanupOldTempDirs(
  options: CleanupOptions = {},
): Promise<CleanupResult> {
  const maxAgeHours = options.maxAgeHours ?? 24;
  const keepLatest = options.keepLatest ?? 3;
  const excludeJobId = options.excludeJobId?.trim();
  const tempRoot = path.join(publicRoot(), "temp");

  if (!existsSync(tempRoot)) {
    return { deletedCount: 0, freedMB: 0 };
  }

  let entries: TempEntry[] = [];
  try {
    const dirItems = await readdir(tempRoot, { withFileTypes: true });
    const dirs = dirItems.filter((item) => item.isDirectory());

    const stats = await Promise.all(
      dirs.map(async (dir): Promise<TempEntry | null> => {
        const fullPath = path.join(tempRoot, dir.name);
        try {
          const info = await stat(fullPath);
          return { name: dir.name, fullPath, mtimeMs: info.mtimeMs };
        } catch {
          return null;
        }
      }),
    );

    entries = stats
      .filter((entry): entry is TempEntry => entry !== null)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);
  } catch (error) {
    console.warn("[cleanup] Không đọc được thư mục public/temp:", error);
    return { deletedCount: 0, freedMB: 0 };
  }

  const now = Date.now();
  const maxAgeMs = Math.max(0, maxAgeHours) * 3_600_000;
  let kept = 0;
  let deletedCount = 0;
  let freedBytes = 0;

  for (const entry of entries) {
    if (entry.name === "render-jobs" || (excludeJobId && entry.name === excludeJobId)) {
      continue;
    }

    if (kept < keepLatest) {
      kept += 1;
      continue;
    }

    const ageMs = now - entry.mtimeMs;
    if (ageMs < maxAgeMs) {
      continue;
    }

    const dirBytes = await getDirectorySize(entry.fullPath);
    try {
      await rm(entry.fullPath, {
        recursive: true,
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      });
      deletedCount += 1;
      freedBytes += dirBytes;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      console.warn(`[cleanup] Bỏ qua ${entry.name} (đang được sử dụng): ${detail}`);
    }
  }

  const freedMB = Number((freedBytes / (1024 * 1024)).toFixed(2));
  if (deletedCount > 0) {
    console.info(`[cleanup] Đã dọn ${deletedCount} thư mục tạm, giải phóng ${freedMB} MB`);
  }

  return { deletedCount, freedMB };
}

async function getDirectorySize(dirPath: string): Promise<number> {
  let total = 0;
  try {
    const items = await readdir(dirPath, { withFileTypes: true });
    for (const item of items) {
      const itemPath = path.join(dirPath, item.name);
      if (item.isDirectory()) {
        total += await getDirectorySize(itemPath);
      } else if (item.isFile()) {
        const info = await stat(itemPath);
        total += info.size;
      }
    }
  } catch {
    return total;
  }
  return total;
}

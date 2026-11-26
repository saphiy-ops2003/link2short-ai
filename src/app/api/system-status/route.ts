import { existsSync } from "node:fs";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";
import type { RenderJobState } from "@/lib/render-queue";

export type ElevenLabsStatus =
  | {
      status: "ok";
      characterCount: number;
      characterLimit: number;
      remainingCharacters: number;
      nextResetUnix: number | null;
    }
  | { status: "restricted" }
  | { status: "missing" }
  | { status: "error" };

const RENDER_JOB_CLEANUP_AGE_MS = 24 * 60 * 60 * 1000;

export async function GET() {
  const tempRoot = path.join(publicRoot(), "temp");

  const [elevenlabs, tempStats] = await Promise.all([
    fetchElevenLabsStatus(),
    measureTempDirectory(tempRoot),
  ]);

  return Response.json({
    elevenlabs,
    tempSizeBytes: tempStats.sizeBytes,
    tempFolderCount: tempStats.folderCount,
  });
}

export async function POST() {
  const tempRoot = path.join(publicRoot(), "temp");
  if (!existsSync(tempRoot)) {
    return Response.json({
      freedBytes: 0,
      remainingBytes: 0,
      deletedFolders: 0,
    });
  }

  const beforeStats = await measureTempDirectory(tempRoot);
  const renderJobsDir = path.join(tempRoot, "render-jobs");
  const activeJobIds = new Set<string>();

  if (existsSync(renderJobsDir)) {
    try {
      const jobEntries = await readdir(renderJobsDir, { withFileTypes: true });
      const now = Date.now();
      for (const entry of jobEntries) {
        if (!entry.isFile() || !entry.name.endsWith(".json")) {
          continue;
        }
        const jobFilePath = path.join(renderJobsDir, entry.name);
        try {
          const raw = await readFile(jobFilePath, "utf8");
          const parsed = JSON.parse(raw) as Partial<RenderJobState>;
          if (parsed.status === "pending" || parsed.status === "rendering") {
            if (typeof parsed.jobId === "string" && parsed.jobId) {
              activeJobIds.add(parsed.jobId);
            }
          } else if (
            (parsed.status === "completed" || parsed.status === "failed") &&
            typeof parsed.updatedAt === "number" &&
            now - parsed.updatedAt > RENDER_JOB_CLEANUP_AGE_MS
          ) {
            await rm(jobFilePath, { force: true, maxRetries: 3, retryDelay: 200 });
          }
        } catch {
          // Bỏ qua file JSON lỗi hoặc đang ghi dở
        }
      }
    } catch {
      // Bỏ qua lỗi đọc render-jobs
    }
  }

  let deletedFolders = 0;
  try {
    const entries = await readdir(tempRoot, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name === "render-jobs" || activeJobIds.has(entry.name)) {
        continue;
      }
      const targetPath = path.join(tempRoot, entry.name);
      try {
        await rm(targetPath, {
          recursive: true,
          force: true,
          maxRetries: 3,
          retryDelay: 200,
        });
        if (entry.isDirectory()) {
          deletedFolders += 1;
        }
      } catch {
        // Bỏ qua nếu file đang bị khóa tạm thời trên Windows
      }
    }
  } catch (error) {
    console.error("[system-status] Lỗi khi dọn public/temp:", error);
  }

  const afterStats = await measureTempDirectory(tempRoot);
  const freedBytes = Math.max(0, beforeStats.sizeBytes - afterStats.sizeBytes);

  if (activeJobIds.size === 0) {
    const remotionTmp = path.join(process.cwd(), ".remotion-tmp");
    if (existsSync(remotionTmp)) {
      await rm(remotionTmp, { recursive: true, force: true, maxRetries: 2, retryDelay: 150 }).catch(
        () => {},
      );
    }
  }

  return Response.json({
    freedBytes,
    remainingBytes: afterStats.sizeBytes,
    deletedFolders,
  });
}

async function fetchElevenLabsStatus(): Promise<ElevenLabsStatus> {
  const apiKey = process.env.ELEVENLABS_API_KEY?.trim();
  if (!apiKey) {
    return { status: "missing" };
  }

  try {
    const response = await fetch("https://api.elevenlabs.io/v1/user/subscription", {
      method: "GET",
      headers: {
        "xi-api-key": apiKey,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
    });

    if (response.status === 401 || response.status === 403) {
      return { status: "restricted" };
    }
    if (!response.ok) {
      return { status: "error" };
    }

    const payload = (await response.json()) as {
      character_count?: number;
      character_limit?: number;
      next_character_count_reset_unix?: number | null;
    };

    const characterCount = Number(payload.character_count) || 0;
    const characterLimit = Number(payload.character_limit) || 0;
    const remainingCharacters = Math.max(0, characterLimit - characterCount);
    const nextResetUnix =
      typeof payload.next_character_count_reset_unix === "number" &&
      Number.isFinite(payload.next_character_count_reset_unix)
        ? payload.next_character_count_reset_unix
        : null;

    return {
      status: "ok",
      characterCount,
      characterLimit,
      remainingCharacters,
      nextResetUnix,
    };
  } catch {
    return { status: "error" };
  }
}

async function measureTempDirectory(
  tempRoot: string,
): Promise<{ sizeBytes: number; folderCount: number }> {
  if (!existsSync(tempRoot)) {
    return { sizeBytes: 0, folderCount: 0 };
  }

  let folderCount = 0;
  try {
    const topEntries = await readdir(tempRoot, { withFileTypes: true });
    for (const entry of topEntries) {
      if (entry.isDirectory() && entry.name !== "render-jobs") {
        folderCount += 1;
      }
    }
  } catch {
    // ignore
  }

  const sizeBytes = await sumDirBytes(tempRoot);
  return { sizeBytes, folderCount };
}

async function sumDirBytes(dirPath: string): Promise<number> {
  let total = 0;
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        total += await sumDirBytes(fullPath);
      } else if (entry.isFile()) {
        try {
          const info = await stat(fullPath);
          total += info.size;
        } catch {
          // ignore locked/missing file
        }
      }
    }
  } catch {
    // ignore unreadable directory
  }
  return total;
}

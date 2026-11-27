import { existsSync, mkdirSync } from "node:fs";
import { readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureBgmFilesReady } from "@/lib/bgm-generator";
import { isJobId, publicRoot } from "@/lib/jobs";
import {
  upsertPlayerFromMetadata,
  type UpsertPlayerMetadataInput,
} from "@/lib/player-knowledge-base";

export interface RenderJobState {
  jobId: string;
  title: string;
  status: "pending" | "rendering" | "completed" | "failed";
  stage: string;
  progress: number;
  renderedFrames: number;
  totalFrames: number;
  outputUrl?: string;
  srtUrl?: string;
  coverUrl?: string;
  error?: string;
  createdAt: number;
  updatedAt: number;
}

interface QueueEntry {
  jobId: string;
  runner: () => Promise<void>;
}

interface RenderQueueSingleton {
  queue: QueueEntry[];
  running: boolean;
  activeJobId?: string;
}

declare global {
  var __link2shortRenderQueue: RenderQueueSingleton | undefined;
}

const STALE_RENDER_MS = 15 * 60 * 1000;
const RECENT_LIST_WINDOW_MS = 2 * 60 * 60 * 1000;

export function renderJobsDir(): string {
  return path.join(publicRoot(), "temp", "render-jobs");
}

export function renderJobStatePath(jobId: string): string {
  return path.join(renderJobsDir(), `${jobId}.json`);
}

export async function writeJobStateAtomic(state: RenderJobState): Promise<void> {
  const dir = renderJobsDir();
  mkdirSync(dir, { recursive: true });

  const targetPath = renderJobStatePath(state.jobId);
  const tempPath = path.join(
    dir,
    `${state.jobId}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`,
  );

  await writeFile(tempPath, JSON.stringify(state, null, 2), "utf8");

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await rename(tempPath, targetPath);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
  }

  try {
    await rm(tempPath, { force: true });
  } catch {
    // ignore cleanup error
  }

  console.warn("[render-queue] Không thể ghi trạng thái job:", lastError);
}

export async function readJobState(jobId: string): Promise<RenderJobState | null> {
  if (!isJobId(jobId)) {
    return null;
  }

  const filePath = renderJobStatePath(jobId);
  if (!existsSync(filePath)) {
    return null;
  }

  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as RenderJobState;
    if (
      parsed.status === "rendering" &&
      Date.now() - parsed.updatedAt > STALE_RENDER_MS
    ) {
      const staleState: RenderJobState = {
        ...parsed,
        status: "failed",
        stage: "Quá thời gian xử lý",
        error: "Tác vụ kết xuất bị gián đoạn quá 15 phút. Vui lòng thử lại.",
        updatedAt: Date.now(),
      };
      await writeJobStateAtomic(staleState);
      return staleState;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function listRecentJobStates(): Promise<RenderJobState[]> {
  const dir = renderJobsDir();
  if (!existsSync(dir)) {
    return [];
  }

  try {
    const entries = await readdir(dir, { withFileTypes: true });
    const jsonFiles = entries.filter(
      (entry) => entry.isFile() && entry.name.endsWith(".json"),
    );

    const now = Date.now();
    const states = await Promise.all(
      jsonFiles.map(async (entry) => {
        const jobId = entry.name.replace(/\.json$/i, "");
        return readJobState(jobId);
      }),
    );

    return states
      .filter((state): state is RenderJobState => {
        if (!state) {
          return false;
        }
        if (state.status === "pending" || state.status === "rendering") {
          return true;
        }
        return now - state.updatedAt <= RECENT_LIST_WINDOW_MS;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

function getQueueSingleton(): RenderQueueSingleton {
  if (!globalThis.__link2shortRenderQueue) {
    globalThis.__link2shortRenderQueue = { queue: [], running: false };
  }
  return globalThis.__link2shortRenderQueue;
}

export function hasActiveRenderJob(): boolean {
  const singleton = getQueueSingleton();
  return singleton.running || singleton.queue.length > 0;
}

export function isJobQueuedOrRunning(jobId: string): boolean {
  const singleton = getQueueSingleton();
  if (singleton.activeJobId === jobId) {
    return true;
  }
  return singleton.queue.some((entry) => entry.jobId === jobId);
}

export function enqueueRenderJob(jobId: string, runner: () => Promise<void>): void {
  const singleton = getQueueSingleton();
  if (singleton.queue.some((entry) => entry.jobId === jobId)) {
    return;
  }

  singleton.queue.push({ jobId, runner });
  void drainRenderQueue();
}

async function drainRenderQueue(): Promise<void> {
  const singleton = getQueueSingleton();
  if (singleton.running) {
    return;
  }

  singleton.running = true;
  try {
    while (singleton.queue.length > 0) {
      const next = singleton.queue.shift();
      if (!next) {
        continue;
      }
      singleton.activeJobId = next.jobId;
      try {
        await ensureBgmFilesReady();
        await next.runner();
      } catch (error) {
        console.error(`[render-queue] Job ${next.jobId} failed:`, error);
      } finally {
        if (singleton.activeJobId === next.jobId) {
          singleton.activeJobId = undefined;
        }
      }
    }
  } finally {
    singleton.running = false;
  }
}

export async function recordCompletedRenderMetadata(
  input: UpsertPlayerMetadataInput,
): Promise<void> {
  try {
    await upsertPlayerFromMetadata(input);
  } catch (err) {
    console.warn("[render-queue] Không thể cập nhật hồ sơ cầu thủ:", err);
  }
}

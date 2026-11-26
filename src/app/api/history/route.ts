import { existsSync } from "node:fs";
import { readdir, readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { publicRoot } from "@/lib/jobs";
import type { SocialCopy } from "@/types/video";

export interface HistoryVideoItem {
  filename: string;
  title: string;
  sourceUrl?: string;
  durationSec?: number;
  sceneCount?: number;
  coverUrl?: string;
  srtUrl?: string;
  socialCopy?: SocialCopy;
  url: string;
  sizeMB: number;
  createdAt: number;
}

interface SidecarMetadata {
  title?: unknown;
  sourceUrl?: unknown;
  durationSec?: unknown;
  sceneCount?: unknown;
  createdAt?: unknown;
  coverUrl?: unknown;
  socialCopy?: unknown;
}

export async function GET() {
  try {
    const outputDir = path.join(publicRoot(), "output");
    if (!existsSync(outputDir)) {
      return Response.json({ items: [] });
    }

    const entries = await readdir(outputDir, { withFileTypes: true });
    const mp4Files = entries.filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".mp4"),
    );

    const items = await Promise.all(
      mp4Files.map(async (entry): Promise<HistoryVideoItem | null> => {
        try {
          const mp4Path = path.join(outputDir, entry.name);
          const info = await stat(mp4Path);
          const meta = await readSidecarMetadata(outputDir, entry.name);
          const fallbackCoverName = entry.name.replace(/\.mp4$/i, "-cover.jpg");
          const fallbackCoverUrl = existsSync(path.join(outputDir, fallbackCoverName))
            ? `/output/${encodeURIComponent(fallbackCoverName)}`
            : undefined;
          const coverUrl = meta.coverUrl ?? fallbackCoverUrl;
          const srtName = entry.name.replace(/\.mp4$/i, ".srt");
          const srtUrl = existsSync(path.join(outputDir, srtName))
            ? `/output/${encodeURIComponent(srtName)}`
            : undefined;

          return {
            filename: entry.name,
            title: meta.title ?? entry.name,
            ...(meta.sourceUrl ? { sourceUrl: meta.sourceUrl } : {}),
            ...(meta.durationSec ? { durationSec: meta.durationSec } : {}),
            ...(meta.sceneCount ? { sceneCount: meta.sceneCount } : {}),
            ...(coverUrl ? { coverUrl } : {}),
            ...(srtUrl ? { srtUrl } : {}),
            ...(meta.socialCopy ? { socialCopy: meta.socialCopy } : {}),
            url: `/output/${encodeURIComponent(entry.name)}`,
            sizeMB: Number((info.size / (1024 * 1024)).toFixed(2)),
            createdAt: meta.createdAt ?? info.mtimeMs,
          };
        } catch {
          return null;
        }
      }),
    );

    const sorted = items
      .filter((item): item is HistoryVideoItem => item !== null)
      .sort((a, b) => b.createdAt - a.createdAt);

    return Response.json({ items: sorted });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không đọc được danh sách video đã xuất. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const filename = await extractFilename(request);
    if (!filename || !isSafeMp4Filename(filename)) {
      return Response.json(
        { error: "Tên file video không hợp lệ." },
        { status: 400 },
      );
    }

    const outputDir = path.join(publicRoot(), "output");
    const targetPath = path.join(outputDir, filename);
    const jsonPath = path.join(outputDir, filename.replace(/\.mp4$/i, ".json"));
    const srtPath = path.join(outputDir, filename.replace(/\.mp4$/i, ".srt"));
    const coverPath = path.join(outputDir, filename.replace(/\.mp4$/i, "-cover.jpg"));

    if (!existsSync(targetPath)) {
      return Response.json(
        { error: "Không tìm thấy file video để xóa." },
        { status: 404 },
      );
    }

    try {
      await rm(targetPath, {
        force: true,
        maxRetries: 3,
        retryDelay: 200,
      });
    } catch (error) {
      console.error(error);
      return Response.json(
        { error: "File đang được sử dụng hoặc bị khóa trên Windows. Vui lòng thử lại sau." },
        { status: 423 },
      );
    }

    try {
      await rm(jsonPath, { force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // Bỏ qua nếu file metadata không tồn tại hoặc đang bị khóa
    }

    try {
      await rm(srtPath, { force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // Bỏ qua nếu file phụ đề không tồn tại hoặc đang bị khóa
    }

    try {
      await rm(coverPath, { force: true, maxRetries: 3, retryDelay: 200 });
    } catch {
      // Bỏ qua nếu file ảnh bìa không tồn tại hoặc đang bị khóa
    }

    return Response.json({ ok: true, filename });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không thể xóa video. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

async function readSidecarMetadata(
  outputDir: string,
  mp4Filename: string,
): Promise<{
  title?: string;
  sourceUrl?: string;
  durationSec?: number;
  sceneCount?: number;
  createdAt?: number;
  coverUrl?: string;
  srtUrl?: string;
  socialCopy?: SocialCopy;
}> {
  const jsonPath = path.join(outputDir, mp4Filename.replace(/\.mp4$/i, ".json"));
  if (!existsSync(jsonPath)) {
    return {};
  }

  try {
    const raw = await readFile(jsonPath, "utf8");
    const parsed = JSON.parse(raw) as SidecarMetadata;

    const title =
      typeof parsed.title === "string" && parsed.title.trim() ? parsed.title.trim() : undefined;
    const sourceUrl =
      typeof parsed.sourceUrl === "string" && parsed.sourceUrl.trim()
        ? parsed.sourceUrl.trim()
        : undefined;
    const durationNum = Number(parsed.durationSec);
    const durationSec =
      Number.isFinite(durationNum) && durationNum > 0 ? Math.round(durationNum) : undefined;
    const sceneNum = Number(parsed.sceneCount);
    const sceneCount =
      Number.isFinite(sceneNum) && sceneNum > 0 ? Math.round(sceneNum) : undefined;
    const createdNum = Number(parsed.createdAt);
    const createdAt =
      Number.isFinite(createdNum) && createdNum > 0 ? createdNum : undefined;
    const coverUrl =
      typeof parsed.coverUrl === "string" && parsed.coverUrl.trim()
        ? parsed.coverUrl.trim()
        : undefined;
    const socialCopy = parseSidecarSocialCopy(parsed.socialCopy);

    return { title, sourceUrl, durationSec, sceneCount, createdAt, coverUrl, socialCopy };
  } catch {
    return {};
  }
}

function parseSidecarSocialCopy(value: unknown): SocialCopy | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const hooks = Array.isArray(record.hooks)
    ? record.hooks.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const caption = typeof record.caption === "string" ? record.caption.trim() : "";
  const hashtags = Array.isArray(record.hashtags)
    ? record.hashtags.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
  const pinnedComment =
    typeof record.pinnedComment === "string" && record.pinnedComment.trim()
      ? record.pinnedComment.trim()
      : undefined;
  if (hooks.length === 0 || !caption) {
    return undefined;
  }
  return { hooks, caption, hashtags, ...(pinnedComment ? { pinnedComment } : {}) };
}

async function extractFilename(request: Request): Promise<string | null> {
  const url = new URL(request.url);
  const fromQuery = url.searchParams.get("filename")?.trim();
  if (fromQuery) {
    return fromQuery;
  }

  try {
    const body: unknown = await request.json();
    if (body && typeof body === "object") {
      const value = (body as Record<string, unknown>).filename;
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }
  } catch {
    return null;
  }

  return null;
}

function isSafeMp4Filename(filename: string): boolean {
  if (!filename || filename.includes("..") || filename.includes("/") || filename.includes("\\")) {
    return false;
  }
  const base = path.basename(filename);
  return base === filename && base.toLowerCase().endsWith(".mp4");
}

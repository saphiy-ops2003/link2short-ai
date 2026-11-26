import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { publicRoot } from "@/lib/jobs";

const MIME_TYPES: Record<string, string> = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".m4a": "audio/mp4",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".srt": "text/plain; charset=utf-8",
  ".json": "application/json; charset=utf-8",
};

function getContentType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_TYPES[ext] ?? "application/octet-stream";
}

function resolveSafePath(subdir: string, slug: string[]): string | null {
  if (!slug.length) {
    return null;
  }
  for (const segment of slug) {
    if (!segment || segment === "." || segment === ".." || segment.includes("\0")) {
      return null;
    }
  }
  const baseDir = path.resolve(publicRoot(), subdir);
  const target = path.resolve(baseDir, ...slug);
  if (!target.startsWith(`${baseDir}${path.sep}`)) {
    return null;
  }
  return target;
}

/**
 * Phục vụ tệp tĩnh được tạo lúc chạy (runtime) trong thư mục public/ cho chế độ production (`next start`).
 */
export async function servePublicFile(
  subdir: string,
  slug: string[],
  request: Request,
): Promise<Response> {
  const filePath = resolveSafePath(subdir, slug);
  if (!filePath) {
    return new Response("Đường dẫn không hợp lệ", { status: 400 });
  }

  let stat: fs.Stats;
  try {
    stat = await fsp.stat(filePath);
  } catch {
    return new Response("Không tìm thấy tệp", { status: 404 });
  }

  if (!stat.isFile()) {
    return new Response("Không tìm thấy tệp", { status: 404 });
  }

  const totalSize = stat.size;
  const contentType = getContentType(filePath);
  const isHead = request.method.toUpperCase() === "HEAD";
  const rangeHeader = request.headers.get("range");

  if (rangeHeader && totalSize > 0) {
    const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
    if (!match) {
      return new Response("Range không hợp lệ", {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    const startStr = match[1];
    const endStr = match[2];
    let start = startStr ? Number.parseInt(startStr, 10) : 0;
    let end = endStr ? Number.parseInt(endStr, 10) : totalSize - 1;

    if (!startStr && endStr) {
      const suffixLength = Number.parseInt(endStr, 10);
      start = Math.max(0, totalSize - suffixLength);
      end = totalSize - 1;
    }

    if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
      return new Response("Range không hợp lệ", {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    end = Math.min(end, totalSize - 1);
    const chunkSize = end - start + 1;
    const headers = {
      "Content-Type": contentType,
      "Content-Length": String(chunkSize),
      "Content-Range": `bytes ${start}-${end}/${totalSize}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };

    if (isHead) {
      return new Response(null, { status: 206, headers });
    }

    const stream = fs.createReadStream(filePath, { start, end });
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      status: 206,
      headers,
    });
  }

  const headers = {
    "Content-Type": contentType,
    "Content-Length": String(totalSize),
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
  };

  if (isHead) {
    return new Response(null, { status: 200, headers });
  }

  const stream = fs.createReadStream(filePath);
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status: 200,
    headers,
  });
}

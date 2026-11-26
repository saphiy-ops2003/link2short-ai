import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { jobTempDir, publicUrl } from "@/lib/jobs";
import type { ImageOrientation } from "@/types/video";

export interface ExtractedArticleImage {
  index: number;
  url: string;
  caption: string;
  orientation?: ImageOrientation;
}

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const BLOCKED_KEYWORDS = [
  "logo",
  "icon",
  "avatar",
  "banner",
  "ads",
  "advert",
  "tracking",
  "pixel",
  "sprite",
  "badge",
  "emoji",
  "placeholder",
  "blank",
];

const MIN_IMAGE_WIDTH = 300;
const MIN_IMAGE_BYTES = 6 * 1024;

export async function extractArticleImages(
  sourceUrl: string,
  jobId: string,
  maxImages = 10,
): Promise<ExtractedArticleImage[]> {
  let html: string;
  try {
    const response = await fetch(sourceUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    if (!response.ok) {
      return [];
    }
    html = await response.text();
  } catch {
    return [];
  }

  const candidates = collectCandidateImages(html, sourceUrl).slice(0, maxImages + 4);
  if (candidates.length === 0) {
    return [];
  }

  const directory = jobTempDir(jobId);
  await mkdir(directory, { recursive: true });

  const saved: ExtractedArticleImage[] = [];

  for (const candidate of candidates) {
    if (saved.length >= maxImages) {
      break;
    }

    const buffer = await downloadValidImage(candidate.url, sourceUrl);
    if (!buffer) {
      continue;
    }

    const dims = readImageDimensions(buffer);
    const orientation = dims ? classifyOrientation(dims.width, dims.height) : undefined;

    const fileIndex = saved.length + 1;
    const fileName = `article-${fileIndex}.jpg`;
    await writeFile(path.join(directory, fileName), buffer);
    saved.push({
      index: saved.length,
      url: publicUrl(path.join("temp", jobId, fileName)),
      caption: candidate.caption,
      orientation,
    });
  }

  return saved;
}

function collectCandidateImages(
  html: string,
  sourceUrl: string,
): Array<{ url: string; caption: string }> {
  const mainHtml = extractMainRegion(html);
  const seen = new Set<string>();
  const results: Array<{ url: string; caption: string }> = [];

  const addCandidate = (rawUrl: string | undefined, caption: string) => {
    if (!rawUrl) {
      return;
    }
    const resolved = resolveCandidateUrl(rawUrl, sourceUrl);
    if (!resolved || seen.has(resolved)) {
      return;
    }
    seen.add(resolved);
    results.push({ url: resolved, caption: caption.replace(/\s+/g, " ").trim().slice(0, 200) });
  };

  const imgRegex = /<img\b[^>]*>/gi;
  let match: RegExpExecArray | null;
  while ((match = imgRegex.exec(mainHtml)) !== null) {
    const tag = match[0];
    const srcset = readAttr(tag, "data-srcset") ?? readAttr(tag, "srcset");
    const bestFromSrcset = srcset ? pickLargestSrcsetUrl(srcset) : undefined;
    const candidateUrl =
      readAttr(tag, "data-original") ??
      readAttr(tag, "data-src") ??
      readAttr(tag, "data-lazy-src") ??
      bestFromSrcset ??
      readAttr(tag, "src");

    const alt = readAttr(tag, "alt") ?? readAttr(tag, "title") ?? "";
    const nearbyHtml = mainHtml.slice(match.index, Math.min(mainHtml.length, match.index + 900));
    const captionText = extractNearbyCaption(nearbyHtml) || alt;

    addCandidate(candidateUrl, captionText);
  }

  if (results.length === 0) {
    const metaTags = html.match(/<meta\b[^>]*>/gi) ?? [];
    let ogImage: string | undefined;
    let ogTitle = "";
    for (const tag of metaTags) {
      const prop = (readAttr(tag, "property") ?? readAttr(tag, "name") ?? "").toLowerCase();
      if ((prop === "og:image" || prop === "twitter:image") && !ogImage) {
        ogImage = readAttr(tag, "content");
      }
      if (prop === "og:title" && !ogTitle) {
        ogTitle = readAttr(tag, "content") ?? "";
      }
    }
    if (ogImage) {
      addCandidate(ogImage, ogTitle);
    }
  }

  return results;
}

function extractNearbyCaption(snippet: string): string {
  const patterns = [
    /<figcaption\b[^>]*>([\s\S]*?)<\/figcaption>/i,
    /<(?:p|div|span|td)\b[^>]*class=["'][^"']*(?:tplCaption|ImageCaption|image-caption|caption|fig-caption)[^"']*["'][^>]*>([\s\S]*?)<\/(?:p|div|span|td)>/i,
  ];
  for (const pattern of patterns) {
    const match = snippet.match(pattern);
    if (match?.[1]) {
      const text = match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (text.length >= 4) {
        return text;
      }
    }
  }
  return "";
}

function extractMainRegion(html: string): string {
  const patterns = [
    /<div[^>]+class=["'][^"']*(?:fck_detail|article-content|detail-content|entry-content|post-content)[^"']*["'][^>]*>([\s\S]*?)<\/article>/i,
    /<article\b[^>]*>([\s\S]*?)<\/article>/i,
    /<main\b[^>]*>([\s\S]*?)<\/main>/i,
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1] && match[1].length > 200) {
      return match[1];
    }
  }

  const classSection = html.match(
    /<div[^>]+class=["'][^"']*(?:fck_detail|article-content|detail-content)[^"']*["'][^>]*>([\s\S]{200,45000})/i,
  );
  if (classSection?.[1]) {
    return classSection[1];
  }

  return html;
}

function readAttr(tag: string, attr: string): string | undefined {
  const regex = new RegExp(`\\b${attr}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const match = tag.match(regex);
  const value = match?.[1] ?? match?.[2] ?? match?.[3];
  return value?.trim() || undefined;
}

function pickLargestSrcsetUrl(srcset: string): string | undefined {
  let bestUrl: string | undefined;
  let bestScore = -1;

  for (const part of srcset.split(",")) {
    const tokens = part.trim().split(/\s+/);
    const url = tokens[0];
    if (!url) {
      continue;
    }
    const descriptor = tokens[1] ?? "";
    const widthMatch = descriptor.match(/^(\d+)w$/i);
    const densityMatch = descriptor.match(/^([\d.]+)x$/i);
    const score = widthMatch
      ? Number(widthMatch[1])
      : densityMatch
        ? Number(densityMatch[1]) * 1000
        : 0;
    if (score >= bestScore) {
      bestScore = score;
      bestUrl = url;
    }
  }

  return bestUrl;
}

function resolveCandidateUrl(raw: string, sourceUrl: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("data:") || trimmed.startsWith("blob:")) {
    return null;
  }

  let absolute: string;
  try {
    absolute = new URL(trimmed, sourceUrl).toString();
  } catch {
    return null;
  }

  if (!/^https?:\/\//i.test(absolute)) {
    return null;
  }

  const lower = absolute.toLowerCase();
  if (/\.(svg|gif)(\?|#|$)/i.test(lower)) {
    return null;
  }

  if (BLOCKED_KEYWORDS.some((keyword) => lower.includes(keyword))) {
    return null;
  }

  return absolute;
}

async function downloadValidImage(imageUrl: string, sourceUrl: string): Promise<Buffer | null> {
  try {
    const response = await fetch(imageUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        Referer: sourceUrl,
        Accept: "image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(10_000),
      cache: "no-store",
    });

    if (!response.ok) {
      return null;
    }

    const type = (response.headers.get("content-type") ?? "").toLowerCase();
    if (!type.startsWith("image/") || type.includes("svg") || type.includes("gif")) {
      return null;
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length < MIN_IMAGE_BYTES) {
      return null;
    }

    const dims = readImageDimensions(buffer);
    if (dims && dims.width < MIN_IMAGE_WIDTH) {
      return null;
    }

    return buffer;
  } catch {
    return null;
  }
}

export function classifyOrientation(width: number, height: number): ImageOrientation {
  const ratio = width / Math.max(1, height);
  if (ratio <= 0.85) {
    return "vertical";
  }
  if (ratio <= 1.18) {
    return "square";
  }
  return "landscape";
}

export function readImageDimensions(buffer: Buffer): { width: number; height: number } | null {
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return {
      width: buffer.readUInt32BE(16),
      height: buffer.readUInt32BE(20),
    };
  }

  if (buffer.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8) {
    let offset = 2;
    while (offset + 8 < buffer.length) {
      if (buffer[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buffer[offset + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) {
        offset += 2;
        continue;
      }
      if (offset + 3 >= buffer.length) {
        break;
      }
      const segmentLength = buffer.readUInt16BE(offset + 2);
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (offset + 9 < buffer.length) {
          return {
            height: buffer.readUInt16BE(offset + 5),
            width: buffer.readUInt16BE(offset + 7),
          };
        }
      }
      if (segmentLength < 2) {
        break;
      }
      offset += 2 + segmentLength;
    }
  }

  if (
    buffer.length >= 30 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X") {
      return {
        width: 1 + buffer.readUIntLE(24, 3),
        height: 1 + buffer.readUIntLE(27, 3),
      };
    }
    if (chunk === "VP8 " && buffer.length >= 30) {
      return {
        width: buffer.readUInt16LE(26) & 0x3fff,
        height: buffer.readUInt16LE(28) & 0x3fff,
      };
    }
    if (chunk === "VP8L" && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
  }

  return null;
}

export function readImageWidth(buffer: Buffer): number | null {
  return readImageDimensions(buffer)?.width ?? null;
}

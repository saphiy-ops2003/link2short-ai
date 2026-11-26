import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { classifyOrientation, readImageDimensions } from "@/lib/extract-article-images";
import { jobTempDir, publicUrl } from "@/lib/jobs";
import { normalizeVietnamese } from "@/lib/text-search-utils";
import type { ImageOrientation, WebImageCandidate } from "@/types/video";

export type { WebImageCandidate };

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const BLOCKED_KEYWORDS = [
  "banner",
  "ads",
  "advert",
  "quang-cao",
  "khuyen-mai",
  "nha-cai",
  "ca-cuoc",
  "ty-le-keo",
  "soi-keo",
  "livestream-link",
  "logo",
  "icon",
  "avatar",
  "button",
  "widget",
  "popup",
  "shutterstock",
  "gettyimages",
  "alamy",
  "istockphoto",
  "123rf",
  "dreamstime",
  "depositphotos",
  "vecteezy",
  "istock",
];

const MIN_DIMENSION = 450;
const MIN_WEB_IMAGE_BYTES = 8 * 1024;

interface RawSearchHit {
  url: string;
  width: number;
  height: number;
  title?: string;
}

const QUERY_STOPWORDS = new Set([
  "va",
  "cua",
  "cho",
  "voi",
  "trong",
  "khi",
  "sau",
  "truoc",
  "ve",
  "tai",
  "tren",
  "duoi",
  "nhung",
  "cac",
  "mot",
  "nay",
  "the",
  "and",
  "for",
  "with",
  "from",
]);

function extractQueryTokens(query: string): string[] {
  return Array.from(
    new Set(
      normalizeVietnamese(query)
        .split(/[^a-z0-9]+/)
        .filter((token) => token.length >= 2 && !QUERY_STOPWORDS.has(token)),
    ),
  );
}

export async function searchWebImages(
  query: string,
  limit = 8,
  options?: { excludeUrls?: Set<string> },
): Promise<WebImageCandidate[]> {
  const cleanQuery = query.replace(/\s+/g, " ").trim();
  if (!cleanQuery) {
    return [];
  }

  const effectiveQuery = /-banner\b/i.test(cleanQuery)
    ? cleanQuery
    : `${cleanQuery} -banner -logo -ads -infographic`;
  const queryTokens = extractQueryTokens(cleanQuery);

  let rawHits: RawSearchHit[] = [];

  const serperKey = process.env.SERPER_API_KEY?.trim();
  if (serperKey) {
    rawHits = await searchSerperImages(effectiveQuery, serperKey, limit + 10);
  }

  if (rawHits.length === 0) {
    rawHits = await searchBingImages(effectiveQuery, limit + 12);
  }

  if (rawHits.length === 0) {
    rawHits = await searchDuckDuckGoImages(effectiveQuery, limit + 10);
  }

  const seen = new Set<string>();
  const scored: WebImageCandidate[] = [];

  for (const hit of rawHits) {
    if (seen.has(hit.url) || options?.excludeUrls?.has(hit.url)) {
      continue;
    }
    const candidate = scoreImageCandidate(hit, queryTokens);
    if (!candidate) {
      continue;
    }
    seen.add(hit.url);
    scored.push(candidate);
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

export function scoreImageCandidate(
  hit: RawSearchHit,
  queryTokens: string[] = [],
): WebImageCandidate | null {
  if (!isAllowedImageText(hit.url, hit.title)) {
    return null;
  }

  const width = hit.width;
  const height = hit.height;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < MIN_DIMENSION || height < MIN_DIMENSION) {
    return null;
  }

  const aspectRatio = Number((width / height).toFixed(3));
  if (aspectRatio > 2.15 || aspectRatio < 0.42) {
    return null;
  }

  const orientation = classifyOrientation(width, height);
  let score = orientation === "vertical" ? 100 : orientation === "square" ? 65 : 25;

  const minSide = Math.min(width, height);
  score += Math.min(20, Math.round((minSide / 800) * 20));

  if (queryTokens.length > 0) {
    const searchable = normalizeVietnamese(`${hit.title ?? ""} ${hit.url}`);
    let matchedCount = 0;
    for (const token of queryTokens) {
      if (searchable.includes(token)) {
        matchedCount += 1;
      }
    }
    if (matchedCount > 0) {
      const matchRatio = matchedCount / queryTokens.length;
      score += Math.round(matchRatio * 120);
    } else if (hit.title && hit.title.trim().length > 0) {
      // Penalize candidates whose title has zero overlap with the search query
      score -= 60;
    }
  }

  return {
    url: hit.url,
    width,
    height,
    aspectRatio,
    orientation,
    score,
    ...(hit.title ? { title: hit.title } : {}),
  };
}

async function searchSerperImages(
  query: string,
  apiKey: string,
  limit: number,
): Promise<RawSearchHit[]> {
  try {
    const response = await fetch("https://google.serper.dev/images", {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ q: query, num: Math.min(20, limit) }),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      return [];
    }
    const payload = (await response.json()) as {
      images?: Array<{
        imageUrl?: string;
        imageWidth?: number;
        imageHeight?: number;
        title?: string;
      }>;
    };

    const hits: RawSearchHit[] = [];
    for (const item of payload.images ?? []) {
      if (!item.imageUrl || !item.imageWidth || !item.imageHeight) {
        continue;
      }
      hits.push({
        url: item.imageUrl,
        width: item.imageWidth,
        height: item.imageHeight,
        title: item.title,
      });
    }
    return hits;
  } catch {
    return [];
  }
}

async function searchBingImages(query: string, limit: number): Promise<RawSearchHit[]> {
  try {
    const url = `https://www.bing.com/images/search?q=${encodeURIComponent(query)}&form=HDRSC2&first=1`;
    const response = await fetch(url, {
      headers: {
        "User-Agent": BROWSER_UA,
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(7_000),
      cache: "no-store",
    });
    if (!response.ok) {
      return [];
    }
    const html = await response.text();
    const hits: RawSearchHit[] = [];

    const blockRegex = /class="iusc"[^>]*m="([^"]+)"/gi;
    let match: RegExpExecArray | null;
    while ((match = blockRegex.exec(html)) !== null) {
      try {
        const decoded = match[1]
          .replace(/&quot;/g, '"')
          .replace(/&amp;/g, "&");
        const meta = JSON.parse(decoded) as {
          murl?: string;
          t?: string;
        };
        const snippet = html.slice(match.index, Math.min(html.length, match.index + 600));
        const sizeMatch = snippet.match(/(\d{3,4})\s*(?:x|×)\s*(\d{3,4})/i);
        const w = sizeMatch ? Number(sizeMatch[1]) : 800;
        const h = sizeMatch ? Number(sizeMatch[2]) : 600;
        if (meta.murl) {
          hits.push({ url: meta.murl, width: w, height: h, title: meta.t });
          if (hits.length >= limit) {
            break;
          }
        }
      } catch {
        // ignore malformed block
      }
    }

    if (hits.length === 0) {
      const murlRegex = /(?:&quot;|")murl(?:&quot;|")\s*:\s*(?:&quot;|")([^"&]+)(?:&quot;|")/gi;
      let m: RegExpExecArray | null;
      while ((m = murlRegex.exec(html)) !== null) {
        const candidateUrl = m[1].replace(/\\u002f/gi, "/").replace(/\\\//g, "/").trim();
        hits.push({ url: candidateUrl, width: 800, height: 600 });
        if (hits.length >= limit) {
          break;
        }
      }
    }

    return hits;
  } catch {
    return [];
  }
}

async function searchDuckDuckGoImages(query: string, limit: number): Promise<RawSearchHit[]> {
  try {
    const initRes = await fetch(
      `https://duckduckgo.com/?q=${encodeURIComponent(query)}&iax=images&ia=images`,
      {
        headers: { "User-Agent": BROWSER_UA },
        signal: AbortSignal.timeout(6_000),
        cache: "no-store",
      },
    );
    if (!initRes.ok) {
      return [];
    }
    const initHtml = await initRes.text();
    const vqd = initHtml.match(/vqd=["']?([0-9-]+)["']?/i)?.[1];
    if (!vqd) {
      return [];
    }

    const apiRes = await fetch(
      `https://duckduckgo.com/i.js?l=vn-vi&o=json&q=${encodeURIComponent(query)}&vqd=${encodeURIComponent(vqd)}&f=,,,&p=1`,
      {
        headers: {
          "User-Agent": BROWSER_UA,
          Referer: "https://duckduckgo.com/",
        },
        signal: AbortSignal.timeout(6_000),
        cache: "no-store",
      },
    );
    if (!apiRes.ok) {
      return [];
    }
    const payload = (await apiRes.json()) as {
      results?: Array<{ image?: string; width?: number; height?: number; title?: string }>;
    };

    const hits: RawSearchHit[] = [];
    for (const item of payload.results ?? []) {
      if (item.image && item.width && item.height) {
        hits.push({
          url: item.image,
          width: item.width,
          height: item.height,
          title: item.title,
        });
        if (hits.length >= limit) {
          break;
        }
      }
    }
    return hits;
  } catch {
    return [];
  }
}

function normalizeForFilter(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function isAllowedImageText(rawUrl: string, title?: string): boolean {
  if (!/^https?:\/\//i.test(rawUrl)) {
    return false;
  }
  const lowerUrl = rawUrl.toLowerCase();
  if (/\.(svg|gif)(\?|#|$)/i.test(lowerUrl)) {
    return false;
  }
  const combined = normalizeForFilter(`${rawUrl} ${title ?? ""}`);
  return !BLOCKED_KEYWORDS.some((keyword) => combined.includes(keyword));
}

export interface DownloadedTempImage {
  url: string;
  orientation?: ImageOrientation;
}

export async function downloadImageToTemp(
  imageUrl: string,
  jobId: string,
  prefix: string,
): Promise<DownloadedTempImage | null> {
  if (!isAllowedImageText(imageUrl)) {
    return null;
  }

  try {
    const response = await fetch(imageUrl, {
      headers: {
        "User-Agent": BROWSER_UA,
        Accept: "image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(6_000),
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
    if (buffer.length < MIN_WEB_IMAGE_BYTES) {
      return null;
    }

    const dims = readImageDimensions(buffer);
    let orientation: ImageOrientation | undefined;
    if (dims) {
      if (dims.width < MIN_DIMENSION || dims.height < MIN_DIMENSION) {
        return null;
      }
      const ratio = dims.width / dims.height;
      if (ratio > 2.15 || ratio < 0.42) {
        return null;
      }
      orientation = classifyOrientation(dims.width, dims.height);
    }

    const directory = jobTempDir(jobId);
    await mkdir(directory, { recursive: true });

    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "search-scene";
    const fileName = `${safePrefix}-${Date.now()}.jpg`;
    await writeFile(path.join(directory, fileName), buffer);

    return {
      url: publicUrl(path.join("temp", jobId, fileName)),
      orientation,
    };
  } catch {
    return null;
  }
}

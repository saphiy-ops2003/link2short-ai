import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  clusterRelatedNewsArticles,
  scoreNewsClustersWithAI,
} from "@/lib/editorial-triage";
import { publicRoot } from "@/lib/jobs";
import { normalizeNewsUrl } from "@/lib/news-url";
import { normalizeVietnamese } from "@/lib/text-search-utils";
import type { TrendingNewsItem } from "@/types/video";

export type { TrendingNewsItem };
export type NewsSourceName =
  | "VnExpress"
  | "Thethao247"
  | "Bongdaplus"
  | "VTV"
  | string;

const RSS_FEEDS: Array<{ source: NewsSourceName; url: string }> = [
  { source: "VnExpress", url: "https://vnexpress.net/rss/the-thao.rss" },
  { source: "Thethao247", url: "https://thethao247.vn/trang-chu.rss" },
  { source: "Bongdaplus", url: "https://bongdaplus.vn/rss/trang-chu.rss" },
  { source: "VTV", url: "https://vtv.vn/the-thao.rss" },
];

const CACHE_TTL_MS = 10 * 60 * 1000;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

let rssCache: { items: TrendingNewsItem[]; cachedAt: number } | null = null;

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const forceRefresh = searchParams.get("refresh") === "1";
    const query = searchParams.get("q")?.trim() ?? "";

    const [{ completedUrls, completedTitles }, rawRssItems] = await Promise.all([
      readCompletedVideos(),
      loadRawRssItems(forceRefresh),
    ]);

    let sourceItems: TrendingNewsItem[];
    if (query) {
      const normQuery = normalizeVietnamese(query);
      const serperItems = await searchSerperNews(query);
      const rssMatches = rawRssItems.filter((item) =>
        normalizeVietnamese(`${item.title} ${item.summary}`).includes(normQuery),
      );
      sourceItems = [...serperItems, ...rssMatches];
    } else {
      sourceItems = rawRssItems;
    }

    const seenUrls = new Set<string>();
    const seenTitles = new Set<string>();
    const filtered: TrendingNewsItem[] = [];

    for (const item of sourceItems) {
      const normUrl = normalizeNewsUrl(item.link);
      const normTitle = normalizeTitle(item.title);
      if (!normUrl || !normTitle) {
        continue;
      }
      if (completedUrls.has(normUrl) || completedTitles.has(normTitle)) {
        continue;
      }
      if (seenUrls.has(normUrl) || seenTitles.has(normTitle)) {
        continue;
      }
      seenUrls.add(normUrl);
      seenTitles.add(normTitle);
      const isVk = isVietKieuPriority(item);
      filtered.push({
        ...item,
        url: item.link,
        nicheTag: isVk ? "viet-kieu" : "general",
        priorityScore: (isVk ? 100 : 0) + (item.priorityScore ?? 0),
      });
    }

    filtered.sort((a, b) => b.publishedAt - a.publishedAt);

    const topItems = filtered.slice(0, 60);
    const rawClusters = clusterRelatedNewsArticles(topItems);
    const scoredClusters = await scoreNewsClustersWithAI(rawClusters);
    const clusters = [...scoredClusters].sort(
      (a, b) => b.primaryArticle.publishedAt - a.primaryArticle.publishedAt,
    );
    const prioritizedItems = clusters.map((cluster) => ({
      ...cluster.primaryArticle,
      priorityScore: cluster.editorialScore.totalScore,
    }));

    return Response.json({
      items: prioritizedItems,
      clusters,
      query: query || undefined,
      cachedAt: rssCache?.cachedAt ?? Date.now(),
    });
  } catch (error) {
    console.error(error);
    return Response.json(
      { error: "Không tải được tin thể thao hôm nay. Vui lòng thử lại." },
      { status: 500 },
    );
  }
}

const BLOCKED_SOCIAL_HOSTS = [
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "facebook.com",
  "instagram.com",
];

interface SerperNewsItem {
  title?: string;
  link?: string;
  snippet?: string;
  date?: string;
  source?: string;
  imageUrl?: string;
}

async function searchSerperNews(query: string): Promise<TrendingNewsItem[]> {
  const apiKey = process.env.SERPER_API_KEY?.trim();
  if (!apiKey) {
    return [];
  }

  try {
    const response = await fetch("https://google.serper.dev/news", {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        q: `${query} bóng đá`,
        gl: "vn",
        hl: "vi",
        tbs: "qdr:w",
        num: 20,
      }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });

    if (!response.ok) {
      return [];
    }

    const payload = (await response.json()) as { news?: SerperNewsItem[] };
    const results: TrendingNewsItem[] = [];

    for (const entry of payload.news ?? []) {
      const title = entry.title?.trim();
      const link = entry.link?.trim();
      if (!title || !link || !/^https?:\/\//i.test(link)) {
        continue;
      }

      try {
        const hostname = new URL(link).hostname.toLowerCase();
        if (BLOCKED_SOCIAL_HOSTS.some((host) => hostname.includes(host))) {
          continue;
        }
      } catch {
        continue;
      }

      const parsedDate = entry.date ? Date.parse(entry.date) : NaN;
      results.push({
        title,
        link,
        url: link,
        summary: (entry.snippet ?? "").trim().slice(0, 140),
        ...(entry.imageUrl && /^https?:\/\//i.test(entry.imageUrl)
          ? { thumbnail: entry.imageUrl }
          : {}),
        source: entry.source?.trim() || "Báo Việt",
        publishedAt: Number.isFinite(parsedDate) ? parsedDate : Date.now(),
        priorityScore: 10,
      });
    }

    return results;
  } catch (error) {
    console.warn("[trending-news] Serper news search error:", error);
    return [];
  }
}

async function loadRawRssItems(forceRefresh: boolean): Promise<TrendingNewsItem[]> {
  const now = Date.now();
  if (!forceRefresh && rssCache && now - rssCache.cachedAt < CACHE_TTL_MS) {
    return rssCache.items;
  }

  const settled = await Promise.allSettled(
    RSS_FEEDS.map((feed) => fetchRssFeed(feed.source, feed.url)),
  );

  const combined: TrendingNewsItem[] = [];
  for (const result of settled) {
    if (result.status === "fulfilled") {
      combined.push(...result.value);
    }
  }

  combined.sort((a, b) => b.publishedAt - a.publishedAt);
  rssCache = { items: combined, cachedAt: Date.now() };
  return combined;
}

async function fetchRssFeed(source: NewsSourceName, url: string): Promise<TrendingNewsItem[]> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": BROWSER_UA,
      Accept: "application/rss+xml, application/xml, text/xml, */*",
    },
    signal: AbortSignal.timeout(6000),
    cache: "no-store",
  });
  if (!response.ok) {
    return [];
  }

  const xml = await response.text();
  return parseRssItems(xml, source);
}

function parseRssItems(xml: string, source: NewsSourceName): TrendingNewsItem[] {
  const itemMatches = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) ?? [];
  const items: TrendingNewsItem[] = [];

  for (const block of itemMatches) {
    const rawTitle = extractTag(block, "title");
    const rawLink = extractTag(block, "link");
    if (!rawTitle || !rawLink) {
      continue;
    }

    const title = cleanText(rawTitle);
    const link = decodeEntities(stripCdata(rawLink)).trim();
    if (!title || !/^https?:\/\//i.test(link)) {
      continue;
    }

    const rawDesc = extractTag(block, "description") ?? extractTag(block, "content:encoded") ?? "";
    const summary = cleanText(rawDesc).slice(0, 140);
    const thumbnail = extractThumbnail(block, rawDesc, link);
    const pubDateStr = extractTag(block, "pubDate") ?? "";
    const parsedDate = Date.parse(stripCdata(pubDateStr));
    const publishedAt = Number.isFinite(parsedDate) ? parsedDate : Date.now();

    items.push({
      title,
      link,
      summary,
      ...(thumbnail ? { thumbnail } : {}),
      source,
      publishedAt,
    });
  }

  return items;
}

function extractTag(block: string, tagName: string): string | undefined {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`<${escaped}\\b[^>]*>([\\s\\S]*?)<\\/${escaped}>`, "i");
  return block.match(regex)?.[1];
}

function extractThumbnail(block: string, rawDesc: string, baseLink: string): string | undefined {
  const enclosure = block.match(/<enclosure\b[^>]*url=["']([^"']+)["'][^>]*>/i)?.[1];
  const media = block.match(/<media:content\b[^>]*url=["']([^"']+)["'][^>]*>/i)?.[1];
  const decodedDesc = decodeEntities(stripCdata(rawDesc));
  const imgSrc = decodedDesc.match(/<img\b[^>]*src=["']([^"']+)["'][^>]*>/i)?.[1];

  const candidate = enclosure ?? media ?? imgSrc;
  if (!candidate) {
    return undefined;
  }

  try {
    const absolute = new URL(candidate.trim(), baseLink).toString();
    return /^https?:\/\//i.test(absolute) ? absolute : undefined;
  } catch {
    return undefined;
  }
}

function stripCdata(value: string): string {
  return value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1").trim();
}

function decodeEntities(value: string): string {
  return value
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function cleanText(value: string): string {
  const withoutCdata = stripCdata(value);
  const decoded = decodeEntities(withoutCdata);
  const withoutHtml = decoded.replace(/<[^>]+>/g, " ");
  return decodeEntities(withoutHtml).replace(/\s+/g, " ").trim();
}

const VIET_KIEU_PRIORITY_KEYWORDS = [
  "việt kiều",
  "viet kieu",
  "nhập tịch",
  "filip nguyễn",
  "patrik lê giang",
  "jason pendant",
  "viktor lê",
  "chung nguyen do",
  "brandon ly",
  "bryan ly",
  "aymeric",
  "faurand",
  "adriano schmidt",
  "zan nguyen",
  "đặng văn lâm",
  "nguyễn filip",
];

function isVietKieuPriority(item: TrendingNewsItem): boolean {
  const haystack = `${item.title} ${item.summary}`.toLowerCase();
  return VIET_KIEU_PRIORITY_KEYWORDS.some((kw) => haystack.includes(kw));
}

function normalizeTitle(title: string): string {
  return title.replace(/\s+/g, " ").trim().toLowerCase();
}

async function readCompletedVideos(): Promise<{
  completedUrls: Set<string>;
  completedTitles: Set<string>;
}> {
  const completedUrls = new Set<string>();
  const completedTitles = new Set<string>();
  const outputDir = path.join(publicRoot(), "output");

  if (!existsSync(outputDir)) {
    return { completedUrls, completedTitles };
  }

  try {
    const entries = await readdir(outputDir, { withFileTypes: true });
    const jsonFiles = entries.filter(
      (entry) => entry.isFile() && entry.name.toLowerCase().endsWith(".json"),
    );

    await Promise.all(
      jsonFiles.map(async (entry) => {
        try {
          const raw = await readFile(path.join(outputDir, entry.name), "utf8");
          const parsed = JSON.parse(raw) as { sourceUrl?: unknown; title?: unknown };
          if (typeof parsed.sourceUrl === "string") {
            const norm = normalizeNewsUrl(parsed.sourceUrl);
            if (norm) {
              completedUrls.add(norm);
            }
          }
          if (typeof parsed.title === "string") {
            const normTitle = normalizeTitle(parsed.title);
            if (normTitle) {
              completedTitles.add(normTitle);
            }
          }
        } catch {
          // ignore malformed metadata json
        }
      }),
    );
  } catch {
    return { completedUrls, completedTitles };
  }

  return { completedUrls, completedTitles };
}

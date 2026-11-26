import { normalizeVietnamese } from "@/lib/text-search-utils";
import type { TrendingNewsItem, VerifiedSourceItem } from "@/types/video";

export interface MultiSourceInput {
  primaryTitle: string;
  primaryUrl: string;
  primaryContent: string;
  clusterArticles?: TrendingNewsItem[];
}

export interface MultiSourceContextResult {
  combinedContextText: string;
  sourcesUsed: VerifiedSourceItem[];
}

interface SerperNewsItem {
  title?: string;
  link?: string;
  snippet?: string;
  source?: string;
  date?: string;
}

interface SerperOrganicItem {
  title?: string;
  link?: string;
  snippet?: string;
}

interface RawCandidateSource {
  title: string;
  source: string;
  url: string;
  snippet: string;
  authorityTier: string;
  priority: number;
}

const BLOCKED_HOSTS = [
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "facebook.com",
  "fb.com",
  "instagram.com",
  "x.com",
  "twitter.com",
];

const TIER1_AUTHORITY_DOMAINS = [
  "vff.org.vn",
  "fifa.com",
  "the-afc.com",
  "transfermarkt.com",
  "transfermarkt.vn",
  "vnexpress.net",
  "tuoitre.vn",
  "thanhnien.vn",
  "bongdaplus.vn",
  "vietnamnet.vn",
  "dantri.com.vn",
  "laodong.vn",
  "nld.com.vn",
  "znews.vn",
];

const TIER2_AUTHORITY_DOMAINS = [
  "wikipedia.org",
  "vtv.vn",
  "vov.vn",
  "tienphong.vn",
  "thethao247.vn",
  "24h.com.vn",
  "soha.vn",
];

const RSS_FALLBACK_FEEDS: Array<{ source: string; url: string }> = [
  { source: "VnExpress", url: "https://vnexpress.net/rss/the-thao.rss" },
  { source: "Thethao247", url: "https://thethao247.vn/trang-chu.rss" },
  { source: "Bongdaplus", url: "https://bongdaplus.vn/rss/trang-chu.rss" },
  { source: "VTV", url: "https://vtv.vn/the-thao.rss" },
];

const VIET_KIEU_OR_TRANSFER_REGEX =
  /việt\s*kiều|nhập\s*tịch|quốc\s*tịch|hộ\s*chiếu|fifa|cư\s*trú|chuyển\s*nhượng|transfermarkt|gốc\s*việt|đt\s*việt\s*nam|đội\s*tuyển\s*việt\s*nam|v-league|ngoại\s*binh/i;

function normalizeUrlForCompare(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./i, "").toLowerCase();
    const pathname = parsed.pathname.replace(/\/+$/, "").toLowerCase();
    return `${host}${pathname}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

function isBlockedSocialUrl(rawUrl: string): boolean {
  try {
    const host = new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
    return BLOCKED_HOSTS.some((blocked) => host === blocked || host.endsWith(`.${blocked}`));
  } catch {
    return true;
  }
}

function extractSourceHost(rawUrl: string, explicitSource?: string): string {
  if (explicitSource?.trim()) {
    return explicitSource.trim();
  }
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, "");
  } catch {
    return "Nguồn báo";
  }
}

function scoreSourceAuthority(
  rawUrl: string,
  hasGoodSnippet: boolean,
): { score: number; authorityTier: string } {
  let host = "";
  try {
    host = new URL(rawUrl).hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return { score: 0, authorityTier: "Nguồn tham khảo" };
  }

  const isTier1 = TIER1_AUTHORITY_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
  if (isTier1) {
    return {
      score: 5 + (hasGoodSnippet ? 1 : 0),
      authorityTier: "Dữ liệu gốc / Báo chính thống",
    };
  }

  const isTier2 = TIER2_AUTHORITY_DOMAINS.some(
    (domain) => host === domain || host.endsWith(`.${domain}`),
  );
  if (isTier2) {
    return {
      score: 3 + (hasGoodSnippet ? 1 : 0),
      authorityTier: "Báo thể thao uy tín",
    };
  }

  return {
    score: 1 + (hasGoodSnippet ? 1 : 0),
    authorityTier: "Nguồn tham khảo",
  };
}

function extractCoreQuery(primaryTitle: string, primaryContent: string): string {
  const fallbackLine = primaryContent
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .find((line) => line.length >= 15);
  const rawTitle = (primaryTitle.trim() || fallbackLine || "").replace(/\s+/g, " ");

  const cleaned = rawTitle
    .replace(/[|–—•·“”"()[\]{}!?.,:;]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const words = cleaned.split(" ").filter((w) => w.length > 1);
  return words.slice(0, 8).join(" ");
}

function extractPlayerOrEntityName(primaryTitle: string, coreQuery: string): string {
  const properPhraseMatches = primaryTitle.match(
    /(?:\p{Lu}[\p{L}\p{N}-]+(?:\s+\p{Lu}[\p{L}\p{N}-]+){1,3})/gu,
  );
  if (properPhraseMatches && properPhraseMatches.length > 0) {
    const nonGeneric = properPhraseMatches.find(
      (phrase) =>
        !/^(Việt Nam|ĐT Việt Nam|HLV|V-League|World Cup|AFF Cup|ASEAN Cup|Sea Games)$/i.test(
          phrase.trim(),
        ),
    );
    if (nonGeneric) {
      return nonGeneric.trim();
    }
  }
  return coreQuery.split(" ").slice(0, 4).join(" ");
}

async function fetchSerperJson<T>(
  endpoint: "https://google.serper.dev/news" | "https://google.serper.dev/search",
  apiKey: string,
  payload: Record<string, unknown>,
): Promise<T | null> {
  try {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "X-API-KEY": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(4500),
      cache: "no-store",
    });
    if (!response.ok) {
      return null;
    }
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function extractRssTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return match?.[1] ? stripHtmlTags(match[1]) : "";
}

async function gatherFromVietnameseRss(
  coreQuery: string,
  playerName: string,
  seenUrls: Set<string>,
): Promise<RawCandidateSource[]> {
  const queryTokens = Array.from(
    new Set(
      normalizeVietnamese(`${coreQuery} ${playerName}`)
        .split(/\s+/)
        .filter((token) => token.length >= 3),
    ),
  );
  if (queryTokens.length === 0) {
    return [];
  }

  const feedResults = await Promise.all(
    RSS_FALLBACK_FEEDS.map(async (feed) => {
      try {
        const res = await fetch(feed.url, {
          signal: AbortSignal.timeout(3500),
          cache: "no-store",
        });
        if (!res.ok) {
          return [];
        }
        const xml = await res.text();
        const items = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];
        const matched: Array<RawCandidateSource & { matchScore: number }> = [];

        for (const itemBlock of items.slice(0, 25)) {
          const title = extractRssTag(itemBlock, "title");
          const url = extractRssTag(itemBlock, "link");
          const summary = extractRssTag(itemBlock, "description").slice(0, 450);
          if (!title || !url || isBlockedSocialUrl(url)) {
            continue;
          }
          const normUrl = normalizeUrlForCompare(url);
          if (seenUrls.has(normUrl)) {
            continue;
          }

          const haystack = normalizeVietnamese(`${title} ${summary}`);
          let matchCount = 0;
          for (const token of queryTokens) {
            if (haystack.includes(token)) {
              matchCount += 1;
            }
          }
          if (matchCount < 2) {
            continue;
          }

          const auth = scoreSourceAuthority(url, summary.length >= 60);
          matched.push({
            title,
            source: feed.source,
            url,
            snippet: summary || title,
            authorityTier: auth.authorityTier,
            priority: auth.score + matchCount,
            matchScore: matchCount,
          });
        }

        return matched;
      } catch {
        return [];
      }
    }),
  );

  return feedResults
    .flat()
    .sort((a, b) => b.matchScore - a.matchScore || b.priority - a.priority)
    .slice(0, 4);
}

async function fetchSupplementaryArticleText(
  articleUrl: string,
  fallbackSnippet: string,
  timeoutMs = 4000,
): Promise<string> {
  try {
    const response = await fetch(`https://r.jina.ai/${articleUrl}`, {
      headers: {
        Accept: "text/plain",
        "X-Return-Format": "markdown",
      },
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!response.ok) {
      return fallbackSnippet;
    }
    const text = (await response.text()).trim();
    if (text.length < 180 || /^warning:/i.test(text)) {
      return fallbackSnippet;
    }
    return text.replace(/\n{3,}/g, "\n\n").slice(0, 2500);
  } catch {
    return fallbackSnippet;
  }
}

function deduplicateParagraphs(texts: string[]): string[] {
  const seenParagraphs = new Set<string>();
  return texts.map((body) => {
    const paragraphs = body.split(/\n{2,}/);
    const unique: string[] = [];
    for (const para of paragraphs) {
      const clean = para.trim();
      const key = normalizeVietnamese(clean).slice(0, 120);
      if (!clean) {
        continue;
      }
      if (key.length >= 25 && seenParagraphs.has(key)) {
        continue;
      }
      if (key.length >= 25) {
        seenParagraphs.add(key);
      }
      unique.push(clean);
    }
    return unique.join("\n\n");
  });
}

/**
 * Thu thập ngữ cảnh đa nguồn:
 * 1. Serper News + Transfermarkt/Wikipedia (nếu có SERPER_API_KEY)
 * 2. Dự phòng qua RSS báo thể thao Việt Nam khi thiếu Serper hoặc chưa đủ nguồn
 * 3. Chấm điểm độ uy tín nguồn (Authority Ranking) & đọc toàn văn top 2 bài báo uy tín nhất
 */
export async function gatherMultiSourceContext({
  primaryTitle,
  primaryUrl,
  primaryContent,
  clusterArticles,
}: MultiSourceInput): Promise<MultiSourceContextResult> {
  const coreQuery = extractCoreQuery(primaryTitle, primaryContent);
  if (!coreQuery) {
    return { combinedContextText: "", sourcesUsed: [] };
  }

  const hasVietKieuOrTransferSignal = VIET_KIEU_OR_TRANSFER_REGEX.test(
    `${primaryTitle}\n${primaryContent.slice(0, 1500)}`,
  );
  const playerName = extractPlayerOrEntityName(primaryTitle, coreQuery);

  const primaryNormalized = normalizeUrlForCompare(primaryUrl);
  const seen = new Set<string>([primaryNormalized]);
  const candidates: RawCandidateSource[] = [];
  const preFetchedBodies = new Map<string, string>();

  // Bước 1: Cào song song toàn văn các bài báo nằm trong cụm sự kiện (clusterArticles)
  const clusterExtras = (clusterArticles ?? [])
    .filter((art) => {
      const norm = normalizeUrlForCompare(art.link);
      if (!norm || seen.has(norm) || isBlockedSocialUrl(art.link)) {
        return false;
      }
      seen.add(norm);
      return true;
    })
    .slice(0, 4);

  if (clusterExtras.length > 0) {
    const clusterResults = await Promise.allSettled(
      clusterExtras.map(async (art) => {
        const body = await fetchSupplementaryArticleText(
          art.link,
          art.summary || art.title,
          4000,
        );
        return { art, body };
      }),
    );

    for (const settled of clusterResults) {
      if (settled.status !== "fulfilled") {
        continue;
      }
      const { art, body } = settled.value;
      const auth = scoreSourceAuthority(art.link, body.length >= 120);
      preFetchedBodies.set(art.link, body);
      candidates.push({
        title: art.title,
        source: art.source || extractSourceHost(art.link),
        url: art.link,
        snippet: (art.summary || body).slice(0, 450),
        authorityTier: auth.authorityTier,
        priority: auth.score + 2,
      });
    }
  }

  const combinedClusterLen = Array.from(preFetchedBodies.values()).join("").length;
  const needsBioOrMoreSources =
    candidates.length < 2 ||
    (hasVietKieuOrTransferSignal && combinedClusterLen < 1200);

  const serperKey = process.env.SERPER_API_KEY?.trim();
  if (serperKey && needsBioOrMoreSources) {
    const newsPromise =
      candidates.length < 2
        ? fetchSerperJson<{ news?: SerperNewsItem[] }>(
            "https://google.serper.dev/news",
            serperKey,
            {
              q: `${coreQuery} bóng đá`,
              gl: "vn",
              hl: "vi",
              tbs: "qdr:w",
              num: 6,
            },
          )
        : Promise.resolve(null);

    const bioPromise =
      hasVietKieuOrTransferSignal && playerName
        ? fetchSerperJson<{ organic?: SerperOrganicItem[] }>(
            "https://google.serper.dev/search",
            serperKey,
            {
              q: `${playerName} transfermarkt OR wikipedia`,
              num: 4,
            },
          )
        : Promise.resolve(null);

    const [newsResult, bioResult] = await Promise.all([newsPromise, bioPromise]);

    for (const item of newsResult?.news ?? []) {
      const url = item.link?.trim();
      const title = item.title?.trim();
      const snippet = item.snippet?.replace(/\s+/g, " ").trim() ?? "";
      if (!url || !title || isBlockedSocialUrl(url)) {
        continue;
      }
      const normalized = normalizeUrlForCompare(url);
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      const auth = scoreSourceAuthority(url, snippet.length >= 60);
      candidates.push({
        title,
        source: extractSourceHost(url, item.source),
        url,
        snippet: snippet.slice(0, 450),
        authorityTier: auth.authorityTier,
        priority: auth.score,
      });
    }

    for (const item of bioResult?.organic ?? []) {
      const url = item.link?.trim();
      const title = item.title?.trim();
      const snippet = item.snippet?.replace(/\s+/g, " ").trim() ?? "";
      if (!url || !title || isBlockedSocialUrl(url)) {
        continue;
      }
      const normalized = normalizeUrlForCompare(url);
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      const isReferenceDomain = /transfermarkt|wikipedia\.org/i.test(url);
      const auth = scoreSourceAuthority(url, snippet.length >= 60);
      candidates.push({
        title,
        source: extractSourceHost(url),
        url,
        snippet: snippet.slice(0, 450),
        authorityTier: isReferenceDomain ? "Dữ liệu gốc / Tiểu sử" : auth.authorityTier,
        priority: isReferenceDomain ? auth.score + 2 : auth.score,
      });
    }
  }

  // Dự phòng RSS báo Việt khi chưa đủ 2 nguồn
  if (candidates.length < 2) {
    const rssFallback = await gatherFromVietnameseRss(coreQuery, playerName, seen);
    for (const rssItem of rssFallback) {
      const normalized = normalizeUrlForCompare(rssItem.url);
      if (seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      candidates.push(rssItem);
    }
  }

  const selected = candidates
    .filter((c) => c.snippet.length > 0 || preFetchedBodies.has(c.url))
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 3);

  if (selected.length === 0) {
    return { combinedContextText: "", sourcesUsed: [] };
  }

  // Đọc toàn văn song song cho top 2 bài báo uy tín nhất (ưu tiên dùng bản đã cào từ cụm)
  const rawBodies = await Promise.all(
    selected.map((item, idx) => {
      const cached = preFetchedBodies.get(item.url);
      if (cached) {
        return Promise.resolve(cached);
      }
      return idx < 2
        ? fetchSupplementaryArticleText(item.url, item.snippet, 4000)
        : Promise.resolve(item.snippet);
    }),
  );

  const enrichedBodies = deduplicateParagraphs(rawBodies);

  const sourcesUsed: VerifiedSourceItem[] = selected.map((item) => ({
    title: item.title,
    source: item.source,
    url: item.url,
  }));

  const combinedContextText = selected
    .map(
      (item, index) =>
        `[Nguồn bổ trợ ${index + 1} - ${item.source} | Độ tin cậy: ${item.authorityTier}]\nTiêu đề: ${item.title}\nURL: ${item.url}\nNội dung đối chiếu:\n${enrichedBodies[index] || item.snippet}`,
    )
    .join("\n\n");

  return { combinedContextText, sourcesUsed };
}

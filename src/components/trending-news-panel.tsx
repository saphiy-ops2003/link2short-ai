"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Flame,
  LoaderCircle,
  Pin,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  X,
  Zap,
} from "lucide-react";
import {
  hideNewsUrlInStorage,
  normalizeNewsUrl,
  readHiddenNewsUrls,
} from "@/lib/news-url";
import {
  highlightKeywordSegments,
  normalizeVietnamese,
} from "@/lib/text-search-utils";

import type {
  DebateStanceMode,
  NewsStoryCluster,
  SeriesPartPlan,
  TrendingNewsItem,
} from "@/types/video";

export type { TrendingNewsItem };

type NewsSource = string;

export interface BatchArticleSelection {
  url: string;
  title: string;
  thumbnail?: string;
  clusterArticles?: TrendingNewsItem[];
  recommendedStance?: DebateStanceMode;
  seriesPart?: 1 | 2;
  seriesPlan?: SeriesPartPlan;
  targetDurationSec?: number;
}

const DEFAULT_SOURCE_OPTIONS = [
  "Tất cả nguồn báo",
  "VnExpress",
  "Bongdaplus",
  "Thanh Niên",
  "Thethao247",
  "24H",
  "VTV",
] as const;

const PINNED_KEYWORDS_STORAGE_KEY = "link2short_pinned_keywords";
const NEWS_SORT_MODE_STORAGE_KEY = "link2short_news_sort_mode";
const SORT_MODE_EVENT = "link2short-news-sort-mode-change";

function subscribeSortMode(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener("storage", callback);
  window.addEventListener(SORT_MODE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(SORT_MODE_EVENT, callback);
  };
}

function getSortModeSnapshot(): "latest" | "ai-score" {
  try {
    const saved = window.localStorage.getItem(NEWS_SORT_MODE_STORAGE_KEY);
    return saved === "ai-score" ? "ai-score" : "latest";
  } catch {
    return "latest";
  }
}

const QUICK_KEYWORD_CHIPS: ReadonlyArray<{ label: string; query: string }> = [
  { label: "💎 Việt kiều", query: "Việt kiều" },
  { label: "🇻🇳 Nhập tịch", query: "nhập tịch" },
  { label: "🔥 Hậu trường", query: "hậu trường" },
  { label: "⚡ Xuân Son", query: "Xuân Son" },
  { label: "⚽ Aymeric", query: "Aymeric" },
  { label: "🧤 Patrik Lê Giang", query: "Patrik Lê Giang" },
  { label: "🏟️ V-League", query: "V-League" },
  { label: "⚖️ VAR", query: "VAR" },
];

const VIET_KIEU_KEYWORDS = [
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
  "kyle colonna",
];

function isVietKieuArticle(item: TrendingNewsItem): boolean {
  const haystack = `${item.title} ${item.summary}`.toLowerCase();
  return VIET_KIEU_KEYWORDS.some((keyword) => haystack.includes(keyword));
}

interface TrendingNewsPanelProps {
  onSelectUrl: (
    url: string,
    meta?: {
      clusterArticles?: TrendingNewsItem[];
      recommendedStance?: DebateStanceMode;
    },
  ) => void;
  onStartBatch?: (articles: BatchArticleSelection[]) => void;
}

const ITEMS_PER_PAGE = 15;

export function TrendingNewsPanel({ onSelectUrl, onStartBatch }: TrendingNewsPanelProps) {
  const [items, setItems] = useState<TrendingNewsItem[]>([]);
  const [clusters, setClusters] = useState<NewsStoryCluster[]>([]);
  const [onlyQualified, setOnlyQualified] = useState(false);
  const sortMode = useSyncExternalStore(
    subscribeSortMode,
    getSortModeSnapshot,
    () => "latest",
  );
  const [expandedClusterId, setExpandedClusterId] = useState<string | null>(null);

  function updateSortMode(next: "latest" | "ai-score") {
    setPage(1);
    try {
      window.localStorage.setItem(NEWS_SORT_MODE_STORAGE_KEY, next);
      window.dispatchEvent(new Event(SORT_MODE_EVENT));
    } catch {
      // ignore storage errors
    }
  }
  const [loading, setLoading] = useState(true);
  const [deepSearching, setDeepSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<NewsSource>("Tất cả nguồn báo");
  const [searchQuery, setSearchQuery] = useState("");
  const [pinnedKeywords, setPinnedKeywords] = useState<string[]>([]);
  const [page, setPage] = useState(1);
  const [hiddenUrls, setHiddenUrls] = useState<string[]>([]);
  const [selectedLinks, setSelectedLinks] = useState<string[]>([]);

  const fetchNews = useCallback(async (forceRefresh = false, query = "") => {
    const params = new URLSearchParams();
    if (forceRefresh) {
      params.set("refresh", "1");
    }
    if (query.trim()) {
      params.set("q", query.trim());
    }
    const qs = params.toString();
    const endpoint = qs ? `/api/trending-news?${qs}` : "/api/trending-news";
    const response = await fetch(endpoint, { cache: "no-store" });
    const payload = (await response.json()) as {
      items?: TrendingNewsItem[];
      clusters?: NewsStoryCluster[];
      error?: string;
    };
    if (!response.ok || !Array.isArray(payload.items)) {
      throw new Error(payload.error ?? "Không tải được tin nóng hôm nay.");
    }
    return {
      items: payload.items,
      clusters: Array.isArray(payload.clusters) ? payload.clusters : [],
    };
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) {
        setHiddenUrls(readHiddenNewsUrls());
        try {
          const rawPinned = window.localStorage.getItem(PINNED_KEYWORDS_STORAGE_KEY);
          if (rawPinned) {
            const parsed = JSON.parse(rawPinned) as unknown;
            if (Array.isArray(parsed)) {
              setPinnedKeywords(
                parsed.filter((k): k is string => typeof k === "string" && k.trim().length > 0),
              );
            }
          }
        } catch {
          // ignore storage errors
        }
      }
    });

    fetchNews(false)
      .then((data) => {
        if (active) {
          setItems(data.items);
          setClusters(data.clusters);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Không tải được tin nóng hôm nay.",
          );
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [fetchNews]);

  async function handleRefresh() {
    setLoading(true);
    setError(null);
    setPage(1);
    setHiddenUrls(readHiddenNewsUrls());
    try {
      const data = await fetchNews(true, searchQuery);
      setItems(data.items);
      setClusters(data.clusters);
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Không tải được tin nóng hôm nay.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleDeepSearch() {
    const clean = searchQuery.trim();
    if (!clean) {
      return;
    }
    setDeepSearching(true);
    setError(null);
    setPage(1);
    try {
      const data = await fetchNews(false, clean);
      const results = data.items;
      setClusters((prev) => {
        const seenClusterIds = new Set(data.clusters.map((c) => c.clusterId));
        return [...data.clusters, ...prev.filter((c) => !seenClusterIds.has(c.clusterId))];
      });
      setItems((prev) => {
        const seen = new Set(results.map((r) => normalizeNewsUrl(r.link)));
        const kept = prev.filter((item) => !seen.has(normalizeNewsUrl(item.link)));
        return [...results, ...kept];
      });
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : "Không tìm kiếm được bài báo trên báo Việt.",
      );
    } finally {
      setDeepSearching(false);
    }
  }

  function handlePinKeyword() {
    const clean = searchQuery.trim();
    if (!clean) {
      return;
    }
    const normClean = normalizeVietnamese(clean);
    const alreadyInDefaults = QUICK_KEYWORD_CHIPS.some(
      (chip) => normalizeVietnamese(chip.query) === normClean,
    );
    const alreadyPinned = pinnedKeywords.some(
      (kw) => normalizeVietnamese(kw) === normClean,
    );
    if (alreadyInDefaults || alreadyPinned) {
      return;
    }
    const next = [...pinnedKeywords, clean];
    setPinnedKeywords(next);
    try {
      window.localStorage.setItem(PINNED_KEYWORDS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function handleRemovePinnedKeyword(kw: string) {
    const next = pinnedKeywords.filter((item) => item !== kw);
    setPinnedKeywords(next);
    try {
      window.localStorage.setItem(PINNED_KEYWORDS_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }

  function handleDismiss(url: string) {
    const next = hideNewsUrlInStorage(url);
    setHiddenUrls(next);
    setSelectedLinks((prev) => prev.filter((link) => link !== url));
  }

  const sourceOptions = useMemo(() => {
    const set = new Set<string>(DEFAULT_SOURCE_OPTIONS);
    for (const item of items) {
      if (item.source) {
        set.add(item.source);
      }
    }
    return Array.from(set);
  }, [items]);

  const clusterByPrimaryUrl = useMemo(() => {
    const map = new Map<string, NewsStoryCluster>();
    for (const cluster of clusters) {
      map.set(cluster.primaryArticle.link, cluster);
    }
    return map;
  }, [clusters]);

  const visibleItems = useMemo(() => {
    const hiddenSet = new Set(hiddenUrls);
    const normQuery = normalizeVietnamese(searchQuery);
    const normSourceFilter = normalizeVietnamese(sourceFilter);

    return items
      .filter((item) => {
        if (hiddenSet.has(normalizeNewsUrl(item.link))) {
          return false;
        }
        if (onlyQualified) {
          const cluster = clusterByPrimaryUrl.get(item.link);
          const score = cluster?.editorialScore.totalScore ?? item.priorityScore ?? 0;
          if (score < 75) {
            return false;
          }
        }
        if (sourceFilter !== "Tất cả nguồn báo") {
          if (!normalizeVietnamese(item.source).includes(normSourceFilter)) {
            return false;
          }
        }
        if (normQuery) {
          const haystack = normalizeVietnamese(
            `${item.title} ${item.summary} ${item.source}`,
          );
          if (!haystack.includes(normQuery)) {
            return false;
          }
        }
        return true;
      })
      .sort((a, b) => {
        if (sortMode === "ai-score") {
          const aScore = clusterByPrimaryUrl.get(a.link)?.editorialScore.totalScore ?? a.priorityScore ?? 0;
          const bScore = clusterByPrimaryUrl.get(b.link)?.editorialScore.totalScore ?? b.priorityScore ?? 0;
          if (bScore !== aScore) {
            return bScore - aScore;
          }
        }
        return b.publishedAt - a.publishedAt;
      });
  }, [
    clusterByPrimaryUrl,
    hiddenUrls,
    items,
    onlyQualified,
    searchQuery,
    sortMode,
    sourceFilter,
  ]);

  const totalPages = Math.max(1, Math.ceil(visibleItems.length / ITEMS_PER_PAGE));
  const currentPage = Math.min(page, totalPages);
  const paginatedItems = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return visibleItems.slice(start, start + ITEMS_PER_PAGE);
  }, [currentPage, visibleItems]);

  const selectedSet = useMemo(() => new Set(selectedLinks), [selectedLinks]);

  const selectedArticles = useMemo(() => {
    const byLink = new Map(items.map((item) => [item.link, item]));
    return selectedLinks
      .map((link) => byLink.get(link))
      .filter((item): item is TrendingNewsItem => Boolean(item))
      .map((item) => {
        const cluster = clusterByPrimaryUrl.get(item.link);
        return {
          url: item.link,
          title: item.title,
          thumbnail: item.thumbnail,
          ...(cluster?.relatedArticles.length
            ? { clusterArticles: cluster.relatedArticles }
            : {}),
          ...(cluster?.editorialScore.recommendedStance
            ? { recommendedStance: cluster.editorialScore.recommendedStance }
            : {}),
        };
      });
  }, [clusterByPrimaryUrl, items, selectedLinks]);

  function toggleSelection(link: string) {
    setSelectedLinks((prev) =>
      prev.includes(link) ? prev.filter((item) => item !== link) : [...prev, link],
    );
  }

  function selectTop3Latest() {
    const prioritized = [...visibleItems].sort(
      (a, b) => b.publishedAt - a.publishedAt,
    );
    setSelectedLinks(prioritized.slice(0, 3).map((item) => item.link));
  }

  function clearSelection() {
    setSelectedLinks([]);
  }

  return (
    <>
      <section className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-slate-900/60 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Flame className="h-4 w-4 text-[#FFD700]" />
            <h2 className="text-sm font-semibold text-zinc-100">
              Tin nóng sân cỏ hôm nay
            </h2>
            {!loading ? (
              <span className="rounded-full border border-zinc-700 bg-slate-950 px-2.5 py-0.5 text-[11px] text-zinc-400">
                {visibleItems.length} tin mới
              </span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-zinc-800 bg-slate-950/90 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => updateSortMode("latest")}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  sortMode === "latest"
                    ? "bg-violet-500/20 text-violet-200"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Mới nhất
              </button>
              <button
                type="button"
                onClick={() => updateSortMode("ai-score")}
                className={`rounded-lg px-2.5 py-1 font-medium transition ${
                  sortMode === "ai-score"
                    ? "bg-amber-400/20 text-amber-200"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                Điểm AI cao nhất
              </button>
            </div>

            {visibleItems.length > 0 ? (
              <button
                type="button"
                onClick={selectTop3Latest}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#FFD700]/40 bg-[#FFD700]/10 px-3 py-1.5 text-xs font-medium text-[#FFD700] transition hover:bg-[#FFD700]/20"
              >
                <Zap className="h-3.5 w-3.5" />
                Chọn 3 tin mới nhất
              </button>
            ) : null}

            {selectedLinks.length > 0 ? (
              <button
                type="button"
                onClick={clearSelection}
                className="inline-flex items-center gap-1 rounded-xl border border-zinc-700 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
                Bỏ chọn tất cả
              </button>
            ) : null}

            <button
              type="button"
              onClick={() => {
                void handleRefresh();
              }}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-950/80 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-[#FFD700]/60 disabled:opacity-60"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Làm mới tin
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[240px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setPage(1);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void handleDeepSearch();
                  }
                }}
                placeholder="Tìm theo tên cầu thủ, CLB hoặc từ khóa (VD: Aymeric, Việt kiều, nhập tịch, VAR...)"
                aria-label="Tìm kiếm bài báo theo từ khóa"
                className="w-full rounded-2xl border border-zinc-800 bg-slate-950/90 py-2.5 pr-9 pl-10 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-[#FFD700]/70"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setPage(1);
                  }}
                  aria-label="Xóa từ khóa tìm kiếm"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-lg p-1 text-zinc-400 hover:text-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>

            <button
              type="button"
              disabled={!searchQuery.trim() || deepSearching}
              onClick={() => {
                void handleDeepSearch();
              }}
              className="inline-flex items-center gap-1.5 rounded-2xl border border-[#FFD700]/40 bg-[#FFD700]/15 px-3.5 py-2.5 text-xs font-semibold text-[#FFD700] transition hover:bg-[#FFD700]/25 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {deepSearching ? (
                <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              🔎 Tìm sâu trên báo Việt
            </button>

            <select
              value={sourceFilter}
              onChange={(event) => {
                setSourceFilter(event.target.value);
                setPage(1);
              }}
              aria-label="Lọc theo đầu báo"
              className="rounded-2xl border border-zinc-800 bg-slate-950/90 px-3 py-2.5 text-xs font-medium text-zinc-200 outline-none focus:border-[#FFD700]/70"
            >
              {sourceOptions.map((src) => (
                <option key={src} value={src}>
                  {src}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setOnlyQualified((prev) => !prev);
                setPage(1);
              }}
              className={`rounded-2xl border px-3 py-2.5 text-xs font-semibold transition ${
                onlyQualified
                  ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                  : "border-zinc-800 bg-slate-950/90 text-zinc-300 hover:border-emerald-500/50"
              }`}
            >
              🎯 Chỉ hiện tin đạt chuẩn tự động (≥ 75đ)
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_KEYWORD_CHIPS.map((chip) => {
              const active =
                normalizeVietnamese(searchQuery) === normalizeVietnamese(chip.query);
              return (
                <button
                  key={chip.query}
                  type="button"
                  onClick={() => {
                    setSearchQuery(active ? "" : chip.query);
                    setPage(1);
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                    active
                      ? "border-[#FFD700]/70 bg-[#FFD700]/15 text-[#FFD700]"
                      : "border-zinc-800 bg-slate-950/70 text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}

            {pinnedKeywords.map((kw) => {
              const active = normalizeVietnamese(searchQuery) === normalizeVietnamese(kw);
              return (
                <span
                  key={kw}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                    active
                      ? "border-emerald-500/70 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-800 bg-slate-950/70 text-zinc-300"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery(active ? "" : kw);
                      setPage(1);
                    }}
                    className="inline-flex items-center gap-1"
                  >
                    <Pin className="h-3 w-3 text-emerald-400" />
                    {kw}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePinnedKeyword(kw)}
                    aria-label={`Bỏ ghim từ khóa ${kw}`}
                    className="text-zinc-500 hover:text-rose-300"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              );
            })}

            {searchQuery.trim() &&
            !QUICK_KEYWORD_CHIPS.some(
              (c) => normalizeVietnamese(c.query) === normalizeVietnamese(searchQuery),
            ) &&
            !pinnedKeywords.some(
              (k) => normalizeVietnamese(k) === normalizeVietnamese(searchQuery),
            ) ? (
              <button
                type="button"
                onClick={handlePinKeyword}
                className="inline-flex items-center gap-1 rounded-full border border-dashed border-emerald-500/50 bg-emerald-500/10 px-2.5 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
              >
                <Plus className="h-3 w-3" />
                Ghim từ khóa
              </button>
            ) : null}
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            {error}
          </p>
        ) : null}

        {loading && items.length === 0 ? (
          <div className="flex items-center justify-center gap-2.5 py-10 text-sm text-zinc-400">
            <LoaderCircle className="h-4 w-4 animate-spin text-[#FFD700]" />
            Đang gom tin thể thao từ các báo...
          </div>
        ) : visibleItems.length === 0 ? (
          <p className="py-8 text-center text-xs text-zinc-400">
            Chưa có tin mới phù hợp hoặc bạn đã xử lý hết tin trong mục này.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {paginatedItems.map((item) => {
                const isSelected = selectedSet.has(item.link);
                const isVietKieu = isVietKieuArticle(item);

                return (
                  <article
                    key={item.link}
                    onClick={(event) => {
                      if (event.ctrlKey || event.metaKey) {
                        event.preventDefault();
                        toggleSelection(item.link);
                      }
                    }}
                    className={`relative flex flex-col justify-between gap-3 rounded-2xl border p-3.5 transition ${isSelected
                        ? "border-[#FFD700] bg-[#FFD700]/5 ring-1 ring-[#FFD700]/40"
                        : "border-zinc-800 bg-slate-950/80 hover:border-zinc-700"
                      }`}
                  >
                    <div className="flex gap-3">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={`Chọn bài báo ${item.title}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleSelection(item.link);
                        }}
                        className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition ${isSelected
                            ? "border-[#22C55E] bg-[#22C55E] text-slate-950"
                            : "border-zinc-700 bg-slate-900 text-transparent hover:border-[#FFD700]"
                          }`}
                      >
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </button>

                      {item.thumbnail ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={item.thumbnail}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          onError={(event) => {
                            event.currentTarget.style.display = "none";
                          }}
                          className="h-16 w-20 shrink-0 rounded-xl border border-zinc-800 bg-black object-cover"
                        />
                      ) : null}

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-medium text-[#22C55E]">
                            {item.source}
                          </span>
                          {(() => {
                            const cluster = clusterByPrimaryUrl.get(item.link);
                            const score =
                              cluster?.editorialScore.totalScore ?? item.priorityScore;
                            const stance = cluster?.editorialScore.recommendedStance;
                            const stanceLabel =
                              stance === "pro-lean"
                                ? "🔥 Nghiêng ủng hộ"
                                : stance === "con-lean"
                                  ? "🧐 Phản biện"
                                  : stance === "balanced"
                                    ? "⚖️ Cân bằng"
                                    : null;
                            const sourceCount = cluster?.allSources.length ?? 1;
                            const isClusterExpanded =
                              cluster && expandedClusterId === cluster.clusterId;
                            return (
                              <>
                                {typeof score === "number" ? (
                                  <span
                                    title={cluster?.editorialScore.reason}
                                    className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                                      score >= 75
                                        ? "border border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                                        : "border border-zinc-700 bg-zinc-900 text-zinc-300"
                                    }`}
                                  >
                                    🔥 {score}/100đ
                                  </span>
                                ) : null}
                                {sourceCount > 1 && cluster ? (
                                  <button
                                    type="button"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setExpandedClusterId(
                                        isClusterExpanded ? null : cluster.clusterId,
                                      );
                                    }}
                                    className="rounded-md border border-sky-500/40 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-200 hover:bg-sky-500/25"
                                  >
                                    📰 Tổng hợp {sourceCount} báo
                                  </button>
                                ) : null}
                                {stanceLabel ? (
                                  <span className="rounded-md border border-violet-500/35 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                                    {stanceLabel}
                                  </span>
                                ) : null}
                              </>
                            );
                          })()}
                          {isVietKieu ? (
                            <span className="rounded-md border border-[#FFD700]/40 bg-[#FFD700]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#FFD700]">
                              💎 NGÁCH VIỆT KIỀU
                            </span>
                          ) : null}
                          <span className="text-zinc-500">{formatRelativeTime(item.publishedAt)}</span>
                        </div>
                        {(() => {
                          const cluster = clusterByPrimaryUrl.get(item.link);
                          if (!cluster || expandedClusterId !== cluster.clusterId) {
                            return null;
                          }
                          return (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-1.5 flex flex-col gap-1 rounded-xl border border-sky-500/30 bg-sky-950/20 p-2 text-[10px] text-sky-100"
                            >
                              {cluster.allSources.map((src) => (
                                <a
                                  key={src.url}
                                  href={src.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="truncate hover:underline"
                                >
                                  • <strong>{src.source}:</strong> {src.title}
                                </a>
                              ))}
                            </div>
                          );
                        })()}
                        <h3
                          title={item.title}
                          className="mt-1.5 line-clamp-2 text-xs leading-5 font-semibold text-zinc-100"
                        >
                          {highlightKeywordSegments(item.title, searchQuery).map(
                            (seg, segIdx) =>
                              seg.match ? (
                                <mark
                                  key={segIdx}
                                  className="rounded bg-[#FFD700]/30 px-0.5 text-[#FFD700]"
                                >
                                  {seg.text}
                                </mark>
                              ) : (
                                <span key={segIdx}>{seg.text}</span>
                              ),
                          )}
                        </h3>
                      </div>
                    </div>

                    {item.summary ? (
                      <p className="line-clamp-2 text-[11px] leading-4 text-zinc-400">
                        {item.summary}
                      </p>
                    ) : null}

                    <div className="flex items-center gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          const cluster = clusterByPrimaryUrl.get(item.link);
                          onSelectUrl(item.link, {
                            clusterArticles: cluster?.relatedArticles,
                            recommendedStance: cluster?.editorialScore.recommendedStance,
                          });
                        }}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#FFD700]/40 bg-[#FFD700]/15 px-3 py-1.5 text-xs font-semibold text-[#FFD700] transition hover:bg-[#FFD700]/25"
                      >
                        <ArrowUpRight className="h-3.5 w-3.5" />
                        Chọn tin này
                      </button>
                      <button
                        type="button"
                        title="Bỏ qua / Đã làm"
                        onClick={(event) => {
                          event.stopPropagation();
                          handleDismiss(item.link);
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 px-2.5 py-1.5 text-[11px] text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-200"
                      >
                        <EyeOff className="h-3.5 w-3.5" />
                        Đã làm
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {totalPages > 1 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800/80 pt-3">
                <span className="text-xs text-zinc-400">
                  Trang <strong className="text-zinc-200">{currentPage}</strong> / {totalPages}{" "}
                  <span className="text-zinc-500">({visibleItems.length} tin)</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage(Math.max(1, currentPage - 1))}
                    aria-label="Trang trước"
                    className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-600 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Trước
                  </button>
                  {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => {
                    const active = pageNum === currentPage;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        onClick={() => setPage(pageNum)}
                        className={`min-w-[30px] rounded-xl border px-2 py-1.5 text-xs font-semibold transition ${active
                            ? "border-[#FFD700] bg-[#FFD700]/15 text-[#FFD700]"
                            : "border-zinc-800 bg-slate-950 text-zinc-400 hover:border-zinc-600 hover:text-zinc-200"
                          }`}
                      >
                        {pageNum}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage(Math.min(totalPages, currentPage + 1))}
                    aria-label="Trang sau"
                    className="inline-flex items-center gap-1 rounded-xl border border-zinc-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-zinc-600 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    Sau
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>

      {selectedArticles.length > 0 && onStartBatch ? (
        <div className="fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#FFD700]/60 bg-slate-950/95 px-4 py-3 shadow-2xl shadow-black/80 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[#22C55E]/20 text-xs font-bold text-[#22C55E]">
              {selectedArticles.length}
            </span>
            <span className="text-sm font-medium text-zinc-100">
              Đã chọn {selectedArticles.length} bài báo
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={clearSelection}
              className="rounded-xl border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-zinc-500 hover:text-zinc-100"
            >
              Bỏ chọn
            </button>
            <button
              type="button"
              onClick={() => onStartBatch(selectedArticles)}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-[#FFD700] to-[#22C55E] px-4 py-2 text-xs font-bold text-slate-950 shadow-lg transition hover:brightness-110 sm:text-sm"
            >
              <Rocket className="h-4 w-4" />
              Sản xuất hàng loạt ({selectedArticles.length} video)
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function formatRelativeTime(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) {
    return "Vừa xong";
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `${diffMin} phút trước`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `${diffHours} giờ trước`;
  }
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ngày trước`;
}

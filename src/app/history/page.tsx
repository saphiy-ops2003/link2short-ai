"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Film,
  Image as ImageIcon,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from "lucide-react";
import { BrandPresetSelector } from "@/components/BrandPresetSelector";
import { HeaderStatusBar } from "@/components/HeaderStatusBar";
import {
  HistoryDetailModal,
  type HistoryVideoDetailItem,
} from "@/components/HistoryDetailModal";
import type { SocialCopy } from "@/types/video";

type HistoryItem = HistoryVideoDetailItem;

function buildFallbackPinnedComment(title: string): string {
  const cleanTitle = title.replace(/\.mp4$/i, "").trim();
  if (!cleanTitle) {
    return "Anh em nghĩ sao về sự kiện này? Để lại bình luận bên dưới nhé!";
  }
  return `Anh em đánh giá sao về "${cleanTitle}"? Bình luận quan điểm của bạn bên dưới nhé!`;
}

export default function HistoryPage() {
  const [items, setItems] = useState<HistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [confirmFile, setConfirmFile] = useState<string | null>(null);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [copiedFile, setCopiedFile] = useState<string | null>(null);
  const [copiedPinnedFile, setCopiedPinnedFile] = useState<string | null>(null);
  const [uploadingCoverFile, setUploadingCoverFile] = useState<string | null>(null);
  const [selectedItem, setSelectedItem] = useState<HistoryItem | null>(null);

  const fetchHistoryItems = useCallback(async () => {
    const response = await fetch("/api/history", { cache: "no-store" });
    const payload = (await response.json()) as { items?: HistoryItem[]; error?: string };
    if (!response.ok || !Array.isArray(payload.items)) {
      throw new Error(payload.error ?? "Không tải được danh sách video.");
    }
    return payload.items;
  }, []);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await fetchHistoryItems());
    } catch (caught) {
      setError(
        caught instanceof Error ? caught.message : "Không tải được danh sách video.",
      );
    } finally {
      setLoading(false);
    }
  }, [fetchHistoryItems]);

  useEffect(() => {
    let active = true;
    fetchHistoryItems()
      .then((data) => {
        if (active) {
          setItems(data);
          setError(null);
        }
      })
      .catch((caught: unknown) => {
        if (active) {
          setError(
            caught instanceof Error ? caught.message : "Không tải được danh sách video.",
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
  }, [fetchHistoryItems]);

  const filteredItems = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) {
      return items;
    }
    return items.filter((item) => {
      const titleMatch = item.title.toLowerCase().includes(keyword);
      const sourceMatch = (item.sourceUrl ?? "").toLowerCase().includes(keyword);
      return titleMatch || sourceMatch;
    });
  }, [items, query]);

  async function handleCopyCaption(filename: string, copy: SocialCopy) {
    const text = [
      copy.hooks[0] ?? "",
      copy.caption,
      copy.hashtags.join(" "),
      copy.pinnedComment ? `Bình luận ghim: ${copy.pinnedComment}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedFile(filename);
      window.setTimeout(() => {
        setCopiedFile((current) => (current === filename ? null : current));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleCopyPinnedComment(filename: string, comment: string) {
    if (!comment.trim()) return;
    try {
      await navigator.clipboard.writeText(comment);
      setCopiedPinnedFile(filename);
      window.setTimeout(() => {
        setCopiedPinnedFile((current) => (current === filename ? null : current));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleUploadHistoryCover(item: HistoryItem, file: File) {
    const jobId = item.filename.replace(/\.mp4$/i, "");
    setUploadingCoverFile(item.filename);
    setError(null);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("jobId", jobId);
      formData.append("mode", "output");

      const response = await fetch("/api/upload-cover", {
        method: "POST",
        body: formData,
      });
      const payload = (await response.json()) as { coverUrl?: string; error?: string };
      if (!response.ok || !payload.coverUrl) {
        throw new Error(payload.error ?? "Không thể tải ảnh bìa lên.");
      }

      setItems((current) =>
        current.map((entry) =>
          entry.filename === item.filename
            ? { ...entry, coverUrl: payload.coverUrl }
            : entry,
        ),
      );
      setSelectedItem((current) =>
        current && current.filename === item.filename
          ? { ...current, coverUrl: payload.coverUrl }
          : current,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể tải ảnh bìa lên.");
    } finally {
      setUploadingCoverFile((current) => (current === item.filename ? null : current));
    }
  }

  async function handleDelete(filename: string) {
    setDeletingFile(filename);
    setError(null);
    try {
      const response = await fetch("/api/history", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ filename }),
      });
      const payload = (await response.json()) as { ok?: boolean; error?: string };
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error ?? "Không thể xóa video.");
      }
      setItems((current) => current.filter((item) => item.filename !== filename));
      setConfirmFile(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể xóa video.");
    } finally {
      setDeletingFile(null);
    }
  }

  return (
    <div className="relative min-h-full bg-slate-950 text-zinc-100">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(ellipse_at_top,rgba(139,92,246,0.18),transparent_60%)]" />

      <header className="relative border-b border-zinc-800">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <Link href="/" className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500 to-indigo-500 text-white">
              <Clapperboard className="h-5 w-5" />
            </span>
            <span>
              <span className="block text-sm font-semibold tracking-tight">Link2Short AI</span>
              <span className="block text-xs text-zinc-400">Bài báo thành video dọc 9:16</span>
            </span>
          </Link>

          <div className="flex flex-wrap items-center justify-end gap-2.5">
            <BrandPresetSelector compact />
            <HeaderStatusBar />
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-full border border-zinc-800 bg-slate-900/70 px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-violet-500/60 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Tạo video mới
            </Link>
          </div>
        </div>
      </header>

      <main className="relative mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6 sm:px-6 sm:py-8">
        <div className="flex flex-col gap-4 rounded-3xl border border-zinc-800 bg-slate-900/60 p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <p className="text-xs tracking-wide text-violet-300 uppercase">Thư viện đầu ra</p>
            <h1 className="mt-1 text-2xl font-semibold text-zinc-50">
              Lịch sử video đã xuất
            </h1>
            <p className="mt-1 text-sm text-zinc-400">
              Xem lại, tải xuống hoặc dọn dẹp các file `.mp4` trong `public/output`.
            </p>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <label className="relative flex items-center">
              <Search className="pointer-events-none absolute left-3 h-4 w-4 text-zinc-500" />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Tìm theo tiêu đề hoặc tên miền..."
                aria-label="Tìm kiếm video theo tiêu đề hoặc tên miền"
                className="w-full rounded-2xl border border-zinc-800 bg-slate-950/90 py-2.5 pr-3 pl-9 text-sm text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-violet-500 focus:ring-2 focus:ring-violet-500/25 sm:w-64"
              />
            </label>

            <button
              type="button"
              onClick={() => {
                void loadHistory();
              }}
              disabled={loading}
              className="inline-flex items-center justify-center gap-2 rounded-2xl border border-zinc-700 bg-slate-950/80 px-4 py-2.5 text-sm font-medium text-zinc-100 transition hover:border-violet-500/60 disabled:opacity-60"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Làm mới
            </button>
          </div>
        </div>

        {error ? (
          <p
            role="alert"
            className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            {error}
          </p>
        ) : null}

        {loading && items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-zinc-800 bg-slate-900/40 py-20 text-zinc-400">
            <LoaderCircle className="h-6 w-6 animate-spin text-violet-400" />
            <p className="text-sm">Đang tải danh sách video...</p>
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-4 rounded-3xl border border-zinc-800 bg-slate-900/40 px-6 py-20 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-zinc-800 bg-slate-950 text-violet-300">
              <Film className="h-6 w-6" />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-zinc-100">Chưa có video nào được xuất</h2>
              <p className="mt-1 text-sm text-zinc-400">
                Hãy quay lại Studio để tạo kịch bản, giọng đọc và xuất file `.mp4` đầu tiên.
              </p>
            </div>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-2xl bg-gradient-to-r from-violet-500 to-indigo-500 px-5 py-2.5 text-sm font-semibold text-white transition hover:brightness-110"
            >
              <ArrowLeft className="h-4 w-4" />
              Quay lại Studio
            </Link>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-zinc-800 bg-slate-900/40 px-6 py-16 text-center">
            <p className="text-sm text-zinc-300">
              Không tìm thấy video phù hợp với từ khóa &ldquo;{query.trim()}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => setQuery("")}
              className="rounded-xl border border-zinc-700 px-3.5 py-2 text-xs text-zinc-200 hover:border-violet-500/60"
            >
              Xóa bộ lọc
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredItems.map((item) => {
              const isConfirming = confirmFile === item.filename;
              const isDeleting = deletingFile === item.filename;
              const host = extractHost(item.sourceUrl);

              return (
                <article
                  key={item.filename}
                  className="flex flex-col gap-3 rounded-3xl border border-zinc-800 bg-slate-900/60 p-3.5"
                >
                  <video
                    src={item.url}
                    poster={item.coverUrl}
                    controls
                    preload="metadata"
                    playsInline
                    className="aspect-[9/16] w-full rounded-xl bg-black object-cover"
                  />

                  <div className="flex min-w-0 flex-1 flex-col gap-1.5 px-0.5">
                    <button
                      type="button"
                      onClick={() => setSelectedItem(item)}
                      title={item.title}
                      className="line-clamp-2 text-left text-sm leading-5 font-semibold text-zinc-100 transition hover:text-violet-300"
                    >
                      {item.title}
                    </button>

                    <p className="text-xs text-zinc-400">
                      {item.durationSec ? `${item.durationSec}s · ` : ""}
                      {item.sizeMB} MB · {formatDate(item.createdAt)}
                    </p>

                    {item.sourceUrl && host ? (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-fit max-w-full items-center gap-1 text-xs text-violet-300 transition hover:text-violet-200"
                      >
                        <ExternalLink className="h-3 w-3 shrink-0" />
                        <span className="truncate">{host}</span>
                      </a>
                    ) : null}

                    {(() => {
                      const pinnedComment =
                        item.socialCopy?.pinnedComment?.trim() ||
                        buildFallbackPinnedComment(item.title);
                      return (
                        <div className="mt-1 flex flex-col gap-1.5 rounded-xl border border-amber-400/25 bg-amber-400/5 p-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] font-semibold tracking-wide text-amber-300 uppercase">
                              📌 Ghim bình luận
                            </span>
                            <button
                              type="button"
                              onClick={() => void handleCopyPinnedComment(item.filename, pinnedComment)}
                              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-400/10 px-2 py-0.5 text-[10px] font-medium text-amber-200 transition hover:bg-amber-400/20"
                            >
                              {copiedPinnedFile === item.filename ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-300" />
                                  Đã chép!
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  Copy ghim
                                </>
                              )}
                            </button>
                          </div>
                          <p className="line-clamp-2 text-xs leading-relaxed text-zinc-200">
                            {pinnedComment}
                          </p>
                        </div>
                      );
                    })()}
                  </div>

                  {isConfirming ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void handleDelete(item.filename);
                        }}
                        disabled={isDeleting}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-500/80 px-3 py-2 text-xs font-semibold text-white transition hover:bg-rose-500 disabled:opacity-60"
                      >
                        {isDeleting ? (
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" />
                        )}
                        Xác nhận xóa
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmFile(null)}
                        disabled={isDeleting}
                        className="rounded-xl border border-zinc-700 px-3 py-2 text-xs text-zinc-300 hover:border-zinc-500"
                      >
                        Hủy
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={item.url}
                        download={item.filename}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-3 py-2 text-xs font-semibold text-white transition hover:brightness-110"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Tải xuống
                      </a>
                      {item.coverUrl ? (
                        <a
                          href={item.coverUrl}
                          download={item.filename.replace(/\.mp4$/i, "-cover.jpg")}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          Tải ảnh bìa
                        </a>
                      ) : null}
                      <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-xs font-medium text-amber-200 transition hover:bg-amber-500/20">
                        {uploadingCoverFile === item.filename ? (
                          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Upload className="h-3.5 w-3.5" />
                        )}
                        {item.coverUrl ? "Đổi ảnh bìa" : "Gắn ảnh bìa"}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploadingCoverFile === item.filename}
                          className="sr-only"
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            event.currentTarget.value = "";
                            if (file) {
                              void handleUploadHistoryCover(item, file);
                            }
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => setSelectedItem(item)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-500/40 bg-sky-500/10 px-2.5 py-2 text-xs font-medium text-sky-200 transition hover:bg-sky-500/20"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Chi tiết SEO
                      </button>
                      {item.socialCopy ? (
                        <button
                          type="button"
                          onClick={() => {
                            if (item.socialCopy) {
                              void handleCopyCaption(item.filename, item.socialCopy);
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/10 px-2.5 py-2 text-xs font-medium text-violet-200 transition hover:bg-violet-500/20"
                        >
                          {copiedFile === item.filename ? (
                            <>
                              <Check className="h-3.5 w-3.5 text-emerald-300" />
                              Đã chép!
                            </>
                          ) : (
                            <>
                              <Copy className="h-3.5 w-3.5" />
                              Copy Caption
                            </>
                          )}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setConfirmFile(item.filename)}
                        className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 transition hover:border-rose-500/60 hover:text-rose-200"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Xóa
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </main>

      {selectedItem ? (
        <HistoryDetailModal
          item={selectedItem}
          onCoverUpload={handleUploadHistoryCover}
          uploadingCover={uploadingCoverFile === selectedItem.filename}
          onSocialCopyGenerated={(filename, nextCopy) => {
            setItems((current) =>
              current.map((entry) =>
                entry.filename === filename ? { ...entry, socialCopy: nextCopy } : entry,
              ),
            );
            setSelectedItem((current) =>
              current && current.filename === filename
                ? { ...current, socialCopy: nextCopy }
                : current,
            );
          }}
          onClose={() => setSelectedItem(null)}
        />
      ) : null}
    </div>
  );
}

function extractHost(url: string | undefined): string {
  if (!url) {
    return "";
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function formatDate(timestamp: number): string {
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(timestamp));
}

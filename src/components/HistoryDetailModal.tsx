"use client";

import { useState } from "react";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  LoaderCircle,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { getActiveBrandPreset } from "@/lib/brand-presets";
import type { SocialCopy } from "@/types/video";

export interface HistoryVideoDetailItem {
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

interface HistoryDetailModalProps {
  item: HistoryVideoDetailItem;
  onSocialCopyGenerated?: (filename: string, socialCopy: SocialCopy) => void;
  onCoverUpload?: (item: HistoryVideoDetailItem, file: File) => Promise<void> | void;
  uploadingCover?: boolean;
  onClose: () => void;
}

export function HistoryDetailModal({
  item,
  onSocialCopyGenerated,
  onCoverUpload,
  uploadingCover = false,
  onClose,
}: HistoryDetailModalProps) {
  const [socialCopy, setSocialCopy] = useState<SocialCopy | undefined>(item.socialCopy);
  const [selectedHookIndex, setSelectedHookIndex] = useState(0);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [generatingSeo, setGeneratingSeo] = useState(false);
  const [seoError, setSeoError] = useState<string | null>(null);

  async function copyText(key: string, text: string) {
    if (!text.trim()) {
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  async function handleGenerateSeo() {
    setGeneratingSeo(true);
    setSeoError(null);
    try {
      const activePreset = getActiveBrandPreset();
      const jobId = item.filename.replace(/\.mp4$/i, "");
      const res = await fetch("/api/generate-social-copy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: item.title,
          narrations: [item.title],
          style: "news-flash",
          sourceUrl: item.sourceUrl ?? "",
          jobId,
          channelHandle: activePreset.channelHandle,
          defaultHashtags: activePreset.defaultHashtags,
        }),
      });
      const payload = (await res.json()) as Partial<SocialCopy> & { error?: string };
      if (!res.ok || !payload.hooks?.length || !payload.caption) {
        throw new Error(payload.error ?? "Không tạo được gợi ý SEO.");
      }
      const nextCopy: SocialCopy = {
        hooks: payload.hooks,
        caption: payload.caption,
        hashtags: payload.hashtags ?? [],
        ...(payload.pinnedComment ? { pinnedComment: payload.pinnedComment } : {}),
      };
      setSocialCopy(nextCopy);
      setSelectedHookIndex(0);
      onSocialCopyGenerated?.(item.filename, nextCopy);
    } catch (err) {
      setSeoError(
        err instanceof Error ? err.message : "Không tạo được gợi ý SEO cho video này.",
      );
    } finally {
      setGeneratingSeo(false);
    }
  }

  const activeHook =
    socialCopy?.hooks[selectedHookIndex] ?? socialCopy?.hooks[0] ?? item.title;
  const hashtagsLine = socialCopy?.hashtags.join(" ") ?? "";
  const fullBundle = socialCopy
    ? [
        activeHook,
        socialCopy.caption,
        hashtagsLine,
        socialCopy.pinnedComment
          ? `Bình luận ghim: ${socialCopy.pinnedComment}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n")
    : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-zinc-800 bg-slate-950 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold tracking-wide text-violet-300 uppercase">
              Chi tiết đăng TikTok / YouTube Shorts
            </p>
            <h3 className="mt-0.5 truncate text-base font-semibold text-zinc-100">
              {item.title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết"
            className="rounded-xl border border-zinc-800 p-1.5 text-zinc-400 transition hover:border-zinc-600 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid flex-1 gap-6 overflow-y-auto p-5 lg:grid-cols-[290px_minmax(0,1fr)]">
          {/* Cột trái: Video & tải file */}
          <div className="flex flex-col gap-3">
            <video
              src={item.url}
              poster={item.coverUrl}
              controls
              playsInline
              className="aspect-[9/16] w-full rounded-2xl border border-zinc-800 bg-black object-cover"
            />

            <div className="flex flex-col gap-2 text-xs">
              <a
                href={item.url}
                download={item.filename}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-3.5 py-2.5 font-semibold text-white transition hover:brightness-110"
              >
                <Download className="h-4 w-4" />
                Tải Video MP4 ({item.sizeMB} MB)
              </a>

              <div className="grid grid-cols-2 gap-2">
                {item.coverUrl ? (
                  <a
                    href={item.coverUrl}
                    download={item.filename.replace(/\.mp4$/i, "-cover.jpg")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-2 font-medium text-emerald-200 transition hover:bg-emerald-500/20"
                  >
                    <ImageIcon className="h-3.5 w-3.5" />
                    Ảnh bìa
                  </a>
                ) : null}

                {item.srtUrl ? (
                  <a
                    href={item.srtUrl}
                    download={item.filename.replace(/\.mp4$/i, ".srt")}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-700 bg-slate-900 px-2.5 py-2 font-medium text-zinc-200 transition hover:border-violet-500/50"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Phụ đề .SRT
                  </a>
                ) : null}
              </div>

              {onCoverUpload ? (
                <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 font-medium text-amber-200 transition hover:bg-amber-500/20">
                  {uploadingCover ? (
                    <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Upload className="h-3.5 w-3.5" />
                  )}
                  {item.coverUrl ? "Đổi ảnh bìa" : "Tải ảnh bìa lên"}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    disabled={uploadingCover}
                    className="sr-only"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.currentTarget.value = "";
                      if (file) {
                        void onCoverUpload(item, file);
                      }
                    }}
                  />
                </label>
              ) : null}

              {item.sourceUrl ? (
                <a
                  href={item.sourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-800 bg-slate-900/70 px-3 py-2 text-zinc-300 transition hover:border-sky-500/50 hover:text-sky-200"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Mở bài báo gốc
                </a>
              ) : null}
            </div>
          </div>

          {/* Cột phải: SEO & Social Copy */}
          <div className="flex flex-col gap-4 text-xs">
            {!socialCopy ? (
              <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-zinc-700 bg-zinc-950/60 p-5">
                <p className="text-sm font-medium text-zinc-200">
                  Video này chưa có dữ liệu SEO lưu kèm.
                </p>
                <p className="text-zinc-400">
                  Bấm nút bên dưới để AI tự động tạo Tiêu đề giật tít, Mô tả SEO, Hashtag và Bình luận ghim cho TikTok / YouTube Shorts.
                </p>
                {seoError ? (
                  <p className="text-rose-300">{seoError}</p>
                ) : null}
                <button
                  type="button"
                  disabled={generatingSeo}
                  onClick={() => {
                    void handleGenerateSeo();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl bg-violet-500 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-violet-400 disabled:opacity-60"
                >
                  {generatingSeo ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  {generatingSeo
                    ? "Đang tạo SEO..."
                    : "✨ Tạo SEO TikTok / YouTube bằng AI"}
                </button>
              </div>
            ) : (
              <>
                {/* Hooks / Tiêu đề Shorts */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold tracking-wide text-violet-300 uppercase">
                      Tiêu đề / Hook đề xuất (YouTube Shorts &amp; TikTok)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void copyText("hook", activeHook);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-violet-400"
                    >
                      {copiedKey === "hook" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-300" />
                          Đã chép
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Chép tiêu đề đang chọn
                        </>
                      )}
                    </button>
                  </div>

                  <div className="mt-2.5 flex flex-col gap-1.5">
                    {socialCopy.hooks.map((hook, idx) => {
                      const active = idx === selectedHookIndex;
                      return (
                        <button
                          key={`${idx}-${hook.slice(0, 15)}`}
                          type="button"
                          onClick={() => setSelectedHookIndex(idx)}
                          className={`rounded-xl border px-3 py-2 text-left transition ${
                            active
                              ? "border-violet-400 bg-violet-500/15 text-violet-100"
                              : "border-zinc-800 bg-slate-950 text-zinc-300 hover:border-zinc-600"
                          }`}
                        >
                          <span className="mr-2 font-semibold text-violet-400">
                            #{idx + 1}
                          </span>
                          {hook}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* Caption SEO */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold tracking-wide text-zinc-300 uppercase">
                      Mô tả bài đăng (Caption SEO)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void copyText("caption", socialCopy.caption);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-violet-400"
                    >
                      {copiedKey === "caption" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-300" />
                          Đã chép
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Chép mô tả
                        </>
                      )}
                    </button>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap rounded-xl border border-zinc-800/80 bg-slate-950 p-3 leading-5 text-zinc-200">
                    {socialCopy.caption}
                  </p>
                </section>

                {/* Hashtags */}
                <section className="rounded-2xl border border-zinc-800 bg-zinc-950/70 p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold tracking-wide text-zinc-300 uppercase">
                      Hashtags
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        void copyText("hashtags", hashtagsLine);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-zinc-700 px-2.5 py-1 text-[11px] text-zinc-200 hover:border-violet-400"
                    >
                      {copiedKey === "hashtags" ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-300" />
                          Đã chép
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Chép Hashtags
                        </>
                      )}
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {socialCopy.hashtags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-zinc-700 bg-slate-950 px-3 py-1 text-violet-200"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                </section>

                {/* Pinned comment */}
                {socialCopy.pinnedComment ? (
                  <section className="rounded-2xl border border-sky-500/30 bg-sky-950/15 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold tracking-wide text-sky-300 uppercase">
                        Bình luận ghim kéo tương tác (Pinned Comment)
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          void copyText("pinned", socialCopy.pinnedComment ?? "");
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-sky-500/40 px-2.5 py-1 text-[11px] text-sky-200 hover:bg-sky-500/20"
                      >
                        {copiedKey === "pinned" ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-300" />
                            Đã chép
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Chép bình luận ghim
                          </>
                        )}
                      </button>
                    </div>
                    <p className="mt-2 rounded-xl border border-sky-500/20 bg-slate-950/80 p-3 text-zinc-200">
                      {socialCopy.pinnedComment}
                    </p>
                  </section>
                ) : null}

                {/* Copy trọn bộ */}
                <button
                  type="button"
                  onClick={() => {
                    void copyText("all", fullBundle);
                  }}
                  className="inline-flex items-center justify-center gap-2 rounded-2xl border border-violet-500/50 bg-violet-500/20 px-4 py-3 text-sm font-semibold text-violet-100 transition hover:bg-violet-500/30"
                >
                  {copiedKey === "all" ? (
                    <>
                      <Check className="h-4 w-4 text-emerald-300" />
                      Đã sao chép trọn bộ đăng TikTok / YouTube!
                    </>
                  ) : (
                    <>
                      <Copy className="h-4 w-4" />
                      Sao chép trọn bộ (Tiêu đề + Mô tả + Hashtag + Ghim)
                    </>
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

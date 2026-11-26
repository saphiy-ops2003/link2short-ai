"use client";

import { useState } from "react";
import {
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  LoaderCircle,
  MessageSquarePlus,
  Pin,
  RefreshCw,
  Scale,
  ShieldCheck,
  Swords,
} from "lucide-react";
import type { DebateStanceMode, DeepAnalysisReport } from "@/types/video";

interface DeepAnalysisCardProps {
  report: DeepAnalysisReport;
  rewriting?: boolean;
  selectedPinnedComment?: string;
  onRewriteFromAnalysis?: () => void;
  onSelectDebateStance?: (stance: DebateStanceMode) => void;
  onSelectPinnedComment?: (comment: string) => void;
}

const STANCE_OPTIONS: Array<{
  id: DebateStanceMode;
  label: string;
}> = [
  { id: "balanced", label: "⚖️ Cân bằng 2 chiều" },
  { id: "pro-lean", label: "🔥 Nghiêng phe Ủng hộ" },
  { id: "con-lean", label: "🧐 Góc nhìn Phản biện" },
];

export function DeepAnalysisCard({
  report,
  rewriting = false,
  selectedPinnedComment,
  onRewriteFromAnalysis,
  onSelectDebateStance,
  onSelectPinnedComment,
}: DeepAnalysisCardProps) {
  const [expanded, setExpanded] = useState(true);
  const debate = report.debateAnalysis;
  const activeStance = debate?.selectedStance ?? "balanced";

  return (
    <section className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-slate-950 via-zinc-950 to-emerald-950/20 p-5 shadow-xl shadow-black/25">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex items-center gap-2.5 text-left"
        >
          <span className="text-sm font-semibold text-zinc-100">
            📊 Hồ sơ Phân tích Chuyên sâu từ AI (Đa nguồn)
          </span>
          {report.vietKieuLegalStatus ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
              <Scale className="h-3 w-3" />
              Pháp lý Việt kiều
            </span>
          ) : null}
          {report.sourcesUsed.length > 0 ? (
            <span className="rounded-full border border-sky-500/30 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
              {report.sourcesUsed.length} nguồn đối chiếu
            </span>
          ) : null}
          {expanded ? (
            <ChevronUp className="h-4 w-4 text-zinc-400" />
          ) : (
            <ChevronDown className="h-4 w-4 text-zinc-400" />
          )}
        </button>

        {onRewriteFromAnalysis ? (
          <button
            type="button"
            onClick={onRewriteFromAnalysis}
            disabled={rewriting}
            className="inline-flex items-center gap-1.5 rounded-xl border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/25 disabled:cursor-wait disabled:opacity-60"
          >
            {rewriting ? (
              <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {rewriting ? "Đang viết lại kịch bản..." : "🔄 Viết lại kịch bản từ hồ sơ phân tích này"}
          </button>
        ) : null}
      </div>

      {expanded ? (
        <div className="mt-4 flex flex-col gap-3.5 border-t border-zinc-800/80 pt-4 text-xs leading-5">
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
            <p className="font-semibold tracking-wide text-amber-300 uppercase">
              Luận điểm đắt giá
            </p>
            <p className="mt-1 text-sm font-medium text-zinc-100">{report.coreAngle}</p>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-2xl border border-zinc-800 bg-slate-950/70 p-3.5">
              <p className="flex items-center gap-1.5 font-semibold tracking-wide text-violet-300 uppercase">
                <Swords className="h-3.5 w-3.5" />
                Góc nhìn chiến thuật
              </p>
              <p className="mt-1.5 text-zinc-300">{report.tacticalFit}</p>
            </div>

            {report.vietKieuLegalStatus ? (
              <div className="rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-3.5">
                <p className="flex items-center gap-1.5 font-semibold tracking-wide text-emerald-300 uppercase">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Pháp lý Việt kiều
                </p>
                <p className="mt-1.5 text-emerald-100">{report.vietKieuLegalStatus}</p>
              </div>
            ) : (
              <div className="rounded-2xl border border-zinc-800 bg-slate-950/70 p-3.5">
                <p className="font-semibold tracking-wide text-zinc-400 uppercase">
                  Pháp lý Việt kiều
                </p>
                <p className="mt-1.5 text-zinc-500">
                  Không áp dụng (bài báo không thuộc nhóm cầu thủ Việt kiều / nhập tịch).
                </p>
              </div>
            )}
          </div>

          {debate ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-zinc-800 bg-slate-950/80 p-4">
              <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5">
                <p className="text-[11px] font-semibold tracking-wide text-amber-300 uppercase">
                  ⚔️ Tâm điểm tranh cãi
                </p>
                <p className="mt-0.5 text-sm font-semibold text-zinc-100">
                  {debate.centralQuestion}
                </p>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-2xl border border-emerald-500/30 bg-emerald-950/20 p-3.5">
                  <p className="font-semibold text-emerald-300">
                    🟢 Góc Ủng Hộ / Kỳ Vọng
                  </p>
                  <p className="mt-1 font-medium text-emerald-100">{debate.proSide.label}</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-zinc-300">
                    {debate.proSide.arguments.map((arg, i) => (
                      <li key={i}>{arg}</li>
                    ))}
                  </ul>
                  <p className="mt-2 border-t border-emerald-500/20 pt-1.5 text-[11px] text-emerald-200/90">
                    <strong>Dẫn chứng:</strong> {debate.proSide.keyEvidence}
                  </p>
                </div>

                <div className="rounded-2xl border border-orange-500/30 bg-orange-950/20 p-3.5">
                  <p className="font-semibold text-orange-300">
                    🟠 Góc Phản Biện / Thận Trọng
                  </p>
                  <p className="mt-1 font-medium text-orange-100">{debate.conSide.label}</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-zinc-300">
                    {debate.conSide.arguments.map((arg, i) => (
                      <li key={i}>{arg}</li>
                    ))}
                  </ul>
                  <p className="mt-2 border-t border-orange-500/20 pt-1.5 text-[11px] text-orange-200/90">
                    <strong>Dẫn chứng:</strong> {debate.conSide.keyEvidence}
                  </p>
                </div>
              </div>

              {onSelectDebateStance ? (
                <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-3">
                  <span className="mr-1 text-[11px] font-medium text-zinc-400">
                    Lập trường kịch bản:
                  </span>
                  {STANCE_OPTIONS.map((option) => {
                    const active = activeStance === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={rewriting}
                        onClick={() => {
                          if (!active) {
                            onSelectDebateStance(option.id);
                          }
                        }}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-medium transition disabled:opacity-60 ${
                          active
                            ? "border-violet-400 bg-violet-500/20 text-violet-100"
                            : "border-zinc-700 bg-slate-900 text-zinc-300 hover:border-zinc-500"
                        }`}
                      >
                        {option.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {debate.debatePinnedComments.length > 0 ? (
                <div className="flex flex-col gap-2 border-t border-zinc-800/80 pt-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
                    <MessageSquarePlus className="h-3.5 w-3.5 text-sky-400" />
                    3 mẫu Bình luận ghim kích tranh luận (dùng cho Bước 4):
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {debate.debatePinnedComments.map((comment, idx) => {
                      const isPinned =
                        (selectedPinnedComment || debate.debatePinnedComments[0]) === comment;
                      return (
                        <div
                          key={`${idx}-${comment.slice(0, 16)}`}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                            isPinned
                              ? "border-sky-500/45 bg-sky-500/10"
                              : "border-zinc-800 bg-slate-900/60"
                          }`}
                        >
                          <p className="min-w-0 flex-1 text-xs text-zinc-200">{comment}</p>
                          {onSelectPinnedComment ? (
                            <button
                              type="button"
                              onClick={() => onSelectPinnedComment(comment)}
                              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                                isPinned
                                  ? "border-sky-400 bg-sky-500/20 text-sky-100"
                                  : "border-zinc-700 text-zinc-300 hover:border-sky-400/60 hover:text-sky-100"
                              }`}
                            >
                              {isPinned ? (
                                <>
                                  <Check className="h-3 w-3" />
                                  Đã chọn ghim
                                </>
                              ) : (
                                <>
                                  <Pin className="h-3 w-3" />
                                  📌 Dùng làm bình luận ghim
                                </>
                              )}
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-emerald-500/25 bg-emerald-950/20 p-3.5">
                <p className="font-semibold text-emerald-300">👍 Luồng ủng hộ / Kỳ vọng</p>
                <p className="mt-1 text-zinc-300">{report.debateAngles.proSide}</p>
              </div>
              <div className="rounded-2xl border border-rose-500/25 bg-rose-950/20 p-3.5">
                <p className="font-semibold text-rose-300">🤔 Luồng hoài nghi / Thận trọng</p>
                <p className="mt-1 text-zinc-300">{report.debateAngles.conSide}</p>
              </div>
            </div>
          )}

          {report.verifiedFacts.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 font-medium text-zinc-400">Dữ kiện đối chiếu:</span>
              {report.verifiedFacts.map((fact, idx) => (
                <span
                  key={`${idx}-${fact.slice(0, 20)}`}
                  className="rounded-lg border border-zinc-800 bg-slate-900 px-2.5 py-1 text-[11px] text-zinc-300"
                >
                  {fact}
                </span>
              ))}
            </div>
          ) : null}

          {report.sourcesUsed.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800/80 pt-3">
              <span className="font-medium text-zinc-400">Nguồn đã đối chiếu:</span>
              {report.sourcesUsed.map((src) => (
                <a
                  key={src.url}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={src.title}
                  className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-slate-900/90 px-3 py-1 text-[11px] text-sky-300 transition hover:border-sky-400/60 hover:text-sky-200"
                >
                  <span className="max-w-[220px] truncate font-medium">
                    {src.source}: {src.title}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

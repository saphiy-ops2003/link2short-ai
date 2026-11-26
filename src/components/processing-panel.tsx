import { CircleCheck, LoaderCircle } from "lucide-react";
import type { RenderStatus } from "@/types/video";

interface ProcessingPanelProps {
  status: RenderStatus;
  error: string | null;
  onBack: () => void;
}

export function ProcessingPanel({ status, error, onBack }: ProcessingPanelProps) {
  const runningIndex = status.steps.findIndex((step) => step.state === "running");

  return (
    <section className="mx-auto flex w-full max-w-xl flex-col gap-6 rounded-3xl border border-zinc-800 bg-zinc-950/80 p-6 sm:p-8">
      <div>
        <p className="text-xs tracking-wide text-indigo-300 uppercase">Đang kết xuất</p>
        <h2 className="mt-2 text-2xl font-semibold text-zinc-50">{status.message}</h2>
        <p className="mt-2 text-sm text-zinc-400">
          {runningIndex >= 0
            ? `Bước ${runningIndex + 1}/${status.steps.length}`
            : status.currentStep === "done"
              ? "Video và phụ đề đã sẵn sàng"
              : "Đang chuẩn bị kết xuất"}
        </p>
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between text-xs text-zinc-400">
          <span>Tiến trình</span>
          <span>{status.progress}%</span>
        </div>
        <div
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={status.progress}
          aria-label="Tiến trình kết xuất video"
          className="h-3 overflow-hidden rounded-full border border-zinc-800 bg-slate-950"
        >
          <div
            className="h-full rounded-full bg-gradient-to-r from-violet-500 to-indigo-400 transition-all duration-500"
            style={{ width: `${status.progress}%` }}
          />
        </div>
      </div>

      <ol className="flex flex-col gap-2">
        {status.steps.map((step) => (
          <li
            key={step.key}
            className={`flex items-center gap-3 rounded-2xl border px-4 py-3 ${
              step.state === "running"
                ? "border-violet-500/60 bg-violet-500/10"
                : "border-zinc-800"
            }`}
          >
            {step.state === "done" ? (
              <CircleCheck className="h-5 w-5 shrink-0 text-violet-300" />
            ) : step.state === "running" ? (
              <LoaderCircle className="h-5 w-5 shrink-0 animate-spin text-indigo-300" />
            ) : (
              <span className="h-5 w-5 shrink-0 rounded-full border border-zinc-700" />
            )}
            <span
              className={`text-sm ${step.state === "pending" ? "text-zinc-500" : "text-zinc-100"}`}
            >
              {step.label}
            </span>
            <span className="ml-auto text-xs text-zinc-500">
              {step.state === "running"
                ? "Đang chạy"
                : step.state === "done"
                  ? "Xong"
                  : "Chờ"}
            </span>
          </li>
        ))}
      </ol>

      {error ? (
        <div className="flex flex-col gap-3">
          <p role="alert" className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </p>
          <button
            type="button"
            onClick={onBack}
            className="rounded-2xl border border-zinc-700 px-4 py-3 text-sm text-zinc-200 hover:border-zinc-500"
          >
            Quay lại kịch bản
          </button>
        </div>
      ) : null}
    </section>
  );
}

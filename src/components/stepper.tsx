import { Check } from "lucide-react";

export type StudioStep = 1 | 2 | 3 | 4;

interface StepDefinition {
  id: StudioStep;
  title: string;
  description: string;
}

const STEPS: readonly StepDefinition[] = [
  { id: 1, title: "Cấu hình", description: "URL và phong cách" },
  { id: 2, title: "Kịch bản", description: "Sửa từng cảnh" },
  { id: 3, title: "Kết xuất", description: "Ghép video" },
  { id: 4, title: "Xuất file", description: "Xem và tải" },
];

interface StepperProps {
  current: StudioStep;
  maxReached: StudioStep;
  onSelect: (step: StudioStep) => void;
}

export function Stepper({ current, maxReached, onSelect }: StepperProps) {
  return (
    <nav aria-label="Các bước tạo video" className="grid grid-cols-4 gap-2">
      {STEPS.map((step, index) => {
        const locked = step.id === 3 || step.id > maxReached || current === 3;
        const active = step.id === current;
        const complete = step.id < current || (current === 4 && step.id < 4);
        return (
          <button
            key={step.id}
            type="button"
            disabled={locked}
            onClick={() => onSelect(step.id)}
            className={`group relative flex min-w-0 items-center gap-3 rounded-2xl border px-3 py-3 text-left transition ${
              active
                ? "border-violet-500/70 bg-violet-500/10"
                : "border-zinc-800 bg-zinc-950/50 hover:border-zinc-700 disabled:hover:border-zinc-800"
            } disabled:cursor-default disabled:opacity-80`}
          >
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                active
                  ? "bg-gradient-to-br from-violet-500 to-indigo-500 text-white"
                  : complete
                    ? "bg-violet-500/20 text-violet-200"
                    : "bg-zinc-900 text-zinc-400"
              }`}
            >
              {complete && !active ? <Check className="h-4 w-4" /> : step.id}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium text-zinc-100">
                {step.title}
              </span>
              <span className="hidden truncate text-xs text-zinc-500 sm:block">
                {step.description}
              </span>
            </span>
            {index < STEPS.length - 1 ? (
              <span className="absolute top-1/2 -right-2 hidden h-px w-2 bg-zinc-800 sm:block" />
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}

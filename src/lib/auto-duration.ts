import type { AutoDurationStrategy, DurationEstimateResult } from "@/types/video";

export const AUTO_DURATION_STRATEGY_KEY = "link2short_auto_duration_strategy";

export const AUTO_DURATION_STRATEGIES: Array<{
  id: AutoDurationStrategy;
  label: string;
}> = [
  {
    id: "ai-recommended",
    label: "✨ AI tự chọn tối ưu theo từng bài (Khuyên dùng)",
  },
  {
    id: "fast",
    label: "⚡ Luôn làm tin nhanh (~35s - 40s)",
  },
  {
    id: "detailed",
    label: "📖 Ưu tiên kể chuyện chi tiết (~70s - 90s)",
  },
];

export function readStoredAutoDurationStrategy(): AutoDurationStrategy {
  if (typeof window === "undefined") {
    return "ai-recommended";
  }
  try {
    const raw = window.localStorage.getItem(AUTO_DURATION_STRATEGY_KEY);
    if (raw === "ai-recommended" || raw === "fast" || raw === "detailed") {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return "ai-recommended";
}

export async function resolveAutoDurationSeconds(
  url: string,
  strategy: AutoDurationStrategy,
  signal?: AbortSignal,
): Promise<number> {
  if (strategy === "fast") {
    return 38;
  }
  if (strategy === "detailed") {
    return 80;
  }

  try {
    const res = await fetch("/api/estimate-duration", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url }),
      signal,
    });
    if (!res.ok) {
      return 60;
    }
    const data = (await res.json()) as Partial<DurationEstimateResult>;
    const recommended = data.options?.find((opt) => opt.recommended && !opt.disabled);
    if (recommended && Number.isFinite(recommended.seconds)) {
      return recommended.seconds;
    }
    const firstEnabled = data.options?.find((opt) => !opt.disabled);
    return firstEnabled?.seconds ?? 60;
  } catch {
    return 60;
  }
}

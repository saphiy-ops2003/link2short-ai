import type { RenderStatus, RenderStep, RenderStepKey } from "@/types/video";

interface RenderStepDefinition {
  key: RenderStepKey;
  label: string;
  message: string;
}

export const RENDER_STEPS: readonly RenderStepDefinition[] = [
  {
    key: "images",
    label: "Tạo ảnh minh họa dọc 9:16",
    message: "Đang tạo ảnh minh họa 9:16...",
  },
  {
    key: "voice",
    label: "Tổng hợp giọng đọc",
    message: "Đang tổng hợp giọng đọc...",
  },
  {
    key: "compose",
    label: "Ghép hình, tiếng và phụ đề",
    message: "Đang ghép video và phụ đề...",
  },
];

const STEP_ORDER: readonly RenderStepKey[] = ["images", "voice", "compose"];

export function idleRenderStatus(): RenderStatus {
  return {
    progress: 0,
    currentStep: "images",
    message: "Sẵn sàng kết xuất",
    steps: pendingSteps(),
  };
}

export function renderProgress(
  step: RenderStepKey,
  progress: number,
  message?: string,
): RenderStatus {
  const currentIndex = STEP_ORDER.indexOf(step);
  const definition = RENDER_STEPS.find((item) => item.key === step);
  const steps: RenderStep[] = RENDER_STEPS.map((item) => {
    const index = STEP_ORDER.indexOf(item.key);
    return {
      key: item.key,
      label: item.label,
      state: index < currentIndex ? "done" : index === currentIndex ? "running" : "pending",
    };
  });

  return {
    progress: Math.min(99, Math.max(0, Math.round(progress))),
    currentStep: step,
    message: message ?? definition?.message ?? "Đang kết xuất...",
    steps,
  };
}

export function completedRenderStatus(): RenderStatus {
  return {
    progress: 100,
    currentStep: "done",
    message: "Đã xuất video dọc và phụ đề",
    steps: RENDER_STEPS.map((step) => ({
      key: step.key,
      label: step.label,
      state: "done",
    })),
  };
}

function pendingSteps(): RenderStep[] {
  return RENDER_STEPS.map((step) => ({
    key: step.key,
    label: step.label,
    state: "pending",
  }));
}

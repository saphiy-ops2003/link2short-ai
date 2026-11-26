import type {
  AutoDurationStrategy,
  DebateStanceMode,
  ProjectConfig,
  Scene,
  SeriesPartPlan,
  TrendingNewsItem,
} from "@/types/video";

export const AUTOPILOT_SESSION_STORAGE_KEY = "link2short_autopilot_session";

export type AutoPilotStageStatus = "pending" | "running" | "done" | "error";

export interface AutoPilotStageInfo {
  id: 1 | 2 | 3 | 4;
  title: string;
  status: AutoPilotStageStatus;
  detail: string;
}

export interface PersistedAutoPilotSession {
  version: 1;
  sourceUrl: string;
  config: ProjectConfig;
  autoDurationStrategy: AutoDurationStrategy;
  seriesPlan?: SeriesPartPlan;
  clusterArticles?: TrendingNewsItem[];
  recommendedStance?: DebateStanceMode;
  stages: AutoPilotStageInfo[];
  resumeStage: 1 | 2 | 3 | 4;
  failedStage: 1 | 2 | 3 | 4 | null;
  errorMessage: string | null;
  renderJobId: string | null;
  renderPercent: number;
  intermediate: {
    jobId: string | null;
    title: string;
    openingHookBanner?: string;
    coverHeadline?: string;
    scenes: Scene[];
  };
  updatedAt: number;
}

export function readAutoPilotSession(): PersistedAutoPilotSession | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(AUTOPILOT_SESSION_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Partial<PersistedAutoPilotSession>;
    if (
      parsed.version !== 1 ||
      typeof parsed.sourceUrl !== "string" ||
      !parsed.sourceUrl.trim() ||
      !parsed.config ||
      !Array.isArray(parsed.stages) ||
      !parsed.intermediate ||
      !Array.isArray(parsed.intermediate.scenes)
    ) {
      return null;
    }
    return parsed as PersistedAutoPilotSession;
  } catch {
    return null;
  }
}

export function saveAutoPilotSession(session: PersistedAutoPilotSession): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(AUTOPILOT_SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // ignore storage quota or private mode errors
  }
}

export function clearAutoPilotSession(): void {
  if (typeof window === "undefined") {
    return;
  }
  try {
    window.localStorage.removeItem(AUTOPILOT_SESSION_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

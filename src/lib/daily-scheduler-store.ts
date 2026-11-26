import { existsSync, mkdirSync } from "node:fs";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { BUILT_IN_PRESETS } from "@/lib/brand-presets";
import { publicRoot } from "@/lib/jobs";
import type { DailyScheduleConfig, SchedulerRunLog } from "@/types/video";

export interface DailySchedulerState {
  config: DailyScheduleConfig;
  isRunnerBusy: boolean;
  lastTriggeredSlotKey?: string;
  processedUrls: string[];
  logs: SchedulerRunLog[];
}

export const DEFAULT_DAILY_SCHEDULE_CONFIG: DailyScheduleConfig = {
  enabled: false,
  timeSlots: ["07:30", "18:30"],
  videosPerSlot: 2,
  nicheStrategy: "viet-kieu-first",
  durationStrategy: "ai-recommended",
  presetId: BUILT_IN_PRESETS[0].id,
  minElevenLabsCredits: 1500,
};

const MAX_LOGS = 20;
const MAX_PROCESSED_URLS = 300;
const TIME_SLOT_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function dailySchedulerStatePath(): string {
  return path.join(publicRoot(), "temp", "daily-scheduler-state.json");
}

export function normalizeDailyScheduleConfig(
  value: unknown,
): DailyScheduleConfig {
  if (!value || typeof value !== "object") {
    return { ...DEFAULT_DAILY_SCHEDULE_CONFIG };
  }
  const rec = value as Record<string, unknown>;

  const enabled =
    typeof rec.enabled === "boolean"
      ? rec.enabled
      : DEFAULT_DAILY_SCHEDULE_CONFIG.enabled;

  const rawSlots = Array.isArray(rec.timeSlots)
    ? rec.timeSlots
        .filter((s): s is string => typeof s === "string")
        .map((s) => s.trim())
        .filter((s) => TIME_SLOT_PATTERN.test(s))
    : DEFAULT_DAILY_SCHEDULE_CONFIG.timeSlots;

  const uniqueSlots = Array.from(new Set(rawSlots)).sort();

  const rawVideos = Number(rec.videosPerSlot);
  const videosPerSlot =
    Number.isFinite(rawVideos) && rawVideos >= 1 && rawVideos <= 3
      ? Math.round(rawVideos)
      : DEFAULT_DAILY_SCHEDULE_CONFIG.videosPerSlot;

  const nicheStrategy =
    rec.nicheStrategy === "all-trending" || rec.nicheStrategy === "viet-kieu-first"
      ? rec.nicheStrategy
      : DEFAULT_DAILY_SCHEDULE_CONFIG.nicheStrategy;

  const durationStrategy =
    rec.durationStrategy === "fast-40s" ||
    rec.durationStrategy === "deep-75s" ||
    rec.durationStrategy === "ai-recommended"
      ? rec.durationStrategy
      : DEFAULT_DAILY_SCHEDULE_CONFIG.durationStrategy;

  const presetId =
    typeof rec.presetId === "string" && rec.presetId.trim()
      ? rec.presetId.trim()
      : DEFAULT_DAILY_SCHEDULE_CONFIG.presetId;

  const rawCredits = Number(rec.minElevenLabsCredits);
  const minElevenLabsCredits =
    Number.isFinite(rawCredits) && rawCredits >= 0 && rawCredits <= 100000
      ? Math.round(rawCredits)
      : DEFAULT_DAILY_SCHEDULE_CONFIG.minElevenLabsCredits;

  return {
    enabled,
    timeSlots: uniqueSlots.length > 0 ? uniqueSlots : ["07:30", "18:30"],
    videosPerSlot,
    nicheStrategy,
    durationStrategy,
    presetId,
    minElevenLabsCredits,
  };
}

export async function readDailySchedulerState(): Promise<DailySchedulerState> {
  const filePath = dailySchedulerStatePath();
  if (!existsSync(filePath)) {
    return {
      config: { ...DEFAULT_DAILY_SCHEDULE_CONFIG },
      isRunnerBusy: false,
      processedUrls: [],
      logs: [],
    };
  }

  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<DailySchedulerState>;
    return {
      config: normalizeDailyScheduleConfig(parsed.config),
      isRunnerBusy: Boolean(parsed.isRunnerBusy),
      ...(typeof parsed.lastTriggeredSlotKey === "string"
        ? { lastTriggeredSlotKey: parsed.lastTriggeredSlotKey }
        : {}),
      processedUrls: Array.isArray(parsed.processedUrls)
        ? parsed.processedUrls.filter((u): u is string => typeof u === "string")
        : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs.slice(0, MAX_LOGS) : [],
    };
  } catch {
    return {
      config: { ...DEFAULT_DAILY_SCHEDULE_CONFIG },
      isRunnerBusy: false,
      processedUrls: [],
      logs: [],
    };
  }
}

export async function writeDailySchedulerState(
  state: DailySchedulerState,
): Promise<void> {
  const filePath = dailySchedulerStatePath();
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });

  const trimmedState: DailySchedulerState = {
    ...state,
    processedUrls: state.processedUrls.slice(-MAX_PROCESSED_URLS),
    logs: state.logs.slice(0, MAX_LOGS),
  };

  const tempPath = path.join(
    dir,
    `daily-scheduler-state.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`,
  );
  await writeFile(tempPath, JSON.stringify(trimmedState, null, 2), "utf8");

  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      await rename(tempPath, filePath);
      return;
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }
  }

  try {
    await rm(tempPath, { force: true });
  } catch {
    // ignore cleanup error
  }

  console.warn("[daily-scheduler-store] Không thể ghi file trạng thái:", lastError);
}

export async function updateDailyScheduleConfig(
  config: DailyScheduleConfig,
): Promise<DailySchedulerState> {
  const current = await readDailySchedulerState();
  const next: DailySchedulerState = {
    ...current,
    config: normalizeDailyScheduleConfig(config),
  };
  await writeDailySchedulerState(next);
  return next;
}

export async function upsertSchedulerRunLog(
  log: SchedulerRunLog,
  extra?: {
    isRunnerBusy?: boolean;
    processedUrlsToAdd?: string[];
    lastTriggeredSlotKey?: string;
  },
): Promise<DailySchedulerState> {
  const current = await readDailySchedulerState();
  const existingIdx = current.logs.findIndex((item) => item.id === log.id);
  const nextLogs =
    existingIdx >= 0
      ? current.logs.map((item) => (item.id === log.id ? log : item))
      : [log, ...current.logs];

  const mergedProcessed = extra?.processedUrlsToAdd?.length
    ? Array.from(new Set([...current.processedUrls, ...extra.processedUrlsToAdd]))
    : current.processedUrls;

  const next: DailySchedulerState = {
    ...current,
    ...(typeof extra?.isRunnerBusy === "boolean"
      ? { isRunnerBusy: extra.isRunnerBusy }
      : {}),
    ...(extra?.lastTriggeredSlotKey
      ? { lastTriggeredSlotKey: extra.lastTriggeredSlotKey }
      : {}),
    processedUrls: mergedProcessed,
    logs: nextLogs.slice(0, MAX_LOGS),
  };
  await writeDailySchedulerState(next);
  return next;
}

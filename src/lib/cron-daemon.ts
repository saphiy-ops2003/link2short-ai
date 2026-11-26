import {
  executeScheduledAutoPilot,
  isDailyRunnerBusy,
} from "@/lib/daily-scheduler-runner";
import { readDailySchedulerState } from "@/lib/daily-scheduler-store";

declare global {
  var __link2shortCronStarted: boolean | undefined;
}

const CHECK_INTERVAL_MS = 30_000;

function getVietnamDateAndTime(now: Date): { ymd: string; hhmm: string } {
  const hhmm = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(now);

  const ymd = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);

  return { ymd, hhmm };
}

async function checkAndTriggerSchedule(): Promise<void> {
  try {
    const state = await readDailySchedulerState();
    if (!state.config.enabled || state.isRunnerBusy || isDailyRunnerBusy()) {
      return;
    }

    const { ymd, hhmm } = getVietnamDateAndTime(new Date());
    if (!state.config.timeSlots.includes(hhmm)) {
      return;
    }

    const slotKey = `${ymd}_${hhmm}`;
    if (state.lastTriggeredSlotKey === slotKey) {
      return;
    }

    console.log(`[cron-daemon] Kích hoạt lịch tự động khung giờ ${hhmm} (${slotKey})`);
    void executeScheduledAutoPilot("scheduled", hhmm, { slotKey });
  } catch (error) {
    console.error("[cron-daemon] Lỗi kiểm tra lịch tự động:", error);
  }
}

export function startDailyCronDaemon(): void {
  if (globalThis.__link2shortCronStarted) {
    return;
  }
  globalThis.__link2shortCronStarted = true;

  console.log("[cron-daemon] Đã khởi động bộ hẹn giờ tự động (UTC+7 Asia/Ho_Chi_Minh)");
  setInterval(() => {
    void checkAndTriggerSchedule();
  }, CHECK_INTERVAL_MS);
}

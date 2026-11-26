import {
  executeScheduledAutoPilot,
  isDailyRunnerBusy,
} from "@/lib/daily-scheduler-runner";
import {
  normalizeDailyScheduleConfig,
  readDailySchedulerState,
  updateDailyScheduleConfig,
} from "@/lib/daily-scheduler-store";

function resolveRequestOrigin(request: Request): string {
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  const proto = request.headers.get("x-forwarded-proto") ?? "http";
  if (host) {
    return `${proto}://${host}`;
  }
  return new URL(request.url).origin;
}

export async function GET() {
  try {
    const state = await readDailySchedulerState();
    return Response.json({
      config: state.config,
      isRunnerBusy: state.isRunnerBusy || isDailyRunnerBusy(),
      logs: state.logs,
    });
  } catch (error) {
    console.error("[api/daily-scheduler] GET error:", error);
    return Response.json(
      { error: "Không đọc được cấu hình lịch tự động." },
      { status: 500 },
    );
  }
}

export async function POST(request: Request) {
  try {
    const raw: unknown = await request.json();
    const normalized = normalizeDailyScheduleConfig(raw);
    const updated = await updateDailyScheduleConfig(normalized);
    return Response.json({
      config: updated.config,
      isRunnerBusy: updated.isRunnerBusy || isDailyRunnerBusy(),
      logs: updated.logs,
    });
  } catch (error) {
    console.error("[api/daily-scheduler] POST error:", error);
    return Response.json(
      { error: "Không thể lưu cấu hình lịch tự động." },
      { status: 500 },
    );
  }
}

export async function PUT(request: Request) {
  try {
    const state = await readDailySchedulerState();
    if (state.isRunnerBusy || isDailyRunnerBusy()) {
      return Response.json(
        { error: "Bộ chạy tự động đang xử lý một phiên khác. Vui lòng đợi." },
        { status: 409 },
      );
    }

    const baseUrl = resolveRequestOrigin(request);
    void executeScheduledAutoPilot("manual-test", "Chạy thử ngay", { baseUrl });

    return Response.json(
      {
        ok: true,
        message: "Đã kích hoạt chạy thử lịch tự động ngay lập tức.",
      },
      { status: 202 },
    );
  } catch (error) {
    console.error("[api/daily-scheduler] PUT error:", error);
    return Response.json(
      { error: "Không thể kích hoạt chạy thử lịch tự động." },
      { status: 500 },
    );
  }
}

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startDailyCronDaemon } = await import("@/lib/cron-daemon");
    startDailyCronDaemon();
  }
}

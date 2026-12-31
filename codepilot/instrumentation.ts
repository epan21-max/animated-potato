/**
 * Next.js server startup hook: schedules the retention job (Settings → Privacy).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startRetentionScheduler } = await import("./lib/retention");
  startRetentionScheduler();
}

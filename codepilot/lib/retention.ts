/**
 * Data retention (Settings → Privacy):
 *  - "auto-delete conversations older than N days" (0 = never)
 *  - "auto-delete agent trace after 24h" (steps + trace of finished runs)
 * Runs on an interval from instrumentation.ts and lazily from the conversation
 * list, at most once an hour.
 */
import { rmSync } from "node:fs";
import { db } from "@/lib/db";
import { UPLOADS_DIR } from "@/lib/data-dir";
import { removeConversationArtifactFiles } from "@/lib/artifacts/binary";
import { getUserSettings } from "@/lib/user-settings";
import { logger } from "@/lib/logger";

export const RETENTION_INTERVAL_MS = 60 * 60 * 1000;
export const TRACE_RETENTION_MS = 24 * 60 * 60 * 1000;

const globalRef = globalThis as unknown as { __codepilotRetentionAt?: number };

export async function runRetention(now = new Date()): Promise<{ conversations: number; traces: number }> {
  const settings = await getUserSettings();
  let conversations = 0;
  let traces = 0;
  const days = settings.privacy.retentionDays;
  if (days > 0) {
    const cutoff = new Date(now.getTime() - days * 86_400_000);
    const stale = await db.conversation.findMany({ where: { updatedAt: { lt: cutoff }, pinned: false }, select: { id: true } });
    if (stale.length) {
      await db.conversation.deleteMany({ where: { id: { in: stale.map((c) => c.id) } } });
      for (const c of stale) {
        rmSync(`${UPLOADS_DIR()}/${c.id}`, { recursive: true, force: true });
        removeConversationArtifactFiles(c.id);
      }
      conversations = stale.length;
      logger.info("retention", `deleted ${conversations} conversation(s) older than ${days} day(s)`);
    }
  }
  if (settings.privacy.autoDeleteTrace) {
    const cutoff = new Date(now.getTime() - TRACE_RETENTION_MS);
    const runs = await db.agentRun.findMany({ where: { finishedAt: { lt: cutoff }, status: { in: ["done", "error", "aborted"] } }, select: { id: true } });
    if (runs.length) {
      await db.agentRun.updateMany({ where: { id: { in: runs.map((r) => r.id) } }, data: { steps: [], trace: [] } });
      traces = runs.length;
    }
  }
  globalRef.__codepilotRetentionAt = now.getTime();
  return { conversations, traces };
}

export function retentionDue(now = Date.now()): boolean {
  return !globalRef.__codepilotRetentionAt || now - globalRef.__codepilotRetentionAt >= RETENTION_INTERVAL_MS;
}

export function startRetentionScheduler() {
  const tick = () => runRetention().catch((err) => logger.warn("retention", "skipped", { message: err instanceof Error ? err.message : String(err) }));
  const timer = setInterval(tick, RETENTION_INTERVAL_MS);
  timer.unref();
  setTimeout(tick, 15_000).unref();
  return () => clearInterval(timer);
}

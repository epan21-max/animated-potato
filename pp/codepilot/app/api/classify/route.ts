import { classifyMessage } from "@/lib/ai/classifier";
import { getServerRateLimiter } from "@/lib/ai/rateLimiter";
import { db } from "@/lib/db";
import { toErrorResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";

export const runtime = "nodejs";

/** POST /api/classify { message } -> { skillIds, confidence, source } */
export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as { message?: unknown } | null;
    if (!body || typeof body.message !== "string" || !body.message.trim()) {
      return Response.json({ error: "BAD_REQUEST", message: "message is required." }, { status: 400 });
    }
    if (!getServerRateLimiter().tryAcquire()) {
      const status = getServerRateLimiter().peek();
      return Response.json({ error: "RATE_LIMIT", retryAfter: Math.ceil(status.retryAfterMs / 1000) }, { status: 429 });
    }
    const skills = await db.skill.findMany({ where: { enabled: true, autoInvoke: true } });
    const settings = await getSettings();
    const result = await classifyMessage(
      body.message,
      skills.map((s) => ({ name: s.name, displayName: s.displayName, description: s.description, triggers: (s.triggers as string[]) ?? [] })),
      { threshold: settings.classifierThreshold },
    );
    result.skillIds = result.skillIds.slice(0, settings.maxSkillsPerMessage);
    return Response.json(result);
  } catch (err) {
    return toErrorResponse(err);
  }
}

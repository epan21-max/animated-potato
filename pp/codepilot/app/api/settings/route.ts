import { getQueueStats } from "@/lib/ai/queue";
import { getRateLimitStatus, getServerRateLimiter } from "@/lib/ai/rateLimiter";
import { getLlmEnv } from "@/lib/ai/client";
import { MODEL_META } from "@/lib/ai/models";
import { DEFAULT_SETTINGS, getSettings, normalizeSettingsPatch, updateSettings, type SettingsPatch } from "@/lib/settings";
import { toErrorResponse } from "@/lib/errors";
import { maskKey } from "@/lib/utils";

export const runtime = "nodejs";

export async function GET() {
  const settings = await getSettings();
  const { apiKey, baseUrl, configured } = getLlmEnv();
  return Response.json({
    settings,
    defaults: DEFAULT_SETTINGS,
    apiKey: { configured, masked: maskKey(apiKey) },
    baseUrl,
    rateLimit: getRateLimitStatus(),
    queue: getQueueStats(),
    models: MODEL_META,
  });
}

export async function PUT(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as SettingsPatch & { resetRateLimiter?: unknown };
    if (body.resetRateLimiter === true) {
      getServerRateLimiter().reset();
      return Response.json({ settings: await getSettings(), rateLimit: getRateLimitStatus() });
    }
    const { value, error } = normalizeSettingsPatch(body);
    if (error || !value) {
      return Response.json({ error: "BAD_REQUEST", message: error ?? "No settings to update." }, { status: 400 });
    }
    const settings = await updateSettings(value);
    return Response.json({ settings });
  } catch (err) {
    return toErrorResponse(err);
  }
}

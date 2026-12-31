import { getQueueStats } from "@/lib/ai/queue";
import { getRateLimitStatus, getServerRateLimiter } from "@/lib/ai/rateLimiter";
import { getLlmEnv } from "@/lib/ai/client";
import { AVAILABLE_MODELS, MODEL_META } from "@/lib/ai/models";
import { ALL_SECTIONS, CLIENT_SECTIONS, DEFAULT_SETTINGS, type Settings, type SettingsSection } from "@/lib/settings/schema";
import { getSettings, updateSettings, type AppSettings, type SettingsPatch } from "@/lib/settings";
import { getUserSettings, resetUserSettings, updateUserSettings } from "@/lib/user-settings";
import { clearClassifierCache } from "@/lib/ai/classifier";
import { clearFetchCache } from "@/lib/agent/safeFetch";
import { ALL_TOOLS, defaultPermission, permissionFor } from "@/lib/agent/tools";
import { toErrorResponse } from "@/lib/errors";
import { maskKey } from "@/lib/utils";
import { logger } from "@/lib/logger";

export const runtime = "nodejs";

export async function GET() {
  const [flat, settings] = await Promise.all([getSettings(), getUserSettings()]);
  const { apiKey, baseUrl, configured } = getLlmEnv();
  const tools = ALL_TOOLS.map((tool) => ({ name: tool.name, category: tool.category, description: tool.description, readOnly: tool.readOnly === true, dangerous: tool.dangerous !== undefined && tool.dangerous !== false, default: defaultPermission(tool), permission: permissionFor(tool, settings), requires: tool.requires ?? null }));
  return Response.json({
    settings,
    defaults: DEFAULT_SETTINGS,
    serverSections: ALL_SECTIONS.filter((s) => !CLIENT_SECTIONS.includes(s)),
    flat: flat as unknown as AppSettings,
    apiKey: { configured, masked: maskKey(apiKey), key: configured && settings.privacy.apiKeyVisibility ? apiKey : null },
    baseUrl,
    rateLimit: getRateLimitStatus(),
    queue: getQueueStats(),
    models: MODEL_META,
    tools,
  });
}

/**
 * PATCH { section: { key: value, … }, … } -> validate, persist and return the full document.
 * Also accepts `{ reset: ["appearance"] }` and `{ resetRateLimiter: true }`.
 */
export async function PATCH(request: Request) {
  try {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (body.resetRateLimiter === true) {
      getServerRateLimiter().reset();
      return Response.json({ settings: await getUserSettings(), rateLimit: getRateLimitStatus() });
    }
    if (Array.isArray(body.reset)) {
      const sections = body.reset.filter((s): s is SettingsSection => ALL_SECTIONS.includes(s as SettingsSection));
      if (!sections.length) return Response.json({ error: "BAD_REQUEST", message: "reset must list at least one section." }, { status: 400 });
      return Response.json({ settings: await resetUserSettings(sections) });
    }
    const patch = Object.fromEntries(Object.entries(body).filter(([k]) => ALL_SECTIONS.includes(k as SettingsSection)));
    if (Object.keys(patch).length === 0) return Response.json({ error: "BAD_REQUEST", message: "No settings to update." }, { status: 400 });
    const settings = await updateUserSettings(patch);
    logger.info("settings", "updated", { sections: Object.keys(patch) });
    return Response.json({ settings });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** Legacy flat update (pre-Phase-2 clients): PUT { defaultModel, autoInvoke, … }. */
export async function PUT(request: Request) {
  try {
    const body = (await request.json().catch(() => ({}))) as SettingsPatch & { resetRateLimiter?: unknown };
    if (body.resetRateLimiter === true) {
      getServerRateLimiter().reset();
      return Response.json({ settings: await getSettings(), rateLimit: getRateLimitStatus() });
    }
    const FLAT_KEYS = ["defaultModel", "autoInvoke", "classifierThreshold", "maxSkillsPerMessage", "autoDetectArtifacts", "artifactMinLines", "previewTheme", "contextWarnPercent", "autoSummarize"];
    const flat = Object.fromEntries(Object.entries(body).filter(([k]) => FLAT_KEYS.includes(k)));
    if (Object.keys(flat).length === 0) return Response.json({ error: "BAD_REQUEST", message: "No settings to update." }, { status: 400 });
    if (flat.defaultModel !== undefined && !(AVAILABLE_MODELS as readonly string[]).includes(flat.defaultModel as string)) return Response.json({ error: "BAD_REQUEST", message: "Unknown model." }, { status: 400 });
    const settings = await updateSettings(flat as Partial<AppSettings>);
    return Response.json({ settings });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** POST { action: "clearClassifierCache" | "resetRateLimiter" } */
export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => null)) ?? {}) as { action?: string };
    if (body.action === "clearClassifierCache") {
      clearClassifierCache();
      clearFetchCache();
      return Response.json({ ok: true, cleared: ["classifier", "fetch"] });
    }
    if (body.action === "resetRateLimiter") {
      getServerRateLimiter().reset();
      return Response.json({ ok: true, rateLimit: getRateLimitStatus() });
    }
    return Response.json({ error: "BAD_REQUEST", message: "Unknown action." }, { status: 400 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export type { Settings };

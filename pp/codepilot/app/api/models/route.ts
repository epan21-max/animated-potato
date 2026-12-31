import { AVAILABLE_MODELS, CLASSIFIER_MODEL, DEFAULT_MODEL, MODEL_META, modelsByCategory } from "@/lib/ai/models";
import { getLlmEnv } from "@/lib/ai/client";

export const runtime = "nodejs";

/** GET /api/models -> hard-coded catalogue. Add ?remote=1 to also ask the router which of them it currently serves. */
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const payload: Record<string, unknown> = {
    models: MODEL_META,
    groups: modelsByCategory(),
    defaultModel: DEFAULT_MODEL,
    classifierModel: CLASSIFIER_MODEL,
  };

  if (searchParams.get("remote") === "1") {
    payload.remote = await checkRemote();
  }
  return Response.json(payload);
}

async function checkRemote() {
  const { apiKey, baseUrl, configured } = getLlmEnv();
  if (!configured) return { ok: false, error: "IKEM_API_KEY is not configured" };
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timer);
    if (!res.ok) return { ok: false, status: res.status, error: `Router answered ${res.status}` };
    const json = (await res.json()) as { data?: { id: string }[] };
    const upstream = new Set((json.data ?? []).map((m) => m.id));
    return {
      ok: true,
      status: res.status,
      latencyMs: Date.now() - started,
      upstreamCount: upstream.size,
      missingUpstream: AVAILABLE_MODELS.filter((id) => !upstream.has(id)),
      notInCatalogue: [...upstream].filter((id) => !(AVAILABLE_MODELS as readonly string[]).includes(id)),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not reach the router" };
  }
}

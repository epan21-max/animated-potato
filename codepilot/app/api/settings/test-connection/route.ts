import { AVAILABLE_MODELS } from "@/lib/ai/models";
import { getLlmEnv } from "@/lib/ai/client";

export const runtime = "nodejs";

/** POST /api/settings/test-connection -> calls GET /models on the router and reports status, latency and catalogue drift. */
export async function POST() {
  const { apiKey, baseUrl, configured } = getLlmEnv();
  if (!configured) return Response.json({ ok: false, status: 0, latencyMs: 0, error: "IKEM_API_KEY is not configured. Add it to .env.local and restart the server." });
  const started = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetch(`${baseUrl.replace(/\/$/, "")}/models`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: controller.signal, cache: "no-store" });
    clearTimeout(timer);
    const latencyMs = Date.now() - started;
    if (!res.ok) return Response.json({ ok: false, status: res.status, latencyMs, error: `The router answered ${res.status} ${res.statusText}`.trim() });
    const json = (await res.json().catch(() => ({}))) as { data?: { id: string }[] };
    const upstream = new Set((json.data ?? []).map((m) => m.id));
    return Response.json({
      ok: true,
      status: res.status,
      latencyMs,
      upstreamCount: upstream.size,
      catalogued: AVAILABLE_MODELS.length,
      missingUpstream: AVAILABLE_MODELS.filter((id) => !upstream.has(id)),
      notInCatalogue: [...upstream].filter((id) => !(AVAILABLE_MODELS as readonly string[]).includes(id)).slice(0, 50),
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    return Response.json({ ok: false, status: 0, latencyMs: Date.now() - started, error: err instanceof Error ? (err.name === "AbortError" ? "The router did not answer within 8s." : err.message) : "Could not reach the router" });
  }
}

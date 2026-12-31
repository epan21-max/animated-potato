import { getUserSettings } from "@/lib/user-settings";
import { clearFetchCache, fetchOptionsFromSettings, safeFetch, truncate } from "@/lib/agent/safeFetch";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/**
 * GET /api/browser/fetch?url=... -> server-side fetch (bypasses CORS) with the
 * same SSRF guards, size and timeout limits and 5-minute cache as the agent's
 * browser_fetch tool. Returns JSON: { status, headers, contentType, text, truncated }.
 * `clearCache=1` empties the cache.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    if (searchParams.get("clearCache") === "1") {
      clearFetchCache();
      return Response.json({ ok: true, cleared: true });
    }
    const url = searchParams.get("url") ?? "";
    const extractText = searchParams.get("extractText") !== "0";
    if (!url) return Response.json({ error: "BAD_REQUEST", message: "url is required." }, { status: 400 });
    const settings = await getUserSettings();
    if (!settings.capabilities.webFetch) return Response.json({ error: "FORBIDDEN", message: "Web fetch is disabled in Settings → Capabilities." }, { status: 403 });
    const res = await safeFetch(url, { ...fetchOptionsFromSettings(settings.capabilities), maxBytes: 5 * 1024 * 1024 });
    const isHtml = res.contentType.includes("html") || res.contentType.includes("xml");
    const text = extractText && isHtml ? truncate(res.text.replace(/<script\b[\s\S]*?<\/script>/gi, "").replace(/<style\b[\s\S]*?<\/style>/gi, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), 50_000) : truncate(res.text, 50_000);
    return Response.json({ status: res.status, contentType: res.contentType, headers: res.headers, text, truncated: res.truncated || text.includes("[truncated"), url: res.url, fromCache: res.fromCache });
  } catch (err) {
    return toErrorResponse(err);
  }
}

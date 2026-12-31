import { getUserSettings } from "@/lib/user-settings";
import { checkEmbeddable, fetchOptionsFromSettings } from "@/lib/agent/safeFetch";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/** GET /api/browser/check?url=... -> whether the in-app browser may frame this URL (X-Frame-Options / CSP frame-ancestors). */
export async function GET(request: Request) {
  try {
    const url = new URL(request.url).searchParams.get("url") ?? "";
    if (!url) return Response.json({ error: "BAD_REQUEST", message: "url is required." }, { status: 400 });
    const settings = await getUserSettings();
    if (!settings.capabilities.browserTool) return Response.json({ error: "FORBIDDEN", message: "The browser tool is disabled in Settings → Capabilities." }, { status: 403 });
    return Response.json(await checkEmbeddable(url, fetchOptionsFromSettings(settings.capabilities)));
  } catch (err) {
    return toErrorResponse(err);
  }
}

import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { standalonePreview } from "@/lib/artifacts/htmlBundle";
import { PREVIEW_CSP } from "@/lib/artifacts/htmlBundle";

export const runtime = "nodejs";

/**
 * GET /api/artifacts/[id]/preview -> the HTML artifact (plus sibling CSS/JS) as a
 * standalone page. Served with a `sandbox` CSP header so it runs isolated even in
 * a new tab; only artifacts of kind html are served this way.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/artifacts/[id]/preview">) {
  try {
    const { id } = await params;
    const artifact = await db.artifact.findUnique({ where: { id } });
    if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
    if (artifact.kind !== "html") throw new AppError("BAD_REQUEST", "Only HTML artifacts can be previewed this way.");
    const siblings = await db.artifact.findMany({ where: { conversationId: artifact.conversationId, kind: { in: ["css", "code"] } } });
    const doc = standalonePreview(artifact.content, siblings.map((s) => ({ path: s.path, content: s.content })), artifact.path);
    return new Response(doc, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Content-Security-Policy": `sandbox allow-scripts; ${PREVIEW_CSP}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

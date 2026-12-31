import { buildExportDocument, buildExportZip, exportFilename, toMarkdown } from "@/lib/conversations/export";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/** GET /api/conversations/[id]/export?format=json|markdown|zip (default zip). */
export async function GET(request: Request, { params }: RouteContext<"/api/conversations/[id]/export">) {
  try {
    const { id } = await params;
    const format = new URL(request.url).searchParams.get("format") ?? "zip";
    if (format === "json") {
      const doc = await buildExportDocument(id);
      return new Response(JSON.stringify(doc, null, 2), {
        headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="${exportFilename(id, doc.conversation.title, "json")}"` },
      });
    }
    if (format === "markdown") {
      const doc = await buildExportDocument(id);
      return new Response(toMarkdown(doc), {
        headers: { "Content-Type": "text/markdown; charset=utf-8", "Content-Disposition": `attachment; filename="${exportFilename(id, doc.conversation.title, "md")}"` },
      });
    }
    const zip = await buildExportZip(id);
    const doc = await buildExportDocument(id);
    return new Response(new Uint8Array(zip), {
      headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${exportFilename(id, doc.conversation.title, "zip")}"`, "Cache-Control": "no-store" },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

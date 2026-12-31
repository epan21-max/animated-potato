import { toErrorResponse } from "@/lib/errors";
import { buildProjectZip } from "@/lib/workspace/export";

export const runtime = "nodejs";

/** GET /api/workspace/[conversationId]/export -> ZIP of every project file (plus a README). */
export async function GET(_request: Request, { params }: RouteContext<"/api/workspace/[conversationId]/export">) {
  try {
    const { conversationId } = await params;
    const zip = await buildProjectZip(conversationId);
    return new Response(new Uint8Array(zip.buffer), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${zip.filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

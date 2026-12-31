import { buildExportDocument } from "@/lib/conversations/export";
import { listConversations } from "@/lib/conversations/serialize";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/** GET /api/conversations/export -> every conversation as one JSON document (danger zone: export all data). */
export async function GET() {
  try {
    const conversations = await listConversations();
    const docs = [];
    for (const c of conversations) docs.push(await buildExportDocument(c.id));
    return new Response(JSON.stringify({ version: 2, exportedAt: new Date().toISOString(), conversations: docs }, null, 2), {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="codepilot-all-${new Date().toISOString().slice(0, 10)}.json"`,
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}


import { rmSync } from "node:fs";
import { db } from "@/lib/db";
import { toErrorResponse } from "@/lib/errors";
import { listConversations } from "@/lib/conversations/serialize";
import { UPLOADS_DIR } from "@/lib/data-dir";

export const runtime = "nodejs";

/** GET /api/conversations?q=... -> pinned first, then most recently updated. */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const q = searchParams.get("q")?.trim().toLowerCase() ?? "";
    let conversations = await listConversations();
    if (q) {
      const matches = await db.conversation.findMany({
        where: { messages: { some: { content: { contains: q } } } },
        select: { id: true },
        take: 200,
      });
      const ids = new Set(matches.map((m) => m.id));
      conversations = conversations.filter((c) => c.title.toLowerCase().includes(q) || ids.has(c.id));
    }
    return Response.json({ conversations });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** DELETE /api/conversations -> danger zone: remove every conversation, message, artifact and upload. */
export async function DELETE() {
  try {
    const rows = await db.conversation.findMany({ select: { id: true } });
    await db.conversation.deleteMany({});
    for (const row of rows) {
      rmSync(`${UPLOADS_DIR()}/${row.id}`, { recursive: true, force: true });
    }
    return Response.json({ deleted: rows.length });
  } catch (err) {
    return toErrorResponse(err);
  }
}


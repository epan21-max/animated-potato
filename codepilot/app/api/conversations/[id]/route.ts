import { rmSync } from "node:fs";
import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { isAvailableModel } from "@/lib/ai/models";
import { getConversationFull, toMessageRecord, toSummary } from "@/lib/conversations/serialize";
import { UPLOADS_DIR } from "@/lib/data-dir";
import { removeConversationArtifactFiles } from "@/lib/artifacts/binary";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: RouteContext<"/api/conversations/[id]">) {
  try {
    const { id } = await params;
    const conversation = await getConversationFull(id);
    if (!conversation) throw new AppError("NOT_FOUND", "Conversation not found.");
    return Response.json({
      conversation: { ...toSummary(conversation), summaryText: conversation.summaryText },
      messages: conversation.messages.map(toMessageRecord),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** PATCH { title?, model?, pinned? } */
export async function PATCH(request: Request, { params }: RouteContext<"/api/conversations/[id]">) {
  try {
    const { id } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const existing = await db.conversation.findUnique({ where: { id } });
    if (!existing) throw new AppError("NOT_FOUND", "Conversation not found.");
    const data: Record<string, unknown> = {};
    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title || title.length > 120) throw new AppError("BAD_REQUEST", "Title must be 1-120 characters.");
      data.title = title;
    }
    if (body.model !== undefined) {
      if (!isAvailableModel(body.model)) throw new AppError("INVALID_MODEL", "Unknown model.");
      data.model = body.model;
    }
    if (body.pinned !== undefined) {
      if (typeof body.pinned !== "boolean") throw new AppError("BAD_REQUEST", "pinned must be a boolean.");
      data.pinned = body.pinned;
    }
    const conversation = await db.conversation.update({ where: { id }, data });
    return Response.json({ conversation: { ...toSummary(conversation), summaryText: conversation.summaryText } });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext<"/api/conversations/[id]">) {
  try {
    const { id } = await params;
    const existing = await db.conversation.findUnique({ where: { id } });
    if (!existing) throw new AppError("NOT_FOUND", "Conversation not found.");
    await db.conversation.delete({ where: { id } });
    rmSync(`${UPLOADS_DIR()}/${id}`, { recursive: true, force: true });
    removeConversationArtifactFiles(id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { removeUpload } from "@/lib/upload/storage";

export const runtime = "nodejs";

/** PATCH { content } -> edit a user message; everything after it is removed so the thread can be re-run from there. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/conversations/[id]/messages/[messageId]">) {
  try {
    const { id, messageId } = await params;
    const message = await db.message.findUnique({ where: { id: messageId }, include: { files: true } });
    if (!message || message.conversationId !== id) throw new AppError("NOT_FOUND", "Message not found.");
    if (message.role !== "user") throw new AppError("BAD_REQUEST", "Only your own messages can be edited.");
    const body = ((await request.json().catch(() => null)) ?? {}) as { content?: unknown };
    const content = typeof body.content === "string" ? body.content.trim() : "";
    if (!content) throw new AppError("BAD_REQUEST", "The message cannot be empty.");

    const conversation = await db.conversation.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" }, include: { files: true } } } });
    if (!conversation) throw new AppError("NOT_FOUND", "Conversation not found.");
    const index = conversation.messages.findIndex((m) => m.id === messageId);
    const stale = conversation.messages.slice(index + 1);
    for (const m of stale) for (const f of m.files) removeUpload(f.path);
    if (stale.length) {
      await db.chatFile.deleteMany({ where: { messageId: { in: stale.map((m) => m.id) } } });
      await db.message.deleteMany({ where: { id: { in: stale.map((m) => m.id) } } });
    }
    await db.message.update({ where: { id: messageId }, data: { content, edited: true } });
    return Response.json({ ok: true, removed: stale.length });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** DELETE -> remove one message (and its files). */
export async function DELETE(_request: Request, { params }: RouteContext<"/api/conversations/[id]/messages/[messageId]">) {
  try {
    const { id, messageId } = await params;
    const message = await db.message.findUnique({ where: { id: messageId }, include: { files: true } });
    if (!message || message.conversationId !== id) throw new AppError("NOT_FOUND", "Message not found.");
    for (const f of message.files) removeUpload(f.path);
    await db.message.delete({ where: { id: messageId } });
    return new Response(null, { status: 204 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

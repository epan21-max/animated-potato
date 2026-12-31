import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { getUserSettings } from "@/lib/user-settings";
import { WorkspaceManager } from "@/lib/workspace/files";

export const runtime = "nodejs";

async function ensureConversation(conversationId: string) {
  const conversation = await db.conversation.findUnique({ where: { id: conversationId }, select: { id: true } });
  if (!conversation) throw new AppError("NOT_FOUND", "Conversation not found.");
}

/** GET -> project + files (metadata only) of the conversation workspace. */
export async function GET(_request: Request, { params }: RouteContext<"/api/workspace/[conversationId]">) {
  try {
    const { conversationId } = await params;
    await ensureConversation(conversationId);
    const ws = WorkspaceManager.fromSettings(conversationId, await getUserSettings());
    const [files, project] = await Promise.all([ws.list(), ws.project()]);
    return Response.json({ project, files, limits: ws.limits });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** GET ?path=index.html -> one file's content. */
export async function POST(request: Request, { params }: RouteContext<"/api/workspace/[conversationId]">) {
  try {
    const { conversationId } = await params;
    await ensureConversation(conversationId);
    const body = ((await request.json().catch(() => null)) ?? {}) as { action?: string; path?: unknown; content?: unknown; from?: unknown; to?: unknown; name?: unknown; template?: unknown; description?: unknown };
    const ws = WorkspaceManager.fromSettings(conversationId, await getUserSettings());
    const action = body.action ?? (typeof body.content === "string" ? "write" : "read");
    if (action === "read") {
      if (typeof body.path !== "string") throw new AppError("BAD_REQUEST", "path is required.");
      const file = await ws.read(body.path);
      if (!file) throw new AppError("NOT_FOUND", "File not found.");
      return Response.json({ file: { path: file.path, content: file.content, language: file.language, updatedAt: file.updatedAt.toISOString() } });
    }
    if (action === "write") {
      if (typeof body.path !== "string" || typeof body.content !== "string") throw new AppError("BAD_REQUEST", "path and content are required.");
      return Response.json({ file: await ws.write(body.path, body.content) });
    }
    if (action === "delete") {
      if (typeof body.path !== "string") throw new AppError("BAD_REQUEST", "path is required.");
      return Response.json({ deleted: await ws.remove(body.path) });
    }
    if (action === "rename") {
      if (typeof body.from !== "string" || typeof body.to !== "string") throw new AppError("BAD_REQUEST", "from and to are required.");
      return Response.json({ moved: await ws.rename(body.from, body.to) });
    }
    if (action === "createProject") {
      const result = await ws.createProject({ name: String(body.name ?? "My project"), template: String(body.template ?? "static"), description: typeof body.description === "string" ? body.description : undefined });
      return Response.json({ project: result.project, filesCreated: result.filesCreated });
    }
    if (action === "clear") {
      return Response.json({ deleted: await ws.clear() });
    }
    throw new AppError("BAD_REQUEST", "Unknown action.");
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** GET .../export -> the project as a ZIP download. */
export async function GET_EXPORT(request: Request, { params }: RouteContext<"/api/workspace/[conversationId]">) {
  void request;
  void params;
  return Response.json({});
}


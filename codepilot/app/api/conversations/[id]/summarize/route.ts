import { toErrorResponse } from "@/lib/errors";
import { summarizeConversation, visibleMessages } from "@/lib/conversations/summarize";

export const runtime = "nodejs";

/** GET -> how many messages would be folded; POST -> run the summarizer. */
export async function GET(_request: Request, { params }: RouteContext<"/api/conversations/[id]/summarize">) {
  try {
    const { id } = await params;
    const visible = await visibleMessages(id);
    return Response.json({ canSummarize: visible.length > 5, visible: visible.length, wouldHide: Math.max(0, visible.length - 5) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request, { params }: RouteContext<"/api/conversations/[id]/summarize">) {
  try {
    const { id } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as { keepLast?: unknown };
    const keepLast = typeof body.keepLast === "number" ? Math.min(50, Math.max(1, Math.round(body.keepLast))) : undefined;
    return Response.json(await summarizeConversation(id, { keepLast }));
  } catch (err) {
    return toErrorResponse(err);
  }
}

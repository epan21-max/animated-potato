import { getUserSettings, updateUserSettings } from "@/lib/user-settings";
import { listPendingConfirmations, resolveConfirmation } from "@/lib/agent/confirm";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/** GET -> the confirmations this server is waiting for (debugging / re-sync after a reload). */
export async function GET() {
  return Response.json({ pending: listPendingConfirmations() });
}

/**
 * POST { callId, decision: "allow" | "reject", always?: boolean }
 * Answers a dangerous tool call the agent is waiting on. "Always allow" persists
 * the tool as `allow` in Settings -> Agent -> Tool permissions.
 */
export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => null)) ?? {}) as { callId?: unknown; decision?: unknown; always?: unknown };
    const callId = typeof body.callId === "string" ? body.callId : "";
    if (!callId) return Response.json({ error: "BAD_REQUEST", message: "callId is required." }, { status: 400 });
    const decision = body.decision === "allow" ? "allow" : "reject";
    const always = decision === "allow" && body.always === true;
    const entry = resolveConfirmation(callId, decision, always);
    if (!entry) return Response.json({ error: "NOT_FOUND", message: "This confirmation is no longer pending (it may have timed out or the run ended)." }, { status: 404 });
    if (always) {
      const settings = await getUserSettings();
      await updateUserSettings({ agent: { toolPermissions: { ...settings.agent.toolPermissions, [entry.tool]: "allow" } } });
    }
    return Response.json({ ok: true, callId, decision, always });
  } catch (err) {
    return toErrorResponse(err);
  }
}

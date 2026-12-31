import { listSkills } from "@/lib/skills/registry";
import { buildExportDocument } from "@/lib/conversations/export";
import { listConversations } from "@/lib/conversations/serialize";
import { getUserSettings } from "@/lib/user-settings";
import { ALL_SECTIONS, type Settings } from "@/lib/settings/schema";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/**
 * POST /api/settings/export -> one JSON document with every conversation, skill
 * and setting. The browser posts its UI-only sections in the body so the export
 * is complete; server sections come from SQLite.
 */
export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => ({}))) ?? {}) as { client?: Partial<Settings> };
    const server = await getUserSettings();
    const settings: Settings = { ...server };
    for (const section of ALL_SECTIONS) {
      const candidate = body.client?.[section];
      if (candidate && typeof candidate === "object") (settings as unknown as Record<string, unknown>)[section] = candidate;
    }
    const conversations = await listConversations();
    const docs = [];
    for (const c of conversations) docs.push(await buildExportDocument(c.id));
    const skills = await listSkills();
    const document = { version: 3, exportedAt: new Date().toISOString(), settings, conversations: docs, skills: skills.map(({ skillMdRaw, ...s }) => ({ ...s, skillMdRaw })) };
    return new Response(JSON.stringify(document, null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="codepilot-backup-${new Date().toISOString().slice(0, 10)}.json"` },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

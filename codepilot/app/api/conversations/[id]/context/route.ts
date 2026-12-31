import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { getSettings } from "@/lib/settings";
import { buildSystemPromptWithContext } from "@/lib/skills/registry";
import { getModelMeta } from "@/lib/ai/models";
import { countTokens } from "@/lib/tokens/counter";
import { getServerRateLimiter } from "@/lib/ai/rateLimiter";
import { getQueueStats } from "@/lib/ai/queue";
import { filePromptText } from "@/lib/ai/attachmentText";
import { toFileRecord } from "@/lib/conversations/serialize";

export const runtime = "nodejs";

/**
 * GET /api/conversations/[id]/context -> what the Memory panel shows: the system
 * prompt that would be sent (base + active skills), the skills used so far, the
 * estimated context usage and the token totals per message.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/conversations/[id]">) {
  try {
    const { id } = await params;
    const conversation = await db.conversation.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" }, include: { files: true } } } });
    if (!conversation) throw new AppError("NOT_FOUND", "Conversation not found.");
    const settings = await getSettings();
    const skills = await db.skill.findMany({ where: { enabled: true } });

    const usedNames = [...new Set(conversation.messages.flatMap((m) => (Array.isArray(m.skills) ? (m.skills as string[]) : [])))];
    const activeSkills = skills.filter((s) => usedNames.includes(s.name));
    const systemPrompt = await buildSystemPromptWithContext(activeSkills);
    const summaryTokens = conversation.summaryText ? countTokens(conversation.summaryText) : 0;
    const visible = conversation.messages.filter((m) => !m.hidden);
    const messageTokens = visible.map((m) => {
      const base = countTokens(m.content);
      const files = m.role === "user" ? m.files.reduce((n, f) => n + countTokens(filePromptText(toFileRecord(f))), 0) : 0;
      return { id: m.id, role: m.role, tokens: m.inputTokens ?? base + files, output: m.outputTokens ?? (m.role === "assistant" ? base : 0), model: m.model };
    });
    const historyTokens = messageTokens.reduce((n, m) => n + m.tokens + (m.role === "assistant" ? m.output : 0), 0);
    const promptTokens = countTokens(systemPrompt) + summaryTokens + historyTokens;
    const contextWindow = getModelMeta(conversation.model)?.contextWindow ?? 128_000;

    const perModel = new Map<string, { input: number; output: number; messages: number }>();
    for (const m of conversation.messages) {
      const key = m.model ?? conversation.model;
      const entry = perModel.get(key) ?? { input: 0, output: 0, messages: 0 };
      entry.input += m.inputTokens ?? 0;
      entry.output += m.outputTokens ?? 0;
      entry.messages += 1;
      perModel.set(key, entry);
    }

    return Response.json({
      systemPrompt,
      basePrompt: systemPrompt.split("\n\n# Active skills")[0],
      skills: activeSkills.map((s) => ({ name: s.name, displayName: s.displayName, icon: s.icon, source: s.source })),
      tokens: { system: countTokens(systemPrompt), summary: summaryTokens, history: historyTokens, prompt: promptTokens, contextWindow, percent: Math.round((promptTokens / contextWindow) * 100), warnPercent: settings.contextWarnPercent },
      messages: messageTokens,
      totals: { input: conversation.messages.reduce((n, m) => n + (m.inputTokens ?? 0), 0), output: conversation.messages.reduce((n, m) => n + (m.outputTokens ?? 0), 0), byModel: [...perModel.entries()].map(([model, v]) => ({ model, ...v })) },
      summarized: conversation.summarized,
      rateLimit: getServerRateLimiter().peek(),
      queue: getQueueStats(),
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

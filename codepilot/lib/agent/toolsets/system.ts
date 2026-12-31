/**
 * System tools: time, past conversations, the model catalogue, rate-limit
 * status, and the sandboxed JavaScript runner (dangerous, off by default).
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { defineTool, fail } from "@/lib/agent/define";
import { runInSandbox } from "@/lib/agent/sandbox";
import { AVAILABLE_MODELS, modelsByCategory } from "@/lib/ai/models";
import { getRateLimitStatus } from "@/lib/ai/rateLimiter";
import { getQueueStats } from "@/lib/ai/queue";
import type { AgentContext, ToolResult } from "@/lib/agent/types";

export const getCurrentTimeTool = defineTool({
  name: "get_current_time",
  description: "Get the current date and time on the server (ISO 8601 and a readable form).",
  category: "system",
  parameters: z.object({ timezone: z.string().max(64).optional().describe("IANA zone for the readable form, e.g. \"Asia/Jakarta\". Defaults to the server zone.") }),
  readOnly: true,
  handler: async ({ timezone }) => {
    const now = new Date();
    let formatted: string;
    try {
      formatted = new Intl.DateTimeFormat("en-GB", { dateStyle: "full", timeStyle: "medium", timeZone: timezone || undefined }).format(now);
    } catch {
      return fail(`Unknown time zone "${timezone}".`);
    }
    return { ok: true, iso: now.toISOString(), formatted, weekday: new Intl.DateTimeFormat("en-US", { weekday: "long" }).format(now), unixMs: now.getTime() };
  },
});

export const searchConversationsTool = defineTool({
  name: "search_conversations",
  description: "Search the user's past conversations by title or message content. Returns matching conversations with the snippet that matched.",
  category: "system",
  parameters: z.object({
    query: z.string().min(1).max(200).describe("Text to look for."),
    limit: z.number().int().min(1).max(20).optional().describe("Max results (default 8)."),
  }),
  readOnly: true,
  handler: async ({ query, limit }): Promise<ToolResult> => {
    const q = query.trim();
    const take = limit ?? 8;
    const titleHits = await db.conversation.findMany({ where: { title: { contains: q } }, orderBy: { updatedAt: "desc" }, take, select: { id: true, title: true, updatedAt: true, model: true } });
    const messageRows = await db.message.findMany({ where: { content: { contains: q } }, orderBy: { createdAt: "desc" }, take: 100, select: { id: true, conversationId: true, content: true, role: true, createdAt: true, conversation: { select: { title: true, updatedAt: true, model: true } } } });
    const seen = new Map<string, Record<string, unknown>>();
    for (const c of titleHits) seen.set(c.id, { id: c.id, title: c.title, model: c.model, updatedAt: c.updatedAt.toISOString(), match: "title" });
    for (const m of messageRows) {
      if (seen.size >= take) break;
      const idx = m.content.toLowerCase().indexOf(q.toLowerCase());
      const start = Math.max(0, idx - 80);
      seen.set(m.conversationId, { id: m.conversationId, title: m.conversation.title, model: m.conversation.model, updatedAt: m.conversation.updatedAt.toISOString(), match: m.role, snippet: m.content.slice(start, start + 220).replace(/\s+/g, " ") });
    }
    return { ok: true, query: q, count: seen.size, conversations: [...seen.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))) };
  },
});

export const listModelsTool = defineTool({
  name: "list_models",
  description: "List the models available on the router with their category, capabilities (vision, tools) and context window. Use it before suggesting a model switch.",
  category: "system",
  parameters: z.object({ category: z.string().max(32).optional().describe("Filter by category: code, fast, reasoning, free, general.") }),
  readOnly: true,
  handler: async ({ category }) => {
    const groups = category ? modelsByCategory().filter((g) => g.category === category) : modelsByCategory();
    return {
      ok: true,
      count: AVAILABLE_MODELS.length,
      groups: groups.map((g) => ({ category: g.category, label: g.label, models: g.models.map((m) => ({ id: m.id, vision: m.supportsVision, tools: m.supportsTools, contextWindow: m.contextWindow, free: m.free })) })),
    };
  },
});

export const getRateLimitStatusTool = defineTool({
  name: "get_rate_limit_status",
  description: "Get the current router rate-limit window (requests used of 50 per minute, when it resets) and the concurrency queue.",
  category: "system",
  parameters: z.object({}),
  readOnly: true,
  handler: async (_args) => {
    const rl = getRateLimitStatus();
    const queue = getQueueStats();
    return { ok: true, rateLimit: rl, queue, resetsInSeconds: rl.resetAt ? Math.max(0, Math.ceil((rl.resetAt - Date.now()) / 1000)) : 0 };
  },
});

export const runJavascriptTool = defineTool({
  name: "run_javascript",
  description: "Run JavaScript in an isolated sandbox (no file system, network, timers or require; `await` works). Use `return` to produce a result; console.log output is captured. Runs only when code execution is enabled in Settings and the user confirms.",
  category: "system",
  parameters: z.object({ code: z.string().min(1).max(60_000).describe("JavaScript source. Use a top-level `return` for the result.") }),
  requires: "codeExecution",
  dangerous: true,
  handler: async ({ code }, ctx): Promise<ToolResult> => {
    const timeoutMs = ctx.settings.capabilities.codeExecutionTimeout * 1000;
    const run = await runInSandbox(code, { timeoutMs });
    ctx.log("sandbox run", { durationMs: run.durationMs, error: run.error ? "yes" : "no" });
    const result: ToolResult = { ok: !run.error, result: run.result, console: run.console, durationMs: run.durationMs };
    if (run.error) result.error = run.error.split("\n").slice(0, 3).join("\n");
    if (run.timedOut) result.timedOut = true;
    return result;
  },
});

export const SYSTEM_TOOLS = [getCurrentTimeTool, searchConversationsTool, listModelsTool, getRateLimitStatusTool, runJavascriptTool];

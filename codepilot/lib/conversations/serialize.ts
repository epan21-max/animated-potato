/**
 * Row -> API record shapes shared by the conversation, chat and artifacts routes.
 */
import type { ChatFile, Conversation, Message, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import type { ChatFileRecord, ConversationSummary, MessageRecord } from "@/lib/ai/protocol";
import type { AgentRunState } from "@/lib/agent/types";
import { jsonArray } from "@/lib/utils";

export const messageInclude = { files: { orderBy: { createdAt: "asc" as const } }, agentRun: true } as const;
export type MessageWithFiles = Prisma.MessageGetPayload<{ include: typeof messageInclude }>;
export type ConversationWithMessages = Prisma.ConversationGetPayload<{ include: { messages: { orderBy: { createdAt: "asc" } }, include: typeof messageInclude } }>;

export function toFileRecord(f: ChatFile): ChatFileRecord {
  const meta = (f.meta && typeof f.meta === "object" ? f.meta : {}) as { pages?: number; truncated?: boolean; contentFiles?: number };
  return {
    id: f.id,
    filename: f.filename,
    size: f.size,
    mimeType: f.mimeType,
    kind: f.kind as ChatFileRecord["kind"],
    previewUrl: `/api/files/${f.id}`,
    content: f.content,
    truncated: meta.truncated,
    contentFiles: meta.contentFiles,
    pages: typeof meta.pages === "number" ? meta.pages : undefined,
    extractedFiles: jsonArray(f.extractedFiles),
    createdAt: f.createdAt.toISOString(),
  };
}

export function toMessageRecord(m: MessageWithFiles): MessageRecord {
  return {
    id: m.id,
    role: m.role,
    content: m.content,
    skills: Array.isArray(m.skills) ? (m.skills as string[]) : [],
    model: m.model,
    inputTokens: m.inputTokens,
    outputTokens: m.outputTokens,
    toolCalls: jsonArray(m.toolCalls),
    edited: m.edited,
    hidden: m.hidden,
    files: m.files.map(toFileRecord),
    createdAt: m.createdAt.toISOString(),
    isAgent: m.isAgent || undefined,
    agent: m.agentRun ? toAgentRunState(m.agentRun) : null,
  };
}

/** AgentRun row -> the client run state (steps are already JSON). */
export function toAgentRunState(run: { id: string; messageId: string; status: string; steps: unknown; trace: unknown; model: string; maxSteps: number; tokensUsed: number; error: string | null; stopped: string | null; startedAt: Date; finishedAt: Date | null }): AgentRunState {
  const trace = Array.isArray(run.trace) ? (run.trace as AgentRunState["trace"]) : [];
  return {
    id: run.id,
    messageId: run.messageId,
    status: run.status === "running" ? "aborted" : (run.status as AgentRunState["status"]),
    steps: Array.isArray(run.steps) ? (run.steps as AgentRunState["steps"]) : [],
    tokensUsed: run.tokensUsed,
    model: run.model,
    maxSteps: run.maxSteps,
    stopped: (run.stopped as AgentRunState["stopped"]) ?? undefined,
    error: run.error ?? undefined,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt?.toISOString(),
    trace,
  };
}

export function toSummary(c: { id: string; title: string; model: string; pinned: boolean; summarized: boolean; createdAt: Date; updatedAt: Date; _count?: { messages: number } }): ConversationSummary {
  return {
    id: c.id,
    title: c.title,
    model: c.model,
    pinned: c.pinned,
    summarized: c.summarized,
    messageCount: c._count?.messages ?? 0,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

export async function listConversations(): Promise<ConversationSummary[]> {
  const rows = await db.conversation.findMany({
    orderBy: [{ pinned: "desc" }, { updatedAt: "desc" }],
    take: 300,
    include: { _count: { select: { messages: true } } },
  });
  return rows.map(toSummary);
}

export async function getConversationFull(id: string): Promise<(Conversation & { messages: MessageWithFiles[] }) | null> {
  return db.conversation.findUnique({ where: { id }, include: { messages: { orderBy: { createdAt: "asc" }, include: messageInclude } } });
}

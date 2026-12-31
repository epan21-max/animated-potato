import type OpenAI from "openai";
import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { getLlmClient } from "@/lib/ai/client";
import { getServerRateLimiter } from "@/lib/ai/rateLimiter";
import { createSseResponse } from "@/lib/ai/sse";
import type { ChatRequestBody } from "@/lib/ai/protocol";
import { jsonArray, toJson, truncate } from "@/lib/utils";
import { buildSystemPromptWithContext, resolveSkills } from "@/lib/skills/registry";
import { parseSlashCommands } from "@/lib/skills/parser";
import { getConversationFull, toFileRecord, type MessageWithFiles } from "@/lib/conversations/serialize";
import { buildUserContent } from "@/lib/ai/multimodal";
import { filePromptText } from "@/lib/ai/attachmentText";
import { modelSupportsVision, isAvailableModel, AVAILABLE_MODELS } from "@/lib/ai/models";
import { getUserSettings } from "@/lib/user-settings";
import { attachUpload } from "@/lib/upload/storage";
import { summarizeConversation } from "@/lib/conversations/summarize";
import { extractArtifactsFromMessage } from "@/lib/artifacts/storage";
import { requestedFilenames } from "@/lib/artifacts/detector";
import { countPartsTokens, countTokens } from "@/lib/tokens/counter";
import { runAgent } from "@/lib/agent/runner";
import { toolGuidance, getActiveTools } from "@/lib/agent/tools";
import { rejectRun } from "@/lib/agent/confirm";
import { logger } from "@/lib/logger";
import { debugLog } from "@/lib/ai/debug";
import type { AgentRunState, AgentStep, AgentStreamEvent, AgentAction } from "@/lib/agent/types";

export const runtime = "nodejs";

const MAX_HISTORY_MESSAGES = 20;
const MAX_MANUAL_SKILLS = 5;
const MAX_ATTACHMENTS = 10;

function turnContent(m: MessageWithFiles): string {
  if (m.role !== "user" || m.files.length === 0) return m.content;
  const extras = m.files.map((f) => filePromptText(toFileRecord(f))).filter(Boolean);
  return extras.length ? `${m.content}\n\n${extras.join("\n\n")}` : m.content;
}

function summarizeResult(result: unknown): string {
  const text = typeof result === "string" ? result : JSON.stringify(result);
  return text.length > 240 ? `${text.slice(0, 240)}…` : text;
}

/** Strip a persisted step down to a summary when "Store tool results" is off. */
function persistedStep(step: AgentStep, keepResults: boolean): AgentStep {
  if (keepResults) return step;
  const { result, ...rest } = step;
  return result === undefined ? rest : { ...rest, result: summarizeResult(result) };
}

/**
 * POST /api/agent/run — agent mode for a chat turn. Same request body as
 * /api/chat; the reply is produced by the tool-use loop and streamed as typed
 * events (meta, token, reasoning, step, action, awaiting_confirmation, model,
 * retry, done, error).
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as ChatRequestBody | null;
  if (!body) return Response.json({ error: "BAD_REQUEST", message: "Invalid JSON body." }, { status: 400 });

  const history = Array.isArray(body.messages) ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string") : [];
  const mode = body.mode === "regenerate" ? "regenerate" : "send";
  if (mode === "send" && (history.length === 0 || history[history.length - 1].role !== "user")) {
    return Response.json({ error: "BAD_REQUEST", message: "messages must end with a user message." }, { status: 400 });
  }
  if (mode === "regenerate" && !body.conversationId) return Response.json({ error: "BAD_REQUEST", message: "conversationId is required to regenerate." }, { status: 400 });

  const settings = await getUserSettings();
  const requestedModel = typeof body.model === "string" && body.model ? body.model : settings.modelDefaults.agentModel;
  const model = isAvailableModel(requestedModel) ? requestedModel : settings.modelDefaults.agentModel;
  if (!isAvailableModel(model)) {
    return Response.json({ error: "INVALID_MODEL", message: "The agent model is not available.", available: AVAILABLE_MODELS }, { status: 400 });
  }

  const manual = Array.isArray(body.skills) ? body.skills.filter((s): s is string => typeof s === "string").slice(0, MAX_MANUAL_SKILLS) : [];
  const autoInvoke = body.autoInvoke === true && settings.capabilities.skillAutoInvoke;
  const fileIds = Array.isArray(body.fileIds) ? body.fileIds.filter((id): id is string => typeof id === "string").slice(0, MAX_ATTACHMENTS) : [];

  const limiter = getServerRateLimiter();
  if (!limiter.tryAcquire()) {
    const status = limiter.peek();
    return Response.json({ error: "RATE_LIMIT", retryAfter: Math.ceil(status.retryAfterMs / 1000), message: `Rate limit reached. Retry in ${Math.ceil(status.retryAfterMs / 1000)}s.` }, { status: 429 });
  }

  try {
    const existing = body.conversationId ? await getConversationFull(body.conversationId) : null;
    let userText: string;
    let lastUser: MessageWithFiles | null = null;
    if (mode === "regenerate") {
      if (!existing) throw new AppError("NOT_FOUND", "Conversation not found.");
      lastUser = [...existing.messages].reverse().find((m) => m.role === "user" && !m.hidden) ?? null;
      if (!lastUser) throw new AppError("BAD_REQUEST", "There is no user message to answer.");
      userText = lastUser.content;
    } else {
      userText = history[history.length - 1].content;
    }

    // Skills (slash commands + classifier) apply to agent runs exactly like chat turns.
    const allSkills = await db.skill.findMany();
    const parsed = parseSlashCommands(userText, allSkills.map((s) => ({ name: s.name, displayName: s.displayName, enabled: s.enabled })));
    const manualNames = [...new Set([...manual, ...parsed.skills.map((s) => s.name)])];
    const resolved = await resolveSkills({ manual: manualNames, autoInvoke, message: parsed.cleanText, threshold: settings.capabilities.skillAutoInvokeThreshold, maxSkills: settings.capabilities.maxSkillsPerMessage, classifierModel: settings.modelDefaults.classifierModel });

    let conversationId: string;
    let userMessageId: string;
    if (mode === "regenerate" && existing && lastUser) {
      const idx = existing.messages.indexOf(lastUser);
      const stale = existing.messages.slice(idx + 1);
      if (stale.length) {
        await db.chatFile.deleteMany({ where: { messageId: { in: stale.map((m) => m.id) } } });
        await db.message.deleteMany({ where: { id: { in: stale.map((m) => m.id) } } });
      }
      await db.conversation.update({ where: { id: existing.id }, data: { model } });
      conversationId = existing.id;
      userMessageId = lastUser.id;
    } else {
      const isFirst = !existing || existing.messages.length === 0;
      const title = isFirst ? truncate(parsed.cleanText || resolved.map((r) => `/${r.skill.name}`).join(" ") || "New chat", 60) : undefined;
      const conversation = existing
        ? await db.conversation.update({ where: { id: existing.id }, data: { model, ...(title ? { title } : {}) } })
        : await db.conversation.create({ data: { model, title: title ?? "New chat" } });
      const created = await db.message.create({ data: { conversationId: conversation.id, role: "user", content: userText, skills: resolved.map((r) => r.skill.name) } });
      conversationId = conversation.id;
      userMessageId = created.id;
      if (fileIds.length > 0) {
        const rows = await db.chatFile.findMany({ where: { id: { in: fileIds } } });
        for (const row of rows) {
          const path = attachUpload(row.path, conversation.id);
          await db.chatFile.update({ where: { id: row.id }, data: { conversationId: conversation.id, messageId: created.id, path } });
        }
      }
    }

    const conversationNow = await getConversationFull(conversationId);
    if (!conversationNow) throw new AppError("NOT_FOUND", "Conversation not found.");
    const userRow = conversationNow.messages.find((m) => m.id === userMessageId) ?? null;
    const visible = conversationNow.messages.filter((m) => !m.hidden && m.role !== "tool" && m.id !== userMessageId);
    const historyTurns = visible.slice(-MAX_HISTORY_MESSAGES);
    const supportsVision = settings.capabilities.vision && modelSupportsVision(model);
    const built = buildUserContent(parsed.cleanText || userText, (userRow?.files ?? []).map((f) => ({ record: toFileRecord(f), path: f.path })), { supportsVision, imagesAsText: body.imagesAsText === true });

    const tools = getActiveTools(settings);
    const systemPrompt = await buildSystemPromptWithContext(resolved.map((r) => ({ name: r.skill.name, displayName: r.skill.displayName, systemPrompt: r.skill.systemPrompt, files: jsonArray(r.skill.files) })), { basePrompt: settings.modelDefaults.systemPromptOverride || undefined });
    const systemText = tools.length ? `${systemPrompt}\n\n${toolGuidance(tools)}` : systemPrompt;
    const maxSteps = Math.min(25, Math.max(1, Math.round(settings.agent.maxSteps || 10)));

    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: "system", content: systemText }];
    if (conversationNow.summarized && conversationNow.summaryText) {
      messages.push({ role: "system", content: `Summary of the earlier part of this conversation (the original messages are hidden from context):\n${conversationNow.summaryText}` });
    }
    for (const m of historyTurns) messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: turnContent(m) });
    messages.push({ role: "user", content: built.parts });

    const promptTokens = countTokens(systemText) + historyTurns.reduce((n, m) => n + countTokens(turnContent(m)), 0) + countPartsTokens(built.parts) + (conversationNow.summaryText ? countTokens(conversationNow.summaryText) : 0);
    const assistantRow = await db.message.create({ data: { conversationId, role: "assistant", content: "", model, isAgent: true, inputTokens: promptTokens } });
    const run = await db.agentRun.create({ data: { messageId: assistantRow.id, conversationId, status: "running", model, maxSteps, steps: [], trace: [] } });

    debugLog("agent", "run started", { conversationId, runId: run.id, model, tools: tools.length, skills: resolved.map((r) => r.skill.name) });
    let runState: AgentRunState = { id: run.id, messageId: assistantRow.id, status: "running", steps: [], tokensUsed: 0, promptTokens, model, maxSteps, startedAt: run.startedAt.toISOString() };
    let lastPersist = 0;
    let pendingPersist: NodeJS.Timeout | null = null;

    return createSseResponse<AgentStreamEvent>(request, async ({ send, signal }) => {
      const flushSteps = async (force = false) => {
        const now = Date.now();
        if (!force && now - lastPersist < 400) {
          if (!pendingPersist) pendingPersist = setTimeout(() => void flushSteps(true), 400);
          return;
        }
        lastPersist = now;
        if (pendingPersist) {
          clearTimeout(pendingPersist);
          pendingPersist = null;
        }
        await db.agentRun.update({ where: { id: run.id }, data: { steps: toJson(runState.steps.map((s) => persistedStep(s, settings.privacy.storeToolResults))) } }).catch(() => {});
      };

      send({
        type: "meta",
        conversationId,
        userMessageId,
        assistantMessageId: assistantRow.id,
        runId: run.id,
        model,
        title: conversationNow.title,
        skills: resolved.map((r) => ({ name: r.skill.name, displayName: r.skill.displayName, source: r.source })),
        rateLimit: limiter.peek() as unknown as Record<string, unknown>,
        files: (userRow?.files ?? []).map((f) => toFileRecord(f) as unknown),
        promptTokens,
        maxSteps,
      });

      let full = "";
      let reasoning = "";
      let result: Awaited<ReturnType<typeof runAgent>> | null = null;
      let failure: { code: string; message: string } | null = null;
      const artifacts: { id: string; name: string; path: string; language: string; kind: string; created: boolean }[] = [];

      const onStep = (step: AgentStep) => {
        // The runner already assigns stable ids/indices (a completion reuses its tool_start entry); mirror them exactly.
        const idx = runState.steps.findIndex((s) => s.id === step.id);
        const stored = { ...step, index: idx >= 0 ? idx : runState.steps.length };
        if (idx >= 0) runState.steps[idx] = stored;
        else runState.steps.push(stored);
        send({ type: "step", step: stored });
        void flushSteps();
      };

      try {
        result = await runAgent({
          runId: run.id,
          conversationId,
          client: getLlmClient(),
          messages,
          model,
          fallbackChain: settings.modelDefaults.fallbackChain,
          settings,
          signal,
          temperature: settings.modelDefaults.temperature,
          maxTokens: settings.modelDefaults.maxTokens,
          topP: settings.modelDefaults.topP,
          frequencyPenalty: settings.modelDefaults.frequencyPenalty,
          presencePenalty: settings.modelDefaults.presencePenalty,
          onEvent: send,
          onStep,
          emit: (action: AgentAction) => send({ type: "action", action }),
          log: (message, data) => logger.debug("agent", message, data),
        });
        full = result.content;
        reasoning = result.reasoning;
        if (result.model !== model) runState.model = result.model;
        if (result.notice) {
          send({ type: "token", content: result.notice });
          full += result.notice;
        }
      } catch (err) {
        if (signal.aborted || (err instanceof DOMException && err.name === "AbortError")) {
          runState.status = "aborted";
        } else {
          const code = err instanceof AppError ? err.code : "UPSTREAM_ERROR";
          failure = { code, message: err instanceof Error ? err.message : "The agent run failed." };
          runState.status = "error";
          runState.error = failure.message;
          logger.warn("agent", "run failed", { message: failure.message });
        }
      }
      if (signal.aborted) runState.status = "aborted";
      rejectRun(run.id);

      // Complete files in the final answer become artifacts, like in chat.
      if (full.trim() && settings.capabilities.autoDetectArtifacts) {
        const detected = await extractArtifactsFromMessage(conversationId, full, settings.capabilities.artifactMinLines, requestedFilenames(parsed.cleanText || userText)).catch(() => []);
        for (const a of detected) artifacts.push({ id: a.id, name: a.name, path: a.path, language: a.language, kind: a.kind, created: true });
      }

      runState.finishedAt = new Date().toISOString();
      if (result) {
        runState.tokensUsed = result.tokensUsed;
        runState.stopped = result.stopped;
        if (result.stopped === "max_steps") runState.status = "done";
      }
      if (runState.status === "running") runState.status = "done";

      const outputTokens = result ? result.tokensUsed : full ? countTokens(full) : 0;
      await flushSteps(true);
      await db.agentRun.update({
        where: { id: run.id },
        data: { status: runState.status, steps: toJson(runState.steps.map((s) => persistedStep(s, settings.privacy.storeToolResults))), trace: toJson(result?.trace ?? []), tokensUsed: runState.tokensUsed, model: runState.model, stopped: runState.stopped ?? null, error: runState.error ?? null, finishedAt: new Date(runState.finishedAt) },
      }).catch(() => {});
      await db.message.update({ where: { id: assistantRow.id }, data: { content: full, inputTokens: promptTokens, outputTokens, toolCalls: toJson(runState.steps.filter((s) => s.type === "tool_done" || s.type === "tool_error").map((s) => ({ id: s.id, name: s.tool, arguments: JSON.stringify(s.args ?? {}), result: summarizeResult(s.result ?? s.error) }))) } }).catch(() => {});

      if (failure) {
        send({ type: "error", message: failure.message, code: failure.code, partial: Boolean(full) });
      } else {
        const tokens = { input: promptTokens, output: outputTokens, total: promptTokens + outputTokens };
        send({ type: "done", steps: runState.steps.filter((s) => !s.id.startsWith("confirm-")).length, tokens, stopped: runState.stopped, messageId: assistantRow.id });
        if (artifacts.length) send({ type: "artifacts", artifacts });
      }

      const contextWindow = 128_000;
      if (settings.modelDefaults.autoSummarize && (promptTokens / contextWindow) * 100 >= settings.modelDefaults.contextWarnPercent) {
        void summarizeConversation(conversationId).catch(() => {});
      }
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

import type OpenAI from "openai";
import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { AVAILABLE_MODELS, getModelMeta, isAvailableModel, modelSupportsTools, modelSupportsVision } from "@/lib/ai/models";
import { getServerRateLimiter } from "@/lib/ai/rateLimiter";
import { withSlot, llmQueue, QUEUE_TIMEOUT_MS } from "@/lib/ai/queue";
import { getLlmClient, toAppError, withRetry, withTimeout, retryAfterSeconds, isTimeoutError } from "@/lib/ai/client";
import { createSseResponse } from "@/lib/ai/sse";
import type { ArtifactRef, ChatRequestBody, ChatFileRecord, StreamEvent, ToolCallRecord } from "@/lib/ai/protocol";
import { jsonArray, toJson, truncate } from "@/lib/utils";
import { buildSystemPromptWithContext, resolveSkills } from "@/lib/skills/registry";
import { parseSlashCommands } from "@/lib/skills/parser";
import { debugLog } from "@/lib/ai/debug";
import { getSettings } from "@/lib/settings";
import { getUserSettings } from "@/lib/user-settings";
import { getConversationFull, toFileRecord, type MessageWithFiles } from "@/lib/conversations/serialize";
import { buildUserContent } from "@/lib/ai/multimodal";
import { filePromptText } from "@/lib/ai/attachmentText";
import { ARTIFACT_TOOLS, TOOL_GUIDANCE, accumulateToolCalls, runToolCall } from "@/lib/ai/toolHandler";
import { extractArtifactsFromMessage } from "@/lib/artifacts/storage";
import { requestedFilenames } from "@/lib/artifacts/detector";
import { countPartsTokens, countTokens } from "@/lib/tokens/counter";
import { attachUpload } from "@/lib/upload/storage";
import { summarizeConversation } from "@/lib/conversations/summarize";

// Prisma + SQLite (and the attachment file system) only run on Node.js. Streaming uses the
// same Web ReadableStream API, so the client is unaffected.
export const runtime = "nodejs";

/** Bound the prompt: the last N visible turns are sent to the router. */
const MAX_HISTORY_MESSAGES = 40;
const MAX_MANUAL_SKILLS = 5;
const MAX_TOOL_ROUNDS = 3;
const MAX_ATTACHMENTS = 10;

/** Models that answered "tools not supported" during this process lifetime. */
const toolsRejected = new Set<string>();

function isToolsRejected(err: unknown): boolean {
  const e = err as { status?: number; message?: string } | null;
  const status = e?.status;
  const message = String(e?.message ?? "");
  return (status === 400 || status === 404 || status === 422 || status === 500) && /tool|function[ _-]?call/i.test(message);
}

/** Turn content for the router: user turns carry their text attachments (images as notes). */
function turnContent(m: MessageWithFiles): string {
  if (m.role !== "user" || m.files.length === 0) return m.content;
  const extras = m.files.map((f) => filePromptText(toFileRecord(f))).filter(Boolean);
  return extras.length ? `${m.content}\n\n${extras.join("\n\n")}` : m.content;
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as ChatRequestBody | null;
  if (!body) {
    return Response.json({ error: "BAD_REQUEST", message: "Invalid JSON body." }, { status: 400 });
  }

  const history = Array.isArray(body.messages)
    ? body.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    : [];
  const mode = body.mode === "regenerate" ? "regenerate" : "send";
  if (mode === "send" && (history.length === 0 || history[history.length - 1].role !== "user")) {
    return Response.json({ error: "BAD_REQUEST", message: "messages must end with a user message." }, { status: 400 });
  }
  if (mode === "regenerate" && !body.conversationId) {
    return Response.json({ error: "BAD_REQUEST", message: "conversationId is required to regenerate." }, { status: 400 });
  }

  if (!isAvailableModel(body.model)) {
    return Response.json(
      { error: "INVALID_MODEL", message: `Model "${String(body.model)}" is not available. Pick one of the supported models.`, available: AVAILABLE_MODELS },
      { status: 400 },
    );
  }

  const manual = Array.isArray(body.skills) ? body.skills.filter((s): s is string => typeof s === "string").slice(0, MAX_MANUAL_SKILLS) : [];
  const autoInvoke = body.autoInvoke === true;
  const fileIds = Array.isArray(body.fileIds) ? body.fileIds.filter((id): id is string => typeof id === "string").slice(0, MAX_ATTACHMENTS) : [];

  // Server-side limiter is authoritative (it also sees classifier calls and other tabs).
  const limiter = getServerRateLimiter();
  if (!limiter.tryAcquire()) {
    const status = limiter.peek();
    return Response.json(
      { error: "RATE_LIMIT", retryAfter: Math.ceil(status.retryAfterMs / 1000), message: `Rate limit reached. Retry in ${Math.ceil(status.retryAfterMs / 1000)}s.` },
      { status: 429 },
    );
  }

  try {
    const settings = await getSettings();
    const userSettings = await getUserSettings();
    const meta = getModelMeta(body.model)!;

    // 1. Load the conversation (regenerate needs the stored turns; send uses it for history).
    const existing = body.conversationId ? await getConversationFull(body.conversationId) : null;

    // 2. The text of the turn we are answering.
    let userText: string;
    let lastUser: (NonNullable<typeof existing>["messages"][number]) | null = null;
    if (mode === "regenerate") {
      if (!existing) throw new AppError("NOT_FOUND", "Conversation not found.");
      lastUser = [...existing.messages].reverse().find((m) => m.role === "user" && !m.hidden) ?? null;
      if (!lastUser) throw new AppError("BAD_REQUEST", "There is no user message to answer.");
      userText = lastUser.content;
    } else {
      userText = history[history.length - 1].content;
    }

    // 3. Skills (slash commands in the text also count as manual invocations).
    const allSkills = await db.skill.findMany();
    const parsed = parseSlashCommands(userText, allSkills.map((s) => ({ name: s.name, displayName: s.displayName, enabled: s.enabled })));
    const manualNames = [...new Set([...manual, ...parsed.skills.map((s) => s.name)])];
    const resolved = await resolveSkills({ manual: manualNames, autoInvoke, message: parsed.cleanText, threshold: settings.classifierThreshold, maxSkills: settings.maxSkillsPerMessage, classifierModel: userSettings.modelDefaults.classifierModel });

    // 4. Persist the conversation and the user turn before streaming so nothing is lost on a crash.
    let conversation: { id: string };
    let userMessageId: string;

    if (mode === "regenerate" && existing && lastUser) {
      // Drop the assistant replies that followed this user turn; the new one replaces them.
      const idx = existing.messages.indexOf(lastUser);
      const stale = existing.messages.slice(idx + 1);
      if (stale.length) {
        await db.chatFile.deleteMany({ where: { messageId: { in: stale.map((m) => m.id) } } });
        await db.message.deleteMany({ where: { id: { in: stale.map((m) => m.id) } } });
      }
      await db.conversation.update({ where: { id: existing.id }, data: { model: body.model } });
      conversation = existing;
      userMessageId = lastUser.id;
    } else {
      const isFirst = !existing || existing.messages.length === 0;
      const title = isFirst ? truncate(parsed.cleanText || resolved.map((r) => `/${r.skill.name}`).join(" ") || "New chat", 60) : undefined;
      conversation = existing
        ? await db.conversation.update({ where: { id: existing.id }, data: { model: body.model, ...(title ? { title } : {}) } })
        : await db.conversation.create({ data: { model: body.model, title: title ?? "New chat" } });
      const created = await db.message.create({
        data: { conversationId: conversation.id, role: "user", content: userText, skills: resolved.map((r) => r.skill.name) },
      });
      userMessageId = created.id;

      // Attach uploaded files: move pending uploads into the conversation folder and link them to the message.
      if (fileIds.length > 0) {
        const rows = await db.chatFile.findMany({ where: { id: { in: fileIds } } });
        for (const row of rows) {
          const path = attachUpload(row.path, conversation.id);
          await db.chatFile.update({ where: { id: row.id }, data: { conversationId: conversation.id, messageId: created.id, path } });
        }
      }
    }

    const cleanText = parsed.cleanText || userText;

    // 5. Build the prompt: system (+ summary) + visible history + the multimodal user turn.
    const conversationNow = await getConversationFull(conversation.id);
    if (!conversationNow) throw new AppError("NOT_FOUND", "Conversation not found.");
    const userRow = conversationNow.messages.find((m) => m.id === userMessageId) ?? null;
    const userFiles: ChatFileRecord[] = (userRow?.files ?? []).map(toFileRecord);
    const visible = conversationNow.messages.filter((m) => !m.hidden && m.role !== "tool");
    const historyTurns = visible.filter((m) => m.id !== userMessageId).slice(-MAX_HISTORY_MESSAGES);
    const supportsVision = userSettings.capabilities.vision && modelSupportsVision(body.model);
    const built = buildUserContent(
      cleanText,
      (userRow?.files ?? []).map((f) => ({ record: toFileRecord(f), path: f.path })),
      { supportsVision, imagesAsText: body.imagesAsText === true },
    );

    const systemPrompt = await buildSystemPromptWithContext(resolved.map((r) => ({ name: r.skill.name, displayName: r.skill.displayName, systemPrompt: r.skill.systemPrompt, files: jsonArray(r.skill.files) })), { basePrompt: userSettings.modelDefaults.systemPromptOverride || undefined });
    const supportsTools = modelSupportsTools(body.model) && !toolsRejected.has(body.model);
    const systemText = supportsTools ? `${systemPrompt}\n\n# Tools\n${TOOL_GUIDANCE}` : systemPrompt;

    const messages: OpenAI.ChatCompletionMessageParam[] = [{ role: "system", content: systemText }];
    if (conversationNow.summarized && conversationNow.summaryText) {
      messages.push({ role: "system", content: `Summary of the earlier part of this conversation (the original messages are hidden from context):\n${conversationNow.summaryText}` });
    }
    for (const m of historyTurns) {
      messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: turnContent(m) });
    }
    messages.push({ role: "user", content: built.parts });

    const promptTokens = countTokens(systemText) + (conversationNow.summaryText ? countTokens(conversationNow.summaryText) : 0) + historyTurns.reduce((n, m) => n + countTokens(turnContent(m)), 0) + countPartsTokens(built.parts);
    const contextWindow = meta.contextWindow;

    debugLog("chat", "request accepted", { conversationId: conversation.id, model: body.model, skills: resolved.map((r) => r.skill.name), files: userFiles.length, mode, tools: supportsTools, rateLimit: limiter.peek().count, queue: llmQueue.stats });

    const streamMeta: StreamEvent = {
      meta: {
        conversationId: conversation.id,
        userMessageId,
        model: body.model,
        title: conversationNow.title,
        skills: resolved.map((r) => ({ name: r.skill.name, displayName: r.skill.displayName, source: r.source })),
        rateLimit: limiter.peek(),
        files: userFiles,
        promptTokens,
      },
    };

    return createSseResponse(request, async ({ send, signal }) => {
      send(streamMeta);
      let full = "";
      let usage: Record<string, unknown> | undefined;
      let assistantId: string | undefined;
      const toolCalls: ToolCallRecord[] = [];
      const toolArtifacts: ArtifactRef[] = [];
      let toolsActive = supportsTools;
      let usagePrompt: number | undefined;
      let usageCompletion: number | undefined;

      const saveAssistant = async (content: string) => {
        if (!content.trim()) return;
        const row = await db.message.create({
          data: {
            conversationId: conversation.id,
            role: "assistant",
            content,
            model: body.model,
            toolCalls: toJson(toolCalls),
            inputTokens: usagePrompt ?? promptTokens,
            outputTokens: usageCompletion ?? (content ? countTokens(content) : null),
          },
        });
        assistantId = row.id;
      };

      const deadline = withTimeout(signal);
      try {
        const client = getLlmClient();
        const chatMessages = [...messages];

        for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
          let roundText = "";
          const acc = new Map<number, { id: string; name: string; arguments: string }>();

          const sampling = userSettings.modelDefaults;
          const openStream = (forModel: string) =>
            withSlot(
              () =>
                withRetry(
                  async () => {
                    try {
                      return await client.chat.completions.create(
                        {
                          model: forModel,
                          messages: chatMessages,
                          stream: true,
                          ...(toolsActive ? { tools: ARTIFACT_TOOLS, tool_choice: "auto" as const } : {}),
                          temperature: sampling.temperature,
                          max_tokens: sampling.maxTokens,
                          ...(sampling.topP !== 1 ? { top_p: sampling.topP } : {}),
                          ...(sampling.frequencyPenalty !== 0 ? { frequency_penalty: sampling.frequencyPenalty } : {}),
                          ...(sampling.presencePenalty !== 0 ? { presence_penalty: sampling.presencePenalty } : {}),
                        },
                        { signal: deadline.signal },
                      );
                    } catch (err) {
                      if (toolsActive && isToolsRejected(err)) {
                        toolsRejected.add(forModel);
                        toolsActive = false;
                        debugLog("chat", "router rejected tools, retrying without", { model: forModel });
                        return client.chat.completions.create({ model: forModel, messages: chatMessages, stream: true, temperature: sampling.temperature, max_tokens: sampling.maxTokens }, { signal: deadline.signal });
                      }
                      throw err;
                    }
                  },
                  {
                    signal: deadline.signal,
                    onRetry: (info) => send({ retry: { attempt: info.attempt, delayMs: info.delayMs, retryAfter: info.retryAfter } }),
                  },
                ),
              QUEUE_TIMEOUT_MS,
            );

          // Fallback chain: a model that fails before streaming (rate limit after retries, outage, timeout) is replaced by the next one.
          let stream: Awaited<ReturnType<typeof openStream>> | null = null;
          let activeModel = body.model;
          const chain = [body.model, ...userSettings.modelDefaults.fallbackChain.filter((m) => m !== body.model)];
          let chainIndex = 0;
          while (!stream) {
            try {
              stream = await openStream(activeModel);
            } catch (err) {
              if (signal.aborted || deadline.signal.aborted) throw err;
              const code = toAppError(err).code;
              if (chainIndex < chain.length - 1 && !full && (code === "RATE_LIMIT" || code === "UPSTREAM_ERROR" || code === "TIMEOUT")) {
                const previous = chain[chainIndex];
                chainIndex += 1;
                activeModel = chain[chainIndex];
                send({ model: { model: activeModel, from: previous, reason: code === "RATE_LIMIT" ? "Rate limit" : code === "TIMEOUT" ? "Timeout" : "Error" } });
                continue;
              }
              throw err;
            }
          }
          for await (const chunk of stream) {
            if (signal.aborted || deadline.signal.aborted) break;
            const delta = chunk.choices[0]?.delta;
            const text = delta?.content ?? "";
            if (text) {
              roundText += text;
              full += text;
              send({ delta: text });
            }
            if (delta?.tool_calls?.length) accumulateToolCalls(delta, acc);
            if (chunk.usage) {
              usage = chunk.usage as unknown as Record<string, unknown>;
              usagePrompt = typeof chunk.usage.prompt_tokens === "number" ? chunk.usage.prompt_tokens : undefined;
              usageCompletion = typeof chunk.usage.completion_tokens === "number" ? chunk.usage.completion_tokens : undefined;
            }
          }

          const calls = [...acc.values()].filter((c) => c.name);
          if (calls.length === 0 || signal.aborted) break;
          if (round === MAX_TOOL_ROUNDS) break;

          // Run the tools and feed the results back for another round.
          chatMessages.push({
            role: "assistant",
            content: roundText || null,
            tool_calls: calls.map((c, i) => ({ id: c.id || `call_${round}_${i}`, type: "function" as const, function: { name: c.name, arguments: c.arguments || "{}" } })),
          });
          for (const [i, call] of calls.entries()) {
            const id = call.id || `call_${round}_${i}`;
            send({ tool: { name: call.name, status: "start" } });
            const result = await runToolCall(call, conversation.id);
            if (result.artifact) toolArtifacts.push(result.artifact);
            toolCalls.push({ id, name: call.name, arguments: call.arguments, result: truncate(result.content, 2000) });
            send({ tool: { name: call.name, status: "end", result: truncate(result.content, 300) } });
            chatMessages.push({ role: "tool", tool_call_id: id, content: result.content });
          }
        }

        if (!full.trim() && toolArtifacts.length) {
          full = `Saved ${toolArtifacts.map((a) => `\`${a.path}\``).join(", ")} to the artifacts panel.`;
        }

        // Heuristic extraction: complete files pasted as fenced blocks become artifacts too.
        let detected: ArtifactRef[] = [];
        if (settings.autoDetectArtifacts && full.trim()) {
          detected = await extractArtifactsFromMessage(conversation.id, full, settings.artifactMinLines, requestedFilenames(cleanText)).catch((err) => {
            debugLog("chat", "artifact extraction failed", { message: err instanceof Error ? err.message : String(err) });
            return [] as ArtifactRef[];
          });
        }
        const seen = new Set(detected.map((a) => a.path));
        const artifacts = [...toolArtifacts.filter((a) => !seen.has(a.path)), ...detected];

        await saveAssistant(full);
        if (artifacts.length) send({ artifacts });

        const outputTokens = typeof usageCompletion === "number" ? usageCompletion : full ? countTokens(full) : undefined;
        send({ done: true, usage, messageId: assistantId, artifacts: artifacts.length ? artifacts : undefined, tokens: { input: usagePrompt ?? promptTokens, output: outputTokens } });

        // Auto-summarize once the context is past the warning threshold (best effort, after the reply).
        const usedPercent = (promptTokens / contextWindow) * 100;
        if (settings.autoSummarize && usedPercent >= settings.contextWarnPercent) {
          void summarizeConversation(conversation.id).catch((err) => debugLog("chat", "auto-summarize skipped", { message: err instanceof Error ? err.message : String(err) }));
        }
      } catch (err) {
        // The user pressed Stop or disconnected: keep whatever was generated and close quietly.
        if (signal.aborted && !deadline.expired()) {
          await saveAssistant(full).catch(() => {});
          send({ done: true, messageId: assistantId, artifacts: toolArtifacts.length ? toolArtifacts : undefined });
          return;
        }
        const appErr = deadline.expired() || isTimeoutError(err)
          ? new AppError("TIMEOUT", "The router did not finish within 120s. Try a shorter request or another model.")
          : toAppError(err);
        await saveAssistant(full).catch(() => {});
        const retryAfter = appErr.code === "RATE_LIMIT" ? retryAfterSeconds(err) : undefined;
        debugLog("router", "stream failed", { code: appErr.code, message: appErr.message, partial: full.length });
        send({ error: appErr.message, code: appErr.code, retryAfter });
      }
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

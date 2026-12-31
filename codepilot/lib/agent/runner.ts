/**
 * The agent loop: think → tool call → observe → think … until the model
 * answers without tools, the step limit, the token budget or the timeout is
 * reached, or the user cancels. Every iteration streams tokens to the client
 * and every tool call is reported as an `AgentStep`.
 */
import type OpenAI from "openai";
import { AppError, type ErrorCode } from "@/lib/errors";
import { isAbortError, isTimeoutError, toAppError, withRetry, withTimeout } from "@/lib/ai/client";
import { withSlot } from "@/lib/ai/queue";
import { countTokens } from "@/lib/tokens/counter";
import { accumulateToolCalls } from "@/lib/ai/toolHandler";
import type { AgentContext, AgentRunParams, AgentRunResult, AgentStep, Tool, ToolResult, TraceEntry } from "@/lib/agent/types";
import { getActiveTools, needsConfirmation, toOpenAITool } from "@/lib/agent/tools";
import { CONFIRM_TIMEOUT_MS, waitForConfirmation } from "@/lib/agent/confirm";

export const MAX_TOOL_RESULT_BYTES = 8 * 1024;
export const CONTEXT_TOKEN_LIMIT = 100_000;
export const LOOP_HISTORY_MESSAGES = 20;
export const RUN_TIMEOUT_MS = 10 * 60_000;
/** The same call (tool + arguments) is refused after this many attempts to stop degenerate loops. */
const MAX_IDENTICAL_CALLS = 3;

function shrinkValue(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return value.length > 4_000 ? `${value.slice(0, 4_000)}… [truncated ${value.length - 4_000} chars]` : value;
  if (Array.isArray(value)) return depth > 3 ? `[array of ${value.length}]` : value.slice(0, 50).map((v) => shrinkValue(v, depth + 1));
  if (value && typeof value === "object") {
    if (depth > 3) return "[object]";
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>).slice(0, 60)) out[k] = shrinkValue(v, depth + 1);
    return out;
  }
  return value;
}

/** Serialise a tool result for the model, keeping it under 8KB so one page cannot flood the context. */
export function serializeToolResult(result: unknown): string {
  const json = JSON.stringify(shrinkValue(result));
  if (json.length <= MAX_TOOL_RESULT_BYTES) return json;
  const marker = `… [truncated, ${json.length} chars total]`;
  return `${json.slice(0, MAX_TOOL_RESULT_BYTES - marker.length - 2)}${marker}`;
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function messageTokens(m: OpenAI.ChatCompletionMessageParam): number {
  const content = typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "");
  const calls = JSON.stringify((m as { tool_calls?: unknown }).tool_calls ?? "");
  return countTokens(content) + (calls === "[]" ? 0 : countTokens(calls));
}

/**
 * Keep the prompt under the context budget: system messages always stay, the
 * newest `LOOP_HISTORY_MESSAGES` turns stay, and a note replaces the rest.
 */
export function fitContext(messages: OpenAI.ChatCompletionMessageParam[]): { prompt: OpenAI.ChatCompletionMessageParam[]; dropped: number } {
  const total = messages.reduce((n, m) => n + messageTokens(m), 0);
  if (total <= CONTEXT_TOKEN_LIMIT) return { prompt: messages, dropped: 0 };
  const system = messages.filter((m) => m.role === "system");
  const rest = messages.filter((m) => m.role !== "system");
  const keep = Math.min(rest.length, LOOP_HISTORY_MESSAGES);
  const dropped = rest.length - keep;
  const note: OpenAI.ChatCompletionMessageParam = {
    role: "system",
    content: `[Context trimmed: ${dropped} earlier message(s) of this run were omitted to stay within the context limit. Tool results from those turns are no longer available; call the tool again if you need them.]`,
  };
  return { prompt: [...system, note, ...rest.slice(-keep)], dropped };
}

/**
 * Run the agent loop. Throws only on failures the loop cannot recover from
 * (the caller maps them to error frames); everything else is reported through
 * `onEvent`, `onStep` and the returned result.
 */
export async function runAgent(params: AgentRunParams): Promise<AgentRunResult> {
  const { settings, signal, client } = params;
  const tools = getActiveTools(settings);
  const toolMap = new Map<string, Tool>(tools.map((t) => [t.name, t]));
  const openaiTools = tools.map(toOpenAITool);
  const maxSteps = Math.min(25, Math.max(1, Math.round(settings.agent.maxSteps || 10)));
  const tokenBudget = settings.agent.tokenBudget > 0 ? settings.agent.tokenBudget : Number.POSITIVE_INFINITY;
  const multi = settings.advanced.experimental.multiToolRound !== false;

  const steps: AgentStep[] = [];
  const trace: TraceEntry[] = [];
  const messages: OpenAI.ChatCompletionMessageParam[] = [...params.messages];
  const callCounts = new Map<string, number>();
  const runDeadline = Date.now() + RUN_TIMEOUT_MS;

  const chain = [params.model, ...params.fallbackChain.filter((m) => m !== params.model)];
  let chainIndex = 0;
  let model = params.model;
  let content = "";
  let reasoning = "";
  let tokensUsed = 0;
  let promptTokens = 0;
  let stopped: AgentRunResult["stopped"];
  let finishedNaturally = false;
  let notice: string | undefined;

  /** One entry per tool call: `tool_done` / `tool_error` update the open `tool_start` step in place. */
  const record = (input: Omit<AgentStep, "id" | "index">, id?: string): AgentStep => {
    if (!id && (input.type === "tool_done" || input.type === "tool_error")) {
      for (let i = steps.length - 1; i >= 0; i -= 1) {
        if (steps[i].type === "tool_start" && steps[i].tool === input.tool) {
          steps[i] = { ...steps[i], ...input, id: steps[i].id, index: i };
          params.onStep(steps[i]);
          return steps[i];
        }
      }
    }
    const step: AgentStep = { id: id ?? `step-${steps.length}-${Date.now().toString(36)}`, index: steps.length, ...input };
    steps.push(step);
    params.onStep(step);
    return step;
  };

  const pushTrace = (m: OpenAI.ChatCompletionMessageParam) => {
    const calls = (m as { tool_calls?: { id: string; function: { name: string; arguments: string } }[] }).tool_calls;
    trace.push({
      role: m.role === "assistant" || m.role === "user" || m.role === "tool" ? m.role : "system",
      content: (typeof m.content === "string" ? m.content : JSON.stringify(m.content ?? "")).slice(0, 4_000),
      toolCalls: calls?.map((c) => ({ id: c.id, name: c.function.name, arguments: c.function.arguments.slice(0, 2_000) })),
      toolCallId: (m as { tool_call_id?: string }).tool_call_id,
    });
  };

  for (let iteration = 0; iteration < maxSteps; iteration += 1) {
    if (signal.aborted) throw new DOMException("Aborted", "AbortError");
    if (Date.now() > runDeadline) {
      stopped = "timeout";
      break;
    }
    if (tokensUsed >= tokenBudget) {
      stopped = "token_budget";
      break;
    }

    const { prompt } = fitContext(messages);
    const deadline = withTimeout(signal);
    let roundText = "";
    let roundReasoning = "";
    const acc = new Map<number, { id: string; name: string; arguments: string }>();

    const openStream = () =>
      withSlot(() =>
        withRetry(
          () =>
            client.chat.completions.create(
              {
                model,
                messages: prompt,
                stream: true,
                ...(openaiTools.length ? { tools: openaiTools, tool_choice: "auto" as const } : {}),
                ...(typeof params.temperature === "number" ? { temperature: params.temperature } : {}),
                ...(params.maxTokens ? { max_tokens: params.maxTokens } : {}),
                ...(typeof params.topP === "number" && params.topP !== 1 ? { top_p: params.topP } : {}),
                ...(typeof params.frequencyPenalty === "number" && params.frequencyPenalty !== 0 ? { frequency_penalty: params.frequencyPenalty } : {}),
                ...(typeof params.presencePenalty === "number" && params.presencePenalty !== 0 ? { presence_penalty: params.presencePenalty } : {}),
              } satisfies OpenAI.ChatCompletionCreateParamsStreaming,
              { signal: deadline.signal },
            ),
          { signal: deadline.signal, onRetry: (info) => params.onEvent({ type: "retry", attempt: info.attempt, delayMs: info.delayMs, retryAfter: info.retryAfter }) },
        ),
      );

    // Fallback chain: a model that fails before streaming anything (rate limit after retries, outage, timeout) is replaced by the next one.
    let stream: AsyncIterable<OpenAI.ChatCompletionChunk> | null = null;
    while (!stream) {
      try {
        stream = await openStream();
      } catch (err) {
        if (isAbortError(err) || signal.aborted) throw err;
        const code = toAppError(err).code;
        if (chainIndex < chain.length - 1 && (code === "RATE_LIMIT" || code === "UPSTREAM_ERROR" || code === "TIMEOUT")) {
          const previous = chain[chainIndex];
          chainIndex += 1;
          model = chain[chainIndex];
          params.onEvent({ type: "model", model, reason: `${code === "RATE_LIMIT" ? "Rate limit" : code === "TIMEOUT" ? "Timeout" : "Error"} on ${previous}` });
          continue;
        }
        throw err;
      }
    }

    for await (const chunk of stream) {
      if (signal.aborted || deadline.signal.aborted) break;
      const delta = chunk.choices[0]?.delta as (OpenAI.ChatCompletionChunk.Choice.Delta & { reasoning_content?: string; reasoning?: string }) | undefined;
      const thought = delta?.reasoning_content ?? delta?.reasoning ?? "";
      if (thought) {
        roundReasoning += thought;
        reasoning += thought;
        params.onEvent({ type: "reasoning", content: thought });
      }
      const text = delta?.content ?? "";
      if (text) {
        roundText += text;
        content += text;
        params.onEvent({ type: "token", content: text });
      }
      if (delta?.tool_calls?.length) accumulateToolCalls(delta, acc);
      const completion = Number(chunk.usage?.completion_tokens ?? 0);
      if (completion > 0) {
        tokensUsed += completion;
        promptTokens = Number(chunk.usage?.prompt_tokens ?? promptTokens);
      }
    }
    if (!acc.size) tokensUsed += countTokens(roundText);
    if (signal.aborted) break;

    const calls = [...acc.values()].filter((c) => c.name);
    const assistantMsg: OpenAI.ChatCompletionMessageParam = {
      role: "assistant",
      content: roundText || null,
      ...(calls.length ? { tool_calls: calls.map((c, i) => ({ id: c.id || `call_${iteration}_${i}`, type: "function" as const, function: { name: c.name, arguments: c.arguments || "{}" } })) } : {}),
    };
    messages.push(assistantMsg);
    pushTrace(assistantMsg);
    if (roundReasoning && trace.length) trace[trace.length - 1].reasoning = roundReasoning.slice(0, 4_000);

    if (calls.length === 0) {
      finishedNaturally = true;
      break;
    }

    const executed = multi ? calls : calls.slice(0, 1);
    for (const [i, call] of calls.entries()) {
      const id = call.id || `call_${iteration}_${i}`;
      const args = parseArgs(call.arguments);
      const reply = (result: ToolResult) => {
        messages.push({ role: "tool", tool_call_id: id, content: serializeToolResult(result) });
        pushTrace({ role: "tool", tool_call_id: id, content: serializeToolResult(result).slice(0, 4_000) });
      };

      if (!executed.includes(call)) {
        reply({ ok: false, error: "Skipped: only one tool call per step is allowed (experimental setting \"One tool per step\" is off)." });
        continue;
      }
      const signature = `${call.name}:${JSON.stringify(args)}`;
      const seen = (callCounts.get(signature) ?? 0) + 1;
      callCounts.set(signature, seen);
      if (seen > MAX_IDENTICAL_CALLS) {
        const error = `This exact call was already made ${MAX_IDENTICAL_CALLS} times in this run and will not be repeated. Choose a different approach.`;
        record({ type: "blocked", tool: call.name, args, error });
        reply({ ok: false, error });
        continue;
      }
      const tool = toolMap.get(call.name);
      if (!tool) {
        const error = `Unknown or disabled tool "${call.name}".`;
        record({ type: "tool_error", tool: call.name, args, error });
        reply({ ok: false, error });
        continue;
      }

      const { confirm, reason } = needsConfirmation(tool, args, settings);
      if (confirm) {
        record({ type: "awaiting_confirmation", tool: tool.name, args, reason }, `confirm-${id}`);
        params.onEvent({ type: "awaiting_confirmation", callId: id, tool: tool.name, args, reason, timeoutMs: CONFIRM_TIMEOUT_MS });
        const outcome = await waitForConfirmation({ runId: params.runId, callId: id, tool: tool.name, args, reason }, { signal });
        if (outcome.decision === "reject") {
          const error = outcome.timedOut ? "No answer within 5 minutes; the call was cancelled." : "The user rejected this call.";
          record({ type: "rejected", tool: tool.name, args, reason: error, error: "User rejected" }, `confirm-${id}`);
          params.onConfirmResolved?.(id, "reject", false);
          reply({ ok: false, error: "User rejected this tool call. Do not retry it; ask the user how to continue." });
          continue;
        }
        record({ type: "confirmed", tool: tool.name, args, reason }, `confirm-${id}`);
        params.onConfirmResolved?.(id, "allow", outcome.always);
      }

      record({ type: "tool_start", tool: tool.name, args });
      const started = Date.now();
      const ctx: AgentContext = {
        conversationId: params.conversationId,
        userId: "local",
        settings,
        signal,
        onStep: (s) => record({ type: s.type, tool: s.tool, args: s.args, result: s.result, duration: s.duration, error: s.error, reason: s.reason }),
        emit: params.emit,
        addSystemMessage: (text) => {
          const msg: OpenAI.ChatCompletionMessageParam = { role: "system", content: text };
          messages.push(msg);
          pushTrace(msg);
        },
        log: (message, data) => params.log?.(`[${tool.name}] ${message}`, data),
      };
      try {
        const result = await tool.handler(args, ctx);
        const duration = Date.now() - started;
        record({ type: result.ok ? "tool_done" : "tool_error", tool: tool.name, args, result, duration, error: result.ok ? undefined : String(result.error ?? "Tool returned an error") });
        reply(result);
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err);
        record({ type: "tool_error", tool: tool.name, args, error, duration: Date.now() - started });
        reply({ ok: false, error });
      }
    }

    if (tokensUsed >= tokenBudget) stopped = "token_budget";
  }

  if (!finishedNaturally && !stopped && !signal.aborted) stopped = "max_steps";
  const completed = steps.filter((s) => s.type === "tool_done").length;
  if (stopped === "max_steps") {
    notice = `\n\n_Stopped after the maximum of ${maxSteps} steps (${completed} tool call${completed === 1 ? "" : "s"} completed). Ask me to continue if you want more._`;
  } else if (stopped === "token_budget") {
    notice = `\n\n_Stopped: the token budget of ${tokenBudget} for this run was reached._`;
  } else if (stopped === "timeout") {
    notice = "\n\n_Stopped: the run exceeded the 10 minute limit._";
  }
  return { content, notice, reasoning, steps, tokensUsed, promptTokens, stopped, model, trace };
}

export function toAgentErrorCode(err: unknown): { code: ErrorCode | "ABORTED"; message: string } {
  if (isAbortError(err)) return { code: "ABORTED", message: "Cancelled." };
  if (isTimeoutError(err)) return { code: "TIMEOUT", message: "The router did not finish in time." };
  const app = toAppError(err);
  return { code: app instanceof AppError ? app.code : "UPSTREAM_ERROR", message: app.message };
}

/**
 * Agent = LLM + tool-use loop. These types are shared by the server (runner,
 * tools) and the browser (stream handler, stores, UI).
 */
import type OpenAI from "openai";
import type { Settings } from "@/lib/settings/schema";

export type ToolCategory = "skill" | "browser" | "build" | "file" | "system";

export interface ToolResult {
  ok: boolean;
  [key: string]: unknown;
}

/** JSON Schema (draft-07 subset) describing a tool's arguments. */
export interface ToolParameters {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export type ToolPermission = "allow" | "ask" | "block";

export interface Tool {
  name: string;
  description: string;
  parameters: ToolParameters;
  category: ToolCategory;
  /** Executes the (already validated) arguments. Never throws for bad input: returns `{ ok: false, error }`. */
  handler: (args: Record<string, unknown>, ctx: AgentContext) => Promise<ToolResult> | ToolResult;
  /** Read-only tools never change state and are auto-approved when `agent.autoApproveReadOnly` is on. */
  readOnly?: boolean;
  /** True, or a predicate on the (validated) arguments, when the user must confirm before the tool runs. */
  dangerous?: boolean | ((args: Record<string, unknown>) => boolean);
  /** Capability gate: the tool is hidden from the model while the setting is off. */
  requires?: "browserTool" | "fileWorkspace" | "webFetch" | "codeExecution";
}

export interface AgentStep {
  id: string;
  /** 0-based position in the run. */
  index: number;
  type: "tool_start" | "tool_done" | "tool_error" | "awaiting_confirmation" | "confirmed" | "rejected" | "blocked";
  tool: string;
  args: Record<string, unknown>;
  result?: unknown;
  duration?: number;
  error?: string;
  /** Reason shown when a step needed confirmation. */
  reason?: string;
}

export interface AgentRunState {
  id: string;
  messageId: string;
  status: "running" | "done" | "error" | "aborted";
  steps: AgentStep[];
  tokensUsed: number;
  promptTokens?: number;
  model: string;
  maxSteps: number;
  stopped?: "max_steps" | "token_budget" | "timeout";
  error?: string;
  startedAt: string;
  finishedAt?: string;
  /** Messages sent to the model (reasoning trace); only when the trace is kept. */
  trace?: TraceEntry[];
}

export interface TraceEntry {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  toolCalls?: { id: string; name: string; arguments: string }[];
  toolCallId?: string;
  name?: string;
  reasoning?: string;
}

/** Actions the server asks the browser to perform (in-app browser, workspace panel, downloads). */
export type AgentAction =
  | { type: "browser_open"; url: string; title?: string; mode: "side" | "modal" | "split"; embeddable: boolean; reason?: string }
  | { type: "browser_navigate"; url: string; embeddable: boolean; reason?: string }
  | { type: "browser_back" }
  | { type: "browser_forward" }
  | { type: "browser_reload" }
  | { type: "browser_close" }
  | { type: "workspace_open"; path?: string; tab?: "files" | "preview" | "export" }
  | { type: "download"; url: string; filename: string };

export type AgentStreamEvent =
  | { type: "meta"; conversationId: string; userMessageId: string; assistantMessageId: string; runId: string; model: string; title: string; skills: { name: string; displayName: string; source: string }[]; rateLimit: Record<string, unknown>; files: unknown[]; promptTokens: number; maxSteps: number }
  | { type: "token"; content: string }
  | { type: "reasoning"; content: string }
  | { type: "step"; step: AgentStep }
  | { type: "action"; action: AgentAction }
  | { type: "awaiting_confirmation"; callId: string; tool: string; args: Record<string, unknown>; reason?: string; timeoutMs: number }
  | { type: "model"; model: string; reason: string }
  | { type: "retry"; attempt: number; delayMs: number; retryAfter?: number }
  | { type: "artifacts"; artifacts: { id: string; name: string; path: string; language: string; kind: string; created: boolean }[] }
  | { type: "done"; steps: number; tokens: { input: number; output: number; total: number }; stopped?: AgentRunState["stopped"]; usage?: Record<string, unknown>; messageId: string }
  | { type: "error"; message: string; code?: string; partial: boolean };

export interface AgentContext {
  conversationId: string;
  /** Single-user local app; kept for the data model and for future multi-user support. */
  userId: string;
  settings: Settings;
  signal: AbortSignal;
  /** Report a step (persisted and streamed to the client). */
  onStep: (step: AgentStep) => void;
  /** Ask the browser to do something (open the in-app browser, show the preview, download a file). */
  emit: (action: AgentAction) => void;
  /** Inject a system message into the running conversation (invoke_skill). */
  addSystemMessage: (text: string) => void;
  log: (message: string, data?: Record<string, unknown>) => void;
}

export interface AgentStepInput {
  type: AgentStep["type"];
  tool: string;
  args?: Record<string, unknown>;
  result?: unknown;
  duration?: number;
  error?: string;
  reason?: string;
  id?: string;
}

export interface AgentRunParams {
  runId: string;
  conversationId: string;
  /** OpenAI-compatible client pointed at the router. */
  client: OpenAI;
  /** System prompt(s) + visible history. The loop appends assistant/tool turns. */
  messages: OpenAI.ChatCompletionMessageParam[];
  model: string;
  /** Models to try, in order, when the current one fails before producing output. */
  fallbackChain: string[];
  settings: Settings;
  signal: AbortSignal;
  temperature?: number;
  maxTokens?: number;
  topP?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
  onEvent: (event: AgentStreamEvent) => void;
  onStep: (step: AgentStep) => void;
  emit: (action: AgentAction) => void;
  onConfirmResolved?: (callId: string, decision: "allow" | "reject", always: boolean) => void;
  log?: (message: string, data?: Record<string, unknown>) => void;
}

export interface AgentRunResult {
  content: string;
  /** Server-authored notice appended to the answer (step limit reached, token budget). Streamed as a final token event. */
  notice?: string;
  reasoning: string;
  steps: AgentStep[];
  tokensUsed: number;
  promptTokens: number;
  stopped?: AgentRunState["stopped"];
  model: string;
  trace: TraceEntry[];
}

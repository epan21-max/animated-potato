"use client";

/**
 * Client handler for the agent SSE stream (/api/agent/run). Parses every frame
 * by `type`, keeps the assistant message in the chat store up to date (tokens,
 * reasoning, steps) and performs the side effects the server asks for (open the
 * in-app browser, show the workspace preview, start a download, ask the user to
 * confirm a dangerous tool).
 */
import { readSseEvents } from "@/lib/client/sse";
import { useBrowserStore } from "@/lib/browser/browser-store";
import { useWorkspaceStore } from "@/lib/workspace/store";
import { useAgentStore } from "@/lib/agent/agent-store";
import { useSettingsStore } from "@/lib/settings/store";
import type { AgentAction, AgentStep, AgentStreamEvent } from "@/lib/agent/types";

export interface AgentStreamHandlers {
  onMeta: (meta: Extract<AgentStreamEvent, { type: "meta" }>) => void;
  /** Append streamed text to the assistant message (coalesced by the caller). */
  onToken: (text: string) => void;
  onReasoning: (text: string) => void;
  onStep: (step: AgentStep) => void;
  onArtifacts: (artifacts: Extract<AgentStreamEvent, { type: "artifacts" }>["artifacts"]) => void;
  onModel: (model: string, reason: string) => void;
  onRetry: (info: Extract<AgentStreamEvent, { type: "retry" }>) => void;
  onDone: (done: Extract<AgentStreamEvent, { type: "done" }>) => void;
  onError: (error: Extract<AgentStreamEvent, { type: "error" }>) => void;
  /** Called after the last frame so buffered text is written to the store. */
  flush: () => void;
}

export function applyAgentAction(action: AgentAction) {
  const browser = useBrowserStore.getState();
  const workspace = useWorkspaceStore.getState();
  const settings = useSettingsStore.getState().settings;
  switch (action.type) {
    case "browser_open":
    case "browser_navigate":
    case "browser_back":
    case "browser_forward":
    case "browser_reload":
    case "browser_close":
      if (settings.capabilities.browserTool) browser.applyAction(action);
      break;
    case "workspace_open":
      if (settings.capabilities.fileWorkspace) {
        const conversationId = useWorkspaceStore.getState().conversationId ?? null;
        if (conversationId) void workspace.load(conversationId, { force: true });
        if (action.tab === "preview" && !settings.agent.autoOpenPreview && action.path === undefined) break;
        workspace.openPanel(action.tab ?? "files", action.path);
        if (conversationId) void workspace.load(conversationId);
      }
      break;
    case "download": {
      const a = document.createElement("a");
      a.href = action.url;
      a.download = action.filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      break;
    }
    default:
      break;
  }
}

export async function consumeAgentStream(res: Response, signal: AbortSignal, h: AgentStreamHandlers) {
  if (!res.body) throw new Error("The server returned an empty stream.");
  for await (const event of readSseEvents<AgentStreamEvent>(res.body)) {
    if (signal.aborted) break;
    switch (event.type) {
      case "meta":
        h.onMeta(event);
        break;
      case "token":
        h.onToken(event.content);
        break;
      case "reasoning":
        h.onReasoning(event.content);
        break;
      case "step":
        h.onStep(event.step);
        break;
      case "action":
        applyAgentAction(event.action);
        break;
      case "artifacts":
        h.onArtifacts(event.artifacts);
        break;
      case "awaiting_confirmation":
        h.onStep({ id: `confirm-${event.callId}`, index: -1, type: "awaiting_confirmation", tool: event.tool, args: event.args, reason: event.reason });
        useAgentStore.getState().ask({ callId: event.callId, tool: event.tool, args: event.args, reason: event.reason, timeoutMs: event.timeoutMs, askedAt: Date.now() });
        break;
      case "model":
        if (event.reason !== "always-allowed") h.onModel(event.model, event.reason);
        break;
      case "retry":
        h.onRetry(event);
        break;
      case "error":
        h.flush();
        h.onError(event);
        break;
      case "done":
        h.flush();
        h.onDone(event);
        break;
      default:
        break;
    }
  }
  h.flush();
}

/**
 * Function calling for artifacts (OpenAI-compatible `tools`). Not every model on
 * the router accepts tools: `supportsTools` in the model metadata decides whether
 * the definitions are sent. If the router rejects the request because of them,
 * `isToolsRejected` lets the chat route retry once without tools and remember the
 * answer for the process lifetime.
 */
import type OpenAI from "openai";
import { db } from "@/lib/db";
import { createDetectedArtifacts, listArtifacts, upsertArtifact } from "@/lib/artifacts/storage";
import { detectArtifacts } from "@/lib/artifacts/detector";
import { decodeBinaryInput, isBinaryInfo } from "@/lib/artifacts/binary";
import type { ArtifactRef, ToolCallRecord } from "@/lib/ai/protocol";
import { toJson } from "@/lib/utils";

export const ARTIFACT_TOOLS: OpenAI.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "create_artifact",
      description:
        "Create or update a file artifact in the current conversation. Use it whenever the user wants a complete file saved (HTML page, script, stylesheet, document). " +
        "PNG, JPG and MP4 files are saved as real binary files: send their bytes as base64 in `content` with `encoding: \"base64\"` (or as `bytes`).",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: 'File name, e.g. "index.html", "logo.png", "clip.mp4"' },
          path: { type: "string", description: 'Optional virtual path, e.g. "/src/index.ts". Defaults to the name.' },
          content: {
            type: "string",
            description: 'Full file content as text. For a PNG, JPG or MP4 file put the base64-encoded bytes here instead and set encoding to "base64" (a data: URL prefix is accepted).',
          },
          encoding: { type: "string", enum: ["utf8", "base64"], description: 'How `content` is encoded: "utf8" for text (default), "base64" for the bytes of a PNG, JPG or MP4 file.' },
          bytes: {
            type: "array",
            items: { type: "integer", minimum: 0, maximum: 255 },
            description: "Alternative to base64: the raw bytes of a PNG, JPG or MP4 file as an array of byte values.",
          },
          language: { type: "string", description: 'Language id such as "typescript", "html", "css". Optional; derived from the file name when omitted.' },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "read_artifact",
      description: "Read a file artifact from the current conversation.",
      parameters: { type: "object", properties: { name: { type: "string", description: "File name or virtual path." } }, required: ["name"] },
    },
  },
  {
    type: "function",
    function: {
      name: "list_artifacts",
      description: "List all artifacts in the current conversation.",
      parameters: { type: "object", properties: {} },
    },
  },
];

export const TOOL_GUIDANCE =
  "You can save files with the create_artifact tool (name, content, language, optional path), read one back with read_artifact and list them with list_artifacts. " +
  "PNG, JPG and MP4 files are saved as binary files: pass their base64 bytes in content with encoding \"base64\". " +
  "Prefer create_artifact when the user asks for complete files; after calling it, reply with a short summary instead of repeating the file.";

export interface ToolCallAccumulator {
  id: string;
  name: string;
  arguments: string;
}

/** Merge a streaming delta's `tool_calls` into the accumulator (keyed by `index`). */
export function accumulateToolCalls(delta: OpenAI.ChatCompletionChunk.Choice.Delta | undefined, acc: Map<number, ToolCallAccumulator>): void {
  for (const call of delta?.tool_calls ?? []) {
    const idx = call.index ?? acc.size;
    const current = acc.get(idx) ?? { id: "", name: "", arguments: "" };
    if (call.id) current.id = call.id;
    if (call.function?.name) current.name += call.function.name;
    if (call.function?.arguments) current.arguments += call.function.arguments;
    acc.set(idx, current);
  }
}

export interface ToolResult {
  content: string;
  artifact?: ArtifactRef;
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Execute one tool call against the conversation's artifact store. */
export async function runToolCall(call: { name: string; arguments: string }, conversationId: string): Promise<ToolResult> {
  const args = parseArgs(call.arguments);
  switch (call.name) {
    case "create_artifact": {
      // Errors go back to the model as a tool result (so it can retry with a smaller file), they do not fail the stream.
      try {
        const name = typeof args.name === "string" && args.name.trim() ? args.name.trim() : "untitled.txt";
        const content = typeof args.content === "string" ? args.content : "";
        // PNG/JPG/MP4 bytes arrive as base64 (content + encoding) or as an array of byte values; text stays text.
        const data = decodeBinaryInput({ bytes: args.bytes, content: args.content, encoding: args.encoding }, name);
        if (!data && !content.trim()) return { content: JSON.stringify({ ok: false, error: "content is required" }) };
        const { artifact, created } = await upsertArtifact({
          conversationId,
          name,
          path: typeof args.path === "string" ? args.path : undefined,
          content,
          data: data ?? undefined,
          language: typeof args.language === "string" ? args.language : undefined,
          source: "llm",
        });
        const binary = isBinaryInfo(artifact.binary) ? artifact.binary : null;
        return {
          content: JSON.stringify({ ok: true, created, id: artifact.id, path: artifact.path, ...(binary ? { binary: { mimeType: binary.mimeType, size: binary.size } } : {}) }),
          artifact: { id: artifact.id, name: artifact.name, path: artifact.path, language: artifact.language, kind: artifact.kind, created },
        };
      } catch (err) {
        return { content: JSON.stringify({ ok: false, error: err instanceof Error ? err.message : "Could not save the artifact." }) };
      }
    }
    case "read_artifact": {
      const query = String(args.name ?? "").toLowerCase().replace(/^\//, "");
      const artifacts = await listArtifacts(conversationId);
      const hit = artifacts.find((a) => a.path.toLowerCase().replace(/^\//, "") === query || a.name.toLowerCase() === query);
      if (!hit) return { content: JSON.stringify({ ok: false, error: "not found" }) };
      if (hit.binary) return { content: JSON.stringify({ ok: true, path: hit.path, language: hit.language, binary: hit.binary, note: "Binary file; its bytes are not returned as text." }) };
      return { content: JSON.stringify({ ok: true, path: hit.path, language: hit.language, content: hit.content }) };
    }
    case "list_artifacts": {
      const artifacts = await listArtifacts(conversationId);
      return { content: JSON.stringify({ ok: true, artifacts: artifacts.map((a) => ({ path: a.path, language: a.language, size: a.size })) }) };
    }
    default:
      return { content: JSON.stringify({ ok: false, error: `Unknown tool "${call.name}"` }) };
  }
}

/** Also honor a tool call that produced a file from a fenced block (no-op helper kept for symmetry). */
export async function recordToolCalls(messageId: string, calls: ToolCallRecord[]) {
  await db.message.update({ where: { id: messageId }, data: { toolCalls: toJson(calls) } });
}

/** Artifacts created through tools that were NOT already created by the heuristics. */
export function mergeArtifactRefs(fromTools: ArtifactRef[], fromDetection: ArtifactRef[]): ArtifactRef[] {
  const seen = new Set(fromDetection.map((a) => a.path));
  return [...fromTools.filter((a) => !seen.has(a.path)), ...fromDetection];
}

export { detectArtifacts, createDetectedArtifacts };

/**
 * Attachment -> model content (server side). Text, code, PDF and ZIP extracts
 * become `<attached_file>` text parts (see attachmentText.ts); images become
 * `image_url` parts for models that support vision (a text placeholder otherwise).
 */
import { readFileSync } from "node:fs";
import type OpenAI from "openai";
import type { ChatFileRecord } from "@/lib/ai/protocol";
import { fromDataRelative } from "@/lib/data-dir";
import { describeAttachmentIssues, filePromptText } from "./attachmentText";

export type ContentPart = OpenAI.ChatCompletionContentPart;

export interface AttachmentInput {
  record: ChatFileRecord;
  /** Path relative to data/ (needed to read image bytes). */
  path?: string | null;
}

export interface BuiltUserContent {
  /** Content parts for the router (last user turn only). */
  parts: ContentPart[];
  /** Plain-text rendering stored in the database and reused for history turns. */
  promptText: string;
  imagesSent: number;
}

export function readImageBase64(path: string | null | undefined, mimeType: string): string | null {
  if (!path) return null;
  try {
    const bytes = readFileSync(fromDataRelative(path));
    if (bytes.length > 6 * 1024 * 1024) return null;
    return `data:${mimeType};base64,${bytes.toString("base64")}`;
  } catch {
    return null;
  }
}

export interface BuildOptions {
  supportsVision: boolean;
  /** Non-vision model and the user chose "Send as text". */
  imagesAsText?: boolean;
}

/** Build the multimodal content for the new user turn. */
export function buildUserContent(text: string, files: AttachmentInput[], opts: BuildOptions): BuiltUserContent {
  const parts: ContentPart[] = [];
  const promptLines: string[] = [];
  let imagesSent = 0;

  const visibleText = text.trim() || (files.length ? "Look at the attached files." : "");
  parts.push({ type: "text", text: visibleText });
  promptLines.push(visibleText);

  for (const file of files) {
    const r = file.record;
    if (r.kind === "image" && opts.supportsVision && !opts.imagesAsText) {
      const url = readImageBase64(file.path, r.mimeType);
      if (url) {
        parts.push({ type: "image_url", image_url: { url, detail: "auto" } });
        imagesSent += 1;
        promptLines.push(`[Image attached: ${r.filename}]`);
        continue;
      }
    }
    const block = filePromptText(r);
    if (block) {
      parts.push({ type: "text", text: block });
      promptLines.push(block);
    }
  }

  return { parts, promptText: promptLines.join("\n\n"), imagesSent };
}

export { describeAttachmentIssues, filePromptText };

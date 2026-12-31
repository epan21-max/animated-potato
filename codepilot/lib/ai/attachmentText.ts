/**
 * Pure helpers describing attachments as text. Safe to import from the browser
 * (the vision/audio warnings run before sending) and from the server (prompt building).
 */
import type { ChatFileRecord } from "@/lib/ai/protocol";

export const TEXT_INJECT_MAX_CHARS = 100 * 1024;
export const PDF_MAX_PROMPT_CHARS = 50 * 1024;

function escapeAttr(s: string) {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function truncateText(text: string, max = TEXT_INJECT_MAX_CHARS) {
  return text.length > max ? `${text.slice(0, max)}\n[... ${Math.floor((text.length - max) / 1024)}KB truncated]` : text;
}

/** The portion of a PDF extract that goes into the model prompt. */
export function pdfPromptSlice(text: string): string {
  return text.length > PDF_MAX_PROMPT_CHARS ? `${text.slice(0, PDF_MAX_PROMPT_CHARS)}\n\n[... ${Math.floor((text.length - PDF_MAX_PROMPT_CHARS) / 1024)}KB truncated]` : text;
}

/** Text representation injected into the prompt for one file. The `id` lets the agent reference the file in tool calls (inspect_skill_package / install_skill). */
export function filePromptText(file: ChatFileRecord): string {
  const name = escapeAttr(file.filename);
  const id = escapeAttr(file.id);
  switch (file.kind) {
    case "code":
    case "text":
      return file.content ? `<attached_file id="${id}" name="${name}" type="${file.kind}">\n${truncateText(file.content)}\n</attached_file>` : `[File attached: ${file.filename}]`;
    case "pdf":
      return file.content
        ? `<attached_file id="${id}" name="${name}" type="pdf" pages="${file.pages ?? "?"}">\n${pdfPromptSlice(file.content)}\n</attached_file>`
        : `[PDF attached: ${file.filename}]; the text could not be extracted.`;
    case "zip": {
      const list = file.extractedFiles.slice(0, 50).map((e) => `- ${e.name} (${e.size} bytes)`).join("\n");
      const contents = file.content ? `\n<attached_zip_contents name="${name}">\n${truncateText(file.content)}\n</attached_zip_contents>` : "";
      return `<attached_zip id="${id}" name="${name}">\nFiles (${file.extractedFiles.length}):\n${list}\n</attached_zip>${contents}`;
    }
    case "image":
      return `[Image attached: ${file.filename} (${file.mimeType})]`;
    case "audio":
      return `[Audio attached: ${file.filename}, size ${file.size}, duration unknown]`;
    case "video":
      return `[Video attached: ${file.filename}, size ${file.size}]`;
    default:
      return `[File attached: ${file.filename}]`;
  }
}

export interface AttachmentIssue {
  code: "vision" | "audio" | "video";
  message: string;
}

/** Describe the attachment mix for the UI (warnings before sending). */
export function describeAttachmentIssues(files: ChatFileRecord[], supportsVision: boolean): AttachmentIssue[] {
  const issues: AttachmentIssue[] = [];
  if (!supportsVision && files.some((f) => f.kind === "image")) {
    issues.push({ code: "vision", message: "This model does not support images. Use another model or send them as text." });
  }
  if (files.some((f) => f.kind === "audio")) {
    issues.push({ code: "audio", message: "Audio cannot be processed directly by the model. The file is stored under Files." });
  }
  if (files.some((f) => f.kind === "video")) {
    issues.push({ code: "video", message: "Video is stored for reference only; its content is not sent to the model." });
  }
  return issues;
}

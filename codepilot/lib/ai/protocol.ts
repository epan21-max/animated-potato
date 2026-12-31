import type { RateLimitStatus } from "./rateLimiter";
import type { ErrorCode } from "@/lib/errors";
import type { AgentRunState } from "@/lib/agent/types";

export type ChatRole = "user" | "assistant" | "system";

export interface ChatRequestBody {
  conversationId?: string;
  /** Full conversation ending with the new user turn. When `conversationId` is set the server rebuilds history from the database. */
  messages: { role: ChatRole; content: string; id?: string }[];
  model: string;
  /** Skill names invoked manually with `/name`. */
  skills: string[];
  autoInvoke: boolean;
  /** Uploaded file ids (from POST /api/chat/upload) to attach to the new user turn. */
  fileIds?: string[];
  /** `send` (default) appends a user turn; `regenerate` writes a fresh assistant reply for the existing last user turn. */
  mode?: "send" | "regenerate";
  /** Send image attachments as text placeholders instead of vision payloads (non-vision model). */
  imagesAsText?: boolean;
  /** Skill names active in the chat that were picked from the picker (manual, but not typed as slash commands). */
}

export type SkillSource = "manual" | "auto" | "heuristic";

export interface ArtifactRef {
  id: string;
  name: string;
  path: string;
  language: string;
  kind: string;
  created: boolean;
}

export interface ToolCallRecord {
  id: string;
  name: string;
  arguments: string;
  result: string;
}

export interface StreamMeta {
  conversationId: string;
  userMessageId: string;
  model: string;
  title: string;
  skills: { name: string; displayName: string; source: SkillSource }[];
  rateLimit: RateLimitStatus;
  files: ChatFileRecord[];
  /** Estimated prompt tokens for this turn (system + history + new message). */
  promptTokens?: number;
}

export type StreamEvent =
  | { meta: StreamMeta }
  | { delta: string }
  | { retry: { attempt: number; delayMs: number; retryAfter?: number } }
  | { model: { model: string; reason: string; from: string } }
  | { tool: { name: string; status: "start" | "end"; result?: string } }
  | { artifacts: ArtifactRef[] }
  | { done: true; usage?: Record<string, unknown>; messageId?: string; artifacts?: ArtifactRef[]; tokens?: { input?: number; output?: number } }
  | { error: string; code?: ErrorCode; retryAfter?: number };

export interface SkillRecord {
  id: string;
  name: string;
  displayName: string;
  description: string;
  icon: string;
  category: string;
  enabled: boolean;
  autoInvoke: boolean;
  systemPrompt: string;
  triggers: string[];
  builtin: boolean;
  version: string;
  author: string;
  source: "builtin" | "custom" | "upload";
  tags: string[];
  files: SkillFileEntry[];
  skillMdRaw: string;
  hasZip: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SkillFileEntry {
  path: string;
  size: number;
  type: "markdown" | "script" | "template" | "asset" | "other";
}

export type SkillInput = Omit<SkillRecord, "id" | "builtin" | "createdAt" | "updatedAt" | "hasZip" | "files" | "skillMdRaw" | "source"> & {
  source?: "builtin" | "custom" | "upload";
};

export type FileKind = "code" | "image" | "audio" | "pdf" | "zip" | "text" | "video";

export interface ExtractedFileEntry {
  name: string;
  size: number;
  path: string;
}

export interface ChatFileRecord {
  id: string;
  filename: string;
  size: number;
  mimeType: string;
  kind: FileKind;
  previewUrl: string | null;
  content: string | null;
  pages?: number;
  truncated?: boolean;
  contentFiles?: number;
  extractedFiles: ExtractedFileEntry[];
  createdAt: string;
}

/** A PNG/JPG/MP4 artifact whose bytes live on disk (served by `url`, `?download=1` forces a download). */
export interface ArtifactBinaryInfo {
  mimeType: string;
  size: number;
  url: string;
}

export interface ArtifactRecord {
  id: string;
  conversationId: string;
  name: string;
  path: string;
  /** Text content; empty when `binary` is set. */
  content: string;
  /** Set for binary artifacts (PNG, JPG, MP4), null for text. */
  binary?: ArtifactBinaryInfo | null;
  language: string;
  kind: string;
  source: string;
  size: number;
  versionCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MessageRecord {
  id: string;
  role: string;
  content: string;
  skills: string[];
  model: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  toolCalls: ToolCallRecord[];
  edited: boolean;
  hidden: boolean;
  files: ChatFileRecord[];
  createdAt: string;
  /** Phase 2: the reply came from the agent loop. */
  isAgent?: boolean;
  agent?: AgentRunState | null;
}

export interface ConversationSummary {
  id: string;
  title: string;
  model: string;
  pinned: boolean;
  summarized: boolean;
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

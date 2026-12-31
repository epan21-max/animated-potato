/**
 * Conversation export/import: JSON (raw), Markdown (readable) and ZIP
 * (JSON + artifacts + uploaded files). Import accepts the JSON document or a
 * ZIP produced by the export route.
 *
 * Binary artifacts (PNG, JPG, MP4) travel base64-encoded in the JSON document
 * (`encoding: "base64"`) and as their real bytes inside the ZIP.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import AdmZip from "adm-zip";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { getConversationFull, toMessageRecord } from "./serialize";
import { UPLOADS_DIR, fromDataRelative, toDataRelative } from "@/lib/data-dir";
import { extractedDirFor } from "@/lib/upload/storage";
import { inspectZip } from "@/lib/zip/inspect";
import { ZipBuilder } from "@/lib/zip/build";
import { isBinaryInfo, readBinaryArtifactFile, tryDecodeBase64 } from "@/lib/artifacts/binary";
import { upsertArtifact } from "@/lib/artifacts/storage";
import { formatBytes } from "@/lib/upload/mimeDetect";
import { isAvailableModel, DEFAULT_MODEL } from "@/lib/ai/models";
import type { ArtifactRecord, MessageRecord } from "@/lib/ai/protocol";
import type { Artifact as ArtifactRow } from "@prisma/client";

export const EXPORT_VERSION = 2;

/** An artifact of an export document. Binary files carry their bytes base64-encoded in `content` (`encoding: "base64"`) and their type in `mimeType`. */
export type ExportArtifact = Omit<ArtifactRecord, "binary"> & { encoding?: "base64"; mimeType?: string };

export interface ExportDocument {
  version: number;
  exportedAt: string;
  conversation: { id: string; title: string; model: string; createdAt: string; updatedAt: string; summarized: boolean; summaryText: string | null };
  messages: (Omit<MessageRecord, "files"> & { files: { id: string; filename: string; size: number; mimeType: string; kind: string; content: string | null; extractedFiles?: { name: string; path: string }[] }[] })[];
  artifacts: ExportArtifact[];
}

function toExportArtifact(a: ArtifactRow): ExportArtifact {
  const binary = isBinaryInfo(a.binary) ? a.binary : null;
  const bytes = binary ? readBinaryArtifactFile(binary) : null;
  return {
    id: a.id,
    conversationId: a.conversationId,
    name: a.name,
    path: a.path,
    content: bytes ? bytes.toString("base64") : a.content,
    encoding: bytes ? "base64" : undefined,
    mimeType: binary?.mimeType,
    language: a.language,
    kind: a.kind,
    source: a.source,
    size: binary ? binary.size : Buffer.byteLength(a.content, "utf8"),
    versionCount: 0,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export async function buildExportDocument(id: string): Promise<ExportDocument> {
  const conv = await getConversationFull(id);
  if (!conv) throw new AppError("NOT_FOUND", "Conversation not found.");
  const artifacts = await db.artifact.findMany({ where: { conversationId: id }, orderBy: { path: "asc" } });
  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    conversation: { id: conv.id, title: conv.title, model: conv.model, createdAt: conv.createdAt.toISOString(), updatedAt: conv.updatedAt.toISOString(), summarized: conv.summarized, summaryText: conv.summaryText },
    messages: conv.messages.map((m) => {
      const rec = toMessageRecord(m);
      return { ...rec, files: rec.files.map((f) => ({ id: f.id, filename: f.filename, size: f.size, mimeType: f.mimeType, kind: f.kind, content: f.content, extractedFiles: f.extractedFiles })) };
    }),
    artifacts: artifacts.map(toExportArtifact),
  };
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "conversation";
}

export function exportFilename(id: string, title: string, ext: string) {
  return `codepilot-${slug(title)}-${id.slice(-6)}.${ext}`;
}

export function toMarkdown(doc: ExportDocument): string {
  const lines: string[] = [`# ${doc.conversation.title}`, "", `Exported from CodePilot on ${doc.exportedAt}. Model: ${doc.conversation.model}.`, ""];
  if (doc.conversation.summaryText) lines.push(`> Summary of earlier messages: ${doc.conversation.summaryText.replace(/\n/g, " ")}`, "");
  for (const m of doc.messages) {
    const who = m.role === "user" ? "You" : m.role === "assistant" ? "CodePilot" : m.role;
    lines.push(`## ${who}${m.model ? ` (${m.model})` : ""}`, "");
    if (m.files.length) lines.push(`Attachments: ${m.files.map((f) => f.filename).join(", ")}`, "");
    lines.push(m.content, "");
  }
  if (doc.artifacts.length) {
    lines.push("---", "", "## Artifacts", "");
    for (const a of doc.artifacts) {
      if (a.encoding === "base64") {
        lines.push(`### ${a.path}`, "", `_${a.mimeType ?? "binary"} file (${formatBytes(a.size)}); its bytes are in the JSON and ZIP exports, not here._`, "");
        continue;
      }
      lines.push(`### ${a.path}`, "", "```" + (a.language === "text" ? "" : a.language), a.content, "```", "");
    }
  }
  return lines.join("\n");
}

/** ZIP layout: conversation.json, README.md, artifacts/<path>, uploads/<filename>. More than 500 files aborts with ZIP_TOO_LARGE. */
export async function buildExportZip(id: string): Promise<Buffer> {
  const doc = await buildExportDocument(id);
  const zip = new ZipBuilder();
  const markdown = toMarkdown(doc);
  zip.addFile("conversation.json", Buffer.from(JSON.stringify(doc, null, 2)));
  zip.addFile("README.md", Buffer.from(markdown));
  for (const a of doc.artifacts) zip.addFile(`artifacts${a.path}`, a.encoding === "base64" ? Buffer.from(a.content, "base64") : Buffer.from(a.content));
  const files = await db.chatFile.findMany({ where: { conversationId: id } });
  for (const f of files) {
    const abs = fromDataRelative(f.path);
    if (existsSync(abs)) zip.addFile(`uploads/${f.id}-${f.filename}`, readFileSync(abs));
    const extractedDir = extractedDirFor(f.path);
    for (const e of (Array.isArray(f.extractedFiles) ? (f.extractedFiles as { name: string; path: string }[]) : [])) {
      const inner = resolve(extractedDir, e.path);
      if (inner.startsWith(extractedDir + "/") && existsSync(inner)) zip.addFile(`uploads/${f.id}-extracted/${e.path}`, readFileSync(inner));
    }
  }
  return zip.toBuffer();
}

export interface ImportResult {
  conversationId: string;
  messages: number;
  artifacts: number;
  files: number;
}

/** Accepts an export document (object) or a ZIP buffer containing conversation.json. */
export async function importConversation(input: unknown): Promise<ImportResult> {
  let doc: ExportDocument | null = null;
  let zip: AdmZip | null = null;
  if (Buffer.isBuffer(input) || (input instanceof Uint8Array)) {
    const entries = inspectZip(Buffer.from(input as Buffer), { maxFiles: 500, maxFileBytes: 20 * 1024 * 1024, maxTotalBytes: 100 * 1024 * 1024 });
    const jsonEntry = entries.find((e) => e.path === "conversation.json");
    if (!jsonEntry) throw new AppError("INVALID_ZIP", "The ZIP does not contain conversation.json.");
    doc = JSON.parse(jsonEntry.entry.getData().toString("utf8")) as ExportDocument;
    zip = new AdmZip(Buffer.from(input as Buffer));
  } else if (input && typeof input === "object") {
    doc = input as ExportDocument;
  }
  if (!doc || typeof doc !== "object" || !doc.conversation || !Array.isArray(doc.messages)) {
    throw new AppError("BAD_REQUEST", "Expected an export document with conversation and messages.");
  }
  if (doc.messages.length > 5000) throw new AppError("BAD_REQUEST", "The conversation has too many messages to import.");

  const model = isAvailableModel(doc.conversation.model) ? doc.conversation.model : DEFAULT_MODEL;
  const created = await db.conversation.create({
    data: {
      title: String(doc.conversation.title || "Imported chat").slice(0, 120),
      model,
      summarized: Boolean(doc.conversation.summarized),
      summaryText: typeof doc.conversation.summaryText === "string" ? doc.conversation.summaryText : null,
    },
  });

  for (const m of doc.messages) {
    if (!m || (m.role !== "user" && m.role !== "assistant" && m.role !== "system")) continue;
    const row = await db.message.create({
      data: {
        conversationId: created.id,
        role: m.role,
        content: String(m.content ?? ""),
        skills: Array.isArray(m.skills) ? m.skills.slice(0, 20) : [],
        model: typeof m.model === "string" ? m.model : null,
        inputTokens: typeof m.inputTokens === "number" ? m.inputTokens : null,
        outputTokens: typeof m.outputTokens === "number" ? m.outputTokens : null,
        toolCalls: [],
        edited: Boolean(m.edited),
        hidden: Boolean(m.hidden),
        createdAt: typeof m.createdAt === "string" && !Number.isNaN(Date.parse(m.createdAt)) ? new Date(m.createdAt) : undefined,
      },
    });
    for (const f of m.files ?? []) {
      if (!f || typeof f.filename !== "string") continue;
      let path = `imports/missing/${row.id}-${f.filename}`;
      const candidate = zip ? zip.getEntry(`uploads/${f.id ?? ""}-${f.filename}`) ?? zip.getEntry(`uploads/${f.filename}`) : null;
      if (candidate) {
        // Binary attachments ride along inside the ZIP; text extracts are already in the JSON.
        const target = resolve(UPLOADS_DIR(), created.id, "imports", `${row.id}-${f.filename.replace(/[^\w.\-]/g, "_")}`);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, candidate.getData());
        path = toDataRelative(target);
      }
      await db.chatFile.create({
        data: { conversationId: created.id, messageId: row.id, filename: f.filename.slice(0, 120), size: Number(f.size) || 0, mimeType: String(f.mimeType || "application/octet-stream"), kind: String(f.kind || "text"), path, content: typeof f.content === "string" ? f.content.slice(0, 100 * 1024) : null, extractedFiles: [] },
      });
    }
  }

  let artifacts = 0;
  for (const a of doc.artifacts ?? []) {
    if (!a || typeof a.path !== "string" || typeof a.content !== "string") continue;
    const path = a.path.startsWith("/") ? a.path : `/${a.path}`;
    const clash = await db.artifact.findUnique({ where: { conversationId_path: { conversationId: created.id, path } } });
    const finalPath = clash ? `/${Date.now()}-${path.split("/").pop()}` : path;
    if (a.encoding === "base64") {
      // A binary artifact: decode the bytes and store them as a file again. One bad entry is skipped instead of failing the whole import.
      const data = tryDecodeBase64(a.content);
      if (!data) continue;
      try {
        await upsertArtifact({ conversationId: created.id, name: a.name.split("/").pop() || path.split("/").pop() || "untitled", path: finalPath, content: "", data, language: a.language || undefined, kind: a.kind || undefined, source: "user" });
        artifacts += 1;
      } catch {
        /* not a PNG/JPG/MP4 file any more; skip */
      }
      continue;
    }
    await db.artifact.create({ data: { conversationId: created.id, name: a.name.split("/").pop() || path.split("/").pop() || "untitled", path: finalPath, content: a.content, language: a.language || "text", kind: a.kind || "other", source: "user" } });
    artifacts += 1;
  }

  const files = await db.chatFile.count({ where: { conversationId: created.id } });
  return { conversationId: created.id, messages: doc.messages.length, artifacts, files };
}

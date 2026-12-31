/**
 * Artifact persistence. Every content change keeps the previous text as an
 * ArtifactVersion row so the history panel can restore it.
 */
import type { Artifact, Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { detectArtifacts, kindForFile, normalizeVirtualPath, type DetectedArtifact } from "./detector";
import type { ArtifactRecord, ArtifactRef } from "@/lib/ai/protocol";

export type ArtifactWithCount = Prisma.ArtifactGetPayload<{ include: { _count: { select: { versions: true } } } }>;

export function toArtifactRecord(a: ArtifactWithCount): ArtifactRecord {
  return {
    id: a.id,
    conversationId: a.conversationId,
    name: a.name,
    path: a.path,
    content: a.content,
    language: a.language,
    kind: a.kind,
    source: a.source,
    size: Buffer.byteLength(a.content, "utf8"),
    versionCount: a._count.versions,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

export const includeVersionCount = { _count: { select: { versions: true } } } as const;

export interface UpsertInput {
  conversationId: string;
  name: string;
  path?: string;
  content: string;
  language?: string;
  kind?: string;
  source: "llm" | "user" | "skill";
}

/** Create the artifact or update it in place (archiving the previous content as a version). */
export async function upsertArtifact(input: UpsertInput): Promise<{ artifact: ArtifactWithCount; created: boolean }> {
  if (!input.conversationId) throw new AppError("BAD_REQUEST", "conversationId is required.");
  const content = String(input.content ?? "");
  if (!content.trim()) throw new AppError("BAD_REQUEST", "Artifact content is empty.");
  if (content.length > 2_000_000) throw new AppError("FILE_TOO_LARGE", "Artifacts are limited to 2MB of text.");
  const path = normalizeVirtualPath(input.path || input.name);
  const name = input.name.split("/").pop() || path.split("/").pop() || "untitled.txt";
  const language = input.language || "text";
  const kind = input.kind || kindForFile(name, language);

  const existing = await db.artifact.findUnique({ where: { conversationId_path: { conversationId: input.conversationId, path } }, include: includeVersionCount });
  if (existing) {
    if (existing.content === content) return { artifact: existing, created: false };
    await db.$transaction([
      db.artifactVersion.create({ data: { artifactId: existing.id, content: existing.content } }),
      db.artifact.update({ where: { id: existing.id }, data: { content, name, language, kind, source: input.source } }),
    ]);
    return { artifact: (await db.artifact.findUnique({ where: { id: existing.id }, include: includeVersionCount }))!, created: false };
  }

  const artifact = await db.artifact.create({
    data: { conversationId: input.conversationId, name, path, content, language, kind, source: input.source },
    include: includeVersionCount,
  });
  return { artifact, created: true };
}

/** Persist every detected file of a finished assistant reply. */
export async function createDetectedArtifacts(conversationId: string, detected: DetectedArtifact[], source: "llm" | "skill" = "llm"): Promise<ArtifactRef[]> {
  const refs: ArtifactRef[] = [];
  for (const d of detected) {
    const { artifact, created } = await upsertArtifact({ conversationId, name: d.name, path: d.path, content: d.code, language: d.language, kind: d.kind, source });
    refs.push({ id: artifact.id, name: artifact.name, path: artifact.path, language: artifact.language, kind: artifact.kind, created });
  }
  return refs;
}

/** Detect and persist artifacts from a message body. */
export async function extractArtifactsFromMessage(conversationId: string, content: string, minLines = 15, requested: string[] = []): Promise<ArtifactRef[]> {
  const detected = detectArtifacts(content, { minLines, requested });
  if (detected.length === 0) return [];
  return createDetectedArtifacts(conversationId, detected);
}

export async function listArtifacts(conversationId: string): Promise<ArtifactRecord[]> {
  const rows = await db.artifact.findMany({ where: { conversationId }, orderBy: [{ path: "asc" }], include: includeVersionCount });
  return rows.map(toArtifactRecord);
}

export async function getArtifact(id: string): Promise<ArtifactWithCount> {
  const artifact = await db.artifact.findUnique({ where: { id }, include: includeVersionCount });
  if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
  return artifact;
}

export async function updateArtifactContent(id: string, content: string): Promise<ArtifactWithCount> {
  const existing = await getArtifact(id);
  if (existing.content !== content) {
    await db.$transaction([
      db.artifactVersion.create({ data: { artifactId: id, content: existing.content } }),
      db.artifact.update({ where: { id }, data: { content } }),
    ]);
  }
  return getArtifact(id);
}

export async function renameArtifact(id: string, patch: { name?: string; path?: string }): Promise<ArtifactWithCount> {
  const existing = await getArtifact(id);
  const name = patch.name?.trim() || existing.name;
  const path = patch.path ? normalizeVirtualPath(patch.path) : existing.path;
  if (path !== existing.path) {
    const clash = await db.artifact.findUnique({ where: { conversationId_path: { conversationId: existing.conversationId, path } } });
    if (clash && clash.id !== id) throw new AppError("CONFLICT", `An artifact already exists at ${path}.`);
  }
  return db.artifact.update({ where: { id }, data: { name, path, language: existing.language }, include: includeVersionCount });
}

export async function listVersions(id: string) {
  const existing = await getArtifact(id);
  const versions = await db.artifactVersion.findMany({ where: { artifactId: id }, orderBy: { createdAt: "desc" }, take: 100 });
  return {
    current: { content: existing.content, updatedAt: existing.updatedAt.toISOString() },
    versions: versions.map((v) => ({ id: v.id, content: v.content, createdAt: v.createdAt.toISOString() })),
  };
}

export async function restoreVersion(id: string, versionId: string): Promise<ArtifactWithCount> {
  const version = await db.artifactVersion.findUnique({ where: { id: versionId } });
  if (!version || version.artifactId !== id) throw new AppError("NOT_FOUND", "Version not found.");
  return updateArtifactContent(id, version.content);
}

export async function deleteArtifact(id: string) {
  const artifact: Artifact | null = await db.artifact.findUnique({ where: { id } });
  if (!artifact) throw new AppError("NOT_FOUND", "Artifact not found.");
  await db.artifact.delete({ where: { id } });
}

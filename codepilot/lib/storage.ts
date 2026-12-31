/**
 * Storage statistics and maintenance for Settings -> Data & Storage.
 * Sizes are the bytes of the text columns per table plus the SQLite file size
 * (PRAGMA page_count * page_size), which also covers indexes and free pages.
 */
import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { db } from "@/lib/db";

export interface StorageBreakdown {
  key: string;
  label: string;
  rows: number;
  bytes: number;
}

async function textBytes(table: string, columns: string[]): Promise<number> {
  const row = (await db.$queryRawUnsafe(`SELECT COALESCE(SUM(${columns.map((c) => `LENGTH(${c})`).join(" + ")}), 0) AS bytes FROM ${table}`)) as { bytes: number }[];
  return Number(row[0]?.bytes ?? 0);
}

function sqliteFileSize(): number {
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  const raw = url.replace(/^file:/, "").replace(/^\/*/, "");
  const candidates = [resolve(process.cwd(), raw), resolve(process.cwd(), "prisma", raw.replace(/^prisma\//, ""))];
  for (const candidate of candidates) if (existsSync(candidate)) return statSync(candidate).size;
  return 0;
}

export async function getStorageStats() {
  const [conversations, messages, skills, agentRuns, workspaceFiles, artifacts, chatFiles] = await Promise.all([
    db.conversation.count(),
    db.message.count(),
    db.skill.count(),
    db.agentRun.count(),
    db.workspaceFile.count(),
    db.artifact.count(),
    db.chatFile.count(),
  ]);
  const [chatBytes, skillBytes, agentBytes, workspaceBytes, artifactBytes, fileBytes] = await Promise.all([
    textBytes("Message", ["content"]),
    textBytes("Skill", ["systemPrompt", "skillMdRaw"]),
    textBytes("AgentRun", ["steps", "trace"]),
    textBytes("WorkspaceFile", ["content"]),
    textBytes("Artifact", ["content"]),
    textBytes("ChatFile", ["content"]),
  ]);
  const pageSize = Number(((await db.$queryRawUnsafe("PRAGMA page_size")) as { page_size: number }[])[0]?.page_size ?? 4096);
  const pageCount = Number(((await db.$queryRawUnsafe("PRAGMA page_count")) as { page_count: number }[])[0]?.page_count ?? 0);
  const freelist = Number(((await db.$queryRawUnsafe("PRAGMA freelist_count")) as { freelist_count: number }[])[0]?.freelist_count ?? 0);
  const breakdown: StorageBreakdown[] = [
    { key: "chat", label: "Chat data", rows: conversations + messages, bytes: chatBytes + fileBytes },
    { key: "skills", label: "Skills", rows: skills, bytes: skillBytes },
    { key: "agent", label: "Agent runs", rows: agentRuns, bytes: agentBytes },
    { key: "workspace", label: "Workspace files", rows: workspaceFiles, bytes: workspaceBytes },
    { key: "artifacts", label: "Artifacts", rows: artifacts, bytes: artifactBytes },
  ];
  return {
    counts: { conversations, messages, skills, agentRuns, workspaceFiles, artifacts, chatFiles },
    breakdown,
    contentBytes: breakdown.reduce((n, b) => n + b.bytes, 0),
    fileSizeBytes: pageSize * pageCount,
    reclaimableBytes: freelist * pageSize,
    pageSize,
    pageCount,
  };
}

export async function vacuum() {
  await db.$queryRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE)");
  await db.$queryRawUnsafe("VACUUM");
  return getStorageStats();
}

export function databaseFilePath(): string | null {
  const url = process.env.DATABASE_URL ?? "file:./dev.db";
  const raw = url.replace(/^file:/, "").replace(/^\/*/, "");
  const candidates = [resolve(process.cwd(), raw), resolve(process.cwd(), "prisma", raw.replace(/^prisma\//, ""))];
  for (const candidate of candidates) if (existsSync(candidate)) return candidate;
  return null;
}

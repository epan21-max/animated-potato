import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { databaseFilePath } from "@/lib/storage";

export const runtime = "nodejs";

const SQLITE_MAGIC = "SQLite format 3\u0000";
const EXPECTED_TABLES = ["Conversation", "Message", "Skill", "AgentRun", "WorkspaceFile", "Project", "UserSetting"];

function isSqlite(buffer: Buffer): boolean {
  return buffer.length > 100 && buffer.subarray(0, 16).toString("utf8") === SQLITE_MAGIC;
}

/** GET /api/backup -> the SQLite database file, as a download. */
export async function GET() {
  const file = databaseFilePath();
  if (!file || !existsSync(file)) return Response.json({ error: "NOT_FOUND", message: "Database file not found." }, { status: 404 });
  try {
    await db.$queryRawUnsafe("PRAGMA wal_checkpoint(TRUNCATE)");
  } catch {
    /* journal mode may not be WAL */
  }
  const data = readFileSync(file);
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Disposition": `attachment; filename="codepilot-${new Date().toISOString().slice(0, 10)}.db"`,
      "Cache-Control": "no-store",
    },
  });
}

/**
 * POST /api/backup (multipart, field "file") -> replace the database with an
 * uploaded SQLite file. The current database is kept as a timestamped backup
 * next to it. Requires `confirm=DELETE`.
 */
export async function POST(request: Request) {
  try {
    const form = await request.formData().catch(() => null);
    const file = form?.get("file");
    const confirm = String(form?.get("confirm") ?? "");
    if (!(file instanceof Blob)) throw new AppError("BAD_REQUEST", "Upload a .db file (field \"file\").");
    if (confirm !== "DELETE") throw new AppError("BAD_REQUEST", "Type DELETE to confirm the restore.");
    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length > 500 * 1024 * 1024) throw new AppError("FILE_TOO_LARGE", "The backup is larger than 500MB.");
    if (!isSqlite(buffer)) throw new AppError("INVALID_ZIP", "The file is not an SQLite database.");
    const target = databaseFilePath();
    if (!target) throw new AppError("INTERNAL", "Could not locate the database file.");

    // Validate the schema before touching anything: write to a temp file and open it read-only.
    const temp = resolve(dirname(target), `.restore-${Date.now()}.db`);
    writeFileSync(temp, buffer);
    const { PrismaClient } = await import("@prisma/client");
    const probe = new PrismaClient({ datasources: { db: { url: `file:${temp}` } } });
    try {
      const tables = new Set(((await probe.$queryRawUnsafe("SELECT name FROM sqlite_master WHERE type='table'")) as { name: string }[]).map((t) => t.name));
      const missing = EXPECTED_TABLES.filter((t) => !tables.has(t));
      if (missing.length) throw new AppError("BAD_REQUEST", `The backup is not a CodePilot database (missing tables: ${missing.join(", ")}).`);
      await probe.conversation.count();
    } finally {
      await probe.$disconnect();
    }

    await db.$disconnect();
    const previous = resolve(dirname(target), `${target.split("/").pop()}.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`);
    copyFileSync(target, previous);
    renameSync(temp, target);
    mkdirSync(dirname(target), { recursive: true });
    // Re-open the pool lazily on the next query; verify it works.
    await db.conversation.count();
    return Response.json({ ok: true, restored: true, previousBackup: previous.split("/").pop() });
  } catch (err) {
    return toErrorResponse(err);
  }
}

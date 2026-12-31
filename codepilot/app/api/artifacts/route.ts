import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { includeVersionCount, listArtifacts, upsertArtifact, toArtifactRecord } from "@/lib/artifacts/storage";
import { detectArtifacts } from "@/lib/artifacts/detector";
import { decodeBinaryInput, isBinaryInfo, readBinaryArtifactFile, writeBinaryArtifactFile } from "@/lib/artifacts/binary";

export const runtime = "nodejs";

function groupByConversation(rows: { id: string; name: string; path: string; kind: string; language: string; updatedAt: Date; conversationId: string; conversation: { title: string } | null }[]) {
  const map = new Map<string, { conversationId: string; title: string; artifacts: { id: string; name: string; path: string; kind: string; language: string; updatedAt: string }[] }>();
  for (const r of rows) {
    const g = map.get(r.conversationId) ?? { conversationId: r.conversationId, title: r.conversation?.title ?? "Untitled chat", artifacts: [] };
    g.artifacts.push({ id: r.id, name: r.name, path: r.path, kind: r.kind, language: r.language, updatedAt: r.updatedAt.toISOString() });
    map.set(r.conversationId, g);
  }
  return [...map.values()];
}

/** GET /api/artifacts?conversationId=... */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversationId");
    // ?other=1 -> artifacts of every other conversation (for "Import artifact from...")
    if (searchParams.get("other") === "1") {
      const exclude = searchParams.get("exclude");
      const rows = await db.artifact.findMany({ where: exclude ? { conversationId: { not: exclude } } : {}, orderBy: { updatedAt: "desc" }, take: 200, include: { conversation: { select: { title: true } } } });
      return Response.json({ groups: groupByConversation(rows) });
    }
    if (!conversationId) throw new AppError("BAD_REQUEST", "conversationId is required.");
    return Response.json({ artifacts: await listArtifacts(conversationId) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/**
 * POST /api/artifacts { conversationId, name, path?, content, language?, kind?, source? }
 * or { conversationId, messageId, content } to save a message's code blocks ("Save as artifact").
 *
 * Binary files (PNG, JPG, MP4): send the bytes as `content` with `encoding: "base64"`
 * (a `data:` URL works too) or as `bytes: number[]`. They are saved as real files.
 */
export async function POST(request: Request) {
  try {
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    const conversationId = typeof body.conversationId === "string" ? body.conversationId : "";
    if (!conversationId) throw new AppError("BAD_REQUEST", "conversationId is required.");
    const source = body.source === "llm" || body.source === "skill" ? body.source : "user";

    // Import mode: copy an artifact from another conversation into this one.
    if (typeof body.fromArtifactId === "string") {
      const origin = await db.artifact.findUnique({ where: { id: body.fromArtifactId } });
      if (!origin) throw new AppError("NOT_FOUND", "Artifact not found.");
      if (origin.conversationId === conversationId) throw new AppError("CONFLICT", "That artifact already belongs to this conversation.");
      const clash = await db.artifact.findUnique({ where: { conversationId_path: { conversationId, path: origin.path } } });
      const path = clash ? `/${Date.now()}-${origin.name}` : origin.path;
      // A binary file is copied byte for byte; the new row gets its own file.
      const originBinary = isBinaryInfo(origin.binary) ? origin.binary : null;
      const originBytes = originBinary ? readBinaryArtifactFile(originBinary) : null;
      if (originBinary && !originBytes) throw new AppError("NOT_FOUND", "The file is no longer on disk.");
      const copy = await db.artifact.create({
        data: {
          conversationId,
          name: origin.name,
          path,
          content: originBytes ? "" : origin.content,
          binary: originBytes && originBinary ? writeBinaryArtifactFile(conversationId, origin.name, originBytes, originBinary.mimeType) : undefined,
          language: origin.language,
          kind: origin.kind,
          source: "user",
        },
        include: includeVersionCount,
      });
      return Response.json({ artifact: toArtifactRecord(copy), created: true }, { status: 201 });
    }

    const wantsBinary = body.encoding !== undefined || body.bytes !== undefined;
    if (wantsBinary && typeof body.name !== "string" && typeof body.path !== "string") throw new AppError("BAD_REQUEST", "name is required for a binary artifact.");

    if (!wantsBinary && typeof body.content === "string" && typeof body.name !== "string" && !body.path) {
      // Whole-message mode: extract every complete file found in the text.
      const detected = detectArtifacts(body.content, { minLines: 1 });
      if (detected.length === 0) throw new AppError("BAD_REQUEST", "No file with a name was found in that message. Name the file explicitly (for example a // path/to/file.ts comment on the first line).");
      const created = [];
      for (const d of detected) created.push(toArtifactRecord((await upsertArtifact({ conversationId, name: d.name, path: d.path, content: d.code, language: d.language, kind: d.kind, source: "user" })).artifact));
      return Response.json({ artifacts: created }, { status: 201 });
    }

    const content = typeof body.content === "string" ? body.content : "";
    const name = typeof body.name === "string" && body.name.trim() ? body.name.trim() : typeof body.path === "string" ? String(body.path).split("/").pop() || "untitled.txt" : "untitled.txt";
    const data = decodeBinaryInput({ bytes: body.bytes, content: body.content, encoding: body.encoding }, name);
    const { artifact, created } = await upsertArtifact({ conversationId, name, path: typeof body.path === "string" ? body.path : undefined, content, data: data ?? undefined, language: typeof body.language === "string" ? body.language : undefined, kind: typeof body.kind === "string" ? body.kind : undefined, source });
    return Response.json({ artifact: toArtifactRecord(artifact), created }, { status: created ? 201 : 200 });
  } catch (err) {
    return toErrorResponse(err);
  }
}


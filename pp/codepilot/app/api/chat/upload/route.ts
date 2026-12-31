import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { detectFile, formatBytes } from "@/lib/upload/mimeDetect";
import { extractChatZip } from "@/lib/upload/zipExtract";
import { extractPdfText } from "@/lib/upload/pdfExtract";
import { cleanupPendingUploads, extractedDirFor, removeUpload, writePendingUpload } from "@/lib/upload/storage";
import { toFileRecord } from "@/lib/conversations/serialize";
import { toJson } from "@/lib/utils";

// Needs the file system (data/uploads) and pdf-parse: Node.js runtime only.
export const runtime = "nodejs";

/** Largest request body we are willing to buffer (video limit + multipart overhead). */
const MAX_BODY_BYTES = 60 * 1024 * 1024;

/**
 * POST /api/chat/upload  (multipart/form-data: file, conversationId?)
 * Stores the file under data/uploads and returns a ChatFileRecord. Uploads for a
 * chat that does not exist yet stay in the pending bucket until the message is sent.
 */
export async function POST(request: Request) {
  try {
    const declared = Number(request.headers.get("content-length") ?? "0");
    if (declared > MAX_BODY_BYTES) {
      return Response.json({ error: "FILE_TOO_LARGE", message: `Uploads are limited to ${formatBytes(50 * 1024 * 1024)}.` }, { status: 413 });
    }

    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return Response.json({ error: "BAD_REQUEST", message: "Expected multipart/form-data with a file field." }, { status: 400 });
    }
    const file = form.get("file");
    if (!(file instanceof Blob) || file.size === 0) {
      return Response.json({ error: "BAD_REQUEST", message: "No file was uploaded." }, { status: 400 });
    }
    if (file.size > MAX_BODY_BYTES) {
      return Response.json({ error: "FILE_TOO_LARGE", message: `"${file.name}" is too large (max ${formatBytes(50 * 1024 * 1024)}).` }, { status: 413 });
    }

    const conversationId = typeof form.get("conversationId") === "string" && form.get("conversationId") ? String(form.get("conversationId")) : null;
    if (conversationId) {
      const conversation = await db.conversation.findUnique({ where: { id: conversationId }, select: { id: true } });
      if (!conversation) throw new AppError("NOT_FOUND", "Conversation not found.");
    }

    const filename = (file instanceof File && file.name ? file.name : typeof file === "object" && "name" in file ? String(file.name) : "upload") || "upload";
    const bytes = Buffer.from(await file.arrayBuffer());
    const detected = detectFile(filename, bytes);

    // Content the model will see: text/code verbatim, PDF as extracted text, ZIP as a manifest + file contents.
    let content: string | null = detected.text;
    let extractedFiles: { name: string; size: number; path: string }[] = [];
    const meta: Record<string, unknown> = {};

    if (detected.kind === "pdf") {
      const pdf = await extractPdfText(bytes);
      content = pdf.text || null;
      meta.pages = pdf.pages;
      meta.truncated = pdf.truncated;
      if (!content) throw new AppError("UNSUPPORTED_FILE", "The PDF has no extractable text (it may be a scanned document).");
    }

    cleanupPendingUploads();

    const row = await db.chatFile.create({
      data: {
        conversationId,
        messageId: null,
        filename,
        size: bytes.length,
        mimeType: detected.mimeType,
        kind: detected.kind,
        path: "pending",
        content: content ? content.slice(0, 100 * 1024) : null,
        extractedFiles: [],
        meta: toJson(meta),
      },
    });
    const path = writePendingUpload(row.id, filename, bytes);

    if (detected.kind === "zip") {
      try {
        const extracted = extractChatZip(bytes, filename, extractedDirFor(path));
        extractedFiles = extracted.files;
        meta.contentFiles = extracted.contentFiles;
        await db.chatFile.update({
          where: { id: row.id },
          data: { path, extractedFiles: toJson(extracted.files), meta: toJson(meta), content: extracted.promptText.slice(0, 100 * 1024) },
        });
      } catch (err) {
        await db.chatFile.delete({ where: { id: row.id } });
        throw err;
      }
    } else {
      await db.chatFile.update({ where: { id: row.id }, data: { path, meta: toJson(meta) } });
    }

    const saved = await db.chatFile.findUnique({ where: { id: row.id } });
    return Response.json({ file: toFileRecord(saved!), conversationId }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** GET /api/chat/upload?conversationId=... -> files of that conversation (pending ones when omitted). */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const conversationId = searchParams.get("conversationId");
    const where = conversationId ? { conversationId } : { conversationId: null };
    const rows = await db.chatFile.findMany({ where, orderBy: { createdAt: "desc" }, take: 200 });
    return Response.json({ files: rows.map(toFileRecord) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** DELETE /api/chat/upload?id=... -> discard an attachment that was not sent yet. */
export async function DELETE(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) throw new AppError("BAD_REQUEST", "id is required.");
    const row = await db.chatFile.findUnique({ where: { id } });
    if (row && !row.messageId) {
      removeUpload(row.path);
      await db.chatFile.delete({ where: { id } });
    }
    return new Response(null, { status: 204 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

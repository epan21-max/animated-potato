import { existsSync, readFileSync, statSync } from "node:fs";
import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { fromDataRelative } from "@/lib/data-dir";

export const runtime = "nodejs";

const INLINE_TYPES = /^(image\/(png|jpeg|gif|webp)|audio\/(mpeg|wav|ogg|mp4)|video\/(mp4|webm)|application\/pdf)$/;

/**
 * GET /api/files/[id] -> an uploaded chat file. Images, audio, video and PDFs render
 * inline; everything else downloads, because an uploaded HTML/SVG/JS file must never
 * execute on the app's origin. `?download=1` always forces a download.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/files/[id]">) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(request.url);
    const file = await db.chatFile.findUnique({ where: { id } });
    if (!file) throw new AppError("NOT_FOUND", "File not found.");
    const abs = fromDataRelative(file.path);
    if (!existsSync(abs) || !statSync(abs).isFile()) throw new AppError("NOT_FOUND", "The file is no longer on disk.");
    const forceDownload = searchParams.get("download") === "1";
    const inline = !forceDownload && INLINE_TYPES.test(file.mimeType);
    const data = readFileSync(abs);
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": file.mimeType,
        "Content-Length": String(data.length),
        "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.filename.replace(/"/g, "")}"`,
        "X-Content-Type-Options": "nosniff",
        // Defense in depth: even if a browser sniffs HTML out of a mislabelled upload, it stays sandboxed.
        "Content-Security-Policy": inline && file.kind === "pdf" ? "sandbox" : "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return toErrorResponse(err);
  }
}

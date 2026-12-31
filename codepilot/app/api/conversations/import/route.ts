import { toErrorResponse } from "@/lib/errors";
import { importConversation } from "@/lib/conversations/export";

export const runtime = "nodejs";

/**
 * POST /api/conversations/import  body: export JSON, or a ZIP produced by the export route
 * (multipart field `file`, or raw application/zip body).
 */
export async function POST(request: Request) {
  try {
    const type = request.headers.get("content-type") ?? "";
    let input: unknown;
    if (type.includes("application/zip") || type.includes("multipart/form-data")) {
      let buffer: Buffer;
      if (type.includes("multipart")) {
        const file = (await request.formData()).get("file");
        if (!(file instanceof Blob)) return Response.json({ error: "BAD_REQUEST", message: "Attach the export file under the \"file\" field." }, { status: 400 });
        buffer = Buffer.from(await file.arrayBuffer());
      } else {
        buffer = Buffer.from(await request.arrayBuffer());
      }
      if (buffer.length > 60 * 1024 * 1024) return Response.json({ error: "FILE_TOO_LARGE", message: "Import files are limited to 60MB." }, { status: 413 });
      input = buffer;
    } else {
      input = await request.json().catch(() => null);
    }
    const result = await importConversation(input);
    return Response.json(result, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

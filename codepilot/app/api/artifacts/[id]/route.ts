import { AppError, toErrorResponse } from "@/lib/errors";
import { deleteArtifact, getArtifact, renameArtifact, toArtifactRecord, updateArtifactContent } from "@/lib/artifacts/storage";
import { normalizeVirtualPath } from "@/lib/artifacts/detector";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: RouteContext<"/api/artifacts/[id]">) {
  try {
    const { id } = await params;
    return Response.json({ artifact: toArtifactRecord(await getArtifact(id)) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** PATCH { content? } creates a version; { name? / path? } renames. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/artifacts/[id]">) {
  try {
    const { id } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    let artifact;
    if (typeof body.path === "string" || typeof body.name === "string") {
      artifact = await renameArtifact(id, { name: typeof body.name === "string" ? body.name : undefined, path: typeof body.path === "string" ? normalizeVirtualPath(body.path) : undefined });
    }
    if (typeof body.content === "string") {
      artifact = await updateArtifactContent(id, body.content);
    }
    if (!artifact) artifact = await getArtifact(id);
    return Response.json({ artifact: toArtifactRecord(artifact) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(_request: Request, { params }: RouteContext<"/api/artifacts/[id]">) {
  try {
    const { id } = await params;
    await deleteArtifact(id);
    return new Response(null, { status: 204 });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export { AppError };

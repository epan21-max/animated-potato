import { AppError, toErrorResponse } from "@/lib/errors";
import { listVersions, restoreVersion, toArtifactRecord } from "@/lib/artifacts/storage";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: RouteContext<"/api/artifacts/[id]/versions">) {
  try {
    const { id } = await params;
    return Response.json(await listVersions(id));
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** POST { versionId } -> restore that version (the current content becomes a new version). */
export async function POST(request: Request, { params }: RouteContext<"/api/artifacts/[id]/versions">) {
  try {
    const { id } = await params;
    const body = ((await request.json().catch(() => null)) ?? {}) as { versionId?: unknown };
    if (typeof body.versionId !== "string") throw new AppError("BAD_REQUEST", "versionId is required.");
    return Response.json({ artifact: toArtifactRecord(await restoreVersion(id, body.versionId)) });
  } catch (err) {
    return toErrorResponse(err);
  }
}

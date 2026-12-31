import { toErrorResponse } from "@/lib/errors";
import { getVersionBinary } from "@/lib/artifacts/storage";
import { binaryFileResponse } from "@/lib/artifacts/binary";

export const runtime = "nodejs";

/** GET /api/artifacts/[id]/versions/[versionId]/raw -> the bytes of an earlier binary version. */
export async function GET(request: Request, { params }: RouteContext<"/api/artifacts/[id]/versions/[versionId]/raw">) {
  try {
    const { id, versionId } = await params;
    const { data, info, name } = await getVersionBinary(id, versionId);
    return binaryFileResponse(request, data, info, name);
  } catch (err) {
    return toErrorResponse(err);
  }
}

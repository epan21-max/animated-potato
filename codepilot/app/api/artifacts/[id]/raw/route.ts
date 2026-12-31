import { toErrorResponse } from "@/lib/errors";
import { getArtifactBinary } from "@/lib/artifacts/storage";
import { binaryFileResponse } from "@/lib/artifacts/binary";

export const runtime = "nodejs";

/**
 * GET /api/artifacts/[id]/raw -> the bytes of a binary artifact (PNG, JPG, MP4).
 * Images and video render inline (Range requests honoured so video can seek);
 * `?download=1` always downloads.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/artifacts/[id]/raw">) {
  try {
    const { id } = await params;
    const { artifact, data, info } = await getArtifactBinary(id);
    return binaryFileResponse(request, data, info, artifact.name);
  } catch (err) {
    return toErrorResponse(err);
  }
}

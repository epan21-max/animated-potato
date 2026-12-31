import { getStorageStats, vacuum } from "@/lib/storage";
import { toErrorResponse } from "@/lib/errors";

export const runtime = "nodejs";

/** GET /api/storage/stats -> counts, per-area bytes, SQLite file size and reclaimable space. */
export async function GET() {
  try {
    return Response.json(await getStorageStats());
  } catch (err) {
    return toErrorResponse(err);
  }
}

/** POST /api/storage/stats -> VACUUM the SQLite file and return the fresh stats. */
export async function POST() {
  try {
    return Response.json(await vacuum());
  } catch (err) {
    return toErrorResponse(err);
  }
}

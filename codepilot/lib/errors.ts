/** Typed error for API routes. `code` is what the client switches on. */
export type ErrorCode =
  | "BAD_REQUEST"
  | "INVALID_MODEL"
  | "RATE_LIMIT"
  | "QUEUE_FULL"
  | "SKILL_NOT_FOUND"
  | "CONFLICT"
  | "NOT_FOUND"
  | "UPSTREAM_ERROR"
  | "TIMEOUT"
  | "CONFIG"
  | "INTERNAL"
  // v2: upload + skill packages
  | "INVALID_ZIP"
  | "INVALID_FRONTMATTER"
  | "DUPLICATE_SKILL"
  | "ZIP_TOO_LARGE"
  | "PATH_TRAVERSAL"
  | "FILE_TOO_LARGE"
  | "UNSUPPORTED_FILE";

export class AppError extends Error {
  status: number;
  code: ErrorCode;
  details?: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, options?: { status?: number; details?: Record<string, unknown>; cause?: unknown }) {
    super(message, { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.status = options?.status ?? statusFor(code);
    this.details = options?.details;
  }
}

function statusFor(code: ErrorCode) {
  switch (code) {
    case "BAD_REQUEST":
    case "SKILL_NOT_FOUND":
    case "INVALID_ZIP":
    case "INVALID_FRONTMATTER":
    case "ZIP_TOO_LARGE":
    case "PATH_TRAVERSAL":
    case "FILE_TOO_LARGE":
    case "UNSUPPORTED_FILE":
      return 400;
    case "INVALID_MODEL":
      return 400;
    case "RATE_LIMIT":
      return 429;
    case "QUEUE_FULL":
      return 503;
    case "TIMEOUT":
      return 504;
    case "CONFLICT":
    case "DUPLICATE_SKILL":
      return 409;
    case "NOT_FOUND":
      return 404;
    case "CONFIG":
      return 500;
    default:
      return 502;
  }
}

export function toErrorResponse(err: unknown) {
  if (err instanceof AppError) {
    return Response.json({ error: err.code, message: err.message, ...err.details }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : "Unexpected server error";
  return Response.json({ error: "INTERNAL", message }, { status: 500 });
}

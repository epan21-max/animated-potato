import { NextResponse, type NextRequest } from "next/server";

/**
 * Security headers for every response (Next.js 16 "proxy", formerly middleware).
 *
 * The CSP allows what the app itself needs: its own scripts (Next inlines the
 * hydration payload), inline styles, same-origin API calls, blob/data images for
 * attachment thumbnails and the sandboxed HTML preview, and fonts bundled with
 * the app. Uploaded files are served from `/api/files/*` with `sandbox` CSP of
 * their own, so they are excluded from `frame-src`/`object-src` here.
 *
 * Runs on the Node.js runtime because the rest of the app does; it only rewrites headers.
 */
export const config = {
  // `_next/hmr` is the dev websocket: wrapping the upgrade request breaks the handshake.
  matcher: ["/((?!_next/static|_next/image|_next/hmr|favicon.ico|fonts/).*)"],
};

const DEV = process.env.NODE_ENV !== "production";

const CSP = [
  "default-src 'self'",
  // 'unsafe-eval' and 'unsafe-inline' are required by Next's own bootstrap (and HMR in development).
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:" + (DEV ? " https://cdn.jsdelivr.net" : ""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:" + (DEV ? " https:" : ""),
  "font-src 'self' data:",
  // Development needs the HMR websocket.
  "connect-src 'self'" + (DEV ? " ws: wss:" : ""),
  "media-src 'self' blob:",
  // The in-app browser frames external sites (sandboxed iframe); workspace previews come from 'self'.
  "frame-src 'self' blob: data: https: http:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

/** Routes that answer with their own strict CSP (sandboxed uploads, previews and skill assets). */
const SELF_CSP_PREFIXES = ["/api/files/", "/api/skills/", "/api/artifacts/", "/api/preview/"];
const SELF_CSP_SUFFIX = "/preview";

export default function proxy(request: NextRequest) {
  if (request.headers.get("upgrade")) return NextResponse.next();
  const response = NextResponse.next({ request });
  const headers = response.headers;
  const path = request.nextUrl.pathname;
  // Workspace previews (/api/preview/...) set their own `sandbox` CSP in the route.
  const routeOwnsCsp = path.startsWith("/api/preview/") || (SELF_CSP_PREFIXES.some((p) => path.startsWith(p)) && (path.startsWith("/api/files/") || path.includes("/assets/") || path.endsWith(SELF_CSP_SUFFIX)));
  if (!routeOwnsCsp) headers.set("Content-Security-Policy", CSP);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "no-referrer");
  // Workspace previews are meant to be framed by the app (isolated by their `sandbox` CSP).
  if (!path.startsWith("/api/preview/")) headers.set("X-Frame-Options", "DENY");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  if (process.env.NODE_ENV === "production") headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  return response;
}

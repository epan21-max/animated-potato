import { db } from "@/lib/db";
import { AppError, toErrorResponse } from "@/lib/errors";
import { bundleWorkspaceHtml } from "@/lib/workspace/bundle";
import { languageForPath, normalizeWorkspacePath } from "@/lib/workspace/files";

export const runtime = "nodejs";

const CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  json: "application/json; charset=utf-8",
  markdown: "text/markdown; charset=utf-8",
  text: "text/plain; charset=utf-8",
  svg: "image/svg+xml",
  xml: "application/xml; charset=utf-8",
  yaml: "text/yaml; charset=utf-8",
};

/**
 * CSP for previewed documents: inline scripts/styles and eval are allowed (generated
 * pages and CDNs need them), everything stays inside the sandbox. `sandbox` without
 * `allow-same-origin` gives the document an opaque origin, so it cannot read the
 * app's cookies, storage or DOM even though it is served from the same host.
 */
export const WORKSPACE_PREVIEW_CSP =
  "sandbox allow-scripts allow-forms allow-popups allow-modals; " +
  "default-src 'self' data: blob: https: 'unsafe-inline' 'unsafe-eval'; " +
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; " +
  "style-src 'self' 'unsafe-inline' https:; " +
  "img-src 'self' data: blob: https: http:; " +
  "font-src 'self' data: https:; " +
  "connect-src 'self' data: https:; " +
  "media-src 'self' data: blob: https:; " +
  "base-uri 'self'; " +
  "form-action 'none'";

/**
 * GET /api/preview/[conversationId]/[...path][?download=1] -> a workspace file.
 * HTML files get same-workspace stylesheets/scripts inlined and a <base> tag so
 * every relative reference resolves inside this route. Served with a sandbox CSP.
 */
export async function GET(_request: Request, { params }: RouteContext<"/api/preview/[conversationId]/[...path]">) {
  try {
    const { conversationId, path } = await params;
    const rel = normalizeWorkspacePath(Array.isArray(path) ? path.join("/") : String(path ?? "index.html"));
    if (!/^[\w.\-/ ]+$/.test(rel)) throw new AppError("BAD_REQUEST", "Invalid path.");
    const file = await db.workspaceFile.findUnique({ where: { conversationId_path: { conversationId, path: rel } } });
    if (!file) throw new AppError("NOT_FOUND", `"${rel}" is not in this workspace.`);
    const download = new URL(_request.url).searchParams.get("download") === "1";
    const language = languageForPath(rel);
    const headers: Record<string, string> = {
      "Content-Type": CONTENT_TYPES[language] ?? "application/octet-stream",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    };
    if (download) {
      headers["Content-Disposition"] = `attachment; filename="${rel.split("/").pop()}"`;
      return new Response(file.content, { headers });
    }
    if (language === "html") {
      const siblings = await db.workspaceFile.findMany({ where: { conversationId, path: { not: rel } }, select: { path: true, content: true } });
      const { doc } = bundleWorkspaceHtml({ html: file.content, htmlPath: rel, baseUrl: `/api/preview/${encodeURIComponent(conversationId)}`, files: siblings });
      headers["Content-Security-Policy"] = WORKSPACE_PREVIEW_CSP;
      return new Response(doc, { headers });
    }
    if (language === "svg" || language === "xml") headers["Content-Security-Policy"] = "sandbox; default-src 'none'; style-src 'unsafe-inline'";
    return new Response(file.content, { headers });
  } catch (err) {
    return toErrorResponse(err);
  }
}

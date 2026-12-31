/**
 * Build the preview document for a workspace HTML file: same-workspace
 * stylesheets and scripts are inlined (both `styles.css` and `/styles.css`
 * references resolve), and a `<base>` tag makes every other relative URL
 * (images, fonts, fetch calls) resolve inside the preview route.
 *
 * The route serves the result with a `sandbox` CSP so the document runs in an
 * opaque origin and can never reach the app's DOM or storage.
 */
export interface BundleInput {
  html: string;
  /** Workspace path of the HTML file, e.g. "index.html" or "pages/about.html". */
  htmlPath: string;
  /** Base URL prefix for remaining relative references (no trailing slash). */
  baseUrl: string;
  files: { path: string; content: string }[];
}

const INLINE_LIMIT = 512 * 1024;

function escapeAttr(s: string) {
  return s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

/** `</script>` inside inlined JS must not close the host element; `<\/` is a valid escape in JS and CSS strings/comments. */
function guardInline(content: string, tag: "style" | "script"): string {
  return content.replace(new RegExp(`<\\/${tag}`, "gi"), (m) => m.replace("</", "<\\/"));
}

/** Resolve `./css/app.css` or `/app.js` relative to the HTML file's folder (root-relative paths resolve from the workspace root). */
export function resolveWorkspaceRef(htmlPath: string, ref: string): string {
  const clean = ref.split("?")[0].split("#")[0];
  if (!clean) return "";
  const isRootRelative = clean.startsWith("/");
  const base = isRootRelative ? [] : htmlPath.split("/").slice(0, -1);
  for (const part of clean.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") base.pop();
    else base.push(part);
  }
  return base.join("/");
}

export function bundleWorkspaceHtml({ html, htmlPath, baseUrl, files }: BundleInput): { doc: string; inlined: string[] } {
  const byPath = new Map(files.map((f) => [f.path, f]));
  const find = (ref: string) => byPath.get(resolveWorkspaceRef(htmlPath, ref));
  const inlined: string[] = [];

  let doc = html.replace(/<link\b[^>]*>/gi, (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet["']?/i.test(tag)) return tag;
    const href = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const file = href ? find(href) : undefined;
    if (!file || file.content.length > INLINE_LIMIT) return tag;
    inlined.push(file.path);
    return `<style data-codepilot-source="${escapeAttr(file.path)}">\n${guardInline(file.content, "style")}\n</style>`;
  });

  doc = doc.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (whole, pre: string, src: string, post: string) => {
    const file = find(src);
    if (!file || file.content.length > INLINE_LIMIT) return whole;
    inlined.push(file.path);
    const attrs = `${pre}${post}`.replace(/\s+$/, "");
    return `<script${attrs} data-codepilot-source="${escapeAttr(file.path)}">\n${guardInline(file.content, "script")}\n</script>`;
  });

  const dir = `${baseUrl}/${htmlPath.split("/").slice(0, -1).join("/")}`.replace(/\/$/, "");
  const base = `<base href="${escapeAttr(dir)}/">`;
  if (/<head[^>]*>/i.test(doc)) doc = doc.replace(/<head[^>]*>/i, (m) => `${m}${base}`);
  else if (/<html[^>]*>/i.test(doc)) doc = doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${base}</head>`);
  else doc = `<!doctype html><html><head>${base}</head><body>${doc}</body></html>`;
  return { doc, inlined };
}

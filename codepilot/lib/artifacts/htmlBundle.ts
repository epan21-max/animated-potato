/**
 * Build a single, sandboxable HTML document from an HTML artifact plus its
 * sibling CSS/JS artifacts, and inject the console bridge the preview panel
 * listens to. Pure string work: runs in the browser (iframe srcdoc) and on the
 * server (/api/artifacts/[id]/preview).
 */

/**
 * CSP for previewed documents. Inline scripts/styles and eval are allowed (most
 * generated pages and CDNs need them); everything is still confined by the iframe
 * sandbox (`allow-scripts` only, no same-origin). `base-uri`/`form-action` are
 * locked down so a page cannot navigate the preview elsewhere.
 */
export const PREVIEW_CSP =
  "default-src 'self' data: blob: https: 'unsafe-inline' 'unsafe-eval'; " +
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; " +
  "style-src 'self' 'unsafe-inline' https:; " +
  "img-src 'self' data: blob: https:; " +
  "font-src 'self' data: https:; " +
  "connect-src 'self' data: https:; " +
  "media-src 'self' data: blob: https:; " +
  "base-uri 'none'; " +
  "form-action 'none'";

export const CONSOLE_BRIDGE = `<script>(function(){
var post=function(level,text){try{parent.postMessage({__cp:"console",level:level,text:String(text)},"*")}catch(e){}};
var fmt=function(args){return Array.prototype.map.call(args,function(a){try{if(typeof a==="string")return a;if(a instanceof Error)return a.name+": "+a.message+(a.stack?"\\n"+a.stack:"");return JSON.stringify(a)}catch(e){return String(a)}}).join(" ")};
["log","info","warn","error","debug"].forEach(function(level){var orig=console[level];console[level]=function(){post(level,fmt(arguments));if(orig)orig.apply(console,arguments)}});
window.onerror=function(msg,src,line,col,err){post("error",(msg||(err&&err.message)||"Script error")+(src?" ("+src+":"+line+(col?":"+col:"")+")":""))};
window.addEventListener("unhandledrejection",function(e){var r=e.reason;post("error","Unhandled promise rejection: "+(r&&(r.stack||r.message)||r||"unknown"))});
window.addEventListener("error",function(e){var t=e.target;if(t&&t!==window&&/^(IMG|LINK|SCRIPT)$/.test(t.tagName))post("warn","Failed to load "+t.tagName.toLowerCase()+": "+(t.src||t.href))},true);
})();</script>`;

export interface BundleFile {
  path: string;
  content: string;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Inline CSS/JS must not close its host element early; `\/` is a harmless escape in both languages. */
function guardInline(content: string, tag: "style" | "script"): string {
  const re = new RegExp(`<\\/${tag}`, "gi");
  return content.replace(re, (m) => m.replace("</", "<\\/"));
}

function baseName(p: string) {
  return p.split("/").pop() ?? p;
}

/** Resolve `./css/app.css` relative to the HTML artifact's own virtual folder. */
function resolveRelative(fromPath: string, ref: string): string {
  if (/^(https?:)?\/\//i.test(ref) || ref.startsWith("data:") || ref.startsWith("#")) return ref;
  const clean = ref.split("?")[0].split("#")[0];
  if (!clean) return ref;
  const dir = fromPath.split("/").slice(0, -1);
  for (const part of clean.split("/")) {
    if (part === "." || part === "") continue;
    if (part === "..") dir.pop();
    else dir.push(part);
  }
  return "/" + dir.join("/");
}

/**
 * Inline sibling files: `<link rel="stylesheet" href="style.css">` becomes a
 * `<style>` tag and `<script src="app.js">` a `<script>` block. Both absolute
 * (`/src/app.js`) and relative (`./app.js`) references are matched.
 */
export function bundleHtml(html: string, files: BundleFile[] = [], htmlPath = "/index.html"): { doc: string; inlined: string[] } {
  const byPath = new Map<string, BundleFile>();
  for (const f of files) byPath.set(f.path.replace(/^\/+/, ""), f);
  const inlined: string[] = [];

  const find = (ref: string): BundleFile | undefined => {
    const resolved = resolveRelative(htmlPath, ref).replace(/^\/+/, "");
    return byPath.get(resolved) ?? byPath.get(baseName(resolved));
  };

  let doc = html.replace(/<link\b[^>]*rel\s*=\s*["']?stylesheet["']?[^>]*>/gi, (tag) => {
    const href = tag.match(/\bhref\s*=\s*["']([^"']+)["']/i)?.[1];
    const file = href ? find(href) : undefined;
    if (!file) return tag;
    inlined.push(file.path);
    return `<style data-codepilot-source="${escapeHtml(file.path)}">\n${guardInline(file.content, "style")}\n</style>`;
  });

  doc = doc.replace(/<script\b([^>]*)\bsrc\s*=\s*["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (_tag, pre: string, src: string, post: string) => {
    const file = find(src);
    if (!file) return _tag;
    inlined.push(file.path);
    const type = (pre + post).match(/\btype\s*=\s*["']([^"']+)["']/i)?.[1];
    if (type && !/^(module|text\/javascript|application\/javascript)$/i.test(type)) return _tag;
    return `<script${type ? ` type="${type}"` : ""} data-codepilot-source="${escapeHtml(file.path)}">\n${guardInline(file.content, "script")}\n</script>`;
  });

  // Also replace bare `./app.js` occurrences inside inline scripts (dynamic imports) with absolute virtual paths.
  doc = doc.replace(/(from\s+|import\s*\()\s*["'](\.{1,2}\/[^"']+)["']/g, (m, lead: string, ref: string) => {
    const file = find(ref);
    return file ? `${lead}"${resolveRelative(htmlPath, ref)}"` : m;
  });

  return { doc: injectHead(doc), inlined };
}

/** Insert the CSP meta tag and the console bridge as the first children of <head>. */
export function injectHead(doc: string): string {
  const payload = `<meta http-equiv="Content-Security-Policy" content="${PREVIEW_CSP}">${CONSOLE_BRIDGE}`;
  if (/<head[^>]*>/i.test(doc)) return doc.replace(/<head[^>]*>/i, (m) => `${m}${payload}`);
  if (/<html[^>]*>/i.test(doc)) return doc.replace(/<html[^>]*>/i, (m) => `${m}<head>${payload}</head>`);
  return `<!doctype html><html><head>${payload}</head><body>${doc}</body></html>`;
}

/** Document used for the "Open in new tab" preview route: same bundle, plus an explicit sandbox CSP header is set by the route. */
export function standalonePreview(html: string, files: BundleFile[] = [], htmlPath = "/index.html"): string {
  return bundleHtml(html, files, htmlPath).doc;
}

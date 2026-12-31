/**
 * Artifact detection: find complete files inside a model reply.
 *
 * Pure functions shared by the server (auto-extract after a stream finishes)
 * and the browser (badge on the code block). A fenced block becomes an artifact
 * when it is long enough AND a file name can be found, in this order:
 *
 *   1. fence info string: ```html title="index.html"  /  ```tsx filename="app.tsx"
 *   2. first line comment:  // src/index.ts, # script.py, an HTML comment with index.html, a CSS block comment with app.css
 *   3. nearest heading before the block:  ### index.html  or  **File:** app.py
 *
 * A file the user explicitly asked for ("buat file index.html", "create file
 * index.html") is extracted even when it is shorter than the line threshold.
 */

export interface MarkdownSegment {
  type: "md" | "code";
  text: string;
  /** Code only: */
  index?: number;
  lang?: string;
  meta?: string;
  code?: string;
  /** Text of the closest heading / bold label before the block. */
  heading?: string;
}

const FENCE_RE = /^([ \t]{0,3})(`{3,}|~{3,})\s*([^\n]*)$/;

/** Split a markdown document into prose and fenced code segments. */
export function splitMarkdown(content: string): MarkdownSegment[] {
  const lines = content.split("\n");
  const segments: MarkdownSegment[] = [];
  let prose: string[] = [];
  let lastHeading = "";
  let codeIndex = 0;
  let i = 0;

  const flushProse = () => {
    if (prose.length) {
      segments.push({ type: "md", text: prose.join("\n") });
      prose = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];
    const match = line.match(FENCE_RE);
    if (!match) {
      const h = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/) ?? line.match(/^\s*\*\*(?:File|Filename|Save as|Path)\s*:?\*\*\s*`?([^`]+)`?\s*$/i);
      if (h) lastHeading = h[1].trim();
      prose.push(line);
      i += 1;
      continue;
    }
    const fence = match[2];
    const meta = match[3].trim();
    const lang = meta.split(/\s+/)[0]?.toLowerCase() ?? "";
    const body: string[] = [];
    i += 1;
    let closed = false;
    while (i < lines.length) {
      const close = lines[i].match(/^\s{0,3}(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fence[0] && close[1].length >= fence.length) {
        closed = true;
        i += 1;
        break;
      }
      body.push(lines[i]);
      i += 1;
    }
    // An unterminated fence while streaming is still a code block (it will keep growing).
    flushProse();
    segments.push({ type: "code", text: "", index: codeIndex++, lang, meta, code: body.join("\n"), heading: lastHeading });
    lastHeading = "";
  }
  flushProse();
  return segments;
}

const FILE_RE = /(?:^|[\s"'`(])([A-Za-z0-9_][\w\-./]*\.[A-Za-z0-9]{1,12})(?=$|[\s"'`):;,])/;

function looksLikeFilename(name: string): boolean {
  if (!name || name.length > 200) return false;
  if (name.startsWith("-") || name.includes("..") || name.startsWith("/")) return false;
  return /^[A-Za-z0-9_][\w\-./]*\.[A-Za-z0-9]{1,12}$/.test(name);
}

function fromMeta(meta: string): string | null {
  const m = meta.match(/\b(?:title|filename|file|name|path)\s*=\s*["']([^"']+)["']/i);
  return m && looksLikeFilename(m[1]) ? m[1] : null;
}

function fromFirstLine(code: string): string | null {
  const first = code.split("\n")[0]?.trim() ?? "";
  const patterns = [
    /^<!--\s*(.+?)\s*-->/,
    /^\/\/\s*(.+?)\s*$/,
    /^#\s*(.+?)\s*$/,
    /^\/\*\s*(.+?)\s*\*\/$/,
    /^--\s*(.+?)\s*$/,
    /^"""\s*(.+?)\s*"""$/,
    /^%+\s*(.+?)\s*$/,
  ];
  for (const p of patterns) {
    const m = first.match(p);
    if (!m) continue;
    let candidate = m[1].trim();
    // Strip decorations such as "File: index.html" or "src/index.ts - entry point".
    candidate = candidate.replace(/^(?:file|filename|path|save as)\s*:?\s*/i, "").trim();
    const bare = candidate.match(/^[^\s]+\.[A-Za-z0-9]{1,12}$/) ? candidate : candidate.match(FILE_RE)?.[1] ?? null;
    if (bare && looksLikeFilename(bare)) return bare;
  }
  return null;
}

function fromHeading(heading: string | undefined): string | null {
  if (!heading) return null;
  const m = heading.match(FILE_RE);
  return m && looksLikeFilename(m[1]) ? m[1] : null;
}

export interface DetectOptions {
  /** Minimum lines for automatic extraction (settings, default 15). */
  minLines?: number;
  /** File names the user asked for explicitly; these skip the line threshold. */
  requested?: string[];
}

export interface DetectedArtifact {
  /** Index of the code segment (matches splitMarkdown). */
  index: number;
  name: string;
  path: string;
  language: string;
  kind: string;
  code: string;
  lines: number;
  explicit: boolean;
}

const LANG_EXT: Record<string, string[]> = {
  typescript: ["ts"], tsx: ["tsx"], javascript: ["js", "mjs", "cjs"], jsx: ["jsx"], python: ["py", "pyi"], go: ["go"], rust: ["rs"], java: ["java"],
  kotlin: ["kt", "kts"], swift: ["swift"], ruby: ["rb"], php: ["php"], csharp: ["cs"], cpp: ["cpp", "cc", "cxx", "hpp"], c: ["c", "h"], html: ["html", "htm"],
  css: ["css"], scss: ["scss"], less: ["less"], json: ["json", "jsonc", "webmanifest"], yaml: ["yaml", "yml"], toml: ["toml"], xml: ["xml", "svg"],
  markdown: ["md", "mdx", "markdown"], bash: ["sh", "bash", "zsh"], sql: ["sql"], lua: ["lua"], dart: ["dart"], dockerfile: ["dockerfile"], text: ["txt"],
};

/** Map a fenced block language to a default extension when the file name is bare (e.g. "App"). */
export function extensionForLang(lang: string): string {
  return LANG_EXT[lang]?.[0] ?? "txt";
}

export function languageForFile(name: string, fallback = "text"): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  for (const [lang, exts] of Object.entries(LANG_EXT)) if (exts.includes(ext)) return lang === "dockerfile" ? "dockerfile" : lang;
  return fallback;
}

export function kindForFile(name: string, language: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "html" || ext === "htm") return "html";
  if (ext === "css" || ext === "scss" || ext === "less") return "css";
  if (ext === "md" || ext === "mdx" || ext === "markdown") return "markdown";
  if (ext === "json" || ext === "jsonc" || ext === "webmanifest") return "json";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext)) return "image";
  if (["ts", "tsx", "js", "jsx", "mjs", "cjs", "py", "go", "rs", "java", "kt", "swift", "rb", "php", "cs", "cpp", "c", "h", "sh", "sql", "lua", "dart"].includes(ext) || language !== "text") return "code";
  return "other";
}

/** "/src/index.ts", "src\\index.ts", "./a/b.txt" -> "/src/index.ts" */
export function normalizeVirtualPath(name: string): string {
  const clean = name.split("\\").join("/").replace(/^\.\//, "").replace(/\/{2,}/g, "/");
  return clean.startsWith("/") ? clean : `/${clean}`;
}

const REQUEST_RE = /\b(?:buat|buatkan|create|generate|write|save(?:\s+as)?|add|make|tulis)\s+(?:a\s+|me\s+)?(?:new\s+)?file\s+(?:called\s+|named\s+)?[`"']?([\w\-./]+\.[A-Za-z0-9]{1,12})[`"']?/gi;

/** File names the user explicitly asked for in a message ("buat file index.html", "create file app.py"). */
export function requestedFilenames(userText: string): string[] {
  const out = new Set<string>();
  for (const m of userText.matchAll(REQUEST_RE)) out.add(m[1]);
  return [...out];
}

export function filenameForSegment(seg: MarkdownSegment): string | null {
  if (seg.type !== "code") return null;
  return fromMeta(seg.meta ?? "") ?? fromFirstLine(seg.code ?? "") ?? fromHeading(seg.heading);
}

/** Detect artifacts in a complete (or streaming) assistant message. */
export function detectArtifacts(content: string, { minLines = 15, requested = [] }: DetectOptions = {}): DetectedArtifact[] {
  const segments = splitMarkdown(content);
  const wanted = new Set(requested.map((r) => r.split("/").pop()?.toLowerCase()).filter(Boolean));
  const out: DetectedArtifact[] = [];
  for (const seg of segments) {
    if (seg.type !== "code") continue;
    const code = seg.code ?? "";
    const lines = code.split("\n").length;
    const name = filenameForSegment(seg);
    if (!name) continue;
    const explicit = wanted.has(name.split("/").pop()?.toLowerCase() ?? "");
    if (lines < minLines && !explicit) continue;
    if (!code.trim()) continue;
    const language = languageForFile(name, seg.lang || "text");
    out.push({ index: seg.index!, name: name.split("/").pop()!, path: normalizeVirtualPath(name), language, kind: kindForFile(name, language), code, lines, explicit });
  }
  return out;
}

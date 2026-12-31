"use client";

import { memo, useEffect, useRef, useState } from "react";
import { Check, Copy, FileCode2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

type LangParam = Parameters<Highlighter["codeToTokensBase"]>[1]["lang"];

/**
 * Shiki-backed code block with a dual theme: the light color is inline, the dark one
 * travels in a `--shiki-dark` variable that globals.css switches on (see `.dark` rules).
 * Shiki is bundled lazily and highlight results are cached. Highlighting starts only
 * when the block scrolls into view (IntersectionObserver), so a long reply with many
 * blocks does not highlight all of them at once.
 */
type Highlighter = Awaited<ReturnType<typeof import("shiki").createHighlighter>>;
interface Token {
  content: string;
  color?: string;
  dark?: string;
}

let highlighterPromise: Promise<Highlighter> | null = null;
const cache = new Map<string, Token[][]>();

const LANGS = [
  "typescript", "tsx", "javascript", "jsx", "python", "go", "rust", "java", "kotlin", "swift",
  "bash", "shell", "sql", "json", "css", "html", "yaml", "toml", "markdown", "c", "cpp", "csharp",
  "ruby", "php", "dart", "lua", "dockerfile", "diff",
];

function getHighlighter() {
  if (!highlighterPromise) {
    highlighterPromise = import("shiki").then((mod) => mod.createHighlighter({ themes: ["github-light", "github-dark"], langs: LANGS }));
  }
  return highlighterPromise;
}

const ALIASES: Record<string, string> = { "c++": "cpp", "c#": "csharp", sh: "bash", zsh: "bash", yml: "yaml", md: "markdown", js: "javascript", mjs: "javascript", ts: "typescript", py: "python", rs: "rust", cs: "csharp", golang: "go", rb: "ruby", cjs: "javascript" };

export function normalizeLang(lang: string) {
  const lower = lang.toLowerCase().trim();
  return ALIASES[lower] ?? lower;
}

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function tokensToHtml(lines: Token[][]) {
  return lines
    .map((line) => `<span class="line">${line.map((t) => (t.color ? `<span style="color:${t.color};--shiki-dark:${t.dark ?? t.color}">${escapeHtml(t.content)}</span>` : escapeHtml(t.content))).join("")}</span>`)
    .join("\n");
}

async function highlight(code: string, lang: string): Promise<Token[][]> {
  const key = `${lang}\u0000${code}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const highlighter = await getHighlighter();
  const language = highlighter.getLoadedLanguages().includes(lang) ? lang : "text";
  const langParam = language as LangParam;
  const light = highlighter.codeToTokensBase(code, { lang: langParam, theme: "github-light" });
  const dark = highlighter.codeToTokensBase(code, { lang: langParam, theme: "github-dark" });
  const merged = light.map((line, i) => line.map((token, j) => ({ content: token.content, color: token.color, dark: dark[i]?.[j]?.color })));
  if (cache.size > 300) cache.clear();
  cache.set(key, merged);
  return merged;
}

interface Props {
  code: string;
  language: string;
  /** Short file name shown in the header (e.g. from the fence info string). */
  filename?: string | null;
  /** Set when this block was saved to the artifacts panel. */
  artifact?: { path: string; name: string } | null;
  onOpenArtifact?: () => void;
  /** Highlight immediately (used while streaming the last block so it never looks unfinished). */
  eager?: boolean;
}

export const CodeBlock = memo(function CodeBlock({ code, language, filename, artifact, onOpenArtifact, eager }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager ?? false);
  const [html, setHtml] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const lang = normalizeLang(language) || "text";
  const label = filename ?? (lang === "text" ? "text" : lang);

  useEffect(() => {
    if (visible || eager) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visible, eager]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    highlight(code, lang)
      .then((tokens) => alive && setHtml(tokensToHtml(tokens)))
      .catch(() => alive && setHtml(escapeHtml(code)));
    return () => {
      alive = false;
    };
  }, [code, lang, visible]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard not available */
    }
  };

  return (
    <div ref={ref} className="my-3 overflow-hidden rounded-[8px] border border-line bg-surface-subtle">
      <div className="flex items-center justify-between gap-2 border-b border-line bg-surface px-3 py-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-[12px] text-ink-muted">{label}</span>
          {artifact && (
            <button
              type="button"
              onClick={onOpenArtifact}
              className="inline-flex max-w-[220px] items-center gap-1 rounded-[4px] border border-accent/30 bg-accent-soft px-1.5 py-px font-mono text-[11px] text-accent transition-colors hover:border-accent"
              title="Open in the artifacts panel"
            >
              <FileCode2 className="h-3 w-3" strokeWidth={1.5} />
              <span className="truncate">artifacts{artifact.path}</span>
            </button>
          )}
        </span>
        <Button variant="ghost" size="icon-sm" onClick={copy} aria-label={copied ? "Copied" : "Copy code"} className="text-ink-muted hover:text-ink">
          {copied ? <Check className="h-3.5 w-3.5 text-success" strokeWidth={1.5} /> : <Copy className="h-3.5 w-3.5" strokeWidth={1.5} />}
        </Button>
      </div>
      <pre className={cn("shiki m-0 overflow-x-auto px-4 py-3 font-mono text-[13px] leading-[1.6] text-ink", !visible && "min-h-[1em]")} style={{ backgroundColor: "var(--bg-subtle)" }}>
        {/* Shiki output is built from escaped token text, never from raw model HTML. */}
        <code dangerouslySetInnerHTML={{ __html: html ?? escapeHtml(code) }} />
      </pre>
    </div>
  );
});

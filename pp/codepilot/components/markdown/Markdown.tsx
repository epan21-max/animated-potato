"use client";

import { memo, useMemo } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { CodeBlock } from "./CodeBlock";
import { filenameForSegment, splitMarkdown, type MarkdownSegment } from "@/lib/artifacts/detector";

interface Props {
  content: string;
  streaming?: boolean;
  /** Artifacts already saved from this message, keyed by code-block index. */
  artifactsByIndex?: Record<number, { path: string; name: string }>;
  onOpenArtifact?: (path: string) => void;
}

/**
 * Render model output. The document is split into prose and fenced blocks first so
 * each code block knows its index (for the artifact badge) and can highlight lazily.
 * Prose goes through react-markdown; code through Shiki.
 */
export const Markdown = memo(function Markdown({ content, streaming, artifactsByIndex, onOpenArtifact }: Props) {
  const segments = useMemo(() => splitMarkdown(content), [content]);
  const lastCodeIndex = useMemo(() => segments.reduce((acc, s, i) => (s.type === "code" ? i : acc), -1), [segments]);

  return (
    <div className={streaming ? "markdown-body streaming-cursor" : "markdown-body"}>
      {segments.map((seg, i) => {
        if (seg.type === "md") {
          if (!seg.text.trim()) return null;
          return (
            <ReactMarkdown
              // Keyed by position so re-renders stay cheap while streaming the last block.
              key={`md-${i}`}
              remarkPlugins={[remarkGfm]}
              components={{
                pre({ children }) {
                  return <pre>{children}</pre>;
                },
                a({ href, children }) {
                  return (
                    <a href={href} target="_blank" rel="noopener noreferrer">
                      {children}
                    </a>
                  );
                },
                table({ children }) {
                  return (
                    <div className="overflow-x-auto">
                      <table>{children}</table>
                    </div>
                  );
                },
              }}
            >
              {seg.text}
            </ReactMarkdown>
          );
        }
        const code = seg.code ?? "";
        const artifact = artifactsByIndex?.[seg.index ?? -1] ?? null;
        return (
          <div className="not-prose" key={`code-${seg.index}`}>
            <CodeBlock
              code={code.replace(/\n$/, "")}
              language={seg.lang ?? ""}
              filename={filenameForSegment(seg)}
              artifact={artifact}
              onOpenArtifact={artifact ? () => onOpenArtifact?.(artifact.path) : undefined}
              eager={streaming && i === lastCodeIndex}
            />
          </div>
        );
      })}
    </div>
  );
});

/** Pre-compute which code blocks of a message map to saved artifacts (same index space as splitMarkdown). */
export function artifactIndexMap(content: string, artifacts: { path: string; name: string }[] | undefined, minLines = 15): Record<number, { path: string; name: string }> {
  const out: Record<number, { path: string; name: string }> = {};
  if (!artifacts?.length) return out;
  const segments: MarkdownSegment[] = splitMarkdown(content);
  let codeIndex = -1;
  for (const seg of segments) {
    if (seg.type !== "code") continue;
    codeIndex += 1;
    const name = filenameForSegment(seg);
    if (!name) continue;
    const path = name.startsWith("/") ? name : `/${name}`;
    const hit = artifacts.find((a) => a.path === path || a.name === name.split("/").pop());
    if (hit) out[codeIndex] = hit;
  }
  return out;
}

export function PlainText({ content }: { content: string }) {
  const text = useMemo(() => content.replace(/```[\s\S]*?```/g, " code ").replace(/[*_#>`~]/g, ""), [content]);
  return <>{text}</>;
}

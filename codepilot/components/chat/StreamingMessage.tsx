"use client";

import { Markdown } from "@/components/markdown/Markdown";

interface Props {
  content: string;
  artifactsByIndex?: Record<number, { path: string; name: string }>;
  onOpenArtifact?: (path: string) => void;
}

/**
 * The assistant reply while it streams. `aria-live="polite"` lets screen readers
 * follow the text; the markdown renderer only re-highlights the last code block.
 */
export function StreamingMessage({ content, artifactsByIndex, onOpenArtifact }: Props) {
  return (
    <div aria-live="polite" aria-busy="true">
      <Markdown content={content} streaming artifactsByIndex={artifactsByIndex} onOpenArtifact={onOpenArtifact} />
    </div>
  );
}

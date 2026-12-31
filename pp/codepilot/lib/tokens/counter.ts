/**
 * Token estimation with the cl100k_base BPE ranks (the `js-tiktoken` encoder: the
 * same ranks as tiktoken, pure JavaScript, no WASM loader). Counts are estimates
 * because the router does not expose per-model tokenizers; when the router returns
 * a `usage` object that value is stored instead.
 *
 * Works on the server and in the browser (the Context tab shows live estimates).
 */
import { Tiktoken } from "js-tiktoken/lite";
import cl100k_base from "js-tiktoken/ranks/cl100k_base";

let encoder: Tiktoken | null = null;

function getEncoder(): Tiktoken {
  if (!encoder) encoder = new Tiktoken(cl100k_base);
  return encoder;
}

/** Above this many characters the per-token pass is skipped in favour of a chars/4 estimate. */
const EXACT_LIMIT = 400_000;

export function countTokens(text: string): number {
  if (!text) return 0;
  if (text.length > EXACT_LIMIT) return Math.ceil(text.length / 4);
  try {
    // allowedSpecial=[] / disallowedSpecial=[] -> literal "<|endoftext|>" is encoded as plain text, never thrown.
    return getEncoder().encode(text, [], []).length;
  } catch {
    return Math.ceil(text.length / 4);
  }
}

/** Rough token count for multimodal content parts (text counted exactly, images cost ~800 tokens). */
export function countPartsTokens(parts: unknown): number {
  if (typeof parts === "string") return countTokens(parts);
  if (!Array.isArray(parts)) return 0;
  let total = 0;
  for (const part of parts) {
    if (part && typeof part === "object" && "type" in part) {
      const p = part as { type: string; text?: string };
      if (p.type === "text" && typeof p.text === "string") total += countTokens(p.text);
      else if (p.type === "image_url") total += 800;
    }
  }
  return total;
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1_000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

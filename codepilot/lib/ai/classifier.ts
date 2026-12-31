import { createHash } from "node:crypto";
import { AppError } from "@/lib/errors";
import { completeJson, toAppError, withRetry, withTimeout } from "./client";
import { withSlot } from "./queue";
import { getServerRateLimiter } from "./rateLimiter";
import { CLASSIFIER_FALLBACK_MODEL, CLASSIFIER_MODEL, isAvailableModel } from "./models";
import { debugLog } from "./debug";

export const CONFIDENCE_THRESHOLD = 0.7;
const CACHE_TTL_MS = 60_000;

export interface ClassifierSkill {
  name: string;
  displayName: string;
  description: string;
  triggers: string[];
}

export interface ClassifyResult {
  skillIds: string[];
  confidence: number;
  source: "llm" | "heuristic" | "none";
}

const cache = new Map<string, { expires: number; result: ClassifyResult }>();

export function clearClassifierCache() {
  cache.clear();
}

/** Keyword fallback: a trigger phrase found in the message counts as a match. Longer phrases win. */
export function heuristicMatch(message: string, skills: ClassifierSkill[]): { name: string; confidence: number }[] {
  const text = message.toLowerCase();
  const out: { name: string; confidence: number }[] = [];
  for (const skill of skills) {
    const hits = skill.triggers.filter((t) => {
      const phrase = t.toLowerCase().trim();
      if (!phrase) return false;
      return phrase.includes(" ") ? text.includes(phrase) : new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(text);
    });
    if (hits.length > 0) {
      const longest = Math.max(...hits.map((h) => h.length));
      const confidence = Math.min(0.95, 0.7 + 0.05 * (hits.length - 1) + (longest >= 12 ? 0.1 : 0));
      out.push({ name: skill.name, confidence });
    }
  }
  return out.sort((a, b) => b.confidence - a.confidence);
}

function buildPrompt(message: string, skills: ClassifierSkill[]) {
  const catalogue = skills.map((s) => ({ name: s.name, displayName: s.displayName, description: s.description, triggers: s.triggers }));
  return [
    {
      role: "system" as const,
      content:
        "You classify developer messages for a coding assistant. Decide which of the available skills, if any, are relevant to the message. " +
        "Return only JSON in the form {\"skillIds\": [\"skill-name\"], \"confidence\": 0.0}. confidence is between 0.0 and 1.0. " +
        "Return an empty skillIds array when the message is a general question or when no skill clearly applies. Never invent skill names.",
    },
    {
      role: "user" as const,
      content: `Available skills: ${JSON.stringify(catalogue)}\nMessage: ${message}\nReturn JSON: { "skillIds": ["..."], "confidence": 0.0-1.0 }`,
    },
  ];
}

/**
 * Decide which skills should be auto-invoked for a message.
 * 1. In-memory cache (60s) keyed by message + catalogue.
 * 2. ryna/mistral-5-nano via the router (queued, rate limited, retried on 429).
 * 3. Keyword heuristic when the router cannot answer.
 */
export async function classifyMessage(message: string, skills: ClassifierSkill[], opts: { signal?: AbortSignal; threshold?: number; model?: string } = {}): Promise<ClassifyResult> {
  const model = opts.model && isAvailableModel(opts.model) ? opts.model : CLASSIFIER_MODEL;
  if (skills.length === 0) return { skillIds: [], confidence: 0, source: "none" };
  if (!message.trim()) return { skillIds: [], confidence: 0, source: "none" };
  const threshold = typeof opts.threshold === "number" && opts.threshold >= 0.5 && opts.threshold <= 0.9 ? opts.threshold : CONFIDENCE_THRESHOLD;

  const key = createHash("sha1").update(message + "\n" + skills.map((s) => s.name).join(",")).digest("hex");
  const cached = cache.get(key);
  if (cached && cached.expires > Date.now()) return cached.result;

  const heuristic = (): ClassifyResult => {
    const matches = heuristicMatch(message, skills);
    const top = matches[0];
    if (!top) return { skillIds: [], confidence: 0, source: "heuristic" };
    return { skillIds: [top.name], confidence: top.confidence, source: "heuristic" };
  };

  let result: ClassifyResult;
  try {
    if (!getServerRateLimiter().tryAcquire()) throw new AppError("RATE_LIMIT", "Rate limit reached, skipping classifier.");
    const deadline = withTimeout(opts.signal);
    const signal = deadline.signal;
    const raw = await withSlot(
      () =>
        withRetry(async () => {
          try {
            return await completeJson<{ skillIds?: unknown; confidence?: unknown }>({ model, messages: buildPrompt(message, skills), signal });
          } catch (err) {
            // Free-tier model as a fallback when the primary classifier is unavailable.
            if (err instanceof AppError && err.code === "UPSTREAM_ERROR" && err.status !== 429) {
              return completeJson<{ skillIds?: unknown; confidence?: unknown }>({ model: CLASSIFIER_FALLBACK_MODEL, messages: buildPrompt(message, skills), signal });
            }
            throw err;
          }
        }, { signal }),
      15_000,
    );
    const valid = new Set(skills.map((s) => s.name));
    const ids = Array.isArray(raw.skillIds) ? raw.skillIds.filter((id): id is string => typeof id === "string" && valid.has(id)) : [];
    const confidence = typeof raw.confidence === "number" && Number.isFinite(raw.confidence) ? Math.max(0, Math.min(1, raw.confidence)) : 0;
    result = confidence >= threshold && ids.length > 0 ? { skillIds: ids, confidence, source: "llm" } : { skillIds: [], confidence, source: "llm" };
    debugLog("classifier", "llm classification", { ids: result.skillIds, confidence });
  } catch (err) {
    debugLog("classifier", "falling back to heuristic", { reason: toAppError(err).message });
    result = heuristic();
  }

  cache.set(key, { expires: Date.now() + CACHE_TTL_MS, result });
  if (cache.size > 500) {
    const oldest = cache.keys().next();
    if (!oldest.done) cache.delete(oldest.value);
  }
  return result;
}

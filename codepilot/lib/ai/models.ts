/**
 * Hard-coded model catalogue for the ikemm router.
 *
 * The router exposes exactly these 42 models. `AVAILABLE_MODELS` is the single
 * source of truth: the model selector renders from it and `/api/chat` rejects
 * anything that is not on the list (400 INVALID_MODEL) before touching the router.
 */
export const AVAILABLE_MODELS = [
  "ryna/deepseek-v4-1-flash-1214-uncensored",
  "ryna/glm-5-3-flash-uncencored",
  "ryna/deepseek-v4.1-flash-1017",
  "ryna/deepseek-v4.1-flash-1017-uncensored",
  "ryna/gpt-6-luna",
  "ryna/mistral-5-flash",
  "ryna/mistral-5-nano",
  "ryna/mistral-large-4",
  "ryna/muse-ember-1.1",
  "ryna/particle-1",
  "ryna/subq-savant-1.4",
  "ryna/subq-savant-1.4-uncensored",
  "ryna/subq-savant-1.5",
  "ryna/deepseek-v4-flash",
  "ryna/deepseek-v4-flash-uncensored",
  "ryna/deepseek-v4-pro",
  "ryna/deepseek-v4.1-flash",
  "ryna/deepseek-v4.1-flash-uncensored",
  "ryna/ergo-1.0",
  "ryna/ernie-5.5-flash-preview",
  "ryna/gemini-3.7-flash",
  "ryna/glm-5.3-flash",
  "ryna/glm-5.3-flash-uncensored",
  "ryna/grok-4.5",
  "ryna/hy4",
  "ryna/hy4-flash",
  "ryna/kimi-k2.7-code",
  "ryna/ling-3.2-flash",
  "ryna/mimo-v2.6-flash",
  "ryna/mimo-v2.6-flash-uncensored",
  "ryna/mimo-v2.6-pro",
  "ryna/minimax-m3.1-flash",
  "ryna/muse-spark-1.3",
  "ryna/nemotron-3.5-superVL",
  "ryna/nemotron-3.5-superVL-uncensored",
  "ryna/qwen-4-max",
  "ryna/qwen3.8-27b",
  "ryna/qwen3.8-27b-uncensored",
  "ryna/qwen3.8-flash",
  "ryna/solar-pro4",
  "ryna/solar-pro4-uncensored",
  "ryna/deepseek-v4.1-flash-1214-free",
] as const;

export type ModelId = (typeof AVAILABLE_MODELS)[number];

export type ModelCategory = "code" | "fast" | "reasoning" | "free" | "general";

export interface ModelMeta {
  id: ModelId;
  label: string;
  category: ModelCategory;
  free: boolean;
  uncensored: boolean;
  badges: string[];
  /** Accepts `image_url` content parts (spec 2.4). Unknown models default to false. */
  supportsVision: boolean;
  /** Accepts OpenAI function calling (`tools`). Unknown models default to false. */
  supportsTools: boolean;
  /** Rough prompt budget used by the context indicator (default 128k). */
  contextWindow: number;
}

export const CATEGORY_LABELS: Record<ModelCategory, string> = {
  code: "Code",
  fast: "Fast",
  reasoning: "Reasoning",
  free: "Free",
  general: "General",
};

export const CATEGORY_ORDER: ModelCategory[] = ["code", "fast", "reasoning", "free", "general"];

/** Recommended defaults per use case (see README). */
export const RECOMMENDED_MODELS = {
  defaultChat: "ryna/qwen3.8-flash",
  codeGeneration: ["ryna/kimi-k2.7-code", "ryna/deepseek-v4-pro"],
  classifier: ["ryna/mistral-5-nano", "ryna/deepseek-v4.1-flash-1214-free"],
  reasoning: ["ryna/grok-4.5", "ryna/gemini-3.7-flash"],
  freeFallback: "ryna/deepseek-v4.1-flash-1214-free",
} as const;

export const DEFAULT_MODEL: ModelId = "ryna/qwen3.8-flash";
export const CLASSIFIER_MODEL: ModelId = "ryna/mistral-5-nano";
export const CLASSIFIER_FALLBACK_MODEL: ModelId = "ryna/deepseek-v4.1-flash-1214-free";

const CODE_MODELS = new Set<string>(["ryna/kimi-k2.7-code", "ryna/deepseek-v4-pro", "ryna/qwen-4-max"]);
const FAST_MODELS = new Set<string>(["ryna/qwen3.8-flash", "ryna/mistral-5-nano", "ryna/hy4-flash"]);
const REASONING_MODELS = new Set<string>(["ryna/grok-4.5", "ryna/gemini-3.7-flash", "ryna/solar-pro4"]);

/**
 * Capabilities are declared per model because the router does not publish them.
 * Anything not listed is treated as text-only (the UI warns before sending images
 * to such a model and falls back to heuristic artifact detection without tools).
 */
const VISION_MODELS = new Set<string>(["ryna/gpt-6-luna", "ryna/gemini-3.7-flash", "ryna/grok-4.5", "ryna/nemotron-3.5-superVL", "ryna/muse-spark-1.3"]);
const TOOL_MODELS = new Set<string>([
  "ryna/gpt-6-luna", "ryna/gemini-3.7-flash", "ryna/grok-4.5", "ryna/kimi-k2.7-code", "ryna/deepseek-v4-pro", "ryna/deepseek-v4.1-flash",
  "ryna/deepseek-v4.1-flash-1017", "ryna/qwen3.8-27b", "ryna/qwen-4-max", "ryna/glm-5.3-flash", "ryna/glm-5-3-flash", "ryna/mistral-large-4",
  "ryna/nemotron-3.5-superVL", "ryna/muse-spark-1.3", "ryna/subq-savant-1.5", "ryna/solar-pro4", "ryna/minimax-m3.1-flash", "ryna/mimo-v2.6-pro", "ryna/hy4",
]);
const SMALL_CONTEXT_MODELS = new Set<string>(["ryna/mistral-5-nano", "ryna/mimo-v2.6-flash", "ryna/hy4-flash", "ryna/particle-1", "ryna/ling-3.2-flash"]);
export const DEFAULT_CONTEXT_WINDOW = 128_000;

/** Models the vision warning can switch to. */
export const VISION_FALLBACK_MODEL: ModelId = "ryna/gemini-3.7-flash";

export function modelSupportsVision(id: string): boolean {
  return VISION_MODELS.has(id);
}

export function modelSupportsTools(id: string): boolean {
  return TOOL_MODELS.has(id);
}

function categorize(id: string): ModelCategory {
  if (id.endsWith("-free")) return "free";
  if (CODE_MODELS.has(id)) return "code";
  if (FAST_MODELS.has(id)) return "fast";
  if (REASONING_MODELS.has(id)) return "reasoning";
  // Everything else is bucketed by name so all 42 models still land in a group.
  if (/(flash|nano)/.test(id)) return "fast";
  if (/(code)/.test(id)) return "code";
  if (/(pro|large|max|savant|superVL|grok)/.test(id)) return "reasoning";
  return "general";
}

function buildMeta(id: ModelId): ModelMeta {
  const free = id.endsWith("-free");
  const uncensored = id.endsWith("-uncensored") || id.endsWith("-uncencored");
  const supportsVision = VISION_MODELS.has(id);
  const supportsTools = TOOL_MODELS.has(id);
  const badges: string[] = [];
  if (free) badges.push("Free");
  if (uncensored) badges.push("Uncensored");
  if (id === DEFAULT_MODEL) badges.push("Default");
  if (id === CLASSIFIER_MODEL) badges.push("Classifier");
  if (supportsVision) badges.push("Vision");
  if (supportsTools) badges.push("Tools");
  return {
    id,
    label: id.replace(/^ryna\//, ""),
    category: categorize(id),
    free,
    uncensored,
    badges,
    supportsVision,
    supportsTools,
    contextWindow: SMALL_CONTEXT_MODELS.has(id) ? 32_000 : DEFAULT_CONTEXT_WINDOW,
  };
}

export const MODEL_META: ModelMeta[] = AVAILABLE_MODELS.map(buildMeta);

export const MODEL_MAP: Record<string, ModelMeta> = Object.fromEntries(MODEL_META.map((m) => [m.id, m]));

export function isAvailableModel(id: unknown): id is ModelId {
  return typeof id === "string" && (AVAILABLE_MODELS as readonly string[]).includes(id);
}

export function getModelMeta(id: string): ModelMeta | undefined {
  return MODEL_MAP[id];
}

export function modelsByCategory(): { category: ModelCategory; label: string; models: ModelMeta[] }[] {
  return CATEGORY_ORDER.map((category) => ({
    category,
    label: CATEGORY_LABELS[category],
    models: MODEL_META.filter((m) => m.category === category),
  })).filter((g) => g.models.length > 0);
}

export function searchModels(query: string): ModelMeta[] {
  const q = query.trim().toLowerCase();
  if (!q) return MODEL_META;
  return MODEL_META.filter((m) => m.id.toLowerCase().includes(q) || m.category.includes(q));
}

export const MODEL_COUNT = AVAILABLE_MODELS.length;

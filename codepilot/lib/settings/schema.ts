/**
 * Settings schema shared by the server (SQLite, authoritative for server-scoped
 * sections) and the browser (localStorage via Zustand persist). Pure data + zod:
 * no Node.js imports so it can be bundled into the client.
 */
import { z } from "zod";
import { AVAILABLE_MODELS, CLASSIFIER_MODEL, DEFAULT_MODEL } from "@/lib/ai/models";

export const ACCENT_PRESETS = [
  { id: "terracotta", value: "#c15f3c", label: "Terracotta" },
  { id: "blue", value: "#3b6ea8", label: "Blue" },
  { id: "green", value: "#3f7d5a", label: "Green" },
  { id: "purple", value: "#7a5bb5", label: "Purple" },
  { id: "amber", value: "#b8860b", label: "Amber" },
  { id: "rose", value: "#b84a6e", label: "Rose" },
  { id: "slate", value: "#5b6b7a", label: "Slate" },
] as const;

export const CODE_FONTS = [
  { id: "jetbrains-mono", label: "JetBrains Mono", stack: '"JetBrains Mono", var(--font-jetbrains-mono), ui-monospace, monospace' },
  { id: "fira-code", label: "Fira Code", stack: '"Fira Code", ui-monospace, SFMono-Regular, monospace' },
  { id: "source-code-pro", label: "Source Code Pro", stack: '"Source Code Pro", ui-monospace, SFMono-Regular, monospace' },
  { id: "sf-mono", label: "SF Mono", stack: '"SF Mono", SFMono-Regular, ui-monospace, Menlo, monospace' },
] as const;

export type CodeFontId = (typeof CODE_FONTS)[number]["id"];

export const MODEL_IDS = AVAILABLE_MODELS as unknown as [string, ...string[]];

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex colour.");

export const SettingsSchema = z.object({
  appearance: z.object({
    theme: z.enum(["light", "dark", "system"]),
    fontSize: z.number().min(12).max(18),
    accentColor: hexColor,
    codeFont: z.enum(["jetbrains-mono", "fira-code", "source-code-pro", "sf-mono"]),
    density: z.enum(["comfortable", "compact"]),
    sidebarWidth: z.union([z.literal(240), z.literal(260), z.literal(300)]),
    chatMaxWidth: z.union([z.literal(720), z.literal(768), z.literal(840)]),
    showTimestamps: z.boolean(),
    showTokenCount: z.boolean(),
    reduceMotion: z.boolean(),
    customCss: z.string().max(50_000),
    previewTheme: z.enum(["light", "dark"]),
  }),
  capabilities: z.object({
    skillAutoInvoke: z.boolean(),
    skillAutoInvokeThreshold: z.number().min(0.5).max(0.9),
    maxSkillsPerMessage: z.number().int().min(1).max(8),
    agentModeDefault: z.boolean(),
    browserTool: z.boolean(),
    browserAllowedDomains: z.array(z.string().max(253)).max(200),
    browserBlockedDomains: z.array(z.string().max(253)).max(200),
    allowLocalhost: z.boolean(),
    codeExecution: z.boolean(),
    codeExecutionTimeout: z.number().min(1).max(10),
    fileWorkspace: z.boolean(),
    maxFilesPerProject: z.number().int().min(5).max(500),
    maxFileSizeKb: z.number().int().min(10).max(2048),
    webFetch: z.boolean(),
    webFetchTimeout: z.number().int().min(3).max(60),
    vision: z.boolean(),
    reasoningDisplay: z.boolean(),
    streamingSpeed: z.enum(["normal", "fast"]),
    autoDetectArtifacts: z.boolean(),
    artifactMinLines: z.number().int().min(5).max(200),
  }),
  notifications: z.object({
    toast: z.boolean(),
    sound: z.boolean(),
    volume: z.number().min(0).max(1),
    desktop: z.boolean(),
    agentCompletion: z.boolean(),
    errors: z.boolean(),
    rateLimitWarning: z.boolean(),
    longResponse: z.boolean(),
    doNotDisturb: z.boolean(),
    dndStart: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM."),
    dndEnd: z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM."),
    position: z.enum(["top-right", "top-center", "bottom-right"]),
  }),
  privacy: z.object({
    retentionDays: z.number().int().min(0).max(3650),
    analytics: z.boolean(),
    crashReports: z.boolean(),
    apiKeyVisibility: z.boolean(),
    logLevel: z.enum(["error", "warn", "info", "debug"]),
    storeToolResults: z.boolean(),
    autoDeleteTrace: z.boolean(),
  }),
  modelDefaults: z.object({
    chatModel: z.enum(MODEL_IDS),
    agentModel: z.enum(MODEL_IDS),
    classifierModel: z.enum(MODEL_IDS),
    fallbackChain: z.array(z.enum(MODEL_IDS)).max(10),
    temperature: z.number().min(0).max(2),
    maxTokens: z.number().int().min(256).max(32_768),
    topP: z.number().min(0.1).max(1),
    frequencyPenalty: z.number().min(-2).max(2),
    presencePenalty: z.number().min(-2).max(2),
    systemPromptOverride: z.string().max(20_000),
    conversationModelLock: z.boolean(),
    contextWarnPercent: z.number().int().min(50).max(100),
    autoSummarize: z.boolean(),
  }),
  agent: z.object({
    maxSteps: z.number().int().min(1).max(25),
    toolPermissions: z.record(z.string(), z.enum(["allow", "ask", "block"])),
    autoApproveReadOnly: z.boolean(),
    tokenBudget: z.number().int().min(0).max(200_000),
    autoOpenPreview: z.boolean(),
  }),
  advanced: z.object({
    verboseLogging: z.boolean(),
    experimental: z.object({
      showTrace: z.boolean(),
      confirmOnNavigate: z.boolean(),
      multiToolRound: z.boolean(),
    }),
  }),
});

export type Settings = z.infer<typeof SettingsSchema>;
export type SettingsSection = keyof Settings;

/** Sections the server owns (agent loop, chat route and retention read them). UI sections stay in the browser. */
export const SERVER_SECTIONS: SettingsSection[] = ["capabilities", "privacy", "modelDefaults", "agent"];
export const CLIENT_SECTIONS: SettingsSection[] = ["appearance", "notifications", "advanced"];
export const ALL_SECTIONS: SettingsSection[] = [...CLIENT_SECTIONS, ...SERVER_SECTIONS];

export const DEFAULT_SETTINGS: Settings = {
  appearance: {
    theme: "system",
    fontSize: 15,
    accentColor: "#c15f3c",
    codeFont: "jetbrains-mono",
    density: "comfortable",
    sidebarWidth: 260,
    chatMaxWidth: 768,
    showTimestamps: false,
    showTokenCount: true,
    reduceMotion: false,
    customCss: "",
    previewTheme: "light",
  },
  capabilities: {
    skillAutoInvoke: true,
    skillAutoInvokeThreshold: 0.7,
    maxSkillsPerMessage: 3,
    agentModeDefault: false,
    browserTool: true,
    browserAllowedDomains: [],
    browserBlockedDomains: [],
    allowLocalhost: false,
    codeExecution: false,
    codeExecutionTimeout: 3,
    fileWorkspace: true,
    maxFilesPerProject: 50,
    maxFileSizeKb: 500,
    webFetch: true,
    webFetchTimeout: 15,
    vision: true,
    reasoningDisplay: true,
    streamingSpeed: "normal",
    autoDetectArtifacts: true,
    artifactMinLines: 15,
  },
  notifications: {
    toast: true,
    sound: false,
    volume: 0.6,
    desktop: false,
    agentCompletion: true,
    errors: true,
    rateLimitWarning: true,
    longResponse: true,
    doNotDisturb: false,
    dndStart: "22:00",
    dndEnd: "08:00",
    position: "bottom-right",
  },
  privacy: {
    retentionDays: 0,
    analytics: false,
    crashReports: false,
    apiKeyVisibility: false,
    logLevel: "warn",
    storeToolResults: true,
    autoDeleteTrace: false,
  },
  modelDefaults: {
    chatModel: DEFAULT_MODEL,
    agentModel: "ryna/deepseek-v4-pro",
    classifierModel: CLASSIFIER_MODEL,
    fallbackChain: ["ryna/deepseek-v4.1-flash-1214-free"],
    temperature: 0.7,
    maxTokens: 4096,
    topP: 1,
    frequencyPenalty: 0,
    presencePenalty: 0,
    systemPromptOverride: "",
    conversationModelLock: true,
    contextWarnPercent: 80,
    autoSummarize: false,
  },
  agent: {
    maxSteps: 10,
    toolPermissions: {},
    autoApproveReadOnly: true,
    tokenBudget: 0,
    autoOpenPreview: true,
  },
  advanced: {
    verboseLogging: false,
    experimental: {
      showTrace: false,
      confirmOnNavigate: false,
      multiToolRound: true,
    },
  },
};

/** Replace a nested value addressed by a dot path ("appearance.fontSize"). Immutable. */
export function setDeep<T>(root: T, path: string, value: unknown): T {
  const keys = path.split(".");
  const copy = (node: unknown, i: number): unknown => {
    if (i === keys.length) return value;
    const key = keys[i];
    const obj = (node && typeof node === "object" ? node : {}) as Record<string, unknown>;
    return { ...obj, [key]: copy(obj[key], i + 1) };
  };
  return copy(root, 0) as T;
}

export function getDeep(root: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((node, key) => (node && typeof node === "object" ? (node as Record<string, unknown>)[key] : undefined), root);
}

/** Deep-merge a partial patch on top of the current settings, then validate the whole document. */
export function mergeSettings(current: Settings, patch: unknown): { settings?: Settings; error?: string } {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return { error: "Expected a settings object." };
  const merged = JSON.parse(JSON.stringify(current)) as Record<string, unknown>;
  for (const [section, sectionPatch] of Object.entries(patch as Record<string, unknown>)) {
    if (!(section in merged)) return { error: `Unknown settings section "${section}".` };
    if (!sectionPatch || typeof sectionPatch !== "object" || Array.isArray(sectionPatch)) return { error: `"${section}" must be an object.` };
    const target = merged[section] as Record<string, unknown>;
    for (const [key, value] of Object.entries(sectionPatch as Record<string, unknown>)) {
      if (!(key in target)) return { error: `Unknown setting "${section}.${key}".` };
      target[key] = value;
    }
  }
  const parsed = SettingsSchema.safeParse(merged);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: `${issue.path.join(".")}: ${issue.message}` };
  }
  return { settings: parsed.data };
}

/** Normalise a domain list typed by the user (one per line, commas allowed). */
export function parseDomainList(text: string): string[] {
  return [...new Set(text.split(/[\n,]+/).map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "")).filter(Boolean))];
}

export function isDomainAllowed(host: string, allowed: string[], blocked: string[]): boolean {
  const h = host.toLowerCase();
  const match = (list: string[]) => list.some((d) => h === d || h.endsWith(`.${d}`));
  if (blocked.length && match(blocked)) return false;
  if (allowed.length && !match(allowed)) return false;
  return true;
}

/**
 * Icon names a skill may use. Kept free of React imports so the seed script and
 * the API routes can validate SKILL.md frontmatter without pulling lucide-react.
 */
export const SKILL_ICON_NAMES = [
  "search-code",
  "book-open",
  "wand-sparkles",
  "flask-conical",
  "file-text",
  "bug",
  "braces",
  "terminal",
  "shield-check",
  "git-branch",
  "database",
  "cpu",
  "layers",
  "pen-line",
  "list-checks",
  "gauge",
  "puzzle",
  "box",
  "globe",
  "key-round",
  "hammer",
  "scissors",
  "table",
  "crop",
  "blocks",
  "wrench",
  "plug",
  "zap",
] as const;

export type SkillIconName = (typeof SKILL_ICON_NAMES)[number];

const KNOWN = new Set<string>(SKILL_ICON_NAMES);

/** `ShieldCheck` -> `shield-check`, `shield-check` stays, `Shield_Check` -> `shield-check`. */
export function normalizeIconName(raw: string): string {
  return raw
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/[_\s]+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase()
    .replace(/^-|-$/g, "");
}

/** Returns the normalized icon when it is one of the known names, otherwise `puzzle`. */
export function resolveIconName(raw: string | undefined, fallback: SkillIconName = "puzzle"): SkillIconName {
  if (!raw) return fallback;
  const normalized = normalizeIconName(raw);
  return (KNOWN.has(normalized) ? normalized : fallback) as SkillIconName;
}

export function isKnownIcon(raw: string): boolean {
  return KNOWN.has(normalizeIconName(raw));
}

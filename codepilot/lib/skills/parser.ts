/**
 * Slash-command parsing. Pure functions, safe to use in the browser and on the server.
 * A command is a `/name` token that starts the message or follows whitespace, so
 * URLs and paths such as `https://host/path` are never mistaken for a command.
 */
export interface ParsedSkillLike {
  name: string;
  displayName: string;
  enabled: boolean;
}

export interface ParsedCommands<T extends ParsedSkillLike> {
  skills: T[];
  cleanText: string;
  unknown: string[];
}

const COMMAND_RE = /(^|\s)\/([a-z0-9][a-z0-9-]*)(?=\s|$)/gi;

export function extractCommandNames(text: string): string[] {
  const names: string[] = [];
  for (const match of text.matchAll(COMMAND_RE)) {
    const name = match[2].toLowerCase();
    if (!names.includes(name)) names.push(name);
  }
  return names;
}

/** Extract every `/skill` the user typed, drop them from the text, and report unknown names. */
export function parseSlashCommands<T extends ParsedSkillLike>(text: string, skills: T[]): ParsedCommands<T> {
  const names = extractCommandNames(text);
  const known = new Map(skills.map((s) => [s.name.toLowerCase(), s]));
  const found: T[] = [];
  const unknown: string[] = [];
  for (const name of names) {
    const skill = known.get(name);
    if (skill) found.push(skill);
    else unknown.push(name);
  }
  const cleanText = text
    .replace(COMMAND_RE, (_m, lead: string) => (lead === "\n" ? "\n" : " "))
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return { skills: found, cleanText, unknown };
}

/** Insert `/name ` at the caret position without breaking surrounding words. */
export function insertCommand(text: string, caret: number, name: string) {
  const needsSpaceBefore = caret > 0 && !/\s/.test(text[caret - 1]);
  const insert = `${needsSpaceBefore ? " " : ""}/${name} `;
  const next = text.slice(0, caret) + insert + text.slice(caret);
  return { text: next, caret: caret + insert.length };
}

/** Remove a `/name` token from the text (used by the chip's remove button). */
export function removeCommand(text: string, name: string) {
  const re = new RegExp(`(^|\\s)/${name.replace(/[-]/g, "\\-")}(?=\\s|$)`, "i");
  return text.replace(re, (_m, lead: string) => (lead === "\n" ? "\n" : " ")).replace(/[ \t]{2,}/g, " ").trimStart();
}

/** If the caret sits inside a `/query` token, return it so the autocomplete menu can open. */
export function detectSlashQuery(text: string, caret: number): { query: string; start: number } | null {
  const before = text.slice(0, caret);
  const match = before.match(/(^|\s)\/([a-z0-9-]*)$/i);
  if (!match) return null;
  const start = before.length - match[0].length + match[1].length;
  return { query: match[2].toLowerCase(), start };
}

/** Build the next text after the user picks a skill from the menu. */
export function completeSlashQuery(text: string, caret: number, start: number, name: string) {
  const next = text.slice(0, start) + `/${name} ` + text.slice(caret);
  return { text: next, caret: start + name.length + 2 };
}

/**
 * Skill execution: turns a resolved skill into text the model can use.
 *
 * The system prompt is assembled from the SKILL.md body plus any `references/`
 * and `templates/` files (injected when they fit in 10KB, otherwise listed with
 * a short preview). Scripts under `scripts/` are exposed as readable files only.
 * CodePilot never executes them in the MVP: arbitrary code from an uploaded
 * package would run with the server's permissions.
 */
import type { Skill } from "@prisma/client";
import type { SkillFileEntry } from "@/lib/ai/protocol";
import { readSkillFile } from "./zipHandler";
import { jsonArray } from "@/lib/utils";

export { buildSystemPrompt, buildSystemPromptWithContext, loadSkillExtras, SKILL_EXTRAS_BUDGET_BYTES, BASE_SYSTEM_PROMPT } from "./registry";

/** Return the text of a skill file (reference, template or script) for the API. */
export function readSkillAsset(skillName: string, entry: SkillFileEntry | string): string | null {
  const path = typeof entry === "string" ? entry : entry.path;
  const buf = readSkillFile(skillName, path);
  return buf ? buf.toString("utf8") : null;
}

export function listSkillFiles(skill: Pick<Skill, "files">): SkillFileEntry[] {
  return jsonArray<SkillFileEntry>(skill.files);
}

export const SCRIPT_EXECUTION_DISABLED_MESSAGE = "Script execution is disabled in this version. Scripts are listed for reference only.";

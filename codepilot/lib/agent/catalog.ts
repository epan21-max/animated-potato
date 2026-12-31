/**
 * Dependency-free tool catalogue (names, categories, flags) shared by the
 * server registry and the browser (step cards, permission table). The server's
 * `lib/agent/tools.ts` re-exports the full definitions with handlers.
 */
import type { ToolCategory } from "@/lib/agent/types";

export interface ToolCatalogEntry {
  name: string;
  category: ToolCategory;
  readOnly?: boolean;
  dangerous?: boolean;
  requires?: "browserTool" | "fileWorkspace" | "webFetch" | "codeExecution";
}

export const TOOL_CATALOG: ToolCatalogEntry[] = [
  { name: "list_skills", category: "skill", readOnly: true },
  { name: "get_skill", category: "skill", readOnly: true },
  { name: "create_skill", category: "skill" },
  { name: "update_skill", category: "skill" },
  { name: "delete_skill", category: "skill", dangerous: true },
  { name: "toggle_skill", category: "skill" },
  { name: "invoke_skill", category: "skill", readOnly: true },
  { name: "inspect_skill_package", category: "skill", readOnly: true },
  { name: "install_skill", category: "skill" },
  { name: "browser_open", category: "browser", requires: "browserTool" },
  { name: "browser_navigate", category: "browser", requires: "browserTool" },
  { name: "browser_back", category: "browser", readOnly: true, requires: "browserTool" },
  { name: "browser_forward", category: "browser", readOnly: true, requires: "browserTool" },
  { name: "browser_reload", category: "browser", readOnly: true, requires: "browserTool" },
  { name: "browser_screenshot", category: "browser", readOnly: true, requires: "browserTool" },
  { name: "browser_fetch", category: "browser", readOnly: true, requires: "webFetch" },
  { name: "browser_extract", category: "browser", readOnly: true, requires: "webFetch" },
  { name: "browser_close", category: "browser", requires: "browserTool" },
  { name: "project_create", category: "build", requires: "fileWorkspace" },
  { name: "project_preview", category: "build", readOnly: true, requires: "fileWorkspace" },
  { name: "project_export", category: "build", requires: "fileWorkspace" },
  { name: "project_deploy_info", category: "build", readOnly: true, requires: "fileWorkspace" },
  { name: "file_write", category: "file", requires: "fileWorkspace" },
  { name: "file_read", category: "file", readOnly: true, requires: "fileWorkspace" },
  { name: "file_list", category: "file", readOnly: true, requires: "fileWorkspace" },
  { name: "file_delete", category: "file", dangerous: true, requires: "fileWorkspace" },
  { name: "file_rename", category: "file", requires: "fileWorkspace" },
  { name: "get_current_time", category: "system", readOnly: true },
  { name: "search_conversations", category: "system", readOnly: true },
  { name: "list_models", category: "system", readOnly: true },
  { name: "get_rate_limit_status", category: "system", readOnly: true },
  { name: "run_javascript", category: "system", dangerous: true, requires: "codeExecution" },
];

export const TOOL_CATEGORY: Record<string, ToolCategory> = Object.fromEntries(TOOL_CATALOG.map((t) => [t.name, t.category]));

/** Tools whose completion changes the installed skill list; the client reloads the list after they run. */
export const SKILL_LIST_TOOLS: ReadonlySet<string> = new Set(["create_skill", "update_skill", "delete_skill", "toggle_skill", "install_skill"]);

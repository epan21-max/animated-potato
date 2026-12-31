/**
 * Website builder tools: the agent creates a project in the conversation's
 * virtual workspace, writes files, previews the result in the workspace panel
 * and exports a ZIP. Files are stored in SQLite (`WorkspaceManager`).
 */
import { z } from "zod";
import { db } from "@/lib/db";
import { defineTool, fail } from "@/lib/agent/define";
import { WorkspaceManager, normalizeWorkspacePath } from "@/lib/workspace/files";
import { PROJECT_TEMPLATES } from "@/lib/workspace/templates";
import { buildProjectZip, deployInstructions, slugForProject } from "@/lib/workspace/export";
import type { AgentContext, ToolResult } from "@/lib/agent/types";

const PATH = z.string().min(1).max(200).describe('Workspace path, e.g. "index.html" or "src/app.js".');

function manager(ctx: AgentContext) {
  return WorkspaceManager.fromSettings(ctx.conversationId, ctx.settings);
}

export const projectCreateTool = defineTool({
  name: "project_create",
  description: "Create (or reconfigure) the website project for this chat and scaffold its template files. Templates: \"static\" (HTML/CSS/JS), \"vanilla\", \"landing-page\", \"react\" (CDN React with JSX, previewed in-app), \"next\" (real Next.js scaffold, export only).",
  category: "build",
  parameters: z.object({
    name: z.string().min(1).max(80).describe("Project name."),
    template: z.enum(PROJECT_TEMPLATES).default("static"),
    description: z.string().max(300).optional(),
    reset: z.boolean().optional().describe("Delete every existing file before scaffolding. Destructive: the user must confirm."),
  }),
  requires: "fileWorkspace",
  dangerous: (args) => args.reset === true,
  handler: async ({ name, template, description, reset }, ctx): Promise<ToolResult> => {
    const ws = manager(ctx);
    const result = await ws.createProject({ name, template, description, reset });
    const files = await ws.list();
    ctx.log("project created", { template, files: files.length });
    ctx.emit({ type: "workspace_open", tab: "files" });
    return {
      ok: true,
      project: { id: result.project.id, name: result.project.name, template: result.project.template },
      filesCreated: result.filesCreated,
      files: files.map((f) => f.path),
      next: template === "next" ? "Next.js files are exported, not previewed in-app. Edit files, then call project_export." : "Edit files with file_write, then call project_preview to render index.html.",
    };
  },
});

export const fileWriteTool = defineTool({
  name: "file_write",
  description: "Create or overwrite a file in the project workspace with the given full content. Directories are implicit. Use complete file contents, never diffs.",
  category: "file",
  parameters: z.object({ path: PATH, content: z.string().max(2_097_152).describe("Full file content.") }),
  requires: "fileWorkspace",
  handler: async ({ path, content }, ctx): Promise<ToolResult> => {
    try {
      const written = await manager(ctx).write(path, content);
      ctx.log("file written", { path: written.path, bytes: written.size });
      return { ok: true, path: written.path, language: written.language, size: written.size, created: written.created };
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Could not write the file.");
    }
  },
});

export const fileReadTool = defineTool({
  name: "file_read",
  description: "Read a file from the project workspace. Large files are truncated; pass offset/limit to page through them.",
  category: "file",
  parameters: z.object({ path: PATH, offset: z.number().int().min(0).optional().describe("Character offset (default 0)."), limit: z.number().int().min(1).max(50_000).optional().describe("Max characters (default 50,000).") }),
  requires: "fileWorkspace",
  readOnly: true,
  handler: async ({ path, offset, limit }, ctx): Promise<ToolResult> => {
    const file = await manager(ctx).read(path);
    if (!file) return fail(`"${normalizeWorkspacePath(path)}" does not exist. Call file_list to see the files.`);
    const start = offset ?? 0;
    const cap = limit ?? 50_000;
    const content = file.content.slice(start, start + cap);
    return { ok: true, path: file.path, language: file.language, size: Buffer.byteLength(file.content, "utf8"), content, offset: start, truncated: start + content.length < file.content.length, nextOffset: start + content.length < file.content.length ? start + content.length : undefined };
  },
});

export const fileListTool = defineTool({
  name: "file_list",
  description: "List every file in the project workspace with path, language and size (no content).",
  category: "file",
  parameters: z.object({}),
  requires: "fileWorkspace",
  readOnly: true,
  handler: async (_args, ctx): Promise<ToolResult> => {
    const ws = manager(ctx);
    const [files, project] = await Promise.all([ws.list(), ws.project()]);
    return { ok: true, project: project ? { name: project.name, template: project.template } : null, files };
  },
});

export const fileDeleteTool = defineTool({
  name: "file_delete",
  description: "Delete a file from the project workspace. Destructive: the user must confirm.",
  category: "file",
  parameters: z.object({ path: PATH }),
  requires: "fileWorkspace",
  dangerous: true,
  handler: async ({ path }, ctx): Promise<ToolResult> => {
    try {
      const removed = await manager(ctx).remove(path);
      ctx.log("file deleted", { path: removed });
      return { ok: true, deleted: removed };
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Could not delete the file.");
    }
  },
});

export const fileRenameTool = defineTool({
  name: "file_rename",
  description: "Rename or move a file inside the project workspace.",
  category: "file",
  parameters: z.object({ from: PATH.describe("Current path."), to: PATH.describe("New path.") }),
  requires: "fileWorkspace",
  handler: async ({ from, to }, ctx): Promise<ToolResult> => {
    try {
      const moved = await manager(ctx).rename(from, to);
      return { ok: true, from: moved.from, to: moved.to };
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Could not rename the file.");
    }
  },
});

export const projectPreviewTool = defineTool({
  name: "project_preview",
  description: "Render the project in the user's preview panel (iframe) and return the preview URL. Static, vanilla, landing-page and react templates preview live; next projects are export-only.",
  category: "build",
  parameters: z.object({ path: z.string().max(200).optional().describe("HTML file to preview; defaults to index.html.") }),
  requires: "fileWorkspace",
  readOnly: true,
  handler: async ({ path }, ctx): Promise<ToolResult> => {
    const ws = manager(ctx);
    const project = await ws.project();
    const files = await ws.list();
    const target = path ? normalizeWorkspacePath(path) : files.find((f) => f.path === "index.html")?.path ?? files.find((f) => f.language === "html")?.path;
    if (!target) return fail(files.length === 0 ? "The workspace is empty. Call project_create and file_write first." : "No HTML file found; pass the path of the page to preview.", { files: files.map((f) => f.path) });
    if (project?.template === "next" && !files.some((f) => f.language === "html")) {
      return { ok: true, previewUrl: null, note: "Next.js projects cannot run inside the preview panel. Export the ZIP with project_export and run `npm install && npm run dev` locally." };
    }
    const previewUrl = `/api/preview/${encodeURIComponent(ctx.conversationId)}/${target.split("/").map(encodeURIComponent).join("/")}`;
    ctx.emit({ type: "workspace_open", path: target, tab: "preview" });
    return { ok: true, previewUrl, path: target, files: files.length, note: "The preview panel now shows the page; it reloads whenever a file is written." };
  },
});

export const projectExportTool = defineTool({
  name: "project_export",
  description: "Bundle the project as a ZIP and start the download in the user's browser.",
  category: "build",
  parameters: z.object({}),
  requires: "fileWorkspace",
  handler: async (_args, ctx): Promise<ToolResult> => {
    const project = await db.project.findUnique({ where: { conversationId: ctx.conversationId } });
    const count = await db.workspaceFile.count({ where: { conversationId: ctx.conversationId } });
    if (count === 0) return fail("Nothing to export: the workspace is empty.");
    const filename = `${slugForProject(project?.name ?? "codepilot-project")}.zip`;
    const url = `/api/workspace/${encodeURIComponent(ctx.conversationId)}/export?t=${Date.now()}`;
    ctx.emit({ type: "download", url, filename });
    return { ok: true, downloadUrl: url, filename, files: count, message: "The download started in the browser." };
  },
});

export const projectDeployInfoTool = defineTool({
  name: "project_deploy_info",
  description: "Return step-by-step deploy instructions (Netlify, Vercel, GitHub Pages, static hosts) for the project's template.",
  category: "build",
  parameters: z.object({}),
  requires: "fileWorkspace",
  readOnly: true,
  handler: async (_args, ctx): Promise<ToolResult> => {
    const project = await db.project.findUnique({ where: { conversationId: ctx.conversationId } });
    const template = project?.template ?? "static";
    return { ok: true, template, name: project?.name ?? "Untitled project", steps: deployInstructions(template, project?.name ?? "project") };
  },
});

export const BUILD_TOOLS = [projectCreateTool, projectPreviewTool, projectExportTool, projectDeployInfoTool, fileWriteTool, fileReadTool, fileListTool, fileDeleteTool, fileRenameTool];

/**
 * Project export (ZIP) and deploy instructions for the website builder.
 */
import { db } from "@/lib/db";
import { AppError } from "@/lib/errors";
import { ZipBuilder } from "@/lib/zip/build";

export function slugForProject(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "project";
}

/** Files of the project plus the generated ones (package.json, README.md); more than 500 aborts with ZIP_TOO_LARGE. */
export async function buildProjectZip(conversationId: string): Promise<{ buffer: Buffer; filename: string; fileCount: number }> {
  const project = await db.project.findUnique({ where: { conversationId } });
  const files = await db.workspaceFile.findMany({ where: { conversationId }, orderBy: { path: "asc" } });
  if (!project && files.length === 0) throw new AppError("NOT_FOUND", "This chat has no project files to export.");
  const zip = new ZipBuilder();
  for (const f of files) zip.addFile(f.path, Buffer.from(f.content, "utf8"));
  const template = project?.template ?? "static";
  if (template === "next" && !files.some((f) => f.path === "package.json")) {
    zip.addFile("package.json", Buffer.from(JSON.stringify({ name: slugForProject(project?.name ?? "project"), private: true, scripts: { dev: "next dev", build: "next build", start: "next start" } }, null, 2)));
  }
  const fence = "```";
  const runBlock = template === "next" ? `${fence}bash\nnpm install\nnpm run dev\n${fence}` : `${fence}bash\nnpx serve .\n${fence}`;
  const runHint = template === "next" ? "" : "Open `index.html` in a browser, or serve the folder:";
  const readme = [
    `# ${project?.name ?? "CodePilot project"}`,
    "",
    `Exported from CodePilot on ${new Date().toISOString()}.`,
    "",
    `Template: ${template}`,
    "",
    "## Run locally",
    "",
    ...(runHint ? [runHint, ""] : []),
    runBlock,
    "",
    "## Deploy",
    "",
    `- **Netlify**: ${template === "next" ? "push the folder to Git and import it in Netlify (framework preset Next.js, build command `next build`, publish directory `.next`)." : "drag the unzipped folder onto https://app.netlify.com/drop (no build step)."} `,
    `- **Vercel**: run \`npx vercel\` from the folder${template === "next" ? " (framework preset: Next.js)" : " (static, no build command)"}.`,
  ].join("\n");
  zip.addFile("README.md", Buffer.from(readme));
  return { buffer: zip.toBuffer(), filename: `${slugForProject(project?.name ?? "codepilot-project")}.zip`, fileCount: zip.itemCount };
}

export function deployInstructions(template: string, name: string): string[] {
  const folder = "the unzipped project folder";
  if (template === "next") {
    return [
      `Netlify: push ${folder} to a Git repository, then "Import from Git" in Netlify with framework preset **Next.js**, build command \`next build\`, publish directory \`.next\`.`,
      "Vercel: run `npx vercel` inside the folder (or import the repository at vercel.com/new); the Next.js preset is detected automatically.",
      "Self-host: `npm install && npm run build && npm start` on any Node.js 20+ host.",
    ];
  }
  return [
    `Netlify: open https://app.netlify.com/drop and drag ${folder} ("${name}") onto the page. No build step needed.`,
    `Vercel: run \`npx vercel\` inside ${folder}; choose "Other" when asked for the framework.`,
    `GitHub Pages: push ${folder} to a repository and publish the branch from Settings → Pages; keep \`index.html\` at the root.`,
    `Any static host (nginx, S3, Cloudflare Pages): upload ${folder}; the entry point is \`index.html\`.`,
  ];
}

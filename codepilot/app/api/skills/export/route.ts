import { listSkills } from "@/lib/skills/registry";

export const runtime = "nodejs";

/** GET /api/skills/export -> downloadable JSON document with every skill. */
export async function GET() {
  const skills = await listSkills();
  const document = {
    version: 1,
    exportedAt: new Date().toISOString(),
    skills: skills.map((s) => ({
      name: s.name,
      displayName: s.displayName,
      description: s.description,
      icon: s.icon,
      category: s.category,
      enabled: s.enabled,
      autoInvoke: s.autoInvoke,
      systemPrompt: s.systemPrompt,
      triggers: s.triggers,
    })),
  };
  return new Response(JSON.stringify(document, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="codepilot-skills-${new Date().toISOString().slice(0, 10)}.json"`,
    },
  });
}

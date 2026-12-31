import type { Metadata } from "next";
import { SkillDetailTabs } from "@/components/skills/SkillDetailTabs";

export const metadata: Metadata = { title: "Skill" };

export default async function SkillPage({ params, searchParams }: PageProps<"/skills/[id]">) {
  const { id } = await params;
  const { tab } = await searchParams;
  const initial = tab === "files" || tab === "edit" || tab === "raw" ? tab : "preview";
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <SkillDetailTabs skillId={id} initialTab={initial} />
    </main>
  );
}

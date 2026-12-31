import type { Metadata } from "next";
import { SkillsView } from "@/components/skills/SkillsView";

export const metadata: Metadata = { title: "Skills" };

export default function SkillsPage() {
  return <SkillsView />;
}

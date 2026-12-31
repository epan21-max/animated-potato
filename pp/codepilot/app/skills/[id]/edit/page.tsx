import { redirect } from "next/navigation";

/** The editor now lives in the Edit tab of the skill page; keep old links working. */
export default async function EditSkillRedirect({ params }: PageProps<"/skills/[id]/edit">) {
  const { id } = await params;
  redirect(`/skills/${id}?tab=edit`);
}

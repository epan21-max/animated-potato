import type { Metadata } from "next";
import { AgentSettingsPage } from "@/components/settings/sections/AgentSettingsPage";

export const metadata: Metadata = { title: "Agent" };

export default function Page() {
  return <AgentSettingsPage />;
}

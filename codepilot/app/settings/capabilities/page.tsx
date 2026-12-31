import type { Metadata } from "next";
import { CapabilitiesSettings } from "@/components/settings/sections/CapabilitiesSettings";

export const metadata: Metadata = { title: "Capabilities" };

export default function Page() {
  return <CapabilitiesSettings />;
}

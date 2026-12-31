import type { Metadata } from "next";
import { AdvancedSettings } from "@/components/settings/sections/AdvancedSettings";

export const metadata: Metadata = { title: "Advanced" };

export default function Page() {
  return <AdvancedSettings />;
}

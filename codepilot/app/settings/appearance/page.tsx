import type { Metadata } from "next";
import { AppearanceSettings } from "@/components/settings/sections/AppearanceSettings";

export const metadata: Metadata = { title: "Appearance" };

export default function Page() {
  return <AppearanceSettings />;
}

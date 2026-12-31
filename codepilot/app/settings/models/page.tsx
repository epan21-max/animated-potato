import type { Metadata } from "next";
import { ModelDefaultsSettings } from "@/components/settings/sections/ModelDefaultsSettings";

export const metadata: Metadata = { title: "Model Defaults" };

export default function Page() {
  return <ModelDefaultsSettings />;
}

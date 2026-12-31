import type { Metadata } from "next";
import { NotificationsSettings } from "@/components/settings/sections/NotificationsSettings";

export const metadata: Metadata = { title: "Notifications" };

export default function Page() {
  return <NotificationsSettings />;
}

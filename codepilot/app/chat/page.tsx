import type { Metadata } from "next";
import { ChatArea } from "@/components/chat/ChatArea";

export const metadata: Metadata = { title: "Chat" };

export default function ChatPage() {
  return <ChatArea />;
}

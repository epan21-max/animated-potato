import type { Metadata } from "next";
import { ChatArea } from "@/components/chat/ChatArea";

export const metadata: Metadata = { title: "Chat" };

export default async function ConversationPage({ params }: PageProps<"/chat/[id]">) {
  const { id } = await params;
  return <ChatArea conversationId={id} />;
}

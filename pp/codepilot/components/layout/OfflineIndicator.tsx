"use client";

import { WifiOff } from "lucide-react";
import { useChatStore } from "@/lib/client/chat-store";

/** Fixed banner shown while the browser reports no network connection. */
export function OfflineIndicator() {
  const online = useChatStore((s) => s.online);
  if (online) return null;
  return (
    <div role="status" className="pointer-events-none absolute inset-x-0 top-14 z-20 flex justify-center md:top-0">
      <span className="inline-flex items-center gap-2 rounded-b-card border border-t-0 border-warning/40 bg-surface px-3 py-1.5 text-[13px] text-warning shadow-soft">
        <WifiOff className="h-4 w-4" strokeWidth={1.5} /> You are offline. Messages will be sent when the connection is back.
      </span>
    </div>
  );
}

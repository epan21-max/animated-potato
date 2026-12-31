"use client";

import { useEffect } from "react";
import { useSettingsStore } from "@/lib/settings/store";
import { useChatStore } from "@/lib/client/chat-store";
import { notify } from "@/lib/notifications";

/**
 * Bridges store events to `notify()`: rate-limit hits reported by the server
 * limiter (poll while blocked) are surfaced once per window.
 */
export function NotificationCenter() {
  const rateLimit = useChatStore((s) => s.rateLimit);
  const limit = rateLimit.limit;
  const hit = rateLimit.count >= limit && limit > 0 && rateLimit.retryAfterMs > 0;

  useEffect(() => {
    if (!hit) return;
    const key = `codepilot-rl-${rateLimit.resetAt ?? ""}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    notify({ kind: "rateLimit", title: "Rate limit reached", body: `The router allows ${limit} requests per minute. Retry in ${Math.ceil(rateLimit.retryAfterMs / 1000)}s.` });
  }, [hit, limit, rateLimit.resetAt, rateLimit.retryAfterMs]);

  return null;
}

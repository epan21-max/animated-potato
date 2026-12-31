"use client";

import { useEffect, useState } from "react";
import { AgentSettings, type ToolMeta } from "@/components/settings/sections/AgentSettings";
import { Spinner } from "@/components/ui/spinner";
import { useSettingsStore } from "@/lib/settings/store";
import type { ToolPermission } from "@/lib/agent/types";

interface ToolRow {
  name: string;
  category: string;
  description: string;
  readOnly: boolean;
  dangerous: boolean;
  default: ToolPermission;
  permission: ToolPermission;
  requires: string | null;
}

/** Loads the tool catalogue from the server and keeps each row's permission in step with the local settings. */
export function AgentSettingsPage() {
  const [rows, setRows] = useState<ToolRow[] | null>(null);
  const permissions = useSettingsStore((s) => s.settings.agent.toolPermissions);
  const autoApprove = useSettingsStore((s) => s.settings.agent.autoApproveReadOnly);

  useEffect(() => {
    fetch("/api/settings", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { tools?: ToolRow[] } | null) => setRows(d?.tools ?? []))
      .catch(() => setRows([]));
  }, []);

  const tools: ToolMeta[] = (rows ?? []).map((t) => {
    const explicit = permissions[t.name];
    const permission: ToolPermission = explicit ?? (autoApprove && t.readOnly ? "allow" : t.default);
    return { ...t, permission };
  });

  if (!rows) return <div className="flex items-center gap-2 py-6 text-[13.5px] text-ink-muted"><Spinner className="h-4 w-4" /> Loading tools</div>;
  return <AgentSettings tools={tools} />;
}

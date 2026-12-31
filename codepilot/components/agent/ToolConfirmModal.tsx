"use client";

import { AlertTriangle, ShieldCheck } from "lucide-react";
import { useAgentStore, TOOL_LABELS } from "@/lib/agent/agent-store";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * Confirmation for a dangerous tool call: shows the tool and its arguments and
 * offers Cancel / Allow once / Always allow (persists an "allow" permission).
 * Opens automatically while the agent waits; closing it rejects the call.
 */
export function ToolConfirmModal() {
  const confirmation = useAgentStore((s) => s.confirmation);
  const resolving = useAgentStore((s) => s.resolving);
  const resolve = useAgentStore((s) => s.resolve);
  const open = confirmation !== null;

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o && confirmation && !resolving) void resolve("reject");
      }}
    >
      {confirmation && (
        <DialogContent className="max-w-lg" data-testid="tool-confirm-modal">
          <DialogTitle className="flex items-center gap-2 pr-8">
            <AlertTriangle className="h-5 w-5 text-warning" strokeWidth={1.5} />
            Allow <span className="font-mono text-[18px]">{confirmation.tool}</span>?
          </DialogTitle>
          <DialogDescription>
            The agent wants to run <span className="font-medium text-ink">{TOOL_LABELS[confirmation.tool] ?? confirmation.tool}</span>
            {confirmation.reason ? ` — ${confirmation.reason}` : ". This tool can change or delete data, or run code."}
          </DialogDescription>
          <pre className="mt-4 max-h-[240px] overflow-auto whitespace-pre-wrap break-words rounded-[8px] border border-line bg-surface-subtle p-3 font-mono text-[12.5px] leading-[1.55] text-ink">{JSON.stringify(confirmation.args, null, 2)}</pre>
          <p className="mt-3 text-[12.5px] text-ink-muted">The run is paused until you answer. Without an answer it is cancelled after 5 minutes.</p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={() => void resolve("reject")} disabled={resolving}>Cancel</Button>
            <Button variant="primary" onClick={() => void resolve("allow", false)} disabled={resolving}>
              {resolving ? <Spinner className="h-3.5 w-3.5" /> : null} Allow once
            </Button>
            <Button variant="secondary" onClick={() => void resolve("allow", true)} disabled={resolving}>
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.5} /> Always allow this tool
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

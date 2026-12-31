"use client";

import { useState } from "react";
import { Copy, Pencil, Quote, RotateCcw, Save, Trash2 } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface Props {
  role: "user" | "assistant";
  onCopy: () => Promise<void>;
  onEdit?: () => void;
  onRegenerate?: () => void;
  onDelete: () => void;
  onSaveAsArtifact?: () => void;
  onQuote: () => void;
  className?: string;
}

/** Hover bar under a message: copy, edit / regenerate, delete, save as artifact, quote. */
export function MessageActions({ role, onCopy, onEdit, onRegenerate, onDelete, onSaveAsArtifact, onQuote, className }: Props) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await onCopy();
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className={cn("flex items-center gap-0.5 text-[12px] text-ink-muted", className)} role="toolbar" aria-label="Message actions">
      <Button variant="ghost" size="sm" className="h-7 px-1.5 text-[12px]" onClick={() => void copy()}>
        <Copy className="h-3.5 w-3.5 text-ink-muted" strokeWidth={1.5} /> {copied ? "Copied" : "Copy"}
      </Button>
      {role === "user" && onEdit && (
        <Button variant="ghost" size="sm" className="h-7 px-1.5 text-[12px]" onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" strokeWidth={1.5} /> Edit
        </Button>
      )}
      {role === "assistant" && onRegenerate && (
        <Button variant="ghost" size="sm" className="h-7 px-1.5 text-[12px]" onClick={onRegenerate}>
          <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} /> Regenerate
        </Button>
      )}
      <Button variant="ghost" size="sm" className="h-7 px-1.5 text-[12px]" onClick={onQuote}>
        <Quote className="h-3.5 w-3.5" strokeWidth={1.5} /> Quote
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="sm" className="h-7 px-1.5 text-[12px]" aria-label="More actions">
            More
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {onSaveAsArtifact && (
            <DropdownMenuItem onSelect={onSaveAsArtifact}>
              <Save className="h-3.5 w-3.5" strokeWidth={1.5} /> Save as artifact
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem destructive onSelect={onDelete}>
            <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

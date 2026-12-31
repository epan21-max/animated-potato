"use client";

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, forwardRef } from "react";
import { ExternalLink, Maximize2, Minimize2, Monitor, RefreshCw, Smartphone, Tablet, Code2, Eye } from "lucide-react";
import { bundleHtml, type BundleFile } from "@/lib/artifacts/htmlBundle";
import { cn } from "@/lib/utils";

export interface ConsoleEntry {
  level: "log" | "info" | "warn" | "error" | "ready";
  text: string;
  time: string;
}

export interface HtmlPreviewHandle {
  reload: () => void;
}

interface Props {
  html: string;
  files?: BundleFile[];
  htmlPath?: string;
  /** Compact mode fills the panel; expanded mode takes the whole preview dialog. */
  expanded?: boolean;
  onExpand?: () => void;
  onCollapse?: () => void;
  device?: Device;
  onDeviceChange?: (d: Device) => void;
}

export type Device = "desktop" | "tablet" | "mobile";
export const DEVICE_WIDTH: Record<Device, number> = { desktop: 1280, tablet: 768, mobile: 375 };

/**
 * Sandboxed HTML preview.
 *
 * Security: the iframe gets `sandbox="allow-scripts"` and nothing else. In particular
 * `allow-same-origin` is never combined with `allow-scripts`, so the document runs in
 * an opaque origin and cannot reach the parent's DOM, storage or cookies. A CSP meta
 * tag is injected into the document as well. The page can only talk back through
 * postMessage (console bridge), and the parent checks `event.source` before listening.
 */
export const HtmlPreview = forwardRef<HtmlPreviewHandle, Props>(function HtmlPreview(
  { html, files, htmlPath, expanded, onExpand, onCollapse, device: deviceProp, onDeviceChange },
  ref,
) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [nonce, setNonce] = useState(0);
  const [showSource, setShowSource] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);
  const [showConsole, setShowConsole] = useState(false);
  const [device, setDevice] = useState<Device>(deviceProp ?? "desktop");

  const doc = useMemo(() => bundleHtml(html, files, htmlPath).doc + `<!-- ${nonce} -->`, [html, files, htmlPath, nonce]);
  const inlined = useMemo(() => bundleHtml(html, files, htmlPath).inlined, [html, files, htmlPath]);

  const reload = useCallback(() => {
    setConsoleEntries([]);
    setNonce((n) => n + 1);
  }, []);
  useImperativeHandle(ref, () => ({ reload }), [reload]);

  // Console bridge: only accept messages from our own iframe.
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (!iframeRef.current || e.source !== iframeRef.current.contentWindow) return;
      const data = e.data as { __cp?: string; level?: ConsoleEntry["level"]; text?: string } | null;
      if (!data || data.__cp !== "console" || typeof data.text !== "string") return;
      const text = data.text;
      const level: ConsoleEntry["level"] = data.level === "ready" ? "ready" : (["log", "info", "warn", "error"].includes(String(data.level)) ? (data.level as ConsoleEntry["level"]) : "log");
      setConsoleEntries((entries) => [...entries.slice(-199), { level, text: text.slice(0, 2000), time: new Date().toLocaleTimeString() }]);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const openInTab = () => {
    const blob = new Blob([doc], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    window.open(url, "_blank", "noopener,noreferrer");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const width = DEVICE_WIDTH[device];
  const scale = expanded ? Math.min(1, (window.innerWidth - 80) / width) : 1;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-line px-2 py-1.5" role="toolbar" aria-label="Preview controls">
        <div role="radiogroup" aria-label="Device size" className="mr-1 inline-flex items-center rounded-button border border-line bg-surface p-0.5">
          {(["desktop", "tablet", "mobile"] as Device[]).map((d) => {
            const Icon = d === "desktop" ? Monitor : d === "tablet" ? Tablet : Smartphone;
            return (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={device === d}
                aria-label={`${d[0].toUpperCase()}${d.slice(1)} size`}
                title={`${d[0].toUpperCase()}${d.slice(1)} (${DEVICE_WIDTH[d]}px)`}
                onClick={() => {
                  setDevice(d);
                  onDeviceChange?.(d);
                }}
                className={cn("inline-flex h-6 w-7 items-center justify-center rounded-[6px] text-ink-muted transition-colors hover:text-ink", device === d && "bg-surface-subtle text-ink")}
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={1.5} />
              </button>
            );
          })}
        </div>
        <button type="button" onClick={reload} aria-label="Refresh preview" title="Refresh" className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
        <button type="button" onClick={openInTab} aria-label="Open preview in a new tab" title="Open in new tab" className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
        </button>
        <button
          type="button"
          onClick={() => setShowSource((v) => !v)}
          aria-pressed={showSource}
          aria-label={showSource ? "Show preview" : "Show source"}
          title={showSource ? "Show preview" : "Show source"}
          className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink aria-pressed:bg-surface-subtle aria-pressed:text-ink"
        >
          {showSource ? <Eye className="h-3.5 w-3.5" strokeWidth={1.5} /> : <Code2 className="h-3.5 w-3.5" strokeWidth={1.5} />}
        </button>
        <button
          type="button"
          onClick={() => setShowConsole((v) => !v)}
          aria-pressed={showConsole}
          aria-label="Toggle console"
          className={cn("inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] text-ink-muted hover:bg-surface-subtle hover:text-ink", showConsole && "bg-surface-subtle text-ink")}
        >
          Console
          {consoleEntries.filter((e) => e.level === "error").length > 0 && <span className="rounded-full bg-danger px-1.5 text-[10px] font-medium text-white">{consoleEntries.filter((e) => e.level === "error").length}</span>}
        </button>
        <span className="ml-auto text-[11.5px] text-ink-muted">
          {expanded ? `${DEVICE_WIDTH[device]}px${scale < 1 ? ` · scaled ${Math.round(scale * 100)}%` : ""}` : "Sandboxed"}
          {inlined.length > 0 && ` · inlined ${inlined.join(", ")}`}
        </span>
        {expanded ? (
          <button type="button" onClick={onCollapse} aria-label="Exit full screen" title="Exit full screen" className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
            <Minimize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        ) : (
          <button type="button" onClick={onExpand} aria-label="Expand preview" title="Expand" className="inline-flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-muted hover:bg-surface-subtle hover:text-ink">
            <Maximize2 className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        )}
      </div>
      <div className="relative min-h-0 flex-1 overflow-auto bg-surface-subtle p-2">
        {showSource ? (
          <pre className="h-full overflow-auto whitespace-pre rounded-[8px] border border-line bg-surface p-3 font-mono text-[12px] leading-[1.55] text-ink">{html}</pre>
        ) : expanded ? (
          <div className="flex h-full items-start justify-center">
            <iframe
              key={nonce}
              ref={iframeRef}
              title="HTML preview"
              sandbox="allow-scripts"
              srcDoc={doc}
              style={{ width: `${width}px`, height: "100%", transform: `scale(${scale})`, transformOrigin: "top center" }}
              className="border border-line bg-white shadow-soft"
            />
          </div>
        ) : (
          <iframe key={nonce} ref={iframeRef} title="HTML preview" sandbox="allow-scripts" srcDoc={doc} className="h-full w-full border border-line bg-white" />
        )}
      </div>
      {showConsole && (
        <div className="max-h-36 shrink-0 overflow-y-auto border-t border-line bg-surface font-mono text-[12px]" role="log" aria-label="Preview console" aria-live="polite">
          {consoleEntries.length === 0 ? (
            <p className="px-3 py-2 text-ink-muted">No output yet.</p>
          ) : (
            consoleEntries.map((e, i) => (
              <div key={i} className={cn("flex gap-2 border-b border-line/60 px-3 py-1", e.level === "error" && "text-danger", e.level === "warn" && "text-warning", e.level === "ready" && "text-ink-muted")}>
                <span className="shrink-0 text-ink-muted">{e.time}</span>
                <span className="min-w-0 whitespace-pre-wrap break-words">{e.text}</span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
});

export default HtmlPreview;

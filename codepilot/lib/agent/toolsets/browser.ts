/**
 * In-app browser tools. The browser panel lives in the client, so the server
 * side validates every URL (SSRF guards, domain policy), checks whether the
 * site allows embedding, and then asks the client to act through `ctx.emit`.
 * `browser_fetch` / `browser_extract` read the page on the server instead and
 * return text or structured data to the model.
 */
import { z } from "zod";
import { defineTool, fail } from "@/lib/agent/define";
import { FetchBlockedError, checkEmbeddable, extractPage, fetchOptionsFromSettings, htmlToText, safeFetch, truncate } from "@/lib/agent/safeFetch";
import type { AgentContext, ToolResult } from "@/lib/agent/types";

const MODES = ["side", "modal", "split"] as const;
const URL_FIELD = z.string().min(8).max(2048).describe("Absolute http(s) URL.");

function options(ctx: AgentContext) {
  return fetchOptionsFromSettings(ctx.settings.capabilities);
}

/** Validate + embeddability check shared by open/navigate. Returns an error result when the URL is not allowed. */
async function prepare(url: string, ctx: AgentContext): Promise<{ url: string; check: Awaited<ReturnType<typeof checkEmbeddable>> } | ToolResult> {
  try {
    const check = await checkEmbeddable(url, options(ctx));
    return { url: check.url || url, check };
  } catch (err) {
    return fail(err instanceof FetchBlockedError ? err.message : `Could not open ${url}: ${err instanceof Error ? err.message : "unknown error"}`, { blocked: err instanceof FetchBlockedError });
  }
}

function blockedResult(host: string, reason?: string): ToolResult {
  return fail(`${host} does not allow being embedded (${reason ?? "the site blocks iframes"}). The in-app browser shows an "Open in new tab" fallback instead.`, {
    embeddable: false,
    suggestion: "Call browser_fetch with the same URL to read the page content as text.",
  });
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

export const browserOpenTool = defineTool({
  name: "browser_open",
  description: "Open a URL in the user's in-app browser panel. Many sites (GitHub, Google, YouTube) forbid embedding; when that happens the panel offers \"Open in new tab\" and you should use browser_fetch to read the page.",
  category: "browser",
  parameters: z.object({
    url: URL_FIELD,
    title: z.string().max(120).optional().describe("Optional tab title."),
    mode: z.enum(MODES).optional().describe("Panel layout: \"side\" (default, 40% right), \"split\" (50/50) or \"modal\" (80% overlay)."),
  }),
  requires: "browserTool",
  handler: async ({ url, title, mode }, ctx): Promise<ToolResult> => {
    const prepared = await prepare(url, ctx);
    if ("ok" in prepared) return prepared;
    const { url: finalUrl, check } = prepared;
    const layout = mode ?? "side";
    ctx.emit({ type: "browser_open", url: finalUrl, title: title ?? undefined, mode: layout, embeddable: check.embeddable !== false, reason: check.reason });
    if (check.embeddable === false) return blockedResult(hostOf(finalUrl), check.reason);
    return { ok: true, opened: true, url: finalUrl, mode: layout, embeddable: check.embeddable, status: check.status, note: check.embeddable === null ? "Headers could not be checked; the panel falls back to a load timeout." : undefined };
  },
});

export const browserNavigateTool = defineTool({
  name: "browser_navigate",
  description: "Navigate the open in-app browser tab to another URL (same tab).",
  category: "browser",
  parameters: z.object({ url: URL_FIELD }),
  requires: "browserTool",
  handler: async ({ url }, ctx): Promise<ToolResult> => {
    const prepared = await prepare(url, ctx);
    if ("ok" in prepared) return prepared;
    const { url: finalUrl, check } = prepared;
    ctx.emit({ type: "browser_navigate", url: finalUrl, embeddable: check.embeddable !== false, reason: check.reason });
    if (check.embeddable === false) return blockedResult(hostOf(finalUrl), check.reason);
    return { ok: true, navigated: true, url: finalUrl, embeddable: check.embeddable };
  },
});

export const browserBackTool = defineTool({
  name: "browser_back",
  description: "Go back one entry in the in-app browser history.",
  category: "browser",
  parameters: z.object({}),
  requires: "browserTool",
  readOnly: true,
  handler: async (_args, ctx) => {
    ctx.emit({ type: "browser_back" });
    return { ok: true, action: "back" };
  },
});

export const browserForwardTool = defineTool({
  name: "browser_forward",
  description: "Go forward one entry in the in-app browser history.",
  category: "browser",
  parameters: z.object({}),
  requires: "browserTool",
  readOnly: true,
  handler: async (_args, ctx) => {
    ctx.emit({ type: "browser_forward" });
    return { ok: true, action: "forward" };
  },
});

export const browserReloadTool = defineTool({
  name: "browser_reload",
  description: "Reload the page currently shown in the in-app browser.",
  category: "browser",
  parameters: z.object({}),
  requires: "browserTool",
  readOnly: true,
  handler: async (_args, ctx) => {
    ctx.emit({ type: "browser_reload" });
    return { ok: true, action: "reload" };
  },
});

export const browserCloseTool = defineTool({
  name: "browser_close",
  description: "Close the in-app browser panel.",
  category: "browser",
  parameters: z.object({}),
  requires: "browserTool",
  handler: async (_args, ctx) => {
    ctx.emit({ type: "browser_close" });
    return { ok: true, closed: true };
  },
});

export const browserScreenshotTool = defineTool({
  name: "browser_screenshot",
  description: "Capture the current page. Without a headless browser installed this returns the page's metadata (title, description, headings, size) instead of an image.",
  category: "browser",
  parameters: z.object({ url: URL_FIELD.optional().describe("Page to describe; defaults to the open tab.") }),
  requires: "browserTool",
  readOnly: true,
  handler: async ({ url }, ctx): Promise<ToolResult> => {
    if (!url) return fail("No url was given and the server cannot see which page the in-app browser shows. Pass the page URL.", { screenshot: false });
    try {
      const res = await safeFetch(url, { ...options(ctx), headersOnly: false });
      const page = extractPage(res.text, res.url, res.status);
      return {
        ok: true,
        screenshot: false,
        url: res.url,
        note: "A screenshot needs a headless browser (Playwright), which is not installed; page metadata is returned instead.",
        status: res.status,
        title: page.title,
        description: page.description,
        headings: page.headings.slice(0, 20),
        bytes: res.bytesRead,
      };
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Could not read the page.");
    }
  },
});

export const browserFetchTool = defineTool({
  name: "browser_fetch",
  description: "Fetch a URL from the server (no CORS limits) and return its content as readable text (HTML is converted) or raw text. Use it to read pages that block embedding, API responses and raw files.",
  category: "browser",
  parameters: z.object({
    url: URL_FIELD,
    extractText: z.boolean().optional().describe("Convert HTML to readable text (default true). Set false to get the raw body."),
  }),
  requires: "webFetch",
  readOnly: true,
  handler: async ({ url, extractText }, ctx): Promise<ToolResult> => {
    try {
      const res = await safeFetch(url, options(ctx));
      const isHtml = res.contentType.includes("html") || res.contentType.includes("xml");
      const text = extractText === false || !isHtml ? truncate(res.text, 50_000) : htmlToText(res.text, 50_000);
      return { ok: true, url: res.url, status: res.status, contentType: res.contentType, text, truncated: res.truncated || text.includes("[truncated"), fromCache: res.fromCache };
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Could not fetch the URL.");
    }
  },
});

export const browserExtractTool = defineTool({
  name: "browser_extract",
  description: "Fetch a URL and parse it into structured data: title, description, headings, links and the main text. Prefer it over browser_fetch when you need the page's structure or its links.",
  category: "browser",
  parameters: z.object({ url: URL_FIELD, maxLinks: z.number().int().min(0).max(100).optional().describe("Maximum links to return (default 50).") }),
  requires: "webFetch",
  readOnly: true,
  handler: async ({ url, maxLinks }, ctx): Promise<ToolResult> => {
    try {
      const res = await safeFetch(url, options(ctx));
      const page = extractPage(res.text, res.url, res.status);
      return {
        ok: true,
        url: page.url,
        status: page.status,
        title: page.title,
        description: page.description,
        siteName: page.siteName,
        headings: page.headings.slice(0, 40),
        links: page.links.slice(0, maxLinks ?? 50),
        text: truncate(page.text, 30_000),
        wordCount: page.wordCount,
      };
    } catch (err) {
      return fail(err instanceof Error ? err.message : "Could not extract the page.");
    }
  },
});

export const BROWSER_TOOLS = [browserOpenTool, browserNavigateTool, browserBackTool, browserForwardTool, browserReloadTool, browserScreenshotTool, browserFetchTool, browserExtractTool, browserCloseTool];

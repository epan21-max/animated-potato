/**
 * Server-side fetch with SSRF protection, used by the agent's browser tools and
 * by /api/browser/fetch. Every hop of a redirect is validated again and the
 * connection is pinned to an address that passed the check (custom `lookup`),
 * so a hostname cannot resolve to a public IP for the check and to a private
 * one for the connection (DNS rebinding).
 */
import { lookup as dnsLookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { isDomainAllowed, type Settings } from "@/lib/settings/schema";
import { AppError } from "@/lib/errors";

export const FETCH_MAX_BYTES = 5 * 1024 * 1024;
export const FETCH_DEFAULT_TIMEOUT_MS = 15_000;
const CACHE_TTL_MS = 5 * 60_000;
const MAX_REDIRECTS = 5;
const BROWSER_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 CodePilot/2.1";

export interface SafeFetchResult {
  url: string;
  status: number;
  headers: Record<string, string>;
  contentType: string;
  text: string;
  truncated: boolean;
  fromCache: boolean;
  bytesRead: number;
}

/** A URL the browser tool refuses to open (bad input, not a server failure): answered as 400. */
export class FetchBlockedError extends AppError {
  constructor(message: string) {
    super("BAD_REQUEST", message);
    this.name = "FetchBlockedError";
  }
}

/** IPv4 / IPv6 literals and names that point at the machine or the local network. */
export function isPrivateAddress(address: string): boolean {
  const a = address.toLowerCase().replace(/^\[|\]$/g, "");
  if (a.startsWith("::ffff:")) return isPrivateAddress(a.slice(7));
  if (a === "::" || a === "::1") return true;
  if (a.startsWith("fe80:") || a.startsWith("fc") || a.startsWith("fd")) return true; // link-local / unique local
  if (a.includes(":")) return a.startsWith("::"); // any other IPv6 (public, multicast, NAT64) passes; `::` prefixes were handled above
  const parts = a.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a1, a2] = parts;
  if (a1 === 0 || a1 === 10 || a1 === 127) return true;
  if (a1 === 169 && a2 === 254) return true;
  if (a1 === 172 && a2 >= 16 && a2 <= 31) return true;
  if (a1 === 192 && a2 === 168) return true;
  if (a1 === 100 && a2 >= 64 && a2 <= 127) return true; // CGNAT
  if (a1 >= 224) return true; // multicast + reserved
  return false;
}

export function isLocalhostName(host: string): boolean {
  const h = host.toLowerCase();
  return h === "localhost" || h.endsWith(".localhost") || h === "0.0.0.0" || h === "[::1]" || h === "::1";
}

export interface ValidateUrlOptions {
  allowLocalhost?: boolean;
  allowedDomains?: string[];
  blockedDomains?: string[];
}

/**
 * Parse and validate a URL: http(s) only, a host, no credentials, domain policy,
 * and no private/internal address (unless localhost is explicitly allowed).
 * Returns the hostname to resolve (literal IPs are checked directly).
 */
export async function validateUrl(raw: string, opts: ValidateUrlOptions = {}): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchBlockedError(`"${truncate(raw, 120)}" is not a valid URL.`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new FetchBlockedError(`Only http and https URLs can be opened (${url.protocol} is not allowed).`);
  }
  if (!url.hostname) throw new FetchBlockedError("The URL has no host.");
  if (url.username || url.password) throw new FetchBlockedError("URLs with credentials are not allowed.");

  const host = url.hostname;
  const bare = host.replace(/^\[|\]$/g, "");
  if (!isDomainAllowed(bare, opts.allowedDomains ?? [], opts.blockedDomains ?? [])) {
    throw new FetchBlockedError(`"${bare}" is not on the list of domains the browser tool may open. Adjust the domain lists in Settings → Capabilities.`);
  }

  const local = isLocalhostName(bare);
  if (local) {
    if (!opts.allowLocalhost) throw new FetchBlockedError("localhost and loopback addresses are blocked. Enable \"Allow localhost\" in Settings → Capabilities to open them.");
    return url;
  }
  if (isIP(bare)) {
    if (isPrivateAddress(bare)) throw new FetchBlockedError("Internal and private network addresses are blocked.");
    return url;
  }
  const records = await lookupAll(bare).catch(() => {
    throw new FetchBlockedError(`Could not resolve "${bare}".`);
  });
  if (records.length === 0) throw new FetchBlockedError(`Could not resolve "${bare}".`);
  for (const r of records) {
    if (isPrivateAddress(r.address)) throw new FetchBlockedError(`"${bare}" resolves to an internal address (${r.address}); the browser tool only opens public sites.`);
  }
  return url;
}

function lookupAll(host: string): Promise<{ address: string; family: number }[]> {
  return new Promise((resolve, reject) => {
    dnsLookup(host, { all: true, verbatim: true }, (err: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => (err ? reject(err) : resolve(addresses)));
  });
}

type LookupCallback = ((err: NodeJS.ErrnoException | null, address: string, family: number) => void) & ((err: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => void);

/**
 * `lookup` implementation for http.request that resolves fresh and hands back
 * only public addresses, so the connection can never be steered to a private
 * address after the pre-check (DNS rebinding). Node calls it with `{ all: true }`
 * when autoSelectFamily is on (default since Node 20) and `{ all: false }`
 * otherwise; both shapes are answered.
 */
function safeLookup() {
  return (_hostname: string, options: { all?: boolean }, callback: LookupCallback) => {
    dnsLookup(_hostname, { all: true, verbatim: true }, (err: NodeJS.ErrnoException | null, records: { address: string; family: number }[]) => {
      if (err) return options?.all ? callback(err, []) : callback(err, "", 4);
      const hits = records.filter((r) => !isPrivateAddress(r.address));
      if (hits.length === 0) {
        const e: NodeJS.ErrnoException = new Error("Refusing to connect to a private address");
        e.code = "ESSRF";
        return options?.all ? callback(e, []) : callback(e, "", 4);
      }
      if (options?.all) return callback(null, hits);
      callback(null, hits[0].address, hits[0].family);
    });
  };
}

async function resolveAll(host: string): Promise<Set<string>> {
  const bare = host.replace(/^\[|\]$/g, "");
  if (isIP(bare)) return new Set([bare.toLowerCase()]);
  const records = await lookupAll(bare);
  return new Set(records.map((r) => r.address.toLowerCase()));
}

export interface SafeFetchOptions extends ValidateUrlOptions {
  timeoutMs?: number;
  maxBytes?: number;
  /** Resolve as soon as the headers arrive (used for the embeddability check). */
  headersOnly?: boolean;
  noCache?: boolean;
  settings?: Pick<Settings, "capabilities">;
}

const cache = new Map<string, { expires: number; value: SafeFetchResult }>();

export function clearFetchCache() {
  cache.clear();
}

/** Build the SSRF options from the app settings (domain lists, localhost, timeout). */
export function fetchOptionsFromSettings(capabilities: Settings["capabilities"]): ValidateUrlOptions & { timeoutMs: number } {
  return {
    allowLocalhost: capabilities.allowLocalhost,
    allowedDomains: capabilities.browserAllowedDomains,
    blockedDomains: capabilities.browserBlockedDomains,
    timeoutMs: capabilities.webFetchTimeout * 1000,
  };
}

function requestOnce(url: URL, _resolved: Set<string>, opts: SafeFetchOptions): Promise<{ status: number; headers: Record<string, string>; body: Buffer; truncated: boolean }> {
  return new Promise((resolve, reject) => {
    const isHttps = url.protocol === "https:";
    const mod = isHttps ? https : http;
    const lookup = safeLookup();
    type Outcome = { status: number; headers: Record<string, string>; body: Buffer; truncated: boolean };
    let settled = false;
    const settle = (value: Outcome) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      reject(err);
    };
    const req = mod.request(
      {
        protocol: url.protocol,
        hostname: url.hostname.replace(/^\[|\]$/g, ""),
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: "GET",
        headers: {
          "User-Agent": BROWSER_UA,
          Accept: opts.headersOnly ? "*/*" : "text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
          "Accept-Encoding": "identity",
        },
        lookup: lookup as never,
        // Do not reuse sockets between targets: the guarded lookup must run for every request.
        agent: false,
      } as never,
      (res) => {
        const headers: Record<string, string> = {};
        for (const [k, v] of Object.entries(res.headers)) headers[k] = Array.isArray(v) ? v.join(", ") : (v ?? "");
        const status = res.statusCode ?? 0;
        if (opts.headersOnly) {
          res.destroy();
          settle({ status, headers, body: Buffer.alloc(0), truncated: true });
          return;
        }
        const chunks: Buffer[] = [];
        let total = 0;
        const limit = opts.maxBytes ?? FETCH_MAX_BYTES;
        res.on("data", (chunk: Buffer) => {
          if (total >= limit) return;
          const room = limit - total;
          chunks.push(chunk.length > room ? chunk.subarray(0, room) : chunk);
          total += chunk.length;
          if (total >= limit) {
            res.destroy();
            settle({ status, headers, body: Buffer.concat(chunks), truncated: true });
          }
        });
        res.on("end", () => settle({ status, headers, body: Buffer.concat(chunks), truncated: false }));
        res.on("error", fail);
      },
    );
    req.on("error", fail);
    const timer = setTimeout(() => req.destroy(new Error(`The request timed out after ${Math.round((opts.timeoutMs ?? FETCH_DEFAULT_TIMEOUT_MS) / 1000)}s.`)), opts.timeoutMs ?? FETCH_DEFAULT_TIMEOUT_MS);
    req.on("close", () => clearTimeout(timer));
    req.end();
  });
}

/** Fetch a public URL with redirect validation, size and timeout limits and a 5-minute cache. */
export async function safeFetch(raw: string, opts: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const cacheKey = `${raw}|${opts.headersOnly ? "h" : "b"}|${opts.maxBytes ?? FETCH_MAX_BYTES}`;
  if (!opts.noCache && !opts.headersOnly) {
    const hit = cache.get(cacheKey);
    if (hit && hit.expires > Date.now()) return { ...hit.value, fromCache: true };
  }
  let current = await validateUrl(raw, opts);
  let result: { status: number; headers: Record<string, string>; body: Buffer; truncated: boolean };
  for (let hop = 0; ; hop += 1) {
    const resolved = await resolveAll(current.hostname);
    for (const address of resolved) {
      if (isPrivateAddress(address) && !(opts.allowLocalhost && isLocalhostName(current.hostname))) {
        throw new FetchBlockedError("Internal and private network addresses are blocked.");
      }
    }
    result = await requestOnce(current, resolved, opts);
    const location = result.headers.location;
    if (location && [301, 302, 303, 307, 308].includes(result.status)) {
      if (hop >= MAX_REDIRECTS) throw new FetchBlockedError("Too many redirects.");
      current = await validateUrl(new URL(location, current).toString(), opts);
      continue;
    }
    break;
  }
  const contentType = (result.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
  const text = result.body.toString("utf8");
  const value: SafeFetchResult = {
    url: current.toString(),
    status: result.status,
    headers: result.headers,
    contentType,
    text,
    truncated: result.truncated || text.length > (opts.maxBytes ?? FETCH_MAX_BYTES),
    fromCache: false,
    bytesRead: result.body.length,
  };
  if (!opts.headersOnly) {
    cache.set(cacheKey, { expires: Date.now() + CACHE_TTL_MS, value });
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
  }
  return value;
}

/* -------------------------------------------------------------------------- */
/*  HTML helpers                                                               */
/* -------------------------------------------------------------------------- */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", copy: "©", laquo: "«", raquo: "»", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", eacute: "é", egrave: "è", agrave: "à", ccedil: "ç", uuml: "ü", ouml: "ö", auml: "ä", szlig: "ß", ntilde: "ñ" };

export function decodeEntities(text: string): string {
  return text.replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10))).replace(/&([a-z]+);/gi, (m, name: string) => ENTITIES[name.toLowerCase()] ?? m);
}

function stripTags(html: string): string {
  return html.replace(/<[^>]+>/g, "");
}

/** Remove scripts, styles and other non-content; keep structure markers for text conversion. */
function cleanHtml(html: string): string {
  return html
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, "")
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, "")
    .replace(/<template\b[\s\S]*?<\/template>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "");
}

/** HTML -> readable text: block boundaries become line breaks, whitespace is collapsed. */
export function htmlToText(html: string, maxChars = 50_000): string {
  let s = cleanHtml(html);
  s = s.replace(/\s*(?:<\/p>|<br\s*\/?>|<\/div>|<\/li>|<\/h[1-6]>|<\/tr>|<\/section>|<\/article>|<\/header>|<\/footer>|<\/blockquote>|<\/pre>|<\/dd>|<\/dt>)\s*/gi, "\n");
  s = s.replace(/<li\b[^>]*>/gi, "• ");
  s = s.replace(/<h([1-6])\b[^>]*>/gi, (_, level: string) => `\n${"#".repeat(Number(level))} `);
  s = stripTags(s);
  s = decodeEntities(s);
  return truncate(s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").split("\n").map((l) => l.replace(/\s+/g, " ").trim()).join("\n").trim(), maxChars);
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n… [truncated ${text.length - max} characters]`;
}

export interface ExtractedPage {
  url: string;
  status: number;
  title: string;
  description: string;
  siteName: string;
  headings: { level: number; text: string }[];
  links: { text: string; href: string }[];
  text: string;
  wordCount: number;
}

/** Structured view of a page: metadata, headings, links and the main text. */
export function extractPage(html: string, baseUrl: string, status = 200): ExtractedPage {
  const head = html.match(/<head\b[\s\S]*?<\/head>/i)?.[0] ?? html.slice(0, 5000);
  const meta = (name: string) => decodeEntities(head.match(new RegExp(`<meta\\b[^>]*(?:name|property|http-equiv)\\s*=\\s*["']${name}["'][^>]*>`, "i"))?.[0].match(/content\s*=\s*["']([^"']*)["']/i)?.[1] ?? "").trim();
  const title = decodeEntities(head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const base = (() => {
    try {
      return new URL(baseUrl);
    } catch {
      return null;
    }
  })();
  const abs = (href: string) => {
    try {
      return base ? new URL(href, base).toString() : href;
    } catch {
      return href;
    }
  };
  const headings: ExtractedPage["headings"] = [];
  const seen = new Set<string>();
  for (const m of html.matchAll(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) {
    const text = decodeEntities(stripTags(m[2])).replace(/\s+/g, " ").trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    headings.push({ level: Number(m[1]), text: text.slice(0, 200) });
    if (headings.length >= 60) break;
  }
  const links: ExtractedPage["links"] = [];
  const seenLinks = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = abs(m[1].trim());
    if (!/^https?:/i.test(href) || seenLinks.has(href)) continue;
    seenLinks.add(href);
    const text = decodeEntities(stripTags(m[2])).replace(/\s+/g, " ").trim() || href;
    links.push({ text: text.slice(0, 120), href });
    if (links.length >= 100) break;
  }
  const main = html.match(/<main\b[\s\S]*?<\/main>/i)?.[0] ?? html.match(/<article\b[\s\S]*?<\/article>/i)?.[0] ?? html.match(/<body\b[\s\S]*?<\/body>/i)?.[0] ?? html;
  const text = htmlToText(main, 60_000);
  return {
    url: baseUrl,
    status,
    title: title || "(no title)",
    description: (meta("description") || meta("og:description") || meta("twitter:description")).slice(0, 500),
    siteName: meta("og:site_name"),
    headings,
    links,
    text,
    wordCount: text.split(/\s+/).filter(Boolean).length,
  };
}

export interface EmbedCheck {
  url: string;
  /** `null` when the headers could not be fetched (the client falls back to a load timeout). */
  embeddable: boolean | null;
  reason?: string;
  status?: number;
  title?: string;
}

/**
 * Decide whether a page may be framed by another origin, from its response headers:
 * `X-Frame-Options: DENY|SAMEORIGIN` and a CSP `frame-ancestors` without `*` block embedding.
 */
export async function checkEmbeddable(raw: string, opts: SafeFetchOptions = {}): Promise<EmbedCheck> {
  try {
    const res = await safeFetch(raw, { ...opts, headersOnly: true, timeoutMs: Math.min(opts.timeoutMs ?? 8000, 8000) });
    const xfo = (res.headers["x-frame-options"] ?? "").toUpperCase();
    const csp = res.headers["content-security-policy"] ?? "";
    const ancestors = csp.match(/frame-ancestors\s+([^;]*)/i)?.[1]?.trim().toLowerCase();
    if (xfo.includes("DENY")) return { url: res.url, embeddable: false, reason: "X-Frame-Options: DENY", status: res.status };
    if (xfo.includes("SAMEORIGIN")) return { url: res.url, embeddable: false, reason: "X-Frame-Options: SAMEORIGIN", status: res.status };
    if (ancestors !== undefined && !ancestors.split(/\s+/).includes("*")) return { url: res.url, embeddable: false, reason: `Content-Security-Policy: frame-ancestors ${ancestors}`, status: res.status };
    return { url: res.url, embeddable: true, status: res.status };
  } catch (err) {
    if (err instanceof FetchBlockedError) return { url: raw, embeddable: false, reason: err.message };
    return { url: raw, embeddable: null, reason: err instanceof Error ? err.message : "Could not read the headers" };
  }
}

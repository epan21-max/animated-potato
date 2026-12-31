/**
 * Dependency-free checks for the v2 building blocks: SKILL.md parsing, ZIP safety,
 * file detection, artifact detection, HTML bundling and the export document.
 * Run with: pnpm test:v2
 */
import assert from "node:assert/strict";
import AdmZip from "adm-zip";
import { parseSkillMd, validateSkillMd, stringifySkillMd } from "../lib/skills/skillMdParser";
import { inspectZip, assertSafeEntryName } from "../lib/zip/inspect";
import { detectFile, sniffMime } from "../lib/upload/mimeDetect";
import { detectArtifacts, splitMarkdown, requestedFilenames, normalizeVirtualPath } from "../lib/artifacts/detector";
import { bundleHtml, PREVIEW_CSP, injectHead } from "../lib/artifacts/htmlBundle";
import { describeAttachmentIssues, filePromptText } from "../lib/ai/attachmentText";
import { fuzzyScore } from "../lib/utils";
import { toMarkdown } from "../lib/conversations/export";
import { buildTranscript } from "../lib/conversations/summarize";
import type { ChatFileRecord } from "../lib/ai/protocol";

function errorCode(fn: () => unknown): string {
  try {
    fn();
    return "NONE";
  } catch (err) {
    return (err as { code?: string }).code ?? `THROW:${(err as Error).message}`;
  }
}

/** Build an archive in memory. adm-zip sanitises names passed to addFile, so hostile names are set afterwards. */
function zip(entries: { name: string; data: Buffer; attr?: number }[]): Buffer {
  const z = new AdmZip();
  entries.forEach((e, i) => {
    z.addFile(`entry${i}`, e.data);
    const entry = z.getEntry(`entry${i}`)!;
    entry.entryName = e.name;
    if (e.attr !== undefined) entry.header.attr = e.attr;
  });
  return z.toBuffer();
}

const SKILL_MD = `---
name: code-review
displayName: Code Reviewer
description: Reviews code for bugs.
category: analysis
icon: ShieldCheck
triggers:
  - review
autoInvoke: true
tags: [security]
---
# Code Reviewer

Review the code. Never use emoji.
`;

function testSkillMd() {
  const parsed = parseSkillMd(SKILL_MD);
  const { value, errors } = validateSkillMd(parsed.data);
  assert.ok(value, "valid frontmatter parses");
  assert.equal(errors, undefined);
  assert.equal(value!.icon, "shield-check", "PascalCase lucide names are normalised to kebab-case");
  assert.equal(value!.category, "analysis");
  assert.deepEqual(value!.triggers, ["review"]);
  assert.deepEqual(value!.tags, ["security"]);
  assert.ok(parsed.body.startsWith("# Code Reviewer"), "body is the markdown after the frontmatter");

  const missing = validateSkillMd(parseSkillMd("---\nname: x-skill\n---\nbody").data);
  assert.ok(missing.errors, "missing required fields are reported");
  for (const f of ["displayName", "description", "category", "icon"]) assert.ok(missing.errors![f], `reports ${f}`);

  const badCategory = validateSkillMd({ ...parsed.data, category: "nope" }).errors;
  assert.ok(badCategory?.category, "unknown category is rejected");

  const roundTrip = parseSkillMd(stringifySkillMd({ name: "x", displayName: "X", description: "d", category: "docs", icon: "file-text", triggers: ["a b"], autoInvoke: false }, "Body text"));
  assert.equal(roundTrip.body.trim(), "Body text");
  assert.deepEqual(roundTrip.data.triggers, ["a b"]);
  const unknownIcon = validateSkillMd({ ...parsed.data, icon: "NotAnIcon" });
  assert.equal(unknownIcon.value!.icon, "puzzle", "unknown icons fall back to puzzle with a warning");
  assert.ok(unknownIcon.warnings?.length);
  console.log("SKILL.md parser: required fields, icon normalisation, round trip -> PASS");
}

function testZipSafety() {
  const md = Buffer.from(SKILL_MD);
  assert.equal(errorCode(() => assertSafeEntryName("../etc/passwd")), "PATH_TRAVERSAL");
  assert.equal(errorCode(() => assertSafeEntryName("a/../../b")), "PATH_TRAVERSAL");
  assert.equal(errorCode(() => assertSafeEntryName("/absolute")), "PATH_TRAVERSAL");
  assert.equal(errorCode(() => assertSafeEntryName("C:\\windows\\x")), "PATH_TRAVERSAL");
  assert.equal(errorCode(() => assertSafeEntryName("%2e%2e/x")), "PATH_TRAVERSAL");
  assert.equal(assertSafeEntryName("./a/b/./c.txt"), "a/b/c.txt", "safe paths are normalised");

  const ok = inspectZip(zip([{ name: "SKILL.md", data: md }, { name: "scripts/a.js", data: Buffer.from("x") }]));
  assert.deepEqual(ok.map((e) => e.path).sort(), ["SKILL.md", "scripts/a.js"]);
  assert.equal(errorCode(() => inspectZip(zip([{ name: "SKILL.md", data: md }, { name: "../evil", data: Buffer.from("x") }]))), "PATH_TRAVERSAL");
  assert.equal(errorCode(() => inspectZip(zip([{ name: "SKILL.md", data: md }, { name: "link.md", data: Buffer.from("x"), attr: (0o120777 << 16) >>> 0 }]))), "INVALID_ZIP", "symlink entries are rejected");
  assert.equal(errorCode(() => inspectZip(zip([{ name: "SKILL.md", data: md }, { name: "big.bin", data: Buffer.alloc(5 * 1024 * 1024 + 1) }]))), "FILE_TOO_LARGE");
  assert.equal(
    errorCode(() => inspectZip(zip(Array.from({ length: 101 }, (_, i) => ({ name: `f${i}`, data: Buffer.from("x") }))))),
    "INVALID_ZIP",
    "more than 100 files is rejected",
  );
  assert.equal(errorCode(() => inspectZip(Buffer.from("definitely not a zip"))), "INVALID_ZIP", "non-zip bytes are rejected");
  console.log("ZIP safety: traversal, symlink, oversize, file count, corrupt archive -> PASS");
}

function testFileDetection() {
  assert.equal(sniffMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image/png");
  assert.equal(sniffMime(Buffer.from("%PDF-1.7\n")), "application/pdf");
  assert.equal(sniffMime(Buffer.from([0x50, 0x4b, 0x03, 0x04])), "application/zip");
  assert.equal(sniffMime(Buffer.from("plain text")), null);

  const ts = detectFile("greet.ts", Buffer.from("export const a = 1;\n"));
  assert.equal(ts.kind, "code");
  assert.equal(ts.mimeType.startsWith("text/"), true, ".ts is never video/mp2t");
  assert.equal(ts.text, "export const a = 1;\n");

  assert.equal(detectFile("pixel.png", Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(8)])).kind, "image");
  assert.equal(errorCode(() => detectFile("fake.png", Buffer.from("this is not a png"))), "UNSUPPORTED_FILE", "extension/content mismatch is rejected");
  assert.equal(errorCode(() => detectFile("binary.ts", Buffer.from([0, 1, 2, 0]))), "UNSUPPORTED_FILE", "binary bytes under a text extension are rejected");
  assert.equal(errorCode(() => detectFile("program.exe", Buffer.from("MZ"))), "UNSUPPORTED_FILE", "unknown extensions are rejected");
  assert.equal(errorCode(() => detectFile("big.txt", Buffer.alloc(5 * 1024 * 1024 + 1, 0x61))), "FILE_TOO_LARGE");
  console.log("File detection: magic bytes, MIME by extension, mismatch and size limits -> PASS");
}

function testArtifactDetection() {
  const file = (lines: number) => Array.from({ length: lines }, (_, i) => `  <p>line ${i + 1}</p>`).join("\n");
  const content = [
    "Intro paragraph.",
    "",
    "```tsx filename=\"app.tsx\"",
    file(20),
    "```",
    "",
    "### utils/helpers.py",
    "",
    "```python",
    file(20),
    "```",
    "",
    "```js",
    "// src/index.js",
    file(20),
    "```",
    "",
    "```html title=\"index.html\"",
    file(20),
    "```",
    "",
    "```ts",
    "// short.ts",
    "const a = 1;",
    "```",
    "",
    "```ts",
    "// tiny.ts",
    "const b = 2;",
    "```",
  ].join("\n");

  const segments = splitMarkdown(content);
  assert.equal(segments.filter((s) => s.type === "code").length, 6, "every fenced block is split out");
  assert.equal(segments.filter((s) => s.type === "md").length > 0, true);

  const found = detectArtifacts(content, { minLines: 15 });
  assert.deepEqual(found.map((f) => f.path), ["/app.tsx", "/utils/helpers.py", "/src/index.js", "/index.html"], "fence attr, heading, first-line comment and title are all detected");
  assert.equal(found[0].explicit, false);
  assert.equal(found[1].language, "python");

  const explicit = detectArtifacts(content, { minLines: 15, requested: ["short.ts"] });
  assert.ok(explicit.some((f) => f.path === "/short.ts" && f.explicit), "a file the user asked for skips the line threshold");
  assert.ok(!explicit.some((f) => f.path === "/tiny.ts"), "short unnamed blocks stay out");

  assert.deepEqual(requestedFilenames("tolong buat file index.html untuk saya dan create file app.py"), ["index.html", "app.py"]);
  assert.equal(normalizeVirtualPath("./src//a/b.ts"), "/src/a/b.ts");
  assert.equal(detectArtifacts("no code here").length, 0);

  // Streaming: an unterminated fence is still a code segment, so the badge can appear once the name is known.
  const partial = splitMarkdown("```html\n<!-- index.html -->\n<p>a</p>");
  assert.equal(partial.filter((s) => s.type === "code").length, 1);
  console.log("Artifact detection: fence attributes, comments, headings, explicit requests -> PASS");
}

function testHtmlBundle() {
  const html = `<!doctype html><html><head><title>T</title><link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="https://cdn.example.com/x.css"></head><body><script src="/app.js"></script><script>console.log("inline")</script></body></html>`;
  const { doc, inlined } = bundleHtml(html, [
    { path: "/style.css", content: "h1{color:red}" },
    { path: "/app.js", content: "console.log('app')" },
  ], "/index.html");
  assert.ok(doc.includes("<style") && doc.includes("h1{color:red}"), "sibling CSS is inlined");
  assert.ok(!doc.includes('href="./style.css"'), "the inlined link tag is gone");
  assert.ok(doc.includes("https://cdn.example.com/x.css"), "external stylesheet links are kept");
  assert.ok(doc.includes("console.log('app')") && !doc.includes('src="/app.js"'), "sibling JS is inlined");
  assert.ok(doc.includes('console.log("inline")'), "inline scripts survive");
  assert.deepEqual(inlined.sort(), ["/app.js", "/style.css"]);
  const head = doc.indexOf("<head>") + "<head>".length;
  assert.ok(doc.slice(head, head + 60).includes("Content-Security-Policy"), "CSP meta is the first thing in <head>");
  assert.ok(doc.indexOf("Content-Security-Policy") < doc.indexOf("<title>"), "CSP precedes every resource");
  assert.ok(doc.includes("__cp"), "console bridge is injected");
  assert.ok(!PREVIEW_CSP.includes("frame-ancestors"), "meta CSPs cannot carry frame-ancestors");
  const bare = injectHead("<p>no head</p>");
  assert.ok(bare.startsWith("<!doctype html>") && bare.includes("<head>"));
  // Inline content cannot close its host element early (a "</style>" inside a stylesheet stays inert).
  const escaped = bundleHtml('<html><head><link rel="stylesheet" href="/a.css"></head><body><script src="/b.js"></script></body></html>', [
    { path: "/a.css", content: "h1{} </style><script>alert(1)</script>" },
    { path: "/b.js", content: 'const s = "</script><script>alert(2)</script>";' },
  ], "/index.html").doc;
  assert.equal((escaped.match(/<\/style>/g) || []).length, 1, "only the real closing style tag remains");
  // Inside a <style> element only "</style" can end the element; "</script" there is inert text.
  assert.ok(escaped.includes("<\\/style><script>alert(1)</script>"), "closing style tags inside CSS are escaped");
  // Three literal "</script>" remain: the injected console bridge, the inert one inside the stylesheet, and the b.js block's own closing tag.
  assert.equal((escaped.match(/<\/script>/g) || []).length, 3, "bridge + inert stylesheet text + real closing tag");
  assert.ok(escaped.includes("<\\/script><script>alert(2)<\\/script>"), "closing tags inside JS strings are escaped");
  console.log("HTML bundle: CSS/JS inlining, CSP first, console bridge -> PASS");
}

function testAttachmentText() {
  const file = (patch: Partial<ChatFileRecord>): ChatFileRecord => ({ id: "f", filename: "a.ts", size: 10, mimeType: "text/plain", kind: "code", previewUrl: null, content: "const a = 1", extractedFiles: [], createdAt: "" , ...patch });
  assert.ok(filePromptText(file({})).includes('<attached_file name="a.ts" type="code">'));
  assert.ok(filePromptText(file({ kind: "pdf", content: "x".repeat(60 * 1024), pages: 3 })).includes("[... 10KB truncated"), "PDF text is capped at 50KB in the prompt");
  assert.ok(filePromptText(file({ kind: "audio", content: null, mimeType: "audio/mpeg" })).includes("[Audio attached: a.ts, size 10, duration unknown]"));
  const issues = describeAttachmentIssues([file({ kind: "image", content: null }), file({ kind: "audio", content: null })], false);
  assert.deepEqual(issues.map((i) => i.code), ["vision", "audio"]);
  assert.deepEqual(describeAttachmentIssues([file({ kind: "image", content: null })], true), []);
  console.log("Attachment text: file prompts, PDF cap, vision/audio warnings -> PASS");
}

function testMisc() {
  assert.ok(fuzzyScore("rvw", "Review my code") !== null, "fuzzy subsequence matches");
  assert.equal(fuzzyScore("zzz", "Review my code"), null);
  assert.ok((fuzzyScore("code", "encode here") ?? 0) < (fuzzyScore("code", "my code here") ?? 0), "word-start matches score higher than mid-word ones");

  const md = toMarkdown({
    version: 2,
    exportedAt: "2026-01-01T00:00:00.000Z",
    conversation: { id: "c", title: "My chat", model: "ryna/qwen3.8-flash", createdAt: "", updatedAt: "", summarized: false, summaryText: null },
    messages: [
      { id: "1", role: "user", content: "Hello", skills: [], model: null, inputTokens: null, outputTokens: null, toolCalls: [], edited: false, hidden: false, createdAt: "", files: [] },
      { id: "2", role: "assistant", content: "Hi there", skills: [], model: "ryna/qwen3.8-flash", inputTokens: 3, outputTokens: 2, toolCalls: [], edited: false, hidden: false, createdAt: "", files: [] },
    ],
    artifacts: [{ id: "a", conversationId: "c", name: "index.html", path: "/index.html", content: "<html></html>", language: "html", kind: "html", source: "llm", size: 13, versionCount: 0, createdAt: "", updatedAt: "" }],
  });
  assert.ok(md.includes("# My chat") && md.includes("## You") && md.includes("## CodePilot (ryna/qwen3.8-flash)") && md.includes("### /index.html"));

  assert.ok(buildTranscript([{ role: "user", content: "a".repeat(5000) }]).includes("[... truncated]"), "long messages are truncated for the summarizer");
  console.log("Fuzzy search, Markdown export, summarizer transcript -> PASS");
}

async function main() {
  testSkillMd();
  testZipSafety();
  testFileDetection();
  testArtifactDetection();
  testHtmlBundle();
  testAttachmentText();
  testMisc();
  console.log("\nAll v2 checks passed.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

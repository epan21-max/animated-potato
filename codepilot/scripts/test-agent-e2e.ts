/**
 * End-to-end checks for the Phase 2 agent and settings APIs against a running
 * dev server (NEXT_URL, default http://127.0.0.1:3000) that uses the mock router
 * (scripts/mock-router.ts). Run: `npx tsx scripts/test-agent-e2e.ts`
 * Optional: SKILL_ZIP=/path/to/package.zip exercises the skill-package scenario with a real package.
 */
import { readFileSync } from "node:fs";
import AdmZip from "adm-zip";
import type { SkillPackageInspection } from "@/lib/skills/install";

const BASE = process.env.NEXT_URL ?? "http://127.0.0.1:3000";
let passed = 0;
let failed = 0;

function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    console.log(`  FAIL ${name}${detail !== undefined ? ` — ${JSON.stringify(detail).slice(0, 400)}` : ""}`);
  }
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, init);
  const body = (await res.json().catch(() => ({}))) as T & { message?: string };
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${body.message ?? ""}`);
  return body;
}

async function stream(path: string, body: unknown, onEvent?: (e: Record<string, unknown>) => Promise<void>) {
  const res = await fetch(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok || !res.body) throw new Error(`${path} -> ${res.status} ${JSON.stringify(await res.json().catch(() => ({})))}`);
  // Parse frames as they arrive so confirmations can be answered while the run is still waiting.
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const events: Record<string, unknown>[] = [];
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let idx: number;
    while ((idx = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 2);
      const line = frame.split("\n").find((l) => l.startsWith("data:"));
      if (!line) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const e = JSON.parse(payload) as Record<string, unknown>;
        events.push(e);
        if (onEvent) await onEvent(e);
      } catch {
        /* ignore */
      }
    }
  }
  return events;
}

async function main() {
  console.log(`Agent e2e against ${BASE}`);
  const settings = await json<{ settings: Record<string, any>; tools: { name: string; default: string; permission: string }[]; apiKey: { configured: boolean } }>("/api/settings");
  check("GET /api/settings returns the nested document", settings.settings && settings.settings.agent && settings.settings.appearance);
  check("GET /api/settings lists 32 tools with permissions", settings.tools.length === 32, settings.tools.length);
  check("dangerous tools default to ask", settings.tools.find((t) => t.name === "delete_skill")?.default === "ask" && settings.tools.find((t) => t.name === "run_javascript")?.default === "ask");
  check("read-only tools default to allow", settings.tools.find((t) => t.name === "list_skills")?.default === "allow");

  const patched = await json<{ settings: any }>("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent: { maxSteps: 6 }, capabilities: { codeExecution: true }, modelDefaults: { fallbackChain: ["ryna/deepseek-v4-pro", "ryna/gemini-3.7-flash"] } }) });
  check("PATCH /api/settings persists nested values", patched.settings.agent.maxSteps === 6 && patched.settings.capabilities.codeExecution === true);
  const bad = await fetch(`${BASE}/api/settings`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appearance: { fontSize: 99 } }) });
  check("PATCH rejects invalid values (400)", bad.status === 400, bad.status);
  const badKey = await fetch(`${BASE}/api/settings`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ appearance: { nope: 1 } }) });
  check("PATCH rejects unknown keys (400)", badKey.status === 400, badKey.status);

  // Start from a clean slate for the skills the scenarios create.
  for (const name of ["js-review"]) {
    const existing = (await json<{ skills: { id: string; name: string }[] }>("/api/skills")).skills.find((s) => s.name === name);
    if (existing) await fetch(`${BASE}/api/skills/${existing.id}`, { method: "DELETE" });
  }

  // 1. create a skill through the agent
  console.log("\n[1] agent creates a skill");
  let events = await stream("/api/agent/run", { messages: [{ role: "user", content: "Please create a skill for reviewing JavaScript code" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false });
  const meta = events.find((e) => e.type === "meta") as { conversationId: string; assistantMessageId: string; runId: string };
  check("meta event has ids", Boolean(meta?.conversationId && meta.assistantMessageId && meta.runId));
  const steps = events.filter((e) => e.type === "step").map((e) => (e as any).step as { type: string; tool: string });
  check("create_skill ran (start + done)", steps.some((s) => s.tool === "create_skill" && s.type === "tool_start") && steps.some((s) => s.tool === "create_skill" && s.type === "tool_done"), steps);
  const tokens = events.filter((e) => e.type === "token").map((e) => (e as any).content).join("");
  check("final answer streamed", tokens.includes("js-review"), tokens.slice(0, 80));
  const done = events.find((e) => e.type === "done") as any;
  check("done event reports steps and tokens", done && done.steps === 1 && done.tokens.total > 0, done);
  const skills = await json<{ skills: { name: string }[] }>("/api/skills");
  check("skill is persisted and listed", skills.skills.some((s) => s.name === "js-review"));
  const conv = await json<{ messages: { role: string; isAgent?: boolean; agent?: { status: string; steps: { tool: string; type: string }[]; tokensUsed: number } }[] }>(`/api/conversations/${meta.conversationId}`);
  const agentMsg = conv.messages.find((m) => m.isAgent);
  check("assistant message persisted with isAgent + run (one step per tool call)", agentMsg?.agent?.status === "done" && agentMsg.agent.steps.length === 1 && agentMsg.agent.steps[0].type === "tool_done" && agentMsg.agent.tokensUsed > 0, agentMsg?.agent ? { status: agentMsg.agent.status, steps: agentMsg.agent.steps.map((x) => `${x.tool}:${x.type}`) } : null);
  check("AgentRun steps persisted in SQLite", (agentMsg?.agent?.steps as { tool: string }[] | undefined)?.some((s) => s.tool === "create_skill") === true);

  // 2. scenario 1: skill + browser open + fetch
  console.log("\n[2] scenario: skill + browser + fetch");
  events = await stream("/api/agent/run", { conversationId: meta.conversationId, messages: [{ role: "user", content: "Buatkan skill baru untuk code review JavaScript, lalu buka github.com dan review file yang ada di sana" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false });
  const tools2 = events.filter((e) => e.type === "step").map((e) => (e as any).step as { tool: string; type: string }).filter((s) => s.type === "tool_start").map((s) => s.tool);
  check("three tools ran in order", JSON.stringify(tools2) === JSON.stringify(["create_skill", "browser_open", "browser_fetch"]), tools2);
  const createStep = events.map((e) => (e as any).step).find((s) => s && s.tool === "create_skill" && s.type === "tool_error") as { error: string } | undefined;
  check("duplicate create_skill reports the clash to the model (ok:false)", createStep === undefined || /already exists/i.test(createStep.error), createStep?.error);
  const openStep = events.map((e) => (e as any).step).find((s) => s && s.tool === "browser_open" && (s.type === "tool_done" || s.type === "tool_error")) as { result: { embeddable: boolean; reason?: string; suggestion?: string } } | undefined;
  check("browser_open detected github.com blocks embedding and suggested browser_fetch", openStep?.result?.embeddable === false && /X-Frame-Options/.test(JSON.stringify(openStep.result)) && /browser_fetch/.test(openStep.result.suggestion ?? ""), openStep?.result ?? null);
  const actions = events.filter((e) => e.type === "action").map((e) => (e as any).action);
  check("browser_open action was emitted to the client", actions.some((a) => a.type === "browser_open" && a.url === "https://github.com/"), actions.map((a) => a.type));
  const fetchStep = events.map((e) => (e as any).step).find((s) => s && s.tool === "browser_fetch" && s.type === "tool_done") as { result: { ok: boolean; status: number; text: string } } | undefined;
  check("browser_fetch returned real page content", Boolean(fetchStep?.result?.ok && fetchStep.result.status === 200 && fetchStep.result.text.length > 100), fetchStep?.result ? { status: fetchStep.result.status, len: fetchStep.result.text.length } : null);
  const reasoning = events.filter((e) => e.type === "reasoning").map((e) => (e as any).content).join("");
  check("reasoning stream relayed", reasoning.length > 0, reasoning);
  const done2 = events.find((e) => e.type === "done") as any;
  check("multi-step run completes (3 steps)", done2?.steps === 3, done2);

  // 3. scenario 2: landing page
  console.log("\n[3] scenario: build a landing page");
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "Buatkan landing page untuk kopi" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false });
  const meta3 = events.find((e) => e.type === "meta") as any;
  const steps3 = events.filter((e) => e.type === "step").map((e) => (e as any).step as { tool: string; type: string; error?: string });
  const tools3 = steps3.filter((s) => s.type === "tool_start").map((s) => s.tool);
  check("project_create, 3x file_write, project_preview", JSON.stringify(tools3) === JSON.stringify(["project_create", "file_write", "file_write", "file_write", "project_preview"]), tools3);
  const failed3 = steps3.filter((s) => s.type === "tool_error");
  check("every build tool succeeded", failed3.length === 0, failed3.map((f) => `${f.tool}: ${f.error}`));
  check("workspace_open action emitted", events.some((e) => e.type === "action" && (e as any).action.type === "workspace_open" && (e as any).action.tab === "preview"));
  const previewUrl = ((events.map((e) => (e as any).step).find((s) => s && s.tool === "project_preview" && s.type === "tool_done") as { result: { previewUrl: string } })?.result.previewUrl) ?? "";
  const preview = await fetch(`${BASE}${previewUrl}`);
  const html = await preview.text();
  check("preview route serves HTML with inlined CSS", preview.status === 200 && html.includes("<style") && html.includes("Kopi Senja") && (preview.headers.get("content-security-policy") ?? "").startsWith("sandbox"), { status: preview.status, csp: preview.headers.get("content-security-policy")?.slice(0, 40) });
  check("preview <base> points into the preview route", html.includes(`<base href="/api/preview/${meta3.conversationId}/">`));
  const css = await fetch(`${BASE}/api/preview/${meta3.conversationId}/styles.css`);
  check("raw file served with the right content type", css.status === 200 && (css.headers.get("content-type") ?? "").includes("text/css"));
  const traversal = await fetch(`${BASE}/api/preview/${meta3.conversationId}/..%2F..%2Fpackage.json`);
  check("path traversal in preview is rejected", traversal.status === 400 || traversal.status === 404, traversal.status);
  const zip = await fetch(`${BASE}/api/workspace/${meta3.conversationId}/export`);
  const zipBuf = Buffer.from(await zip.arrayBuffer());
  check("project export returns a ZIP", zip.status === 200 && zipBuf.subarray(0, 2).toString() === "PK" && (zip.headers.get("content-disposition") ?? "").includes("attachment"), { size: zipBuf.length });
  const list = await json<{ files: { path: string }[]; project: { template: string } }>(`/api/workspace/${meta3.conversationId}`);
  check("workspace list shows the files and project", list.files.length === 3 && list.project.template === "static", list);

  // 4. dangerous tool: confirmation
  console.log("\n[4] dangerous tool needs confirmation");
  let confirmed = false;
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "Please delete the js-review skill" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false }, async (e) => {
    if (e.type === "awaiting_confirmation" && !confirmed) {
      confirmed = true;
      const r = await fetch(`${BASE}/api/agent/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: (e as any).callId, decision: "allow", always: true }) });
      check("confirm endpoint accepts allow+always", r.ok);
    }
  });
  check("awaiting_confirmation was emitted", confirmed);
  const stepTypes = events.filter((e) => e.type === "step").map((e) => (e as any).step.type);
  check("run continued after confirmation (confirmed -> tool_done)", stepTypes.includes("confirmed") && stepTypes.includes("tool_done"), stepTypes);
  const afterDelete = await json<{ skills: { name: string }[] }>("/api/skills");
  check("skill was deleted after confirmation", !afterDelete.skills.some((s) => s.name === "js-review"));
  const perm = await json<{ settings: any }>("/api/settings");
  check("always-allow persisted delete_skill=allow", perm.settings.agent.toolPermissions.delete_skill === "allow", perm.settings.agent.toolPermissions);

  // 5. rejection
  console.log("\n[5] rejection cancels the call");
  await json("/api/skills", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "js-review", displayName: "JS Reviewer", description: "Reviews JavaScript code for bugs and style issues.", systemPrompt: "You are a senior JavaScript reviewer. Report bugs, style issues and performance pitfalls with corrected snippets.", icon: "search-code", category: "analysis", triggers: ["javascript"] }) });
  await json("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent: { toolPermissions: { delete_skill: "ask" } } }) });
  let rejected = false;
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "Please delete the js-review skill" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false }, async (e) => {
    if (e.type === "awaiting_confirmation" && !rejected) {
      rejected = true;
      await fetch(`${BASE}/api/agent/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: (e as any).callId, decision: "reject" }) });
    }
  });
  const rejTypes = events.filter((e) => e.type === "step").map((e) => (e as any).step.type);
  check("rejected step recorded, tool not executed", rejTypes.includes("rejected") && !events.some((e) => (e as any).step?.tool === "delete_skill" && (e as any).step?.type === "tool_done"), rejTypes);
  const stillThere = await json<{ skills: { name: string }[] }>("/api/skills");
  check("skill still exists after rejection", stillThere.skills.some((s) => s.name === "js-review"));
  const unknown = await fetch(`${BASE}/api/agent/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: "nope", decision: "allow" }) });
  check("confirming an unknown call returns 404", unknown.status === 404);

  // 6. blocked tool
  console.log("\n[6] blocked tool is hidden from the model");
  await json("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent: { toolPermissions: { get_current_time: "block" } } }) });
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "loop forever please" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false });
  const blockedSteps = events.filter((e) => e.type === "step").map((e) => (e as any).step as { tool: string; type: string });
  check("blocked tool calls are reported as blocked, not executed", blockedSteps.length > 0 && blockedSteps.every((s) => s.type === "blocked" || s.type === "tool_error"), blockedSteps.slice(0, 3));
  await json("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent: { toolPermissions: {}, maxSteps: 3 } }) });

  // 7. max steps
  console.log("\n[7] max steps enforced server-side");
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "max steps loop please" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false });
  const done7 = events.find((e) => e.type === "done") as any;
  const starts7 = events.filter((e) => (e as any).step?.type === "tool_start").length;
  check("run stops at max steps (3)", done7?.stopped === "max_steps" && starts7 === 3, { stopped: done7?.stopped, starts: starts7 });
  const finalText = events.filter((e) => e.type === "token").map((e) => (e as any).content).join("");
  check("max-stops message explains the limit", /maximum of 3 steps/i.test(finalText), finalText.slice(0, 80));

  // 8. fallback chain on rate limit
  console.log("\n[8] fallback chain on 429");
  await json("/api/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent: { maxSteps: 10 } }) });
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "ratelimit test" }], model: "ryna/qwen3.8-flash", skills: [], autoInvoke: false });
  const modelEvent = events.find((e) => e.type === "model") as any;
  check("model switch event emitted", modelEvent?.model === "ryna/deepseek-v4-pro", modelEvent);
  check("fallback model answered", events.some((e) => e.type === "done"));
  const chatFallback = await stream("/api/chat", { messages: [{ role: "user", content: "ratelimit test" }], model: "ryna/qwen3.8-flash", skills: [], autoInvoke: false });
  check("plain chat route still works after settings refactor", chatFallback.some((e) => (e as any).done === true), chatFallback.map((e) => Object.keys(e)[0]).slice(-3));

  // 9. sandbox
  console.log("\n[9] run_javascript through the agent");
  let sandboxConfirmed = false;
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "Run this javascript: fib(10)" }], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false }, async (e) => {
    if (e.type === "awaiting_confirmation" && !sandboxConfirmed) {
      sandboxConfirmed = true;
      await fetch(`${BASE}/api/agent/confirm`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: (e as any).callId, decision: "allow" }) });
    }
  });
  const sandboxStep = events.map((e) => (e as any).step).find((s) => s && s.tool === "run_javascript" && s.type === "tool_done") as { result: { result: string; console: string[] } } | undefined;
  check("sandbox asked for confirmation", sandboxConfirmed);
  check("sandbox returned 55 and console output", sandboxStep?.result?.result === "55" && sandboxStep.result.console.some((l) => l.includes("computing")), sandboxStep?.result);

  // 10. SSRF guards
  console.log("\n[10] SSRF guards");
  for (const bad of ["http://127.0.0.1:3000/api/settings", "file:///etc/passwd", "http://169.254.169.254/latest/meta-data", "http://localhost:22", "javascript:alert(1)"]) {
    const r = await fetch(`${BASE}/api/browser/fetch?url=${encodeURIComponent(bad)}`);
    check(`fetch blocked: ${bad}`, r.status === 400 || r.status === 403, r.status);
  }
  const ext = await fetch(`${BASE}/api/browser/fetch?url=${encodeURIComponent("https://example.com/")}`);
  const extBody = (await ext.json()) as { status: number; text: string };
  check("public fetch works through the proxy", ext.status === 200 && extBody.status === 200 && extBody.text.includes("Example Domain"), extBody.status);
  const big = await fetch(`${BASE}/api/browser/fetch?url=${encodeURIComponent("https://github.com")}&extractText=0`);
  check("large page is capped", big.status === 200 && ((await big.json()) as { truncated: boolean }).truncated === true);
  const chk = await json<{ embeddable: boolean; reason?: string }>(`/api/browser/check?url=${encodeURIComponent("https://github.com")}`);
  check("embed check detects X-Frame-Options", chk.embeddable === false, chk);

  // 11. storage, data, backup, export
  console.log("\n[11] data & storage");
  const stats = await json<{ counts: { agentRuns: number; workspaceFiles: number; conversations: number }; fileSizeBytes: number }>("/api/storage/stats");
  check("storage stats are real", stats.counts.agentRuns >= 5 && stats.counts.workspaceFiles >= 3 && stats.fileSizeBytes > 0, stats.counts);
  const vacuum = await fetch(`${BASE}/api/storage/stats`, { method: "POST" });
  check("VACUUM endpoint answers", vacuum.status === 200);
  const backup = await fetch(`${BASE}/api/backup`);
  const backupBuf = Buffer.from(await backup.arrayBuffer());
  check("backup downloads the SQLite file", backup.status === 200 && backupBuf.subarray(0, 15).toString() === "SQLite format 3", backupBuf.subarray(0, 15).toString());
  const exportRes = await fetch(`${BASE}/api/settings/export`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ client: { appearance: { fontSize: 16 } } }) });
  const exportDoc = (await exportRes.json()) as { settings: any; conversations: unknown[]; skills: unknown[] };
  check("export includes settings (client + server), conversations, skills", exportDoc.settings.appearance.fontSize === 16 && exportDoc.settings.agent.maxSteps === 10 && exportDoc.conversations.length >= 5 && exportDoc.skills.length >= 7, { convs: exportDoc.conversations.length, skills: exportDoc.skills.length });
  const restoreBad = await fetch(`${BASE}/api/backup`, { method: "POST", body: (() => { const f = new FormData(); f.append("file", new Blob(["not sqlite"]), "x.db"); f.append("confirm", "DELETE"); return f; })() });
  check("restore rejects a non-SQLite file", restoreBad.status === 400, restoreBad.status);
  const cleared = await json<{ removed: { agentRuns: number } }>("/api/data/clear", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: "agentRuns" }) });
  check("clear agent runs keeps messages", cleared.removed.agentRuns >= 5, cleared.removed);
  const allNoConfirm = await fetch(`${BASE}/api/data/clear`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: "all" }) });
  check("clear all requires the DELETE confirmation", allNoConfirm.status === 400);


  // 12. skill packages (manual upload with review + agent install from a chat attachment)
  console.log("\n[12] skill packages");
  // SKILL_ZIP=<path> runs the scenario against a real package; otherwise a package with the
  // same shape as the reference one is built here: a folder, a SKILL.md that declares only
  // name + a long description, and extra files (including a binary one) under engine/.
  const pkgZip = process.env.SKILL_ZIP ? readFileSync(process.env.SKILL_ZIP) : (() => {
    const zip = new AdmZip();
    zip.addFile("stick-figure/SKILL.md", Buffer.from(`---\nname: stick-figure\ndescription: ${"Makes a code-animated stick-figure explainer reel. ".repeat(8).trim()}\n---\n\n# /stick-figure\n\nAnimate a stick figure explainer reel from the user's topic.\n`));
    zip.addFile("stick-figure/engine/make.sh", Buffer.from("#!/bin/sh\necho make\n"));
    zip.addFile("stick-figure/engine/template/audio/vo.wav", Buffer.alloc(2048, 1));
    return zip.toBuffer();
  })();
  const pkgForm = (extra: Record<string, string> = {}) => {
    const f = new FormData();
    f.append("file", new Blob([new Uint8Array(pkgZip)]), "stick-figure.zip");
    for (const [k, v] of Object.entries(extra)) f.append(k, v);
    return f;
  };
  const listNow = () => json<{ skills: { id: string; name: string; displayName: string; files: unknown[] }[] }>("/api/skills");
  for (const s of (await listNow()).skills.filter((x) => x.name === "stick-figure")) await fetch(`${BASE}/api/skills/${s.id}`, { method: "DELETE" });

  const inspectRes = await fetch(`${BASE}/api/skills/upload`, { method: "POST", body: pkgForm({ inspect: "1" }) });
  const inspection = ((await inspectRes.json()) as { inspection: SkillPackageInspection }).inspection;
  check("inspect: a SKILL.md with only name + description is accepted", inspectRes.status === 200 && Boolean(inspection) && Object.keys(inspection?.errors ?? {}).length === 0, inspection);
  check("inspect: displayName/category/icon are derived with warnings", inspection?.fields?.displayName === "Stick Figure" && ["displayName", "category", "icon"].every((f) => inspection.derived.includes(f as never)) && inspection.warnings.length >= 3, inspection?.derived);
  check("inspect: description longer than 300 characters accepted", (inspection?.fields?.description?.length ?? 0) > 300, inspection?.fields?.description?.length);
  check("inspect: nested folder resolved, package files listed", inspection?.root === "stick-figure" && inspection.files.some((f) => f.path === "SKILL.md") && inspection.files.some((f) => f.path.startsWith("engine/")) && inspection.skillMd.raw.includes("# /stick-figure"), inspection?.files.map((f) => f.path));
  check("inspect: nothing is written", !(await listNow()).skills.some((s) => s.name === "stick-figure"));

  const installRes = await fetch(`${BASE}/api/skills/upload`, { method: "POST", body: pkgForm({ fields: JSON.stringify({ displayName: "Stick Figure Reel", description: "Edited description for the stick figure reel skill." }) }) });
  const installed = (await installRes.json()) as { skill: { id: string; name: string; displayName: string; description: string; files: { path: string }[] }; created: boolean; fileCount: number; derived: string[] };
  check("install: 201 created with the package command name", installRes.status === 201 && installed.created === true && installed.skill?.name === "stick-figure", installed);
  check("install: edited displayName/description applied", installed.skill?.displayName === "Stick Figure Reel" && installed.skill?.description === "Edited description for the stick figure reel skill.", installed.skill?.displayName);
  check("install: every package file extracted", installed.fileCount === inspection.fileCount && Boolean(installed.skill?.files.some((f) => f.path === "engine/make.sh")), { installed: installed.fileCount, expected: inspection.fileCount });
  const rawDoc = await json<{ raw: string }>(`/api/skills/${installed.skill.id}/raw`);
  check("installed SKILL.md carries the edited frontmatter and the original prompt", /displayName: Stick Figure Reel/.test(rawDoc.raw) && /description: Edited description/.test(rawDoc.raw) && rawDoc.raw.includes("# /stick-figure"));
  check("installed skill appears in the skill list", (await listNow()).skills.some((s) => s.name === "stick-figure" && s.displayName === "Stick Figure Reel"));

  const dup = await fetch(`${BASE}/api/skills/upload`, { method: "POST", body: pkgForm() });
  const dupBody = (await dup.json()) as { action?: string; existing?: { displayName: string } };
  check("installing twice without overwrite returns 409 + action", dup.status === 409 && dupBody.action === "overwrite" && dupBody.existing?.displayName === "Stick Figure Reel", dupBody);
  const over = await fetch(`${BASE}/api/skills/upload`, { method: "POST", body: pkgForm({ overwrite: "true", fields: JSON.stringify({ description: "Overwritten description for the reel skill." }) }) });
  const overBody = (await over.json()) as { created: boolean; skill: { id: string; description: string } };
  check("overwrite replaces the existing skill in place", over.status === 200 && overBody.created === false && overBody.skill?.id === installed.skill.id && overBody.skill?.description === "Overwritten description for the reel skill.", overBody);
  const exp = await fetch(`${BASE}/api/skills/${installed.skill.id}/export`);
  const expBuf = Buffer.from(await exp.arrayBuffer());
  const exported = exp.ok ? (new AdmZip(expBuf).getEntry("SKILL.md")?.getData().toString("utf8") ?? "") : "";
  check("exported ZIP contains the edited SKILL.md", exp.status === 200 && expBuf.length > 0 && exported.includes("Overwritten description"), { status: exp.status, bytes: expBuf.length });
  const builtin = (await listNow()).skills.find((s) => (s as { builtin?: boolean }).builtin === true);
  if (builtin) {
    const badName = await fetch(`${BASE}/api/skills/upload`, { method: "POST", body: pkgForm({ fields: JSON.stringify({ name: builtin.name, overwrite: "true" }) }) });
    check(`a built-in command (/${builtin.name}) cannot be replaced`, badName.status === 409 || badName.status === 400, badName.status);
  }

  // Agent flow: the package is attached to a chat message, the agent inspects it and installs it.
  const up = await fetch(`${BASE}/api/chat/upload`, { method: "POST", body: pkgForm() });
  const uploaded = (await up.json()) as { file: { id: string; kind: string; content: string; extractedFiles: unknown[] } };
  check("chat upload stores the package as a ZIP attachment", up.status === 201 && uploaded.file?.kind === "zip" && uploaded.file.extractedFiles.length > 0, uploaded.file?.kind);
  check("attachment prompt carries the file id and the SKILL.md", Boolean(uploaded.file?.content?.includes(`<attached_zip id="${uploaded.file.id}"`)) && Boolean(uploaded.file?.content?.includes("# /stick-figure")));
  for (const s of (await listNow()).skills.filter((x) => x.name === "stick-figure")) await fetch(`${BASE}/api/skills/${s.id}`, { method: "DELETE" });
  events = await stream("/api/agent/run", { messages: [{ role: "user", content: "Tolong pasang skill dari zip ini" }], fileIds: [uploaded.file.id], model: "ryna/deepseek-v4-pro", skills: [], autoInvoke: false });
  const doneSteps = events.filter((e) => e.type === "step" && (e as any).step.type === "tool_done").map((e) => (e as any).step as { tool: string; result: Record<string, any> });
  const inspected = doneSteps.find((s) => s.tool === "inspect_skill_package")?.result;
  const agentInstall = doneSteps.find((s) => s.tool === "install_skill")?.result;
  check("agent inspected the package (file list + SKILL.md + derived fields)", inspected?.ok === true && inspected.fileCount === inspection.fileCount && String(inspected.skillMd?.raw).includes("# /stick-figure") && Array.isArray(inspected.derived), inspected && { fileCount: inspected.fileCount, derived: inspected.derived });
  check("agent installed it with its own displayName/description", agentInstall?.ok === true && agentInstall.created === true && agentInstall.skill?.displayName === "Stick Figure" && agentInstall.fileCount === inspection.fileCount, agentInstall);
  const stick = (await listNow()).skills.find((s) => s.name === "stick-figure");
  check("agent-installed skill is listed with all package files", Boolean(stick) && stick!.displayName === "Stick Figure" && stick!.files.length === inspection.fileCount, stick);
  check("agent run completed", events.some((e) => e.type === "done"));
  if (stick) await fetch(`${BASE}/api/skills/${stick.id}`, { method: "DELETE" });
  check("cleanup: stick-figure removed", !(await listNow()).skills.some((s) => s.name === "stick-figure"));
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

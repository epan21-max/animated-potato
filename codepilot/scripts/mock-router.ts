/**
 * OpenAI-compatible mock router for local end-to-end tests of CodePilot's chat
 * and agent features (no API key needed).
 *
 *   npx tsx scripts/mock-router.ts [port]          # default 4010
 *   IKEM_BASE_URL=http://127.0.0.1:4010/v1 IKEM_API_KEY=test npm run dev
 *
 * Scenarios are picked from keywords in the latest user message; the mock
 * streams scripted tool calls (split across several chunks, like real routers)
 * and then a final answer. Tool results are echoed back so the loop can be
 * verified, and a few failures can be provoked on demand.
 */
import { createServer } from "node:http";

const PORT = Number(process.argv[2] || 4010);
const MODELS = ["ryna/qwen3.8-flash", "ryna/deepseek-v4-pro", "ryna/grok-4.5", "ryna/mistral-5-nano", "ryna/gemini-3.7-flash", "ryna/deepseek-v4.1-flash-1214-free", "ryna/kimi-k2.7-code"];

interface Message {
  role: string;
  content: string | null | Array<{ type: string; text?: string }>;
  tool_calls?: { id: string; function: { name: string; arguments: string } }[];
  tool_call_id?: string;
}

interface Call {
  name: string;
  args: Record<string, unknown>;
}

function text(content: Message["content"]): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) return content.map((p) => p.text ?? "").join("");
  return "";
}

/** The id of the newest <attached_zip id="..."> tag across the user turns (skill package scenarios). */
function newestZipId(messages: Message[]): string | null {
  for (const m of [...messages].reverse()) {
    if (m.role !== "user") continue;
    const match = text(m.content).match(/<attached_zip id="([^"]+)"/);
    if (match) return match[1];
  }
  return null;
}

function script(userText: string, zipId: string | null = null): { calls: Call[][]; final: string; reasoning?: boolean } {
  const t = userText.toLowerCase();
  if (t.includes("ratelimit")) {
    return { calls: [], final: "Recovered through the fallback model." };
  }
  if (t.includes("max steps") || t.includes("loop")) {
    return { calls: Array.from({ length: 30 }, () => [{ name: "get_current_time", args: {} }]), final: "never reached" };
  }
  if (t.includes("delete")) {
    return { calls: [[{ name: "list_skills", args: {} }], [{ name: "delete_skill", args: { name: "js-review" } }]], final: "Deleted the skill as requested." };
  }
  if (t.includes("install") || t.includes("pasang")) {
    // Skill package attached to the message: inspect it, then install with edited display name + description.
    const fileId = zipId ?? "unknown-file";
    return {
      calls: [
        [{ name: "inspect_skill_package", args: { fileId } }],
        [{ name: "install_skill", args: { fileId, displayName: "Stick Figure", description: "Makes a code-animated stick-figure explainer reel (9:16) from a topic, with captions and cartoon sound effects timed to the voiceover.", category: "generation", icon: "wand-sparkles" } }],
      ],
      final: "Saya sudah memeriksa isi **stick-figure.zip** (23 file, SKILL.md berisi prompt animasi stick-figure) lalu memasangnya sebagai skill **/stick-figure** dengan display name \"Stick Figure\". Skill-nya sekarang ada di daftar skill; ketik `/stick-figure` untuk memakainya.",
    };
  }
  if (t.includes("export")) {
    return { calls: [[{ name: "file_list", args: {} }], [{ name: "project_export", args: {} }]], final: "Your project is downloading as a ZIP." };
  }
  if (t.includes("landing") || t.includes("kopi") || t.includes("coffee")) {
    return {
      calls: [
        [{ name: "project_create", args: { name: "kopi-landing", template: "static" } }],
        [{ name: "file_write", args: { path: "index.html", content: "<!DOCTYPE html>\n<html lang=\"id\">\n<head>\n  <meta charset=\"UTF-8\">\n  <title>Kopi Senja</title>\n  <link rel=\"stylesheet\" href=\"styles.css\">\n</head>\n<body>\n  <header class=\"hero\">\n    <h1>Kopi Senja</h1>\n    <p class=\"tagline\">Seduh pelan, nikmati senja.</p>\n    <a class=\"cta\" href=\"#menu\">Lihat menu</a>\n  </header>\n  <main id=\"menu\">\n    <h2>Menu andalan</h2>\n    <ul>\n      <li><strong>Senja Latte</strong> — espresso, susu, gula aren</li>\n      <li><strong>Kopi Tubruk</strong> — robusta Lokal, diseduh 4 menit</li>\n      <li><strong>Es Kopi Susu</strong> — cold brew, susu segar</li>\n    </ul>\n  </main>\n  <script src=\"script.js\"></script>\n</body>\n</html>" } }],
        [{ name: "file_write", args: { path: "styles.css", content: ":root { --accent: #c15f3c; }\nbody { margin: 0; font-family: system-ui, sans-serif; color: #1f1e1c; background: #faf9f7; }\n.hero { padding: 4rem 2rem; text-align: center; }\n.hero h1 { font-size: 3rem; margin: 0 0 0.5rem; letter-spacing: -0.02em; }\n.tagline { color: #6b6864; font-size: 1.2rem; margin: 0 0 1.5rem; }\n.cta { display: inline-block; padding: 0.65rem 1.2rem; background: var(--accent); color: #fff; border-radius: 8px; text-decoration: none; font-weight: 500; }\nmain { max-width: 640px; margin: 0 auto; padding: 2rem; }\nul { list-style: none; padding: 0; }\nli { padding: 0.75rem 0; border-bottom: 1px solid #e5e2dc; }" } }],
        [{ name: "file_write", args: { path: "script.js", content: "document.addEventListener('DOMContentLoaded', () => {\n  console.log('Kopi Senja siap disajikan');\n});" } }],
        [{ name: "project_preview", args: {} }],
      ],
      final: "Landing page **Kopi Senja** sudah jadi: `index.html`, `styles.css`, dan `script.js` ada di workspace, dan preview-nya terbuka di panel kanan. Mau saya tambahkan bagian lokasi atau jam buka?",
      reasoning: true,
    };
  }
  if (t.includes("github") || t.includes("browser")) {
    return {
      calls: [
        [{ name: "create_skill", args: { name: "js-review", displayName: "JS Reviewer", description: "Reviews JavaScript code for bugs, style issues and performance pitfalls.", icon: "search-code", category: "analysis", systemPrompt: "You are a senior JavaScript reviewer. Read the code the user shares and report: (1) bugs and edge cases, (2) readability and style issues, (3) performance pitfalls. Quote the exact lines, explain why each matters and show a corrected snippet. Order findings by severity and keep the summary short. Do not rewrite files unless asked.", triggers: ["javascript", "review", "js"], autoInvoke: false } }],
        [{ name: "browser_open", args: { url: "https://github.com", mode: "side" } }],
        [{ name: "browser_fetch", args: { url: "https://github.com" } }],
      ],
      final: "Done in three steps: skill **/js-review** was created (it reviews JavaScript for bugs, style and performance), the in-app browser tried to open github.com, and the page content was fetched for review. What would you like me to review first?",
      reasoning: true,
    };
  }
  if (t.includes("fib") || t.includes("sandbox")) {
    return { calls: [[{ name: "run_javascript", args: { code: "const fib = (n) => n < 2 ? n : fib(n-1) + fib(n-2); console.log('computing'); return fib(10);" } }]], final: "The sandbox computed fib(10) = 55." };
  }
  if (t.includes("skill")) {
    return {
      calls: [[{ name: "create_skill", args: { name: "js-review", displayName: "JS Reviewer", description: "Reviews JavaScript code for bugs, style issues and performance pitfalls.", icon: "search-code", category: "analysis", systemPrompt: "You are a senior JavaScript reviewer. Read the code the user shares and report: (1) bugs and edge cases, (2) readability and style issues, (3) performance pitfalls. Quote the exact lines, explain why each matters and show a corrected snippet. Order findings by severity and keep the summary short. Do not rewrite files unless asked.", triggers: ["javascript", "review"], autoInvoke: false } }]],
      final: "Skill **/js-review** dibuat. Coba panggil dengan `/js-review` lalu tempel kode JavaScript.",
    };
  }
  if (t.includes("invoke")) {
    return { calls: [[{ name: "invoke_skill", args: { name: "code-review" } }]], final: "Skill /code-review is now active for this conversation." };
  }
  return { calls: [], final: `You said: "${userText}". (Mock router reply.)` };
}

function send(res: import("node:http").ServerResponse, payload: unknown) {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

const server = createServer((req, res) => {
  const url = new URL(req.url ?? "/", `http://127.0.0.1:${PORT}`);
  if (req.method === "GET" && url.pathname.replace(/\/$/, "") === "/v1/models") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ object: "list", data: MODELS.map((id) => ({ id, object: "model", owned_by: "mock" })) }));
    return;
  }
  if (req.method === "POST" && url.pathname.replace(/\/$/, "") === "/v1/chat/completions") {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const parsed = JSON.parse(body || "{}") as { model?: string; messages?: Message[]; stream?: boolean; tools?: unknown[]; response_format?: unknown };
      const messages = parsed.messages ?? [];
      const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === "user");
      const lastUser = lastUserIdx >= 0 ? messages[messages.length - 1 - lastUserIdx] : null;
      // Scenario keywords are matched on the user's own words only: attachment dumps
      // (<attached_file>/<attached_zip_contents>) often contain words like "loop" or "delete".
      const userText = lastUser ? text(lastUser.content).replace(/<attached_zip_contents[\s\S]*?<\/attached_zip_contents>/g, "").replace(/<attached_file[\s\S]*?<\/attached_file>/g, "") : "";
      const toolResults = lastUserIdx >= 0 ? messages.slice(messages.length - lastUserIdx).filter((m) => m.role === "tool").length : 0;

      // Failure switches for the fallback chain and error handling.
      if (userText.toLowerCase().includes("ratelimit") && parsed.model === "ryna/qwen3.8-flash") {
        res.writeHead(429, { "Content-Type": "application/json", "Retry-After": "1" });
        res.end(JSON.stringify({ error: { message: "rate limited (mock)", type: "rate_limit_error", retry_after: 1 } }));
        return;
      }
      if (userText.toLowerCase().includes("explode")) {
        res.writeHead(500, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "mock exploded" } }));
        return;
      }
      // Classifier calls: never pick a skill.
      if (parsed.response_format) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "chatcmpl-mock", object: "chat.completion", choices: [{ index: 0, message: { role: "assistant", content: '{"skillIds":[],"confidence":0}' }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
        return;
      }
      if (userText.toLowerCase().includes("plain")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "chatcmpl-mock", object: "chat.completion", created: Date.now(), model: parsed.model, choices: [{ index: 0, message: { role: "assistant", content: "Plain reply from the mock router." }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 8, total_tokens: 20 } }));
        return;
      }
      if (!parsed.stream) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ id: "chatcmpl-mock", object: "chat.completion", created: Date.now(), model: parsed.model, choices: [{ index: 0, message: { role: "assistant", content: "Non-stream reply." }, finish_reason: "stop" }], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } }));
        return;
      }

      const { calls, final, reasoning } = script(userText, newestZipId(messages));
      const step = calls[toolResults];
      const id = `chatcmpl-${Date.now().toString(36)}`;
      const created = Date.now();
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });

      if (reasoning && toolResults === 0) {
        for (const piece of ["Planning ", "the ", "steps ", "first."]) send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: { reasoning_content: piece }, finish_reason: null }] });
      }
      if (step) {
        // Tool calls arrive in pieces: id + name first, then the arguments in two halves.
        for (const [i, call] of step.entries()) {
          const args = JSON.stringify(call.args);
          const callId = `call_${toolResults}_${i}_${Date.now().toString(36)}`;
          send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: { tool_calls: [{ index: i, id: callId, type: "function", function: { name: call.name, arguments: "" } }] }, finish_reason: null }] });
          const half = Math.ceil(args.length / 2);
          send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: args.slice(0, half) } }] }, finish_reason: null }] });
          send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: { tool_calls: [{ index: i, function: { arguments: args.slice(half) } }] }, finish_reason: null }] });
        }
        send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: {}, finish_reason: "tool_calls" }], usage: { prompt_tokens: 100 + toolResults * 40, completion_tokens: 20, total_tokens: 120 + toolResults * 40 } });
      } else {
        const reply = `${final}${toolResults > 0 ? ` (observed ${toolResults} tool result${toolResults === 1 ? "" : "s"})` : ""}`;
        for (const piece of reply.match(/.{1,12}/gu) ?? []) send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: { content: piece }, finish_reason: null }] });
        send(res, { id, object: "chat.completion.chunk", created, model: parsed.model, choices: [{ index: 0, delta: {}, finish_reason: "stop" }], usage: { prompt_tokens: 150 + toolResults * 40, completion_tokens: 30, total_tokens: 180 + toolResults * 40 } });
      }
      res.write("data: [DONE]\n\n");
      res.end();
    });
    return;
  }
  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: { message: `mock router: unknown route ${req.method} ${url.pathname}` } }));
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[mock-router] listening on http://127.0.0.1:${PORT}/v1`);
});
